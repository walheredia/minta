# Minta Design System

The visual and interaction contract for every screen in `apps/frontend`. Agents read this before touching UI (via the `ui-design` skill) and `code-review` treats it as a standards source.

When a UI decision gets made that this file doesn't cover, add it here in the same change — the way `GLOSSARY.md` grows with domain terms.

## Personality

**"Make money make sense."** Minta is a calm, trustworthy place to look at money. It should feel like a modern fintech product (think Mercury, Linear, Copilot Money), not an admin panel and not a crypto app.

- **Calm over loud.** Mostly neutral surfaces; color is reserved for meaning (brand, money in/out, state). One accent moment per screen.
- **Numbers are the hero.** Amounts are the largest, most legible thing on a money screen. Labels whisper, figures speak.
- **Dense but breathable.** Generous outer spacing, tight inner grouping. Related things touch; unrelated things get air.
- **Rioplatense voice.** Copy sounds like a person from Buenos Aires explaining the app to a friend. See [Voice & copy](#voice--copy).

## Voice & copy

Copy is part of the design, and it is where machine-written UI shows first. Write like a person talking, not like a feature list.

### Rules

- **Voseo, plain words.** "Ingresá", "Cargá", "plata", "anotá". End-user terms come from `GLOSSARY.md` ("Gasto", "Hogar").
- **Concrete over abstract.** Name a real situation instead of a quality. Not "control total de tus finanzas" but "a fin de mes sabés a dónde fue la plata".
- **Say it once.** A description must add something the title and the visible fields don't already say. If it only restates them, delete it. Many screens need a title and nothing else.
- **Only claim what's true today.** No promises about features that don't exist (Hogar, ingresos, inversiones) and no unverifiable claims ("gratis", "seguro", "en segundos").
- **Errors say what happened and what to do**, in that order, in plain words: "Sin conexión con el servidor. Revisá tu internet y probá otra vez."
- **Buttons are verbs** that name the result: "Cargar gasto", "Crear cuenta", "Sí, eliminar".
- **Read it out loud.** If nobody would say it that way across a table, rewrite it.

### Machine-writing tells (reject in review)

| Tell | Instead of | Write |
| --- | --- | --- |
| Colon that sets up a reveal or a list inside a slogan | "Cada gasto en su moneda: pesos o dólares, sin conversiones." | "Si lo pagaste en pesos, va en pesos. Si lo pagaste con dólares, va en dólares." |
| Trailing negation as a selling point ("sin X", "sin vueltas", "sin complicaciones") | "…sin conversiones." | State what *does* happen. |
| Rule of three: three parallel bullets or adjectives with icons | Three feature bullets of the same length | One concrete sentence, or show the thing (a real screen, a real example) |
| Stock phrases | "de un vistazo", "en un solo lugar", "pensado para vos", "llevá tu X al siguiente nivel", "mes a mes" | The specific fact |
| Em dashes (—) for asides and in titles | "Minta — Make money make sense" | A period, a comma, or `·` in titles |
| Paired slogan fragments invented for a screen | "Simple. Rápido. Tuyo." | A normal sentence |
| Description that restates the title | "Ingresá a tu cuenta" / "Iniciá sesión con tu email y tu contraseña…" | Drop the description |
| Field list as helper text | "Monto, moneda, descripción y fecha." above those exact fields | Nothing |
| Reassurance filler | "Tus datos son solo tuyos.", "Tranqui, es fácil." | Nothing, or a specific fact backed by the product |

The brand tagline ("Make money make sense", "Gastá con cabeza. Ahorrá más.") is owned by the product and stays as is. Don't coin new taglines per screen.

## Tokens

All tokens live in `apps/frontend/src/app/globals.css` as CSS variables and are exposed to Tailwind through `@theme inline`. **Never hard-code a color, radius, or shadow in a component** — use the semantic utility (`bg-card`, `text-muted-foreground`, `ring-border`…). If a needed token doesn't exist, add it to `globals.css` and document it here.

### Color

Neutrals are **tinted toward the brand hue (~165, mint)** with very low chroma. Pure greys (`oklch(x 0 0)`) are not used for surfaces — they read as unstyled.

| Token | Role |
| --- | --- |
| `background` | Page canvas. Dark: deep green-black, never `#000`. |
| `card` | Raised surface (cards, panels, popovers) — one step lighter than `background` in dark mode, white on a faintly tinted canvas in light mode. |
| `muted` / `muted-foreground` | Secondary surfaces (table header, inset areas) / secondary text. |
| `border`, `input` | Hairlines and field outlines. Low contrast; structure comes from spacing first. |
| `primary` | Brand mint. Primary actions, active nav, focus ring, links. |
| `gold` | Accent for savings / positive highlights. Use at most once per screen. |
| `destructive` | Errors and destructive actions only. |
| `warning` | Something finished but needs a look (e.g. a Statement whose lines don't add up). Icons only, always beside text that says it; body text stays `foreground`. |
| `chart-1…5` | Data viz series, mint-led and distinguishable in both themes. |

Utilities defined in `globals.css`:
- `bg-brand-glow`: soft mint/gold radial glow built from `primary` and `gold`. Brand surfaces only (auth brand panel, future hero areas); never behind data.

Rules:
- Text on any surface meets **WCAG AA** (4.5:1 body, 3:1 large text and UI glyphs).
- Status is never conveyed by color alone — pair it with an icon or text.
- Both themes are first-class. Every screen is checked in light **and** dark.

### Typography

- **UI font:** Geist (`font-sans`). **Figures:** Geist Mono (`font-mono`) or Geist with `tabular-nums` for any amount, date column, or number that can be compared vertically.
- Scale (Tailwind classes):

| Use | Class |
| --- | --- |
| Hero figure (balance, monthly total) | `text-3xl sm:text-4xl font-semibold tracking-tight tabular-nums` |
| Page title | `text-2xl font-semibold tracking-tight` |
| Section / card title | `text-base font-semibold` |
| Body | `text-sm` |
| Label, meta, helper | `text-xs` or `text-sm text-muted-foreground` |
| Overline (rare) | `text-xs font-medium uppercase tracking-wider text-muted-foreground` |

- Max two weights per view (regular + semibold; medium for labels/buttons).
- Line length for prose: `max-w-prose` or narrower.

### Spacing & layout

- 4px base grid (Tailwind spacing). Prefer `gap-*` over margins.
- Inner grouping `gap-1.5`–`gap-2` (label ↔ field), field groups `gap-4`–`gap-5`, sections `gap-8`–`gap-10`.
- Page gutters: `px-4` mobile, `px-6`+ from `sm`. App content max width `max-w-5xl` (dashboards) or `max-w-2xl` (single-column flows).
- Mobile first. Every screen must work at **390px** wide with no horizontal scroll, and look intentional at **1440px** (no lone narrow column floating in a void).
- `--history-max-height` (`min(36rem, 70dvh)`): the tallest a scrolling list area grows before it scrolls inside its card (see Lists of records).

### Shape & depth

- Radius: `--radius` = 0.75rem. Cards `rounded-xl`, controls `rounded-lg`, pills/badges `rounded-full`.
- Depth comes from **surface contrast + hairline ring**, not heavy shadows. Light mode may use `shadow-xs`/`shadow-sm` on raised cards; dark mode uses a lighter surface + `ring-1 ring-border`.
- Raised surfaces are `<Card>` (`ring-1 ring-border`, `shadow-xs`, `dark:shadow-none` built in). An element that can't be a `Card` (a `<ul>`, a link) takes the same look from `cardSurface` in `components/ui/card.tsx`; never hand-roll the ring and shadow.
- One elevated layer at a time (a dialog over a page, not cards inside cards inside cards).

### Controls

- Form controls and primary buttons in forms are **`h-10`** (`size="lg"` on `Button`, `h-10` on `Input`/`Select`). The compact `h-8` sizes are for toolbars and dense rows only.
- Actions inside rows, cards and disclosures (Reintentar, Revisar, Descartar, Deshacer, "Ver los N movimientos") use `size="compact"`: `h-10` on touch screens, `h-8` with a mouse (`pointer-fine:`). Don't hand-roll `h-10 pointer-fine:h-8`.
- Every field has a visible `<Label>`. Placeholder text is an example, never the label.
- Focus is always visible (`ring-3 ring-ring/50`). Never remove outlines without a replacement.
- Touch targets ≥ 40px on mobile.
- Icons: `lucide-react`, `size-4` inline, stroke default. Icon-only buttons need `aria-label`.

### Motion

- Subtle and fast: 150–200ms, `ease-out`. Use `tw-animate-css` (`animate-in fade-in slide-in-from-bottom-2`) for entering content.
- Animate opacity/transform only. Respect `motion-reduce:` — disable non-essential motion.
- No bouncing, no looping decoration.

## Patterns

### Auth screens (ingresar, registro)

- **Desktop (`lg+`)**: two-column split. Left: brand panel (wordmark, tagline, one concrete sentence, a sample of the real product, subtle mint glow). No feature-bullet lists. Right: the form, vertically centered, `max-w-sm`.
- **Mobile**: brand panel collapses to the wordmark above the form. No card chrome around the form on mobile — the screen *is* the card.
- Title (`text-2xl`), an optional one-line description only when it adds information (e.g. password rules), fields, full-width primary button, then the secondary link ("¿Todavía no tenés una cuenta? Registrate") below the form.
- Success and error states are inline, with icon + text, announced via `role="status"` / `role="alert"`.

### App shell (authenticated area)

- Top bar: wordmark left, primary navigation, user/session actions right (theme toggle, cerrar sesión). Sticky, `backdrop-blur`, hairline bottom border.
- Sections (Gastos, Tarjetas) sit beside the wordmark from `sm`; below it they move to a second row of the same bar. The current one is `bg-muted text-foreground` with `aria-current="page"`, the rest `text-muted-foreground`.
- Page header inside content: title + one-line context + primary action aligned right (stacks on mobile).

### Money

- Amounts always formatted with `formatAmount` (es-AR separators) and `tabular-nums`, right-aligned in lists/tables.
- Currency is shown as a small muted badge (`ARS`, `USD`) next to the figure when both currencies can appear.
- **ARS and USD are never summed or converted into one figure** (ADR 0002). Totals appear as separate stat tiles side by side.
- Stat tile: overline label, hero figure, optional delta/meta line. No icons-in-colored-circles filler. Always the `StatTile` component (overline + Currency badge, hero figure, meta), on every screen, in a `grid-cols-2` row that spans the content width. A Currency the data doesn't deal in (a peso-only Statement) gets no tile, never a "US$ 0,00" one.

### Commitment bars

Used for what the Household owes its cards month by month (Tarjetas, "Compromisos por mes").

- **One chart per Currency**, never mixed (ADR 0002): a `Card` per Currency with the overline ("En pesos", "En dólares") and the Currency badge, side by side from `sm`, stacked below it. A Currency with no figure in the window gets no chart; nothing at all shows one muted line in a dashed box ("No tenés nada comprometido para estos meses.").
- **Three columns**: the current month and the next two. Each column has its total above the bar (`formatAmount`, `tabular-nums`; the current month `text-sm sm:text-base font-semibold text-foreground`, the rest `text-xs sm:text-sm text-muted-foreground`), the bar, and the month name under it (semibold for the current month; the year only when it differs from the current one). An empty month shows "—" over a hairline.
- **Bars** grow from a common baseline in a fixed-height area (`h-28`, `max-w-16`), height relative to the highest month of that chart (data-driven inline height is the one allowed inline style). Kinds stack bottom-up: paid `bg-chart-5`, due `bg-primary`, floor `bg-primary/20` with a dashed `border-primary` (a minimum, so it reads unfinished).
- **Never color alone**: a text legend lists only the kinds shown, each `li` carries an `aria-label` with the month and every part in words ("diciembre: $ 96.800,50 a pagar, $ 19.000,00 mínimo"), and a muted note explains floors when any is shown.
- **Detail**: a ghost compact "Ver detalle" / "Ocultar detalle" disclosure (`aria-expanded`, chevron) under the charts unfolds a table on a `cardSurface` that scrolls sideways inside itself (`overflow-x-auto`), with the row header column `sticky left-0` on an opaque surface. One row per Card Account plus a `bg-muted/50` semibold total row; one column per month to the last known one; each cell lists ARS and USD figures right-aligned with the kind in muted `text-xs` under them, or "—".

### Inline record form in a row

Used when a row of a card takes a small record of its own (e.g. "Registrar pago" on a Statement in "Últimos resúmenes").

- The row shows its state on a muted meta line with an icon and text (`CircleDashed` "Sin pagar", `CircleDot` "Pago parcial", `CircleCheck` "Pagado", icons `text-primary` once recorded) and a ghost compact action on the right that names the result ("Registrar pago", "Editar pago") with an `aria-label` naming the row.
- The action unfolds a labelled form inside the row (`aria-label`), `h-10` fields two per line from `sm`. When the row knows the figure a choice implies (a full payment is what the Statement asks for), choosing it fills the fields with that figure, a new record starts from it, and one muted `text-xs` line under the fields says it ("El resumen pide $ 96.800,50 y US$ 1,99."); choosing the other value leaves the fields for the User. A choice between two values is a segmented control: a `bg-muted p-1 h-10` track with two radio labels, the chosen one on `bg-card` (`shadow-xs`, hairline ring in dark), focus ring on the label.
- Buttons: primary "Guardar …" and ghost "Cancelar" right-aligned; when a record exists, a ghost destructive "Borrar …" on the left that confirms inline: the first press turns it into a `variant="destructive"` "Sí, borrar …", the second removes. Stacked full-width below `sm`, primary on top.
- Errors inline (`role="alert"` block, `aria-invalid` on the fields concerned, focus moved there); a failed save keeps the form open. On success the form closes and the row and the figures it affects update in place.

### Lists of records (gastos)

- Rows, not stacked cards: one surface containing the list, rows separated by hairlines, `py-3`, hover `bg-muted/50`.
- Primary text (description) left, meta (date, currency) muted beneath it, amount right.
- Below `sm` a row becomes two lines: description + amount on top, date + actions underneath, so descriptions don't collapse to a few characters.
- The meta line reads: person chip (first name only, full name for screen readers and as `title`), Detail (no minimum width; wraps to a second line, then truncates, so an imported Merchant name stays readable), date. Below `sm` it runs under the amount too, leaving room only for the row actions. Dates in the current year drop the year ("28 nov"); older ones keep it ("24 dic 2025").
- Row actions (editar, eliminar) are icon buttons or a `…` menu, visible on hover/focus on fine pointers (`pointer-fine:`) and always visible on touch, with 40px touch targets.
- Edit happens inline in the row, with the same fields in the same order as the add form; from `sm` they sit on one line when they fit and wrap onto a second line otherwise. The add form lives beside the list on desktop (sticky right column) and above it on mobile.
- Destructive actions confirm inline or in a dialog; the confirm button uses `variant="destructive"`.
- Long lists scroll inside their card, not the page. The card header stays put, and the list area is capped by the `--history-max-height` token (`max-h-(--history-max-height)`, `overscroll-contain`). That area is a focusable `role="region"` named by the card title, so the keyboard can scroll it, and it shows the focus ring inset. It must be `relative`: absolutely positioned descendants such as `sr-only` text otherwise escape the scroll area and stretch the page.
- Long lists load in pages of 25. The next page loads when the end of the list nears the bottom of that scroll area, but only after the User has scrolled it. Until then, and always as a fallback, "Ver más gastos" loads more. Placeholders appear while a page loads, and "No hay más gastos" closes the list.

### Side-by-side decision (pairs)

Used when the User decides between two records that may be the same thing (e.g. "Posibles duplicados" in an import's review).

- One row per pair inside the section's list surface. The two records sit side by side from `sm` (two equal columns) and stacked below it, each on an inset `bg-muted/50 rounded-lg` area: a `text-xs` muted label saying where it comes from ("Del resumen", "Cargado a mano por Ana"), the description and amount on one line (amount right, `tabular-nums`), date · category muted beneath.
- The choices sit under the pair as `h-10` outline buttons with `aria-pressed`, full-width stacked on mobile, right-aligned from `sm`. The chosen one gets a `border-primary bg-primary/10` fill and a `CircleCheck` icon (state is never color alone).
- What a choice will do shows on the record it affects before saving: a record that will be deleted is struck through in muted text with "Se va a borrar" in `text-destructive` (full contrast, no opacity fades).
- Decisions join the screen's single save action; undecided pairs stay for later.

### Search-as-you-type (combobox)

Used for picking a record from a large server-side set (e.g. "Tipo de gasto").

- Built on the shadcn/Base UI `Combobox` primitive, `h-10`, visible `<Label>`, keyboard-complete (arrows, Enter, Esc) with combobox/listbox roles.
- **Minimum query**: no popover until 3 characters; a muted helper ("Escribí al menos 3 letras") sits under the field until then. Its line stays reserved (hidden, not removed) while typing so the fields below don't jump; it collapses once a value is chosen. Requests are debounced (~250ms) and stale responses ignored.
- **Ordering** (server): exact match first, then prefix matches, then the rest.
- **Popover**: `bg-popover` surface with hairline ring, anchored to the whole field so its width matches the input. Options ≥40px tall on touch (`min-h-10`, `pointer-fine:min-h-8`); the matched substring is semibold. At most 8 options.
- **Secondary label**: when options come from different sources and the difference matters to the user, the less common one gets a small muted text label to the right; the default source gets none. Don't label a source the user can't see yet (Household Categories stay unlabelled while a Household has a single member; see Voice & copy, "Only claim what's true today").
- **Create option**: when free-form creation is allowed, the last option (after a hairline separator) is "Crear «texto»" with a `Plus` icon, shown only when no option already has an equivalent name.
- **States**: loading = 3 skeleton option rows; no results = muted "No encontramos «texto»"; error = inline icon + message + "Reintentar" ghost button; selected = input shows the name plus a clear (×) icon button with `aria-label`.
- **Validation**: a required combobox left empty reports through the form's `role="alert"` block, marks the field `aria-invalid` and moves focus to it.

### Async job status card

Used for work that runs in the background while the User keeps using the screen (e.g. reading an imported Statement).

- **Placement**: close to the control that started the job and above the data it will change. On Gastos: right under the page header on mobile (before the add form), at the head of the list column on desktop. One card per active job, stacked with `gap-2`, newest first. Nothing is rendered when there are no active jobs.
- **Anatomy**: a single compact row on a `bg-card` surface with a hairline ring (`rounded-xl`, `px-4 py-3`). A `size-4` state icon on the left, a one-line `text-sm font-medium` headline (truncated, so keep it short and put variable text like file names in the details), and `text-xs text-muted-foreground` details beneath it. Only an icon-only dismiss (`X`, with `aria-label`) sits on the right; a text action (`variant="outline"`) goes under the details, so it never squeezes the text at 390px. 40px touch targets that shrink on fine pointers.
- **States**: each is told by icon **and** text, never color alone.
  - *Running*: `LoaderCircle` spinning in `text-primary` (`motion-reduce:` static), a present-tense headline ("Leyendo tu resumen…") and what it works on (the file name, or "3 capturas" for screenshots read together). No actions. `role="status"`.
  - *Done*: `CircleCheck` in `text-primary`, the result as the headline ("Visa Galicia · cierre 28/11 · 23 gastos") and what else happened beneath, one line each ("Nuevo: …"). Dismissable. `role="status"`.
  - *Waiting for the User*: `LockKeyhole` in `text-primary`, a headline that says what's missing ("Tu PDF tiene contraseña"), the file name, then the input it needs inline (a labelled `h-10` field with the primary action beside it, "Abrir"). An error stays inline under the field (`CircleAlert`, `text-destructive`, `role="alert"`, field `aria-invalid`) and the field is cleared. Not dismissable. No live-region role on the card: it holds a form.
  - *Failed*: `CircleAlert` in `text-destructive`, "No pudimos importar el resumen", then the file name, the reason in plain words, and the way out ("Reintentar"). Dismissable. `role="alert"`.
  - *Done, needs a look*: like *Done*, but `TriangleAlert` in `text-warning` and, in `text-foreground` under the details, what's off and by how much ("Lo que leímos no suma lo mismo que el resumen." / "Faltan $ 1.000,00 y US$ 0,01."). `role="status"`.
  - *Undo*: a finished job that changed data offers "Deshacer" as a ghost text action in `text-destructive` under the details. It opens an alert dialog that says what goes and what stays, with "Cancelar" and a `variant="destructive"` "Sí, deshacer". While it runs, the button reads "Deshaciendo…". A failure shows inline in the dialog (`role="alert"`) and keeps it open.
  - *Several finished*: two or more finished jobs (done or failed) fold into one compact row ("3 importaciones listas", or "3 importaciones terminadas · 1 falló" with `CircleAlert` in `text-destructive`) with a "Ver"/"Ocultar" disclosure (`aria-expanded`) that unfolds their cards. Running and waiting jobs always stay as cards. A single finished job stays a card.
  - Lists in the details don't repeat themselves: summarize ("Visa BBVA (2 tarjetas)") instead of listing labels that read the same.
- **Usage limits**: a limit on starting jobs shows as one muted `text-xs` line under the control that starts them, only when it matters (2 or fewer left: "Te quedan 2 importaciones de PDF este mes"). At the limit the line says when it renews ("Llegaste al límite de este mes. Se renueva el 1/12.") and the control is disabled; the same words are never repeated in an error block. A page drop zone at the limit shows those words on its overlay instead of inviting the drop (`Ban` icon, muted dashed border) and swallows the drop.
- **Updates**: the client polls while a job runs (about every 3 s) and stops when none does. When a job finishes and changed data, the affected view reloads in place, without skeletons.
- **Entering**: `animate-in fade-in slide-in-from-bottom-2`, 200ms.

### File drop zone

Used where a screen takes files (e.g. Statements on Gastos). The whole page is the target, so there is no permanent drop box taking up room.

- **Trigger**: dragging *files* anywhere over the screen. Drags without files (selected text, links) do nothing. The overlay goes away when the drag leaves the window, on drop, or on Esc.
- **Overlay**: fixed over the whole viewport on `bg-background/80` with `backdrop-blur-sm`, inset `p-4` (`sm:p-6`). Inside, one area with a dashed `border-2 border-primary` on a faint `bg-primary/5`, `rounded-2xl`, centered content: a `size-8` `FileUp` icon in `text-primary` (no circle behind it), the action as a `text-lg font-semibold` headline ("Soltá el resumen para importarlo") and what it takes in `text-sm text-muted-foreground` ("PDF o capturas · hasta 5 archivos"). `fade-in` 150ms, `motion-reduce:` static. `role="status"`.
- **Validation**: files are checked before anything uploads (count, type, size). A refused drop shows the same inline `role="alert"` error as the picker, under the page header, naming the file and the way out, and starts nothing.
- **Picker parity**: the screen's import button opens a picker that accepts the same files (`multiple`). On touch screens the button is the only path; the drop zone needs no mobile layout.
- Conversions the server can't take (HEIC photos) happen in the browser before upload; the button reads "Subiendo…" meanwhile.

### States (every data view must design all of them)

- **Loading**: skeletons that match the final layout. No bare spinners for page-level loads.
- **Empty**: icon + one-line explanation + the primary action to fix it ("Cargá tu primer gasto").
- **Error**: inline message with icon, what happened, and a retry when possible. Page loads use `LoadError`: "No pudimos cargar …" and then why, told apart: no answer is the User's connection ("Revisá tu conexión y probá otra vez."), a failed answer is ours ("Algo falló de nuestro lado. Probá otra vez."). A job that failed gets its own screen state: `CircleAlert` in `text-destructive`, what happened, the reason, and "Reintentar".
- **Success**: brief inline confirmation; avoid toasts for things that are already visible on screen.

## Anti-patterns (reject in review)

- A single small card floating in the middle of a large empty dark canvas.
- Pure black (`#000`) or pure-grey (`oklch(x 0 0)`) surfaces.
- Browser default fonts (serif/Times) anywhere — means the font pipeline is broken.
- Every section wrapped in its own card; cards nested in cards.
- Colored icon-in-a-circle decorations, gratuitous gradients on text, emoji as UI.
- Hard-coded hex/rgb/oklch values or arbitrary `text-[13px]`-style values in components.
- Labels as placeholders, low-contrast grey-on-grey text, invisible focus.
- Mixing ARS and USD in one total.
- Layouts verified only at one viewport or one theme.
