import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadAnswers } from "./data";
import { computeMetrics, type EvalResultItem, type EvaluationMetrics } from "./metrics";

type RawEvalResult = {
  id: string;
  questionId?: string;
  professorScore: number;
  aiScore: number | null;
  raw?: string;
  reasoning?: string | null;
  latencyMs?: number;
  usage?: {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
  } | null;
  error?: string | null;
  model?: string;
};

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function formatMae(value: number | null): string {
  return value === null ? "N/A" : value.toFixed(3);
}

function printReport(metrics: EvaluationMetrics, label: string): void {
  console.log(`=== ${label} ===\n`);
  console.log(`Total answers:          ${metrics.totalAnswers}`);
  console.log(`Valid AI scores (0-4):  ${metrics.validAiScores}`);
  console.log(`Null/invalid AI scores: ${metrics.invalidOrNullAiScores}`);
  console.log(
    `Exact match rate:       ${formatPct(metrics.exactMatchRate)} (${metrics.exactMatches}/${metrics.totalAnswers})`,
  );
  console.log(
    `Within-1 agreement:     ${formatPct(metrics.withinOneRate)} (${metrics.withinOneMatches}/${metrics.totalAnswers})`,
  );
  console.log(`Mean Absolute Error:    ${formatMae(metrics.mae)}`);
  console.log(`Over-graded (AI > Prof): ${metrics.overGradedCount}`);
  console.log(`Under-graded (AI < Prof): ${metrics.underGradedCount}`);

  const s = metrics.sensitivityExcludingAnomalies;
  console.log(
    `\n=== Sensitivity (Excluding Suspected Anomalies: ${s.excludedIds.join(", ")}) ===`,
  );
  console.log(
    `Exact match rate:       ${formatPct(s.exactMatchRate)} (${s.exactMatches}/${s.totalAnswers})`,
  );
  console.log(
    `Within-1 agreement:     ${formatPct(s.withinOneRate)} (${s.withinOneMatches}/${s.totalAnswers})`,
  );
  console.log(`Mean Absolute Error:    ${formatMae(s.mae)}`);

  console.log("\n=== Per-Question Breakdown ===");
  for (const q of Object.values(metrics.perQuestion)) {
    console.log(
      `${q.questionId}: exact=${formatPct(q.exactMatchRate)} (${q.exactMatches}/${q.total}), within-1=${formatPct(q.withinOneRate)}, MAE=${formatMae(q.mae)}, over=${q.overGraded}, under=${q.underGraded}, invalid=${q.invalidCount}`,
    );
  }

  console.log("\n=== Confusion Matrix (Rows = Professor 0-4, Cols = AI 0-4) ===");
  console.log("      AI:0  AI:1  AI:2  AI:3  AI:4");
  metrics.confusionMatrix.forEach((row, profScore) => {
    const formatted = row.map((count) => String(count).padStart(4)).join("  ");
    console.log(`P:${profScore}  ${formatted}`);
  });

  console.log("\n=== Cost and Latency ===");
  const obs = metrics.costAndLatency;
  if (!obs.available) {
    console.log(obs.note);
  } else {
    console.log(`Model:               ${obs.model ?? "unknown"}`);
    console.log(`Errors:              ${obs.errorCount}`);
    console.log(`Avg latency:         ${obs.avgLatencyMs !== null ? `${obs.avgLatencyMs.toFixed(0)} ms` : "N/A"}`);
    console.log(`P95 latency:         ${obs.p95LatencyMs !== null ? `${obs.p95LatencyMs} ms` : "N/A"}`);
    console.log(
      `Tokens (in/out/tot): ${obs.totalInputTokens ?? "N/A"} / ${obs.totalOutputTokens ?? "N/A"} / ${obs.totalTokens ?? "N/A"}`,
    );
    console.log(`Estimated cost:      ${obs.estimatedCostUsd ?? "N/A (pricing not hardcoded)"}`);
    console.log(`Note:                ${obs.note}`);
  }

  console.log(`\n=== Disagreements (${metrics.disagreements.length}) ===`);
  for (const d of metrics.disagreements) {
    const aiStr = d.aiScore === null ? "null" : String(d.aiScore);
    const diffStr =
      d.difference === null ? "N/A" : d.difference > 0 ? `+${d.difference}` : String(d.difference);
    console.log(`${d.id} (${d.questionId}): prof=${d.professorScore}, ai=${aiStr}, diff=${diffStr}`);
  }
}

export function runAnalysis(
  resultsPath = "results/latest.json",
  answersPath = "data/answers.jsonl",
  outputPath = "results/baseline-metrics.json",
): EvaluationMetrics {
  const rawResults: RawEvalResult[] = JSON.parse(readFileSync(resultsPath, "utf8"));
  const answers = loadAnswers(answersPath);
  const questionById = new Map(answers.map((a) => [a.id, a.questionId]));

  const items: EvalResultItem[] = rawResults.map((r) => {
    const questionId = r.questionId ?? questionById.get(r.id);
    if (!questionId) {
      throw new Error(`Could not find questionId for answer id "${r.id}" in ${answersPath}`);
    }
    return {
      id: r.id,
      questionId,
      professorScore: r.professorScore,
      aiScore: r.aiScore,
      raw: r.raw,
      reasoning: r.reasoning,
      latencyMs: r.latencyMs,
      usage: r.usage,
      error: r.error,
      model: r.model,
    };
  });

  const metrics = computeMetrics(items);
  printReport(metrics, `Evaluation Metrics (${resultsPath})`);

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(metrics, null, 2));
  console.log(`\nSaved metrics to ${outputPath}`);

  return metrics;
}

const isMain = process.argv[1]?.endsWith("analyze.ts") || process.argv[1]?.endsWith("analyze.js");
if (isMain) {
  const resultsPath = process.argv[2] ?? "results/latest.json";
  const outputPath = process.argv[3] ?? "results/baseline-metrics.json";
  runAnalysis(resultsPath, "data/answers.jsonl", outputPath);
}
