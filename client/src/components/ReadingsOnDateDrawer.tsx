// Zählerstände zu einem Stichtag (#1004): ein Datum, darunter je Zähler des Objekts ein Feld. Leere Felder bleiben
// ungespeichert; Prüfung und Rückfrage in readingsOnDate.ts, gespeichert wird in einem Aufruf (ganz oder gar nicht).
// Zählerwechsel, Schätzung und Stichtagswert gehen weiter über „+ Ablesung anlegen“ am Zähler.
import { useState } from 'react'
import Drawer from './Drawer'
import Field from './Field'
import { useFormError } from './ErrorSummary'
import { useConfirm } from './feedback'
import { api, errorText, fmtDate } from '../api'
import { withProperty } from '../property'
import type { Meter, Reading } from '../types'
import { latestReading } from '../../../shared/readingQuestion.ts'
import { bothTariffsOn, lowKey, singleHintsOn, standText, TARIFF_CODES, TARIFF_PAIR } from '../tariffInput'
import { buildOnDateBody, onDateCreatedText, onDateQuestion, type OnDateField, type OnDateForm } from '../readingsOnDate'

// Ein geleertes Feld fällt aus `values` (Durchsicht K5): Sonst gälte das Fenster nach Tippen und Leeren als geändert.
function withValue(values: Record<string, string>, id: string, text: string): Record<string, string> {
  const { [id]: _, ...rest } = values
  return text === '' ? rest : { ...rest, [id]: text }
}

export type OnDateResult = { groupId: number | null; text: string }

export default function ReadingsOnDateDrawer({ propertyId, meters, readings, today, placeOf, onClose, onDone }: {
  propertyId: string | null
  meters: Meter[]
  readings: Reading[]
  today: string
  placeOf: (m: Meter) => string
  onClose: () => void
  onDone: (result: OnDateResult) => void
}) {
  const [form, setForm] = useState<OnDateForm>({ date: today, values: {} })
  const [busy, setBusy] = useState(false)
  const errors = useFormError<OnDateField>()
  const confirm = useConfirm()

  const lastText = (m: Meter): string => {
    const last = latestReading(readings.filter((r) => r.meterId === m.id))
    return last ? `zuletzt ${standText(last, m.unit)} am ${fmtDate(last.date)}` : 'noch kein Stand'
  }

  const both = bothTariffsOn(meters, readings, form.date)
  const single = singleHintsOn(meters, readings, form.date)

  async function save() {
    const checked = buildOnDateBody(form, meters, both)
    if ('problems' in checked) return errors.report(checked.problems)
    errors.clear()
    const question = onDateQuestion(checked.body, meters, readings, today)
    if (question && !(await confirm({ title: question.title, confirmLabel: question.confirmLabel, message: <>{question.lines.map((l) => <p key={l}>{l}</p>)}</> }))) return
    setBusy(true)
    try {
      const res = await api<{ written: number; groupId: number | null }>(withProperty('/api/readings/on-date', propertyId), { method: 'POST', body: JSON.stringify(checked.body) })
      onDone({ groupId: res.groupId, text: onDateCreatedText(res.written, checked.body.date) })
    } catch (e) {
      errors.show(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open
      title="Stände zu einem Stichtag erfassen"
      subtitle="Ein Datum für alle Zähler; leere Felder bleiben ohne Stand."
      hint="Strg+S legt an · Esc schließt"
      onClose={onClose}
      onSubmit={() => void save()}
      value={form}
      busy={busy}
      errors={errors}
      actions={<button className="btn" disabled={busy} onClick={() => void save()}>Anlegen</button>}
    >
      <Field label="Datum der Ablesung" required {...errors.field('date')}>
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      </Field>
      {both.size > 0 && <p className="muted">{TARIFF_CODES}</p>}
      {meters.map((m) => both.has(m.id) ? (
        // #1023: zwei Tarife, zwei Stände nebeneinander
        <div key={m.id} className={TARIFF_PAIR}>
          <Field label={`Stand HT ${m.name}`} hint={`${placeOf(m)} · ${lastText(m)}`} {...errors.field(`value:${m.id}`)}>
            <input inputMode="decimal" value={form.values[m.id] ?? ''} onChange={(e) => setForm({ ...form, values: withValue(form.values, m.id, e.target.value) })} />
          </Field>
          <Field label={`Stand NT ${m.name}`} {...errors.field(`low:${m.id}`)}>
            <input inputMode="decimal" value={form.values[lowKey(m.id)] ?? ''} onChange={(e) => setForm({ ...form, values: withValue(form.values, lowKey(m.id), e.target.value) })} />
          </Field>
        </div>
      ) : (
        <Field key={m.id} label={`Stand ${m.name}`} hint={`${placeOf(m)} · ${lastText(m)}${single.has(m.id) ? `. ${single.get(m.id)}` : ''}`} {...errors.field(`value:${m.id}`)}>
          <input inputMode="decimal" value={form.values[m.id] ?? ''}
            onChange={(e) => setForm({ ...form, values: withValue(form.values, m.id, e.target.value) })} />
        </Field>
      ))}
      <p className="muted">Einen Zählerwechsel, eine Schätzung oder einen Stichtagswert erfassen Sie am Zähler mit „+ Ablesung anlegen“.</p>
    </Drawer>
  )
}
