// Reiter (gespeicherte Ansichten), Filterzeile wie in Jira und die Menüs dazu.
import { tr, words } from "./i18n.js?v=0.11.0";
import { toggled, BUILTINS, FIXED, DONE_KEYS, DUE_KEYS, RESOLUTION_KEYS, LISTS, PICKS, TYPES, COL_KEYS, MAX_TABS, allViews, splitTabs, savedFilter, sameFilter } from "./model.js?v=0.11.0";
import { TYPE_NAMES, esc, icon, typeIcon, lozenge, resolutionLozenge, tag, button, menuRow, menuCheck } from "./util.js?v=0.11.0";
import { DUE_NAMES } from "./layouts.js?v=0.11.0";

const BUILTIN_NAMES = words({ Board: "Board", "Für dich": "Für dich", Zeitplan: "Zeitplan", Liste: "Liste", Archiv: "Archiv" });
const CATS = words({ type: "Typ", status: "Status", resolution: "Lösung", tags: "Label", vis: "Sichtbarkeit", due: "Termin", done: "Erledigt am" });
const DONE_NAMES = words({ recent: "Letzte 14 Tage", old: "Vor mehr als 14 Tagen" });
const GROUP_NAMES = words({ none: "Keine", assignee: "Zuständig", type: "Typ", status: "Status", due: "Termin" });
const RESTORE_HINTS = words({ mine: "Deine Issues nach Termin", plan: "Offene Issues nach Termin", archive: "Lange Erledigtes" });
const FACES = 6;

export const ViewMixin = {
  views() { return allViews(this.viewState, (n) => BUILTIN_NAMES[n]); },
  // Fehlt die gewählte Ansicht (noch nicht geladen oder gelöscht), gilt das Board.
  currentView() {
    const views = this.views();
    return views.find((v) => v.id === this.view) || views[0];
  },
  saved() {
    const filter = savedFilter(this.viewState, this.currentView(), this.me?.id);
    // Wer nicht mehr mitmacht oder welches Team es nicht mehr gibt, liesse sich sonst nicht abwählen.
    filter.who = filter.who.filter((id) => id === "none" || this.people.some((p) => p.id === id));
    filter.vis = filter.vis.filter((v) => !v.startsWith("team:") || this.team(v));
    return filter;
  },
  // Auf dem Board sind die Spalten schon der Status.
  groupBy() {
    const { group } = this.filter();
    return this.currentView().layout === "board" && group === "status" ? "none" : group;
  },
  // Der angezeigte Filter: die noch nicht gespeicherte Änderung, sonst der Standard.
  filter() { return this.changedFilter || this.saved(); },
  setFilter(change) {
    this.changedFilter = { ...this.filter(), ...change };
    this.limit = 50;
    this.render();
  },
  toggleFilter(name, value) {
    this.setFilter({ [name]: toggled(this.filter()[name], value) });
  },

  showView(id) {
    this.view = id;
    this.changedFilter = null;
    this.query = "";
    this.input("search").value = "";
    this.limit = 50;
    this.allDone = false;
    this.pop = null;
    localStorage.setItem("family-tasks-view", id);
    this.render();
  },

  // Das Symbol folgt fest der Darstellung: Board oder Liste.
  viewIcon(v) { return icon(v.layout === "board" ? "board" : "list"); },

  tabsHtml() {
    const current = this.currentView();
    const { shown, more } = splitTabs(this.views(), current.id, MAX_TABS);
    // Beim Überfahren eines Reiters wird aus seinem Symbol der Knopf für sein Menü.
    const tabs = shown.map((v) => {
      const open = this.pop?.name === "viewmenu" && this.pop.view === v.id;
      const label = tr("Weitere Aktionen");
      return `<span class="tabwrap" role="presentation"><button type="button" class="ds-tab" role="tab" aria-selected="${current.id === v.id}" data-act="view" data-val="${esc(v.id)}" data-key="tab-${esc(v.id)}">${this.viewIcon(v)}${esc(v.name)}</button>${button("pop", "viewmenu", icon("more"), `ds-btn-subtle ds-btn-icon tabmore ${open ? "ds-btn-selected" : ""}`, `data-view="${esc(v.id)}" data-key="more-${esc(v.id)}" aria-haspopup="menu" aria-expanded="${open}" aria-label="${label}: ${esc(v.name)}" title="${label}"`)}</span>`;
    }).join("");
    const icons = (label) => `aria-label="${label}" title="${label}" data-key="${label}"`;
    return `<nav class="ds-tabs" aria-label="${tr("Ansicht")}"><div class="tablist" role="tablist">${tabs}</div>
      ${more.length ? button("pop", "views", `${tr("Mehr")} <span class="ds-badge">${more.length}</span> ${icon("chev")}`, "ds-btn-subtle") : ""}
      ${button("addview", "", icon("plus"), "ds-btn-subtle ds-btn-icon", icons(tr("Ansicht hinzufügen")))}</nav>`;
  },

  face(id) {
    const on = this.filter().who.includes(id);
    const label = id === "none" ? tr("Nicht zugewiesen") : this.name(id);
    const picture = id === "none" ? `<span class="ds-avatar ds-avatar-lg ds-avatar-none">${icon("parents")}</span>` : this.avatar(id, "ds-avatar-lg");
    return `<button type="button" class="face ${on ? "on" : ""}" data-act="who" data-val="${esc(id)}" data-key="face-${esc(id)}" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}">${picture}</button>`;
  },

  // «Nicht zugewiesen» steht immer am Schluss, auch in der Liste hinter «+N».
  faceIds() { return [...this.people.map((p) => p.id), "none"]; },

  toolsHtml() {
    const f = this.filter();
    const ids = this.faceIds();
    const rest = ids.slice(FACES);
    const picks = PICKS.reduce((n, k) => n + f[k].length, 0);
    const group = this.groupBy();
    const changed = !sameFilter(f, this.saved());
    return `<div class="faces" role="group" aria-label="${tr("Nach Zuständigen filtern")}">${ids.slice(0, FACES).map((id) => this.face(id)).join("")}
      ${rest.length ? `<button type="button" class="face rest ${rest.some((id) => f.who.includes(id)) ? "on" : ""}" data-act="pop" data-val="people" data-key="people" aria-label="${tr("Weitere Personen")}"><span class="ds-avatar ds-avatar-lg ds-avatar-none">+${rest.length}</span></button>` : ""}</div>
      ${button("pop", "filter", `${icon("funnel")} ${tr("Filter")}${picks ? ` <span class="ds-badge">${picks}</span>` : ""}`, picks ? "ds-btn-selected" : "", 'data-key="filter"')}
      ${button("pop", "group", `${icon("layers")} ${group === "none" ? tr("Gruppieren") : tr("Gruppieren: {name}", { name: GROUP_NAMES[group] })}`, group === "none" ? "" : "ds-btn-selected", 'data-key="group"')}
      ${changed ? `${button("saveview", "", tr("Speichern"), "ds-btn-subtle ds-btn-link")}${button("resetview", "", tr("Zurücksetzen"), "ds-btn-subtle")}` : ""}`;
  },

  // Die Menüs der Reiter- und Filterzeile; `null`, wenn `name` keines davon ist.
  viewPop(name) {
    if (!["views", "viewmenu", "people", "filter", "group"].includes(name)) return null;
    const f = this.filter();
    if (name === "views") {
      const { more } = splitTabs(this.views(), this.currentView().id, MAX_TABS);
      return { title: tr("Weitere Ansichten"), body: more.map((v) => menuRow("view", v.id, false, `${this.viewIcon(v)} ${esc(v.name)}`)).join("") };
    }
    if (name === "viewmenu") {
      const ids = this.views().map((v) => v.id);
      const at = ids.indexOf(this.pop.view);
      // Wie das Reitermenü in Jira: Umbenennen, Verschieben, Entfernen, durch Linien getrennt.
      const move = (at > 0 ? menuRow("moveview", "-1", false, tr("Reiter nach links schieben")) : "")
        + (at < ids.length - 1 ? menuRow("moveview", "1", false, tr("Reiter nach rechts schieben")) : "");
      const remove = FIXED.includes(this.pop.view) ? "" : menuRow("delview", "", false, tr("Entfernen"));
      return { title: tr("Ansicht bearbeiten"), body: [menuRow("rename", "", false, tr("Umbenennen")), move, remove].filter(Boolean).join('<hr class="ds-separator">') };
    }
    if (name === "people") {
      return {
        title: tr("Zuständig"),
        body: this.faceIds().slice(FACES).map((id) => menuCheck("who", id, f.who.includes(id), id === "none" ? esc(tr("Nicht zugewiesen")) : `${this.avatar(id)} ${esc(this.name(id))}`)).join(""),
      };
    }
    if (name === "group") {
      const board = this.currentView().layout === "board";
      const current = this.groupBy();
      return {
        title: tr("Gruppieren"),
        body: ["none", "assignee", "type", "status", "due"].filter((g) => !(board && g === "status")).map((g) => menuRow("group", g, current === g, GROUP_NAMES[g], `role="menuitemradio" aria-checked="${current === g}"`)).join(""),
      };
    }
    return { title: tr("Filter"), body: this.filterPanes(f) };
  },

  filterOptions(cat) {
    if (cat === "type") return TYPES.map((k) => [k, `${typeIcon(k)} ${TYPE_NAMES[k]}`]);
    if (cat === "status") return COL_KEYS.map((k) => [k, lozenge(k)]);
    if (cat === "resolution") return [["none", tr("Ungelöst")], ...RESOLUTION_KEYS.map((k) => [k, resolutionLozenge(k)])];
    if (cat === "vis") {
      // Die eigenen Teams und jene, deren Issues man sieht.
      const used = [...this.myTeams(), ...this.tasks.map((x) => x.visibility), ...this.filter().vis];
      const teams = this.teams.map((t) => `team:${t.id}`).filter((v) => used.includes(v));
      return ["privat", ...teams, "alle"].map((v) => [v, esc(this.vis(v).name)]);
    }
    if (cat === "done") return DONE_KEYS.map((k) => [k, DONE_NAMES[k]]);
    if (cat === "due") return DUE_KEYS.map((k) => [k, DUE_NAMES[k]]);
    const tags = [...new Set([...this.tasks.flatMap((x) => x.tags), ...this.filter().tags.filter(Boolean)])].sort((a, b) => a.localeCompare(b, "de"));
    return [["", tr("Ohne Label")], ...tags.map((x) => [x, tag(x)])];
  },

  // Links die Felder mit Anzahl, rechts die Werte zum Ankreuzen.
  filterPanes(f) {
    const cat = this.pop.cat || PICKS[0];
    const cats = PICKS.map((k) => `<button type="button" class="ds-menuitem ${cat === k ? "on" : ""}" data-act="cat" data-val="${k}" data-key="cat-${k}" aria-pressed="${cat === k}">${CATS[k]}${f[k].length ? ` <span class="ds-badge">${f[k].length}</span>` : ""}</button>`).join("");
    const options = this.filterOptions(cat).map(([v, html]) => menuCheck("opt", v, f[cat].includes(v), html)).join("");
    return `<div class="panes"><div class="cats">${cats}</div><div class="options">${options}</div></div>
      <div class="pad">${button("clearpicks", "", tr("Auswahl aufheben"), "ds-btn-subtle")}</div>`;
  },

  // ---------- Ansichten anlegen, umbenennen, speichern, löschen ----------
  // Die Ansicht, deren Menü offen ist. Ohne Ersatz: Wurde sie anderswo gelöscht, darf keine andere dran sein.
  menuView() {
    return this.views().find((v) => v.id === this.pop?.view);
  },
  openNaming(mode) {
    const view = mode === "rename" ? this.menuView() : this.currentView();
    this.pop = null;
    if (!view) return this.render();
    this.naming = { mode, id: view.id, layout: "board", name: mode === "rename" ? view.name : "" };
    this.render();
    this.input("viewname")?.focus();
  },
  closeNaming() { this.naming = null; this.render(); },

  async confirmNaming() {
    const n = this.naming;
    if (!n || n.busy) return;
    const name = n.name.trim();
    if (n.mode === "rename" && !name) return this.input("viewname")?.focus();
    n.busy = true;
    if (n.mode === "rename") {
      if (await this.send("view/rename", { view_id: n.id, name })) {
        const view = this.viewState.own.find((v) => v.id === n.id);
        if (view) view.name = name;
        else this.viewState.names = { ...this.viewState.names, [n.id]: name };
        this.naming = null;
      }
    } else if (this.viewState.hidden?.includes(n.layout)) {
      if (await this.send("view/restore", { view_id: n.layout })) {
        if (name) await this.send("view/rename", { view_id: n.layout, name });
        this.viewState.hidden = this.viewState.hidden.filter((id) => id !== n.layout);
        if (name) this.viewState.names = { ...this.viewState.names, [n.layout]: name };
        this.naming = null;
        return this.showView(n.layout);
      }
    } else {
      const view = await this.send("view/add", { name: name || BUILTIN_NAMES[n.layout === "board" ? "Board" : "Liste"], layout: n.layout });
      if (view) {
        if (!this.viewState.own.some((v) => v.id === view.id)) this.viewState.own.push(view);
        this.naming = null;
        return this.showView(view.id);
      }
    }
    n.busy = false;
    this.render();
  },

  async saveView() {
    const filter = this.filter();
    const clean = Object.fromEntries([...LISTS, "group"].map((k) => [k, filter[k]]));
    this.changedFilter = clean;
    const view = this.currentView();
    if (!(await this.send("view/save", { view_id: view.id, filter: clean }))) return;
    // Gespeichert gilt wieder der Standard, auch wenn er später anderswo geändert wird.
    if (view.builtin) this.viewState.defaults = { ...this.viewState.defaults, [view.id]: clean };
    else view.filter = clean;
    if (this.changedFilter === clean) this.changedFilter = null;
    this.render();
  },

  async moveView(step) {
    const ids = this.views().map((v) => v.id);
    const at = ids.indexOf(this.menuView()?.id);
    this.pop = null;
    if (at < 0) return this.render();
    [ids[at], ids[at + step]] = [ids[at + step], ids[at]];
    const before = this.viewState.order;
    this.viewState.order = ids;
    this.render();
    if (await this.send("view/order", { ids })) return;
    this.viewState.order = before;
    this.render();
  },

  async deleteView() {
    const id = this.menuView()?.id;
    this.pop = null;
    if (!id) return this.render();
    // Vor der Antwort merken: Der neue Stand kann schon vorher da sein.
    const shown = this.currentView().id === id;
    if (!(await this.send("view/delete", { view_id: id }))) return;
    this.viewState.own = this.viewState.own.filter((v) => v.id !== id);
    if (BUILTINS.some(([builtin]) => builtin === id) && !this.viewState.hidden?.includes(id)) this.viewState.hidden = [...(this.viewState.hidden || []), id];
    if (shown) return this.showView("board");
    this.render();
  },

  namingHtml() {
    const n = this.naming;
    const rename = n.mode === "rename";
    const title = tr(rename ? "Ansicht umbenennen" : "Ansicht hinzufügen");
    const layouts = [["board", "Board", "Spalten nach Status"], ["list", "Liste", "Eine Zeile je Issue"]];
    // Gelöschte vorgegebene Ansichten stehen hier wieder zur Wahl.
    const gone = BUILTINS.filter(([id]) => this.viewState.hidden?.includes(id));
    const choices = [...layouts.map(([id, name, text]) => [id, id, BUILTIN_NAMES[name], tr(text)]),
      ...gone.map(([id, name]) => [id, "list", BUILTIN_NAMES[name], RESTORE_HINTS[id]])];
    const fallback = choices.find(([id]) => id === n.layout)?.[2] || BUILTIN_NAMES.Liste;
    return `<div class="blanket form"><div class="modal narrow small" role="dialog" aria-label="${title}">
      <header class="modalbar"><h1>${title}</h1><span class="grow"></span>${button("closenaming", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="form-body">
        ${rename ? "" : `<div class="choices" role="radiogroup" aria-label="${tr("Darstellung")}">${choices.map(([id, symbol, name, text]) => `<button type="button" class="choice" role="radio" aria-checked="${n.layout === id}" data-act="layout" data-val="${id}" data-key="layout-${id}">${icon(symbol)}<span><b>${name}</b><small>${text}</small></span></button>`).join("")}</div>`}
        <label><span class="ds-label">${tr("Name der Ansicht")}</span><input class="ds-field" data-in="viewname" data-key="viewname" maxlength="50" value="${esc(n.name)}" placeholder="${fallback}" enterkeyhint="done"></label>
        ${rename ? "" : `<small>${tr("Nur du siehst diese Ansicht. Mit «Speichern» legst du ihren Standardfilter fest.")}</small>`}
      </div>
      <footer><span class="grow"></span>${button("closenaming", "", tr("Abbrechen"), "ds-btn-subtle")}${button("confirmnaming", "", tr(rename ? "Speichern" : "Hinzufügen"), "ds-btn-primary")}</footer></div></div>`;
  },
};
