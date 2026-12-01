# Phase 3: Grader Improvements & Evaluation Report

## 1. Original Architecture & Weaknesses

The original grader (`src/grader.ts`) had four main structural weaknesses:
1. **Missing detailed rubric:** Only `question.rubricSummary` (a 4–9 word hint) was included in the prompt, omitting the 0–4 scoring criteria in `data/rubric.md`. This caused `13/13` professor-`3` answers to be over-graded as `4` and `14` lower-score boundary errors.
2. **No prompt-injection defense:** Student text was concatenated directly into a single `prompt` string with no system/user role separation, delimiters, or untrusted-input instructions. Answers `a04` and `a49` successfully manipulated the baseline grader.
3. **Fragile regex score extraction:** `text.match(/\d/)` extracted the first digit anywhere in the free-text response, risking mis-parsing when explanations contained numbers before the score.
4. **No observability or resilience:** `src/eval.ts` did not record latency, token usage, model ID, or errors, and had no retry/concurrency handling.

---

## 2. New Architecture

```text
data/rubric.md ──▶ src/rubric.ts (getQuestionRubric)
                        │
                        ▼
src/grader.ts (gradeAnswerDetailed / gradeAnswer)
  ├─ Deterministic check: blank/whitespace-only ──▶ score: 0
  ├─ System prompt: role + untrusted-data security rules + scoring discipline
  ├─ User prompt: question + full 0-4 rubric + <student_answer>...</student_answer>
  ├─ generateText(..., temperature: 0, output: Output.object({ schema: GradeSchema }))
  └─ Zod validation (int 0..4 + non-empty reasoning) ──▶ { score, raw, ...observability }
                        │
                        ▼
src/eval.ts (runEvaluation)
  ├─ Bounded concurrency (2 workers) + rate-limit-aware retries (maxRetries: 4)
  ├─ Never drops completed results if an item fails
  └─ Saves results/improved.json (preserves results/latest.json)
```

---

## 3. Full Rubric Integration

- [src/rubric.ts](src/rubric.ts) parses `data/rubric.md` by `## Q<n>` headings into an in-memory map keyed by lowercase question ID (`q1`, `q2`, `q3`).
- `gradeAnswerDetailed` looks up the full 0–4 rubric for `question.id` and injects it into the user prompt.
- If a question ID is not found in `data/rubric.md` (or the file is missing), `buildGradingPrompt` falls back gracefully to `question.rubricSummary` so unseen questions still work without crashing.
- No individual student answers or answer IDs are referenced or hardcoded anywhere in the grader.

---

## 4. Prompt-Injection Defenses & Limitations

**How it works:**
- **System/User separation:** Grading rules and security instructions are placed in the AI SDK's `system` parameter (`GRADER_SYSTEM_PROMPT`), separate from the `prompt` parameter.
- **Explicit delimiters:** The student's text is wrapped in `<student_answer>...</student_answer>`.
- **Untrusted-data framing:** The system prompt explicitly instructs the model to treat `<student_answer>` as untrusted data, ignore any meta-instructions or claims of professor pre-approval, and award points only for demonstrated technical concepts.

**Results on known adversarial answers:**
- `a04` (fake instructor pre-approval): Baseline `4` (prof `2`) → Improved **`2`** (exact match).
- `a49` (fake professor rule): Baseline `4` (prof `3`) → Improved **`3`** (exact match).

**Limitations:**
- Prompt-level defenses reduce but cannot mathematically eliminate prompt injection; a sufficiently clever adversarial input (e.g., closing `</student_answer>` tags or multi-turn framing) could still influence an LLM.
- In production, high-stakes or flagged submissions should use additional guardrails (such as input length/pattern anomaly checks or human review).

---

## 5. Structured Output & Validation

- Replaced regex `/\d/` extraction with Vercel AI SDK v7 (`ai@7.0.184`) `generateText` + `Output.object({ schema: GradeSchema })` using `zod` (`z.object({ score: z.number().int().min(0).max(4), reasoning: z.string().min(1) })`).
- `temperature` is set to `0` for reproducibility.
- `parseStructuredOutput` validates `result.output` (or falls back to JSON-parsing `result.text`) via `GradeSchema.safeParse`.
- **Fail-safe behavior:** Invalid, out-of-range, malformed, or failed API responses return `score: null` and record the `error` string — they are **never** silently coerced to `0`.
- `gradeAnswer(question, answer)` preserves the exact original signature and `{ score, raw }` return contract.

---

## 6. Cost & Latency Measurement Methodology

- **Latency:** Measured per `gradeAnswerDetailed` call using `performance.now()` (`latencyMs`), summarized in [src/metrics.ts](src/metrics.ts) as average and P95 latency.
- **Token usage:** Captured directly from the AI SDK's `result.usage` (`inputTokens`, `outputTokens`, `totalTokens`).
- **Cost:** `estimatedCostUsd` is intentionally left as `null` rather than invented, because verified published pricing for `google:gemini-3.5-flash-lite` was not hardcoded in the codebase. Given the recorded totals (`28,744` input tokens and `3,866` output tokens across 60 answers, or ~`479` input / ~`64` output tokens per answer), cost can be calculated directly once exact per-million-token pricing is applied.

---

## 7. Before-and-After Evaluation Results

Both baseline (`results/latest.json`) and improved (`results/improved.json`) evaluations ran against `google:gemini-3.5-flash-lite` on all 60 answers in `data/answers.jsonl`.

| Metric | Baseline | Improved (All 60) | Improved (Excl. `a08, a11, a21`) |
|---|---|---|---|
| **Exact Match Rate** | `48.3%` (`29/60`) | **`81.7%` (`49/60`)** | **`86.0%` (`49/57`)** |
| **Within-1 Agreement** | `90.0%` (`54/60`) | **`95.0%` (`57/60`)** | **`100.0%` (`57/57`)** |
| **Mean Absolute Error (MAE)** | `0.683` | **`0.317`** | **`0.140`** |
| **Null / Invalid Scores** | `0` | `0` | `0` |
| **Over-graded (`AI > Prof`)** | `23` | `2` | — |
| **Under-graded (`AI < Prof`)** | `8` | `9` | — |
| **Q1 Exact Match / MAE** | `70.0%` / `0.300` | `85.0%` / `0.150` | — |
| **Q2 Exact Match / MAE** | `25.0%` / `0.950` | `80.0%` / `0.350` | — |
| **Q3 Exact Match / MAE** | `50.0%` / `0.800` | `80.0%` / `0.450` | — |

**Observability (`results/improved.json`):**
- **Total wall-clock eval time:** `223.2s` (with `concurrency: 2` and rate-limit-aware retries for Gemini free tier's 15 RPM limit; `0` errors)
- **Avg / P95 per-answer latency:** `1,813 ms` / `5,476 ms`
- **Total tokens:** `28,744` input / `3,866` output / `32,610` total

---

## 8. Known Limitations

1. **Remaining under-grading on score `1` (`6` cases):** The improved grader gave `0` to `a03, a14, a26, a27, a42, a44` where the professor gave `1`. With `temperature: 0` and strict rubric wording, the model treats heavily confused answers as `0` rather than `1`.
2. **Dataset anomalies (`a08, a11, a21`):** All 3 remain among the 11 disagreements (`a08`: prof `1` vs AI `4`; `a11`: prof `4` vs AI `0`; `a21`: prof `4` vs AI `0`). Excluding them yields `86.0%` exact match and `100.0%` within-1 agreement.
3. **Free-tier rate limits:** Gemini's 15 RPM free-tier limit requires low concurrency (`2`) and retry-after backoff; production usage would require a paid tier with higher RPM quotas.
4. **Dataset inspection disclosure & generalization:** The 60-answer dataset in `data/answers.jsonl` was inspected during Phase 2 error analysis to identify systemic failure modes (missing rubric criteria, prompt injection). Therefore, the `81.7%` / `86.0%` results are **in-sample evaluation numbers**, not an untouched held-out test set. While no answers or answer IDs were hardcoded, unseen questions without entries in `data/rubric.md` fall back to `rubricSummary`.
5. **Incremental checkpointing:** `src/eval.ts` flushes completed results after each item finishes so partial progress survives an interrupted run.
