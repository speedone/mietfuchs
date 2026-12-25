// Ergebnis der abgeschlossenen Abrechnungen als offener Posten (#763): Texte und Auswahl für Mietkonto und Cockpit, ohne
// DOM (settlementClaimsView.test.ts). Was offen ist, rechnet nur der Server (server/src/settlementClaims.ts); hier wird
// nichts neu hergeleitet, nur gewählt und beschrieben.
import { fmtDate, fmtEuro } from './api'
import type { PaymentForm } from './paymentForm'
import type { PeriodKey, SettlementClaim, SettlementClaims, UnassignedSettlementPayment } from './types'

// Ab wann der Posten zählt: ab dem Versand, ohne Versanddatum ab dem Abschluss (wie der Vorschlag im Kontoauszug).
export const issuedOn = (c: Pick<SettlementClaim, 'sentAt' | 'closedOn'>): string => c.sentAt ?? c.closedOn

// Welche Posten das Mietkonto eines Kalenderjahrs zeigt: die Abrechnungen, deren Zeitraum in diesem Jahr endet (das Jahr,
// das die Seitenleiste nach dem Abschluss meist noch zeigt), die in diesem Jahr versandten (bzw. abgeschlossenen), die in
// diesem Jahr bezahlt wurden, und, bis zum laufenden Jahr, jeden früheren, der heute noch offen ist. So steht ein
// ausgezogener Mieter im Folgejahr da, in dem seine Nachzahlung fällig wird; wer nichts offen hat, sieht nichts Neues.
export function claimsForYear(claims: readonly SettlementClaim[], year: number, currentYear: number): SettlementClaim[] {
  const y = String(year)
  return claims.filter((c) => {
    const issued = issuedOn(c).slice(0, 4)
    if (issued === y || c.periodTo.startsWith(`${y}-`)) return true
    if (c.payments.some((p) => p.date.startsWith(`${y}-`))) return true
    return c.openCents !== 0 && issued < y && year <= currentYear
  })
}

export const unassignedForYear = (list: readonly UnassignedSettlementPayment[], year: number): UnassignedSettlementPayment[] =>
  list.filter((u) => u.date.startsWith(`${year}-`))

export type ClaimView = {
  kind: 'backPayment' | 'credit'
  // „Nachzahlung 300,00 €“ bzw. „Guthaben 120,00 €“
  result: string
  // „gezahlt 100,00 € (10.03.2026)“, „erstattet …“; leer ohne Zahlung
  paid: string | null
  // #790: gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet (stehen dem Mieter zu); fehlt ohne sie
  later?: string
  // #790, vierte Durchsicht S3: was sich mit dem Rückstand im Mietkonto ausgleicht (`rentArrearsOffsetCents`); fehlt ohne
  offset?: string
  // #988: in Raten vereinbart, mit dem überfälligen Betrag; fehlt ohne Vereinbarung
  installment?: string
  // Abzeichen: offen (rot) oder beglichen (grün)
  badge: { text: string; tone: 'red' | 'green' | 'neutral' }
  // „versandt am …“ bzw. „abgeschlossen am …, ohne Versanddatum“, dazu „ausgezogen am …“
  meta: string
}

// Gezahlt (Mieter an Vermieter) und erstattet (Vermieter an Mieter) je für sich, aus den angerechneten Teilen: Seit #790
// (dritte Durchsicht M1) kann ein Posten beides haben, und der Rest wechselt das Vorzeichen.
const paidLine = (c: SettlementClaim): string | null => {
  const part = (sign: number, word: string): string | null => {
    const list = c.payments.filter((p) => Math.sign(p.cents) === sign)
    const cents = Math.abs(list.reduce((a, p) => a + p.cents, 0))
    // #316, S1-6b (Plan E16): je Zahlung „davon … Umsatzsteuer“ mit ihrem Datum, nur bei einem Posten mit Steuer.
    const when = (p: SettlementClaim['payments'][number]): string => p.vatCents === undefined || p.vatCents === 0 ? fmtDate(p.date) : `${fmtDate(p.date)}, ${vatSplit(p.cents, p.vatCents, 'davon')}`
    return cents === 0 ? null : `${word} ${fmtEuro(cents)} (${list.map(when).join(list.some((p) => (p.vatCents ?? 0) !== 0) ? '; ' : ', ')})`
  }
  const parts = [part(1, 'gezahlt'), part(-1, 'erstattet oder verrechnet')].filter((x): x is string => x !== null)
  return parts.length === 0 ? null : parts.join(', ')
}

// #790, vierte Durchsicht S3: Eine Miete ohne Monat tilgt zuerst die älteste offene Forderung, auch eine nachgezahlte
// Vorauszahlung, die die Abrechnung nicht anrechnet; dann steht derselbe Betrag im Mietkonto als Rückstand.
export const offsetText = (offset: number, payout: number): string => payout === 0
  ? 'Der Betrag gleicht sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.'
  : `${fmtEuro(offset)} davon gleichen sich mit dem Rückstand im Mietkonto aus; auszuzahlen bleiben ${fmtEuro(payout)}, solange der Rückstand besteht.`

// #316, S1-6b: die Steuer im Ergebnis eines Postens mit Umsatzsteuer; ohne sie leer.
// Durchsicht S4 und Nachprüfung: „darin“/„davon“ nur, wenn die Steuer in Richtung des Betrags liegt und nicht größer ist;
// sonst (G1: Guthaben 7,50 aus netto −2,00 und Steuer 9,50) beide Teile mit eigenem Wort, wie auf der Rechnung. Positiv ist
// hier, was der Mieter zahlt. Am Posten (Ergebnis), je Zahlung und in der Erinnerung dieselbe Regel.
export function vatSplit(totalCents: number, vatCents: number, word: 'darin' | 'davon'): string {
  if (vatCents === 0) return ''
  if (Math.sign(vatCents) === Math.sign(totalCents) && Math.abs(vatCents) <= Math.abs(totalCents)) return `${word} ${fmtEuro(Math.abs(vatCents))} Umsatzsteuer`
  const net = totalCents - vatCents
  return `${net > 0 ? 'Nachzahlung' : 'Guthaben'} netto ${fmtEuro(Math.abs(net))}, ${vatCents > 0 ? 'Nachzahlung' : 'Erstattung'} Umsatzsteuer ${fmtEuro(Math.abs(vatCents))}`
}
const vatPart = (c: Pick<SettlementClaim, 'dueCents' | 'dueVatCents'>): string => {
  const text = vatSplit(c.dueCents, c.dueVatCents ?? 0, 'darin')
  return text === '' ? '' : text.startsWith('darin') ? `, ${text}` : ` (${text})`
}

// #988: Der Rest einer Nachzahlung in Raten ist bis zu den Terminen gestundet; erinnert wird nur an Überfälliges.
export const installmentText = (overdueCents: number): string => overdueCents > 0
  ? `In Raten vereinbart, überfällig: ${fmtEuro(overdueCents)}.`
  : 'In Raten vereinbart, nichts überfällig. Ein Schreiben dazu gibt es erst, wenn eine Rate nicht gezahlt ist.'

export function claimView(c: SettlementClaim): ClaimView {
  // #790: Was die Abrechnung an gezahlten Vorauszahlungen nicht anrechnet, gehört zum Posten, nicht zu den Zahlungen.
  const later = c.laterPrepaymentCents ?? 0
  const credit = c.dueCents - later < 0
  const open = Math.abs(c.openCents)
  const offset = c.rentArrearsOffsetCents ?? 0
  // Zu erstatten ist nur, was sich nicht mit dem Rückstand im Mietkonto ausgleicht (S3).
  const payout = c.openCents < 0 ? open - offset : 0
  const paid = paidLine(c)
  // Das Abzeichen folgt dem Rest, nicht dem Ergebnis: Hat der Mieter die ganze Nachzahlung gezahlt und die Vorauszahlung
  // dazu, schuldet der Vermieter den Rest.
  const badge: ClaimView['badge'] = open === 0
    ? { text: credit ? 'erstattet' : 'beglichen', tone: 'green' }
    : c.openCents < 0
      ? payout === 0 ? { text: 'gleicht Rückstand aus', tone: 'neutral' } : { text: `${fmtEuro(payout)} zu erstatten`, tone: 'neutral' }
      // Zugeordnet zählt eine Auszahlung ganz (settlementClaims.ts, Regel 2): Ist das Guthaben nach dem Wiederöffnen
      // kleiner oder weg, ist das zu viel Ausgezahlte zurückzufordern; „offen“ läse sich wie eine Nachzahlung.
      : { text: `${fmtEuro(open)} ${c.dueCents - later <= 0 && c.payments.some((p) => p.cents < 0) ? 'zurückzufordern' : 'offen'}`, tone: 'red' }
  const sent = c.sentAt ? `versandt am ${fmtDate(c.sentAt)}` : `abgeschlossen am ${fmtDate(c.closedOn)}, ohne Versanddatum`
  const ended = c.tenancyEnd !== null && c.tenancyEnd < issuedOn(c) ? `, ausgezogen am ${fmtDate(c.tenancyEnd)}` : ''
  return {
    kind: credit ? 'credit' : 'backPayment',
    // Ergebnis 0 mit nachgezahlten Vorauszahlungen: Der Posten besteht nur aus ihnen; „Nachzahlung 0,00 €“ läse sich falsch.
    // Ebenso Ergebnis 0 nach dem Wiederöffnen, solange eine zugeordnete Zahlung auf den Posten zeigt (Durchsicht B4).
    result: c.dueCents === 0 ? 'Ergebnis ausgeglichen' : `${c.dueCents < 0 ? 'Guthaben' : 'Nachzahlung'} ${fmtEuro(Math.abs(c.dueCents))}${vatPart(c)}`,
    paid,
    ...(later > 0 ? { later: `Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: ${fmtEuro(later)}; sie stehen dem Mieter zu` } : {}),
    ...(offset > 0 ? { offset: offsetText(offset, payout) } : {}),
    ...(c.installmentPlanId !== undefined && c.openCents > 0 ? { installment: installmentText(c.installmentOverdueCents ?? 0) } : {}),
    badge,
    meta: `${c.label}, ${sent}${ended}`,
  }
}

// Das Formular „Zahlung anlegen“, vorbelegt mit dem offenen Rest: Art „Abrechnung“, ein Guthaben mit Minus (wie der Satz
// unter dem Betrag es verlangt), Notiz mit der Abrechnung. Ohne offenen Rest kein Formular. `date`: heute; ein Tag bis zum
// Ende des Zeitraums zählte nicht für diese Abrechnung (settlementClaims.ts), deshalb dann der Tag danach.
const dayAfter = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

export function claimPaymentForm(c: SettlementClaim, date: string): PaymentForm | null {
  // Was sich mit dem Rückstand im Mietkonto ausgleicht, wird nicht ausgezahlt (#790, vierte Durchsicht S3).
  const open = payoutCents(c)
  if (open === 0) return null
  // #988: In Raten vereinbart, setzt die Zahlung die fällige Rate ein (höchstens den offenen Rest); ohne Vorschlag den Rest.
  const rate = c.installmentPlanId !== undefined && open > 0 ? (c.installmentSuggestedCents ?? 0) : 0
  const cents = rate > 0 ? Math.min(rate, open) : open
  return {
    tenancyId: c.tenancyId,
    date: date > c.periodTo ? date : dayAfter(c.periodTo),
    amount: (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    note: c.label,
    kind: 'settlement',
    designatedMonth: '',
    // § 366 Abs. 1 BGB: Wer in der Zeile dieser Abrechnung erfasst, meint diese (#763, Durchsicht M1). Ohne eigenes Ergebnis
    // (nur nachgezahlte Vorauszahlungen, #790) nimmt der Server keine Bestimmung an; dann tilgt die Zahlung ohne sie. Zeigt
    // schon eine Zahlung auf den Posten (Ergebnis 0 nach dem Wiederöffnen), nimmt er sie an (zweite Durchsicht, 1).
    designatedSettlement: c.dueCents !== 0 || c.designatedPayment ? c.designation : '',
  }
}

// Ein Rest ohne Abrechnung (#763). Zugeordnete Zahlungen zählen immer ganz bei ihrer Abrechnung (settlementClaims.ts,
// Regel 2); hier stehen nur Zahlungen ohne Zuordnung. Betrag ohne Vorzeichen, eine Auszahlung heißt so (Durchsicht B5/B6).
export const unassignedText = (u: UnassignedSettlementPayment): string =>
  `${u.tenantName}: ${u.cents < 0 ? 'An den Mieter ausgezahlte' : 'Gezahlte'} ${fmtEuro(Math.abs(u.cents))} vom ${fmtDate(u.date)} gehören zu keiner abgeschlossenen Abrechnung. ` +
  'Das ist so, wenn die Abrechnung wieder geöffnet ist, mehr geflossen ist, als offen war, oder die Abrechnung vor Mietfuchs lag. ' +
  'Gehört der Betrag zu einer Abrechnung, wählen Sie sie bei der Zahlung unter „Für Abrechnung“, sobald sie abgeschlossen ist; dann zählt er dort ganz, ' +
  'auch wenn sich das Ergebnis seitdem geändert hat. Ohne diese Angabe zählt eine Zahlung des Mieters nur gegen eine Nachzahlung und eine Auszahlung nur gegen ein Guthaben.'

// Cockpit: der Stand je Mieter einer abgeschlossenen Abrechnung des Objekts (nicht der Heizkostenabrechnung nach Weg d,
// die eine eigene Seite hat). `null`, wenn es keinen Posten gibt (Ergebnis 0 oder noch nicht geladen).
export function cockpitClaimText(claims: SettlementClaims | null, period: PeriodKey, tenancyId: string): string | null {
  const c = claims?.claims.find((x) => x.tenancyId === tenancyId && x.source.kind === 'property' && x.source.supplement === undefined && x.source.period === period)
  if (!c) return null
  const v = claimView(c)
  return v.badge.text
}

// K5 der Durchsicht (#763): Hat ein Mieter zugleich ein Guthaben und eine Nachzahlung offen (etwa Betriebskosten und
// getrennte Heizkosten) und zahlt er nur die Differenz, sind es zwei Zahlungen der Art „Abrechnung“, je für ihre
// Abrechnung. Je Mieter ein Satz mit den Beträgen aus den Posten; ohne beides keiner.
// #790, fünfte Durchsicht S2: Beim Guthaben zählt nur, was auszuzahlen bleibt (`payoutCents`), wie in Abzeichen und
// „Zahlung anlegen“; was sich mit dem Rückstand im Mietkonto ausgleicht, steht nicht noch einmal zur Verrechnung.
export const payoutCents = (c: SettlementClaim): number => (c.openCents < 0 ? c.openCents + (c.rentArrearsOffsetCents ?? 0) : c.openCents)
export function offsetHints(claims: readonly SettlementClaim[]): string[] {
  const byTenancy = new Map<string, { claim: SettlementClaim; cents: number }[]>()
  for (const c of claims) {
    const cents = payoutCents(c)
    if (cents !== 0) byTenancy.set(c.tenancyId, [...(byTenancy.get(c.tenancyId) ?? []), { claim: c, cents }])
  }
  return [...byTenancy.values()].flatMap((list) => {
    const back = list.find((x) => x.cents > 0)
    const credit = list.find((x) => x.cents < 0)
    if (!back || !credit) return []
    const name = back.claim.tenantName
    const diff = back.cents + credit.cents
    const pays = diff === 0 ? 'Beides hebt sich auf; soll es verrechnet werden' : diff > 0 ? `Zahlt ${name} nur die Differenz von ${fmtEuro(diff)}` : `Erstatten Sie nur die Differenz von ${fmtEuro(-diff)}`
    // Der Rest folgt nicht immer dem Ergebnis (zugeordnete Zahlung, Durchsicht B1): wie er heißt, sagt die Richtung beider.
    const backWord = back.claim.dueCents > 0 ? 'eine Nachzahlung' : 'ein zurückzufordernder Betrag'
    const creditWord = credit.claim.dueCents < 0 || (credit.claim.laterPrepaymentCents ?? 0) > 0 ? 'ein Guthaben' : 'ein zu erstattender Betrag'
    return [`Bei ${name} sind ${backWord} von ${fmtEuro(back.cents)} (${back.claim.label}) und ${creditWord} von ${fmtEuro(-credit.cents)} (${credit.claim.label}) offen. ` +
      `${pays}, erfassen Sie zwei Zahlungen der Art „Abrechnung“: ${fmtEuro(back.cents)} für die ${back.claim.label} und ${fmtEuro(credit.cents)} für die ${credit.claim.label}.`]
  })
}

// Im Mietkonto am Rückstand: Ein Teil davon ist die nachgezahlte Vorauszahlung, die die Abrechnung dem Mieter
// zurückgibt. Ihn zu mahnen, verlangte dasselbe Geld zweimal. `null`, wenn nichts davon den Mieter betrifft, und in der
// Ansicht eines anderen Jahres als des laufenden (sechste Durchsicht K3): Der Ausgleich gilt dem Rückstand von heute.
// Der Ausgleich ist Anzeige (achte Durchsicht); das Verrechnen als Buchung folgt mit der Aufrechnung.
export function arrearsOffsetNote(claims: readonly SettlementClaim[], tenancyId: string, year: number, currentYear: number): string | null {
  if (year !== currentYear) return null
  const own = claims.filter((c) => c.tenancyId === tenancyId && (c.rentArrearsOffsetCents ?? 0) > 0)
  if (own.length === 0) return null
  const cents = own.reduce((a, c) => a + (c.rentArrearsOffsetCents ?? 0), 0)
  const labels = own.map((c) => `der ${c.label}`).join(' und ')
  return `${fmtEuro(cents)} des Rückstands gleichen sich mit nachgezahlten Vorauszahlungen aus ${labels} aus. Mahnen Sie diesen Teil nicht an und zahlen Sie ihn nicht aus.`
}
