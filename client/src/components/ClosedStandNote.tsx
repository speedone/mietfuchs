// Welcher Stand ist das? (#762, Punkt 1; Texte in closedStand.ts) Auf jeder Seite, die Zahlen eines abgeschlossenen
// Zeitraums zeigt oder ändert: abgeschlossen am …, versendet am …, was die Seite zeigt, der Unterschied in Euro je Mieter
// und ein Knopf zur Seite Abrechnung, die druckt, was die Mieter bekommen haben. Bei einer offenen Abrechnung nichts.
//
// Die Abrechnung lädt der Baustein selbst (`/api/settlement/…`, der Server merkt sich das Ergebnis je Bestand), außer die
// Seite hat sie schon (`settlement`). Ohne `onNavigate` fehlt der Knopf; jede Seite, die ihn zeigt, reicht ihn hinein.
import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Settlement } from '../types'
import { closedStandView, type ClosedStandPage } from '../closedStand'
import { useOptionalPeriod } from '../period'
import { useOptionalProperty, withProperty } from '../property'
import { NoticeBox } from './Notice'
import { periodLabel, periodsBetween } from '../../../shared/period.ts'

type Props = {
  page: ClosedStandPage
  onNavigate?: (() => void) | undefined
  // Schon geladen (Kostenvergleich, Cockpit); sonst lädt der Baustein
  settlement?: Pick<Settlement, 'closed' | 'deviation'> | null
  // Ein anderer Zeitraum als der gewählte (Buchung aus dem Beleg): Wert für die Route und Bezeichnung
  period?: { param: string; label: string } | null
  propertyId?: string | null
  // Eine getrennte Heizkostenabrechnung (Seite Heizkosten): ihr Pfad `/api/heating-settlement/<Anlage>/<Heizperiode>`
  path?: string
}

export function ClosedStandNote({ page, onNavigate, settlement, period, propertyId, path }: Props) {
  const chosen = useOptionalPeriod()
  const owner = useOptionalProperty()
  const pid = propertyId === undefined ? owner?.property?.id ?? null : propertyId
  const param = period?.param ?? chosen?.param ?? null
  const label = period?.label ?? chosen?.label ?? ''
  const [loaded, setLoaded] = useState<Pick<Settlement, 'closed' | 'deviation'> | null>(null)
  const given = settlement !== undefined
  useEffect(() => {
    if (given || (param === null && !path)) return
    // Mit Signal wie jeder Abruf (#758): Ein Wechsel von Objekt oder Zeitraum bricht den alten ab.
    const ctrl = new AbortController()
    setLoaded(null)
    api<Pick<Settlement, 'closed' | 'deviation'>>(withProperty(path ?? `/api/settlement/${param ?? ''}`, pid), { signal: ctrl.signal })
      .then((s) => { if (!ctrl.signal.aborted) setLoaded(s) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [given, param, pid, path])
  const view = closedStandView(page, label, given ? settlement : loaded)
  if (!view) return null
  return (
    <NoticeBox level={view.differs ? 'warning' : 'hint'} title={view.title}
      action={<>{view.text}{view.deviation ? ` ${view.deviation}` : ''}</>}
      fix={onNavigate ? { label: view.jump, onClick: onNavigate } : null} />
  )
}

// Steuer und Mietkonto folgen dem Kalenderjahr (Durchsicht K3): ein Hinweis je Abrechnungszeitraum, der das gewählte Jahr
// berührt und abgeschlossen ist; offene Zeiträume zeigen nichts. Beim Kalenderobjekt ist das genau einer.
export function ClosedStandNotesOfYear({ page, year, onNavigate }: { page: ClosedStandPage; year: number; onNavigate?: (() => void) | undefined }) {
  const chosen = useOptionalPeriod()
  if (!chosen) return null
  const periods = periodsBetween(chosen.rules, `${year}-01-01`, `${year}-12-31`)
  return <>{periods.map((p) => <ClosedStandNote key={p.key} page={page} period={{ param: p.key, label: periodLabel(p) }} onNavigate={onNavigate} />)}</>
}
