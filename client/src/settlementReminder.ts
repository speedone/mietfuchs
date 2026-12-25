// Zahlungserinnerung zu einer offenen Nachzahlung aus der Abrechnung (#763) oder zu einem zu viel ausgezahlten Guthaben
// (Durchsicht B1), ohne DOM (settlementReminder.test.ts).
// Briefkopf wie die Aufstellung der Kaution (depositLetter.ts): Absender über `effectiveLandlord`, Anschrift über
// `recipientLines`, Ort und Datum; gezeichnet in components/SettlementReminder.tsx.
//
// **Eine sachliche Erinnerung, keine Rechtsfolge.** Der Brief nennt nur, was in Mietfuchs steht: Ergebnis der
// abgeschlossenen Abrechnung, gebuchte Zahlungen der Art „Abrechnung“, offener Rest (alles aus der einen Stelle,
// server/src/settlementClaims.ts), dazu eine Bitte um Zahlung bis zu einem Tag, den der Vermieter wählt, und sein Konto.
// Er sagt nichts über Verzug (§ 286 BGB), Verzugszinsen (§ 288 BGB), Kosten, Mahngebühren oder Kündigung, nennt keine
// Norm und keine Frist des Gesetzes und behauptet keine Fälligkeit: Ob die Abrechnung formell ordnungsgemäß ist und wann
// sie zuging, weiß Mietfuchs nicht (Entscheidungen in docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md,
// Abschnitt „Offene Posten aus der Abrechnung“). „ich“ oder „wir“ vermeidet der Text wie die Aufstellung der Kaution.
import type { EffectiveLandlord } from '../../shared/landlord.ts'
import { entranceOf, premisesOf, recipientLines, returnLine, unitAddress, type EntranceUnit } from '../../shared/landlord.ts'
import { formatIban, normalizeIban } from '../../shared/iban.ts'
import type { DemandLetterTexts } from '../../shared/demandLetterTexts.ts'
import { salutationOf } from '../../shared/letter.ts'
import { andList } from '../../shared/wording.ts'
import { fmtDate, fmtEuro } from './api'
import { afterIntro, demandParts, demandPurpose, type DemandValues } from './demandLetter'
import { demandValues, purposeFits } from './rentLetter'
import { infoRows, type LabeledRow } from './letterView'
import { payoutCents, vatSplit } from './settlementClaimsView'
import type { Property, SettlementClaim, Tenancy } from './types'

export type ReminderView = {
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
  subject: string
  salutation: string
  // #1225: eigener Absatz vor der Aufstellung; `null` ohne
  lead: string | null
  paragraphs: string[]
  // Aufstellung: Ergebnis, jede Zahlung, offen
  rows: { label: string; cents: number }[]
  openCents: number
  // „Offen“ bzw. „Zurückzuzahlen“ für die letzte Zeile der Aufstellung
  openLabel: string
  // Ein Satz für das Seitenfenster: Ergebnis und offener Rest, ohne negativen Betrag
  summary: string
  // Name der Aufstellung für Bildschirmleser
  tableLabel: string
  greeting: string
  signature: string
  // #1225: warum der eigene Verwendungszweck nicht geht; gedruckt wird dann nicht
  purposeProblem: string | null
  // #1225: was für die Platzhalter eingesetzt wird, für die Vorschau an den Feldern
  values: DemandValues
}

// Nur was der Mieter schuldet, bekommt eine Erinnerung: eine offene Nachzahlung oder, nach dem Wiederöffnen mit kleinerem
// oder ohne Guthaben, das zu viel Ausgezahlte (Durchsicht B1). Ein Guthaben schuldet der Vermieter.
// #988: Ist die Nachzahlung in Raten vereinbart, ist der Rest bis zu den Terminen gestundet; erinnert wird nur an Raten,
// deren Termin vorbei ist (`installmentOverdueCents` vom Server). Ohne überfällige Rate keine Erinnerung.
export const remindable = (c: Pick<SettlementClaim, 'openCents' | 'installmentPlanId' | 'installmentOverdueCents'>): boolean =>
  c.openCents > 0 && (c.installmentPlanId === undefined || (c.installmentOverdueCents ?? 0) > 0)
// Der Betrag, um den die Erinnerung bittet: ohne Vereinbarung der offene Rest, mit ihr nur das Überfällige.
const remindCents = (c: Pick<SettlementClaim, 'openCents' | 'installmentPlanId' | 'installmentOverdueCents'>): number =>
  c.installmentPlanId === undefined ? c.openCents : Math.min(c.openCents, Math.max(0, c.installmentOverdueCents ?? 0))

// Vor der Zahlungserinnerung zu einer Nachzahlung (#1021): Steht demselben Mieter ein Guthaben zu, etwa aus einer
// Nachberechnung, forderte die Erinnerung mehr, als er unterm Strich schuldet. Verrechnet wird nicht von selbst (§ 388 BGB).
export function reminderCreditNote(claims: readonly SettlementClaim[], claim: SettlementClaim): string | null {
  const credits = claims.filter((c) => c.tenancyId === claim.tenancyId && c.key !== claim.key && payoutCents(c) < 0)
  if (credits.length === 0) return null
  const cents = 0 - credits.reduce((a, c) => a + payoutCents(c), 0)
  // Mehrere offene Nachzahlungen teilen sich das eine Guthaben: Genannt wird dann die Summe aller.
  const owed = claims.filter((c) => c.tenancyId === claim.tenancyId && c.openCents > 0)
  const total = owed.reduce((a, c) => a + c.openCents, 0)
  const rest = total - cents
  const result = rest <= 0 ? 'ist nichts mehr zu zahlen'
    : owed.length === 1 ? `sind noch ${fmtEuro(rest)} zu zahlen` : `sind aus ${andList(owed.map((c) => c.label))} zusammen noch ${fmtEuro(rest)} zu zahlen statt ${fmtEuro(total)}`
  // Mit Ratenvereinbarung mahnt die Erinnerung nur das Fällige an, die Summe hier ist der ganze offene Betrag.
  const later = rest > 0 && owed.some((c) => remindCents(c) < c.openCents) ? ', die noch nicht fälligen Raten eingerechnet' : ''
  return `${claim.tenantName} hat zugleich ein Guthaben von ${fmtEuro(cents)} (${credits.map((c) => c.label).join(', ')}) bei Ihnen offen. Die Erinnerung nennt es nicht und bittet um ${fmtEuro(remindCents(claim))}. ` +
    `Klären Sie zuerst, ob beides verrechnet wird: Dann ${result}${later}.`
}

// Vorgabe für „Bitte zahlen bis“: zwei Wochen ab heute. Eine Vorgabe, keine Frist aus dem Gesetz; der Vermieter ändert sie.
export function defaultPayBy(today: string): string {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 14)
  return d.toISOString().slice(0, 10)
}

// Warum der Tag nicht passt, oder `null`.
export function payByProblem(payBy: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payBy) || Number.isNaN(Date.parse(`${payBy}T00:00:00Z`))) return 'Geben Sie den Tag an, bis zu dem der Betrag eingehen soll.'
  if (payBy <= today) return 'Der Tag muss nach heute liegen.'
  return null
}

export function reminderView(i: {
  claim: SettlementClaim
  tenancy: Pick<Tenancy, 'tenantName' | 'correspondenceAddress' | 'letterSalutation'>
  property: Pick<Property, 'name' | 'address'> | null
  // #964: die Anschrift der Wohnung; Briefanschrift (ohne abweichende am Mietverhältnis) und Betreff nennen sie
  unit?: EntranceUnit | null
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt (`entranceOf`)
  units?: readonly EntranceUnit[]
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact' | 'iban'>
  today: string
  payBy: string
  // #1225: eigene Texte aus Vorlagen und diesem Schreiben
  texts?: DemandLetterTexts
}): ReminderView {
  const { claim: c, tenancy: t, property, landlord } = i
  const name = landlord.landlordName.trim()
  const where = [c.unitName.trim(), unitAddress(entranceOf(i.unit, i.units ?? []), property) || (property?.name ?? '').trim()].filter((x) => x !== '').join(', ')
  const back = returnLine(landlord, property)
  // Verbucht sind nur die Zahlungen; nachgezahlte Vorauszahlungen (#790) stehen für sich.
  // Gezahlt (Mieter an Vermieter) und ausgezahlt (Vermieter an Mieter) je für sich: Wurde die Abrechnung nach einer
  // Auszahlung des Guthabens wieder geöffnet und ergab dann eine Nachzahlung, gehört die Auszahlung zur Abrechnung und
  // erhöht den offenen Rest (server/src/settlementClaims.ts, Regel 2).
  const paidCents = c.payments.filter((p) => p.cents > 0).reduce((a, p) => a + p.cents, 0)
  const paidOutCents = -c.payments.filter((p) => p.cents < 0).reduce((a, p) => a + p.cents, 0)
  const later = c.laterPrepaymentCents ?? 0
  const iban = normalizeIban(landlord.iban)
  const sent = c.sentAt ? `, versandt am ${fmtDate(c.sentAt)},` : ''
  const paidOut = `an Sie ${fmtEuro(paidOutCents)} ausgezahlt worden, die zu dieser Abrechnung gehören`
  const paid = paidCents === 0 && paidOutCents === 0
    ? `Bis zum ${fmtDate(i.today)} ist dazu keine Zahlung verbucht.`
    : paidOutCents === 0
      ? `Bis zum ${fmtDate(i.today)} sind dazu ${fmtEuro(paidCents)} verbucht.`
      : paidCents === 0
        ? `Bis zum ${fmtDate(i.today)} sind ${paidOut}.`
        : `Bis zum ${fmtDate(i.today)} sind dazu ${fmtEuro(paidCents)} verbucht und ${paidOut}.`
  // Ist das Ergebnis keine Nachzahlung (Guthaben oder 0) und doch etwas offen, wurde mehr ausgezahlt, als zustand
  // (zugeordnete Auszahlung, Abrechnung wieder geöffnet, Durchsicht B1): Der Brief verlangt die Rückzahlung.
  const repay = c.dueCents <= 0
  const result = c.dueCents > 0 ? `eine Nachzahlung von ${fmtEuro(c.dueCents)}` : c.dueCents < 0 ? `ein Guthaben von ${fmtEuro(-c.dueCents)}` : 'weder eine Nachzahlung noch ein Guthaben'
  const laterText = later <= 0 ? '' : repay
    ? ` Dazu stehen Ihnen ${fmtEuro(later)} aus Vorauszahlungen zu, die Sie gezahlt haben und die die Abrechnung nicht anrechnet.`
    : ` Davon sind ${fmtEuro(later)} durch Vorauszahlungen gedeckt, die Sie gezahlt haben und die die Abrechnung nicht anrechnet.`
  // #316, S1-6b: Mit Umsatzsteuer nennt der Brief die Steuer der Nachzahlung und, sobald ausgestellt, die Rechnung; die
  // Rechnungsnummer ist dann der Verwendungszweck. Ohne beides wortgleich wie bisher.
  const invoice = c.invoiceNumber ? ` (Rechnung Nr. ${c.invoiceNumber})` : ''
  // Nachprüfung S1-6b, S4: „darin“ nur in Richtung der Nachzahlung und nicht größer als sie, sonst beide Teile (`vatSplit`).
  const vatText = vatSplit(c.dueCents, c.dueVatCents ?? 0, 'darin')
  const vat = vatText === '' ? '' : ` (${vatText})`
  const zweck = c.invoiceNumber ? `Rechnung Nr. ${c.invoiceNumber}, ${c.unitName}` : `${c.label}, ${c.unitName}`
  const installment = c.installmentPlanId !== undefined && !repay
  const ask = installment ? fmtEuro(remindCents(c)) : 'den offenen Betrag'
  // Ohne „fällig“ (Entscheidung #763: keine Begriffe, die nach Rechtsfolge klingen); gesagt wird, was vereinbart ist.
  const installmentText = installment
    ? ` Dafür ist eine Ratenzahlung vereinbart; aus Raten, deren Termin vorbei ist, sind ${fmtEuro(remindCents(c))} noch nicht gezahlt. Der übrige Betrag ist bis zu den vereinbarten Terminen gestundet.`
    : ''
  const account = iban !== '' ? ` auf das Konto mit der IBAN ${formatIban(iban)}${name ? ` (${name})` : ''}` : ''
  const subject = `Zahlungserinnerung: ${repay ? 'Rückzahlung' : 'Nachzahlung'} aus der ${c.label}${where ? `\n${where}` : ''}`
  const values = demandValues(i, { subject, salutation: salutationOf(t.tenantName, t.letterSalutation), unitName: c.unitName, claim: c.label, amount: fmtEuro(remindCents(c)), payBy: i.payBy, purpose: zweck })
  const own = demandParts('settlementReminder', i.texts, values)
  const { purpose, problem } = demandPurpose('settlementReminder', i.texts, values, () => zweck, purposeFits(landlord, remindCents(c)))
  return {
    head: {
      sender: name,
      senderAddress: landlord.landlordAddress,
      returnLine: back,
      recipient: recipientLines(t.tenantName, t, premisesOf(entranceOf(i.unit, i.units ?? []), property)),
      info: infoRows({ name, returnLine: back, address: landlord.landlordAddress, contact: landlord.landlordContact }, fmtDate(i.today)),
    },
    subject: own.subject,
    salutation: own.salutation,
    lead: own.intro,
    paragraphs: [
      afterIntro(own, `aus der ${c.label}${invoice}${where ? ` für ${where}` : ''}${sent} ergab sich für Sie ${result}${vat}.${laterText} ${paid} ${repay ? 'Zurückzuzahlen sind damit' : 'Offen sind damit noch'} ${fmtEuro(c.openCents)}.${installmentText}`),
      // Ohne IBAN keine Überweisung „auf das Konto“ (K3), nur die Bitte um Zahlung; der Verwendungszweck gilt dann für jeden Weg.
      iban !== ''
        ? `Bitte überweisen Sie ${ask} bis zum ${fmtDate(i.payBy)}${account}. Geben Sie als Verwendungszweck bitte „${purpose}“ an.`
        : `Bitte zahlen Sie ${ask} bis zum ${fmtDate(i.payBy)}. Geben Sie dabei bitte „${purpose}“ an.`,
      ...(own.closing === null ? [] : [own.closing]),
    ],
    rows: [
      { label: c.dueCents > 0 ? `Nachzahlung aus der ${c.label}` : c.dueCents < 0 ? `Guthaben aus der ${c.label}` : `Ergebnis der ${c.label}`, cents: c.dueCents },
      ...(later > 0 ? [{ label: 'Gezahlte Vorauszahlungen, nicht angerechnet', cents: -later }] : []),
      ...c.payments.map((p) => ({ label: `${p.cents < 0 ? 'Auszahlung an Sie' : 'Zahlung'} vom ${fmtDate(p.date)}`, cents: -p.cents })),
    ],
    openCents: c.openCents,
    openLabel: repay ? 'Zurückzuzahlen' : 'Offen',
    tableLabel: c.dueCents > 0 ? 'Nachzahlung und Zahlungen' : c.dueCents < 0 ? 'Guthaben, Auszahlungen und Zahlungen' : 'Ergebnis, Auszahlungen und Zahlungen',
    summary: `${c.label}: ${c.dueCents > 0 ? `Nachzahlung ${fmtEuro(c.dueCents)}` : c.dueCents < 0 ? `Guthaben ${fmtEuro(-c.dueCents)}` : 'Ergebnis ausgeglichen'}, ${repay ? 'zurückzuzahlen' : 'offen'} ${fmtEuro(c.openCents)}${installment ? `, davon aus Raten überfällig ${fmtEuro(remindCents(c))}` : ''}.`,
    greeting: own.greeting,
    signature: name,
    purposeProblem: problem,
    values: { ...values, Zweck: zweck },
  }
}

// Nach dem Auszug ohne Anschrift für den Schriftverkehr ginge die Erinnerung an die geräumte Wohnung (wie „Anschrift nach
// dem Auszug fehlt“ auf der Seite Abrechnung, landlord.ts); das Fenster sagt es, gedruckt wird trotzdem.
export function formerAddressText(t: Pick<Tenancy, 'tenantName' | 'end' | 'correspondenceAddress'>, unitName: string, today: string): string | null {
  if (!t.end || t.end >= today || (t.correspondenceAddress ?? '').trim() !== '') return null
  return `${t.tenantName} ist ausgezogen; gedruckt würde die Anschrift der Wohnung ${unitName}. Tragen Sie beim Mietverhältnis eine Anschrift für den Schriftverkehr ein.`
}

// K3 der Durchsicht (#763): Ohne IBAN nennt der Brief kein Konto; das Fenster sagt, wo sie hingehört (wie „Bankverbindung
// fehlt“ der Abrechnung).
export const REMINDER_IBAN_MISSING =
  'Es ist keine IBAN hinterlegt; die Erinnerung nennt dann kein Konto. Tragen Sie sie in den Einstellungen in der Karte „Vermieter & Zahlung“ bei „IBAN für Nachzahlungen“ ein, für ein einzelnes Objekt abweichend in den Stammdaten beim Objekt.'
