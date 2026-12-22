---
paths:
  - "scripts/**"
  - ".github/workflows/**"
  - "packaging/**"
  - "Dockerfile"
  - "server/src/db/releaseSteps.ts"
---
# Betrieb, Pakete, Prüfungen und Release

Hintergrund: `docs/entwicklung/betrieb-release.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Release
- **Jede Nebenversion bekommt einen Eintrag in `RELEASE_STEPS`** (Zahl der `server/drizzle/*.sql`); eine Patchversion nur mit neuem Schritt. Dazu je Nebenversion eine Fixture mit `scripts/altbestand-fixture.mjs --tag`. **Fixtures werden nie erneuert.**
- **Die Version kommt aus dem Tag** (set-version.mjs). Ein Tag mit Bindestrich ist eine Vorabversion und bekommt nie `latest`.
- **Die Namen der x64-Programmdateien bleiben fest**: Der Update-Hinweis älterer Versionen sucht sie.
- **Releases sind unveränderlich**: alles an den Entwurf, dann Nachweis, zuletzt veröffentlichen. Jede neue Release-Datei gehört ins Muster fürs Anhängen und in das für `SHA256SUMS.txt` (workflow-store.test.ts); `latest.yml` wird zuletzt angehängt.
- Vor jedem Release von Hand: `umstieg-praxislauf.mjs`; Bildschirmfotos neu erzeugen und ansehen (`npm run screenshots`).
- Der Bestand der Bildschirmfotos ist erfunden; echte Namen, Adressen oder Belege gehören nie hinein.

## Pakete
- **Keine nativen Module im Server** (Bun `--compile`, Bündel des Fensters).
- **Das Docker-Image muss `shared/` mitnehmen**, sonst startet es nicht.
- **Node anheben** heißt: `engines` (samt Lockfile), README-Badge, Dockerfile, ci.yml, release.yml.
- **Ein Systemort** (`/usr`, `/opt`, `Program Files`) legt Daten immer in den Benutzerordner (`systemLocation`). `mietfuchs.desktop` bleibt `Terminal=false`.
- **Der Port wird gebunden, bevor die Datenbank öffnet**: Ein zweiter Start darf nie unter der laufenden Instanz migrieren (second-start.mjs).
- macOS-Programmdateien werden auf einem Mac neu signiert (Buns Signatur beim Cross-Kompilieren ist unzuverlässig).

## Microsoft Store
- **`msixVersion`** (Hauptversion plus 1, vierter Teil 0) ist für immer festgelegt; der Store nimmt nur höhere.
- **Daten in `%USERPROFILE%\Mietfuchs`, nie unter AppData**: Windows lenkt das um und löscht es beim Deinstallieren. Die Store-App liest die Ortsdatei nur.
- `STORE_PACKAGE_NAME` (server/src/paths.ts) passt zur Identität im Manifest.
- Texte des Store-Eintrags nur in `packaging/msix/store-eintrag.md` ändern; im Partner Center nie einen Entwurf beginnen (blockiert die API).

## Prüfläufe und CI
- **Prüfumfang**: Die Bedingung bleibt als Ausnahme formuliert (vollständig außer am PR ohne Label), damit neue Auslöser zu breit laufen. Eine leere Matrix gäbe weder Job noch Fehler, deshalb der Abbruch in „Prüfumfang festlegen“. Neue Ordner, die ins Paket gehen, in die Pfadliste von release.yml.
- „Ans Release anhängen“ wartet auf alle Prüfungen.
- **Alte Fassungen**: `VERSIONS` in fenster-umzug-praxislauf.mjs und die Cache-Schlüssel in alte-fassungen.yml und release.yml zusammen ändern.
- Von Hand vor dem Merge an Kopplung, Proxy oder `deploy/compose.caddy.yml`: kopplung-proxy-praxislauf.mjs (braucht Docker).
- Browserlauf: neue Zustände nach browser-check-stock.mjs, nicht nach demo-stock.mjs; axe-Ausnahmen werden nur weniger.
- Druck: Nichts darf breiter als die Seite werden (print-width-check.mjs), sonst skaliert der Browser das ganze Dokument. Erst messen, dann `page.pdf()`.
