// Ratenvereinbarung mit dem Mieter (#988): Formular, Vorschlag gleicher Raten, Prüfung und Texte des Seitenfensters, ohne
// DOM (installmentForm.test.ts). Gerechnet wird der Stand je Rate nur vom Server (server/src/installments.ts); hier wird
// nur eingegeben, geprüft und beschrieben. Entwurf: docs/superpowers/specs/2026-12-18-ratenzahlung-design.md.
//
// Mietfuchs berät nicht: Die Verfallklausel ist nie vorgewählt, und Mietfuchs rechnet nicht selbst mit ihr (Entwurf,
// Punkt 4). Was offen ist und sich vereinbaren lässt, sagt der Server (`InstallmentOptions`).
import { andList } from '../../shared/wording.ts'
import { isDay } from '../../shared/time/day.ts'
import { CLAIM_WITH_ARREARS_LABEL } from './tenantClaimForm'
import { equalRates, monthAfter, paidParts, type PaidParts } from '../../shared/installments.ts'
import { dayInput, dayText, fmtDate, fmtEuro, parseEuro } from './api'
import type { Checked, Problem } from './formProblems'
import { monthLabel } from './monthText'
import type { InstallmentMonth, InstallmentOptions, InstallmentPlan, InstallmentPlanView, InstallmentRateState, InstallmentSubject, InstallmentUntracked } from './types'

export type InstallmentRateRow = { dueOn: string; amount: string }
export type InstallmentFormState = {
  subject: InstallmentSubject | ''
  // Nur bei `settlement` und `claim` (#1036): der Schlüssel des Postens bzw. der Forderung und der vereinbarte Betrag
  // (Vorgabe: der offene Rest).
  designation: string
  amount: string
  // Nur bei `arrears`: die gewählten Monate ('JJJJ-MM').
  months: string[]
  agreedOn: string
  // Vorschlag „n gleiche Raten ab“: Anzahl und erste Fälligkeit; erzeugt nur auf Knopfdruck (`suggestRates`).
  count: string
  firstDue: string
  rates: InstallmentRateRow[]
  acceleration: boolean
  note: string
}
export type InstallmentField =
  | 'subject' | 'designation' | 'amount' | 'months' | 'agreedOn' | 'count' | 'firstDue' | 'rates' | 'note'
  | `due-${number}` | `cents-${number}`

const NOTE_MAX = 500
const MAX_RATES = 120
// Betrag als Eingabe im Feld, wie die übrigen Formulare („1.234,56“).
export const centsInput = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Der Erste des Folgemonats: Vorgabe der ersten Fälligkeit.
export const nextFirst = (today: string): string => monthAfter(`${today.slice(0, 7)}-01`, 1)

export const SUBJECT_LABELS: Record<InstallmentSubject, string> = {
  settlement: 'Nachzahlung aus einer Abrechnung',
  arrears: 'Mietrückstand',
  claim: 'Sonstige Forderung (Schaden, Schlüssel …)',
}

// Durchsicht S6: Steht ein Mietrückstand aus einem anderen Programm zur Wahl, sagen die Punkte, wo er steckt.
export const subjectLabel = (subject: InstallmentSubject, options: Pick<InstallmentOptions, 'claims'>): string => {
  if (!options.claims.some((c) => c.arrears)) return SUBJECT_LABELS[subject]
  return subject === 'arrears' ? 'Mietrückstand (Monate im Mietkonto)' : subject === 'claim' ? CLAIM_WITH_ARREARS_LABEL : SUBJECT_LABELS[subject]
}

// Die Posten, aus denen ein Betrag gewählt wird: Abrechnungen bzw. sonstige Forderungen (#1036); beim Mietrückstand keine.
const postsOf = (options: InstallmentOptions, subject: InstallmentSubject | ''): InstallmentOptions['settlements'] =>
  subject === 'settlement' ? options.settlements : subject === 'claim' ? options.claims : []
const byPost = (subject: InstallmentSubject | ''): boolean => subject === 'settlement' || subject === 'claim'

// Neu: Gegenstand vorgewählt, wenn es ihn gibt (Nachzahlung vor Mietrückstand vor Forderung), alle offenen Monate
// angekreuzt, Tag der Vereinbarung heute, erste Fälligkeit der Erste des Folgemonats. Keine Raten, bis der Vorschlag sie setzt.
export function newInstallmentForm(options: InstallmentOptions, today: string): InstallmentFormState {
  const subject: InstallmentSubject | '' = options.settlements.length > 0 ? 'settlement' : options.months.length > 0 ? 'arrears' : options.claims.length > 0 ? 'claim' : ''
  const first = postsOf(options, subject)[0]
  return {
    subject,
    designation: first?.designation ?? '',
    amount: first ? centsInput(first.openCents) : '',
    months: options.months.map((m) => m.month),
    agreedOn: today,
    count: '',
    firstDue: nextFirst(today),
    rates: [],
    acceleration: false,
    note: '',
  }
}

// Bearbeiten: Gegenstand, Abrechnung, Monate und Betrag stehen fest (der Server ändert sie nicht), geändert werden Tag,
// Raten, Verfallklausel und Notiz.
export function installmentFormOf(plan: Pick<InstallmentPlan, 'subject' | 'designation' | 'months' | 'agreedOn' | 'totalCents' | 'rates' | 'acceleration' | 'note'>): InstallmentFormState {
  return {
    subject: plan.subject,
    designation: plan.designation ?? '',
    amount: centsInput(plan.totalCents),
    months: (plan.months ?? []).map((m) => m.month),
    agreedOn: dayInput(plan.agreedOn),
    count: String(plan.rates.length),
    firstDue: dayInput(plan.rates[0]?.dueOn ?? ''),
    rates: plan.rates.map((r) => ({ dueOn: dayInput(r.dueOn), amount: centsInput(r.cents) })),
    acceleration: plan.acceleration,
    note: plan.note ?? '',
  }
}

// Wechsel der Abrechnung bzw. Forderung: Der Betrag folgt dem offenen Rest der neuen.
export function withDesignation(form: InstallmentFormState, options: InstallmentOptions, designation: string): InstallmentFormState {
  const s = postsOf(options, form.subject).find((x) => x.designation === designation)
  return { ...form, designation, amount: s ? centsInput(s.openCents) : form.amount }
}

// Wechsel des Gegenstands (#1036): Abrechnung und Forderung teilen das Feld `designation`; der neue Gegenstand beginnt mit
// seinem ersten Posten und dessen offenem Rest. Die angekreuzten Monate bleiben.
export function withSubject(form: InstallmentFormState, options: InstallmentOptions, subject: InstallmentSubject): InstallmentFormState {
  if (subject === form.subject) return form
  const first = postsOf(options, subject)[0]
  return { ...form, subject, designation: first?.designation ?? '', amount: first ? centsInput(first.openCents) : '' }
}

// Die gewählten Monate mit ihrem offenen Betrag, älteste zuerst.
export const chosenMonths = (form: Pick<InstallmentFormState, 'months'>, options: InstallmentOptions): InstallmentMonth[] =>
  options.months.filter((m) => form.months.includes(m.month)).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))

// Der Betrag, den die Raten ergeben müssen; `null`, solange er sich nicht lesen lässt. Beim Bearbeiten der vereinbarte.
export function targetCents(form: InstallmentFormState, options: InstallmentOptions, plan?: Pick<InstallmentPlan, 'totalCents'> | null): number | null {
  if (plan) return plan.totalCents
  if (byPost(form.subject)) {
    const c = parseEuro(form.amount)
    return c !== null && c > 0 ? c : null
  }
  if (form.subject === 'arrears') {
    const sum = chosenMonths(form, options).reduce((a, m) => a + m.cents, 0)
    return sum > 0 ? sum : null
  }
  return null
}

// Summe der Raten, soweit lesbar; `null`, wenn ein Betrag fehlt oder kein Betrag ist.
export function ratesSum(rates: readonly InstallmentRateRow[]): number | null {
  let sum = 0
  for (const r of rates) {
    const c = parseEuro(r.amount)
    if (c === null) return null
    sum += c
  }
  return sum
}

// Der Satz unter den Raten: passt die Summe, oder wie viel fehlt bzw. zu viel ist.
export function differenceText(rates: readonly InstallmentRateRow[], target: number | null): string | null {
  if (rates.length === 0 || target === null) return null
  const sum = ratesSum(rates)
  if (sum === null) return 'Die Summe der Raten lässt sich erst rechnen, wenn jeder Betrag lesbar ist.'
  if (sum === target) return `Die Raten ergeben ${fmtEuro(sum)}, wie vereinbart.`
  return sum < target
    ? `Die Raten ergeben ${fmtEuro(sum)}, vereinbart sind ${fmtEuro(target)}: Es fehlen ${fmtEuro(target - sum)}.`
    : `Die Raten ergeben ${fmtEuro(sum)}, vereinbart sind ${fmtEuro(target)}: ${fmtEuro(sum - target)} zu viel.`
}

// „n gleiche Raten ab“: n Raten im Monatsabstand, Rest-Cent auf der letzten (shared/installments.ts, wie der Server).
export function suggestRates(form: InstallmentFormState, target: number | null): Checked<InstallmentRateRow[], InstallmentField> {
  const problems: Problem<InstallmentField>[] = []
  const count = /^\d+$/.test(form.count.trim()) ? Number(form.count.trim()) : NaN
  if (!Number.isInteger(count) || count < 1 || count > MAX_RATES) {
    problems.push({ field: 'count', short: 'Anzahl prüfen', text: `Anzahl der Raten: Geben Sie eine ganze Zahl von 1 bis ${MAX_RATES} ein.` })
  }
  if (!isDay(form.firstDue)) problems.push({ field: 'firstDue', short: 'Datum fehlt', text: 'Erste Rate fällig am: Geben Sie den Tag ein, an dem die erste Rate fällig ist.' })
  else if (isDay(form.agreedOn) && form.firstDue < form.agreedOn) problems.push({ field: 'firstDue', short: 'Vor der Vereinbarung', text: 'Erste Rate fällig am: Die erste Rate kann nicht vor dem Tag der Vereinbarung fällig sein.' })
  if (target === null) problems.push({ field: form.subject === 'arrears' ? 'months' : byPost(form.subject) ? 'amount' : 'subject', short: 'Betrag fehlt', text: 'Für den Vorschlag fehlt der Betrag: Wählen Sie, worüber die Raten vereinbart werden.' })
  if (problems.length > 0) return { problems }
  try {
    return { body: equalRates(target ?? 0, count, form.firstDue).map((r) => ({ dueOn: r.dueOn, amount: centsInput(r.cents) })) }
  } catch {
    return { problems: [{ field: 'count', short: 'Zu viele Raten', text: 'Anzahl der Raten: Mehr Raten als Cent gibt es nicht.' }] }
  }
}

export type InstallmentCreateBody = {
  tenancyId: string
  subject: InstallmentSubject
  designation?: string
  months?: InstallmentMonth[]
  agreedOn: string
  rates: { dueOn: string; cents: number }[]
  acceleration: boolean
  note?: string
}
export type InstallmentUpdateBody = Pick<InstallmentCreateBody, 'agreedOn' | 'rates' | 'acceleration'> & { note: string }

// Prüft wie der Server (db/installments.ts) und baut den Rumpf: alle Meldungen auf einmal und je mit Feld.
// Mit `plan` der Rumpf zum Ändern (Tag, Raten, Verfallklausel, Notiz), sonst der zum Anlegen.
export function installmentBody(form: InstallmentFormState, i: { tenancyId: string; options: InstallmentOptions; plan?: InstallmentPlan | null }): Checked<InstallmentCreateBody | InstallmentUpdateBody, InstallmentField> {
  const problems: Problem<InstallmentField>[] = []
  const plan = i.plan ?? null
  if (!plan) {
    if (form.subject === '') problems.push({ field: 'subject', short: 'Bitte wählen', text: 'Worüber: Wählen Sie die Nachzahlung, den Mietrückstand oder die Forderung.' })
    if (byPost(form.subject)) {
      const claim = form.subject === 'claim'
      const open = postsOf(i.options, form.subject).find((s) => s.designation === form.designation)
      if (!open) problems.push({ field: 'designation', short: 'Bitte wählen', text: claim ? 'Forderung: Wählen Sie die Forderung, die in Raten gezahlt wird.' : 'Abrechnung: Wählen Sie die Abrechnung, deren Nachzahlung in Raten gezahlt wird.' })
      const c = parseEuro(form.amount)
      if (c === null || c <= 0) problems.push({ field: 'amount', short: 'Kein Betrag', text: 'Betrag: Geben Sie den Betrag ein, der in Raten gezahlt wird.' })
      else if (open && c > open.openCents) problems.push({ field: 'amount', short: 'Mehr als offen', text: `Betrag: Offen sind ${claim ? 'aus dieser Forderung' : 'aus dieser Abrechnung'} ${fmtEuro(open.openCents)}; mehr lässt sich nicht vereinbaren.` })
      else if (open && c < open.openCents) problems.push({ field: 'amount', short: 'Weniger als offen', text: `Betrag: Offen sind ${claim ? 'aus dieser Forderung' : 'aus dieser Abrechnung'} ${fmtEuro(open.openCents)}; vereinbart wird der ganze Rest. Zahlt der Mieter einen Teil sofort, legen Sie ihn als erste Rate an.` })
    }
    if (form.subject === 'arrears' && chosenMonths(form, i.options).length === 0) {
      problems.push({ field: 'months', short: 'Kein Monat', text: 'Monate: Kreuzen Sie mindestens einen Monat mit offener Miete an.' })
    }
  }
  if (!isDay(form.agreedOn)) problems.push({ field: 'agreedOn', short: 'Datum fehlt', text: 'Vereinbart am: Geben Sie den Tag der Vereinbarung ein.' })
  if (form.rates.length === 0) problems.push({ field: 'rates', short: 'Keine Raten', text: 'Raten: Legen Sie die Raten an, etwa mit „Raten vorschlagen“.' })
  if (form.rates.length > MAX_RATES) problems.push({ field: 'rates', text: `Raten: Höchstens ${MAX_RATES} Raten.` })
  const rates: { dueOn: string; cents: number }[] = []
  form.rates.forEach((r, k) => {
    const n = k + 1
    if (!isDay(r.dueOn)) problems.push({ field: `due-${k}`, short: 'Datum fehlt', text: `${n}. Rate: Geben Sie den Tag ein, an dem sie fällig ist.` })
    else if (isDay(form.agreedOn) && r.dueOn < form.agreedOn) problems.push({ field: `due-${k}`, short: 'Vor der Vereinbarung', text: `${n}. Rate: Sie kann nicht vor dem Tag der Vereinbarung fällig sein.` })
    else {
      const prev = form.rates[k - 1]
      if (prev && isDay(prev.dueOn) && r.dueOn < prev.dueOn) problems.push({ field: `due-${k}`, short: 'Reihenfolge', text: `${n}. Rate: Sie ist vor der ${k}. Rate fällig; ordnen Sie die Raten nach dem Fälligkeitstag.` })
    }
    const c = parseEuro(r.amount)
    if (c === null || c <= 0) problems.push({ field: `cents-${k}`, short: 'Kein Betrag', text: `${n}. Rate: Geben Sie einen Betrag größer als 0 ein.` })
    else rates.push({ dueOn: r.dueOn, cents: c })
  })
  const target = targetCents(form, i.options, plan)
  if (problems.length === 0 && target !== null) {
    const sum = rates.reduce((a, r) => a + r.cents, 0)
    if (sum !== target) problems.push({ field: 'rates', short: 'Summe passt nicht', text: `Raten: Sie ergeben ${fmtEuro(sum)}, vereinbart ${sum < target ? 'sind' : 'sind nur'} ${fmtEuro(target)}. Gleichen Sie die Beträge an.` })
  }
  const note = form.note.trim()
  if (note.length > NOTE_MAX) problems.push({ field: 'note', short: 'Zu lang', text: `Notiz: höchstens ${NOTE_MAX} Zeichen.` })
  if (problems.length > 0) return { problems }
  if (plan) return { body: { agreedOn: form.agreedOn, rates, acceleration: form.acceleration, note } }
  const subject: InstallmentSubject = form.subject === '' ? 'arrears' : form.subject
  return {
    body: {
      tenancyId: i.tenancyId,
      subject,
      ...(byPost(subject) ? { designation: form.designation } : { months: chosenMonths(form, i.options) }),
      agreedOn: form.agreedOn,
      rates,
      acceleration: form.acceleration,
      ...(note !== '' ? { note } : {}),
    },
  }
}

// ---------- Anzeige ----------

export const RATE_STATE_LABELS: Record<InstallmentRateState, string> = {
  paid: 'bezahlt',
  partial: 'teilweise bezahlt',
  open: 'offen',
  overdue: 'überfällig',
  untracked: 'nicht mehr im Mietkonto',
  undetermined: 'nicht bestimmbar',
  superseded: 'abgelöst',
}
// Ist ein Teil der Rate nicht durch eine Zahlung erledigt, heißt sie nicht „bezahlt“ (#1289)
export const rateStateLabel = (s: InstallmentRateState, part: PaidParts | undefined): string =>
  ((part?.otherwise ?? 0) > 0 && (s === 'paid' || s === 'partial') ? (s === 'paid' ? 'erledigt' : 'teilweise erledigt') : RATE_STATE_LABELS[s])
export const rateStateTone = (s: InstallmentRateState): 'green' | 'red' | 'neutral' => (s === 'paid' ? 'green' : s === 'overdue' ? 'red' : 'neutral')

// #1395: Der Rückstand zählt ohne lesbaren Tag nicht mit, also ist auch nicht bekannt, was von den Raten offen ist
export const UNDETERMINED_TEXT = 'Was davon offen ist, ist nicht bestimmbar, solange das Datum des Rückstands nicht lesbar ist. Tragen Sie es im Mietkonto unter „Sonstige Forderungen“ über „✎ Bearbeiten“ neu ein.'
// #1400: Der Rückstand steht jetzt mit seinen Monaten im Mietkonto (`SUPERSEDED_TEXT` in tenantClaimForm.ts sagt es an der Forderung)
export const SUPERSEDED_PLAN_TEXT = 'Den Rückstand nennt jetzt das Mietkonto, die Raten hier zählen nicht mehr. Löschen Sie die Vereinbarung über „✎ Bearbeiten“. Soll die Ratenzahlung weiter gelten, legen Sie danach über die offenen Monate eine neue an.'
// Stand einer Vereinbarung in einem Satz.
// Ist der vereinbarte Betrag höher als der noch offene (`capped`, Durchsicht S1), heißt offen 0,00 € nicht „Alles bezahlt“.
export function planSummary(v: Pick<InstallmentPlanView, 'agreedOn' | 'totalCents' | 'rates' | 'paidCents' | 'openCents' | 'overdueCents' | 'capped' | 'undetermined' | 'superseded' | 'untracked' | 'explainedCents'>): string {
  const n = v.rates.length
  const head = `Vereinbart am ${dayText(v.agreedOn)}: ${fmtEuro(v.totalCents)} in ${n === 1 ? 'einer Rate' : `${n} Raten`}.`
  if (v.undetermined) return `${head} ${UNDETERMINED_TEXT}`
  if (v.superseded) return `${head}${v.paidCents > 0 ? ` Seit der Vereinbarung gezahlt: ${fmtEuro(v.paidCents)}.` : ''} ${SUPERSEDED_PLAN_TEXT}`
  if (v.openCents === 0 && !v.capped && !v.untracked) return `${head} Alles bezahlt.`
  const overdue = v.overdueCents > 0 ? `, davon überfällig ${fmtEuro(v.overdueCents)}` : ''
  return `${head} Gezahlt ${paidText(v)}, offen ${fmtEuro(v.openCents)}${overdue}${untrackedPart(v)}.`
}
// Gezahlt ist nur, was Zahlungen belegen (#1289)
function paidText(v: Pick<InstallmentPlanView, 'paidCents' | 'explainedCents'>): string {
  const { paid, otherwise } = paidParts(v)
  return `${fmtEuro(paid)}${otherwise > 0 ? `, anders erledigt ${fmtEuro(otherwise)}` : ''}`
}
// Woran es liegt, soweit Mietfuchs es weiß; der erste Satz steht auch auf dem Blatt an den Mieter
export const viaStatementText = (v: Pick<InstallmentPlanView, 'viaStatementCents'>): string | null => (!v.viaStatementCents ? null
  : `${fmtEuro(v.viaStatementCents)} sind nicht gezahlt, aber hier erledigt: Diese Vorauszahlungen lassen sich nur noch über die Abrechnung verlangen, nicht mehr einzeln.`)
// `toTenant`: auf dem Blatt für den Mieter ohne den Satz, was der Vermieter getan haben könnte
export function otherwiseText(v: Pick<InstallmentPlanView, 'subject' | 'paidCents' | 'explainedCents' | 'viaStatementCents'>, toTenant = false): string | null {
  const { otherwise } = paidParts(v)
  if (otherwise <= 0) return null
  const via = v.viaStatementCents ?? 0
  const change = v.subject === 'arrears' ? 'die Miete geändert' : v.subject === 'settlement' ? 'die Abrechnung geändert oder wieder geöffnet' : 'die Forderung geändert oder gelöscht'
  return [
    viaStatementText(v) ?? '',
    otherwise > via ? `${fmtEuro(otherwise - via)} sind erledigt, ohne dass eine Zahlung seit der Vereinbarung sie belegt.${toTenant ? '' : ` Das kommt vor, wenn Sie eine ältere Zahlung nachgetragen oder ${change} haben.`}` : '',
  ].filter((t) => t !== '').join(' ')
}
// #1552: Was in den Monaten der Vereinbarung sonst noch offen ist, stundet sie nicht
export const outsideText = (v: Pick<InstallmentPlanView, 'outsideCents'>): string | null => (!v.outsideCents ? null
  : `Für diese Monate sind außerdem ${fmtEuro(v.outsideCents)} offen, etwa nach einer Rücklastschrift. Dieser Betrag gehört nicht zur Ratenvereinbarung und steht im Mietkonto als Rückstand.`)
// #1185: der Teil auf Monaten, die das Mietkonto nicht mehr führt; weder gezahlt noch offen.
const untrackedCents = (v: Pick<InstallmentPlanView, 'untracked'>): number => (v.untracked ?? []).reduce((a, u) => a + u.cents, 0)
const untrackedPart = (v: Pick<InstallmentPlanView, 'untracked'>): string => (v.untracked ? `, nicht mehr im Mietkonto ${fmtEuro(untrackedCents(v))}` : '')
const UNTRACKED_REASONS: Record<InstallmentUntracked['reason'], string> = {
  acquirer: 'die nach dem Übergang des Objekts in der Regel dem Erwerber gebühren',
  elsewhere: 'die in einem anderen Programm geführt werden',
  unrecorded: 'die vor dem Beginn der erfassten Mieten liegen',
}
// Was damit ist und was zu tun bleibt. Monate und Betrag einer Vereinbarung lassen sich nicht ändern, deshalb löschen.
export function untrackedText(v: Pick<InstallmentPlanView, 'untracked' | 'openCents'>): string | null {
  if (!v.untracked) return null
  const parts = v.untracked.map((u) => `${fmtEuro(u.cents)} betreffen Mieten ab ${monthLabel(u.from)}, ${UNTRACKED_REASONS[u.reason]}.`)
  const rest = v.openCents > 0 ? ` und legen Sie über den offenen Rest von ${fmtEuro(v.openCents)} eine neue an` : ''
  return `${parts.join(' ')} Dieser Betrag zählt hier weder als gezahlt noch als offen. Löschen Sie die Vereinbarung${rest}.`
}

// #1093 (Durchsicht S1): Die Karte eines Mieters im Mietkonto nennt eine Vereinbarung über den Rückstand mit Gesamtbetrag,
// gezahlt und Rest (eine über eine Nachzahlung steht an ihrer Abrechnung). Nur Anzeige aus dem Stand des Servers.
// In einem vergangenen Jahr zeigen die Kacheln das Jahresende, die Vereinbarung aber den Stand heute; `today` sagt es
// dazu (Integrationsdurchsicht C1).
export function arrearsPlanLine(v: Pick<InstallmentPlanView, 'label' | 'totalCents' | 'paidCents' | 'openCents' | 'overdueCents' | 'untracked' | 'explainedCents'>, opts: { today?: boolean } = {}): string {
  const head = `Ratenvereinbarung: ${v.label}, gesamt ${fmtEuro(v.totalCents)}`
  const when = opts.today ? ' (Stand heute)' : ''
  if (v.openCents <= 0 && !v.untracked && paidParts(v).otherwise === 0) return `${head}, alles bezahlt${when}`
  const overdue = v.overdueCents > 0 ? `, davon überfällig ${fmtEuro(v.overdueCents)}` : ''
  return `${head}, gezahlt ${paidText(v)}, Rest ${fmtEuro(v.openCents)}${overdue}${untrackedPart(v)}${when}`
}

// Der Server begrenzt den Stand auf das wirklich Offene (Wiederöffnen, später eingetragene ältere Zahlung, kleinerer
// Rückstand); der Vermieter soll die Vereinbarung dann ansehen.
export const CAPPED_TEXT = 'Der vereinbarte Betrag ist höher als der noch offene; prüfen Sie die Vereinbarung.'

// #1395: Ein gespeicherter Tag der Vereinbarung steht nicht im Kalender. Was das bewirkt und wo er zu berichtigen ist. Im
// Mietkonto stundet eine solche Rate nichts (server/src/readableDays.ts), deshalb der Satz bei einem Mietrückstand.
export function unreadableDaysText(v: Pick<InstallmentPlanView, 'agreedOn' | 'agreedOnUnreadable' | 'rates' | 'subject'>): string | null {
  const rates = v.rates.flatMap((r, k) => (r.dueOnUnreadable ? [`bei Rate ${k + 1} „${r.dueOn}“`] : []))
  if (!v.agreedOnUnreadable && rates.length === 0) return null
  const one = rates.length === 1
  const wrong = [...(v.agreedOnUnreadable ? [`bei „Vereinbart am“ „${v.agreedOn}“`] : []), ...rates]
  const never = rates.length === 0 ? '' : ` ${one ? 'Diese Rate gilt' : 'Diese Raten gelten'} deshalb nie als überfällig, und Mietfuchs erinnert nicht an ${one ? 'sie' : 'ihre Termine'}.`
  const ledger = v.subject !== 'arrears' ? '' : ` Im Mietkonto zählt ${v.agreedOnUnreadable ? 'der ganze Betrag' : one ? 'ihr Betrag' : 'der Betrag dieser Raten'} bis dahin als Rückstand.`
  return `Gespeichert ist ${andList(wrong)}, und das gibt es im Kalender nicht.${never}${ledger} Tragen Sie ${wrong.length === 1 ? 'den Tag' : 'die Tage'} über „✎ Bearbeiten“ neu ein; bis dahin lässt sich die Vereinbarung nicht drucken.`
}

// Mit Verfallklausel und überfälliger Rate: was nach der Klausel verlangt werden kann. Mietfuchs rechnet nicht damit.
export function lapsedText(v: Pick<InstallmentPlanView, 'lapsedOn' | 'openCents'>): string | null {
  if (!v.lapsedOn || v.openCents <= 0) return null
  return `Die Rate vom ${fmtDate(v.lapsedOn)} ist überfällig. Nach der Verfallklausel kann der ganze offene Rest von ${fmtEuro(v.openCents)} verlangt werden. Ob Sie das tun, entscheiden Sie; Mietfuchs rechnet weiter mit den einzelnen Raten.`
}

// Die Monate eines Mietrückstands in Worten: „März 2025 (400,00 €), April 2025 (400,00 €)“.
export const monthsText = (months: readonly InstallmentMonth[]): string => months.map((m) => `${monthLabel(m.month)} (${fmtEuro(m.cents)})`).join(', ')

// Hinweis am Häkchen der Verfallklausel (Entwurf, Punkt 4: zulässig als Fälligkeitsabrede, nie vorgewählt, Mietfuchs
// rechnet nicht selbst mit dem Verfall; die Rechtsprechung zur widerspruchslosen Annahme ist nicht im Volltext gelesen).
export const ACCELERATION_LABEL = 'Verfallklausel in den Ausdruck aufnehmen'
export const ACCELERATION_HINT =
  'Mit der Klausel steht im Ausdruck: „Geraten Sie mit einer Rate ganz oder teilweise in Verzug (§ 286 BGB), wird der gesamte noch offene Betrag sofort fällig.“ ' +
  'Mietfuchs verlangt den Rest nicht von selbst; es zeigt nur, wenn eine Rate überfällig ist. Ob die Klausel in Ihrem Fall trägt, ist rechtlich nicht abschließend geklärt; ' +
  'wer verspätete Raten ohne Widerspruch annimmt, kann sich womöglich nicht mehr auf sie berufen.'

// Entwurf, Punkt 5: Eine schon erklärte Kündigung heilt die Vereinbarung nicht von selbst; ob sie ein schon entstandenes
// Kündigungsrecht entfallen lässt, hängt vom Einzelfall ab. Mietfuchs sagt das und prüft es nicht.
export const ARREARS_HINT =
  'Gestundete Beträge zählen bis zu ihrer Rate nicht als Rückstand. Eine schon erklärte Kündigung wegen Zahlungsverzugs wird durch die Vereinbarung nicht von selbst unwirksam; ' +
  'ob sie ein schon entstandenes Recht zur Kündigung entfallen lässt, hängt vom Einzelfall ab. Mietfuchs prüft das nicht.'

export const NOTHING_TO_AGREE =
  'Für dieses Mietverhältnis ist weder eine Nachzahlung aus einer abgeschlossenen Abrechnung noch eine sonstige Forderung offen noch Miete im Rückstand, die nicht schon in einer Ratenvereinbarung steht. Eine neue Vereinbarung lässt sich deshalb nicht anlegen.'

// Rückfrage vor dem Löschen.
export function removeQuestion(v: Pick<InstallmentPlanView, 'label' | 'agreedOn' | 'totalCents'>): { title: string; message: string } {
  return {
    title: 'Ratenvereinbarung löschen?',
    message: `Die Vereinbarung über ${v.label} (${fmtEuro(v.totalCents)}, vom ${dayText(v.agreedOn)}) wird gelöscht. Der Betrag gilt danach wieder als ganz fällig, im Mietkonto und in den offenen Posten. Gebuchte Zahlungen bleiben.`,
  }
}
