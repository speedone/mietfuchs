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
3. Brauchst du den Zugang nicht mehr: *Widerrufen …*. Er gilt dann sofort nicht mehr.

Lege für jedes Programm einen eigenen Zugang an, dann kannst du einzeln widerrufen und siehst, wann welcher zuletzt
benutzt wurde.

| Recht | Was das Programm damit liest |
| --- | --- |
| Lesen (immer) | Objekte, Wohnungen, Mietverhältnisse und Abrechnungen mit allen Beträgen. Statt der Namen stehen dort „Mieter A“, „Einheit 1“ und „Objekt 1“, je Zugang immer dieselben |
| Namen und Kontaktdaten | dazu Namen, Anschriften, E-Mail, Telefon, Mieternummer, Beschreibungen der Kosten und der volle Text der Hinweise |
| Bankdaten | dazu deine IBAN und die deiner Mieter |

Ohne Namen sind die Daten nicht anonym: Mieten, Flächen und Einzugsdaten passen oft nur auf einen Mieter. Notizen und
Dateien gibt die Schnittstelle nie heraus.

**Bei einer KI** geht alles, was der Zugang liest, an das Modell, das du in dem KI-Programm gewählt hast, bei einem Anbieter
im Internet also aus deinem Rechner hinaus. Verantwortlich dafür bist du als Vermieter; siehe
[Datenschutzerklärung](datenschutz.md#zugänge-für-andere-programme).

## Abfragen

Der Schlüssel steht in jeder Anfrage in der Kopfzeile `Authorization`:

```bash
curl -H "Authorization: Bearer mietfuchs_…" http://localhost:3001/api/v1/properties
```

```json
{ "properties": [{ "id": "a1b2c3", "name": "Objekt 1", "kind": "mfh", "archivedOn": null,
  "currentPeriod": { "key": "2026-01", "from": "2026-01-01", "to": "2026-12-31", "short": false, "label": "2026" },
  "previousPeriod": { "key": "2025-01", "from": "2025-01-01", "to": "2025-12-31", "short": false, "label": "2025" } }] }
```

Die Adresse deines Mietfuchs zeigt die Karte nach dem Anlegen. Was es gibt, alles mit `GET`:

| Adresse unter `/api/v1` | Inhalt |
| --- | --- |
| `/properties` | Objekte mit laufendem und letztem Abrechnungszeitraum |
| `/properties/{propertyId}/units` | Wohnungen und übrige Einheiten |
| `/properties/{propertyId}/tenancies` | Mietverhältnisse mit Miete und Vorauszahlungen |
| `/properties/{propertyId}/settlements/{period}` | Abrechnung eines Zeitraums: Summe je Mieter, Anteil des Vermieters, Hinweise |
| `/properties/{propertyId}/settlements/{period}/statements/{tenancyId}` | Abrechnung eines Mieters, jede Position mit Rechenweg |
| `/openapi.json` | Beschreibung aller Adressen und Felder (OpenAPI 3.1), auch sie nur mit Schlüssel |

`{period}` ist der Monat, in dem der Zeitraum beginnt (`2025-01`). Beträge sind ganze Zahlen in Cent, Tage `JJJJ-MM-TT`.
Steht `draft` auf `true`, fehlen Angaben: Die Zahlen sind dann vorläufig. Bei `heatingSeparate: true` werden die Heizkosten
getrennt abgerechnet und stehen nicht in den Zahlen. Fehlt im Rechenweg etwas, weil es einen Namen oder freien Text enthalten
kann, steht `stepsComplete` auf `false`.

| Antwort | Bedeutung |
| --- | --- |
| 400 | Eine Angabe in der Adresse ist ungültig, der Satz nennt welche |
| 401 | Schlüssel fehlt, ist falsch, abgelaufen oder widerrufen, oder in Mietfuchs ist noch kein Passwort festgelegt |
| 403 | Mit einem Schlüssel öffnet sich nur `/api/v1` |
| 404 | Gibt es nicht, oder der Zugang darf dieses Objekt nicht sehen |
| 409 | Der festgeschriebene Stand dieser Abrechnung lässt sich nicht lesen |
| 423 | Dieser Datenordner ist umgezogen |
| 429 | Zu viele falsche Schlüssel, kurz warten |

## Sicherheit

- Ein Schlüssel ist wie ein Passwort. Schreib ihn nicht in ein Skript, das du weitergibst, und nicht in eine Adresse.
- Im Heimnetz geht der Schlüssel ohne HTTPS lesbar durchs Netz. Nimm dort [HTTPS](docker.md) oder lass das andere Programm
  auf demselben Rechner laufen.
- Ein neues Passwort und „Auf allen Geräten abmelden“ lassen Zugänge gelten. Widerrufe sie einzeln.
- Die Zugänge stehen in `schnittstelle.json` im Datenordner, [nicht im Backup](daten-backup.md). Ein eingespieltes Backup macht
  einen widerrufenen Zugang nicht wieder gültig.
- Verlangt ein vorgeschalteter Proxy eine eigene Anmeldung (Basic Auth), belegt sie dieselbe Kopfzeile. Nimm `/api/v1` dort aus.
