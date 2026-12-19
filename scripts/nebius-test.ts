// First Nebius test call (task 1.1).
// Lists available models, then sends one small JSON-mode chat completion and
// checks that the reply parses as JSON. Never prints the API key.
// Run: npm run nebius:test

const BASE_URL = (process.env.AI_BASE_URL || "https://api.tokenfactory.nebius.com/v1").replace(/\/+$/, "");
const API_KEY = process.env.AI_API_KEY;

// Preferred instruct models, in order. MODEL (if set) is tried first.
const PREFERRED = [
  "Qwen/Qwen3-30B-A3B-Instruct-2507",
  "google/gemma-3-27b-it",
  "openai/gpt-oss-120b",
  "deepseek-ai/DeepSeek-V4.1-Flash-1017",
  "zai-org/GLM-5.3-Flash",
];

const BILLING_HELP =
  "Billing or auth error from the AI provider (see Requirement 19.5).\n" +
  "Ask an organizer to unlock billing, or set a backup provider with AI_BASE_URL, AI_API_KEY and MODEL in .env.local.";

function headers(): Record<string, string> {
  return { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" };
}

function stopOnBilling(status: number): void {
  if (status === 401 || status === 402) {
    console.error(`\nStatus ${status}. ${BILLING_HELP}`);
    process.exit(2);
  }
}

async function snippet(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  return body.slice(0, 300);
}

async function listModels(): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/models`, { headers: headers() });
  console.log(`GET /models -> ${res.status}`);
  stopOnBilling(res.status);
  if (!res.ok) throw new Error(`Model list failed: ${res.status} ${await snippet(res)}`);
  const data = (await res.json()) as { data?: { id: string }[] };
  return (data.data ?? []).map((m) => m.id).sort();
}

function candidates(available: string[]): string[] {
  const set = new Set(available);
  const ordered = [process.env.MODEL, ...PREFERRED].filter((m): m is string => !!m && set.has(m));
  const otherInstruct = available.filter((m) => /instruct|-it$|chat/i.test(m) && !ordered.includes(m));
  return [...new Set([...ordered, ...otherInstruct])];
}

type Attempt = { ok: true; latencyMs: number; parsed: unknown } | { ok: false; reason: string };

async function tryModel(model: string): Promise<Attempt> {
  const body = {
    model,
    temperature: 0,
    max_tokens: 300,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          'You extract flood reports. Reply with JSON only, shape: {"reports":[{"type":"Rescue|Supply Offer|Shelter|Medical","urgency":"Critical|High|Medium","location":string,"peopleCount":number|"unknown"}]}. Use "unknown" for missing details.',
      },
      { role: "user", content: "Tolong! Air naik cepat di Taman Sri Muda, 3 orang terperangkap atas bumbung." },
    ],
  };
  const started = performance.now();
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });
  const latencyMs = Math.round(performance.now() - started);
  console.log(`POST /chat/completions [${model}] -> ${res.status} in ${latencyMs} ms`);
  stopOnBilling(res.status);
  if (!res.ok) return { ok: false, reason: `status ${res.status}: ${await snippet(res)}` };

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    return { ok: true, latencyMs, parsed: JSON.parse(cleaned) };
  } catch {
    return { ok: false, reason: `reply is not valid JSON: ${content.slice(0, 200)}` };
  }
}

async function main(): Promise<void> {
  if (!API_KEY) {
    console.error("AI_API_KEY is not set. Add it to .env.local.");
    process.exit(1);
  }
  console.log(`Base URL: ${BASE_URL}`);

  const models = await listModels();
  console.log(`\nAvailable models (${models.length}):`);
  for (const m of models) console.log(`  ${m}`);

  const list = candidates(models);
  if (list.length === 0) {
    console.error("\nNo instruct model candidates found in the model list.");
    process.exit(1);
  }

  for (const model of list) {
    const result = await tryModel(model);
    if (result.ok) {
      console.log(`\nChosen model: ${model}`);
      console.log(`Latency: ${result.latencyMs} ms`);
      console.log("Parsed reply:", JSON.stringify(result.parsed, null, 2));
      return;
    }
    console.warn(`  ${model} rejected: ${result.reason}\n  Trying the next instruct model...`);
  }
  console.error("\nNo candidate model returned valid JSON in JSON mode.");
  process.exit(1);
}

main().catch((err) => {
  console.error("Nebius test failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
