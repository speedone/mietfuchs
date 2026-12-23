// Die Akte eines Mietverhältnisses (#1168) als reine Regel: was offen ist, die Eckdaten und der Verlauf. Sie rechnet nichts
// neu, sondern sammelt, was der Server für „Stand des Mietverhältnisses“ (#1140) schon liefert, dazu Mieterhöhungen,
// Meldungen, Schäden und Arbeiten. Jede Zeile nennt den Ort, an dem man sie bearbeitet; die Akte selbst ändert nichts.
import { fmtDate, fmtEuro } from './api'
import { depositKindText, formWithoutMoney } from './depositForm'
import type { JumpTarget } from './focus'
import { arrearsPlanLine } from './installmentForm'
import { SETTLEMENT_CLAIMS_TARGET, TENANT_CLAIMS_TARGET } from './jumpTargets'
import { monthLabel } from './monthText'
import type { NavTarget } from './nav'
import { RENT_INCREASE_STATUS_LABELS } from './rentIncreaseLetterForm'
import { claimView } from './settlementClaimsView'
import { claimRowView } from './tenantClaimsView'
import { prepaymentNow, scheduleDay, scheduleText } from './tenancyModel'
import { rentSection, undelivered, type StandingData } from './tenancyStanding'
import { DAMAGE_STATUS_LABELS, damageNoun, isDamageClosed } from '../../shared/damages.ts'
import { depositState } from '../../shared/deposit.ts'
import type { Damage, RentIncrease, WorkEntry } from '../../shared/types.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'
import type { Property, Tenancy } from './types'

// `year`: das Kalenderjahr, in dem das Mietkonto den Eintrag zeigt; ohne Angabe bleibt das gewählte.
export type FileJump = { label: string; target: NavTarget; focus: JumpTarget | null; year?: number }
export type FileOpenItem = { key: string; title: string; text: string; tone: 'red' | 'neutral'; jump: FileJump }
export type FileEvent = { key: string; date: string; text: string; jump: FileJump | null }
export type TenancyFileInput = StandingData & {
  tenancy: Tenancy
  property: Pick<Property, 'name' | 'address' | 'rentElsewhereFrom'> | null
  increases: readonly RentIncrease[]
  damages: readonly Damage[]
  works: readonly WorkEntry[]
}

const yearOf = (date: string): number => Number(date.slice(0, 4))
const own = <X extends { tenancyId: string | null }>(list: readonly X[], id: string): X[] => list.filter((x) => x.tenancyId === id)

const settlementJump = (year: number): FileJump => ({ label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: SETTLEMENT_CLAIMS_TARGET, year })
const claimJump = (year: number): FileJump => ({ label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: TENANT_CLAIMS_TARGET, year })
const depositJump = (id: string): FileJump => ({ label: 'Kaution führen', target: 'stammdaten', focus: { kind: 'deposit', tenancyId: id } })
const damageJump = (d: Damage): FileJump => ({ label: `${damageNoun(d)} öffnen`, target: 'wartung', focus: { kind: 'damage', id: d.id } })
const workJump = (id: string): FileJump => ({ label: 'Arbeit öffnen', target: 'wartung', focus: { kind: 'work', id } })
const increaseJump = (x: RentIncrease): FileJump => ({ label: 'Mieterhöhung öffnen', target: 'stammdaten', focus: { kind: 'rentIncrease', tenancyId: x.tenancyId, increaseId: x.id } })

export function fileOpenItems(i: TenancyFileInput): FileOpenItem[] {
  const id = i.tenancy.id
  const asOf = i.view.reminder.asOf
  const now = yearOf(asOf)
  const out: FileOpenItem[] = []
  const { statement, reminder } = i.view
  if (statement.recording.rentRecorded && statement.openTotalCents > 0) {
    const n = statement.open.length
    const offset = reminder.arrearsOffset
    out.push({
      key: 'rent', title: 'Miete', tone: 'red',
      text: `${fmtEuro(statement.openTotalCents)} Rückstand${n > 0 ? ` aus ${n === 1 ? 'einem Monat' : `${n} Monaten`}` : ''}${offset ? `; davon gleichen sich ${fmtEuro(offset.cents)} mit einem Guthaben aus` : ''}`,
      jump: { label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: { kind: 'rentLedger', id }, year: now },
    })
  }
  for (const c of own(i.settlements.claims, id)) {
    if (c.openCents === 0) continue
    const v = claimView(c)
    // Noch nicht versandt: dem Mieter noch nicht mitgeteilt, also kein Rückstand
    const waiting = undelivered(c, asOf)
    out.push({ key: `settlement:${c.key}`, title: c.label, tone: waiting ? 'neutral' : v.badge.tone === 'red' ? 'red' : 'neutral', text: waiting ? `${v.result}, noch nicht als versendet markiert` : v.badge.text, jump: settlementJump(now) })
  }
  for (const c of own(i.claims.claims, id)) {
    if (c.openCents === 0 || c.superseded) continue
    const v = claimRowView(c)
    out.push({ key: `claim:${c.designation}`, title: c.label, tone: v.badge.tone === 'red' ? 'red' : 'neutral', text: v.badge.text, jump: claimJump(now) })
  }
  // Die Raten teilen Beträge auf, die oben schon stehen; eigens genannt wird nur, was an ihnen überfällig ist.
  for (const p of own(i.plans, id)) {
    if (p.openCents <= 0 || p.overdueCents <= 0) continue
    out.push({ key: `plan:${p.id}`, title: 'Ratenvereinbarung', tone: 'red', text: arrearsPlanLine(p), jump: { label: 'Ratenvereinbarung öffnen', target: 'stammdaten', focus: { kind: 'installments', tenancyId: id } } })
  }
  const deposit = depositState(i.tenancy, own(i.deposits, id))
  const ended = i.tenancy.end !== null && i.tenancy.end < asOf
  if (deposit.derived && ended && deposit.balanceCents > 0) {
    out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text: `${fmtEuro(deposit.balanceCents)} liegen noch bei Ihnen, das Mietverhältnis ist beendet`, jump: depositJump(id) })
  } else if (!ended && !formWithoutMoney(i.tenancy) && i.tenancy.depositCents != null) {
    // Ohne Buchung sagt nur der Status etwas, und „offen“ ist auch seine Voreinstellung: dann „nicht erfasst“.
    const missing = i.tenancy.depositCents - deposit.receivedCents
    if (deposit.derived && missing > 0) out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text: `${fmtEuro(missing)} von ${fmtEuro(i.tenancy.depositCents)} noch nicht eingegangen`, jump: depositJump(id) })
  }
  for (const x of i.increases) {
    if (x.tenancyId !== id || (x.status !== 'draft' && x.status !== 'sent')) continue
    // Eine Index- oder Staffelerhöhung wartet auf keine Zustimmung; der Status sagt, wo das Schreiben steht.
    out.push({ key: `increase:${x.id}`, title: 'Mieterhöhung', tone: 'neutral', text: `${RENT_INCREASE_STATUS_LABELS[x.status]}: ${fmtEuro(x.toCents)} ab ${monthLabel(x.effectiveFrom)}`, jump: increaseJump(x) })
  }
  for (const d of own(i.damages, id)) {
    if (isDamageClosed(d.status)) continue
    out.push({ key: `damage:${d.id}`, title: `${damageNoun(d)}: ${d.title}`, tone: 'neutral', text: `${DAMAGE_STATUS_LABELS[d.status]}, seit ${fmtDate(d.noticedOn)}`, jump: damageJump(d) })
  }
  return out
}

// Warum zur Miete nichts dasteht, obwohl vielleicht etwas offen ist (keine Mieten erfasst, anderes Programm). `null`, wenn
// der Stand des Mietkontos gilt.
export function fileRentNote(i: Pick<TenancyFileInput, 'view' | 'tenancy' | 'property'>): string | null {
  const s = rentSection(i)
  return s.tables.length === 0 ? s.notes.join(' ') : null
}

export function fileFacts(t: Tenancy, asOf: string): { label: string; value: string }[] {
  const day = scheduleDay(t, asOf)
  const rent = scheduleText(t.baseRents, day, (r) => fmtEuro(r.monthlyCents), 'month', t.end)
  const contact = [t.phone, t.email].filter((x): x is string => !!x && x.trim() !== '')
  return [
    { label: 'Mietzeit', value: t.end === null ? `seit ${fmtDate(t.start)}` : `${fmtDate(t.start)} bis ${fmtDate(t.end)}` },
    ...(rent !== null ? [{ label: 'Kaltmiete im Monat', value: rent }] : []),
    ...prepaymentNow(t, day, t.end).map((p) => ({ label: p.label === null ? 'Vorauszahlung im Monat' : p.label === 'Pauschale:' ? 'Pauschale im Monat' : 'Vorauszahlung Heizung im Monat', value: p.amount })),
    // Aus der Staffel wie die Liste der Mietverhältnisse, nicht aus `persons`: Das Feld folgt der Staffel nicht überall.
    { label: 'Personen', value: scheduleText(t.personHistory ?? [], day, (p) => String(p.persons), 'day', t.end) ?? String(t.persons) },
    ...(contact.length > 0 ? [{ label: 'Kontakt', value: contact.join(', ') }] : []),
  ]
}

// Arbeiten tragen kein Mietverhältnis. Eindeutig sind zwei Fälle: Der Schaden der Arbeit nennt einen Mieter, dann gehört sie
// zu ihm (auch nach dem Auszug) und zu keinem anderen; sonst zählt die Wohnung in der Mietzeit. Arbeiten am Haus und
// Sammelprüfungen über mehrere Wohnungen (`unitId` null) stehen nicht hier.
function ownWorks(i: Pick<TenancyFileInput, 'tenancy' | 'damages' | 'works'>): { work: WorkEntry; damage: Damage | undefined }[] {
  const t = i.tenancy
  return i.works.flatMap((work) => {
    const damage = work.damageId === null ? undefined : i.damages.find((d) => d.id === work.damageId)
    const mine = damage?.tenancyId != null ? damage.tenancyId === t.id : work.unitId === t.unitId && work.doneOn >= t.start && (t.end === null || work.doneOn <= t.end)
    return mine ? [{ work, damage }] : []
  })
}

// Neueste zuerst; am selben Tag bleibt die Reihenfolge der Quellen. Einzelne Mietzahlungen stehen nicht darin: Bei einem
// langen Mietverhältnis verdeckten sie alles andere, und das Mietkonto zeigt sie.
export function fileHistory(i: TenancyFileInput): FileEvent[] {
  const t = i.tenancy
  const out: FileEvent[] = [{ key: 'start', date: t.start, text: 'Mietbeginn', jump: null }]
  if (t.end !== null) out.push({ key: 'end', date: t.end, text: 'Mietende', jump: null })
  const steps = [...t.baseRents].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  steps.forEach((s, k) => {
    const before = steps[k - 1]
    // Die erste Stufe ist die Miete zum Einzug und steht in den Eckdaten
    if (before) out.push({ key: `rent:${s.from}`, date: `${s.from.slice(0, 7)}-01`, text: `Kaltmiete ${fmtEuro(s.monthlyCents)} statt ${fmtEuro(before.monthlyCents)}`, jump: null })
  })
  for (const x of i.increases) {
    if (x.tenancyId === t.id) out.push({ key: `increase:${x.id}`, date: x.createdOn, text: `Schreiben zur Mieterhöhung auf ${fmtEuro(x.toCents)} (${RENT_INCREASE_STATUS_LABELS[x.status]})`, jump: increaseJump(x) })
  }
  for (const c of own(i.settlements.claims, t.id)) {
    const sent = c.sentAt !== null
    const date = c.sentAt ?? c.closedOn
    out.push({ key: `settlement:${c.key}`, date, text: `${c.label} ${sent ? 'versandt' : 'abgeschlossen'}: ${claimView(c).result}`, jump: settlementJump(yearOf(date)) })
    for (const p of c.payments) out.push({ key: `settlement:${c.key}:${p.paymentId}`, date: p.date, text: `${c.label}: ${fmtEuro(Math.abs(p.cents))} ${p.cents < 0 ? 'erstattet oder verrechnet' : 'gezahlt'}`, jump: settlementJump(yearOf(p.date)) })
  }
  for (const c of own(i.claims.claims, t.id)) {
    out.push({ key: `claim:${c.designation}`, date: c.date, text: `Forderung: ${c.label}, ${fmtEuro(c.amountCents)}`, jump: claimJump(yearOf(c.date)) })
    // Eine Verrechnung mit der Kaution steht schon bei der Kaution
    for (const p of c.payments) {
      if (!p.fromDeposit) out.push({ key: `claim:${c.designation}:${p.paymentId}`, date: p.date, text: `${c.label}: ${fmtEuro(Math.abs(p.cents))} ${p.cents < 0 ? 'erstattet' : 'gezahlt'}`, jump: claimJump(yearOf(p.date)) })
    }
  }
  for (const p of i.settlements.unassigned) if (p.tenancyId === t.id) out.push({ key: `loose:${p.paymentId}`, date: p.date, text: `Zahlung zu einer Abrechnung, keiner zugeordnet: ${fmtEuro(p.cents)}`, jump: settlementJump(yearOf(p.date)) })
  for (const p of own(i.plans, t.id)) out.push({ key: `plan:${p.id}`, date: p.agreedOn, text: `Ratenvereinbarung: ${p.label}, ${fmtEuro(p.totalCents)}`, jump: { label: 'Ratenvereinbarung öffnen', target: 'stammdaten', focus: { kind: 'installments', tenancyId: t.id } } })
  for (const e of own(i.deposits, t.id)) out.push({ key: `deposit:${e.id}`, date: e.date, text: `Kaution, ${depositKindText(e)}: ${fmtEuro(e.amountCents)}`, jump: depositJump(t.id) })
  for (const d of own(i.damages, t.id)) {
    out.push({ key: `damage:${d.id}`, date: d.noticedOn, text: `${damageNoun(d)}: ${d.title}`, jump: damageJump(d) })
    if (d.doneOn !== null && isDamageClosed(d.status)) out.push({ key: `damage:${d.id}:done`, date: d.doneOn, text: `${damageNoun(d)} ${DAMAGE_STATUS_LABELS[d.status]}: ${d.title}`, jump: damageJump(d) })
  }
  for (const { work: w, damage } of ownWorks(i)) {
    const what = w.description?.trim() || damage?.title
    const who = w.contractor?.trim()
    out.push({ key: `work:${w.id}`, date: w.doneOn, text: `${WORK_KIND_LABELS[w.kind]}${what ? `: ${what}` : ''}${who ? ` (${who})` : ''}`, jump: workJump(w.id) })
  }
  return out.map((e, k) => ({ e, k })).sort((a, b) => (a.e.date > b.e.date ? -1 : a.e.date < b.e.date ? 1 : a.k - b.k)).map((x) => x.e)
}
