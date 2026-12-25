import { readableOr } from '../../shared/time/day.ts'
import type { TenancyVatStep } from '../../shared/types.ts'
import type { CaretakerTask, CaretakerTaskSpan, CostItem, CostModel, HeatingModel, NotSettled, ParkingMode, RentDueRule, SelfSupplyKind, Tenancy, Unit, UnitKind } from './types'
import { effectiveRentDue } from '../../shared/rentDue.ts'
import { fmtDate, fmtEuro, parseEuro } from './api'
import { usageAt } from '../../shared/unitUsage.ts'
import { garageLike, isNonResidential, kindAt, type KindUnit } from '../../shared/unitKind.ts'
import { overlapsOf } from '../../shared/tenancyOverlap.ts'
import { andList } from '../../shared/wording.ts'
import { compareText } from '../../shared/apportion.ts'
import type { Problem } from './formProblems'
import { DELETE_UNDO } from './unitForm'
import { ANY_UNIT_WORD, FLAT_WORD, UNIT_WORDS, accusative, dative, its, located, nominative, nonResidential, type UnitWord } from './unitWord'
import type { RentRowField } from './rentKindForm'
import { monthLabel, parseMonthText } from './monthText'
import { co2SelfSupply, halfSplitEnactedOn } from '../../shared/law/co2kostaufg.ts'
import { germanDate, LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { bgbRentDueAtStart } from '../../shared/law/bgb-betrkv.ts'
import { monthShare, rateAtMonth, rateInMonth } from '../../shared/monthRate.ts'
import { depositLimit } from '../../shared/deposit.ts'
import { notSettledReason } from '../../shared/notSettledReason.ts'

// Das Nebenkostenmodell am Mietverhältnis (#93) in der Oberfläche: Beschriftungen und der Rumpf.
// Die Regeln der Berechnung stehen in calc.ts, die Monatsregel in shared/monthRate.ts; hier steht nur, wie
// sie heißen.

export const COST_MODEL_LABELS: Record<CostModel, string> = {
  settlement: 'Vorauszahlung mit Abrechnung',
  flatRate: 'Pauschale (keine Abrechnung)',
  inclusive: 'in der Miete enthalten (Inklusiv-/Warmmiete)',
}

// Für die Heizung zusätzlich „Mieter heizt selbst“ (Heizung PR 19, #97): Der Mieter bezieht Brennstoff, Wärme oder
// Strom über einen eigenen Vertrag, etwa für eine Gastherme, eine Wärmepumpe oder eine zentrale Heizung (#882). Nur hier
// wählbar, nie bei den kalten Kosten.
export const HEATING_MODEL_LABELS: Record<HeatingModel, string> = {
  ...COST_MODEL_LABELS,
  selfSupply: 'Mieter heizt selbst (eigener Vertrag für Brennstoff, Wärme oder Strom)',
}

// Das Wort für die Einheit im Formular „Mietverhältnis“ (#881): Typ, Wörter und Artikel stehen in unitWord.ts, weil auch
// Einheiten, Stellplatz und Mieterwechsel sie brauchen; hier nur die Regel für das Formular.
export { FLAT_WORD, type UnitWord } from './unitWord'
// Die Regel (#881): Ist eine Einheit gewählt, das Wort ihrer Art am Einzug (ohne lesbaren Einzug heute, wie
// `unitKindAtStart`); ohne gewählte Art „Wohnung“. Ist keine gewählt, „Einheit“, sobald eine Einheit des Objekts heute eine
// andere Art als Wohnung hat, sonst „Wohnung“. Wer nur Wohnungen vermietet oder keine Art gewählt hat, liest alles wie bisher.
export function tenancyUnitWord(units: readonly (Pick<Unit, 'id'> & KindUnit)[], unitId: string, start: string, today: string): UnitWord {
  if (unitId) return UNIT_WORDS[unitKindAtStart(units, unitId, start, today) ?? 'wohnung']
  const parentOf = (u: KindUnit) => (u.parentUnitId ? units.find((x) => x.id === u.parentUnitId) : undefined)
  const other = units.some((u) => {
    const kind = kindAt(u, today, parentOf(u))
    return kind !== null && kind !== 'wohnung'
  })
  return other ? ANY_UNIT_WORD : FLAT_WORD
}

// Welche Heizung der Mieter selbst betreibt (Durchsicht S-2). Bei der zentralen Heizung prüft die Abrechnung, ob ihr
// Betriebsstrom im Allgemeinstrom steckt; bei der Heizung in der Einheit läuft er über den Zähler des Mieters. #882: auch
// eine Wärmepumpe, und die Einheit nach ihrer Art.
export function selfSupplyKindOptions(w: UnitWord = FLAT_WORD): { value: SelfSupplyKind | ''; label: string }[] {
  return [
    { value: '', label: 'Keine Angabe' },
    { value: 'perUnit', label: `Eine Heizung ${located(w)}, etwa eine Gastherme oder eine Wärmepumpe` },
    { value: 'central', label: 'Eine zentrale Heizung im Haus, deren Brennstoff der Mieter bezieht' },
  ]
}
export const SELF_SUPPLY_KIND_OPTIONS = selfSupplyKindOptions()

// Der Satz unter der Auswahl, wenn der Mieter selbst heizt (Prüfung M1, S1; § 6 Abs. 2 Satz 3, 6 CO2KostAufG).
// #882: Heizt er mit Strom, gibt es keine CO₂-Kosten nach dem CO2KostAufG: Es gilt für Gebäude, in denen Brennstoffe zur
// Wärmeerzeugung genutzt werden, für die nach § 7 Abs. 4 BEHG Standardwerte festgelegt sind, und teilt die CO₂-Kosten in
// den Kosten der Brennstoffe oder der Wärmelieferung auf (§ 2 Abs. 1 und 2 CO2KostAufG). Brennstoffe nach dem BEHG sind
// die Waren aus Anlage 1 BEHG; elektrischer Strom (KN 2716) steht nicht darin (Nr. 2 nennt 2701, 2702 und 2704 bis 2715).
const SELF = valueAt(co2SelfSupply, LAW_AS_OF)
export function selfSupplyTenancyHint(w: UnitWord = FLAT_WORD): string {
  return `Der Mieter bezieht Brennstoff, Wärme oder Strom über einen eigenen Vertrag, etwa für eine Gastherme oder eine Wärmepumpe ${located(w)} oder für eine zentrale Heizung, deren Brennstoff er selbst kauft. ` +
    'Wartung und Betriebsstrom, die Sie tragen, rechnet Mietfuchs weiter ab. ' +
    `Den Anteil seiner CO₂-Kosten, den nach dem Stufenmodell Sie tragen, kann er binnen ${SELF.claimMonths} Monaten nach der Abrechnung seines Lieferanten in Textform von Ihnen verlangen (§ 6 Abs. 2 CO2KostAufG); erfassen Sie seine Anzeige auf der Seite Kosten unter „CO₂-Erstattung“. ` +
    `Bei Abschluss eines Mietvertrags ab dem ${germanDate(halfSplitEnactedOn())} und beim Einbau einer Heizung nach § 43 GModG müssen Sie ihn in Textform auf den Erstattungsanspruch und auf die Pflicht nach § 43 Abs. 1 GModG hinweisen (§ 6 Abs. 2 Satz 6 CO2KostAufG). ` +
    'Heizt der Mieter mit Strom, etwa mit einer Wärmepumpe oder einer Nachtspeicherheizung, sind keine CO₂-Kosten aufzuteilen, und hier ist nichts zu tun: Das CO2KostAufG teilt nur die CO₂-Kosten in Brennstoffen nach dem Brennstoffemissionshandelsgesetz und in gelieferter Wärme auf; Strom ist kein solcher Brennstoff (§ 2 Abs. 1 und 2 CO2KostAufG, Anlage 1 BEHG).'
}
export const SELF_SUPPLY_TENANCY_HINT = selfSupplyTenancyHint()

// #890: Ein Stellplatz oder Lager ohne Fläche trägt keine Heizkosten: Die Abrechnung nimmt ihn aus der Heizkostenverteilung
// (`garageLike` in shared/unitKind.ts, `outsideHeating` in calc.ts), gleich was am Mietverhältnis steht. Die Frage „Heizung
// und Warmwasser“ entfällt dann, solange die Vorgabe „Abrechnung“ gespeichert ist; ein anderer gespeicherter Wert bleibt
// sichtbar und änderbar. Gespeichert wird nichts anderes als vorher, die Verteilung bleibt also gleich. Ohne gewählte Art
// bleibt die Frage (die Vermutung von #135 kennt das Formular nicht).
export const asksHeatingModel = (kind: UnitKind | null, areaM2: number, heatingModel: HeatingModel): boolean =>
  !(heatingModel === 'settlement' && kind !== null && garageLike(kind, false, areaM2))
export const noHeatingNote = (w: UnitWord): string =>
  `Heizung und Warmwasser: ${{ f: 'Eine', m: 'Ein', n: 'Ein' }[w.gender]} ${w.noun} ohne Fläche trägt keine Heizkosten; hier ist nichts zu wählen.`

// Die Staffel der Pauschale erscheint nur, wenn eine der beiden Arten pauschal ist. Sie ist eine
// eigene Staffel und nicht die der Vorauszahlung: Das Mietkonto führt sie im Soll, die
// Abrechnung rechnet sie nie an.
export function showsFlatRates(costModel: CostModel | undefined, heatingModel: HeatingModel | undefined): boolean {
  return costModel === 'flatRate' || heatingModel === 'flatRate'
}

// „Abrechnung“ ist die Voreinstellung und wird als null gespeichert.
export function costModelBody(costModel: CostModel, heatingModel: HeatingModel): { costModel: CostModel | null, heatingModel: HeatingModel | null } {
  return {
    costModel: costModel === 'settlement' ? null : costModel,
    heatingModel: heatingModel === 'settlement' ? null : heatingModel,
  }
}

// Eine Zeile „Ohne Abrechnung“ auf der Seite Abrechnung: Name, Wohnung und Grund.
export function notSettledText(n: NotSettled): string {
  return `${n.tenantName} (${n.unitName}): ${notSettledReason(n)}`
}

// Das Kennzeichen in der Liste der Mietverhältnisse (#142): nichts, solange beides abgerechnet
// wird, denn das ist der Normalfall. Sind beide Arten gleich, ein Wort, sonst beide getrennt.
const SHORT: Record<HeatingModel, string> = { settlement: 'abgerechnet', flatRate: 'pauschal', inclusive: 'inklusiv', selfSupply: 'selbst' }
export function costModelBadge(costModel: CostModel | null | undefined, heatingModel: HeatingModel | null | undefined): string | null {
  const cold = costModel ?? 'settlement'
  const heat = heatingModel ?? 'settlement'
  if (cold === 'settlement' && heat === 'settlement') return null
  // Heizt der Mieter selbst und wird kalt abgerechnet, genügt die Heizung (Heizung PR 19).
  if (cold === 'settlement' && heat === 'selfSupply') return 'Heizung selbst'
  if (cold === heat) return cold === 'flatRate' ? 'Pauschale' : 'inklusiv'
  return `kalt ${SHORT[cold]} · Heizung ${SHORT[heat]}`
}

// Personenzahl aus dem Formular (#135): eine ganze Zahl ab 0. Null ist eine Angabe, etwa bei einer
// vermieteten Garage oder einem Stellplatz, die dann beim Personenschlüssel nicht mitzählen; ein
// leeres Feld ist dagegen keine, sonst würde aus einer vergessenen Eingabe still eine 0.
export function parsePersons(text: string): number | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null
  return Number(t)
}

export const PERSONS_HINT = 'Personen bitte als ganze Zahl ab 0 angeben; 0 für Garage, Stellplatz oder Lager.'

// #880: Bei einer Einheit ohne Wohnzweck (Gewerbe, Stellplatz, Lager; `isNonResidential`) ist die Personenzahl keine
// Pflicht, wie die Einheit selbst bei Gewerbe keine Personen fragt (`personsAsked`, unitForm.ts). Leer gelassen gilt 0,
// genau wie die Eingabe 0 vorher: Server und Berechnung sehen dieselbe Staffel, beim Personenschlüssel zählt die Einheit
// nicht mit. Die Art ist die am Einzug (`unitKindAtStart`), wie für die Grenze der Kaution im selben Formular; ohne
// gewählte Art bleibt es Pflicht wie bisher.
export const personsRequired = (kind: UnitKind | null): boolean => !isNonResidential(kind)
export const PERSONS_OPTIONAL_HINT = 'Ohne Wohnzweck keine Pflichtangabe: Leer gelassen gilt 0, Kosten nach Personen trägt diese Einheit dann nicht.'
// Der Text der Personenzahl, wie er gelesen wird: leer bei einer Einheit ohne Wohnzweck heißt 0.
export const personsText = (text: string, kind: UnitKind | null): string => (!personsRequired(kind) && text.trim() === '' ? '0' : text)

// Die Personen-Staffel aus den Formularzeilen. Eine erste Zeile ohne Datum gilt ab Einzug.
export function buildPersonHistory(
  rows: { from: string, persons: string }[],
  start: string,
  // #880: die Art der Einheit am Einzug; ohne Wohnzweck gilt eine leere erste Zeile als 0.
  kind: UnitKind | null = null,
): { error: string } | { personHistory: { from: string, persons: number }[] } {
  if (rows.length === 0) return { error: 'Mindestens eine Personenzahl angeben.' }
  const personHistory: { from: string, persons: number }[] = []
  for (const [i, row] of rows.entries()) {
    const persons = parsePersons(i === 0 ? personsText(row.persons, kind) : row.persons)
    const from = row.from || (i === 0 ? start : '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return { error: 'Bitte Personen-Staffel prüfen: Jede weitere Zeile braucht ein Datum.' }
    if (persons === null) return { error: `Bitte Personen-Staffel prüfen: ${PERSONS_HINT}` }
    personHistory.push({ from, persons })
  }
  personHistory.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  return { personHistory }
}

// Der Monat einer Staffel (Kaltmiete, Vorauszahlung, Pauschale) kommt aus dem Monatsfeld (MonthField, #287, #346
// Schritt 5) und wird nur mit `parseMonthText` (monthText.ts) gelesen, der einen Stelle, die einen Monat liest; ein
// Tag nur als Erster, denn eine Staffel gilt ab Monatsanfang.

// Die Staffeln am Mietverhältnis, die nach Monat gelten. Der Ort für Meldungen („Kaltmiete, Zeile 2“) und die
// Beschriftung des Felds, je Staffel eindeutig (Screenreader, Tests).
export type ScheduleKind = 'baseRent' | 'prepayment' | 'flatRate' | 'heatingPrepayment' | 'parkingRent' | 'caretakerFee'
const SCHEDULES: Record<ScheduleKind, { name: string; label: string }> = {
  baseRent: { name: 'Kaltmiete', label: 'Kaltmiete gültig ab' },
  prepayment: { name: 'Vorauszahlung', label: 'Vorauszahlung gültig ab' },
  flatRate: { name: 'Pauschale', label: 'Pauschale gültig ab' },
  heatingPrepayment: { name: 'Heizvorauszahlung', label: 'Heizvorauszahlung gültig ab' },
  parkingRent: { name: 'Stellplatz', label: 'Stellplatzmiete gültig ab' },
  // #830: die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten
  caretakerFee: { name: 'Vergütung Hauswart', label: 'Vergütung Hauswart gültig ab' },
}
export const scheduleLabel = (kind: ScheduleKind): string => SCHEDULES[kind].label

// Die Felder einer Staffelzeile für die Fehler-API (#346, Schritt 3): Monat und Betrag je Zeile.
export type ScheduleField = `${ScheduleKind}.${number}.${'from' | 'amount'}`
export const scheduleField = (kind: ScheduleKind, row: number, part: 'from' | 'amount'): ScheduleField => `${kind}.${row}.${part}`

// Eine Staffel aus den Zeilen des Formulars, als 'JJJJ-MM'. Ganz leere Zeilen fallen weg. Ohne Monat gilt nur
// die erste Zeile ab Einzug; in jeder weiteren ist ein fehlender Monat ein Fehler. Vorher galt `row.from ||
// start` für jede Zeile: Eine Mieterhöhung, deren Monat stehen blieb, ergab einen zweiten Eintrag zum
// Einzugsmonat, und nach „es gilt der letzte“ (schedule.ts) galt der neue Betrag rückwirkend ab Einzug
// (Durchsicht von #287). Aus demselben Grund werden zwei Zeilen zum selben Monat abgelehnt statt still
// zusammengelegt. Gemeldet wird jede Angabe auf einmal, je mit ihrem Feld (#346, Schritt 5).
export function buildSchedule(
  rows: readonly { from: string; amount: string }[],
  start: string,
  kind: ScheduleKind,
): { schedule: { from: string; monthlyCents: number }[] } | { problems: Problem<ScheduleField>[] } {
  const { name } = SCHEDULES[kind]
  const schedule: { from: string; monthlyCents: number }[] = []
  const problems: Problem<ScheduleField>[] = []
  for (const [i, row] of rows.entries()) {
    if (isBlankRow(row)) continue
    const where = `${name}, Zeile ${i + 1}`
    const fromField = scheduleField(kind, i, 'from')
    // Die erste Stufe ist die erste Zeile mit Inhalt, nicht die erste im Formular (Durchsicht, Kann 2).
    const first = startsSchedule(rows, i)
    let from: string | null = null
    const parsed = parseMonthText(row.from)
    if (parsed.kind === 'month') from = parsed.key
    else if (parsed.kind === 'invalid') problems.push({ field: fromField, short: parsed.short, text: `${where}: ${parsed.text}` })
    else if (first) from = start.slice(0, 7)
    else problems.push({ field: fromField, short: 'Monat fehlt', text: `${where}: Geben Sie den Monat ein, ab dem der Betrag gilt.` })
    const cents = parseEuro(row.amount)
    if (cents === null || cents < 0) {
      problems.push({ field: scheduleField(kind, i, 'amount'), short: cents === null ? 'Kein Betrag' : 'Betrag negativ', text: `${where}: Geben Sie den Betrag je Monat ein, etwa „800,00“.` })
    }
    if (from === null) continue
    // Eine weitere Stufe vor dem Einzug gälte nie: Die erste gilt ab Einzug, und diese läge davor
    // (etwa ein vertipptes Jahr bei einer Mieterhöhung; Durchsicht, Kann 1).
    if (!first && from < start.slice(0, 7)) {
      problems.push({ field: fromField, short: 'Vor dem Einzug', text: `${where}: Die Zeile ab ${monthLabel(from)} liegt vor dem Einzug (${monthLabel(start.slice(0, 7))}) und gälte deshalb nie. Bitte prüfen Sie Monat und Jahr.` })
      continue
    }
    if (schedule.some((e) => e.from === from)) {
      problems.push({ field: fromField, short: 'Monat doppelt', text: `${where}: Eine andere Zeile gilt schon ab ${monthLabel(from)}. Geben Sie jeder Zeile einen eigenen Monat.` })
      continue
    }
    if (cents !== null && cents >= 0) schedule.push({ from, monthlyCents: cents })
  }
  return problems.length > 0 ? { problems } : { schedule }
}

const isBlankRow = (row: { from: string; amount: string }): boolean => !row.from.trim() && !row.amount.trim()

// Beginnt Zeile i die Staffel, steht also davor keine Zeile mit Inhalt? Nur dort heißt ein leerer
// Monat „ab Einzug“, beim Speichern wie im Feld.
export function startsSchedule(rows: readonly { from: string; amount: string }[], i: number): boolean {
  return rows.slice(0, i).every(isBlankRow)
}

// Der Anteil im angebrochenen Ein- und Auszugsmonat als Satz unter der Staffel. Die Staffel nennt nur
// Monate; ohne diesen Satz läse man „ab 10.2026“ bei Einzug am 15.10. als vollen Oktober. Gerechnet
// mit derselben Monatsregel wie Abrechnung und Mietkonto (shared/monthRate.ts). `null`, solange ein
// Datum oder die Staffel noch nicht stimmt (die Meldung dazu kommt beim Speichern), bei vollen Monaten
// und bei einer Rate von 0.
export function partialMonthNote(rows: readonly { from: string; amount: string }[], start: string, end: string, kind: ScheduleKind): string | null {
  // Die Form allein genügt nicht: „2025-13-01“ hat sie und ist kein Tag (`readableOr`).
  return readableOr(() => partialMonthNoteOf(rows, start, end, kind), null)
}
function partialMonthNoteOf(rows: readonly { from: string; amount: string }[], start: string, end: string, kind: ScheduleKind): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/
  if (!iso.test(start) || (iso.test(end) && end < start)) return null
  const t = { start, end: iso.test(end) ? end : null }
  const built = buildSchedule(rows, start, kind)
  if ('problems' in built) return null
  const months = [...new Set([start.slice(0, 7), ...(t.end ? [t.end.slice(0, 7)] : [])])]
  const parts = months.flatMap((m) => {
    const { days, of } = monthShare(t, m)
    const full = rateAtMonth(built.schedule, m)
    if (days >= of || full === 0) return []
    const moves = [
      ...(m === start.slice(0, 7) ? [`Einzug am ${fmtDate(start)}`] : []),
      ...(t.end && m === t.end.slice(0, 7) ? [`Auszug am ${fmtDate(t.end)}`] : []),
    ]
    const when = moves.join(', ')
    return [`${when}: Im ${monthLabel(m)} zählen ${days} von ${of} Tagen, also ${fmtEuro(rateInMonth(built.schedule, t, m))} statt ${fmtEuro(full)}.`]
  })
  return parts.length > 0 ? parts.join(' ') : null
}

// Gespeichertes 'JJJJ-MM' fürs Formular als 'MM.JJJJ'.
export function scheduleMonthText(from: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(from)
  return m ? `${m[2]}.${m[1]}` : from
}

// Die Wohnung, die der Dialog für ein neues Mietverhältnis vorwählt (#142). Vorher die erste
// überhaupt, oft die selbstgenutzte. Jetzt die erste vermietbare ohne laufendes Mietverhältnis,
// sonst die erste vermietbare, und nur wenn es keine gibt, die erste Wohnung.
export function defaultTenancyUnitId(units: Unit[], tenancies: Tenancy[], today: string): string {
  // Vermietbar heißt: heute vermietet (#259, Nutzung am Tag).
  const rentable = units.filter((u) => usageAt(u, today) === 'vermietet')
  const occupied = new Set(tenancies.filter((t) => t.end === null || t.end >= today).map((t) => t.unitId))
  return (rentable.find((u) => !occupied.has(u.id)) ?? rentable[0] ?? units[0])?.id ?? ''
}

// Die Rückfrage beim Speichern eines Mietverhältnisses, das sich mit einem anderen derselben
// Wohnung überschneidet (#204). Für die gemeinsamen Tage trügen beide Mieter die Nebenkosten der
// Wohnung voll. Meist ist ein Datum vertippt; es kann aber gewollt sein (etwa ein Untermieter, der
// als eigenes Mietverhältnis geführt wird), deshalb fragt die Oberfläche nur, und der Server lehnt
// nicht ab. Die Regel, wann sich zwei überschneiden, steht in shared/tenancyOverlap.ts.
export function overlapQuestion(
  candidate: { id?: string | null, unitId: string, start: string, end: string | null },
  tenancies: readonly Tenancy[],
  // #881: die Einheit nach ihrer Art (`tenancyUnitWord`); ohne Angabe „Wohnung“ wie bisher.
  w: UnitWord = FLAT_WORD,
): { title: string, message: string, confirmLabel: string } | null {
  if (!candidate.start || !candidate.unitId) return null
  const found = overlapsOf({ ...candidate, end: candidate.end || null }, tenancies)
  if (found.length === 0) return null
  const parts = found.map((o) => `„${o.other.tenantName}“ ${o.to === null ? `ab dem ${fmtDate(o.from)}` : `vom ${fmtDate(o.from)} bis ${fmtDate(o.to)}`}`)
  return {
    title: 'Mietverhältnisse überschneiden sich',
    message: `Dieses Mietverhältnis überschneidet sich ${w.prep} ${w.gender === 'f' ? 'derselben' : 'demselben'} ${w.noun} mit ${andList(parts)}. ` +
      `Für diese Zeit trügen beide Mieter die ${nonResidential(w) ? 'Nebenkosten' : 'Betriebskosten'} ${w.gender === 'f' ? 'der' : 'des'} ${w.genitive} voll, und die Abrechnung meldet es als Fehler. ` +
      'Ist ein Datum vertippt, korrigieren Sie bitte Einzug oder Auszug; für einen Wechsel nutzen Sie am besten den Mieterwechsel. Trotzdem speichern?',
    confirmLabel: 'Trotzdem speichern',
  }
}

// Die Spalte „Vorauszahlung je Monat“ der Mietverhältnisse (Sichtprüfung E12): die Staffel und,
// bei getrennter Heizkostenabrechnung, die Heizvorauszahlung daneben. Ohne sie sah die übrige
// Vorauszahlung nach dem Aufteilen aus wie eine gesunkene.
export function prepaymentColumn(t: Pick<Tenancy, 'prepayments' | 'heatingPrepayments' | 'flatRates'>): { label: string | null; amount: string }[] {
  const heating = t.heatingPrepayments ?? []
  // Die Pauschale steht dabei (N15 aus #341): Sie wird nie abgerechnet, aber monatlich gezahlt, und ohne sie stand „-“
  const flat = t.flatRates ?? []
  const withFrom = t.prepayments.length > 1 || heating.length > 1
  const month = (from: string) => `${from.slice(5, 7)}/${from.slice(0, 4)}`
  return [
    ...t.prepayments.map((p) => ({ label: t.prepayments.length > 1 ? `ab ${month(p.from)}:` : null, amount: fmtEuro(p.monthlyCents) })),
    ...heating.map((p) => ({ label: withFrom ? `+ Heizung ab ${month(p.from)}:` : '+ Heizung:', amount: fmtEuro(p.monthlyCents) })),
    ...flat.map((p) => ({ label: flat.length > 1 ? `Pauschale ab ${month(p.from)}:` : 'Pauschale:', amount: fmtEuro(p.monthlyCents) })),
  ]
}

// Die Pflichtangaben eines Mietverhältnisses (#346, Schritt 3), je mit Feld. Vorher stand für alle drei ein
// Satz „Bitte Mieter, Wohnung und Einzugsdatum prüfen.“, der nicht sagte, welches Feld fehlt (UI-Durchsicht M5).
export type TenancyField = 'tenantName' | 'unitId' | 'start' | 'end' | 'persons' | 'deposit' | 'contractDate' | 'returnedOn' | 'iban' | 'rentDueDay' | ScheduleField | RentRowField
// `stored`: Einzug und Auszug des gespeicherten Mietverhältnisses. Ein Auszug vor dem Einzug wird nur gemeldet, wenn
// eines der beiden Daten neu oder geändert ist (krumm, nicht kaputt, wie bei der IBAN); der Server prüft ebenso.
// #761: Die Personenzahl ist Pflicht und nicht mehr mit 2 vorbelegt; sie geht in den Personenschlüssel ein.
// #880: `kind`, die Art der Einheit am Einzug: Ohne Wohnzweck ist die Personenzahl keine Pflicht (`personsRequired`).
export function tenancyRequired(form: { tenantName: string; unitId: string; start: string; end?: string; personHistory?: readonly { persons: string }[] }, stored?: { start: string; end: string | null }, kind: UnitKind | null = null, w: UnitWord = FLAT_WORD): Problem<TenancyField>[] {
  const problems: Problem<TenancyField>[] = []
  if (!form.tenantName.trim()) problems.push({ field: 'tenantName', short: 'Mieter fehlt', text: 'Mieter: Geben Sie den Namen des Mieters ein, etwa „Familie Müller“.' })
  // #881: `w`, die Einheit nach ihrer Art (`tenancyUnitWord`), wie die Beschriftung des Felds
  if (!form.unitId) problems.push({ field: 'unitId', short: `${w.noun} fehlt`, text: `${w.noun}: Wählen Sie ${accusative(w)}, ${{ f: 'die', m: 'der', n: 'das' }[w.gender]} vermietet ist.` })
  const day = /^\d{4}-\d{2}-\d{2}$/
  if (!day.test(form.start)) problems.push({ field: 'start', short: 'Einzug fehlt', text: 'Einzug: Geben Sie das Datum des Einzugs ein.' })
  if (personsRequired(kind) && form.personHistory?.[0]?.persons.trim() === '') problems.push({ field: 'persons', short: 'Personenzahl fehlt', text: `Personen: Geben Sie die Zahl der Personen ein. ${PERSONS_HINT}` })
  const end = form.end ?? ''
  const unchanged = stored !== undefined && stored.start === form.start && (stored.end ?? '') === end
  if (!unchanged && day.test(form.start) && day.test(end) && end < form.start) {
    problems.push({ field: 'end', short: 'Auszug vor Einzug', text: `Auszug: Der Auszug (${fmtDate(end)}) liegt vor dem Einzug (${fmtDate(form.start)}). Bitte prüfen Sie beide Daten.` })
  }
  return problems
}

// Die Löschfrage eines Mietverhältnisses. Vorher stand nur „zugehörige Zahlungen und Kautionsbuchungen werden gelöscht“;
// dass damit das Mietkonto und die Steuerübersicht abgerechneter Jahre ihre Einnahmen verlieren, stand nirgends. Die
// Angaben hat die Seite schon oder holt sie über vorhandene Routen (Zahlungen, `/api/deposit-entries/statements`);
// `null` heißt, sie ließen sich nicht laden, dann steht der Satz ohne Zahlen da. `closed`: die Bezeichnungen der zuletzt
// abgeschlossenen Abrechnungen (Betriebskosten, getrennte Heizkosten), die das Mietverhältnis nennen.
// Dazu, was sonst mit dem Mietverhältnis wegfällt und die Seite zählen kann: Angaben an Kostenpositionen (Einzelbeträge,
// „nicht vereinbart“, ausdrücklich genannt; aus den geladenen Positionen, `tenancyCostLinks`), Zuordnungen seiner
// Zahlungen zum Kontoauszug (`fromBank` der Zahlungsliste) und Mieterhöhungen (`null`: nicht geladen). Die Frage
// behauptet keine Vollständigkeit: Eigene Texte im Anschreiben und CO₂-Erstattungen zählt hier niemand.
export type TenancyDeleteFacts = {
  paymentDates: readonly string[] | null
  depositEntries: number
  closed: readonly string[] | null
  costItemLinks: number
  bankLinks: number
  rentIncreases: number | null
  // Der Satz zu den Dokumenten (`documentsOnDelete(…).keep`, #802); steht wie beim Löschen der Wohnung vor `DELETE_UNDO`
  documents?: string
  // Zuordnungen als Kleinreparatur und davon bezahlte (#982, Durchsicht S5; `GET /api/tenancies/:id/dependents`)
  smallRepairs?: { count: number; paid: number }
}
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
export function tenancyDeleteMessage(facts: TenancyDeleteFacts): string {
  // Ein krummes Datum im Bestand zählt als Zahlung mit, nennt aber keinen Tag.
  const dates = facts.paymentDates === null ? null : facts.paymentDates.filter((d) => ISO_DAY.test(d)).sort()
  const count = facts.paymentDates?.length ?? 0
  const first = dates?.[0]
  const last = dates?.[dates.length - 1]
  const n = (k: number, one: string, many: string) => (k > 0 ? [`${k} ${k === 1 ? one : many}`] : [])
  const parts = [
    ...(count === 0 ? [] : first === undefined || last === undefined ? n(count, 'Zahlung', 'Zahlungen')
      : count === 1 ? [`1 Zahlung (vom ${fmtDate(first)})`] : [`${count} Zahlungen (${fmtDate(first)} bis ${fmtDate(last)})`]),
    ...n(facts.bankLinks, 'Zuordnung zum Kontoauszug', 'Zuordnungen zum Kontoauszug'),
    ...n(facts.depositEntries, 'Kautionsbuchung', 'Kautionsbuchungen'),
    ...n(facts.rentIncreases ?? 0, 'Mieterhöhung', 'Mieterhöhungen'),
    ...n(facts.costItemLinks, 'Angabe an einer Kostenposition', 'Angaben an Kostenpositionen').map((t) => `${t} (Einzelbeträge, Angaben zum Mietvertrag)`),
    ...n(facts.smallRepairs?.count ?? 0, 'Zuordnung als Kleinreparatur', 'Zuordnungen als Kleinreparatur'),
  ]
  const head = dates === null
    ? 'Mit dem Mietverhältnis werden auch seine Zahlungen samt Zuordnungen zum Kontoauszug, seine Kautionsbuchungen, Mieterhöhungen und alle weiteren Angaben zu diesem Mietverhältnis gelöscht.'
    : parts.length > 0
      ? `Mit dem Mietverhältnis werden gelöscht: ${andList(parts)}. Dazu alle weiteren Angaben zu diesem Mietverhältnis, etwa eigene Texte im Anschreiben und CO₂-Erstattungen.`
      : 'Gelöscht werden das Mietverhältnis und alle Angaben dazu; Zahlungen, Kautionsbuchungen oder Angaben an Kostenpositionen hängen nicht daran.'
  const years = first === undefined || last === undefined ? null
    : first.slice(0, 4) === last.slice(0, 4) ? `für ${first.slice(0, 4)}` : `für ${first.slice(0, 4)} bis ${last.slice(0, 4)}`
  const ledger = dates === null || count > 0
    ? ` Mietkonto und Steuerübersicht ${years ?? 'der betroffenen Jahre'} zeigen diese Zahlungen danach nicht mehr, die eingenommene Miete sinkt dort entsprechend.`
    : ''
  const repairs = (facts.smallRepairs?.paid ?? 0) > 0 ? ' Die Steuerübersicht zählt die bezahlten Kleinreparaturen danach nicht mehr als Einnahme.' : ''
  const open = facts.costItemLinks > 0 ? ' Eine offene Abrechnung rechnet danach ohne die Angaben an den Kostenpositionen.' : ''
  const reopened = 'führt den Mieter aber nicht mehr, sobald Sie sie wieder öffnen.'
  const closed = facts.closed === null
    ? ` Steht das Mietverhältnis in einer abgeschlossenen Abrechnung, bleibt sie, wie sie ist, ${reopened}`
    : facts.closed.length > 0 ? ` Das Mietverhältnis steht in einer abgeschlossenen Abrechnung (zuletzt ${andList([...facts.closed])}); sie bleibt, wie sie ist, ${reopened}` : ''
  return `${head}${ledger}${repairs}${open}${closed} Ist der Mieter nur ausgezogen, löschen Sie nicht: Tragen Sie beim Mietverhältnis den Auszug ein, dann bleibt alles erhalten.${facts.documents ? ` ${facts.documents}` : ''} ${DELETE_UNDO}`
}

// Wie viele Angaben an Kostenpositionen ein Mietverhältnis nennen: je Position ein Einzelbetrag, „nicht vereinbart“,
// „ausdrücklich genannt“ und „Schlüssel nach Geräten vereinbart“ (#801; die Tabellen, die mit dem Mietverhältnis
// wegfallen; server/src/db/schema.ts).
export function tenancyCostLinks(tenancyId: string, items: readonly Pick<CostItem, 'tenancyAmounts' | 'notAgreedTenancyIds' | 'namedTenancyIds' | 'keyAgreedTenancyIds'>[]): number {
  return items.reduce((sum, c) => sum +
    (c.tenancyAmounts && Object.hasOwn(c.tenancyAmounts, tenancyId) ? 1 : 0) +
    (c.notAgreedTenancyIds?.includes(tenancyId) ? 1 : 0) +
    (c.namedTenancyIds?.includes(tenancyId) ? 1 : 0) +
    (c.keyAgreedTenancyIds?.includes(tenancyId) ? 1 : 0), 0)
}

// ---------- Fälligkeit der Miete (#334) ----------
// Die Regel am Mietverhältnis; '' heißt „Wie im Gesetz“ und wird als null gespeichert. Die Rechnung steht in
// shared/rentDue.ts, hier stehen nur Beschriftungen, Prüfung und Rumpf.
export type RentDueChoice = '' | RentDueRule
// Der Stichtag der alten Fälligkeit aus dem Register (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB).
const OLD_LEASE_LAST = bgbRentDueAtStart.versions.find((v) => v.value === false)?.validTo ?? ''
const OLD_LEASE_UNTIL = germanDate(OLD_LEASE_LAST)
export type RentDueForm = { rentDue: RentDueChoice; rentDueDay: string; firstRentAtStart: boolean }
export const EMPTY_RENT_DUE: RentDueForm = { rentDue: '', rentDueDay: '', firstRentAtStart: false }

export const RENT_DUE_LABELS: Record<RentDueRule, string> = {
  startWorkday: 'Zu Beginn, spätestens am 3. Werktag',
  dayOfMonth: 'An einem festen Tag des Monats',
  inArrears: 'Nach Ablauf des Monats',
}
const ISO = /^\d{4}-\d{2}-\d{2}$/

// Was „Wie im Gesetz“ für dieses Mietverhältnis heißt: nach Ablauf des Monats, wenn es am 01.09.2001 schon bestand
// (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB), sonst zu Beginn (§ 556b Abs. 1 BGB). Ohne Einzug die Regel für neue Verträge.
export function legalRentDue(form: { start: string; contractDate: string }): RentDueRule {
  if (!ISO.test(form.start)) return 'startWorkday'
  return effectiveRentDue({ start: form.start, contractDate: ISO.test(form.contractDate) ? form.contractDate : null })
}

// Die Auswahl „Fälligkeit der Miete“: immer alle vier Einträge, damit der gespeicherte Wert sichtbar bleibt.
// Kurz, damit der Eintrag auch am Handy ganz zu sehen ist (Browserlauf); was „Wie im Gesetz“ für dieses Mietverhältnis
// heißt, sagt der Hinweis am Feld (`rentDueHint`).
export function rentDueOptions(): { value: RentDueChoice; label: string }[] {
  return [
    { value: '', label: 'Wie im Gesetz' },
    ...(['startWorkday', 'dayOfMonth', 'inArrears'] as const).map((value) => ({ value, label: RENT_DUE_LABELS[value] })),
  ]
}

// Der Satz unter der Auswahl. Beim Altvertrag der Hinweis auf die Vorauszahlungsklausel (BGH VIII ZR 291/09 Rn. 17), bei
// der ersten Miete bei Mietbeginn, dass die Wirksamkeit dieser Klausel nicht höchstrichterlich geklärt ist (Entwurf E8 B).
export function rentDueHint(form: RentDueForm & { start: string; contractDate: string }): string {
  const parts: string[] = []
  if (form.rentDue === '' && legalRentDue(form) === 'inArrears') {
    parts.push(`Das Mietverhältnis bestand schon am ${OLD_LEASE_UNTIL}; ohne andere Vereinbarung ist die Miete nach Ablauf des Monats fällig (Art. 229 § 3 Abs. 1 Nr. 7 EGBGB). Steht im Vertrag, dass die Miete im Voraus zu zahlen ist, wählen Sie „Zu Beginn, spätestens am 3. Werktag“.`)
  } else if (form.rentDue === '') {
    parts.push('Wie im Gesetz heißt hier: zu Beginn des Monats, spätestens am dritten Werktag; der Samstag zählt nicht (§ 556b Abs. 1 BGB). Nur wenn Ihr Vertrag etwas anderes bestimmt, wählen Sie es hier.')
  }
  if (form.rentDue === 'dayOfMonth') parts.push('Fällt der Tag auf ein Wochenende oder einen Feiertag, gilt der nächste Werktag (§ 193 BGB). In kürzeren Monaten nimmt Mietfuchs den letzten Tag, im Einzugsmonat den späteren von diesem Tag und dem dritten Werktag ab dem Einzug (Auslegung).')
  if (form.firstRentAtStart) parts.push('Ob die Klausel „Erste Miete schon bei Mietbeginn fällig“ im Formularvertrag wirksam ist, ist nicht höchstrichterlich geklärt.')
  return parts.join(' ')
}

export function rentDueFormOf(t: Pick<Tenancy, 'rentDue' | 'rentDueDay' | 'firstRentAtStart'>): RentDueForm {
  return { rentDue: t.rentDue ?? '', rentDueDay: t.rentDue === 'dayOfMonth' && typeof t.rentDueDay === 'number' ? String(t.rentDueDay) : '', firstRentAtStart: t.firstRentAtStart === true }
}

const dayOf = (text: string): number | null => (/^\s*\d{1,2}\s*$/.test(text) && Number(text) >= 1 && Number(text) <= 31 ? Number(text) : null)

export function rentDueProblems(form: RentDueForm): Problem<TenancyField>[] {
  if (form.rentDue !== 'dayOfMonth') return []
  if (form.rentDueDay.trim() === '') return [{ field: 'rentDueDay', short: 'Tag fehlt', text: 'Fälligkeit der Miete: Geben Sie den Tag des Monats ein, an dem die Miete laut Vertrag fällig ist (1 bis 31).' }]
  if (dayOf(form.rentDueDay) === null) return [{ field: 'rentDueDay', short: 'Kein Tag 1 bis 31', text: 'Fälligkeit der Miete: Der Tag des Monats ist eine ganze Zahl von 1 bis 31.' }]
  return []
}

// Was gesendet wird: nur, was sich gegenüber dem gespeicherten Stand geändert hat (beim Anlegen gegenüber „Wie im
// Gesetz“). Wechselt die Regel weg vom festen Tag, nimmt der Server den Tag selbst mit.
export function rentDueBody(form: RentDueForm, stored: Pick<Tenancy, 'rentDue' | 'rentDueDay' | 'firstRentAtStart'> | undefined): { rentDue?: RentDueRule | null; rentDueDay?: number; firstRentAtStart?: boolean } {
  const rule = form.rentDue === '' ? null : form.rentDue
  const day = rule === 'dayOfMonth' ? dayOf(form.rentDueDay) : null
  const body: { rentDue?: RentDueRule | null; rentDueDay?: number; firstRentAtStart?: boolean } = {}
  if (rule !== (stored?.rentDue ?? null)) body.rentDue = rule
  if (rule === 'dayOfMonth' && day !== null && day !== (stored?.rentDueDay ?? null)) body.rentDueDay = day
  if (form.firstRentAtStart !== (stored?.firstRentAtStart === true)) body.firstRentAtStart = form.firstRentAtStart
  return body
}

// Der Hinweis am Feld „Kaution“ (#228): Liegt die vereinbarte Kaution über dem Dreifachen der Monatsmiete ohne
// Betriebskosten, sagt das Formular es ruhig; gespeichert wird trotzdem, denn die Vereinbarung ist dann nur insoweit
// unwirksam, und Mietfuchs kennt den Vertrag nicht. Die Grenze rechnet `depositLimit` (shared/deposit.ts) aus den
// Angaben des Formulars; was sich nicht lesen lässt, ergibt keinen Hinweis (die Prüfung der Staffel meldet es selbst).
// „drei“ und „Dreifache“ stehen im Wortlaut von § 551 Abs. 1 BGB; die Zahl zum Rechnen kommt aus dem Register.
// Die Art der Einheit eines Mietverhältnisses am Einzug (#316), ein Zimmer nach seiner Wohnung; ohne lesbaren Einzug heute.
export function unitKindAtStart(units: readonly (Pick<Unit, 'id'> & KindUnit)[], unitId: string, start: string, today: string): UnitKind | null {
  const u = units.find((x) => x.id === unitId)
  if (!u) return null
  return kindAt(u, /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : today, u.parentUnitId ? units.find((x) => x.id === u.parentUnitId) : undefined)
}
export const DEPOSIT_NOT_RESIDENTIAL = 'Die Grenze von drei Monatsmieten gilt nur für Wohnraum (§ 551, § 578 BGB).'
export function depositLimitHint(form: {
  deposit: string
  start: string
  baseRents: readonly { from: string; amount: string }[]
  costModel: CostModel
  heatingModel: HeatingModel
  // Stellplatz (#829): als eigener Posten zählt seine Miete am Beginn mit (depositLimit).
  parking?: ParkingMode | ''
  parkingRents?: readonly { from: string; amount: string }[]
}, kind: UnitKind | null = null): string | null {
  const depositCents = parseEuro(form.deposit)
  // E26 (#316): Die Art der Einheit am Einzug, gewählt als Gewerbe, Stellplatz oder Lager: Die Grenze gilt nicht; § 578
  // BGB verweist nicht auf § 551 BGB. Ohne gewählte Art wie bisher.
  if (isNonResidential(kind)) return form.deposit.trim() === '' || depositCents === null ? null : DEPOSIT_NOT_RESIDENTIAL
  if (form.deposit.trim() === '' || depositCents === null || !/^\d{4}-\d{2}-\d{2}$/.test(form.start)) return null
  const scheduleOf = (rows: readonly { from: string; amount: string }[]): { from: string; monthlyCents: number }[] => {
    const out: { from: string; monthlyCents: number }[] = []
    let first = true
    for (const row of rows) {
      if (row.from.trim() === '' && row.amount.trim() === '') continue
      const month = parseMonthText(row.from)
      const from = month.kind === 'month' ? month.key : first ? form.start.slice(0, 7) : null
      first = false
      const monthlyCents = parseEuro(row.amount)
      if (from !== null && monthlyCents !== null) out.push({ from, monthlyCents })
    }
    return out
  }
  const limit = depositLimit({
    start: form.start, baseRents: scheduleOf(form.baseRents), costModel: form.costModel, heatingModel: form.heatingModel,
    ...(form.parking === 'separate' ? { parking: 'separate' as const, parkingRents: scheduleOf(form.parkingRents ?? []) } : {}),
  })
  if (limit === null || depositCents <= limit) return null
  return `Mehr als drei Monatsmieten ohne Betriebskosten (${fmtEuro(limit)}). § 551 Abs. 1 BGB erlaubt höchstens das Dreifache.`
}

// Hauswarttätigkeiten im Formular (#830, Durchsicht M3): je Zeile Art, ab und bis als Monatstext. Leeres „ab“ heißt ab
// Einzug, leeres „bis“ ohne Ende. Liefert die Liste für den Server (leer: `null`) oder den Satz zum ersten Fehler; ob
// sich zwei Zeilen überschneiden, prüft der Server mit einem eigenen Satz.
export type CaretakerTaskRow = { task: CaretakerTask; from: string; until: string }
export function buildCaretakerTasks(rows: readonly CaretakerTaskRow[], start: string): { tasks: CaretakerTaskSpan[] | null } | { problem: string } {
  const tasks: CaretakerTaskSpan[] = []
  for (const row of rows) {
    const from = parseMonthText(row.from)
    const until = parseMonthText(row.until)
    if (from.kind === 'invalid') return { problem: `Hauswarttätigkeit „${row.task}“, ab: ${from.text}` }
    if (until.kind === 'invalid') return { problem: `Hauswarttätigkeit „${row.task}“, bis: ${until.text}` }
    const first = from.kind === 'month' ? from.key : start.slice(0, 7)
    if (until.kind === 'month' && until.key < first) return { problem: `Hauswarttätigkeit „${row.task}“: Der Monat „bis“ liegt vor dem Monat „ab“.` }
    tasks.push({ task: row.task, from: first, ...(until.kind === 'month' ? { until: until.key } : {}) })
  }
  return { tasks: tasks.length > 0 ? tasks : null }
}

// Dokumente beim Löschen von Mietverhältnis und Wohnung (#802, Entwurf 5.1a; Server db/folders.ts): Voreinstellung
// „behalten“, zusammen in einem eigenen Ordner „(gelöscht)“. „Mitlöschen“ gibt es nur, wenn danach etwas tatsächlich
// gelöscht würde; was gesperrt oder aufzubewahren ist, bleibt auch dann (`documentsKeptAnyway`). Ohne Dokumente `null`.
// #881: `w`, die Einheit des Mietverhältnisses nach ihrer Art, unter der sein Ordner liegt; beim Löschen einer Einheit
// die Einheit selbst.
export function documentsOnDelete(what: 'tenancy' | 'unit', counts: { documents: number; documentsKeptAnyway: number }, w: UnitWord = FLAT_WORD): { keep: string; deleteLabel: string | null; deleteMessage: string } | null {
  const { documents, documentsKeptAnyway: kept } = counts
  // Ohne Zahl (eine Antwort ohne das Feld) keine Wahl: `undefined <= 0` wäre falsch und fragte nach Dokumenten.
  if (!(documents > 0)) return null
  const folder = what === 'tenancy' ? '„Mietverhältnis ab … (gelöscht)“' : `„<${w.noun}> (gelöscht)“`
  const where = what === 'tenancy' ? `unter ${dative(w)}` : 'unter Haus allgemein'
  const keep = documents === 1
    ? `1 Dokument bleibt erhalten, im Ordner ${folder} ${where}.`
    : `${documents} Dokumente bleiben erhalten, zusammen im Ordner ${folder} ${where}.`
  const gone = documents - kept
  const subject = what === 'tenancy' ? 'das Mietverhältnis' : nominative(w)
  const own = what === 'tenancy' ? 'seiner' : `${its(w)}er`
  const goneText = gone === 1 ? `eines ${own} Dokumente` : `${gone} ${own} Dokumente`
  const keptText = kept === 0 ? '' : ` ${kept === 1 ? '1 Dokument bleibt' : `${kept} Dokumente bleiben`}, weil ${kept === 1 ? 'es' : 'sie'} aufzubewahren oder gesperrt ${kept === 1 ? 'ist' : 'sind'}, im Ordner ${folder}.`
  return {
    keep,
    deleteLabel: gone > 0 ? 'Dokumente mitlöschen …' : null,
    deleteMessage: `Gelöscht werden ${subject} und ${goneText}; ihre Dateien liegen danach zwölf Monate im Papierkorb.${keptText}`,
  }
}

// #890, Nachprüfung 3: Hat die Einheit während einer Stufe „Stellplatz mit Umsatzsteuer“ (ab Einzug bzw. Beginn der Stufe bis
// zur nächsten Stufe) irgendwann eine andere Art als Stellplatz? Dann rechnen Abrechnung und Mietkonto diese Monate ohne
// Steuer (`parking-not-parking`), und das Formular warnt ebenso. Ein Umbau zählt ab seinem Tag.
export function parkingKindLeft(units: readonly (Pick<Unit, 'id'> & KindUnit)[], unitId: string, steps: readonly TenancyVatStep[], start: string, today: string): boolean {
  const u = units.find((x) => x.id === unitId)
  if (!u) return false
  const source = u.parentUnitId ? units.find((x) => x.id === u.parentUnitId) ?? u : u
  const begin = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : today
  const sorted = [...steps].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  return sorted.some((s, i) => {
    if (s.treatment !== 'parking') return false
    const from = `${s.from}-01` > begin ? `${s.from}-01` : begin
    const next = sorted[i + 1]
    const until = next ? `${next.from}-01` : null
    const days = [from, ...(source.kindChanges ?? []).map((c) => c.from).filter((d) => d > from && (until === null || d < until))]
    return days.some((d) => kindAt(u, d, u.parentUnitId ? source : undefined) !== 'stellplatz')
  })
}

// #991 Schritt 3: In der Tabelle der Mietverhältnisse steht je Staffel der Wert von heute (bei einem beendeten der am
// Auszug) und nur die nächste Änderung; die ganze Staffel steht im Fenster „Mietverhältnis bearbeiten“.
export function scheduleDay(t: { end: string | null }, today: string): string {
  return t.end !== null && t.end < today ? t.end : today
}
export function scheduleNow<T extends { from: string }>(rows: readonly T[], day: string): { current: T | null; next: T | null } {
  const sorted = [...rows].sort((a, b) => compareText(a.from, b.from))
  let current: T | null = null
  for (const r of sorted) if (r.from <= day) current = r
  return { current, next: sorted.find((r) => r.from > day) ?? null }
}
// „650,00 € → 680,00 € ab 03/2027“; ohne heutigen Wert „600,00 € ab 01/2025“, ohne Staffel `null`. `at`: Kaltmiete,
// Vorauszahlung und Pauschale gelten ab einem Monat, die Personenzahl ab einem Tag. `until`: das Ende des
// Mietverhältnisses; eine Stufe danach gilt nie und steht nicht da (Durchsicht).
export function scheduleText<T extends { from: string }>(rows: readonly T[], day: string, value: (row: T) => string, at: 'month' | 'day', until: string | null = null): string | null {
  const found = scheduleNow(rows, day)
  const current = found.current
  const next = found.next !== null && until !== null && found.next.from > until ? null : found.next
  const from = (row: T) => (at === 'month' ? `${row.from.slice(5, 7)}/${row.from.slice(0, 4)}` : fmtDate(row.from))
  if (current === null) return next === null ? null : `${value(next)} ab ${from(next)}`
  return next === null ? value(current) : `${value(current)} → ${value(next)} ab ${from(next)}`
}
// Die Spalte „Vorauszahlung je Monat“ mit dem heutigen Wert je Staffel (#991 Schritt 3; vorher `prepaymentColumn` mit
// jeder Stufe). Die Pauschale steht dabei wie dort (N15 aus #341).
export function prepaymentNow(t: Pick<Tenancy, 'prepayments' | 'heatingPrepayments' | 'flatRates'>, day: string, until: string | null = null): { label: string | null; amount: string }[] {
  const euro = (r: { monthlyCents: number }) => fmtEuro(r.monthlyCents)
  return [
    { label: null, amount: scheduleText(t.prepayments, day, euro, 'month', until) },
    { label: '+ Heizung:', amount: scheduleText(t.heatingPrepayments ?? [], day, euro, 'month', until) },
    { label: 'Pauschale:', amount: scheduleText(t.flatRates ?? [], day, euro, 'month', until) },
  ].flatMap((l) => (l.amount === null ? [] : [{ label: l.label, amount: l.amount }]))
}
// #991 Schritt 3: Warnung beim Tun statt eines Dauersatzes über der Tabelle. Ändert sich im Formular der Name eines
// gespeicherten Mietverhältnisses, steht der Satz mit dem Weg „Mieterwechsel stattdessen“; Speichern bleibt möglich
// (eine Heirat oder ein Tippfehler ändern den Namen ebenso).
export const NAME_CHANGE_WARNING = 'Ist eine andere Person eingezogen? Dann ist es ein Mieterwechsel: Mit einem neuen Namen hier stünde der neue Mieter auch in den Jahren des bisherigen. Ändern Sie den Namen nur, wenn derselbe Mieter jetzt anders heißt.'
export const nameChanged = (saved: string | undefined, typed: string): boolean => saved !== undefined && typed.trim() !== '' && typed.trim() !== saved.trim()

// #1071: Hinweis am Feld „Wohnung zurückerhalten am“. Ab diesem Tag läuft die Verjährung von Ersatzansprüchen wegen
// Veränderung oder Verschlechterung (§ 548 Abs. 1 Satz 2 BGB), auch wenn er vor dem Auszug liegt.
export const RETURNED_ON_HINT = 'Ab diesem Tag verjähren Forderungen wegen Schäden an der Wohnung in sechs Monaten (§ 548 BGB). Leer: Mietfuchs rechnet ab dem Auszug.'
