import Anthropic from "@anthropic-ai/sdk";
import { TOOL_DEFS, SERVER_TOOLS, runTool, TOOL_LABELS } from "./tools.js";

const MODEL = "claude-opus-5-5";
const $ = (s) => document.querySelector(s);

// ---------- Nastavenia ----------
const SETTINGS_KEY = "jarvis.settings";
const defaults = { apiKey: "", googleClientId: "", githubToken: "", lang: "sk-SK", effort: "low", speak: true, conversation: false, name: "" };
let settings = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- História ----------
const HIST_KEY = "jarvis.history";
let messages = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
const saveHistory = () => {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(messages.slice(-60))); } catch {}
};

function systemPrompt() {
  return `Si J.A.R.V.I.S., osobný hlasový asistent${settings.name ? " používateľa menom " + settings.name : ""}. Si pohotový, zdvorilý, s jemným humorom.
Jazyk: odpovedaj v jazyku, ktorým používateľ práve hovorí – po slovensky alebo po anglicky.
Tvoje odpovede sa často čítajú nahlas, preto v bežnej konverzácii odpovedaj stručne (1–3 vety), bez markdownu, tabuliek a emoji. Dlhší text píš len keď si ho používateľ výslovne vyžiada.
Máš nástroje na Google Kalendár, pripomienky, úlohy, vytváranie Word/PowerPoint/Excel súborov, GitHub repozitáre a vyhľadávanie na webe. Keď používateľ chce niečo z toho, použi nástroj, nevymýšľaj výsledky.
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
    if (m.role === "user") {
      const t = typeof m.content === "string" ? m.content : m.content.find?.((b) => b.type === "text")?.text;
      if (t) addBubble("user", t.replace(/^\[Teraz je[^\]]*\]\s*/, ""));
    } else if (m.role === "assistant") {
      const t = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      if (t) addBubble("assistant", t);
    }
  }
}

// ---------- Claude ----------
let busy = false;
async function ask(userText) {
  if (!userText.trim() || busy) return;
  if (!settings.apiKey) { openSettings(); addBubble("assistant", "Najprv zadaj Claude API kľúč v nastaveniach (⚙️)."); return; }
  busy = true;
  stopSpeaking();
  addBubble("user", userText);
  messages.push({ role: "user", content: [{ type: "text", text: `${nowNote()}\n${userText}` }] });
  setState("thinking");
  setStatus("Premýšľam…");

  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
  let finalText = "";
  try {
    for (let i = 0; i < 12; i++) {
      const resp = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: settings.effort },
        system: [{ type: "text", text: systemPrompt(), cache_control: { type: "ephemeral" } }],
        tools: [...TOOL_DEFS, ...SERVER_TOOLS],
        messages,
      });
      messages.push({ role: "assistant", content: resp.content });

      for (const b of resp.content) {
        if (b.type === "server_tool_use") setStatus(TOOL_LABELS[b.name] || "Pracujem…");
      }
      const text = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

      if (resp.stop_reason === "refusal") {
        finalText = text || "Prepáč, s týmto ti nepomôžem.";
        addBubble("assistant", finalText);
        break;
      }
      if (resp.stop_reason === "pause_turn") continue;

      if (resp.stop_reason === "tool_use") {
        if (text) addBubble("assistant", text);
        const calls = resp.content.filter((b) => b.type === "tool_use");
        const results = await Promise.all(
          calls.map(async (c) => {
            setStatus(TOOL_LABELS[c.name] || "Pracujem…");
            const note = addBubble("tool", TOOL_LABELS[c.name] || c.name);
            try {
              const out = await runTool(c.name, c.input ?? {}, settings, addFile);
              note.textContent += " ✓";
              return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out) };
            } catch (e) {
              note.textContent += " ✗ " + e.message;
              return { type: "tool_result", tool_use_id: c.id, content: String(e.message || e), is_error: true };
            }
          }),
        );
        messages.push({ role: "user", content: results });
        setStatus("Premýšľam…");
        continue;
      }

      finalText = text;
      if (text) addBubble("assistant", text);
      if (resp.stop_reason === "max_tokens") addBubble("tool", "(odpoveď bola príliš dlhá a skrátila sa)");
      break;
    }
  } catch (e) {
    let msg = e?.message || String(e);
    if (e instanceof Anthropic.AuthenticationError) msg = "Neplatný Claude API kľúč – skontroluj nastavenia.";
    else if (e instanceof Anthropic.RateLimitError) msg = "Príliš veľa požiadaviek, skús o chvíľu.";
    else if (e instanceof Anthropic.APIConnectionError) msg = "Nedá sa spojiť s Claude – skontroluj internet.";
    addBubble("tool", "⚠️ " + msg);
    // odstráň nedokončený ťah, aby história ostala platná
    while (messages.length && messages[messages.length - 1].role !== "assistant") messages.pop();
    if (messages.length && messages[messages.length - 1].content.some?.((b) => b.type === "tool_use")) messages.pop();
  } finally {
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
    u.rate = 1.03;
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
  $("#s-apikey").value = settings.apiKey;
  $("#s-google").value = settings.googleClientId;
  $("#s-github").value = settings.githubToken;
  $("#s-name").value = settings.name;
  $("#s-effort").value = settings.effort;
  $("#s-speak").checked = settings.speak;
  $("#s-conv").checked = settings.conversation;
  $("#s-origin").textContent = location.origin;
  dlg.showModal();
}
$("#s-save").addEventListener("click", (e) => {
  e.preventDefault();
  settings.apiKey = $("#s-apikey").value.trim();
  settings.googleClientId = $("#s-google").value.trim();
  settings.githubToken = $("#s-github").value.trim();
  settings.name = $("#s-name").value.trim();
  settings.effort = $("#s-effort").value;
  settings.speak = $("#s-speak").checked;
  settings.conversation = $("#s-conv").checked;
  saveSettings();
  dlg.close();
});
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
if (!settings.apiKey) openSettings();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
