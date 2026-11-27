# 10: Monthly limits and interrupted imports

**What to build:** Each Household can import up to 10 PDFs and 50 images per calendar month. When 2 or fewer remain, Gastos shows "Te quedan 2 importaciones de PDF este mes"; at the limit, uploads are refused with "Llegaste al límite de este mes. Se renueva el 1/12". Imports that fail on Minta's or the API's side don't count; undone ones do. Imports cut short by a backend restart are marked failed at startup and can be retried by re-uploading.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] GET /api/statement-imports/quota; uploads over the limit return 429 with remaining quota and reset date
- [ ] Counting rules: PDFs per import, images per image; own/API failures excluded, undone imports included
- [ ] On backend start, PROCESSING imports become FAILED ("se interrumpió") without counting; retry re-opens the picker
- [ ] e2e at the HTTP seam; component test of the quota line and limit message
- [ ] Follows DESIGN.md (Async job status card, Voice & copy); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
