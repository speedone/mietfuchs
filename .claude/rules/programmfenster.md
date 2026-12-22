---
paths:
  - "desktop/**"
  - "scripts/package-desktop.mjs"
  - "scripts/desktop-check.mjs"
  - "scripts/updater-*.mjs"
  - "scripts/sign-update-manifest.mjs"
  - "scripts/bundle-vergleich.mjs"
  - "server/src/bundle.ts"
  - "server/src/clientPack.ts"
---
# Programmfenster (Electron)

Hintergrund: `docs/entwicklung/programmfenster.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Updates
- **`UPDATE_MANIFEST_PUBLIC_KEYS` nie leeren** oder ohne ein mit einem bisherigen Schlüssel signiertes Release ersetzen, sonst nehmen Installationen kein Update mehr an. Es gibt keine Windows-Signatur; diese Ed25519-Signatur ist der Schutz. Geladen wird erst nach bestandener Prüfung (`autoDownload` aus).
- Geprüft wird nur mit Zustimmung (`updateCheck === 'on'`); keine Installationskennung (`NO_INSTALLATION_ID`).
- `autoInstallOnAppQuit` bleibt aus: Erst muss der Server beendet sein, dann installieren.
- Kein Updater im Store, auf dem Mac und beim Entwickeln.

## Bau und Bündel
- **Der Server liegt als Bündel in der `app.asar`** (genau drei Dateien unter `mietfuchs/`), nie offen und nie `asarUnpack`: Virenscanner blockieren sonst `server.mjs`.
- Keine nativen Module; jede Abhängigkeit muss bündelbar sein. Von `import.meta` wird nur `url` umgeschrieben (`rewriteImportMeta`).
- **Kein Web-Installer** (`nsis-web`): ARM64 bekäme das x64-Paket.
- Wer Electron anhebt, prüft die Mindestversion von macOS und zieht README, docs/installation.md und Release-Notes nach.
- Die Fuses in desktop/package.json nicht lockern.

## Sicherheit
- Sandbox, `contextIsolation`, kein Node in der Seite. Jeder Brückenaufruf prüft den Absender (`linkTarget`); gekoppelt gilt die kleinere Brücke (bridgePolicy.js).
- Die Seite nennt beim PDF-Speichern **nur Dateinamen** (`nameProblem`), nie Pfade; nichts wird still überschrieben, nie durch einen Verweis geschrieben.
- **Testgriffe nur hinter beiden Schranken** (`CI` = `1`/`true` und `MIETFUCHS_TESTGRIFFE=1`, testGrips.js): auch neue `MIETFUCHS_*`-Variablen und jede Weitergabe an den Server über `serverEnv`. Sonst lädt eine untergeschobene Variable Updates von fremden Servern oder schaltet die Host-Prüfung ab.
- Fensterschlüssel und Geräteschlüssel gehen nur an den eigenen bzw. gekoppelten Ursprung.

## Betrieb
- **Jedes weitere `before-quit` während des Beendens wird aufgehalten** (`quitDecision`), sonst endet der Server mitten im Leerlaufen der Schreibschlange. Beenden erst über `/api/quit`; hart nach acht Sekunden, während des Starts erst nach zehn Minuten (Migration).
- **Daten nie im Installationsordner** (`chooseDataDir`); `NKA_DESKTOP` gilt nur im utilityProcess (`inWindow`).
- **Port 17517 und dieselbe Adresse bleiben**, auch beim Umschalten fürs Heimnetz: Sonst gehen die Entwürfe im Browser-Speicher verloren.
- Installer bei laufendem Mietfuchs: erst sanft (`taskkill` ohne `/F`, nur mit Filter auf den Fenstertitel, sonst stirbt der Server ohne Leerlaufen), dann hart.
- Electron-Ordner heißt `mietfuchs-fenster`, getrennt vom Datenordner.
