// Einstellungen für Administratoren: wer mitmacht und welche Teams es gibt.
import { tr } from "./i18n.js?v=0.10.0";
import { esc, icon, button, menuCheck } from "./util.js?v=0.10.0";
import { toggled } from "./model.js?v=0.10.0";

export const SettingsMixin = {
  adminHtml() {
    const label = tr("Einstellungen");
    return this._hass?.user?.is_admin ? button("settings", "", icon("gear"), "ds-btn-subtle ds-btn-icon", `data-key="settings" aria-label="${label}" title="${label}"`) : "";
  },

  async openSettings() {
    this.pop = this.naming = this.create = null;
    const data = await this.send("settings/get");
    if (data) this._showSettings(data);
  },

  // Stand vom Server und die noch nicht gespeicherte Auswahl der Mitmachenden.
  _showSettings(data) {
    this.settings = { data, members: data.users.filter((u) => u.member).map((u) => u.id), successors: {}, team: null, remove: null };
    this.render();
  },

  closeSettings() {
    this.settings = null;
    this.render();
    if (this.open) this.showSheet();
  },

  // Esc und «Abbrechen»: aus einem Team zurück zur Übersicht, sonst schliessen.
  backSettings() {
    const s = this.settings;
    if (!s.team && !s.remove) return this.closeSettings();
    s.team = s.remove = null;
    this.render();
  },

  // Abgewählte, deren geteilte Issues jemand übernehmen muss.
  _leaving() {
    const { data, members } = this.settings;
    return data.users.filter((u) => u.member && u.shared && !members.includes(u.id));
  },

  async _saveSettings(type, data, done) {
    const s = this.settings;
    if (s.busy) return;
    s.busy = true;
    const saved = await this.send(type, data);
    s.busy = false;
    if (!saved || this.settings !== s) return;
    this.toast(done);
    // Wer sich selbst neu einträgt, war bisher nicht abonniert.
    if (this.denied) { this._drop(); this._subscribe(); }
    const fresh = await this.send("settings/get");
    if (!fresh || this.settings !== s) return;
    // Beim Speichern eines Teams bleibt die angefangene Auswahl der Mitmachenden stehen.
    const members = type === "settings/members" ? null : s.members;
    this._showSettings(fresh);
    if (members) { this.settings.members = members; this.render(); }
  },

  saveMembers() {
    const { members, successors } = this.settings;
    const chosen = Object.fromEntries(this._leaving().map((u) => [u.id, successors[u.id]]).filter(([, to]) => members.includes(to)));
    if (Object.keys(chosen).length < this._leaving().length) return this.toast(tr("Wähle, wer die geteilten Issues übernimmt."));
    return this._saveSettings("settings/members", { members, successors: chosen }, tr("Mitmachende gespeichert"));
  },

  saveTeam() {
    const { id, name, members } = this.settings.team;
    if (!name.trim()) return this.shadowRoot.querySelector('[data-in="teamname"]')?.focus();
    return this._saveSettings("settings/team/save", { name, members, ...(id ? { team_id: id } : {}) }, tr("Team gespeichert"));
  },

  clickSettings(e) {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const s = this.settings;
    const { act, val } = el.dataset;
    switch (act) {
      case "closesettings": return this.closeSettings();
      case "backsettings": return this.backSettings();
      case "setmember": s.members = toggled(s.members, val); break;
      case "savemembers": return this.saveMembers();
      case "newteam": s.team = { name: "", members: [] }; break;
      case "editteam": {
        const team = s.data.teams.find((t) => t.id === val);
        s.team = { id: team.id, name: team.name, members: [...team.members] };
        break;
      }
      case "teammember": s.team.members = toggled(s.team.members, val); break;
      case "saveteam": return this.saveTeam();
      case "askdelete": s.remove = s.data.teams.find((t) => t.id === val); break;
      case "deleteteam": return this._saveSettings("settings/team/delete", { team_id: s.remove.id }, tr("Team gelöscht"));
      default: return;
    }
    this.render();
    if (act === "newteam") this.shadowRoot.querySelector('[data-in="teamname"]')?.focus();
  },

  settingsHtml() {
    const s = this.settings;
    const names = new Map(s.data.users.map((u) => [u.id, u.name]));
    const person = (act, id, on) => menuCheck(act, id, on, `${this.avatar(id, "", names.get(id))} ${esc(names.get(id))}`);
    const shell = (title, body, footer) => `<div class="blanket form"><div class="modal narrow" role="dialog" aria-label="${esc(title)}">
      <header class="modalbar"><h1>${esc(title)}</h1><span class="grow"></span>${button("closesettings", "", icon("close"), "ds-btn-subtle ds-btn-icon", `aria-label="${tr("Schliessen")}"`)}</header>
      <div class="form-body">${body}</div><footer><span class="grow"></span>${footer}</footer></div></div>`;

    if (s.remove) {
      return shell(tr("Team «{name}» löschen?", { name: s.remove.name }),
        `<p>${tr("Die Issues dieses Teams werden privat: Sie sieht danach nur noch, wer sie erstellt hat.")}</p>`,
        `${button("backsettings", "", tr("Abbrechen"), "ds-btn-subtle")}${button("deleteteam", "", tr("Löschen"), "ds-btn-danger")}`);
    }
    if (s.team) {
      // Zur Wahl stehen die gespeicherten Mitmachenden.
      const members = s.data.users.filter((u) => u.member);
      return shell(tr(s.team.id ? "Team bearbeiten" : "Team erstellen"),
        `<label><span class="ds-label">${tr("Name")} *</span><input class="ds-field" data-in="teamname" data-key="teamname" value="${esc(s.team.name)}" maxlength="50" required></label>
        <div role="group" aria-label="${tr("Mitglieder")}"><span class="ds-label">${tr("Mitglieder")}</span>${members.map((u) => person("teammember", u.id, s.team.members.includes(u.id))).join("")}</div>`,
        `${button("backsettings", "", tr("Abbrechen"), "ds-btn-subtle")}${button("saveteam", "", tr("Speichern"), "ds-btn-primary")}`);
    }
    const successors = this._leaving().map((u) => `<label><span class="ds-label">${esc(tr("Wer übernimmt die geteilten Issues von {name}?", { name: u.name }))}</span>
      <select class="ds-field" data-set="successor" data-id="${u.id}" data-key="successor-${u.id}"><option value="">${tr("Bitte wählen")}</option>${s.members.map((id) => `<option value="${id}" ${s.successors[u.id] === id ? "selected" : ""}>${esc(names.get(id))}</option>`).join("")}</select></label>`).join("");
    const teams = s.data.teams.map((t) => `<div class="teamrow">${icon("parents")}<div><b>${esc(t.name)}</b><small class="block">${esc(t.members.map((id) => names.get(id)).join(", ") || tr("Niemand"))}</small></div>
      ${button("editteam", t.id, tr("Bearbeiten"), "ds-btn-subtle")}${button("askdelete", t.id, tr("Löschen"), "ds-btn-subtle")}</div>`).join("");
    return shell(tr("Einstellungen"),
      `<section><h2>${tr("Mitmachende")}</h2><p><small>${tr("Nur sie können «Aufgaben» öffnen. «Alle» meint genau sie.")}</small></p>
        <div role="group" aria-label="${tr("Mitmachende")}">${s.data.users.map((u) => person("setmember", u.id, s.members.includes(u.id))).join("")}</div>
        ${successors}<div class="chips">${button("savemembers", "", tr("Mitmachende speichern"), "ds-btn-primary")}</div></section>
      <section><h2>${tr("Teams")}</h2>${teams || `<p><small>${tr("Noch keine Teams.")}</small></p>`}
        <div class="chips">${button("newteam", "", `${icon("plus")} ${tr("Team erstellen")}`)}</div></section>`,
      button("closesettings", "", tr("Schliessen"), "ds-btn-subtle"));
  },
};
