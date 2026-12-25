// Die schreibenden Aktionen der Schnittstelle (#1247), nur beschrieben. Was sie tun, steht in sendings.ts, die Routen in
// index.ts, denn nur dort sieht sie der Wächter des Verlaufs. Welche Adressen ein Schlüssel überhaupt beschreiben kann und
// mit welchem Recht, steht in `API_WRITES` (access.ts), der festen Grenze vor allem anderen.
//
// **Am Namen der Methode erkennt ein Adapter sie**: Nur sie sind POST, tragen `x-mietfuchs-writes: true` und beginnen in
// der Beschreibung mit „SCHREIBT:“ (openapi.ts). Der Adapter für KI-Programme nimmt nur GET.
import * as z from 'zod'
import { bodyOf, describeAction, text } from './define.ts'
import { ID } from './specs.ts'

const sendingId = text(/^[A-Za-z0-9._:-]{1,100}$/, 'Die Kennung der Sendung (sendingId) fehlt oder ist ungültig: 1 bis 100 Zeichen aus Buchstaben ohne Umlaute, Ziffern und . _ : -')
  .describe('Eigene Kennung dieser Sendung, etwa wasser-2026-12-31. Eine Wiederholung mit derselben Kennung bekommt dieselbe Antwort und legt nichts ein zweites Mal an.')

// Warum etwas nicht angenommen wurde, als festes Wort neben dem Satz
export const REFUSALS = {
  sendingIdReused: 'Dieselbe Kennung wurde schon für eine Sendung mit anderem Inhalt benutzt.',
  removed: 'Schon angenommen und danach in Mietfuchs entfernt oder rückgängig gemacht; wird nicht erneut angelegt.',
  dayTaken: 'Für diesen Tag gibt es an diesem Zähler schon eine Ablesung.',
  future: 'Der Tag liegt in der Zukunft.',
  belowPrevious: 'Der Stand liegt unter dem vorigen.',
  aboveNext: 'Der Stand liegt über dem folgenden.',
  periodClosed: 'Der Tag liegt in einem abgeschlossenen Zeitraum.',
  archived: 'Das Objekt ist archiviert.',
  unitMismatch: 'Die Einheit passt nicht zum Zähler.',
  tariffMismatch: 'Die Stände passen nicht zu den Tarifen des Zählers.',
  duplicateFile: 'Dieselbe Datei liegt schon in Mietfuchs.',
  dailyLimit: 'In den letzten 24 Stunden kamen über diesen Zugang schon zu viele Belege.',
  storageFull: 'Auf dem Datenträger von Mietfuchs ist zu wenig Platz.',
  httpsRequired: 'Aus dem Netz wird nur über HTTPS geschrieben.',
} as const
export type Refusal = keyof typeof REFUSALS

// Dieselben Jahre wie `requireDay` in db/repository.ts
const DAY_YEAR_MIN = 1900
const DAY_YEAR_MAX = 2100

// Zwei Tarife (#1023): beide Stände und ihre Summe, damit ein Programm, das unter `value` etwas anderes versteht, abgelehnt
// wird, statt still falsch zu buchen
const tariffStand = (name: string, tariff: string) => z.number({ error: `Der Stand ${tariff} (${name}) ist keine Zahl.` })
  .min(0, { error: `Der Stand ${tariff} (${name}) darf nicht negativ sein.` }).optional()
  .describe(`Stand ${tariff}, nur bei einem Zähler mit zwei Tarifen (twoTariffs in list_meters) und dort Pflicht`)

export const addReading = describeAction({
  name: 'add_reading',
  title: 'Zählerstand eintragen',
  description: 'Trägt eine Ablesung an einem Zähler ein, höchstens eine je Zähler und Tag. Vorhandene Ablesungen ändert sie nie. Was in Mietfuchs eine Rückfrage auslöst (Stand kleiner als der vorige, Tag in der Zukunft) oder einen abgeschlossenen Zeitraum trifft, wird mit dem Grund abgelehnt.',
  path: '/readings',
  permission: 'writeReadings',
  writes: 'json',
  input: bodyOf({
    meterId: text(ID, 'Die Kennung des Zählers (meterId) fehlt oder ist ungültig.').describe('Kennung des Zählers aus list_meters oder, ohne Leserecht, aus den Einstellungen von Mietfuchs'),
    date: z.iso.date({ error: 'Der Tag der Ablesung (date) fehlt oder ist kein gültiges Datum; erwartet wird JJJJ-MM-TT.' })
      .refine((d) => Number(d.slice(0, 4)) >= DAY_YEAR_MIN && Number(d.slice(0, 4)) <= DAY_YEAR_MAX, { error: `Der Tag der Ablesung (date) liegt außerhalb der Jahre ${DAY_YEAR_MIN} bis ${DAY_YEAR_MAX}.` })
      .describe('Tag der Ablesung als JJJJ-MM-TT'),
    value: z.number({ error: 'Der Zählerstand (value) fehlt oder ist keine Zahl. Er steht ohne Anführungszeichen und mit Punkt vor den Nachkommastellen.' })
      .min(0, { error: 'Der Zählerstand (value) darf nicht negativ sein.' })
      // Kein Zählwerk hat mehr Stellen. Ein Ausreißer eines Sensors ließe sonst jeden folgenden Tag an `belowPrevious` scheitern
      .max(999_999_999, { error: 'Der Zählerstand (value) ist zu groß, mehr als 999.999.999 zeigt kein Zähler.' }).describe('Zählerstand in der Einheit des Zählers, wie er am Zähler steht, kein Verbrauch; bei einem Zähler mit zwei Tarifen die Summe aus highValue und lowValue'),
    highValue: tariffStand('highValue', 'HT'),
    lowValue: tariffStand('lowValue', 'NT'),
    sendingId,
    unit: z.string({ error: 'Die Einheit (unit) ist kein Text.' }).max(20, { error: 'Die Einheit (unit) ist zu lang.' }).optional()
      .describe('Einheit des Stands, etwa kWh oder m³. Passt sie nicht zum Zähler, wird die Ablesung abgelehnt statt falsch eingetragen.'),
  }),
  output: z.object({
    id: z.string().describe('Kennung der Ablesung'), meterId: z.string().describe('Kennung des Zählers'),
    date: z.iso.date().describe('Tag der Ablesung'), value: z.number().describe('Eingetragener Zählerstand in der Einheit des Zählers'),
    highValue: z.number().optional().describe('Eingetragener Stand HT, nur bei zwei Tarifen'), lowValue: z.number().optional().describe('Eingetragener Stand NT, nur bei zwei Tarifen'),
    sendingId: z.string().describe('Kennung der Sendung'),
  }),
})

export const addReceipt = describeAction({
  name: 'add_receipt',
  title: 'Beleg ablegen',
  description: 'Legt einen Beleg (PDF, Bild oder E-Rechnung als XML) in den Eingang. Ausgewertet und gebucht wird er dort von Hand. Dieselbe Datei nimmt Mietfuchs nicht zweimal an.',
  path: '/receipts',
  permission: 'addReceipts',
  writes: 'form',
  input: bodyOf({
    sendingId,
    propertyId: text(ID, 'Die Kennung des Objekts (propertyId) ist ungültig.').optional()
      .describe('Kennung des Objekts. Ohne sie gilt das einzige Objekt des Zugangs, sonst liegt der Beleg ohne Objekt im Eingang.'),
  }),
  output: z.object({
    propertyId: z.string().nullable().describe('Kennung des Objekts, null ohne'), sha256: z.string().describe('Prüfsumme der angenommenen Datei'),
    receivedAt: z.string().describe('Zeitpunkt der Annahme'), sendingId: z.string().describe('Kennung der Sendung'),
  }),
})

export const WRITES = [addReading, addReceipt] as const
