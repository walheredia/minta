# 09: Drop zone, multiple files and screenshots

**What to build:** Files dragged anywhere on the Gastos section show a full-page overlay "Soltá el resumen para importarlo". Up to 5 files can go at once, by drop or by the picker. Each PDF becomes its own import, processed in parallel with its own status card. Images uploaded together become one Statement (up to 5), HEIC photos are converted in the browser, and screenshots of different Statements fail with "Estas capturas son de resúmenes distintos: importalas por separado".

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] POST /api/statement-imports accepts up to 5 files: one import per PDF plus one for the image group; more than 5, unsupported types or oversize are a 400
- [ ] Image imports send image blocks to the extractor; the "mixed screenshots" flag fails the import without consuming quota
- [ ] Page-level drop zone with overlay; unsupported drops show an inline error; HEIC converted to JPEG before upload
- [ ] Parallel imports each get a status card
- [ ] Component tests: drop zone, file validation, multiple status cards
- [ ] Follows DESIGN.md (App shell, Async job status card; new File drop zone pattern added to DESIGN.md); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
