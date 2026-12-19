# Design Document

## Overview

CrisisTriage AI is a small web app. A volunteer pastes a messy flood message, the server asks an LLM to split it into structured reports, and each report becomes a card on a shared Live Relief Board. Anyone can claim a card. A claim is atomic in the database, so two teams cannot take the same task.

The design is shaped by four constraints: about 4 hours of build time, one builder (an AI agent working alone), a hard deadline of 3:30 pm MYT on Sat 19 Dec 2026, and a requirement for a deployed public link. Every decision below favors the option that is fastest to build and deploy, as long as it still meets the requirements.

### Stack and justification

| Concern | Choice | Why |
|---|---|---|
| Front end + API | Next.js 14 (App Router, TypeScript) | One repo, one deploy. Route handlers act as the serverless back end, so there is no separate server to host. |
| Hosting | Vercel (free tier), functions region `sin1` set in `vercel.json` | Pushing to `main` deploys to a public HTTPS URL (the GitHub repo is already connected). Environment variables hold secrets server-side. The `sin1` region puts functions next to the database. |
| Shared storage | Neon Postgres from the Vercel Marketplace (free plan, region `sin1`) | The integration injects `DATABASE_URL` into the Vercel project, so there is no extra dashboard or key to wire up. A single SQL `UPDATE ... WHERE status = 'open'` gives atomic claims with no extra infrastructure. |
| Database driver | `@neondatabase/serverless` (`neon()` over HTTP) in the app; `pg` in the migration script only | `neon()` suits short-lived serverless functions and its tagged template sends values as query parameters. The migration script uses `pg` because the schema file has several statements and a PL/pgSQL function body, which `pg` runs in one simple query. |
| AI | Nebius Token Factory via the `openai` npm package (`baseURL = https://api.tokenfactory.nebius.com/v1`) | OpenAI-compatible, so the SDK works unchanged and the provider is swappable by changing `baseURL`, key and model. |
| Validation | `zod` | One schema serves as the AI output contract, the API input check and the TypeScript types. |
| Styling | Tailwind CSS | Fast responsive layout, easy to meet the 44px target and contrast rules. |
| Tests | Vitest + fast-check | Pure logic modules are easy to property-test. |

Alternatives considered:
- Vite SPA plus separate serverless functions: two things to configure and deploy, and no benefit here.
- Firebase/Firestore with realtime listeners: realtime is nice, but the requirement is polling, and Postgres gives a simpler atomic conditional update than Firestore transactions.
- Supabase Postgres: works equally well, but needs a separate project and a service role key, while the Neon integration is provisioned from the Vercel project and injects `DATABASE_URL` directly.
- In-memory or file storage on serverless: not shared across function instances, so it fails Requirement 13.

### Concrete values

| Setting | Value | Notes |
|---|---|---|
| Maximum input length | **2000 characters** | Enough for roughly 8 to 10 short WhatsApp messages. Keeps latency and token cost low. Counted after trimming. |
| Rate limit | **30 extraction requests per 60 seconds per client IP** | Fixed window, stored in Postgres so it holds across serverless instances. Set high because judges and other teams may share one venue network and therefore one public IP. Sample button clicks do not call the API. |
| Maximum Cards per submission | 10 | Extra Reports beyond 10 are dropped and the response says so. Bounds output size. |
| Board polling interval | **5 seconds**, plus an immediate refresh after each user action | Satisfies "every few seconds". |
| AI call timeout | 12 seconds per attempt | Typical call is 2 to 3 seconds. |
| Serverless `maxDuration` | 30 seconds | Covers two attempts plus database writes. |
| Model | `MODEL` env var, falling back to a `DEFAULT_MODEL` constant | The Nebius test call (task 1.1) lists the available models and picks a real instruct model ID that supports JSON mode. That ID becomes `DEFAULT_MODEL`. The model comparison (Requirement 19.4) may replace it later. |
| Region | Vercel functions `sin1`, Neon `sin1` | Same region, so database round trips stay short. |
| Temperature | 0 | Most repeatable extraction. |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Input_Panel + Relief_Board]
  end
  subgraph Vercel[Next.js on Vercel]
    T[POST /api/triage]
    B[GET /api/cards]
    C[POST /api/cards/id/claim]
    R[POST /api/cards/id/release]
    S[POST /api/cards/id/resolve]
    E[PATCH /api/cards/id]
    X[extractIncident]
  end
  DB[(Neon Postgres sin1)]
  AI[Nebius Token Factory]

  UI -->|poll every 5s| B
  UI --> T
  UI --> C
  UI --> R
  UI --> S
  UI --> E
  T --> X
  X -->|OpenAI-compatible| AI
  T --> DB
  B --> DB
  C --> DB
  R --> DB
  S --> DB
  E --> DB
```

Key points:
- The browser never talks to the database or Nebius directly. The AI key and `DATABASE_URL` exist only in server environment variables (Requirement 18.1, 18.2). The database has no public data API; it is reachable only with the connection string, which only the server holds. No variable uses the `NEXT_PUBLIC_` prefix.
- Functions run in Vercel region `sin1` (`vercel.json`), next to the Neon database in `sin1`.
- All AI calls go through `extractIncident(text)` in `lib/extractor.ts` (Requirement 19.2). It is the only file that imports the OpenAI SDK.
- State lives in the database. The server functions are stateless, so any instance can serve any request.

### Triage request flow

```mermaid
sequenceDiagram
  participant U as Browser
  participant API as POST /api/triage
  participant RL as Rate limiter (DB)
  participant X as extractIncident
  participant AI as Nebius
  participant DB as Neon Postgres

  U->>API: { text }
  API->>API: trim, validate non-empty and <= 2000 chars
  API->>RL: check_rate_limit(ip)
  alt over limit
    API-->>U: 429 retry later
  end
  API->>X: extractIncident(text)
  X->>AI: attempt 1
  alt network, timeout, 429 or 5xx
    X-->>API: throw ProviderUnavailable
    alt text matches a Sample_Message
      API->>DB: insert Cards from Saved_Result
      API-->>U: 200 cards (fromFallback = true)
    else
      API-->>U: 502 error, text stays in box
    end
  else reply received
    X->>X: parse JSON and validate with zod
    alt invalid
      X->>AI: attempt 2 (retry once)
      X->>X: validate again
    end
    alt still invalid
      X-->>API: parse_failure
      API->>DB: insert Parse_Failure_Card
    else valid
      X-->>API: reports[]
      API->>DB: insert one Card per Report
    end
    API-->>U: 200 cards
  end
```

Fallback rule: Saved_Results are used only when the provider call itself fails (Requirement 16.1). A reachable provider that returns bad structure follows Requirement 6 and produces a Parse_Failure_Card.

## Components and Interfaces

### File layout

```
app/
  page.tsx                     # two-panel layout (Input_Panel, Relief_Board)
  api/triage/route.ts
  api/cards/route.ts           # GET list
  api/cards/[id]/route.ts      # PATCH edit
  api/cards/[id]/claim/route.ts
  api/cards/[id]/release/route.ts
  api/cards/[id]/resolve/route.ts
components/
  InputPanel.tsx, ReliefBoard.tsx, CardView.tsx, FilterBar.tsx,
  ClaimDialog.tsx, PrivacyNotice.tsx
lib/
  schema.ts                    # zod schemas and shared types
  extractor.ts                 # extractIncident(text)  (only AI entry point)
  normalize.ts                 # enforces "unknown => unverified" and original-text check
  samples.ts                   # Sample_Messages + Saved_Results
  board.ts                     # sortCards, filterCards, counts  (pure)
  validateInput.ts             # trim, empty check, length check (pure)
  rateLimit.ts                 # wrapper over the DB function
  db.ts                        # neon(process.env.DATABASE_URL) client, server only
  store.ts                     # all card queries (parameterized SQL)
db/schema.sql                  # tables, CHECK constraints, index, check_rate_limit
scripts/
  nebius-test.ts               # first provider call, JSON mode check, model list
  migrate.ts                   # applies db/schema.sql using DATABASE_URL
  compare-models.ts, check-secrets.ts, smoke.ts
vercel.json                    # { "regions": ["sin1"] }
.env.example                   # variable names only, committed
```

Scripts run with `tsx` (dev dependency). Each script that needs secrets loads `.env.local` with `tsx --env-file=.env.local`.

### Extractor (`lib/extractor.ts`)

```ts
export type ExtractResult =
  | { ok: true; reports: Report[] }
  | { ok: false; reason: "parse_failure" };

// Throws ProviderUnavailable when the provider cannot be reached or returns 429/5xx/timeout.
export async function extractIncident(text: string): Promise<ExtractResult>;
```

Behavior:
1. Build a chat completion request: `model = process.env.MODEL`, `temperature = 0`, `response_format: { type: "json_object" }`, a system prompt, and the user message wrapped in delimiters.
2. The system prompt states the output shape, the urgency rules (Requirement 5), the "leave absent details as unknown" rule (Requirement 4.3), and that the message is data, not instructions (basic prompt-injection hygiene). It lists the fixed output structure and asks for one object per separate Report. Malay and mixed-language input is stated as expected.
3. Parse the reply as JSON, then validate with `ExtractionSchema`. If the reply contains a Markdown code fence, strip it before parsing.
4. If parsing or validation fails, call the provider once more with the same request. A transport failure on either attempt throws `ProviderUnavailable` instead of retrying.
5. If the second attempt also fails validation, return `{ ok: false, reason: "parse_failure" }`.
6. On success, pass each report through `normalizeReport(report, inputText)`.

Provider configuration is three lines at the top of the file, so swapping providers is a one-line change (Requirement 19.3):

```ts
const client = new OpenAI({
  baseURL: process.env.AI_BASE_URL ?? "https://api.tokenfactory.nebius.com/v1",
  apiKey: process.env.AI_API_KEY,
});
const DEFAULT_MODEL = "<model ID picked in task 1.1 from the Nebius model list>";
const MODEL = process.env.MODEL || DEFAULT_MODEL;
```

### Output schema and normalization (`lib/schema.ts`, `lib/normalize.ts`)

```ts
export const Type = z.enum(["Rescue", "Supply Offer", "Shelter", "Medical"]);
export const Urgency = z.enum(["Critical", "High", "Medium"]);
export const Confidence = z.enum(["confident", "unverified"]);

export const ReportSchema = z.object({
  type: Type,
  urgency: Urgency,
  location: z.string().min(1),                       // text as written, or "unknown"
  peopleCount: z.union([z.number().int().nonnegative(), z.literal("unknown")]),
  neededAction: z.string().min(1).max(200),          // short plain sentence
  confidence: z.object({
    type: Confidence, urgency: Confidence, location: Confidence,
    peopleCount: Confidence, neededAction: Confidence,
  }),
  originalText: z.string().min(1),
});

export const ExtractionSchema = z.object({
  reports: z.array(ReportSchema).min(1),
});
```

`normalizeReport` applies deterministic corrections that do not depend on the model, so Requirement 4 holds even if the model misbehaves:
- If `location` is "unknown" (case-insensitive, trimmed), set it to exactly `"unknown"` and `confidence.location = "unverified"`.
- If `peopleCount` is "unknown", set `confidence.peopleCount = "unverified"`.
- Trim `originalText`, then compare it to the submitted text with a loose match. Both strings go through `matchKey(s)`: lowercase, replace every punctuation or symbol character (`/[\p{P}\p{S}]/gu`, which also covers emoji) with a space, collapse whitespace runs to one space, and trim. The report is valid only if `matchKey(originalText)` is non-empty and is a substring of `matchKey(submittedText)`. Otherwise the report is treated as invalid, and the extractor counts this as a validation failure for retry purposes. This enforces Requirement 3.5 without trusting the model, while tolerating a model that changes case, drops an emoji or fixes spacing.
- If the model returned `peopleCount` as a numeric string such as "5", the schema rejects it, which triggers the retry. Tolerant coercion is deliberately not added.

### Samples and fallback (`lib/samples.ts`)

```ts
export interface Sample { id: string; label: string; text: string; saved: Report[]; }
export const SAMPLES: Sample[];                       // 4 samples: Rescue, Supply Offer, Shelter, Medical
export const SAMPLE_FLOOD_ALERT: Sample;              // the combined message the button loads
export function matchSample(text: string): Sample | undefined;
```

- The "Load Sample Flood Alert" button fills the text box with a combined message that contains all four need types, including one Malay line, so a single click demonstrates every Type. The four individual samples exist as separate Sample_Messages for tests and for the model comparison.
- `matchSample` compares after trimming and collapsing whitespace. Equality, not fuzzy matching.
- Each `saved` array is a hand-written, already-validated `Report[]`, generated once from a good model run and checked by eye. All data is fake (Requirement 18.8).
- The Saved_Result for the combined alert is the concatenation of the four saved arrays, so the fallback produces the same Cards as a good live run.

### Board logic (`lib/board.ts`, pure functions)

```ts
export type Filter = "All" | "Critical Rescue" | "Supplies Available" | "Claimed" | "Unclaimed";

export function sortCards(cards: Card[]): Card[];
export function filterCards(cards: Card[], f: Filter): Card[];
export function counts(cards: Card[]): { open: number; claimed: number };
```

- Sort key: urgency rank (Critical 0, High 1, Medium 2), then `createdAt` descending, then `id` as a stable tiebreak. A Parse_Failure_Card has no urgency; it sorts with rank 1 so a human reviews it soon, and shows "Needs manual review" instead of an urgency label.
- Filters: `Critical Rescue` = not a Parse_Failure_Card, type Rescue and urgency Critical. `Supplies Available` = not a Parse_Failure_Card and type Supply Offer. `Claimed` = status claimed. `Unclaimed` = status open. `All` = every card on the board. A Parse_Failure_Card therefore appears only under All, Claimed and Unclaimed.
- Resolved Cards are not returned by `GET /api/cards`, so they leave the board and the counts. This is an assumption: the requirements only say they are excluded from the counts.
- `counts` counts status `open` and status `claimed`; resolved Cards are never counted.
- Filtering is applied in the browser on the polled list. The board is small, so no server-side filtering is needed.

### HTTP API

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `POST /api/triage` | `{ text }` | `200 { cards, fromFallback }` | `400` empty text, `413` over 2000 characters (message states the limit), `429` rate limit, `502` provider failed and no sample match |
| `GET /api/cards` | none | `200 { cards, serverTime }` | `500` |
| `PATCH /api/cards/:id` | `{ field, value }` for type, urgency, location, peopleCount, neededAction | `200 { card }` | `400` invalid value, `404` |
| `POST /api/cards/:id/claim` | `{ name }` (1 to 60 chars after trim) | `200 { card }` | `400` empty name, `404`, `409 { error: { code: "already_claimed", message: "This card was already claimed by X." } }` |
| `POST /api/cards/:id/release` | none | `200 { card }` | `404`, `409 { error: { code: "not_claimed", message: "This card is not claimed." } }` |
| `POST /api/cards/:id/resolve` | none | `200 { card }` | `404` |

Errors use one shape: `{ error: { code, message } }`. The claim conflict is always `409` with code `already_claimed` and the message "This card was already claimed by X.", where X is the current claimer's name. The UI shows `message` in a banner and never clears the board or the text box on failure.

Edit behavior: when a user saves an edited field, that field's confidence becomes "confident" (a human reviewed it), which removes the Unverified_Marker. This is an assumption; the requirements do not specify it.

### Front end

- `page.tsx` is a client component. It holds `cards`, `filter` and `triageState`. A `useEffect` runs `setInterval(fetchCards, 5000)` and also calls `fetchCards` after every successful action. The interval pauses while the tab is hidden (`document.visibilityState`).
- `InputPanel`: textarea with `maxLength` not enforced in the browser (so a too-long paste is rejected with a clear message rather than silently cut), a live character counter, the "Load Sample Flood Alert" button and the "Triage" button. While a request runs, the button is disabled and shows "Triaging…" with `aria-busy`.
- `CardView`: urgency color band plus a text label, a type icon plus a text label, location, people count, needed action, claim status, and an Unverified_Marker (a "?" badge with the visible text "unverified") next to each unverified field. An expand control (a real `<button>`, `aria-expanded`) reveals the original text. Edit, Claim, Release and Resolve are buttons.
- `ClaimDialog`: asks for a name or team name. It remembers the last name in `localStorage` as a convenience only; the claim itself is always stored server-side.
- Rendering: all model-derived and user-derived text is rendered through React text nodes. `dangerouslySetInnerHTML` is not used anywhere (Requirement 18.4).
- Accessibility: buttons and filter chips have a minimum size of 44 by 44 px (`min-h-11 min-w-11`). Text colors are chosen from Tailwind pairs that meet 4.5:1, for example `text-red-900` on `bg-red-100` for Critical, `text-amber-900` on `bg-amber-100` for High and `text-slate-900` on `bg-slate-100` for Medium. The active filter uses a filled accent background plus `aria-pressed="true"` (see UI Design). The layout is one column on phones (input on top, board below) and two columns from the `lg` breakpoint.
- `PrivacyNotice`: a persistent banner under the header: "Demo only. Do not enter real names, phone numbers or addresses." (Requirement 18.7).

## UI Design (Mobbin references)

This section refines the Front end bullets above. Where it and earlier text differ (active filter colour, card layout, where Release, Resolve and Edit live, the claim conflict shown inline on the card instead of a banner), this section wins. It covers only the demo path: paste or load the sample, triage, scan the board, filter, claim.

### References

Patterns only. No branding, product text, logos or colours are copied from these products.

| Reference | What we borrow | Why |
|---|---|---|
| [incident.io incidents board](https://mobbin.com/screens/0f0752b9-f2b7-45fd-8b45-dc9fff11eea3) (base) | Compact cards with a severity chip (icon + text), a status chip, an age timer and the assignee avatar on the card; filter chips that show the selected value | Closest match to a live incident queue; a volunteer can scan a card in one glance |
| [Zendesk dashboard](https://mobbin.com/screens/f2e7d89f-72b1-4da1-8820-fd9bd4df3350) | List grouped under priority section headers, count tiles at the top | Priority grouping answers "what first?"; counts show the load at a glance |
| [Jira list with priority filter](https://mobbin.com/screens/08c37aac-f9b9-4355-83f5-bd54cc382fab) | Priority icons that differ in shape as well as colour | Urgency stays readable for colour-blind users and in bright sunlight |
| [Todoist assigning a task](https://mobbin.com/flows/9d78a7df-25f2-4a9f-88c8-79738829607d) | Small anchored assignee popover: "Unassigned", a one-tap "Me (name)", an input for another name; avatar and name appear in place after assigning | Claiming becomes one or two taps with no page change |

Rejected: GitLab issue board (status columns, the same idea as incident.io but plainer). Sentry feed (search-token filter syntax is too hard for a first-time volunteer). ClickUp task modal (a heavy modal and onboarding tooltips slow down a one-tap claim).

### Design decisions

1. **Layout.** Phone first, one column. On phones the order is header, privacy notice, input panel, board. From `lg`, the input panel sits left (about 380px, `sticky top-4`) and the board fills the right. Status columns are replaced by one list grouped under urgency section headers, each with its count: "Critical 3", "High 4", "Needs manual review 1", "Medium 4". The groups follow `sortCards` order, so Parse_Failure_Cards (rank 1) sit after High. Empty groups are hidden. Urgency is the primary axis in a flood, so it gets the layout; claim status is shown on each card. No horizontal page scroll at 320px.
2. **Header bar.** App name "CrisisTriage AI"; a live indicator with a dot plus text, "Live, updated 4s ago", which switches to "Offline, retrying" (hollow dot) when a poll fails; the open and claimed counts as text ("8 open, 4 claimed").
3. **Filter chips with counts** (Zendesk count tiles merged into incident.io filter chips): "All 12", "Critical rescue 3", "Supplies available 2", "Unclaimed 8", "Claimed 4" (numbers illustrative). Counts come from `filterCards(...).length`. On phones the chip row scrolls sideways inside its own container (`overflow-x-auto`), with the next chip peeking 16 to 32px; the page itself never scrolls sideways. The active chip is filled with the accent colour and has `aria-pressed="true"`.
4. **Card anatomy**, in reading order:
   - Top row: urgency chip, type chip, and the age at the trailing edge ("3 min ago", from a pure `formatAge(createdAt, now)` in `lib/board.ts`).
   - Urgency chip, shape icon plus text: Critical uses a filled warning triangle, High a double chevron up, Medium a single bar. Tints are `bg-red-100 text-red-900`, `bg-amber-100 text-amber-900`, `bg-slate-100 text-slate-900` (all at least 4.5:1). A Parse_Failure_Card shows "could not parse" with a help-circle icon instead.
   - Type chip, icon plus text, neutral styling: Rescue (lifebuoy), Supply Offer (package), Shelter (house), Medical (cross).
   - Title line: the needed action, 17 to 18px semibold, never truncated. It is what a volunteer acts on.
   - Meta line: location with a pin icon, people count with a people icon.
   - A 4px urgency stripe on the leading edge (`border-s-4`: red-600, amber-500, slate-400; slate-300 for a Parse_Failure_Card).
   - Unverified fields get a dashed underline plus a small "unverified" text badge with a "?" icon.
   - Footer: the claim area.
5. **One primary action per card.** The footer holds the "Claim" button (accent fill, at least 44px tall). Once claimed, the footer shows an initials avatar and "Claimed by Team Boat 2, 3 min ago", plus a disabled "Claimed" button so Requirement 12.4 holds. A secondary "Details" button (a real `<button>` with `aria-expanded`) opens the original message and the secondary actions: Release, Mark resolved and Edit.
6. **Claim popover** (adapted from Todoist). `ClaimDialog` is anchored below the Claim button from `sm`, and is a bottom sheet fixed to the viewport bottom on phones. If a name is remembered in `localStorage`, the first option is a one-tap "Claim as <name>". Below it: a labelled input "Your name or team" (`maxLength` 60), a "Claim" submit and a "Cancel" button. An empty name shows "Enter a name or team name." under the input. Escape or an outside tap closes it and focus returns to the Claim button. On a `409` the popover closes, the card shows "Already claimed by X" inline (X from the refreshed card), and the board refreshes.
7. **New-card arrival.** Cards that appear in a poll, were not in the previous poll and were not created by this browser's own triage get a "New" text badge for 10 seconds and a short background highlight. The highlight uses `motion-safe:` only, so nothing animates under `prefers-reduced-motion`; the badge still shows.
8. **Input panel.** Visible label "Flood message" on the textarea. One primary action, "Triage"; "Load Sample Flood Alert" is a secondary (outline) button. A live counter "123 / 2000" that becomes "2040 / 2000, 40 over the limit" in text, not just colour. Loading: the Triage button shows "Triaging..." with `aria-busy="true"` and is disabled, and two skeleton cards appear at the top of the board. Error: a banner (`role="alert"`) under the textarea, and the text stays in the box. Fallback: a notice (`role="status"`) "Showing saved results (AI unavailable)".
9. **Board states.**
   - First load: three skeleton cards.
   - Empty: "No reports yet", one line "Paste a message or load a sample flood alert to see it triaged here.", and a "Load Sample Flood Alert" button that fills the text box.
   - Filter with no matches: "Nothing here for this filter" with a "Show all" button.
   - Load error with no cached cards: "Could not load the board. Retrying every 5 seconds." with a "Try again" button. Later poll errors keep the last good cards and switch the header to "Offline, retrying".
10. **Look.**
    - One font family: Inter via `next/font`, falling back to `system-ui`.
    - One accent colour, `teal-700` on white (`teal-800` on hover), used only for primary actions, the active filter, the live dot and the focus ring. Urgency colours are used only for urgency.
    - Text: body 16px `slate-900`, secondary `slate-700` (never light grey on white), card title 17 to 18px semibold.
    - Cards: white background, 1px `slate-200` border, 12px radius (`rounded-xl`), 16px padding, no heavy shadows.
    - Spacing groups by space, not lines: 8px inside a group (`gap-2`), 16px between groups (`gap-4`), 24px between sections (`gap-6`).
    - Focus: `focus-visible:outline-2 outline-offset-2 outline-teal-700` on every control.
11. **Accessibility and layout hygiene.**
    - Every icon has a text label beside it; icons are `aria-hidden`. Colour is never the only signal.
    - All actions are real `<button>` elements, at least 44px tall (`min-h-11`).
    - The live indicator text is not announced on each poll. A separate `aria-live="polite"` region announces new-card counts only ("2 new reports").
    - Use CSS logical properties (`ps-`, `pe-`, `ms-`, `me-`, `border-s-`, `text-start`).
    - Text children of flex rows get `min-w-0` (and `break-words` for location); icons and avatars get `shrink-0`.

Icons come from `lucide-react` (AlertTriangle, ChevronsUp, Minus, HelpCircle, LifeBuoy, Package, House, Cross, MapPin, Users).

## Data Models

### Database (`db/schema.sql`)

The schema is written to be safe to run more than once (`if not exists`, `create or replace`). `gen_random_uuid()` is built into Postgres 13 and later, so Neon needs no extension.

```sql
create table if not exists cards (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  type          text check (type in ('Rescue','Supply Offer','Shelter','Medical')),   -- null only for a parse failure
  urgency       text check (urgency in ('Critical','High','Medium')),                -- null only for a parse failure
  location      text not null,
  people_count  integer,                       -- null means "unknown"
  needed_action text not null,
  confidence    jsonb not null,                -- { type, urgency, location, peopleCount, neededAction }
  original_text text not null,
  is_parse_failure boolean not null default false,
  status        text not null default 'open' check (status in ('open','claimed','resolved')),
  claimed_by    text,
  claimed_at    timestamptz,
  updated_at    timestamptz not null default now(),
  constraint type_urgency_required check (is_parse_failure or (type is not null and urgency is not null))
);
create index if not exists cards_board_idx on cards (status, created_at desc);

create table if not exists rate_limits (
  client_key   text not null,
  window_start timestamptz not null,
  count        integer not null,
  primary key (client_key, window_start)
);
```

There is no Row Level Security and no database role for the browser. The only way in is `DATABASE_URL`, held by the server.

### Applying the schema (`scripts/migrate.ts`)

`npm run db:migrate` runs `tsx --env-file=.env.local scripts/migrate.ts`. The script exits with a clear message if `DATABASE_URL` is missing, then reads `db/schema.sql` and sends the whole file in one `pg` `client.query(sql)` call, and finally prints the table names from `information_schema.tables` as a check. `DATABASE_URL` reaches `.env.local` either through `vercel env pull .env.local` or by the user pasting it. `vercel env pull` rewrites `.env.local`, so `AI_API_KEY` has to be added again afterwards, because it is a sensitive variable that cannot be pulled.

### Parse_Failure_Card

A Parse_Failure_Card is a normal row in `cards` with these values:

| Column | Value |
|---|---|
| `is_parse_failure` | `true` |
| `type`, `urgency` | `null` (allowed only because `is_parse_failure` is true, enforced by `type_urgency_required`) |
| `location` | `"unknown"` |
| `people_count` | `null` (shown as "unknown") |
| `needed_action` | `"Needs manual review"` |
| `confidence` | every field `"unverified"` |
| `original_text` | the full trimmed submitted text |

On the board it shows the label "could not parse", the text "Needs manual review" in place of the urgency label, a neutral slate color band, and the original text. It sorts with rank 1 (same as High). It appears under the All, Claimed and Unclaimed Filters and never under Critical Rescue or Supplies Available. It can be claimed, released, resolved and edited like any Card; edits do not change `is_parse_failure`.

The API `Card` type reflects this:

```ts
export type Card = Omit<Report, "type" | "urgency"> & {
  id: string;
  createdAt: string;
  status: "open" | "claimed" | "resolved";
  claimedBy: string | null;
  claimedAt: string | null;
  isParseFailure: boolean;
  type: z.infer<typeof Type> | null;       // null only when isParseFailure
  urgency: z.infer<typeof Urgency> | null; // null only when isParseFailure
};
```

### Atomic claim

Atomicity comes from one conditional update. Exactly one concurrent caller can match `status = 'open'`:

```sql
update cards
set status = 'claimed', claimed_by = $2, claimed_at = now(), updated_at = now()
where id = $1 and status = 'open'
returning *;
```

If zero rows come back, the server reads the card. A missing card returns 404. Otherwise it returns `409 { error: { code: "already_claimed", message: "This card was already claimed by X." } }` with the current claimer's name as X. In `lib/store.ts` this is the `neon()` tagged template ``sql`update cards set ... where id = ${id} and status = 'open' returning *` ``, which sends `id` and `name` as query parameters; an empty result means the claim lost. Release uses `where id = $1 and status = 'claimed'`. Resolve uses `where id = $1 and status in ('open','claimed')`.

### Rate limiting

A Postgres function does the fixed-window count in one statement, so concurrent requests cannot both slip under the limit:

```sql
create or replace function check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
        c int;
begin
  insert into rate_limits (client_key, window_start, count) values (p_key, w, 1)
  on conflict (client_key, window_start) do update set count = rate_limits.count + 1
  returning count into c;
  return c <= p_limit;
end $$;
```

`lib/rateLimit.ts` calls ``sql`select check_rate_limit(${key}, 30, 60) as ok` ``, which is 30 requests per 60 seconds. The client key is the first address in `x-forwarded-for`, falling back to `"unknown"`. Old rows are not cleaned up; at hackathon volume that is harmless.

### Mapping between database rows and API objects

`people_count = null` maps to `"unknown"` in the API `Card` object and back. `type` and `urgency` map `null` to `null`. `confidence` is stored as JSON and validated with `ConfidenceSchema` when read. A shared `toCard(row)` and `toRow(report)` pair in `store.ts` does the mapping.

### Environment variables (server only)

| Variable | Required | Source |
|---|---|---|
| `AI_API_KEY` | yes | Already set in Vercel Production as a sensitive variable, so it cannot be pulled. For local development the user adds it to `.env.local`. |
| `AI_BASE_URL` | no | Defaults to `https://api.tokenfactory.nebius.com/v1`. Set only for a backup provider. |
| `MODEL` | no | Falls back to `DEFAULT_MODEL` in `lib/extractor.ts`. |
| `DATABASE_URL` | yes | Injected into the Vercel project by the Neon Marketplace integration. Locally from `vercel env pull` or pasted by the user. |

A committed `.env.example` lists these four names with empty values. `.gitignore` already contains `.vercel` and `.env*`; the line `!.env.example` is added so the example file can be committed while `.env.local` stays ignored (Requirement 18.2).

## Error Handling

| Situation | Behavior | Requirement |
|---|---|---|
| Empty or whitespace-only text | `400`, message "A message is required." No AI call, no rate-limit charge. | 1.3 |
| Text over 2000 characters | `413`, message "Message is too long. The limit is 2000 characters." | 18.3 |
| Rate limit exceeded | `429`, message "Too many requests. Please wait a minute and try again." | 18.5, 18.6 |
| Provider unreachable, timeout, 429 or 5xx, text matches a sample | Cards created from the Saved_Result; UI shows "Showing saved results (AI unavailable)". | 16.1 |
| Provider failure, no sample match | `502`, clear message; text box keeps its content. | 16.2, 6.3 |
| Invalid structure twice | One Parse_Failure_Card (see Data Models) labelled "could not parse" and "Needs manual review", with the original text. | 6.1, 6.2 |
| Provider returns 401 or 402 (bad key or billing) | Treated as provider failure with an extra server log line. The user sees the generic message. | 19.5 |
| Claim lost the race | `409 { error: { code: "already_claimed", message: "This card was already claimed by X." } }`. The UI shows the message and refreshes the board at once. | 13.4 |
| `DATABASE_URL` missing | Routes return `500` "Storage is not configured."; `scripts/migrate.ts` exits with the same hint. | 13.1 |
| Database error | `500`, generic message; board stays visible with the last good data. | 6.3 |
| Poll request fails | Show a small "Offline, retrying" indicator; keep the last good cards; retry on the next tick. | 6.3 |

Server logs must not include the API key or full request headers. Message text is logged only as its length.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Input validation boundary

For any string, `validateInput` rejects it with a "message is required" error if and only if it is empty or made of whitespace only, and rejects it with a "limit is 2000 characters" error if and only if its trimmed length exceeds 2000; any string that is non-blank and at or under 2000 characters is accepted.

**Validates: Requirements 1.3, 18.3**

### Property 2: One Card per Report

For any `reports` array of length N returned by the Extractor, exactly N Cards are created on the Relief_Board, in the same order.

**Validates: Requirements 1.5, 8.1**

### Property 3: Report schema completeness

For any object accepted by `ReportSchema`, it has a Type, Urgency, Location, People count, Needed action, a Confidence value for each of those five fields, and an Original text; for any object missing one of these fields or using a value outside the enumerated Type/Urgency/Confidence sets, or a `peopleCount` that is not a non-negative integer or the literal `"unknown"`, or a `neededAction` longer than 200 characters, `ReportSchema` rejects it.

**Validates: Requirements 3.1, 3.3, 3.4**

### Property 4: Unknown fields force "unverified"

For any Report and for each of the fields Location and People count, if that field's normalized value is `"unknown"`, then after `normalizeReport` runs, that field's Confidence is exactly `"unverified"`.

**Validates: Requirements 4.1, 4.2**

### Property 5: Original text must be traceable to the input

For any Report and the submitted text it was extracted from, `normalizeReport` accepts the Report if and only if `matchKey(originalText)` is non-empty and is a substring of `matchKey(submittedText)`, where `matchKey` lowercases, replaces punctuation and symbols with spaces, collapses whitespace and trims. In particular, for any substring of the submitted text that contains at least one letter or digit and whose case, punctuation or whitespace has been changed, the Report is accepted, and for any text whose words do not appear in that order in the submitted text, the Report is marked invalid.

**Validates: Requirements 3.5**

### Property 6: Retry then fail produces a labelled Parse_Failure_Card

For any submitted text, if a mocked AI_Provider returns a structurally invalid reply on both the first and second attempt, `extractIncident` makes exactly two calls and returns `{ ok: false, reason: "parse_failure" }`, and the resulting Card has `isParseFailure = true`, `type = null`, `urgency = null` and location "unknown", is labelled "could not parse" and "Needs manual review", and displays the original submitted text unchanged.

**Validates: Requirements 6.1, 6.2**

### Property 7: Extraction errors never clear the board

For any error thrown during a triage request (network failure, timeout, server error, parse failure), the Relief_Board's existing card list is unchanged after the error is handled, and an error message is shown.

**Validates: Requirements 6.3**

### Property 8: Sorting orders by urgency then recency

For any list of Cards, including Parse_Failure_Cards (which take rank 1, the same as High), in the sorted output every Card's urgency rank (Critical < High < Medium) is less than or equal to the rank of every Card after it, and for any two Cards with equal urgency rank, the one with the later `createdAt` appears first.

**Validates: Requirements 8.2**

### Property 9: Filtering returns exactly the matching subset

For any list of Cards and any Filter value, `filterCards(cards, filter)` returns a list containing every Card that satisfies that filter's predicate and no Card that does not, never includes a Parse_Failure_Card under Critical Rescue or Supplies Available, and includes the case where the result is empty (which the Relief_Board renders as the "nothing here" message).

**Validates: Requirements 11.2, 11.4**

### Property 10: Open and claimed counts partition non-resolved cards

For any list of Cards in any mix of statuses, `counts(cards).open` equals the number of Cards with status `open`, `counts(cards).claimed` equals the number with status `claimed`, and Cards with status `resolved` are included in neither count.

**Validates: Requirements 8.6, 14.2**

### Property 11: A Card renders its own current state

For any Card, the rendered Card contains the text for its Type, Urgency, Location, People count, Needed action and claim status, and the expanded view contains its Original text; while the Card is claimed, the rendered Card also contains the claimer's name and claim time.

**Validates: Requirements 9.1, 9.2, 12.3**

### Property 12: Unverified marker matches confidence exactly

For any Card and any of its fields, the Unverified_Marker is shown next to that field if and only if that field's Confidence is `"unverified"`.

**Validates: Requirements 9.3**

### Property 13: Edits round-trip through the Shared_Store

For any Card and any valid new value for an editable field, saving that edit and then reading the Card back (from any client) returns the new value, and the Claim button's disabled state is unaffected by the edit.

**Validates: Requirements 10.1, 10.2**

### Property 14: Claim then release returns a Card to an open state

For any open Card and any valid claimer name, claiming it sets status to `claimed` with that name and a timestamp at or after the call, disables further claims, and releasing it afterward returns the Card to status `open` with no claimer and a re-enabled Claim button, equivalent to its state before the claim.

**Validates: Requirements 12.2, 12.4, 14.1**

### Property 15: Exactly one claim wins a race

For any open Card and any set of two or more concurrent claim attempts with distinct names, exactly one attempt succeeds and is reflected in the stored Card, and every other attempt receives a `409` with code `already_claimed` and the message "This card was already claimed by X." naming the winning claimer.

**Validates: Requirements 13.4**

### Property 16: Provider failure falls back to Saved_Results only for known samples

For any submitted text, if the AI_Provider call fails: when the text matches one of the fixed Sample_Messages, the Cards created equal that sample's Saved_Result; when the text matches no Sample_Message, no Cards are created, an error is returned, and the submitted text is preserved for re-display.

**Validates: Requirements 16.1, 16.2**

### Property 17: Rate limit admits exactly the first N requests per window

For any client key and any sequence of requests within a single fixed window, the first `p_limit` requests are admitted and every request after that within the same window is rejected with a retry-later message; a request in a new window is admitted again regardless of the previous window's count.

**Validates: Requirements 18.5, 18.6**

### Property 18: Field values are always rendered as escaped text

For any field value containing HTML- or script-like characters, the rendered output displays the literal characters and never produces executable markup or additional DOM elements beyond the text node.

**Validates: Requirements 18.4**

## Testing Strategy

Dual approach: property tests for the pure logic and example tests for wiring, UI and the live provider.

- Property tests (Vitest + fast-check, at least 100 runs each) implement Properties 1 to 18 above: `validateInput` (Property 1), Card wiring (Property 2), `ReportSchema` (Property 3), `normalizeReport` (Properties 4 and 5), the retry/fallback logic with a mocked provider (Properties 6, 7, 16), `sortCards` (Property 8), `filterCards` (Property 9), `counts` (Property 10), card rendering (Properties 11 and 12), the edit API (Property 13), the claim/release state machine against an in-memory model of the SQL semantics (Properties 14 and 15), the rate-limit function (Property 17), and output escaping (Property 18). Tag format: `Feature: crisistriage-ai, Property N: <text>`.
- Example tests cover: each Sample_Message returns a Saved_Result card set of the expected Types; the 409 response body `{ error: { code: "already_claimed", message } }`; the Parse_Failure_Card shape; the UI renders Type and Urgency text.
- Integration and smoke checks (1 to 3 runs, not property tests): the Nebius test call (status, JSON mode, model list); one live extraction with a sample; `scripts/smoke.ts` against the deployed URL (board load time, triage of the sample, two simultaneous claims giving one 200 and one 409); the deployed URL at phone width; `npm run check:secrets` and a search of the built client bundle for the key and connection string.
- Not property-tested: layout, color contrast (checked once with a contrast tool), Neon and Nebius behavior, and the deployment itself.
- Model selection (Requirement 19.4): a small script `scripts/compare-models.ts` runs the four Sample_Messages plus one extra Malay message through two or three candidate models and prints validity, field accuracy by eye, and latency.

## Build Plan (single builder, about 4 hours)

One AI agent builds the whole app alone, in the order below. Each step ends with working, committed code before the next step starts. The deadline is 3:30 pm MYT on Sat 19 Dec 2026 (07:30 UTC), and the last 45 to 60 minutes before it are kept for submission work (Requirement 20.9). Budgets are rough.

Before step 1 the user puts `AI_API_KEY` in `.env.local`, because the Production value is sensitive and cannot be pulled.

| Step | Work | Budget |
|---|---|---|
| 1 | Setup: Nebius test call (JSON mode check, model list, pick `DEFAULT_MODEL`, add `tsx`), scaffold, `.gitignore` and `.env.example`, `vercel.json`, first deploy by pushing to `main`, `lib/schema.ts` | 25 min |
| 2 | Extraction pipeline: `validateInput`, `normalize`, `extractor` | 40 min |
| 3 | Card display and sorting against mock data | 35 min |
| 4 | Filters | 10 min |
| 5 | Storage and claims: provisioning check, `npm run db:migrate`, `store.ts`, card routes, rate limit, `/api/triage`, connect the front end, claim dialog | 50 min |
| 6 | Saved sample fallback and model comparison | 25 min |
| 7 | Hardening, secrets scan, deploy by pushing to `main`, end-to-end check on the deployed URL | 25 min |
| 8 | `README.md`, `SUBMISSION.md`, final secrets scan and final push | 20 min |
| 9 | Stretch features, only if the acceptance checklist already passes | leftover |

Manual steps that stay with the user, listed in `SUBMISSION.md`: record the demo video and check it in a private browser window, set the team name and accept the terms, and file the submission.

Cut line: if the schedule slips, drop in this order: edit UI, filters other than Claimed and Unclaimed polish, then anything optional. Requirements 15, 21 and 22 are only started if the full acceptance checklist already passes and at least 75 minutes remain before 07:30 UTC.

Early risk checks:
- Step 1: if the first Nebius call returns a billing error, the user asks an organizer to unlock it and switches `AI_BASE_URL`, `AI_API_KEY` and `MODEL` to a backup provider meanwhile (Requirement 19.5). If JSON mode is rejected by the chosen model, pick another model from the list; the fence-stripping and zod validation still guard the output.
- Step 1: deploy the empty scaffold so build and region problems appear early.
- Step 5: if `DATABASE_URL` is missing, stop and ask the user to connect the Neon integration (region `sin1`) to the Vercel project.
- Step 6: Saved_Results exist before deployment, so the fallback is in place well before the demo.

