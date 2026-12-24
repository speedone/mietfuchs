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
  duplicateFile: 'Dieselbe Datei liegt schon in Mietfuchs.',
  httpsRequired: 'Aus dem Netz wird nur über HTTPS geschrieben.',
} as const
export type Refusal = keyof typeof REFUSALS

export const addReading = describeAction({
  name: 'add_reading',
  title: 'Zählerstand eintragen',
  description: 'Trägt eine Ablesung an einem Zähler ein, höchstens eine je Zähler und Tag. Vorhandene Ablesungen ändert sie nie. Was in Mietfuchs eine Rückfrage auslöst (Stand kleiner als der vorige, Tag in der Zukunft) oder einen abgeschlossenen Zeitraum trifft, wird mit dem Grund abgelehnt.',
  path: '/readings',
  permission: 'writeReadings',
  writes: 'json',
  input: bodyOf({
    meterId: text(ID, 'Die Kennung des Zählers (meterId) fehlt oder ist ungültig.').describe('Kennung des Zählers aus list_meters oder, ohne Leserecht, aus den Einstellungen von Mietfuchs'),
    date: z.iso.date({ error: 'Der Tag der Ablesung (date) fehlt oder ist kein gültiges Datum; erwartet wird JJJJ-MM-TT.' }).describe('Tag der Ablesung als JJJJ-MM-TT'),
    value: z.number({ error: 'Der Zählerstand (value) fehlt oder ist keine Zahl. Er steht ohne Anführungszeichen und mit Punkt vor den Nachkommastellen.' })
      .min(0, { error: 'Der Zählerstand (value) darf nicht negativ sein.' }).describe('Zählerstand in der Einheit des Zählers, wie er am Zähler steht, kein Verbrauch'),
    sendingId,
    unit: z.string({ error: 'Die Einheit (unit) ist kein Text.' }).max(20, { error: 'Die Einheit (unit) ist zu lang.' }).optional()
      .describe('Einheit des Stands, etwa kWh oder m³. Passt sie nicht zum Zähler, wird die Ablesung abgelehnt statt falsch eingetragen.'),
  }),
  output: z.object({
    id: z.string().describe('Kennung der Ablesung'), meterId: z.string().describe('Kennung des Zählers'),
    date: z.iso.date(), value: z.number(), sendingId: z.string().describe('Kennung der Sendung'),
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
