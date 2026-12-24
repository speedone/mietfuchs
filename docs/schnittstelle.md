# Schnittstelle für andere Programme (Vorschau)

Über die Schnittstelle liest ein anderes Programm, ein eigenes Skript oder eine KI Daten aus Mietfuchs. Ändern kann es
nichts. Ohne Zugang, den du selbst anlegst, ist sie zu.

**Vorschau** heißt: Adressen, Felder und Rechte können sich mit jeder Version ändern. Die
[Kompatibilitätszusage](../README.md#kompatibilität-ab-10) gilt für die Schnittstelle nicht.

## Zugang anlegen

In Mietfuchs unter *Einstellungen → Zugang & Geräte*, Karte *Zugänge für andere Programme*:

1. Name, Art (Programm oder KI), Rechte, Objekte und auf Wunsch ein Ablaufdatum wählen. Am Ablaufdatum selbst gilt der
   Zugang noch.
2. Den Schlüssel kopieren. Mietfuchs zeigt ihn nur dieses eine Mal und speichert davon nur einen Hash.
   Die Adresse steht danach über der Liste. Schlüssel verloren: Zugang widerrufen und einen neuen anlegen.
3. Brauchst du den Zugang nicht mehr: *Widerrufen …*. Er gilt dann sofort nicht mehr.

Im Programm für Windows und macOS legst du einen Zugang nur am Rechner selbst an; widerrufen kannst du ihn auch von einem
anderen Gerät.

Lege für jedes Programm einen eigenen Zugang an, dann kannst du einzeln widerrufen und siehst, wann welcher zuletzt
benutzt wurde.

| Recht | Was das Programm damit liest |
| --- | --- |
| Lesen (immer) | Objekte, Wohnungen, Mietverhältnisse und Abrechnungen mit allen Beträgen. Statt der Namen stehen dort „Mieter A“, „Einheit 1“ und „Objekt 1“, je Zugang immer dieselben |
| Namen und Kontaktdaten | dazu Namen, Etage, Anschriften, E-Mail, Telefon, Mieternummer, eigene Bezeichnungen und Beschreibungen der Kosten, Hinweise und Rechenwege im vollen Wortlaut |
| Bankdaten | dazu deine IBAN und die deiner Mieter |

Ohne Namen sind die Daten nicht anonym: Mieten, Flächen und Einzugsdaten passen oft nur auf einen Mieter. Notizen und
Dateien gibt die Schnittstelle nie heraus.

**Bei einer KI** geht alles, was der Zugang liest, an das Modell, das du in dem KI-Programm gewählt hast, bei einem Anbieter
im Internet also aus deinem Rechner hinaus. Verantwortlich dafür bist du als Vermieter; siehe
[Datenschutzerklärung](datenschutz.md#zugänge-für-andere-programme).

Das KI-Programm muss selbst Adressen mit einer eigenen Kopfzeile abrufen können und deinen Rechner erreichen. Ein Chat im
Browser eines Anbieters kann das in der Regel nicht. Welche Adressen es gibt, liest das Programm aus `/api/v1/openapi.json`.

## Abfragen

Der Schlüssel steht in jeder Anfrage in der Kopfzeile `Authorization`. Setz in den Beispielen deine Adresse aus der Karte ein
(im Programm für Windows und macOS meist `http://127.0.0.1:17517/api/v1`, mit Docker `http://<gerät>:3001/api/v1`) und den
ganzen Schlüssel statt `mietfuchs_…`. In der Windows PowerShell schreibst du `curl.exe`: `curl` ist dort
[ein anderer Befehl](https://learn.microsoft.com/de-de/powershell/module/microsoft.powershell.utility/invoke-webrequest?view=powershell-5.1).

```bash
curl -H "Authorization: Bearer mietfuchs_…" http://127.0.0.1:17517/api/v1/properties
```

```json
{ "properties": [{ "id": "a1b2c3", "name": "Objekt 1", "kind": "mfh", "archivedOn": null,
  "currentPeriod": { "key": "2026-01", "from": "2026-01-01", "to": "2026-12-31", "short": false, "label": "2026" },
  "previousPeriod": { "key": "2025-01", "from": "2025-01-01", "to": "2025-12-31", "short": false, "label": "2025" } }] }
```

Die Abrechnung dazu, `a1b2c3` ist die `id` und `2025-01` der `key` von `previousPeriod` aus der ersten Antwort:

```bash
curl -H "Authorization: Bearer mietfuchs_…" http://127.0.0.1:17517/api/v1/properties/a1b2c3/settlements/2025-01
```

Was es gibt, alles mit `GET`:

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/properties` | Objekte mit laufendem und letztem Abrechnungszeitraum |
| `/properties/{propertyId}/units` | Wohnungen und übrige Einheiten |
| `/properties/{propertyId}/tenancies` | Mietverhältnisse mit Miete und Vorauszahlungen |
| `/properties/{propertyId}/settlements/{period}` | Abrechnung eines Zeitraums: Summe je Mieter, Anteil des Vermieters, Hinweise |
| `/properties/{propertyId}/settlements/{period}/statements/{tenancyId}` | Abrechnung eines Mieters, jede Position mit Rechenweg |
| `/openapi.json` | Beschreibung aller Adressen und Felder (OpenAPI 3.1), auch sie nur mit Schlüssel |

Zähler und Ablesungen:

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/properties/{propertyId}/meters` | Zähler mit Art, Einheit, Zuordnung, Eichfrist, Zählerwechseln und letztem Stand |
| `/properties/{propertyId}/readings` | Ablesungen, auf Wunsch mit `from`, `to` (Tage) und `meterId`; ohne `from` ab dem Tag vor dem letzten Abrechnungszeitraum. Höchstens 500 je Antwort, weiter mit `offset` aus `nextOffset` |
| `/properties/{propertyId}/consumption/{period}` | Verbrauch je Wohnung und Zählerart mit dem Zeitraum davor, und je Zähler, welche Ablesung fehlt |

`basis` sagt, ob ein Verbrauch abgelesen (`read`), geschätzt (`estimated`) oder zwischen zwei Ablesungen gerechnet
(`interpolated`) ist. Hochgerechnet wird nie: Bei `complete: false` fehlen Tage, bei `ongoing: true` läuft der Zeitraum noch, und
`null` heißt nicht gemessen, nicht 0. Ein Hauptzähler (`place: house`) misst mit, was die Wohnungszähler messen; zähl beide nicht
zusammen. Die Kennung eines Zählers bleibt beim Umbenennen und bei einem Zählerwechsel dieselbe. Bezeichnung, Zählernummer und
Marktlokation stehen nur mit dem Recht „Namen und Kontaktdaten“ da: Über solche Nummern finden Netzbetreiber und Versorger den
Anschluss und damit den Mieter.

**Kosten und Heizkostenabrechnung**

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/properties/{propertyId}/costs/{period}` | Kostenpositionen eines Zeitraums: Kostenart, Betrag, Umlageschlüssel, Arbeitskosten nach § 35a EStG, Beleg vorhanden |
| `/properties/{propertyId}/cost-comparison/{period}` | Summen je Kostenart, daneben der Zeitraum davor |
| `/properties/{propertyId}/heating-settlements/{period}` | getrennte Heizkostenabrechnungen je Mieter; mit `?tenancyId=…` die eines Mieters mit Rechenweg |

`allocation` sagt nur, ob eine Kostenart umlagefähig ist: Bei `notAllocable` trägst du alles, bei `allocable` steht der Anteil
der Mieter erst in der Abrechnung (Leerstand und selbst genutzte Wohnungen bleiben bei dir). Betrifft eine Position nur
einzelne Einheiten, etwa eines von mehreren Gebäuden, nennt `unitIds` sie. Die Kosten sind der heutige Stand, auch wenn die
Abrechnung schon abgeschlossen ist. Heizkosten mit eigener Heizperiode stehen in dem Zeitraum, in dem die Heizperiode endet.
Beträge sind brutto. `null` heißt nicht erfasst, `0` heißt null Euro; bei `running: true` läuft der Zeitraum noch, bei
`draft: true` ist die Heizkostenabrechnung vorläufig. Wer die Heizkosten mit einer Pauschale zahlt, steht unter
`withoutSettlement`. Steht `notComparable` nicht auf `null`, sind die Zeiträume verschieden lang oder beginnen in verschiedenen Monaten: Rechne dann
keine Veränderung aus. Den Rechnungssteller (`issuer`) und die Beschreibung gibt es nur mit dem Recht „Namen und Kontaktdaten“,
die Belegdatei nie.

| Mietkonto und Kautionen | Inhalt |
| --- | --- |
| `/properties/{propertyId}/open-items` | Wer heute im Rückstand ist, seit wann und mit wie viel, dazu Offenes, das noch nicht fällig ist, und Guthaben |
| `/properties/{propertyId}/tenancies/{tenancyId}/rent-account/{year}` | Mietkonto eines Kalenderjahrs: Miete, Zahlungen und Stand je Monat, alle Forderungen |
| `/properties/{propertyId}/installment-plans` | Ratenvereinbarungen mit jeder Rate |
| `/properties/{propertyId}/deposits` | Kautionen: vereinbart, eingegangen, offen, verrechnet, zurückgezahlt |

Rückstand (`arrearsCents`) und Fälliges (`dueCents`) sind positiv und zählen wie das Mietkonto und der Bericht „Offene Posten“:
Gestundetes, laufende Zahlungsfristen und noch nicht versandte Abrechnungen stehen getrennt daneben. Was du dem Mieter
schuldest, steht als `creditCents`, bei einzelnen Forderungen als negatives `openCents`. `null` heißt nicht bekannt. Steht
`rentPaymentsRecorded` auf `false`, hast du in diesem Objekt noch keine Mietzahlung erfasst, und ein Rückstand sagt nichts
über die Mieter. Verwendungszweck und Notizen fehlen immer.

Fristen, Hinweise und Berichte:

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/properties/{propertyId}/deadlines` | Was ansteht oder überfällig ist, wie „Demnächst fällig“: 90 Tage voraus, mit `?days=730` zwei Jahre |
| `/properties/{propertyId}/settlements/{period}/notices` | Hinweise zu einer Abrechnung, je mit der Stelle, auf die sie sich beziehen |
| `/properties/{propertyId}/vacancy/{year}` | Belegung heute, dazu vermietete und leer stehende Tage des Jahres und die geschätzte entgangene Miete |
| `/properties/{propertyId}/cash-flow` | Einnahmen und Ausgaben je Kalenderjahr nach dem Tag der Zahlung, brutto, mit Zinsen und Tilgung laut Bank |

Was `date` bei einer Frist bedeutet, sagt `dateMeaning`: `due` bis dahin zu tun, `ends` eine Frist endet, `from` ab dann möglich,
`since` offen seit. Der Geldfluss ist kein steuerlicher Überschuss. Steht dort `null` statt einer Zahl, ist sie unbekannt und
nicht 0.

`{period}` ist der Monat, in dem der Zeitraum beginnt (`2025-01`). Beträge sind ganze Zahlen in Cent, Tage `JJJJ-MM-TT`.
`balanceCents` ist das Ergebnis eines Mieters: positiv ein Guthaben, negativ eine Nachzahlung.

Bei Umsatzsteuer sind `costsCents`, `prepaymentCents` und `balanceCents` Endbeträge einschließlich Steuer. Ob eine Miete, eine
monatliche Vorauszahlung oder Pauschale netto gemeint ist, sagt `basis` an der Stufe, beim Vorschlag `suggestedMonthlyBasis`:
`net` (die Umsatzsteuer kommt hinzu), `gross` (Endbetrag) oder `null` (ohne Umsatzsteuer).

Steht `draft` auf `true`, sind die Zahlen vorläufig, auch ein Guthaben. `draftReasons` nennt die Gründe:
`running` (der Zeitraum ist noch nicht zu Ende), `noCosts` (keine Kosten erfasst, insgesamt oder für einen Mieter mit
Vorauszahlung), `undistributed` (Kosten lassen sich noch nicht verteilen) und `errors` (Angaben widersprechen sich).
**Fest ist eine Abrechnung erst mit `closed: true`.** Bis dahin rechnet Mietfuchs sie bei jedem Abruf neu, auch wenn
`draft` auf `false` steht. Bei `heatingSeparate: true` werden die Heizkosten getrennt abgerechnet und stehen nicht in den Zahlen. Fehlt im Rechenweg etwas, weil es einen Namen oder freien Text enthalten
kann, steht `stepsComplete` auf `false`.

| Antwort | Bedeutung |
| --- | --- |
| 400 | Eine Angabe in der Adresse ist ungültig, der Satz nennt welche |
| 401 | Schlüssel fehlt, ist falsch, abgelaufen oder widerrufen, oder in Mietfuchs ist noch kein Passwort festgelegt |
| 403 | Mit einem Schlüssel öffnet sich nur `/api/v1` |
| 404 | Gibt es nicht, oder der Zugang darf dieses Objekt nicht sehen |
| 405 | Nur Lesen (`GET`) ist möglich |
| 409 | Der festgeschriebene Stand dieser Abrechnung lässt sich nicht lesen, oder für das Mietkonto fehlt bei einem Mietverhältnis der Einzug |
| 423 | Dieser Datenordner ist umgezogen |
| 429 | Zu viele falsche Schlüssel, kurz warten |
| 500 | Die Anfrage ist in Mietfuchs fehlgeschlagen, der Grund steht im Protokoll |
| 503 | Mietfuchs hat gerade keinen Zugriff auf seine Daten |

## Sicherheit

- Ein Schlüssel ist wie ein Passwort. Schreib ihn nicht in ein Skript, das du weitergibst, und nicht in eine Adresse.
- Im Heimnetz geht der Schlüssel ohne HTTPS lesbar durchs Netz. Nimm dort [HTTPS](docker.md) oder lass das andere Programm
  auf demselben Rechner laufen.
- Ein neues Passwort, „Auf allen Geräten abmelden“ und das Ausschalten der Anmeldung lassen Zugänge gelten. Widerrufe sie einzeln. Das
  [Zurücksetzen des Passworts](docker.md#passwort-vergessen) (`passwort-zuruecksetzen`) löscht alle.
- Mit [`NKA_AUTH=off`](docker.md#anmeldung-ein--und-ausschalten-nka_auth) kann jeder, der Mietfuchs erreicht, Zugänge anlegen,
  und sie gelten weiter, wenn du die Anmeldung später einschaltest. Sieh dann die Liste durch und widerrufe, was du nicht kennst.
- Beim Umzug ins Programmfenster ziehen Zugänge nicht mit; leg sie dort neu an.
- Die Zugänge stehen in `schnittstelle.json` im Datenordner, [nicht im Backup](daten-backup.md). Ein eingespieltes Backup macht
  einen widerrufenen Zugang nicht wieder gültig.
- Verlangt ein vorgeschalteter Proxy eine eigene Anmeldung (Basic Auth), belegt sie dieselbe Kopfzeile. Nimm `/api/v1` dort aus.
