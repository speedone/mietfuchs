// Stichtagswert laut Anzeige eines elektronischen Heizkostenverteilers (Heizung PR 12, Entwurf 3.5, 8.1).
// Das Gerät setzt am Stichtag auf null zurück und zeigt den Wert davor; erfasst wird das wie ein
// Zählerwechsel.
import { useState } from 'react'
import { api, errorText } from '../api'
import { cutoffReadingBody, type CutoffForm } from '../hcaForm'
import { useOpenWhenDiffers } from '../useDraft'
import { ErrorSummary, useFormError } from './ErrorSummary'
import { useOptionalProperty, withProperty } from '../property'

export default function CutoffReadingForm({ meterId, onSaved }: { meterId: string; onSaved: () => void }) {
  const propertyId = useOptionalProperty()?.property?.id
  const [form, setForm] = useState<CutoffForm>({ date: '', value: '' })
  // Fehler als Sammelmeldung oben in der Karte (#346, Schritt 3)
  const errors = useFormError()
  const setError = errors.set
  // Ein angefangener Stichtagswert zählt als offenes Formular (#346, 7a); nach dem Speichern ist das Formular leer.
  useOpenWhenDiffers(form, { date: '', value: '' })
  async function save() {
    const r = cutoffReadingBody(meterId, form)
    if ('error' in r) {
      setError(r.error)
      return
    }
    try {
      await api(withProperty('/api/readings', propertyId), { method: 'POST', body: JSON.stringify(r.body) })
      setError('')
      setForm({ date: '', value: '' })
      onSaved()
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="stack">
      <p className="muted">Elektronische Heizkostenverteiler setzen am Stichtag auf null und zeigen den Wert davor als Stichtagswert. Tragen Sie ihn hier ein; Mietfuchs erfasst das wie einen Zählerwechsel. Passend ist ein Stichtag am Tag vor dem Beginn der Heizperiode, bei einer Heizperiode im Kalenderjahr also der 31.12. Liegt er anders, tragen Sie zu Beginn und Ende die Werte laut Gerätespeicher ein.</p>
      <div className="row">
        <label className="field">
          Stichtag des Geräts
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </label>
        <label className="field">
          Stichtagswert laut Anzeige
          <input inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className="input-num" />
        </label>
        <button className="btn" onClick={() => void save()}>Speichern<span className="sr-only">: Stichtagswert</span></button>
      </div>
      <ErrorSummary errors={errors} />
    </div>
  )
}
