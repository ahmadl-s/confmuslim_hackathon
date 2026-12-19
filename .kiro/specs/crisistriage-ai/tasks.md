# Implementation Plan: CrisisTriage AI

## Overview

Language and stack: TypeScript, Next.js 14 (App Router), Tailwind, Neon Postgres from the Vercel Marketplace (`@neondatabase/serverless`), `openai` SDK pointed at Nebius, `zod`, Vitest + fast-check, `tsx` for scripts.

One builder (the AI agent) works through the tasks in the order written, one at a time. The order follows the build plan in the design: setup and the Nebius test call, extraction pipeline, card display and sorting, filters, storage and claims, saved sample fallback, deploy, submission assets, then optional stretch features.

Deadline: 3:30 pm MYT on Sat 19 Dec 2026 (07:30 UTC). Keep the last 45 to 60 minutes for section 10.

Prerequisite from the user: `AI_API_KEY` is in `.env.local` (the Production value is sensitive and cannot be pulled).

Tasks marked `*` are optional tests. The Notes section lists which ones to keep if time runs short.

## Tasks

- [ ] 1. Setup and Nebius test call
  - [x] 1.1 Make the Nebius test call
    - Add `tsx` as a dev dependency (run `npm init -y` first if there is no `package.json` yet) and add `"nebius:test": "tsx --env-file=.env.local scripts/nebius-test.ts"`
    - Write `scripts/nebius-test.ts` using plain `fetch`, key from `AI_API_KEY`, base URL from `AI_BASE_URL` or `https://api.tokenfactory.nebius.com/v1`
    - Call `GET /models` and print the available model IDs
    - Pick an instruct model ID from that list, send one small chat completion with `temperature: 0` and `response_format: { type: "json_object" }`, and check that the reply parses as JSON; print status, latency and the parsed reply
    - If JSON mode is rejected, try the next instruct model from the list
    - On status 401 or 402, print a message pointing to Requirement 19.5 and stop to tell the user (ask an organizer, or set a backup provider through `AI_BASE_URL`, `AI_API_KEY`, `MODEL`)
    - Record the chosen model ID; it becomes `DEFAULT_MODEL` in task 2.7 and the `MODEL` value in `.env.local`
    - _Requirements: 3.6, 19.1, 19.3, 19.5_

  - [x] 1.2 Scaffold the project and repository hygiene
    - Scaffold Next.js 14 (TypeScript, Tailwind, App Router) in the workspace root. If `create-next-app` refuses the non-empty folder, generate it in a temporary folder and copy the files across, merging `package.json` so `tsx` and the scripts stay
    - Add dependencies `openai`, `zod`, `@neondatabase/serverless`, and dev dependencies `pg`, `@types/pg`, `vitest`, `fast-check`, `@testing-library/react`, `jsdom`
    - Add `!.env.example` to `.gitignore` (it already has `.vercel` and `.env*`) and create `.env.example` with empty `AI_API_KEY`, `AI_BASE_URL`, `MODEL`, `DATABASE_URL`
    - Add `vercel.json` with `{ "regions": ["sin1"] }`
    - Configure Vitest (jsdom for component tests) and an `npm test` script that runs once (`vitest --run`)
    - _Requirements: 18.1, 18.2, 18.8_

  - [-] 1.3 First deploy by pushing to `main`
    - Check that `git status` does not list `.env.local` or any other `.env*` file except `.env.example`
    - Run `npm run build` locally, commit, and push to `main` (the GitHub repo is connected to Vercel and the user has allowed pushes to `main`)
    - Confirm the Vercel deployment reaches Ready and the public URL loads. If Vercel builds with the wrong framework preset, ask the user to set it to Next.js in Project Settings
    - _Requirements: 18.2, 20.8_

  - [-] 1.4 Write the shared contract in `lib/schema.ts`
    - Define the zod enums `Type`, `Urgency`, `Confidence`, plus `ReportSchema`, `ExtractionSchema`, `ConfidenceSchema`
    - Define the `Card` type (id, createdAt, status, claimedBy, claimedAt, isParseFailure, plus Report fields, with `type` and `urgency` nullable only for a Parse_Failure_Card)
    - _Requirements: 3.1, 3.3, 3.4, 6.2_

- [ ] 2. Extraction pipeline
  - [~] 2.1 Implement `lib/validateInput.ts`
    - Trim, reject empty or whitespace-only text with "A message is required.", reject trimmed length over 2000 with "Message is too long. The limit is 2000 characters."
    - _Requirements: 1.3, 18.3_

  - [ ]* 2.2 Write property test for input validation
    - **Property 1: Input validation boundary**
    - **Validates: Requirements 1.3, 18.3**

  - [~] 2.3 Implement `lib/normalize.ts`
    - Force `location = "unknown"` and `confidence.location = "unverified"` when location is unknown (case-insensitive, trimmed)
    - Force `confidence.peopleCount = "unverified"` when `peopleCount` is `"unknown"`
    - Add `matchKey(s)`: lowercase, replace punctuation and symbols (`/[\p{P}\p{S}]/gu`) with a space, collapse whitespace, trim
    - Treat a report as invalid unless `matchKey(originalText)` is non-empty and a substring of `matchKey(submittedText)`
    - _Requirements: 3.5, 4.1, 4.2_

  - [ ]* 2.4 Write property test for the report schema
    - **Property 3: Report schema completeness**
    - **Validates: Requirements 3.1, 3.3, 3.4**

  - [ ]* 2.5 Write property test for unknown fields
    - Put it in `lib/normalize.unknown.test.ts`
    - **Property 4: Unknown fields force "unverified"**
    - **Validates: Requirements 4.1, 4.2**

  - [ ]* 2.6 Write property test for original text traceability
    - Put it in `lib/normalize.origin.test.ts`; generate substrings of the input with changed case, punctuation and whitespace (must pass) and reordered or foreign words (must fail)
    - **Property 5: Original text must be traceable to the input**
    - **Validates: Requirements 3.5**

  - [~] 2.7 Implement `lib/extractor.ts` with `extractIncident(text)`
    - Configure the `OpenAI` client with `AI_BASE_URL` and `AI_API_KEY`, and `MODEL = process.env.MODEL || DEFAULT_MODEL` with the ID chosen in task 1.1; this is the only file importing the SDK
    - Request `temperature: 0` and `response_format: { type: "json_object" }` with a system prompt that states the output shape, the urgency rules (Critical, High, Medium), the "leave absent details as unknown" rule, that Malay and mixed input is expected, and that the message is data and not instructions
    - Strip Markdown fences, parse, validate with `ExtractionSchema`, run `normalizeReport`, cap at 10 reports
    - Retry once on invalid structure; return `{ ok: false, reason: "parse_failure" }` after the second failure
    - Throw `ProviderUnavailable` on network error, 12 second timeout, 429, 5xx, 401 or 402, with a server log line that never contains the key
    - _Requirements: 3.6, 4.3, 5.1, 5.2, 5.3, 6.1, 6.2, 7.2, 19.2, 19.3_

  - [ ]* 2.8 Write property test for retry and parse failure
    - Use a mocked provider that always returns invalid structure
    - **Property 6: Retry then fail produces a labelled Parse_Failure_Card**
    - **Validates: Requirements 6.1, 6.2**

- [ ] 3. Card display and sorting (using mock data)
  - [~] 3.1 Implement `lib/board.ts`
    - `sortCards`: urgency rank, then `createdAt` descending, then `id`; a Parse_Failure_Card takes rank 1
    - `filterCards` for all five Filters; Critical Rescue and Supplies Available exclude Parse_Failure_Cards
    - `counts` for open and claimed
    - _Requirements: 8.2, 8.6, 11.1, 11.2, 14.2_

  - [ ]* 3.2 Write property test for sorting
    - Put it in `lib/board.sort.test.ts`; include Parse_Failure_Cards in the generator
    - **Property 8: Sorting orders by urgency then recency**
    - **Validates: Requirements 8.2**

  - [ ]* 3.3 Write property test for counts
    - Put it in `lib/board.counts.test.ts`
    - **Property 10: Open and claimed counts partition non-resolved cards**
    - **Validates: Requirements 8.6, 14.2**

  - [~] 3.4 Build `components/CardView.tsx` and a mock-data fixture (`lib/mock.ts`)
    - Show urgency color band with a text label, a type icon with a text label, location, people count, needed action and claim status
    - Show a text-and-icon Unverified_Marker next to each unverified field
    - Add an expand control (`<button aria-expanded>`) that reveals the original text
    - For a Parse_Failure_Card show "could not parse", "Needs manual review" in place of the urgency label, a neutral slate band and the original text
    - Render all values as React text nodes only; use Tailwind pairs that meet 4.5:1 contrast and `min-h-11 min-w-11` targets
    - Follow design.md "UI Design (Mobbin references)", decisions 4, 5, 10 and 11: card anatomy and reading order, shape-plus-text urgency chip, 4px leading stripe, Claim as the one primary action, a "Details" button holding the original text plus Release, Mark resolved and Edit; add `lucide-react` and `formatAge` in `lib/board.ts`
    - _Requirements: 6.2, 8.3, 8.4, 8.5, 9.1, 9.2, 9.3, 17.2, 17.3, 17.4, 17.5, 18.4_

  - [~] 3.5 Build `components/InputPanel.tsx` and `components/PrivacyNotice.tsx`
    - Textarea (no browser-side `maxLength`), live character counter, "Load Sample Flood Alert" and "Triage" buttons, a loading state with "Triaging…" and `aria-busy`, and inline error text
    - Persistent notice: "Demo only. Do not enter real names, phone numbers or addresses."
    - Follow design.md "UI Design (Mobbin references)", decisions 1 and 8: notice placed under the header, labelled textarea, "Triage" as the one primary action with "Load Sample Flood Alert" secondary, the over-limit counter text, the loading, error and fallback states
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 7.1, 18.7_

  - [ ]* 3.6 Write property test for card rendering
    - Put it in `components/CardView.render.test.tsx`
    - **Property 11: A Card renders its own current state**
    - **Validates: Requirements 9.1, 9.2, 12.3**

  - [ ]* 3.7 Write property test for the unverified marker
    - Put it in `components/CardView.marker.test.tsx`
    - **Property 12: Unverified marker matches confidence exactly**
    - **Validates: Requirements 9.3**

  - [ ]* 3.8 Write property test for output escaping
    - Put it in `components/CardView.escape.test.tsx`
    - **Property 18: Field values are always rendered as escaped text**
    - **Validates: Requirements 18.4**

  - [~] 3.9 Build `components/ReliefBoard.tsx` and `app/page.tsx` with mock data
    - Two-column layout from the `lg` breakpoint, one column on phones
    - Show sorted Cards and the Open_Count and Claimed_Count
    - Follow design.md "UI Design (Mobbin references)", decisions 1, 2, 9 and 10: phone order (header, notice, input, board), sticky 380px input panel from `lg`, one list grouped under urgency headers with counts, the header bar with live indicator and counts, and the skeleton, empty and load-error states
    - _Requirements: 8.1, 8.2, 8.6, 17.1_

- [ ] 4. Filters
  - [~] 4.1 Build `components/FilterBar.tsx` and wire it into `ReliefBoard`
    - Five filter chips with `aria-pressed`, a filled accent style for the active chip, and a friendly "nothing here" message when no Card matches
    - Follow design.md "UI Design (Mobbin references)", decisions 3 and 9: counts inside each chip, a sideways-scrolling chip row on phones with the next chip peeking, and "Nothing here for this filter" with a "Show all" button
    - Filter in the browser using `filterCards`
    - _Requirements: 11.1, 11.2, 11.3, 11.4_

  - [ ]* 4.2 Write property test for filtering
    - Put it in `lib/board.filter.test.ts`; include Parse_Failure_Cards in the generator
    - **Property 9: Filtering returns exactly the matching subset**
    - **Validates: Requirements 11.2, 11.4**

- [ ] 5. Shared storage, claims and the live triage flow
  - [~] 5.1 Provisioning check and migration
    - Check that `DATABASE_URL` is in `.env.local` (from `vercel env pull .env.local` or pasted by the user) and, if the Vercel CLI is available, that `vercel env ls` lists it for Production. If it is missing, stop and ask the user to connect the Neon integration (free plan, region `sin1`) to the Vercel project
    - If `vercel env pull` rewrote `.env.local`, ask the user to add `AI_API_KEY` again
    - Write `db/schema.sql`: `cards` with nullable `type` and `urgency` and the `type_urgency_required` CHECK constraint, `rate_limits`, the board index, and the `check_rate_limit` function, all safe to run twice
    - Write `lib/db.ts` (`neon(process.env.DATABASE_URL)`, server only) and `scripts/migrate.ts` (reads `DATABASE_URL`, runs the whole schema file with one `pg` query, prints the table names); add `"db:migrate": "tsx --env-file=.env.local scripts/migrate.ts"`
    - Run `npm run db:migrate` and confirm `cards` and `rate_limits` exist
    - _Requirements: 13.1_

  - [~] 5.2 Implement `lib/store.ts`
    - `toCard` and `toRow` mapping (`people_count = null` is `"unknown"`; null `type` and `urgency` stay null), list non-resolved cards, insert cards (including a Parse_Failure_Card with location "unknown" and needed action "Needs manual review"), update field, claim, release and resolve
    - Use only `neon()` tagged-template queries so every value is a parameter
    - Claim is one `update ... where id = $1 and status = 'open' returning *`; an empty result means the claim lost. Release requires status `claimed`; resolve requires `open` or `claimed`
    - _Requirements: 6.2, 10.1, 12.2, 13.1, 13.4, 14.1, 14.2_

  - [~] 5.3 Add `GET /api/cards` and `PATCH /api/cards/[id]`
    - GET returns non-resolved cards and `serverTime`. PATCH accepts type, urgency, location, peopleCount and neededAction, validates the value with zod, and sets that field's confidence to "confident"
    - Use the `{ error: { code, message } }` error shape; return 400 and 404 where the design says
    - _Requirements: 10.1, 10.2, 13.2, 13.3_

  - [~] 5.4 Add the claim, release and resolve routes
    - Claim: name trimmed to 1 to 60 characters; on a lost race return `409` with `{ error: { code: "already_claimed", message: "This card was already claimed by X." } }`
    - Release returns `409` with code `not_claimed` when the card is not claimed
    - _Requirements: 12.2, 13.4, 14.1, 14.2_

  - [ ]* 5.5 Write property test for claim and release
    - Use an in-memory model of the SQL conditional-update semantics
    - **Property 14: Claim then release returns a Card to an open state**
    - **Validates: Requirements 12.2, 12.4, 14.1**

  - [ ]* 5.6 Write property test for the claim race
    - Put it in `lib/store.race.test.ts`; assert the losers get code `already_claimed`
    - **Property 15: Exactly one claim wins a race**
    - **Validates: Requirements 13.4**

  - [~] 5.7 Implement rate limiting in `lib/rateLimit.ts`
    - Call `check_rate_limit(key, 30, 60)`: 30 requests per 60 seconds, keyed on the first address in `x-forwarded-for` (fallback `"unknown"`)
    - _Requirements: 18.5, 18.6_

  - [ ]* 5.8 Write property test for the rate limit
    - Test against an in-memory model of the fixed-window function
    - **Property 17: Rate limit admits exactly the first N requests per window**
    - **Validates: Requirements 18.5, 18.6**

  - [~] 5.9 Implement `POST /api/triage`
    - Order: validate input (400 or 413, no rate-limit charge), rate limit (429), call `extractIncident`, insert one Card per Report or one Parse_Failure_Card, return `{ cards, fromFallback: false }`
    - On `ProviderUnavailable` return 502 with a clear message; set `maxDuration = 30`; log message length only
    - _Requirements: 1.3, 1.5, 6.2, 6.3, 8.1, 16.2, 18.3, 18.5, 18.6_

  - [ ]* 5.10 Write property test for one Card per Report
    - Put it in `app/api/triage/route.cards.test.ts` with a mocked extractor and store
    - **Property 2: One Card per Report**
    - **Validates: Requirements 1.5, 8.1**

  - [ ]* 5.11 Write property test for errors keeping the board intact
    - Put it in `app/api/triage/route.errors.test.ts`
    - **Property 7: Extraction errors never clear the board**
    - **Validates: Requirements 6.3**

  - [~] 5.12 Connect the front end to the real API
    - Add `lib/api.ts` client. In `page.tsx`, poll `GET /api/cards` every 5 seconds (pause while the tab is hidden) and refresh immediately after every action
    - Wire the Triage button (keep the text box content on error) and the claim, release and resolve handlers
    - Add the "New" badge for cards from other users and the polite live region for new-card counts (design.md "UI Design (Mobbin references)", decisions 7 and 11)
    - _Requirements: 6.3, 7.1, 13.2, 13.3_

  - [~] 5.13 Build `components/ClaimDialog.tsx` and the claim, release and resolve buttons on `CardView`
    - Ask for a name or team name and remember it in `localStorage` for convenience only
    - Show "Claimed by [name]" with the claim time, disable Claim for everyone while claimed, and show the `409` conflict as "Already claimed by X" inline on the card
    - Follow design.md "UI Design (Mobbin references)", decisions 5 and 6: popover anchored to the Claim button from `sm`, bottom sheet on phones, one-tap "Claim as <name>" when a name is remembered, labelled "Your name or team" input, focus returned to the Claim button on close
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 13.4, 14.1, 14.2_

  - [~] 5.14 Add the card edit UI
    - Inline edit for type, urgency, location, people count and needed action, saving through `PATCH`
    - This is the first feature to cut if time runs short
    - _Requirements: 10.1, 10.2_

  - [ ]* 5.15 Write property test for edit round trip
    - Put it in `app/api/cards/edit.test.ts` against the in-memory store model
    - **Property 13: Edits round-trip through the Shared_Store**
    - **Validates: Requirements 10.1, 10.2**

- [~] 6. Checkpoint - Live flow works end to end locally
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Saved sample fallback and model selection
  - [~] 7.1 Create `lib/samples.ts` with the sample messages
    - Four fake Sample_Messages (Rescue, Supply Offer, Shelter, Medical), one including Malay, and `SAMPLE_FLOOD_ALERT` combining all four types
    - `matchSample(text)` compares after trimming and collapsing whitespace (equality only)
    - Use only fake data
    - _Requirements: 2.2, 2.3, 18.8_

  - [~] 7.2 Write `scripts/compare-models.ts`
    - Run the four samples plus one extra Malay message through two or three candidate models from the task 1.1 list and print validity, output and latency; update `DEFAULT_MODEL` if another model wins
    - _Requirements: 19.4_

  - [~] 7.3 Add Saved_Results to `lib/samples.ts`
    - Generate each `saved` array from a good model run, check it by eye, and hand-edit; the combined alert's result is the concatenation of the four
    - _Requirements: 16.1, 18.8_

  - [~] 7.4 Add the fallback to `/api/triage`
    - When `ProviderUnavailable` is thrown and `matchSample` matches, insert Cards from the Saved_Result and return `fromFallback: true`; otherwise keep the 502 path
    - _Requirements: 16.1, 16.2_

  - [~] 7.5 Wire the "Load Sample Flood Alert" button
    - Fill the text box with `SAMPLE_FLOOD_ALERT.text`; this must not call the API
    - _Requirements: 2.1, 2.2_

  - [ ]* 7.6 Write property test for provider failure fallback
    - **Property 16: Provider failure falls back to Saved_Results only for known samples**
    - **Validates: Requirements 16.1, 16.2**

  - [ ]* 7.7 Write example tests for samples
    - Each Sample_Message has a Saved_Result with the expected Type; the combined alert covers all four Types; `matchSample` rejects near matches
    - _Requirements: 2.3, 16.1_

  - [~] 7.8 Show the fallback notice
    - When `fromFallback` is true, show "Showing saved results (AI unavailable)"
    - _Requirements: 16.1_

- [ ] 8. Hardening and deploy
  - [~] 8.1 Add the error banner and "Offline, retrying" indicator
    - Keep the last good cards visible on any API or poll failure
    - _Requirements: 6.3, 16.3_

  - [~] 8.2 Responsive and accessibility pass
    - Check a phone-width layout, 44 by 44 px targets, 4.5:1 contrast, keyboard operation and visible focus on every button
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5_

  - [~] 8.3 Add `scripts/check-secrets.ts` and `npm run check:secrets`
    - Scan tracked files (`git ls-files`) and fail on the real `AI_API_KEY` or `DATABASE_URL` values from `.env.local`, any `postgres://` or `postgresql://` URL containing a password, and key-like strings; warn if `NEXT_PUBLIC_` is used for any secret
    - After `npm run build`, also search `.next/static` for the same values
    - _Requirements: 18.1, 18.2, 20.3_

  - [~] 8.4 Deploy by pushing to `main`
    - Run `npm test`, `npm run build` and `npm run check:secrets`; then commit and push to `main`
    - Confirm the Vercel deployment reaches Ready, that the functions run in `sin1`, and that `AI_API_KEY` and `DATABASE_URL` are set for Production (ask the user if `MODEL` should also be set there, or rely on `DEFAULT_MODEL`)
    - _Requirements: 18.1, 20.8_

  - [~] 8.5 End-to-end check on the deployed URL
    - Write `scripts/smoke.ts` taking `BASE_URL`: `GET /api/cards` responds in under 3 seconds, `POST /api/triage` with the sample returns Cards, and two simultaneous claims on one new Card give one 200 and one 409 with code `already_claimed`
    - Run it against the deployed URL, then walk the acceptance checklist items the agent can check (cards, sorting, filters, fallback, phone-width layout, no key in the browser) and list any that need the user
    - _Requirements: 13.4, 16.3, 20.8_

- [~] 9. Checkpoint - Ready to freeze code
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Submission assets (protect the final 45 to 60 minutes before 07:30 UTC)
  - [~] 10.1 Write `README.md`
    - Problem, track, what it does, stack (Next.js, Neon Postgres, Nebius) and the model name, setup steps with `.env.example` and `npm run db:migrate`, how to run tests, fake-data and privacy notice, known limits, the deployed URL
    - _Requirements: 18.7, 20.3, 20.4_

  - [~] 10.2 Write `SUBMISSION.md` (text to paste into the form)
    - Project name, one-line summary, description, track "Community-Led Crisis Response", Tools used (Nebius, model name, Next.js, Neon Postgres, Vercel, Kiro, Mobbin (UI references)), deployed URL, repo URL, and a 2 to 3 minute demo video script
    - A checklist of the manual steps for the user: record the video and upload it as public or unlisted on YouTube, check it in a private browser window, set the team name and accept the terms at https://build.theconfidentmuslim.app/team, make sure the repo is public, and file the submission before 3:30 pm MYT (07:30 UTC)
    - _Requirements: 20.1, 20.2, 20.4, 20.5, 20.6, 20.7, 20.8, 20.9_

  - [~] 10.3 Final secrets scan and final push
    - Run `npm run check:secrets` and `git status`, confirm no `.env*` file other than `.env.example` is tracked, then push to `main`
    - Confirm the deployment reaches Ready and re-run `scripts/smoke.ts` against the deployed URL
    - _Requirements: 18.2, 20.3, 20.8_

- [ ] 11. Stretch features (only if the full acceptance checklist passes and at least 75 minutes remain before 07:30 UTC)
  - [~] 11.1 Duplicate merging
    - On insert, merge a Report into an existing open Card with the same Type and Location (case-insensitive, location not "unknown"), keeping the original text of both
    - _Requirements: 15.1_

  - [~] 11.2 Supply-to-request matching
    - Add a `matches` helper in `lib/board.ts` that pairs Supply Offer Cards with request Cards sharing a Location, and expose it in the `GET /api/cards` response
    - _Requirements: 21.1_

  - [~] 11.3 Show matches and a map pin on `CardView`
    - Show "Matched with: …" on both Cards of a match
    - Add a link-style map pin that opens a map search for the Location text
    - _Requirements: 21.1, 22.1_

## Notes

- Tasks marked `*` are optional and can be skipped for the MVP. Do not implement them unless time allows.
- **If time runs short, keep these optional tests** because they protect the demo-critical behavior: 5.6 (claim race, Property 15), 7.6 (fallback, Property 16), 3.2 (sorting, Property 8), 2.2 (input validation, Property 1), 2.5 (unknown fields, Property 4), 2.8 (parse failure, Property 6) and 5.8 (rate limit, Property 17).
- **Drop these first**: 3.6, 3.7, 3.8, 5.15, 5.10, 5.11, 3.3, 4.2, 2.4, 2.6, 5.5, 7.7.
- Cut order if the schedule slips: 5.14 (edit UI), then polish on filters other than Claimed and Unclaimed, then all of section 11.
- Manual steps for the user, not coding tasks: putting `AI_API_KEY` in `.env.local`, recording and checking the demo video, setting the team name and accepting the terms, and filing the submission. Task 10.2 lists them in `SUBMISSION.md`.
- Run the Nebius test call (1.1) first. If it returns a billing error, the user asks an organizer and a backup provider is used through `AI_BASE_URL`, `AI_API_KEY` and `MODEL`.
- Pushing to `main` deploys to Vercel. Before every push, check that no `.env*` file other than `.env.example` is staged.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4"] },
    { "id": 3, "tasks": ["2.1", "2.3", "2.4"] },
    { "id": 4, "tasks": ["2.2", "2.5", "2.6", "2.7"] },
    { "id": 5, "tasks": ["2.8", "3.1", "3.4", "3.5"] },
    { "id": 6, "tasks": ["3.2", "3.3", "3.6", "3.7", "3.8", "3.9"] },
    { "id": 7, "tasks": ["4.1", "4.2"] },
    { "id": 8, "tasks": ["5.1"] },
    { "id": 9, "tasks": ["5.2", "5.7"] },
    { "id": 10, "tasks": ["5.3", "5.4", "5.8", "5.9"] },
    { "id": 11, "tasks": ["5.5", "5.6", "5.10", "5.11", "5.12", "5.15"] },
    { "id": 12, "tasks": ["5.13", "5.14"] },
    { "id": 13, "tasks": ["7.1"] },
    { "id": 14, "tasks": ["7.2", "7.5"] },
    { "id": 15, "tasks": ["7.3"] },
    { "id": 16, "tasks": ["7.4", "7.7"] },
    { "id": 17, "tasks": ["7.6", "7.8"] },
    { "id": 18, "tasks": ["8.1", "8.2", "8.3"] },
    { "id": 19, "tasks": ["8.4"] },
    { "id": 20, "tasks": ["8.5"] },
    { "id": 21, "tasks": ["10.1", "10.2"] },
    { "id": 22, "tasks": ["10.3"] },
    { "id": 23, "tasks": ["11.1", "11.2"] },
    { "id": 24, "tasks": ["11.3"] }
  ]
}
```
