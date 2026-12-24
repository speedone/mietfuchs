// Karte „Jahresauszüge der Bank“ im Cockpit (#1148, Schritt 6): von Januar bis März, solange einem Darlehen Werte des Vorjahrs
// fehlen, für alle Objekte zusammen und in jeder Ansicht des Cockpits. Regeln und Texte in loanStatements.ts. Außerhalb
// dieser Monate und nach „Prüfe ich später“ lädt sie nichts; ohne Darlehen oder bei einem Fehler steht nichts da.
import { useCallback, useEffect, useState } from 'react'
import { api, errorText } from '../api'
import type { JumpTarget } from '../focus'
import { askAgainOn, askedAfterEnd, loanJump, loansToAsk, mayPayInterestOnly, missingYearValues, statementYear } from '../loanStatements'
import type { NavTarget } from '../nav'
import { useSwitchTo } from '../period'
import { localToday } from '../periodForm'
import { useProperty } from '../property'
import type { Loan, Settings } from '../types'
import { loanPropertyIds } from '../../../shared/loans.ts'
import { andList } from '../../../shared/wording.ts'
import Card from './Card'
import { useToast } from './feedback'
import LoanStatementsDrawer from './LoanStatementsDrawer'

export default function LoanStatementsCard({ settings, today = localToday(), onChanged, onNavigate }: {
  settings: Settings | null
  today?: string
  // Lädt die Einstellungen neu, nach „Prüfe ich später“
  onChanged: () => unknown
  onNavigate: (tab: NavTarget, focus?: JumpTarget) => void
}) {
  const { properties, property } = useProperty()
  const switchTo = useSwitchTo()
  const toast = useToast()
  const [loans, setLoans] = useState<Loan[]>([])
  // Die Darlehen, mit denen das Fenster aufging: Sie bleiben stehen, auch wenn eines schon fertig ist.
  const [open, setOpen] = useState<string[] | null>(null)
  const year = settings === null ? null : statementYear(today, settings.loanStatementsLater)
  const load = useCallback(async () => {
    const list = await api<Loan[]>('/api/loans?all=1')
    return Array.isArray(list) ? list : []
  }, [])
  useEffect(() => {
    if (year === null) return
    let current = true
    load().then((l) => { if (current) setLoans(l) }, () => { if (current) setLoans([]) })
    return () => { current = false }
  }, [year, load])

  const ask = year === null ? [] : loansToAsk(loans, year)
  if (year === null || (ask.length === 0 && open === null)) return null
  const again = askAgainOn(today)
  const namesOf = (loan: Loan): string => andList(properties.filter((p) => loanPropertyIds(loan).includes(p.id)).map((p) => p.name || 'Ohne Namen'))

  async function later() {
    try {
      await api('/api/settings', { method: 'PUT', body: JSON.stringify({ loanStatementsLater: again.day }) })
      await onChanged()
      toast(again.text)
    } catch (e) { toast(errorText(e), 'error') }
  }
  // Zum Darlehen: im gewählten Objekt, wenn es beteiligt ist, sonst im ersten beteiligten
  async function openLoan(loan: Loan) {
    const ids = loanPropertyIds(loan)
    const target = property && ids.includes(property.id) ? property : properties.find((p) => ids.includes(p.id))
    if (!target || !(await switchTo(target.id, undefined))) return
    if (target.id !== property?.id) toast(`Objekt gewechselt: „${target.name || 'Ohne Namen'}“`, 'info')
    const jump = loanJump(loan.id)
    onNavigate(jump.tab, jump.focus)
  }

  return (
    <>
      {ask.length > 0 && (
        <Card title="Jahresauszüge der Bank">
          <p className="m-0">{`Für ${year} fehlen noch Werte bei ${ask.length === 1 ? 'einem' : ask.length} Darlehen. Sie stehen im Jahresauszug der Bank.${mayPayInterestOnly(ask, year) ? ' Zahlen Sie für ein Darlehen nur Zinsen, tragen Sie bei der Tilgung 0 ein.' : ''}`}</p>
          <ul>
            {ask.map((l) => (
              <li key={l.id}>{l.label}{properties.length > 1 && ` (${namesOf(l)})`}: <span className="muted">{`${andList(missingYearValues(l, year))} ${missingYearValues(l, year).length === 1 && !missingYearValues(l, year).includes('Zinsen') ? 'fehlt' : 'fehlen'}`}</span>{askedAfterEnd(l, year) !== null && <span className="block">{askedAfterEnd(l, year)}</span>}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" onClick={() => setOpen(ask.map((l) => l.id))}>Jahreswerte eintragen</button>
            <button type="button" className="btn ghost" onClick={() => void later()}>Prüfe ich später</button>
            <span className="muted">{again.text}</span>
          </div>
        </Card>
      )}
      {open !== null && (
        <LoanStatementsDrawer year={year} today={today} loans={loans.filter((l) => open.includes(l.id))} namesOf={properties.length > 1 ? namesOf : null}
          onChanged={(loan) => setLoans((list) => list.map((l) => (l.id === loan.id ? loan : l)))}
          onStale={() => { load().then(setLoans, () => { /* die Meldung steht im Fenster */ }) }}
          onOpenLoan={(l) => { setOpen(null); void openLoan(l) }} onClose={() => setOpen(null)} />
      )}
    </>
  )
}
