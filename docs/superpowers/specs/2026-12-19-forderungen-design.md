# Sonstige Forderungen gegen den Mieter (#1035, #900)

Stand 19.12.2026. Zwei Issues, ein Mechanismus: die Erstattung einer Kleinreparatur (#1035) und Forderungen aus Schäden,
Schlüsselverlust und Sonstigem (#900) sind Forderungen gegen den Mieter außerhalb von Miete und Abrechnung. #1036
(Raten über einen sonstigen Betrag) baut später darauf auf und ist hier nicht enthalten.

Mietfuchs berät nicht. Es führt, was der Vermieter fordert, rechnet offen und bezahlt und sagt, was es steuerlich zählt.

## 1. Recht

| Aussage | Quelle | Stand |
|---|---|---|
| Instandhaltung ist Sache des Vermieters; eine Kleinreparaturklausel weicht davon ab | § 535 Abs. 1 Satz 2 BGB | gelesen (#982) |
| Instandhaltungskosten sind keine Betriebskosten; die Erstattung gehört nicht in die Abrechnung | § 1 Abs. 2 Nr. 2 BetrKV | gelesen (#982) |
| Grenzen der Klausel (häufiger Zugriff, Grenze je Reparatur und im Jahr, keine Beteiligung an teureren Reparaturen) | BGH VIII ZR 91/88 | gelesen (#982), Rechnung unverändert |
| Schadensersatz wegen Pflichtverletzung (Beschädigung der Mietsache über den vertragsgemäßen Gebrauch hinaus) | §§ 280 Abs. 1, 538, 241 Abs. 2 BGB | Gesetz; Mietfuchs prüft den Anspruch nicht |
| Ersatzansprüche des Vermieters wegen Veränderung oder Verschlechterung verjähren in sechs Monaten ab Rückerhalt | § 548 Abs. 1 BGB | Gesetz; nur im Lexikon genannt, keine Frist in Mietfuchs (Abschnitt 6) |
| Tilgung: bestimmt der Schuldner, gilt seine Bestimmung | § 366 Abs. 1 BGB | gelesen (#988) |
| „Die Einbehaltung einer Mieterkaution führt zu einer Einnahme im Rahmen der Einkünfte aus Vermietung und Verpachtung“; Reparaturen daraus sind Werbungskosten | BFH, Urteil vom 11.07.2000, IX R 48/96, Leitsätze, Rn. 15, <https://lexetius.com/2000,1746> | gelesen 19.12.2026 |
| Ersatz für schuldhafte Beschädigung der Mietsache ist nicht steuerbarer Schadensersatz; steuerpflichtig ist er, soweit er als Werbungskosten abgezogenen Erhaltungsaufwand ersetzt oder die Beschädigung zu einer AfaA geführt hat; Entschädigung für unterlassene Unterhaltspflicht ist Einnahme | Mieteinnahmen-ABC „Schadensersatzleistungen“, <https://www.haufe.de/id/beitrag/mieteinnahmen-abc-schadensersatzleistungen-HI7024778.html> | frei lesbarer Teil gelesen 19.12.2026 (Kommentar, Fundstellen hinter der Bezahlschranke) |
| Erstattung als Einnahme im Jahr des Zuflusses | § 8 Abs. 1, § 11 Abs. 1 EStG | gelesen (#982) |

### Was daraus folgt

1. **Keine Betriebskosten.** Eine Forderung steht nie in der Abrechnung und tilgt nie Miete oder Vorauszahlung.
2. **Steuer (Entscheidung).** Mietfuchs zählt eine Zahlung auf eine Forderung als Einnahme im Jahr ihres Datums, wenn die
   Forderung Kosten ersetzt, die der Vermieter als Werbungskosten absetzt (Reparatur, neues Schloss). Das ist der
   Regelfall und die Vorgabe (`taxable`). Ersetzt sie einen Wertverlust, den der Vermieter nicht beseitigen lässt (reiner
   Schadensersatz, ohne AfaA), nimmt der Vermieter das Häkchen heraus; die Steuer nennt den Betrag dann nur in einem
   Hinweis. Das Häkchen gilt nur für Zahlungen des Mieters: Eine Verrechnung mit der Kaution zählt immer (BFH IX R 48/96,
   Leitsatz 2 ohne Bedingung, Rn. 15; Integrationsdurchsicht S1). Die
   Kleinreparatur ist immer Einnahme (wie seit #982). Mietfuchs prüft nicht, ob die Reparatur tatsächlich abgesetzt ist;
   das Lexikon sagt die Regel. Eine Zahlung auf eine Forderung, die es nicht mehr gibt, zählt als Einnahme (Geld vom
   Mieter ist im Zweifel Einnahme; der Satz an der Zahlung bittet, sie zuzuordnen).
3. **Verrechnung mit der Kaution.** Ohne gewählte Forderung bleibt sie in der Steuer, wie sie ist (Hinweis mit Betrag,
   nicht in der Summe, IX R 48/96 genannt). Mit gewählter Forderung legt sie eine gebundene Zahlung der Art „Forderung“
   an (wie die Verrechnung mit Miete eine Mietzahlung): Sie mindert den offenen Betrag und zählt in der Steuer wie eine
   Zahlung darauf (Durchsicht S5, IX R 48/96). Weil nur neue Buchungen eine Forderung tragen, verschiebt das keine bisher
   veröffentlichte Zahl.

## 2. Modell

### 2.1 Zahlung der Art „Forderung“

- `payments.kind` bekommt `tenantClaim` (nicht `claim`: so heißen im Code schon die offenen Posten der Abrechnung,
  Durchsicht S8), dazu `payments.designated_claim` (Text, kein Fremdschlüssel, wie
  `designated_settlement`): `kleinreparatur:<Kostenposition>` oder `forderung:<Forderung>`. CHECK: nur bei `tenantClaim`
  und nur in dieser Form; eine solche Zahlung trägt nie `designated_month` oder `designated_component` (CHECK
  `payments_claim_fields_valid`, Durchsicht S9). Der Server verlangt die Bestimmung beim Anlegen und beim Wechsel zur Art (400), und sie muss
  zum Mietverhältnis der Zahlung gehören. Eine Bestimmung, deren Ziel später verschwindet (Position gelöscht, Zuordnung
  entfernt), bleibt stehen (krumm, nicht kaputt) und steht in `stale`.
- **Der Bestand trennt die Zahlungen**: `Stock.payments` liest nur `rent` und `settlement`, `Stock.claimPayments` nur
  `tenantClaim` (zwei Leser in `STOCK_READERS`). Damit sehen Tilgung (rentAllocation.ts), Mietkonto, Abrechnung, offene Posten
  der Abrechnung, Kontoauszug-Monate und die bisherige Steuer eine Forderungszahlung **gar nicht**: keine Miete, keine
  Vorauszahlung, kein Beginn der Erfassung, keine Zeile 15 bis 21. Golden-Tests und Invarianten bleiben so grün, ohne
  dass jede Stelle mit `!isRentPayment` geprüft werden muss. `readPayments` (Repository, alle Arten) bleibt.
- `GET /api/payments` liefert beide (das Mietkonto listet die Zahlung mit „für …“).

### 2.2 Kleinreparatur (#1035)

- Die Forderung ist abgeleitet, nicht gespeichert: je Position mit `smallRepair` der gerechnete Anteil des Mieters
  (`tenantCents` aus `smallRepairYear`). Er kann sich nachträglich verschieben (#982, 2.8); der offene Betrag folgt.
- **`paidOn`/`paidCents` an der Zuordnung entfallen**, in drei Schritten (Durchsicht M1: eine Spalte und eine geänderte
  Bedingung nie in einem Schritt, und die Daten müssen gelesen sein, bevor die Spalten fallen): 0155 legt
  `payments.designated_claim` an; 0156 baut `payments` mit den neuen Bedingungen neu und legt danach (angehängte
  Datenanweisung) für jede bezahlte Zuordnung eine Zahlung der Art `tenantClaim` an (Kennung `kleinreparatur-<Position>`, Tag und Betrag wie gespeichert, Notiz „Erstattung
  Kleinreparatur“, Bestimmung `kleinreparatur:<Position>`); 0157 baut `cost_item_small_repair` ohne die beiden Spalten
  neu. Die Nummern hängen an #1028 (0154); wird dort umnummeriert, ziehen diese mit.
  Die Steuer liest danach die Zahlungen: dieselbe Zahl im selben Jahr (Test vor/nach dem Schritt).
- Ein Rumpf mit `paidOn` an der Zuordnung ist 400 mit dem Weg ins Mietkonto. Solange Zahlungen auf die Reparatur
  zeigen, sind Kostenart wechseln, Zuordnung entfernen, anderem Mieter zuordnen und Position löschen 409
  (`SmallRepairPaidError`, Durchsicht S1); der Tag der Reparatur bleibt änderbar. Die Löschfrage des Mietverhältnisses
  zählt bezahlt aus den Zahlungen. Übersicht und Position nennen bezahlt (Summe
  der Zahlungen, Tag der letzten) und offen wie bisher; der Verdacht auf Doppelzählung prüft jede Zahlung auf die
  Reparatur gegen Mietzahlungen gleichen Betrags (Regel unverändert).
- Wechsel des Abrechnungszeitraums: die Position behält ihre Kennung (geprüft: `move()` reicht `keepId` durch, Teilen
  lehnt `guardSmallRepair` ab), die Bestimmung bleibt gültig.
- Hinweis: Die Kleinreparatur-Entscheidung von #982 (Entwurf 2026-12-18, 4: „ins Soll kommt sie mit der Forderung im
  Mietkonto“) wird bewusst nicht umgesetzt: Die Forderung steht neben dem Soll, nicht darin, damit Rückstand,
  Zahlungserinnerung und Tilgung der Miete unverändert bleiben (Durchsicht S7).

### 2.3 Gespeicherte Forderung (#900)

Tabelle `tenant_claims` (Schritt 0158, im Bestand mit eigenem Leser in `STOCK_READERS`, damit der Steuer-Cache einer
Änderung von `taxable` folgt, Durchsicht M2): `id`, `tenancy_id` (CASCADE), `kind` (`damage` | `key` | `arrears` |
`other`), `date` (Tag der Forderung, beim Rückstand der Stand), `amount_cents` (> 0), `reason` (Pflicht), `damage_id`
(SET NULL, nur ein Schaden desselben Objekts), `taxable` (0/1, Vorgabe 1, bei `arrears` ohne Bedeutung), `note`.

- **Mietrückstand aus einem anderen Programm** (`arrears`, Nachtrag aus #897): nur, wenn das Objekt kein Mietkonto führt
  (keine positive Mietzahlung eines seiner Mietverhältnisse), sonst 409 mit Satz „Der Rückstand kommt aus dem
  Mietkonto“. Fängt das Mietkonto später an, bleibt die Forderung stehen, trägt `superseded` und zählt in keiner Summe.
  Auf sie wird nichts gezahlt (400): getilgt wird im anderen Programm, hier ändert der Vermieter Betrag und Stand.
  Eine Zahlung aus einer Verrechnung der Kaution beginnt kein Mietkonto (Durchsicht #900 M1, `depositPaymentIds` im
  Bestand); das Kautionsfenster sagt beim Verrechnen mit „Mietrückstand“, dass die Forderung nachzuziehen ist. Ein
  Mietrückstand trägt keinen Schaden, und eine Meldung ist kein Schaden (Durchsicht S2, S5).
- Betrag frei. Mit Schaden nennt das Fenster die Kosten seiner Arbeiten als Anhalt und dass ein Abzug „neu für alt“
  nicht gerechnet wird.
- Löschen mit Zahlungen oder Kautionsbuchungen darauf: 409 mit Satz.
- Schäden aus einem anderen Objekt: die Wächter beim Verschieben von Wohnung und Mietverhältnis und beim
  Wiederherstellen (`crossPropertyViolations`) kennen `damage_id` wie die Kleinreparatur (Durchsicht S4).
- **Kaution** (Schritt 0159): Eine Verrechnung mit Zweck „Schaden“ oder „Sonstiges“ nimmt wahlweise eine Forderung
  (`designatedClaim` im Rumpf). Dann legt sie wie bei Miete und Abrechnung eine gebundene Zahlung an, hier der Art
  `tenantClaim` mit dieser Bestimmung; geprüft auf demselben Weg wie jede Zahlung (gleiches Mietverhältnis). Keine neue
  Spalte: Die Bestimmung steht an der Zahlung, 0159 lockert nur `deposit_entries_payment_valid` auf „Zahlung nur bei
  `applied`“. Mindert den offenen Betrag der Forderung.

### 2.4 Stand (rein, `server/src/tenantClaims.ts`, die eine Stelle)

Je Forderung: Betrag, Zahlungen (Summe, Liste), aus der Kaution verrechnet, offen = Betrag − Zahlungen − Kaution
(darf unter 0 gehen: Überzahlung, die Seite sagt es). `stale`: Zahlungen und Kautionsbuchungen mit verschwundenem Ziel.
`GET /api/tenant-claims?property=` liefert `{ claims, stale }` für Mietkonto, Kontoauszug, Aufstellung zum Auszug.

## 3. Steuer

Jede Zahlung der Art `tenantClaim` eines Mietverhältnisses des Objekts landet im Jahr ihres Datums in genau einem Topf,
nach der Form der Bestimmung (Durchsicht M3):

- `kleinreparatur:*` immer in `received.smallRepairCents`, auch wenn die Position inzwischen fehlt. Unverändert in
  Zeile 32.
- `forderung:*` in `received.claimCents` (neu, nur wenn ungleich 0), wenn die Forderung steuerbar ist oder fehlt; in
  `claimsNotTaxedCents` (Hinweis mit Betrag), wenn sie als nicht steuerbar markiert ist. `claimCents` in Zeile 32,
  eigene Zeile ohne Nummer („Erstattungen und Schadensersatz von Mietern“), wie die Kleinreparatur.
- Eine negative Zahlung (Rückzahlung einer Überzahlung) mindert ihren Topf.
- Eine Verrechnung der Kaution mit einer steuerbaren Forderung (gebundene Zahlung der Art `tenantClaim`) zählt im Jahr der
  Buchung in `claimCents` (Durchsicht S5, BFH IX R 48/96); nur neue Buchungen tragen die Bestimmung, also verschiebt sich
  keine veröffentlichte Zahl. Eine Verrechnung ohne Bestimmung bleibt der bisherige Hinweis.
- Umsatzsteuer: Zahlungen auf Forderungen gehen nie in `receivedVat`/`vatNotYet`. Echter Schadensersatz ist kein
  Entgelt (Durchsicht S6); bei der Kleinreparatur eines optierten Mietverhältnisses bleibt der bisherige Hinweis aus #982,
  dass die Erstattung zum steuerpflichtigen Entgelt gehört.
- Nicht in den Vergleich mit der ortsüblichen Miete (wie #982, 2.14). Nicht im Soll.
- Invariante: Summe der Töpfe = Summe der Forderungszahlungen des Jahres im Objekt (invariant-steuer-zufluss.test.ts).

## 4. Kontoabgleich

- Ziel „Forderung“ (`newPayment` mit `kind: 'tenantClaim'`, `designatedClaim`); die Verknüpfung zeigt wie jede Zahlung auf
  `payment_id`, also keine neue Spalte an `bank_transaction_links`, Rücksprung und Lösen wie bei jeder Zahlung.
  `linkPlan` prüft die Bestimmung wie der Server beim Anlegen.
- Vorschlag (gelb, nie grün): Eingang, der genau dem offenen Betrag genau einer offenen Forderung des Mietverhältnisses
  entspricht, nicht dem Monats-Soll gleicht und keine erfasste Zahlung trifft. Grund „Betrag wie offene Forderung …“.
- Liegt eine erfasste Zahlung der Art `tenantClaim` gleichen Betrags in der Nähe (Regel 4), schlägt der Umsatz dieselbe
  Art und Bestimmung vor statt Miete (Durchsicht S3).
- Die Auswahl „Für Forderung“ im Kontoauszug liest `GET /api/bank/tenant-claims` (alle Objekte, wie die Mietverhältnisse).

## 5. Oberfläche

- Mietkonto: Karte „Sonstige Forderungen“ (Kleinreparaturen, Schäden, Schlüssel, Sonstiges) mit offen und bezahlt je
  Forderung, „Zahlung erfassen“ (Art „Forderung“, Betrag = offen), „+ Forderung anlegen“, Bearbeiten im Seitenfenster.
  Zahlungsfenster: Art „Forderung (Kleinreparatur, Schaden …)“ mit Pflichtauswahl „Für Forderung“. Wer keine Forderung
  hat, sieht die Karte nicht. Die Karte steht auch ohne geführtes Mietkonto (keine Mietzahlung) da; der Rückstand fehlt
  dann, was die Karte sagt (Durchsicht S7). Die Auswahl der Art in der Zeile der Tabelle bietet „Forderung“ nicht an
  (ohne Forderung nicht speicherbar), außer die Zahlung steht schon darauf.
- Kosten: das Feld „Bezahlt am“ an der Kleinreparatur entfällt; ein Satz sagt, wo die Zahlung erfasst wird, und nennt
  bezahlt/offen.
- Kaution führen: bei „Verrechnet mit Schaden/Sonstigem“ wahlweise „Für Forderung“.
- Aufstellung zum Auszug: offene Forderungen je Zeile (ohne `superseded`); übersteigen die Forderungen die Kaution,
  steht der Rest als Forderung gegen den Mieter da, nicht als 0 (Durchsicht S7).
- Aufbewahrung („Kann weg“): Zahlungen auf Forderungen verlängern die Frist wie jede Einnahme, offene Forderungen halten
  den Ordner wie ein offener Posten (Durchsicht S2).
- Kontoauszug: Ziel „Forderung“ mit Auswahl.
- Lexikon „Sonstige Forderung“, Anleitung Mietkonto, Kleinreparatur-Texte nachziehen.

## 6. Nicht in diesem Schritt

- Zahlungserinnerung und „Demnächst fällig“ für Forderungen; Frist des § 548 BGB. Nachgeholt mit #1071 (Regeln in
  server/src/CLAUDE.md, „Sonstige Forderungen“, Verjährung).
- Akte des Mieters (Unterlagen, nachgeholt mit #1083) und Schreiben an den Mieter (nachgeholt mit #1071).
- Raten über eine Forderung (#1036).

## 7. Belege

- Invariante (feste Startwerte): zufällige Bestände mit Forderungszahlungen; `rentLedger` und `taxReport` ohne
  `received.smallRepairCents`/`claimCents` sind gleich dem Bestand ohne diese Zahlungen; Summe Zeile 32 wächst genau um
  die steuerbaren Zahlungen des Jahres.
- Schritte 0155 bis 0157: Bestand mit bezahlter Kleinreparatur vor und nach den Schritten (db-forderung.test.ts).
- Golden-Tests unverändert.
