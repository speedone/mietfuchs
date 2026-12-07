// Umsatzsteuer in den Einstellungen (#316, Plan S1-4.2): Status ab Tag, Steuernummer, USt-IdNr. Logik in
// vatSettingsForm.ts. Erscheint erst, wenn ein Status oder eine Nummer gespeichert ist (den ersten Status setzt eine
// Option am Mietverhältnis, E6); wer keine Umsatzsteuer hat, sieht die Karte nie. Schickt nur ihre Schlüssel als
// `ifUnchanged` mit (settingsSeen.ts).
import { useRef } from 'react'
import type { LandlordVatStatus, Settings } from '../types'
import { api, ApiError } from '../api'
import { ifUnchanged } from '../staleRecord'
import { seenPart } from '../settingsSeen'
import { useDraft } from '../useDraft'
import { isValidVatSettings, showsVatSettings, statusTouchQuestion, vatSettingsBody, vatSettingsFormOf, VAT_STATUS_HINT, VAT_STATUS_OPTIONS, VAT_SETTINGS_KEYS } from '../vatSettingsForm'
import { problemsText } from '../formProblems'
import { useConfirm, useToast } from './feedback'
import Card from './Card'
import type { JumpProps } from '../focus'
import DraftActions from './DraftActions'
import Field from './Field'

// `jump`: Kennung und Hervorhebung für den Sprung „Steuernummer eintragen“ am Hinweis der Rechnung (Praxistest 0.22).
export default function VatSettingsCard({ settings, reload, jump }: { settings: Settings; reload: () => Promise<void>; jump?: JumpProps }) {
  const saved = vatSettingsFormOf(settings)
  const draft = useDraft(saved, { isValid: isValidVatSettings })
  const seen = useRef(seenPart(settings, VAT_SETTINGS_KEYS))
  if (!draft.dirty) seen.current = seenPart(settings, VAT_SETTINGS_KEYS)
  const confirm = useConfirm()
  const toast = useToast()
  if (!showsVatSettings(settings)) return null
  const f = draft.value
  const setStep = (i: number, patch: Partial<{ from: string; status: LandlordVatStatus }>) =>
    draft.set({ ...f, steps: f.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  return (
    <Card title="Umsatzsteuer" {...jump}>
      <p className="muted">{VAT_STATUS_HINT}</p>
      {f.steps.map((s, i) => (
        <div className="row" key={i}>
          <Field label="Ab Tag" width="s">
            <input type="date" value={s.from} onChange={(e) => setStep(i, { from: e.target.value })} />
          </Field>
          <Field label="Status" width="l">
            <select value={s.status} onChange={(e) => setStep(i, { status: VAT_STATUS_OPTIONS.find((o) => o.value === e.target.value)?.value ?? s.status })}>
              {VAT_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          <button className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => draft.set({ ...f, steps: f.steps.filter((_, k) => k !== i) })}>🗑</button>
        </div>
      ))}
      <button className="btn small secondary field-add" onClick={() => draft.set({ ...f, steps: [...f.steps, { from: '', status: 'regular' }] })}>+ weiterer Status ab Tag …</button>
      <div className="row">
        <Field label="Steuernummer" width="m">
          <input value={f.taxNumber} maxLength={40} data-jump-focus onChange={(e) => draft.set({ ...f, taxNumber: e.target.value })} />
        </Field>
        <Field label="USt-IdNr." width="m">
          <input value={f.vatId} maxLength={40} onChange={(e) => draft.set({ ...f, vatId: e.target.value })} />
        </Field>
      </div>
      <DraftActions
        draft={draft}
        layout="card"
        what="Umsatzsteuer"
        onSave={async (value) => {
          const built = vatSettingsBody(value, settings)
          if ('problems' in built) throw new Error(problemsText(built.problems))
          const put = (extra: Record<string, unknown>) => api('/api/settings', { method: 'PUT', body: JSON.stringify({ ...built.body, ...ifUnchanged(seen.current), ...extra }) })
          try {
            await put({})
          } catch (e) {
            const question = e instanceof ApiError && e.status === 409 ? statusTouchQuestion(e.message, e.data) : null
            if (question === null) throw e
            if (!(await confirm(question))) throw new Error('Nicht gespeichert. Ihre Eingabe steht weiter da.')
            await put({ confirmVatStatus: true })
          }
          await reload()
          toast('Umsatzsteuer gespeichert.')
        }}
      />
    </Card>
  )
}
