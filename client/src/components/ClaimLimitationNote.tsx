// Verjährung einer Forderung als Zeile unter ihrem Namen (#1071), im Mietkonto und im Ordner des Mieters. Text und Regel in
// tenantClaimsView.ts (`limitationText`); bald oder schon abgelaufen in Bernstein, nie nur als Farbe (der Satz sagt es).
import { LIMITATION_IN_RATES } from '../claimLetter'
import { limitationText } from '../tenantClaimsView'
import type { ClaimLimitation } from '../types'

export function ClaimLimitationNote({ limitation, today, inRates = false }: { limitation: ClaimLimitation | undefined; today: string; inRates?: boolean }) {
  const v = limitationText(limitation, today)
  if (!v) return null
  return <><br /><span className={v.soon ? 'text-amber' : 'muted'} data-claim-limitation>{v.text}{inRates && limitation?.rule !== 'regular' ? ` ${LIMITATION_IN_RATES}` : ''}</span></>
}
