// Reine Logik der Oberfläche. Alle Daten sind erfunden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as m from "../../custom_components/family_tasks/frontend/model.js";

const task = (n, extra = {}) => ({
  id: `t${n}`, number: n, title: `Sache ${n}`, type: "task", status: "offen", completed: false, completed_at: null,
  assignees: [], tags: [], visibility: "alle", due_date: null, follow_up: null, priority: 0, ...extra,
});
const none = m.savedFilter(null, { id: "board", layout: "board", builtin: true });
const ids = (list) => list.map((t) => t.number);

test("Standardfilter: Für dich und Zeitplan gruppieren nach Termin", () => {
  for (const [id, , layout] of m.BUILTINS) {
    assert.equal(m.savedFilter(null, { id, layout, builtin: true }).group, layout === "mine" || layout === "plan" ? "due" : "none");
  }
  const state = { defaults: { board: { type: ["idea"], group: "assignee" } } };
  const saved = m.savedFilter(state, { id: "board", layout: "board", builtin: true });
  assert.deepEqual([saved.type, saved.group, saved.who], [["idea"], "assignee", []]);
  assert.ok(m.sameFilter({ ...saved, type: ["idea"] }, saved));
  assert.ok(!m.sameFilter({ ...saved, group: "none" }, saved));
});

test("«Für dich» filtert sichtbar auf die angemeldete Person, bis man selbst einen Standard speichert", () => {
  const view = { id: "mine", layout: "mine", builtin: true };
  assert.deepEqual(m.savedFilter(null, view, "a").who, ["a"]);
  assert.deepEqual(m.savedFilter({ defaults: { mine: { who: [], group: "none" } } }, view, "a").who, ["a"]);
  assert.deepEqual(m.savedFilter({ defaults: { mine: { who: [], done: [] } } }, view, "a").who, []);
  assert.deepEqual(m.savedFilter({ defaults: { mine: { who: ["b"] } } }, view, "a").who, ["b"]);
  assert.deepEqual(m.savedFilter(null, { id: "board", layout: "board", builtin: true }, "a").who, []);
});

test("Filter: innerhalb oder, dazwischen und; Suche nach Titel und Nummer, auch der alten", () => {
  const list = [task(1, { assignees: ["a"] }), task(2, { type: "idea", tags: ["haus"] }), task(31, { due_date: m.addDays(-1) })];
  const hits = (f, q) => ids(list.filter((t) => m.matches(t, { ...none, ...f }, q)));
  assert.deepEqual(hits({ who: ["a", "none"] }), [1, 2, 31]);
  assert.deepEqual(hits({ who: ["none"], type: ["idea"] }), [2]);
  assert.deepEqual(hits({ tags: [""] }), [1, 31]);
  assert.deepEqual(hits({ due: ["late"] }), [31]);
  assert.deepEqual(hits({}, "I-31"), [31]);
  assert.deepEqual(hits({}, "auf-31"), [31]);
  assert.deepEqual(hits({}, "sache 2"), [2]);
});

test("Darstellungen zeigen, was sie sollen", () => {
  const old = task(1, { completed: true, completed_at: "2000-01-01" });
  const done = task(2, { completed: true, completed_at: m.addDays(0) });
  const mine = task(3, { assignees: ["a"] });
  const list = [old, done, mine, task(4)];
  const show = (layout, f = {}) => ids(m.scope(list, layout, { ...none, ...f }).filter((t) => m.matches(t, { ...none, ...f })));
  assert.deepEqual(show("board"), [2, 3, 4]);
  assert.deepEqual(show("list"), [2, 3, 4]);
  assert.deepEqual(show("plan"), [3, 4]);
  assert.deepEqual(show("plan", { status: ["fertig"] }), [2]);
  assert.deepEqual(show("board", { done: ["old"] }), [1]);
  // Das Archiv ist ein vorbelegter Filter; ohne ihn zeigt der Reiter alles.
  const archive = m.savedFilter({ defaults: { archive: { who: [] } } }, { id: "archive", layout: "archive", builtin: true });
  assert.deepEqual([archive.status, archive.done], [["fertig"], ["old"]]);
  assert.deepEqual(ids(m.scope(list, "archive", archive).filter((t) => m.matches(t, archive))), [1]);
  assert.deepEqual(show("archive"), [1, 2, 3, 4]);
});

test("Nach der Lösung filtern holt auch Erledigtes in Für dich und Zeitplan", () => {
  const list = [task(1), task(2, { completed: true, completed_at: m.addDays(0), resolution: "wontdo" }), task(3, { completed: true, completed_at: m.addDays(0) })];
  const show = (layout, resolution) => ids(m.scope(list, layout, { ...none, resolution }).filter((t) => m.matches(t, { ...none, resolution })));
  assert.deepEqual(show("plan", ["wontdo"]), [2]);
  assert.deepEqual(show("plan", ["none"]), [1]);
  assert.deepEqual(show("board", ["done"]), [3]);
});

test("Gruppen: leere fehlen, Nicht zugewiesen zuletzt, mehrere Zuständige in jeder Bahn", () => {
  const list = [task(1), task(2, { assignees: ["b", "a"] }), task(3, { assignees: ["weg"] })];
  const groups = m.groupItems(list, "assignee", ["a", "b", "c"]);
  assert.deepEqual(groups.map((g) => [g.key, ids(g.items)]), [["a", [2]], ["b", [2]], ["none", [1, 3]]]);
  const due = [task(1), task(2, { due_date: m.addDays(20) }), task(3, { follow_up: m.addDays(0) }), task(4, { completed: true, due_date: m.addDays(-9) })];
  assert.deepEqual(m.groupItems(due, "due").map((g) => g.key), ["late", "month", "none", "done"]);
});

test("Ziehen ändert Spalte, Zuständige oder Typ", () => {
  const t = task(1, { assignees: ["a", "b"] });
  assert.equal(m.dropChanges(t, "none", { col: "offen" }), null);
  assert.deepEqual(m.dropChanges(t, "none", { col: "fertig" }), { completed: true });
  assert.deepEqual(m.dropChanges(t, "assignee", { col: "offen", from: "a", to: "c" }), { assignees: ["b", "c"] });
  assert.deepEqual(m.dropChanges(t, "assignee", { col: "offen", from: "a", to: "b" }), { assignees: ["b"] });
  assert.deepEqual(m.dropChanges(t, "assignee", { col: "offen", from: "a", to: "none" }), { assignees: [] });
  assert.deepEqual(m.dropChanges(t, "type", { col: "laufend", from: "task", to: "idea" }), { completed: false, status: "laufend", type: "idea" });
  assert.equal(m.dropChanges(t, "due", { col: "offen", from: "none", to: "week" }), null);
});

test("Höchstens sechs Reiter, die offene Ansicht ist dabei", () => {
  const views = Array.from({ length: 9 }, (_, i) => ({ id: `v${i}` }));
  assert.deepEqual(m.splitTabs(views, "v1").shown.map((v) => v.id), ["v0", "v1", "v2", "v3", "v4", "v5"]);
  const late = m.splitTabs(views, "v8");
  assert.deepEqual(late.shown.map((v) => v.id), ["v0", "v1", "v2", "v3", "v4", "v8"]);
  assert.deepEqual(late.more.map((v) => v.id), ["v5", "v6", "v7"]);
});

test("Alte Adressen mit AUF- gelten weiter", () => {
  for (const path of ["/family-tasks", "/family-tasks/I-12", "/family-tasks/AUF-12/"]) assert.ok(m.PATH.test(path), path);
  assert.equal("/family-tasks/AUF-12".match(m.PATH)[1], "12");
  assert.ok(!m.PATH.test("/family-tasks/X-1"));
});

test("Jeder Import trägt die Version, sonst lädt der Browser alte Teile", () => {
  const root = new URL("../../custom_components/family_tasks/", import.meta.url);
  const version = JSON.parse(readFileSync(new URL("manifest.json", root))).version;
  for (const file of readdirSync(new URL("frontend/", root)).filter((f) => f.endsWith(".js"))) {
    const code = readFileSync(new URL(`frontend/${file}`, root), "utf8");
    for (const [, path] of code.matchAll(/^(?:import|export) .*?from "(\.\/[^"]+)";$/gm)) {
      assert.ok(path.endsWith(`.js?v=${version}`), `${file}: ${path}`);
    }
    for (const [, asset] of code.matchAll(/^const ASSETS = "([^"]+)";$/gm)) assert.equal(asset, version);
  }
});

test("Vorgegebene Reiter lassen sich umbenennen und entfernen", () => {
  const views = m.allViews({ own: [], hidden: ["plan", "archive"], names: { board: "Familie" } }, (n) => n);
  assert.deepEqual(views.map((v) => v.name), ["Familie", "Für dich", "Liste"]);
});

test("Reiter stehen in der gespeicherten Reihenfolge, Neues folgt hinten", () => {
  const views = m.allViews({ own: [{ id: "x", name: "X" }], order: ["list", "weg", "board"] }, (n) => n);
  assert.deepEqual(views.map((v) => v.id), ["list", "board", "mine", "plan", "archive", "x"]);
});
