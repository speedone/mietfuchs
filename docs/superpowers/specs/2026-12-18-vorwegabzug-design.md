# Vorwegabzug für Gewerbeeinheiten je Kostenposition (#1015)

Stand 18.12.2026. Baut auf der Art der Einheit (#316, #697, `UnitKind`, `kindAt`, `daysOfKind`) und dem Bezugszähler mit
verteiltem Rest (#98) auf. Mietfuchs berät nicht: Es rechnet, was der Vermieter festlegt, und sagt mit Begründung, wo
etwas fehlt.

## 1. Rechtslage

Rangfolge der Quellen: Gesetz, BGH, Literatur und Praxis. Gelesen am 18.12.2026.

### Gesetz

- **§ 556a Abs. 1 BGB** (gesetze-im-internet.de): Ohne Vereinbarung sind Betriebskosten nach dem Anteil der Wohnfläche
  umzulegen; Kosten, die von einem erfassten Verbrauch oder einer erfassten Verursachung abhängen, nach einem Maßstab, der
  dem Rechnung trägt. Einen Vorwegabzug für Gewerbe nennt die Vorschrift nicht.
- **§ 20 Abs. 2 Satz 2 NMV 1970** (preisgebundener Wohnraum): „Betriebskosten, die nicht für Wohnraum entstanden sind,
  sind vorweg abzuziehen; kann hierbei nicht festgestellt werden, ob die Betriebskosten auf Wohnraum oder auf
  Geschäftsraum entfallen, sind sie für den Wohnteil und den anderen Teil des Gebäudes oder der Wirtschaftseinheit im
  Verhältnis des umbauten Raumes oder der Wohn- und Nutzflächen aufzuteilen.“ Dort ist der Vorwegabzug **geboten**.

### BGH

- **VIII ZR 78/05, Urteil vom 08.03.2006**, Leitsatz a: Bei preisfreiem Wohnraum ist, soweit nichts anderes vereinbart
  ist, ein Vorwegabzug für alle oder einzelne Kostenarten **jedenfalls dann nicht geboten**, wenn die Kosten auf die
  gewerbliche Nutzung keine ins Gewicht fallende Mehrbelastung der Wohnraummieter verursachen. Rn. 16 bis 19: § 20 Abs. 2
  NMV gilt nicht entsprechend. Rn. 22 f.: Ein generalisierender Maßstab ist zulässig, gewisse Ungenauigkeiten sind
  hinzunehmen; eine Pflicht aus §§ 315, 316 BGB bestand dort nicht.
- **VIII ZR 251/05, Urteil vom 25.10.2006**, Leitsatz: Darlegungs- und Beweislast für die erhebliche Mehrbelastung trägt
  der **Mieter**. Dass den Vermieter eine sekundäre Darlegungslast treffen kann, habe ich nur aus Sekundärquellen gelesen;
  **nicht belegt**, deshalb nicht in Oberfläche oder Lexikon.
- **VIII ZR 69/09, Urteil vom 25.11.2009**: Vorwegabzug des Gewerbes über einen Zwischenzähler (Differenz zum
  Hauptzähler), Rest nach Wohnfläche ist unbedenklich. In Mietfuchs ist das der Bezugszähler mit verteiltem Rest (#98).
- **VIII ZR 45/10, Beschluss vom 11.08.2010**: Ein unterlassener Vorwegabzug ist ein **inhaltlicher**, kein formeller Fehler.
- **VIII ZR 93/15, Urteil vom 20.01.2016**: Als Gesamtkosten genügt der umgelegte Gesamtbetrag, auch wenn er vorab
  bereinigt ist; Rn. 21: „Entsprechendes gilt für einen Vorwegabzug für die gewerbliche Nutzung einzelner Einheiten.“
  (Aufgabe von VIII ZR 1/06 und VIII ZR 22/13.) Der Rechenweg muss den Vorwegabzug also nicht zeigen; Mietfuchs zeigt ihn
  trotzdem, damit die Abrechnung nachvollziehbar bleibt.
- **VIII ZR 79/16, Urteil vom 10.05.2017**: Für die Grundsteuer ist kein Vorwegabzug nötig.
- **VIII ZR 205/09**, im Auftrag genannt: In den zugänglichen Quellen nicht auffindbar (nur VIII ZR 205/08 in einer
  Liste); **nicht zitiert**.

**Nicht zitiert in Oberfläche, Lexikon und Doku**: VIII ZR 78/05 und VIII ZR 251/05 habe ich nur über eine Abschrift
(lexetius.com) gelesen, nicht beim BGH; der Wächter in client/src/helpView.test.ts (Spezifikation Umsatzsteuer 17.3)
verbietet sie als Quelle. Das Lexikon sagt deshalb nur, dass das Gesetz bei preisfreiem Wohnraum keinen Vorwegabzug
verlangt und Mietfuchs nicht entscheidet, ob er geboten ist.

### Strittig oder offen

- Ab welcher Mehrbelastung sie „ins Gewicht fällt“, sagt der BGH nicht. Kommentare nennen etwa 10 % (Literatur, kein
  Gesetz und keine Entscheidung des BGH); Mietfuchs nennt keine Zahl.
- Eine vertragliche Vereinbarung geht vor („soweit nichts anderes vereinbart“, VIII ZR 78/05).
- Bei Gewerbemiete gelten § 556 BGB und die BetrKV nicht; maßgeblich ist der Vertrag (XII ZR 120/18, siehe Lexikon
  `commercialAllocation`).

### Folgen für Mietfuchs

- **Keine Pflicht und keine Warnung, wenn er fehlt.** Ob er geboten ist, hängt an der Mehrbelastung, die Mietfuchs nicht
  kennt; die Beweislast liegt beim Mieter. Das Lexikon erklärt die Lage, die Position bietet ihn an.
- **Getrennte Erfassung, Schätzung, Zwischenzähler**: Ein fester Betrag (getrennte Rechnung, Schätzung nach einem
  Maßstab) oder ein Prozentsatz (Schätzung) sind die zwei neuen Formen; gemessen wird mit dem Bezugszähler (#98), nicht
  mit einer dritten Form.

## 2. Modell

`CostItem.commercialShare?: { mode: 'amount'; amountCents } | { mode: 'percent'; basisPoints }` (shared/types.ts),
Tabelle `cost_item_commercial_share` (Schritt 0147), Regeln in shared/commercialShare.ts:

- nur bei den Schlüsseln Fläche, Einheiten, Personen, Geräte, nicht bei Heizkosten (HeizkostenV), nicht Umlagefähigem,
  Rücklage, „nur Gewerbe laut Vertrag“ und Betriebsstrom (`allowsCommercialShare`);
- Prozent 0,01 bis 100 %; Betrag nicht 0, mit dem Vorzeichen der Position, nicht über ihrem Betrag
  (`commercialShareProblem`, dieselbe Prüfung im Formular und als 400 des Servers);
- welche Einheiten Gewerbe sind, wird nicht gespeichert, sondern aus der Art der Einheit abgeleitet: jede Einheit der
  Verteilbasis (Teilnehmer, sonst alle), die an wenigstens einem Tag des Zeitraums Gewerbe ist.

Voreinstellung ist kein Vorwegabzug: Ohne Zeile rechnet alles wie vorher, die Goldens bleiben centgenau.

## 3. Rechnung

In `computeSettlement` vor den Schlüsseln Fläche, Einheiten, Personen und Geräte (`commercialPlan`):

1. Vorwegabzug in Cent: Prozent `roundHalfAway(Betrag × bp / 10.000)`, fester Betrag wie eingetragen, bei einem Teil einer
   aufgeteilten Rechnung (#455) mit dem Tagesanteil (`whole` in SPLIT_FIELDS).
2. Gewerbegruppe: Verteilbasis nur aus den Gewerbeeinheiten (`basisOf` mit diesen Teilnehmern), Schlüssel Einheiten, wenn
   die Position nach Einheiten verteilt, sonst Fläche (ohne Fläche Einheiten).
3. Rest an die übrigen Einheiten mit dem Schlüssel der Position.
4. Beide Gruppen liefern Rohwerte; verteilt wird **einmal** mit `distributeCents` über den ganzen Betrag. Leerstand,
   Eigennutzung, Mieterwechsel, nicht vereinbart, Hauswart und Lohnanteil laufen wie bei jeder Position.

Fehler (Stufe `error`, Position geht an den Vermieter): `commercial-share.no-unit` (keine Gewerbeeinheit beteiligt),
`commercial-share.no-rest` (Rest ungleich 0, aber keine übrige Einheit). Hinweis `commercial-share.kind-changed`: Eine
Einheit ist nicht den ganzen Zeitraum Gewerbe, zählt aber ganz zur Gewerbegruppe (eine Einheit liegt in genau einer
Gruppe).

Zeile: `totalCents` bleibt der ganze Rechnungsbetrag (VIII ZR 93/15), dazu `commercialShare: { side, deductedCents }`;
die Gewerbezeile heißt „Vorwegabzug Gewerbe (Fläche)“. Rechenweg: „Vorwegabzug Gewerbe“, „Verteilt unter den
Gewerbeeinheiten“ bzw. „Verbleibt für die übrigen Einheiten“, dann Verteilbasis und „Rechnung“ mit dem Betrag der Gruppe.
Zusammenfassen gleicher Kostenarten (#946) übergeht solche Zeilen.

Steuer: Zeilen des Vermieters wie bisher je Position; der Eigenanteil stammt aus der Verteilung. Umsatzsteuer der Position
verteilt sich wie der Betrag (`distributeWithinShares`).

## 4. Übernahme und Aufteilen

„Aus dem Vorjahr übernehmen“ nimmt einen Prozentsatz mit, einen festen Betrag nicht (ein Betrag wird nie übernommen).
Wechselt der Schlüssel oder die Kostenart auf etwas, das keinen Vorwegabzug kennt, fällt er beim Speichern weg, es sei
denn, der Rumpf nennt ihn ausdrücklich (dann 400 mit Satz).

## 5. Bekannte Grenzen

- Die Überschneidung zweier Mietverhältnisse (Hinweis) wird bei einem Vorwegabzug mit dem Rest gemessen.
- Ein Umbau im Zeitraum wird nicht nach Tagen geteilt; der Hinweis rät, die Rechnung nach Zeiträumen aufzuteilen.
