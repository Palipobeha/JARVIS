import { TOOL_DEFS, runTool, TOOL_LABELS } from "./tools.js";
import { generate, listModels, toGeminiTools, GeminiError } from "./gemini.js";

const GEMINI_TOOLS = toGeminiTools(TOOL_DEFS);
const $ = (s) => document.querySelector(s);

// ---------- Nastavenia ----------
const SETTINGS_KEY = "jarvis.settings";
const defaults = { geminiKey: "", model: "gemini-flash-latest", thinking: "low", voiceSk: "", voiceEn: "", rate: 1.03, pitch: 1, googleClientId: "", githubToken: "", lang: "sk-SK", speak: true, conversation: false, name: "" };
let settings = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- História ----------
const HIST_KEY = "jarvis.history.gemini";
let messages = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
const saveHistory = () => {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(messages.slice(-60))); } catch {}
};

function systemPrompt() {
  return `Si J.A.R.V.I.S., osobný hlasový asistent${settings.name ? " používateľa menom " + settings.name : ""}. Si pohotový, zdvorilý, s jemným humorom.
Jazyk: odpovedaj v jazyku, ktorým používateľ práve hovorí – po slovensky alebo po anglicky.
Tvoje odpovede sa často čítajú nahlas, preto v bežnej konverzácii odpovedaj stručne (1–3 vety), bez markdownu, tabuliek a emoji. Dlhší text píš len keď si ho používateľ výslovne vyžiada.
Máš nástroje na vyhľadávanie na webe (web_search – použi ho pri aktuálnych informáciách ako počasie, správy, ceny), Google Kalendár, pripomienky, úlohy, vytváranie Word/PowerPoint/Excel súborov a GitHub repozitáre. Keď používateľ chce niečo z toho, použi nástroj, nevymýšľaj výsledky.
Používateľ má predplatenú aplikáciu Claude (silnejšia AI). Keď povie „pošli to Claudovi“ alebo ide o náročnú úlohu (dlhý kvalitný text, programovanie, zložitá analýza), použi nástroj send_to_claude s kompletným zadaním.
Časy zadávaj v ISO 8601 s posunom časového pásma používateľa. Ak chýba podstatný údaj (napr. čas stretnutia), krátko sa opýtaj.
Pred mazaním udalostí sa vždy uisti, že to používateľ naozaj chce. Po vytvorení súboru len krátko povedz, že je pripravený na stiahnutie.`;
}

function nowNote() {
  const d = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, "0");
  const mm = String(Math.abs(off) % 60).padStart(2, "0");
  return `[Teraz je ${d.toLocaleString("sk-SK", { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}, pásmo ${tz} (UTC${sign}${hh}:${mm})]`;
}

// ---------- UI ----------
const log = $("#log");
function addBubble(role, text, extraClass = "") {
  const div = document.createElement("div");
  div.className = `msg ${role} ${extraClass}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  return div;
}
function addFile({ name, blob }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.className = "msg file";
  a.textContent = "⬇️ Stiahnuť " + name;
  log.appendChild(a);
  log.scrollTop = log.scrollHeight;
}
function setStatus(t) { $("#status").textContent = t; }
function setState(s) { document.body.dataset.state = s; }

function renderHistory() {
  log.innerHTML = "";
  for (const m of messages) {
    const t = (m.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("\n").trim();
    if (!t) continue;
    if (m.role === "user") addBubble("user", t.replace(/^\[Teraz je[^\]]*\]\s*/, ""));
    else addBubble("assistant", t);
  }
}

// ---------- Odovzdanie Claudovi ----------
function addClaudeHandoff(prompt) {
  const wrap = document.createElement("div");
  wrap.className = "msg handoff";
  const p = document.createElement("div");
  p.className = "prompt";
  p.textContent = prompt;
  const a = document.createElement("a");
  a.href = "https://claude.ai/new?q=" + encodeURIComponent(prompt);
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = "Otvoriť v Claude ↗";
  a.addEventListener("click", () => { navigator.clipboard?.writeText(prompt).catch(() => {}); });
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Ak sa zadanie v Claude nevyplní samo, len ho tam vlož (je skopírované).";
  wrap.append(p, a, hint);
  log.appendChild(wrap);
  log.scrollTop = log.scrollHeight;
}

// ---------- Gemini ----------
let busy = false;
async function ask(userText) {
  if (!userText.trim() || busy) return;
  if (!settings.geminiKey) { openSettings(); addBubble("assistant", "Najprv zadaj Gemini API kľúč v nastaveniach (⚙️)."); return; }
  busy = true;
  stopSpeaking();
  addBubble("user", userText);
  const startLen = messages.length;
  messages.push({ role: "user", parts: [{ text: `${nowNote()}\n${userText}` }] });
  setState("thinking");
  setStatus("Premýšľam…");
  const t0 = Date.now();
  const ticker = setInterval(() => {
    const st = $("#status");
    const base = st.textContent.replace(/ \(\d+ s\)$/, "");
    if (base) st.textContent = `${base} (${Math.round((Date.now() - t0) / 1000)} s)`;
  }, 1000);

  let finalText = "";
  try {
    for (let i = 0; i < 10; i++) {
      const data = await generate({ apiKey: settings.geminiKey, model: settings.model, system: systemPrompt(), contents: messages, tools: GEMINI_TOOLS, thinking: settings.thinking });
      const cand = data.candidates?.[0];
      if (!cand?.content?.parts?.length) {
        const why = data.promptFeedback?.blockReason || cand?.finishReason || "prázdna odpoveď";
        throw new Error("Gemini neodpovedal (" + why + ").");
      }
      const content = { role: "model", parts: cand.content.parts };
      messages.push(content);
      const text = content.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
      const calls = content.parts.filter((p) => p.functionCall).map((p) => p.functionCall);

      if (calls.length) {
        if (text) addBubble("assistant", text);
        const results = await Promise.all(
          calls.map(async (c) => {
            setStatus(TOOL_LABELS[c.name] || "Pracujem…");
            const note = addBubble("tool", TOOL_LABELS[c.name] || c.name);
            try {
              const out = await runTool(c.name, c.args ?? {}, settings, addFile, addClaudeHandoff);
              note.textContent += " ✓";
              return { functionResponse: { name: c.name, ...(c.id ? { id: c.id } : {}), response: { result: out } } };
            } catch (e) {
              note.textContent += " ✗ " + e.message;
              return { functionResponse: { name: c.name, ...(c.id ? { id: c.id } : {}), response: { error: String(e.message || e) } } };
            }
          }),
        );
        messages.push({ role: "user", parts: results });
        setStatus("Premýšľam…");
        continue;
      }

      finalText = text;
      if (text) addBubble("assistant", text);
      if (cand.finishReason === "MAX_TOKENS") addBubble("tool", "(odpoveď bola príliš dlhá a skrátila sa)");
      break;
    }
  } catch (e) {
    let msg = e?.message || String(e);
    if (e instanceof GeminiError) {
      if (e.status === 400 && /api key/i.test(msg)) msg = "Neplatný Gemini API kľúč – skontroluj nastavenia.";
      else if (e.status === 429) msg = "Minul sa bezplatný limit Gemini (za minútu alebo za deň). Skús o chvíľu, prípadne zajtra.";
      else if (e.status === 408) msg = msg + " Skús to znova, prípadne v nastaveniach vyber rýchlejší model.";
      else if (e.status === 404) msg = "Model „" + settings.model + "“ neexistuje – vyber iný v nastaveniach.";
      else msg = "Gemini: " + msg;
    } else if (e instanceof TypeError) msg = "Nedá sa spojiť s Gemini – skontroluj internet.";
    addBubble("tool", "⚠️ " + msg);
    messages.length = startLen; // zahoď nedokončený ťah, aby história ostala platná
  } finally {
    clearInterval(ticker);
    busy = false;
    saveHistory();
    setStatus("");
    if (finalText && settings.speak) speak(finalText, () => settings.conversation && startListening());
    else setState("idle");
  }
}

// ---------- Hlas: rozpoznávanie ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let listening = false;

function startListening() {
  if (!SR) { addBubble("tool", "Tento prehliadač nepodporuje rozpoznávanie reči. Použi Chrome."); return; }
  if (busy) return;
  stopSpeaking();
  rec = new SR();
  rec.lang = settings.lang;
  rec.interimResults = true;
  rec.continuous = false;
  let finalT = "";
  const live = $("#live");
  rec.onstart = () => { listening = true; setState("listening"); setStatus(settings.lang === "sk-SK" ? "Počúvam…" : "Listening…"); };
  rec.onresult = (ev) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalT += r[0].transcript; else interim += r[0].transcript;
    }
    live.textContent = finalT + interim;
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed") addBubble("tool", "⚠️ Povoľ mikrofón pre túto stránku.");
    else if (e.error !== "no-speech" && e.error !== "aborted") addBubble("tool", "⚠️ Mikrofón: " + e.error);
  };
  rec.onend = () => {
    listening = false;
    live.textContent = "";
    setStatus("");
    if (finalT.trim()) ask(finalT.trim()); else setState("idle");
  };
  rec.start();
}
function stopListening() { if (rec && listening) rec.stop(); }

// ---------- Hlas: čítanie ----------
function pickVoice(lang) {
  const voices = speechSynthesis.getVoices();
  const chosen = lang.startsWith("sk") ? settings.voiceSk : settings.voiceEn;
  const exact = chosen && voices.find((v) => v.voiceURI === chosen);
  if (exact) return exact;
  const short = lang.slice(0, 2);
  return voices.find((v) => v.lang.replace("_", "-") === lang) || voices.find((v) => v.lang.startsWith(short));
}
function cleanForSpeech(t) {
  return t.replace(/```[\s\S]*?```/g, " ").replace(/[*_#>`|]/g, "").replace(/\[(.*?)\]\(.*?\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
}
function speak(text, onDone) {
  if (!("speechSynthesis" in window)) { setState("idle"); onDone?.(); return; }
  const clean = cleanForSpeech(text).slice(0, 1500);
  const isSk = /[áäčďéíĺľňóôŕšťúýž]/i.test(clean) || (settings.lang === "sk-SK" && !/\b(the|and|you|is|are)\b/i.test(clean));
  const lang = isSk ? "sk-SK" : "en-GB";
  const chunks = clean.match(/[^.!?]+[.!?]*/g) || [clean];
  setState("speaking");
  let i = 0;
  const next = () => {
    if (i >= chunks.length) { setState("idle"); onDone?.(); return; }
    const u = new SpeechSynthesisUtterance(chunks[i++]);
    u.lang = lang;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = Number(settings.rate) || 1;
    u.pitch = Number(settings.pitch) || 1;
    u.onend = next;
    u.onerror = () => { setState("idle"); };
    speechSynthesis.speak(u);
  };
  next();
}
function stopSpeaking() { if ("speechSynthesis" in window) speechSynthesis.cancel(); }
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();

// ---------- Nastavenia (dialóg) ----------
const dlg = $("#settings");
function openSettings() {
  $("#s-apikey").value = settings.geminiKey;
  fillModels();
  $("#s-thinking").value = settings.thinking;
  $("#s-rate").value = settings.rate;
  $("#s-pitch").value = settings.pitch;
  fillVoices();
  $("#s-google").value = settings.googleClientId;
  $("#s-github").value = settings.githubToken;
  $("#s-name").value = settings.name;
  $("#s-speak").checked = settings.speak;
  $("#s-conv").checked = settings.conversation;
  $("#s-origin").textContent = location.origin;
  dlg.showModal();
}
$("#s-save").addEventListener("click", (e) => {
  e.preventDefault();
  settings.geminiKey = $("#s-apikey").value.trim();
  settings.model = $("#s-model").value || settings.model;
  settings.thinking = $("#s-thinking").value;
  settings.voiceSk = $("#s-voice-sk").value;
  settings.voiceEn = $("#s-voice-en").value;
  settings.rate = Number($("#s-rate").value);
  settings.pitch = Number($("#s-pitch").value);
  settings.googleClientId = $("#s-google").value.trim();
  settings.githubToken = $("#s-github").value.trim();
  settings.name = $("#s-name").value.trim();
  settings.speak = $("#s-speak").checked;
  settings.conversation = $("#s-conv").checked;
  saveSettings();
  dlg.close();
});
async function fillModels() {
  const sel = $("#s-model");
  const key = $("#s-apikey").value.trim();
  const set = (opts) => {
    sel.innerHTML = "";
    for (const o of opts) sel.add(new Option(o.label, o.id, false, o.id === settings.model));
    if (![...sel.options].some((o) => o.value === settings.model)) sel.add(new Option(settings.model, settings.model, true, true));
  };
  set([{ id: "gemini-flash-latest", label: "Gemini Flash (najnovší)" }]);
  if (!key) return;
  try { set(await listModels(key)); } catch {}
}
$("#s-apikey").addEventListener("change", fillModels);

function fillVoices() {
  if (!("speechSynthesis" in window)) return;
  const voices = speechSynthesis.getVoices();
  const fill = (sel, prefix, current) => {
    sel.innerHTML = "";
    sel.add(new Option("Automaticky", ""));
    voices
      .filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(prefix))
      .forEach((v) => sel.add(new Option(`${v.name} (${v.lang})${v.localService ? "" : " – online"}`, v.voiceURI, false, v.voiceURI === current)));
    if (sel.options.length === 1) sel.options[0].text = "Žiadny hlas pre tento jazyk – doinštaluj ho v telefóne";
  };
  fill($("#s-voice-sk"), "sk", settings.voiceSk);
  fill($("#s-voice-en"), "en", settings.voiceEn);
}
if ("speechSynthesis" in window) speechSynthesis.addEventListener("voiceschanged", () => { if (dlg.open) fillVoices(); });

function testVoice(lang, text) {
  stopSpeaking();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const uri = $(lang.startsWith("sk") ? "#s-voice-sk" : "#s-voice-en").value;
  const v = speechSynthesis.getVoices().find((x) => x.voiceURI === uri) || pickVoice(lang);
  if (v) u.voice = v;
  u.rate = Number($("#s-rate").value);
  u.pitch = Number($("#s-pitch").value);
  speechSynthesis.speak(u);
}
$("#s-test-sk").addEventListener("click", (e) => { e.preventDefault(); testVoice("sk-SK", "Dobrý deň, som Jarvis. Ako vám môžem pomôcť?"); });
$("#s-test-en").addEventListener("click", (e) => { e.preventDefault(); testVoice("en-GB", "Good day, sir. Jarvis at your service."); });
$("#s-cancel").addEventListener("click", (e) => { e.preventDefault(); dlg.close(); });
$("#s-wipe").addEventListener("click", (e) => {
  e.preventDefault();
  if (confirm("Naozaj vymazať všetky kľúče a históriu z tohto zariadenia?")) { localStorage.clear(); location.reload(); }
});

// ---------- Ovládanie ----------
function updateLangBtn() { $("#lang").textContent = settings.lang === "sk-SK" ? "SK" : "EN"; }
$("#lang").addEventListener("click", () => { settings.lang = settings.lang === "sk-SK" ? "en-US" : "sk-SK"; saveSettings(); updateLangBtn(); });
$("#mic").addEventListener("click", () => {
  if (document.body.dataset.state === "speaking") { stopSpeaking(); setState("idle"); return; }
  listening ? stopListening() : startListening();
});
$("#gear").addEventListener("click", openSettings);
$("#new").addEventListener("click", () => { if (confirm("Začať nový rozhovor?")) { messages = []; saveHistory(); renderHistory(); } });
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("#input").value;
  $("#input").value = "";
  ask(t);
});

updateLangBtn();
renderHistory();
setState("idle");
if (!settings.geminiKey) openSettings();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
