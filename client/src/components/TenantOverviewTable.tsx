// Die Tabelle der Übersicht „Ergebnis je Mieter“ (#773), im Seitenfenster und im Druck dieselbe: je Objekt eine Gruppe mit
// Zeilen und Summe, über mehrere Objekte eine Gesamtsumme. Nur Anzeige; die Texte baut tenantOverviewView.ts.
import Table from './Table'
import { softBreak } from '../softBreak'
import { NO_VALUE, type OverviewView, type PartView, type RowView, type SplitSumsView } from '../tenantOverviewView'

const COLUMNS = 6
// #791: Im Druck ist die Spalte schmaler als das Wort, und eine Tabelle mit fester Spaltenbreite ließ es in die nächste
// Spalte ragen. Eine weiche Trennstelle (U+00AD) erlaubt „Voraus-/zahlungen“, sonst steht das Wort unverändert.
const PREPAYMENTS_HEAD = 'Voraus\u00adzahlungen'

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
      <td>{softBreak(r.tenant)}<div className="cell-sub">{softBreak(r.unit)}</div>{r.source !== null && <div className="cell-sub">{softBreak(r.source)}</div>}</td>
      <td data-label="Zeitraum">{r.period}{r.periodNote !== null && <div className="cell-sub">{r.periodNote}</div>}</td>
      <td className="num" data-label="Kosten">{r.costs}</td>
      <td className="num wraps" data-label="Vorauszahlungen">{r.prepayments}{r.prepaymentNote !== null && <div className="cell-sub">{r.prepaymentNote}</div>}</td>
      <td className="num wraps" data-label="Ergebnis"><strong>{r.result}</strong></td>
      <td data-label="Vorauszahlung je Monat">
        {r.before !== NO_VALUE && <div>bisher {r.before}</div>}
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
      {p.deviation !== null && <p className="fine">{p.deviation}</p>}
      {p.problems.map((x) => <p key={x} className="fine"><strong>Nicht lesbar:</strong> {softBreak(x)}</p>)}
      {p.empty !== null ? <p>{p.empty}</p> : p.rows.length > 0 && (
        <Table className="stacked print-compact" aria-label={`Ergebnis je Mieter, ${p.propertyName}`}>
          <thead>
            <tr>
              <th scope="col">Mieter und Wohnung</th><th scope="col">Zeitraum</th><th scope="col" className="num">Kosten</th><th scope="col" className="num">{PREPAYMENTS_HEAD}</th>
              <th scope="col" className="num">Ergebnis</th><th scope="col">Vorauszahlung je Monat</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => <Row key={r.key} r={r} />)}
            <tr className="subtotal">
              <td>{softBreak(grouped ? `Zwischensumme ${p.propertyName}` : 'Summe')} ({p.sums.count} {p.sums.count === 1 ? 'Abrechnung' : 'Abrechnungen'})</td>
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

// Guthaben, Nachzahlung und Saldo; mit Heizkostenabrechnungen je Art und zusammen.
function Sums({ sums, grouped }: { sums: SplitSumsView; grouped: boolean }) {
  const all = grouped ? ', alle Objekte' : ''
  const block = (title: string, s: { credit: string; backPayment: string; balance: string }, strong = false) => (
    <div className="overview-sums-block" key={title}>
      <div className="overview-sum-row"><dt>{title}: Summe der Guthaben</dt><dd>{s.credit}</dd></div>
      <div className="overview-sum-row"><dt>{title}: Summe der Nachzahlungen</dt><dd>{s.backPayment}</dd></div>
      <div className="overview-sum-row"><dt>{title}: Saldo (Guthaben abzüglich Nachzahlungen)</dt><dd>{strong ? <strong>{s.balance}</strong> : s.balance}</dd></div>
    </div>
  )
  if (sums.operating && sums.heating) {
    return <dl className="overview-sums">{block(`Betriebskosten${all}`, sums.operating)}{block(`Heizkosten${all}`, sums.heating)}{block(`Zusammen${all}`, sums, true)}</dl>
  }
  return (
    <dl className="overview-sums">
      <div className="overview-sum-row"><dt>{grouped ? 'Summe der Guthaben, alle Objekte' : 'Summe der Guthaben'}</dt><dd>{sums.credit}</dd></div>
      <div className="overview-sum-row"><dt>{grouped ? 'Summe der Nachzahlungen, alle Objekte' : 'Summe der Nachzahlungen'}</dt><dd>{sums.backPayment}</dd></div>
      <div className="overview-sum-row"><dt>{grouped ? 'Gesamtsumme, alle Objekte (Guthaben abzüglich Nachzahlungen)' : 'Saldo (Guthaben abzüglich Nachzahlungen)'}</dt><dd><strong>{sums.balance}</strong></dd></div>
    </dl>
  )
}

export default function TenantOverviewTable({ view }: { view: OverviewView }) {
  return (
    <div>
      {view.parts.map((p) => <Part key={p.key} p={p} grouped={view.grouped} />)}
      <Sums sums={view.sums} grouped={view.grouped} />
    </div>
  )
}
