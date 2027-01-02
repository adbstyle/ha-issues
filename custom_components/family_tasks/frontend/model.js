// Reine Logik ohne DOM und ohne Sprache: Filtern, Gruppieren, Ansichten, Ziehen.
// Tests: tests/js (node --test).

export const TYPES = ["task", "idea"];
export const toggled = (list, value) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
export const DUE_KEYS = ["late", "week", "month", "later", "none"];
export const COL_KEYS = ["offen", "laufend", "wartet", "fertig"];
export const PICKS = ["type", "status", "resolution", "tags", "vis", "due", "done"];
export const RESOLUTION_KEYS = ["done", "wontdo", "duplicate"];
// Vor wie langer Zeit erledigt: «old» ist, was als archiviert gilt.
export const DONE_KEYS = ["recent", "old"];
export const LISTS = ["who", ...PICKS];
const ARCHIVE_DAYS = 14;
export const MAX_TABS = 6;
// [Kennung, Name, Darstellung]
// Diese beiden bleiben immer; alle anderen Reiter lassen sich löschen.
export const FIXED = ["board", "list"];
export const BUILTINS = [["board", "Board", "board"], ["mine", "Für dich", "mine"], ["plan", "Zeitplan", "plan"], ["list", "Liste", "list"], ["archive", "Archiv", "archive"]];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

export const key = (t) => `I-${t.number}`;
// Alte Adressen und Nummern mit «AUF-» gelten weiter.
export const PATH = /^\/family-tasks(?:\/(?:(?:I|AUF)-(\d+))?)?\/?$/i;

export const colOf = (t) => (t.completed ? "fertig" : t.status);
// Die Lösung eines Issues; «none» heisst ungelöst.
export const resolutionOf = (t) => (t.completed ? t.resolution || "done" : "none");
// Archiviert: vor mehr als 14 Tagen erledigt. Es ändert sich nichts an den Daten.
export const isArchived = (t) => t.completed && (t.completed_at || "").slice(0, 10) < addDays(-ARCHIVE_DAYS);
export const nextDate = (t) => [t.follow_up, t.due_date].filter(Boolean).sort()[0] || "9999";
export const byUrgency = (a, b) => nextDate(a).localeCompare(nextDate(b)) || b.priority - a.priority || a.title.localeCompare(b.title, "de");
export const byDone = (a, b) => (b.completed_at || "").localeCompare(a.completed_at || "");
export const byNumber = (a, b) => b.number - a.number;

/** Termin-Fach: late, week, month, later, none; Erledigtes mit Termin: done. */
export function dueBucket(t) {
  const next = nextDate(t);
  if (next === "9999") return "none";
  if (t.completed) return "done";
  const today = addDays(0);
  if ((t.due_date && t.due_date < today) || (t.follow_up && t.follow_up <= today)) return "late";
  return next <= addDays(7) ? "week" : next <= addDays(30) ? "month" : "later";
}

/** Vorgegebene und eigene Ansichten in der Reihenfolge der Reiter, ohne die gelöschten. */
export function allViews(state, label) {
  const builtins = BUILTINS.filter(([id]) => !state?.hidden?.includes(id))
    .map(([id, name, layout]) => ({ id, name: state?.names?.[id] || label(name), layout, builtin: true }));
  const place = (v) => { const i = state?.order?.indexOf(v.id) ?? -1; return i < 0 ? Infinity : i; };
  return [...builtins, ...(state?.own || [])].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

/** Höchstens sechs Reiter; die offene Ansicht steht immer darunter. */
export function splitTabs(views, current, max = MAX_TABS) {
  let shown = views.slice(0, max);
  const open = views.find((v) => v.id === current);
  if (open && !shown.includes(open)) shown = [...views.slice(0, max - 1), open];
  return { shown, more: views.filter((v) => !shown.includes(v)) };
}

/** Der gespeicherte Standardfilter einer Ansicht, vollständig ausgefüllt. */
export function savedFilter(state, view, me) {
  const stored = (view.builtin ? state?.defaults?.[view.id] : view.filter) || {};
  const out = { group: view.layout === "mine" || view.layout === "plan" ? "due" : "none" };
  for (const k of LISTS) out[k] = [...(stored[k] || [])];
  if (stored.group) out.group = stored.group;
  // «Für dich» ist ohne eigenen Standard auf die angemeldete Person gefiltert; abwählbar wie jeder Filter.
  // Ein Standard von 0.9.0/0.9.1 kennt «done» noch nicht. Ein leeres «who» war dort keine Wahl,
  // weil «Für dich» von selbst nur die eigenen zeigte.
  if (view.builtin && view.id === "mine" && me && !stored.done && !out.who.length) out.who = [me];
  // Auch das Archiv ist nur ein vorbelegter Reiter.
  if (view.builtin && view.id === "archive" && !stored.done) Object.assign(out, { status: ["fertig"], done: ["old"] });
  return out;
}

export const sameFilter = (a, b) => a.group === b.group && LISTS.every((k) => [...a[k]].sort().join("\n") === [...b[k]].sort().join("\n"));

// Innerhalb eines Filters gilt «oder», zwischen den Filtern «und».
export function matches(t, f, query = "") {
  const q = (query || "").trim().toLowerCase();
  const bucket = dueBucket(t);
  return (!f.who.length || f.who.some((w) => (w === "none" ? !t.assignees.length : t.assignees.includes(w))))
    && (!f.type.length || f.type.includes(t.type))
    && (!f.status.length || f.status.includes(colOf(t)))
    && (!f.resolution.length || f.resolution.includes(resolutionOf(t)))
    && (!f.tags.length || f.tags.some((x) => (x === "" ? !t.tags.length : t.tags.includes(x))))
    && (!f.vis.length || f.vis.includes(t.visibility))
    && (!f.due.length || f.due.includes(bucket))
    && (!f.done.length || (t.completed && f.done.includes(isArchived(t) ? "old" : "recent")))
    && (!q || `${key(t)} auf-${t.number} ${t.title}`.toLowerCase().includes(q));
}

/**
 * Was eine Ansicht zeigt, solange der Filter nicht ausdrücklich danach fragt: Für dich und Zeitplan
 * lassen Erledigtes weg, Board und Liste das Archivierte. Das Archiv zeigt, was sein Filter sagt.
 */
export function scope(tasks, layout, filter) {
  if (layout === "archive") return tasks;
  const done = filter.done.length || filter.status.includes("fertig") || filter.resolution.some((r) => r !== "none");
  if ((layout === "mine" || layout === "plan") && !done) return tasks.filter((t) => !t.completed);
  return filter.done.includes("old") ? tasks : tasks.filter((t) => !isArchived(t));
}

/** Gruppen mit Inhalt, «ohne» jeweils zuletzt. `people` sind die Konto-IDs in Anzeigereihenfolge. */
export function groupItems(items, by, people = []) {
  const keys = {
    assignee: [...people, "none"],
    type: TYPES,
    status: COL_KEYS,
    due: [...DUE_KEYS, "done"],
  }[by];
  if (!keys) return [{ key: "", items }];
  const has = {
    assignee: (t, k) => (k === "none" ? !t.assignees.some((a) => people.includes(a)) : t.assignees.includes(k)),
    type: (t, k) => t.type === k,
    status: (t, k) => colOf(t) === k,
    due: (t, k) => dueBucket(t) === k,
  }[by];
  return keys.map((k) => ({ key: k, items: items.filter((t) => has(t, k)) })).filter((g) => g.items.length);
}

/**
 * Was sich beim Ablegen ändert. `from` und `to` sind Swimlanes, `col` die Spalte.
 * Bei mehreren Zuständigen ersetzt das Ziel nur die Person, aus deren Bahn gezogen wurde.
 */
export function dropChanges(t, by, { col, from, to }) {
  const changes = {};
  if (col && col !== colOf(t)) Object.assign(changes, col === "fertig" ? { completed: true } : { completed: false, status: col });
  if (to != null && to !== from) {
    if (by === "assignee") {
      const next = to === "none" ? [] : [...new Set([...t.assignees.filter((a) => a !== from), to])];
      if (next.join() !== t.assignees.join()) changes.assignees = next;
    } else if (by === "type" && to !== t.type) changes.type = to;
  }
  return Object.keys(changes).length ? changes : null;
}
