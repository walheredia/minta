# 11: Extraction eval with real Statements

**What to build:** A manual script (not CI) that runs the real Claude adapter over redacted real Statements and compares the result with hand-written expected extractions. It reports line recall/precision, amount and Currency accuracy, installment parsing, Card and Cardholder attribution, and the totals check, plus the measured cost per run. It is run whenever the prompt, schema or model changes.

**Blocked by:** 02; the User's redacted sample Statements (Naranja X unified, one bank Visa, one bank Mastercard, one screenshot set)

**Status:** needs-info

- [ ] Samples stored redacted (no full card numbers, tax IDs or addresses) with expected extractions
- [ ] Script reports the metrics above per sample and overall, and the API cost of the run
- [ ] Documented how and when to run it; running it is approved by the User because it spends real money
