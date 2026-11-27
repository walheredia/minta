# 08: Password-protected PDFs

**What to build:** When a PDF is encrypted, the import waits in "Necesita contraseña" and its status card shows a password field. The backend decrypts the PDF in memory and continues. A wrong password shows "La contraseña no es correcta. Probá otra vez." The password is never stored or logged.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Encrypted PDFs are first opened with an empty password (permissions-only encryption, as in 2 of the 3 real samples) and decrypted before extraction; only when that fails do they go to NEEDS_PASSWORD before any extractor call
- [ ] POST /api/statement-imports/:id/password resumes the import; a wrong password keeps NEEDS_PASSWORD with an error
- [ ] Password never persisted or logged; the decrypted bytes only live in memory for the extraction
- [ ] Unit test with a password-protected PDF generated in the test (right and wrong password); e2e at the HTTP seam
- [ ] Follows DESIGN.md (Async job status card, Controls); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
