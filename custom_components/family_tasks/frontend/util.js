// Kleine Helfer und die Texttabellen, die mehrere Teile der Oberfläche brauchen.
import { tr, words, locale } from "./i18n.js?v=0.11.0";
import { addDays } from "./model.js?v=0.11.0";

export const COLS = words({ offen: "Zu erledigen", laufend: "In Arbeit", wartet: "Wartet", fertig: "Erledigt" });
export const TYPE_NAMES = words({ task: "Task", idea: "Idea" });
export const RESOLUTIONS = words({ done: "Erledigt", wontdo: "Wird nicht erledigt", duplicate: "Duplikat" });
// [Status: Symbol], wie in Jira je Kategorie.
export const STATUS_ICON = { offen: "sttodo", laufend: "stbusy", wartet: "stbusy", fertig: "stdone" };
export const PRIO = words(["Keine", "Niedrig", "Mittel", "Hoch"]);
export const LOZ = { offen: "", laufend: "ds-lozenge-progress", wartet: "ds-lozenge-wait", fertig: "ds-lozenge-done" };

const HUES = ["blue", "teal", "green", "lime", "yellow", "orange", "red", "magenta", "purple"];
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
const tagHue = (s) => HUES[hash(s) % HUES.length];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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
  sttodo: '<circle cx="8" cy="8" r="6" stroke-dasharray="3 2"/>',
  stbusy: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5a3.5 3.5 0 0 1 0 7z" fill="currentColor"/>',
  stdone: '<circle cx="8" cy="8" r="6"/><path d="m5.5 8.2 1.8 1.8 3.2-3.7"/>',
  comment: '<path d="M2.5 3h11v8H8l-3.5 3v-3h-2z"/>',
  chat: '<path d="M2 3h8v6H6l-2.500 2V9H2zM12 6h2v6h-1.500v2L10 12H7.500"/>',
  repeat: '<path d="M3 8V6.500a2 2 0 0 1 2-2h8M11 2.500l2 2-2 2M13 8v1.500a2 2 0 0 1-2 2H3M5 13.500l-2-2 2-2"/>',
  bell: '<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.500H3zM6.500 14h3"/>',
  text: '<path d="M3 4h10M3 8h10M3 12h6"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.400 3.400l1.400 1.400M11.200 11.200l1.400 1.400M12.600 3.400l-1.400 1.400M4.800 11.200l-1.400 1.400"/>',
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
  task: '<path d="M2.5 2.5h11v11h-11zM5 8l2.2 2.2L11 6"/>',
  idea: '<path d="M5.5 10C4.3 9.200 3.500 7.900 3.500 6.500a4.500 4.500 0 0 1 9 0c0 1.400-.8 2.700-2 3.500v1.500h-5zM6 14h4"/>',
  funnel: '<path d="M2 3h12L9.500 8.500V13l-3-1.500v-3z"/>',
  layers: '<path d="m8 2 6 3-6 3-6-3zM2 8l6 3 6-3M2 11l6 3 6-3"/>',
  board: '<path d="M2 3h12v10H2zM6 3v10M10 3v10"/>',
};
export const icon = (n, cls = "") => `<svg class="i ${cls}" aria-hidden="true" viewBox="0 0 16 16">${PATHS[n]}</svg>`;
export const typeIcon = (type) => `<span class="type type-${type}" role="img" aria-label="${TYPE_NAMES[type]}" title="${TYPE_NAMES[type]}">${icon(type)}</span>`;
export const prioIcon = (p) => (p ? `<span class="prio p${p}" role="img" aria-label="${tr("Priorität")} ${PRIO[p]}" title="${tr("Priorität")} ${PRIO[p]}">${icon(["", "down", "equal", "up"][p])}</span>` : "");
export const lozenge = (col, withIcon) => `<span class="ds-lozenge ${LOZ[col]}">${withIcon ? icon(STATUS_ICON[col]) : ""}${COLS[col]}</span>`;
export const resolutionLozenge = (key) => `<span class="ds-lozenge ds-lozenge-resolution">${icon("tick")}${RESOLUTIONS[key]}</span>`;
export const tag = (x) => `<span class="ds-tag ds-tag-${tagHue(x)}">${esc(x)}</span>`;
export const button = (act, val, html, cls = "", extra = "") => `<button type="button" class="ds-btn ${cls}" data-act="${act}" data-val="${esc(val)}" ${extra}>${html}</button>`;
// Zeile in einem Menü, rechts mit Haken, wenn gewählt.
export const menuRow = (act, val, on, html, extra = "") => `<button type="button" class="ds-menuitem ${on ? "on" : ""}" data-act="${act}" data-val="${esc(val)}" ${extra}>${html}${on ? icon("tick", "tick") : ""}</button>`;
// Mehrfachauswahl wie beim Atlassian-Dropdown: Kontrollkästchen vor jedem Eintrag.
export const menuCheck = (act, val, on, html, extra = "") => `<button type="button" class="ds-menuitem" role="menuitemcheckbox" aria-checked="${on}" data-act="${act}" data-val="${esc(val)}" data-key="opt-${esc(val)}" ${extra}><input type="checkbox" class="ds-check" tabindex="-1" aria-hidden="true" ${on ? "checked" : ""}>${html}</button>`;

export function niceDate(d) {
  if (!d) return "";
  if (d === addDays(0)) return tr("Heute");
  if (d === addDays(1)) return tr("Morgen");
  if (d === addDays(-1)) return tr("Gestern");
  const x = new Date(d + "T12:00:00");
  const opts = { weekday: "short", day: "numeric", month: "short" };
  if (x.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return x.toLocaleDateString(locale(), opts);
}

export function dateChip(t, field) {
  const d = t[field];
  const cls = t.completed ? "ds-date-done" : d < addDays(0) || (field === "follow_up" && d === addDays(0)) ? "ds-date-late" : d <= addDays(1) ? "ds-date-soon" : "";
  const follow = field === "follow_up";
  return `<span class="ds-date ${cls}" title="${tr(follow ? "Nachfassen" : "Frist")}">${icon(follow ? "phone" : "cal")}${follow ? `${tr("Nachfassen")} ` : ""}${esc(niceDate(d))}${!follow && t.due_time ? " " + esc(t.due_time) : ""}</span>`;
}

// Die Frist, die als nächste zählt: ein früheres Nachfassen geht vor, solange offen.
export const nextChip = (t) => (t.follow_up && !t.completed && (!t.due_date || t.follow_up <= t.due_date) ? dateChip(t, "follow_up") : t.due_date ? dateChip(t, "due_date") : "");
