// Die Tabellen des Berichts „Ergebnis je Mieter“ (#773, seit #1144 über mehrere Objekte): die Übersichten vor den Gruppen, je
// Gruppe die Zeilen mit Summe und bei einem Objekt Guthaben, Nachzahlungen und Saldo. Nur Anzeige; was dasteht, sagt
// tenantResultsView.ts, das Blatt baut `resultsPrint` aus derselben Sicht.
import { fmtEuro } from '../api'
import type { OverviewSums } from '../../../shared/tenantOverview.ts'
import { resultText } from '../settlementOverview'
import { NO_VALUE } from '../tenantOverviewView'
import { blockFoot, blockFootLabel, prepaymentLines, RESULT_SUM_COLUMNS, type ResultsBlock, type ResultsRow, type ResultsSummary, type ResultsView } from '../tenantResultsView'
import { TenantName } from '../tenancyFileContext'
import Table from './Table'

const COLUMNS = 6

function Row({ r }: { r: ResultsRow }) {
  if (!r.settled) {
    return (
      <tr>
        <td><TenantName tenancyId={r.tenancyId} name={r.tenant} propertyId={r.propertyId} /><div className="cell-sub">{r.unit}</div></td>
        <td colSpan={COLUMNS - 1} data-label="">{r.reason}</td>
      </tr>
    )
  }
  return (
    <tr>
      <td><TenantName tenancyId={r.tenancyId} name={r.tenant} propertyId={r.propertyId} /><div className="cell-sub">{r.unit}</div>{r.source !== null && <div className="cell-sub">{r.source}</div>}</td>
      <td data-label="Zeitraum">{r.period}{r.periodNote !== null && <div className="cell-sub">{r.periodNote}</div>}</td>
      <td className="num" data-label="Kosten">{r.costs}</td>
      <td className="num wraps" data-label="Vorauszahlungen">{r.prepayments}{r.prepaymentNote !== null && <div className="cell-sub">{r.prepaymentNote}</div>}</td>
      <td className="num wraps" data-label="Ergebnis"><strong className="nowrap">{r.result}</strong></td>
      <td data-label="Vorauszahlung je Monat">
        {prepaymentLines(r).map((l) => <div key={l}>{l}</div>)}
        {r.notes.map((n) => <div key={n} className="cell-sub">{n}</div>)}
      </td>
    </tr>
  )
}

function Block({ view, b }: { view: ResultsView; b: ResultsBlock }) {
  const name = b.title ?? 'alle Objekte'
  const [costs, prepayments, result] = blockFoot(b)
  return (
    <section className="overview-part" aria-label={name}>
      {b.title !== null && <h3>{b.title}</h3>}
      {b.about !== null && <p className="muted fine">{b.about}</p>}
      {b.remarks.map((x) => <p key={x} className="fine">{x}</p>)}
      {b.empty !== null ? <p>{b.empty}</p> : b.rows.length > 0 && (
        <Table className="stacked" aria-label={`Ergebnis je Mieter, ${name}`}>
          <thead>
            <tr>
              <th scope="col">Mieter und Wohnung</th><th scope="col">Zeitraum</th><th scope="col" className="num">Kosten</th><th scope="col" className="num">Vorauszahlungen</th>
              <th scope="col" className="num">Ergebnis</th><th scope="col">Vorauszahlung je Monat</th>
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => <Row key={r.key} r={r} />)}
            <tr className="subtotal">
              <td>{blockFootLabel(view, b)}</td>
              <td data-label="" />
              <td className="num" data-label="Kosten">{costs}</td>
              <td className="num" data-label="Vorauszahlungen">{prepayments}</td>
              <td className="num wraps" data-label="Ergebnis"><strong className="nowrap">{result}</strong></td>
              <td data-label="" />
            </tr>
          </tbody>
        </Table>
      )}
    </section>
  )
}

function Summary({ s }: { s: ResultsSummary }) {
  const line = (cells: readonly string[], key: string, strong: boolean) => (
    // Ohne eine Abrechnung mit Ergebnis steht die Zeile am Handy in einer (`no-values`, tables.css)
    <tr key={key} className={cells.slice(1).every((c) => c === NO_VALUE) ? 'no-values' : undefined}>{cells.map((c, i) => <td key={i} className={i > 0 ? 'num wraps' : undefined} data-label={i === 0 ? s.first : RESULT_SUM_COLUMNS[i - 1]}><span className={c.includes('€') ? 'nowrap' : undefined}>{strong ? <strong>{c}</strong> : c}</span></td>)}</tr>
  )
  return (
    <Table aria-label={s.title} className="stacked">
      <caption className="text-left text-s text-muted">{s.title}</caption>
      <thead><tr><th scope="col">{s.first}</th>{RESULT_SUM_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>{s.rows.map((r) => line(r.cells, r.key, false))}{line(s.foot, 'summe', true)}</tbody>
    </Table>
  )
}

// Guthaben, Nachzahlung und Saldo eines Objekts; mit Heizkostenabrechnungen je Art und zusammen.
function Sums({ view }: { view: ResultsView }) {
  const { operating, heating, total } = view.total
  const block = (title: string, s: OverviewSums, strong = false) => (
    // Je Block eine eigene Liste: Zwischen `dl` und `dt` darf nur ein `div` stehen, sonst liest ein Vorleser keine Paare
    <dl className="overview-sums-block" key={title}>
      <div className="overview-sum-row"><dt>{title}Summe der Guthaben</dt><dd>{fmtEuro(s.creditCents)}</dd></div>
      <div className="overview-sum-row"><dt>{title}Summe der Nachzahlungen</dt><dd>{fmtEuro(s.backPaymentCents)}</dd></div>
      <div className="overview-sum-row"><dt>{title}Saldo (Guthaben abzüglich Nachzahlungen)</dt><dd>{strong ? <strong>{resultText(s.balanceCents)}</strong> : resultText(s.balanceCents)}</dd></div>
    </dl>
  )
  return <div className="overview-sums">{heating.count > 0 ? <>{block('Betriebskosten: ', operating)}{block('Heizkosten: ', heating)}{block('Zusammen: ', total, true)}</> : block('', total, true)}</div>
}

export default function TenantOverviewTable({ view }: { view: ResultsView }) {
  // Ein Objekt ohne Gruppen steht da wie vor #1144: die Zeilen, darunter die Summen
  const plain = !view.several && view.grouping === 'none'
  return (
    <div className="stack">
      {!plain && view.summaries.map((s) => <Summary key={s.kind} s={s} />)}
      {view.blocks.map((b) => <Block key={b.key} view={view} b={b} />)}
      {plain && view.total.total.count > 0 && <Sums view={view} />}
    </div>
  )
}
