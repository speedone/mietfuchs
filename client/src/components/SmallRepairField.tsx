// Kleinreparatur des Mieters an einer Kostenposition „Nicht umlagefähig“ (#982): Mieter, Tag der Reparatur, Tag der
// Zahlung und die Vorschau, was der Mieter davon trägt und was bis zur Jahresgrenze bleibt. Regeln in smallRepairForm.ts.
import { useEffect, useState } from 'react'
import { api } from '../api'
import { withProperty } from '../property'
import Field from './Field'
import Term from './Term'
import { NoticeBox } from './Notice'
import type { SmallRepairOverviewRow } from '../../../shared/smallRepair.ts'
import { yearOfRepair } from '../../../shared/smallRepair.ts'
import { parseEuro } from '../api'
import {
  SMALL_REPAIR_LABEL, showsSmallRepair, smallRepairDoubleNote, smallRepairPaidNote, smallRepairPreview, smallRepairPreviewText, smallRepairTenancyOptions, withPaidDefault, SMALL_REPAIR_PAID_HINT,
  type SmallRepairAssignForm,
} from '../smallRepairForm'
import type { Tenancy, Unit } from '../types'

type Props = {
  category: string
  value: SmallRepairAssignForm
  onChange: (next: SmallRepairAssignForm) => void
  units: readonly Pick<Unit, 'id' | 'name'>[]
  tenancies: readonly Tenancy[] | undefined
  propertyId: string | undefined
  itemId: string | null
  amount: string
  // Steuer aus dem Formular und alle Einheiten des Objekts (Art am Tag, Wohnung eines Zimmers): Vorschau wie der Server.
  inputVatCents?: number | null
  allUnits?: readonly Unit[]
  description: string
  error?: string
  onFix?: () => void
}

export default function SmallRepairField({ category, value, onChange, units, tenancies, propertyId, itemId, amount, inputVatCents, allUnits, description, error, onFix }: Props) {
  const options = smallRepairTenancyOptions(units, tenancies, value.tenancyId)
  const year = /^\d{4}-\d{2}-\d{2}$/.test(value.repairedOn) ? yearOfRepair(value.repairedOn) : null
  const [rows, setRows] = useState<{ year: number; rows: SmallRepairOverviewRow[] } | null>(null)
  const shown = showsSmallRepair(category, options, value)
  useEffect(() => {
    if (!shown || year === null || value.tenancyId === '') return
    const ctrl = new AbortController()
    api<{ year: number; rows: SmallRepairOverviewRow[] }>(withProperty(`/api/small-repairs?year=${year}`, propertyId), { signal: ctrl.signal })
      .then((r) => { if (!ctrl.signal.aborted) setRows(r) })
      .catch(() => { if (!ctrl.signal.aborted) setRows(null) })
    return () => ctrl.abort()
  }, [shown, year, value.tenancyId, propertyId])
  if (!shown) return null
  const tenancy = tenancies?.find((t) => t.id === value.tenancyId)
  const row = rows !== null && rows.year === year ? rows.rows.find((r) => r.tenancyId === value.tenancyId) : undefined
  const unit = tenancy ? allUnits?.find((u) => u.id === tenancy.unitId) : undefined
  const parent = unit?.parentUnitId ? allUnits?.find((u) => u.id === unit.parentUnitId) : undefined
  const preview = year === null ? null : smallRepairPreview(value, itemId, parseEuro(amount), description, tenancy, row, { inputVatCents: inputVatCents ?? null, ...(unit ? { unit } : {}), ...(parent ? { parent } : {}) })
  const share = preview?.line.tenantCents ?? null
  const paidNote = smallRepairPaidNote(value.paid, value.paidOn, share)
  const doubleNote = value.paidOn === '' ? null : smallRepairDoubleNote(row, itemId)
  return (
    <fieldset className="field basis-full">
      <legend className="field-legend">{SMALL_REPAIR_LABEL} (<Term id="smallRepairClause">Kleinreparaturklausel</Term>)</legend>
      <div className="field-grid">
        <Field label="Mieter" error={error} onFix={onFix}>
          <select value={value.tenancyId} onChange={(e) => onChange({ ...value, tenancyId: options.find((o) => o.value === e.target.value)?.value ?? '' })}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {value.tenancyId !== '' && (
          <>
            <Field label="Tag der Reparatur" required hint="Zählt für das Jahr der Jahresgrenze.">
              <input type="date" value={value.repairedOn} onChange={(e) => onChange({ ...value, repairedOn: e.target.value })} />
            </Field>
            <Field label="Vom Mieter bezahlt am (optional)" hint={SMALL_REPAIR_PAID_HINT}>
              <input type="date" value={value.paidOn} onChange={(e) => onChange(withPaidDefault(value, { ...value, paidOn: e.target.value }, share))} />
            </Field>
            {value.paidOn !== '' && (
              <Field label="Gezahlter Betrag" required hint="Vorbelegt mit dem Anteil des Mieters; bei einer Teilzahlung den gezahlten Betrag." notice={paidNote ?? undefined}>
                <input inputMode="decimal" value={value.paid} placeholder="z. B. 60,00" onChange={(e) => onChange({ ...value, paid: e.target.value })} />
              </Field>
            )}
          </>
        )}
      </div>
      {preview !== null && year !== null && <div className="muted">{smallRepairPreviewText(preview, year)}</div>}
      {doubleNote !== null && <NoticeBox level="warning" title="Zahlung doppelt erfasst?">{doubleNote}</NoticeBox>}
    </fieldset>
  )
}
