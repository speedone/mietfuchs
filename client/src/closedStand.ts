// Zwei Stände nebeneinander (#762, Punkt 1): Nach dem Abschluss gibt es den eingefrorenen Stand (was der Mieter bekommen hat)
// und die heutige Rechnung (was Mietfuchs aus den Daten von heute rechnete). Jede Seite, die Zahlen eines abgeschlossenen
// Zeitraums zeigt oder ändert, sagt, welchen Stand sie zeigt, nennt den Unterschied in Euro je Mieter und führt mit einem
// Klick zur Seite Abrechnung, die den abgeschlossenen Stand druckt. Reine Funktionen ohne DOM und ohne Uhr; die Abweichung
// rechnet der Server (`deviation`, server/src/settlementDiff.ts), hier wird nur zusammengezählt und in Sätze gefasst.
//
// Auch die Rückfrage vor „Wieder öffnen“ steht hier (`reopenQuestion`): Sie sagt vorher, was es bedeutet, mit denselben
// Rechtsaussagen wie die Seite Abrechnung (`deviationView`, `deadlineView`); eine neue Aussage zum Recht kommt nicht dazu.
import { dayOfStamp } from '../../shared/today.ts'
import { dispatchText, groupsText, namesOf, type DispatchTenant } from './dispatchView'
import { dispatchOverview } from '../../shared/sentAt.ts'
import { fmtDate, fmtEuro } from './api'
import type { Settlement, SettlementComparison } from './types'
import { andList } from '../../shared/wording.ts'

// Was eine Seite über den Stand sagt, je Seite ein Satz dazu, was dort gilt.
export type ClosedStandPage = 'kosten' | 'vergleich' | 'steuer' | 'zaehler' | 'mietkonto' | 'beleg' | 'cockpit' | 'heizkosten'

export type DeviationSum = {
  // Mieter mit einem Unterschied, die auf beiden Seiten stehen
  lines: { tenancyId: string; name: string; differenceCents: number }[]
  // Summe der Unterschiede je Mieter (heute minus abgeschlossen, über null zugunsten der Mieter)
  totalCents: number
  // Mietverhältnisse nur auf einer Seite (nach dem Abschluss hinzugekommen oder weggefallen): ohne Betrag genannt
  oneSided: string[]
  // Umsatzsteuer (#316, S1-6c): Mieter, bei denen sich die Steuer im Ergebnis geändert hat (auch bei gleichem Betrag)
  // `frozenBalanceCents`/`currentBalanceCents`: der Saldo beider Stände (über null Guthaben), für das Wort der Richtung.
  vat: { name: string; frozenVatCents: number; currentVatCents: number; sameAmount: boolean; frozenBalanceCents: number | null; currentBalanceCents: number | null }[]
  // Nummern der ausgestellten Rechnungen der abweichenden Mieter: Eine neue Fassung ist eine Berichtigung.
  invoiceNumbers: string[]
}

// Die Abweichung zusammengezählt. **Invariante**: `totalCents` ist die Summe von `differenceCents` der Zeilen (closedStand.test.ts).
// `null`, wenn sich nichts vergleichen ließ; sonst auch ohne Abweichung ein Ergebnis mit leeren Zeilen.
export function deviationSum(cmp: SettlementComparison | undefined): DeviationSum | null {
  if (!cmp || !cmp.comparable) return null
  // Ein Cent aus dem Runden (#1373) ist kein Unterschied, den jemand prüfen müsste
  const both = cmp.deviations.filter((d) => !d.rounding && (d.direction === 'tenant' || d.direction === 'landlord'))
  // Gleiche Namen (Durchsicht K4) mit der Wohnung unterschieden
  const nameOf = (d: { tenantName: string; unitName: string }) => d.tenantName || d.unitName
  const twice = new Set(cmp.deviations.map(nameOf).filter((n, i, all) => all.indexOf(n) !== i))
  const label = (d: { tenantName: string; unitName: string }) => (twice.has(nameOf(d)) && d.unitName ? `${nameOf(d)} (${d.unitName})` : nameOf(d))
  return {
    lines: both.filter((d) => d.differenceCents !== 0).map((d) => ({ tenancyId: d.tenancyId, name: label(d), differenceCents: d.differenceCents })),
    totalCents: both.reduce((sum, d) => sum + d.differenceCents, 0),
    oneSided: cmp.deviations.filter((d) => d.direction === 'added' || d.direction === 'removed').map(label),
    vat: both.flatMap((d) => (d.vat && d.vat.frozenVatCents !== d.vat.currentVatCents
      ? [{ name: label(d), frozenVatCents: d.vat.frozenVatCents, currentVatCents: d.vat.currentVatCents, sameAmount: d.differenceCents === 0, frozenBalanceCents: d.frozenBalanceCents, currentBalanceCents: d.currentBalanceCents }]
      : [])),
    invoiceNumbers: [...new Set(cmp.deviations.flatMap((d) => (d.invoiceNumber && !d.rounding ? [d.invoiceNumber] : [])))],
  }
}

const inFavour = (cents: number): string => (cents > 0 ? `${fmtEuro(cents)} zugunsten des Mieters` : `${fmtEuro(-cents)} zugunsten des Vermieters`)

// Ein Satz zum Unterschied: je Mieter der Betrag und wem er zugutekäme, dazu die Summe. Ohne Vergleich sagt er das.
export function deviationSentence(cmp: SettlementComparison | undefined): string {
  if (cmp && !cmp.comparable) return 'Ob die heutige Rechnung abweicht, lässt sich nicht vergleichen (abgeschlossen mit einer älteren Version, oder die heutige Rechnung ist nicht möglich).'
  const sum = deviationSum(cmp)
  if (sum === null) return ''
  if (sum.lines.length === 0 && sum.oneSided.length === 0 && sum.vat.length === 0) {
    return cmp?.deviations.some((d) => d.rounding)
      ? 'Die heutige Rechnung ergibt dieselben Beträge wie der abgeschlossene Stand, bis auf einen Cent durch Runden.'
      : 'Die heutige Rechnung ergibt dieselben Beträge wie der abgeschlossene Stand.'
  }
  const parts: string[] = []
  if (sum.lines.length > 0) {
    // Bei vielen Mietern die drei größten Unterschiede und die Zahl der übrigen (Durchsicht K4); die Summe steht immer da.
    const largest = [...sum.lines].sort((a, b) => Math.abs(b.differenceCents) - Math.abs(a.differenceCents) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const shown = sum.lines.length > 4 ? largest.slice(0, 3) : sum.lines
    const each = [...shown.map((l) => `${l.name} ${inFavour(l.differenceCents)}`), ...(shown.length < sum.lines.length ? [`${sum.lines.length - shown.length} weitere`] : [])]
    const total = sum.lines.length > 1
      ? sum.totalCents === 0 ? ', zusammen gleicht es sich aus' : `, zusammen ${sum.totalCents > 0 ? `${fmtEuro(sum.totalCents)} zugunsten der Mieter` : `${fmtEuro(-sum.totalCents)} zugunsten des Vermieters`}`
      : ''
    parts.push(`Heute ergäbe die Rechnung andere Beträge: ${andList(each)}${total}.`)
  }
  if (sum.oneSided.length > 0) parts.push(`${andList(sum.oneSided)} ${sum.oneSided.length === 1 ? 'steht' : 'stehen'} nur in einem der beiden Stände.`)
  // Umsatzsteuer (#316, S1-6c, Spezifikation 5.6): auch eine geänderte Steuer bei gleichem Betrag ist eine Abweichung.
  // Ohne Vorzeichen, mit dem Wort der Richtung (Durchsicht S4), wenn Saldo und Steuer beider Stände dieselbe Richtung haben;
  // sonst „im Ergebnis“ mit Vorzeichen (Nachzahlung negativ wie der Saldo).
  for (const v of sum.vat) {
    const dir = Math.sign(v.currentBalanceCents ?? 0)
    const oneWay = dir !== 0 && Math.sign(v.frozenBalanceCents ?? 0) === dir &&
      [v.currentVatCents, v.frozenVatCents].every((c) => c === 0 || Math.sign(c) === dir)
    const tail = v.sameAmount ? '; der Betrag bleibt gleich' : ''
    parts.push(oneWay
      ? `${dir > 0 ? 'Im Guthaben' : 'In der Nachzahlung'} von ${v.name} stecken heute ${fmtEuro(Math.abs(v.currentVatCents))} Umsatzsteuer statt ${fmtEuro(Math.abs(v.frozenVatCents))}${tail}.`
      : `${v.name}: Umsatzsteuer im Ergebnis heute ${fmtEuro(v.currentVatCents)} statt ${fmtEuro(v.frozenVatCents)}${tail}.`)
  }
  // Woher der Unterschied kommt (#1373), ausführlich auf der Seite Abrechnung
  if (cmp?.cause === 'calculation') parts.push('Das liegt nur an der Rechnung von Mietfuchs, nicht an geänderten Angaben.')
  if (sum.invoiceNumbers.length > 0) {
    parts.push(sum.invoiceNumbers.length === 1
      ? `Schließen Sie neu ab, ist die Rechnung Nr. ${sum.invoiceNumbers[0] ?? ''} zu berichtigen.`
      : `Schließen Sie neu ab, sind die Rechnungen Nr. ${andList(sum.invoiceNumbers)} zu berichtigen.`)
  }
  return parts.join(' ')
}

// Der Stand in Worten: abgeschlossen am …, versendet am ….
// `doc`: „Abrechnung“ oder bei einer getrennten Heizkostenabrechnung „Heizkostenabrechnung“.
// `statements`: für den Versand je Mieter (#699); ohne sie zählt das gemeinsame Datum.
export function standTitle(label: string, closed: NonNullable<Settlement['closed']>, doc = 'Abrechnung', statements: readonly DispatchTenant[] = []): string {
  const at = `abgeschlossen am ${fmtDate(dayOfStamp(closed.closedAt))}`
  return `${doc} ${label} ${at}, ${dispatchText(dispatchOverview(closed, statements))}`
}

// Was auf der Seite gilt: welchen Stand sie zeigt, und was eine Änderung dort bewirkt.
const PAGE_TEXT: Record<ClosedStandPage, string> = {
  kosten: 'Diese Seite zeigt die Kosten, wie sie heute erfasst sind. Änderungen ändern die abgeschlossene Abrechnung nicht; Bearbeiten bleibt möglich.',
  vergleich: 'Die Kacheln und das Ergebnis je Mieter zeigen den abgeschlossenen Stand, die Tabellen darunter die Kosten, wie sie heute erfasst sind.',
  steuer: 'Die Steuer rechnet mit den Zahlungen und Kosten, wie sie heute erfasst sind; den Anteil einer selbst genutzten Wohnung nimmt sie aus dem abgeschlossenen Stand.',
  zaehler: 'Diese Seite zeigt die Zählerstände, wie sie heute erfasst sind. Geänderte Stände ändern die abgeschlossene Abrechnung nicht.',
  mietkonto: 'Das Mietkonto führt Nachzahlung und Guthaben so, wie die Abrechnung abgeschlossen wurde. Zahlungen, die Sie hier erfassen, ändern die abgeschlossene Abrechnung nicht.',
  beleg: 'Was Sie aus diesem Beleg in diesen Zeitraum buchen, ändert die abgeschlossene Abrechnung nicht; die Seite Abrechnung zeigt es als Abweichung.',
  cockpit: 'Kacheln und Ergebnis je Mieter zeigen den abgeschlossenen Stand, die Zeile „Kosten erfasst“ die Kosten, wie sie heute erfasst sind.',
  heizkosten: 'Diese Seite zeigt Heizkosten, Lieferungen und Ablesungen, wie sie heute erfasst sind. Änderungen ändern die abgeschlossene Heizkostenabrechnung nicht.',
}

export type ClosedStandView = { title: string; text: string; deviation: string; differs: boolean; jump: string }

// `null` bei einer offenen Abrechnung: Dann gibt es nur einen Stand.
export function closedStandView(page: ClosedStandPage, label: string, s: (Pick<Settlement, 'closed' | 'deviation'> & { statements?: readonly DispatchTenant[] }) | null | undefined): ClosedStandView | null {
  if (!s?.closed) return null
  const sum = deviationSum(s.deviation)
  const differs = (s.deviation !== undefined && !s.deviation.comparable) || (sum !== null && (sum.lines.length > 0 || sum.oneSided.length > 0 || sum.vat.length > 0))
  return {
    title: standTitle(label, s.closed, page === 'heizkosten' ? 'Heizkostenabrechnung' : 'Abrechnung', s.statements),
    text: PAGE_TEXT[page],
    deviation: deviationSentence(s.deviation),
    differs,
    jump: dispatchOverview(s.closed, s.statements ?? []).last !== null ? 'Zur Abrechnung: was die Mieter bekommen haben' : 'Zur abgeschlossenen Abrechnung',
  }
}

// Die Rückfrage vor „Wieder öffnen“. Versendet: Was die Mieter bekommen haben, bleibt unter „Frühere Abschlüsse“; eine neu
// abgeschlossene Fassung ist eine berichtigte Abrechnung gegenüber den Mietern. Zur Frist dieselben Sätze wie `deadlineView`
// (settlementHistory.ts) und `deviationView` (deviation.ts): § 556 Abs. 3 Satz 3 BGB schließt nach Fristablauf nur die
// Nachforderung aus. `doc` wie „Abrechnung 2025“ oder „Heizkostenabrechnung 2024/2025“, `today` als JJJJ-MM-TT.
export function reopenQuestion(doc: string, closed: NonNullable<Settlement['closed']>, deadline: string, today: string, cmp: SettlementComparison | undefined, statements: readonly DispatchTenant[] = []): { title: string; message: string; sent: boolean } {
  const kept = 'Der bisherige Stand bleibt unter „Frühere Abschlüsse“ erhalten und lässt sich dort nachlesen.'
  const diff = deviationSentence(cmp)
  const sent = dispatchOverview(closed, statements)
  if (sent.last === null) {
    return {
      title: `${doc} wieder öffnen?`,
      message: `Danach gilt wieder die laufende Berechnung. ${kept}${diff ? ` ${diff}` : ''} Haben Sie die Abrechnung schon verschickt, ohne das Datum einzutragen, ist eine neue Fassung eine berichtigte Abrechnung gegenüber den Mietern.`,
      sent: false,
    }
  }
  // #699: an verschiedenen Tagen oder noch nicht an alle: wer sie wann bekommen hat
  const received = sent.complete && sent.groups.length === 1
    ? `Die Mieter haben diese Abrechnung am ${fmtDate(sent.last)} bekommen.`
    : `Versendet ist diese Abrechnung an ${groupsText(sent)}${sent.missing.length > 0 ? `, noch nicht an ${namesOf(sent.missing)}` : ''}.`
  const again = sent.missing.length > 0 ? ` „Noch nicht versendet“ gilt nur für diese Fassung: Nach dem neuen Abschluss tragen Sie es bei ${namesOf(sent.missing)} wieder ein.` : ''
  const end = fmtDate(deadline)
  const frist = today <= deadline
    ? `Soll eine berichtigte Fassung mehr nachfordern, muss sie dem Mieter bis zum ${end} zugehen (Frist nach § 556 Abs. 3 BGB); eine Berichtigung zugunsten der Mieter ist auch danach möglich.`
    : `Die Frist nach § 556 Abs. 3 BGB ist am ${end} abgelaufen; eine berichtigte Fassung kann in der Regel keine höhere Nachzahlung mehr fordern (Ausnahme nach § 556 Abs. 3 Satz 3 BGB: Sie haben die Verspätung nicht zu vertreten). Eine Berichtigung zugunsten der Mieter bleibt möglich.`
  return {
    title: `Versendete ${doc} wieder öffnen?`,
    message: `${received} ${kept} Nach dem Wiederöffnen gilt die heutige Berechnung; schließen Sie neu ab und versenden Sie, ist das eine berichtigte Abrechnung, die Sie den Mietern schicken und erklären.${again}${diff ? ` ${diff}` : ''} ${frist}`,
    sent: true,
  }
}
