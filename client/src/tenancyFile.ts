// Die Akte eines Mietverhältnisses (#1168) als reine Regel: was offen ist, die Eckdaten und der Verlauf. Sie rechnet nichts
// neu, sondern sammelt, was der Server für „Stand des Mietverhältnisses“ (#1140) schon liefert, dazu Mieterhöhungen,
// Meldungen, Schäden und Arbeiten. Jede Zeile nennt den Ort, an dem man sie bearbeitet; die Akte selbst ändert nichts.
import { everyClaim } from '../../shared/claims.ts'
import { fmtDate, fmtEuro } from './api'
import { depositKindText, depositStateText, formWithoutMoney } from './depositForm'
import { DEPOSIT_ATTENTION_LABELS, depositAttention, depositEnded, depositMissing } from './depositOverview'
import type { JumpTarget } from './focus'
import { arrearsPlanLine } from './installmentForm'
import { OBJECTIONS_TARGET, SETTLEMENT_CLAIMS_TARGET, TENANT_CLAIMS_TARGET } from './jumpTargets'
import { monthLabel } from './monthText'
import type { NavTarget } from './nav'
import { RENT_INCREASE_STATUS_LABELS } from './rentIncreaseLetterForm'
import { claimView } from './settlementClaimsView'
import { claimRowView } from './tenantClaimsView'
import { prepaymentNow, scheduleDay, scheduleText } from './tenancyModel'
import { notInStatementCents, rentSection, undelivered, type StandingData } from './tenancyStanding'
import { DAMAGE_STATUS_LABELS, damageNoun, isDamageClosed } from '../../shared/damages.ts'
import { depositState } from '../../shared/deposit.ts'
import { periodsBetween, rulesOf } from '../../shared/period.ts'
import type { Damage, DepositEntry, PeriodKey, RentIncrease, TenancyObjection, WorkEntry } from '../../shared/types.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'
import { DEPOSIT_FORM_LABELS, DEPOSIT_STATUS_LABELS, type Property, type Tenancy } from './types'

// `year`: das Kalenderjahr, in dem das Mietkonto den Eintrag zeigt; ohne Angabe bleibt das gewählte. `period`: der
// Abrechnungszeitraum des Objekts, in dem der Eintrag steht.
export type FileJump = { label: string; target: NavTarget; focus: JumpTarget | null; year?: number; period?: PeriodKey }
export type FileOpenItem = { key: string; title: string; text: string; tone: 'red' | 'neutral'; jump: FileJump }
export type FileEvent = { key: string; date: string; text: string; jump: FileJump | null }
export type TenancyFileInput = StandingData & {
  // Einwendungen (#1016), offene und erledigte, auch gegen eine wieder geöffnete Abrechnung
  objections: readonly TenancyObjection[]
  tenancy: Tenancy
  property: Pick<Property, 'name' | 'address' | 'rentElsewhereFrom' | 'periodRules' | 'archivedOn' | 'archiveReason'> | null
  increases: readonly RentIncrease[]
  damages: readonly Damage[]
  works: readonly WorkEntry[]
}

const yearOf = (date: string): number => Number(date.slice(0, 4))
const own = <X extends { tenancyId: string | null }>(list: readonly X[], id: string): X[] => list.filter((x) => x.tenancyId === id)

const settlementJump = (year: number): FileJump => ({ label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: SETTLEMENT_CLAIMS_TARGET, year })
// #1250: hinter der Beschriftung, nur wenn die Forderung eine Nummer hat
const numberOf = (c: { number?: string }): string => (c.number !== undefined ? ` (Nummer ${c.number})` : '')
const claimJump = (year: number): FileJump => ({ label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: TENANT_CLAIMS_TARGET, year })
const depositJump = (id: string): FileJump => ({ label: 'Kaution führen', target: 'stammdaten', focus: { kind: 'deposit', tenancyId: id } })
export const damageJump = (d: Damage): FileJump => ({ label: `${damageNoun(d)} öffnen`, target: 'wartung', focus: { kind: 'damage', id: d.id } })
export const workJump = (id: string): FileJump => ({ label: 'Arbeit öffnen', target: 'wartung', focus: { kind: 'work', id } })
const objectionJump = (o: TenancyObjection): FileJump => ({ label: 'Einwendung öffnen', target: 'abrechnung', focus: o.heating ? { kind: 'heatingObjections', id: o.heating } : OBJECTIONS_TARGET, period: o.period })
const objectedTo = (o: TenancyObjection): string => `${o.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${o.label}`
const increaseJump = (x: RentIncrease): FileJump => ({ label: 'Mieterhöhung öffnen', target: 'stammdaten', focus: { kind: 'rentIncrease', tenancyId: x.tenancyId, increaseId: x.id } })

// Das Jahr, in dem das Mietkonto dieses Mietverhältnis zeigt: heute, nach dem Auszug das letzte. `null`: Es beginnt erst in
// einem späteren Jahr, dann gibt es noch kein Konto.
export function fileLedgerYear(t: Pick<Tenancy, 'start' | 'end'>, asOf: string): number | null {
  const year = yearOf(t.end !== null && t.end < asOf ? t.end : asOf)
  return yearOf(t.start) > year ? null : year
}

const ratesText = (openCents: number, overdueCents: number): string =>
  `${fmtEuro(openCents)} in Raten vereinbart, ${overdueCents > 0 ? `davon ${fmtEuro(overdueCents)} überfällig` : 'nichts überfällig'}`

// Offene Meldungen und Schäden, in jeder Akte gleich
export const openDamages = (damages: readonly Damage[]): FileOpenItem[] =>
  damages.filter((d) => !isDamageClosed(d.status)).map((d) => ({ key: `damage:${d.id}`, title: `${damageNoun(d)}: ${d.title}`, tone: 'neutral', text: `${DAMAGE_STATUS_LABELS[d.status]}, seit ${fmtDate(d.noticedOn)}`, jump: damageJump(d) }))

// „Nichts offen“ steht da, wenn diese Liste leer ist: Alles, was offen sein kann, gehört deshalb hinein, auch was noch kein
// Rückstand ist (gestundet, fällig ohne Rückstand, Guthaben, Kaution ohne Buchung). Rot ist nur, was der Mieter jetzt schuldet.
export function fileOpenItems(i: TenancyFileInput): FileOpenItem[] {
  const id = i.tenancy.id
  const asOf = i.view.reminder.asOf
  const now = yearOf(asOf)
  const ended = i.tenancy.end !== null && i.tenancy.end < asOf
  const out: FileOpenItem[] = []
  const { statement, reminder } = i.view
  const ledgerJump: FileJump = { label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: { kind: 'rentLedger', id }, year: fileLedgerYear(i.tenancy, asOf) ?? now }
  const plansJump: FileJump = { label: 'Ratenvereinbarung öffnen', target: 'stammdaten', focus: { kind: 'installments', tenancyId: id } }
  const rent = (key: string, text: string, jump: FileJump = ledgerJump) => out.push({ key, title: 'Miete', tone: 'neutral', text, jump })
  if (statement.recording.rentRecorded && statement.openTotalCents > 0) {
    const n = statement.open.length
    const offset = reminder.arrearsOffset
    out.push({
      key: 'rent', title: 'Miete', tone: 'red',
      text: `${fmtEuro(statement.openTotalCents)} Rückstand${n > 0 ? ` aus ${n === 1 ? 'einem Monat' : `${n} Monaten`}` : ''}${offset ? `; davon gleichen sich ${fmtEuro(offset.cents)} mit einem Guthaben aus` : ''}`,
      jump: ledgerJump,
    })
  }
  const account = statement.recording.rentRecorded ? statement.account : null
  const arrearsPlans = own(i.plans, id).filter((p) => p.subject === 'arrears' && p.openCents > 0)
  if (account) {
    // Wie im Stand des Mietverhältnisses: fällig, aber noch vor dem spätesten erwarteten Eingang
    const awaited = statement.months.reduce((a, m) => a + (m.status === 'notDue' && m.dueOn !== undefined && m.dueOn <= asOf ? Math.max(0, m.openCents - (m.deferredCents ?? 0)) : 0), 0)
    if (awaited > 0) rent('rent:awaited', `${fmtEuro(awaited)} fällig, zählt noch nicht als Rückstand`)
    if (account.deferredCents > 0) {
      rent('rent:deferred', statement.openTotalCents > 0 ? `weitere ${fmtEuro(account.deferredCents)} in Raten vereinbart, noch nicht fällig` : ratesText(account.deferredCents, 0), arrearsPlans.length > 0 ? plansJump : ledgerJump)
    }
    const notInStatement = notInStatementCents(statement)
    if (notInStatement > 0) rent('rent:notDemandable', `${fmtEuro(notInStatement)} Vorauszahlungen offen, nicht mehr einzeln einforderbar (über die Abrechnung)`)
    // Im laufenden Vertrag ist es vorausbezahlte Miete, kein Guthaben, das jemand zurückverlangt
    if (ended && account.closingBalanceCents > 0 && !account.rentUnknown) rent('rent:credit', `${fmtEuro(account.closingBalanceCents)} mehr gezahlt als bis zum Mietende vereinbart`)
  }
  for (const c of own(i.settlements.claims, id)) {
    if (c.openCents === 0) continue
    const v = claimView(c)
    if (c.installmentPlanId !== undefined && c.openCents > 0) {
      const overdue = c.installmentOverdueCents ?? 0
      out.push({ key: `settlement:${c.key}`, title: c.label, tone: overdue > 0 ? 'red' : 'neutral', text: ratesText(c.openCents, overdue), jump: settlementJump(now) })
      continue
    }
    // Noch nicht versandt: dem Mieter noch nicht mitgeteilt, also kein Rückstand
    const waiting = undelivered(c, asOf)
    const rest = c.openCents === c.dueCents ? '' : c.openCents > 0 && c.openCents < c.dueCents ? `, davon noch ${v.badge.text}` : `, nach Zahlungen ${v.badge.text}`
    out.push({ key: `settlement:${c.key}`, title: c.label, tone: waiting ? 'neutral' : v.badge.tone === 'red' ? 'red' : 'neutral', text: waiting ? `${v.result}${rest}, noch nicht als versendet markiert` : v.badge.text, jump: settlementJump(now) })
  }
  for (const o of own(i.objections, id)) {
    if (o.status !== 'open') continue
    out.push({
      key: o.id, title: 'Einwendung', tone: 'neutral',
      text: `gegen die ${objectedTo(o)}, eingegangen am ${fmtDate(o.date)}, noch offen${o.late ? ', vermutlich verspätet' : ''}`,
      jump: objectionJump(o),
    })
  }
  // Nur, wenn es eine Abrechnung gibt, der man die Zahlung zuordnen kann, oder ihre wieder geöffnet sein kann: genannt, oder seit
  // dem ersten erfassten Monat endete vor der Zahlung ein Zeitraum. Lag die Abrechnung vor Mietfuchs, bliebe die Zeile für
  // immer stehen. Der Verlauf nennt jede.
  const reopened = new Set(i.settlements.staleDesignations.map((x) => x.paymentId))
  const { from } = statement.recording
  for (const u of own(i.settlements.unassigned, id)) {
    const assignable = own(i.settlements.claims, id).some((c) => c.periodTo < u.date)
    const settled = periodsBetween(rulesOf(i.property), from === null ? i.tenancy.start : `${from}-01`, u.date).some((p) => p.to < u.date)
    if (!assignable && !settled && !reopened.has(u.paymentId)) continue
    out.push({ key: `loose:${u.paymentId}`, title: 'Zahlung ohne Abrechnung', tone: 'neutral', text: `${fmtEuro(u.cents)} am ${fmtDate(u.date)}, ${assignable ? 'keiner Abrechnung zugeordnet' : 'steht derzeit keiner Abrechnung gegenüber'}`, jump: settlementJump(yearOf(u.date)) })
  }
  for (const c of own(everyClaim(i.claims), id)) {
    if ((c.openCents === 0 && !c.uncounted) || c.superseded) continue
    const v = claimRowView(c)
    const overdue = c.installmentOverdueCents ?? 0
    const inRates = c.installmentPlanId !== undefined && c.openCents > 0
    out.push({ key: `claim:${c.designation}`, title: `${c.label}${numberOf(c)}`, tone: (inRates ? overdue > 0 : v.badge.tone === 'red') ? 'red' : 'neutral', text: inRates ? ratesText(c.openCents, overdue) : c.uncounted ? `${v.amount}, ${v.badge.text}, bis das Datum stimmt` : v.badge.text, jump: claimJump(now) })
  }
  for (const p of own(i.claims.stale, id)) {
    out.push({ key: `stale:${p.paymentId}`, title: 'Zahlung ohne Forderung', tone: 'neutral', text: `${fmtEuro(p.cents)} am ${fmtDate(p.date)}, zu einer Forderung, die es nicht mehr gibt`, jump: claimJump(yearOf(p.date)) })
  }
  // Raten einer Nachzahlung oder Forderung stehen oben bei ihr. Die eines Mietrückstands teilen Beträge auf, die oben schon
  // stehen; eigens genannt wird, was an ihnen überfällig ist, und ohne geführtes Konto auch der Rest.
  for (const p of arrearsPlans) {
    if (p.overdueCents > 0) out.push({ key: `plan:${p.id}`, title: 'Ratenvereinbarung', tone: 'red', text: arrearsPlanLine(p).replace(/^Ratenvereinbarung: /, ''), jump: plansJump })
    else if (!account || account.deferredCents <= 0) rent(`plan:${p.id}`, ratesText(p.openCents, 0), plansJump)
  }
  const deposit = depositState(i.tenancy, own(i.deposits, id))
  const depositOver = depositEnded(i.tenancy, asOf)
  const agreed = i.tenancy.depositCents ?? null
  const attention = depositAttention(i.tenancy, own(i.deposits, id), i.property ?? {}, asOf)
  const acquirer = attention === 'handOver' || attention === 'settleOrHandOver' ? DEPOSIT_ATTENTION_LABELS[attention] : null
  if (attention === 'checkHandOver') {
    out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text: 'Übergabe an den Erwerber gebucht, das Objekt ist aber nicht als verkauft oder übertragen archiviert', jump: depositJump(id) })
  } else if (deposit.derived && deposit.balanceCents > 0 && (depositOver || acquirer !== null)) {
    const why = attention === 'handOver' ? acquirer : `das Mietverhältnis ist beendet${acquirer !== null ? `: ${acquirer}` : ''}`
    out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text: `${fmtEuro(deposit.balanceCents)} liegen noch bei Ihnen, ${why}`, jump: depositJump(id) })
  } else if (deposit.derived) {
    const missing = depositMissing(i.tenancy, deposit)
    if (!depositOver && missing !== null) out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text: `${fmtEuro(missing)} von ${fmtEuro(agreed ?? 0)} noch nicht eingegangen`, jump: depositJump(id) })
  } else {
    // Ohne Buchung gilt der Status der Stammdaten. „offen“ ist auch seine Voreinstellung: Dann ist nur gesagt, dass kein
    // Eingang erfasst ist, nicht, dass der Mieter schuldet.
    // Bei Bürgschaft oder verpfändetem Konto geht kein Geld ein; ohne Angabe zum Stand ist dort nichts gesagt.
    const noMoney = formWithoutMoney(i.tenancy)
    const form = i.tenancy.depositForm
    const missing = noMoney ? (i.tenancy.depositStatus != null && form ? `${DEPOSIT_FORM_LABELS[form]} über ${fmtEuro(agreed ?? 0)} vereinbart, noch nicht als erhalten vermerkt` : null)
      : `${fmtEuro(agreed ?? 0)} vereinbart, kein Eingang erfasst`
    const text = deposit.status === 'offen' ? (agreed !== null && agreed > 0 ? missing : null)
      : deposit.status !== 'zurückgezahlt' && (depositOver || acquirer !== null || deposit.status === 'teilweise')
        ? `laut Stammdaten ${DEPOSIT_STATUS_LABELS[deposit.status]}${agreed !== null ? ` (vereinbart ${fmtEuro(agreed)})` : ''}${depositOver ? ', Rückgabe oder Abrechnung nicht erfasst' : acquirer !== null ? `, ${acquirer}` : ''}` : null
    if (text !== null) out.push({ key: 'deposit', title: 'Kaution', tone: 'neutral', text, jump: depositJump(id) })
  }
  for (const x of i.increases) {
    if (x.tenancyId !== id || (x.status !== 'draft' && x.status !== 'sent')) continue
    // Eine Index- oder Staffelerhöhung wartet auf keine Zustimmung; der Status sagt, wo das Schreiben steht.
    out.push({ key: `increase:${x.id}`, title: 'Mieterhöhung', tone: 'neutral', text: `${RENT_INCREASE_STATUS_LABELS[x.status]}: ${fmtEuro(x.toCents)} ab ${monthLabel(x.effectiveFrom)}`, jump: increaseJump(x) })
  }
  return [...out, ...openDamages(own(i.damages, id))]
}

// Unter „Nichts offen“: was die Akte nicht zeigt, weil es nicht am Mieter hängt, und wo es steht.
export const FILE_ELSEWHERE = 'Fristen für Abrechnungen und Prüfungen stehen im Cockpit unter „Demnächst fällig“.'

// Was Mietfuchs zur Miete nicht weiß (keine Mieten erfasst, Monate vor dem Beginn der Erfassung, anderes Programm, Verkauf),
// auch neben einem geführten Konto. `null`, wenn der Stand ohne Vorbehalt gilt.
export function fileRentNote(i: Pick<TenancyFileInput, 'view' | 'tenancy' | 'property'>): string | null {
  return rentSection(i, 'hier').notes.join(' ') || null
}

// Der Stand der Kaution; die vereinbarte Höhe auch dort, wo der Satz sie nicht nennt.
export function fileDepositText(t: Tenancy, deposits: readonly DepositEntry[]): string {
  const state = depositState(t, own(deposits, t.id))
  const named = state.derived && state.status !== 'zurückgezahlt'
  return `${!named && t.depositCents != null ? `Vereinbart: ${fmtEuro(t.depositCents)}. ` : ''}${depositStateText(state, t)}`
}

export function fileFacts(t: Tenancy, asOf: string): { label: string; value: string }[] {
  const day = scheduleDay(t, asOf)
  const rent = scheduleText(t.baseRents, day, (r) => fmtEuro(r.monthlyCents), 'month', t.end)
  // Aus der Staffel wie die Liste der Mietverhältnisse, nicht aus `persons`: Das Feld folgt der Staffel nicht überall.
  // Null Personen (Garage, Gewerbe) sind keine Auskunft.
  const persons = scheduleText(t.personHistory ?? [], day, (p) => String(p.persons), 'day', t.end) ?? String(t.persons)
  const contact = [t.phone, t.email].filter((x): x is string => !!x && x.trim() !== '')
  return [
    { label: 'Mietzeit', value: t.end === null ? `seit ${fmtDate(t.start)}` : `${fmtDate(t.start)} bis ${fmtDate(t.end)}` },
    ...(rent !== null ? [{ label: 'Kaltmiete im Monat', value: rent }] : []),
    ...prepaymentNow(t, day, t.end).map((p) => ({ label: p.label === null ? 'Vorauszahlung im Monat' : p.label === 'Pauschale:' ? 'Pauschale im Monat' : 'Vorauszahlung Heizung im Monat', value: p.amount })),
    ...(persons !== '0' ? [{ label: 'Personen', value: persons }] : []),
    ...(contact.length > 0 ? [{ label: 'Kontakt', value: contact.join(', ') }] : []),
  ]
}

// Eine Arbeit und ein Schaden als Zeilen des Verlaufs, in jeder Akte gleich
export function workEvent(w: WorkEntry, damage: Pick<Damage, 'title'> | undefined): FileEvent {
  const what = w.description?.trim() || damage?.title
  const who = w.contractor?.trim()
  return { key: `work:${w.id}`, date: w.doneOn, text: `${what ? withKind(WORK_KIND_LABELS[w.kind], what) : WORK_KIND_LABELS[w.kind]}${who ? ` (${who})` : ''}`, jump: workJump(w.id) }
}
export function damageEvents(d: Damage): FileEvent[] {
  const done = d.doneOn !== null && isDamageClosed(d.status) ? [{ key: `damage:${d.id}:done`, date: d.doneOn, text: `${damageNoun(d)} ${DAMAGE_STATUS_LABELS[d.status]}: ${d.title}`, jump: damageJump(d) }] : []
  return [{ key: `damage:${d.id}`, date: d.noticedOn, text: withKind(damageNoun(d), d.title), jump: damageJump(d) }, ...done]
}
export const newestFirst = <E extends { date: string }>(events: readonly E[]): E[] =>
  events.map((e, k) => ({ e, k })).sort((a, b) => (a.e.date > b.e.date ? -1 : a.e.date < b.e.date ? 1 : a.k - b.k)).map((x) => x.e)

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

// „Reparatur: Fenster“, aber nicht „Reparatur: Reparatur Fenster“
const withKind = (kind: string, text: string): string => (text.toLowerCase().startsWith(kind.toLowerCase()) ? text : `${kind}: ${text}`)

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
  // Den Tag der Erledigung hält Mietfuchs nicht fest; die Einwendung steht am Tag ihres Eingangs
  for (const o of own(i.objections, t.id)) out.push({ key: o.id, date: o.date, text: `Einwendung gegen die ${objectedTo(o)} eingegangen (${o.status === 'open' ? 'noch offen' : 'erledigt'})`, jump: objectionJump(o) })
  for (const c of own(everyClaim(i.claims), t.id)) {
    // Ohne lesbaren Tag (#1395) hat sie keinen Platz im Verlauf; ihre Zahlungen schon, und offen steht sie oben
    if (!c.dateUnreadable) out.push({ key: `claim:${c.designation}`, date: c.date, text: `${withKind('Forderung', c.label)}${numberOf(c)}, ${fmtEuro(c.amountCents)}${c.superseded ? ' (abgelöst)' : ''}`, jump: claimJump(yearOf(c.date)) })
    // Eine Verrechnung mit der Kaution steht schon bei der Kaution
    for (const p of c.payments) {
      if (!p.fromDeposit) out.push({ key: `claim:${c.designation}:${p.paymentId}`, date: p.date, text: `${c.label}: ${fmtEuro(Math.abs(p.cents))} ${p.cents < 0 ? 'erstattet' : 'gezahlt'}`, jump: claimJump(yearOf(p.date)) })
    }
  }
  for (const p of own(i.claims.stale, t.id)) out.push({ key: `stale:${p.paymentId}`, date: p.date, text: `Zahlung zu einer Forderung, die es nicht mehr gibt: ${fmtEuro(p.cents)}`, jump: claimJump(yearOf(p.date)) })
  for (const p of i.settlements.unassigned) if (p.tenancyId === t.id) out.push({ key: `loose:${p.paymentId}`, date: p.date, text: `Zahlung zu einer Abrechnung, keiner zugeordnet: ${fmtEuro(p.cents)}`, jump: settlementJump(yearOf(p.date)) })
  for (const p of own(i.plans, t.id)) if (!p.agreedOnUnreadable) out.push({ key: `plan:${p.id}`, date: p.agreedOn, text: `${withKind('Ratenvereinbarung', p.label)}, ${fmtEuro(p.totalCents)}`, jump: { label: 'Ratenvereinbarung öffnen', target: 'stammdaten', focus: { kind: 'installments', tenancyId: t.id } } })
  for (const e of own(i.deposits, t.id)) out.push({ key: `deposit:${e.id}`, date: e.date, text: `Kaution, ${depositKindText(e)}: ${fmtEuro(e.amountCents)}`, jump: depositJump(t.id) })
  out.push(...own(i.damages, t.id).flatMap(damageEvents))
  for (const { work: w, damage } of ownWorks(i)) {
    out.push(workEvent(w, damage))
  }
  return newestFirst(out)
}
