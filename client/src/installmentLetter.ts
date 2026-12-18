// Der Ausdruck „Ratenzahlungsvereinbarung“ (#988), ohne DOM (installmentLetter.test.ts): Briefkopf wie die Aufstellung der
// Kaution (depositLetter.ts), Gegenstand und Betrag, Tabelle der Raten, Stundung bis zur jeweiligen Fälligkeit, Konto und
// Verwendungszweck, die Verfallklausel nur, wenn sie gewählt ist, und Unterschriften beider Seiten. Gezeichnet in
// components/InstallmentLetter.tsx.
//
// **Fester Text, keine Bausteine in der Datenbank.** Keine Zinsen (Entwurf, Punkt 6), keine Aussage über eine Kündigung
// oder sonstige Rechtsfolgen über das Vereinbarte hinaus. „ich“ oder „wir“ vermeidet der Text wie die übrigen Briefe.
import type { EffectiveLandlord } from '../../shared/landlord.ts'
import { entranceOf, premisesOf, recipientLines, returnLine, unitAddress, type EntranceUnit } from '../../shared/landlord.ts'
import { formatIban, normalizeIban } from '../../shared/iban.ts'
import { salutationOf } from '../../shared/letter.ts'
import { fmtDate, fmtEuro } from './api'
import { monthsText } from './installmentForm'
import { infoRows, type LabeledRow } from './letterView'
import type { InstallmentPlan, Property, Tenancy } from './types'

export type InstallmentLetterView = {
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
  subject: string
  salutation: string
  intro: string[]
  rates: { dueOn: string; cents: number }[]
  totalCents: number
  after: string[]
  greeting: string
  signatures: { landlord: string; tenant: string }
}

// Der Satz der Verfallklausel im Ausdruck; dieselbe Fassung zeigt das Fenster am Häkchen (ACCELERATION_HINT). Schwelle
// ist der Verzug (§ 286 BGB), also nicht ein Ausbleiben, das der Mieter nicht zu vertreten hat (Abs. 4); „ganz oder
// teilweise“ wie § 498 Abs. 1 BGB. Gesiezt wie das übrige Schreiben, das den Mieter anredet. Begründung und Quellen: Entwurf 2026-12-18-ratenzahlung-design.md, Punkt 4.
export const ACCELERATION_CLAUSE =
  'Geraten Sie mit einer Rate ganz oder teilweise in Verzug (§ 286 BGB), wird der gesamte noch offene Betrag sofort fällig.'

export function installmentLetterView(i: {
  plan: Pick<InstallmentPlan, 'agreedOn' | 'totalCents' | 'rates' | 'acceleration' | 'months' | 'subject'>
  // Gegenstand in Worten, vom Server (`InstallmentPlanView.label`): „Nachzahlung aus der Abrechnung 2025“, „Mietrückstand …“
  label: string
  tenancy: Pick<Tenancy, 'tenantName' | 'correspondenceAddress' | 'letterSalutation'>
  unitName: string
  unit?: EntranceUnit | null
  units?: readonly EntranceUnit[]
  property: Pick<Property, 'name' | 'address'> | null
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress' | 'landlordContact' | 'iban'>
  today: string
}): InstallmentLetterView {
  const { plan: p, tenancy: t, property, landlord } = i
  const name = landlord.landlordName.trim()
  const where = [i.unitName.trim(), unitAddress(entranceOf(i.unit, i.units ?? []), property) || (property?.name ?? '').trim()].filter((x) => x !== '').join(', ')
  const back = returnLine(landlord, property)
  const iban = normalizeIban(landlord.iban)
  const purpose = `Rate ${i.label}, ${i.unitName.trim()}`.replace(/, $/, '')
  const months = p.subject === 'arrears' && p.months && p.months.length > 0 ? ` Er setzt sich zusammen aus der offenen Miete für ${monthsText(p.months)}.` : ''
  const n = p.rates.length
  return {
    head: {
      sender: name,
      senderAddress: landlord.landlordAddress,
      returnLine: back,
      recipient: recipientLines(t.tenantName, t, premisesOf(entranceOf(i.unit, i.units ?? []), property)),
      info: infoRows({ name, returnLine: back, address: landlord.landlordAddress, contact: landlord.landlordContact }, fmtDate(i.today)),
    },
    subject: `Ratenzahlungsvereinbarung${where ? `\n${where}` : ''}`,
    salutation: salutationOf(t.tenantName, t.letterSalutation),
    intro: [
      `Am ${fmtDate(p.agreedOn)} ist vereinbart worden, dass Sie den folgenden Betrag in ${n === 1 ? 'einer Rate' : `${n} Raten`} zahlen: ${i.label}, zusammen ${fmtEuro(p.totalCents)}.${months}`,
      'Der Betrag ist bis zu den folgenden Fälligkeitstagen gestundet; jede Rate ist an ihrem Tag fällig:',
    ],
    rates: p.rates.map((r) => ({ dueOn: r.dueOn, cents: r.cents })),
    totalCents: p.totalCents,
    after: [
      iban !== ''
        ? `Bitte überweisen Sie jede Rate bis zu ihrem Fälligkeitstag auf das Konto mit der IBAN ${formatIban(iban)}${name ? ` (${name})` : ''}. Geben Sie als Verwendungszweck bitte „${purpose}“ an.`
        : `Bitte zahlen Sie jede Rate bis zu ihrem Fälligkeitstag. Geben Sie dabei bitte „${purpose}“ an.`,
      ...(p.acceleration ? [ACCELERATION_CLAUSE] : []),
      'Für die Stundung werden keine Zinsen berechnet. Im Übrigen bleibt der Mietvertrag unverändert.',
      'Zum Zeichen des Einverständnisses unterschreiben beide Seiten.',
    ],
    greeting: 'Mit freundlichen Grüßen',
    signatures: { landlord: name || 'Vermieter', tenant: t.tenantName.trim() || 'Mieter' },
  }
}
