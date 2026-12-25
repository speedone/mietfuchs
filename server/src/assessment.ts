// Die gespeicherte Auswertung eines Belegs (Belegbuchung, #170) als reine Funktionen: was aus
// einer Antwort der KI an Zeilen wird, in welchem Zustand eine Zeile ist und welche Vorschläge die
// Prüfung zu ihr macht. Ohne Datenbank und Netz, damit der Server und die Tests des Browsers
// (client/src/testing/fakeBooking.ts) dieselben Regeln benutzen.
import type {
  AssessmentLine, AssessmentLineState, AssessmentView, BillingPeriod, CostItem, Extraction, LineFields, LineSuggestion, Meter, PeriodKey, PeriodRules, PropertyKind,
  StoredAssessment, StoredAssessmentLine, Unit, VatByRate,
} from '../../shared/types.ts'
import { suggestLabor35aKind } from '../../shared/labor35a.ts'
import { isNotAllocable, isReserveCategory, matchCategory, isFinancingText, unclearCostText } from '../../shared/categories.ts'
import { calendarPeriod, formatDayRange, isCalendarRules, periodContext, periodLabel, periodOfKey } from '../../shared/period.ts'
import { normalizedText, sameCostCandidates } from '../../shared/duplicates.ts'
import { closedHeatingRefusal, closedPeriodNotice, costItemBody, euro, showsTaxUnitField, type CostItemDraft } from '../../shared/costItem.ts'
import { isInvoicePart } from '../../shared/splitPart.ts'
import { compareText } from '../../shared/apportion.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { type BookingPlant, type SettledItem } from '../../shared/heatingPeriod.ts'
import { SPLIT_TIE, splitByService } from './serviceSplit.ts'
import { aiPositionDefaults, aiPositionPreselect, aiRowPreselected, bookingPeriod, bookingTaxYear, categoryAtItem, categoryDeviationPct, chosenOtherPeriod, type HeatingSeason, heatingSeasonOf, informsOnly, invoiceSumCheck, lateHeatingText, lateReceiptOf, plantChoiceText, runningSeasonWay, type LinePlace, offeredToLine, otherPeriodReason, ownPlace, ownServiceText, paidYear, paymentDay, placeLine, receiptBooking, scorePosition, type HeatingContext, serviceSplitOf, splitsBeforeLinking, statedPayment, swapText, unclearService } from '../../shared/assessment.ts'

// Eine Zeile, wie sie aus der KI kommt, noch ohne Nummer und ohne Buchung.
export type NewLine = Pick<StoredAssessmentLine, 'description' | 'category' | 'categoryGuessed' | 'amountCents' | 'labor35aCents' | 'inputVatCents' | 'inputVatByRate' | 'serviceFrom' | 'serviceTo'> & { laborGuessed?: boolean }
// Eine gebuchte Zeile samt dem Beleg, aus dem sie stammt (für die Summenregel über alle Belege).
export type BookedLine = StoredAssessmentLine & { file: string }
// Was eine Buchung an einer Zeile schreibt. Immer vollständig, damit nichts als `undefined` an
// die Datenbank geht (client.ts lehnt das ab).
// Die enthaltene Umsatzsteuer (#316) gehört zum gelesenen Betrag; wer ihn berichtigt, setzt sie auf `null`.
export type LineChange = Pick<StoredAssessmentLine, 'booking' | 'costItemId' | 'dismissed' | 'description' | 'category' | 'amountCents' | 'labor35aCents'>
  & { inputVatCents: number | null; inputVatByRate: VatByRate[] | null }

// Die Regeln, nach denen eine Zeile ihren Zeitraum findet (`placeLine`)
type PlaceRules = { rules: PeriodRules; plants?: readonly BookingPlant[] }
const namesService = (l: Pick<StoredAssessmentLine, 'serviceFrom' | 'serviceTo'>): boolean => Boolean(l.serviceFrom) || Boolean(l.serviceTo)

export function lineState(l: Pick<StoredAssessmentLine, 'costItemId' | 'booking' | 'dismissed'>): AssessmentLineState {
  if (l.costItemId === null) return l.dismissed ? 'dismissed' : 'open'
  return l.booking === 'linked' ? 'linked' : 'created'
}

export const changeOf = (l: StoredAssessmentLine): LineChange => ({
  booking: l.booking, costItemId: l.costItemId, dismissed: l.dismissed, description: l.description,
  category: l.category, amountCents: l.amountCents, labor35aCents: l.labor35aCents,
  inputVatCents: l.inputVatCents ?? null, inputVatByRate: l.inputVatByRate ?? null,
})

// Trägt eine Position eine Gutschrift? Ihr Betrag ist negativ, oder eine negative Zeile hängt an
// ihr (auch wenn ihr Betrag inzwischen von Hand geändert wurde). Eine Gutschrift wird nie mit
// einer Rechnung verrechnet, auch nicht über das Ziel: Mit ihr verknüpft, verschwände sie in der
// Summe und stünde nicht mehr sichtbar auf der Abrechnung. Solche Positionen sind deshalb kein
// Verknüpfungsziel und keine mögliche Doppelung einer Rechnungszeile.
export function carriesCredit(item: Pick<CostItem, 'id' | 'amountCents'>, booked: readonly Pick<BookedLine, 'costItemId' | 'amountCents'>[]): boolean {
  return item.amountCents < 0 || booked.some((l) => l.costItemId === item.id && (l.amountCents ?? 0) < 0)
}

// Die Positionen, unter denen eine Zeile ihre Kandidaten (mögliche Doppelungen und Ziele zum
// Verknüpfen) findet. Für eine Rechnungszeile nur Positionen ohne Gutschrift, für eine Gutschrift
// nur solche mit: Eine Gutschrift wird nie verknüpft, ihre Doppelung ist dieselbe Gutschrift. Die
// Ansicht (`suggestLine`) und die Rückfrage des Planers nehmen beide diese Menge.
export function candidatePool<T extends Pick<CostItem, 'id' | 'amountCents'>>(
  items: readonly T[], amountCents: number | null, booked: readonly Pick<BookedLine, 'costItemId' | 'amountCents'>[],
): T[] {
  const credit = amountCents !== null && amountCents < 0
  return items.filter((i) => carriesCredit(i, booked) === credit)
}

// Die Kandidaten einer Zeile, für die Ansicht (`suggestLine`) und die Rückfrage des Planers
// dieselben: nach der Doppelungsregel (shared/duplicates.ts) aus der Menge `candidatePool`, dazu
// jede Position, an der **dieser Beleg** schon hängt (`attached`), unabhängig von der Kostenart.
// Das ist der nachgereichte Beleg: von Hand per `invoiceFile` an eine Position gehängt, ohne dass
// eine Zeile gebucht ist (Schlussdurchsicht, M3). Ohne diese Regel legte eine Zeile derselben
// Rechnung still eine zweite Position an, wenn ihre Kostenart von der Position abweicht. Als Ziel
// zum Verknüpfen taugen davon nur die aus derselben Menge und demselben Jahr; die Warnung nennt alle.
//
// Zwei weitere Arten, auf dieselbe Weise behandelt (Integrationsdurchsicht des Stapels):
// - `twin`: Positionen, an denen von Hand ein **anderer Beleg mit gleichem Inhalt** hängt (H2).
//   Gleiche Prüfsumme heißt dieselbe Rechnung, gleich welche Kostenart die KI diesmal liest.
// - `own`: die schon aus **diesem** Beleg gebuchten Positionen, aber nur für eine Zeile, die bei
//   einer erneuten Auswertung dazukam (`reassessed`, H1). `withoutBooked` erkennt eine von Hand
//   berichtigte oder anders aufgeteilte Zeile nicht als gebucht; ohne diese Regel stünde sie grün
//   und vorab angehakt da. Für die Zeilen der ersten Auswertung gilt sie nicht: Frischwasser und
//   Abwasser sind zwei Zeilen einer Rechnung, auch wenn eine davon schon gebucht ist.
// `others` sind die Positionen des Objekts ohne die aus dieser Auswertung gebuchten.
export type ReceiptHolders<T> = { attached: T[]; twin: T[]; own: T[] }
export function lineCandidates<T extends CostItem>(
  others: readonly T[],
  a: Pick<StoredAssessment, 'propertyId' | 'year' | 'vendor' | 'file'>,
  line: { category: string; description: string; amountCents: number | null },
  booked: readonly Pick<BookedLine, 'costItemId' | 'amountCents'>[],
  // `target`: der Zeitraum, in den gebucht wird (#208, `bookingPeriod`); fehlt er, der
  // Kalenderzeitraum des Jahres.
  receipt: { own: readonly T[]; twinFiles: readonly string[]; target?: PeriodKey } = { own: [], twinFiles: [] },
): { candidates: T[] } & ReceiptHolders<T> {
  if (a.propertyId === null) return { candidates: [], attached: [], twin: [], own: [] }
  const attached = others.filter((i) => i.invoiceFile === a.file)
  const twin = others.filter((i) => !!i.invoiceFile && i.invoiceFile !== a.file && receipt.twinFiles.includes(i.invoiceFile))
  const own = [...receipt.own]
  const pool = candidatePool(others, line.amountCents, booked)
  const ownPool = candidatePool(own, line.amountCents, booked)
  const target = receipt.target ?? calendarPeriod(a.year)
  // Mit dem Betrag wie in `scorePosition`, sonst rät die Ampel zum Verknüpfen und die Auswahl bietet es nicht an (#1207).
  const same = sameCostCandidates(pool, { propertyId: a.propertyId, period: target, category: line.category, description: line.description, vendor: a.vendor ?? '', amountCents: line.amountCents })
  const extra = [...own.filter((i) => ownPool.includes(i)), ...[...attached, ...twin].filter((i) => pool.includes(i))]
    .filter((i) => i.period === target && !same.includes(i))
  return { candidates: [...extra, ...same], attached, twin, own }
}

export const attachedText = (attached: readonly Pick<CostItem, 'description'>[]): string =>
  `Dieser Beleg hängt schon an ${attached.map((i) => `„${i.description}“`).join(', ')}.`

const quoted = (items: readonly Pick<CostItem, 'description'>[]): string => items.map((i) => `„${i.description}“`).join(', ')

// Die Begründungen zu `ReceiptHolders`, für die Ampel der Ansicht. `nameOf` nennt einen Beleg so,
// wie der Nutzer ihn kennt.
export function holderReasons(h: ReceiptHolders<Pick<CostItem, 'description' | 'invoiceFile'>>, nameOf: (file: string) => string): string[] {
  const out: string[] = []
  if (h.own.length > 0) out.push(`Dieser Beleg ist schon gebucht (an ${quoted(h.own)}). Ist die Zeile darin enthalten, verwerfen Sie sie.`)
  if (h.attached.length > 0) out.push(attachedText(h.attached))
  if (h.twin.length > 0) out.push(twinText(h.twin, nameOf))
  return out
}

export function twinText(twin: readonly Pick<CostItem, 'description' | 'invoiceFile'>[], nameOf: (file: string) => string): string {
  const files = [...new Set(twin.flatMap((i) => (i.invoiceFile ? [i.invoiceFile] : [])))]
  return `Ein Beleg mit gleichem Inhalt (${files.map((f) => `„${nameOf(f)}“`).join(', ')}) hängt schon an ${quoted(twin)}.`
}

// Der Zeitraum, in dem schon Zeilen dieser Auswertung gebucht sind (#985, Durchsicht S3), sonst null. Er bindet das Ziel
// der übrigen (`bookingPeriod`); maßgeblich ist die zuerst gebuchte Zeile, alle hängen im selben Zeitraum.
// Eine Zeile mit eigenem Leistungszeitraum (#1033) bindet die übrigen nicht, sie steht oft in einem anderen Zeitraum.
export function bookedPeriodOf({ rules, plants }: PlaceRules, a: StoredAssessment, lines: readonly Pick<StoredAssessmentLine, 'idx' | 'costItemId' | 'category' | 'serviceFrom' | 'serviceTo'>[], items: readonly Pick<CostItem, 'id' | 'period' | 'category'>[]): PeriodKey | null {
  for (const l of [...lines].sort((x, y) => x.idx - y.idx)) {
    const item = l.costItemId === null ? undefined : items.find((i) => i.id === l.costItemId)
    if (ownPlace(placeLine(rules, plants, { ...a, siblings: lines }, item ? { ...l, category: categoryAtItem(l, item) } : l))) continue
    if (item) return item.period
  }
  return null
}
type BoundAssessment = StoredAssessment & { bookedPeriod: PeriodKey | null; siblings: readonly StoredAssessmentLine[] }
const boundOf = (rules: PlaceRules, record: { assessment: StoredAssessment; lines: readonly StoredAssessmentLine[] }, items: readonly CostItem[]): BoundAssessment =>
  ({ ...record.assessment, bookedPeriod: bookedPeriodOf(rules, record.assessment, record.lines, items), siblings: record.lines })

// Die Positionen, die aus dieser Auswertung gebucht sind. Sie sind für ihre übrigen Zeilen keine
// Doppelung: Frischwasser und Abwasser sind zwei Zeilen einer Rechnung.
// Mit `items` auch alle Teile einer Quelle, an deren Teil eine Zeile hängt (#1027, Durchsicht M1): Die übrigen Teile
// tragen denselben Beleg und sind keine Doppelung, weder in der Ansicht noch im Planer.
export const ownItemIds = (lines: readonly StoredAssessmentLine[], items: readonly Pick<CostItem, 'id' | 'sourceId'>[] = []): string[] => {
  const ids = new Set(lines.flatMap((l) => (l.costItemId ? [l.costItemId] : [])))
  const sources = new Set(items.flatMap((i) => (ids.has(i.id) && i.sourceId ? [i.sourceId] : [])))
  for (const i of items) if (i.sourceId && sources.has(i.sourceId)) ids.add(i.id)
  return [...ids]
}

const toCents = (eur: number | null | undefined): number | null =>
  typeof eur === 'number' && Number.isFinite(eur) ? Math.round(eur * 100) : null

// Die Zeilen einer Antwort. Die Kostenart wird den bekannten zugeordnet, notfalls über die
// Beschreibung; dann ist `categoryGuessed` gesetzt und die Ampel gelb. Ein Betrag, den das Modell
// nicht lesen konnte, bleibt `null` und ist etwas anderes als 0.
export function linesFromExtraction(ex: Extraction): NewLine[] {
  return (ex.positions ?? []).map((p) => {
    const named = matchCategory(p.category || '')
    let category = named
    let categoryGuessed = false
    if (!isReserveCategory(named) && isFinancingText(unclearCostText(p.description))) {
      // Tilgung, Kreditrate und Ähnliches (#1207): bewusst ohne Kostenart, gleich was die KI nennt; der Vermieter wählt.
      // Bei Sanierung, Anwalt oder Makler bleibt die Kostenart der KI stehen, die Ampel nennt den Grund.
      category = ''
    } else if (named === 'Sonstige Betriebskosten') {
      const byDesc = matchCategory(p.description || '')
      if (byDesc !== 'Sonstige Betriebskosten') {
        category = byDesc
        categoryGuessed = byDesc !== ''
      }
    }
    return { description: p.description, category, categoryGuessed, amountCents: toCents(p.amountEur), labor35aCents: toCents(p.labor35aEur) }
  })
}

// Das Jahr aus dem Beleg: bevorzugt der Leistungszeitraum, sonst das Rechnungsdatum.
export function detectedYear(ex: Pick<Extraction, 'periodStart' | 'invoiceDate'>): number | null {
  const src = (ex.periodStart && ex.periodStart.slice(0, 4)) || (ex.invoiceDate && ex.invoiceDate.slice(0, 4)) || ''
  const y = Number(src)
  return Number.isInteger(y) && y > 1990 && y < 2100 ? y : null
}

// Ein Tag als 'JJJJ-MM-TT', den es im Kalender gibt (der 31. Februar nicht).
const isCalendarDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value

// Der Leistungszeitraum aus dem Beleg (#983): beide Tage gültig und in der richtigen Reihenfolge, sonst keiner. Liest die
// Auswertung nur einen Beginn und kein Ende, wird er als `serviceStart` mitgeführt (#1028); er entscheidet dann statt des
// Rechnungsdatums über den Zielzeitraum (`dayOfAssessment` in shared/assessment.ts). Ein Ende allein zählt nicht, und ein
// Ende, das kein Tag ist oder vor dem Beginn liegt, macht auch den Beginn zweifelhaft.
export function serviceOfExtraction(extraction: Pick<Extraction, 'periodStart' | 'periodEnd'>): { serviceFrom: string | null; serviceTo: string | null; serviceStart: string | null } {
  const from = extraction.periodStart
  const to = extraction.periodEnd
  if (isCalendarDay(from) && isCalendarDay(to) && from <= to) return { serviceFrom: from, serviceTo: to, serviceStart: null }
  return { serviceFrom: null, serviceTo: null, serviceStart: isCalendarDay(from) && (to == null || to === '') ? from : null }
}

// Beim erneuten Auswerten: Zeilen, die einer schon gebuchten gleichen (gleicher Betrag und
// gleiche Beschreibung oder Kostenart), kommen nicht noch einmal als offene Zeile dazu. Sonst
// stünde dieselbe Rechnungszeile ein zweites Mal zum Buchen da, und weil Positionen dieser
// Auswertung für ihre eigenen Zeilen keine Doppelung sind, fiele es niemandem auf.
export function withoutBooked(fresh: readonly NewLine[], booked: readonly StoredAssessmentLine[]): NewLine[] {
  const left = [...booked]
  return fresh.filter((l) => {
    // Zwei Zeilen mit verschiedenem Leistungszeitraum sind nicht dieselbe (#1033); eine ohne (vor #1033 gespeichert) passt zu jeder.
    const i = left.findIndex((b) => b.amountCents === l.amountCents && (!namesService(b) || !namesService(l) || ((b.serviceFrom ?? null) === (l.serviceFrom ?? null) && (b.serviceTo ?? null) === (l.serviceTo ?? null))) &&
      (normalizedText(b.description) === normalizedText(l.description) || b.category === l.category))
    if (i < 0) return true
    left.splice(i, 1)
    return false
  })
}

// ---------- Entwurf einer Position aus einer Zeile ----------

// Was aus den Angaben einer Zeile als Kostenposition würde, in der Gestalt der gemeinsamen
// Prüfung (shared/costItem.ts). Der gemerkte Schlüssel gilt nur, solange die Zeile ihn noch
// führt; Wohnungen, die es nicht mehr gibt, fallen heraus, wie bisher im Formular
// (`applyAllocation`). Einzelbeträge hat eine KI-Zeile nie.
export function lineDraft(fields: LineFields, extra: { vendor: string; invoiceFile: string; taxYear?: number | null }, units: readonly Unit[]): CostItemDraft {
  const known = new Set(units.map((u) => u.id))
  // Bei „Nicht umlagefähig“ gilt kein gemerkter Schlüssel: Dort hieße eine Wohnung „betrifft (für die
  // Steuer)“ (#163), und die Zeile zeigt keine; gewählt wird das ausdrücklich (im Formular oder beim Buchen, #932).
  const a = fields.allocation && fields.allocation.key === fields.key && !isNotAllocable(fields.category) ? fields.allocation : null
  // Ausdrücklich beim Buchen gewählt (#932, `taxUnitId`), gespeichert wie im Formular als Direktzuordnung.
  const taxUnit = showsTaxUnitField(fields.category) && fields.taxUnitId && known.has(fields.taxUnitId) ? fields.taxUnitId : null
  return {
    category: fields.category,
    description: fields.description,
    vendor: extra.vendor,
    invoiceFile: extra.invoiceFile,
    amountCents: fields.amountCents,
    labor35aCents: fields.labor35aCents ?? 0,
    ...(fields.labor35aKind === undefined ? {} : { labor35aKind: fields.labor35aKind }),
    key: taxUnit ? 'direct' : fields.key,
    directUnitId: taxUnit ?? (a?.directUnitId && known.has(a.directUnitId) ? a.directUnitId : null),
    meterType: a?.meterType ?? null,
    deviceKind: a?.deviceKind ?? null,
    customShares: Object.fromEntries(Object.entries(a?.customShares ?? {}).filter(([id]) => known.has(id))),
    participants: a?.participantUnitIds ? a.participantUnitIds.filter((id) => known.has(id)) : null,
    external: { measure: a?.externalBasis?.measure ?? 'mea', total: a?.externalBasis?.total ?? null, totalCents: fields.externalTotalCents },
    tenancyAmounts: {},
    selfAmounts: {},
    // Den Leistungszeitraum trägt nur eine geteilte Rechnung (`createSplit` in bookingPlan.ts); das Jahr der Zahlung kommt
    // aus `bookingTaxYear` (Zahlungs- oder Rechnungsdatum).
    serviceFrom: null, serviceTo: null, taxYear: extra.taxYear ?? null, heatingPart: null, heatingTarget: null,
    // Kein Zahlungsdatum (#255 PR 3): Das Rechnungsdatum ist keines, eine Dezember-Rechnung wird oft im Januar bezahlt,
    // und ein „wird am … abgebucht“ auf dem Beleg ist nur eine Ankündigung (BFH VIII B 58/15). Wer bezahlt hat, trägt
    // das Datum an der Position nach; mit #292 belegt es die verknüpfte Abbuchung.
    paidOn: null,
  }
}

// ---------- Vorschläge und Ansicht ----------

// Welche Position ersetzt die Zeile, wenn sie verknüpft wird? Für die Abweichung zum Vorjahr in
// der Ampel. Der vorgesehene Ablauf ist „aus dem Vorjahr übernommen, dann die Rechnung“: Die
// übernommene Position trägt einen geschätzten Betrag ohne Beleg, und die Summenregel des Planers
// (bookingPlan.ts) setzt sie beim Verknüpfen auf die Summe der Zeilen. Der Vergleich muss deshalb
// den Stand **nach** dem Verknüpfen zeigen, sonst zählte er Schätzung und Rechnung zusammen und
// meldete „+103 % gegenüber Vorjahr“ für eine Grundsteuer, die um 3 % gestiegen ist.
// Ersetzt wird nur, was eindeutig ist, denn im Zweifel soll die Abweichung lieber zu hoch
// erscheinen als verschwiegen werden:
// - eine Position derselben Kostenart und desselben Jahres ohne Beleg und ohne gebuchte Zeile
//   (trägt sie einen Beleg oder hängt schon eine Zeile an ihr, käme die Rechnung hinzu);
// - keine mit Einzelbeträgen oder laut Gemeinschaftsabrechnung, die nur im Formular verknüpft
//   werden (`formOnly` der Ansicht);
// - genau eine solche unter den Kandidaten. Bei Restmüll und Biomüll ist offen, welche gemeint ist.
// Eine Gutschrift wird nie verknüpft und ersetzt nichts. Zielen mehrere offene Zeilen auf dieselbe
// Position, rechnen sie in `describeAssessment` gemeinsam.
export function replacedByLinking<T extends CostItem>(
  candidates: readonly T[], line: Pick<StoredAssessmentLine, 'category' | 'amountCents'>, period: PeriodKey,
  booked: readonly Pick<BookedLine, 'costItemId'>[],
  rules: PeriodRules,
): T | null {
  if (line.amountCents === null || line.amountCents <= 0) return null
  // Ein Teil einer aufgeteilten Rechnung ist kein Verknüpfungsziel (Review der Laienprobe, Runde 1).
  const fits = candidates.filter((c) => !isInvoicePart(rules, c) &&
    c.period === period && c.category === line.category && !c.invoiceFile && c.key !== 'amounts' && c.key !== 'external' &&
    !booked.some((l) => l.costItemId === c.id))
  return fits.length === 1 ? fits[0] ?? null : null
}

export type DescribeContext = {
  // Die Positionen des Objekts der Auswertung, alle Jahre, im Zeitraum ihrer Abrechnung (`inSettlementPeriod`)
  items: readonly SettledItem<CostItem>[]
  units: readonly Unit[]
  meters: readonly Meter[]
  propertyKind: PropertyKind | null
  originalName: string
  // Name eines anderen Belegs mit gleichem Inhalt, der schon gebucht ist
  twinOf: string | null
  // Alle anderen Belege mit gleichem Inhalt, Datei → Name (H2: auch von Hand angehängte)
  twinNames: ReadonlyMap<string, string>
  // Alle gebuchten Zeilen (für `carriesCredit`); mit `file` auch, an welcher Position ein Beleg gleichen Inhalts hängt
  // (`sameReceipt`)
  booked: readonly (Pick<BookedLine, 'costItemId' | 'amountCents'> & { file?: string })[]
  // Die Regeln der Zeiträume des Objekts (#208). Pflicht (Durchsicht von #226, M1): Ein vergessener
  // Aufrufer rechnete sonst still im Kalenderjahr.
  rules: PeriodRules
  // Mietverhältnis mit Umsatzsteuer in diesen Tagen (#316), wie beim Planer
  vatTenancyIn?: (from: string, to: string) => boolean
  // Die Heizanlagen des Objekts, wie beim Planer, auch für die Abweichung der Heizkosten zum Vorjahr (#1174). Fehlt die Liste, zählt
  // nur der Zeitraum des Objekts.
  plants?: HeatingContext['plants']
  // Ihre abgeschlossenen getrennten Heizkostenabrechnungen (#1315)
  closedHeating?: readonly { plantId: string; period: PeriodKey }[]
  // Offene Zeilen **anderer** Auswertungen desselben Objekts, die eine Schätzung eindeutig ersetzen
  // (`openTargets`). Sie rechnen mit den eigenen gemeinsam (#170, Abnahme): Kommt die Wasserrechnung
  // in zwei Belegen, ersetzen beide zusammen dieselbe Schätzung.
  peerTargets?: readonly OpenTarget[]
  // Rechnungsnummern anderer Auswertungen (E-Rechnung, #189), um dieselbe Rechnung in einem zweiten Beleg zu erkennen
  // (etwa als ZUGFeRD-PDF und später als anderes PDF). Fehlt die Liste, wird nicht verglichen.
  otherInvoices?: readonly OtherInvoice[]
  // Die abgeschlossenen Zeiträume des Objekts, für den Satz einer geteilten Zeile (#1027)
  closed?: readonly PeriodKey[]
}

export type OtherInvoice = { file: string, vendor: string | null, invoiceNumber: string, invoiceDate: string | null, originalName: string }

export const LABOR_GUESSED = 'Lohnanteil aus der Position übernommen; prüfen Sie, ob der Stundensatz Material enthält.'
const sameVendor = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

// Eine offene Zeile, die beim Verknüpfen genau eine Schätzung ersetzte (`replacedByLinking`).
export type OpenTarget = { assessmentId: string, idx: number, costItemId: string, amountCents: number }

type TargetContext = Pick<DescribeContext, 'items' | 'booked' | 'twinNames' | 'rules' | 'plants'>

// Passt eine Position mit eigener Heizperiode zur Leistung der Zeile (Nachprüfung #1315)? Sonst wird sie nicht angeboten,
// denn der Planer lehnt sie ab. `heating`: wohin die Zeile als Heizkosten käme, auch wenn sie nicht so erkannt ist.
const placeAsHeating = (rules: PeriodRules, plants: DescribeContext['plants'], doc: BoundAssessment, line: StoredAssessmentLine) =>
  placeLine(rules, plants, doc, { ...line, category: HEATING_CATEGORY })
const inSeason = (heating: LinePlace<BoundAssessment>) => (i: SettledItem<CostItem>): boolean =>
  !i.heatingPeriod || !ownPlace(heating) || (i.period === heating.target.key && (!heating.heatingPeriod || i.heatingPeriod === heating.heatingPeriod.key))

// Die Position, die jede offene oder verworfene Zeile beim Verknüpfen ersetzte, nach Zeile.
function targetsOf(record: { assessment: StoredAssessment; lines: readonly StoredAssessmentLine[] }, ctx: TargetContext, openOnly = false): Map<number, CostItem | null> {
  const doc = boundOf(ctx, record, ctx.items)
  const own = new Set(ownItemIds(record.lines, ctx.items))
  const others = ctx.items.filter((i) => !own.has(i.id))
  const ownItems = ctx.items.filter((i) => own.has(i.id))
  return new Map(record.lines.filter((l) => lineState(l) === 'open' || (!openOnly && lineState(l) === 'dismissed')).map((l) => {
    const { a, target: { key: target } } = placeLine(ctx.rules, ctx.plants, doc, l)
    // Eine nach Tagen geteilte Zeile wird nie verknüpft (#1027) und ersetzt deshalb nichts.
    if (serviceSplitOf(ctx.rules, a, l.category) !== null) return [l.idx, null] as const
    const { candidates } = lineCandidates(others, a, l, ctx.booked, { own: l.reassessed ? ownItems : [], twinFiles: [...ctx.twinNames.keys()], target })
    return [l.idx, replacedByLinking(candidates.filter(inSeason(placeAsHeating(ctx.rules, ctx.plants, doc, l))), l, target, ctx.booked, ctx.rules)] as const
  }))
}

// Die offenen Zeilen einer Auswertung mit eindeutigem Ziel, für `peerTargets` der anderen.
// Verworfene zählen nicht mit, sie werden nie verknüpft.
export function openTargets(record: { assessment: StoredAssessment; lines: readonly StoredAssessmentLine[] }, ctx: TargetContext): OpenTarget[] {
  // Nur die offenen Zeilen prüfen: Die Kandidatensuche ist der teure Teil, und verworfene zählen nicht.
  const targets = targetsOf(record, ctx, true)
  return record.lines.flatMap((l) => {
    const target = targets.get(l.idx)
    return lineState(l) === 'open' && target
      ? [{ assessmentId: record.assessment.id, idx: l.idx, costItemId: target.id, amountCents: l.amountCents ?? 0 }]
      : []
  })
}

// Der Vorschlag zu einer offenen oder verworfenen Zeile: Schlüssel aus dem Vorjahr, Kandidaten
// nach der Doppelungsregel, Ampel und ob die Zeile vorab angehakt ist. Dieselben Regeln wie
// bisher in der Schnellerfassung, jetzt für alle drei Wege.
function suggestLine(line: StoredAssessmentLine, bound: BoundAssessment, others: readonly CostItem[], ownItems: readonly SettledItem<CostItem>[], ctx: DescribeContext, deviation: { amountCents: number, replacedCents: number }, choice: boolean): LineSuggestion {
  const rules = ctx.rules
  // Wohin die Zeile bucht, mit ihrem eigenen Leistungszeitraum, wenn die Rechnung einen nennt (#1033)
  const place = placeLine(rules, ctx.plants, bound, line)
  const { a, target } = place
  const doc = receiptBooking(bound)
  const vendor = a.vendor ?? ''
  const at = periodContext(rules, target)
  const defaults = aiPositionDefaults(line.category, ctx.units, ctx.meters, { items: ctx.items, year: a.year, at, propertyKind: ctx.propertyKind }, line.description)
  // Art der Arbeitskosten (#698) nach Kostenart und Bezeichnung, nie vom Modell. Ist schon die Kostenart geraten, bleibt sie
  // offen: Ein geratener Vorschlag ist nie vorausgewählt.
  const laborKind = (line.labor35aCents ?? 0) > 0 && !line.categoryGuessed ? suggestLabor35aKind(line.category, line.description) : null
  const fields: LineFields = {
    description: line.description, category: line.category, amountCents: line.amountCents, labor35aCents: line.labor35aCents,
    ...(laborKind === null ? {} : { labor35aKind: laborKind }),
    key: defaults.key, allocation: defaults.allocation, externalTotalCents: null,
  }
  const asHeating = placeAsHeating(rules, ctx.plants, bound, line)
  // Allgemeinstrom gehört nicht zu den Heizkosten (Geldprüfung #1315): Die Heizposition ist für ihn kein Ziel
  const fits = (i: SettledItem<CostItem>): boolean => inSeason(asHeating)(i) && offeredToLine(line, i, ctx.plants)
  const pool = candidatePool(others, line.amountCents, ctx.booked).filter(fits)
  const { candidates: atTarget, ...holders } = lineCandidates(others, a, line, ctx.booked, { own: line.reassessed ? ownItems : [], twinFiles: [...ctx.twinNames.keys()], target: target.key })
  // Wird die Zeile nach Tagen geteilt (#1027, Durchsicht S3), zählen die Positionen in jedem Zeitraum eines Teils.
  const splitPeriods = serviceSplitOf(rules, a, line.category)?.map((p) => p.key) ?? null
  const dated = splitPeriods === null ? atTarget : [...new Set(splitPeriods.flatMap((key) =>
    key === target.key ? atTarget : lineCandidates(others, a, line, ctx.booked, { own: [], twinFiles: [...ctx.twinNames.keys()], target: key }).candidates))]
  // Positionen im gewählten Zeitraum, wenn nur das Rechnungsdatum woandershin bucht (#985, Durchsicht S1): hinter denen
  // des Datumszeitraums, nie vorgewählt (die Zeile ist gelb); Verknüpfen damit macht ihn zum Ziel (`planBooking`).
  const chosen = chosenOtherPeriod(rules, a, target)
  const asChosen = chosen === null ? [] : lineCandidates(others, a, line, ctx.booked, { own: [], twinFiles: [...ctx.twinNames.keys()], target: chosen.key }).candidates
  const candidates = [...dated, ...asChosen.filter((c) => !dated.includes(c))].filter(fits)
  const amount = line.amountCents ?? 0
  // Eine geteilte Zeile kommt nur mit ihrem Teil in den Zielzeitraum; die Abweichung zum Vorjahr rechnet mit ihm.
  const partInTarget = splitPeriods === null || !a.serviceFrom || !a.serviceTo ? null
    : splitByService(rules, { id: SPLIT_TIE, description: line.description, amountCents: amount, serviceFrom: a.serviceFrom, serviceTo: a.serviceTo }).find((p) => p.period.key === target.key)?.amountCents ?? null
  const score = scorePosition({
    category: line.category, description: line.description, amountCents: amount, labor35aCents: line.labor35aCents ?? 0,
    matchedByDesc: line.categoryGuessed, vendor, targetYear: a.year,
    // Das Jahr eines angegebenen Zahlungsdatums widerspricht dem Beleg nicht: Danach wurde gefragt (#1033).
    detectedYear: a.detectedYear !== null && statedPayment(a) !== null ? a.year : a.detectedYear, targetPeriod: target.key, existingItems: pool,
    ...(splitPeriods !== null ? { splitPeriods } : {}),
    priorYearDeviationPct: categoryDeviationPct(ctx.items, line.category, at, partInTarget ?? deviation.amountCents, deviation.replacedCents, { rules, plants: ctx.plants ?? [] }),
  })
  // Gelb, wenn nicht in den gewählten Zeitraum gebucht wird; Regel und Satz in `otherPeriodReason` (shared/assessment.ts).
  // Wird die Zeile nach Tagen geteilt (#1027), sagt der Satz das mit den Teilen; gelb ist sie dann immer und nie vorab
  // angehakt, denn ein Teil kommt in einen anderen als den gewählten Zeitraum, und gebucht wird nie ungesehen dorthin.
  const split = splitReason(rules, a, line, ctx.closed ?? [], place.by === 'line', choice)
  const otherReason = split ?? (ownPlace(place) ? ownServiceElsewhere(rules, doc, place, choice && line.category !== HEATING_CATEGORY) : otherPeriodReason(rules, a, target))
  // Teilte der Zeitraum des Belegs die Zeile, ihr eigener aber nicht, sagt sie, warum (#1033), auch wenn sie grün ist.
  const whole = ownPlace(place) && !place.spans && otherReason === null && serviceSplitOf(rules, doc, line.category) !== null ? ownServiceText(place) : null
  // Geht sie allein in einen abgeschlossenen Zeitraum, sagt es schon der Vorschlag; zum Zeitraum des Belegs steht der Hinweis an der Karte.
  const closed = ownPlace(place) && split === null && target.key !== bookingPeriod(rules, doc).key && (ctx.closed ?? []).includes(target.key) ? closedPeriodNotice(periodLabel(target)) : null
  // Heizleistung über mehrere Heizperioden: immer gelb und nie vorab angehakt, auch wenn das Ziel das gewählte ist
  const spanning = (place.spans || place.instalment) && !(otherReason ?? '').startsWith(ownServiceText(place)) ? ownServiceText(place) : null
  const swapped = swapText(place)
  const heat = line.category === HEATING_CATEGORY ? heatingSeasonOf(rules, ctx.plants, place) : null
  const closedSeason = closedSeasonOf(ctx.closedHeating, heat, place.heatingPeriod)
  const lateReceipt = lateReceiptOf(rules, ctx.plants, place, line)
  const late = closedSeason === null ? lateHeatingText(lateReceipt) : null
  const plantChoice = plantChoiceText(heat, target)
  const unclear = (place.by === 'receipt' || (place.by === 'heating' && !place.heatingPeriod)) && a.detectedYear === a.year ? unclearService(line) : null
  const built = costItemBody(lineDraft(fields, { vendor, invoiceFile: a.file, taxYear: bookingTaxYear(target, a) }, ctx.units), ctx.units, target.key)
  const problem = 'error' in built ? built.error : null
  let level = score.level
  const reasons = [...score.reasons]
  if (otherReason !== null) {
    if (level === 'gruen') level = 'gelb'
    reasons.push(otherReason)
  }
  if (whole !== null) reasons.push(whole)
  for (const reason of [spanning, swapped, plantChoice, late, closed, unclear]) if (reason !== null) {
    if (level === 'gruen') level = 'gelb'
    reasons.push(reason)
  }
  if (closedSeason !== null) {
    level = 'rot'
    reasons.push(closedHeatingRefusal(periodLabel(closedSeason), periodLabel(target), runningSeasonWay(lateReceipt)))
  }
  const held = holderReasons(holders, (f) => ctx.twinNames.get(f) ?? f)
  if (held.length > 0) {
    level = 'rot'
    reasons.push(...held)
  }
  if (problem !== null) {
    level = 'rot'
    reasons.push(`Nicht übernehmbar: ${problem}`)
  } else if (!aiPositionPreselect(defaults) && level === 'gruen') {
    // Gemerkter Schlüssel nur für einzelne Wohnungen (Durchsicht zu #141): nie grün.
    level = 'gelb'
    reasons.push('Schlüssel aus dem Vorjahr nur für einzelne Wohnungen, bitte prüfen')
  }
  if (ctx.twinOf !== null) {
    level = 'rot'
    reasons.push(`gleicher Inhalt wie „${ctx.twinOf}“ - dieser Beleg ist schon gebucht`)
  }
  // E-Rechnung (#189): Was check.ts notiert hat, sieht der Vermieter vor dem Buchen, nie ungesehen. Rot macht jede
  // Notiz, die einen Betrag in Frage stellt oder vor einer zweiten Buchung warnt. Eine, die nur informiert (`informsOnly`,
  // bezahlte Abschläge), macht nicht rot, aber gelb und nie vorab angehakt (Durchsicht): Sind die Abschläge schon einzeln
  // gebucht (in einem anderen Zeitraum oder unter anderer Kostenart warnt kein Kandidat), zählten sie sonst doppelt.
  const doubts = a.eInvoiceNotes.filter((n) => !informsOnly(n))
  const info = a.eInvoiceNotes.filter(informsOnly)
  if (info.length > 0) {
    if (level === 'gruen') level = 'gelb'
    reasons.push(...info)
  }
  if (doubts.length > 0) {
    level = 'rot'
    reasons.push(...doubts)
  }
  const twinInvoice = a.invoiceNumber === null ? undefined
    // Dieselbe Rechnung: gleiche Nummer, gleicher Steller und, wo beide eines tragen, gleiches Rechnungsdatum (manche
    // Steller vergeben Nummern jedes Jahr neu). Welche Auswertungen in Frage kommen (nur frühere), wählt der Aufrufer.
    : (ctx.otherInvoices ?? []).find((o) => o.file !== a.file && o.invoiceNumber === a.invoiceNumber && sameVendor(o.vendor, a.vendor)
      // Das Rechnungsdatum des Belegs, nicht das Zahlungsdatum, nach dem er bucht (`receiptBooking`)
      && (o.invoiceDate === null || bound.invoiceDate === null || o.invoiceDate === bound.invoiceDate))
  if (twinInvoice) {
    level = 'rot'
    reasons.push(`Rechnung Nr. ${a.invoiceNumber} von ${a.vendor ?? 'demselben Steller'} ist schon ausgewertet (Beleg „${twinInvoice.originalName}“)`)
  }
  // Der §35a-Anteil ist nur aus der Art der Position vorgeschlagen (eInvoice/toRaw.ts): nie grün, nie vorab angehakt.
  if (line.laborGuessed) {
    if (level === 'gruen') level = 'gelb'
    reasons.push(LABOR_GUESSED)
  }
  // Eine Rechnung mit vielen Zeilen als eine Position (Systemprüfung): Die aus dieser Auswertung gebuchten Positionen sind
  // für die übrigen Zeilen keine Doppelung (oben), aber Ziele zum Verknüpfen; der Planer nimmt das ohne Rückfrage an und
  // die Summenregel addiert. Angeboten wird nur, was er auch annimmt: derselbe Zeitraum, keine Gutschrift auf einer der
  // beiden Seiten, kein Betrag, der an weiteren Angaben hängt, kein Teil einer aufgeteilten Rechnung, keine Position, an
  // der schon ein Beleg gleichen Inhalts gebucht ist. Bei einer erneut
  // ausgewerteten Zeile sind dieselben Positionen schon Kandidaten (rot, mit Rückfrage) und stehen hier nicht noch einmal.
  // Zu Teilen, die dieser Beleg schon geteilt angelegt hat (#1027, gleicher Leistungszeitraum, `receiptSourceOf` in
  // bookingPlan.ts), addiert sich eine Zeile über die Summenregel aller Teile.
  // Durchsicht M2: Ein Teil, den dieser Beleg geteilt angelegt hat, nimmt jede Zeile auf. Eine ungeteilte Position
  // dieses Belegs nur eine Zeile, die selbst nicht geteilt würde (Durchsicht N1: sonst fiele die Teilung still weg).
  const ownPart = (i: CostItem): boolean =>
    (i.sourceId !== undefined && i.serviceFrom === a.serviceFrom && i.serviceTo === a.serviceTo) || (!splitsBeforeLinking(rules, line, i, a) && !isInvoicePart(rules, i))
  const sameReceipt = line.reassessed || (line.amountCents !== null && line.amountCents < 0) ? [] : ownItems.filter((i) =>
    // Eine Heizposition nach der Heizperiode der Zeile, auch wenn die Zeile nicht als Heizung erkannt ist (Nachprüfung #1315)
    i.period === (i.category === HEATING_CATEGORY ? asHeating : place).target.key && fits(i) && !carriesCredit(i, ctx.booked) && i.key !== 'amounts' && i.key !== 'external' && ownPart(i) &&
    !ctx.booked.some((l) => l.costItemId === i.id && l.file !== undefined && ctx.twinNames.has(l.file)))
  // Wechsel zwischen Heizung und kalten Kosten beim Verknüpfen (Durchsicht N2): Ampel und Vorwahl stufen nur ab, wenn
  // die vorgeschlagene Aktion das Verknüpfen mit einem Ziel der anderen Art ist. Die Ansicht schlägt nur das Anlegen vor
  // (vorgewählt) oder nichts, nie das Verknüpfen; ein solches Ziel unter `sameReceipt` ändert hier also nichts (zweite
  // Gegenprüfung: sonst fiele etwa Wasser neben angelegtem Gas aus „Alle grünen übernehmen“). Gefragt wird in der
  // Vorschau, wenn wirklich verknüpft wird (`planBooking`, `heatingSwitchText`).
  return {
    fields,
    candidates: candidates.map((c) => ({
      id: c.id, description: c.description, amountCents: c.amountCents, invoiceFile: c.invoiceFile ?? null, key: c.key,
      // Auch ein Teil einer aufgeteilten Rechnung wird nur geöffnet, nicht verknüpft (Review, Runde 1).
      // Eine nach Tagen geteilte Zeile wird nie verknüpft (#1027, `planBooking`).
      formOnly: c.key === 'amounts' || c.key === 'external' || isInvoicePart(rules, c) || split !== null,
      part: isInvoicePart(rules, c),
      ...(split !== null ? { splitLine: true } : {}),
      ...(c.labor35aKind === undefined && !ctx.booked.some((l) => l.costItemId === c.id) ? { laborKindOpen: true } : {}),
    })),
    sameReceipt: sameReceipt.map((c) => ({ id: c.id, description: c.description, amountCents: c.amountCents, invoiceFile: c.invoiceFile ?? null, key: c.key, formOnly: false })),
    level,
    reasons,
    preselected: ctx.twinOf === null && otherReason === null && closed === null && unclear === null && spanning === null && swapped === null && plantChoice === null && late === null && closedSeason === null && !line.laborGuessed && info.length === 0 && aiRowPreselected({ category: line.category, preselect: aiPositionPreselect(defaults), problem, level, candidates }),
  }
}

// Die abgeschlossene getrennte Heizkostenabrechnung, in die eine neue Heizposition gehörte (#1315), sonst null. Ist nach einem Wechsel
// offen, in welche von zweien sie kommt, genügt eine abgeschlossene. Dieselbe Regel für Karte und Planer.
// Bei mehreren Anlagen nebeneinander erst, wenn diese Heizperiode an jeder abgeschlossen ist.
export function closedSeasonOf(closed: DescribeContext['closedHeating'], at: HeatingSeason | null, ofService?: BillingPeriod): BillingPeriod | null {
  const isClosed = (plantId: string, h: BillingPeriod): boolean => (closed ?? []).some((c) => c.plantId === plantId && c.period === h.key)
  if (at?.parallel) return ofService && at.parallel.every((p) => isClosed(p.plantId, ofService)) ? ofService : null
  if (at === null || at.plant === null) return null
  const { plantId } = at.plant
  return (at.season ? [at.season] : at.ending).find((h) => isClosed(plantId, h)) ?? null
}

// Der Grund für Gelb, wenn eine Zeile mit eigenem Leistungszeitraum (#1033) nicht dorthin kommt, wohin der Beleg oder die
// Wahl des Nutzers zeigt (eine Nachberechnung aus dem Vorjahr): Gebucht wird nie ungesehen in einen anderen Zeitraum.
function ownServiceElsewhere(rules: PeriodRules, doc: BoundAssessment, place: LinePlace<BoundAssessment>, choice: boolean): string | null {
  const { target } = place
  // Kommt sie dorthin, wohin auch der Beleg bucht, gilt dessen Satz.
  if (bookingPeriod(rules, doc).key === target.key) return otherPeriodReason(rules, doc, target)
  if (doc.requestedPeriod === target.key) return null
  return `${ownServiceText(place)}. ${choice ? 'Rechnen Sie nach Zahlung ab, wählen Sie oben „nach Zahlung“' : 'Gehört sie woandershin, verwerfen Sie die Zeile und erfassen Sie sie unter Kosten'}`
}

// Der Satz zu einer Zeile, die das Buchen nach Tagen teilt (#1027), mit den Teilen, wie die Vorschau sie bucht
// (`splitByService` mit dem Schlüssel des Formulars), oder null.
// Ohne gelesenen Betrag nennt er nur die Zeiträume (kein „0,00 €“); einen Teil in einem abgeschlossenen Zeitraum nennt er
// mit. Ein berichtigter Betrag oder eine andere Kostenart zählen erst in der Vorschau, die mit den Angaben der Karte rechnet.
// Der Ausweg für die Abrechnung nach Zahlung steht dabei (Durchsicht S5), solange die Karte die Wahl anbietet (`choice`).
// Hängen schon Zeilen dieses Belegs an einem Teil außerhalb des gewählten Zeitraums (etwa nach dem Löschen eines Teils,
// Durchsicht S2b), nennt er ihn: Dort hängt dann auch diese Zeile.
// `own`: Der Leistungszeitraum ist der der Zeile, nicht der des Belegs (#1033).
function splitReason(rules: PeriodRules, a: BoundAssessment, line: StoredAssessmentLine, closed: readonly PeriodKey[], own: boolean, choice: boolean): string | null {
  if (serviceSplitOf(rules, a, line.category) === null || !a.serviceFrom || !a.serviceTo) return null
  const parts = splitByService(rules, { id: SPLIT_TIE, description: line.description, amountCents: line.amountCents ?? 0, serviceFrom: a.serviceFrom, serviceTo: a.serviceTo })
  const shown = parts.map((p) => (line.amountCents === null ? periodLabel(p.period) : `${periodLabel(p.period)}: ${euro(p.amountCents)}`)).join(', ')
  const closedParts = parts.filter((p) => closed.includes(p.period.key)).map((p) => periodLabel(p.period))
  const bound = a.bookedPeriod === null ? null : periodOfKey(rules, a.bookedPeriod)
  return `Leistungszeitraum ${own ? 'dieser Zeile ' : ''}${formatDayRange(a.serviceFrom, a.serviceTo)} reicht über ${parts.length} Abrechnungszeiträume - wird nach Tagen geteilt: ${shown}` +
    (closedParts.length > 0 ? `. Abgeschlossen ist ${closedParts.join(', ')}; die Abrechnung dort bleibt eingefroren` : '') +
    (bound !== null && bound.key !== a.requestedPeriod ? `. Zeilen dieses Belegs hängen am Teil in ${periodLabel(bound)}; diese Zeile hängt dann auch dort` : '') +
    (choice ? '. Wer nach Zahlung abrechnet, wählt oben „nach Zahlung“; dann wird nicht geteilt' : '')
}

// Die Teile der Quelle, an deren Teil eine gebuchte Zeile hängt (#1027, Durchsicht S4), der Reihe nach; bei mehr als
// einem, oder wenn Teile gelöscht sind (`partsDeleted`). Dann zeigt die Ansicht den übrigen Teil statt des Betrags der
// Zeile, der nicht mehr in den Kosten steht. Gelöscht heißt (zweite Gegenprüfung): Einem Zeitraum des Leistungszeitraums
// fehlt ein Teil, obwohl die Teilung der Summe nach Tagen ihm einen Betrag gäbe. Die bloße Zahl der Zeiträume zählt nicht:
// Zwei Teile im selben Zeitraum (je Jahr der Zahlung) verdeckten sonst einen gelöschten, und einen Zeitraum ohne Anteil
// darf es ohne Teil geben. Ob ein Teil gelöscht wurde, hält die Datenbank nicht fest; das ist die vorsichtige Lesart.
function partsOf(costItemId: string | null, ctx: DescribeContext): Pick<AssessmentLine, 'itemParts' | 'partsDeleted'> {
  const item = costItemId ? ctx.items.find((i) => i.id === costItemId) : undefined
  if (!item?.sourceId) return {}
  const parts = ctx.items.filter((i) => i.sourceId === item.sourceId).sort((x, y) => compareText(x.period, y.period))
  const deleted = item.serviceFrom !== undefined && item.serviceTo !== undefined && splitByService(ctx.rules, {
    id: SPLIT_TIE, description: item.description, amountCents: parts.reduce((sum, p) => sum + p.amountCents, 0), serviceFrom: item.serviceFrom, serviceTo: item.serviceTo,
  }).some((share) => share.amountCents !== 0 && !parts.some((p) => p.period === share.period.key))
  if (parts.length < 2 && !deleted) return {}
  return { itemParts: parts.map((p) => {
    const period = periodOfKey(ctx.rules, p.period)
    return { id: p.id, description: p.description, amountCents: p.amountCents, periodLabel: period ? periodLabel(period) : p.period }
  }), ...(deleted ? { partsDeleted: true as const } : {}) }
}

// Kommen alle Zeilen als Heizkosten in dieselbe eigene Heizperiode (#1315)? Dann diese und der Zeitraum, in dem sie abgerechnet
// wird, sonst null. Ohne Leistungszeitraum ist es die, die im Zielzeitraum endet, wie beim Buchen (`planBooking`).
function heatingHomeOf(
  lines: readonly StoredAssessmentLine[], placeOf: (l: StoredAssessmentLine) => LinePlace<BoundAssessment>, { rules, plants }: PlaceRules,
): { target: BillingPeriod; heatingPeriod: BillingPeriod } | null {
  if (lines.length === 0 || lines.some((l) => l.category !== HEATING_CATEGORY)) return null
  const homes = lines.map((l) => {
    const p = placeOf(l)
    return { target: p.target, heatingPeriod: p.heatingPeriod ?? heatingSeasonOf(rules, plants, p).season }
  })
  const [first] = homes
  if (!first?.heatingPeriod || homes.some((h) => h.heatingPeriod?.key !== first.heatingPeriod?.key)) return null
  return { target: first.target, heatingPeriod: first.heatingPeriod }
}

export function describeAssessment(record: { assessment: StoredAssessment; lines: readonly StoredAssessmentLine[] }, ctx: DescribeContext): AssessmentView {
  const bound = boundOf(ctx, record, ctx.items)
  const a = receiptBooking(bound)
  const own = new Set(ownItemIds(record.lines, ctx.items))
  const others = ctx.items.filter((i) => !own.has(i.id))
  const ownItems = ctx.items.filter((i) => own.has(i.id))
  // Die Position, die jede offene oder verworfene Zeile beim Verknüpfen ersetzte (`replacedByLinking`).
  // Zielen mehrere **offene** Zeilen auf dieselbe Schätzung, rechnen sie gemeinsam (Abnahme B2):
  // Verknüpft man sie, setzt die Summenregel die Schätzung auf die Summe dieser Zeilen. Die
  // Abweichung ist deshalb für alle dieselbe Zahl, (Summe der Kostenart − Schätzung + Summe der
  // Zeilen) gegen das Vorjahr. Jede Zeile für sich neben der Schätzung zeigte zu viel (Wasser 700 €
  // und 800 € gegen eine Schätzung von 1.500 € bei 1.400 € im Vorjahr: +57 % und +64 % statt +7 %),
  // jede für sich an Stelle der Schätzung zu wenig (700 € und 700 € gegen 700 €: 0 % statt +100 %).
  // Dasselbe über Belege hinweg (`peerTargets`): Kommen die 700 € und die 800 € in zwei Belegen,
  // rechnen die offenen Zeilen beider Auswertungen gemeinsam.
  const targetOf = targetsOf(record, ctx)
  const peers = (ctx.peerTargets ?? []).filter((p) => p.assessmentId !== a.id)
  const deviationBasis = (l: StoredAssessmentLine): { amountCents: number, replacedCents: number } => {
    const own = l.amountCents ?? 0
    const target = targetOf.get(l.idx)
    if (!target) return { amountCents: own, replacedCents: 0 }
    const together = record.lines.filter((o) => o.idx !== l.idx && lineState(o) === 'open' && targetOf.get(o.idx)?.id === target.id)
    const fromPeers = peers.filter((p) => p.costItemId === target.id).reduce((sum, p) => sum + p.amountCents, 0)
    return { amountCents: own + together.reduce((sum, o) => sum + (o.amountCents ?? 0), 0) + fromPeers, replacedCents: target.amountCents }
  }
  // Wohin jede offene Zeile kommt, sobald eine einen eigenen Leistungszeitraum hat (#1033): Nur Zeilen mit gleicher Angabe
  // lassen sich als eine Position buchen.
  const placeOf = (l: StoredAssessmentLine) => placeLine(ctx.rules, ctx.plants, bound, l)
  const splitOf = (l: StoredAssessmentLine, p: LinePlace<BoundAssessment>) => serviceSplitOf(ctx.rules, p.a, l.category)
  const hasOwn = record.lines.some((l) => ownPlace(placeOf(l)))
  const placedAt = (l: StoredAssessmentLine): Pick<AssessmentLine, 'place' | 'inputVatApplies'> => {
    const p = placeOf(l)
    const split = splitOf(l, p)
    return {
      place: split !== null ? `${p.a.serviceFrom}/${p.a.serviceTo}` : p.target.key,
      ...(ownPlace(p) ? { inputVatApplies: (split ?? [p.target]).some((t) => ctx.vatTenancyIn?.(t.from, t.to) === true) } : {}),
    }
  }
  // „Nach Zahlung“ (#1033): angeboten, solange nichts gebucht ist und eine Zeile dadurch woandershin käme oder nicht
  // geteilt würde. Folgt bloß der ganze Beleg seinem Leistungszeitraum, genügt wie bisher das Jahr der Buchung.
  const payment = bookingPeriod(ctx.rules, receiptBooking({ ...bound, byPayment: true, year: bound.byPayment ? bound.year : paidYear(bound) }))
  const choice = bound.propertyId !== null && record.lines.every((l) => l.costItemId === null) && (bound.byPayment === true || record.lines.some((l) => {
    const p = placeOf(l)
    return lineState(l) === 'open' && l.category !== HEATING_CATEGORY && (splitOf(l, p) !== null || (p.by === 'line' && p.target.key !== payment.key))
  }))
  const lines: AssessmentLine[] = record.lines.map((l) => {
    const state = lineState(l)
    const { assessmentId: _assessmentId, ...rest } = l
    const at = hasOwn && state === 'open' ? placedAt(l) : {}
    return {
      ...rest,
      ...at,
      state,
      itemDescription: l.costItemId ? ctx.items.find((i) => i.id === l.costItemId)?.description ?? null : null,
      ...partsOf(l.costItemId, ctx),
      suggestion: state === 'open' || state === 'dismissed' ? suggestLine(l, bound, others, ownItems, ctx, deviationBasis(l), choice) : null,
    }
  })
  const sum = record.lines.reduce((s, l) => s + (l.amountCents ?? 0), 0)
  const heatingHome = heatingHomeOf(record.lines.filter((l) => lineState(l) !== 'dismissed'), placeOf, ctx)
  const target = heatingHome?.target ?? bookingPeriod(ctx.rules, a)
  // Ein gemischter Beleg (Geldprüfung #1315): Das Jahr der Buchung gilt für die Heizkosten nicht, das sagt die Karte
  const heatingElsewhere = heatingHome ? null : heatingHomeOf(record.lines.filter((l) => l.category === HEATING_CATEGORY && lineState(l) !== 'dismissed'), placeOf, ctx)
  return {
    ...record.assessment, originalName: ctx.originalName, lines, open: lines.some((l) => l.state === 'open'), sumWarning: invoiceSumCheck(sum, a.totalGrossCents),
    targetPeriod: target.key, targetLabel: periodLabel(target),
    ...(choice ? { paymentChoice: {
      active: bound.byPayment === true, label: periodLabel(payment), heating: record.lines.some((l) => l.category === HEATING_CATEGORY),
      ...(isCalendarRules(ctx.rules) ? {} : { paidOn: paymentDay({ ...bound, byPayment: true }) }),
    } } : {}),
    ...(heatingHome ? { heatingPeriodLabel: periodLabel(heatingHome.heatingPeriod) } : {}),
    ...(heatingElsewhere && heatingElsewhere.target.key !== target.key ? { heatingElsewhere: { heatingPeriodLabel: periodLabel(heatingElsewhere.heatingPeriod), targetLabel: periodLabel(heatingElsewhere.target) } } : {}),
  }
}
