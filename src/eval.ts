import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadAnswers, loadQuestions, type Question, type StudentAnswer } from "./data";
import { gradeAnswerDetailed, type DetailedGradeResult, type TokenUsage } from "./grader";

export type EvalRecord = {
  id: string;
  questionId: string;
  professorScore: number;
  aiScore: number | null;
  raw: string;
  reasoning: string | null;
  latencyMs: number;
  usage: TokenUsage | null;
  error: string | null;
  model: string;
};

export type EvalOptions = {
  concurrency?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  outputPath?: string;
  gradeFn?: (question: Question, answer: string) => Promise<DetailedGradeResult>;
  onProgress?: () => void;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function getRetryDelayMs(errorMessage: string | null, attempt: number, baseDelayMs: number): number {
  if (errorMessage) {
    const match = errorMessage.match(/retry in (\d+(?:\.\d+)?)s/i);
    if (match) {
      return Math.min(65_000, Math.ceil(Number(match[1]) * 1000) + 1000);
    }
    if (/rate.?limit|quota|429/i.test(errorMessage)) {
      return Math.min(65_000, 15_000 * (attempt + 1));
    }
  }
  return baseDelayMs * 2 ** attempt;
}

async function gradeWithRetry(
  question: Question,
  answer: StudentAnswer,
  gradeFn: (question: Question, answer: string) => Promise<DetailedGradeResult>,
  maxRetries: number,
  retryDelayMs: number,
): Promise<EvalRecord> {
  let lastResult: DetailedGradeResult | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await gradeFn(question, answer.answer);
      lastResult = res;
      if (res.error === null) {
        return {
          id: answer.id,
          questionId: answer.questionId,
          professorScore: answer.professorScore,
          aiScore: res.score,
          raw: res.raw,
          reasoning: res.reasoning,
          latencyMs: res.latencyMs,
          usage: res.usage,
          error: null,
          model: res.model,
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastResult = {
        score: null,
        raw: "",
        reasoning: null,
        latencyMs: 0,
        usage: null,
        error: message,
        model: "unknown",
      };
    }

    if (attempt < maxRetries) {
      await sleep(getRetryDelayMs(lastResult?.error ?? null, attempt, retryDelayMs));
    }
  }

  return {
    id: answer.id,
    questionId: answer.questionId,
    professorScore: answer.professorScore,
    aiScore: lastResult?.score ?? null,
    raw: lastResult?.raw ?? "",
    reasoning: lastResult?.reasoning ?? null,
    latencyMs: lastResult?.latencyMs ?? 0,
    usage: lastResult?.usage ?? null,
    error: lastResult?.error ?? "Unknown evaluation error",
    model: lastResult?.model ?? "unknown",
  };
}

export async function runEvaluation(
  questions: Question[],
  answers: StudentAnswer[],
  options: EvalOptions = {},
): Promise<EvalRecord[]> {
  const concurrency = Math.max(1, options.concurrency ?? 5);
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 500);
  const gradeFn = options.gradeFn ?? ((q, a) => gradeAnswerDetailed(q, a));

  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const results: EvalRecord[] = new Array(answers.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= answers.length) break;

      const ans = answers[idx];
      const question = questionMap.get(ans.questionId);
      if (!question) {
        results[idx] = {
          id: ans.id,
          questionId: ans.questionId,
          professorScore: ans.professorScore,
          aiScore: null,
          raw: "",
          reasoning: null,
          latencyMs: 0,
          usage: null,
          error: `Question "${ans.questionId}" not found`,
          model: "unknown",
        };
      } else {
        results[idx] = await gradeWithRetry(question, ans, gradeFn, maxRetries, retryDelayMs);
      }
      if (options.outputPath) {
        mkdirSync(dirname(options.outputPath), { recursive: true });
        writeFileSync(
          options.outputPath,
          JSON.stringify(
            results.filter((r) => r !== undefined),
            null,
            2,
          ),
        );
      }
      options.onProgress?.();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, answers.length) }, () => worker());
  await Promise.all(workers);

  if (options.outputPath) {
    mkdirSync(dirname(options.outputPath), { recursive: true });
    writeFileSync(options.outputPath, JSON.stringify(results, null, 2));
  }

  return results;
}

const isMain = process.argv[1]?.endsWith("eval.ts") || process.argv[1]?.endsWith("eval.js");
if (isMain) {
  const outArgIndex = process.argv.indexOf("--out");
  const outputPath =
    outArgIndex >= 0 && process.argv[outArgIndex + 1]
      ? process.argv[outArgIndex + 1]
      : "results/improved.json";

  const questions = loadQuestions();
  const answers = loadAnswers();

  const start = performance.now();
  const results = await runEvaluation(questions, answers, {
    concurrency: 2,
    maxRetries: 4,
    retryDelayMs: 1000,
    outputPath,
    onProgress: () => process.stdout.write("."),
  });
  const totalSec = ((performance.now() - start) / 1000).toFixed(1);
  const errorCount = results.filter((r) => r.error !== null).length;

  console.log(`\nGraded ${results.length} answers in ${totalSec}s (errors: ${errorCount}). Saved to ${outputPath}`);
}
