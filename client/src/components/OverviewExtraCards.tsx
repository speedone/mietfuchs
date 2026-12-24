// Karten „Mietrückstände“ und „Belege im Eingang“ des Cockpits „Alle Objekte“ (#991, Schritt 6). Jede lädt für sich
// (useLoad/LoadGate) und rechnet nichts selbst: Rückstand aus dem Mietkonto des Servers, Zahl der Belege mit derselben
// Rechnung wie der Eingang (`inboxOpen`). Ein Knopf wechselt in das Objekt und springt auf die Seite.
import { useCallback, useMemo, useState } from 'react'
import type { AssessmentView, PaymentListItem, Property, RentLedger } from '../types'
import type { NavTarget } from '../nav'
import { api, fmtDate, fmtEuro } from '../api'
import { loadOpenAssessments } from '../assessment'
import { useEvaluationQueue } from '../evaluationQueue'
import { inboxOpen } from '../inboxReferral'
import { arrearsOf, arrearsTotalText, inboxLine, type ArrearsRow } from '../overviewExtras'
import { localToday, periodView } from '../periodForm'
import { usePeriodChoice } from '../period'
import { withProperty } from '../property'
import { useInboxStock } from '../receiptStock'
import { inboxFilter } from '../receipts'
import { isCalendarRules, rulesOf } from '../../../shared/period.ts'
import { elsewhereArrearsNote } from '../../../shared/rentArrears.ts'
import { rentMissingIn, rentRecorded } from '../../../shared/rentRecorded.ts'
import { arrearsCardNote } from '../reportNotes'
import { useLoad } from '../useLoad'
import { softBreak } from '../softBreak'
import Card from './Card'
import LoadGate from './LoadGate'
import Table from './Table'
import { NoticeBox } from './Notice'
import { periodKeyOfYear } from '../belegeView'

// Ein archiviertes Objekt steht wie in der Tabelle darüber mit „(archiviert)“ (Durchsicht Schritt 6)
const nameOf = (p: Property): string => `${p.name || 'Ohne Namen'}${p.archivedOn ? ' (archiviert)' : ''}`

// Ein Objekt (und auf Wunsch einen Zeitraum) wechseln und auf eine Seite springen.
type Go = (propertyId: string, name: string, tab: NavTarget, periodKey?: string, calendarYear?: number) => void

export function ArrearsCard({ properties, currentId, onGo }: { properties: readonly Property[]; currentId: string | undefined; onGo: Go }) {
  const [rows, setRows] = useState<ArrearsRow[]>([])
  // Objekte, deren Mietkonto sich nicht laden ließ (Durchsicht Schritt 6, S3): Die übrigen bleiben stehen.
  const [failed, setFailed] = useState<string[]>([])
  // #1293: Objekte mit Rückstand ohne eine Mietzahlung, je und in diesem Jahr (dieselbe Regel wie „Offene Posten“)
  const [note, setNote] = useState<string | null>(null)
  const year = Number(localToday().slice(0, 4))
  const load = useCallback(async (signal: AbortSignal) => {
    const lists = await Promise.all(properties.map((p) =>
      Promise.all([
        api<RentLedger>(withProperty(`/api/rentledger/${year}`, p.id), { signal }),
        api<PaymentListItem[]>(withProperty('/api/payments', p.id), { signal }),
      ])
        .then(([l, payments]) => {
          const rows = l && Array.isArray(l.rows) && Array.isArray(l.carriedOnly) ? arrearsOf(p.id, nameOf(p), l) : []
          const known = !Array.isArray(payments) || rows.every((r) => r.cents === 0)
          return { name: nameOf(p), rows, never: !known && !rentRecorded(payments), missing: !known && rentRecorded(payments) && rentMissingIn(l, payments) }
        })
        .catch((e: unknown) => { if (signal.aborted) throw e; return nameOf(p) })))
    if (signal.aborted) return
    setRows(lists.flatMap((l) => (typeof l === 'string' ? [] : l.rows)).sort((a, b) => b.cents - a.cents))
    const names = (of: 'never' | 'missing') => lists.flatMap((l) => (typeof l !== 'string' && l[of] ? [l.name] : []))
    setNote(arrearsCardNote(names('never'), names('missing'), year))
    setFailed(lists.flatMap((l) => (typeof l === 'string' ? [l] : [])))
  }, [properties, year])
  // Der Rückstand zählt bis heute; das Mietkonto steht nach dem Sprung deshalb im laufenden Jahr (Durchsicht Schritt 6, S1).
  // Beim Kalenderobjekt ist das Jahr der Zeitraum. Bei abweichendem Zeitraum zeigt das Mietkonto das gewählte Kalenderjahr:
  // Das setzt der Sprung, den Zeitraum lässt er, wie er ist; sonst stünde ein früher gewähltes Jahr mit anderem Rückstand
  // da, oder der Sprung führte in einen Zeitraum, der noch nicht begonnen hat (Integrationsdurchsicht, M1 und S3).
  const go = (r: ArrearsRow) => {
    const p = properties.find((x) => x.id === r.propertyId)
    const calendar = !p || isCalendarRules(rulesOf(p))
    onGo(r.propertyId, r.propertyName, 'mietkonto', p && calendar ? periodKeyOfYear(rulesOf(p), year) : undefined, year)
  }
  const { state, retry } = useLoad(load)
  const elsewhere = properties.filter((p) => p.rentElsewhereFrom !== undefined).map(nameOf)
  return (
    <Card title="Mietrückstände">
      <LoadGate state={state} retry={retry} what="die Mietkonten">
        <p className="muted">{arrearsTotalText(rows)} Gezählt ist, was heute fällig und noch offen ist, wie im Mietkonto {year}.{elsewhere.length > 0 && ` ${elsewhereArrearsNote(elsewhere)}`}</p>
        {failed.map((name) => <NoticeBox key={name} level="error" action={`Das Mietkonto von „${name}“ ließ sich nicht laden. Sein Rückstand fehlt hier.`} />)}
        {note && <NoticeBox level="hint" action={note} />}
        {rows.length > 0 && (
          <Table className="stacked" aria-label="Mietrückstände">
            <thead>
              <tr><th>Mieter</th><th>Objekt</th><th className="num">Rückstand</th><th><span className="sr-only">Aktion</span></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td data-label="Mieter">
                    {softBreak(r.tenantName)}
                    <div className="muted cell-sub">{r.unitName}{r.movedOut ? `, ausgezogen am ${fmtDate(r.movedOut)}` : ''}</div>
                  </td>
                  <td data-label="Objekt">{softBreak(r.propertyName)}</td>
                  <td data-label="Rückstand" className="num">{r.cents > 0 ? fmtEuro(r.cents) : 'möglich'}{r.cents > 0 && r.more && <div className="muted cell-sub">evtl. mehr</div>}</td>
                  <td className="actions no-print">
                    <button type="button" className="btn small secondary" onClick={() => go(r)}>
                      {/* Bedienprüfung #991: Jahr und Wechsel des Objekts stehen am Knopf, wie in „Demnächst fällig“ */}
                      Zum Mietkonto {year}{r.propertyId === currentId ? '' : ` · wechselt zu „${r.propertyName}“`}{' '}<span className="sr-only">{r.tenantName}, {r.propertyName}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </LoadGate>
    </Card>
  )
}

export function InboxCard({ properties, onGo }: { properties: readonly Property[]; onGo: Go }) {
  const { queue } = useEvaluationQueue()
  const stock = useInboxStock()
  const choice = usePeriodChoice()
  const [open, setOpen] = useState<AssessmentView[]>([])
  const [openFailed, setOpenFailed] = useState<string[]>([])
  const load = useCallback(async (signal: AbortSignal) => {
    const lists = await Promise.all(properties.map((p) => loadOpenAssessments(p.id, signal)
      .then((l) => (Array.isArray(l) ? l : []))
      .catch((e: unknown) => { if (signal.aborted) throw e; return nameOf(p) })))
    if (signal.aborted) return
    setOpen(lists.flatMap((l) => (typeof l === 'string' ? [] : l)))
    setOpenFailed(lists.flatMap((l) => (typeof l === 'string' ? [l] : [])))
  }, [properties])
  const { state, retry } = useLoad(load)
  const cards = stock.cards
  const lines = useMemo(() => {
    const today = localToday()
    return properties.flatMap((p) => {
      const view = periodView(rulesOf(p), choice, today)
      const { total } = inboxOpen({ queue, open, cards, filter: inboxFilter({ many: true, propertyId: p.id, year: view.year, key: view.key, rules: view.rules }), propertyId: p.id, period: view.key })
      const line = inboxLine(total)
      return line ? [{ property: p, line }] : []
    })
  }, [properties, choice, queue, open, cards])
  return (
    <Card title="Belege im Eingang">
      <LoadGate state={state.phase === 'ready' ? stock.state : state} retry={state.phase === 'ready' ? stock.retry : retry} what="den Eingang aller Objekte">
        {openFailed.map((name) => <NoticeBox key={name} level="error" action={`Die offenen Auswertungen von „${name}“ ließen sich nicht laden; die Zahl kann zu klein sein.`} />)}
        {lines.length === 0 ? <p className="muted">In keinem Objekt wartet ein Beleg im Eingang.</p> : (
          <ul className="list-none m-0 p-0" aria-label="Belege im Eingang je Objekt">
            {lines.map(({ property: p, line }) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-1">
                <span><strong>{softBreak(nameOf(p))}</strong>: {line}</span>
                <button type="button" className="btn small secondary no-print" onClick={() => onGo(p.id, nameOf(p), 'eingang')}>
                  Zum Eingang{' '}<span className="sr-only">{nameOf(p)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </LoadGate>
    </Card>
  )
}
