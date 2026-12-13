// Zahlungsweg je Mietverhältnis (#945): Überweisung (Voreinstellung, wie bisher) oder SEPA-Lastschrift. Die Auswahl zeigt
// immer einen Wert aus der Liste: Ohne Angabe am Mietverhältnis ist es Überweisung, so wie der Server es liest.
import type { PaymentMethod, Tenancy } from './types'

export const PAYMENT_METHOD_OPTIONS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'ueberweisung', label: 'Überweisung' },
  { value: 'lastschrift', label: 'Lastschrift (SEPA-Mandat)' },
]
export const paymentMethodOf = (t: Pick<Tenancy, 'paymentMethod'> | null | undefined): PaymentMethod =>
  t?.paymentMethod === 'lastschrift' ? 'lastschrift' : 'ueberweisung'
// Aus der Auswahl, nie ein Wert außerhalb der Liste.
export const asPaymentMethod = (value: string): PaymentMethod => PAYMENT_METHOD_OPTIONS.find((o) => o.value === value)?.value ?? 'ueberweisung'
export const PAYMENT_METHOD_HINT =
  'Bei Lastschrift kündigt das Anschreiben der Abrechnung den Einzug einer Nachzahlung mit Betrag und Tag an, statt um Überweisung zu bitten. ' +
  'Wählen Sie sie nur, wenn das Lastschriftmandat des Mieters auch Nachzahlungen aus der Nebenkostenabrechnung umfasst.'
