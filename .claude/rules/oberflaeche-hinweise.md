---
paths:
  - "client/src/notice*.ts"
  - "client/src/pageNotices.ts"
  - "client/src/cockpit*.ts"
  - "client/src/closedStand.ts"
  - "client/src/despiteErrors.ts"
  - "client/src/undistributed.ts"
  - "client/src/*Overview.ts"
  - "client/src/upcomingView.ts"
  - "client/src/overviewExtras.ts"
  - "client/src/occupancy.ts"
  - "client/src/meterCheck.ts"
  - "client/src/emptyStock.ts"
  - "client/src/useLoad.ts"
  - "client/src/backupView.ts"
  - "client/src/help*.ts"
  - "client/src/pages/Cockpit*.tsx"
  - "client/src/pages/Hilfe.tsx"
  - "client/src/components/Notice.tsx"
  - "client/src/components/LoadGate.tsx"
  - "client/src/components/Term.tsx"
  - "shared/notice*.ts"
  - "shared/glossary.ts"
  - "shared/guides.ts"
---
# Oberfläche: Hinweise, Leerzustände, Cockpit, Lexikon, Anleitungen

Hintergrund: `docs/entwicklung/oberflaeche-hinweise.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Hinweise
- **Eingeklappt wird nur die Begründung aus Fundstellen** (`reason`). Befund, Aufforderung, Betrag, Frist, Kürzung und Folge bleiben offen; ein `error` steht ganz offen.
- **Ohne `finding` gilt der alte Weg** (shared/noticeText.ts): Abrechnungen, die vor der Gliederung abgeschlossen wurden, brauchen ihn weiter.
- **Ändert calc.ts Hinweistexte, `client/src/testing/noticeSamples.json` neu erzeugen**, sonst prüfen die Tests alte Texte.
- **Zusammengefasste Hinweise mehrerer Mieter verlieren keinen Betrag** (`groupNotices`): Was sich unterscheidet, steht wörtlich beim Mieter; im Zweifel bleibt der Hinweis einzeln.
- **Steuersperre** (`CLOSE_BLOCKS`, shared/notices.ts): kein „Trotzdem abschließen“ anbieten, der Server lehnt auch mit Bestätigung ab.
- **Nicht verteilte Kosten** (`Settlement.undistributed`): Solange die Abrechnung offen ist, stehen beim betroffenen Mieter nirgends Ergebnis oder Anpassung (Anschreiben, Aufstellung, Tabelle, Cockpit, Vergleich). Abgeschlossen druckt sie wie zugestellt. Welche Position fehlt, sagt nur die Berechnung.
- **Ergebnis in Worten über `resultText`**, nie den blanken Saldo: `balanceCents` ist bei einem Guthaben positiv.

## Cockpit und Übersichten
- **Eine Rechnung für beide Ansichten**: Die Checkliste rechnet nur `cockpitChecklist` (rein, „heute“ kommt herein), für das Objekt wie für „Alle Objekte“. Die Übersicht lädt dieselben Routen je Objekt.
- **Keine zweite Regel** in Übersichten: Kautionen aus `depositState`/`depositSettlement`, Rückstand aus `ledgerArrears` (shared/rentArrears.ts), Belegung aus shared/occupancy.ts (auch Grundlage von server/src/vacancy.ts), Zähler aus `reportedMeters`.
- **„Vermieter und Bankverbindung“ bleibt immer `hint`** und zählt nie zum Fortschritt: Ob Briefpapier den Absender trägt, weiß das Cockpit nicht.
- **Nach dem Abschluss** ist `hint`, was nur Wiederöffnen ändert; was noch zu tun ist, kommt aus `afterCloseChecks`.
- **Eine neue Seite mit Zahlen eines Zeitraums bekommt `ClosedStandNote`**, sonst hält man heutige Zahlen für die abgeschlossene Abrechnung.
- **Mieterhöhung**: Kein Text unterstellt, Schweigen sei Zustimmung, und keiner rät zur Klage.
- **Backup heißt „heruntergeladen“, nie „gesichert“.** Der Link hat kein `download`: Chromium speicherte damit eine Ablehnung des Servers als „backup.json“.

## Laden und Leerzustände
- **Vor dem Laden nie ein Leerzustand, nach einem Fehler nie ein leerer Bereich**: `useLoad` mit `<LoadGate>`. Ein Leerzustand nennt keine andere Seite ohne Knopf dorthin.
- **Der Abruf reicht sein `AbortSignal` weiter** und setzt Zustand nur, wenn `signal.aborted` nicht gilt; sonst stehen Zahlen des alten Jahres unter dem neuen.
- **Was neben dem Gate steht und speichert, fragt `isFresh`** oder vergleicht die geladenen Daten mit der Auswahl (Mietkonto: `ledger.year === year`). Auf nicht geladenem Bestand wird nicht gespeichert (`stockReady` in Stammdaten.tsx).

## Lexikon und Anleitungen
- **Neue Regeln eines Begriffs gehören nach `more`**, nicht nach `short`. Was der Nutzer am Feld wissen muss (Kürzungsrecht mit Zahl, Bedingung, was ein Backup nicht enthält), gehört in `short` oder `points`.
- **Rechtsaussagen nur, wo sie im Gesetz stehen**, Rechtszahlen aus dem Register, Beispiele nachgerechnet; eigene Auslegungen heißen so.
- **Text, den JSX zerlegt** (`<Term>` im Satz, `{year}` im Knopf), nicht in Anleitungen zitieren: guides.test.ts sucht im Quelltext. Beschrieben wird nur, was Mietfuchs auf diesem Stand kann.
- **Wortgleiche Texte in Hinweis, Karte, Lexikon und Anleitung stehen einmal in `shared/`** (etwa shared/includesWater.ts).
- **`Term` bleibt ein `span` mit `role="button"`**: Ein `<button>` im `<label>` nähme dem Feld die Beschriftung.
- **Eine neue Anleitung bekommt eine Regel in helpSuggestions.ts** nur, wenn der Bestand ihre Lage eindeutig zeigt.
