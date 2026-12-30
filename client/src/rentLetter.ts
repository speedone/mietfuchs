// Auszug des Mietkontos und Zahlungserinnerung zur Miete als Brief (#696), ohne DOM (rentLetter.test.ts). Gezeichnet in
// components/RentLetter.tsx, mit dem Briefkopf des Anschreibens wie die Aufstellung der Kaution (depositLetter.ts) und
// die Zahlungserinnerung zur Nachzahlung (settlementReminder.ts, #763), deren Wortlaut dieser Brief folgt.
//
// **Keine Rechnung.** Jede Zahl kommt vom Server: Monate, Zahlungen, Rückstand und Zeile aus `RentStatementView`
// (`rentStatement` in calc.ts, dieselbe Tilgung und derselbe Rückstand wie das Mietkonto), Nachzahlungen und Guthaben aus
// `SettlementClaim` (settlementClaims.ts, beschrieben über `claimView`). Hier wird nur formatiert. Auch die Summe der
// Erinnerung ist die des Servers (`reminder.totalCents`), nie die Summe der Zeilen; gefordert wird nach einem Ausgleich mit
// nachgezahlten Vorauszahlungen (#790) der Rest des Servers (`reminder.arrearsOffset.remainingCents`).
//
// **Stand.** Im laufenden Jahr zeigt der Auszug den Stand vom Tag des Drucks; ein vergangenes Jahr steht wie die Ansicht
// des Mietkontos zum 31.12. (Stand und Rückstand aus `closingLines`), ein später bezahlter Monat nennt den Tag der Deckung
// (`paidLaterOn`). So steht im Brief nichts, was die Seite anders zeigt, und es gibt keine zweite Regel für den Status.
//
// **Nichts gespeichert.** Betreff, Anrede, Einleitung, Schluss, Gruß und Verwendungszweck der Erinnerung lassen sich eigens
// formulieren (#1225, demandLetter.ts), der Rest ist fester Text. Die Erinnerung nennt, was offen ist, und bittet
// um Zahlung bis zu einem Tag, den der Vermieter wählt. Sie nennt keine Norm, keine Frist des Gesetzes und keine Folge
// (kein Verzug, keine Zinsen, keine Kündigung, keine Mahnstufe, keine Gebühr): Ob und wann Verzug eintritt (§ 286 BGB), ist
// nicht geprüft und steht deshalb nicht im Brief. „ich“ oder „wir“ vermeidet der Text, denn ob mehrere vermieten, weiß hier
// niemand. Der freie Zusatz kommt aus dem Druckfenster und wird nicht gespeichert.
import type { EffectiveLandlord } from '../../shared/landlord.ts'
import { entranceOf, premisesOf, recipientLines, returnLine, unitAddress, type EntranceUnit } from '../../shared/landlord.ts'
import { formatIban, normalizeIban } from '../../shared/iban.ts'
import type { DemandLetterTexts } from '../../shared/demandLetterTexts.ts'
import { EPC_PURPOSE_MAX, epcBlocked, epcPayload, epcText } from '../../shared/epcQr.ts'
import { salutationOf } from '../../shared/letter.ts'
import { fmtDate, fmtEuro } from './api'
import { carryText, closingLines, ownSollCents, paidLaterText, transferredText, unclaimedText } from './ledgerView'
import { afterIntro, demandParts, demandPurpose, type DemandValues } from './demandLetter'
import { infoRows, type LabeledRow } from './letterView'
import { MONTH_NAMES, monthLabel } from './monthText'
import type { PaymentQrData } from './paymentQr'
import { claimView } from './settlementClaimsView'
import type { Property, RentStatementPayment, RentStatementView, SettlementClaim, Tenancy } from './types'

export type Head = { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
export type Frame = { head: Head; salutation: string; greeting: string; signature: string }
export type LetterInput = Input
type Input = {
  tenancy: Pick<Tenancy, 'tenantName' | 'correspondenceAddress' | 'letterSalutation'>
  property: Pick<Property, 'name' | 'address'> | null
  // #964: die Anschrift der Wohnung; Briefanschrift (ohne abweichende am Mietverhältnis) und Betreff nennen sie
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt (`entranceOf`)
  units?: readonly EntranceUnit[]
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact' | 'iban'>
  view: RentStatementView
  today: string
}

export type RentStatementLetter = Frame & {
  subject: string
  intro: string
  rows: { month: string; soll: string; payments: string[]; open: string }[]
  // Erklärt das „*“ der Spalte „Offen“, nur wenn ein Monat es trägt.
  notDueNote: string | null
  deferredNote: string | null
  // Erklärt das „**“ der Spalte „Offen“ (Monat mit nicht mehr einzeln einforderbarer Vorauszahlung), nur wenn ein Monat es trägt.
  notDemandableNote: string | null
  // Verkauftes oder übertragenes Objekt (#1161): welche Monate fehlen und welches Geld keinem Monat zugeordnet ist. Wem die
  // Miete zu zahlen ist, sagt der Brief nicht.
  transferNotes: string[]
  summary: { label: string; value: string }[]
  // Nachzahlungen und Guthaben aus Abrechnungen dieses Mieters, gesondert vom Soll der Monate.
  // `notes` (Integrationsdurchsicht 0.21 K1): nachgezahlte Vorauszahlungen und ihr Ausgleich mit dem Rückstand (#790).
  claims: { key: string; label: string; result: string; paid: string | null; notes: string[]; state: string }[]
}
export type RentReminderLetter = Frame & {
  subject: string
  intro: string
  rows: { month: string; due: string; open: string }[]
  total: string
  // Integrationsdurchsicht 0.21 S1: der Teil der Summe, der sich mit nachgezahlten Vorauszahlungen aus Abrechnungen
  // ausgleicht (#790), als Zeile unter der Summe, mit dem Rest und einem Satz dazu; `null` ohne Ausgleich.
  offset: { label: string; value: string; remaining: string; note: string } | null
  payment: string
  qr: PaymentQrData | null
  extra: string[]
  // #1225: eigener Absatz vor dem Satz mit dem Stand; `null` ohne
  lead: string | null
  closing: string | null
  // #1225: warum der eigene Verwendungszweck nicht geht; gedruckt wird dann nicht
  purposeProblem: string | null
  // #1225: was für die Platzhalter eingesetzt wird, für die Vorschau an den Feldern
  values: DemandValues
}

export function frameOf(i: Pick<Input, 'tenancy' | 'property' | 'unit' | 'units' | 'landlord' | 'today'>): Frame {
  const name = i.landlord.landlordName.trim()
  const back = returnLine(i.landlord, i.property)
  return {
    head: {
      sender: name,
      senderAddress: i.landlord.landlordAddress,
      returnLine: back,
      recipient: recipientLines(i.tenancy.tenantName, i.tenancy, premisesOf(entranceOf(i.unit, i.units ?? []), i.property)),
      info: infoRows({ name, returnLine: back, address: i.landlord.landlordAddress, contact: i.landlord.landlordContact }, fmtDate(i.today)),
    },
    salutation: salutationOf(i.tenancy.tenantName, i.tenancy.letterSalutation),
    greeting: 'Mit freundlichen Grüßen',
    signature: name,
  }
}
export const whereOf = (unitName: string, property: Input['property'], unit?: Input['unit'], units: Input['units'] = []): string =>
  [unitName.trim(), unitAddress(entranceOf(unit, units), property) || (property?.name ?? '').trim()].filter((x) => x !== '' && x !== '-').join(', ')

// Der Stand eines Saldos in Worten (positiv vorausbezahlt, negativ Rückstand), wie im Übertrag des Mietkontos.
const balanceText = (cents: number): string => (cents === 0 ? 'ausgeglichen' : cents < 0 ? `Rückstand ${fmtEuro(-cents)}` : `vorausbezahlt ${fmtEuro(cents)}`)

// Eine Zahlung je Zeile mit Tag; eine Verrechnung aus der Kaution (#228) oder mit der Vergütung für Hauswarttätigkeiten
// (#830) sagt es, ebenso eine Buchung aus der Aufrechnung im Anschreiben (#1013), ein nach einer Rückgabe umgebuchter Teil (#1532) und ein Teil nach dem 31.12.
const paymentText = (p: RentStatementPayment, after = false): string =>
  `${fmtDate(p.date)}: ${fmtEuro(p.cents)}${p.fromDeposit ? ' (aus der Kaution)' : ''}${p.caretakerOffset ? ' (verrechnet mit der Vergütung für Hauswarttätigkeiten)' : ''}${p.fromOffset ? ` (aufgerechnet mit dem Guthaben aus der Abrechnung ${p.fromOffset})` : ''}${p.rebooked ? ' (nach Rückgabe neu verrechnet)' : ''}${after ? ' (nach dem 31.12.)' : ''}`

// Ein Jahr vor dem Jahr des Stichtags ist abgeschlossen: Die Ansicht des Mietkontos zeigt es zum 31.12.
export const isPastYear = (year: number, asOf: string): boolean => year < Number(asOf.slice(0, 4))

export function rentStatementLetter(i: Input & { claims: readonly SettlementClaim[] }): RentStatementLetter {
  const s = i.view.statement
  const where = whereOf(s.unitName, i.property, i.unit, i.units)
  const asOf = s.asOf ?? i.today
  const past = isPastYear(s.year, asOf)
  const monthsOfRow = s.row?.months ?? []
  const rowMonthOf = (month: string) => monthsOfRow.find((r) => r.month === Number(month.slice(5, 7)))
  // Nicht mehr einzeln einforderbare Vorauszahlung des Monats laut Zeile des Mietkontos (Abrechnungsreife, E5).
  const notDemandable = (month: string): boolean => (rowMonthOf(month)?.notDemandableCents ?? 0) > 0
  const shown = s.months.filter((mo) => mo.sollCents !== 0)
  const rows = shown.map((mo) => {
    const later = past ? paidLaterText(rowMonthOf(mo.month) ?? {}) : null
    // #988: Ein gestundeter Teil ist weder Rückstand noch bloß „noch nicht fällig“; er heißt beim Namen.
    const deferred = Math.min(mo.deferredCents ?? 0, mo.openCents)
    const mark = deferred > 0
      ? (deferred >= mo.openCents ? ' (gestundet)' : ` (davon gestundet ${fmtEuro(deferred)})`)
      : mo.status === 'notDue' && mo.openCents > 0 ? ' *' : mo.openCents > 0 && notDemandable(mo.month) ? ' **' : ''
    return {
      month: MONTH_NAMES[Number(mo.month.slice(5, 7)) - 1] ?? mo.month,
      soll: fmtEuro(mo.sollCents),
      // Teile nach dem 31.12. nur bei einem vergangenen Jahr; im laufenden Jahr liefert der Server keine.
      payments: [...mo.payments.map((p) => paymentText(p)), ...(past ? mo.laterPayments.map((p) => paymentText(p, true)) : []), ...(later ? [later] : [])],
      open: mo.status === 'notRecorded' ? 'nicht erfasst' : `${fmtEuro(mo.openCents)}${mark}`,
    }
  })
  const summary: RentStatementLetter['summary'] = []
  const r = s.row
  if (r) {
    if (carryText(r, s.year)) summary.push({ label: `Übertrag aus ${s.year - 1}`, value: balanceText(r.openingBalanceCents) })
    // #1119: ohne die Monate, die ein anderes Programm führt; ihre Zahlungen stehen hier nicht.
    summary.push({ label: `Soll ${s.year}${r.rentElsewhere ? ', soweit hier erfasst' : ''}`, value: fmtEuro(ownSollCents(r)) })
    summary.push({ label: `Miete eingegangen ${s.year}`, value: fmtEuro(r.paidYearCents) })
    if (past) {
      // Wie das Zeilenende im Mietkonto: Stand 31.12., davon Rückstand, davon nicht mehr einzeln einforderbar.
      for (const line of closingLines(r, s.year)) {
        summary.push({ label: line.label, value: line.label.startsWith('Stand ') ? balanceText(line.cents) : fmtEuro(line.cents) })
      }
    } else {
      // Im laufenden Jahr nicht der Stand zum 31.12.: Er enthielte das Soll kommender Monate.
      summary.push({ label: `Rückstand aus fälligen Monaten, Stand ${fmtDate(asOf)}`, value: fmtEuro(r.arrearsCents) })
      if (r.notDemandableCents > 0) summary.push({ label: 'Vorauszahlungen, nicht mehr einzeln einforderbar (über die Abrechnung)', value: fmtEuro(r.notDemandableCents) })
    }
  }
  const intro = past
    ? `nachstehend finden Sie den Auszug Ihres Mietkontos für das Jahr ${s.year} mit dem Stand zum 31.12.${s.year}: je Monat die vereinbarte Zahlung (Soll), die bis dahin darauf angerechneten Zahlungen und was zum Jahresende offen war. Zahlungen nach dem 31.12. auf Monate des Jahres nennt die Spalte „Zahlungen“ mit ihrem Tag und dem Zusatz „nach dem 31.12.“; am Stand zum Jahresende ändern sie nichts.`
    : `nachstehend finden Sie den Auszug Ihres Mietkontos für das Jahr ${s.year} mit dem Stand vom ${fmtDate(asOf)}: je Monat die vereinbarte Zahlung (Soll), die bis dahin darauf angerechneten Zahlungen und was offen ist.`
  return {
    ...frameOf(i),
    subject: `Mietkonto ${s.year}: Auszug${where ? `\n${where}` : ''}`,
    intro,
    rows,
    notDueNote: s.months.some((mo) => mo.sollCents !== 0 && mo.status === 'notDue' && mo.openCents > 0 && !(mo.deferredCents ?? 0)) ? `* zählt am ${fmtDate(asOf)} noch nicht als Rückstand` : null,
    deferredNote: shown.some((mo) => mo.openCents > 0 && (mo.deferredCents ?? 0) > 0)
      ? 'gestundet: laut Ratenvereinbarung erst mit den Raten fällig, zählt nicht als Rückstand'
      : null,
    notDemandableNote: shown.some((mo) => mo.openCents > 0 && !(mo.deferredCents ?? 0) && mo.status !== 'notDue' && mo.status !== 'notRecorded' && notDemandable(mo.month))
      ? '** darin Vorauszahlung, die nicht mehr einzeln einforderbar ist (über die Abrechnung); sie zählt nicht zum Rückstand'
      : null,
    transferNotes: r?.rentTransfer === undefined ? [] : [transferredText(r, s.year) ?? '', ...((r.rentTransfer.unclaimedCents ?? 0) > 0 ? [unclaimedText(r.rentTransfer.unclaimedCents ?? 0, s.year)] : [])],
    summary,
    claims: i.claims.filter((c) => c.tenancyId === s.tenancyId).map((c) => {
      const v = claimView(c)
      // Die Zahl des Servers in der Anrede des Briefs; der Satz zum Ausgleich ist der des Mietkontos (`claimView`).
      // Durchsicht K-a: „sie stehen Ihnen zu“ nur, solange ein Guthaben offen ist; der Ausgleich gilt dem Rückstand von
      // heute und fehlt deshalb im Auszug eines Vorjahres, der zum 31.12. steht.
      const later = c.laterPrepaymentCents ?? 0
      const notes = [
        ...(later > 0 ? [`Gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet: ${fmtEuro(later)}${c.openCents < 0 ? '; sie stehen Ihnen zu' : ''}`] : []),
        ...(v.offset && !past ? [v.offset] : []),
      ]
      return { key: c.key, label: c.label, result: v.result, paid: v.paid, notes, state: v.badge.text }
    }),
  }
}

export function rentReminderLetter(i: Input & { payBy: string; extra: string; qr: boolean; texts?: DemandLetterTexts }): RentReminderLetter {
  const r = i.view.reminder
  const s = i.view.statement
  const where = whereOf(s.unitName, i.property, i.unit, i.units)
  // Gefordert wird, was nach dem Ausgleich bleibt (Rest vom Server). Die Erinnerung **erklärt die Verrechnung** offen
  // (§ 388 BGB, Durchsicht S-c): Wer weniger fordert, weil ihm ein Guthaben gegenübersteht, rechnet auf. Das Mietkonto bucht
  // sie nicht; dort bleibt der Ausgleich Anzeige, solange der Rückstand besteht (`arrearsOffsetNote`). Ist das Guthaben
  // größer als der Ausgleich, nennt der Satz das ganze Guthaben und den Rest (S-a).
  const ao = r.arrearsOffset
  const payCents = ao ? ao.remainingCents : r.totalCents
  const total = fmtEuro(payCents)
  const sources = ao ? ao.labels.map((l) => `der ${l}`).join(' und ') : ''
  const name = i.landlord.landlordName.trim()
  const iban = normalizeIban(i.landlord.iban)
  // Derselbe Zweck im Satz und im QR-Code: Der Code nennt nie etwas anderes als der Text daneben.
  const zweck = s.unitName.trim() !== '' && s.unitName !== '-' ? `Miete, ${s.unitName.trim()}` : 'Miete'
  const frame = frameOf(i)
  const subject = `Zahlungserinnerung: Miete${where ? `\n${where}` : ''}`
  const values = demandValues(i, { subject, salutation: frame.salutation, unitName: s.unitName, claim: 'Miete', amount: total, payBy: i.payBy, purpose: zweck })
  const own = demandParts('rentReminder', i.texts, values)
  const { purpose, problem } = demandPurpose('rentReminder', i.texts, values, () => zweck, purposeFits(i.landlord, payCents))
  return {
    ...frame,
    subject: own.subject,
    salutation: own.salutation,
    greeting: own.greeting,
    lead: own.intro,
    // „für“ ohne „die Wohnung“: Eine Einheit kann auch Garage, Stellplatz oder Gewerbe sein, eine Art gibt es nicht.
    intro: afterIntro(own, `im Mietkonto${where ? ` für ${where}` : ''} sind mit Stand vom ${fmtDate(r.asOf)} die folgenden Beträge aus fälligen Monaten noch offen:`),
    rows: r.open.map((o) => ({ month: monthLabel(o.month), due: o.dueOn ? fmtDate(o.dueOn) : '', open: fmtEuro(o.openCents) })),
    total: fmtEuro(r.totalCents),
    offset: ao ? {
      label: `Verrechnet mit nachgezahlten Vorauszahlungen aus ${sources}`,
      value: fmtEuro(-ao.cents),
      remaining: total,
      note: ao.creditCents > ao.cents
        ? `Ihr Guthaben aus ${sources} beträgt ${fmtEuro(ao.creditCents)}. Davon werden ${fmtEuro(ao.cents)} (Vorauszahlungen, die Sie nachgezahlt haben) mit diesem Rückstand verrechnet; zu zahlen bleiben ${total}. Die übrigen ${fmtEuro(ao.creditCents - ao.cents)} stehen Ihnen außerdem zu.`
        : `Ihr Guthaben aus ${sources} von ${fmtEuro(ao.cents)} (Vorauszahlungen, die Sie nachgezahlt haben) wird mit diesem Rückstand verrechnet; zu zahlen bleiben ${total}.`,
    } : null,
    // Ohne IBAN keine Überweisung „auf das Konto“, nur die Bitte um Zahlung (wie settlementReminder.ts).
    payment: iban !== ''
      ? `Bitte überweisen Sie den offenen Betrag von ${total} bis zum ${fmtDate(i.payBy)} auf das Konto mit der IBAN ${formatIban(iban)}${name ? ` (${name})` : ''}. Geben Sie als Verwendungszweck bitte „${purpose}“ an.`
      : `Bitte zahlen Sie den offenen Betrag von ${total} bis zum ${fmtDate(i.payBy)}. Geben Sie dabei bitte „${purpose}“ an.`,
    qr: i.qr ? reminderQr(i.landlord, payCents, purpose) : null,
    extra: i.extra.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== ''),
    closing: own.closing,
    purposeProblem: problem,
    values: { ...values, Zweck: zweck },
  }
}

// Die Werte der Platzhalter eigener Texte (#1225), für die Erinnerungen und das Schreiben zur Forderung.
export function demandValues(i: Pick<Input, 'tenancy' | 'property' | 'unit' | 'units' | 'landlord' | 'today'>, v: { subject: string; salutation: string; unitName: string; claim: string; amount: string; payBy: string; purpose: string; number?: string }): DemandValues {
  const unit = v.unitName.trim()
  return {
    Betreff: v.subject, Anrede: v.salutation, Mieter: i.tenancy.tenantName.trim(), Wohnung: unit === '-' ? '' : unit,
    Objekt: unitAddress(entranceOf(i.unit, i.units ?? []), i.property) || (i.property?.name ?? '').trim(),
    Forderung: v.claim, Betrag: v.amount, ZahlenBis: fmtDate(v.payBy), Datum: fmtDate(i.today), Vermieter: i.landlord.landlordName.trim(), Zweck: v.purpose, Nummer: v.number ?? '',
  }
}
// Passt der Verwendungszweck in eine Überweisung (140 Zeichen) und ungekürzt in den QR-Code (mit vielen Umlauten weniger)?
export const purposeFits = (landlord: Pick<EffectiveLandlord, 'landlordName' | 'iban'>, cents: number) => (text: string): boolean =>
  [...text].length <= EPC_PURPOSE_MAX && (reminderQr(landlord, cents, text)?.purpose ?? text) === text

// Der Zahlungs-QR-Code (#624, shared/epcQr.ts): Empfänger und IBAN des Vermieters, der Betrag ist die Summe des Servers.
export function reminderQr(landlord: Pick<EffectiveLandlord, 'landlordName' | 'iban'>, amountCents: number, purpose: string): PaymentQrData | null {
  const payload = epcPayload({ name: landlord.landlordName, iban: landlord.iban, amountCents, purpose: epcText(purpose) })
  if (payload === null) return null
  // Neben dem Code steht, was im Code steht (gekürzt und bereinigt), wie in paymentQr.ts.
  const lines = payload.split('\n')
  return { payload, name: lines[5] ?? landlord.landlordName, iban: lines[6] ?? landlord.iban, amountCents, purpose: lines[10] ?? '' }
}
// Warum der Schalter nichts bewirken kann, für das Druckfenster.
export const reminderQrReason = (landlord: Pick<EffectiveLandlord, 'landlordName' | 'iban'>): string | null => epcBlocked(landlord)
