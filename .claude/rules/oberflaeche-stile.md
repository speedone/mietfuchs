---
paths:
  - "client/src/pages/**"
  - "client/src/components/**"
  - "client/src/*.css"
  - "client/src/uiRules.test.ts"
---
# Oberfläche: Stile, Knöpfe, Karten, Schreibweisen

Hintergrund: `docs/entwicklung/oberflaeche-bausteine.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen). Die Wächter S4 bis S49 in `client/src/uiRules.test.ts` melden Verstöße; ihre Ausnahmelisten werden nur kürzer.

## Stile
- **Weiteres CSS nur über tw.css in eine Schicht**, ungeschichtet gewönne es gegen alles. index.css (`legacy`) wächst nicht; eine eigene Datei hängt in `components` und gehört in die Dateilisten der Wächter. Kein Preflight.
- **Tailwind liest jedes Wort in `client/src`**, auch in Kommentaren: keine Markdown-Dateien dort; kollidierende Namen nimmt `@source not inline` heraus.
- **Farben nur als Token-Paar hell/dunkel** in `:root` (index.css), dunkel in `@media not print`. Indigo nur für Primärknopf, Links, Fortschritt, Fokus und aktive Auswahl.
- **Ein Betragsfeld braucht `inputMode`**, sonst wird es so breit wie ein Textfeld (`widthOf`).
- **Grafiken nur über `Chart`**, immer mit Tabelle derselben Zahlen; eine Lücke ist `null`, nie 0.

## Knöpfe und Karten
- **Verben**: „Anlegen“ und „Speichern“ im Fenster, „+ … anlegen“ öffnet es, „+ weitere …“ fügt eine Zeile an. Der Fenstertitel sagt, was der Knopf sagt.
- **Knopf umbenannt**: Anleitungen, Lexikon und Meldungen des Servers mitziehen, die alte Beschriftung in `RETIRED` (server/test/ui-labels.test.ts).
- **Ein Ort je Aktion**: für die ganze Seite oben rechts im Seitenkopf, auch im leeren Zustand; für eine Karte höchstens ein Knopf in ihrem Kopf (`btn small secondary`). Seltenes in `ActionMenu`.
- **Löschen steht im Fenster „… bearbeiten“** (`remove` am `Drawer`), an der Zeile nur ohne eigenes Fenster.
- **Ein gesperrter Knopf nennt seinen Grund sichtbar daneben** (`aria-describedby`), nicht im `title`.
- **Eine Karte, ein Speichern** (`Card`, `<DraftActions layout="card">`); der Wächter sieht keine Unterkomponenten.
- **Aufklappen über `DisclosureButton` oder `<summary>`**; ein `<summary>` behält seinen Titel.
- **Folge, Betrag, Frist und Aufforderung stehen offen**, nur Erklärung hinter `InfoTip`.
- **Neuer oder geänderter Baustein** kommt auf die Musterseite (pages/Muster.tsx), sonst prüft ihn der Browserlauf nicht.
