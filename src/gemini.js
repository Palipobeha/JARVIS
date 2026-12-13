// Komunikácia s Google Gemini API (bezplatný plán z aistudio.google.com)
const BASE = "https://generativelanguage.googleapis.com/v1beta";

// Gemini rozumie len podmnožine JSON Schema – odstránime, čo nepozná
function cleanSchema(s) {
  if (Array.isArray(s)) return s.map(cleanSchema);
  if (!s || typeof s !== "object") return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "additionalProperties") continue;
    out[k] = typeof v === "object" ? cleanSchema(v) : v;
  }
  return out;
}

export function toGeminiTools(defs) {
  return [{
    functionDeclarations: defs.map((d) => {
      const fd = { name: d.name, description: d.description };
      if (d.input_schema && Object.keys(d.input_schema.properties || {}).length) fd.parameters = cleanSchema(d.input_schema);
      return fd;
    }),
  }];
}

export class GeminiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function generate({ apiKey, model, system, contents, tools }) {
  const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools,
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      generationConfig: { maxOutputTokens: 16000 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GeminiError(res.status, data?.error?.message || res.statusText);
  return data;
}

export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": apiKey } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GeminiError(res.status, data?.error?.message || res.statusText);
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name) && !/(tts|image|embedding|audio|live)/i.test(m.name))
    .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name }));
}
