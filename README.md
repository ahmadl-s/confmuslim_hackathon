# CrisisTriage AI

Turn messy flood messages into a shared, prioritised relief board.

- Live app: https://crisistriage-ai.vercel.app
- Demo video: https://youtu.be/VjEC9ZUrMCA
- Track: Community-Led Crisis Response (Conf Muslim '26 Hackathon)

## The problem

During floods, volunteer groups get a stream of chat messages. Requests for rescue, food, and medicine are mixed together. Details are missing. Two teams often answer the same request while another waits.

## What the app does

- Paste a flood message in English or Malay.
- The AI splits it into structured cards. Each card has a type, urgency, location, people count, and needed action.
- Details the message does not state are marked "unknown". Every new card is marked "unverified".
- All cards appear on one shared board, sorted by urgency, with filters and counts.
- A volunteer can claim a card so teams do not duplicate work. Cards can be released or resolved.
- The board polls every 5 seconds, so all devices see the same board.

## Tools used and how

- **Kiro**: spec-driven development. The requirements, design, and task list are in `.kiro/specs/crisistriage-ai/` (`requirements.md`, `design.md`, `tasks.md`). Kiro agents executed the tasks.
- **Nebius Token Factory**: the only AI provider. OpenAI-compatible API at `https://api.tokenfactory.nebius.com/v1`, model `Qwen/Qwen3-30B-A3B-Instruct-2507`, JSON mode, temperature 0. It is called only from the server, in `lib/extractor.ts` via `extractIncident(text)`. Invalid output gets one retry. If that also fails, the app saves a "could not parse" card.
- **zod**: validates the AI output against a fixed schema (`lib/schema.ts`).
- **Neon Postgres** (via Vercel Marketplace, region Singapore): shared storage for cards and the rate limit. Claims use an atomic conditional `UPDATE`, so only one claim wins (`lib/store.ts`, `db/schema.sql`).
- **Next.js 14 (App Router) + TypeScript**: the UI and the API routes (`app/api/...`).
- **Tailwind CSS and lucide-react**: styling and icons. Urgency is shown by icon shape and text, not only colour.
- **Vercel**: hosting. Auto-deploys from `main`. Functions run in `sin1`.
- **Mobbin**: UI references (incident.io board, Zendesk priority grouping, Jira priority icons, Todoist assign flow) used to design the board and the claim popover.
- **Vitest + Testing Library + fast-check**: unit, component, and property-based tests.

## Architecture

The browser talks only to the app's own API routes. The triage route validates the input, checks the rate limit, calls Nebius through `lib/extractor.ts`, validates the result with zod, and saves the cards to Neon. The board fetches cards from Neon and refreshes every 5 seconds.

API routes:

- `GET /api/cards`: list cards
- `POST /api/triage`: extract cards from a message
- `PATCH /api/cards/:id`: edit a card
- `POST /api/cards/:id/claim`: claim a card
- `POST /api/cards/:id/release`: release a claim
- `POST /api/cards/:id/resolve`: mark a card resolved

## Run locally

Requires Node 22.

```bash
npm install
cp .env.example .env.local   # then set AI_API_KEY, DATABASE_URL, and optionally MODEL
npm run db:migrate
npm run dev
npm test
```

`npm run db:migrate` reads `.env.development.local`. Create it with `vercel env pull .env.development.local`, or put `DATABASE_URL` in that file yourself.

## Security and privacy

- The API key lives only on the server, in environment variables. It is never in the repo.
- Input is limited to 2000 characters.
- Triage is limited to 30 requests per minute per IP.
- AI output is rendered as plain text.
- The demo data is fake. Do not enter real personal details.

## Known limitations

- There is no saved-sample fallback yet when the AI is down.
- There is no card editing UI yet. The `PATCH` API exists.
- Extraction takes about 4 to 5 seconds for messages with several reports.
