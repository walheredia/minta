# 11: Extraction eval with real Statements

**What to build:** A manual script (not CI) that runs the real Claude adapter over redacted real Statements and compares the result with hand-written expected extractions. It reports line recall/precision, amount and Currency accuracy, installment parsing, Card and Cardholder attribution, and the totals check, plus the measured cost per run. It is run whenever the prompt, schema or model changes.

**Blocked by:** 02

**Status:** ready-for-human

- [x] Samples are the User's real Statements in `docs/files/` of the main checkout (BBVA Visa, Naranja X, Banco Provincia Visa; screenshots if added); they and the expected extractions stay out of git, and the script takes their directory as an argument
- [ ] Expected extractions drafted from the samples and verified by the User before the first run
- [x] Script reports the metrics above per sample and overall, and the API cost of the run
- [x] Documented how and when to run it; running it is approved by the User because it spends real money

**Notes (agent):** The runner and grader are in `apps/backend/scripts/extraction-eval/` (README there). It was checked end to end with `--fake` (oracle, 100%) and `--fake=empty` (0%) only; it was never run against the API. Expected extractions for the three PDFs are drafted in `docs/files/expected/` of the main checkout. Waiting on the User to (1) verify them and (2) approve the first real run (`pnpm eval:extraction <dir> --yes`).
