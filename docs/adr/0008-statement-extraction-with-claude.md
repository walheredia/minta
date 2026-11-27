# Card Statements are read by Claude with Minta's own API key, and the original file is not kept

**Statement Import**s send the uploaded PDF or images to the Claude API (Claude Opus 5.5, structured output) using a single API key configured on the server; users never supply their own key. The backend keeps only what it extracted (Card Account, Cards, Cardholders, Statement Lines, totals) plus a hash of the file, never the file itself, and decrypts password-protected PDFs in memory without storing the password. A Statement can only be imported once, identified by its Card Account and closing date (and the file hash, checked before calling the API), and the sum of extracted lines is checked against the Statement's declared total to catch lines the model missed. Imports are capped per Household per calendar month to bound API spend.

## Consequences

- Users must be told, before uploading, that the Statement is sent to Anthropic for processing.
- Without the original file, a bad extraction is fixed by undoing the import and importing again, not by re-reading a stored copy.
- Processing runs in the background inside the backend process (ADR 0001: no extra infrastructure); a restart mid-import marks it failed and it can be retried.
