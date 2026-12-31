# Regeln für dieses Repository

Dieses Repository ist die einzige massgebliche Quelle für «Aufgaben» (`family_tasks`). Es ist **öffentlich**.

- Die Oberfläche von «Aufgaben» ist immer konform zum [Atlassian Design System](https://atlassian.design/design-system). Nichts Neues erfinden: Bausteine, Muster und Tokens von dort verwenden (`design-system/`).
- Code wird mit dem offiziellen feature-dev-Skill von Anthropic umgesetzt.
- Jeder Pull Request wird vor dem Mergen oder Installieren mit dem offiziellen Code-Review-Skill von Anthropic geprüft, danach lokal mit echten Daten getestet.
- Echte Daten bleiben auf dem eigenen Rechner. Tests im Repository verwenden nur erfundene Daten.
- Weil alles hier öffentlich ist: keine Namen, Aufgaben, Adressen, Links ins eigene Netz oder Zugangsdaten in Code, Commits und Pull Requests.
- `scripts/deploy.sh` kopiert die Integration nach Home Assistant. Vorher ein Backup machen.
