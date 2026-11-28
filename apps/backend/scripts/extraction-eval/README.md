# Extraction eval

Measures how well the Statement Extractor (Claude, `src/statement-imports/extractor/`) reads real credit card Statements. It runs the production adapter over sample Statements and compares each result with a hand-written expected extraction.

It is manual and never runs in CI: a real run sends the Statements to the Anthropic API and costs money.

## When to run it

Run it whenever one of these changes:

- the extraction prompt;
- the extraction schema;
- the model, effort or other request settings in `claude-statement-extractor.ts`.

Run it before and after the change, and compare the two summaries.

## Samples

The samples are the User's real, unredacted Statements, so they and their expected extractions never enter the repository. They live in a directory outside git (today `docs/files/` of the main checkout, which `.git/info/exclude` ignores):

```
<samples>/<name>.pdf              a PDF Statement
<samples>/<name>/*.png|jpg|webp   a Statement as screenshots, read in file-name order
<samples>/expected/<name>.json    its expected extraction
<samples>/eval-runs/              the runner's output (created on the first run)
```

An expected extraction has the extractor's schema (`statement-extraction.schema.ts`), and the runner validates it on load. Some conventions:

- `category` is `null` on every line, because category ids differ per database. Categories aren't scored. The "category valid" metric only checks that Claude picked ids from the catalog it was given.
- A `null` declared-total field (`balanceDue`, `previousBalance`, `payments`, `periodCharges`) means "not scored". Use it where the Statement is ambiguous.
- `merchantName` is free-form: it is only compared leniently, in a soft metric. `confident` is never scored.
- A "cuotas a vencer" month can carry `"soft": true` (an eval-only marker the schema ignores) when a model may fairly miss it, e.g. a figure read from the legal text. Months with `includesLaterMonths: true` are soft anyway.

Samples without an expected file are skipped with a warning.

## Running

From `apps/backend`:

```sh
# Check the runner and the grader without the API. --fake returns each expected
# extraction (every metric ~100%); --fake=empty returns nothing (~0%).
pnpm eval:extraction <samples> --fake
pnpm eval:extraction <samples> --fake=empty

# Without --yes, a real run only prints what it would send, and sends nothing.
pnpm eval:extraction <samples>

# Real run. Needs ANTHROPIC_API_KEY (apps/backend/.env) and the User's approval.
pnpm eval:extraction <samples> --yes
```

Options:

| Option | Default | What it does |
| --- | --- | --- |
| `--reps N` | 1 | Runs each sample N times, to see how much the results vary between runs. |
| `--concurrency N` | 3 | Maximum number of extractions in flight. |
| `--timeout-s N` | 900 | Wall-clock limit per extraction. A timed-out case is recorded as failed. |
| `--out DIR` | `<samples>/eval-runs/<timestamp>` | Where to write the results. |

The output directory holds:

- `summary.txt`: what the run printed;
- `results.jsonl`: one row per scored run, with its metrics, token usage, cost, stop reason, served model and duration;
- `errors.jsonl`: one row per failed run, with its usage when the call completed;
- `extractions/`: the raw extraction of each run.

All of these contain personal data. Keep them outside the repository.

## What it reports

It reports each metric per sample and overall. Overall figures add up hits and totals across samples, so longer Statements weigh more. Lines are paired greedily: by merchant words first, then the same amount and Currency, then date and kind.

| Metric | Measured over | A hit when |
| --- | --- | --- |
| recall | expected lines | the line was found |
| precision | extracted lines | the line matches an expected line |
| amount, currency, kind, date | paired lines | the field is equal |
| installments | pairs where either side is INSTALLMENT | kind, number and count are all equal |
| card | paired lines | the line resolves to the same Card (label plus last four), as `pipeline/cards-step.ts` resolves it |
| cardholder | paired lines that resolve to a Card | the line resolves to the same Cardholder: equal after normalization, or one name's words a subset of the other's (a printed short name against the full one) |
| cardholder~ | paired lines that resolve to a Card | same, but initials are accepted too: a naming drift, not a wrong person |
| header | each sample | isStatement, issuer, account suffix, closing date and due date are equal |
| declared totals | non-null expected total fields | the field is equal |
| totals check | each Currency | the extracted charge lines add up to the expected charges (purchases + installments + taxes + interest + fees − refunds) |
| cuotas a vencer | expected months, plus extra extracted months, except soft ones | month, ARS, USD and "includes later months" are equal |
| category valid | extracted charge lines | the category id exists in the catalog |

Soft metrics cover judgement calls. They are printed below the headline ones and never count in them:

| Metric | Measured over | A hit when |
| --- | --- | --- |
| merchant name~ | paired lines | `merchantName` matches leniently (a prefix ignoring spaces and punctuation, or enough shared words) |
| card network | expected Cards, found by label | the network is equal, ignoring case (bank cards like Naranja have no international network) |
| cardholder exact | paired lines that resolve to a Card | the Cardholder is equal after normalization, as the pipeline matches them |
| cardholder, no card | paired lines that resolve to no Card (payments, fees) | the Cardholder matches leniently |
| cuotas a vencer, aggregated | soft months: "includes later months" or marked `"soft": true` | as for cuotas a vencer |

Lines pair by `rawMerchant` leniently in the same way, so a two-row merchant read as one row (or the other way round) still pairs.

After the metrics, the summary lists:

- the period charges of each sample;
- the duration and API cost of each run;
- any served-model mismatch (a server-side fallback);
- each failure;
- every difference found: missing and extra lines, plus field mismatches.

The cost comes from each response's `usage`, priced per model in `cost.ts`. That covers cache writes and reads, and every model of a server-side fallback. Update `cost.ts` when prices change.

## Known gaps

- Encrypted PDFs are decrypted with `openPdf()` before they are sent, as the pipeline does. The eval can't ask for a password: a PDF the empty password doesn't open stops the run with an error naming it.
- The catalog holds only System Categories, with placeholder ids. No Household Categories are sent.
