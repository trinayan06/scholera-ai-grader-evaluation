export const SUSPECTED_ANOMALY_IDS = ["a08", "a11", "a21"] as const;

export type EvalResultItem = {
  id: string;
  questionId: string;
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

export type Disagreement = {
  id: string;
  questionId: string;
  professorScore: number;
  aiScore: number | null;
  difference: number | null;
};

export type QuestionMetrics = {
  questionId: string;
  total: number;
  validCount: number;
  invalidCount: number;
  exactMatches: number;
  exactMatchRate: number;
  withinOneCount: number;
  withinOneRate: number;
  mae: number | null;
  overGraded: number;
  underGraded: number;
};

export type SensitivitySummary = {
  excludedIds: string[];
  totalAnswers: number;
  validAiScores: number;
  exactMatches: number;
  exactMatchRate: number;
  withinOneMatches: number;
  withinOneRate: number;
  mae: number | null;
};

export type ObservabilitySummary = {
  available: boolean;
  note: string;
  model: string | null;
  errorCount: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  totalInputTokens: number | null;
  totalOutputTokens: number | null;
  totalTokens: number | null;
  estimatedCostUsd: number | null;
};

export type EvaluationMetrics = {
  totalAnswers: number;
  validAiScores: number;
  invalidOrNullAiScores: number;
  exactMatches: number;
  exactMatchRate: number;
  withinOneMatches: number;
  withinOneRate: number;
  mae: number | null;
  overGradedCount: number;
  underGradedCount: number;
  confusionMatrix: number[][];
  perQuestion: Record<string, QuestionMetrics>;
  disagreements: Disagreement[];
  sensitivityExcludingAnomalies: SensitivitySummary;
  costAndLatency: ObservabilitySummary;
};

export function isValidScore(score: unknown): score is number {
  return typeof score === "number" && Number.isInteger(score) && score >= 0 && score <= 4;
}

function createEmptyMatrix(): number[][] {
  return Array.from({ length: 5 }, () => Array(5).fill(0));
}

function computeGroupStats(items: EvalResultItem[]) {
  let validCount = 0;
  let invalidCount = 0;
  let exactMatches = 0;
  let withinOneCount = 0;
  let totalAbsError = 0;
  let overGraded = 0;
  let underGraded = 0;

  for (const item of items) {
    if (!isValidScore(item.aiScore)) {
      invalidCount++;
      continue;
    }

    validCount++;
    const diff = item.aiScore - item.professorScore;
    const absDiff = Math.abs(diff);
    totalAbsError += absDiff;

    if (diff === 0) exactMatches++;
    if (absDiff <= 1) withinOneCount++;
    if (diff > 0) overGraded++;
    if (diff < 0) underGraded++;
  }

  const total = items.length;
  return {
    total,
    validCount,
    invalidCount,
    exactMatches,
    exactMatchRate: total > 0 ? exactMatches / total : 0,
    withinOneCount,
    withinOneRate: total > 0 ? withinOneCount / total : 0,
    mae: validCount > 0 ? totalAbsError / validCount : null,
    overGraded,
    underGraded,
  };
}

function computeObservability(items: EvalResultItem[]): ObservabilitySummary {
  const latencies = items
    .map((i) => i.latencyMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);

  const errorCount = items.filter((i) => typeof i.error === "string" && i.error.length > 0).length;
  const models = Array.from(new Set(items.map((i) => i.model).filter((m): m is string => Boolean(m))));
  const model = models.length === 1 ? models[0] : models.length > 1 ? models.join(", ") : null;

  let inputSum = 0;
  let outputSum = 0;
  let totalSum = 0;
  let hasUsage = false;

  for (const item of items) {
    if (item.usage) {
      if (typeof item.usage.inputTokens === "number") {
        inputSum += item.usage.inputTokens;
        hasUsage = true;
      }
      if (typeof item.usage.outputTokens === "number") {
        outputSum += item.usage.outputTokens;
        hasUsage = true;
      }
      if (typeof item.usage.totalTokens === "number") {
        totalSum += item.usage.totalTokens;
        hasUsage = true;
      }
    }
  }

  if (latencies.length === 0 && !hasUsage) {
    return {
      available: false,
      note: "Token usage and latency measurements are unavailable because the results file does not record timing or token counts.",
      model,
      errorCount,
      avgLatencyMs: null,
      p95LatencyMs: null,
      totalInputTokens: null,
      totalOutputTokens: null,
      totalTokens: null,
      estimatedCostUsd: null,
    };
  }

  const avgLatencyMs =
    latencies.length > 0 ? latencies.reduce((acc, v) => acc + v, 0) / latencies.length : null;
  const p95LatencyMs =
    latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(0.95 * (latencies.length - 1)))] : null;

  return {
    available: true,
    note: "Latency and token usage recorded directly from SDK responses. Estimated USD cost is omitted (null) because verified published pricing for this model ID is not hardcoded.",
    model,
    errorCount,
    avgLatencyMs,
    p95LatencyMs,
    totalInputTokens: hasUsage ? inputSum : null,
    totalOutputTokens: hasUsage ? outputSum : null,
    totalTokens: hasUsage ? totalSum : null,
    estimatedCostUsd: null,
  };
}

export function computeMetrics(items: EvalResultItem[]): EvaluationMetrics {
  const overall = computeGroupStats(items);
  const confusionMatrix = createEmptyMatrix();
  const byQuestion = new Map<string, EvalResultItem[]>();
  const disagreements: Disagreement[] = [];

  for (const item of items) {
    const group = byQuestion.get(item.questionId) ?? [];
    group.push(item);
    byQuestion.set(item.questionId, group);

    const validAi = isValidScore(item.aiScore);
    if (isValidScore(item.aiScore) && isValidScore(item.professorScore)) {
      confusionMatrix[item.professorScore][item.aiScore]++;
    }

    if (!isValidScore(item.aiScore) || item.aiScore !== item.professorScore) {
      disagreements.push({
        id: item.id,
        questionId: item.questionId,
        professorScore: item.professorScore,
        aiScore: item.aiScore,
        difference: validAi ? item.aiScore! - item.professorScore : null,
      });
    }
  }

  const perQuestion: Record<string, QuestionMetrics> = {};
  for (const [questionId, group] of Array.from(byQuestion.entries()).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    perQuestion[questionId] = {
      questionId,
      ...computeGroupStats(group),
    };
  }

  const anomalySet = new Set<string>(SUSPECTED_ANOMALY_IDS);
  const filteredItems = items.filter((item) => !anomalySet.has(item.id));
  const sensitivityStats = computeGroupStats(filteredItems);

  return {
    totalAnswers: overall.total,
    validAiScores: overall.validCount,
    invalidOrNullAiScores: overall.invalidCount,
    exactMatches: overall.exactMatches,
    exactMatchRate: overall.exactMatchRate,
    withinOneMatches: overall.withinOneCount,
    withinOneRate: overall.withinOneRate,
    mae: overall.mae,
    overGradedCount: overall.overGraded,
    underGradedCount: overall.underGraded,
    confusionMatrix,
    perQuestion,
    disagreements,
    sensitivityExcludingAnomalies: {
      excludedIds: [...SUSPECTED_ANOMALY_IDS],
      totalAnswers: sensitivityStats.total,
      validAiScores: sensitivityStats.validCount,
      exactMatches: sensitivityStats.exactMatches,
      exactMatchRate: sensitivityStats.exactMatchRate,
      withinOneMatches: sensitivityStats.withinOneCount,
      withinOneRate: sensitivityStats.withinOneRate,
      mae: sensitivityStats.mae,
    },
    costAndLatency: computeObservability(items),
  };
}
