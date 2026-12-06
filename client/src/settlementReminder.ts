// Zahlungserinnerung zu einer offenen Nachzahlung aus der Abrechnung (#763), ohne DOM (settlementReminder.test.ts).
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
import { recipientLines, returnLine } from '../../shared/landlord.ts'
import { formatIban, normalizeIban } from '../../shared/iban.ts'
import { salutationOf } from '../../shared/letter.ts'
import { fmtDate, fmtEuro } from './api'
import { infoRows, type LabeledRow } from './letterView'
import type { Property, SettlementClaim, Tenancy } from './types'

export type ReminderView = {
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
  subject: string
  salutation: string
  paragraphs: string[]
  // Aufstellung: Ergebnis, jede Zahlung, offen
  rows: { label: string; cents: number }[]
  openCents: number
  greeting: string
  signature: string
}

// Nur eine offene Nachzahlung bekommt eine Erinnerung; ein Guthaben schuldet der Vermieter.
export const remindable = (c: Pick<SettlementClaim, 'openCents'>): boolean => c.openCents > 0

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
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact' | 'iban'>
  today: string
  payBy: string
}): ReminderView {
  const { claim: c, tenancy: t, property, landlord } = i
  const name = landlord.landlordName.trim()
  const where = [c.unitName.trim(), (property?.address ?? '').trim() || (property?.name ?? '').trim()].filter((x) => x !== '').join(', ')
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
  const account = iban !== '' ? ` auf das Konto mit der IBAN ${formatIban(iban)}${name ? ` (${name})` : ''}` : ''
  return {
    head: {
      sender: name,
      senderAddress: landlord.landlordAddress,
      returnLine: back,
      recipient: recipientLines(t.tenantName, t, property),
      info: infoRows({ name, returnLine: back, address: landlord.landlordAddress, contact: landlord.landlordContact }, fmtDate(i.today)),
    },
    subject: `Zahlungserinnerung: Nachzahlung aus der ${c.label}${where ? `\n${where}` : ''}`,
    salutation: salutationOf(t.tenantName, t.letterSalutation),
    paragraphs: [
      `aus der ${c.label}${where ? ` für ${where}` : ''}${sent} ergab sich für Sie eine Nachzahlung von ${fmtEuro(c.dueCents)}.${later > 0 ? ` Davon sind ${fmtEuro(later)} durch Vorauszahlungen gedeckt, die Sie gezahlt haben und die die Abrechnung nicht anrechnet.` : ''} ${paid} Offen sind damit noch ${fmtEuro(c.openCents)}.`,
      // Ohne IBAN keine Überweisung „auf das Konto“ (K3), nur die Bitte um Zahlung; der Verwendungszweck gilt dann für jeden Weg.
      iban !== ''
        ? `Bitte überweisen Sie den offenen Betrag bis zum ${fmtDate(i.payBy)}${account}. Geben Sie als Verwendungszweck bitte „${c.label}, ${c.unitName}“ an.`
        : `Bitte zahlen Sie den offenen Betrag bis zum ${fmtDate(i.payBy)}. Geben Sie dabei bitte „${c.label}, ${c.unitName}“ an.`,
      'Haben Sie den Betrag in den letzten Tagen schon überwiesen, ist dieses Schreiben damit erledigt. Bei Fragen zur Abrechnung melden Sie sich bitte.',
    ],
    rows: [
      { label: `Nachzahlung aus der ${c.label}`, cents: c.dueCents },
      ...(later > 0 ? [{ label: 'Gezahlte Vorauszahlungen, nicht angerechnet', cents: -later }] : []),
      ...c.payments.map((p) => ({ label: `${p.cents < 0 ? 'Auszahlung an Sie' : 'Zahlung'} vom ${fmtDate(p.date)}`, cents: -p.cents })),
    ],
    openCents: c.openCents,
    greeting: 'Mit freundlichen Grüßen',
    signature: name,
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
