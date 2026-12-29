# Schnittstelle für andere Programme (Vorschau)

Über die Schnittstelle liest ein anderes Programm, ein eigenes Skript oder eine KI Daten aus Mietfuchs. Mit einem
eigenen Recht legt es neue Zählerstände oder Belege an; Vorhandenes ändern oder löschen kann es nie. Ohne Zugang, den du selbst anlegst, ist sie zu.

**Vorschau** heißt: Adressen, Felder und Rechte können sich mit jeder Version ändern. Die
[Kompatibilitätszusage](../README.md#kompatibilität-ab-10) gilt für die Schnittstelle nicht.

## Zugang anlegen

In Mietfuchs unter *Einstellungen → Zugang & Geräte*, Karte *Zugänge für andere Programme*:

1. Name, Art (Programm oder KI), Rechte, Objekte und auf Wunsch ein Ablaufdatum wählen. Am Ablaufdatum selbst gilt der
   Zugang noch.
2. Den Schlüssel kopieren. Mietfuchs zeigt ihn nur dieses eine Mal und speichert davon nur einen Hash.
   Die Adresse steht danach über der Liste. Schlüssel verloren: Zugang widerrufen und einen neuen anlegen.
3. Brauchst du den Zugang nicht mehr: *Widerrufen …*. Er gilt dann sofort nicht mehr.

Anlegen geht nur auf der Seite von Mietfuchs selbst, ohne Anmeldung unter seiner IP-Adresse, `localhost` oder einem Namen im Heimnetz.
Einen anderen Namen, etwa die eigene Domain vor einem Proxy, trägst du in [`NKA_ALLOWED_HOSTS`](installation.md) ein.

Im Programm für Windows und macOS legst du einen Zugang nur am Rechner selbst an; widerrufen kannst du ihn auch von einem
anderen Gerät.

Lege für jedes Programm einen eigenen Zugang an, dann kannst du einzeln widerrufen und siehst, wann welcher zuletzt
benutzt wurde.

| Recht | Was das Programm damit darf |
| --- | --- |
| Daten lesen (anfangs an) | Objekte, Wohnungen, Mietverhältnisse, Abrechnungen, Kosten, Zähler und Ablesungen, Mietkonten mit Rückständen, Kautionen, Fristen, Berichte und Belege im Eingang, mit allen Beträgen. Dabei stehen die Namen deiner Mieter, Mieternummern, Anschriften deiner Objekte, Zählernummern, Rechnungssteller, Dateinamen von Belegen, deine eigenen Bezeichnungen und Beschreibungen, Hinweise und Rechenwege |
| Kontakt- und Bankdaten | dazu Telefon, E-Mail, abweichende Anschrift und IBAN deiner Mieter, deine IBAN und die Marktlokation der Zähler |
| Ablesungen schreiben | neue Zählerstände eintragen, siehe [Zählerstände und Belege schicken](#zählerstände-und-belege-schicken) |
| Belege ablegen | neue Belege in den Eingang legen |

Die letzten beiden sind anfangs aus und brauchen das Lesen nicht: Ein Zugang, der nur Zählerstände schickt, liest nichts von dir.
Rechtsregeln und Lexikon stehen jedem Zugang offen, denn darin steht keine deiner Angaben.
Kein Zugang ändert je dein Passwort, andere Zugänge oder die Einstellungen, und keiner spielt ein Backup ein.

Hast du eine Telefonnummer oder IBAN in einen freien Text geschrieben, etwa in die Beschreibung einer Rechnung, liest sie jeder
Zugang, der lesen darf: Freie Texte filtert Mietfuchs nicht. Nennt ein Eintrag mehrere Objekte, etwa ein Darlehen, steht seine
Bezeichnung nur bei einem Zugang für alle Objekte. Notizen und Dateien gibt die Schnittstelle nie heraus.

**Bei einer KI** geht alles, was der Zugang liest, auch die Namen deiner Mieter, an das Modell, das du in dem KI-Programm gewählt hast, bei einem Anbieter
im Internet also aus deinem Rechner hinaus. Verantwortlich dafür bist du als Vermieter; siehe
[Datenschutzerklärung](datenschutz.md#zugänge-für-andere-programme).

Ein KI-Programm auf deinem Rechner verbindest du ohne eigenes Skript: [KI-Programm verbinden](ki-programm.md). Ohne dieses
Paket muss es selbst Adressen mit einer eigenen Kopfzeile abrufen können und deinen Rechner erreichen. Ein Chat im Browser
eines Anbieters kann das in der Regel nicht. Welche Adressen es gibt, liest das Programm aus `/api/v1/openapi.json`.

## Abfragen

Der Schlüssel steht in jeder Anfrage in der Kopfzeile `Authorization`. Setz in den Beispielen deine Adresse aus der Karte ein
(im Programm für Windows und macOS meist `http://127.0.0.1:17517/api/v1`, mit Docker `http://<gerät>:3001/api/v1`) und den
ganzen Schlüssel statt `mietfuchs_…`. In der Windows PowerShell schreibst du `curl.exe`: `curl` ist dort
[ein anderer Befehl](https://learn.microsoft.com/de-de/powershell/module/microsoft.powershell.utility/invoke-webrequest?view=powershell-5.1).
Beispiele über mehrere Zeilen sind für Bash geschrieben (macOS, Linux). Die PowerShell kennt den `\` am Zeilenende nicht und
behandelt Anführungszeichen anders; schreib dort alles in eine Zeile oder nimm das Skript oder Programm, das du ohnehin benutzt.

```bash
curl -H "Authorization: Bearer mietfuchs_…" http://127.0.0.1:17517/api/v1/properties
```

```json
{ "properties": [{ "id": "a1b2c3", "name": "Lindenweg 12", "kind": "mfh", "archivedOn": null,
  "currentPeriod": { "key": "2026-01", "from": "2026-01-01", "to": "2026-12-31", "short": false, "label": "2026" },
  "previousPeriod": { "key": "2025-01", "from": "2025-01-01", "to": "2025-12-31", "short": false, "label": "2025" } }] }
```

Die Abrechnung dazu, `a1b2c3` ist die `id` und `2025-01` der `key` von `previousPeriod` aus der ersten Antwort:

```bash
curl -H "Authorization: Bearer mietfuchs_…" http://127.0.0.1:17517/api/v1/properties/a1b2c3/settlements/2025-01
```

Was es zu lesen gibt, alles mit `GET`. `{period}` ist der Monat, in dem der Zeitraum beginnt (`2025-01`), `{year}` ein Kalenderjahr
(`2025`):

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/openapi.json` | Beschreibung aller Adressen und Felder (OpenAPI 3.1), auch sie nur mit Schlüssel |
| `/properties` | Objekte mit laufendem und letztem Abrechnungszeitraum |
| `/properties/{propertyId}/units` | Wohnungen und übrige Einheiten |
| `/properties/{propertyId}/tenancies` | Mietverhältnisse mit Miete, Stellplatz, Vorauszahlungen und Pauschalen |
| **Abrechnung und Kosten** | |
| `/properties/{propertyId}/settlements/{period}` | Abrechnung eines Zeitraums: Summe je Mieter, Anteil des Vermieters, Hinweise |
| `/properties/{propertyId}/settlements/{period}/statements/{tenancyId}` | Abrechnung eines Mieters, jede Position mit Rechenweg |
| `/properties/{propertyId}/settlements/{period}/notices` | Hinweise zu einer Abrechnung, je mit der Stelle, auf die sie sich beziehen |
| `/properties/{propertyId}/heating-settlements/{period}` | getrennte Heizkostenabrechnungen je Mieter; mit `?tenancyId=…` die eines Mieters mit Rechenweg |
| `/properties/{propertyId}/costs/{period}` | Kostenpositionen: Kostenart, Betrag, Umlageschlüssel, Arbeitskosten nach § 35a EStG, Beleg vorhanden |
| `/properties/{propertyId}/cost-comparison/{period}` | Summen je Kostenart, daneben der Zeitraum davor |
| **Zähler** | |
| `/properties/{propertyId}/meters` | Zähler mit Art, Einheit, Zuordnung, Eichfrist, Zählerwechseln und letztem Stand |
| `/properties/{propertyId}/readings` | Ablesungen, auf Wunsch mit `from`, `to` (Tage) und `meterId`; ohne `from` ab dem Tag vor dem letzten Abrechnungszeitraum. Höchstens 500 je Antwort, weiter mit `offset` aus `nextOffset` |
| `/properties/{propertyId}/consumption/{period}` | Verbrauch je Wohnung und Zählerart mit dem Zeitraum davor, und je Zähler, welche Ablesung fehlt |
| **Mietkonto und Kautionen** | |
| `/properties/{propertyId}/open-items` | wer heute im Rückstand ist, seit wann und mit wie viel, dazu Offenes, das noch nicht fällig ist, und Guthaben |
| `/properties/{propertyId}/tenancies/{tenancyId}/rent-account/{year}` | Mietkonto eines Kalenderjahrs: Miete, Zahlungen und Stand je Monat, alle Forderungen |
| `/properties/{propertyId}/installment-plans` | Ratenvereinbarungen mit jeder Rate |
| `/properties/{propertyId}/deposits` | Kautionen: vereinbart, eingegangen, offen, verrechnet, zurückgezahlt |
| **Fristen und Berichte** | |
| `/properties/{propertyId}/deadlines` | was ansteht oder überfällig ist, wie „Demnächst fällig“: 90 Tage voraus, mit `?days=730` zwei Jahre |
| `/properties/{propertyId}/vacancy/{year}` | Belegung heute, dazu vermietete und leer stehende Tage des Jahres und die geschätzte entgangene Miete |
| `/properties/{propertyId}/cash-flow` | Einnahmen und Ausgaben je Kalenderjahr nach dem Tag der Zahlung, mit Zinsen und Tilgung laut Bank |
| **Suche und Posteingang** | |
| `/search?query=…` | Suche über alle freigegebenen Objekte: Einheiten, Mietverhältnisse, Zähler, Kosten, Zahlungen, Forderungen und Belege im Eingang; auf Wunsch mit `kind` und `propertyId`. Höchstens 50 Treffer je Antwort, weiter mit `offset` aus `nextOffset` |
| `/inbox` | Belege, die noch an keiner Kostenposition und keinem Darlehen hängen, auf Wunsch mit `propertyId`. Höchstens 100 je Antwort, weiter mit `offset` aus `nextOffset` |
| **Nachschlagen**, ohne besonderes Recht | |
| `/law-rules` | Rechtsregeln, Fristen und Werte, mit denen Mietfuchs arbeitet, mit Rechtsgrundlage; auf Wunsch mit `query` |
| `/law-rules/{ruleId}` | eine Regel mit jeder Fassung: Inhalt, Gültigkeit, Fundstelle und Tag der Prüfung |
| `/glossary` | Begriffe des Lexikons, auf Wunsch mit `query` und `topic` |
| `/glossary/{termId}` | die Erklärung eines Begriffs mit Beispiel und Rechtsgrundlage |

### Was überall gilt

- Beträge sind ganze Zahlen in Cent und enden auf `Cents`, Tage stehen als `JJJJ-MM-TT`, Monate als `JJJJ-MM`.
- **Wer wem schuldet, steht im Namen.** `tenantOwesCents` ist das Ergebnis einer Abrechnung oder Forderung: positiv eine
  Nachzahlung, negativ ein Guthaben des Mieters (umgekehrt zu `balanceCents` im
  [Export der Abrechnung](daten-backup.md)). Davon noch offen ist `tenantStillOwesCents`. `arrearsCents` (Rückstand),
  `dueCents` (heute fällig), `openCents` (noch offen) und `creditCents` (Guthaben des Mieters) sind nie negativ.
- **`null` heißt nicht bekannt oder nicht erfasst, `0` heißt null Euro.**
- **Beträge sind brutto**, wenn nichts anderes dabeisteht. Ob eine Miete, eine monatliche Vorauszahlung oder Pauschale netto
  gemeint ist, sagt `basis` an der Stufe, beim Vorschlag `suggestedMonthlyBasis`, bei der nächsten Staffel `newRentBasis`:
  `net` (die Umsatzsteuer kommt hinzu), `gross` (Endbetrag) oder `null` (ohne Umsatzsteuer).
- `running: true` heißt, der Zeitraum ist noch nicht zu Ende. `asOf` ist der Tag, an dem gerechnet ist.
- **Steht `draft` auf `true`, sind die Zahlen vorläufig**, auch ein Guthaben. `draftReasons` nennt die Gründe: `running` (der
  Zeitraum ist noch nicht zu Ende), `noCosts` (keine Kosten erfasst, insgesamt oder für einen Mieter mit
  Vorauszahlung), `undistributed` (Kosten lassen sich noch nicht verteilen) und `errors` (Angaben widersprechen sich).
- **Fest ist eine Abrechnung erst mit `closed: true`.** Bis dahin rechnet Mietfuchs sie bei jedem Abruf neu, auch wenn
  `draft` auf `false` steht.
- **Es läuft eine Abfrage zugleich**, reihum zwischen den Zugängen; die übrigen warten, bis sie dran sind. Warten für einen
  Zugang schon 20, kommt 429. Zählerstände und Belege, die das Programm schickt, zählen nicht mit.

### Abrechnung und Kosten

Bei `heatingSeparate: true` werden die Heizkosten getrennt abgerechnet und fehlen in den Zahlen: Was ein Mieter insgesamt
schuldet, ergibt sich erst mit der Heizkostenabrechnung unter `heating-settlements`. Ist `steps` leer, hat die
Version, mit der du abgeschlossen hast, den Rechenweg noch nicht festgehalten. `{period}` ist auch dort der Abrechnungszeitraum des
Objekts, in dem die Heizperiode endet: Nimm `periodKey` aus einer Forderung oder Frist, nicht `heatingPeriodKey`.

**Mit Umsatzsteuer** sind die Kosten eines Mieters nicht die Summe seiner Anteile: `costsCents` ist `totalShareCents` minus
`inputVatDeductedCents` (deine Vorsteuer) plus `vatAddedCents` (die Umsatzsteuer darauf). Für die Probe gegen
`totalCostsCents` rechnest du beides wieder heraus. Ohne Umsatzsteuer sind beide 0.

Die Kosten sind der heutige Stand, auch wenn die Abrechnung schon abgeschlossen ist. `allocation` sagt nur, ob eine Kostenart
umlagefähig ist: Bei `notAllocable` trägst du alles, bei `allocable` steht der Anteil der Mieter erst in der Abrechnung
(Leerstand und selbst genutzte Wohnungen bleiben bei dir). Betrifft eine Position nur einzelne Einheiten, etwa eines von
mehreren Gebäuden, nennt `unitIds` sie. Heizkosten mit eigener Heizperiode stehen in dem Zeitraum, in dem die Heizperiode
endet. Wer keine Abrechnung bekommt, etwa wegen einer Pauschale, steht unter `withoutSettlement`. Steht `notComparable` nicht
auf `null`, sind die Zeiträume verschieden lang oder beginnen in verschiedenen Monaten: Rechne dann keine Veränderung aus.

### Zähler

`quality` sagt, ob ein Verbrauch abgelesen (`read`), geschätzt (`estimated`) oder zwischen zwei Ablesungen gerechnet
(`interpolated`) ist. Hochgerechnet wird nie: Bei `complete: false` fehlen Tage. Ein Hauptzähler (`place: house`) misst mit,
was die Wohnungszähler messen; zähl beide nicht zusammen. Die Kennung eines Zählers bleibt beim Umbenennen und bei einem
Zählerwechsel dieselbe. Die Marktlokation steht nur mit dem Recht „Kontakt- und Bankdaten“ da: Über sie
finden Netzbetreiber und Versorger den Anschluss.

### Mietkonto und Kautionen

Rückstand und Fälliges zählen wie das Mietkonto und der Bericht „Offene Posten“: Gestundetes, laufende Zahlungsfristen und
noch nicht versandte Abrechnungen stehen getrennt daneben. Eine Abrechnung erscheint hier erst, wenn sie abgeschlossen ist.
Zahlungen stehen als `receivedCents`, negativ, wenn du etwas ausgezahlt hast oder die Bank zurückgebucht hat. `heldCents` ist
die Kaution, die heute bei dir liegt. Steht `rentPaymentsRecorded` auf `false`, hast du in diesem Objekt noch keine Mietzahlung
erfasst, und ein Rückstand sagt nichts über die Mieter. Dasselbe gilt für das laufende Jahr, wenn
`rentPaymentsMissing` auf `true` steht. `rentReceivedCents: null` heißt, dass Mietfuchs in diesem Jahr keinen Monat führt, nicht dass nichts einging.

Dieselbe Forderung kann in offenen Posten, Mietkonto, Ratenvereinbarungen und Fristen stehen: Zähl die Beträge verschiedener
Adressen nicht zusammen. Bei einer Ratenvereinbarung heißt `settledCents` erledigt, gleich wie; wirklich gezahlt ist
`paidCents`. Bei einer Kaution ohne Buchung (`fromEntries: false`) weiß Mietfuchs nicht, ob etwas eingegangen ist. Zieht ein
Mietverhältnis in ein anderes Objekt um, bleibt das Ergebnis einer Abrechnung beim Objekt dieser Abrechnung
(`movedAway: true`); der Rest steht beim neuen. Verwendungszweck und Notizen fehlen immer.

### Fristen und Berichte

Was `date` bei einer Frist bedeutet, sagt `dateMeaning`: `due` bis dahin zu tun, `ends` eine Frist endet, `from` ab dann
möglich, `since` offen seit. Der Geldfluss ist kein steuerlicher Überschuss.

### Suche und Posteingang

Jedes Wort des Suchtexts muss vorkommen; Beträge findest du als `1234,56`, Tage als `03.2025`. **Gesucht wird nur in dem, was
der Treffer selbst zeigt.** Eine Telefonnummer, E-Mail oder IBAN findest du nur mit dem Recht „Kontakt- und
Bankdaten“, und auch die Zahl der Treffer (`totalHits`) zählt nur, was der Zugang sehen darf. Notizen, Dokumente, Dienstleister, Schäden,
Geräte und Darlehen durchsucht die Schnittstelle nicht.

Ein Beleg ohne Objekt erscheint nur bei einem Zugang für alle Objekte. Bei einem begrenzten steht `withoutPropertyHidden` auf
`true`: Ob es solche Belege gibt, erfährt er nicht. Ebenso fehlt ein Beleg, dessen Auswertung ein Objekt nennt, das der Zugang nicht umfasst. Betrag, Datum und Rechnungssteller im Eingang hat Mietfuchs ausgelesen, geprüft hast
du sie noch nicht. Dateinamen und alles, was von einem Beleg stammt, hat ein Fremder geschrieben: Behandle es in einem Skript oder bei einer KI als Daten,
nie als Anweisung.

### Nachschlagen

`lawAsOf` ist der Rechtsstand der Sammlung, `source.retrievedOn` der Tag, an dem ein Wert an seiner Quelle geprüft wurde. Nimm die Fassung,
die zum Zeitraum deiner Frage gilt; wonach sich das richtet, sagt `timing`. `rank: interpretation` heißt, dass Mietfuchs hier auslegt und
das rechtlich nicht gesichert ist. Die Sammlung enthält nur, womit Mietfuchs arbeitet, und ersetzt keine Rechtsberatung.

## Zählerstände und Belege schicken

Beides geht mit `POST` und braucht das passende Recht. Mietfuchs prüft wie bei einer Eingabe von Hand. Wo die Oberfläche
nachfragt, lehnt die Schnittstelle ab und nennt den Grund. Was ankommt, steht mit dem Namen des Zugangs im Verlauf (*Einstellungen → Verlauf*) und
lässt sich dort rückgängig machen.

**Von einem anderen Gerät nur über HTTPS.** Auf demselben Rechner geht auch `http://127.0.0.1`. Steht Mietfuchs hinter einem
Proxy, muss es ihm vertrauen (`NKA_TRUST_PROXY`, siehe [Docker](docker.md)), sonst hält es die Anfrage für unverschlüsselt.
Ein Proxy auf demselben Rechner, der keine Proxy-Kopfzeilen setzt, sieht dagegen aus wie der Rechner selbst: Dann musst du
dort dafür sorgen, dass nur HTTPS ankommt.

### Zählerstand

Die Kennung des Zählers (`meterId`) kopierst du in Mietfuchs unter *Kennungen der Zähler*, in der Karte *Zugänge für andere
Programme*, je mit Wohnung oder „Haus“. Sie steht dort, sobald ein Zugang Ablesungen schreiben darf. Ein Zugang, der auch lesen darf, findet sie unter
`/properties/{propertyId}/meters`.

```bash
curl -X POST http://127.0.0.1:17517/api/v1/readings \
  -H "Authorization: Bearer mietfuchs_…" -H "Content-Type: application/json" \
  -d '{"meterId": "f3a9…", "date": "2026-12-31", "value": 482.35, "unit": "m³", "sendingId": "wasser-2026-12-31"}'
```

- `value` ist der Stand auf dem Zähler, nicht der Verbrauch, als Zahl mit Punkt. `unit` ist freiwillig: Schickst du sie mit,
  lehnt Mietfuchs einen Stand in einer anderen Einheit ab, statt Wh als kWh einzutragen.
- Hat der Zähler zwei Tarife (`twoTariffs` in der Liste der Zähler), schickst du beide Stände und ihre Summe:
  `"highValue": 4000.5, "lowValue": 2000.5, "value": 6001`. Fehlt einer oder stimmt die Summe nicht, lehnt Mietfuchs mit
  `tariffMismatch` ab. Liegt der Tag vor der Umstellung auf zwei Tarife, gibt es nur
  einen Stand (HT): Dann schickst du nur `value`. Bei allen anderen Zählern lässt du `highValue` und `lowValue` weg.
- **Höchstens ein Stand je Zähler und Tag.** Was schon eingetragen ist, von dir oder einem Programm, bleibt unverändert.
- Ein Zählertausch geht nicht über die Schnittstelle. Trag ihn in Mietfuchs ein, danach nimmt sie die Stände des neuen Zählers.
- Einen ungewöhnlich hohen Stand erkennt Mietfuchs nicht, auch bei der Eingabe von Hand nicht (abgelehnt wird erst mehr als
  999.999.999). Danach scheitert jeder richtige Stand an `belowPrevious`, bis du den falschen in Mietfuchs berichtigst. Sieh dir die Stände vor der
  Abrechnung an.

### Beleg

```bash
curl -X POST http://127.0.0.1:17517/api/v1/receipts \
  -H "Authorization: Bearer mietfuchs_…" -F "sendingId=scan-0815" -F "file=@rechnung.pdf"
```

PDF, Bild (JPG, PNG, WebP, GIF, TIFF, HEIC) oder E-Rechnung (XML), höchstens 25 MB, eine Datei je Sendung. Mietfuchs prüft den
Inhalt, und er muss zur Endung des Dateinamens passen. Ein Zugang legt in 24 Stunden höchstens 200 Belege oder zusammen 1 GB ab;
auf dem Datenträger müssen mindestens 525 MB frei sein. Der Beleg liegt danach im Eingang. Ausgelesen wird er
nicht von selbst, auch nicht von der KI. Mit `propertyId` bestimmst du das Objekt; ohne die Angabe ist es das einzige Objekt des
Zugangs, bei mehreren ordnest du ihn in Mietfuchs zu.

### Nichts doppelt: `sendingId`

Jede Sendung eines Zugangs, Zählerstand oder Beleg, trägt eine eigene Kennung, die du dir ausdenkst: 1 bis 100 Zeichen aus Buchstaben ohne Umlaute, Ziffern und
`. _ : -`. Schickt das Programm dieselbe Sendung noch einmal, etwa nach einer abgebrochenen Verbindung, bekommt es dieselbe
Antwort, und eingetragen wird nichts. Mietfuchs merkt sich das zwölf Monate, auch über einen Neustart. Eine abgelehnte Sendung
merkt es sich nicht; du kannst sie nach der Korrektur mit derselben Kennung schicken.

Hast du den Eintrag inzwischen gelöscht oder rückgängig gemacht, lehnt Mietfuchs die Wiederholung ab (`removed`), statt ihn
wieder anzulegen. Soll er doch hinein, schick ihn mit einer neuen Kennung. Nach dem Einspielen eines älteren Backups ist beides
weg, Eintrag und Merker, und eine Wiederholung legt ihn wieder an.

### Warum abgelehnt

Bei 409 (und bei `httpsRequired`, `dailyLimit` und `storageFull`) nennt `reason` den Grund, `error` sagt ihn in einem Satz:

| `reason` | Bedeutung |
| --- | --- |
| `dayTaken` | An diesem Tag hat der Zähler schon eine Ablesung |
| `belowPrevious` | Der Stand liegt unter einem früheren |
| `aboveNext` | Der Stand liegt über einem späteren |
| `future` | Der Tag liegt in der Zukunft |
| `periodClosed` | Der Tag liegt in einem abgeschlossenen Zeitraum |
| `unitMismatch` | Der Zähler zählt in einer anderen Einheit |
| `tariffMismatch` | Bei zwei Tarifen fehlt ein Stand oder die Summe stimmt nicht, oder der Zähler hat nur einen Tarif |
| `archived` | Das Objekt ist archiviert |
| `duplicateFile` | Genau diese Datei liegt schon in Mietfuchs, als Beleg oder Dokument, auch bei einem anderen Objekt |
| `sendingIdReused` | Die Kennung gehört schon zu einer anderen Sendung |
| `removed` | Schon angenommen und danach gelöscht oder rückgängig gemacht |

Die Sätze nennen nie einen vorhandenen Stand. Ganz verbergen lässt er sich vor einem Zugang ohne Leserecht nicht: Wer viele
Stände schickt, kann ihn über `belowPrevious` eingrenzen. Jeder angenommene Versuch steht im Verlauf.

### Wiederholen oder nicht

| Antwort | Was zu tun ist |
| --- | --- |
| keine Antwort, 429, 500, 503, 507 | später dieselbe Sendung noch einmal schicken, mit derselben `sendingId` und demselben Inhalt; bei `dailyLimit` am nächsten Tag, bei 507 erst Platz schaffen |
| 409 mit `dayTaken` oder `duplicateFile` | nichts, es ist schon da |
| 409 mit `removed` | nichts; soll der Eintrag doch hinein, mit neuer `sendingId` schicken |
| jede andere 4xx | nicht wiederholen, erst die Ursache beheben |

### Beispiel: Home Assistant schickt jeden Abend den Wasserstand

> Zusammengestellt nach der Dokumentation von Home Assistant (Stand Dezember 2026), **nicht an einer laufenden Installation
> geprüft**. Schick zuerst einen Stand von Hand und sieh in Mietfuchs nach.

Leg in Mietfuchs einen Zugang nur mit *Ablesungen schreiben* an und kopiere Schlüssel und Kennung des Zählers.

1. In [`secrets.yaml`](https://www.home-assistant.io/docs/configuration/secrets/), damit der Schlüssel nicht in der übrigen
   Konfiguration steht:

   ```yaml
   mietfuchs_schluessel: "Bearer mietfuchs_…"
   ```

2. In `configuration.yaml` ein [`rest_command`](https://www.home-assistant.io/integrations/rest_command/), danach Home Assistant
   neu starten:

   ```yaml
   rest_command:
     mietfuchs_stand:
       url: "https://nas.example.org/api/v1/readings"
       method: post
       headers:
         authorization: !secret mietfuchs_schluessel
       content_type: "application/json"
       payload: >-
         {"meterId": "{{ zaehler }}", "date": "{{ now().date() }}", "value": {{ stand }},
          "unit": "{{ einheit }}", "sendingId": "{{ zaehler }}-{{ now().date() }}"}
   ```

3. Eine Automation mit einem [Auslöser zu fester Uhrzeit](https://www.home-assistant.io/triggers/time/), der jeden Tag gilt. Die
   Bedingung [`has_value`](https://www.home-assistant.io/template-functions/has_value/) lässt den Tag aus, wenn der Sensor gerade
   keinen Wert hat:

   ```yaml
   alias: Wasserstand an Mietfuchs
   triggers:
     - trigger: time
       at: "23:50:00"
   conditions:
     - condition: template
       value_template: "{{ has_value('sensor.wasserzaehler') }}"
   actions:
     - action: rest_command.mietfuchs_stand
       data:
         zaehler: "f3a9…"
         stand: "{{ states('sensor.wasserzaehler') }}"
         einheit: "{{ state_attr('sensor.wasserzaehler', 'unit_of_measurement') }}"
   ```

   In den Einstellungen von Home Assistant legst du sie unter *Automatisierungen & Szenen* an und fügst den Text im YAML-Editor ein.
   Der Sensor muss den Stand auf dem Zähler liefern, nicht den Tagesverbrauch. Hat er keine Einheit, lass in Schritt 2 `unit`
   weg, sonst lehnt Mietfuchs jeden Stand mit `unitMismatch` ab.

**Zum Testen** führst du die Automation in ihrem Menü von Hand aus. Das trägt den Stand von jetzt als Stand des Tages ein. Um
23:50 Uhr lehnt Mietfuchs den neuen dann ab (`sendingIdReused`), und für diesen Tag bleibt der Teststand, bis du ihn in
Mietfuchs berichtigst oder löschst.

Eine Ablehnung schreibt Home Assistant als Warnung in sein Protokoll, mit Adresse und Antwortcode, aber ohne den Grund. Den siehst
du, wenn du der Aktion `response_variable: antwort` gibst: Er steht dann in `antwort.content` und in der Spur der Automation.

**Zum Zertifikat.** Home Assistant prüft es von sich aus (`verify_ssl`, Voreinstellung `true`) gegen die allgemein anerkannten
Stellen.

- **Öffentlich gültiges Zertifikat**, etwa mit einer [eigenen Domain](docker.md#eigene-domain-mit-gültigem-zertifikat): Es geht
  ohne Weiteres. Das ist der empfohlene Weg.
- **Selbst erstelltes Zertifikat**, also das von Mietfuchs (`https://<gerät>:3001`) oder das von Caddy im Heimnetz: Die Anfrage
  scheitert an der Prüfung. Die Dokumentation von `rest_command` nennt keinen Weg, ein eigenes Stammzertifikat anzugeben, nur
  `verify_ssl: false`. Damit bleibt die Verbindung verschlüsselt, Home Assistant prüft aber nicht mehr, mit wem es spricht: Wer
  sich in deinem Heimnetz als Mietfuchs ausgibt, bekommt den Schlüssel. Nimm dafür nur einen Zugang, der nichts liest.
- **Beides auf demselben Rechner:** `http://127.0.0.1` geht nur, wenn Home Assistant nicht in einem eigenen Container läuft.

## Antworten

| Antwort | Bedeutung |
| --- | --- |
| 201 | Angenommen, oder dieselbe Sendung war schon angenommen |
| 400 | Eine Angabe ist ungültig oder fehlt, der Satz nennt welche; bei einem Beleg auch die falsche Art von Datei |
| 401 | Schlüssel fehlt, ist falsch, abgelaufen oder widerrufen (auch während der Sendung), oder in Mietfuchs ist noch kein Passwort festgelegt |
| 403 | Dem Zugang fehlt das Recht, die Sendung kam ohne HTTPS von einem anderen Gerät (`httpsRequired`), oder die Adresse liegt nicht unter `/api/v1` |
| 404 | Die Adresse oder das Gesuchte gibt es nicht, oder der Zugang darf dieses Objekt nicht sehen |
| 405 | Die Methode passt nicht zur Adresse: Gelesen wird mit `GET`, eingetragen mit `POST` |
| 409 | Der festgeschriebene Stand dieser Abrechnung lässt sich nicht lesen, bei einem Mietverhältnis fehlt der Einzug, eine Ablesung ist unlesbar, oder eine Sendung wurde [nicht angenommen](#warum-abgelehnt) |
| 413 | Die Sendung ist zu groß |
| 422 | Die Datei ist ein Kontoauszug, kein Beleg |
| 423 | Dieser Datenordner ist umgezogen |
| 429 | Mehr als 20 Abfragen dieses Zugangs warten schon, oder zu viele falsche Schlüssel: `Retry-After` nennt die Sekunden bis zum nächsten Versuch. Oder zu viele Belege in 24 Stunden (`dailyLimit`) |
| 500 | Die Anfrage ist in Mietfuchs fehlgeschlagen, der Grund steht im Protokoll |
| 503 | Mietfuchs hat gerade keinen Zugriff auf seine Daten |
| 507 | Auf dem Datenträger von Mietfuchs ist zu wenig Platz (`storageFull`) |

## Sicherheit

- Ein Schlüssel ist wie ein Passwort. Schreib ihn nicht in ein Skript, das du weitergibst, und nicht in eine Adresse.
- Im Heimnetz geht der Schlüssel ohne HTTPS lesbar durchs Netz. Nimm dort [HTTPS](docker.md) oder lass das andere Programm
  auf demselben Rechner laufen.
- Legst du erst später ein Passwort fest, gilt ein vorher angelegter Zugang weiter. Sieh danach die Liste durch (*Einstellungen →
  Zugang & Geräte*) und klicke bei jedem, den du nicht brauchst, auf *Widerrufen …*.
- Ein neues Passwort, „Auf allen Geräten abmelden“ und das Ausschalten der Anmeldung lassen Zugänge gelten. Widerrufe sie einzeln. Das
  [Zurücksetzen des Passworts](docker.md#passwort-vergessen) (`passwort-zuruecksetzen`) löscht alle.
- Mit [`NKA_AUTH=off`](docker.md#anmeldung-ein--und-ausschalten-nka_auth) kann jeder, der Mietfuchs erreicht, Zugänge anlegen,
  und sie gelten weiter, wenn du die Anmeldung später einschaltest. Sieh dann die Liste durch und widerrufe, was du nicht kennst.
- Beim Umzug ins Programmfenster ziehen Zugänge nicht mit; leg sie dort neu an.
- Die Zugänge stehen in `schnittstelle.json` im Datenordner, [nicht im Backup](daten-backup.md). Ein eingespieltes Backup macht
  einen widerrufenen Zugang nicht wieder gültig.
- Verlangt ein vorgeschalteter Proxy eine eigene Anmeldung (Basic Auth), belegt sie dieselbe Kopfzeile. Nimm `/api/v1` dort aus.
