// Das kleine Fenster „Zur Finanzierung zuordnen“ (#1148, Schritt 4): was eine Kostenposition mit einem Darlehen zu tun hat. Geöffnet
// aus dem Bericht „Rendite und Geldfluss“ und aus der Kostenposition. Regeln und Texte in financingForm.ts; gespeichert wird erst
// mit „Speichern“, vorgewählt ist nichts.
import { useCallback, useRef, useState } from 'react'
import { api, errorText, fmtEuro } from '../api'
import { carriedText, DECISION_TEXTS, financingBody, financingToForm, itemYear, receiptOffer, suggestionText, TAX_STAYS, type FinancingField, type FinancingForm } from '../financingForm'
import { withProperty } from '../property'
import { isStale, staleText, type StaleFields } from '../staleRecord'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { FINANCING_LABELS } from '../../../shared/loans.ts'
import type { CostItem, FinancingDecision, ItemFinancing, Loan } from '../../../shared/types.ts'
import Drawer from './Drawer'
import { useFormError, type FormErrors } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import LoadGate from './LoadGate'

const DECISIONS = ['interest', 'other', 'none'] as const satisfies readonly FinancingDecision[]
const FIELDS: StaleFields = { decision: 'Diese Position ist', loanId: 'Darlehen' }
type Loaded = { item: CostItem | null; loans: Loan[]; saved: ItemFinancing | null }

// Exportiert für die Musterseite (pages/Muster.tsx). `offerReceipt: false`: Den Beleg wählt das Formular dahinter selbst.
export function FinancingFields({ form, setForm, item, loans, errors, offerReceipt = true }: {
  form: FinancingForm; setForm: (f: FinancingForm) => void; item: CostItem; loans: readonly Loan[]; errors: FormErrors<FinancingField>; offerReceipt?: boolean
}) {
  const offer = receiptOffer(form, item, loans)
  const suggestion = form.decision === '' ? suggestionText(item) : null
  const year = itemYear(item)
  return (
    <>
      <p className="m-0">{`${item.description || item.category}, ${fmtEuro(item.amountCents)}, ${year}`}</p>
      <Field label="Diese Position ist" required {...(suggestion ? { hint: suggestion } : {})} {...errors.field('decision')}>
        <select value={form.decision} onChange={(e) => setForm({ ...form, decision: e.target.value as FinancingDecision | '', statement: '', receipt: false })}>
          <option value="">Bitte wählen</option>
          {DECISIONS.map((d) => <option key={d} value={d}>{FINANCING_LABELS[d]}</option>)}
        </select>
      </Field>
      {form.decision !== '' && <p className="muted m-0">{DECISION_TEXTS[form.decision]}</p>}
      {(form.decision === 'interest' || form.decision === 'other') && (loans.length === 0
        ? form.decision === 'interest' && <p className="m-0">Für dieses Objekt ist noch kein Darlehen eingetragen. Legen Sie es zuerst unter „Stammdaten“, Reiter „Objekt“, Karte „Darlehen“ an, oder wählen Sie „Andere Finanzierungskosten“.</p>
        : (
          <Field label="Darlehen" required={form.decision === 'interest'} {...(form.decision === 'other' ? { hint: 'Freiwillig.' } : {})} {...errors.field('loanId')}>
            <select value={form.loanId} onChange={(e) => setForm({ ...form, loanId: e.target.value, statement: '', receipt: false })}>
              <option value="">{form.decision === 'interest' ? 'Bitte wählen' : 'Keine Angabe'}</option>
              {loans.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              {form.loanId !== '' && !loans.some((l) => l.id === form.loanId) && <option value={form.loanId}>Darlehen eines anderen Objekts</option>}
            </select>
          </Field>
        ))}
      {offer.statements.length > 0 && (offerReceipt ? (
        <Field label={`Jahresauszug ${year} auch als Beleg der Position`} hint="An der Position hängt noch kein Beleg.">
          <select value={form.statement} onChange={(e) => setForm({ ...form, statement: e.target.value })}>
            <option value="">Nicht übernehmen</option>
            {offer.statements.map((f) => <option key={f.file} value={f.file}>{f.originalName}</option>)}
          </select>
        </Field>
      ) : <p className="muted m-0">{`Den Jahresauszug ${year} können Sie im Formular der Position unter „Beleg“ auswählen.`}</p>)}
      {offer.upwards && (
        <label className="checkline"><input type="checkbox" checked={form.receipt} onChange={(e) => setForm({ ...form, receipt: e.target.checked })} />{`Den Beleg der Position auch als Jahresauszug ${year} beim Darlehen ablegen`}</label>
      )}
      <p className="muted m-0">{TAX_STAYS}</p>
    </>
  )
}

export default function FinancingDrawer({ propertyId, itemId, offerReceipt = true, carried = false, onClose, onSaved }: { propertyId: string; itemId: string; offerReceipt?: boolean; carried?: boolean; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [form, setForm] = useState<FinancingForm>(financingToForm(null))
  const seen = useRef<ItemFinancing | null>(null)
  const errors = useFormError<FinancingField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const load = useCallback(async (signal: AbortSignal) => {
    const [items, loans, all] = await Promise.all([
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }), api<Loan[]>(withProperty('/api/loans', propertyId), { signal }), api<ItemFinancing[]>(withProperty('/api/item-financing', propertyId), { signal }),
    ])
    if (signal.aborted) return
    const saved = all.find((x) => x.costItemId === itemId) ?? null
    seen.current = saved
    setData({ item: items.find((c) => c.id === itemId) ?? null, loans, saved })
    setForm(financingToForm(saved))
  }, [propertyId, itemId])
  const { state, retry } = useLoad(load)
  const url = withProperty(`/api/costItems/${itemId}/financing`, propertyId)
  const failed = (e: unknown) => {
    errors.show(staleText(e, seen.current, FIELDS) ?? errorText(e))
    if (isStale(e)) retry()
  }
  async function save() {
    if (!data?.item) return
    const checked = financingBody(form, data.item, data.loans)
    if ('problems' in checked) { errors.report(checked.problems); return }
    errors.clear()
    try {
      await api(url, { method: 'PUT', body: JSON.stringify({ ...checked.body, ifUnchanged: seen.current ?? {} }) })
      toast('Zuordnung gespeichert.')
      onSaved()
    } catch (e) { failed(e) }
  }
  async function remove() {
    if (!(await confirm({ title: 'Zuordnung entfernen?', message: 'Der Bericht richtet sich dann wieder nach der Beschreibung der Position. Position und Belege bleiben.', confirmLabel: 'Entfernen', danger: true }))) return
    try {
      await api(url, { method: 'DELETE' })
      toast('Zuordnung entfernt.')
      onSaved()
    } catch (e) { failed(e) }
  }
  const ready = data?.item != null
  return (
    <Drawer open title="Zur Finanzierung zuordnen" width={560} onClose={onClose} value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(save)}
      actions={<button type="button" className="btn" disabled={saving.busy || !ready} onClick={() => void saving.run(save)}>Speichern</button>}
      remove={data?.saved ? { onRemove: () => void saving.run(remove), label: 'Zuordnung entfernen …' } : undefined}>
      <LoadGate state={state} retry={retry} what="die Position">
        <div className="stack">
          {data && (data.item
            ? <>{carried && <p className="m-0">{carriedText(data.item)}</p>}<FinancingFields form={form} setForm={setForm} item={data.item} loans={data.loans} errors={errors} offerReceipt={offerReceipt} /></>
            : <p className="m-0">Diese Kostenposition gibt es nicht mehr. Bitte laden Sie die Seite neu.</p>)}
        </div>
      </LoadGate>
    </Drawer>
  )
}
