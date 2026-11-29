// Die Tabelle der Übersicht „Ergebnis je Mieter“ (#773), im Seitenfenster und im Druck dieselbe: je Objekt eine Gruppe mit
// Zeilen und Summe, über mehrere Objekte eine Gesamtsumme. Nur Anzeige; die Texte baut tenantOverviewView.ts.
import Table from './Table'
import { softBreak } from '../softBreak'
import { NO_VALUE, type OverviewView, type PartView, type RowView } from '../tenantOverviewView'

const COLUMNS = 6

function Row({ r }: { r: RowView }) {
  if (!r.settled) {
    return (
      <tr>
        <td>{softBreak(r.tenant)}<div className="cell-sub">{softBreak(r.unit)}</div></td>
        <td colSpan={COLUMNS - 1} data-label="">{softBreak(r.reason)}</td>
      </tr>
    )
  }
  return (
    <tr>
      <td>{softBreak(r.tenant)}<div className="cell-sub">{softBreak(r.unit)}</div></td>
      <td data-label="Zeitraum">{r.period}</td>
      <td className="num" data-label="Kosten">{r.costs}</td>
      <td className="num" data-label="Vorauszahlungen">{r.prepayments}</td>
      <td className="num wraps" data-label="Ergebnis"><strong>{r.result}</strong></td>
      <td className="num wraps" data-label="Vorauszahlung je Monat">
        <div>bisher {r.before}</div>
        {r.next !== NO_VALUE && <div>neu {r.next}{r.from !== NO_VALUE ? ` ab ${r.from}` : ''}</div>}
        {r.change !== NO_VALUE && <div>{r.change}</div>}
        {r.notes.map((n) => <div key={n} className="cell-sub">{softBreak(n)}</div>)}
      </td>
    </tr>
  )
}

function Part({ p, grouped }: { p: PartView; grouped: boolean }) {
  return (
    <section className="overview-part">
      <h3>{softBreak(p.propertyName)}</h3>
      <p className="muted fine">{[p.periodText, p.stand].filter((x) => x !== '').join(' · ')}</p>
      {p.empty !== null ? <p>{p.empty}</p> : (
        <Table className="stacked print-compact" aria-label={`Ergebnis je Mieter, ${p.propertyName}`}>
          <thead>
            <tr>
              <th scope="col">Mieter und Wohnung</th><th scope="col">Zeitraum</th><th scope="col" className="num">Kosten</th><th scope="col" className="num">Vorauszahlungen</th>
              <th scope="col" className="num">Ergebnis</th><th scope="col" className="num">Vorauszahlung je Monat</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => <Row key={r.key} r={r} />)}
            <tr className="subtotal">
              <td>{grouped ? `Zwischensumme ${p.propertyName}` : 'Summe'} ({p.sums.count} {p.sums.count === 1 ? 'Abrechnung' : 'Abrechnungen'})</td>
              <td data-label="" />
              <td className="num" data-label="Kosten">{p.sums.costs}</td>
              <td className="num" data-label="Vorauszahlungen">{p.sums.prepayments}</td>
              <td className="num wraps" data-label="Ergebnis"><strong>{p.sums.balance}</strong></td>
              <td data-label="" />
            </tr>
          </tbody>
        </Table>
      )}
    </section>
  )
}

export default function TenantOverviewTable({ view }: { view: OverviewView }) {
  return (
    <div>
      {view.parts.map((p) => <Part key={p.key} p={p} grouped={view.grouped} />)}
      <dl className="overview-sums">
        <div><dt>{view.grouped ? 'Summe der Guthaben, alle Objekte' : 'Summe der Guthaben'}</dt><dd>{view.sums.credit}</dd></div>
        <div><dt>{view.grouped ? 'Summe der Nachzahlungen, alle Objekte' : 'Summe der Nachzahlungen'}</dt><dd>{view.sums.backPayment}</dd></div>
        <div><dt>{view.grouped ? 'Gesamtsumme, alle Objekte (Guthaben abzüglich Nachzahlungen)' : 'Saldo (Guthaben abzüglich Nachzahlungen)'}</dt><dd><strong>{view.sums.balance}</strong></dd></div>
      </dl>
    </div>
  )
}
