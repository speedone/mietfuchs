// Die eigene Heizperiode und die Heizkostenabrechnung auf den Seiten (Heizung PR 5, Entwurf 3.1, 3.8,
// 3.11, 11.4): Überschrift und Druckkopf, die Abrechnung nur mit Heizkosten, die Auswahl der
// Heizkostenabrechnungen, ihre Fristen im Cockpit, die Heizkorrektur, die Heizperioden im
// Kostenformular und die Heizstaffel im Mietverhältnis. Ohne DOM prüfbar.
import { andList } from '../../shared/wording.ts'
import { fmtDate, fmtEuro } from './api'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { hasOwnRhythm, heatingPeriodsEndingIn, plantRules, runningHeatingPeriod, separateHeatingPlant, servesUnit } from '../../shared/heatingPeriod.ts'
import { formatDayRange, paymentYear, periodLabel } from '../../shared/period.ts'
import { taxYearOptions } from './costForm'
import { sentAtRefusal } from './sentAtStep'
import type { BillingPeriod, HeatingPlant, HeatingPrepaymentOverride, HeatingSettlementInfo, PeriodKey, PeriodRules, Settlement, Statement, Tenancy, Unit } from './types'

const sameDays = (a: Pick<BillingPeriod, 'from' | 'to'>, b: Pick<BillingPeriod, 'from' | 'to'>): boolean => a.from === b.from && a.to === b.to

// „Betriebskosten 2026, darin Heiz- und Warmwasserkosten 01.05.2025–30.04.2026“ (3.1, Ausdruck); steht in
// shared/letter.ts, weil auch der Betreff des Anschreibens sie trägt (#415).
export { settlementTitle } from '../../shared/letter.ts'

// Für den Mieter auf seiner Abrechnung (3.1, R-A4).
export function heatingOnlyNote(st: Pick<Statement, 'heatingOnly'>): string | null {
  return st.heatingOnly
    ? 'Abrechnung nur der Heizkosten: Sie haben in diesem Abrechnungszeitraum nicht mehr hier gewohnt. Abgerechnet werden Ihre Heiz- und Warmwasserkosten aus der Heizperiode, in der Sie noch hier wohnten; eine Vorauszahlung wird nicht angerechnet, denn sie steht in Ihrer letzten Abrechnung.'
    : null
}

// Für den Vermieter, nicht für den Druck (3.8, 15.1 Nr. 2).
export function recommendedDeadlineText(st: Pick<Statement, 'heatingOnly' | 'recommendedDeadline'>): string | null {
  return st.heatingOnly && st.recommendedDeadline
    ? `Empfohlene Frist für diese Abrechnung: ${fmtDate(st.recommendedDeadline)} (die Frist der Abrechnung selbst ist nicht entschieden).`
    : null
}

export const prepaymentLabel = (st: Pick<Statement, 'scope'>): string =>
  st.scope === 'heating' ? 'abzüglich geleisteter Heizvorauszahlungen' : 'abzüglich geleisteter Vorauszahlungen'

// Die Zeile zum Anpassen der gezahlten Vorauszahlung (Praxistest 0.22). Ist die Abrechnung eine Rechnung, zieht die
// Zusammenfassung darüber die Vorauszahlungen schon ab und die Zeile steht nur am Bildschirm: Sie sagt dann, was sie
// anpasst, und zeigt den Betrag ohne Minus, statt leer dazustehen.
export function prepaymentEditRow(st: Pick<Statement, 'scope' | 'prepaymentCents'>, vatInvoice: boolean): { label: string; amount: string } {
  return vatInvoice
    ? { label: 'Geleistete Vorauszahlungen (oben abgezogen)', amount: fmtEuro(st.prepaymentCents) }
    : { label: prepaymentLabel(st), amount: `− ${fmtEuro(st.prepaymentCents)}` }
}

// Bei getrennter Heizvorauszahlung weist die Gesamtabrechnung beide aus (A3); die
// Heizkostenabrechnung hat nur die eine. Ohne Heizvorauszahlung in diesem Zeitraum keine Zeilen
// (Laienprobe B18, Sichtprüfung E42): „davon Heizvorauszahlung 0,00 €“ ließ den Mieter fragen, wo
// sie geblieben ist. Gehört sie einer eigenen Heizkostenabrechnung, sagt `prepaymentNote` es.
// #712: Deckt die zweite Vorauszahlung laut Heizanlage auch Wasser/Abwasser, heißt sie so; die Angabe steht an der
// Aufstellung (`secondPrepaymentCoversWater`), eine abgeschlossene Abrechnung behält also ihren Wortlaut.
export function prepaymentSplit(st: Pick<Statement, 'scope' | 'prepaymentCents' | 'heatingPrepaymentCents' | 'secondPrepaymentCoversWater'>): { label: string; cents: number }[] {
  if (st.scope === 'heating' || st.heatingPrepaymentCents === undefined || st.heatingPrepaymentCents === 0) return []
  return [
    { label: `davon ${secondPrepaymentLabel(st.secondPrepaymentCoversWater, 'prepayment')}`, cents: st.heatingPrepaymentCents },
    { label: 'davon übrige Vorauszahlungen', cents: st.prepaymentCents - st.heatingPrepaymentCents },
  ]
}

// Laienprobe B17: Die Heizkostenabrechnung sprach von „Betriebskosten“ und „Nebenkostenvorauszahlung“,
// während die Betriebskostenabrechnung desselben Zeitraums eine andere „Nebenkostenvorauszahlung“
// nannte. Jede Abrechnung benennt jetzt, was sie abrechnet.
export const totalLabel = (st: Pick<Statement, 'scope'>): string => (st.scope === 'heating' ? 'Summe Ihrer Heizkosten' : 'Summe Ihrer Betriebskosten')
// Durchsicht #297 S-C: „ohne Heizung“ gilt, wenn der Vorschlag dieser Abrechnung die Heizkosten auslässt (der Server
// sagt es), nicht schon, weil das Objekt irgendwann getrennte Heizkostenabrechnungen hatte. Eine vorher abgeschlossene
// Abrechnung kennt das Feld nicht; dann zählt, ob in ihrem Zeitraum eine getrennte Heizkostenabrechnung endet.
export function suggestionWithoutHeating(data: Pick<Settlement, 'suggestionWithoutHeating' | 'separateHeating'>, target: { plantId: string; period: PeriodKey } | null, choicesInPeriod: number): boolean {
  if (target !== null) return false
  return data.suggestionWithoutHeating ?? choicesInPeriod > 0
}

export { adjustedPrepaymentLabel } from '../../shared/letter.ts'

// Die Heizkostenabrechnungen, deren Heizperiode im gewählten Zeitraum endet: Sie gehören zu diesem Abrechnungsjahr, auch wenn
// sie ihre eigene Frist haben. Die Regel steht in shared/heatingPeriod.ts, die Übersicht „Ergebnis je Mieter“ nimmt dieselbe.
export { heatingChoices } from '../../shared/heatingPeriod.ts'

export function settlementPaths(param: string, target: { plantId: string; period: PeriodKey } | null): { load: string; close: string; history: string } {
  const base = target ? `/api/heating-settlement/${target.plantId}/${target.period}` : `/api/settlement/${param}`
  return { load: base, close: `${base}/close`, history: `${base}/history` }
}

// „✎ anpassen“ in der Heizkostenabrechnung: die endgültige Heizkorrektur der Heizperiode; sie ersetzt
// eine vorläufige (D2). `null` setzt zurück.
export function heatingOverridesWith(tenancy: Pick<Tenancy, 'heatingPrepaymentOverrides'>, plantId: string, period: PeriodKey, cents: number | null): HeatingPrepaymentOverride[] {
  const rest = (tenancy.heatingPrepaymentOverrides ?? []).filter((o) => !(o.plantId === plantId && o.period === period))
  return cents === null ? rest : [...rest, { plantId, period, cents, provisional: false, fromMonth: null, toMonth: null }]
}

// `cta`: die Beschriftung des Sprungs, wenn sie nicht „Zur Abrechnung“ ist.
export type HeatingDeadlineRow = { key: string; label: string; level: 'gruen' | 'gelb' | 'rot'; text: string; cta?: string }

// Das Cockpit führt jede beendete Heizperiode nach Weg d mit ihrer eigenen Frist (3.1, B3).
export function cockpitHeatingRows(list: readonly HeatingSettlementInfo[], today: string): HeatingDeadlineRow[] {
  return list.filter((h) => h.period.to < today).map((h) => {
    const label = `Heizkostenabrechnung ${h.period.label}${h.plantName ? ` (${h.plantName})` : ''}`
    const key = `${h.plantId}|${h.period.key}`
    // #699: versendet ist sie erst an alle; dann zählt das späteste Datum.
    const missing = h.closed?.notSentTo ?? []
    const sent = missing.length > 0 ? null : h.closed?.lastSentAt ?? h.closed?.sentAt ?? null
    const open = missing.length > 0 ? `noch nicht versendet an ${andList(missing)}` : 'noch nicht versendet'
    const last = h.closed?.lastSentAt ? 'Zuletzt versendet' : 'Versendet'
    // #337: Ein vor der Prüfung gespeichertes Datum nach heute oder vor dem Ende der Heizperiode ist kein Versand.
    const implausible = sent !== null ? sentAtRefusal(sent, h.period.to, today) : null
    if (sent !== null && implausible) {
      return { key, label, level: 'gelb', cta: 'Versanddatum prüfen', text: `Als Versanddatum ist der ${fmtDate(sent)} eingetragen. ${implausible}` }
    }
    if (sent !== null) {
      return sent <= h.deadline
        ? { key, label, level: 'gruen', text: `${last} am ${fmtDate(sent)}, vor Ablauf der Frist.` }
        : { key, label, level: 'rot', text: `${last} am ${fmtDate(sent)}, nach Ablauf der Frist ${fmtDate(h.deadline)}.` }
    }
    if (today > h.deadline) return { key, label, level: 'rot', text: `Frist ${fmtDate(h.deadline)} abgelaufen${missing.length > 0 ? `, ${open}` : ''}; eine Nachforderung ist in der Regel ausgeschlossen, außer Sie haben die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 3 BGB).` }
    return { key, label, level: 'gelb', text: `Frist ${fmtDate(h.deadline)}, ${open}.` }
  })
}

// Die Heizperioden, die das Kostenformular bei einer Heizposition anbietet: je Anlage mit eigener
// Heizperiode die, die im gewählten Zeitraum enden (Entwurf 3.0). #690: Mit `today` dazu die laufende, wenn sie erst
// nach dem gewählten Zeitraum endet (`current`, immer zuletzt: Vorgabe ist die erste, also die endende, wenn es eine gibt;
// endet in einem Rumpfzeitraum keine, ist die laufende die einzige und damit vorgewählt); sonst ließen sich ihre
// Kosten erst erfassen, wenn die Auswahl den nächsten Zeitraum des Objekts anbietet.
export type HeatingItemOption = { value: string; label: string; startYear: number; endYear: number; current?: true }

export function heatingItemPeriods(plants: readonly HeatingPlant[], objectRules: PeriodRules, p: Pick<BillingPeriod, 'from' | 'to'>, today?: string): { plantId: string; options: HeatingItemOption[] }[] {
  // Laienprobe B13: mit Tagen, denn „2025/2026“ heißt beim Objekt etwas anderes als bei der Heizung.
  const option = (h: BillingPeriod): HeatingItemOption => ({
    value: h.key, label: `Heizperiode ${periodLabel(h)}${h.short ? '' : ` (${formatDayRange(h.from, h.to)})`}`, startYear: Number(h.from.slice(0, 4)), endYear: Number(h.to.slice(0, 4)),
  })
  return plants.filter((plant) => hasOwnRhythm(plant)).map((plant) => {
    const rules = plantRules(plant, objectRules)
    const current = today === undefined ? null : runningHeatingPeriod(rules, p, today)
    return {
      plantId: plant.id,
      options: [
        ...heatingPeriodsEndingIn(rules, p).map(option),
        ...(current ? [{ ...option(current), label: `${option(current).label}, läuft noch`, current: true as const }] : []),
      ],
    }
  })
}

// Die Heizperiode einer Heizposition aus der Auswahl des Formulars: die gewählte, ohne Wahl die Vorgabe (die erste: die
// endende, in einem Rumpfzeitraum ohne endende die laufende). Eine Stelle für das Formular (Schlüssel, Ziel, Jahr der Zahlung, gespeicherter Zeitraum) und die Frage
// beim Schornsteinfeger (#724), damit beide mit derselben Heizperiode `selfActive` fragen (#690). `undefined` ohne eigene
// Heizperiode der Anlage; dann gilt der Zeitraum des Objekts.
export function chosenHeatingPeriod(own: { options: readonly HeatingItemOption[] } | undefined, chosen: string): HeatingItemOption | undefined {
  return own?.options.find((o) => o.value === (chosen || own.options[0]?.value))
}

// #690: Eine Position der laufenden Heizperiode steht auf der Seite Kosten, zählt aber nicht zum gewählten Zeitraum.
export const RUNNING_PERIOD_NOTE = 'Laufende Heizperiode: zählt erst in der Abrechnung des Zeitraums, in dem sie endet.'

// Die Positionen eines Zeitraums auf der Seite Kosten: seine eigenen und die Heizpositionen der
// Heizperioden, die darin enden.
export function itemsOfPeriod<T extends { period: string; heatingPlantId?: string | null }>(items: readonly T[], key: string, heatingKeys: readonly { plantId: string; key: string }[]): T[] {
  return items.filter((c) => (c.heatingPlantId ? heatingKeys.some((h) => h.plantId === c.heatingPlantId && h.key === c.period) : false) || (c.period === key && !heatingKeys.some((h) => h.plantId === c.heatingPlantId)))
}

// Rechnet die Anlage, die die Wohnung versorgt, die Heizkosten getrennt ab (offene Spanne nach Weg d
// oder H = P mit getrennter Vorauszahlung)? Dann fragen Mietverhältnis und Mieterwechsel die
// Heizvorauszahlung mit ab (Durchsicht von #231, Important 2).
export function separateHeatingFor(unit: Pick<Unit, 'id' | 'noConnection'>, plants: readonly HeatingPlant[]): boolean {
  return separateHeatingPlant(unit, plants) !== null
}

// Die Anlage, die die Heizkosten der Wohnung getrennt abrechnet, für den Satz am Mietverhältnis; seit der
// Integrationsdurchsicht 0.21 (K4) in shared/heatingPeriod.ts, denn auch das Einlesen aus einer Tabelle fragt sie.
export { separateHeatingPlant }

// Das Jahr der Zahlung einer Heizposition unter ihrer Heizperiode (Entwurf 3.10, Durchsicht von #231):
// Reicht die Heizperiode über zwei Kalenderjahre, ist es Pflicht; vorbelegt nach `paymentYear`. Liegt sie in
// einem Kalenderjahr, gibt es kein Feld, auch wenn der Abrechnungszeitraum des Objekts über zwei
// Jahre reicht. Seit #478 (E2, E4, Durchsicht Befund 5) wie im übrigen Formular: zur Wahl die übliche Spanne
// (`taxYearOptions`, wie der Server prüft) samt einem gespeicherten Jahr außerhalb, und ein gespeichertes Jahr, das vom
// Kalenderjahr der Heizperiode abweicht, ist sichtbar; leer heißt dort „wie die Heizperiode“.
export function heatingTaxYear(h: { startYear: number; endYear: number }, taxYear: string, invoiceDate?: string | null, stored: number | null = null): { show: boolean; years: number[]; fallback: string; valid: boolean } {
  const calendar = h.startYear === h.endYear
  if (calendar && (stored === null || stored === h.startYear)) return { show: false, years: [], fallback: '', valid: true }
  const years = taxYearOptions(h, stored)
  if (calendar) return { show: true, years, fallback: '', valid: taxYear === '' || years.includes(Number(taxYear)) }
  // Vorbelegt nur mit dem Rechnungsdatum des Belegs (Entwurf 3.10), nach derselben Regel wie
  // Belegbuchung und Repository (`paymentYear`), geklemmt. Ohne Beleg bleibt das Feld leer
  // (Laienprobe B15): Ein still vorbelegtes Jahr des Endes stellte Abschläge, die im Jahr des Beginns
  // gezahlt wurden, in die Anlage V des Folgejahres, und niemand hätte es gewählt.
  const fallback = invoiceDate ? String(paymentYear({ from: `${h.startYear}-01-01`, to: `${h.endYear}-12-31` }, invoiceDate).year) : ''
  return { show: true, years, fallback, valid: years.includes(Number(taxYear)) && taxYear !== '' }
}

// #704: Am Mietverhältnis steht ein Feld „NK-Vorauszahlung“; dass sich eine eigene Vorauszahlung für Heizung und Warmwasser
// führen lässt und wo, sagte nichts. Der Satz steht unter der Staffel und nennt den Knopf, den es für die Anlage der
// Wohnung gibt (`separateActions` in heatingPeriodForm.ts). **Er schweigt, wo er in die Irre führte**: Trägt das
// Mietverhältnis schon eine Heizstaffel (`hasHeatingSchedule`), ist die NK-Staffel nicht die Summe, und wer „Tragen Sie
// hier die Summe ein“ folgte, zählte die Heizvorauszahlung doppelt (Durchsicht M3). Ebenso, wenn es Anlagen gibt, aber
// keine die Wohnung versorgt, und nach einem Kesseltausch, wo das Aufteilen nicht geht (K5, M5).
export function prepaymentSplitHint(unit: Pick<Unit, 'id' | 'noConnection'>, plants: readonly HeatingPlant[], hasHeatingSchedule: boolean): string | null {
  if (hasHeatingSchedule || separateHeatingPlant(unit, plants) !== null) return null
  const ask = 'Zahlt der Mieter eine eigene Vorauszahlung für Heizung und Warmwasser?'
  if (plants.length === 0) return `${ask} Tragen Sie hier die Summe ein und richten Sie in der Karte „Heizung“ die Heizung ein; dort teilen Sie die Vorauszahlung danach auf.`
  const plant = plants.find((p) => servesUnit(p, unit))
  if (!plant) return null
  if ((plant.endsOn ?? null) !== null || (plant.replacesPlantId ?? null) !== null) return null
  if (hasOwnRhythm(plant)) return `${ask} Tragen Sie hier die Summe ein. Aufgeteilt wird sie in der Karte „Heizung“ mit „Getrennte Heizkostenabrechnung einschalten“; die Heizkosten bekommen dann je Heizperiode eine eigene Abrechnung.`
  return `${ask} Tragen Sie hier die Summe ein und teilen Sie sie in der Karte „Heizung“ mit „Vorauszahlung aufteilen“ auf.`
}
