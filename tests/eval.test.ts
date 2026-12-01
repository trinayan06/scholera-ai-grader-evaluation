import { describe, expect, it, vi } from "vitest";
import { runEvaluation } from "../src/eval";
import type { Question, StudentAnswer } from "../src/data";

const questions: Question[] = [
  { id: "q1", text: "Hash table lookup?", rubricSummary: "Hashing and collisions." },
];

const answers: StudentAnswer[] = [
  { id: "a1", questionId: "q1", answer: "First answer", professorScore: 4 },
  { id: "a2", questionId: "q1", answer: "Second answer", professorScore: 2 },
  { id: "a3", questionId: "q1", answer: "Third answer", professorScore: 3 },
];

describe("runEvaluation error handling", () => {
  it("preserves completed results when one answer fails and retries transient failures", async () => {
    let a2Attempts = 0;
    const gradeFn = vi.fn(async (_q: Question, answer: string) => {
      if (answer === "First answer") {
        return {
          score: 4,
          raw: "4 - Good",
          reasoning: "Good",
          latencyMs: 50,
          usage: { inputTokens: 80, outputTokens: 15, totalTokens: 95 },
          error: null,
          model: "mock-model",
        };
      }
      if (answer === "Second answer") {
        a2Attempts++;
        throw new Error("Simulated network failure");
      }
      return {
        score: 3,
        raw: "3 - Solid",
        reasoning: "Solid",
        latencyMs: 60,
        usage: { inputTokens: 85, outputTokens: 18, totalTokens: 103 },
        error: null,
        model: "mock-model",
      };
    });

    const results = await runEvaluation(questions, answers, {
      concurrency: 2,
      maxRetries: 1,
      retryDelayMs: 1,
      gradeFn,
    });

    expect(results).toHaveLength(3);
    expect(results[0].aiScore).toBe(4);
    expect(results[0].error).toBeNull();

    // Failed answer is recorded with aiScore: null and error message, without losing a1 or a3
    expect(a2Attempts).toBe(2); // initial + 1 retry
    expect(results[1].aiScore).toBeNull();
    expect(results[1].error).toContain("Simulated network failure");

    expect(results[2].aiScore).toBe(3);
    expect(results[2].error).toBeNull();
  });
});
