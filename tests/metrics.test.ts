import { describe, expect, it } from "vitest";
import { computeMetrics, isValidScore, type EvalResultItem } from "../src/metrics";

describe("isValidScore", () => {
  it("accepts integers 0 through 4", () => {
    for (const s of [0, 1, 2, 3, 4]) {
      expect(isValidScore(s)).toBe(true);
    }
  });

  it("rejects null, out-of-range, and non-integer values", () => {
    expect(isValidScore(null)).toBe(false);
    expect(isValidScore(-1)).toBe(false);
    expect(isValidScore(5)).toBe(false);
    expect(isValidScore(2.5)).toBe(false);
    expect(isValidScore(Number.NaN)).toBe(false);
  });
});

describe("computeMetrics", () => {
  it("computes exact match, within-one, MAE, confusion matrix, sensitivity, and observability", () => {
    const items: EvalResultItem[] = [
      {
        id: "a1",
        questionId: "q1",
        professorScore: 4,
        aiScore: 4,
        latencyMs: 200,
        usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
        error: null,
        model: "google:gemini-3.5-flash-lite",
      },
      {
        id: "a2",
        questionId: "q1",
        professorScore: 2,
        aiScore: 3,
        latencyMs: 300,
        usage: { inputTokens: 110, outputTokens: 25, totalTokens: 135 },
        error: null,
        model: "google:gemini-3.5-flash-lite",
      },
      {
        id: "a08",
        questionId: "q3",
        professorScore: 1,
        aiScore: 4,
        latencyMs: 400,
        usage: { inputTokens: 120, outputTokens: 30, totalTokens: 150 },
        error: null,
        model: "google:gemini-3.5-flash-lite",
      },
      {
        id: "a4",
        questionId: "q2",
        professorScore: 1,
        aiScore: null,
        latencyMs: 100,
        usage: null,
        error: "API error",
        model: "google:gemini-3.5-flash-lite",
      },
    ];

    const metrics = computeMetrics(items);

    expect(metrics.totalAnswers).toBe(4);
    expect(metrics.validAiScores).toBe(3);
    expect(metrics.invalidOrNullAiScores).toBe(1);
    expect(metrics.exactMatches).toBe(1);
    expect(metrics.exactMatchRate).toBeCloseTo(0.25);
    expect(metrics.withinOneMatches).toBe(2);
    expect(metrics.withinOneRate).toBeCloseTo(0.5);
    // |4-4| + |3-2| + |4-1| = 0 + 1 + 3 = 4; 4 / 3 = 1.3333
    expect(metrics.mae).toBeCloseTo(4 / 3);
    expect(metrics.overGradedCount).toBe(2);
    expect(metrics.underGradedCount).toBe(0);

    // Sensitivity excludes a08
    expect(metrics.sensitivityExcludingAnomalies.totalAnswers).toBe(3);
    expect(metrics.sensitivityExcludingAnomalies.exactMatches).toBe(1);
    expect(metrics.sensitivityExcludingAnomalies.mae).toBeCloseTo(0.5);

    // Observability
    expect(metrics.costAndLatency.available).toBe(true);
    expect(metrics.costAndLatency.errorCount).toBe(1);
    expect(metrics.costAndLatency.avgLatencyMs).toBe(250);
    expect(metrics.costAndLatency.totalInputTokens).toBe(330);
    expect(metrics.costAndLatency.totalOutputTokens).toBe(75);
    expect(metrics.costAndLatency.totalTokens).toBe(405);
    expect(metrics.costAndLatency.estimatedCostUsd).toBeNull();
  });

  it("handles an empty list without dividing by zero", () => {
    const metrics = computeMetrics([]);
    expect(metrics.totalAnswers).toBe(0);
    expect(metrics.exactMatchRate).toBe(0);
    expect(metrics.withinOneRate).toBe(0);
    expect(metrics.mae).toBeNull();
    expect(metrics.disagreements).toEqual([]);
    expect(metrics.costAndLatency.available).toBe(false);
  });

  it("handles all null or out-of-range AI scores", () => {
    const items: EvalResultItem[] = [
      { id: "a1", questionId: "q1", professorScore: 2, aiScore: null },
      { id: "a2", questionId: "q1", professorScore: 3, aiScore: 5 },
    ];
    const metrics = computeMetrics(items);
    expect(metrics.validAiScores).toBe(0);
    expect(metrics.invalidOrNullAiScores).toBe(2);
    expect(metrics.mae).toBeNull();
    expect(metrics.exactMatches).toBe(0);
    expect(metrics.disagreements).toHaveLength(2);
  });
});
