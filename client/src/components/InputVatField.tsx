// Enthaltene Umsatzsteuer und Rechnungsdatum an der Kostenposition (#316, Plan S1-4.3). Logik in inputVatForm.ts; der
// Baustein rendert nur und speichert nichts selbst. Erscheinen lässt ihn die Seite (`showsInputVat`): nur im Objekt mit
// einem Mietverhältnis mit Umsatzsteuer im Zeitraum der Position oder mit gespeicherter Angabe.
import type { CostKey } from '../types'
import {
  INPUT_VAT_CHOICE_OPTIONS, INPUT_VAT_HINT, INPUT_VAT_LABEL, INVOICE_DATE_LABEL, municipalAsk, MUNICIPAL_ASK, presetNone, rateButtons,
  type InputVatForm,
} from '../inputVatForm'
import Field from './Field'

type FieldProps = { id?: string; error?: string; onFix?: () => void }
type Props = {
  form: InputVatForm
  onChange: (next: InputVatForm) => void
  category: string
  costKey: CostKey | ''
  serviceTo: string | null
  periodTo: string
  field?: FieldProps
}

export default function InputVatField({ form, onChange, category, costKey, serviceTo, periodTo, field = {} }: Props) {
  const set = (patch: Partial<InputVatForm>) => onChange({ ...form, ...patch })
  const buttons = rateButtons(category, { invoiceDate: form.invoiceDate, serviceTo, periodTo })
  // Ein gespeicherter Satz, den die Knöpfe heute nicht nennen (Rechnung aus 2020 mit 16 %), steht trotzdem zur Wahl.
  const rates = [...buttons.map((b) => b.rate), ...(form.rate !== null && !buttons.some((b) => b.rate === form.rate) ? [form.rate] : [])]
  const partRates = [...new Set([...buttons.map((b) => b.rate), ...form.parts.map((p) => p.rate)])]
  const suggestNone = form.choice === '' && presetNone({ category, key: costKey })
  return (
    <div className="field-group basis-full">
      <div className="row">
        <Field label={INPUT_VAT_LABEL} width="m" hint={municipalAsk(category) ? MUNICIPAL_ASK : INPUT_VAT_HINT} {...field}>
          <select value={form.choice} onChange={(e) => {
            const choice = INPUT_VAT_CHOICE_OPTIONS.find((o) => o.value === e.target.value)?.value ?? form.choice
            set({ choice, ...(choice === 'parts' && form.parts.length === 0 ? { parts: buttons.map((b) => ({ rate: b.rate, net: '' })) } : {}) })
          }}>
            {INPUT_VAT_CHOICE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {form.choice === 'rate' && (
          <Field label="Satz" width="s">
            <select value={form.rate === null ? '' : String(form.rate)} onChange={(e) => set({ rate: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">Bitte wählen</option>
              {rates.map((r) => <option key={r} value={String(r)}>{buttons.find((b) => b.rate === r)?.label ?? `${r} % herausrechnen`}</option>)}
            </select>
          </Field>
        )}
        {form.choice === 'amount' && (
          <Field label="Umsatzsteuer €" width="s">
            <input value={form.amount} inputMode="decimal" onChange={(e) => set({ amount: e.target.value })} placeholder="z. B. 38,00" />
          </Field>
        )}
        <Field label={INVOICE_DATE_LABEL} width="s">
          <input type="date" value={form.invoiceDate} onChange={(e) => set({ invoiceDate: e.target.value })} />
        </Field>
      </div>
      {suggestNone && (
        <div className="row">
          {/* Spezifikation 6.1 (E13): Grundsteuer, Versicherung und Gemeinschaftsabrechnung gelten ohne Angabe als 0. */}
          <span className="muted">Ohne Angabe rechnet Mietfuchs bei dieser Position mit „keine“.</span>
          <button type="button" className="btn small secondary" onClick={() => set({ choice: 'none' })}>keine übernehmen</button>
        </div>
      )}
      {form.choice === 'parts' && form.parts.map((p, i) => (
        <div className="row" key={i}>
          <Field label="Netto €" width="s">
            <input value={p.net} inputMode="decimal" onChange={(e) => set({ parts: form.parts.map((x, k) => (k === i ? { ...x, net: e.target.value } : x)) })} />
          </Field>
          <Field label="Satz" width="s">
            <select value={String(p.rate)} onChange={(e) => set({ parts: form.parts.map((x, k) => (k === i ? { ...x, rate: Number(e.target.value) } : x)) })}>
              {partRates.map((r) => <option key={r} value={String(r)}>{r} %</option>)}
            </select>
          </Field>
          <button type="button" className="icon-btn danger" title="Teilbetrag entfernen" aria-label="Teilbetrag entfernen" onClick={() => set({ parts: form.parts.filter((_, k) => k !== i) })}>🗑</button>
        </div>
      ))}
      {form.choice === 'parts' && (
        <button type="button" className="btn small secondary field-add" onClick={() => set({ parts: [...form.parts, { rate: buttons[0]?.rate ?? 19, net: '' }] })}>+ weiterer Teilbetrag</button>
      )}
    </div>
  )
}
