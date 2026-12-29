// Was die Karte „Nachberechnung“, ihr Fenster und das Schreiben zeigen (#1021), ohne DOM. Gerechnet wird nichts: Zahlen und
// Sätze kommen vom Server, nach dem Anlegen eingefroren; Datum und Einzugstag setzt erst der Druck ein.
import { renderLetterText } from '../../shared/letter.ts'
import { quotedCategories } from '../../shared/supplement.ts'
import { dayOfStamp, daysBetween } from '../../shared/today.ts'
import { isNonResidential } from '../../shared/unitKind.ts'
import { andList } from '../../shared/wording.ts'
import { fmtDate, fmtEuro } from './api'
import { infoRows, type LabeledRow } from './letterView'
import type { PaymentQrData } from './paymentQr'
import { reminderQr } from './rentLetter'
import type { Supplement, SupplementPreview, SupplementReplacement, SupplementsAnswer, SupplementStand } from './types'

export const NO_SUPPLEMENTS: SupplementsAnswer = { reservations: [], open: [], deadline: '', deadlinePassed: false, supplements: [] }

export const resultText = (balanceCents: number): string =>
  balanceCents < 0 ? `Nachzahlung ${fmtEuro(-balanceCents)}` : balanceCents > 0 ? `Guthaben ${fmtEuro(balanceCents)}` : 'keine Änderung'

export function reservationText(a: Pick<SupplementsAnswer, 'reservations' | 'open' | 'deadline' | 'deadlinePassed'>): string {
  if (a.open.length === 0) return `Zu ${quotedCategories(a.reservations)} gibt es eine Nachberechnung.`
  return `Die Abrechnung ist für ${quotedCategories(a.open)} vorbehalten. Liegt die Rechnung oder der Bescheid vor, erfassen Sie sie auf der Seite Kosten in diesem Zeitraum und legen dann die Nachberechnung an. ` +
    (a.deadlinePassed
      ? `Die Abrechnungsfrist ist am ${fmtDate(a.deadline)} abgelaufen: Eine Nachzahlung können Sie nur noch verlangen, wenn Sie die Verspätung nicht zu vertreten haben, im Regelfall innerhalb von drei Monaten, nachdem die Unterlagen da sind. Ein Guthaben steht dem Mieter weiter zu.`
      : `Bis zum ${fmtDate(a.deadline)} muss sie den Mietern zugehen; kommen die Unterlagen ohne Ihr Verschulden später, im Regelfall innerhalb von drei Monaten danach.`)
}

// Sätze zur Frist im Fenster: nichts zu sagen, solange keine Erhöhung an ihr scheitert. `deadline`: die Abrechnungsfrist
export function lateText(p: Pick<SupplementPreview, 'lateCents' | 'stand'>, deadline: string): string | null {
  if (p.lateCents <= 0) return null
  return `Eine Nachzahlung hätte bis zum ${fmtDate(p.stand.limit)} zugehen müssen. Danach ist sie in der Regel ausgeschlossen, es sei denn, Sie haben die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 3 BGB). Betroffen sind ${fmtEuro(p.lateCents)}.` +
    (p.stand.receivedOn !== null && p.stand.receivedOn <= deadline
      ? ' Die Unterlagen lagen Ihnen noch vor Ablauf der Abrechnungsfrist vor, deshalb gibt es keine weiteren drei Monate. Kamen sie erst kurz davor, kommt es auf den Einzelfall an, ob Sie noch rechtzeitig abrechnen konnten.' : '')
}

// „Trotzdem fordern“ bei einer zweiten Nachberechnung holt auch nach, was die frühere zurückhielt: Das hat dem Mieter schon
// einmal geschrieben, es werde nichts nachgefordert.
export function lateEarlierText(p: Pick<SupplementPreview, 'lateEarlier'>): string | null {
  if (!p.lateEarlier || p.lateEarlier.length === 0) return null
  return `Darin stecken Erhöhungen, die schon bei einer früheren Nachberechnung nicht gefordert wurden: ${andList(p.lateEarlier.map((x) => `${x.tenantName} ${fmtEuro(x.cents)}`))}. Mit „trotzdem fordern“ holt diese Nachberechnung auch sie nach.`
}

// In der Frist angelegt, aber erst danach versandt: Für die Nachzahlung zählt der Zugang beim Mieter (§ 556 Abs. 3 Satz 2 und
// 3 BGB), nicht das Anlegen. `sentAt`: was im Feld steht, leer ohne Datum. Wer erst nach der Frist angelegt hat, wurde dort
// schon gefragt.
const POST_DAYS = 3
export function lateShippingText(s: Pick<Supplement, 'createdAt' | 'stand'>, sentAt: string, today: string): string | null {
  const { limit, statements } = s.stand
  const owing = statements.filter((st) => st.balanceCents < 0 && !isNonResidential(st.unitKind ?? null))
  if (owing.length === 0 || dayOfStamp(s.createdAt) > limit) return null
  const what = `${owing.length === 1 ? 'die Nachzahlung' : 'die Nachzahlungen'} (${owing.map((st) => `${st.tenantName} ${fmtEuro(-st.balanceCents)}`).join(', ')})`
  const rule = 'Maßgeblich ist der Zugang beim Mieter, nicht der Versand (§ 556 Abs. 3 BGB). '
  const whom = owing.length === 1 ? 'dem Mieter' : 'den Mietern'
  const lost = 'Danach ist eine Nachzahlung in der Regel ausgeschlossen, es sei denn, Sie haben die Verspätung nicht zu vertreten.'
  if (sentAt === '') return today <= limit ? null : `Diese Nachberechnung ist nicht als versendet eingetragen, und bis zum ${fmtDate(limit)} ${owing.length === 1 ? 'musste' : 'mussten'} ${whom} ${what} zugehen. ${rule}${lost}`
  if (sentAt > limit) return `Als versendet ist der ${fmtDate(sentAt)} angegeben, ${what} ${owing.length === 1 ? 'musste' : 'mussten'} ${whom} aber bis zum ${fmtDate(limit)} zugehen. ${rule}${lost}`
  if (daysBetween(sentAt, limit) < POST_DAYS) return `Zwischen dem Versand am ${fmtDate(sentAt)} und dem ${fmtDate(limit)}, bis zu dem ${whom} ${what} zugehen ${owing.length === 1 ? 'musste' : 'mussten'}, liegt kaum Zeit für die Post. ${rule}Bewahren Sie einen Nachweis auf, wann das Schreiben ankam.`
  return null
}

// Ein Versanddatum vor dem Anlegen bleibt erlaubt: Wer außerhalb nachberechnet hat, trägt hier nach, und für Frist und
// Einwendungen zählt der wirkliche Versand. Meist ist es ein Tippfehler, deshalb der Hinweis.
export function backdatedText(s: Pick<Supplement, 'createdAt'>, sentAt: string): string | null {
  const created = dayOfStamp(s.createdAt)
  return sentAt === '' || sentAt >= created ? null
    : `Das Versanddatum ${fmtDate(sentAt)} liegt vor dem Anlegen am ${fmtDate(created)}. Das stimmt nur, wenn Sie diese Nachberechnung schon außerhalb von Mietfuchs verschickt hatten. Zahlungen, die vor dem Anlegen dafür eingingen, ordnen Sie ihr im Mietkonto selbst zu.`
}

// Nach der Abrechnungsfrist, aber binnen drei Monaten nach Eingang: Die Nachzahlung steht, der Grund muss stimmen.
export function excuseText(p: Pick<SupplementPreview, 'lateCents' | 'stand'>, deadlinePassed: boolean): string | null {
  if (!deadlinePassed || p.lateCents > 0 || !p.stand.statements.some((s) => s.balanceCents < 0 && !isNonResidential(s.unitKind ?? null))) return null
  return 'Die Abrechnungsfrist ist abgelaufen. Der Vorbehalt hilft nur, soweit Sie ohne Ihr Verschulden nicht früher abrechnen konnten, etwa weil der Bescheid erst jetzt kam. Bewahren Sie den Nachweis über den Eingang auf.'
}

// Woher der Unterschied kommt (#1373). Kommt er nur aus der Rechnung von Mietfuchs, liegt keine neue Rechnung vor: Dann rät
// Mietfuchs von der Nachberechnung nicht ab, aber auch nicht zu ihr. `null`, wenn es dazu nichts zu sagen gibt.
export function supplementCauseNotice(p: Pick<SupplementPreview, 'cause'>): { level: 'warning' | 'hint'; title: string; text: string } | null {
  const c = p.cause
  if (!c || c.kind === 'inputs') return null
  if (c.kind === 'unknown') {
    return { level: 'hint', title: 'Woher kommt der Unterschied?', text: `Ob er aus der neuen Rechnung kommt oder daraus, dass Mietfuchs heute anders rechnet als beim Abschluss, lässt sich nicht feststellen: ${c.unknownReason === 'tooManyChanges' ? 'Seitdem wurde zu viel geändert, um es nachzurechnen' : 'Der Verlauf reicht nicht lückenlos zurück'}. Prüfen Sie die Beträge unten gegen die Rechnung.` }
  }
  if (c.kind === 'calculation') {
    return { level: 'warning', title: 'Keine neue Rechnung, Mietfuchs rechnet nur anders', text: 'Seit dem Abschluss hat sich an diesen Kosten nichts geändert. Der Unterschied kommt nur daraus, dass Mietfuchs heute anders rechnet als damals. Dafür ist der Vorbehalt nicht gedacht: Er gilt Kosten, deren Rechnung noch fehlte. Steht sie noch aus, warten Sie mit der Nachberechnung.' }
  }
  const part = c.calculationCents ?? 0
  return { level: 'hint', title: 'Mietfuchs rechnet auch anders als beim Abschluss', text: `Der Unterschied kommt nicht nur aus geänderten Angaben.${part === 0 ? ' Einen Teil macht aus, dass Mietfuchs heute anders rechnet; über alle Mieter gleicht er sich aus.' : ` Daraus, dass Mietfuchs heute anders rechnet, stammen über alle Mieter zusammen ${fmtEuro(Math.abs(part))} zugunsten ${part > 0 ? 'der Mieter' : 'des Vermieters'}.`}` }
}

// Kostenarten ohne Änderung mit anlegen (#1525): Das erledigt ihren Vorbehalt, an die ausstehende Rechnung erinnert dann niemand
// mehr, und das Schreiben sagt, sie liege vor. Richtig ist es nur, wenn sie da ist und genau wie abgerechnet ausfiel; deshalb eine
// Rückfrage und keine Sperre. Heben sich zwei Positionen auf oder bleibt eine Erhöhung nach der Frist zurück, ist die Rechnung da.
export function unchangedCategories(p: Pick<SupplementPreview, 'stand' | 'separate'>): string[] {
  const { categories, statements } = p.stand
  return categories.filter((c) => !p.separate?.categories.includes(c) &&
    !statements.some((s) => s.withheld?.categories.includes(c) || s.rows.some((r) => r.category === c && r.differenceCents !== 0)))
}
// Was dazu abgerechnet ist, für das ganze Haus: Damit lässt sich die Rechnung vergleichen. Ohne Zeile steht das da; ein Abzug darin
// (CO₂-Anteil des Vermieters) macht die Summe zu keiner Rechnung, dann kein Betrag.
const UNBILLED = ' (bisher nichts abgerechnet)'
function billedText(stand: Pick<SupplementStand, 'statements'>, category: string): string {
  const totals = new Map(stand.statements.flatMap((s) => s.rows.filter((r) => r.category === category).map((r) => [r.costItemId, r.totalCents])))
  if (totals.size === 0) return UNBILLED
  return [...totals.values()].some((c) => c < 0) ? '' : ` (abgerechnet: ${fmtEuro([...totals.values()].reduce((a, b) => a + b, 0))})`
}
export function unchangedQuestion(p: Pick<SupplementPreview, 'stand' | 'separate'>, open: readonly string[]): { title: string; parts: string[] } | null {
  const { categories } = p.stand
  const unchanged = unchangedCategories(p)
  const separate = p.separate
  // Das gesonderte Guthaben fragt nur nach, wenn sonst nichts im Schreiben stünde; sonst reicht der Hinweis im Fenster
  const all = p.stand.statements.every((s) => !s.withheld && s.rows.every((r) => r.differenceCents === 0))
  if (unchanged.length === 0 && !(separate && all)) return null
  const pending = unchanged.filter((c) => open.includes(c))
  const done = unchanged.filter((c) => !open.includes(c))
  const one = pending.length === 1
  const parts: string[] = []
  if (pending.length > 0) {
    parts.push(`Bei ${andList(pending.map((c) => `„${c}“${billedText(p.stand, c)}`))} hat sich seit dem Abschluss nichts geändert. Steht ${one ? 'die Rechnung' : 'eine Rechnung'} noch aus, brechen Sie ab und ` +
      (pending.length < categories.length ? 'nehmen Sie dort den Haken weg.' : 'erfassen Sie sie, sobald sie da ist, auf der Seite Kosten in diesem Zeitraum.'))
    parts.push('Legen Sie trotzdem an, gilt der Vorbehalt dazu als erledigt: Mietfuchs erinnert Sie nicht mehr an die Rechnung, und im Schreiben steht, dass sie vorliegt. Das passt nur, wenn sie da ist und ' +
      (pending.every((c) => billedText(p.stand, c) === UNBILLED) ? 'Sie daraus nichts umlegen.' : 'genau so hoch ist wie abgerechnet.'))
  }
  if (done.length > 0) parts.push(`Zu ${quotedCategories(done)} gibt es schon eine Nachberechnung, seitdem hat sich nichts geändert. Eine weitere brauchen Sie dafür nicht.`)
  if (separate && all) parts.push(`Das Guthaben aus ${quotedCategories(separate.categories)} (berechnet waren ${fmtEuro(separate.cents)}, vor Ihrem Anteil an den CO₂-Kosten) steht nicht in dieser Nachberechnung. Wie Sie es gesondert erstatten, steht im Hinweis im Fenster.`)
  parts.push('Löschen lässt sich die Nachberechnung nur, bis Sie ein Versanddatum eintragen. Solange es sie gibt, können Sie die Abrechnung nicht wieder öffnen.')
  return { title: all ? 'Nachberechnung ohne Änderung anlegen?' : `${quotedCategories(unchanged)} ohne Änderung mit anlegen?`, parts }
}

// Neue Kosten nach der Frist, die entfallene derselben Kostenart ersetzen können (BGH VIII ZR 190/06, Rn. 13)
export const REPLACEMENT_INTRO = 'In derselben Kostenart ist eine Position neu und eine abgerechnete entfallen. Nach Ablauf der Frist fordert Mietfuchs neue Kosten nicht und kürzt mit ihnen auch kein Guthaben. ' +
  'Hat die neue Position eine frühere nur ersetzt, etwa der Bescheid die Schätzung, ordnen Sie sie zu; dann zählt nur der Unterschied. Sind es andere Kosten, etwa die Haftpflicht statt der Gebäudeversicherung, ordnen Sie nichts zu.'
export const replacementLabel = (p: { description: string; totalCents: number; category?: string }): string => `${p.category === undefined || p.category === p.description ? '' : `${p.category}: `}${p.description || 'ohne Bezeichnung'}, ${fmtEuro(p.totalCents)}`
// Was das Häkchen in Euro ändert
export const effectText = (r: SupplementReplacement, id: string): string => {
  const less = r.options.find((o) => o.costItemId === id)?.lessCents ?? 0
  return less === 0 ? 'Am Guthaben der Mieter ändert das nichts.' : `Das Guthaben der Mieter sinkt dadurch um zusammen ${fmtEuro(less)}.`
}
// `id` leer: noch nicht gewählt; `NOT_REPLACED`: ausdrücklich keine. Beides lässt die neue Position zurück.
export const NOT_REPLACED = 'keine'
export type Choice = { id: string; confirmed: boolean }
export function choiceOf(r: SupplementReplacement, chosen: Choice | undefined): Choice & { suggested: boolean } {
  const c = chosen !== undefined && (chosen.id === '' || chosen.id === NOT_REPLACED || r.options.some((o) => o.costItemId === chosen.id)) ? chosen : { id: r.suggested ?? '', confirmed: false }
  return { id: c.id, confirmed: c.confirmed, suggested: c.id !== '' && c.id === r.suggested && !c.confirmed }
}
export const confirmedReplaces = (chosen: Readonly<Record<string, Choice>>): Record<string, string> =>
  Object.fromEntries(Object.entries(chosen).flatMap(([id, c]) => (c.confirmed && c.id !== '' && c.id !== NOT_REPLACED ? [[id, c.id]] : [])))

// Je geänderter Position ein Satz mit beiden Schlüsseln; Mieter ohne Unterschied im Schlüssel nennt niemand doppelt.
export const keyChanges = (stand: Pick<SupplementStand, 'statements'>): string[] =>
  [...new Set(stand.statements.flatMap((s) => s.rows.flatMap((r) => (r.beforeKeyLabel === undefined ? [] : [`${rowLabel(r)}: abgerechnet nach ${r.beforeKeyLabel}, jetzt nach ${r.keyLabel}.`]))))]
const rowLabel = (r: { category: string; description: string }): string => (r.description && r.description !== r.category ? `${r.category}: ${r.description}` : r.category)

export type SupplementLetterView = {
  tenancyId: string
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
  subject: string
  salutation: string
  intro: string
  rows: { id: string; label: string; detail: string; totalCents: number; beforeCents: number; nowCents: number; differenceCents: number }[]
  totalLabel: string
  totalCents: number
  result: string
  qr: PaymentQrData | null
  after: string[]
  greeting: string
  signature: string
}

export function supplementLetterView(stand: SupplementStand, tenancyId: string, date: string): SupplementLetterView | null {
  const st = stand.statements.find((s) => s.tenancyId === tenancyId)
  const l = stand.letters[tenancyId]
  if (!st || !l) return null
  const text = (t: string) => renderLetterText(t, { date, attachments: 0, ...l.printDays })
  return {
    tenancyId,
    head: {
      sender: l.sender?.name ?? '', senderAddress: l.sender?.address ?? '', returnLine: l.sender?.returnLine ?? '', recipient: l.recipient ?? [st.tenantName],
      info: infoRows(l.sender, fmtDate(date)),
    },
    subject: text(l.subject),
    salutation: text(l.salutation),
    intro: text(l.intro),
    rows: st.rows.map((r) => ({
      id: r.costItemId,
      label: rowLabel(r),
      detail: r.nowCents === 0 && r.totalCents === 0 ? 'entfällt' : [r.keyLabel, r.basisText, r.beforeKeyLabel === undefined ? '' : `bisher ${r.beforeKeyLabel}`].filter((x) => x).join(', '),
      totalCents: r.totalCents, beforeCents: r.beforeCents, nowCents: r.nowCents, differenceCents: r.differenceCents,
    })),
    totalLabel: st.balanceCents < 0 ? 'Nachzahlung' : st.balanceCents > 0 ? 'Guthaben' : 'Ergebnis',
    totalCents: Math.abs(st.balanceCents),
    result: text(l.result),
    qr: st.balanceCents < 0 && l.debit !== true ? reminderQr({ landlordName: l.values.Vermieter, iban: l.values.IBAN }, -st.balanceCents, text(l.purpose)) : null,
    after: l.after.map(text),
    greeting: text(l.greeting),
    signature: text(l.signature),
  }
}

export const supplementTitle = (s: Pick<Supplement, 'createdAt' | 'stand'>): string => `${s.stand.categories.join(', ')} vom ${fmtDate(dayOfStamp(s.createdAt))}`
