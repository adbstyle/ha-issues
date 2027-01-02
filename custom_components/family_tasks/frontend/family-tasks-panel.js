/*
 * Familienaufgaben: Oberfläche im Stil des Atlassian Design System (design-system/), ohne Framework.
 * Zeigt nur, was der Server für das angemeldete Konto liefert; Rechte prüft
 * ausschliesslich der Server.
 */
import { tr, setLanguage } from "./i18n.js?v=0.11.0";
import { PATH, addDays, key, dropChanges, toggled } from "./model.js?v=0.11.0";
import { esc, icon, button } from "./util.js?v=0.11.0";
import { DetailMixin, aliases } from "./detail.js?v=0.11.0";
import { DragMixin } from "./drag.js?v=0.11.0";
import { LayoutMixin } from "./layouts.js?v=0.11.0";
import { ViewMixin } from "./viewbar.js?v=0.11.0";
import { SettingsMixin } from "./settings.js?v=0.11.0";

const STATIC = "/family_tasks_static";
const ASSETS = "0.11.0";
// Jede Aufgabe hat eine eigene Adresse: /family-tasks/I-12.
const BASE = "/family-tasks";
const taskPath = (t) => `${BASE}/${key(t)}`;

class FamilyTasksPanel extends HTMLElement {
  constructor() {
    super();
    this.tasks = [];
    this.people = [];
    this.teams = [];
    this.me = null;
    this.settings = null;
    this.query = null;
    this.open = null;
    this.ref = null; // Nummer aus der Adresse
    this.view = localStorage.getItem("family-tasks-view") || "board";
    this.viewState = { own: [], defaults: {} };
    this.changedFilter = null;
    this.naming = null;
    this.folded = new Set();
    this.mcol = "offen";
    this.create = null;
    this.pop = null;
    this.limit = 50;
    this.ui = {};
    this.unsent = {};
    this.pictures = {};
    this.denied = false;
    this._shown = {};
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
    this.teams = msg.teams || [];
    const had = this.views().some((v) => v.id === this.view);
    this.viewState = msg.views || { own: [], defaults: {} };
    if (this.pop?.name === "viewmenu" && !this.menuView()) this.pop = null;
    // Anderswo gelöscht: zurück zum Board, ohne deren Filter.
    if (had && !this.views().some((v) => v.id === this.view)) { this.view = "board"; this.changedFilter = null; }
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
    const match = location.pathname.match(PATH);
    if (!match) return; // andere Seite von HA
    const ref = match[1] ? Number(match[1]) : null;
    if (/\/AUF-\d+/i.test(location.pathname)) history.replaceState(history.state, "", `${BASE}/I-${ref}`);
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
      <header class="bar"><ha-menu-button></ha-menu-button><span class="logo">${icon("tick")}</span><b class="brand"></b><span class="grow"></span><span id="ai"></span><span id="admin"></span>
        ${button("create", "offen", `${icon("plus")}<span class="newlabel"></span>`, "ds-btn-primary")}</header>
      <div id="tabs"></div>
      <div class="toolbar"><label class="searchbox">${icon("search")}<input type="search" data-in="search" data-key="search"></label><div id="tools"></div></div>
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
      if (e.target.dataset.in === "search") { if (this.missing()) this.close(); this.query = e.target.value; this.limit = 50; this.render(); }
      if (e.target.dataset.in === "viewname" && this.naming) this.naming.name = e.target.value;
      if (e.target.dataset.in === "teamname" && this.settings?.team) this.settings.team.name = e.target.value;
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
        else if (this.settings) return this.backSettings();
        else if (this.naming) return this.closeNaming();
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
      if (k === "teamname") this.saveTeam();
      else if (e.target.dataset.new) this.addTask();
      else if (k === "viewname") this.confirmNaming();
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
  team(visibility) { return this.teams.find((t) => `team:${t.id}` === visibility); }
  myTeams() { return this.teams.filter((t) => t.members.includes(this.me.id)).map((t) => `team:${t.id}`); }
  // Name, Symbol und Erklärung einer Sichtbarkeit. Namen sind Eingaben: beim Einsetzen maskieren.
  vis(visibility) {
    if (visibility === "privat") return { icon: "lock", name: tr("Privat"), hint: tr("Nur wer es erstellt hat") };
    if (visibility === "alle") return { icon: "home", name: tr("Alle"), hint: tr("Alle, die mitmachen") };
    const team = this.team(visibility);
    return { icon: "parents", name: team?.name ?? tr("Gelöschtes Team"), hint: team ? team.members.map((id) => this.name(id)).join(", ") : "" };
  }
  // Zur Wahl stehen privat, die eigenen Teams und alle; die bisherige Wahl bleibt sichtbar.
  visChoices(current) {
    const all = ["privat", ...this.myTeams(), "alle"];
    return all.includes(current) ? all : [...all, current];
  }
  // Nur zur Anzeige; der Server prüft Zuständige selbst.
  maySee(t, p) { return t.created_by === p.id || t.visibility === "alle" || !!this.team(t.visibility)?.members.includes(p.id); }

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
    const { resolution } = t;
    if (await this.update({ completed: done }, id)) {
      // Rückgängig bringt beim Wiederöffnen auch die frühere Lösung zurück.
      const back = done ? { completed: false } : { completed: true, ...(resolution && { resolution }) };
      this.toast(tr(done ? "«{title}» erledigt" : "«{title}» wieder offen", { title: t.title }), () => this.update(back, id));
    }
  }

  // Lag eine Aufgabe darunter, bekommt sie den Fokus zurück, sonst käme Esc nicht an.
  closeCreate() {
    this.create = null;
    this.render();
    if (this.open) this.showSheet();
  }

  openCreate(col, lane) {
    if (this.missing()) this.close();
    const f = this.filter();
    const by = f.group;
    const who = lane != null && by === "assignee" ? [lane] : f.who;
    const type = lane != null && by === "type" ? lane : f.type.length === 1 ? f.type[0] : "task";
    this.create = {
      col, type, title: "", notes: "", visibility: this.create?.visibility || this.me.default_visibility, priority: "0",
      assignees: who.length === 1 && who[0] !== "none" ? [...who] : [], due_date: "", due_time: "", follow_up: "",
      repeat: "", remind: "", tags: f.tags.length === 1 ? f.tags[0] : "", more: false,
    };
    // Vorausgewählt wird nur, wer das Issue mit dieser Sichtbarkeit sieht; die Sichtbarkeit bleibt.
    const c = this.create;
    const draft = { created_by: this.me.id, visibility: c.visibility };
    c.assignees = c.assignees.filter((id) => this.people.some((p) => p.id === id && this.maySee(draft, p)));
    this.pop = this.naming = null;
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
      title, type: c.type, notes: c.notes, visibility: c.visibility, priority: Number(c.priority),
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
  // Ablegen auf dem Board oder Wahl der Spalte; Swimlanes ändern Zuständige oder Typ.
  drop(id, target) {
    const t = this.tasks.find((x) => x.id === id);
    const changes = t && dropChanges(t, this.filter().group, target);
    if (!changes) return this.render();
    return this.update(changes, id);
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
    const number = `i-${q.replace(/^(auf|i)-/, "")}`;
    const hit = rows.find((r) => r.dataset.search === q || r.dataset.search.split(" ")[0] === number);
    // Genauer Titel zählt nur bei Aufgaben (sie beginnen mit der Nummer) und nur, wenn er einmal vorkommt.
    const titled = rows.filter((r) => r.dataset.search.startsWith("i-") && r.dataset.search === `${r.dataset.search.split(" ")[0]} ${q}`);
    (hit || (titled.length === 1 ? titled[0] : rows.length === 1 ? rows[0] : null))?.click();
  }
  _filterRows(q) {
    this.shadowRoot.querySelectorAll(".pop [data-search]").forEach((r) => { r.hidden = !r.dataset.search.includes(q.toLowerCase().replace(/^auf-(?=\d)/, "i-")); });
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
    if (this.settings && e.target.closest("#dialog")) return this.clickSettings(e);
    const link = e.target.closest("a");
    if (link) {
      // Die Nummer im Kopf ist ein echter Link (neuer Tab, «Link kopieren»); ein Klick bleibt hier.
      if (!link.classList.contains("keylink") || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      // In der Tabelle öffnet der Klick die Zeile.
      if (!link.closest(".trow")) return;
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
        const view = el.dataset.view;
        if (this.pop?.name === val && this.pop.view === view) { this.pop = null; return this.render(); }
        this.ui.linkKind = this.ui.linkKind || "blockiert";
        const r = el.getBoundingClientRect();
        const width = val === "filter" ? 496 : 312;
        this.pop = { name: val, view, x: Math.max(8, Math.min(r.left, window.innerWidth - width)), y: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - 380)) };
        return this.render();
      }
      case "tocol": this.pop = null; this.drop(t.id, { col: val }); return this.render();
      case "type": this.pop = null; this.render(); return this.update({ type: val });
      case "resolution": this.pop = null; this.render(); return this.update({ resolution: val });
      case "popclose": this.pop = null; return this.render();
      case "label": {
        return this.update({ tags: toggled(t.tags, val) });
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
      case "view": return this.showView(val);
      case "addview": return this.openNaming("new");
      case "rename": return this.openNaming("rename");
      case "delview": return this.deleteView();
      case "moveview": return this.moveView(Number(val));
      case "closenaming": return this.closeNaming();
      case "confirmnaming": return this.confirmNaming();
      case "layout": this.naming.layout = val; return this.render();
      case "cat": this.pop.cat = val; return this.render();
      case "opt": return this.toggleFilter(this.pop.cat || "type", val);
      case "who": return this.toggleFilter("who", val);
      case "group": this.pop = null; return this.setFilter({ group: val });
      case "clearpicks": return this.setFilter({ type: [], status: [], resolution: [], tags: [], vis: [], due: [], done: [] });
      case "saveview": return this.saveView();
      case "resetview": this.changedFilter = null; return this.render();
      case "fold": this.folded.has(val) ? this.folded.delete(val) : this.folded.add(val); return this.render();
      case "mcol": this.mcol = val; return this.render();
      case "more": this.limit += 100; return this.render();
      case "alldone": this.allDone = true; return this.render();
      case "settings": return this.openSettings();
      case "create": return this.openCreate(val || "offen", el.dataset.lane);
      case "closecreate": return this.closeCreate();
      case "add": return this.addTask();
      case "newvis": this.create.touched = true; this.create.visibility = val; return this.render();
      case "newperson": {
        this.create.assignees = toggled(this.create.assignees, val);
        this.create.touched = true;
        return this.render();
      }
      case "moredesc": this.ui.moreDesc = !this.ui.moreDesc; return this.render();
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
      case "ai": {
        const enabled = !this.me.ai_access;
        if (await this.send("ai_access", { enabled })) this.toast(tr(enabled ? "KI-Zugriff für dein Konto ist an" : "KI-Zugriff ist aus"));
        return;
      }
      case "vis": this.pop = null; return this.update({ visibility: val });
      case "person": {
        return this.update({ assignees: toggled(t.assignees, val) });
      }
      case "prio": this.pop = null; return this.update({ priority: Number(val) });
      case "due": return this.update({ due_date: val === "none" ? null : addDays(Number(val)), ...(val === "none" ? { due_time: null } : {}) });
      case "follow": return this.update({ follow_up: val === "none" ? null : addDays(Number(val)) });
      case "subtoggle": {
        const s = t.subtasks.find((x) => x.id === id);
        if (!s) return this.render(); // inzwischen gelöscht
        return this.send("subtask/update", { task_id: this.open, subtask_id: id, completed: !s.completed });
      }
      case "subdel": return this.send("subtask/delete", { task_id: this.open, subtask_id: id });
      case "addsub": return this.addSub();
      case "delete": this.ui.confirm = true; return this.render();
      case "cancel": this.ui.confirm = false; return this.render();
      case "reallydelete": {
        const task_id = this.open;
        this.close();
        if (await this.send("delete", { task_id })) this.toast(tr("Issue gelöscht"));
        return;
      }
    }
  }

  _change(e) {
    const el = e.target;
    if (this.settings && el.dataset.set) return this.changeSettings(el);
    if (this.create && el.dataset.new) {
      this.create.touched = true;
      this.create[el.dataset.new] = el.type === "checkbox" ? el.checked : el.value;
      if (["col", "visibility", "type"].includes(el.dataset.new)) this.render();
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
    const options = $(".pop .options")?.scrollTop;
    const page = $("#list").scrollTop;
    const menu = $(".pop")?.scrollTop;
    const columns = [...this.shadowRoot.querySelectorAll(".board:not(.swim) .col")].map((c) => [c.dataset.col, c.scrollTop]);
    const bars = ["#tabs .ds-tabs", ".toolbar", ".coltabs"].map((s) => [s, $(s)?.scrollLeft]);

    const list = this.denied
      ? `<p class="empty">${tr("Dieses Konto macht bei «Aufgaben» nicht mit.")}</p>`
      : !this.me || (this.waiting() && !this._fresh) ? `<p class="empty">${tr("Lädt …")}</p>` : this.missing() ? this.missingHtml() : this.listHtml();
    // Nur ersetzen, wenn sich etwas Sichtbares ändert: Sonst blinken bei jeder Änderung die Bildlaufleisten.
    const ready = !this.denied && !!this.me && !this.waiting();
    const parts = { list, tabs: ready ? this.tabsHtml() : "", tools: ready ? this.toolsHtml() : "", ai: ready ? this.aiHtml() : "", admin: this.adminHtml() };
    for (const [id, html] of Object.entries(parts)) if (html !== this._shown[id]) $(`#${id}`).innerHTML = this._shown[id] = html;
    $(".toolbar").hidden = !ready;
    const t = this.task();
    $("#detail").innerHTML = t && !this.denied ? this.detailHtml(t) : "";
    // Die Einstellungen gibt es auch für Administratoren, die selbst nicht mitmachen.
    $("#dialog").innerHTML = this.settings ? this.settingsHtml() : this.denied ? "" : this.create ? this.createHtml() : this.naming ? this.namingHtml() : "";
    $("#popup").innerHTML = this.denied || !this.me ? "" : this.popHtml(t);
    this._filterRows(drafts.find(([n]) => n === "labelq" || n === "linkq")?.[1] || "");

    for (const [name, v] of drafts) { const el = this.input(name); if (el && v) el.value = v; }
    if (scroll) $(".sheet") && ($(".sheet").scrollTop = scroll);
    if (dialog) $(".blanket.form") && ($(".blanket.form").scrollTop = dialog);
    if (left) $(".board") && ($(".board").scrollLeft = left);
    $("#list").scrollTop = page;
    if (menu) $(".pop") && ($(".pop").scrollTop = menu);
    if (options) $(".pop .options") && ($(".pop .options").scrollTop = options);
    for (const [col, y] of columns) if (y) $(`.col[data-col="${col}"]`) && ($(`.col[data-col="${col}"]`).scrollTop = y);
    for (const [s, x] of bars) if (x) $(s) && ($(s).scrollLeft = x);
    this._fit();
    if (focus) {
      const el = this.shadowRoot.querySelector(`[data-key="${CSS.escape(focus)}"]`);
      if (el) {
        if (el.dataset.in) el.value = value;
        el.focus({ preventScroll: true });
        if (pos != null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch (_) { /* andere Feldtypen */ }
      }
    }
    // Im Dialog der Einstellungen bleibt der Fokus, sonst käme Esc nicht an.
    if (this.settings && !this.shadowRoot.activeElement?.closest("#dialog")) $("#dialog .modal")?.focus({ preventScroll: true });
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

  aiHtml() {
    const on = this.me.ai_access;
    return button("pop", "ai", `${icon("eye")} <span>${tr(on ? "KI-Zugriff an" : "KI-Zugriff aus")}</span>`, `ds-btn-subtle ${on ? "ds-btn-selected" : ""}`, `data-key="ai" title="${tr(on ? "KI-Zugriff an" : "KI-Zugriff aus")}"`);
  }

  avatar(id, cls = "", name = this.name(id)) {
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
    return `<div class="empty"><h2>${tr("Dieses Issue kann nicht angezeigt werden")}</h2>
      <p>${tr("{key} wurde gelöscht oder ist für dich nicht sichtbar.", { key: `I-${this.ref}` })}</p>${button("back", "", tr("Zum Board"), "ds-btn-primary")}</div>`;
  }
}

Object.assign(FamilyTasksPanel.prototype, DetailMixin, DragMixin, LayoutMixin, ViewMixin, SettingsMixin);
// Nach einem Update lädt Home Assistant die neue Datei in den schon offenen Tab. Dort ist die alte
// Oberfläche angemeldet und lässt sich nicht ersetzen: Darum lädt die Seite einmal neu.
FamilyTasksPanel.version = ASSETS;
const running = customElements.get("family-tasks-panel");
if (!running) {
  customElements.define("family-tasks-panel", FamilyTasksPanel);
} else if (running.version !== ASSETS && sessionStorage.getItem("family-tasks-reloaded") !== ASSETS) {
  sessionStorage.setItem("family-tasks-reloaded", ASSETS);
  location.reload();
}
