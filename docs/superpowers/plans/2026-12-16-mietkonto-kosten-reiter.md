# Mietkonto und Kosten in Reitern (#991, Schritt 4)

> Für Agenten: Umsetzung inline (superpowers:executing-plans), TDD je Aufgabe.

**Ziel:** Mietkonto mit den Reitern Zahlungen · Kontoauszug einlesen · Kautionen, Kosten mit Positionen · Vergleich zum
Vorjahr; die Seiten „Kontoauszug“ und „Kostenvergleich“ verlassen die Navigation, alte Ziele leiten weiter.

**Konzept:** docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md, Abschnitte 2 (Regeln 1 bis 6) und 3.

## Aufbau

- Je Seite eine Gastseite (`pages/MietkontoReiter.tsx`, `pages/KostenReiter.tsx`): Seitenkopf (Titel der Seite,
  Untertitel und Kontextzeile des Reiters), `Tabs`, Panels. Die bisherigen Seiten (Mietkonto, Kontoauszug, Kosten,
  Uebersicht) bleiben der Inhalt ihres Reiters und bekommen `embedded`: ohne eigenen Seitenkopf, ihre Knöpfe gehen über
  `TabActions` (components/TabActions.tsx, Portal in den Kopf der Gastseite, nur solange ihr Reiter offen ist). So
  bleiben ihre Tests, die die Seite einzeln rendern, wie sie sind.
- Kontextzeile: Zahlungen `calendar`, Kontoauszug `none`, Kautionen `property` (bei „Alle Objekte“ `none`), Positionen
  und Vergleich `period`.
- Kautionen: Inhalt des bisherigen Fensters als Panel (`DepositOverview`), Feld „Objekte“ ab zwei nicht archivierten
  Objekten; Fenster, Knöpfe und Zeile in den Stammdaten entfallen.
- nav.ts: `kontoauszug` und `uebersicht` raus aus `Tab` und `NAV`; `PAGE_VIEWS` mit `mietkonto` (zahlungen,
  kontoauszug, kautionen) und `kosten` (positionen, vergleich); `RENAMED` `kontoauszug` → `mietkonto:kontoauszug`,
  `uebersicht` → `kosten:vergleich`. Sprünge: `section`/`costsByUnit` öffnet den Vergleich (`kostenTabOf`), alles
  andere bleibt beim Reiter, der es kennt.
- Anleitungen: `kontoauszug` fällt aus `GUIDE_PAGES`, jeder Schritt auf Mietkonto und Kosten nennt `view`.
- Texte, Doku, Skripte (Bildschirmfotos, Browserlauf, Druck, Messung) nennen die Reiter.

## Aufgaben

1. nav.ts, Sprungziele, Aufrufer (Cockpit, Eingang, Wartung, Checkliste) mit Tests in nav.test.ts.
2. TabActions und Gastseite Mietkonto (Reiter, Kopf, Sprung) mit Test pages/MietkontoReiter.test.tsx.
3. Kautionen als Reiter, Stammdaten ohne Einstieg; Test components/DepositOverview.test.tsx.
4. Gastseite Kosten; Test pages/KostenReiter.test.tsx.
5. Anleitungen, Lexikon, docs, CHANGELOG, client/CLAUDE.md, Skripte.
