// „Monate als bezahlt erfassen“ im Mietkonto (#608), ohne DOM, damit es prüfbar bleibt (markPaidForm.test.ts).
// Den Plan rechnet der Server (server/src/markPaid.ts); hier stehen Auswahl, Vorgaben, die Prüfung vor der Vorschau und
// die Sätze. Die Seite rendert nur.
import type { MarkPaidAffectedReason, MarkPaidPlan, RentLedgerRow } from './types'
import type { Checked } from './formProblems'
import { fmtEuro } from './api'
import { monthLabel, parseMonthText } from './monthText'

// Der Zustand des Seitenfensters (`value` des Drawer): ein Mietverhältnis oder alle, „Bis Monat“ wie eingegeben und das
// Häkchen für Monate vor der ersten erfassten Zahlung (#888; fehlt, solange es nicht gesetzt ist).
export type MarkPaidValue = { tenancyId: string; through: string; includePaidLater?: true }
export type MarkPaidField = 'tenancyId' | 'through'
export const ALL_TENANCIES = 'all'

type Row = Pick<RentLedgerRow, 'tenancyId' | 'tenantName' | 'unitName'>
const pad = (n: number): string => String(n).padStart(2, '0')
const currentMonth = (today: Date): string => `${today.getFullYear()}-${pad(today.getMonth() + 1)}`

// Die Auswahl „Mietverhältnis“: alle, dann die Zeilen des Mietkontos (Mietverhältnisse mit Tagen im Jahr).
export function markPaidTenancyOptions(rows: readonly Row[]): { value: string; label: string }[] {
  return [{ value: ALL_TENANCIES, label: 'Alle Mietverhältnisse' }, ...rows.map((r) => ({ value: r.tenancyId, label: `${r.tenantName} · ${r.unitName}` }))]
}

// Vorgabe beim Öffnen: alle, im laufenden Jahr bis zum aktuellen Monat, in früheren Jahren bis Dezember; zählt dieser
// Monat bei einem Mietverhältnis noch nicht als Rückstand (`notDue`, Daten des Servers), der letzte Monat davor, der es
// bei keinem mehr tut (Durchsicht S2: am 02.11. ist die Novembermiete noch nicht eingegangen). Örtlich.
export function markPaidStart(year: number, today: Date, rows: readonly Pick<RentLedgerRow, 'months'>[]): MarkPaidValue {
  let month = year < today.getFullYear() ? 12 : today.getMonth() + 1
  while (month > 1 && rows.some((r) => r.months.some((mo) => mo.month === month && mo.status === 'notDue'))) month--
  return { tenancyId: ALL_TENANCIES, through: `${year}-${pad(month)}` }
}

// Warum der Knopf gesperrt ist, oder `null`.
export function markPaidBlocked(rows: readonly Row[], year: number, today: Date): string | null {
  if (rows.length === 0) return `Für ${year} gibt es keine Mietverhältnisse.`
  if (year > today.getFullYear()) return `Im Jahr ${year} ist noch kein Monat vergangen.`
  return null
}

// Das Häkchen setzen oder entfernen; abgewählt steht es wie nie gewählt da, sonst gälte das Fenster als geändert.
export function withPaidLater(value: MarkPaidValue, on: boolean): MarkPaidValue {
  return { tenancyId: value.tenancyId, through: value.through, ...(on ? { includePaidLater: true as const } : {}) }
}

export type MarkPaidBody = { tenancyIds: string[]; through: string; includePaidLater?: true }

// Der Rumpf der Vorschau, oder die Meldung am Feld. Der Server prüft dasselbe noch einmal.
export function markPaidRequest(value: MarkPaidValue, rows: readonly Row[], year: number, today: Date): Checked<MarkPaidBody, MarkPaidField> {
  const ids = value.tenancyId === ALL_TENANCIES ? rows.map((r) => r.tenancyId) : rows.some((r) => r.tenancyId === value.tenancyId) ? [value.tenancyId] : []
  if (ids.length === 0) return { problems: [{ field: 'tenancyId', short: 'Mietverhältnis fehlt', text: 'Mietverhältnis: Wählen Sie, für wen die Monate als bezahlt erfasst werden.' }] }
  const month = parseMonthText(value.through)
  if (month.kind === 'empty') return { problems: [{ field: 'through', short: 'Monat fehlt', text: `Bis Monat: Geben Sie den Monat ein, bis zu dem die Mieten eingegangen sind, etwa „3.${year}“.` }] }
  if (month.kind === 'invalid') return { problems: [{ field: 'through', short: month.short, text: `Bis Monat: ${month.text}` }] }
  if (!month.key.startsWith(`${year}-`)) return { problems: [{ field: 'through', short: `Nicht in ${year}`, text: `Bis Monat: Wählen Sie einen Monat im Jahr ${year}.` }] }
  const now = currentMonth(today)
  if (month.key > now) return { problems: [{ field: 'through', short: 'Monat liegt in der Zukunft', text: `Bis Monat: Künftige Monate lassen sich nicht als bezahlt erfassen; wählen Sie höchstens ${monthLabel(now)}.` }] }
  return { body: { tenancyIds: ids, through: month.key, ...(value.includePaidLater ? { includePaidLater: true as const } : {}) } }
}

// Der Satz über der Vorschau.
export const MARK_PAID_EXPLAIN =
  'Je offenem, schon fälligem Monat legt Mietfuchs eine Mietzahlung über den offenen Rest an. Jede gilt dem genannten Monat, wie „Für Monat“ an einer Zahlung, ' +
  'und trägt den Fälligkeitstag als Datum, höchstens heute. Ging eine Miete später oder in anderer Höhe ein, ändern Sie danach die Zahlung; eine Teilzahlung erfassen Sie mit „+ Zahlung anlegen“.'

// „Bis Monat“ wie eingegeben („3.2026“ oder „2026-03“). `paidLater`: Monate vor der ersten erfassten Mietzahlung, die
// spätere Überweisungen getilgt haben (#888); dann nennt der Satz den Weg über das Häkchen.
// `elsewhere` (#1119): der Monat, ab dem ein anderes Programm die Mieten führt (`null`: alle); reicht „Bis Monat“ hinein, legt der
// Plan dort nichts an, und ob etwas offen ist, weiß Mietfuchs nicht.
export function emptyPlanText(through: string, paidLater = 0, elsewhere?: string | null): string {
  const month = parseMonthText(through)
  const reaches = elsewhere !== undefined && month.kind === 'month' && (elsewhere === null || month.key >= elsewhere)
  const empty = reaches
    ? elsewhere === null
      ? 'Hier ist nichts anzulegen: Die Mieten ziehen Sie in einem anderen Programm ein. Ob sie bezahlt sind, weiß Mietfuchs nicht.'
      : `Hier ist nichts anzulegen: Vor ${monthLabel(elsewhere)} ist nichts offen, und die Mieten ab dann ziehen Sie in einem anderen Programm ein. Ob sie bezahlt sind, weiß Mietfuchs nicht.`
    : `Bis ${month.kind === 'month' ? monthLabel(month.key) : through} ist nichts offen.`
  if (paidLater === 0) return empty
  const which = paidLater === 1 ? 'liegt ein Monat, den' : `liegen ${paidLater} Monate, die`
  return `${empty} Vor der ersten erfassten Zahlung ${which} spätere Überweisungen getilgt haben (§ 366 BGB); wurde die Miete damals bezahlt und nur nicht erfasst, setzen Sie unten das Häkchen.`
}

// Das Häkchen (#888): Monate vor der ersten erfassten Mietzahlung des Mietverhältnisses, die Überweisungen ohne Monat im
// Verwendungszweck getilgt haben, auch erfassen.
export const paidLaterLabel = (count: number): string => `Auch Monate vor der ersten erfassten Zahlung anlegen, damals bar oder anders bezahlt (${count})`
export const PAID_LATER_EXPLAIN = 'Diese Monate haben spätere Überweisungen ohne Monat im Verwendungszweck getilgt (§ 366 BGB). Nur richtig, wenn die Miete damals bezahlt wurde, bar oder anders als über das erfasste Konto; die späteren Zahlungen gelten danach den späteren Monaten.'

// Was sich außerhalb der geplanten Monate ändert (Nachprüfung des Servers), je Mietverhältnis und Jahr mit Grund.
const AFFECTED_REASON: Record<MarkPaidAffectedReason, string> = {
  recordingStart: 'Bisher nicht erfasste Monate zählen mit, weil das Mietkonto des Objekts mit der frühesten erfassten Mietzahlung beginnt',
  shifted: 'Vorhandene Zahlungen tilgen andere Monate als bisher (§ 366 BGB)',
  earlierBookings: 'Buchungen vor dem bisherigen Beginn des Mietkontos zählen jetzt mit, etwa eine Rückzahlung an den Mieter, und ein späterer Monat ist weniger getilgt',
}
export function affectedText(plan: Pick<MarkPaidPlan, 'othersAffected'>): string | null {
  if (plan.othersAffected.length === 0) return null
  const list = plan.othersAffected.map((a) => `${a.tenantName} (${a.unitName}), ${a.year}: ${AFFECTED_REASON[a.reason]}; Rückstand bisher ${fmtEuro(a.beforeCents)}, danach ${fmtEuro(a.afterCents)}.`)
  return `Danach ändert sich das Mietkonto auch außerhalb der geplanten Monate: ${list.join(' ')} Prüfen Sie diese Mietverhältnisse, oder erfassen Sie ihre Monate mit.`
}

// Geplante Monate, die nach der Nachprüfung des Servers nicht ganz gedeckt sind.
export function unresolvedText(plan: Pick<MarkPaidPlan, 'unresolved'>): string | null {
  if (plan.unresolved.length === 0) return null
  const list = plan.unresolved.map((u) => `${u.tenantName}, ${monthLabel(u.month)} (noch ${fmtEuro(u.openCents)} offen)`).join('; ')
  return `Nicht ganz gedeckt bleibt danach: ${list}. Eine Zahlung ohne Monat im Verwendungszweck tilgt dann eine ältere Forderung (§ 366 BGB); prüfen Sie die Zahlungen dieses Mietverhältnisses.`
}

export const createdText = (count: number): string => (count === 1 ? 'Eine Zahlung angelegt.' : `${count} Zahlungen angelegt.`)
