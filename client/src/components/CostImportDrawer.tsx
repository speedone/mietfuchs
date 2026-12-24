// Seitenfenster „Kosten einlesen“ (#1024): was am gemeinsamen Fenster (TableImportDrawer.tsx) den Kosten eigen ist.
import { COST_IMPORT_COLUMNS, type CostImportColumn, type CostImportPreview, type CostImportQuestion, type CostImportRow } from '../../../shared/costImport.ts'
import { fmtEuro } from '../api'
import { COST_WORDS, questionLabel } from '../costImportView'
import { KEY_LABELS } from '../types'
import ImportRowText from './ImportRowText'
import TableImportDrawer from './TableImportDrawer'

const INTRO = 'Lesen Sie Ihre Rechnungen und Kosten aus einer CSV-Datei ein, je Zeile eine. Sie sehen zuerst, was mit jeder Zeile geschieht. Was schon erfasst ist, bleibt, wie es ist, und abgeschlossene Abrechnungen ändern sich nicht.'

export default function CostImportDrawer(props: { propertyId: string | undefined; onClose: () => void; onDone: (message: string, rejected: string | null) => void }) {
  return (
    <TableImportDrawer<CostImportColumn, CostImportQuestion['field'], CostImportRow> {...props} path="costs" title="Kosten einlesen" fileLabel="CSV-Datei mit Kosten" tableLabel="Vorschau der Kosten" intro={INTRO}
      words={COST_WORDS} questionLabel={questionLabel} targets={(p) => COST_IMPORT_COLUMNS.filter((c) => c.id !== 'inputVat' || (p as CostImportPreview).vat)}
      cells={[
        { label: 'Rechnung', cell: (r) => <ImportRowText row={r} /> },
        { label: 'Kostenart und Zeitraum', cell: (r) => (
          <>
            <p className="m-0">{r.category ?? '-'}</p>
            {r.periods.map((p) => <p key={p.label} className="m-0">{`Abrechnung ${p.label}${r.periods.length > 1 ? `: ${fmtEuro(p.amountCents)}` : ''}`}</p>)}
            {r.key && <p className="muted m-0">{KEY_LABELS[r.key]}</p>}
          </>
        ) },
        { label: 'Betrag', numeric: true, cell: (r) => (r.amountCents === null ? '-' : fmtEuro(r.amountCents)) },
      ]} />
  )
}
