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
// nur die Kennung dazu. Format 2 (#316, Umsatzsteuer) trägt zusätzlich `statements[].charge` und `statements[].invoice`;
// ein Stand der Formate 0 und 1 hat sie nicht, und jeder Leser nimmt dann die alten Felder (`chargeOf` in shared/vat.ts).
//
// **Die Kennung steht im JSON des Stands**, nicht in einer eigenen Spalte: Sie gehört zum Archivstück und wandert mit
// ihm, ohne dass jemand daran denken muss (Wiederöffnen verschiebt den Stand in den Verlauf, Backup, Vorversion und
// Rücksprung tragen ihn als Ganzes, der eingefrorene Eingang schreibt Stände aus einer db.json, die damit von selbst
// Format 0 sind). Eine Spalte bräuchte vier Migrationen samt Datenanweisung und müsste an jeder dieser Stellen mitgezogen
// werden; lesbar ohne JSON zu zerlegen ist sie auch so: `json_extract(settlement, '$.mietfuchsFormat')`. Der Export
// (settlementExport.ts) nimmt seine Felder einzeln und sieht sie nicht; der Nachdruck in der Oberfläche liest nur, was
// er kennt.

import type { ComputedSettlement } from './calc.ts'
import type { StatementLetter } from '../../shared/types.ts'

// Die Namen der beiden Felder im Stand. Unverwechselbar, damit nie ein Feld der Berechnung so heißt.
export const FROZEN_FORMAT_FIELD = 'mietfuchsFormat'
export const FROZEN_VERSION_FIELD = 'mietfuchsVersion'

// Das Format, das dieser Server schreibt und höchstens liest.
export const FROZEN_FORMAT = 2

// **Jedes Format nach 1 kommt mit einem Migrationsschritt** (`firstStep`, die Marke `tag` aus drizzle/meta/_journal.json;
// Wächter in frozen-format.test.ts). Ein Schritt kann leer sein, er muss nur da sein: Dann erkennt jede ältere Version
// eine Datenbank, in der ein Stand eines neueren Formats liegen kann, an der unbekannten Marke und rührt sie nicht an
// (`unknownSteps`, db/open.ts; beim Wiederherstellen eines Backups und einer Sicherung ebenso), wie jede andere Datei
// aus einer neueren Version. Ohne diese Bindung läse eine ältere Version den neueren Stand still mit den Feldern von
// damals. `openFrozen` wirft dazu für den Fall, dass ein solcher Stand doch hereinkommt.
// `since`: die Version, die das Format einführt. Der Schritt darf in keiner früher veröffentlichten Version stehen, sonst
// kennte ihn eine ältere Version, öffnete die Datei und läse das neue Format doch (K1 der Durchsicht von #759).
export type FrozenFormatEntry = { format: number; firstStep: string | null; since: string | null; what: string }
export const FROZEN_FORMATS: readonly FrozenFormatEntry[] = [
  { format: 1, firstStep: null, since: null, what: 'Kennung und Programmversion im Stand (#759); Gestalt wie Format 0' },
  // #316, Spezifikation 5.7: der erste Schritt des Sammelzweigs der Umsatzsteuer (Art der Einheit, 0127, nach dem Umstellen
  // auf main neu erzeugt, Plan S1-10). Wird die Kette erneut erzeugt, zieht dieser Eintrag mit (frozen-format.test.ts).
  { format: 2, firstStep: '0127_einheit_art', since: '0.22.0', what: 'Umsatzsteuer: charge, invoice, Steuer im Vorrat' },
]

// Was aus dem Stand weiterwirkt, **als Speicherformat** (Format 0 bis 2; Format 2 nur zusätzlich mit Umsatzsteuer): womit spätere Jahre rechnen (Eigenanteil,
// Vermieteranteil je Position, Beträge für den Betriebsstrom, Überträge und Vorrat des Brennstoffs, Endstände der eigenen
// Heizkostenabrechnung, Vorauszahlungen im Mietkonto, Salden für Kaution und Kontoauszug), was „In die Staffel
// übernehmen“ fortschreibt (Betrag, Monat und Teile der Anpassung aus dem Anschreiben, die Sperre bei Fehlern, ob die
// Heizung getrennt abgerechnet wird) und was der Vergleich mit der heutigen Rechnung liest (Salden, Rechtswerte). Dazu die
// obersten Felder, die der Export aus einem Abschluss nimmt (`frozenExportable`).
//
// **Diese Felder sind Speicherformat, kein Abbild des heutigen `ComputedSettlement`.** Sie stehen in Abschlüssen bei
// Nutzern und werden nie umbenannt, ohne `FROZEN_FORMAT` zu erhöhen (mit Migrationsschritt, siehe oben) und den alten
// Namen in den Lesern weiter zu lesen. Der Typ ist bewusst von Hand geschrieben und nicht aus shared/types.ts abgeleitet:
// Abgeleitet wanderte er mit, und die Umbenennung fiele niemandem auf.
//
// **Wie weit der Schutz reicht**: `FROZEN_EXTRACT_COVERED` unten verlangt zur Übersetzungszeit, dass **jeder** Pfad
// dieses Typs, auch jeder optionale und verschachtelte, im Typ des gestempelten Stands (`StoredSettlement`) als Schlüssel
// vorkommt und dort einen Typ hat, der zu diesem passt; ein Pflichtfeld bleibt dort Pflicht (ohne `undefined`), und kein
// Blatt ist `any`. Benennt jemand ein solches Feld in shared/types.ts um oder nimmt
// es weg, übersetzt der Server nicht. Nicht gedeckt ist, ob die Berechnung ein optionales Feld auch **füllt**; das prüft
// frozen-pfade.test.ts an frisch abgeschlossenen Ständen, und was die Leser aus den Ständen veröffentlichter Versionen
// machen, frozen-leser.test.ts. **Bewusst nicht darin** (reine Anzeige): Texte, Rechenweg, Hinweistexte, die übrigen
// Felder der Zeilen und des Heizungsblocks, das Anschreiben außer der Anpassung. Sie druckt der Nachdruck der Oberfläche,
// wie sie stehen; geschützt sind sie über die Fixtures (Abrechnung.nachdruck.test.tsx), nicht über diesen Typ.
export type FrozenExtract = {
  selfUsedShareCents: number
  totalCostsCents: number
  statements: {
    tenancyId: string
    tenantName: string
    unitName: string
    // Zeitraum und Kosten je Mieter: Die Übersicht „Ergebnis je Mieter“ (#773) liest sie
    periodStart: string
    periodEnd: string
    totalShareCents: number
    prepaymentCents: number
    prepaymentOverridden: boolean
    balanceCents: number
    scope?: string
    secondPrepaymentCoversWater?: boolean
    // `inputVatCents` (#316, Umbau nach S1-6e): die Steuer der Zeile, für die Invariante je Lieferung über die Heizperioden
    // (fuel-invariant.test.ts). Ältere Stände haben das Feld nicht, dort gilt die Steuer als nicht bekannt.
    // `category` (#1101, nur additiv): die Kostenart der Zeile; die Auswertung „Betriebskosten je m²“ summiert die Anteile je
    // Kostenart (costPerArea.ts).
    rows: { costItemId: string; category?: string; totalCents: number; shareCents: number; kind?: string; inputVatCents?: number }[]
    // Umsatzsteuer (#316, Format 2, Spezifikation 5.7): was der Mieter trägt und die Steuer im Saldo. Offene Posten und
    // Kontoauszug lesen `balance.vatCents` (`invoiceFactsIn`), die Übersicht „Ergebnis je Mieter“ Kosten, Teile und die
    // Steuer der Vorauszahlungen; spätere Stufen die Steuer der Vorauszahlungen. Ohne Umsatzsteuer fehlt das Feld.
    charge?: {
      costsCents: number
      netCents: number
      exemptCents: number
      outputVatCents: number
      prepayment: { vatCents: number; openVatCents: number }
      balance: { netCents: number; vatCents: number }
    }
    // Die ausgestellte Rechnung (ab S1-7): Offene Posten, Erinnerung und Vergleich nennen die Nummer.
    invoice?: { number: string; eInvoiceFile: string | null }
  }[]
  // `category` und `shareCents` je Zeile (#1101, nur additiv): die Auswertung „Betriebskosten je m²“ (costPerArea.ts).
  landlord: { totalCents: number; rows: { costItemId: string; category?: string; totalCents: number; shareCents?: number; landlordParts?: { reason: string; cents: number }[]; inputVatCents?: number }[] }
  // #1101 (nur additiv): die Verteilbasis nach Wohnfläche der Abrechnungseinheit. Ein Stand von vorher hat sie nicht; die
  // Auswertung „Betriebskosten je m²“ nennt dann kein €/m² und rechnet sie nie aus heutigen Stammdaten nach.
  areaBasisM2?: number
  // Durchsicht #1101 (5, nur additiv): die Einheiten ohne Wohnfläche in dieser Basis
  areaBasisMissingUnits?: string[]
  heating?: {
    plantId: string
    period: string
    to: string
    fuel?: {
      carries: { deliveryId: string; period: string; cents: number; totalCents?: number; landlordBorne?: true; bookedCents?: number; inputVatCents?: number }[]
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
  // Getrennt abgerechnete Heizperioden (Weg d): gelesen wird nur, ob es welche gibt.
  separateHeating?: unknown[]
  suggestionWithoutHeating?: boolean
  // Nur mit getrennter Heizperiode und Heizung im Vorschlag (#1506)
  suggestionIncludesHeating?: true
  // Die Sperre der Übernahme in die Staffel (`blockingErrors`)
  notices?: { code: string; level: string; title: string }[]
  legalBasis?: { values: { id: string; title: string; text: string; value: unknown; validFrom?: string }[] }
  // Mietverhältnisse ohne Abrechnung (#93), mit dem, woraus ihr Grund entsteht (Übersicht „Ergebnis je Mieter“, #773)
  notSettled?: { tenancyId: string; tenantName: string; unitName: string; costModel: string; heatingModel: string; usageConflict?: { prepaymentCents: number } }[]
  // Je Mietverhältnis die Anpassung, die das Anschreiben ankündigt (#317, #704, #712), mit der Vorauszahlung vor ihr (#773:
  // `beforeCents`, `heatingBeforeCents`, nur additiv). `texts`: ob der Baustein der Anpassung im Brief steht (die Übersicht
  // nennt die Anpassung nur dann, wie die Seite Abrechnung); `ended`: das Mietverhältnis ist beendet. `basis` (#316, Stelle
  // 13, nur additiv): netto oder brutto wie die Staffel; die Übernahme in die Staffel sperrt bei der anderen Art.
  // `withheld` (#947, nur additiv): warum die Vorgabe der Vorlage den Vorschlag zurückhielt (Übersicht „Ergebnis je Mieter“).
  letters?: Record<string, {
    adjustment: { newCents: number | null; from?: string | null; heatingCents?: number | null; coversWater?: boolean; beforeCents?: number | null; heatingBeforeCents?: number | null; basis?: 'net' | 'gross'; withheld?: { reason: string; suggestedCents: number; beforeCents: number; minCents: number } }
    texts: { adjustSuggestion: string; adjustCustom: string }
    ended?: true
    // #1013 (nur additiv): die Aufrechnung im Brief; mit dem Versanddatum entstehen daraus die gebundenen Buchungen
    // (letterOffset.ts).
    offset?: { months: { month: string; cents: number }[]; cents: number; creditCents: number; openAfterCents: number }
    // Die Werte der Platzhalter des Anschreibens; im Auszug nur, was ein Leser braucht. #1011 (nur additiv): die
    // Mieternummer, nur mit Nummer; die CSV der Abrechnung liest sie aus dem Stand (`tenantNumberOf` in settlementExport.ts).
    values?: { Mieternummer?: string }
    // #1038 (nur additiv): der Monat der Vorlage für die neue Vorauszahlung, nur wenn er von 2 abweicht; die Sätze zum
    // Versand prüfen gegen ihn (`frozenStepLetters` in prepaymentSteps.ts).
    dates?: { adjustFromMonths?: number }
  }>
  // #1021 (nur additiv): die vorbehaltenen Kostenarten; die Nachberechnung rechnet nur sie.
  reservations?: string[]
}
type FrozenStockValue = {
  // `vatCents` (#316, S1-6d): Steuer im Wert der Schicht; fehlt in Format 0 bis 2 vor S1-6d und ohne Angabe.
  layers: { label: string; date: string | null; quantity: number; costCents: number | null; emissionsKg: number; co2Cents: number; co2Counted: boolean; vatCents?: number }[]
}

// Der Stand, den die Routen einfrieren: das Ergebnis der Berechnung mit dem Anschreiben (index.ts, beide Abschlüsse).
export type StoredSettlement = ComputedSettlement & { letters: Record<string, StatementLetter>; reservations?: string[] }

// ---------- Typprüfung: jeder Pfad von FrozenExtract steht in StoredSettlement ----------

type Present<T> = Exclude<T, null | undefined>
type ElementOf<T> = T extends readonly (infer E)[] ? E : never
type Label<K extends string> = string extends K ? '*' : K
// Die Pfade von `E`, die in `S` fehlen oder dort einen unpassenden Typ haben, als Vereinigung von Texten (`never`: keiner).
// Optionale Felder zählen wie Pflichtfelder (`-?`, `Required`); eine Liste wird je Element verglichen, ein Objekt je Feld,
// ein Blatt mit „ist der Typ in S einer, den der Leser annimmt“.
type Mismatch<S, E, P extends string> = 0 extends 1 & S ? `${P} (any)` : [Present<E>] extends [readonly unknown[]]
  ? [Present<S>] extends [readonly unknown[]] ? Mismatch<ElementOf<Present<S>>, ElementOf<Present<E>>, `${P}[]`> : `${P} (keine Liste)`
  : [Present<E>] extends [object] ? (unknown extends Present<E> ? never : [Present<S>] extends [object] ? MissingPaths<Present<S>, Present<E>, `${P}.`> : `${P} (kein Objekt)`)
    : [Present<S>] extends [Present<E>] ? never : `${P} (anderer Typ)`
// Ein Pflichtfeld des Auszugs muss auch im gespeicherten Typ Pflicht sein und darf dort nicht `undefined` zulassen; sonst
// dürfte die Berechnung es weglassen, und der Leser läse still 0 (Nachprüfung von #759).
type OptionalNow<S, E, K extends keyof E & string, P extends string> = {} extends Pick<E, K> ? never
  : K extends keyof S ? ({} extends Pick<S, K> ? `${P}${Label<K>} (optional geworden)` : undefined extends S[K] ? `${P}${Label<K>} (optional geworden)` : never) : never
export type MissingPaths<S, E, P extends string = ''> = {
  [K in keyof E & string]-?: K extends keyof Required<S>
    ? 0 extends 1 & Required<S>[K] ? `${P}${Label<K>} (any)` : OptionalNow<S, E, K, P> | Mismatch<Required<S>[K], E[K], `${P}${Label<K>}`>
    : string extends keyof Required<S> ? Mismatch<Required<S>[string & keyof Required<S>], E[K], `${P}${Label<K>}`> : `${P}${Label<K>} (fehlt)`
}[keyof E & string]

// Übersetzt nur, wenn nichts fehlt; sonst nennt der Fehler die Pfade („Type 'true' is not assignable to type
// '"heating[].fuel (fehlt)"'“). Kein Laufzeitwert hängt daran.
// `Shown` löst die Vereinigung in ihre Texte auf, damit die Meldung die Pfade nennt und nicht den Namen des Typs.
type Shown<T> = T extends string ? `${T}` : never
export const FROZEN_EXTRACT_COVERED: [MissingPaths<StoredSettlement, FrozenExtract>] extends [never] ? true : Shown<MissingPaths<StoredSettlement, FrozenExtract>> = true

// Alle Pfade von FrozenExtract als Texte, für frozen-pfade.test.ts (Laufzeit). `FROZEN_EXTRACT_PATHS` unten muss genau
// diese Liste sein; die Typprüfung darunter sagt, welcher Pfad fehlt oder zu viel ist.
type PathsOf<E, P extends string = ''> = {
  [K in keyof E & string]-?: `${P}${Label<K>}` | ([Present<E[K]>] extends [readonly unknown[]]
    ? (unknown extends ElementOf<Present<E[K]>> ? never : [ElementOf<Present<E[K]>>] extends [object] ? PathsOf<ElementOf<Present<E[K]>>, `${P}${Label<K>}[].`> : never)
    : [Present<E[K]>] extends [object] ? (unknown extends Present<E[K]> ? never : PathsOf<Present<E[K]>, `${P}${Label<K>}.`>) : never)
}[keyof E & string]
export type FrozenExtractPath = PathsOf<FrozenExtract>

export const FROZEN_EXTRACT_PATHS = [
  'selfUsedShareCents', 'totalCostsCents', 'areaBasisM2', 'areaBasisMissingUnits',
  'statements', 'statements[].tenancyId', 'statements[].tenantName', 'statements[].unitName', 'statements[].periodStart', 'statements[].periodEnd', 'statements[].totalShareCents', 'statements[].prepaymentCents',
  'statements[].prepaymentOverridden', 'statements[].balanceCents', 'statements[].scope', 'statements[].secondPrepaymentCoversWater',
  'statements[].rows', 'statements[].rows[].costItemId', 'statements[].rows[].category', 'statements[].rows[].totalCents', 'statements[].rows[].shareCents', 'statements[].rows[].kind', 'statements[].rows[].inputVatCents',
  'statements[].charge', 'statements[].charge.costsCents', 'statements[].charge.netCents', 'statements[].charge.exemptCents', 'statements[].charge.outputVatCents',
  'statements[].charge.prepayment', 'statements[].charge.prepayment.vatCents', 'statements[].charge.prepayment.openVatCents',
  'statements[].charge.balance', 'statements[].charge.balance.netCents', 'statements[].charge.balance.vatCents',
  'statements[].invoice', 'statements[].invoice.number', 'statements[].invoice.eInvoiceFile',
  'landlord', 'landlord.totalCents', 'landlord.rows', 'landlord.rows[].costItemId', 'landlord.rows[].category', 'landlord.rows[].totalCents', 'landlord.rows[].shareCents', 'landlord.rows[].landlordParts',
  'landlord.rows[].landlordParts[].reason', 'landlord.rows[].landlordParts[].cents', 'landlord.rows[].inputVatCents',
  'heating', 'heating[].plantId', 'heating[].period', 'heating[].to',
  'heating[].fuel', 'heating[].fuel.carries', 'heating[].fuel.carries[].deliveryId', 'heating[].fuel.carries[].period', 'heating[].fuel.carries[].cents',
  'heating[].fuel.carries[].totalCents', 'heating[].fuel.carries[].landlordBorne', 'heating[].fuel.carries[].bookedCents', 'heating[].fuel.carries[].inputVatCents', 'heating[].fuel.zeroInvoiceIds',
  'heating[].stock', 'heating[].stock.openingSource', 'heating[].stock.opening', 'heating[].stock.closing', 'heating[].stock.handover',
  ...(['opening', 'closing', 'handover'] as const).flatMap((w) => [`heating[].stock.${w}.layers`, ...(['label', 'date', 'quantity', 'costCents', 'emissionsKg', 'co2Cents', 'co2Counted', 'vatCents'] as const).map((f) => `heating[].stock.${w}.layers[].${f}` as const)] as const),
  'heating[].self', 'heating[].self.units', 'heating[].self.units[].readings', 'heating[].self.units[].readings[].meterId',
  'heating[].self.units[].readings[].boundary', 'heating[].self.units[].readings[].date', 'heating[].self.units[].readings[].value',
  'separateHeating', 'suggestionWithoutHeating', 'suggestionIncludesHeating',
  'notices', 'notices[].code', 'notices[].level', 'notices[].title',
  'legalBasis', 'legalBasis.values', 'legalBasis.values[].id', 'legalBasis.values[].title', 'legalBasis.values[].text', 'legalBasis.values[].value', 'legalBasis.values[].validFrom',
  'notSettled', 'notSettled[].tenancyId', 'notSettled[].tenantName', 'notSettled[].unitName', 'notSettled[].costModel', 'notSettled[].heatingModel', 'notSettled[].usageConflict', 'notSettled[].usageConflict.prepaymentCents',
  'reservations',
  'letters', 'letters.*', 'letters.*.adjustment', 'letters.*.adjustment.newCents', 'letters.*.adjustment.from', 'letters.*.adjustment.heatingCents', 'letters.*.adjustment.coversWater',
  'letters.*.adjustment.beforeCents', 'letters.*.adjustment.heatingBeforeCents', 'letters.*.adjustment.basis',
  'letters.*.adjustment.withheld', 'letters.*.adjustment.withheld.reason', 'letters.*.adjustment.withheld.suggestedCents', 'letters.*.adjustment.withheld.beforeCents', 'letters.*.adjustment.withheld.minCents',
  'letters.*.texts', 'letters.*.texts.adjustSuggestion', 'letters.*.texts.adjustCustom', 'letters.*.ended', 'letters.*.values', 'letters.*.values.Mieternummer',
  'letters.*.dates', 'letters.*.dates.adjustFromMonths',
  'letters.*.offset', 'letters.*.offset.months', 'letters.*.offset.months[].month', 'letters.*.offset.months[].cents', 'letters.*.offset.cents', 'letters.*.offset.creditCents', 'letters.*.offset.openAfterCents',
] as const satisfies readonly FrozenExtractPath[]
export const FROZEN_EXTRACT_PATHS_COMPLETE: [Exclude<FrozenExtractPath, (typeof FROZEN_EXTRACT_PATHS)[number]>] extends [never] ? true : Exclude<FrozenExtractPath, (typeof FROZEN_EXTRACT_PATHS)[number]> = true

export type FrozenStamp = { [FROZEN_FORMAT_FIELD]: number; [FROZEN_VERSION_FIELD]: string }
// Nur `stampFrozen` erzeugt einen Stand dieses Typs (K7 der Durchsicht von #759): `closeSettlement` und
// `closeHeatingSettlement` nehmen nichts anderes, ein Schreiber ohne Stempel übersetzt also nicht. Tests, die bewusst einen
// Stand von vor der Kennung einfügen, nehmen `formatZeroStand` aus server/testing/frozenStands.ts.
declare const storableBrand: unique symbol
export type StorableSettlement = { readonly [storableBrand]: true }

// Beim Abschließen (und Wiederabschließen) an den Stand, der eingefroren wird. Die Routen geben `StoredSettlement` an
// (`stampFrozen<StoredSettlement>(…)`), damit die Typprüfung oben für genau diesen Stand gilt.
// `version` ist die Programmversion des Servers (`APP_VERSION` aus version.ts, an der Route gereicht).
export function stampFrozen<T extends FrozenExtract>(settlement: T, version: string): T & FrozenStamp & StorableSettlement {
  const stamped: T & FrozenStamp = { ...settlement, [FROZEN_FORMAT_FIELD]: FROZEN_FORMAT, [FROZEN_VERSION_FIELD]: version }
  // Die Marke gibt es nur im Typ.
  return stamped as T & FrozenStamp & StorableSettlement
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
