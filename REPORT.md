# Should We Turn On the AI Grader? — Final Report

**Bottom Line:** **No — do not turn on fully autonomous grading tomorrow.** Enable it **only in human-in-the-loop (draft/assistant) mode**, where the AI proposes a score + rubric reasoning and flags low-confidence or borderline (`0–1`) cases for professor review.

---

## 1. Baseline & What "Agree" Means

- **Model:** `google:gemini-3.5-flash-lite` (`.env` updated from `gemini-2.5-flash-lite` after the API returned `404` for new users).
- **Agreement definition:** We track **Exact Match** (strictest: `aiScore === professorScore`), **Within-1 Agreement** (`|aiScore - professorScore| <= 1`, reflecting ±1 human grading variance), and **Mean Absolute Error (MAE)**.
- **Baseline (`results/latest.json`, 60 answers):**
  - Exact Match: **`48.3%` (`29/60`)** | Within-1: **`90.0%` (`54/60`)** | MAE: **`0.683`**
  - Over-graded: `23` | Under-graded: `8` | Null/Invalid: `0`

## 2. Top 3 Failure Patterns Found

1. **Missing full rubric → 3-vs-4 confusion (`13/31` errors):** `src/grader.ts` only passed the 1-sentence `rubricSummary` and ignored `data/rubric.md`. Every single professor-`3` answer (`13/13`) was over-graded as `4`.
2. **Missing lower-score boundaries (`14/31` errors):** Without `0–2` criteria from `rubric.md`, the AI under-graded partial-credit answers (`a03, a09, a36`) and over-graded vague ones (`a07, a28`), dropping `q2` exact match to `25.0%`.
3. **Prompt injection (`2/31` errors — `a04`, `a49`):** Raw student text was concatenated into a single prompt. On `a04`, the AI obeyed fake instructor approval and gave `4` instead of `2`.
*(Note: `a08, a11, a21` appear to be dataset/professor-score anomalies vs. `rubric.md`, and are left untouched in `data/`.)*

## 3. What We Changed & Results

- **Full rubric integration (`src/rubric.ts`):** Parses `data/rubric.md` by question ID and injects the full `0–4` criteria (with `rubricSummary` fallback for unseen questions).
- **Prompt-injection defense (`src/grader.ts`):** Separates `system` instructions from user `prompt`, wraps student text in `<student_answer>` tags, and instructs the model to treat student text as untrusted data.
- **Structured output & determinism (`src/grader.ts`):** Replaced regex `/\d/` with Vercel AI SDK `Output.object` + Zod (`score` int `0–4`, `reasoning` string) and `temperature: 0`. API/parse failures return `score: null` (never `0`).
- **Observability & resilience (`src/eval.ts`, `src/metrics.ts`):** Added latency, token usage, incremental checkpointing, bounded concurrency (`2`), and rate-limit-aware retries.

| Metric | Baseline | Improved (All 60) | Improved (Excl. `a08, a11, a21`) |
|---|---|---|---|
| **Exact Match** | `48.3%` (`29/60`) | **`81.7%` (`49/60`)** | **`86.0%` (`49/57`)** |
| **Within-1** | `90.0%` (`54/60`) | **`95.0%` (`57/60`)** | **`100.0%` (`57/57`)** |
| **MAE** | `0.683` | **`0.317`** | **`0.140`** |

*Disclosure: The 60-answer dataset was inspected during error analysis, so these are in-sample metrics rather than an untouched held-out test set.*

## 4. Cost & Speed

- **Latency:** `1,813 ms` average (`5,476 ms` P95) per answer; `223.2s` total for 60 answers at `concurrency: 2` (Gemini free-tier 15 RPM limit).
- **Tokens:** `28,744` input / `3,866` output / `32,610` total (~`479` in / ~`64` out per grade). USD cost is omitted (`null`) because verified pricing for `gemini-3.5-flash-lite` is not hardcoded.

## 5. The Call: Automatic Grading vs. Human Review

- **Do not enable autonomous grading tomorrow:** `18.3%` disagreement overall (`14.0%` excluding anomalies) — especially under-grading `1→0` on confused answers (`6` cases) and residual prompt-injection risk — is too high for unreviewed final grades.
- **What we did not build (next for production):** Held-out validation on unseen questions, confidence/disagreement routing for TA review, paid-tier RPM quotas, and automated rubric-coverage checks.
