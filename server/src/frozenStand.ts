// Das Speicherformat des eingefrorenen Abschlusses (#759).
//
// **Worum es geht.** Die Spalte `settlement` der abgeschlossenen Abrechnungen und ihres Verlaufs, auch der getrennten
// Heizkostenabrechnung (`closed_settlements`, `closed_settlement_history`, `closed_heating_settlements`,
// `closed_heating_settlement_history`), trägt den Stand als JSON in der Gestalt, die `computeSettlement` beim Abschluss
// lieferte. Gedruckt wird er wie zugestellt; **gerechnet wird aber auch mit ihm**: Spätere Jahre lesen daraus den
// Eigenanteil für die Steuer, den Vermieteranteil je Position, die Summen für den Abzug des Betriebsstroms, Übertrag und
// Bestand des Brennstoffvorrats, die eingefrorenen Endstände der eigenen Heizkostenabrechnung, die angerechneten
// Vorauszahlungen im Mietkonto und die Salden für Kaution und Kontoauszug. Fehlt dort ein Feld, gilt still 0 bzw. nichts.
// Benennt eine spätere Version ein Feld von `ComputedSettlement` um, schriebe sie den neuen Namen, läse aber einen alten
// Stand mit dem neuen Namen, und die Folgejahre rechneten anders, ohne Meldung.
//
// **Deshalb zweierlei.** Beim Abschluss stehen Format und Programmversion im Stand (`stampFrozen`), und jeder Leser des
// gespeicherten Stands geht zuerst durch `openFrozen`, die eine Stelle, die die Kennung kennt. Ein Stand ohne Kennung ist
// „vor der Kennung“ (Format 0, alles bis 0.19.0) und wird gelesen wie bisher; Format 1 hat dieselbe Gestalt und trägt
// nur die Kennung dazu.
//
// **Die Kennung steht im JSON des Stands**, nicht in einer eigenen Spalte: Sie gehört zum Archivstück und wandert mit
// ihm, ohne dass jemand daran denken muss (Wiederöffnen verschiebt den Stand in den Verlauf, Backup, Vorversion und
// Rücksprung tragen ihn als Ganzes, der eingefrorene Eingang schreibt Stände aus einer db.json, die damit von selbst
// Format 0 sind). Eine Spalte bräuchte vier Migrationen samt Datenanweisung und müsste an jeder dieser Stellen mitgezogen
// werden; lesbar ohne JSON zu zerlegen ist sie auch so: `json_extract(settlement, '$.mietfuchsFormat')`. Der Export
// (settlementExport.ts) nimmt seine Felder einzeln und sieht sie nicht; der Nachdruck in der Oberfläche liest nur, was
// er kennt.

// Die Namen der beiden Felder im Stand. Unverwechselbar, damit nie ein Feld der Berechnung so heißt.
export const FROZEN_FORMAT_FIELD = 'mietfuchsFormat'
export const FROZEN_VERSION_FIELD = 'mietfuchsVersion'

// Das Format, das dieser Server schreibt und höchstens liest.
export const FROZEN_FORMAT = 1

// **Jedes Format nach 1 kommt mit einem Migrationsschritt** (`firstStep`, die Marke `tag` aus drizzle/meta/_journal.json;
// Wächter in frozen-format.test.ts). Ein Schritt kann leer sein, er muss nur da sein: Dann erkennt jede ältere Version
// eine Datenbank, in der ein Stand eines neueren Formats liegen kann, an der unbekannten Marke und rührt sie nicht an
// (`unknownSteps`, db/open.ts; beim Wiederherstellen eines Backups und einer Sicherung ebenso), wie jede andere Datei
// aus einer neueren Version. Ohne diese Bindung läse eine ältere Version den neueren Stand still mit den Feldern von
// damals. `openFrozen` wirft dazu für den Fall, dass ein solcher Stand doch hereinkommt.
export const FROZEN_FORMATS: readonly { format: number; firstStep: string | null; what: string }[] = [
  { format: 1, firstStep: null, what: 'Kennung und Programmversion im Stand (#759); Gestalt wie Format 0' },
]

// Was spätere Jahre aus dem Stand lesen, **als Speicherformat** (Format 0 und 1).
//
// **Diese Felder sind Speicherformat, kein Abbild des heutigen `ComputedSettlement`.** Sie stehen in Abschlüssen bei
// Nutzern und werden nie umbenannt, ohne `FROZEN_FORMAT` zu erhöhen (mit Migrationsschritt, siehe oben) und den alten
// Namen in den Lesern weiter zu lesen. Der Typ ist bewusst von Hand geschrieben und nicht aus shared/types.ts abgeleitet:
// Abgeleitet wanderte er mit, und die Umbenennung fiele niemandem auf. `stampFrozen` verlangt ihn, also muss der Stand,
// den der Server einfriert, ihn erfüllen; benennt jemand eines dieser Felder in `ComputedSettlement` um, ist die
// Typprüfung rot. Was ein Leser daraus macht, hält frozen-leser.test.ts an jeder Fixture fest.
export type FrozenExtract = {
  selfUsedShareCents: number
  statements: {
    tenancyId: string
    tenantName: string
    unitName: string
    prepaymentCents: number
    prepaymentOverridden: boolean
    balanceCents: number
    scope?: string
    rows: { costItemId: string; totalCents: number; shareCents: number; kind?: string }[]
  }[]
  landlord: { rows: { costItemId: string; totalCents: number; landlordParts?: { reason: string; cents: number }[] }[] }
  heating?: {
    plantId: string
    period: string
    to: string
    fuel?: {
      carries: { deliveryId: string; period: string; cents: number; totalCents?: number; landlordBorne?: true; bookedCents?: number }[]
      zeroInvoiceIds?: string[]
    }
    stock?: {
      openingSource: string
      opening: FrozenStockValue
      closing: FrozenStockValue
      handover?: FrozenStockValue
    } | null
    self?: { units: { readings: { meterId: string; boundary: string; date: string | null; value: number | null }[] }[] }
  }[]
}
type FrozenStockValue = {
  layers: { label: string; date: string | null; quantity: number; costCents: number | null; emissionsKg: number; co2Cents: number; co2Counted: boolean }[]
}

export type FrozenStamp = { [FROZEN_FORMAT_FIELD]: number; [FROZEN_VERSION_FIELD]: string }

// Beim Abschließen (und Wiederabschließen) an den Stand, der eingefroren wird.
// `version` ist die Programmversion des Servers (`APP_VERSION` aus version.ts, an der Route gereicht).
export function stampFrozen<T extends FrozenExtract>(settlement: T, version: string): T & FrozenStamp {
  return { ...settlement, [FROZEN_FORMAT_FIELD]: FROZEN_FORMAT, [FROZEN_VERSION_FIELD]: version }
}

// Das Format eines gespeicherten Stands: 0 ohne Kennung (vor #759). Eine Kennung, die keine ganze Zahl ab 1 ist, gilt
// als unbekannt (`null`), denn lesen lässt sich nur, was man kennt.
export function frozenFormatOf(raw: unknown): number | null {
  if (raw === null || typeof raw !== 'object' || !Object.hasOwn(raw, FROZEN_FORMAT_FIELD)) return 0
  const format: unknown = Reflect.get(raw, FROZEN_FORMAT_FIELD)
  return typeof format === 'number' && Number.isSafeInteger(format) && format >= 1 ? format : null
}

export function frozenVersionOf(raw: unknown): string | null {
  const version: unknown = raw !== null && typeof raw === 'object' ? Reflect.get(raw, FROZEN_VERSION_FIELD) : undefined
  return typeof version === 'string' ? version : null
}

// Ein Stand aus einer neueren Version. 503 wie jede Datenroute ohne lesbaren Bestand (db/CLAUDE.md, „Beim Start“): Mit
// einem Stand zu rechnen, dessen Felder man nicht kennt, ergäbe eine stimmig aussehende, falsche Zahl.
export class NewerFrozenFormat extends Error {
  status = 503 as const
  format: number | null
  version: string | null
  constructor(format: number | null, version: string | null) {
    super(
      `Eine abgeschlossene Abrechnung in diesem Datenbestand stammt aus einer neueren Version von Mietfuchs` +
        `${version ? ` (${version})` : ''} und ist in einem Format gespeichert, das diese Version nicht kennt. ` +
        'Mietfuchs rechnet deshalb nicht mit ihr, damit keine falsche Zahl entsteht; geändert wurde nichts. Bitte benutzen Sie ' +
        'wieder die neuere Fassung. Wollen Sie bewusst bei dieser Version bleiben, spielen Sie ein Backup von vor dem Wechsel zurück.',
    )
    this.format = format
    this.version = version
  }
}

// **Die eine Stelle, durch die jeder Leser des gespeicherten Stands geht.** Gibt den Stand als Objekt zurück (`null`,
// wenn es keins ist; dann liest jeder Leser „nichts“ wie bisher) und wirft bei einem Format, das dieser Server nicht
// kennt. Ändert ein künftiges Format einen Namen, liest es hier oder im Leser beide.
export function openFrozen(raw: unknown): object | null {
  const format = frozenFormatOf(raw)
  if (format === null || format > FROZEN_FORMAT) throw new NewerFrozenFormat(format, frozenVersionOf(raw))
  return raw !== null && typeof raw === 'object' ? raw : null
}
