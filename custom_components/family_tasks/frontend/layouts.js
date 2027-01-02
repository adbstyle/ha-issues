// Die Darstellungen einer Ansicht: Board mit Swimlanes und Tabelle, beide gruppierbar.
import { tr, words } from "./i18n.js?v=0.11.0";
import { COL_KEYS, key, colOf, resolutionOf, scope, matches, groupItems, byUrgency, byDone, byNumber } from "./model.js?v=0.11.0";
import { COLS, TYPE_NAMES, esc, icon, typeIcon, prioIcon, lozenge, resolutionLozenge, tag, button, dateChip, nextChip } from "./util.js?v=0.11.0";
import { repeatText, remindText } from "./detail.js?v=0.11.0";

export const DUE_NAMES = words({ late: "Überfällig", week: "Nächste 7 Tage", month: "Nächste 30 Tage", later: "Später", none: "Ohne Termin", done: "Erledigt" });

export const LayoutMixin = {
  listHtml() {
    const view = this.currentView();
    const f = this.filter();
    const items = scope(this.tasks, view.layout, f).filter((t) => matches(t, f, this.query));
    if (view.layout === "board") return this.boardHtml(items, this.groupBy());
    const order = view.layout === "archive" ? byDone : view.layout === "list" ? byNumber : byUrgency;
    return this.tableHtml([...items].sort(order), f.group);
  },

  groups(items, by) {
    return groupItems(items, by, this.people.map((p) => p.id));
  },

  groupTitle(by, k) {
    if (by === "assignee") return k === "none" ? esc(tr("Nicht zugewiesen")) : `${this.avatar(k)} ${esc(this.name(k))}`;
    if (by === "type") return `${typeIcon(k)} ${TYPE_NAMES[k]}`;
    if (by === "status") return lozenge(k);
    return DUE_NAMES[k];
  },

  // Aufklappbare Gruppenzeile wie in Jira: Pfeil, Name, Anzahl.
  groupHead(by, group) {
    const id = `${this.view}:${by}:${group.key}`;
    const shut = this.folded.has(id);
    return `<button type="button" class="group ${shut ? "shut" : ""}" data-act="fold" data-val="${esc(id)}" data-key="fold-${esc(id)}" aria-expanded="${!shut}">${icon("chev")}${this.groupTitle(by, group.key)} <span class="ds-badge">${group.items.length}</span></button>`;
  },

  isFolded(by, group) { return this.folded.has(`${this.view}:${by}:${group.key}`); },

  boardHtml(items, by) {
    const tabs = COL_KEYS.map((col) => `<button type="button" class="ds-tab" role="tab" aria-selected="${this.mcol === col}" data-act="mcol" data-val="${col}" data-col="${col}">${COLS[col]} <span class="ds-badge">${items.filter((t) => colOf(t) === col).length}</span></button>`).join("");
    const columns = (list, lane) => COL_KEYS.map((col) => {
      const cards = list.filter((t) => colOf(t) === col).sort(col === "fertig" ? byDone : byUrgency);
      const all = col !== "fertig" || this.allDone;
      return `<section class="ds-column col ${this.mcol === col ? "current" : ""}" data-col="${col}" ${lane == null ? "" : `data-lane="${esc(lane)}"`}>
        <h2>${lozenge(col)}<span class="ds-badge">${cards.length}</span></h2>
        ${(all ? cards : cards.slice(0, 20)).map((t) => this.cardHtml(t)).join("")}
        ${!all && cards.length > 20 ? button("alldone", "", tr("Alle {n} anzeigen", { n: cards.length }), "ds-btn-subtle") : ""}
        ${button("create", col, `${icon("plus")} ${tr("Issue erstellen")}`, "ds-btn-subtle addcard", lane == null ? "" : `data-lane="${esc(lane)}"`)}
        ${col === "fertig" ? `<small class="hint">${tr("Ältere findest du im Archiv.")}</small>` : ""}</section>`;
    }).join("");
    const body = by === "none" || !items.length ? columns(items, null) : this.groups(items, by).map((g) =>
      `<div class="lane">${this.groupHead(by, g)}${this.isFolded(by, g) ? "" : `<div class="lane-cols">${columns(g.items, g.key)}</div>`}</div>`).join("");
    return `<div class="coltabs ds-tabs">${tabs}</div><div class="board ${by === "none" || !items.length ? "" : "swim"}">${body}</div>`;
  },

  cardHtml(t) {
    const meta = (name, text, title) => `<span class="meta" title="${esc(title)}">${icon(name)}${text}</span>`;
    const dates = [
      t.due_date ? dateChip(t, "due_date") : "",
      t.follow_up ? dateChip(t, "follow_up") : "",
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
      t.visibility !== "alle" ? meta(this.vis(t.visibility).icon, esc(this.vis(t.visibility).name), tr("Sichtbar für")) : "",
    ].join("");
    return `<div class="ds-card ${t.completed ? "done" : ""}" tabindex="0" data-act="open" data-id="${t.id}">
      ${t.tags.length ? `<div class="chips">${t.tags.map(tag).join("")}</div>` : ""}
      <div class="t">${esc(t.title)}</div>
      ${dates ? `<div class="chips">${dates}</div>` : ""}
      ${t.completed && resolutionOf(t) !== "done" ? `<div class="chips">${resolutionLozenge(resolutionOf(t))}</div>` : ""}
      <div class="ds-card-foot">
        <button type="button" class="done-toggle" data-act="toggle" data-id="${t.id}" aria-label="${tr(t.completed ? "Wieder öffnen" : "Erledigen")}" title="${tr(t.completed ? "Wieder öffnen" : "Erledigen")}">${icon(t.completed ? "check" : "square")}</button>
        ${typeIcon(t.type)}<span class="key">${key(t)}</span>${info}<span class="who">${t.assignees.map((id) => this.avatar(id)).join("")}</span></div></div>`;
  },

  rowHtml(t) {
    const who = t.assignees.length
      ? t.assignees.map((id) => `<span class="person">${this.avatar(id)}<span>${esc(this.name(id))}</span></span>`).join("")
      : `<span class="none">${tr("Nicht zugewiesen")}</span>`;
    return `<div class="trow ${t.completed ? "done" : ""}" tabindex="0" data-act="open" data-id="${t.id}">
      <span class="issue">${typeIcon(t.type)}<a class="key keylink" href="${esc(this.url(t))}" tabindex="-1">${key(t)}</a><span class="t">${esc(t.title)}</span></span>
      <span class="status">${lozenge(colOf(t))}</span>
      <span class="resolution">${t.completed ? resolutionLozenge(resolutionOf(t)) : ""}</span>
      <span class="who">${who}</span>
      <span class="when">${nextChip(t)}</span></div>`;
  },

  tableHtml(items, by) {
    if (!items.length) return `<p class="empty">${tr("Keine Issues passen zu diesem Filter.")}</p>`;
    let left = this.limit;
    let cut = false;
    const rows = this.groups(items, by).map((g) => {
      const folded = by !== "none" && this.isFolded(by, g);
      const shown = folded ? [] : g.items.slice(0, Math.max(0, left));
      left -= shown.length;
      cut ||= !folded && shown.length < g.items.length;
      return `${by === "none" ? "" : this.groupHead(by, g)}${shown.map((t) => this.rowHtml(t)).join("")}`;
    }).join("");
    return `<div class="table"><div class="thead"><span>Issue</span><span>${tr("Status")}</span><span>${tr("Lösung")}</span><span>${tr("Zuständig")}</span><span>${tr("Frist")}</span></div>
      ${rows}${cut ? button("more", "", tr("Mehr anzeigen"), "ds-btn-subtle") : ""}</div>`;
  },
};

