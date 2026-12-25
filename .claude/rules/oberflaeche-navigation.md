---
paths:
  - "client/src/App.tsx"
  - "client/src/nav.ts"
  - "client/src/tabs.ts"
  - "client/src/viewJump.tsx"
  - "client/src/*Tabs.ts"
  - "client/src/focus.ts"
  - "client/src/jumpTargets.ts"
  - "client/src/backTrail.ts"
  - "client/src/reports.ts"
  - "client/src/reportViews.tsx"
  - "client/src/access*.ts"
  - "client/src/sessionWatch.ts"
  - "client/src/evaluationQueue.ts"
  - "client/src/intakeClassify.ts"
  - "client/src/receiptForm.ts"
  - "client/src/workInvoice.ts"
  - "client/src/bankView.ts"
  - "client/src/pages/*Reiter.tsx"
  - "client/src/pages/Berichte.tsx"
  - "client/src/pages/BelegeEingang.tsx"
  - "client/src/components/Tabs.tsx"
  - "client/src/components/TabActions.tsx"
  - "client/src/components/MobileNav.tsx"
  - "client/src/components/LoginDialog.tsx"
---
# Oberfläche: Navigation, Reiter, Sprünge, Anmeldung

Hintergrund: `docs/entwicklung/oberflaeche-navigation.md`, Sprungziele auch in `oberflaeche-hinweise.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Seiten, Reiter, Sprünge
- **Seitenwechsel nur über `navigate`** (App.tsx): Nur dort wird bei offenem Formular gefragt.
- **`nav.ts` importiert zur Laufzeit nichts aus dem Client**, weil `scripts/browser-check.mjs` es mit Node lädt.
- **Seite oder Reiter umbenannt oder verlegt**: alte Kennung in `RENAMED` (nav.ts), gemerkte Wahl über `migrate` von `useStoredTab`. Reiter, in die gesprungen wird, stehen in `PAGE_VIEWS`.
- **`TabPanel` bleibt nach dem ersten Öffnen eingehängt** und wird nur verborgen, sonst gehen Entwürfe beim Reiterwechsel verloren. Seiten in einem Reiter (`embedded`) zeichnen keinen Seitenkopf, ihre Knöpfe gehen über `TabActions`.
- **Ein Sprung wählt erst den Reiter, dann das Ziel**: `focus` bekommt nur der Reiter, in dem das Ziel liegt. Liegt das Ziel in einem anderen Objekt oder Zeitraum, vorher `useSwitchTo`, sonst öffnet sich der falsche Bestand.
- **Bericht oder Arbeitsansicht**: Unter „Berichte“ steht nur, was gelesen, gedruckt oder exportiert wird. Ein Bericht rechnet nichts selbst; ein Jahr mit Fehler oder eine Lücke ist ein Strich (in der CSV leer), nie 0. Eingeengt wird mit `sel.applied`, nie `sel.filter`, sonst wirkt eine graue Marke.
- **Neuer Bericht an vier Stellen**: `REPORTS` (reports.ts), `REPORT_VIEWS` (reportViews.tsx), `REPORT_SOURCES` (reportSources.ts), `PAGE_VIEWS.berichte` (nav.ts).
- **Objekt und Zeitraum im Menüblatt wechseln, ohne es zu schließen**: Ein Auswahlfeld sendet bei jeder Pfeiltaste `change`.
- **Wer den Bestand der App ändert** (Wohnungen, Mietverhältnisse, Einstellungen, Heizanlagen), ruft danach deren `reload` auf; Seiten bekommen es als Rückruf (`onReverted`, `onStockChanged`). Sonst zeigen andere Seiten Altes. Eine Karte der Einstellungen, die ihren Stand selbst lädt, braucht `useReloadAfterRevert` (revertReload.ts): Sie bleibt neben dem Reiter „Verlauf“ geladen.

## Eingang und Warteschlange
- **Ein Beleg wird gespeichert, bevor er ausgewertet wird** (`/api/upload`, dann `existingFile`); das gilt auch ohne Schlange (`storeReceipt` in aiUpload.ts). So kostet ein Abbruch nur die Auswertung, nie den Beleg.
- **Ein Eintrag behält Objekt, Jahr und Zeitraum des Ablegens**, auch wenn mitten im Stapel gewechselt wird. Die Schlange liegt in App.tsx außerhalb des Fragment-Schlüssels und überlebt jeden Wechsel.
- **Wo ein Beleg liegt, sagt die Oberfläche nach dem geladenen Bestand** (`storedNote`), nicht aus der Erinnerung der Schlange.
- **Ein Fehler der KI selbst hält den Rest der Gruppe an** (`stopsBatch`, `stopGroup`); ein gescheiterter Upload betrifft nur seinen Eintrag.
- **Ein am Namen oder Pfad erkanntes Dokument geht nie an eine KI**, nur nach `/api/upload` (`classifyIntake`). Unklare PDFs und Bilder gehen zur Auswertung.
- **Auswahl gilt nur für Gezeigtes**: Was ein Filter ausblendet, fällt aus der Auswahl (`keepPresent`), sonst löscht oder ändert eine Sammelaktion Unsichtbares.
- **Ein vorgeschlagenes Rechnungsdatum bestimmt nie das Jahr der Zahlung**, nur ein bestätigtes oder gespeichertes. Aus dem Text des Belegs wird nie ein Betrag vorgeschlagen.
- **Kostenposition aus einer Arbeit** (`invoiceTargetDay`): Die Rechnung gehört zum Tag der Arbeit, eine Erstattung zu heute, denn sie zählt im Jahr des Eingangs.
- **Kontoauszug: nichts in den Browserspeicher**, die Vorschau nennt private Umsätze.

## Anmeldung
- **Kein rohes `fetch`, immer `appFetch` oder `api()`**: Nur sie melden 401 an den Anmeldedialog und übersetzen Netzfehler (`OfflineError`).
- **Die Provider der Schale hängen erst nach `AccessGate` ein**, sonst bekommt jede ihrer Fragen ein 401.
- **Abgemeldet verdeckt der Dialog die Seite** (`login-cover`, `inert`, im Druck `access-covered`): kein „Schließen“, kein Esc. Die Seite bleibt darunter eingehängt, damit Eingaben erhalten bleiben.
- **Eingaben in der Vorwarnung zählen nicht als Arbeit** (`data-session-warning`); sie erscheint einmal je Ende.
- **Zwischen Tabs gehen nur `signedIn`/`signedOut`**, nie eine Kennung; wer es hört, fragt den Server.
- **Kopieren über `copyText`**: `navigator.clipboard` fehlt bei http im Heimnetz.
