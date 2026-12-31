# Aufgaben

Design-System der Home-Assistant-Integration «Aufgaben» (family_tasks). Es folgt dem [Atlassian Design System](https://atlassian.design/design-system): Farben, Radien, Abstände und Schriftstufen stammen aus `@atlaskit/tokens`, die Komponenten sind als reines CSS nachgebaut, weil die Oberfläche ohne React in Home Assistant läuft.

## Inhalt und Sprache

- Deutsch in Schweizer Schreibweise, Satzschreibung.
- Schaltflächen beginnen mit einem Verb: «Erstellen», «Erledigen», «Kanal hinzufügen».
- Kurze Sätze an die Person mit «du».

## Gestaltung

- Grund ist `surface`, Spalten `surface-sunken`, Karten `surface-raised` mit `shadow-raised`, Dialoge `surface-overlay` mit `shadow-overlay`.
- Raster 8 px (`space-100`). Radius: `radius-small` Lozenge und Tag, `radius-medium` Buttons und Felder, `radius-large` Karten, `radius-xlarge` Dialoge.
- Farbe trägt nie allein die Bedeutung: Datum mit Icon, Status mit Wort, Priorität mit Pfeilform.
- Hell und Dunkel folgen dem Theme von Home Assistant.
- Auf Touch-Geräten sind Ziele mindestens 44 px hoch.

## Schrift

Atlassian Sans ist nicht frei verfügbar. Ersatz ist Inter, sonst die Systemschrift. Gewicht 653 für Überschriften.

## Icons

Eigene Strich-Icons im 16-px-Raster, 1,5 px Strich, `currentColor`. Keine Emojis und keine Atlassian-Logos.
