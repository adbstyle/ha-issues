// Die Aufgabe im Fenster, das Formular zum Erstellen und die Menüs dazu.
import { tr, words, locale } from "./i18n.js?v=0.11.0";
import { colOf, key, TYPES, isArchived, RESOLUTION_KEYS, resolutionOf } from "./model.js?v=0.11.0";
import { COLS, TYPE_NAMES, PRIO, LOZ, esc, icon, typeIcon, prioIcon, lozenge, tag, button, menuRow, menuCheck, niceDate, dateChip, RESOLUTIONS, STATUS_ICON, resolutionLozenge } from "./util.js?v=0.11.0";

// Schreibweisen, unter denen jemand mit «@» erwähnt wird; der Vorname genügt, wenn er
// eindeutig ist. Dieselbe Regel wie `mentioned` in board.py, das allein entscheidet.
export function aliases(people) {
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

const LINK = words({ blockiert: "blockiert", blockiert_von: "wird blockiert von", haengt: "hängt zusammen mit" });
const QUICK = words(["Angefragt", "Warte auf Antwort", "Erledigt, danke"]);
const FIELD = words({
  title: "Titel", type: "Typ", due_date: "Fälligkeit", due_time: "Uhrzeit", follow_up: "Nachfassen", waiting_for: "Wartet auf",
  priority: "Priorität", status: "Spalte", resolution: "Lösung", tags: "Tags", assignees: "Zuständige", visibility: "Sichtbarkeit", notes: "Notiz", repeat: "Wiederholung", remind: "Erinnerung", channels: "Kanäle",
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
export const repeatText = (r) => (r ? REPEAT[repeatKey(r)] || tr("Alle {n} {unit}", { n: r.every, unit: UNIT[r.unit] }) : REPEAT[""]);
export const remindText = (m) => (m == null ? REMIND[""] : REMIND[m] || tr("{n} Minuten vorher", { n: m }));
// Auswahl mit dem aktuellen Wert, auch wenn er nicht in der Liste steht (z. B. per MCP gesetzt).
const select = (f, options, value, label) => `<select data-f="${f}" data-key="${f}">${Object.entries(value in options ? options : { ...options, [value]: label }).map(([k, v]) => `<option value="${k}" ${k === String(value) ? "selected" : ""}>${v}</option>`).join("")}</select>`;

export const DetailMixin = {
  // Wer in diesem Kommentar erwähnt ist, für die Darstellung.
  mentionsOf(c) {
    const ids = new Set(c.mentions || []);
    return new Map([...aliases(this.people)].filter(([, p]) => ids.has(p.id))
      .map(([alias, p]) => [esc(alias).toLowerCase(), { name: p.name, me: p.id === this.me.id }]));
  },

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
    const note = blind.length ? tr(blind.length > 1 ? "{names} sehen dieses Issue nicht und bekommen keine Meldung." : "{names} sieht dieses Issue nicht und bekommt keine Meldung.", { names: blind.map((p) => p.name).join(", ") })
      : typed && this.dismissed == null && !typed[1] && !found.length ? tr("Ausser dir sieht niemand dieses Issue.") : "";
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
  },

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
  },

  pickMention(id) {
    const box = this.input("comment");
    if (!this.mention || !box) return;
    const text = `@${this.name(id)} `;
    box.setRangeText(text, this.mention.start, box.selectionStart, "end");
    this.mentionIndex = 0;
    box.focus();
    this._suggest();
  },

  linksOf(t) {
    // Der Server liefert beide Richtungen.
    return t.links.map((l) => ({ id: l.id, kind: l.type })).map((l) => ({ ...l, task: this.tasks.find((x) => x.id === l.id) })).filter((l) => l.task);
  },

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
    const linked = links.length ? `<section>${head(tr("Verknüpfte Issues"), button("pop", "link", icon("plus"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Verknüpfen")}"`))}
      ${Object.keys(LINK).map((kind) => {
        const list = links.filter((l) => l.kind === kind);
        return list.length ? `<span class="ds-label">${LINK[kind]}</span>${list.map((l) => `<div class="linked"><button type="button" class="target" data-act="follow-link" data-val="${l.id}"><span class="key">${key(l.task)}</span><span class="t">${esc(l.task.title)}</span>${lozenge(colOf(l.task))}</button>${button("unlink", l.id, icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Verknüpfung entfernen")}"`)}</div>`).join("")}` : "";
      }).join("")}</section>` : "";

    const tab = this.ui.tab || "comments";
    const comments = t.comments.map((c) => ({ ts: c.ts, html: `<li>${this.avatar(c.by, "ds-avatar-lg")}<div><b>${esc(this.name(c.by))}</b> <small>${esc(ago(c.ts))}</small><div class="md">${markdown(c.text, this.mentionsOf(c))}</div>${c.by === this.me.id ? `<button type="button" class="textlink" data-act="comdel" data-id="${c.id}">${tr("Löschen")}</button>` : ""}</div></li>` }));
    const history = t.history.map((h) => ({ ts: h.ts, html: `<li>${this.avatar(h.by, "ds-avatar-lg")}<div><b>${esc(h.settings && !this.people.some((p) => p.id === h.by) ? tr("Administrator") : this.name(h.by))}</b> ${esc(this.historyText(h))}<small class="block">${esc(ago(h.ts))}</small></div></li>` }));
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
      <header class="modalbar"><span class="crumbs">${tr("Aufgaben")} /</span>${button("pop", "type", `${typeIcon(t.type)} ${icon("chev")}`, "ds-btn-subtle", `aria-label="${tr("Issue-Typ ändern")}" title="${tr("Issue-Typ ändern")}"`)}<a class="key keylink" href="${esc(this.url(t))}">${key(t)}</a>
        ${button("copylink", "", icon("link"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Link kopieren")}" title="${tr("Link kopieren")}"`)}<span class="grow"></span>
        ${mine ? button("pop", "menu", icon("more"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Mehr")}"`) : ""}
        ${button("back", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="cols"><div class="mainpart">
        <textarea class="bare title ${t.completed ? "done" : ""}" rows="1" data-fit data-f="title" data-key="title" maxlength="255" aria-label="${tr("Titel")}">${esc(t.title)}</textarea>
        <div class="chips">${button("pop", "add", `${icon("plus")} ${tr("Hinzufügen")}`)}${button("additem", "", `${icon("check")} ${tr("Checkliste")}`)}${button("pop", "link", `${icon("link")} ${tr("Verknüpfen")}`)}</div>
        <section>${head(tr("Beschreibung"), t.notes && !this.ui.editDesc ? button("editdesc", "", tr("Bearbeiten"), "ds-btn-subtle") : "")}${desc}</section>
        ${checklist}${linked}${activity}
      </div>
      <aside>
        <div class="chips">${button("pop", "column", `${icon(STATUS_ICON[col])}${COLS[col]} ${icon("chev")}`, `status ${LOZ[col]}`, `aria-label="${tr("Status ändern")}: ${COLS[col]}"`)}
          ${t.completed ? button("pop", "resolution", `${icon("tick")}${RESOLUTIONS[resolutionOf(t)]} ${icon("chev")}`, "resolution", `aria-label="${tr("Lösung ändern")}: ${RESOLUTIONS[resolutionOf(t)]}" title="${tr("Lösung")}"`) : ""}
          ${button("toggle", "", `${icon("tick")} ${tr(t.completed ? "Wieder öffnen" : "Erledigen")}`, "", `data-id="${t.id}"`)}</div>
        <div class="panel"><h2>${tr("Details")}</h2>
          ${field(tr("Zuständig"), "members", t.assignees.map((id) => `<span class="person">${this.avatar(id)}${esc(this.name(id))}</span>`).join(""))}
          ${field(tr("Sichtbar für"), "vis", `${icon(this.vis(t.visibility).icon)}${esc(this.vis(t.visibility).name)}`)}
          ${field(tr("Priorität"), "prio", t.priority ? `${prioIcon(t.priority)}${PRIO[t.priority]}` : "")}
          ${field(tr("Frist"), "date", t.due_date ? dateChip(t, "due_date") : "")}
          ${field(tr("Nachfassen"), "wait", t.follow_up ? dateChip(t, "follow_up") : "")}
          ${field(tr("Wartet auf"), "wait", esc(t.waiting_for))}
          ${field(tr("Labels"), "labels", t.tags.map(tag).join(""))}
          ${field(tr("Wiederholung"), "date", t.repeat ? esc(repeatText(t.repeat)) : "")}
          ${field(tr("Erinnerung"), "date", t.remind != null ? esc(remindText(t.remind)) : "")}</div>
        <div class="panel"><h2>${tr("Kanäle")}</h2>
          ${t.channels.map((c) => `<div class="channel">${icon("chat")}<span>${esc(c)}</span>${button("chandel", c, icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Kanal entfernen")}"`)}</div>`).join("")}
          ${button("pop", "channels", `${icon("plus")} ${tr("Kanal hinzufügen")}`, "ds-btn-subtle start")}</div>
        <small>${esc(tr("Erstellt von {name}, {when}", { name: this.name(t.created_by), when: ago(t.created_at) }))}</small>
      </aside></div></div></div>`;
  },

  historyText(h) {
    const show = (field, v) => {
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) return "–";
      if (field === "assignees") return v.map((x) => this.name(x)).join(", ");
      if (field === "priority") return PRIO[v];
      if (field === "visibility") return this.vis(v).name;
      if (field === "repeat") return repeatText(v);
      if (field === "remind") return remindText(v);
      if (field === "status") return COLS[v];
      if (field === "type") return TYPE_NAMES[v];
      if (field === "resolution") return RESOLUTIONS[v];
      if (field === "due_date" || field === "follow_up") return niceDate(v);
      return Array.isArray(v) ? v.join(", ") : v;
    };
    if (h.action === "changed") return `· ${FIELD[h.field] || h.field}${h.field === "notes" ? ` ${tr("geändert")}` : `: ${show(h.field, h.from)} → ${show(h.field, h.to)}`}`;
    if (h.action === "created") return tr("hat dieses Issue erstellt");
    if (h.action === "handed_over") return `· ${tr("Übergeben an {name}", { name: this.name(h.to) })}`;
    if (h.action.startsWith("subtask")) return `· ${ACTION[h.action]}: ${h.to ?? h.from}`;
    // Beim Erledigen steht die Lösung nur dabei, wenn sie vom Üblichen abweicht.
    return `· ${ACTION[h.action]}${h.action === "completed" && h.to && h.to !== "done" ? `: ${RESOLUTIONS[h.to]}` : ""}`;
  },

  createHtml() {
    const c = this.create;
    const label = (text, html, cls = "") => `<label class="${cls}"><span class="ds-label">${text}</span>${html}</label>`;
    const input = (f, type, extra = "") => `<input class="ds-field" type="${type}" data-new="${f}" data-key="new-${f}" value="${esc(c[f])}" ${extra}>`;
    const choose = (f, options) => `<select class="ds-field" data-new="${f}" data-key="new-${f}">${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === String(c[f]) ? "selected" : ""}>${v}</option>`).join("")}</select>`;
    const maySee = (p) => this.maySee({ created_by: this.me.id, visibility: c.visibility }, p);
    return `<div class="blanket form"><div class="modal narrow" role="dialog" aria-label="${tr("Issue erstellen")}">
      <header class="modalbar"><h1>${tr("Issue erstellen")}</h1><span class="grow"></span>${button("closecreate", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="form-body">
        ${label(`${tr("Issue-Typ")} *`, choose("type", { task: TYPE_NAMES.task, idea: TYPE_NAMES.idea }), "narrowfield")}
        ${label(`${tr("Titel")} *`, input("title", "text", `maxlength="255" placeholder="${tr(c.type === "idea" ? "Welche Idee hast du?" : "Was ist zu tun?")}" enterkeyhint="done" required`))}
        <div><span class="ds-label">${tr("Sichtbar für")}</span><div class="choices">${this.visChoices(c.visibility).map((k) => { const v = this.vis(k); return `<button type="button" class="choice" aria-pressed="${c.visibility === k}" data-act="newvis" data-val="${k}">${icon(v.icon)}<span><b>${esc(v.name)}</b><small>${esc(v.hint)}</small></span></button>`; }).join("")}</div></div>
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
  },

  popHtml(t) {
    if (!this.pop) return "";
    const { name, x, y } = this.pop;
    const quick = (act) => `<div class="chips pad">${[["0", "Heute"], ["1", "Morgen"], ["7", "In 1 Woche"]].map(([v, l]) => button(act, v, tr(l))).join("")}${button(act, "none", tr("Entfernen"))}</div>`;
    const input = (f, type, value, extra = "") => `<input class="ds-field" type="${type}" data-f="${f}" data-key="${f}" value="${esc(value)}" aria-label="${FIELD[f]}" ${extra}>`;
    const tags = () => [...new Set(this.tasks.flatMap((x) => x.tags))].sort((a, b) => a.localeCompare(b, "de"));
    const row = menuRow, check = menuCheck;
    let title = "", body = "";
    // Ansichten, Filter und KI-Zugriff gelten fürs Board, alles andere für die offene Aufgabe.
    const view = this.viewPop(name);
    if (view) {
      ({ title, body } = view);
    } else if (name === "ai") {
      title = "Claude";
      const ai = this.me.ai_access;
      body = `<p class="pad"><small>${ai ? esc(tr("Claude kann mit deinem Konto alles lesen und ändern, was du hier siehst. Adresse: {url}", { url: `${location.origin}/api/family_tasks/mcp` })) : tr("Erlaubt Claude, mit deinem Konto deine Issues zu lesen und zu ändern.")}</small></p>
        <div class="pad">${button("ai", "", tr(ai ? "KI-Zugriff ausschalten" : "KI-Zugriff einschalten"), ai ? "" : "ds-btn-primary")}</div>`;
    } else if (!t) {
      return "";
    } else if (name === "type") {
      title = tr("Issue-Typ ändern");
      body = TYPES.map((k) => row("type", k, t.type === k, `${typeIcon(k)} ${TYPE_NAMES[k]}`)).join("");
    } else if (name === "add") {
      title = tr("Zum Issue hinzufügen");
      body = [["labels", "square", "Labels"], ["members", "parents", "Zuständige"], ["date", "cal", "Frist"], ["channels", "chat", "Kanäle"], ["wait", "wait", "Warten und Nachfassen"], ["prio", "up", "Priorität"], ["vis", this.vis(t.visibility).icon, "Sichtbarkeit"]]
        .map(([k, i, l]) => row("pop", k, false, `${icon(i)} ${tr(l)}`)).join("") + row("additem", "", false, `${icon("check")} ${tr("Checkliste")}`);
    } else if (name === "members") {
      title = tr("Zuständig");
      body = this.people.filter((p) => this.maySee(t, p)).map((p) => check("person", p.id, t.assignees.includes(p.id), `${this.avatar(p.id)} ${esc(p.name)}`)).join("")
        + (t.visibility === "alle" ? "" : `<p class="pad"><small>${tr("Nur wer das Issue sehen darf, kann zuständig sein.")}</small></p>`);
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
        ? this.visChoices(t.visibility).map((k) => { const v = this.vis(k); return row("vis", k, t.visibility === k, `${icon(v.icon)}<span>${esc(v.name)}<small>${esc(v.hint)}</small></span>`); }).join("")
        : `<p class="pad"><small>${esc(tr("Die Sichtbarkeit ändert nur {name}.", { name: this.name(t.created_by) }))}</small></p>`;
    } else if (name === "column") {
      // Übergänge wie in Jira: was passiert, Pfeil, Ziel.
      title = tr("Status ändern");
      body = Object.keys(COLS).filter((k) => k !== colOf(t)).map((k) => row("tocol", k, false, `<span class="grow">${tr(k === "offen" ? "Zurücksetzen" : "Wechseln zu")}</span><span aria-hidden="true">→</span>${lozenge(k, true)}`)).join("");
    } else if (name === "resolution") {
      if (!t.completed) return ""; // inzwischen wieder geöffnet
      title = tr("Lösung ändern");
      body = RESOLUTION_KEYS.filter((k) => k !== resolutionOf(t)).map((k) => row("resolution", k, false, resolutionLozenge(k))).join("");
    } else if (name === "link") {
      title = tr("Verknüpfen");
      const linked = new Set(this.linksOf(t).map((l) => l.id));
      const others = this.tasks.filter((x) => x.id !== t.id && !linked.has(x.id) && !isArchived(x)).sort((a, b) => b.number - a.number);
      body = `<div class="chips pad">${["blockiert", "haengt"].map((k) => button("linkkind", k, LINK[k], this.ui.linkKind === k ? "ds-btn-selected" : "", `aria-pressed="${this.ui.linkKind === k}"`)).join("")}</div>
        <div class="pad"><input class="ds-field ds-field-compact" data-in="linkq" data-key="linkq" placeholder="${tr("Nummer oder Titel")}" aria-label="${tr("Issue suchen")}"></div>
        ${others.map((x) => row("link", x.id, false, `<span class="key">${key(x)}</span><span class="t">${esc(x.title)}</span>`, `data-search="${esc(`${key(x)} ${x.title}`.toLowerCase())}"`)).join("")}`;
    } else if (name === "menu") {
      title = tr("Aktionen");
      body = this.ui.confirm
        ? `<p class="pad">${tr("Wirklich endgültig löschen?")}</p><div class="chips pad">${button("reallydelete", "", tr("Ja, löschen"), "ds-btn-danger")}${button("cancel", "", tr("Abbrechen"))}</div>`
        : row("delete", "", false, `${icon("trash")} ${tr("Löschen")}`);
    }
    return `<div class="pop ds-menu pop-${name}" role="dialog" aria-label="${title}" style="left:${x}px;top:${y}px">${name === "viewmenu" ? "" : `<div class="pophead"><b class="grow">${title}</b>${button("popclose", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</div>`}${body}</div>`;
  },
};
