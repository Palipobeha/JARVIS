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

// Ktoré modely nepodporujú nastavenie úrovne premýšľania (zapamätá sa po prvej chybe)
const noThinkingLevel = new Set(JSON.parse(localStorage.getItem("jarvis.noThinkingLevel") || "[]"));

async function post(apiKey, model, body, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new GeminiError(res.status, data?.error?.message || res.statusText);
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new GeminiError(408, "Gemini neodpovedal do " + Math.round(timeoutMs / 1000) + " sekúnd.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function generate({ apiKey, model, system, contents, tools, thinking = "low", timeoutMs = 60000 }) {
  const generationConfig = { maxOutputTokens: 16000 };
  const useLevel = thinking !== "default" && !noThinkingLevel.has(model);
  if (useLevel) generationConfig.thinkingConfig = { thinkingLevel: thinking };
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    tools,
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
    generationConfig,
  };
  try {
    return await post(apiKey, model, body, timeoutMs);
  } catch (e) {
    // starší/iný model nepozná thinkingLevel → skús znova bez neho a zapamätaj si to
    if (useLevel && e instanceof GeminiError && e.status === 400 && /think/i.test(e.message)) {
      noThinkingLevel.add(model);
      localStorage.setItem("jarvis.noThinkingLevel", JSON.stringify([...noThinkingLevel]));
      delete generationConfig.thinkingConfig;
      return post(apiKey, model, body, timeoutMs);
    }
    throw e;
  }
}

export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": apiKey } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GeminiError(res.status, data?.error?.message || res.statusText);
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name) && !/(tts|image|embedding|audio|live)/i.test(m.name))
    .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name }));
}

// Vyhľadávanie na webe: samostatná požiadavka s nástrojom Google Search
// (Gemini nedovoľuje spojiť Google Search s vlastnými nástrojmi v jednej požiadavke)
export async function searchWeb({ apiKey, model, query }) {
  const data = await post(apiKey, model, {
    contents: [{ role: "user", parts: [{ text: `Vyhľadaj na webe a vecne odpovedz (s dátumami a číslami, ak sú dôležité): ${query}` }] }],
    tools: [{ google_search: {} }],
  }, 45000);
  const cand = data.candidates?.[0];
  const answer = (cand?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
  const sources = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c.web).filter(Boolean).slice(0, 5).map((w) => ({ title: w.title, url: w.uri }));
  if (!answer) throw new Error("Vyhľadávanie nevrátilo výsledok.");
  return { answer, sources };
}
