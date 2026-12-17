// Beträge auf netto umstellen (#316, Plan S1-4.4, Spezifikation 15.11): Vorschau je Staffel (bisher, netto, Umsatzsteuer)
// und „Speichern“, das den Umstieg mit `PUT /api/tenancies/:id/vat-convert` bestätigt (eine Gruppe im Verlauf). Eigenes
// Fenster statt eines Teils des Formulars „Mietverhältnis“: Der Umstieg schreibt die Staffeln, die das Formular zeigt, und
// ein offenes Formular hielte danach einen überholten Stand. Gerechnet wird in shared/vatConvert.ts wie in der Route.
import { api, errorText, fmtEuro } from '../api'
import { withProperty } from '../property'
import type { Tenancy } from '../types'
import { monthLabel } from '../monthText'
import { useSaving } from '../useSaving'
import { convertPreview } from '../vatConvert'
import type { ConvertContext } from '../../../shared/vatConvert.ts'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { NoticeBox } from './Notice'
import Table from './Table'
import { useToast } from './feedback'

export default function VatConvertDrawer({ tenancy, context, propertyId, onClose, onSaved }: {
  tenancy: Tenancy
  // Wo die Option gilt (Art der Einheit, Status, Antwort je Jahr), wie in der Route (`conversionContext`).
  context: ConvertContext
  propertyId: string | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const found = convertPreview(tenancy, context)
  const preview = found === null || 'refused' in found ? null : found
  const errors = useFormError()
  const saving = useSaving()
  const toast = useToast()
  const save = () => saving.run(async () => {
    if (preview === null) return onClose()
    try {
      await api(withProperty(`/api/tenancies/${tenancy.id}/vat-convert`, propertyId), { method: 'PUT', body: JSON.stringify({ from: preview.from }) })
    } catch (e) {
      errors.show(errorText(e))
      return
    }
    await onSaved()
    toast(`Beträge von „${tenancy.tenantName}“ ab ${monthLabel(preview.from)} auf netto umgestellt.`)
    onClose()
  })
  return (
    <Drawer open title="Beträge auf netto umstellen" subtitle={tenancy.tenantName} width={640} onClose={onClose} onSubmit={() => void save()}
      value={tenancy.id} busy={saving.busy} errors={errors}
      cancelLabel={preview === null ? 'Schließen' : 'Abbrechen'}
      actions={preview === null ? undefined : <button className="btn" onClick={() => void save()}>Auf netto umstellen</button>}>
      {found !== null && 'refused' in found ? (
        <>
          <p>Umstellen lässt sich hier nichts: In keinem Monat dieser Stufe berechnet Mietfuchs Umsatzsteuer.</p>
          <ul>{found.skipped.map((r) => <li key={r.from}>{r.text}</li>)}</ul>
        </>
      ) : preview === null ? <p>Bei diesem Mietverhältnis ist nichts umzustellen.</p> : (
        <>
          <p>
            Laut Ihren Angaben kommt die Umsatzsteuer ab {monthLabel(preview.from)} zur Miete hinzu, die Beträge sind aber noch
            einschließlich Umsatzsteuer erfasst. Nach dem Speichern stehen ab {monthLabel(preview.from)}
            {preview.until === null ? '' : ` bis vor ${monthLabel(preview.until)}`} die Nettobeträge in den Staffeln, Mietfuchs
            rechnet die Umsatzsteuer hinzu, und der Mieter zahlt so viel wie bisher. Frühere Monate und abgeschlossene
            Abrechnungen bleiben, wie sie sind; zurücknehmen lässt sich der Schritt im Verlauf.
          </p>
          <Table className="stacked">
            <thead>
              <tr><th scope="col">Staffel</th><th scope="col">Ab</th><th scope="col" className="num">Bisher</th><th scope="col" className="num">Netto</th><th scope="col" className="num">Umsatzsteuer</th></tr>
            </thead>
            <tbody>
              {preview.rows.map((r) => (
                <tr key={`${r.label}-${r.from}`}>
                  <td data-label="Staffel">{r.label}</td>
                  <td data-label="Ab">{monthLabel(r.from)}</td>
                  <td data-label="Bisher" className="num">{fmtEuro(r.grossCents)}</td>
                  <td data-label="Netto" className="num">{fmtEuro(r.netCents)}</td>
                  <td data-label="Umsatzsteuer" className="num">{fmtEuro(r.vatCents)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {preview.skipped.length > 0 && (
            <NoticeBox level="info" title="Nicht umgestellt">
              <ul>{preview.skipped.map((r) => <li key={r.from}>{r.text}</li>)}</ul>
            </NoticeBox>
          )}
          {preview.offText !== null && <NoticeBox level="warning" title="Rundung geht nicht auf">{preview.offText}</NoticeBox>}
        </>
      )}
    </Drawer>
  )
}
