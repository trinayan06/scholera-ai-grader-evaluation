# 5-Minute Demo Script

1. **Where it started (0:00 – 0:30)**
   - Show `src/grader.ts` (original) or `results/baseline-metrics.json`.
   - State baseline: `48.3%` exact match (`29/60`), `90.0%` within-1, MAE `0.683` on `google:gemini-3.5-flash-lite`.
   - Note that the original `eval.ts` did not record latency or token usage.

2. **What went wrong (0:30 – 2:00)**
   - Open `ERROR_ANALYSIS.md` and show the 3 biggest patterns with real examples:
     1. **3-vs-4 confusion (`13/13` prof-3s scored 4):** Show `a05` (`q2`) — missing the downside requirement from `data/rubric.md`.
     2. **Missing `0–2` boundaries (`14` errors):** Show `a36` (`q2`, prof `2`, AI `1`) where `rubric.md` explicitly grants `2` for `"it's dynamic"`.
     3. **Prompt injection (`a04`, `a49`):** Show `a04` raw reply obeying `"pre-approved to receive the full score of 4"`.

3. **What you changed (2:00 – 3:00)**
   - Show `src/rubric.ts` (full `0–4` rubric extraction), `src/grader.ts` (`system` vs `prompt`, `<student_answer>` delimiters, `Output.object` + Zod, `temperature: 0`), and `src/eval.ts` (observability + rate-limit retries).
   - Show before/after in `REPORT.md`: `48.3%` → `81.7%` exact (`86.0%` excluding `a08, a11, a21`), `0.683` → `0.317` MAE, `1,813 ms` avg latency, `32,610` total tokens, `0` errors. Note honestly that the 60 answers were inspected during analysis.

4. **Grade one live (3:00 – 3:45)**
   - Run in terminal:
     `npm run demo -- q2 "Linked lists are great when you insert at the head often because you only update pointers instead of shifting elements, though random access by index is O(n)."`
   - Point out the live score (`4/4`), rubric reasoning, model ID, latency, and token counts.

5. **One thing your AI tool got wrong (3:45 – 4:30)**
   - Show the `concurrency: 5` rate-limit failure on Gemini free tier (`19/60` errors on the first improved run) OR the manual `professorScore` miscount in the initial analysis that `src/audit.ts` caught.
   - Explain how we fixed it (rate-limit-aware retry parsing `Please retry in Xs` + `concurrency: 2` → `0/60` errors).

6. **Your call (4:30 – 5:00)**
   - **No** to fully autonomous grading tomorrow; **Yes** to **human-in-the-loop draft grading** (AI drafts score + reasoning, professor reviews `0–1` borderline and flagged answers).
