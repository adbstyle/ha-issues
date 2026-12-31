/*
 * Familienaufgaben: Oberfläche im Stil des Atlassian Design System (design-system/), ohne Framework.
 * Zeigt nur, was der Server für das angemeldete Konto liefert; Rechte prüft
 * ausschliesslich der Server.
 */
import { tr, words, setLanguage, locale, IDEAS, ideaLabel } from "./i18n.js?v=0.8.1";

const COLS = words({ offen: "Zu erledigen", laufend: "In Arbeit", wartet: "Wartet", fertig: "Erledigt" });
const colOf = (t) => (t.completed ? "fertig" : t.status);
const PRIO = words(["Keine", "Niedrig", "Mittel", "Hoch"]);
const VIS = words({ privat: "Privat", eltern: "Eltern", familie: "Familie" });
const VIS_ICON = { privat: "lock", eltern: "parents", familie: "home" };
const VIS_HINT = words({ privat: "Nur wer sie erstellt hat", eltern: "Die Eltern-Konten", familie: "Alle in der Familie" });
const LOZ = { offen: "", laufend: "ds-lozenge-progress", wartet: "ds-lozenge-wait", fertig: "ds-lozenge-done" };
const VIEWS = words({ board: "Board", mine: "Für dich", plan: "Zeitplan", list: "Liste", ideas: "Ideen", archive: "Archiv" });
const LINK = words({ blockiert: "blockiert", blockiert_von: "wird blockiert von", haengt: "hängt zusammen mit" });
const DUE_FILTER = words({ late: "Überfällig", soon: "In 2 Tagen", week: "In 1 Woche", none: "Ohne Termin" });
const QUICK = words(["Angefragt", "Warte auf Antwort", "Erledigt, danke"]);
const ARCHIVE_DAYS = 14;
const STATIC = "/family_tasks_static";
const ASSETS = "0.8.1";
// Jede Aufgabe hat eine eigene Adresse: /family-tasks/AUF-12.
const BASE = "/family-tasks";

const FIELD = words({
  title: "Titel", due_date: "Fälligkeit", due_time: "Uhrzeit", follow_up: "Nachfassen", waiting_for: "Wartet auf",
  priority: "Priorität", status: "Spalte", tags: "Tags", assignees: "Zuständige", visibility: "Sichtbarkeit", notes: "Notiz", repeat: "Wiederholung", remind: "Erinnerung", channels: "Kanäle",
});
const ACTION = words({
  created: "Erstellt", completed: "Erledigt", reopened: "Wieder geöffnet", subtask_added: "Unteraufgabe hinzugefügt",
  subtask_removed: "Unteraufgabe entfernt", subtask_renamed: "Unteraufgabe umbenannt",
  subtask_completed: "Unteraufgabe abgehakt", subtask_reopened: "Unteraufgabe wieder offen",
});

const REPEAT = words({ "": "Nie", "1day": "Täglich", "1week": "Wöchentlich", "2week": "Alle 2 Wochen", "1month": "Monatlich", "3month": "Alle 3 Monate", "1year": "Jährlich" });
const REMIND = words({ "": "Keine", 0: "Zum Termin", 60: "1 Stunde vorher", 1440: "1 Tag vorher", 2880: "2 Tage vorher", 10080: "1 Woche vorher" });
const UNIT = words({ day: "Tage", week: "Wochen", month: "Monate", year: "Jahre" });
const repeatKey = (r) => (r ? `${r.every}${r.unit}` : "");
const repeatText = (r) => (r ? REPEAT[repeatKey(r)] || tr("Alle {n} {unit}", { n: r.every, unit: UNIT[r.unit] }) : REPEAT[""]);
const remindText = (m) => (m == null ? REMIND[""] : REMIND[m] || tr("{n} Minuten vorher", { n: m }));
// Auswahl mit dem aktuellen Wert, auch wenn er nicht in der Liste steht (z. B. per MCP gesetzt).
const select = (f, options, value, label) => `<select data-f="${f}" data-key="${f}">${Object.entries(value in options ? options : { ...options, [value]: label }).map(([k, v]) => `<option value="${k}" ${k === String(value) ? "selected" : ""}>${v}</option>`).join("")}</select>`;

const HUES = ["blue", "teal", "green", "lime", "yellow", "orange", "red", "magenta", "purple"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
const tagHue = (s) => HUES[hash(s) % HUES.length];
const key = (t) => `AUF-${t.number}`;
const taskPath = (t) => `${BASE}/${key(t)}`;
const isIdea = (t) => !t.completed && t.tags.some((x) => IDEAS.includes(x));
// Archiviert: vor mehr als 14 Tagen erledigt. Es ändert sich nichts an den Daten.
const isArchived = (t) => t.completed && (t.completed_at || "").slice(0, 10) < addDays(-ARCHIVE_DAYS);
const nextDate = (t) => [t.follow_up, t.due_date].filter(Boolean).sort()[0] || "9999";
const byUrgency = (a, b) => nextDate(a).localeCompare(nextDate(b)) || b.priority - a.priority || a.title.localeCompare(b.title, "de");
const byDone = (a, b) => (b.completed_at || "").localeCompare(a.completed_at || "");

const PATHS = {
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  chev: '<path d="m4 6 4 4 4-4"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  more: '<path d="M3 8h.1M8 8h.1M13 8h.1" stroke-width="2.4"/>',
  cal: '<path d="M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
  phone: '<path d="M4 2.5h2.2l1 3-1.6 1.3a8 8 0 0 0 3.6 3.6l1.3-1.6 3 1V12c0 1-.8 1.6-1.7 1.5C6.600 13 3 9.400 2.500 4.200 2.400 3.300 3 2.500 4 2.500z"/>',
  wait: '<path d="M4 2h8M4 14h8M5 2c0 4 6 4 6 6s-6 2-6 6M11 2c0 4-6 4-6 6s6 2 6 6"/>',
  check: '<path d="M2.5 2.5h11v11h-11zM5 8l2.2 2.2L11 6"/>',
  square: '<path d="M2.5 2.5h11v11h-11z"/>',
  tick: '<path d="m3.5 8.5 3 3 6-7"/>',
  comment: '<path d="M2.5 3h11v8H8l-3.5 3v-3h-2z"/>',
  chat: '<path d="M2 3h8v6H6l-2.500 2V9H2zM12 6h2v6h-1.500v2L10 12H7.500"/>',
  repeat: '<path d="M3 8V6.500a2 2 0 0 1 2-2h8M11 2.500l2 2-2 2M13 8v1.500a2 2 0 0 1-2 2H3M5 13.500l-2-2 2-2"/>',
  bell: '<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.500H3zM6.500 14h3"/>',
  text: '<path d="M3 4h10M3 8h10M3 12h6"/>',
  lock: '<path d="M4 7h8v7H4zM5.500 7V5a2.500 2.500 0 0 1 5 0v2"/>',
  parents: '<circle cx="6" cy="5.500" r="2.300"/><path d="M1.800 13c.5-2.600 2.200-3.600 4.200-3.600s3.700 1 4.200 3.600M10.500 3.500a2.200 2.200 0 0 1 0 4.200M12 9.800c1.300.500 2 1.600 2.300 3.200"/>',
  home: '<path d="M2.500 7.500 8 2.500l5.500 5M4 6.500v7h8v-7"/>',
  link: '<path d="M6.500 9.500l3-3M7 4.500 8.500 3a2.800 2.800 0 0 1 4 4L11 8.500M9 11.500 7.500 13a2.800 2.800 0 0 1-4-4L5 7.500"/>',
  eye: '<path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="2"/>',
  trash: '<path d="M3 4h10M6 4V2.500h4V4M4.500 4l.5 9.500h6L11.500 4"/>',
  bold: '<path d="M4.500 3H9a2.500 2.500 0 0 1 0 5H4.500zM4.500 8H9.500a2.500 2.500 0 0 1 0 5h-5z"/>',
  italic: '<path d="M7 3h5M4 13h5M9.500 3l-3 10"/>',
  head: '<path d="M3 3v10M9 3v10M3 8h6M12 7h1.500v6"/>',
  list: '<path d="M5.500 4h8M5.500 8h8M5.500 12h8M2.500 4h.5M2.500 8h.5M2.500 12h.5"/>',
  up: '<path d="m3 10 5-5 5 5"/>',
  down: '<path d="m3 6 5 5 5-5"/>',
  equal: '<path d="M3 6h10M3 10h10"/>',
};
const icon = (n, cls = "") => `<svg class="i ${cls}" aria-hidden="true" viewBox="0 0 16 16">${PATHS[n]}</svg>`;
const prioIcon = (p) => (p ? `<span class="prio p${p}" role="img" aria-label="${tr("Priorität")} ${PRIO[p]}" title="${tr("Priorität")} ${PRIO[p]}">${icon(["", "down", "equal", "up"][p])}</span>` : "");
const lozenge = (col) => `<span class="ds-lozenge ${LOZ[col]}">${COLS[col]}</span>`;
const tag = (x) => `<span class="ds-tag ds-tag-${tagHue(x)}">${esc(x)}</span>`;
const button = (act, val, html, cls = "", extra = "") => `<button type="button" class="ds-btn ${cls}" data-act="${act}" data-val="${esc(val)}" ${extra}>${html}</button>`;

// Schreibweisen, unter denen jemand mit «@» erwähnt wird; der Vorname genügt, wenn er
// eindeutig ist. Dieselbe Regel wie `mentioned` in board.py, das allein entscheidet.
function aliases(people) {
  const full = new Map(people.filter((p) => p.name.trim()).map((p) => [p.name.trim().toLowerCase(), p]));
  const firsts = new Map();
  for (const [name, p] of full) { const f = name.split(/\s+/)[0]; firsts.set(f, firsts.has(f) ? null : p); }
  return new Map([...[...firsts].filter(([, p]) => p), ...full]);
}

// Kleines Markdown: zuerst alles maskieren, dann nur bekannte Muster ersetzen.
function markdown(text, mentions = new Map()) {
  // Als Erwähnung erscheint nur, wen der Server beim Speichern als erwähnt festgehalten hat.
  const names = [...mentions.keys()].map(esc).sort((a, b) => b.length - a.length);
  const at = names.length && new RegExp(`(?<![\\p{L}\\p{N}_@./])@(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
  const chip = (all, name) => { const m = mentions.get(name.toLowerCase()); return m ? `<span class="ds-mention ${m.me ? "ds-mention-me" : ""}">@${esc(m.name)}</span>` : all; };
  const inline = (s) => (at ? s.replace(at, chip) : s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\*([^*\n]+)\*/g, "<i>$1</i>");
  let list = false, out = "";
  for (const line of esc(text).split("\n")) {
    const item = line.match(/^\s*[-*] (.*)/);
    if (item) { out += `${list ? "" : "<ul>"}<li>${inline(item[1])}</li>`; list = true; continue; }
    if (list) { out += "</ul>"; list = false; }
    const head = line.match(/^#{1,3} (.*)/);
    out += head ? `<h4>${inline(head[1])}</h4>` : line.trim() ? `<p>${inline(line)}</p>` : "";
  }
  return out + (list ? "</ul>" : "");
}

function ago(ts) {
  const min = Math.round((Date.now() - new Date(ts)) / 60000);
  if (min < 1) return tr("gerade eben");
  if (min < 60) return tr(min === 1 ? "vor {n} Minute" : "vor {n} Minuten", { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return tr(h === 1 ? "vor {n} Stunde" : "vor {n} Stunden", { n: h });
  return new Date(ts).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
}

function niceDate(d) {
  if (!d) return "";
  if (d === addDays(0)) return tr("Heute");
  if (d === addDays(1)) return tr("Morgen");
  if (d === addDays(-1)) return tr("Gestern");
  const x = new Date(d + "T12:00:00");
  const opts = { weekday: "short", day: "numeric", month: "short" };
  if (x.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return x.toLocaleDateString(locale(), opts);
}

class FamilyTasksPanel extends HTMLElement {
  constructor() {
    super();
    this.tasks = [];
    this.people = [];
    this.me = null;
    this.query = null;
    this.open = null;
    this.ref = null; // Nummer aus der Adresse
    this.filter = { who: [], tag: [], vis: [], due: [] };
    this.view = VIEWS[localStorage.getItem("family-tasks-view")] ? localStorage.getItem("family-tasks-view") : "board";
    this.mcol = "offen";
    this.create = null;
    this.pop = null;
    this.limit = 50;
    this.ui = {};
    this.unsent = {};
    this.pictures = {};
    this.denied = false;
  }

  set hass(hass) {
    this._hass = hass;
    const changed = setLanguage(hass.locale?.language || hass.language);
    if (!this.shadowRoot) this._init();
    else if (changed) { this._labels(); if (this.me) this.render(); }
    this.toggleAttribute("dark", !!hass.themes?.darkMode);
    this._readPictures(hass);
    this._subscribe();
  }
  // Profilbilder kommen von den HA-Personen, die mit einem Konto verbunden sind.
  _readPictures(hass) {
    if (hass.states === this._states) return;
    this._states = hass.states;
    const pictures = {};
    for (const [id, state] of Object.entries(hass.states || {})) {
      const { user_id, entity_picture } = state.attributes;
      // Nur Bilder vom eigenen Server: Die Oberfläche lädt nichts von fremden.
      if (id.startsWith("person.") && user_id && /^\/(?![\/\\])/.test(entity_picture || "")) pictures[user_id] = entity_picture;
    }
    const seen = JSON.stringify(pictures);
    if (seen === this._seenPictures) return;
    this._seenPictures = seen;
    this.pictures = pictures;
    if (this.me) this.render();
  }

  set narrow(narrow) {
    this._narrow = narrow;
    const menu = this.shadowRoot?.querySelector("ha-menu-button");
    if (menu) { menu.hass = this._hass; menu.narrow = narrow; }
  }

  connectedCallback() {
    // Zurück/Vor im Browser und HA-Navigation, z. B. aus einer Push-Nachricht.
    this._onUrl = () => this._readUrl();
    window.addEventListener("popstate", this._onUrl);
    window.addEventListener("location-changed", this._onUrl);
    this._readUrl();
    if (this._hass) this._subscribe();
  }

  disconnectedCallback() {
    window.removeEventListener("popstate", this._onUrl);
    window.removeEventListener("location-changed", this._onUrl);
    clearTimeout(this._retry);
    clearTimeout(this._later);
    this._later = null;
    this._endDrag();
    this._drop();
  }

  _drop() {
    this._unsub?.then((u) => u()).catch(() => {});
    this._unsub = null;
    this._fresh = false;
    this._conn?.removeEventListener("disconnected", this._offline);
    this._conn?.removeEventListener("ready", this._online);
    this._conn = null;
  }

  // Nach einem Abbruch selbst neu abonnieren: Lädt HA nach einem Neustart die Integration noch,
  // versucht es der Wiederholer weiter. Bis zum ersten Stand gilt der alte nicht als frisch.
  _watch() {
    if (this._conn) return;
    this._conn = this._hass.connection;
    this._offline = () => { this._unsub = null; this._fresh = false; };
    this._online = () => this._subscribe();
    this._conn.addEventListener("disconnected", this._offline);
    this._conn.addEventListener("ready", this._online);
  }

  _subscribe() {
    if (this._unsub || !this.isConnected) return;
    this._watch();
    // Während eines Abbruchs abonnieren bleibt in älteren HA-Versionen für immer hängen; «ready» holt es nach.
    if (!this._conn.connected) return;
    const sub = this._conn.subscribeMessage((msg) => this._event(msg), { type: "family_tasks/subscribe" }, { resubscribe: false });
    this._unsub = sub;
    sub.catch((e) => {
      if (this._unsub !== sub) return; // inzwischen überholt
      if (e.code === "unauthorized") { this.denied = true; this.render(); return; }
      this._unsub = null;
      this._retry = setTimeout(() => this._subscribe(), 3000);
    });
  }

  _event(msg) {
    if (msg.reload) {
      this._drop();
      this._retry = setTimeout(() => this._subscribe(), 1500);
      return;
    }
    const before = this.open;
    this._fresh = true;
    this.denied = !!msg.denied;
    this.tasks = msg.tasks || [];
    this.people = (msg.people || []).sort((a, b) => a.name.localeCompare(b.name, "de"));
    this.me = msg.me || null;
    this.base = msg.url || null;
    if (this.open && !this.task()) {
      // Während sie offen war gelöscht oder nicht mehr sichtbar: zurück zum Board.
      this.open = this.ref = null;
      history.replaceState(history.state, "", BASE);
    }
    this._resolve();
    if (this.open !== before) {
      this._draw();
      if (this.open && !this.create) this.showSheet();
      return;
    }
    // Bei Massenänderungen kommt ein Stand nach dem anderen: höchstens einmal je Sekunde neu
    // zeichnen, sonst blinkt das Board. Auf die eigene Eingabe folgt die Anzeige sofort.
    const wait = this._own ? 0 : (this._drawnAt || 0) + 1000 - Date.now();
    if (wait <= 0) this._draw();
    else this._later ||= setTimeout(() => this._draw(), wait);
  }

  _draw() {
    clearTimeout(this._later);
    this._later = null;
    this._own = false;
    this._drawnAt = Date.now();
    this.render();
  }

  // Die Adresse sagt, welche Aufgabe offen ist.
  _readUrl() {
    const match = location.pathname.match(/^\/family-tasks(?:\/(?:AUF-(\d+))?)?\/?$/i);
    if (!match) return; // andere Seite von HA
    const ref = match[1] ? Number(match[1]) : null;
    if (ref === this.ref) return;
    // Erst das Feld verlassen: Sein «change» speichert noch auf die alte Aufgabe, nicht auf die neue.
    const active = this.shadowRoot?.activeElement;
    if (active?.closest("#detail, #popup")) active.blur();
    this.ref = ref;
    this.open = null;
    this.ui = {};
    this.pop = null;
    // Ein angefangenes Formular bleibt über der Aufgabe offen, ein unberührtes weicht ihr.
    if (ref != null && !this.create?.touched) this.create = null;
    this._resolve();
    this.render();
    if (this.open && !this.create) this.showSheet();
  }

  // Die Nummer wird erst auflösbar, wenn der Server die Aufgaben geliefert hat.
  _resolve() {
    if (this.open || this.ref == null) return;
    this.open = this.tasks.find((t) => t.number === this.ref)?.id || null;
  }

  _init() {
    // Schriften gelten nur, wenn sie im Dokument selbst angemeldet sind, nicht im Shadow DOM.
    if (!document.getElementById("family-tasks-font")) {
      const sheet = document.createElement("link");
      sheet.id = "family-tasks-font";
      sheet.rel = "stylesheet";
      sheet.href = `${STATIC}/font.css?v=${ASSETS}`;
      document.head.appendChild(sheet);
    }
    this.attachShadow({ mode: "open" });
    const sheets = ["tokens", "components", "panel"].map((f) => `<link rel="stylesheet" href="${STATIC}/${f}.css?v=${ASSETS}">`).join("");
    this.shadowRoot.innerHTML = `${sheets}<div class="ds app">
      <header class="bar"><ha-menu-button></ha-menu-button><span class="logo">${icon("tick")}</span><b class="brand"></b>
        <label class="searchbox">${icon("search")}<input type="search" data-in="search" data-key="search"></label>
        ${button("create", "offen", `${icon("plus")}<span class="newlabel"></span>`, "ds-btn-primary")}</header>
      <div id="list"></div><div id="detail"></div><div id="dialog"></div><div id="popup"></div><div id="toast" role="status"></div></div>`;
    this._labels();
    this.narrow = this._narrow;
    this.shadowRoot.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.remove(); }, true);
    this.shadowRoot.addEventListener("click", (e) => this._click(e));
    // Die Auswahl folgt der Schreibmarke und schliesst, wenn das Feld verlassen wird.
    this.shadowRoot.addEventListener("keyup", (e) => { if (e.target.dataset.in === "comment" && /^(Arrow(Left|Right)|Home|End)$/.test(e.key)) this._suggest(); });
    this.shadowRoot.addEventListener("click", (e) => { if (e.target.dataset?.in === "comment") this._suggest(); });
    this.shadowRoot.addEventListener("focusout", (e) => { if (e.target.dataset.in === "comment") setTimeout(() => this._suggest()); });
    this.shadowRoot.addEventListener("mousedown", (e) => { if (e.target.closest(".mentions")) e.preventDefault(); });
    this.shadowRoot.addEventListener("change", (e) => this._change(e));
    this.shadowRoot.addEventListener("pointerdown", (e) => this._down(e));
    this.shadowRoot.addEventListener("contextmenu", (e) => { if (this._drag) e.preventDefault(); });
    this.shadowRoot.addEventListener("input", (e) => {
      if (e.target.dataset.in === "search") { if (this.missing()) this.close(); this.query = e.target.value; this.render(); }
      if (e.target.dataset.in === "labelq" || e.target.dataset.in === "linkq") this._filterRows(e.target.value);
      if (this.create && e.target.dataset.new) { this.create.touched = true; this.create[e.target.dataset.new] = e.target.type === "checkbox" ? e.target.checked : e.target.value; }
      if (e.target.dataset.draft === "desc") this.ui.draft = e.target.value;
      if (e.target.dataset.in === "comment") { this.mentionIndex = 0; this._suggest(); }
      if (e.target.matches("textarea[data-fit]")) this._grow(e.target);
    });
    this.shadowRoot.addEventListener("keydown", (e) => {
      // Tastendrücke nicht an die HA-Kurzbefehle weitergeben.
      e.stopPropagation();
      const k = e.target.dataset.in;
      if (k === "comment" && !e.isComposing && this._mentionKey(e)) return;
      if (e.key === "Escape") {
        if (this.pop) this.pop = null;
        else if (this.create) return this.closeCreate();
        else if (this.ui.editDesc) this.ui.editDesc = false;
        else if (this.ui.addItem) this.ui.addItem = false;
        else if (this.open) return this.close();
        return this.render();
      }
      if (e.key !== "Enter") return;
      const meta = e.metaKey || e.ctrlKey;
      if (e.target.dataset.draft === "desc") { if (meta) this.saveDesc(); return; }
      if (k === "comment") { if (meta) { e.preventDefault(); this.addComment(); } return; }
      if (e.target.classList.contains("ds-card") || e.target.classList.contains("trow")) { e.preventDefault(); return this.openTask(e.target.dataset.id); }
      if (e.target.tagName !== "INPUT" && !e.target.classList.contains("title") && e.target.dataset.f !== "sub") return;
      if (e.target.type === "checkbox") return;
      e.preventDefault();
      if (e.target.dataset.new) this.addTask();
      else if (k === "sub") this.addSub();
      else if (k === "labelq" && this.pop?.name === "labels") this.addLabel();
      else if (k === "labelq" || k === "linkq") this._pickRow(e.target.value.trim().toLowerCase());
      else if (k === "channel") this.addChannel();
      else e.target.blur();
    });
  }

  // Die Texte der Kopfzeile stehen nur einmal da und wechseln darum hier mit der Sprache.
  _labels() {
    const $ = (s) => this.shadowRoot.querySelector(s);
    $(".brand").textContent = tr("Aufgaben");
    $(".newlabel").textContent = tr("Erstellen");
    this.input("search").placeholder = tr("Suchen");
    this.input("search").setAttribute("aria-label", tr("Suchen"));
  }

  async send(type, data = {}) {
    this._own = true;
    try {
      return (await this._hass.connection.sendMessagePromise({ type: `family_tasks/${type}`, ...data })) ?? true;
    } catch (e) {
      this.toast(tr(e.message));
      this.render();
      return null;
    }
  }

  update(data, id = this.open) { return this.send("update", { task_id: id, data }); }
  task() { return this.tasks.find((t) => t.id === this.open); }
  // Aus der Adresse, aber nicht dabei. Gilt erst mit frischem Stand; vorher wird geladen.
  waiting() { return this.ref != null && !this.open; }
  missing() { return !!this.me && this._fresh && this.waiting(); }
  input(name) { return this.shadowRoot.querySelector(`[data-in="${name}"]`); }
  take(name) { const el = this.input(name); const v = el?.value.trim(); if (v) el.value = ""; return v; }
  name(id) { return this.people.find((p) => p.id === id)?.name || "?"; }
  // Nur zur Anzeige; der Server prüft Zuständige selbst.
  maySee(t, p) { return t.created_by === p.id || t.visibility === "familie" || (t.visibility === "eltern" && p.parent); }

  toast(text, undo) {
    const el = this.shadowRoot?.getElementById("toast");
    if (!el) return;
    this._undo = undo;
    el.innerHTML = `<span>${esc(text)}</span>${undo ? `<button data-act="undo">${tr("Rückgängig")}</button>` : ""}`;
    el.classList.add("on");
    clearTimeout(this._timer);
    this._timer = setTimeout(() => el.classList.remove("on"), 6000);
  }

  async toggle(id) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return this._draw();
    const done = !t.completed;
    if (await this.update({ completed: done }, id)) {
      this.toast(tr(done ? "«{title}» erledigt" : "«{title}» wieder offen", { title: t.title }), () => this.update({ completed: !done }, id));
    }
  }

  // Lag eine Aufgabe darunter, bekommt sie den Fokus zurück, sonst käme Esc nicht an.
  closeCreate() {
    this.create = null;
    this.render();
    if (this.open) this.showSheet();
  }

  openCreate(col) {
    if (this.missing()) this.close();
    const idea = this.view === "ideas";
    this.create = {
      col, title: "", notes: "", visibility: this.create?.visibility || this.me.default_visibility, priority: "0",
      assignees: this.filter.who.length === 1 && this.filter.who[0] !== "none" ? [...this.filter.who] : [], due_date: "", due_time: "", follow_up: "",
      repeat: "", remind: "", tags: idea ? ideaLabel() : this.filter.tag.length === 1 ? this.filter.tag[0] : "", more: false,
    };
    this.pop = null;
    this.render();
    this.shadowRoot.querySelector('[data-new="title"]')?.focus();
  }

  // Auch die Felder selbst setzen: Ein Neuzeichnen allein holt den alten Wert per «change» zurück.
  fillCreate(c, title, notes) {
    for (const [name, value] of Object.entries({ title, notes })) {
      c[name] = value;
      const el = this.shadowRoot.querySelector(`[data-new="${name}"]`);
      if (el) el.value = value;
    }
  }

  async addTask() {
    const c = this.create;
    const title = c.title.replace(/\s+/g, " ").trim();
    if (!title) return this.shadowRoot.querySelector('[data-new="title"]')?.focus();
    const repeat = c.repeat.match(/^(\d+)(\w+)$/);
    const data = {
      title, notes: c.notes, visibility: c.visibility, priority: Number(c.priority),
      assignees: c.assignees.filter((id) => this.maySee({ created_by: this.me.id, visibility: c.visibility }, this.people.find((p) => p.id === id))),
      tags: [...new Set(c.tags.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))],
      due_date: c.due_date || null, due_time: c.due_date ? c.due_time || null : null, follow_up: c.follow_up || null,
      repeat: c.due_date && repeat ? { every: Number(repeat[1]), unit: repeat[2] } : null,
      remind: c.due_date && c.remind !== "" ? Number(c.remind) : null,
      ...(c.col === "fertig" ? { completed: true } : { status: c.col }),
    };
    if (c.busy) return;
    c.busy = true;
    const sent = { title: c.title, notes: c.notes };
    const box = this.shadowRoot.querySelector('[data-new="more"]');
    if (box) box.disabled = true;
    // Bei «Weitere erstellen» sofort leeren: Was jetzt getippt wird, gehört zur nächsten Aufgabe.
    if (c.more) this.fillCreate(c, "", "");
    const task = await this.send("add", { data });
    c.busy = false;
    const more = this.shadowRoot.querySelector('[data-new="more"]');
    if (more) more.disabled = false;
    if (!task) {
      // Schon Weitergetipptes kommt hinter das nicht Gespeicherte.
      const join = (saved, typed, sep) => [saved, typed].filter(Boolean).join(sep);
      if (c.more && this.create === c) this.fillCreate(c, join(sent.title, c.title, " "), join(sent.notes, c.notes, "\n"));
      return;
    }
    if (this.create === c) {
      if (!c.more) this.create = null;
      this.render();
      this.shadowRoot.querySelector('[data-new="title"]')?.focus();
    }
    this.toast(tr("{key} «{title}» erstellt", { key: key(task), title: task.title }));
  }
  move(id, col) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t || colOf(t) === col) return;
    return this.update(col === "fertig" ? { completed: true } : { completed: false, status: col }, id);
  }

  // ---------- Ziehen (Maus sofort, Finger nach kurzem Halten) ----------
  _down(e) {
    this._downOn = e.target;
    const card = e.target.closest(".ds-card");
    if (!card || e.button > 0 || e.target.closest("button")) return;
    this._endDrag();
    const touch = e.pointerType === "touch";
    const d = (this._drag = { id: card.dataset.id, card, x: e.clientX, y: e.clientY, active: false });
    const start = () => {
      const r = card.getBoundingClientRect();
      d.active = true;
      d.dx = d.x - r.left; d.dy = d.y - r.top;
      d.ghost = card.cloneNode(true);
      d.ghost.classList.add("ghost");
      d.ghost.style.width = `${r.width}px`;
      this.shadowRoot.querySelector(".app").appendChild(d.ghost);
      card.classList.add("lifted");
      this.shadowRoot.querySelector(".board").classList.add("dragging");
      d.last = [d.x, d.y];
      place(d.x, d.y);
      d.scroll = setInterval(() => place(...d.last), 30);
      navigator.vibrate?.(15);
    };
    const place = (x, y) => {
      d.ghost.style.transform = `translate(${x - d.dx}px, ${y - d.dy}px) rotate(2deg)`;
      // Spalte oder, auf dem Handy, deren Reiter.
      const col = this.shadowRoot.elementFromPoint(x, y)?.closest("[data-col]");
      this.shadowRoot.querySelectorAll("[data-col]").forEach((c) => c.classList.toggle("over", c === col));
      d.col = col?.dataset.col;
      const board = this.shadowRoot.querySelector(".board"), b = board.getBoundingClientRect();
      if (x > b.right - 40) board.scrollBy(14, 0);
      else if (x < b.left + 40) board.scrollBy(-14, 0);
      if (col?.classList.contains("col")) {
        const c = col.getBoundingClientRect();
        if (y > c.bottom - 56) col.scrollBy(0, 14);
        else if (y < c.top + 72) col.scrollBy(0, -14);
      }
      const list = this.shadowRoot.querySelector("#list"), l = list.getBoundingClientRect();
      if (y > l.bottom - 56) list.scrollBy(0, 14);
      else if (y < l.top + 56 && col?.tagName !== "BUTTON") list.scrollBy(0, -14);
    };
    d.move = (ev) => {
      const far = Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8;
      if (!d.active) {
        if (!far) return;
        if (touch) return this._endDrag(); // Wischen: die Seite scrollt normal.
        start();
      }
      d.last = [ev.clientX, ev.clientY];
      place(...d.last);
    };
    d.stop = (ev) => { if (d.active) ev.preventDefault(); };
    d.up = (ev) => {
      const { active, col, id } = d;
      this._endDrag();
      if (!active) return;
      this._dragged = Date.now();
      if (ev.type === "pointerup" && col) this.move(id, col);
      else this.render();
    };
    if (touch) d.timer = setTimeout(start, 350);
    window.addEventListener("pointermove", d.move);
    window.addEventListener("pointerup", d.up);
    window.addEventListener("pointercancel", d.up);
    window.addEventListener("touchmove", d.stop, { passive: false });
  }
  _endDrag() {
    const d = this._drag;
    if (!d) return;
    this._drag = null;
    clearTimeout(d.timer);
    clearInterval(d.scroll);
    window.removeEventListener("pointermove", d.move);
    window.removeEventListener("pointerup", d.up);
    window.removeEventListener("pointercancel", d.up);
    window.removeEventListener("touchmove", d.stop);
    d.ghost?.remove();
    d.card.classList.remove("lifted");
    this.shadowRoot.querySelector(".board")?.classList.remove("dragging");
    this.shadowRoot.querySelectorAll("[data-col].over").forEach((c) => c.classList.remove("over"));
    if (d.active && this._pending) { this._pending = false; this.render(); }
  }
  async addSub() {
    const title = this.take("sub");
    if (title) await this.send("subtask/add", { task_id: this.open, title });
    this.input("sub")?.focus();
  }
  async addComment() {
    const task_id = this.open;
    const text = this.take("comment");
    if (!text || (await this.send("comment/add", { task_id, text }))) return;
    // Nicht gespeichert: Der Text kommt zurück, sobald diese Aufgabe wieder offen ist.
    this.unsent[task_id] = text;
    this.render();
  }
  // Wer in diesem Kommentar erwähnt ist, für die Darstellung.
  mentionsOf(c) {
    const ids = new Set(c.mentions || []);
    return new Map([...aliases(this.people)].filter(([, p]) => ids.has(p.id))
      .map(([alias, p]) => [esc(alias).toLowerCase(), { name: p.name, me: p.id === this.me.id }]));
  }

  // ---------- Erwähnen: «@» im Kommentar öffnet die Personenauswahl ----------
  _suggest() {
    const box = this.input("comment"), list = this.shadowRoot.querySelector(".mentions"), t = this.task();
    this.mention = null;
    if (!box || !list || !t) return;
    const typed = this.shadowRoot.activeElement === box && box.selectionStart === box.selectionEnd
      && box.value.slice(0, box.selectionStart).match(/(?:^|[\s(])@([^\s@]*)$/);
    const start = typed ? box.selectionStart - typed[1].length - 1 : null;
    if (start !== this.dismissed) this.dismissed = null;
    let found = [], blind = [];
    if (typed && this.dismissed == null) {
      const q = typed[1].toLowerCase();
      const hits = this.people.filter((p) => p.id !== this.me.id && p.name.toLowerCase().split(/\s+/).concat(p.name.toLowerCase()).some((w) => w.startsWith(q)));
      found = hits.filter((p) => this.maySee(t, p));
      // Ohne Suchbegriff nicht jede Person aufzählen, die nichts sieht.
      blind = q ? hits.filter((p) => !this.maySee(t, p)) : [];
    }
    const note = blind.length ? tr(blind.length > 1 ? "{names} sehen diese Aufgabe nicht und bekommen keine Meldung." : "{names} sieht diese Aufgabe nicht und bekommt keine Meldung.", { names: blind.map((p) => p.name).join(", ") })
      : typed && this.dismissed == null && !typed[1] && !found.length ? tr("Ausser dir sieht niemand diese Aufgabe.") : "";
    const index = Math.min(this.mentionIndex || 0, Math.max(found.length - 1, 0));
    list.hidden = !found.length && !note;
    list.innerHTML = found.map((p, i) => `<button type="button" class="ds-menuitem" role="option" tabindex="-1" id="mention-${i}" aria-selected="${i === index}" data-act="mention" data-val="${p.id}">${this.avatar(p.id)} ${esc(p.name)}</button>`).join("")
      + (note ? `<p class="note"><small>${esc(note)}</small></p>` : "");
    if (found.length) box.setAttribute("aria-activedescendant", `mention-${index}`);
    else box.removeAttribute("aria-activedescendant");
    if (!list.hidden) {
      this.mention = { start, found, index };
      list.children[index]?.scrollIntoView({ block: "nearest" });
    }
  }

  // Tasten, solange die Auswahl offen ist. Wahr heisst: erledigt.
  _mentionKey(e) {
    const m = this.mention;
    if (!m || e.metaKey || e.ctrlKey) return false;
    if (e.key === "Escape") this.dismissed = m.start;
    else if (!m.found.length) return false;
    else if (e.key === "ArrowDown") this.mentionIndex = (m.index + 1) % m.found.length;
    else if (e.key === "ArrowUp") this.mentionIndex = (m.index + m.found.length - 1) % m.found.length;
    else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) this.pickMention(m.found[m.index].id);
    else return false;
    e.preventDefault();
    this._suggest();
    return true;
  }

  pickMention(id) {
    const box = this.input("comment");
    if (!this.mention || !box) return;
    const text = `@${this.name(id)} `;
    box.setRangeText(text, this.mention.start, box.selectionStart, "end");
    this.mentionIndex = 0;
    box.focus();
    this._suggest();
  }

  async saveDesc() {
    const notes = this.ui.draft ?? this.task().notes;
    if (await this.update({ notes })) { this.ui.editDesc = false; this.render(); }
  }
  async addLabel() {
    const tag = this.take("labelq")?.toLowerCase();
    if (tag) await this.update({ tags: [...new Set([...this.task().tags, tag])] });
  }
  async addChannel() {
    const value = this.take("channel")?.replace(/\s+/g, " ");
    if (value) await this.update({ channels: [...new Set([...this.task().channels, value])] });
    this.input("channel")?.focus();
  }
  // Enter nimmt nur einen eindeutigen Treffer: die genaue Nummer, den genauen Namen oder den einzigen.
  _pickRow(q) {
    if (!q) return;
    const rows = [...this.shadowRoot.querySelectorAll(".pop [data-search]:not([hidden])")];
    const number = q.startsWith("auf-") ? q : `auf-${q}`;
    const hit = rows.find((r) => r.dataset.search === q || r.dataset.search.split(" ")[0] === number);
    // Genauer Titel zählt nur bei Aufgaben (sie beginnen mit der Nummer) und nur, wenn er einmal vorkommt.
    const titled = rows.filter((r) => r.dataset.search.startsWith("auf-") && r.dataset.search === `${r.dataset.search.split(" ")[0]} ${q}`);
    (hit || (titled.length === 1 ? titled[0] : rows.length === 1 ? rows[0] : null))?.click();
  }
  _filterRows(q) {
    this.shadowRoot.querySelectorAll(".pop [data-search]").forEach((r) => { r.hidden = !r.dataset.search.includes(q.toLowerCase()); });
  }
  // Formatierung als Markdown in die Beschreibung einsetzen.
  format(kind) {
    const el = this.shadowRoot.querySelector('[data-draft="desc"]');
    const { selectionStart: a, selectionEnd: b, value } = el;
    const sel = value.slice(a, b);
    const next = {
      bold: `**${sel || tr("fett")}**`, italic: `*${sel || tr("kursiv")}*`, link: `[${sel || tr("Text")}](https://)`,
      list: (a && value[a - 1] !== "\n" ? "\n" : "") + (sel || tr("Punkt")).split("\n").map((l) => `- ${l}`).join("\n"),
      head: (a && value[a - 1] !== "\n" ? "\n" : "") + `## ${sel || tr("Titel")}`,
    }[kind];
    el.setRangeText(next, a, b, "end");
    this.ui.draft = el.value;
    el.focus();
  }

  openTask(id) {
    if (!this.tasks.some((t) => t.id === id)) return this._draw(); // inzwischen gelöscht
    this._show(id);
    // Der Vermerk sagt beim Schliessen, dass «Zurück» wieder zum Board führt.
    history.pushState({ ...history.state, familyTask: true }, "", taskPath(this.task()));
    this.render();
    this.showSheet();
  }
  switchTask(id) {
    this._show(id);
    history.replaceState(history.state, "", taskPath(this.task()));
    this.render();
    this.showSheet();
  }
  _show(id) { this.open = id; this.ref = this.task().number; this.ui = {}; this.pop = null; }
  // Fokus ins Fenster, damit die Tastatur (Esc) dort ankommt.
  showSheet() {
    this.shadowRoot.querySelector(".sheet")?.scrollTo(0, 0);
    this.shadowRoot.querySelector(".sheet .modal")?.focus({ preventScroll: true });
  }
  close() {
    this.open = this.ref = null;
    this.pop = null;
    // Direkt über den Link geöffnet gibt es kein Zurück, nur das Board.
    if (history.state?.familyTask) history.back();
    else history.replaceState(history.state, "", BASE);
    this.render();
  }

  // Die Adresse, die auch unterwegs geht, nennt der Server; kennt er keine, gilt die aktuelle.
  url(t) { return `${(this.base || location.origin).replace(/\/$/, "")}${taskPath(t)}`; }

  // Ohne HTTPS (Heimnetz) gibt es `navigator.clipboard` nicht.
  async copyLink() {
    const url = this.url(this.task());
    try {
      await navigator.clipboard.writeText(url);
    } catch (_) {
      const box = document.createElement("textarea");
      box.value = url;
      const before = this.shadowRoot.activeElement;
      this.shadowRoot.querySelector(".app").appendChild(box);
      box.select();
      const copied = document.execCommand("copy");
      box.remove();
      before?.focus({ preventScroll: true });
      if (!copied) return this.toast(tr("Link nicht kopiert: {url}", { url }));
    }
    this.toast(tr("Link kopiert"));
  }

  async _click(e) {
    const link = e.target.closest("a");
    if (link) {
      // Die Nummer im Kopf ist ein echter Link (neuer Tab, «Link kopieren»); ein Klick bleibt hier.
      if (link.classList.contains("keylink") && !(e.metaKey || e.ctrlKey || e.shiftKey)) e.preventDefault();
      return;
    }
    if (!this.pop && e.target.classList.contains("sheet") && this._downOn === e.target) return this.close();
    // Klick neben ein offenes Menü schliesst nur das Menü.
    const inPop = e.target.closest(".pop");
    const trigger = e.target.closest('[data-act="pop"]');
    if (this.pop && !inPop && !trigger) {
      // Nur beim Zeiger (detail > 0): Ein Tastendruck hat keinen Mausdruck, _downOn wäre veraltet.
      if (e.detail && this._downOn?.closest?.(".pop")) return;
      this.pop = null;
      return this.render();
    }
    const el = e.target.closest("[data-act]");
    if (!el || Date.now() - (this._dragged || 0) < 300) return;
    const { act, id, val } = el.dataset;
    const t = this.task();
    const active = this.shadowRoot.activeElement;
    if (active && (active.type === "date" || active.type === "time")) active.blur();
    switch (act) {
      case "pop": {
        if (this.pop?.name === val) { this.pop = null; return this.render(); }
        this.ui.linkKind = this.ui.linkKind || "blockiert";
        const r = el.getBoundingClientRect();
        this.pop = { name: val, x: Math.max(8, Math.min(r.left, window.innerWidth - 312)), y: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - 380)) };
        return this.render();
      }
      case "tocol": this.pop = null; this.move(t.id, val); return this.render();
      case "popclose": this.pop = null; return this.render();
      case "label": {
        const set = new Set(t.tags);
        set.has(val) ? set.delete(val) : set.add(val);
        return this.update({ tags: [...set] });
      }
      case "addlabel": return this.addLabel();
      case "addchannel": return this.addChannel();
      case "chandel": return this.update({ channels: t.channels.filter((x) => x !== val) });
      case "editdesc": this.ui.editDesc = true; this.ui.draft = t.notes; this.render(); return this.shadowRoot.querySelector('[data-draft="desc"]')?.focus();
      case "canceldesc": this.ui.editDesc = false; return this.render();
      case "savedesc": return this.saveDesc();
      case "fmt": return this.format(val);
      case "additem": this.ui.addItem = true; this.ui.list = true; this.pop = null; this.render(); return this.input("sub")?.focus();
      case "canceladd": this.ui.addItem = false; return this.render();
      case "hidedone": this.ui.hideDone = !this.ui.hideDone; return this.render();
      case "comment": return this.addComment();
      case "mention": return this.pickMention(val);
      case "dellist":
        if (!t.subtasks.length) { this.ui.list = this.ui.addItem = false; return this.render(); }
        this.ui.confirmList = true; return this.render();
      case "keeplist": this.ui.confirmList = false; return this.render();
      case "reallydellist": {
        this.ui.confirmList = this.ui.list = this.ui.addItem = false;
        for (const s of t.subtasks) await this.send("subtask/delete", { task_id: t.id, subtask_id: s.id });
        return this.render();
      }
      case "comdel": return this.send("comment/delete", { task_id: this.open, comment_id: id });
      case "open": return this.openTask(id);
      case "back": return this.close();
      case "copylink": return this.copyLink();
      case "toggle": e.stopPropagation(); return this.toggle(id);
      case "undo": this.shadowRoot.getElementById("toast").classList.remove("on"); return this._undo?.();
      case "view": this.view = val; this.limit = 50; this.pop = null; localStorage.setItem("family-tasks-view", val); return this.render();
      case "mcol": this.mcol = val; return this.render();
      case "more": this.limit += 100; return this.render();
      case "alldone": this.allDone = true; return this.render();
      case "create": return this.openCreate(val || "offen");
      case "closecreate": return this.closeCreate();
      case "add": return this.addTask();
      case "newvis": this.create.touched = true; this.create.visibility = val; return this.render();
      case "newperson": {
        const set = new Set(this.create.assignees);
        set.has(val) ? set.delete(val) : set.add(val);
        this.create.assignees = [...set];
        this.create.touched = true;
        return this.render();
      }
      // Mehrfachauswahl: Das Menü bleibt offen, ein zweiter Klick wählt ab.
      case "who": case "ftag": case "fvis": case "fdue": {
        const f = act === "who" ? "who" : act.slice(1);
        this.filter[f] = this.filter[f].includes(val) ? this.filter[f].filter((x) => x !== val) : [...this.filter[f], val];
        return this.render();
      }
      case "moredesc": this.ui.moreDesc = !this.ui.moreDesc; return this.render();
      case "fclear": this.query = null; this.shadowRoot.querySelector('[data-in="search"]').value = ""; this.filter = { who: [], tag: [], vis: [], due: [] }; return this.render();
      case "tab": this.ui.tab = val; return this.render();
      case "quick": {
        const c = this.input("comment");
        // Stehen erst Erwähnungen da, kommt der Baustein dahinter.
        const names = [...aliases(this.people).keys()].sort((a, b) => b.length - a.length);
        let rest = c.value.toLowerCase();
        for (const n of names) rest = rest.replaceAll(`@${n}`, "");
        c.value = rest !== c.value.toLowerCase() && !rest.trim() ? `${c.value.trimEnd()} ${val}` : val;
        return c.focus();
      }
      case "linkkind": this.ui.linkKind = val; return this.render();
      case "link": this.pop = null; this.render(); return this.send("link/add", { task_id: this.open, target_id: val, kind: this.ui.linkKind });
      case "unlink": return this.send("link/delete", { task_id: this.open, target_id: val });
      case "follow-link": return this.switchTask(val);
      case "unidea": return this.update({ tags: this.tasks.find((x) => x.id === id).tags.filter((x) => !IDEAS.includes(x)) }, id);
      case "ai": {
        const enabled = !this.me.ai_access;
        if (await this.send("ai_access", { enabled })) this.toast(tr(enabled ? "KI-Zugriff für dein Konto ist an" : "KI-Zugriff ist aus"));
        return;
      }
      case "vis": this.pop = null; return this.update({ visibility: val });
      case "person": {
        const set = new Set(t.assignees);
        set.has(val) ? set.delete(val) : set.add(val);
        return this.update({ assignees: [...set] });
      }
      case "prio": this.pop = null; return this.update({ priority: Number(val) });
      case "due": return this.update({ due_date: val === "none" ? null : addDays(Number(val)), ...(val === "none" ? { due_time: null } : {}) });
      case "follow": return this.update({ follow_up: val === "none" ? null : addDays(Number(val)) });
      case "subtoggle": {
        const s = t.subtasks.find((x) => x.id === id);
        return this.send("subtask/update", { task_id: this.open, subtask_id: id, completed: !s.completed });
      }
      case "subdel": return this.send("subtask/delete", { task_id: this.open, subtask_id: id });
      case "addsub": return this.addSub();
      case "delete": this.ui.confirm = true; return this.render();
      case "cancel": this.ui.confirm = false; return this.render();
      case "reallydelete": {
        const task_id = this.open;
        this.close();
        if (await this.send("delete", { task_id })) this.toast(tr("Aufgabe gelöscht"));
        return;
      }
    }
  }

  _change(e) {
    const el = e.target;
    if (this.create && el.dataset.new) {
      this.create.touched = true;
      this.create[el.dataset.new] = el.type === "checkbox" ? el.checked : el.value;
      if (["col", "visibility"].includes(el.dataset.new)) this.render();
      return;
    }
    const f = el.dataset.f;
    const t = this.task();
    if (!f || !t) return;
    const v = el.value;
    switch (f) {
      case "title": return v.trim() ? this.update({ title: v.replace(/\s+/g, " ").trim() }) : this.render();
      case "notes": return this.update({ notes: v });
      case "waiting_for": return this.update({ waiting_for: v });
      case "due_date": return this.update({ due_date: v || null, ...(v ? {} : { due_time: null }) });
      case "due_time": return this.update({ due_time: v || null });
      case "repeat": { const m = v.match(/^(\d+)(\w+)$/); return this.update({ repeat: m ? { every: Number(m[1]), unit: m[2] } : null }); }
      case "remind": return this.update({ remind: v === "" ? null : Number(v) });
      case "follow_up": return this.update({ follow_up: v || null });
      case "sub": return v.trim() ? this.send("subtask/update", { task_id: this.open, subtask_id: el.dataset.id, title: v.replace(/\s+/g, " ").trim() }) : this.render();
    }
  }

  // ---------- Darstellung ----------
  render() {
    if (!this.shadowRoot) return;
    if (this._drag?.active) { this._pending = true; return; }
    // Angefangene Eingaben gehören zu ihrer Aufgabe und dürfen nicht auf eine andere wandern.
    if (this._drawn !== this.open) {
      this._drawn = this.open;
      this.shadowRoot.querySelector("#detail").innerHTML = "";
      this.shadowRoot.querySelector("#popup").innerHTML = "";
    }
    const active = this.shadowRoot.activeElement;
    // Datumsfelder nicht unter den Fingern neu zeichnen.
    if (active && (active.type === "date" || active.type === "time")) {
      active.addEventListener("blur", () => this.render(), { once: true });
      return;
    }
    // Angefangene Eingaben in Titel, Checkliste oder «Wartet auf» nicht überschreiben.
    if (active?.dataset.f && active.matches("input, textarea") && active.value !== active.defaultValue) {
      active.addEventListener("blur", () => this.render(), { once: true });
      return;
    }
    const focus = active?.dataset.key;
    const value = active?.value, pos = active?.selectionStart;
    const $ = (s) => this.shadowRoot.querySelector(s);
    const drafts = [...this.shadowRoot.querySelectorAll("#detail [data-in], #popup [data-in]")].map((el) => [el.dataset.in, el.value]);
    const scroll = $(".sheet")?.scrollTop;
    const dialog = $(".blanket.form")?.scrollTop;
    const left = $(".board")?.scrollLeft;
    const page = $("#list").scrollTop;
    const menu = $(".pop")?.scrollTop;
    const columns = [...this.shadowRoot.querySelectorAll(".col")].map((c) => [c.dataset.col, c.scrollTop]);
    const bars = [".pagehead .ds-tabs", ".toolbar", ".coltabs"].map((s) => [s, $(s)?.scrollLeft]);

    const list = this.denied
      ? `<p class="empty">${tr("Dieses Konto gehört nicht zur Familie.")}</p>`
      : !this.me || (this.waiting() && !this._fresh) ? `<p class="empty">${tr("Lädt …")}</p>` : this.missing() ? this.missingHtml() : this.listHtml();
    // Nur ersetzen, wenn sich etwas Sichtbares ändert: Sonst blinken bei jeder Änderung die Bildlaufleisten.
    if (list !== this._list) $("#list").innerHTML = this._list = list;
    const t = this.task();
    $("#detail").innerHTML = t && !this.denied ? this.detailHtml(t) : "";
    $("#dialog").innerHTML = this.create && !this.denied ? this.createHtml() : "";
    $("#popup").innerHTML = this.denied || !this.me ? "" : this.popHtml(t);
    this._filterRows(drafts.find(([n]) => n === "labelq" || n === "linkq")?.[1] || "");

    for (const [name, v] of drafts) { const el = this.input(name); if (el && v) el.value = v; }
    if (scroll) $(".sheet") && ($(".sheet").scrollTop = scroll);
    if (dialog) $(".blanket.form") && ($(".blanket.form").scrollTop = dialog);
    if (left) $(".board") && ($(".board").scrollLeft = left);
    $("#list").scrollTop = page;
    if (menu) $(".pop") && ($(".pop").scrollTop = menu);
    for (const [col, y] of columns) if (y) $(`.col[data-col="${col}"]`) && ($(`.col[data-col="${col}"]`).scrollTop = y);
    for (const [s, x] of bars) if (x) $(s) && ($(s).scrollLeft = x);
    this._fit();
    if (focus) {
      const el = this.shadowRoot.querySelector(`[data-key="${focus}"]`);
      if (el) {
        if (el.dataset.in) el.value = value;
        el.focus({ preventScroll: true });
        if (pos != null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch (_) { /* andere Feldtypen */ }
      }
    }
    // Erst nach dem Fokus: Er würde den Text sonst mit dem alten, leeren Feld überschreiben.
    const unsent = t && this.unsent[t.id], box = this.input("comment");
    if (unsent && box && !box.value) { box.value = unsent; delete this.unsent[t.id]; }
    this._suggest();
  }

  // Nach dem Zeichnen: Höhen messen.
  _fit() {
    const root = this.shadowRoot;
    root.querySelectorAll("textarea[data-fit]").forEach((el) => this._grow(el));
    const desc = root.querySelector(".md.desc");
    if (desc) {
      const long = desc.scrollHeight > 260;
      root.querySelector(".more-desc").hidden = !long;
      if (!long) desc.classList.remove("clip");
    }
  }
  _grow(el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`; }

  filtered() {
    const q = (this.query || "").trim().toLowerCase();
    const today = addDays(0);
    const due = { late: (d) => d < today, soon: (d) => d >= today && d <= addDays(2), week: (d) => d >= today && d <= addDays(7) };
    const { who, tag: tags, vis, due: when } = this.filter;
    return this.tasks.filter((t) =>
      // Innerhalb eines Filters gilt «oder», zwischen den Filtern «und».
      (!who.length || who.some((w) => (w === "none" ? !t.assignees.length : t.assignees.includes(w)))) &&
      (!tags.length || tags.some((x) => t.tags.includes(x))) &&
      (!vis.length || vis.includes(t.visibility)) &&
      (!when.length || when.some((d) => (d === "none" ? nextDate(t) === "9999" : !t.completed && due[d](nextDate(t))))) &&
      (!q || [key(t), t.title, t.notes, t.waiting_for, ...t.channels, ...t.tags, ...t.subtasks.map((s) => s.title)].join(" ").toLowerCase().includes(q)));
  }

  isFiltered() { return !!this.query || Object.values(this.filter).some((v) => v.length); }

  avatar(id, cls = "") {
    const name = this.name(id);
    const words = name.trim().split(/\s+/);
    const initials = words.length > 1 ? words[0][0] + words.at(-1)[0] : name.slice(0, 2);
    const hues = ["", "ds-avatar-teal", "ds-avatar-magenta", "ds-avatar-orange"];
    const index = Math.max(0, this.people.findIndex((p) => p.id === id));
    const picture = this.pictures[id];
    // Die Initialen bleiben darunter liegen, falls das Bild nicht lädt.
    return `<span class="ds-avatar ${hues[index % hues.length]} ${cls}" title="${esc(name)}">${esc(initials.toUpperCase())}${picture ? `<img src="${esc(picture)}" alt="" draggable="false">` : ""}</span>`;
  }

  // Gleich für «gibt es nicht» und «darfst du nicht sehen»: Der Link verrät nichts.
  missingHtml() {
    return `<div class="empty"><h2>${tr("Diese Aufgabe kann nicht angezeigt werden")}</h2>
      <p>${tr("{key} wurde gelöscht oder ist für dich nicht sichtbar.", { key: `AUF-${this.ref}` })}</p>${button("back", "", tr("Zum Board"), "ds-btn-primary")}</div>`;
  }

  listHtml() {
    const all = this.filtered();
    const open = all.filter((t) => !t.completed && !isIdea(t));
    const ideas = this.tasks.filter(isIdea).length;
    const people = this.people.map((p) => `<button type="button" class="face ${this.filter.who.includes(p.id) ? "on" : ""}" data-act="who" data-val="${p.id}" aria-pressed="${this.filter.who.includes(p.id)}" aria-label="${esc(tr("Nach {name} filtern", { name: p.name }))}">${this.avatar(p.id, "ds-avatar-lg")}</button>`).join("");
    const tabs = Object.entries(VIEWS).map(([k, v]) => `<button type="button" class="ds-tab" role="tab" aria-selected="${this.view === k}" data-act="view" data-val="${k}">${v}${k === "ideas" && ideas ? ` <span class="ds-badge">${ideas}</span>` : ""}</button>`).join("");
    const drop = (name, label, values, text) => button("pop", name,
      `${esc(values.length === 1 ? text(values[0]) : label)}${values.length > 1 ? ` <span class="ds-badge">${values.length}</span>` : ""} ${icon("chev")}`, values.length ? "ds-btn-selected" : "");
    const ai = this.me.ai_access;
    const body = {
      board: () => this.boardHtml(all.filter((t) => !isIdea(t) && !isArchived(t))),
      mine: () => this.planHtml(open.filter((t) => t.assignees.includes(this.me.id))),
      plan: () => this.planHtml(open),
      list: () => this.groupsHtml(Object.entries(COLS).filter(([c]) => c !== "fertig").map(([c, l]) => [l, open.filter((t) => colOf(t) === c).sort(byUrgency)])),
      ideas: () => this.tableHtml(all.filter(isIdea).sort((a, b) => b.number - a.number), true),
      archive: () => this.tableHtml(all.filter(isArchived).sort(byDone)),
    }[this.view]();
    return `<div class="pagehead">
        <div class="crumbs">${tr("Familie / Aufgaben")}</div>
        <div class="titlerow"><h1>${tr("Aufgaben")}</h1><div class="faces">${people}</div><span class="grow"></span>
          ${button("pop", "ai", `${icon("eye")} <span>${tr(ai ? "KI-Zugriff an" : "KI-Zugriff aus")}</span>`, `ds-btn-subtle ${ai ? "ds-btn-selected" : ""}`)}</div>
        <nav class="ds-tabs" role="tablist" aria-label="${tr("Ansicht")}">${tabs}</nav>
      </div>
      <div class="toolbar">${drop("fwho", tr("Zuständig"), this.filter.who, (v) => (v === "none" ? tr("Niemand") : this.name(v)))}${drop("ftag", tr("Label"), this.filter.tag, (v) => v)}${drop("fvis", tr("Sichtbarkeit"), this.filter.vis, (v) => VIS[v])}${drop("fdue", tr("Termin"), this.filter.due, (v) => DUE_FILTER[v])}
        ${this.isFiltered() ? `${button("fclear", "", tr("Filter zurücksetzen"), "ds-btn-subtle")}<small>${tr("{n} von {total}", { n: all.length, total: this.tasks.length })}</small>` : ""}</div>
      ${body}`;
  }

  boardHtml(tasks) {
    const tabs = Object.entries(COLS).map(([col, label]) => `<button type="button" class="ds-tab" aria-selected="${this.mcol === col}" data-act="mcol" data-val="${col}" data-col="${col}">${label} <span class="ds-badge">${tasks.filter((t) => colOf(t) === col).length}</span></button>`).join("");
    const columns = Object.entries(COLS).map(([col]) => {
      const items = tasks.filter((t) => colOf(t) === col).sort(col === "fertig" ? byDone : byUrgency);
      return `<section class="ds-column col ${this.mcol === col ? "current" : ""}" data-col="${col}">
        <h2>${lozenge(col)}<span class="ds-badge">${items.length}</span></h2>
        ${(col === "fertig" && !this.allDone ? items.slice(0, 20) : items).map((t) => this.cardHtml(t)).join("")}
        ${col === "fertig" && !this.allDone && items.length > 20 ? button("alldone", "", tr("Alle {n} anzeigen", { n: items.length }), "ds-btn-subtle") : ""}
        ${button("create", col, `${icon("plus")} ${tr("Aufgabe erstellen")}`, "ds-btn-subtle addcard")}
        ${col === "fertig" ? `<small class="hint">${tr("Ältere findest du im Archiv.")}</small>` : ""}</section>`;
    }).join("");
    return `<div class="coltabs ds-tabs">${tabs}</div><div class="board">${columns}</div>`;
  }

  date(t, field) {
    const d = t[field];
    const cls = t.completed ? "ds-date-done" : d < addDays(0) || (field === "follow_up" && d === addDays(0)) ? "ds-date-late" : d <= addDays(1) ? "ds-date-soon" : "";
    const follow = field === "follow_up";
    return `<span class="ds-date ${cls}" title="${tr(follow ? "Nachfassen" : "Frist")}">${icon(follow ? "phone" : "cal")}${follow ? `${tr("Nachfassen")} ` : ""}${esc(niceDate(d))}${!follow && t.due_time ? " " + esc(t.due_time) : ""}</span>`;
  }

  cardHtml(t) {
    const meta = (name, text, title) => `<span class="meta" title="${esc(title)}">${icon(name)}${text}</span>`;
    const dates = [
      t.due_date ? this.date(t, "due_date") : "",
      t.follow_up ? this.date(t, "follow_up") : "",
      t.waiting_for ? `<span class="ds-date" title="${tr("Wartet auf")}">${icon("wait")}${esc(t.waiting_for)}</span>` : "",
    ].join("");
    const info = [
      prioIcon(t.priority),
      t.subtasks.length ? meta("check", `${t.subtasks.filter((s) => s.completed).length}/${t.subtasks.length}`, tr("Checkliste")) : "",
      t.comments.length ? meta("comment", t.comments.length, tr("Kommentare")) : "",
      t.channels.length ? meta("chat", t.channels.length, tr("Kanäle")) : "",
      t.notes ? meta("text", "", tr("Beschreibung")) : "",
      t.links.length ? meta("link", t.links.length, tr("Verknüpfungen")) : "",
      t.repeat ? meta("repeat", "", repeatText(t.repeat)) : "",
      t.remind != null && t.due_date ? meta("bell", "", remindText(t.remind)) : "",
      t.visibility !== "familie" ? meta(VIS_ICON[t.visibility], VIS[t.visibility], tr("Sichtbar für")) : "",
    ].join("");
    return `<div class="ds-card ${t.completed ? "done" : ""}" tabindex="0" data-act="open" data-id="${t.id}">
      ${t.tags.length ? `<div class="chips">${t.tags.map(tag).join("")}</div>` : ""}
      <div class="t">${esc(t.title)}</div>
      ${dates ? `<div class="chips">${dates}</div>` : ""}
      <div class="ds-card-foot">
        <button type="button" class="done-toggle" data-act="toggle" data-id="${t.id}" aria-label="${tr(t.completed ? "Wieder öffnen" : "Erledigen")}" title="${tr(t.completed ? "Wieder öffnen" : "Erledigen")}">${icon(t.completed ? "check" : "square")}</button>
        <span class="key">${key(t)}</span>${info}<span class="who">${t.assignees.map((id) => this.avatar(id)).join("")}</span></div></div>`;
  }

  rowHtml(t, idea) {
    return `<div class="trow ${t.completed ? "done" : ""}" tabindex="0" data-act="open" data-id="${t.id}">
      <button type="button" class="done-toggle" data-act="toggle" data-id="${t.id}" aria-label="${tr(t.completed ? "Wieder öffnen" : "Erledigen")}">${icon(t.completed ? "check" : "square")}</button>
      <span class="key">${key(t)}</span><span class="t">${esc(t.title)}</span>
      <span class="status">${lozenge(colOf(t))}</span>
      <span class="when">${t.follow_up && !t.completed && (!t.due_date || t.follow_up <= t.due_date) ? this.date(t, "follow_up") : t.due_date ? this.date(t, "due_date") : ""}</span>
      <span class="pr">${prioIcon(t.priority)}</span>
      <span class="vis">${icon(VIS_ICON[t.visibility])}${VIS[t.visibility]}</span>
      <span class="who">${t.assignees.map((id) => this.avatar(id)).join("")}</span>
      ${idea ? `<button type="button" class="ds-btn promote" data-act="unidea" data-id="${t.id}">${tr("Zur Aufgabe machen")}</button>` : ""}</div>`;
  }

  tableHtml(items, ideas = false) {
    if (!items.length) return `<p class="empty">${ideas ? tr("Keine Ideen. Eine Idee ist eine Aufgabe mit dem Label «{label}».", { label: ideaLabel() }) : tr("Hier ist nichts.")}</p>`;
    return `<div class="table">${items.slice(0, this.limit).map((t) => this.rowHtml(t, ideas)).join("")}
      ${items.length > this.limit ? button("more", "", tr("Mehr anzeigen ({n})", { n: items.length - this.limit }), "ds-btn-subtle") : ""}</div>`;
  }

  groupsHtml(groups) {
    let left = this.limit * 2;
    const out = groups.filter(([, items]) => items.length).map(([label, items]) => {
      const shown = items.slice(0, Math.max(0, left));
      left -= shown.length;
      return `<h2 class="group">${label} <span class="ds-badge">${items.length}</span></h2>${shown.map((t) => this.rowHtml(t)).join("")}`;
    }).join("");
    return out ? `<div class="table">${out}${left <= 0 ? button("more", "", tr("Mehr anzeigen"), "ds-btn-subtle") : ""}</div>` : `<p class="empty">${tr("Hier ist nichts.")}</p>`;
  }

  planHtml(items) {
    const today = addDays(0), week = addDays(7), month = addDays(30);
    const late = (t) => (t.due_date && t.due_date < today) || (t.follow_up && t.follow_up <= today);
    const sorted = [...items].sort(byUrgency);
    const rest = sorted.filter((t) => !late(t));
    return this.groupsHtml([
      [tr("Überfällig und heute nachfassen"), sorted.filter(late)],
      [tr("Nächste 7 Tage"), rest.filter((t) => nextDate(t) <= week)],
      [tr("Nächste 30 Tage"), rest.filter((t) => nextDate(t) > week && nextDate(t) <= month)],
      [tr("Später"), rest.filter((t) => nextDate(t) > month && nextDate(t) !== "9999")],
      [tr("Ohne Termin"), rest.filter((t) => nextDate(t) === "9999")],
    ]);
  }

  linksOf(t) {
    // Der Server liefert beide Richtungen.
    return t.links.map((l) => ({ id: l.id, kind: l.type })).map((l) => ({ ...l, task: this.tasks.find((x) => x.id === l.id) })).filter((l) => l.task);
  }

  detailHtml(t) {
    const mine = t.created_by === this.me.id;
    const head = (title, extra = "") => `<div class="head"><h2>${title}</h2><span class="grow"></span>${extra}</div>`;
    const field = (label, pop, html) => `<div class="field"><span class="ds-label">${label}</span><button type="button" class="value" data-act="pop" data-val="${pop}">${html || `<span class="none">${tr("Keine Angabe")}</span>`}</button></div>`;
    const col = colOf(t);

    const desc = this.ui.editDesc
      ? `<div class="editor"><div class="tools">${[["head", "Titel"], ["bold", "Fett"], ["italic", "Kursiv"], ["list", "Liste"], ["link", "Link"]].map(([k, l]) => button("fmt", k, icon(k), "ds-btn-subtle ds-btn-icon", `aria-label="${tr(l)}" title="${tr(l)}"`)).join("")}</div>
          <textarea class="ds-field" rows="9" data-draft="desc" data-key="desc" maxlength="20000">${esc(this.ui.draft ?? t.notes)}</textarea></div>
          <div class="chips">${button("savedesc", "", tr("Speichern"), "ds-btn-primary")}${button("canceldesc", "", tr("Abbrechen"), "ds-btn-subtle")}</div>`
      : t.notes
        ? `<div class="md desc ${this.ui.moreDesc ? "" : "clip"}" data-act="editdesc">${markdown(t.notes)}</div>${button("moredesc", "", tr(this.ui.moreDesc ? "Weniger anzeigen" : "Mehr anzeigen"), "ds-btn-subtle more-desc", "hidden")}`
        : `<button type="button" class="placeholder" data-act="editdesc">${tr("Beschreibung hinzufügen …")}</button>`;

    const done = t.subtasks.filter((s) => s.completed).length;
    const percent = t.subtasks.length ? Math.round((100 * done) / t.subtasks.length) : 0;
    const items = t.subtasks.filter((s) => !(this.ui.hideDone && s.completed)).map((s) => `<div class="item ${s.completed ? "done" : ""}">
      <button type="button" class="check" data-act="subtoggle" data-id="${s.id}" aria-label="${tr("Abhaken")}" aria-pressed="${s.completed}"><b>${s.completed ? icon("tick") : ""}</b></button>
      <textarea class="bare" rows="1" data-fit data-f="sub" data-id="${s.id}" data-key="sub-${s.id}" maxlength="255">${esc(s.title)}</textarea>
      <button type="button" class="ds-btn ds-btn-subtle ds-btn-icon" data-act="subdel" data-id="${s.id}" aria-label="${tr("Element entfernen")}">${icon("close")}</button></div>`).join("");
    const checklist = t.subtasks.length || this.ui.list ? `<section>
      ${head(tr("Checkliste"), this.ui.confirmList
        ? `${button("reallydellist", "", tr("Ja, löschen"), "ds-btn-danger")}${button("keeplist", "", tr("Abbrechen"), "ds-btn-subtle")}`
        : `${done ? button("hidedone", "", this.ui.hideDone ? tr("Erledigte anzeigen ({n})", { n: done }) : tr("Erledigte ausblenden"), "ds-btn-subtle") : ""}${button("dellist", "", tr("Löschen"), "ds-btn-subtle")}`)}
      <div class="pct"><div class="ds-progress"><i style="width:${percent}%"></i></div><small>${tr("{n} % erledigt", { n: percent })}</small></div>
      <div>${items}</div>${this.ui.addItem
        ? `<input class="ds-field" data-in="sub" data-key="sub" placeholder="${tr("Element hinzufügen")}" maxlength="255" enterkeyhint="done"><div class="chips">${button("addsub", "", tr("Hinzufügen"), "ds-btn-primary")}${button("canceladd", "", tr("Abbrechen"), "ds-btn-subtle")}</div>`
        : button("additem", "", `${icon("plus")} ${tr("Element hinzufügen")}`, "ds-btn-subtle start")}</section>` : "";

    const links = this.linksOf(t);
    const linked = links.length ? `<section>${head(tr("Verknüpfte Aufgaben"), button("pop", "link", icon("plus"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Verknüpfen")}"`))}
      ${Object.keys(LINK).map((kind) => {
        const list = links.filter((l) => l.kind === kind);
        return list.length ? `<span class="ds-label">${LINK[kind]}</span>${list.map((l) => `<div class="linked"><button type="button" class="target" data-act="follow-link" data-val="${l.id}"><span class="key">${key(l.task)}</span><span class="t">${esc(l.task.title)}</span>${lozenge(colOf(l.task))}</button>${button("unlink", l.id, icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Verknüpfung entfernen")}"`)}</div>`).join("")}` : "";
      }).join("")}</section>` : "";

    const tab = this.ui.tab || "comments";
    const comments = t.comments.map((c) => ({ ts: c.ts, html: `<li>${this.avatar(c.by, "ds-avatar-lg")}<div><b>${esc(this.name(c.by))}</b> <small>${esc(ago(c.ts))}</small><div class="md">${markdown(c.text, this.mentionsOf(c))}</div>${c.by === this.me.id ? `<button type="button" class="textlink" data-act="comdel" data-id="${c.id}">${tr("Löschen")}</button>` : ""}</div></li>` }));
    const history = t.history.map((h) => ({ ts: h.ts, html: `<li>${this.avatar(h.by, "ds-avatar-lg")}<div><b>${esc(this.name(h.by))}</b> ${esc(this.historyText(h))}<small class="block">${esc(ago(h.ts))}</small></div></li>` }));
    const feed = (tab === "comments" ? comments : tab === "history" ? history : [...comments, ...history])
      .sort((a, b) => b.ts.localeCompare(a.ts)).map((x) => x.html).join("");
    const activity = `<section>${head(tr("Aktivität"))}
      <div class="chips segmented">${[["comments", "Kommentare"], ["history", "Verlauf"], ["all", "Alles"]].map(([k, l]) => button("tab", k, tr(l), tab === k ? "ds-btn-selected" : "", `aria-pressed="${tab === k}"`)).join("")}</div>
      <div class="commentbox">${this.avatar(this.me.id, "ds-avatar-lg")}<div>
        <div class="mentionbox"><textarea class="ds-field" rows="2" data-in="comment" data-key="comment" maxlength="2000" placeholder="${tr("Kommentar hinzufügen, mit @ jemanden erwähnen …")}" aria-label="${tr("Kommentar")}" aria-controls="mentions" aria-autocomplete="list"></textarea>
          <div class="ds-menu mentions" id="mentions" role="listbox" aria-label="${tr("Person erwähnen")}" hidden></div></div>
        <div class="chips">${button("comment", "", tr("Speichern"), "ds-btn-primary send")}${QUICK.map((q) => button("quick", q, q, "quick")).join("")}</div></div></div>
      <ul class="feed">${feed}</ul></section>`;

    return `<div class="blanket sheet"><div class="modal" tabindex="-1" data-key="modal" role="dialog" aria-label="${key(t)}">
      <header class="modalbar"><span class="crumbs">${tr("Aufgaben")} / <a class="key keylink" href="${esc(this.url(t))}">${key(t)}</a></span>
        ${button("copylink", "", icon("link"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Link kopieren")}" title="${tr("Link kopieren")}"`)}<span class="grow"></span>
        ${mine || this.me.parent ? button("pop", "menu", icon("more"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Mehr")}"`) : ""}
        ${button("back", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="cols"><div class="mainpart">
        <textarea class="bare title ${t.completed ? "done" : ""}" rows="1" data-fit data-f="title" data-key="title" maxlength="255" aria-label="${tr("Titel")}">${esc(t.title)}</textarea>
        <div class="chips">${button("pop", "add", `${icon("plus")} ${tr("Hinzufügen")}`)}${button("additem", "", `${icon("check")} ${tr("Checkliste")}`)}${button("pop", "link", `${icon("link")} ${tr("Verknüpfen")}`)}</div>
        <section>${head(tr("Beschreibung"), t.notes && !this.ui.editDesc ? button("editdesc", "", tr("Bearbeiten"), "ds-btn-subtle") : "")}${desc}</section>
        ${checklist}${linked}${activity}
      </div>
      <aside>
        <div class="chips">${button("pop", "column", `${COLS[col]} ${icon("chev")}`, `status ${LOZ[col]}`)}
          ${button("toggle", "", `${icon("tick")} ${tr(t.completed ? "Wieder öffnen" : "Erledigen")}`, "", `data-id="${t.id}"`)}</div>
        <div class="panel"><h2>${tr("Details")}</h2>
          ${field(tr("Zuständig"), "members", t.assignees.map((id) => `<span class="person">${this.avatar(id)}${esc(this.name(id))}</span>`).join(""))}
          ${field(tr("Sichtbar für"), "vis", `${icon(VIS_ICON[t.visibility])}${VIS[t.visibility]}`)}
          ${field(tr("Priorität"), "prio", t.priority ? `${prioIcon(t.priority)}${PRIO[t.priority]}` : "")}
          ${field(tr("Frist"), "date", t.due_date ? this.date(t, "due_date") : "")}
          ${field(tr("Nachfassen"), "wait", t.follow_up ? this.date(t, "follow_up") : "")}
          ${field(tr("Wartet auf"), "wait", esc(t.waiting_for))}
          ${field(tr("Labels"), "labels", t.tags.map(tag).join(""))}
          ${field(tr("Wiederholung"), "date", t.repeat ? esc(repeatText(t.repeat)) : "")}
          ${field(tr("Erinnerung"), "date", t.remind != null ? esc(remindText(t.remind)) : "")}</div>
        <div class="panel"><h2>${tr("Kanäle")}</h2>
          ${t.channels.map((c) => `<div class="channel">${icon("chat")}<span>${esc(c)}</span>${button("chandel", c, icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Kanal entfernen")}"`)}</div>`).join("")}
          ${button("pop", "channels", `${icon("plus")} ${tr("Kanal hinzufügen")}`, "ds-btn-subtle start")}</div>
        <small>${esc(tr("Erstellt von {name}, {when}", { name: this.name(t.created_by), when: ago(t.created_at) }))}</small>
      </aside></div></div></div>`;
  }

  createHtml() {
    const c = this.create;
    const label = (text, html, cls = "") => `<label class="${cls}"><span class="ds-label">${text}</span>${html}</label>`;
    const input = (f, type, extra = "") => `<input class="ds-field" type="${type}" data-new="${f}" data-key="new-${f}" value="${esc(c[f])}" ${extra}>`;
    const choose = (f, options) => `<select class="ds-field" data-new="${f}" data-key="new-${f}">${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === String(c[f]) ? "selected" : ""}>${v}</option>`).join("")}</select>`;
    const maySee = (p) => this.maySee({ created_by: this.me.id, visibility: c.visibility }, p);
    return `<div class="blanket form"><div class="modal narrow" role="dialog" aria-label="${tr("Aufgabe erstellen")}">
      <header class="modalbar"><h1>${tr("Aufgabe erstellen")}</h1><span class="grow"></span>${button("closecreate", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="form-body">
        ${label(`${tr("Titel")} *`, input("title", "text", `maxlength="255" placeholder="${tr("Was ist zu tun?")}" enterkeyhint="done" required`))}
        <div><span class="ds-label">${tr("Sichtbar für")}</span><div class="choices">${Object.entries(VIS).map(([k, v]) => `<button type="button" class="choice" aria-pressed="${c.visibility === k}" data-act="newvis" data-val="${k}">${icon(VIS_ICON[k])}<span><b>${v}</b><small>${VIS_HINT[k]}</small></span></button>`).join("")}</div></div>
        <div class="two">${label(tr("Spalte"), choose("col", COLS))}${label(tr("Priorität"), choose("priority", { ...PRIO }))}</div>
        <div><span class="ds-label">${tr("Zuständig")}</span><div class="chips">${this.people.filter(maySee).map((p) => button("newperson", p.id, `${this.avatar(p.id)} ${esc(p.name)}`, c.assignees.includes(p.id) ? "ds-btn-selected" : "", `aria-pressed="${c.assignees.includes(p.id)}"`)).join("")}</div></div>
        <div class="two">${label(tr("Frist"), input("due_date", "date"))}${label(tr("Uhrzeit"), input("due_time", "time"))}</div>
        <div class="two">${label(tr("Wiederholung"), choose("repeat", REPEAT))}${label(tr("Erinnerung (Push)"), choose("remind", REMIND))}</div>
        <small>${tr("Uhrzeit, Wiederholung und Erinnerung gelten nur mit Frist.")}</small>
        <div class="two">${label(tr("Nachfassen am"), input("follow_up", "date"))}${label(tr("Labels, mit Komma getrennt"), input("tags", "text", 'maxlength="500"'))}</div>
        ${label(tr("Beschreibung"), `<textarea class="ds-field" data-new="notes" data-key="new-notes" maxlength="20000">${esc(c.notes)}</textarea>`)}
      </div>
      <footer><label class="more"><input type="checkbox" class="ds-check" data-new="more" data-key="new-more" ${c.more ? "checked" : ""} ${c.busy ? "disabled" : ""}> ${tr("Weitere erstellen")}</label><span class="grow"></span>
        ${button("closecreate", "", tr("Abbrechen"), "ds-btn-subtle")}${button("add", "", tr("Erstellen"), "ds-btn-primary")}</footer></div></div>`;
  }

  popHtml(t) {
    if (!this.pop) return "";
    const { name, x, y } = this.pop;
    const row = (act, val, on, html, extra = "") => `<button type="button" class="ds-menuitem ${on ? "on" : ""}" data-act="${act}" data-val="${esc(val)}" ${extra}>${html}${on ? icon("tick", "tick") : ""}</button>`;
    const quick = (act) => `<div class="chips pad">${[["0", "Heute"], ["1", "Morgen"], ["7", "In 1 Woche"]].map(([v, l]) => button(act, v, tr(l))).join("")}${button(act, "none", tr("Entfernen"))}</div>`;
    const input = (f, type, value, extra = "") => `<input class="ds-field" type="${type}" data-f="${f}" data-key="${f}" value="${esc(value)}" aria-label="${FIELD[f]}" ${extra}>`;
    const tags = () => [...new Set(this.tasks.flatMap((x) => x.tags))].sort((a, b) => a.localeCompare(b, "de"));
    // Mehrfachauswahl wie beim Atlassian-Dropdown: Kontrollkästchen vor jedem Eintrag.
    const check = (act, val, on, html, extra = "") => `<button type="button" class="ds-menuitem" role="menuitemcheckbox" aria-checked="${on}" data-act="${act}" data-val="${esc(val)}" data-key="opt-${esc(val)}" ${extra}><input type="checkbox" class="ds-check" tabindex="-1" aria-hidden="true" ${on ? "checked" : ""}>${html}</button>`;
    let title = "", body = "";
    // Filter und KI-Zugriff gelten fürs Board, alles andere für die offene Aufgabe.
    if (name === "fwho") {
      title = tr("Zuständig");
      body = this.people.map((p) => check("who", p.id, this.filter.who.includes(p.id), `${this.avatar(p.id)} ${esc(p.name)}`)).join("") + check("who", "none", this.filter.who.includes("none"), tr("Niemand"));
    } else if (name === "ftag") {
      title = tr("Label");
      body = `<div class="pad"><input class="ds-field ds-field-compact" data-in="labelq" data-key="labelq" placeholder="${tr("Suchen")}" aria-label="${tr("Label suchen")}"></div>`
        + tags().map((x) => check("ftag", x, this.filter.tag.includes(x), tag(x), `data-search="${esc(x)}"`)).join("");
    } else if (name === "fvis") {
      title = tr("Sichtbarkeit");
      body = Object.entries(VIS).map(([k, v]) => check("fvis", k, this.filter.vis.includes(k), v)).join("");
    } else if (name === "fdue") {
      title = tr("Termin");
      body = Object.entries(DUE_FILTER).map(([k, v]) => check("fdue", k, this.filter.due.includes(k), v)).join("");
    } else if (name === "ai") {
      title = "Claude";
      const ai = this.me.ai_access;
      body = `<p class="pad"><small>${ai ? esc(tr("Claude kann mit deinem Konto alles lesen und ändern, was du hier siehst. Adresse: {url}", { url: `${location.origin}/api/family_tasks/mcp` })) : tr("Erlaubt Claude, mit deinem Konto deine Aufgaben zu lesen und zu ändern.")}</small></p>
        <div class="pad">${button("ai", "", tr(ai ? "KI-Zugriff ausschalten" : "KI-Zugriff einschalten"), ai ? "" : "ds-btn-primary")}</div>`;
    } else if (!t) {
      return "";
    } else if (name === "add") {
      title = tr("Zur Aufgabe hinzufügen");
      body = [["labels", "square", "Labels"], ["members", "parents", "Zuständige"], ["date", "cal", "Frist"], ["channels", "chat", "Kanäle"], ["wait", "wait", "Warten und Nachfassen"], ["prio", "up", "Priorität"], ["vis", VIS_ICON[t.visibility], "Sichtbarkeit"]]
        .map(([k, i, l]) => row("pop", k, false, `${icon(i)} ${tr(l)}`)).join("") + row("additem", "", false, `${icon("check")} ${tr("Checkliste")}`);
    } else if (name === "members") {
      title = tr("Zuständig");
      body = this.people.filter((p) => this.maySee(t, p)).map((p) => check("person", p.id, t.assignees.includes(p.id), `${this.avatar(p.id)} ${esc(p.name)}`)).join("")
        + (t.visibility === "familie" ? "" : `<p class="pad"><small>${tr("Nur wer die Aufgabe sehen darf, kann zuständig sein.")}</small></p>`);
    } else if (name === "labels") {
      title = tr("Labels");
      body = `<div class="pad"><input class="ds-field ds-field-compact" data-in="labelq" data-key="labelq" placeholder="${tr("Suchen oder neu anlegen")}" maxlength="50" enterkeyhint="done"></div>
        ${tags().map((x) => check("label", x, t.tags.includes(x), tag(x), `data-search="${esc(x)}"`)).join("")}
        <div class="pad">${button("addlabel", "", tr("Neues Label anlegen"))}</div>`;
    } else if (name === "channels") {
      title = tr("Kanal hinzufügen");
      body = `<p class="pad"><small>${tr("Mit wem über welchen Kanal, z. B. «Hauswart: Signal «Haus»». Keine Nummern oder Mailadressen.")}</small></p>
        <div class="pad"><input class="ds-field" data-in="channel" data-key="channel" placeholder="${tr("Person: Kanal «Chatname»")}" maxlength="150" enterkeyhint="done"></div>
        <div class="pad">${button("addchannel", "", tr("Hinzufügen"), "ds-btn-primary")}</div>`;
    } else if (name === "date") {
      title = tr("Frist");
      body = `<div class="pad stack">${input("due_date", "date", t.due_date || "")}${t.due_date ? input("due_time", "time", t.due_time || "") : ""}</div>${quick("due")}
        ${t.due_date ? `<div class="pad stack"><span class="ds-label">${tr("Wiederholen")}</span>${select("repeat", REPEAT, repeatKey(t.repeat), repeatText(t.repeat))}<span class="ds-label">${tr("Erinnern (Push)")}</span>${select("remind", REMIND, t.remind ?? "", remindText(t.remind))}<small>${tr("Geht an die Zuständigen, sonst an dich. Ohne Uhrzeit gilt 9 Uhr.")}</small></div>` : ""}`;
    } else if (name === "wait") {
      title = tr("Warten und Nachfassen");
      body = `<div class="pad stack"><span class="ds-label">${tr("Wartet auf")}</span>${input("waiting_for", "text", t.waiting_for, `placeholder="${tr("Niemand")}" maxlength="100"`)}<span class="ds-label">${tr("Nachfassen am")}</span>${input("follow_up", "date", t.follow_up || "")}</div>${quick("follow")}`;
    } else if (name === "prio") {
      title = tr("Priorität");
      body = PRIO.map((l, v) => row("prio", v, t.priority === v, `${prioIcon(v)} ${l}`)).join("");
    } else if (name === "vis") {
      title = tr("Sichtbar für");
      body = t.created_by === this.me.id
        ? Object.entries(VIS).map(([k, v]) => row("vis", k, t.visibility === k, `${icon(VIS_ICON[k])}<span>${v}<small>${VIS_HINT[k]}</small></span>`)).join("")
        : `<p class="pad"><small>${esc(tr("Die Sichtbarkeit ändert nur {name}.", { name: this.name(t.created_by) }))}</small></p>`;
    } else if (name === "column") {
      title = tr("Verschieben nach");
      body = Object.keys(COLS).map((k) => row("tocol", k, colOf(t) === k, lozenge(k))).join("");
    } else if (name === "link") {
      title = tr("Verknüpfen");
      const linked = new Set(this.linksOf(t).map((l) => l.id));
      const others = this.tasks.filter((x) => x.id !== t.id && !linked.has(x.id) && !isArchived(x)).sort((a, b) => b.number - a.number);
      body = `<div class="chips pad">${["blockiert", "haengt"].map((k) => button("linkkind", k, LINK[k], this.ui.linkKind === k ? "ds-btn-selected" : "", `aria-pressed="${this.ui.linkKind === k}"`)).join("")}</div>
        <div class="pad"><input class="ds-field ds-field-compact" data-in="linkq" data-key="linkq" placeholder="${tr("Nummer oder Titel")}" aria-label="${tr("Aufgabe suchen")}"></div>
        ${others.map((x) => row("link", x.id, false, `<span class="key">${key(x)}</span><span class="t">${esc(x.title)}</span>`, `data-search="${esc(`${key(x)} ${x.title}`.toLowerCase())}"`)).join("")}`;
    } else if (name === "menu") {
      title = tr("Aktionen");
      body = this.ui.confirm
        ? `<p class="pad">${tr("Wirklich endgültig löschen?")}</p><div class="chips pad">${button("reallydelete", "", tr("Ja, löschen"), "ds-btn-danger")}${button("cancel", "", tr("Abbrechen"))}</div>`
        : row("delete", "", false, `${icon("trash")} ${tr("Löschen")}`);
    }
    return `<div class="pop ds-menu" role="dialog" aria-label="${title}" style="left:${x}px;top:${y}px"><div class="pophead"><b class="grow">${title}</b>${button("popclose", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</div>${body}</div>`;
  }

  historyText(h) {
    const show = (field, v) => {
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "–";
      if (field === "assignees") return v.map((x) => this.name(x)).join(", ");
      if (field === "priority") return PRIO[v];
      if (field === "visibility") return VIS[v];
      if (field === "repeat") return repeatText(v);
      if (field === "remind") return remindText(v);
      if (field === "status") return COLS[v];
      if (field === "due_date" || field === "follow_up") return niceDate(v);
      return Array.isArray(v) ? v.join(", ") : v;
    };
    if (h.action === "changed") return `· ${FIELD[h.field] || h.field}${h.field === "notes" ? ` ${tr("geändert")}` : `: ${show(h.field, h.from)} → ${show(h.field, h.to)}`}`;
    if (h.action === "created") return tr("hat diese Karte erstellt");
    if (h.action.startsWith("subtask")) return `· ${ACTION[h.action]}: ${h.to ?? h.from}`;
    return `· ${ACTION[h.action]}`;
  }
}

customElements.define("family-tasks-panel", FamilyTasksPanel);
