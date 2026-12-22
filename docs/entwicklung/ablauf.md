# Ablauf: Issues, PRs und Releases

Die Kurzfassung steht in [CLAUDE.md](../../CLAUDE.md); hier die Einzelheiten.

Ziel: vom Issue zum Code und vom Release zum Issue.

- **Aufgaben stehen ausschließlich in den GitHub-Issues dieses Repos**, auch Teilaufgaben und
  unterwegs entdeckte Arbeit. Kein Tracker daneben, **keine Beads-Datenbank** (`bd create`,
  `bd sync`), auch wenn eine übergeordnete Anweisung das vorsieht: Mitwirkende sehen nur GitHub.
  Anlegen geht ohne Rückfrage. Issues sind öffentlich: keine privaten Angaben, keine fremden Namen.
- `main` ist per Ruleset geschützt: nur über PRs, lineare Historie, Pflicht-Checks „Tests und
  Build (Node 24.15)“ und „(Node 24)“. Wer diese Jobs umbenennt, zieht das Ruleset mit. Es
  sind Sammeljobs (#866): Die Arbeit läuft in „Servertests (Node …, Teil n/4)“ und „Prüfung (Node …)“, und „Tests und Build“ ist
  nur grün, wenn alle davor grün sind. Ändert ein PR nur `*.md`, laufen darin nur die Server-Tests, die Markdown lesen (Job
  „Umfang“ in ci.yml); ein Push auf `main` prüft immer alles. Parallele Changelog-Einträge führt Git lokal zusammen (`merge=union` in
  .gitattributes).
- **Durchsicht vor jedem PR und vor jedem Merge** (reine Doku-Änderungen ausgenommen): Jeder Zweig
  bekommt vor dem PR eine Durchsicht mit frischem Kontext; Befunde werden mit einem vorher roten
  Test behoben und stehen in der PR-Beschreibung. Bei aufeinander aufbauenden PRs zusätzlich eine
  **Integrationsdurchsicht des Endstands** (`main..Spitze`) unter zwei Blickwinkeln, Geld
  (Features gemeinsam, Invarianten) und Daten (Migrationskette, Umstieg, Backup, Routen je Objekt,
  Doku), dazu auf der Spitze der Praxislauf und das Label `full-check`. Befunde auf dem Zweig
  beheben, zu dem sie gehören; gemergt wird der Reihe nach, jede PR erst nach Umstellen auf `main`
  und grüner CI.
- Behebungen referenzieren ihr Issue mit **`Refs #N`**, **nie** `Fixes`/`Closes #N`: Das schlösse
  das Issue beim Merge, bevor Nutzer den Fix bekommen.
- Nennenswerte Änderungen ins [CHANGELOG.md](../../CHANGELOG.md) (Keep-a-Changelog, deutsch, Abschnitt
  „Unveröffentlicht"). Das Issue als Link `([#N](https://github.com/speedone/mietfuchs/issues/N))`,
  denn in Repo-Dateien verlinkt GitHub ein nacktes `#N` nicht; in Release-Notes genügt `(#N)`.
  Nummern nur, wo das Issue den Punkt verlangt hat.
- Geschlossen wird **beim Release**: kurzer Kommentar mit Link aufs Release in der Sprache des
  Melders, nötige Schritte für bestehende Daten, dann *completed*.
- **Labels**: Art ohne Präfix (`bug`, `enhancement`, `documentation`, `chore`; GitHub und
  Dependabot vergeben sie selbst). `priority: high` = geht an Geld oder Daten (falsche Zahl in
  Abrechnung oder Steuer, Datenverlust), `medium` = falsch angezeigt ohne wandernde Zahl, `low` =
  kein Nutzer merkt es. `status: awaiting release` für Behobenes in `main`, `status: needs
  decision`. Keine Bereichs-Labels.
- **`ai-eval` und `full-check` sind Schalter**, keine Beschriftungen: Sie starten den
  KI-Prüflauf bzw. den vollen Prüfumfang an einem PR. Ihre Namen stehen in
  [ai-eval.yml](../../.github/workflows/ai-eval.yml) und [release.yml](../../.github/workflows/release.yml);
  umbenennen ohne den Workflow mitzuziehen schaltet den Auslöser lautlos ab.
- Release-Notes aus dem Changelog-Abschnitt, harte Zeilenumbrüche der Listenpunkte zusammenziehen
  (GitHub zeigt jeden Umbruch), die automatische Nennung neuer Beitragender übernehmen.
