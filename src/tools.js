// Nástroje, ktoré môže Claude (Jarvis) použiť
import * as G from "./google.js";
const D = () => import("./docs.js");
import * as GH from "./github.js";
import { searchWeb } from "./gemini.js";

const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const str = (description) => ({ type: "string", description });
const strArr = (description) => ({ type: "array", items: { type: "string" }, description });

export const TOOL_DEFS = [
  {
    name: "calendar_list_events",
    description: "Zobrazí udalosti z Google Kalendára používateľa v danom časovom rozsahu. Časy v ISO 8601 s posunom časového pásma.",
    input_schema: obj({ time_min: str("Začiatok rozsahu (ISO 8601). Predvolene teraz."), time_max: str("Koniec rozsahu (ISO 8601)."), query: str("Voliteľný hľadaný text.") }),
  },
  {
    name: "calendar_create_event",
    description: "Vytvorí udalosť v Google Kalendári. Ak používateľ nepovie koniec, udalosť trvá 1 hodinu.",
    input_schema: obj(
      {
        title: str("Názov udalosti"),
        start: str("Začiatok v ISO 8601 s posunom časového pásma, napr. 2026-12-14T15:00:00+01:00. Pre celodennú stačí dátum."),
        end: str("Koniec v ISO 8601 (voliteľné)"),
        all_day: { type: "boolean", description: "Celodenná udalosť" },
        description: str("Popis"),
        location: str("Miesto"),
        reminder_minutes: { type: "integer", description: "Koľko minút vopred upozorniť (voliteľné)" },
      },
      ["title", "start"],
    ),
  },
  {
    name: "calendar_delete_event",
    description: "Zmaže udalosť z kalendára podľa jej id (id získaš z calendar_list_events). Pred zmazaním sa vždy uisti, že to používateľ naozaj chce.",
    input_schema: obj({ event_id: str("ID udalosti") }, ["event_id"]),
  },
  {
    name: "create_reminder",
    description: "Nastaví pripomienku na konkrétny čas: vytvorí krátku udalosť v Google Kalendári s upozornením v čase udalosti, takže telefón zazvoní/upozorní.",
    input_schema: obj({ text: str("Čo pripomenúť"), at: str("Kedy, ISO 8601 s posunom časového pásma") }, ["text", "at"]),
  },
  { name: "tasks_list", description: "Zobrazí nesplnené úlohy (to-do) z Google Tasks.", input_schema: obj({}) },
  {
    name: "tasks_add",
    description: "Pridá úlohu (to-do) do Google Tasks, voliteľne s dátumom splnenia.",
    input_schema: obj({ title: str("Názov úlohy"), notes: str("Poznámka"), due_date: str("Dátum splnenia YYYY-MM-DD") }, ["title"]),
  },
  { name: "tasks_complete", description: "Označí úlohu ako splnenú podľa jej id.", input_schema: obj({ task_id: str("ID úlohy") }, ["task_id"]) },
  {
    name: "create_word",
    description: "Vytvorí Word dokument (.docx), ktorý si používateľ stiahne. Obsah napíš kompletne a kvalitne.",
    input_schema: obj(
      {
        filename: str("Názov súboru bez prípony"),
        title: str("Nadpis dokumentu"),
        sections: {
          type: "array",
          items: obj({ heading: str("Nadpis sekcie"), paragraphs: strArr("Odseky textu"), bullets: strArr("Odrážky") }),
        },
      },
      ["filename", "sections"],
    ),
  },
  {
    name: "create_powerpoint",
    description: "Vytvorí PowerPoint prezentáciu (.pptx) s titulnou snímkou a ďalšími snímkami s odrážkami.",
    input_schema: obj(
      {
        filename: str("Názov súboru bez prípony"),
        title: str("Názov prezentácie"),
        subtitle: str("Podnadpis"),
        slides: { type: "array", items: obj({ title: str("Nadpis snímky"), bullets: strArr("Odrážky (max ~6)"), notes: str("Poznámky rečníka") }) },
      },
      ["filename", "title", "slides"],
    ),
  },
  {
    name: "create_excel",
    description: "Vytvorí Excel tabuľku (.xlsx). Prvý riadok každého hárku je hlavička. Čísla zapisuj ako čísla.",
    input_schema: obj(
      {
        filename: str("Názov súboru bez prípony"),
        sheets: {
          type: "array",
          items: obj({ name: str("Názov hárku"), rows: { type: "array", description: "Riadky tabuľky; každý riadok je zoznam buniek ako text (čísla píš ako 12.5)", items: { type: "array", items: { type: "string" } } } }),
        },
      },
      ["filename", "sheets"],
    ),
  },
  {
    name: "web_search",
    description: "Vyhľadá aktuálne informácie na webe cez Google (počasie, správy, otváracie hodiny, ceny, výsledky, fakty, ktoré sa menia). Použi vždy, keď si nie si istý alebo ide o niečo aktuálne.",
    input_schema: obj({ query: str("Čo hľadať, celou vetou") }, ["query"]),
  },
  {
    name: "send_to_claude",
    description: "Odovzdá úlohu Claudovi (silnejšia AI v aplikácii Claude, ktorú má používateľ predplatenú). Použi, keď to používateľ chce („pošli to Claudovi“), alebo keď ide o náročnú úlohu: dlhé kvalitné texty, programovanie, zložitá analýza. Napíš kompletné, samostatné zadanie, aby Claude nepotreboval ďalší kontext.",
    input_schema: obj({ prompt: str("Kompletné zadanie pre Clauda v jazyku používateľa") }, ["prompt"]),
  },
  { name: "github_list_repos", description: "Zobrazí posledné GitHub repozitáre používateľa.", input_schema: obj({}) },
  {
    name: "github_create_repo",
    description: "Vytvorí nový GitHub repozitár (predvolene súkromný) a voliteľne doň nahrá súbory, napr. README a kód.",
    input_schema: obj(
      {
        name: str("Názov repozitára (bez medzier)"),
        description: str("Popis"),
        private: { type: "boolean", description: "Súkromný repozitár (predvolene true)" },
        files: { type: "array", items: obj({ path: str("Cesta súboru"), content: str("Obsah súboru") }, ["path", "content"]) },
      },
      ["name"],
    ),
  },
  {
    name: "github_write_file",
    description: "Vytvorí alebo prepíše súbor v existujúcom GitHub repozitári.",
    input_schema: obj({ repo: str("vlastník/repozitár"), path: str("Cesta súboru"), content: str("Obsah"), message: str("Popis zmeny (commit)") }, ["repo", "path", "content"]),
  },
];


export async function runTool(name, input, settings, onFile, onClaude) {
  const cid = settings.googleClientId;
  switch (name) {
    case "calendar_list_events": return G.listEvents(cid, input);
    case "calendar_create_event": return G.createEvent(cid, input);
    case "calendar_delete_event": return G.deleteEvent(cid, input);
    case "create_reminder": {
      const s = new Date(input.at);
      return G.createEvent(cid, { title: "⏰ " + input.text, start: s.toISOString(), end: new Date(s.getTime() + 10 * 60000).toISOString(), reminder_minutes: 0 });
    }
    case "tasks_list": return G.listTasks(cid);
    case "tasks_add": return G.addTask(cid, input);
    case "tasks_complete": return G.completeTask(cid, input);
    case "create_word": { const f = await (await D()).makeWord(input); onFile(f); return { created: f.name }; }
    case "create_powerpoint": { const f = await (await D()).makePptx(input); onFile(f); return { created: f.name }; }
    case "create_excel": { const f = await (await D()).makeExcel(input); onFile(f); return { created: f.name }; }
    case "web_search": return searchWeb({ apiKey: settings.geminiKey, model: settings.model, query: input.query });
    case "send_to_claude": onClaude(input.prompt); return { ok: true, note: "Používateľovi sa zobrazilo tlačidlo na otvorenie Clauda so zadaním (po ťuknutí sa zadanie aj skopíruje)." };
    case "github_list_repos": return GH.listRepos(settings.githubToken);
    case "github_create_repo": return GH.createRepo(settings.githubToken, input);
    case "github_write_file": return GH.putFile(settings.githubToken, input);
    default: throw new Error("Neznámy nástroj: " + name);
  }
}

export const TOOL_LABELS = {
  calendar_list_events: "📅 Pozerám kalendár",
  calendar_create_event: "📅 Pridávam udalosť",
  calendar_delete_event: "📅 Mažem udalosť",
  create_reminder: "⏰ Nastavujem pripomienku",
  tasks_list: "✅ Načítavam úlohy",
  tasks_add: "✅ Pridávam úlohu",
  tasks_complete: "✅ Odškrtávam úlohu",
  create_word: "📄 Vytváram Word",
  create_powerpoint: "📊 Vytváram PowerPoint",
  create_excel: "📈 Vytváram Excel",
  github_list_repos: "🐙 Načítavam repozitáre",
  github_create_repo: "🐙 Vytváram repozitár",
  github_write_file: "🐙 Zapisujem súbor",
  web_search: "🔎 Hľadám na webe",
  send_to_claude: "🟠 Pripravujem úlohu pre Clauda",
};
