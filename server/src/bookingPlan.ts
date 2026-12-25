// Planen einer Buchung (Belegbuchung, #170), als reine Funktion: Aus dem gespeicherten Stand und
// den Entscheidungen des Browsers entstehen die Vorschau und die Liste dessen, was zu schreiben
// ist. Die Vorschau sagt wörtlich, was die Buchung danach tut; db/booking.ts führt genau diese
// Schreibliste aus und nichts anderes.
//
// **Die Summenregel** (Spec, Entscheidung 2): Der Betrag einer Position, an der Zeilen hängen,
// ist die Summe **aller** Zeilen an ihr, über alle Belege, aus dem gespeicherten Stand. Deshalb
// kann keine Zeile doppelt zählen, egal wie oft gebucht wird. Der §35a-Lohnanteil folgt derselben
// Regel; nennt keine Zeile einen, wird ein vorhandener entfernt, und die Vorschau sagt es.
//
// **Eine Zeile, die nicht offen ist, wird nie noch einmal gebucht.** Ist sie genau so gebucht,
// ist das ohne Änderung (Doppelklick, Wiederholung); anders gebucht ist ein Widerspruch.
import type {
  Labor35aKind,
  AssessmentLineState, AssessmentView, BillingPeriod, BookingPreview, CostItem, CostKey, ExternalMeasure, LineDecision, LineFields, MeterType, PeriodKey, PeriodRules, PreviewItem, PreviewProblem, StoredAssessment, StoredAssessmentLine, Unit, VatByRate,
} from '../../shared/types.ts'
import { LABOR_35A_LABELS, readLabor35aKind } from '../../shared/labor35a.ts'
import type { Allocation } from '../../shared/allocation.ts'
import { formatDayRange, isCalendarRules, periodLabel, periodOfKey, startYearOf } from '../../shared/period.ts'
import { amountProblem, closedHeatingRefusal, closedPeriodNotice, costItemBody, euro, showsTaxUnitField, type CostItemBody } from '../../shared/costItem.ts'
import { bookingPeriod, bookingTaxYear, candidateText, categoryAtItem, splitsBeforeLinking, chosenOtherPeriod, heatingSeasonOf, heatingSwitchText, type LinePlace, ownPlace, ownServiceText, lateReceiptOf, paymentDay, placeLine, plantChoiceText, receiptBooking, receiptPaidYear, runningSeasonWay, serviceSplitOf, statedPayment, swapText, unsplitByYear } from '../../shared/assessment.ts'
import { looksLikeRepayment } from '../../shared/categories.ts'
import { sameCostCandidates } from '../../shared/duplicates.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { type BookingPlant, hasOwnRhythm, plantRules, type SettledItem } from '../../shared/heatingPeriod.ts'
import { paymentYear, spansTwoYears } from '../../shared/period.ts'
import { isInvoicePart } from '../../shared/splitPart.ts'
import { compareText } from '../../shared/apportion.ts'
import { allowsPaidOn, tenDayWindow } from '../../shared/paidOn.ts'
import { estgShortPeriodDays, RECURRING_PAYMENT } from '../../shared/law/estg.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { storedOutflowYear } from './outflow.ts'
import { SPLIT_TIE, splitByService, splitInputVatParts } from './serviceSplit.ts'
import { isDeviceKeyKind } from '../../shared/deviceKey.ts'
import { attachedText, bookedPeriodOf, candidatePool, carriesCredit, changeOf, closedSeasonOf, lineCandidates, lineDraft, lineState, ownItemIds, twinText, type BookedLine, type LineChange } from './assessment.ts'

export type PlanInput = {
  assessment: StoredAssessment
  lines: readonly StoredAssessmentLine[]
  // Alle Positionen aller Objekte: Ein Ziel aus einem anderen Objekt soll benannt werden können
  items: readonly SettledItem<CostItem>[]
  // Alle gebuchten Zeilen aller Auswertungen
  booked: readonly BookedLine[]
  // Die Wohnungen des Objekts der Auswertung
  units: readonly Unit[]
  // Andere Belege mit gleichem Inhalt (Prüfsumme)
  twinFiles: readonly string[]
  // Der Name eines Belegs, wie der Nutzer ihn kennt (für Hinweise); fehlt er, gilt der Dateiname
  fileNames: ReadonlyMap<string, string>
  // Abgeschlossene Abrechnungen aller Objekte (Integrationsdurchsicht vor 0.10): Ändert die Buchung
  // den Betrag einer Position in einem solchen Zeitraum, sagt die Vorschau es
  closed: readonly { propertyId: string; period: PeriodKey }[]
  // Abgeschlossene getrennte Heizkostenabrechnungen der Anlagen dieses Objekts (#1315)
  closedHeating?: readonly { plantId: string; period: PeriodKey }[]
  // Die Regeln der Zeiträume des Objekts der Auswertung (#208); Pflicht (Durchsicht von #226, M1).
  rules: PeriodRules
  // Die Heizanlagen des Objekts; fehlen sie, folgt die Heizung dem Objekt. Anlage und Heizperiode einer Heizposition stehen damit
  // schon im Plan (`plantServing`, `heatingSeasonOf`), und das Buchen schreibt genau sie.
  plants?: readonly BookingPlant[]
  // Hat das Objekt ein Mietverhältnis mit Umsatzsteuer in diesen Tagen (#316, `hasVatTenancyIn`)? Nur dann geht die
  // enthaltene Umsatzsteuer der Zeilen (E-Rechnung) an die Position. Fehlt die Angabe, nie.
  vatTenancyIn?: (from: string, to: string) => boolean
}

// Der Zeitraum, in den eine Auswertung bucht (#208, `bookingPeriod`), und die Bezeichnung eines
// Schlüssels nach den Regeln des Objekts.
// Sind schon Zeilen gebucht, bindet ihr Zeitraum (#985, Durchsicht S3, `bookedPeriodOf`).
const boundReceipt = (input: PlanInput) => ({ ...receiptBooking(input.assessment), bookedPeriod: bookedPeriodOf(input, input.assessment, input.lines, input.items) })
const targetOfPlan = (input: PlanInput): BillingPeriod =>
  bookingPeriod(input.rules, boundReceipt(input))
// Verknüpft eine Entscheidung mit einer Position im gewählten Zeitraum, obwohl das Rechnungsdatum woandershin bucht, ist
// das die ausdrückliche Wahl des Nutzers (#985, Durchsicht S1, `chosenOtherPeriod`): Der gewählte Zeitraum wird das Ziel
// des ganzen Plans, damit kein Beleg in zwei Zeiträumen steht; danach hält ihn die Bindung an gebuchte Zeilen.
function targetWithDecisions(input: PlanInput, decisions: readonly LineDecision[]): BillingPeriod {
  const base = targetOfPlan(input)
  const chosen = chosenOtherPeriod(input.rules, boundReceipt(input), base)
  if (chosen === null) return base
  // Eine Zeile mit eigenem Leistungszeitraum (#1033) zieht die übrigen nicht mit.
  const intoChosen = decisions.some((d) => {
    const item = d.action === 'link' ? input.items.find((i) => i.id === d.costItemId && i.propertyId === input.assessment.propertyId && i.period === chosen.key) : undefined
    return item !== undefined &&
      !input.lines.some((l) => l.idx === d.idx && ownPlace(placeLine(input.rules, input.plants, { ...input.assessment, siblings: input.lines }, { ...l, category: categoryAtItem(l, item) })))
  })
  return intoChosen ? chosen : base
}
// Die Heizperiode einer gespeicherten Heizposition, nach den Regeln ihrer Anlage
const seasonLabel = (input: PlanInput, plantId: string | null | undefined, period: PeriodKey): string => {
  const plant = input.plants?.find((x) => x.id === plantId)
  const p = periodOfKey(plant && hasOwnRhythm(plant) ? plantRules(plant, input.rules) : input.rules, period)
  return p ? periodLabel(p) : period
}
// Der Hinweis, wenn sich eine Heizposition einer abgeschlossenen getrennten Heizkostenabrechnung ändert (#1315), sonst null. Eine neue
// lehnt der Plan ab (`closedSeasonOf`).
function closedHeatingNotice(input: PlanInput, category: string, period: PeriodKey, plantId?: string | null): string | null {
  if (category !== HEATING_CATEGORY || !(input.closedHeating ?? []).some((c) => c.period === period && c.plantId === plantId)) return null
  return closedPeriodNotice(seasonLabel(input, plantId, period), 'Heizkostenabrechnung')
}
// Warum eine Heizleistung ganz in eine Heizperiode kommt, obwohl sie über mehrere reicht, mit dem Betrag und was es nach Tagen wäre;
// dazu der Satz zum Kesseltausch. Beim Anlegen und beim Verknüpfen dieselben Sätze.
function heatingNotices(place: LinePlace<StoredAssessment>, cents: number): string[] {
  const swap = swapText(place)
  const { serviceFrom, serviceTo } = place.a
  const rules = place.plant?.rules
  const parts = place.spans && rules && serviceFrom && serviceTo ? splitByService(rules, { id: SPLIT_TIE, description: '', amountCents: cents, serviceFrom, serviceTo }) : []
  return [
    ...(parts.length > 1 ? [`${ownServiceText(place)}. Das sind ${euro(cents)}; nach Tagen wären es ${parts.map((p) => `${euro(p.amountCents)} für ${periodLabel(p.period)}`).join(' und ')}. Heizkosten teilt Mietfuchs nicht nach Tagen`] : []),
    ...(swap === null ? [] : [swap]),
  ]
}
const labelOfKey = (input: PlanInput, key: PeriodKey): string => {
  const p = periodOfKey(input.rules, key)
  return p ? periodLabel(p) : key
}

export type BookingWrite =
  // `createSource` (#1027): die Quelle der Teile einer nach Tagen geteilten Zeile, vor den Teilen geschrieben (Fremdschlüssel);
  // ein Teil trägt sie in `sourceId`.
  | { kind: 'createSource'; id: string; propertyId: string }
  | { kind: 'createItem'; id: string; body: CostItemBody & { propertyId: string } & Partial<InputVatFields>; sourceId?: string; heating?: { plantId?: string; period?: PeriodKey; taxYear?: number | null } }
  | { kind: 'updateItem'; id: string; patch: { amountCents: number; labor35aCents: number | null; labor35aKind?: Labor35aKind; invoiceFile?: string; taxYear?: number | null } & Partial<InputVatFields> }
  | { kind: 'line'; idx: number; change: LineChange }

export type Planned = {
  preview: Omit<BookingPreview, 'token'>
  writes: BookingWrite[]
  // Entscheidungen, die schon genau so gebucht sind
  unchanged: number[]
  // Zeilen, die anders gebucht sind, als die Entscheidung verlangt (409)
  conflicts: string[]
  // Der Zustand jeder Zeile, über die entschieden wird, so wie der Planer sie vorfand. Er geht in
  // die Prüfmarke ein: Hat ein anderer Tab eine Zeile inzwischen verworfen, sähe die Vorschau
  // sonst gleich aus, und die ältere Vorschau buchte über die neue Entscheidung hinweg.
  decided: { idx: number; state: AssessmentLineState }[]
}

type InputVatFields = Pick<CostItem, 'inputVatCents' | 'inputVatByRate' | 'invoiceDate'>

// ---------- Enthaltene Umsatzsteuer aus der E-Rechnung (#316, Plan S1-4.3) ----------
// Eine Zeile trägt sie nur zum gelesenen Betrag; ein berichtigter Betrag hat keine (`null`, nicht bekannt).
type LineVat = { inputVatCents: number; inputVatByRate: VatByRate[] | null }
const vatOfLine = (l: Pick<StoredAssessmentLine, 'amountCents' | 'inputVatCents' | 'inputVatByRate'>, amountCents: number | null): LineVat | null =>
  (l.inputVatCents == null || amountCents === null || amountCents !== l.amountCents ? null : { inputVatCents: l.inputVatCents, inputVatByRate: l.inputVatByRate ?? null })
// Die Steuer mehrerer Zeilen an einer Position (Summenregel): Summe, je Satz zusammengefasst. Trägt eine Zeile Steuer ohne
// Sätze, bleibt es bei der Summe.
function sumLineVat(parts: readonly LineVat[]): LineVat {
  const cents = parts.reduce((s, p) => s + p.inputVatCents, 0)
  if (parts.some((p) => p.inputVatCents !== 0 && p.inputVatByRate === null)) return { inputVatCents: cents, inputVatByRate: null }
  const byRate = new Map<number, VatByRate>()
  for (const r of parts.flatMap((p) => p.inputVatByRate ?? [])) {
    const was = byRate.get(r.rate)
    byRate.set(r.rate, { rate: r.rate, included: r.included && (was?.included ?? true), netCents: (was?.netCents ?? 0) + r.netCents, vatCents: (was?.vatCents ?? 0) + r.vatCents })
  }
  const rows = [...byRate.values()].sort((x, y) => x.rate - y.rate)
  return { inputVatCents: cents, inputVatByRate: rows.length > 0 ? rows : null }
}
const sameVat = (x: LineVat, t: Pick<CostItem, 'inputVatCents' | 'inputVatByRate'>): boolean =>
  x.inputVatCents === (t.inputVatCents ?? null) && JSON.stringify(x.inputVatByRate) === JSON.stringify(t.inputVatByRate ?? null)

const FORM_ONLY: readonly CostKey[] = ['amounts', 'external']
const quote = (s: string): string => `„${s}“`

type Link = { assessmentId: string; idx: number; file: string; amountCents: number | null; labor35aCents: number | null; inputVatCents?: number | null; inputVatByRate?: VatByRate[] | null }

export function planBooking(input: PlanInput, decisions: readonly LineDecision[], newId: () => string): Planned {
  const a = { ...input.assessment, siblings: input.lines }
  const receiptPeriod = targetWithDecisions(input, decisions)
  // Was für eine Zeile gilt, wenn die Rechnung ihr einen eigenen Leistungszeitraum gibt (#1033): Auswertung und Zielzeitraum.
  // Sonst die des Belegs.
  const placeOf = (line: StoredAssessmentLine, category: string): LinePlace<StoredAssessment> => {
    const place = placeLine(input.rules, input.plants, a, { ...line, category })
    return ownPlace(place) ? place : { ...place, target: receiptPeriod }
  }
  // Zieht eine Verknüpfung den Beleg in den gewählten Zeitraum (#985, Gegenprüfung), nennt die Vorschau ihn; Ansicht,
  // gelber Satz und Hinweis auf einen abgeschlossenen Zeitraum folgen dann ihm, nicht dem Rechnungsdatum.
  const switched = receiptPeriod.key !== targetOfPlan(input).key
  // Beim Kalenderobjekt sagt das Jahr alles; sonst nennt die Vorschau je Position den Zeitraum.
  const periodLabelOf = (key: PeriodKey): { periodLabel?: string } => (isCalendarRules(input.rules) ? {} : { periodLabel: labelOfKey(input, key) })
  const vatIn = (p: BillingPeriod): boolean => input.vatTenancyIn?.(p.from, p.to) === true
  const errors: PreviewProblem[] = []
  const confirm: PreviewProblem[] = []
  const notices: string[] = []
  const conflicts: string[] = []
  const unchanged: number[] = []
  const decided: { idx: number; state: AssessmentLineState }[] = []
  // Positionen, von denen eine Zeile gelöst wird (für den Beleg der Position, siehe unten)
  const released = new Set<string>()
  const fileName = (file: string): string => quote(input.fileNames.get(file) ?? file)
  const after = new Map<number, LineChange>()
  const created: PreviewItem[] = []
  const createWrites: BookingWrite[] = []
  const touched: string[] = []
  // Je verknüpfter Zeile ihre Position (#698)
  const linkTarget = new Map<number, string>()
  const itemById = new Map(input.items.map((i) => [i.id, i]))
  const own = new Set(ownItemIds(input.lines, input.items))
  const others = input.items.filter((i) => i.propertyId === a.propertyId && !own.has(i.id))
  const twinBooked = input.booked.some((l) => input.twinFiles.includes(l.file))
  const seen = new Set<number>()
  const named = (l: StoredAssessmentLine): string => quote(l.description || 'ohne Beschreibung')
  const targetOf = (l: StoredAssessmentLine): string => {
    const t = l.costItemId ? itemById.get(l.costItemId) : undefined
    return t ? quote(t.description) : 'einer Position'
  }

  // Die Rückfrage vor dem Anlegen einer Zeile im Zeitraum `at`, oder null. Hängt dieser Beleg, ein Beleg gleichen Inhalts
  // oder (bei einer erneuten Auswertung) eine schon gebuchte Zeile dieses Belegs an einer Position, gleich welcher
  // Kostenart, ist die Rechnung womöglich schon erfasst (dieselbe Regel wie in der Ansicht, `lineCandidates`).
  // `split`: Die Zeile wird nach Tagen geteilt (#1027); verknüpfen lässt sie sich dann nicht, der Rat lautet anders.
  const confirmCreate = (ats: readonly BillingPeriod[], d: LineDecision, line: StoredAssessmentLine, body: CostItemBody, split: boolean): PreviewProblem | null => {
    const first = ats[0]
    if (!first) return null
    const besides = d.action === 'create' ? d.besides : undefined
    const pool = candidatePool(others.filter((i) => i.id !== besides), body.amountCents, input.booked)
    // Durchsicht S3: je Zeitraum eines Teils die Positionen, die dieselbe Rechnung sein könnten, alle genannt.
    const found = ats.flatMap((at) => {
      const candidates = sameCostCandidates(pool, { propertyId: a.propertyId, period: at.key, category: body.category, description: body.description, vendor: a.vendor ?? '' })
      return candidates.length > 0 ? [{ at, candidates }] : []
    })
    const ownItems = line.reassessed ? input.items.filter((i) => own.has(i.id)) : []
    const held = lineCandidates(others, a, body, input.booked, { own: ownItems, twinFiles: input.twinFiles, target: first.key })
    if (held.own.length > 0) {
      return { idx: d.idx, topic: 'duplicate', message: `Dieser Beleg ist schon gebucht (an ${held.own.map((i) => quote(i.description)).join(', ')}). Ist ${quote(body.description)} dort schon enthalten, legen Sie die Zeile nicht noch einmal an, sonst wird die Rechnung zweimal verteilt; verwerfen Sie sie. Legen Sie sie nur an, wenn sie dort nicht enthalten ist.` }
    }
    if (held.attached.length > 0 || held.twin.length > 0) {
      const texts = [...(held.attached.length > 0 ? [attachedText(held.attached)] : []), ...(held.twin.length > 0 ? [twinText(held.twin, (f) => input.fileNames.get(f) ?? f)] : [])]
      return { idx: d.idx, topic: 'duplicate', message: `${texts.join(' ')} Ist ${quote(body.description)} dort schon enthalten, legen Sie die Zeile nicht noch einmal an, sonst wird die Rechnung zweimal verteilt; ${split ? 'verwerfen Sie sie' : 'verknüpfen Sie sie besser oder verwerfen Sie sie'}. Legen Sie sie nur an, wenn sie dort nicht enthalten ist.` }
    }
    const standing = found.map((f) => `für ${periodLabel(f.at)} steht schon ${f.candidates.map(candidateText).join(', ')}`).join('; ')
    const Standing = standing.charAt(0).toUpperCase() + standing.slice(1)
    if (found.length > 0 && body.amountCents < 0) {
      // Eine Gutschrift wird nie verknüpft; die Rückfrage rät deshalb nicht dazu.
      return { idx: d.idx, topic: 'duplicate', message: `${Standing}, eine Gutschrift derselben Kostenart wie ${quote(body.description)}. Ist es dieselbe Gutschrift, legen Sie sie nicht noch einmal an, sonst wird sie zweimal abgezogen. Ist es eine zweite Gutschrift, legen Sie sie als neue Position an.` }
    }
    if (found.length > 0) {
      const same = split
        ? 'Ist es dieselbe Rechnung (etwa eine Schätzung), legen Sie sie nicht zusätzlich an, sonst wird sie zweimal verteilt: Verknüpfen lässt sich eine Rechnung, die nach Tagen geteilt wird, nicht; löschen Sie dann die vorhandene Position und legen Sie die Rechnung hier an.'
        : 'Ist es dieselbe Rechnung, verknüpfen Sie den Beleg besser mit ihr, sonst wird sie zweimal verteilt.'
      return { idx: d.idx, topic: 'duplicate', message: `${Standing}, dieselbe Kostenart wie ${quote(body.description)}. ${same} Ist es eine zweite Rechnung, legen Sie sie als neue Position an.` }
    }
    if (twinBooked) return { idx: d.idx, topic: 'duplicate', message: `Ein Beleg mit gleichem Inhalt ist schon gebucht. Legen Sie ${quote(body.description)} nur an, wenn es wirklich eine zweite Rechnung ist.` }
    return null
  }

  // Eine Zeile, deren Leistungszeitraum über mehrere Abrechnungszeiträume reicht (#1027): Teile nach Tagen mit derselben
  // Funktion wie das Formular (`splitByService`, Restcent über den Schlüssel `SPLIT_TIE` wie beim Formular für eine neue
  // Rechnung), eine Quelle, je Teil sein Jahr der Zahlung (`bookingTaxYear`) und sein Anteil an der enthaltenen
  // Umsatzsteuer (`splitInputVatParts`, nach den Beträgen wie beim Aufteilen im Formular; gebucht nur, wo im Zeitraum des
  // Teils ein Mieter mit Umsatzsteuer wohnt). Jeder Teil trägt den ganzen Leistungszeitraum wie im Formular: Danach teilt
  // der Wechsel des Rhythmus ihn neu, und ein Teil ohne ihn wäre keiner. Die Zeile hängt am Teil des Zielzeitraums
  // (`bookingPeriod`), sonst am ersten; so bindet sie die übrigen Zeilen wie bisher an diesen Zeitraum.
  // Die Teile einer Quelle, die dieser Beleg nach Tagen geteilt angelegt hat (#1027): alle Teile mit dem
  // Leistungszeitraum der Auswertung, und eine Zeile dieses Belegs hängt an einem davon. Sonst null. Mit eigenem
  // Leistungszeitraum (#1033) zählt der der Zeile, die daran hängt.
  const receiptSourceOf = (t: SettledItem<CostItem>): SettledItem<CostItem>[] | null => {
    if (!t.sourceId || !t.serviceFrom || !t.serviceTo) return null
    const parts = input.items.filter((i) => i.sourceId === t.sourceId)
    if (!parts.every((p) => p.serviceFrom === t.serviceFrom && p.serviceTo === t.serviceTo)) return null
    const ids = new Set(parts.map((p) => p.id))
    const sameService = (l: StoredAssessmentLine): boolean => { const at = placeOf(l, l.category).a; return at.serviceFrom === t.serviceFrom && at.serviceTo === t.serviceTo }
    if (!input.lines.some((l) => l.costItemId !== null && ids.has(l.costItemId) && lineState(l) !== 'open' && lineState(l) !== 'dismissed' && sameService(l))) return null
    return [...parts].sort((x, y) => compareText(x.period, y.period))
  }
  // Die Zeilen einer Position als eine Zeile: Summe der Beträge, der Lohnanteile und der enthaltenen Umsatzsteuer (nur wenn
  // jede sie nennt). Der Leistungszeitraum ist der der ersten; `joinProblem` lässt nur Zeilen zu, die an dieselbe Stelle kommen.
  const wholeOf = (all: readonly StoredAssessmentLine[], withLabor: boolean): StoredAssessmentLine => {
    const [first] = all
    if (!first) throw new Error('Eine Position ohne Zeile')
    const labors = withLabor ? all.flatMap((l) => l.labor35aCents ?? []) : []
    const vats = all.map((l) => vatOfLine(l, l.amountCents))
    const vat = vats.every((v): v is LineVat => v !== null) ? sumLineVat(vats) : null
    return {
      ...first, amountCents: all.reduce((s, l) => s + (l.amountCents ?? 0), 0), labor35aCents: labors.length > 0 ? labors.reduce((s, c) => s + c, 0) : null,
      inputVatCents: vat?.inputVatCents ?? null, inputVatByRate: vat?.inputVatByRate ?? null, reassessed: all.some((l) => l.reassessed),
    }
  }
  // Passen diese Zeilen mit der gewählten Kostenart nicht in eine Position, der Satz mit Zeile, Grund und Ausweg, sonst null.
  // Maßstab ist die Stelle, an die die meisten kommen (bei Gleichstand der höhere Betrag, dann die frühere Stelle), nie die
  // Reihenfolge der Zeilen.
  const joinProblem = (all: readonly StoredAssessmentLine[], f: LineFields, whole: StoredAssessmentLine): string | null => {
    const unusable = all.filter((l) => l.amountCents === null || l.amountCents <= 0)
    if (unusable.length > 0) return `${unusable.map(named).join(', ')}: Eine Gutschrift oder eine Zeile ohne Betrag wird nicht mit anderen zusammengefasst. Es ist nichts gebucht.`
    if (f.amountCents !== whole.amountCents || f.labor35aCents !== whole.labor35aCents) return 'Die Beträge der Zeilen haben sich geändert. Es ist nichts gebucht. Bitte laden Sie die Seite neu.'
    const spots = new Map<string, { text: string; lines: StoredAssessmentLine[]; cents: number }>()
    for (const l of all) {
      const at = placeOf(l, f.category)
      const split = serviceSplitOf(input.rules, at.a, f.category)
      const heat = f.category === HEATING_CATEGORY ? heatingSeasonOf(input.rules, input.plants, at) : null
      const season = at.heatingPeriod ?? heat?.season
      // Nach einem Kesseltausch gehören Zeilen desselben Zeitraums an verschiedene Anlagen
      const plant = heat?.plant && (input.plants ?? []).length > 1 ? heat.plant : null
      const toPlant = plant ? ` an die Heizanlage „${plant.name}“` : ''
      const [key, text] = split !== null && at.a.serviceFrom && at.a.serviceTo
        ? [`${at.a.serviceFrom}/${at.a.serviceTo}`, `nach Tagen geteilt in ${split.map(periodLabel).join(' und ')} (Leistung ${formatDayRange(at.a.serviceFrom, at.a.serviceTo)})`]
        : [`${(season ?? at.target).key}/${plant?.plantId ?? ''}`, (season ? `in die Heizperiode ${periodLabel(season)}` : `nach ${periodLabel(at.target)}`) + toPlant]
      const spot = spots.get(key) ?? { text, lines: [], cents: 0 }
      spot.lines.push(l)
      spot.cents += l.amountCents ?? 0
      spots.set(key, spot)
    }
    const [home, ...odd] = [...spots].sort(([x, s], [y, t]) => t.lines.length - s.lines.length || t.cents - s.cents || compareText(x, y)).map(([, s]) => s)
    if (!home || odd.length === 0) return null
    const out = odd.reduce((n, s) => n + s.lines.length, 0)
    const rest = home.lines.length === 1 ? 'die andere gewählte Zeile' : 'die übrigen gewählten Zeilen'
    const what = odd.map((s) => `${s.lines.map(named).join(', ')} ${s.lines.length === 1 ? 'gehört' : 'gehören'} ${s.text}`).join('; ')
    return `Es ist nichts gebucht: ${what}, ${rest} ${home.text}. ` +
      (home.lines.length === 1 ? 'Legen Sie die Zeilen einzeln an.'
        : out === 1 ? 'Wählen Sie diese Zeile ab und legen Sie sie danach einzeln an.' : 'Wählen Sie diese Zeilen ab und legen Sie sie danach einzeln an.')
  }
  // Das Jahr der Zahlung (`bookingTaxYear`). Liegt es im Zeitraum der Position, nennt es ein kurzer Satz; sonst (Geldprüfung #1033, etwa
  // die Jahresrechnung vom Februar) einer mit dem Datum für alle Positionen dieses Belegs zusammen.
  const paidOf = (la: StoredAssessment): StoredAssessment => (a.byPayment === true ? a : la)
  const paidDay = a.byPayment === true && statedPayment(a) === null ? null : paymentDay(a)
  const paidWhere = paidDay === null ? '' : ` nach dem ${statedPayment(a) === null ? 'Rechnungsdatum' : 'Zahlungsdatum'} ${formatDayRange(paidDay, paidDay)}`
  const paidOutside = new Map<number, string[]>()
  const nearNewYear: string[] = []
  // Rechnung aus den letzten zwei Wochen des Jahres ohne Zahlungsdatum: meist erst im Januar bezahlt, zählt aber im Jahr der Rechnung
  const lateInvoice: string[] = []
  const lateInvoiceDay = statedPayment(a) === null && paidDay !== null && /-12-(1[89]|2\d|3[01])$/.test(paidDay) ? paidDay : null
  const noteTaxYear = (description: string, item: Pick<CostItemBody, 'category' | 'key'>, period: BillingPeriod, year: number | null, season?: BillingPeriod): void => {
    if (lateInvoiceDay !== null && allowsPaidOn(item) && (year ?? Number(period.from.slice(0, 4))) === Number(lateInvoiceDay.slice(0, 4))) lateInvoice.push(description)
    if (year === null) return
    if (paidDay !== null && tenDayWindow(paidDay, item.category)) nearNewYear.push(description)
    const clamped = paidDay !== null && Number(paidDay.slice(0, 4)) !== year
    if (!clamped && (year < Number(period.from.slice(0, 4)) || year > Number(period.to.slice(0, 4)))) {
      paidOutside.set(year, [...(paidOutside.get(year) ?? []), description])
      return
    }
    notices.push(`${quote(description)}: ${season ? `Heizperiode ${periodLabel(season)}, ` : ''}Jahr der Zahlung ${year}.` +
      (clamped ? ` Das ${statedPayment(a) === null ? 'Rechnungsdatum' : 'Zahlungsdatum'} ${formatDayRange(paidDay, paidDay)} liegt außerhalb der Jahre, die zu ${periodLabel(period)} passen; prüfen Sie das Jahr der Zahlung im Formular.` : ''))
  }
  const someOf = (all: readonly string[]): string => (all.length > 4 ? `${all.slice(0, 3).map(quote).join(', ')} und ${all.length - 3} weitere` : all.map(quote).join(', '))
  const createSplit = (idx: number, line: StoredAssessmentLine, whole: CostItemBody, serviceFrom: string, serviceTo: string, labor: number | null, place: LinePlace<StoredAssessment>): void => {
    const { a, target: targetPeriod } = place
    const own = ownPlace(place)
    const body = { ...whole, serviceFrom, serviceTo }
    const parts = splitByService(input.rules, {
      id: SPLIT_TIE, description: body.description, amountCents: body.amountCents, ...(body.labor35aCents ? { labor35aCents: body.labor35aCents } : {}), serviceFrom, serviceTo,
    })
    const sourceId = newId()
    const kept = vatOfLine(line, body.amountCents)
    const vatShares = splitInputVatParts({ inputVatCents: kept?.inputVatCents ?? null, inputVatByRate: kept?.inputVatByRate ?? null }, parts.map((p) => p.amountCents))
    const ids = parts.map(() => newId())
    const home = Math.max(0, parts.findIndex((p) => p.period.key === targetPeriod.key))
    createWrites.push({ kind: 'createSource', id: sourceId, propertyId: a.propertyId ?? '' })
    notices.push(`${quote(body.description)}: Der Leistungszeitraum ${own ? 'dieser Zeile ' : ''}${formatDayRange(serviceFrom, serviceTo)} reicht über ${parts.length} Abrechnungszeiträume. ${own ? 'Sie' : 'Die Rechnung'} wird nach Tagen geteilt, wie beim Erfassen von Hand: ${parts.map((p) => `${periodLabel(p.period)}: ${euro(p.amountCents)} (${p.days} ${p.days === 1 ? 'Tag' : 'Tage'})`).join(', ')}.`)
    for (const [i, part] of parts.entries()) {
      const taxYear = bookingTaxYear(part.period, a, body)
      noteTaxYear(part.description, body, part.period, taxYear)
      const share = vatShares[i]
      const vat = share && share.inputVatCents !== null && input.vatTenancyIn?.(part.period.from, part.period.to) === true ? share : null
      if (vat !== null) notices.push(`${quote(part.description)}: darin ${euro(vat.inputVatCents ?? 0)} Umsatzsteuer aus der E-Rechnung.`)
      createWrites.push({
        kind: 'createItem', id: ids[i] ?? newId(), sourceId,
        body: {
          ...body, propertyId: a.propertyId ?? '', period: part.period.key, amountCents: part.amountCents, labor35aCents: part.labor35aCents, description: part.description, taxYear,
          ...(vat !== null ? { inputVatCents: vat.inputVatCents, inputVatByRate: vat.inputVatByRate, invoiceDate: a.invoiceDate } : {}),
        },
      })
      created.push({
        costItemId: null, lines: [idx], description: part.description, category: body.category, year: startYearOf(part.period.key), ...periodLabelOf(part.period.key),
        beforeCents: null, afterCents: part.amountCents, beforeLabor35aCents: null, afterLabor35aCents: part.labor35aCents,
      })
      // Ein Teil in einem abgeschlossenen Zeitraum sagt es wie eine neue Zeile dort (#985, Gegenprüfung S1); gesperrt wird
      // wie beim Buchen sonst nicht, die Abrechnung bleibt eingefroren.
      if (input.closed.some((c) => c.propertyId === a.propertyId && c.period === part.period.key)) notices.push(`${quote(part.description)}: ${closedPeriodNotice(periodLabel(part.period))}`)
    }
    after.set(idx, {
      booking: 'created', costItemId: ids[home] ?? null, dismissed: false, description: body.description, category: body.category,
      amountCents: body.amountCents, labor35aCents: labor,
      inputVatCents: kept?.inputVatCents ?? null, inputVatByRate: kept?.inputVatByRate ?? null,
    })
  }

  if (a.propertyId === null && decisions.some((d) => d.action === 'create' || d.action === 'link')) {
    errors.push({ idx: null, message: 'Zu welchem Objekt gehört dieser Beleg? Bitte wählen Sie es zuerst; gebucht wird nur innerhalb eines Objekts.' })
  }

  // Mehrere Zeilen als eine neue Position (`joined`, #1315): je Entscheidung ihre Zeilen, die erste zuerst
  const together = new Map<number, StoredAssessmentLine[]>()
  for (const d of decisions) {
    let line = input.lines.find((l) => l.idx === d.idx)
    if (!line) {
      errors.push({ idx: d.idx, message: 'Diese Zeile der Auswertung gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
      continue
    }
    if (seen.has(d.idx)) {
      errors.push({ idx: d.idx, message: `${named(line)} steht zweimal in der Anfrage.` })
      continue
    }
    seen.add(d.idx)
    const state = lineState(line)
    decided.push({ idx: d.idx, state })

    if (d.action === 'create' && d.joined && d.joined.length > 0) {
      const rest = d.joined.flatMap((idx) => input.lines.filter((l) => l.idx === idx))
      if (rest.length !== d.joined.length || d.joined.some((idx) => seen.has(idx)) || new Set(d.joined).size !== d.joined.length) {
        errors.push({ idx: d.idx, message: 'Die Zeilen der Auswertung haben sich geändert. Bitte laden Sie die Seite neu.' })
        continue
      }
      for (const l of rest) { seen.add(l.idx); decided.push({ idx: l.idx, state: lineState(l) }) }
      const all = [line, ...rest]
      const whole = wholeOf(all, d.fields.labor35aCents !== null)
      const made = line.costItemId
      if (state === 'created' && rest.every((l) => lineState(l) === 'linked' && l.costItemId === made) && sameCreate(d.fields, { ...whole, labor35aCents: d.fields.labor35aCents }, input, a)) {
        unchanged.push(d.idx)
        continue
      }
      const taken = all.filter((l) => lineState(l) !== 'open')
      if (taken.length > 0) {
        conflicts.push(`${taken.map(named).join(', ')} ${taken.length === 1 ? 'ist' : 'sind'} nicht mehr offen. Es ist nichts gebucht.`)
        continue
      }
      const problem = joinProblem(all, d.fields, whole)
      if (problem !== null) {
        errors.push({ idx: d.idx, message: problem })
        continue
      }
      // Eine Zeile, die klar als etwas anderes erkannt ist und zwischen Heizung und kalten Kosten wechselt, nur nach
      // Rückfrage (N2), gleich an welcher Stelle sie steht. Bei einer nicht erkannten sagt es schon die gewählte Kostenart.
      if (!d.despiteCandidates) for (const l of all) {
        const switched = l.category === '' ? null : heatingSwitchText(l, d.fields.category)
        if (switched !== null) confirm.push({ idx: d.idx, message: `${named(l)}: ${switched}` })
      }
      together.set(d.idx, all)
      line = whole
    }

    if (d.action === 'create') {
      if (state === 'created') {
        if (sameCreate(d.fields, line, input, a)) unchanged.push(d.idx)
        else conflicts.push(`${named(line)} ist schon mit anderen Angaben als eigene Position ${targetOf(line)} angelegt.`)
        continue
      }
      if (state === 'linked') { conflicts.push(`${named(line)} ist schon mit ${targetOf(line)} verknüpft.`); continue }
      if (a.propertyId === null) continue
      if (d.fields.key === 'amounts') {
        errors.push({ idx: d.idx, message: `${named(line)}: Einzelbeträge je Mieter tragen Sie bitte im Formular der Position ein.` })
        continue
      }
      // Eine beim Buchen gewählte Einheit (#932) gehört zum Objekt der Auswertung; sonst entstünde still eine Position
      // für das ganze Gebäude, obwohl der Nutzer eine Wohnung gewählt hat.
      if (showsTaxUnitField(d.fields.category) && d.fields.taxUnitId && !input.units.some((u) => u.id === d.fields.taxUnitId)) {
        errors.push({ idx: d.idx, message: `${quote(d.fields.description || line.description)}: Die gewählte Wohnung gehört nicht zu diesem Objekt (oder ist gelöscht). Bitte wählen Sie sie neu.` })
        continue
      }
      const at = placeOf(line, d.fields.category)
      const { a: la, target: targetPeriod } = at
      const built = costItemBody(lineDraft(d.fields, { vendor: a.vendor ?? '', invoiceFile: a.file, taxYear: bookingTaxYear(targetPeriod, paidOf(la), d.fields) }, input.units), input.units, targetPeriod.key)
      if ('error' in built) {
        // Das Fenster für mehrere Zeilen hat kein Feld dafür (etwa Kosten der Gemeinschaft); der Weg führt über die Zeilen.
        errors.push({ idx: d.idx, message: `${quote(d.fields.description || line.description)}: ${built.error}${d.joined?.length ? ' In einem Schritt lässt sich diese Rechnung so nicht buchen: Schließen Sie das Fenster und wählen Sie je Zeile, was geschieht.' : ''}` })
        continue
      }
      const body = built.body
      // Reicht der Leistungszeitraum über mehrere Abrechnungszeiträume (#1027), wird die Zeile wie im Formular nach Tagen
      // geteilt: je Zeitraum ein Teil, eine Quelle für alle (`cost_sources`). Die Rückfrage nach einer möglichen Doppelung
      // gilt dann je Zeitraum eines Teils.
      const split = serviceSplitOf(input.rules, la, body.category)
      if (!d.despiteCandidates) {
        const asked = confirmCreate(split ?? [targetPeriod], d, line, body, split !== null)
        if (asked !== null) confirm.push(asked)
        // Liegt der Zielzeitraum unter keinem Teil (die übrigen Zeilen des Belegs sind anderswo gebucht), hängt die Zeile
        // nicht still am ersten Teil: Rückfrage, denn danach folgt der ganze Beleg diesem Teil (`bookedPeriodOf`).
        else if (split !== null && !split.some((p) => p.key === targetPeriod.key) && split[0]) {
          confirm.push({ idx: d.idx, message: `${quote(body.description)} wird nach Tagen auf ${split.map(periodLabel).join(', ')} geteilt; die Zeilen dieses Belegs stehen aber in ${periodLabel(targetPeriod)}. Die Zeile hängt dann am Teil in ${periodLabel(split[0])}. Buchen Sie nur, wenn die Rechnung in diese Zeiträume gehört.` })
        }
      }
      if (split !== null && la.serviceFrom && la.serviceTo) {
        createSplit(d.idx, line, body, la.serviceFrom, la.serviceTo, d.fields.labor35aCents, at)
        continue
      }
      const heat = body.category === HEATING_CATEGORY ? heatingSeasonOf(input.rules, input.plants, at) : null
      const closedSeason = closedSeasonOf(input.closedHeating, heat, at.heatingPeriod)
      if (closedSeason !== null) {
        errors.push({ idx: d.idx, message: `${quote(body.description)}: ${closedHeatingRefusal(periodLabel(closedSeason), periodLabel(targetPeriod), runningSeasonWay(lateReceiptOf(input.rules, input.plants, at, { ...line, category: body.category })))}. Es ist nichts gebucht.` })
        continue
      }
      const heating = heatingNotices(at, body.amountCents)
      const plantChoice = plantChoiceText(heat, targetPeriod)
      for (const text of [...heating, ...(plantChoice === null ? [] : [plantChoice])]) notices.push(`${quote(body.description)}: ${text}.`)
      if (ownPlace(at) && !at.spans && (at.instalment || at.follows || targetPeriod.key !== receiptPeriod.key || serviceSplitOf(input.rules, a, body.category) !== null)) notices.push(`${quote(body.description)}: ${ownServiceText(at)}.`)
      if (at.by === 'payment') notices.push(`${quote(body.description)}: nach Zahlung ganz in ${periodLabel(targetPeriod)} gebucht, ohne Rücksicht auf den Leistungszeitraum.`)
      if (unsplitByYear(input.rules, la, body.category) && a.serviceFrom && a.serviceTo) {
        notices.push(`${quote(body.description)}: Der Leistungszeitraum ${formatDayRange(a.serviceFrom, a.serviceTo)} reicht über mehrere Abrechnungszeiträume, wird aber nicht nach Tagen geteilt, weil das Jahr der Buchung von Hand auf ${a.year} geändert ist (Abrechnung nach Zahlung). Die ganze Rechnung kommt nach ${periodLabel(targetPeriod)}.`)
      }
      // Das Jahr der Zahlung nennt die Vorschau (Durchsicht von #231): bei einer Heizposition mit eigener
      // Heizperiode deren Jahr, sonst das der Buchung, und ob das Rechnungsdatum außerhalb lag.
      const h = heat?.season
      // Bei einer Heizposition rechnet der Planer das Jahr einmal, und die Buchung schreibt genau diesen
      // Wert (Durchsicht von #231): Vorschau und gebuchte Position sagen dasselbe.
      // Ohne Datum gilt an einer Heizperiode über zwei Jahre das Jahr ihres Endes (`paymentYear`).
      const paidYearHere = h && paymentDay(a) === null && a.byPayment !== true ? (spansTwoYears(h) ? paymentYear(h, null).year : null) : bookingTaxYear(h ?? targetPeriod, paidOf(la), body)
      const heatingTaxYear = h ? paidYearHere ?? undefined : undefined
      noteTaxYear(body.description, body, h ?? targetPeriod, paidYearHere, h)
      const id = newId()
      const kept = vatOfLine(line, body.amountCents)
      const vat = vatIn(targetPeriod) ? kept : null
      if (vat !== null) notices.push(`${quote(body.description)}: darin ${euro(vat.inputVatCents)} Umsatzsteuer aus der E-Rechnung.`)
      createWrites.push({
        kind: 'createItem', id, body: {
          ...body, ...(heatingTaxYear !== undefined ? { taxYear: heatingTaxYear } : {}), propertyId: a.propertyId,
          ...(vat !== null ? { ...vat, invoiceDate: a.invoiceDate } : {}),
        },
        ...(heat?.plant ? { heating: { plantId: heat.plant.plantId, ...(h ? { period: h.key, taxYear: heatingTaxYear ?? null } : {}) } } : {}),
      })
      after.set(d.idx, {
        booking: 'created', costItemId: id, dismissed: false, description: body.description, category: body.category,
        amountCents: body.amountCents, labor35aCents: d.fields.labor35aCents,
        inputVatCents: kept?.inputVatCents ?? null, inputVatByRate: kept?.inputVatByRate ?? null,
      })
      created.push({
        costItemId: null, lines: [d.idx], description: body.description, category: body.category, year: startYearOf(targetPeriod.key), ...periodLabelOf(targetPeriod.key), ...(h ? { heatingPeriodLabel: periodLabel(h) } : {}),
        beforeCents: null, afterCents: body.amountCents, beforeLabor35aCents: null, afterLabor35aCents: body.labor35aCents ?? null,
      })
      // Eine neue Zeile in einem abgeschlossenen Zeitraum sagt es wie eine geänderte Position (#985, Gegenprüfung S1).
      if (input.closed.some((c) => c.propertyId === a.propertyId && c.period === targetPeriod.key)) notices.push(`${quote(body.description)}: ${closedPeriodNotice(periodLabel(targetPeriod))}`)
      continue
    }

    if (d.action === 'link') {
      if (state === 'linked' && line.costItemId === d.costItemId) {
        // Ohne Berichtigung gilt die gespeicherte; eine andere Berichtigung ginge sonst still verloren.
        const sameAmount = d.amountCents === undefined || d.amountCents === line.amountCents
        const sameLabor = d.labor35aCents === undefined || d.labor35aCents === line.labor35aCents
        if (sameAmount && sameLabor) unchanged.push(d.idx)
        else conflicts.push(`${named(line)} ist schon mit ${targetOf(line)} verknüpft, aber mit einem anderen Betrag oder Lohnanteil.`)
        continue
      }
      if (state === 'linked') { conflicts.push(`${named(line)} ist schon mit ${targetOf(line)} verknüpft.`); continue }
      if (state === 'created') { conflicts.push(`${named(line)} ist schon als eigene Position ${targetOf(line)} angelegt.`); continue }
      const chosen = itemById.get(d.costItemId)
      if (!chosen) {
        errors.push({ idx: d.idx, message: 'Diese Position gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
        continue
      }
      // Eine Zeile, die nach Tagen geteilt wird (#1027), verknüpft nur mit den Teilen, die dieser Beleg schon geteilt
      // angelegt hat (`receiptSourceOf`): Dann gilt die Summenregel über die Quelle, die Summe der Zeilen wird neu nach
      // Tagen geteilt, und die Zeile hängt am Teil des Zielzeitraums. Mit jeder anderen Position nicht, denn deren Betrag
      // ist ein Zeitraum, die Zeile aber die ganze Rechnung.
      // Durchsicht M2: Bei einer Position dieses Belegs entscheidet das Ziel, nicht die Kostenart der Zeile. Ein Teil
      // einer Quelle dieses Belegs nimmt jede Zeile über die Summenregel aller Teile auf, eine ungeteilte Position
      // verknüpft wie bisher, auch mit einer Zeile, die selbst geteilt würde.
      // Durchsicht N1: Auch eine ungeteilte Position dieses Belegs nimmt eine Zeile, die selbst geteilt würde, nicht auf.
      // Verknüpfen ist nur zulässig, wenn die Zeile dieselbe Behandlung bekommt wie ohne; sonst landete der Anteil der
      // übrigen Zeiträume still in einem.
      // Bei einer Heizposition nimmt die Zeile deren Kostenart an, also zählt ihre Heizperiode (Nachprüfung #1315: „Gas
      // Arbeitspreis“ einer E-Rechnung ohne erkannte Kostenart). Geteilt wird sie dann nicht; nur eine Zeile, die klar etwas
      // anderes ist, bleibt bei N1.
      const place = placeOf(line, categoryAtItem(line, chosen))
      const splits = splitsBeforeLinking(input.rules, line, chosen, placeOf(line, line.category).a)
      const { a: la, target: targetPeriod } = place
      const found = receiptSourceOf(chosen)
      // Zwei Zeilen mit verschiedenem Leistungszeitraum (#1033) teilen sich keine Quelle: Die Summe hätte keinen gemeinsamen.
      const viaSource = found !== null && (chosen.serviceFrom !== la.serviceFrom || chosen.serviceTo !== la.serviceTo) ? null : found
      if (splits && viaSource === null && own.has(chosen.id)) {
        errors.push({ idx: d.idx, message: `${named(line)}: Diese Zeile wird nach Tagen auf mehrere Abrechnungszeiträume geteilt; die gewählte Position ist nicht geteilt. Legen Sie sie als neue Position an.` })
        continue
      }
      if (splits && viaSource === null && la.serviceFrom && la.serviceTo) {
        errors.push({ idx: d.idx, message: `${named(line)}: Der Leistungszeitraum ${formatDayRange(la.serviceFrom, la.serviceTo)} reicht über mehrere Abrechnungszeiträume, die Rechnung wird deshalb nach Tagen geteilt. Verknüpfen lässt sie sich nur mit Teilen, die dieser Beleg schon geteilt angelegt hat; legen Sie sie sonst als neue Position an (je Zeitraum ein Teil). Ist ${quote(chosen.description)} dieselbe Rechnung (etwa eine Schätzung), löschen Sie sie danach.` })
        continue
      }
      const target = viaSource === null ? chosen : (viaSource.find((p) => p.period === targetPeriod.key) ?? chosen)
      if (target.propertyId !== a.propertyId) {
        errors.push({ idx: d.idx, message: `${quote(target.description)} gehört zu einem anderen Objekt. Verknüpft wird nur innerhalb des Objekts dieses Belegs.` })
        continue
      }
      // Eine Heizposition mit eigener Heizperiode steht hier im Zeitraum ihrer Abrechnung (`inSettlementPeriod`). Nach einem Wechsel
      // enden dort zwei Heizperioden; ist die der Zeile bekannt, muss es dieselbe sein (#1315).
      if (target.heatingPeriod && (target.period !== targetPeriod.key || (place.heatingPeriod && place.heatingPeriod.key !== target.heatingPeriod))) {
        errors.push({ idx: d.idx, message: `${quote(target.description)} gehört zur Heizperiode ${seasonLabel(input, target.heatingPlantId, target.heatingPeriod)}, ${place.heatingPeriod ? `die Leistung dieser Zeile liegt in der Heizperiode ${periodLabel(place.heatingPeriod)}` : `der Beleg zu ${periodLabel(targetPeriod)}`}. ${ownPlace(place) ? 'Legen' : 'Ändern Sie das Jahr des Belegs oder legen'} Sie eine neue Position an.` })
        continue
      }
      if (target.period !== targetPeriod.key) {
        errors.push({ idx: d.idx, message: ownPlace(place)
          ? `${quote(target.description)} gehört zu ${labelOfKey(input, target.period)}. ${ownServiceText(place)}. Legen Sie eine neue Position an.`
          : `${quote(target.description)} gehört zu ${labelOfKey(input, target.period)}, der Beleg zu ${periodLabel(targetPeriod)}. Ändern Sie das Jahr des Belegs oder legen Sie eine neue Position an.` })
        continue
      }
      if (carriesCredit(target, input.booked)) {
        errors.push({ idx: d.idx, message: `${quote(target.description)} ist eine Gutschrift. Eine Gutschrift wird nie mit einer Rechnung verrechnet, damit sie auf der Abrechnung sichtbar bleibt; legen Sie ${named(line)} als eigene Position an.` })
        continue
      }
      // Review der Laienprobe (Runde 1): Ein Teil einer nach Tagen aufgeteilten Rechnung ist kein Ziel.
      // Die Summenregel setzte seinen Betrag auf die Summe der Zeilen, also auf die ganze Rechnung, und
      // die übrigen Teile stünden zusätzlich da (gemessen 681,73 € statt 470 €).
      if (viaSource === null && isInvoicePart(input.rules, target)) {
        errors.push({ idx: d.idx, openItemId: target.id, message: `${quote(target.description)} ist ein Teil einer nach Tagen aufgeteilten Rechnung; ihr Betrag ist nur der Anteil dieses Zeitraums. Verknüpfen lässt sich eine Zeile damit nicht. Öffnen Sie die Position, wenn sich der Betrag der Rechnung geändert hat. Stimmt der Teil, verwerfen Sie die Zeile; legen Sie sie nur als eigene Position an, wenn sie eine andere Rechnung ist.` })
        continue
      }
      if (FORM_ONLY.includes(target.key)) {
        const how = target.key === 'amounts' ? 'mit Einzelbeträgen je Mieter' : 'laut Gemeinschaftsabrechnung'
        errors.push({ idx: d.idx, openItemId: target.id, message: `${quote(target.description)} wird ${how} verteilt; ihr Betrag hängt an weiteren Angaben. Öffnen Sie die Position und tragen Sie ihn dort ein. Haben Sie die Position dort aktualisiert, verwerfen Sie diese Zeile hier danach, damit der Beleg nicht offen bleibt.` })
        continue
      }
      const amount = d.amountCents !== undefined ? d.amountCents : line.amountCents
      const labor = d.labor35aCents !== undefined ? d.labor35aCents : line.labor35aCents
      if (amount === null) {
        errors.push({ idx: d.idx, message: `${named(line)}: Der Betrag ist nicht gelesen. Bitte tragen Sie ihn ein.` })
        continue
      }
      if (amount < 0) {
        errors.push({ idx: d.idx, message: `${named(line)} ist eine Gutschrift. Sie wird nie mit einer Position verrechnet, sondern als eigene Position angelegt, damit sie auf der Abrechnung sichtbar bleibt.` })
        continue
      }
      if (input.booked.some((l) => l.costItemId === target.id && input.twinFiles.includes(l.file))) {
        errors.push({ idx: d.idx, message: `${quote(target.description)} enthält diesen Beleg schon: Ein Beleg mit gleichem Inhalt ist mit ihr verknüpft. Ein zweites Verknüpfen zählte die Rechnung doppelt.` })
        continue
      }
      // Durchsicht N2: Wechselt die Zeile zwischen Heizung und kalten Kosten, nur nach Rückfrage.
      for (const text of target.category === HEATING_CATEGORY ? heatingNotices(place, amount) : []) notices.push(`${named(line)} mit ${quote(target.description)} verknüpfen: ${text}.`)
      const switched = heatingSwitchText({ ...line, amountCents: amount }, target.category)
      if (switched !== null && !d.despiteCandidates) confirm.push({ idx: d.idx, message: `${named(line)} mit ${quote(target.description)} verknüpfen: ${switched}` })
      // Tilgung an einer Zinsposition (#1207): Der Betrag zählte danach ganz zu den Werbungskosten.
      if (looksLikeRepayment(line.description)) notices.push(`${named(line)} mit ${quote(target.description)} verknüpfen: Nur die Zinsen sind Werbungskosten, die Tilgung nicht. Verknüpfen Sie nur den Zinsanteil laut Bank.`)
      if (line.reassessed && own.has(target.id) && !d.despiteCandidates) {
        // Erlaubt, denn es kann eine weitere Zeile derselben Rechnung sein; aber nur nach
        // ausdrücklicher Bestätigung wie beim Anlegen, denn Verknüpfen addiert (H1).
        const fromHere = input.booked.filter((l) => l.assessmentId === a.id && l.costItemId === target.id).reduce((s, l) => s + (l.amountCents ?? 0), 0)
        const all = input.booked.filter((l) => l.costItemId === target.id).reduce((s, l) => s + (l.amountCents ?? 0), 0)
        confirm.push({ idx: d.idx, topic: 'duplicate', message: `${quote(target.description)} ist schon aus diesem Beleg gebucht (${euro(fromHere)}). Verknüpfen addiert ${euro(amount)} auf ${euro(all + amount)}. Wählen Sie das nur, wenn die Rechnung diese Zeile zusätzlich enthält.` })
      }
      const kept = vatOfLine(line, amount)
      after.set(d.idx, {
        ...changeOf(line), booking: 'linked', costItemId: target.id, dismissed: false, amountCents: amount, labor35aCents: labor,
        inputVatCents: kept?.inputVatCents ?? null, inputVatByRate: kept?.inputVatByRate ?? null,
      })
      linkTarget.set(d.idx, target.id)
      if (!touched.includes(target.id)) touched.push(target.id)
      continue
    }

    if (d.action === 'dismiss') {
      if (state === 'dismissed') { unchanged.push(d.idx); continue }
      if (state !== 'open') { conflicts.push(`${named(line)} ist schon gebucht. Lösen Sie die Zeile zuerst, wenn Sie sie verwerfen möchten.`); continue }
      after.set(d.idx, { ...changeOf(line), dismissed: true })
      // Sonst zeigte eine Vorschau, die nur verwirft, nichts, und die Meldung nach dem Buchen ebenso.
      notices.push(`${named(line)} wird verworfen.`)
      continue
    }

    // release
    if (state === 'open' || state === 'dismissed') { unchanged.push(d.idx); continue }
    if (state === 'created') {
      // Ein Teil einer nach Tagen geteilten Zeile (#1027): Offen wird sie erst mit dem letzten Teil, denn bis dahin steht
      // ein Teil der Rechnung in den Kosten (`moveBookedLines` in db/repository.ts).
      const item = line.costItemId ? itemById.get(line.costItemId) : undefined
      errors.push({ idx: d.idx, message: item?.sourceId !== undefined
        ? `${named(line)} ist nach Tagen geteilt angelegt (${targetOf(line)} und weitere Teile). Sie lösen sie, indem Sie alle Teile löschen; dann ist die Zeile wieder offen.`
        : `${named(line)} ist als eigene Position ${targetOf(line)} angelegt. Sie lösen sie, indem Sie die Position löschen; dann ist die Zeile wieder offen.` })
      continue
    }
    const from = line.costItemId
    after.set(d.idx, { ...changeOf(line), booking: null, costItemId: null, dismissed: false })
    if (from && !touched.includes(from)) touched.push(from)
    if (from) released.add(from)
  }

  // Mehrere Zeilen als eine Position (#1315): Geplant ist die Summe; jede Zeile trägt danach ihren eigenen Betrag und hängt an
  // der Position, die erste als angelegt, die übrigen als verknüpft. So gilt später die Summenregel wie bei jeder Position.
  for (const [idx, lines] of together) {
    const made = after.get(idx)
    if (!made) continue
    for (const l of lines) {
      after.set(l.idx, {
        ...(l.idx === idx ? made : { ...changeOf(l), booking: 'linked', dismissed: false }), costItemId: made.costItemId,
        amountCents: l.amountCents, labor35aCents: made.labor35aCents === null ? null : l.labor35aCents, inputVatCents: l.inputVatCents ?? null, inputVatByRate: l.inputVatByRate ?? null,
      })
    }
    for (const c of created) if (c.lines.includes(idx)) c.lines = lines.map((l) => l.idx)
  }

  // ---------- Die Summenregel je berührter Position ----------
  // Der Beleg der Position nach dem Lösen: Er wechselt nur, wenn er der Beleg der gelösten Zeile ist und aus ihm keine
  // Zeile mehr an der Position hängt; dann gilt der Beleg der ersten verbleibenden Zeile. Trägt sie keinen, ebenso.
  const releasedInvoiceFile = (t: CostItem, links: Link[]): string | undefined =>
    !t.invoiceFile || (t.invoiceFile === a.file && !links.some((l) => l.file === a.file)) ? links[0]?.file : undefined
  const invoiceFileNotice = (t: CostItem, invoiceFile: string): string => (t.invoiceFile
    ? `${quote(t.description)} trägt künftig den Beleg ${fileName(invoiceFile)}, denn mit ${fileName(t.invoiceFile)} ist keine Zeile mehr an ihr verknüpft.`
    : `${quote(t.description)} trägt künftig den Beleg ${fileName(invoiceFile)}.`)
  // Die Zeilen, die von diesen Positionen gelöst werden (#1360)
  const releasing = (ids: readonly string[]): Extract<LineDecision, { action: 'release' }>[] =>
    decisions.flatMap((d) => (d.action === 'release' && input.lines.some((l) => l.idx === d.idx && l.costItemId !== null && ids.includes(l.costItemId) && after.has(d.idx)) ? [d] : []))
  const BY_HAND = 'Der bisherige Betrag ist von Hand geändert; diese Änderung geht dabei verloren.'
  const STAYS = 'Soll er stehen bleiben, brechen Sie hier ab.'
  const updateWrites: BookingWrite[] = []
  const touchedItems: PreviewItem[] = []
  // Das Jahr der Zahlung einer Position, an die dieser Beleg Zeilen verknüpft (Geldprüfung #1315). Ersetzen sie ihren Betrag ganz, etwa
  // eine Schätzung, gilt das Jahr dieser Rechnung. Kommen sie zu Zeilen anderer Belege und zählt die Position in einem anderen Jahr, fragt
  // die Vorschau: Eine Position hat ein Jahr, der neue Betrag stünde sonst im falschen. Zeilen desselben Belegs sind mit ihr bezahlt.
  // Gibt das neue Jahr für die Position zurück, sonst `undefined`.
  // `merged`: Fragt die Vorschau schon, ob der Betrag ersetzt wird (#1360), kommt das Jahr als Satz dorthin, statt zweimal zu fragen.
  const paidYearPatch = (t: SettledItem<CostItem>, links: readonly Link[], sum: number, merged: string[] | null): { taxYear?: number | null } => {
    const linking = decisions.filter((d) => d.action === 'link' && linkTarget.get(d.idx) === t.id)
    const [asker] = linking
    if (asker?.action !== 'link' || t.operatingPower === 'deduction' || !allowsPaidOn(t)) return {}
    const plant = input.plants?.find((p) => p.id === t.heatingPlantId)
    const period = periodOfKey(t.heatingPeriod && plant ? plantRules(plant, input.rules) : input.rules, t.heatingPeriod ?? t.period)
    const paid = period === null ? null : receiptPaidYear(period, a)
    const was = storedOutflowYear({ ...t, period: t.heatingPeriod ?? t.period })
    const fresh = links.filter((l) => l.assessmentId === a.id && linking.some((d) => d.idx === l.idx))
    const kept = links.filter((l) => !fresh.includes(l))
    if (lateInvoiceDay !== null && kept.length === 0 && t.paidOn == null && paid === Number(lateInvoiceDay.slice(0, 4))) lateInvoice.push(t.description)
    if (period === null || paid === null || paid === was) return {}
    if (kept.length === 0) {
      if (t.paidOn != null) {
        notices.push(`${quote(t.description)}: Das eingetragene Zahlungsdatum ${formatDayRange(t.paidOn, t.paidOn)} bleibt, die Position zählt für die Steuer weiter ${was}. Haben Sie diese Rechnung ${paid} gezahlt, ändern Sie es an der Position.`)
        return {}
      }
      if (paidDay !== null && tenDayWindow(paidDay, t.category)) nearNewYear.push(t.description)
      notices.push(`${quote(t.description)}: Jahr der Zahlung ${paid}${paidWhere}, bisher ${was} (für die Steuer, § 11 Abs. 2 EStG); an der Abrechnung ändert das nichts.${t.spreadYears === undefined ? '' : ` Die Verteilung auf ${t.spreadYears} Jahre beginnt damit ${paid}.`}`)
      merged?.push(`Für die Steuer zählt die Position dann ${paid} statt ${was}.`)
      return { taxYear: bookingTaxYear(period, a, t) }
    }
    if (merged !== null && kept.some((l) => l.assessmentId !== a.id)) {
      merged.push(`Für die Steuer zählt die Zeile ${paid}${paidWhere}, die Position ${was}; ersetzt stünde beides im Jahr ${was}.`)
      return {}
    }
    if (kept.some((l) => l.assessmentId !== a.id) && !asker.despiteCandidates) {
      const cents = fresh.reduce((s, l) => s + (l.amountCents ?? 0), 0)
      confirm.push({ idx: asker.idx, topic: 'taxYear', message: `${quote(t.description)}: ${fresh.length === 1 ? 'Die Zeile' : 'Die Zeilen'} über ${euro(cents)} ${fresh.length === 1 ? 'zählt' : 'zählen'} für die Steuer ${paid}${paidWhere}, die Position über ${euro(t.amountCents)} aber ${was}. Verknüpft stünden ${euro(sum)} im Jahr ${was}. Wählen Sie besser „Neu anlegen“: Dann steht jeder Betrag in seinem Jahr, und an der Abrechnung ändert das nichts. Verknüpfen Sie nur, wenn Sie beides ${was} gezahlt haben.` })
    }
    return {}
  }
  const linksOf = (id: string): Link[] => [
    ...input.booked.filter((l) => l.costItemId === id).filter((l) => !(l.assessmentId === a.id && after.has(l.idx))),
    ...[...after].filter(([, c]) => c.costItemId === id).map(([idx, c]) => ({
      assessmentId: a.id, idx, file: a.file, amountCents: c.amountCents, labor35aCents: c.labor35aCents, inputVatCents: c.inputVatCents, inputVatByRate: c.inputVatByRate,
    })),
  ]
  // Die Summenregel über die Teile einer Quelle, die dieser Beleg geteilt angelegt hat (#1027): Die Summe aller Zeilen an
  // ihren Teilen wird mit derselben Teilung wie beim Anlegen neu nach Tagen geteilt; so ergibt sie centgenau, was ein
  // einziges Anlegen mit dieser Summe ergäbe. Gibt false zurück, wenn `t` kein solcher Teil ist.
  const handledSources = new Set<string>()
  const sumOverSource = (t: CostItem): boolean => {
    const parts = receiptSourceOf(t)
    if (parts === null || !t.sourceId || !t.serviceFrom || !t.serviceTo) return false
    if (handledSources.has(t.sourceId)) return true
    handledSources.add(t.sourceId)
    const links = parts.flatMap((p) => linksOf(p.id))
    const ownLines = links.filter((l) => l.assessmentId === a.id).map((l) => l.idx).sort((x, y) => x - y)
    const first = parts[0] ?? t
    const name = quote(first.description.replace(/ \(anteilig [^)]*\)$/, ''))
    if (links.length === 0 || links.some((l) => l.amountCents === null)) {
      errors.push({ idx: null, message: `${name}: Mindestens eine Zeile an den Teilen hat keinen gelesenen Betrag.` })
      return true
    }
    const sum = links.reduce((s, l) => s + (l.amountCents ?? 0), 0)
    const read = links.filter((l) => l.labor35aCents !== null)
    const labor = read.length > 0 ? read.reduce((s, l) => s + (l.labor35aCents ?? 0), 0) : null
    const problem = sum <= 0 ? `Die Summe der Zeilen wäre ${euro(sum)}; eine Gutschrift wird als eigene Position angelegt.` : amountProblem(sum, labor ?? 0, t.category)
    if (problem !== null) {
      errors.push({ idx: null, message: `${name}: ${problem}` })
      return true
    }
    const fresh = splitByService(input.rules, {
      id: SPLIT_TIE, description: first.description, amountCents: sum, ...(labor ? { labor35aCents: labor } : {}), serviceFrom: t.serviceFrom, serviceTo: t.serviceTo,
    })
    // Durchsicht S2: Ist ein Teil gelöscht, bekommen die übrigen ihren Anteil nach Tagen an der neuen Summe; der Anteil
    // des gelöschten Zeitraums bleibt weg, wie der Nutzer ihn weggenommen hat. Liegt ein Teil in keinem Zeitraum der
    // Teilung mehr (der Rhythmus wurde geändert), lässt sich nichts neu teilen.
    const freshOf = new Map(fresh.map((f, i) => [f.period.key, i]))
    if (parts.some((p) => !freshOf.has(p.period))) {
      errors.push({ idx: null, message: `${name}: Die Teile passen nicht mehr zu den Abrechnungszeiträumen (der Rhythmus wurde geändert), deshalb lässt sich die Summe nicht neu nach Tagen teilen. Löschen Sie die übrigen Teile; dann sind die Zeilen wieder offen und lassen sich neu buchen.` })
      return true
    }
    const known = links.map((l) => vatOfLine(l, l.amountCents))
    const vat = known.every((k): k is LineVat => k !== null) ? sumLineVat(known) : null
    const shares = vat === null ? [] : splitInputVatParts(vat, fresh.map((f) => f.amountCents))
    const kept = parts.flatMap((p) => { const i = freshOf.get(p.period); return i === undefined ? [] : [fresh[i]] }).filter((f): f is NonNullable<typeof f> => f !== undefined)
    notices.push(`${name}: Summe der Zeilen ${euro(sum)}, nach Tagen geteilt wie beim Anlegen: ${kept.map((f) => `${periodLabel(f.period)}: ${euro(f.amountCents)}`).join(', ')}.` +
      (kept.length < fresh.length ? ` Der Anteil für ${fresh.filter((f) => !kept.includes(f)).map((f) => periodLabel(f.period)).join(', ')} fehlt, denn dieser Teil ist gelöscht.` : ''))
    // Dieselbe Rückfrage wie bei einer ungeteilten Position (#1360), einmal für alle Teile in abgeschlossenen Zeiträumen.
    const linking = decisions.flatMap((d) => (d.action === 'link' && parts.some((p) => p.id === linkTarget.get(d.idx)) ? [d] : []))
    const [linker] = linking
    const asker = linker ?? releasing(parts.map((p) => p.id))[0]
    const settled = parts.flatMap((p) => {
      const cents = fresh[freshOf.get(p.period) ?? -1]?.amountCents
      return cents !== undefined && cents !== p.amountCents && input.closed.some((c) => c.propertyId === p.propertyId && c.period === p.period) ? [{ part: p, cents }] : []
    })
    if (asker && !asker.despiteCandidates && settled.length > 0) {
      const added = linking.reduce((s, d) => s + (after.get(d.idx)?.amountCents ?? 0), 0)
      const linkedBefore = input.booked.filter((l) => parts.some((p) => p.id === l.costItemId)).reduce((s, l) => s + (l.amountCents ?? 0), 0)
      // Was die Teilung der bisherigen Zeilen ergab; steht etwas anderes da, hat es jemand von Hand geändert.
      const was = splitByService(input.rules, { id: SPLIT_TIE, description: first.description, amountCents: linkedBefore, serviceFrom: t.serviceFrom, serviceTo: t.serviceTo })
      const byHand = settled.some(({ part }) => was[freshOf.get(part.period) ?? -1]?.amountCents !== part.amountCents)
      confirm.push({
        idx: asker.idx, topic: 'replace', ...(linker ? { besides: linker.costItemId } : {}),
        message: [
          `${name} ist nach Tagen geteilt und gehört auch zu einer abgeschlossenen Abrechnung. ${linker ? 'Verknüpfen teilt die Summe der' : 'Lösen teilt die Summe der noch'} verknüpften Zeilen, ${euro(sum)}, neu und ersetzt dort den Betrag: ${settled.map(({ part, cents }) => `${labelOfKey(input, part.period)}: ${euro(cents)} statt ${euro(part.amountCents)}`).join(', ')}.`,
          ...(byHand ? [BY_HAND] : []),
          linker === undefined ? STAYS : `Soll er stehen bleiben und ${linking.length === 1 ? 'die Zeile' : 'die Summe der Zeilen'} über ${euro(added)} hinzukommen, legen Sie sie zusätzlich an.`,
        ].join(' '),
      })
    }
    for (const part of parts) {
      const i = freshOf.get(part.period) ?? -1
      const f = fresh[i]
      if (!f) continue
      const share = shares[i]
      let vatPatch: Partial<InputVatFields> = {}
      if (share && share.inputVatCents !== null && input.vatTenancyIn?.(f.period.from, f.period.to) === true) {
        if (share.inputVatCents !== part.inputVatCents) vatPatch = { inputVatCents: share.inputVatCents, inputVatByRate: share.inputVatByRate, ...(part.invoiceDate ? {} : { invoiceDate: a.invoiceDate }) }
      } else if (part.inputVatCents != null && f.amountCents !== part.amountCents) {
        vatPatch = { inputVatCents: null, inputVatByRate: null }
        notices.push(`${quote(part.description)}: Die enthaltene Umsatzsteuer von ${euro(part.inputVatCents)} wird entfernt, denn sie gehört zum bisherigen Betrag. Tragen Sie sie zum neuen Betrag im Formular ein.`)
      }
      if ((f.amountCents !== part.amountCents || f.labor35aCents !== (part.labor35aCents ?? null)) && input.closed.some((c) => c.propertyId === part.propertyId && c.period === part.period)) {
        notices.push(`${quote(part.description)}: ${closedPeriodNotice(labelOfKey(input, part.period))}`)
      }
      updateWrites.push({ kind: 'updateItem', id: part.id, patch: { amountCents: f.amountCents, labor35aCents: f.labor35aCents, ...vatPatch } })
      touchedItems.push({
        costItemId: part.id, lines: part.id === t.id ? ownLines : [], description: part.description, category: part.category, year: startYearOf(part.period), ...periodLabelOf(part.period),
        beforeCents: part.amountCents, afterCents: f.amountCents, beforeLabor35aCents: part.labor35aCents ?? null, afterLabor35aCents: f.labor35aCents,
      })
    }
    return true
  }
  for (const id of touched) {
    const t = itemById.get(id)
    if (!t) continue
    if (sumOverSource(t)) continue
    const before = input.booked.filter((l) => l.costItemId === id)
    const links: Link[] = linksOf(id)
    const beforeLabor = t.labor35aCents ?? 0
    const ownLines = links.filter((l) => l.assessmentId === a.id).map((l) => l.idx).sort((x, y) => x - y)
    if (links.length === 0) {
      notices.push(`${quote(t.description)} behält ihren Betrag von ${euro(t.amountCents)}; mit ihr ist keine Zeile eines Belegs mehr verknüpft.`)
      touchedItems.push({
        costItemId: id, lines: [], description: t.description, category: t.category, year: startYearOf(t.period), ...periodLabelOf(t.period), beforeCents: t.amountCents,
        afterCents: t.amountCents, beforeLabor35aCents: t.labor35aCents ?? null, afterLabor35aCents: t.labor35aCents ?? null,
      })
      continue
    }
    // Integrationsdurchsicht von #467 (I2): Hierher kommt ein Teil einer aufgeteilten Rechnung nur über das Lösen, denn
    // Verknüpfen lehnt ihn ab. Die Summe der verbleibenden Zeilen wäre die ganze Rechnung, und die übrigen Teile stünden
    // zusätzlich da. Der Teil behält seinen Betrag; gelöst wird nur die Verknüpfung.
    if (isInvoicePart(input.rules, t)) {
      const invoiceFile = released.has(id) ? releasedInvoiceFile(t, links) : undefined
      notices.push(`${quote(t.description)} ist ein Teil einer nach Tagen aufgeteilten Rechnung und behält ihren Betrag von ${euro(t.amountCents)}; gelöst wird nur die Verknüpfung. Hat sich der Betrag der Rechnung geändert, öffnen Sie die Position und berichtigen Sie ihn dort.`)
      if (invoiceFile !== undefined && invoiceFile !== t.invoiceFile) {
        notices.push(invoiceFileNotice(t, invoiceFile))
        updateWrites.push({ kind: 'updateItem', id, patch: { amountCents: t.amountCents, labor35aCents: t.labor35aCents ?? null, invoiceFile } })
      }
      touchedItems.push({
        costItemId: id, lines: ownLines, description: t.description, category: t.category, year: startYearOf(t.period), ...periodLabelOf(t.period), beforeCents: t.amountCents,
        afterCents: t.amountCents, beforeLabor35aCents: t.labor35aCents ?? null, afterLabor35aCents: t.labor35aCents ?? null,
      })
      continue
    }
    if (links.some((l) => l.amountCents === null)) {
      errors.push({ idx: null, message: `${quote(t.description)}: Mindestens eine verknüpfte Zeile hat keinen gelesenen Betrag.` })
      continue
    }
    const sum = links.reduce((s, l) => s + (l.amountCents ?? 0), 0)
    if (sum <= 0) {
      errors.push({ idx: null, message: `Die Summe der Zeilen an ${quote(t.description)} wäre ${euro(sum)}. Eine Gutschrift oder eine Summe von 0 € wird nicht verrechnet; legen Sie die Gutschrift als eigene Position an.` })
      continue
    }
    const read = links.filter((l) => l.labor35aCents !== null)
    const labor: number | null = read.length > 0
      ? read.reduce((s, l) => s + (l.labor35aCents ?? 0), 0)
      : beforeLabor > 0 ? null : t.labor35aCents ?? null
    const linkedBefore = before.reduce((s, l) => s + (l.amountCents ?? 0), 0)
    // Verknüpfen ersetzt den Betrag einer Position, die schon abgerechnet ist (#1360): fragen, denn eine Nachforderung kommt meist hinzu,
    // und die Nachberechnung würde sonst zum Guthaben. Immer, sobald sich der Betrag ändert, ohne Schwelle: Die entschiede still über einen
    // zugestellten Betrag. Lösen ändert ihn ebenso und fragt deshalb auch. `adds`: Die Zeile kommt nur zu verknüpften Zeilen hinzu, verloren geht nichts.
    const linking = decisions.flatMap((d) => (d.action === 'link' && linkTarget.get(d.idx) === id ? [d] : []))
    const closedSeason = closedHeatingNotice(input, t.category, t.heatingPeriod ?? t.period, t.heatingPlantId) !== null
    const settled = closedSeason || input.closed.some((c) => c.propertyId === t.propertyId && c.period === t.period)
    const unlinking = releasing([id])
    const asksReplace = settled && (linking.length > 0 || unlinking.length > 0) && t.amountCents !== sum
    const adds = before.length > 0 && t.amountCents === linkedBefore
    // Was die Frage sagt, steht nicht noch einmal als Hinweis da. Sie hängt nicht an der Antwort, sonst passte die Marke der Vorschau nicht.
    if (!asksReplace && before.length === 0 && t.amountCents !== sum) {
      notices.push(`${quote(t.description)}: Der bisherige Betrag von ${euro(t.amountCents)} stammt aus keinem Beleg, etwa eine Schätzung aus dem Vorjahr. Er wird durch die Summe der Zeilen ersetzt, ${euro(sum)}.`)
    }
    if (!asksReplace && before.length > 0 && t.amountCents !== linkedBefore) {
      notices.push(`${quote(t.description)}: Der Betrag wurde von Hand auf ${euro(t.amountCents)} geändert. Die Buchung setzt ihn auf die Summe der verknüpften Zeilen, ${euro(sum)}.`)
    }
    if (before.length === 0 && t.invoiceFile && t.invoiceFile !== a.file) {
      notices.push(`${quote(t.description)} trägt schon einen Beleg, dessen Zeilen nicht ausgewertet sind. Ihr Betrag wird trotzdem durch die Summe der Zeilen ersetzt; gehört die Rechnung nicht dazu, legen Sie sie besser als eigene Position an.`)
    }
    if (read.length === 0 && beforeLabor > 0) {
      notices.push(`${quote(t.description)}: Der bisherige §35a-Lohnanteil von ${euro(beforeLabor)} wird entfernt, denn keine verknüpfte Zeile nennt einen. Nennt die Rechnung einen, tragen Sie ihn im Formular ein.`)
    }
    if (read.length > 0 && labor === 0 && beforeLabor > 0) {
      notices.push(`${quote(t.description)}: Der §35a-Lohnanteil wird auf ${euro(0)} gesetzt, wie die Rechnung ihn nennt.`)
    }
    const problem = amountProblem(sum, labor ?? 0, t.category)
    if (problem !== null) {
      errors.push({ idx: null, message: `${quote(t.description)}: ${problem}` })
      continue
    }
    // Gesperrt wird nicht: Die Abrechnung bleibt eingefroren, und die Abweichung zeigt sie selbst.
    // Gesagt wird es, denn das Jahr aus dem Beleg geht dem gewählten vor, und eine Rechnung vom
    // Vorjahr landet leicht in einem abgeschlossenen.
    if (sum !== t.amountCents || labor !== (t.labor35aCents ?? null)) {
      const closedHeating = closedHeatingNotice(input, t.category, t.heatingPeriod ?? t.period, t.heatingPlantId)
      if (closedHeating !== null) notices.push(`${quote(t.description)}: ${closedHeating}`)
      else if (input.closed.some((c) => c.propertyId === t.propertyId && c.period === t.period)) notices.push(`${quote(t.description)}: ${closedPeriodNotice(labelOfKey(input, t.period))}`)
    }
    // Der Beleg der Position. Beim Verknüpfen: Trägt sie keinen, den dieses Belegs. Beim Lösen
    // wechselt er nur, wenn er der Beleg der gelösten Zeile ist und aus ihm keine Zeile mehr an der
    // Position hängt; dann gilt der Beleg der ersten verbleibenden Zeile. Trägt sie keinen, ebenso,
    // nie aber der gerade gelöste. Ein von Hand angehängter Beleg wird nie ersetzt.
    let invoiceFile: string | undefined
    if (released.has(id)) {
      invoiceFile = releasedInvoiceFile(t, links)
      if (invoiceFile !== undefined && invoiceFile !== t.invoiceFile) notices.push(invoiceFileNotice(t, invoiceFile))
    } else if (!t.invoiceFile) {
      invoiceFile = a.file
    }
    // Die enthaltene Umsatzsteuer (#316): Kennen alle Zeilen sie (E-Rechnung, Betrag wie gelesen) und hat das Objekt einen
    // Mieter mit Umsatzsteuer, ist sie die Summe der Zeilen. Sonst bleibt eine vorhandene Angabe nur, solange der Betrag
    // bleibt; zu einem neuen Betrag passte sie nicht mehr.
    const known = links.map((l) => vatOfLine(l, l.amountCents))
    let vatPatch: Partial<InputVatFields> = {}
    if (vatIn(periodOfKey(input.rules, t.period) ?? receiptPeriod) && known.every((k): k is LineVat => k !== null)) {
      const vat = sumLineVat(known)
      if (!sameVat(vat, t)) {
        vatPatch = { ...vat, ...(t.invoiceDate ? {} : { invoiceDate: a.invoiceDate }) }
        notices.push(`${quote(t.description)}: darin ${euro(vat.inputVatCents)} Umsatzsteuer aus der E-Rechnung.`)
      }
    } else if (t.inputVatCents != null && sum !== t.amountCents) {
      vatPatch = { inputVatCents: null, inputVatByRate: null }
      notices.push(`${quote(t.description)}: Die enthaltene Umsatzsteuer von ${euro(t.inputVatCents)} wird entfernt, denn sie gehört zum bisherigen Betrag. Tragen Sie sie zum neuen Betrag im Formular ein.`)
    }
    // Die Art der Arbeitskosten (#698): Nennt die Position noch keine und stammt ihr Lohnanteil jetzt ganz aus diesen Zeilen,
    // gilt die Wahl der Zeilen. Nennen sie verschiedene, bleibt sie offen, denn eine Position trägt nur eine.
    const kinds = new Set(decisions.flatMap((d) => (d.action === 'link' && linkTarget.get(d.idx) === id && (after.get(d.idx)?.labor35aCents ?? 0) > 0 ? [d.labor35aKind] : [])))
    const [kind] = kinds
    const kindPatch = t.labor35aKind === undefined && before.length === 0 && kinds.size === 1 && kind !== undefined ? { labor35aKind: kind } : {}
    if (kindPatch.labor35aKind) notices.push(`${quote(t.description)}: Art der Arbeitskosten: ${LABOR_35A_LABELS[kindPatch.labor35aKind]}.`)
    else if (t.labor35aKind === undefined && kinds.size > 1) notices.push(`${quote(t.description)}: Die Zeilen nennen verschiedene Arten der Arbeitskosten; die Art der Position bleibt offen. Legen Sie die Zeilen besser getrennt an.`)
    const taxTexts: string[] = []
    const yearPatch = paidYearPatch(t, links, sum, asksReplace ? taxTexts : null)
    const where = closedSeason ? `Heizkostenabrechnung ${seasonLabel(input, t.heatingPlantId, t.heatingPeriod ?? t.period)}` : `Abrechnung ${labelOfKey(input, t.period)}`
    const [asker] = linking
    if (asksReplace && asker && !asker.despiteCandidates) {
      const fresh = linking.reduce((s, d) => s + (after.get(d.idx)?.amountCents ?? 0), 0)
      const both = euro(t.amountCents + fresh)
      const added = closedSeason
        ? `öffnen Sie die Position, tragen Sie dort ${both} ein und verwerfen Sie ${linking.length === 1 ? 'die Zeile' : 'die Zeilen'}; eine neue Position nimmt die abgeschlossene Heizkostenabrechnung nicht auf`
        : `legen Sie sie zusätzlich an; zusammen sind es dann ${both}`
      confirm.push({
        idx: asker.idx, topic: 'replace', ...(closedSeason ? {} : { besides: id }),
        message: [
          `${quote(t.description)} über ${euro(t.amountCents)} gehört zur abgeschlossenen ${where}. Verknüpfen ersetzt diesen Betrag durch ${before.length === 0 ? euro(sum) : `die Summe der verknüpften Zeilen, ${euro(sum)}`}.`,
          ...(adds ? [
            `${linking.length === 1 ? `Die Zeile über ${euro(fresh)} kommt` : `Die Zeilen über ${euro(fresh)} kommen`} hinzu.`,
            ...(closedSeason ? [] : [`Soll ${linking.length === 1 ? 'sie' : 'ihr Betrag'} als eigene Position dastehen, legen Sie sie zusätzlich an.`]),
          ] : [
            `${linking.length === 1 ? 'Kommt die Zeile' : 'Kommen die Zeilen'} über ${euro(fresh)} hinzu, etwa als Nachforderung, ${added}.`,
            `Ersetzen Sie den Betrag nur, wenn ${euro(sum)} die ganzen Kosten sind${t.amountCents === 0 ? '' : `, etwa weil ${euro(t.amountCents)} geschätzt waren`}.`,
          ]), ...taxTexts,
        ].join(' '),
      })
    }
    const [unlinker] = unlinking
    if (asksReplace && !asker && unlinker && !unlinker.despiteCandidates) {
      confirm.push({
        idx: unlinker.idx, topic: 'replace',
        message: [
          `${quote(t.description)} über ${euro(t.amountCents)} gehört zur abgeschlossenen ${where}. Lösen ersetzt diesen Betrag durch die Summe der noch verknüpften Zeilen, ${euro(sum)}.`,
          ...(adds ? [] : [BY_HAND]), STAYS,
        ].join(' '),
      })
    }
    updateWrites.push({ kind: 'updateItem', id, patch: { amountCents: sum, labor35aCents: labor, ...yearPatch, ...kindPatch, ...(invoiceFile !== undefined ? { invoiceFile } : {}), ...vatPatch } })
    touchedItems.push({
      costItemId: id, lines: ownLines, description: t.description, category: t.category, year: startYearOf(t.period), ...periodLabelOf(t.period), beforeCents: t.amountCents,
      afterCents: sum, beforeLabor35aCents: t.labor35aCents ?? null, afterLabor35aCents: labor,
    })
  }

  for (const [year, items] of paidOutside) {
    notices.push(`${someOf(items)}: Jahr der Zahlung ${year}${paidWhere} (für die Steuer, § 11 Abs. 2 EStG); an der Abrechnung ändert das nichts. Haben Sie in einem anderen Jahr gezahlt, ändern Sie es an der Position.${paidDay !== null && Math.abs(year - startYearOf(receiptPeriod.key)) > 3 ? ' Das Datum liegt weit neben dem Abrechnungszeitraum; bitte prüfen Sie es.' : ''}`)
  }
  if (lateInvoiceDay !== null && lateInvoice.length > 0) {
    const year = Number(lateInvoiceDay.slice(0, 4))
    notices.push(`${someOf(lateInvoice)}: Die Rechnung ist vom ${formatDayRange(lateInvoiceDay, lateInvoiceDay)} ohne Zahlungsdatum und zählt für die Steuer deshalb ${year}. Es entscheidet aber der Tag der Zahlung, nicht das Rechnungsdatum (§ 11 Abs. 2 Satz 1 EStG). Haben Sie erst ${year + 1} gezahlt, tragen Sie den Tag an der Position unter „Bezahlt am (für die Steuer)“ ein; an der Abrechnung ändert das nichts.`)
  }
  if (nearNewYear.length > 0) {
    notices.push(`${someOf(nearNewYear)}: Das Datum liegt um den Jahreswechsel. ${RECURRING_PAYMENT}, die bis ${valueAt(estgShortPeriodDays, LAW_AS_OF)} Tage vor oder nach dem Jahreswechsel fällig ist und in dieser Zeit gezahlt wurde, zählt zu dem Jahr, zu dem sie gehört (§ 11 Abs. 2 Satz 2 in Verbindung mit Abs. 1 Satz 2 EStG). Trifft das zu, ändern Sie das Jahr der Zahlung an der Position.`)
  }

  const lineWrites: BookingWrite[] = [...after].map(([idx, change]) => ({ kind: 'line', idx, change }))
  return {
    preview: {
      items: [...created, ...touchedItems],
      notices: switched ? [`Der ganze Beleg wird mit der verknüpften Position in ${periodLabel(receiptPeriod)} gebucht, nicht in ${periodLabel(targetOfPlan(input))} nach dem Rechnungsdatum.`, ...notices] : notices,
      errors, confirm,
      ...(switched ? { targetPeriod: receiptPeriod.key, targetLabel: periodLabel(receiptPeriod), inputVatApplies: vatIn(receiptPeriod) } : {}),
    },
    writes: [...createWrites, ...updateWrites, ...lineWrites],
    unchanged,
    conflicts,
    decided,
  }
}

// Ist eine angelegte Zeile genau so angelegt, wie die Entscheidung sie verlangt? Beschreibung,
// Kostenart, Betrag und Lohnanteil stehen an der Zeile, Schlüssel und Verteilung an der Position.
// Was nicht mehr übernehmbar ist, ist nicht gleich.
function sameCreate(fields: LineFields, line: StoredAssessmentLine, input: PlanInput, a: StoredAssessment): boolean {
  const target = targetOfPlan(input)
  const built = costItemBody(lineDraft(fields, { vendor: a.vendor ?? '', invoiceFile: a.file, taxYear: bookingTaxYear(target, a, fields) }, input.units), input.units, target.key)
  if ('error' in built) return false
  const b = built.body
  if (b.description !== line.description || b.category !== line.category || b.amountCents !== line.amountCents || fields.labor35aCents !== line.labor35aCents) return false
  const item = input.items.find((i) => i.id === line.costItemId)
  if (!item) return true
  if (b.labor35aKind !== undefined && b.labor35aKind !== item.labor35aKind) return false
  const filled = <T>(v: T | null | undefined): T | null => (v === undefined || v === null || (typeof v === 'object' && Object.keys(v).length === 0) ? null : v)
  // Schlüssel der Objekte sortiert: Was aus der Datenbank kommt, muss nicht in derselben Reihenfolge stehen.
  const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted)
    : v !== null && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, w]) => [k, sorted(w)]))
      : v)
  const allocation = (x: Pick<CostItemBody, 'key' | 'directUnitId' | 'meterType' | 'customShares' | 'participantUnitIds' | 'externalBasis' | 'deviceKind'> | CostItem): string => JSON.stringify(sorted([
    x.key, filled(x.directUnitId), filled(x.meterType), filled(x.customShares), filled(x.participantUnitIds), filled(x.externalBasis), filled(x.deviceKind),
  ]))
  return allocation(b) === allocation(item)
}

// Woraus die Prüfmarke einer Vorschau entsteht: was sie zeigt und was sie an den Zeilen ändert,
// ohne die Kennungen neuer Positionen (die entstehen erst beim Buchen). Der Server bildet daraus
// eine SHA-256-Marke (db/booking.ts); ändert sich der Stand, ändert sich die Marke.
export function tokenSource(p: Planned): string {
  // Auch eine verknüpfte Zeile kann an einer neuen Position hängen (`joined`, #1315).
  const fresh = new Set<string | null>(p.writes.flatMap((w) => (w.kind === 'createItem' ? [w.id] : [])))
  const lines = p.writes.flatMap((w) => w.kind === 'line'
    ? [[w.idx, w.change.booking, w.change.booking === 'created' || fresh.has(w.change.costItemId) ? null : w.change.costItemId, w.change.dismissed, w.change.amountCents, w.change.labor35aCents]]
    : [])
  // Neue Positionen mit allem, was sie werden (Schlüssel und Verteilung zeigt die Vorschau nicht,
  // sie gehören aber zur Buchung), ohne ihre Kennung.
  const creates = p.writes.flatMap((w) => (w.kind === 'createItem' ? [w.body] : []))
  return JSON.stringify({ items: p.preview.items, notices: p.preview.notices, lines, creates, decided: p.decided.map((d) => [d.idx, d.state]) })
}

// Die Vorschau, wie die Routen sie zeigen: Widersprüche stehen bei den Fehlern vorn.
export function previewWith(p: Planned, token: string): BookingPreview {
  return { ...p.preview, errors: [...p.conflicts.map((message) => ({ idx: null, message })), ...p.preview.errors], token }
}

// Ob gebucht wird. Die Reihenfolge ist die Zusage: Ein Widerspruch geht vor, eine ganz schon
// gebuchte Anfrage ist ein Erfolg ohne Änderung (Doppelklick), Fehler und offene Rückfragen
// verhindern das Buchen, und eine Vorschau auf einem anderen Stand auch.
export function decide(p: Planned, decisionCount: number, token: string, expected: string): 'apply' | 'unchanged' | 'conflict' | 'refused' | 'stale' {
  if (p.conflicts.length > 0) return 'conflict'
  if (p.unchanged.length === decisionCount) return 'unchanged'
  if (p.preview.errors.length > 0 || p.preview.confirm.length > 0) return 'refused'
  return token === expected ? 'apply' : 'stale'
}

// Was aus einer Buchung wird. `done` mit `changed: false` ist die schon genau so gebuchte Anfrage.
export type BookingOutcome =
  | { kind: 'done'; changed: boolean; preview: BookingPreview }
  | { kind: 'refused'; preview: BookingPreview }
  | { kind: 'conflict'; message: string }
  | { kind: 'stale'; preview: BookingPreview }

// Der Satz des Verlaufs zu einer Buchung, mit dem, was sie getan hat („Beleg gebucht (13 Zeilen verknüpft)“): Wer einen
// Beleg in mehreren Schritten bucht, sieht sonst gleichlautende Einträge und weiß nicht, welchen „Rückgängig“ zurücknimmt.
export function bookingTitle(decisions: readonly LineDecision[]): string {
  const count = (action: LineDecision['action']) => decisions.filter((d) => d.action === action).length
  const part = (n: number, verb: string) => (n === 0 ? [] : [`${n} ${n === 1 ? 'Zeile' : 'Zeilen'} ${verb}`])
  const asOne = decisions.reduce((n, d) => n + (d.action === 'create' && d.joined?.length ? d.joined.length + 1 : 0), 0)
  const single = decisions.filter((d) => d.action === 'create' && !d.joined?.length).length
  const parts = [...part(asOne, 'als eine Position angelegt'), ...part(single, 'angelegt'), ...part(count('link'), 'verknüpft'), ...part(count('release'), 'gelöst'), ...part(count('dismiss'), 'verworfen')]
  return parts.length === 0 ? 'Beleg gebucht' : `Beleg gebucht (${parts.join(', ')})`
}

// Das Ergebnis jeder Entscheidung außer „buchen“; `null` heißt, die Schreibliste ist auszuführen.
// db/booking.ts und der nachgebaute Server der Browser-Tests (client/src/testing/fakeBooking.ts)
// nehmen beide diese Zuordnung, damit sie nicht zweimal dasteht.
export function settle(p: Planned, decisionCount: number, token: string, preview: BookingPreview): BookingOutcome | null {
  const decision = decide(p, decisionCount, token, preview.token)
  if (decision === 'conflict') return { kind: 'conflict', message: p.conflicts.join(' ') }
  if (decision === 'unchanged') return { kind: 'done', changed: false, preview }
  if (decision === 'refused') return { kind: 'refused', preview }
  if (decision === 'stale') return { kind: 'stale', preview }
  return null
}

const STALE = 'Seit der Vorschau hat sich der Stand geändert. Bitte prüfen Sie die neue Vorschau und buchen Sie dann.'

// Die Antwort der Route „Buchen“, ebenfalls für Route und nachgebauten Server. Jede Ablehnung
// bringt den Stand mit, mit dem die Oberfläche ohne zweite Anfrage weitermacht: 400 und die 409
// einer veralteten Vorschau die (neue) Vorschau, die 409 eines Widerspruchs die aktuelle Auswertung.
export function bookingResponse(outcome: BookingOutcome, assessment: AssessmentView): { status: 200 | 400 | 409; body: Record<string, unknown> } {
  switch (outcome.kind) {
    case 'done': return { status: 200, body: { changed: outcome.changed, assessment, preview: outcome.preview } }
    case 'refused': {
      const error = [...outcome.preview.errors, ...outcome.preview.confirm].map((p) => p.message).join(' ')
      return { status: 400, body: { error, preview: outcome.preview } }
    }
    case 'conflict': return { status: 409, body: { error: outcome.message, assessment } }
    case 'stale': return { status: 409, body: { error: STALE, preview: outcome.preview } }
  }
}

// ---------- Die Entscheidungen aus dem Rumpf ----------
//
// Verengt wird mit `typeof` und `Reflect.get`, wie in repository.ts. Die Listen erlaubter Werte
// sind `Record<…, true>`: Kommt ein Schlüssel oder Zählertyp hinzu, verlangt der Übersetzer ihn
// hier, ohne dass diese Datei das Schema (und damit drizzle) laden muss; die Tests des Browsers
// importieren sie.
const KEYS: Record<CostKey, true> = { area: true, persons: true, units: true, direct: true, meter: true, custom: true, external: true, amounts: true, heatingSystem: true, devices: true }
const METER_TYPES: Record<MeterType, true> = { kaltwasser: true, warmwasser: true, strom: true, waerme: true, hkv: true, sonstig: true }
const MEASURES: Record<ExternalMeasure, true> = { mea: true, area: true, units: true }

const get = (v: unknown, key: string): unknown => (v !== null && typeof v === 'object' ? Reflect.get(v, key) : undefined)
const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const centsOrNull = (v: unknown): number | null | false => (v === null ? null : isWhole(v) ? v : false)
function known<T extends string>(list: Record<T, true>, v: unknown): T | null {
  for (const k of Object.keys(list)) if (k === v) return v as T
  return null
}

function readAllocation(v: unknown): Allocation | null | false {
  if (v === null) return null
  const key = known(KEYS, get(v, 'key'))
  if (!key) return false
  const meterRaw = get(v, 'meterType')
  const meterType = meterRaw === null ? null : known(METER_TYPES, meterRaw)
  if (meterRaw !== null && meterType === null) return false
  const direct = get(v, 'directUnitId')
  if (direct !== null && typeof direct !== 'string') return false
  const sharesRaw = get(v, 'customShares')
  let customShares: Record<string, number> | null = null
  if (sharesRaw !== null) {
    if (typeof sharesRaw !== 'object' || Array.isArray(sharesRaw)) return false
    customShares = {}
    for (const [id, p] of Object.entries(sharesRaw)) {
      if (typeof p !== 'number' || !Number.isFinite(p) || p < 0) return false
      customShares[id] = p
    }
  }
  const partRaw = get(v, 'participantUnitIds')
  let participantUnitIds: string[] | null = null
  if (partRaw !== null) {
    if (!Array.isArray(partRaw)) return false
    participantUnitIds = partRaw.filter((x): x is string => typeof x === 'string')
    if (participantUnitIds.length !== partRaw.length) return false
  }
  const extRaw = get(v, 'externalBasis')
  let externalBasis: Allocation['externalBasis'] = null
  if (extRaw !== null) {
    const measure = known(MEASURES, get(extRaw, 'measure'))
    const total = get(extRaw, 'total')
    if (!measure || typeof total !== 'number' || !(total > 0)) return false
    externalBasis = { measure, total }
  }
  // Die Art der Geräte (#801) fehlt bei jedem anderen Schlüssel; steht sie da, ist es eine des Schlüssels nach Geräten.
  const deviceRaw = get(v, 'deviceKind')
  if (deviceRaw !== undefined && deviceRaw !== null && !isDeviceKeyKind(deviceRaw)) return false
  return { key, meterType, directUnitId: direct, customShares, participantUnitIds, externalBasis, ...(isDeviceKeyKind(deviceRaw) ? { deviceKind: deviceRaw } : {}) }
}

const UNREADABLE = 'Die Entscheidungen zu den Zeilen sind unlesbar. Bitte laden Sie die Seite neu.'

export function parseDecisions(raw: unknown): { decisions: LineDecision[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: UNREADABLE }
  const out: LineDecision[] = []
  for (const d of raw) {
    const idx = get(d, 'idx')
    if (!isWhole(idx) || idx < 0) return { error: UNREADABLE }
    const action = get(d, 'action')
    if (action === 'dismiss') {
      out.push({ idx, action })
      continue
    }
    if (action === 'release') {
      const despite = get(d, 'despiteCandidates')
      if (despite !== undefined && typeof despite !== 'boolean') return { error: UNREADABLE }
      out.push({ idx, action, ...(despite === true ? { despiteCandidates: true } : {}) })
      continue
    }
    if (action === 'link') {
      const costItemId = get(d, 'costItemId')
      if (typeof costItemId !== 'string' || costItemId === '') return { error: UNREADABLE }
      const amountRaw = get(d, 'amountCents')
      const laborRaw = get(d, 'labor35aCents')
      const amount = amountRaw === undefined ? undefined : centsOrNull(amountRaw)
      const labor = laborRaw === undefined ? undefined : centsOrNull(laborRaw)
      const despite = get(d, 'despiteCandidates')
      const linkKindRaw = get(d, 'labor35aKind') ?? undefined
      const linkKind = readLabor35aKind(linkKindRaw)
      if (amount === false || labor === false || (linkKindRaw !== undefined && linkKind === undefined) || (despite !== undefined && typeof despite !== 'boolean')) return { error: UNREADABLE }
      out.push({
        idx, action: 'link', costItemId, ...(amount !== undefined ? { amountCents: amount } : {}), ...(labor !== undefined ? { labor35aCents: labor } : {}),
        ...(linkKind === undefined ? {} : { labor35aKind: linkKind }), ...(despite === true ? { despiteCandidates: true } : {}),
      })
      continue
    }
    if (action === 'create') {
      const f = get(d, 'fields')
      const description = get(f, 'description')
      const category = get(f, 'category')
      const key = known(KEYS, get(f, 'key'))
      const amountCents = centsOrNull(get(f, 'amountCents'))
      const labor35aCents = centsOrNull(get(f, 'labor35aCents'))
      // Art der Arbeitskosten (#698): fehlend oder `null` heißt nicht angegeben.
      const kindRaw = get(f, 'labor35aKind') ?? undefined
      const labor35aKind = readLabor35aKind(kindRaw)
      const externalTotalCents = centsOrNull(get(f, 'externalTotalCents'))
      const allocation = readAllocation(get(f, 'allocation'))
      const despite = get(d, 'despiteCandidates')
      // Die beim Buchen gewählte Einheit (#932): fehlt sie oder ist sie `null`, gilt das ganze Gebäude.
      const taxUnitId = get(f, 'taxUnitId')
      const besides = get(d, 'besides')
      const joinedRaw = get(d, 'joined')
      const joined = joinedRaw === undefined ? [] : Array.isArray(joinedRaw) ? joinedRaw.filter((x): x is number => isWhole(x) && x >= 0) : null
      if (joined === null || (Array.isArray(joinedRaw) && joined.length !== joinedRaw.length)) return { error: UNREADABLE }
      if (typeof description !== 'string' || typeof category !== 'string' || !key || amountCents === false || labor35aCents === false ||
        (kindRaw !== undefined && labor35aKind === undefined) || externalTotalCents === false || allocation === false || (despite !== undefined && typeof despite !== 'boolean') ||
        (besides !== undefined && typeof besides !== 'string') || (taxUnitId !== undefined && taxUnitId !== null && (typeof taxUnitId !== 'string' || taxUnitId === ''))) {
        return { error: UNREADABLE }
      }
      out.push({
        idx, action: 'create', ...(joined.length > 0 ? { joined } : {}), fields: { description, category, amountCents, labor35aCents, ...(labor35aKind === undefined ? {} : { labor35aKind }), key, allocation, externalTotalCents, ...(typeof taxUnitId === 'string' ? { taxUnitId } : {}) },
        ...(despite === true ? { despiteCandidates: true } : {}), ...(typeof besides === 'string' ? { besides } : {}),
      })
      continue
    }
    return { error: UNREADABLE }
  }
  return { decisions: out }
}
