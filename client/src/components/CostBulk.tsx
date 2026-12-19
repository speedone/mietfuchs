// Mehrere Kostenpositionen gemeinsam (#1012): die Leiste mit den Aktionen für die Auswahl (nur, solange etwas ausgewählt
// ist; Aussehen wie `BulkBar` im Eingang) und das Seitenfenster „Ausgewählte Positionen ändern“. Regeln und Texte in
// costSelection.ts; was geschieht, entscheidet die Seite (pages/Kosten.tsx).
import { useId, useState } from 'react'
import type { FormErrors } from './ErrorSummary'
import Drawer from './Drawer'
import Field from './Field'
import { BULK_KEY_OPTIONS, keyPlan, planSkipText, selectedPositionsText, taxYearPlan, type BulkPlan } from '../costSelection'
import type { CostItem, PeriodKey } from '../types'
import type { BulkChange, BulkKey, YearSpan } from '../../../shared/costBulk.ts'

export function CostBulkBar({ count, years, busy, blocked, onKey, onTaxYear, onDelete, onClear }: {
  count: number
  // Warum die Aktionen gesperrt sind (die Abrechnung des Zeitraums ist abgeschlossen), oder null
  blocked: string | null
  // Nur bei einem Zeitraum über zwei Kalenderjahre gibt es ein Jahr der Zahlung
  years: boolean
  busy: boolean
  onKey: () => void
  onTaxYear: () => void
  onDelete: () => void
  onClear: () => void
}) {
  const reasonId = useId()
  const off = busy || blocked !== null
  const why = blocked !== null ? reasonId : undefined
  return (
    <div className="sticky-bar flex-wrap no-print" role="group" aria-label="Aktionen für die ausgewählten Positionen">
      <strong>{selectedPositionsText(count)}</strong>
      <div className="grow" />
      <button type="button" className="btn secondary" disabled={off} aria-describedby={why} onClick={onKey}>Umlageschlüssel ändern …</button>
      {years && <button type="button" className="btn secondary" disabled={off} aria-describedby={why} onClick={onTaxYear}>Jahr der Zahlung ändern …</button>}
      {blocked !== null && <span id={reasonId} className="muted">{blocked}</span>}
      <button type="button" className="btn ghost" onClick={onClear}>Auswahl aufheben</button>
      <button type="button" className="btn ghost danger-ghost" disabled={off} aria-describedby={why} onClick={onDelete}>Löschen …</button>
    </div>
  )
}

export type BulkMode = 'key' | 'taxYear'

export function CostBulkDrawer({ mode, selected, all, pageKey, span, keyNotices, busy, errors, onClose, onApply }: {
  mode: BulkMode
  selected: readonly CostItem[]
  // Alle Positionen der Seite (eine Stromrechnung mit Abzug erkennt man nur an ihm)
  all: readonly CostItem[]
  pageKey: PeriodKey
  span: YearSpan | null
  // Der Hinweis zum vereinbarten Schlüssel (`keyChangeNotice`) je Position für den gewählten Schlüssel, gleiche Sätze einmal
  keyNotices: (items: readonly CostItem[], key: BulkKey) => string[]
  busy: boolean
  // Eine Ablehnung des Servers steht im Fenster (die Seite dahinter ist verdeckt, Durchsicht M1)
  errors: FormErrors
  onClose: () => void
  onApply: (change: BulkChange, items: CostItem[]) => void
}) {
  const [key, setKey] = useState<BulkKey | ''>('')
  const [year, setYear] = useState('')
  const plan: BulkPlan | null = mode === 'key'
    ? (key === '' ? null : keyPlan(selected, all, key))
    : (year === '' || span === null ? null : taxYearPlan(selected, pageKey, span, Number(year)))
  const change: BulkChange | null = mode === 'key' ? (key === '' ? null : { key }) : (year === '' ? null : { taxYear: Number(year) })
  const n = plan?.change.length ?? 0
  const notices = mode === 'key' && key !== '' && plan ? keyNotices(plan.change, key) : []
  const apply = () => { if (plan && change && n > 0) onApply(change, plan.change) }
  return (
    <Drawer open title="Ausgewählte Positionen ändern" subtitle={selectedPositionsText(selected.length)} onClose={onClose} value={{ key, year }} busy={busy} errors={errors}
      onSubmit={apply}
      actions={<button type="button" className="btn" disabled={busy || n === 0} onClick={apply}>Speichern</button>}>
      {mode === 'key' ? (
        <Field label="Umlageschlüssel" hint="Gemeinsam lassen sich nur die Schlüssel ohne weitere Angaben setzen; die übrigen ändern Sie im Fenster „Bearbeiten“ der Position.">
          <select value={key} onChange={(e) => setKey(e.target.value as BulkKey | '')}>
            <option value="">Bitte wählen</option>
            {BULK_KEY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      ) : (
        <Field label="Jahr der Zahlung (Steuer)" hint="Das Jahr, in dem die Rechnung bezahlt wurde (§ 11 Abs. 2 EStG). Ein Zahlungsdatum an der Position geht vor.">
          <select value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">Bitte wählen</option>
            {span && [span.startYear, span.endYear].map((y) => <option key={y} value={String(y)}>{y}</option>)}
          </select>
        </Field>
      )}
      {/* Immer eingehängt, damit Vorleser den Satz hören, sobald er erscheint */}
      <div role="status">
        {plan && <p>{n === 0 ? 'Keine der ausgewählten Positionen lässt sich so ändern.' : `Geändert ${n === 1 ? 'wird 1 Position' : `werden ${n} Positionen`}.`}</p>}
        {plan && plan.skip.length > 0 && <p className="muted">{planSkipText(plan.skip)}</p>}
      </div>
      {notices.map((t) => <p key={t} className="muted">{t}</p>)}
    </Drawer>
  )
}
