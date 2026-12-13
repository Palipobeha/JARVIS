// Google prihlásenie (Google Identity Services) + Kalendár + Úlohy
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
].join(" ");

let tokenClient = null;
let accessToken = null;
let tokenExpiry = 0;

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Nepodarilo sa načítať Google prihlásenie."));
    document.head.appendChild(s);
  });
}

export async function googleToken(clientId, interactive = true) {
  if (accessToken && Date.now() < tokenExpiry - 60_000) return accessToken;
  if (!clientId) throw new Error("Chýba Google Client ID v nastaveniach.");
  await loadGis();
  return new Promise((resolve, reject) => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (resp) => {
        if (resp.error) return reject(new Error("Google: " + resp.error));
        accessToken = resp.access_token;
        tokenExpiry = Date.now() + resp.expires_in * 1000;
        localStorage.setItem("jarvis.googleConnected", "1");
        resolve(accessToken);
      },
      error_callback: (e) => reject(new Error("Google prihlásenie zlyhalo: " + (e?.type || e))),
    });
    tokenClient.requestAccessToken({ prompt: interactive && !localStorage.getItem("jarvis.googleConnected") ? "consent" : "" });
  });
}

async function gfetch(clientId, url, opts = {}) {
  const token = await googleToken(clientId);
  const res = await fetch(url, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (res.status === 204) return { ok: true };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google API ${res.status}: ${data?.error?.message || res.statusText}`);
  return data;
}

const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

export async function listEvents(clientId, { time_min, time_max, query }) {
  const p = new URLSearchParams({
    timeMin: new Date(time_min || Date.now()).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "25",
  });
  if (time_max) p.set("timeMax", new Date(time_max).toISOString());
  if (query) p.set("q", query);
  const data = await gfetch(clientId, `${CAL}?${p}`);
  return (data.items || []).map((e) => ({
    id: e.id,
    title: e.summary,
    start: e.start?.dateTime || e.start?.date,
    end: e.end?.dateTime || e.end?.date,
    location: e.location,
    description: e.description,
  }));
}

export async function createEvent(clientId, { title, start, end, all_day, description, location, reminder_minutes }) {
  const body = { summary: title, description, location };
  if (all_day) {
    body.start = { date: start.slice(0, 10) };
    body.end = { date: (end || start).slice(0, 10) };
  } else {
    const s = new Date(start);
    const e = end ? new Date(end) : new Date(s.getTime() + 60 * 60 * 1000);
    body.start = { dateTime: s.toISOString(), timeZone: TZ };
    body.end = { dateTime: e.toISOString(), timeZone: TZ };
  }
  if (reminder_minutes != null) {
    body.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: reminder_minutes }] };
  }
  const ev = await gfetch(clientId, CAL, { method: "POST", body: JSON.stringify(body) });
  return { id: ev.id, link: ev.htmlLink, title: ev.summary, start: ev.start };
}

export async function deleteEvent(clientId, { event_id }) {
  await gfetch(clientId, `${CAL}/${encodeURIComponent(event_id)}`, { method: "DELETE" });
  return { deleted: event_id };
}

const TASKS = "https://tasks.googleapis.com/tasks/v1/lists/@default/tasks";

export async function listTasks(clientId) {
  const data = await gfetch(clientId, `${TASKS}?showCompleted=false&maxResults=50`);
  return (data.items || []).map((t) => ({ id: t.id, title: t.title, notes: t.notes, due: t.due }));
}

export async function addTask(clientId, { title, notes, due_date }) {
  const body = { title, notes };
  if (due_date) body.due = new Date(due_date.slice(0, 10) + "T00:00:00Z").toISOString();
  const t = await gfetch(clientId, TASKS, { method: "POST", body: JSON.stringify(body) });
  return { id: t.id, title: t.title, due: t.due };
}

export async function completeTask(clientId, { task_id }) {
  const t = await gfetch(clientId, `${TASKS}/${encodeURIComponent(task_id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "completed" }),
  });
  return { id: t.id, status: t.status };
}
