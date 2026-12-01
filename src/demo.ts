import { loadQuestions, type Question } from "./data";
import { gradeAnswerDetailed } from "./grader";

function parseArgs(argv: string[]): { question: Question; answer: string } | null {
  const qFlag = argv.indexOf("--question");
  const aFlag = argv.indexOf("--answer");
  const rFlag = argv.indexOf("--rubric");

  if (qFlag >= 0 && aFlag >= 0 && argv[qFlag + 1] && argv[aFlag + 1]) {
    const text = argv[qFlag + 1];
    const answer = argv[aFlag + 1];
    const rubricSummary = rFlag >= 0 && argv[rFlag + 1] ? argv[rFlag + 1] : text;
    return {
      question: { id: "custom", text, rubricSummary },
      answer,
    };
  }

  const [questionId, ...words] = argv;
  const question = loadQuestions().find((q) => q.id === questionId);
  if (question && words.length > 0) {
    return { question, answer: words.join(" ") };
  }

  return null;
}

const parsed = parseArgs(process.argv.slice(2));
if (!parsed) {
  console.log(
    'Usage:\n  npm run demo -- <q1|q2|q3> "student answer"\n  npm run demo -- --question "Your question" --answer "Student answer" [--rubric "Expected concepts"]',
  );
  process.exit(1);
}

const result = await gradeAnswerDetailed(parsed.question, parsed.answer);

console.log("=== Scholera AI Grader — Live Demo ===");
console.log(`Question:       ${parsed.question.text}`);
console.log(`Student answer: ${parsed.answer}`);
console.log(`Score:          ${result.score ?? "null"} / 4`);
console.log(`Reasoning:      ${result.reasoning ?? "N/A"}`);
console.log(`Model:          ${result.model}`);
console.log(`Latency:        ${result.latencyMs} ms`);
if (result.usage) {
  console.log(
    `Tokens:         in=${result.usage.inputTokens ?? "N/A"}, out=${result.usage.outputTokens ?? "N/A"}, total=${result.usage.totalTokens ?? "N/A"}`,
  );
} else {
  console.log("Tokens:         unavailable");
}
if (result.error) {
  console.log(`Error:          ${result.error}`);
}
