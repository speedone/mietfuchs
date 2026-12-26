// Die Karte „Darlehen“ in Stammdaten, Reiter „Objekt“ (#1148, Schritt 3): je Darlehen der Anteil des Objekts und die letzte
// Restschuld. Bearbeitet wird im LoanDrawer, Jahreswerte, Sondertilgungen und Dokumente stehen im LoanYearsDrawer. Texte
// und Rechnung in loanForm.ts. Alles ist freiwillig: Ohne Darlehen steht hier nur ein Satz, und keine andere Seite rechnet
// anders; Steuerübersicht, Abrechnung und Mietkonto lesen kein Darlehen.
import { useCallback, useState } from 'react'
import { api } from '../api'
import { useFocusTarget, type FocusProps } from '../focus'
import { loanSummary, otherProperties, unreadableLoanText, type LoanForm } from '../loanForm'
import { loanPropertyIds } from '../../../shared/loans.ts'
import { localToday } from '../periodForm'
import { useProperty, withProperty } from '../property'
import type { Loan } from '../../../shared/types.ts'
import { useLoad } from '../useLoad'
import Card from './Card'
import LoadGate from './LoadGate'
import LoanDrawer from './LoanDrawer'
import LoanYearsDrawer from './LoanYearsDrawer'
import { NoticeBox } from './Notice'

type Open = { kind: 'new'; start?: LoanForm } | { kind: 'edit'; id: string; terms?: boolean } | { kind: 'years'; id: string; year?: number }

export default function LoansCard({ today = localToday(), focus, onFocusDone }: { today?: string } & FocusProps) {
  const { property, properties } = useProperty()
  const propertyId = property?.id ?? null
  const [loans, setLoans] = useState<Loan[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  // Ein Darlehen, das hier für ein anderes Objekt angelegt wurde (#1312): Es steht nicht in der Liste, sein Fenster geht
  // trotzdem auf, und geschrieben wird bei seinem Objekt.
  const [away, setAway] = useState<{ loan: Loan; propertyId: string } | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    if (propertyId === null) return
    const list = await api<Loan[]>(withProperty('/api/loans', propertyId), { signal })
    if (!signal.aborted) setLoans(list)
  }, [propertyId])
  const { state, retry, reload } = useLoad(load)
  // Aus Suche, „Demnächst fällig“ und Bericht: das Fenster des Darlehens, sobald die Liste da ist, mit Jahr gleich dessen Eingabe
  useFocusTarget(focus, 'loan', loans, (l) => l.id, (l) => setOpen({ kind: 'years', id: l.id, ...(focus?.kind === 'loan' && focus.year !== undefined ? { year: focus.year } : {}) }), onFocusDone)
  if (!property || propertyId === null) return null
  // Das Fenster arbeitet mit der Antwort jeder Änderung weiter; die Liste folgt ihr sofort.
  const changed = (loan: Loan) => {
    if (away?.loan.id === loan.id) setAway({ ...away, loan })
    else inList(loan)
  }
  const inList = (loan: Loan) => setLoans((list) => (list.some((l) => l.id === loan.id) ? list.map((l) => (l.id === loan.id ? loan : l)) : [...list, loan]))
  const refresh = () => { reload().catch(() => { /* der Fehler steht im Zustand der Karte */ }) }
  const created = (loan: Loan) => {
    const owners = loanPropertyIds(loan)
    const other = owners.includes(propertyId) ? undefined : owners[0]
    if (other === undefined) inList(loan)
    else setAway({ loan, propertyId: other })
    setOpen({ kind: 'years', id: loan.id })
    refresh()
  }
  const elsewhere = open !== null && open.kind !== 'new' && away?.loan.id === open.id ? away : null
  const current = elsewhere?.loan ?? (open !== null && open.kind !== 'new' ? loans.find((l) => l.id === open.id) ?? null : null)
  const place = elsewhere?.propertyId ?? propertyId
  const placeName = properties.find((p) => p.id === place)?.name ?? property.name

  return (
    <Card title="Darlehen" aside={<button type="button" className="btn small secondary" onClick={() => setOpen({ kind: 'new' })}>+ Darlehen anlegen</button>}>
      <LoadGate state={state} retry={retry} what="die Darlehen">
        {loans.length === 0
          ? <p className="muted m-0">Noch kein Darlehen eingetragen. Die Angabe ist freiwillig; Steuerübersicht, Abrechnung und Mietkonto ändern sich dadurch nicht.</p>
          : <div className="stack">{loans.map((l) => <LoanItem key={l.id} loan={l} others={otherProperties(l, propertyId, properties)} propertyId={propertyId} today={today} onEdit={() => setOpen({ kind: 'edit', id: l.id })} onYears={() => setOpen({ kind: 'years', id: l.id })} />)}</div>}
      </LoadGate>
      {(open?.kind === 'new' || (open?.kind === 'edit' && current)) && (
        <LoanDrawer key={current?.id ?? 'neu'} loan={current} start={open.kind === 'new' ? open.start ?? null : null} openTerms={open.kind === 'edit' && open.terms === true} propertyId={place} properties={properties}
          onTopUp={(start) => { setOpen({ kind: 'new', start }); refresh() }}
          onClose={() => setOpen(null)} onStale={refresh} onSaved={() => { setOpen(null); refresh() }}
          onCreated={created} />
      )}
      {open?.kind === 'years' && current && (
        <LoanYearsDrawer key={`${current.id}:${open.year ?? ''}`} loan={current} startYear={open.year} loans={elsewhere ? [elsewhere.loan] : loans} propertyId={place} propertyName={placeName} properties={properties} today={today}
          onClose={() => setOpen(null)} onStale={refresh} onChanged={changed} onTerms={() => setOpen({ kind: 'edit', id: current.id, terms: true })} />
      )}
    </Card>
  )
}

// Exportiert für die Musterseite (pages/Muster.tsx).
export function LoanItem({ loan, others = [], propertyId, today, onEdit, onYears }: { loan: Loan; others?: readonly string[]; propertyId: string; today: string; onEdit: () => void; onYears: () => void }) {
  const s = loanSummary(loan, propertyId, today)
  const unreadable = unreadableLoanText(loan)
  const about = <span className="sr-only">{`: ${loan.label}`}</span>
  const rows = [
    ...(s.share ? [{ label: 'Anteil', value: s.share }] : []),
    ...(others.length > 0 ? [{ label: 'Auch beteiligt', value: others.join(', ') }] : []),
    { label: 'Letzte Restschuld', value: s.balance },
    ...(s.paidOffOn ? [{ label: 'Abgelöst am', value: s.paidOffOn }] : []),
    ...(loan.lender ? [{ label: 'Bank', value: loan.lender }] : []),
    ...(s.fixedUntil ? [{ label: 'Zinsbindung bis', value: s.fixedUntil }] : []),
    ...(s.ended && s.ended !== s.paidOffOn ? [{ label: 'Beendet am', value: s.ended }] : []),
  ]
  return (
    <section className="field-group" aria-label={loan.label}>
      <h3 className="m-0">{loan.label}</h3>
      <dl className="m-0 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {rows.map((r) => <div key={r.label}><dt className="text-xs text-muted">{r.label}</dt><dd className="m-0">{r.value}</dd></div>)}
      </dl>
      {unreadable && <NoticeBox level="warning" title="Datum nicht lesbar" action={unreadable} />}
      {s.overAmount && <NoticeBox level="info" title="Restschuld über dem Darlehensbetrag" action="Das kommt vor, etwa bei gestundeten Zinsen. Prüfen Sie sonst Betrag und Restschuld." />}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn small secondary" onClick={onYears}>Jahreswerte und Dokumente{about}</button>
        <button type="button" className="btn small secondary" onClick={onEdit}>✎ Bearbeiten{about}</button>
      </div>
    </section>
  )
}
