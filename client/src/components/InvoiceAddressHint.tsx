// Unter „Anschrift“ am Dienstleister (#1277): was seine E-Rechnungen nennen, zum Eintragen. Steht im Feld schon etwas, bleibt
// es, und der Vorschlag erscheint nicht.
import { suggestionText } from '../../../shared/contractorAddress.ts'
import { addressesOf } from '../contractorTake'
import { useInvoiceAddresses } from '../useInvoiceAddresses'

export default function InvoiceAddressHint({ nameKey, onTake }: { nameKey: string; onTake: (address: string) => void }) {
  const { invoices, fromPdf, pending } = useInvoiceAddresses(nameKey)
  const found = addressesOf(invoices, fromPdf).get(nameKey)
  if (pending > 0) return <p className="muted m-0" role="status">Mietfuchs sucht die Anschrift in den E-Rechnungen …</p>
  if (!found) return null
  return (
    <div className="row center" role="status">
      <span>{found.address} <span className="muted">{suggestionText(nameKey, found)}</span></span>
      <button type="button" className="btn small secondary" onClick={() => onTake(found.address)}>Eintragen<span className="sr-only">{`: ${found.address}`}</span></button>
    </div>
  )
}
