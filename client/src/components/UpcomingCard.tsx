// Karte „Demnächst fällig“ im Cockpit (#190): Fristen und Erinnerungen des gewählten Objekts, nach Tag geordnet, je
// mit Stufe als Wort (nicht nur als Farbe) und einem Knopf an die Stelle, an der man sie erledigt. Texte und Ziele in
// upcomingView.ts; ohne Einträge fehlt die Karte. In der Übersicht über alle Objekte (#700) dieselbe Karte mit den
// Einträgen aller Objekte, jede Zeile mit ihrem Objekt (propertyOverview.ts).
import type { ReactNode } from 'react'
import type { UpcomingDeadlines } from '../types'
import { upcomingIntro, upcomingRows, type UpcomingAction, type UpcomingLevel, type UpcomingRow } from '../upcomingView'
import type { OverviewUpcoming, OverviewUpcomingRow } from '../propertyOverview'
import Card from './Card'
import Term from './Term'

const BADGE: Record<UpcomingLevel, string> = { overdue: 'badge red', open: 'badge', info: 'badge gray' }

type Line = { key: string; row: UpcomingRow; propertyName?: string; note?: ReactNode; onClick: () => void; onDone?: () => void }

function Rows({ scope, until, lines }: { scope: string; until: string; lines: Line[] }) {
  return (
    <Card title="Demnächst fällig">
      <p className="muted">
        {scope}: {upcomingIntro(lines.map((l) => l.row), until)}{' '}
        Gerechnet aus Ihren Angaben; mehr unter <Term id="settlementDeadline">Abrechnungsfrist</Term> und <Term id="objectionDeadline">Einwendungsfrist</Term>.
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {lines.map(({ key, row: r, propertyName, note, onClick, onDone }) => (
          <li key={key} className="flex flex-col items-start gap-1" data-upcoming={key}>
            <div>
              <span className={BADGE[r.level]}>{r.levelText}</span>{' '}
              {propertyName !== undefined && <>{propertyName}:{' '}</>}
              <strong>{r.title}</strong>{' '}
              <span className="muted">{r.when}</span>
            </div>
            <div className="muted">{r.detail}</div>
            <div className="flex flex-wrap gap-2">
              {onDone && r.done && (
                <button type="button" className="btn small secondary" onClick={onDone}>
                  ✓ {r.done.label}<span className="sr-only">: {r.title}</span>
                </button>
              )}
              <button type="button" className="btn small secondary" onClick={onClick}>
                {note ? <span>{r.action.label}{note}</span> : r.action.label}<span className="sr-only">: {r.title}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export default function UpcomingCard({ list, onAction }: { list: UpcomingDeadlines | null; onAction: (action: UpcomingAction) => void }) {
  if (!list) return null
  const rows = upcomingRows(list)
  if (rows.length === 0) return null
  return <Rows scope="Für dieses Objekt" until={list.until} lines={rows.map((row) => ({ key: row.id, row, onClick: () => onAction(row.action), onDone: row.done ? () => { if (row.done) onAction(row.done) } : undefined }))} />
}

// Über alle Objekte: Der Knopf einer Zeile aus einem anderen Objekt wechselt dorthin und sagt es.
export function AllUpcomingCard({ upcoming, currentId, onAction }: { upcoming: OverviewUpcoming | null; currentId: string | undefined; onAction: (row: OverviewUpcomingRow) => void }) {
  if (!upcoming || upcoming.rows.length === 0) return null
  // Ein Termin für alle Objekte (#801, PR 4) steht in jedem Objekt; er öffnet sich im gewählten, ohne Wechsel.
  const forAll = (row: OverviewUpcomingRow): boolean => row.key.startsWith('all:')
  const target = (row: OverviewUpcomingRow): OverviewUpcomingRow => (currentId && (forAll(row) || row.propertyIds?.includes(currentId)) ? { ...row, propertyId: currentId } : row)
  const note = (row: OverviewUpcomingRow): ReactNode => (target(row).propertyId === currentId ? undefined : <> · wechselt zu „{row.propertyName}“</>)
  return (
    <Rows scope="Für alle Objekte" until={upcoming.until}
      lines={upcoming.rows.map((row) => ({ key: row.key, row, propertyName: row.propertyName, note: note(row), onClick: () => onAction(target(row)) }))} />
  )
}
