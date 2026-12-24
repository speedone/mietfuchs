// Seitenfenster „Zahlungen einlesen“ (#1024): was am gemeinsamen Fenster (TableImportDrawer.tsx) den Zahlungen eigen ist.
import { PAYMENT_IMPORT_COLUMNS, PAYMENT_IMPORT_LABELS, type PaymentImportColumn, type PaymentImportPreview, type PaymentImportQuestion, type PaymentImportRow } from '../../../shared/paymentImport.ts'
import { fmtDate, fmtEuro } from '../api'
import { PAYMENT_WORDS, paymentQuestionLabel } from '../paymentImportView'
import ImportRowText from './ImportRowText'
import TableImportDrawer from './TableImportDrawer'

const INTRO = 'Lesen Sie Mieten, Kautionen und Zahlungen aus Abrechnungen aus einer CSV-Datei ein, je Zeile eine Zahlung. Sie sehen zuerst, was mit jeder Zeile geschieht. Passt ein Name nicht eindeutig zu einem Mietverhältnis, fragt Mietfuchs nach.'

export default function PaymentImportDrawer(props: { propertyId: string | undefined; onClose: () => void; onDone: (message: string, rejected: string | null) => void }) {
  return (
    <TableImportDrawer<PaymentImportColumn, PaymentImportQuestion['field'], PaymentImportRow> {...props} path="payments" title="Zahlungen einlesen" fileLabel="CSV-Datei mit Zahlungen" tableLabel="Vorschau der Zahlungen" intro={INTRO}
      words={PAYMENT_WORDS} questionLabel={paymentQuestionLabel} targets={() => PAYMENT_IMPORT_COLUMNS} remark={(p) => (p as PaymentImportPreview).remark}
      cells={[
        { label: 'Datum', cell: (r) => (r.date === null ? '-' : fmtDate(r.date)) },
        { label: 'In der Tabelle', cell: (r) => <ImportRowText row={r} /> },
        { label: 'Mietverhältnis und Art', cell: (r) => (
          <>
            <p className="m-0">{r.tenancy ?? '-'}</p>
            {r.type && <p className="m-0">{PAYMENT_IMPORT_LABELS[r.type]}{r.month && ` für ${r.month}`}</p>}
          </>
        ) },
        { label: 'Betrag', numeric: true, cell: (r) => (r.amountCents === null ? '-' : fmtEuro(r.amountCents)) },
      ]} />
  )
}
