// Kleinreparaturklausel im Formular (#982): die Klausel am Mietverhältnis (Stammdaten) und die Zuordnung einer Reparatur
// an der Kostenposition (Seite Kosten). Rechnen und Prüfen tut shared/smallRepair.ts; hier stehen Zustand, Rumpf, Optionen
// der Auswahlfelder und Texte.
import { fmtDate, fmtEuro, parseEuro } from './api'
import {
  readSmallRepairAssignment, readSmallRepairClause, smallRepairClauseNotes, smallRepairCommercial, smallRepairCommercialOn, smallRepairDoubleText, smallRepairOpted, smallRepairYear,
  SMALL_REPAIR_CATEGORY, yearOfRepair,
  type SmallRepairLine, type SmallRepairOverviewRow, type SmallRepairReason,
} from '../../shared/smallRepair.ts'
import type { CostItem, SmallRepairAssignment, SmallRepairClause, SmallRepairYearBasis, Tenancy, Unit } from './types'
import type { KindUnit } from '../../shared/unitKind.ts'

// ---------- Klausel am Mietverhältnis ----------

export type SmallRepairClauseForm = { enabled: boolean; perRepair: string; yearAmount: string; yearPercent: string; yearBasis: SmallRepairYearBasis }

export const EMPTY_SMALL_REPAIR_CLAUSE: SmallRepairClauseForm = { enabled: false, perRepair: '', yearAmount: '', yearPercent: '', yearBasis: 'cold' }

// Bei einer Inklusivmiete (Durchsicht S3) ist die Kaltmiete der Staffel die Inklusivmiete; das Auswahlfeld nennt sie so.
export const smallRepairBasisOptions = (inclusive: boolean): readonly { value: SmallRepairYearBasis; label: string }[] => [
  { value: 'cold', label: inclusive ? 'Inklusivmiete' : 'Nettokaltmiete' },
  { value: 'gross', label: 'Miete samt Vorauszahlungen' },
]

export const SMALL_REPAIR_INCLUSIVE_HINT = 'Die Inklusivmiete enthält die Betriebskosten. Die Jahresmiete ist damit höher als eine Nettokaltmiete, und ein Anteil davon ergibt eine höhere Jahresgrenze.'

const centsText = (cents: number | undefined): string => (cents === undefined ? '' : (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const tenthsText = (tenths: number | undefined): string => (tenths === undefined ? '' : (tenths / 10).toLocaleString('de-DE'))

export function smallRepairClauseFormOf(clause: SmallRepairClause | undefined): SmallRepairClauseForm {
  if (clause === undefined) return EMPTY_SMALL_REPAIR_CLAUSE
  return {
    enabled: true, perRepair: centsText(clause.perRepairCents), yearAmount: centsText(clause.yearCents),
    yearPercent: tenthsText(clause.yearPercentTenths), yearBasis: clause.yearBasis ?? 'cold',
  }
}

// Prozent mit Komma oder Punkt, auf ein Zehntel genau.
function parsePercentTenths(text: string): number | null {
  const t = text.trim().replace('%', '').trim().replace(',', '.')
  if (!/^\d+(\.\d)?$/.test(t)) return null
  return Math.round(Number(t) * 10)
}

// Der Rumpf für `smallRepair` am Mietverhältnis: `null` ohne Klausel, sonst die geprüfte Klausel; ein Fehler ist ein Satz.
export function smallRepairClauseBody(form: SmallRepairClauseForm): { clause: SmallRepairClause | null } | { problem: string } {
  if (!form.enabled) return { clause: null }
  const perRepairCents = parseEuro(form.perRepair)
  if (perRepairCents === null) return { problem: 'Kleinreparaturklausel: Geben Sie die Grenze je Reparatur als Betrag an, etwa 100,00.' }
  const yearCents = form.yearAmount.trim() === '' ? undefined : parseEuro(form.yearAmount)
  if (yearCents === null) return { problem: 'Kleinreparaturklausel: Die Jahresgrenze ist kein Betrag.' }
  const yearPercentTenths = form.yearPercent.trim() === '' ? undefined : parsePercentTenths(form.yearPercent)
  if (yearPercentTenths === null) return { problem: 'Kleinreparaturklausel: Der Anteil der Jahresmiete ist keine Zahl, etwa 6 oder 6,5.' }
  const read = readSmallRepairClause({
    perRepairCents, ...(yearCents !== undefined ? { yearCents } : {}),
    ...(yearPercentTenths !== undefined ? { yearPercentTenths, yearBasis: form.yearBasis } : {}),
  })
  return 'problem' in read ? read : { clause: read.clause ?? null }
}

export function smallRepairClauseText(clause: SmallRepairClause, inclusive = false): string {
  const year = [
    ...(clause.yearCents !== undefined ? [fmtEuro(clause.yearCents)] : []),
    ...(clause.yearPercentTenths !== undefined
      ? [`${tenthsText(clause.yearPercentTenths)} % der ${clause.yearBasis === 'gross' ? 'Miete samt Vorauszahlungen' : inclusive ? 'Inklusivmiete' : 'Nettokaltmiete'}`]
      : []),
  ]
  return `bis ${fmtEuro(clause.perRepairCents)} je Reparatur, ${year.length > 0 ? `höchstens ${year.join(' bzw. ')} im Jahr${year.length > 1 ? ' (der kleinere Betrag)' : ''}` : 'ohne Jahresgrenze'}`
}

// Gewerbe und Option zur Umsatzsteuer für die Warnungen im Formular (Durchsicht S1, S2): die Einheit des Formulars und
// die Steuerstaffel des gespeicherten Mietverhältnisses (das Formular ändert sie an anderer Stelle).
export function smallRepairFormContext(
  form: { unitId: string; start: string; end: string }, saved: Pick<Tenancy, 'vat'> | undefined, units: readonly Pick<Unit, 'id' | 'kind' | 'kindChanges' | 'parentUnitId'>[],
): { commercial: boolean; opted: boolean } {
  const unit = units.find((u) => u.id === form.unitId)
  const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
  const t = { start: form.start, end: form.end === '' ? null : form.end, vat: saved?.vat }
  return { commercial: unit !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(form.start) && smallRepairCommercial(t, unit, parent) || smallRepairOpted(t), opted: smallRepairOpted(t) }
}

export function smallRepairFormNotes(form: SmallRepairClauseForm, ctx: { commercial: boolean; opted: boolean }): string[] {
  const body = smallRepairClauseBody(form)
  return 'clause' in body && body.clause ? smallRepairClauseNotes(body.clause, ctx) : []
}

// ---------- Zuordnung an der Kostenposition ----------

// `paid` ist der gezahlte Betrag als Text (Durchsicht M1), nur zusammen mit `paidOn`.
export type SmallRepairAssignForm = { tenancyId: string; repairedOn: string; paidOn: string; paid: string }

export const EMPTY_SMALL_REPAIR_ASSIGN: SmallRepairAssignForm = { tenancyId: '', repairedOn: '', paidOn: '', paid: '' }

export const SMALL_REPAIR_LABEL = 'Kleinreparatur des Mieters'

export function smallRepairAssignFormOf(a: SmallRepairAssignment | undefined): SmallRepairAssignForm {
  return a === undefined ? EMPTY_SMALL_REPAIR_ASSIGN : { tenancyId: a.tenancyId, repairedOn: a.repairedOn, paidOn: a.paidOn ?? '', paid: centsText(a.paidCents) }
}

// Die Mietverhältnisse des Objekts mit Klausel, dazu immer das gespeicherte (auch ohne Klausel), damit das Auswahlfeld
// zeigt, was gespeichert ist; vorne „kein Mieter“.
export function smallRepairTenancyOptions(
  units: readonly Pick<Unit, 'id' | 'name'>[], tenancies: readonly Tenancy[] | undefined, saved: string,
): { value: string; label: string }[] {
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const list = (tenancies ?? []).filter((t) => unitName.has(t.unitId) && (t.smallRepair !== undefined || t.id === saved))
  return [
    { value: '', label: 'keinem Mieter zugeordnet' },
    ...list.map((t) => ({ value: t.id, label: `${unitName.get(t.unitId) ?? ''}: ${t.tenantName}${t.smallRepair === undefined ? ' (ohne Klausel)' : ''}` })),
  ]
}

// Die Zuordnung steht nur an „Nicht umlagefähig“ und nur, wenn es einen Mieter mit Klausel gibt oder schon eine gespeichert ist.
export const showsSmallRepair = (category: string, options: readonly { value: string }[], form: SmallRepairAssignForm): boolean =>
  category === SMALL_REPAIR_CATEGORY && (options.length > 1 || form.tenancyId !== '')

// Der Rumpf für `smallRepair` an der Position: `null` ohne Mieter; der Tag der Reparatur ist dann Pflicht.
export function smallRepairAssignBody(category: string, form: SmallRepairAssignForm): { assignment: SmallRepairAssignment | null } | { problem: string } {
  if (category !== SMALL_REPAIR_CATEGORY || form.tenancyId === '') return { assignment: null }
  const paidCents = form.paidOn === '' || form.paid.trim() === '' ? undefined : parseEuro(form.paid)
  if (paidCents === null) return { problem: 'Kleinreparatur: Der gezahlte Betrag ist kein Betrag, etwa 60,00.' }
  const read = readSmallRepairAssignment({
    tenancyId: form.tenancyId, repairedOn: form.repairedOn, ...(form.paidOn !== '' ? { paidOn: form.paidOn } : {}), ...(paidCents !== undefined ? { paidCents } : {}),
  })
  return 'problem' in read ? read : { assignment: read.assignment ?? null }
}

// Der gezahlte Betrag folgt dem Tag der Zahlung (Durchsicht M1): Wird der Tag zum ersten Mal gesetzt und ist noch kein
// Betrag eingetragen, steht der gerechnete Anteil darin (`shareCents` aus der Vorschau); ein eingetragener Betrag bleibt.
// Ohne Tag gibt es keinen Betrag.
export function withPaidDefault(before: SmallRepairAssignForm, next: SmallRepairAssignForm, shareCents: number | null): SmallRepairAssignForm {
  if (next.paidOn === '') return { ...next, paid: '' }
  if (before.paidOn === '' && next.paid.trim() === '' && shareCents !== null) return { ...next, paid: centsText(shareCents) }
  return next
}

// Hinweis, wenn der gezahlte Betrag vom gerechneten Anteil abweicht (Teilzahlung oder später verschobener Anteil).
export function smallRepairPaidNote(paid: string, paidOn: string, shareCents: number | null): string | null {
  if (paidOn === '' || shareCents === null) return null
  const cents = parseEuro(paid)
  if (cents === null || cents === shareCents) return null
  return `Gezahlt ${fmtEuro(cents)}, der Anteil des Mieters ist ${fmtEuro(shareCents)}. Die Steuer nimmt den gezahlten Betrag; prüfen Sie, ob eine Teilzahlung gemeint ist oder der Anteil sich durch eine weitere Reparatur verschoben hat.`
}

const REASON_TEXT: Record<SmallRepairReason, string> = {
  full: 'Der Mieter trägt die Rechnung ganz.',
  yearCapPartial: 'Der Mieter trägt nur den Rest bis zur Jahresgrenze; den Rest tragen Sie.',
  yearCapReached: 'Die Jahresgrenze ist schon erreicht; der Mieter trägt nichts mehr.',
  overPerRepair: 'Die Rechnung liegt über der Grenze je Reparatur. Dann trägt der Mieter nichts, auch nicht bis zur Grenze; bei Wohnraum ist eine Beteiligung an teureren Reparaturen unwirksam (BGH VIII ZR 91/88).',
  noYearCap: 'Die Klausel nennt keine Jahresgrenze und ist deshalb unwirksam (BGH VIII ZR 91/88); der Mieter trägt nichts.',
  noClause: 'Am Mietverhältnis ist keine Kleinreparaturklausel eingetragen; der Mieter trägt nichts.',
  credit: 'Eine Gutschrift trägt der Mieter nicht.',
  commercial: 'Gewerberaum ohne Jahresgrenze: Mietfuchs rechnet nach dem Vertrag, der Mieter trägt die Rechnung.',
}

export const smallRepairReasonText = (reason: SmallRepairReason): string => REASON_TEXT[reason]

// Was die Position nach dem Speichern ergäbe, mit den übrigen Reparaturen des Jahres aus der Route: Anteil des Mieters,
// Grund, angerechnet und was bis zur Jahresgrenze bleibt. Netto oder brutto und Gewerbe am Tag der Reparatur nach
// denselben Regeln wie der Server (Gegenprüfung zu S2): `inputVatCents` die Steuer aus dem Formular, `unit` die Einheit
// des Mietverhältnisses (ohne sie gilt, was der Server für das Mietverhältnis meldet).
export function smallRepairPreview(
  form: SmallRepairAssignForm, itemId: string | null, amountCents: number | null, description: string,
  tenancy: Tenancy | undefined, row: SmallRepairOverviewRow | undefined,
  extra: { inputVatCents?: number | null; unit?: KindUnit; parent?: Pick<KindUnit, 'kind' | 'kindChanges'> } = {},
): { line: SmallRepairLine; chargedCents: number; remainingCents: number | null; yearLimitCents: number | null } | null {
  if (tenancy === undefined || amountCents === null || !/^\d{4}-\d{2}-\d{2}$/.test(form.repairedOn)) return null
  const self = itemId ?? 'neu'
  const others: Pick<CostItem, 'id' | 'description' | 'amountCents' | 'smallRepair'>[] = (row?.lines ?? [])
    .filter((l) => l.costItemId !== self)
    .map((l) => ({ id: l.costItemId, description: l.description, amountCents: l.amountCents, smallRepair: { tenancyId: tenancy.id, repairedOn: l.repairedOn } }))
  // Die Zeilen der übrigen tragen schon den gemessenen Betrag (ohne Steuer, damit er nicht noch einmal sinkt).
  const mine = { id: self, description, amountCents, inputVatCents: extra.inputVatCents ?? null, smallRepair: { tenancyId: tenancy.id, repairedOn: form.repairedOn } }
  const { unit, parent } = extra
  const commercialOn = unit !== undefined ? (day: string) => smallRepairCommercialOn(tenancy, unit, parent, day) : () => row?.commercial ?? false
  const y = smallRepairYear(tenancy, [...others, mine], yearOfRepair(form.repairedOn), { commercialOn })
  const line = y.lines.find((l) => l.costItemId === self)
  return line === undefined ? null : { line, chargedCents: y.chargedCents, remainingCents: y.remainingCents, yearLimitCents: y.yearLimitCents }
}

export function smallRepairPreviewText(p: NonNullable<ReturnType<typeof smallRepairPreview>>, year: number): string {
  const share = `Anteil des Mieters: ${fmtEuro(p.line.tenantCents)}. ${smallRepairReasonText(p.line.reason)}`
  if (p.yearLimitCents === null || p.remainingCents === null) return share
  return `${share} Im Jahr ${year} angerechnet: ${fmtEuro(p.chargedCents)} von ${fmtEuro(p.yearLimitCents)}, es bleiben ${fmtEuro(p.remainingCents)}.`
}

// Anleitung am Tag der Zahlung (Durchsicht M2): Der Kontoabgleich kennt die Kleinreparatur nicht als Ziel.
export const SMALL_REPAIR_PAID_HINT = 'Erst dann zählt die Erstattung als Einnahme in der Steuer. Die Überweisung im Kontoabgleich nicht als Miete zuordnen, sonst zählt sie doppelt.'

// Verdacht auf Doppelzählung an einer gespeicherten Position, aus der Übersicht des Jahres (`doubleCount` des Servers).
export function smallRepairDoubleNote(row: Pick<SmallRepairOverviewRow, 'doubleCount'> | undefined, itemId: string | null): string | null {
  if (row === undefined || itemId === null) return null
  const hit = row.doubleCount.find((d) => d.costItemId === itemId)
  return hit === undefined ? null : smallRepairDoubleText(hit)
}

// ---------- Übersicht je Mietverhältnis und Jahr (Durchsicht S6) ----------

export type SmallRepairOverviewLine = { costItemId: string; description: string; repairedOn: string; share: string; reason: string; paid: string; notes: string[] }

// Was die Karte in den Stammdaten zeigt: die Summen des Jahres als Satz und je Reparatur Anteil, Grund, Zahlung und die
// Hinweise (gezahlt weicht ab, Verdacht auf Doppelzählung). Gerechnet hat der Server.
export function smallRepairOverview(row: SmallRepairOverviewRow): { summary: string; lines: SmallRepairOverviewLine[] } {
  const sums = `Angerechnet ${fmtEuro(row.chargedCents)}, bezahlt ${fmtEuro(row.paidCents)}, offen ${fmtEuro(row.openCents)}.`
  const limit = row.yearLimitCents !== null && row.remainingCents !== null
    ? ` Bis zur Jahresgrenze von ${fmtEuro(row.yearLimitCents)} bleiben ${fmtEuro(row.remainingCents)}.`
    : ''
  return {
    summary: sums + limit,
    lines: row.lines.map((l) => ({
      costItemId: l.costItemId,
      description: l.description,
      repairedOn: l.repairedOn,
      share: `${fmtEuro(l.tenantCents)} von ${fmtEuro(l.amountCents)}`,
      reason: smallRepairReasonText(l.reason),
      paid: l.paidOn !== null && l.paidCents !== null ? `${fmtEuro(l.paidCents)} am ${fmtDate(l.paidOn)}` : 'offen',
      notes: [
        ...(l.paidDiffers && l.paidCents !== null && l.paidOn !== null ? [smallRepairPaidNote(centsText(l.paidCents), l.paidOn, l.tenantCents) ?? ''] : []),
        ...(smallRepairDoubleNote(row, l.costItemId) !== null ? [smallRepairDoubleNote(row, l.costItemId) ?? ''] : []),
      ].filter((n) => n !== ''),
    })),
  }
}

// Hinweise in der Antwort auf das Speichern einer Position (Gegenprüfung): etwa eine Kleinreparatur, die mit dem Wechsel
// der Kostenart weggefallen ist. Die Seite zeigt sie als Mitteilung.
export function savedNotes(answer: unknown): string[] {
  if (typeof answer !== 'object' || answer === null || !('notes' in answer) || !Array.isArray(answer.notes)) return []
  return answer.notes.filter((n): n is string => typeof n === 'string')
}
