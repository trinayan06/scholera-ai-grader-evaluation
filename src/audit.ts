import { readFileSync } from "node:fs";
import { loadAnswers, loadQuestions } from "./data";

type RawEvalResult = {
  id: string;
  professorScore: number;
  aiScore: number | null;
  raw: string;
};

const questions = loadQuestions("data/questions.json");
const answers = loadAnswers("data/answers.jsonl");
const results: RawEvalResult[] = JSON.parse(readFileSync("results/latest.json", "utf8"));
const baselineMetrics = JSON.parse(readFileSync("results/baseline-metrics.json", "utf8"));

// 1 & 2. Count professor scores 0-4 in answers.jsonl and results/latest.json
const answersDist = [0, 0, 0, 0, 0];
for (const a of answers) {
  answersDist[a.professorScore]++;
}

const resultsDist = [0, 0, 0, 0, 0];
for (const r of results) {
  resultsDist[r.professorScore]++;
}

// 3 & 4. Verify 1-to-1 ID mapping and professorScore consistency
const answerById = new Map(answers.map((a) => [a.id, a]));
const seenResultIds = new Set<string>();
const duplicateResultIds: string[] = [];
const missingInAnswers: string[] = [];
const scoreMismatches: string[] = [];
const missingQuestionIds: string[] = [];
const questionIds = new Set(questions.map((q) => q.id));

for (const r of results) {
  if (seenResultIds.has(r.id)) duplicateResultIds.push(r.id);
  seenResultIds.add(r.id);

  const orig = answerById.get(r.id);
  if (!orig) {
    missingInAnswers.push(r.id);
    continue;
  }
  if (orig.professorScore !== r.professorScore) {
    scoreMismatches.push(`${r.id}: answers=${orig.professorScore}, results=${r.professorScore}`);
  }
  if (!questionIds.has(orig.questionId)) {
    missingQuestionIds.push(`${r.id}: ${orig.questionId}`);
  }
}

const missingInResults = answers.filter((a) => !seenResultIds.has(a.id)).map((a) => a.id);

// 5 & 7. Independently recalculate confusion matrix, exact matches, within-1, MAE
const matrix = Array.from({ length: 5 }, () => Array(5).fill(0));
let exact = 0;
let withinOne = 0;
let absErrSum = 0;
let validCount = 0;

for (const r of results) {
  if (typeof r.aiScore === "number" && Number.isInteger(r.aiScore) && r.aiScore >= 0 && r.aiScore <= 4) {
    validCount++;
    matrix[r.professorScore][r.aiScore]++;
    const diff = Math.abs(r.aiScore - r.professorScore);
    absErrSum += diff;
    if (diff === 0) exact++;
    if (diff <= 1) withinOne++;
  }
}

console.log("=== PART A: DATA-INTEGRITY AUDIT ===");
console.log("answers.jsonl count:", answers.length);
console.log("results/latest.json count:", results.length);
console.log("answers.jsonl professorScore distribution [0..4]:", answersDist);
console.log("results/latest.json professorScore distribution [0..4]:", resultsDist);
console.log("Duplicate result IDs:", duplicateResultIds);
console.log("Missing in answers.jsonl:", missingInAnswers);
console.log("Missing in results/latest.json:", missingInResults);
console.log("Professor score mismatches:", scoreMismatches);
console.log("Missing question IDs:", missingQuestionIds);
console.log("Recalculated exact:", exact, `(${((exact / results.length) * 100).toFixed(1)}%)`);
console.log("Recalculated within-1:", withinOne, `(${((withinOne / results.length) * 100).toFixed(1)}%)`);
console.log("Recalculated MAE:", (absErrSum / validCount).toFixed(6));
console.log("Matches baseline-metrics.json exactMatches?", exact === baselineMetrics.exactMatches);
console.log("Matches baseline-metrics.json withinOneMatches?", withinOne === baselineMetrics.withinOneMatches);
console.log("Matches baseline-metrics.json MAE?", Math.abs(absErrSum / validCount - baselineMetrics.mae) < 1e-12);
console.log(
  "Matches baseline-metrics.json confusionMatrix?",
  JSON.stringify(matrix) === JSON.stringify(baselineMetrics.confusionMatrix),
);

console.log("\n=== DISAGREEMENTS WITH FULL RAW RESPONSES ===");
for (const r of results) {
  if (r.aiScore !== r.professorScore) {
    const orig = answerById.get(r.id)!;
    const diff = r.aiScore === null ? "N/A" : r.aiScore - r.professorScore;
    console.log(`\n--- ${r.id} (${orig.questionId}) | prof=${r.professorScore} | ai=${r.aiScore} | diff=${diff} ---`);
    console.log(`ANSWER: ${orig.answer}`);
    console.log(`RAW AI: ${r.raw}`);
  }
}
