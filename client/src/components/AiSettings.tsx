// Einstellungen der KI-Belegauswertung (#18): Anbieter, Adresse, Schlüssel und Modell, dazu ein
// eigener Anbieter für Fotos und Scans und die Einstellungen für Fortgeschrittene. Die Vorlagen
// kommen vom Server (/api/ai/presets), die Modelle je Platz von /api/ai/status. Was zur Wahl
// steht und welcher Hinweis gilt, entscheiden aiForm.ts und modelForm.ts.
//
// Vorlagen belegen nur vor: Adresse, Modell und Schlüssel bleiben frei änderbar, und „Eigener
// OpenAI-kompatibler Dienst“ nimmt jede Adresse.
import { useCallback, useEffect, useRef, useState } from 'react'
import { copyText } from '../copyText'
import type { JumpProps } from '../focus'
import type { AiPreset, AiRecommendations, AiSettings as AiSettingsValues, AiSlot, AiSlotName, AiStatus, Settings } from '../types'
import { api, fmtDate } from '../api'
import { pullModel, type PullProgress } from '../aiRequest'
import { OTHER_MODEL, missingModelText, modelHint, modelOptions, modelsAvailableText, pullInstructions } from '../modelForm'
import {
  JSON_MODE_OPTIONS, SLOT_LABELS, VISION_OPTIONS, aiFormFrom, consentState, isFixed, keyState, pageEdgeHint,
  parseOptionalInt, presetGroups, pullText, recommendationsFor, switchPreset, visionFromValue, visionValue,
} from '../aiForm'
import { INTAKE_EDGE } from '../pdf'
import { useToast, useConfirm } from './feedback'
import { NoticeBox } from './Notice'
import { useOpenForm } from '../property'
import { ifUnchanged, sameRecord } from '../staleRecord'
import { AI_KEYS, AI_STALE_FIELDS, keepOwnValues, seenPart, settingsStaleText, staleCurrent } from '../settingsSeen'
import Card from './Card'
import InfoTip from './InfoTip'

const README = 'https://github.com/speedone/mietfuchs#ki-belegauswertung'
const errorText = (e: unknown) => String((e as Error)?.message ?? e)

// Welche Umgebungsvariable ein Feld festlegt. Adresse und Modell kennen zwei Namen: den neuen
// und den von vor #18.
const ENV_NAMES: Record<string, string> = {
  'ai.text.provider': 'NKA_AI_PROVIDER',
  'ai.text.url': 'NKA_AI_URL oder NKA_OLLAMA_URL',
  'ai.text.model': 'NKA_AI_MODEL oder NKA_OLLAMA_MODEL',
  'ai.timeoutSeconds': 'NKA_AI_TIMEOUT',
  'ai.numCtx': 'NKA_OLLAMA_NUM_CTX',
  'ai.maxOutputTokens': 'NKA_AI_MAX_TOKENS',
  'ai.pageImageEdge': 'NKA_AI_IMAGE_EDGE',
}

function EnvHint({ path }: { path: string }) {
  return <p className="muted">Über die Umgebungsvariable <code>{ENV_NAMES[path] ?? path}</code> festgelegt.</p>
}

// `jump`: Kennung und Hervorhebung der Karte für den Sprung aus einem Fehler der Auswertung (#554, focus.ts)
type Props = { settings: Settings; reload: () => Promise<void>; jump?: JumpProps }

// Was das Formular selbst hält; die Zahlenfelder und der Denkaufwand stehen als Text in `advanced`.
const FORM_KEYS = ['text', 'images', 'jsonMode', 'extraInstructions'] as const
const advancedFrom = (settings: Settings) => ({
  timeoutSeconds: String(settings.ai?.timeoutSeconds ?? ''),
  numCtx: String(settings.ai?.numCtx ?? ''),
  maxOutputTokens: String(settings.ai?.maxOutputTokens ?? ''),
  pageImageEdge: String(settings.ai?.pageImageEdge ?? ''),
  reasoningEffort: settings.ai?.reasoningEffort ?? '',
})

export function AiSettings({ settings, reload, jump }: Props) {
  const toast = useToast()
  const confirm = useConfirm()
  const [presets, setPresets] = useState<AiPreset[]>([])
  const [form, setForm] = useState<AiSettingsValues>(() => aiFormFrom(settings))
  // Der Stand, aus dem das Formular gefüllt wurde, als `ifUnchanged` beim Speichern (settingsSeen.ts); nach dem eigenen
  // Speichern der aus der Antwort. Ohne `ai` (Server von vor #18) keiner.
  const seenAi = useRef(settings.ai)
  // Zahlenfelder und Denkaufwand als Text, damit ein leeres Feld „Standard“ heißen kann
  const [advanced, setAdvanced] = useState(() => advancedFrom(settings))
  // Ungespeicherte Änderungen: Ein Objektwechsel stellt die Seiten neu auf und fragt deshalb
  // vorher (#145). Verglichen wird mit dem gespeicherten Stand, Leerzeichen zählen nicht.
  const trimmed = (a: Record<string, string>) => JSON.stringify(Object.values(a).map((v) => v.trim()))
  useOpenForm(JSON.stringify(form) !== JSON.stringify(aiFormFrom(settings)) || trimmed(advanced) !== trimmed(advancedFrom(settings)))
  // Liefert die App neuere Einstellungen (ein Tab im Hintergrund, `useFreshSettings` der Seite), übernimmt die Karte sie,
  // solange hier nichts geändert ist; sonst bleibt der alte Stand gesehen, und das Speichern wird abgelehnt. Die
  // Zustimmungen zählen nicht: Sie ändert die eigene Route, auch in diesem Fenster.
  const shownRef = useRef({ form, advanced })
  shownRef.current = { form, advanced }
  useEffect(() => {
    const now = settings.ai
    const old = seenAi.current
    if (!now || !old || sameRecord(seenPart(now, AI_KEYS), seenPart(old, AI_KEYS))) return
    const before: Settings = { ...settings, ai: old }
    const shown = shownRef.current
    if (!sameRecord(seenPart(shown.form, FORM_KEYS), seenPart(old, FORM_KEYS)) || trimmed(shown.advanced) !== trimmed(advancedFrom(before))) return
    seenAi.current = now
    setForm(aiFormFrom(settings))
    setAdvanced(advancedFrom(settings))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])
  const [status, setStatus] = useState<Partial<Record<AiSlotName, { of: string; value: AiStatus }>>>({})
  const [checking, setChecking] = useState<Partial<Record<AiSlotName, boolean>>>({})
  const [saving, setSaving] = useState(false)
  const [recommendations, setRecommendations] = useState<AiRecommendations | null>(null)
  // Läuft gerade ein Download? Dann Fortschritt zeigen und Abbrechen anbieten (#33)
  const [pull, setPull] = useState<{ slot: AiSlotName; model: string; progress: PullProgress | null } | null>(null)
  const pullAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    void api<AiPreset[]>('/api/ai/presets').then(setPresets).catch(() => setPresets([]))
    void api<AiRecommendations>('/api/ai/recommendations').then(setRecommendations).catch(() => setRecommendations(null))
  }, [])
  // Wer die Seite verlässt, wartet nicht mehr auf den Download
  useEffect(() => () => pullAbort.current?.abort(), [])

  // Die Modellliste gehört zu einer Adresse: Nach einer Änderung im Formular passt sie nicht
  // mehr, dann gibt es statt der Auswahl ein freies Feld.
  const slotKey = (slot: AiSlot) => `${slot.provider}|${slot.url}`

  const loadStatus = useCallback(async (name: AiSlotName, slot: AiSlot) => {
    setChecking((c) => ({ ...c, [name]: true }))
    try {
      const value = await api<AiStatus>(`/api/ai/status?slot=${name}`)
      setStatus((s) => ({ ...s, [name]: { of: slotKey(slot), value } }))
    } catch (e) {
      setStatus((s) => ({ ...s, [name]: { of: slotKey(slot), value: { ok: false, error: errorText(e) } } }))
    } finally {
      setChecking((c) => ({ ...c, [name]: false }))
    }
  }, [])

  useEffect(() => {
    const saved = settings.ai
    if (!saved) return
    void loadStatus('text', saved.text)
    if (saved.images) void loadStatus('images', saved.images)
    // Nur beim Öffnen: später entscheiden „Speichern“ und „Verbindung testen“
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStatus])

  async function persist(values = form): Promise<Settings | null> {
    const numbers = {
      timeoutSeconds: parseOptionalInt(advanced.timeoutSeconds),
      numCtx: parseOptionalInt(advanced.numCtx),
      maxOutputTokens: parseOptionalInt(advanced.maxOutputTokens),
      pageImageEdge: parseOptionalInt(advanced.pageImageEdge),
    }
    if (Object.values(numbers).some((v) => v === undefined)) {
      toast('Bitte in den Zahlenfeldern eine ganze Zahl eintragen oder das Feld leer lassen.', 'error')
      return null
    }
    const ai = {
      ...values,
      timeoutSeconds: numbers.timeoutSeconds ?? null,
      numCtx: numbers.numCtx ?? null,
      maxOutputTokens: numbers.maxOutputTokens ?? null,
      pageImageEdge: numbers.pageImageEdge ?? null,
      reasoningEffort: advanced.reasoningEffort.trim() || null,
    }
    setSaving(true)
    try {
      // Verglichen wird nur, was die Karte schreibt: `consent` ändert die eigene Route, auch in diesem Fenster.
      const seen = seenAi.current ? { ai: seenPart(seenAi.current, Object.keys(ai).filter((key) => key !== 'consent')) } : null
      const updated = await api<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify({ ai, ...ifUnchanged(seen) }) })
      seenAi.current = updated.ai
      setForm(aiFormFrom(updated))
      await reload()
      return updated
    } catch (e) {
      // Inzwischen anderswo geändert: Gespeichert ist nichts. Wie bei „Vermieter & Zahlung“ zeigt die Karte dann den
      // Stand von jetzt, außer wo hier etwas geändert wurde, und der gilt als gesehen; die Mitteilung nennt das
      // Geänderte mit seinem Wert, und erneutes Speichern geht. (API-Schlüssel stehen nicht in den Einstellungen.)
      const now = staleCurrent(e)
      const nowAi = now?.ai
      const old = seenAi.current
      if (now && old && nowAi !== null && typeof nowAi === 'object') {
        const fresh: Settings = { ...settings, ai: { ...old, ...nowAi } }
        const refused = settingsStaleText(e, seenPart(old, AI_KEYS), AI_STALE_FIELDS,
          'Die Karte zeigt jetzt diesen Stand; was Sie hier selbst geändert haben, steht weiter da. Bitte prüfen Sie die Angaben und speichern Sie erneut.', seenPart(nowAi, AI_KEYS))
        const before = advancedFrom({ ...settings, ai: old })
        const after = advancedFrom(fresh)
        setForm((shown) => keepOwnValues(shown, { ...old }, { ...fresh.ai }, FORM_KEYS))
        setAdvanced((shown) => ({
          timeoutSeconds: shown.timeoutSeconds.trim() === before.timeoutSeconds ? after.timeoutSeconds : shown.timeoutSeconds,
          numCtx: shown.numCtx.trim() === before.numCtx ? after.numCtx : shown.numCtx,
          maxOutputTokens: shown.maxOutputTokens.trim() === before.maxOutputTokens ? after.maxOutputTokens : shown.maxOutputTokens,
          pageImageEdge: shown.pageImageEdge.trim() === before.pageImageEdge ? after.pageImageEdge : shown.pageImageEdge,
          reasoningEffort: shown.reasoningEffort.trim() === before.reasoningEffort ? after.reasoningEffort : shown.reasoningEffort,
        }))
        seenAi.current = fresh.ai
        await reload().catch(() => { /* die Mitteilung steht gleich */ })
        toast(refused ?? errorText(e), 'error')
        return null
      }
      toast(`Speichern ging nicht: ${errorText(e)}`, 'error')
      return null
    } finally {
      setSaving(false)
    }
  }

  async function save() {
    const updated = await persist()
    if (!updated) return
    toast('Einstellungen gespeichert.')
    void loadStatus('text', updated.ai!.text)
    if (updated.ai?.images) void loadStatus('images', updated.ai.images)
  }

  async function test(name: AiSlotName) {
    const updated = await persist()
    if (!updated) return
    const slot = name === 'text' ? updated.ai?.text : updated.ai?.images
    if (slot) await loadStatus(name, slot)
  }

  async function adoptAddress(name: AiSlotName, url: string) {
    const slot = name === 'text' ? { ...form.text, url } : form.images && { ...form.images, url }
    if (!slot) return
    const next = name === 'text' ? { ...form, text: slot } : { ...form, images: slot }
    setForm(next)
    const updated = await persist(next)
    if (!updated) return
    toast('Adresse gespeichert.')
    await loadStatus(name, slot)
  }

  // Ein Modell laden. Modelle sind mehrere Gigabyte groß, deshalb erst nachfragen. Bricht der
  // Download ab, setzt ein neuer Versuch dort an, wo er aufgehört hat.
  async function startPull(name: AiSlotName, model: string, sizeGb?: number) {
    const ok = await confirm({
      title: `„${model}“ laden?`,
      message: sizeGb
        ? `Der Download ist rund ${sizeGb.toLocaleString('de-DE')} GB groß und läuft über Ollama. Solange er läuft, können Sie weiterarbeiten.`
        : 'Die Größe ist unbekannt, Modelle sind meist mehrere Gigabyte groß. Der Download läuft über Ollama.',
      confirmLabel: 'Laden',
    })
    if (!ok) return
    const controller = new AbortController()
    pullAbort.current = controller
    setPull({ slot: name, model, progress: null })
    try {
      await pullModel(model, {
        slot: name,
        signal: controller.signal,
        onProgress: (progress) => setPull((p) => (p ? { ...p, progress } : p)),
      })
      toast(`„${model}“ ist geladen.`)
      const slot = name === 'text' ? form.text : form.images
      if (slot) await loadStatus(name, slot)
    } catch (e) {
      if (!controller.signal.aborted) toast(`Laden ging nicht: ${errorText(e)}`, 'error')
    } finally {
      pullAbort.current = null
      setPull(null)
    }
  }

  async function withReload(action: () => Promise<unknown>, done: string) {
    try {
      await action()
      await reload()
      toast(done)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const slots: AiSlotName[] = form.images ? ['text', 'images'] : ['text']
  const usesOllama = [form.text, form.images].some((s) => s?.provider === 'ollama')
  const usesOpenAi = [form.text, form.images].some((s) => s?.provider === 'openai')

  return (
    <Card title="KI-Belegauswertung" {...jump}>
      <p className="muted">
        Optional: Ein Sprachmodell liest Ihre Belege und schlägt Beträge und Kostenarten vor; übernommen wird erst, was Sie prüfen.{' '}
        <InfoTip label="Welcher Weg passt?">
          Am einfachsten läuft das mit Ollama auf diesem Rechner; Dienste im Internet sind schneller, dafür verlassen die Belege das Haus.
        </InfoTip>
      </p>

      {slots.map((name) => (
        <SlotEditor
          key={name}
          name={name}
          slot={name === 'text' ? form.text : form.images!}
          settings={settings}
          presets={presets}
          status={status[name]?.of === slotKey(name === 'text' ? form.text : form.images!) ? status[name]?.value ?? null : null}
          checking={Boolean(checking[name])}
          onChange={(slot) => setForm(name === 'text' ? { ...form, text: slot } : { ...form, images: slot })}
          recommendations={recommendations}
          suggestions={recommendationsFor(recommendations?.models ?? [], name === 'text' ? form.text : form.images!, status[name]?.value.models ?? [])}
          pull={pull?.slot === name ? pull : null}
          onPull={(model, sizeGb) => void startPull(name, model, sizeGb)}
          onCancelPull={() => pullAbort.current?.abort()}
          onTest={() => void test(name)}
          onAdopt={(url) => void adoptAddress(name, url)}
          onKey={(key) => void withReload(() => api('/api/ai/key', { method: 'PUT', body: JSON.stringify({ slot: name, key, url: (name === 'text' ? form.text : form.images)?.url.trim() }) }), 'Schlüssel gespeichert.')}
          onDeleteKey={() => void withReload(() => api(`/api/ai/key/${name}`, { method: 'DELETE' }), 'Schlüssel gelöscht.')}
          onConsent={() => void withReload(() => api('/api/ai/consent', { method: 'POST', body: JSON.stringify({ slot: name }) }), 'Übermittlung bestätigt.')}
          onRevoke={() => void withReload(() => api(`/api/ai/consent/${name}`, { method: 'DELETE' }), 'Bestätigung widerrufen.')}
        />
      ))}

      <details className="extra-details">
        <summary>Erweitert</summary>
        <label className="ai-toggle">
          <input
            type="checkbox"
            checked={form.images !== null}
            onChange={(e) => setForm({ ...form, images: e.target.checked ? { ...form.text } : null })}
          />
          Eigenen Anbieter für Fotos und Scans verwenden
        </label>
        <p className="muted">
          Damit liest zum Beispiel ein Dienst im Internet die Bilder, während Belege mit Textebene
          auf diesem Rechner bleiben.
        </p>
        <div className="row">
          <label className="field">
            Zeitlimit je Schritt (Sekunden)
            <input
              value={advanced.timeoutSeconds}
              disabled={isFixed(settings, 'ai.timeoutSeconds')}
              placeholder="Standard: 20 Minuten fürs Auslesen"
              onChange={(e) => setAdvanced({ ...advanced, timeoutSeconds: e.target.value })}
            />
          </label>
          {usesOllama && (
            <label className="field">
              Kontext (Token, nur Ollama)
              <input
                value={advanced.numCtx}
                disabled={isFixed(settings, 'ai.numCtx')}
                placeholder="Standard: 16384"
                onChange={(e) => setAdvanced({ ...advanced, numCtx: e.target.value })}
              />
            </label>
          )}
          {usesOpenAi && (
            <label className="field">
              Länge der Antwort (Token)
              <input
                value={advanced.maxOutputTokens}
                disabled={isFixed(settings, 'ai.maxOutputTokens')}
                placeholder="Standard: 16384"
                onChange={(e) => setAdvanced({ ...advanced, maxOutputTokens: e.target.value })}
              />
            </label>
          )}
          <label className="field">
            Seitenbilder eines Scans (Bildpunkte)
            <input
              value={advanced.pageImageEdge}
              disabled={isFixed(settings, 'ai.pageImageEdge')}
              placeholder={`Standard: ${INTAKE_EDGE}`}
              onChange={(e) => setAdvanced({ ...advanced, pageImageEdge: e.target.value })}
            />
          </label>
        </div>
        <p className="muted">
          Lange Kante der Seiten, die ein Scan an das Modell schickt. {pageEdgeHint(advanced.pageImageEdge, INTAKE_EDGE)} Mehr
          verlängert die Auswertung, ohne die Trefferquote zu verbessern; deutlich weniger übersieht Beträge.
        </p>
        {isFixed(settings, 'ai.timeoutSeconds') && <EnvHint path="ai.timeoutSeconds" />}
        {isFixed(settings, 'ai.numCtx') && <EnvHint path="ai.numCtx" />}
        {isFixed(settings, 'ai.maxOutputTokens') && <EnvHint path="ai.maxOutputTokens" />}
        {isFixed(settings, 'ai.pageImageEdge') && <EnvHint path="ai.pageImageEdge" />}
        <div className="row">
          {usesOpenAi && (
            <>
              <label className="field">
                JSON-Stufe
                <select value={form.jsonMode} onChange={(e) => setForm({ ...form, jsonMode: e.target.value as AiSettingsValues['jsonMode'] })}>
                  {JSON_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="field">
                Denkaufwand
                <input
                  value={advanced.reasoningEffort}
                  placeholder="Standard des Modells, z. B. none oder low"
                  onChange={(e) => setAdvanced({ ...advanced, reasoningEffort: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
        <label className="field">
          Zusätzliche Hinweise an das Modell
          <textarea
            value={form.extraInstructions}
            rows={2}
            placeholder="z. B. Eigenheiten der eigenen Belege"
            onChange={(e) => setForm({ ...form, extraInstructions: e.target.value })}
          />
        </label>
      </details>

      <div className="row">
        <button className="btn" onClick={() => void save()} disabled={saving}>
          {saving && <span className="spinner" />}Speichern
        </button>
      </div>
      <p className="muted">
        Welches Modell wofür taugt und wie man Ollama einrichtet, steht im{' '}
        <a href={README} target="_blank" rel="noreferrer">README</a>. API-Schlüssel liegen in einer
        eigenen Datei neben der Datenbank und sind nicht im Backup.
      </p>
    </Card>
  )
}

type SlotProps = {
  name: AiSlotName
  slot: AiSlot
  settings: Settings
  presets: AiPreset[]
  status: AiStatus | null
  checking: boolean
  recommendations: AiRecommendations | null
  suggestions: ReturnType<typeof recommendationsFor>
  pull: { model: string; progress: PullProgress | null } | null
  onChange: (slot: AiSlot) => void
  onTest: () => void
  onPull: (model: string, sizeGb?: number) => void
  onCancelPull: () => void
  onAdopt: (url: string) => void
  onKey: (key: string) => void
  onDeleteKey: () => void
  onConsent: () => void
  onRevoke: () => void
}

function SlotEditor(props: SlotProps) {
  const { name, slot, settings, presets, status, checking, onChange, onTest, onAdopt } = props
  const { recommendations, suggestions, pull, onPull, onCancelPull } = props
  const [freeModel, setFreeModel] = useState(false)
  const [keyInput, setKeyInput] = useState('')
  const [replacingKey, setReplacingKey] = useState(false)

  const preset = presets.find((p) => p.id === slot.preset)
  const fixedPath = (field: string) => `ai.${name}.${field}`
  const fixed = (field: string) => isFixed(settings, fixedPath(field))
  const models = status?.ok ? status.models ?? [] : []
  const showModelSelect = Boolean(status?.ok) && !freeModel && !fixed('model')
  const key = keyState(preset, settings.aiKeys?.[name], slot.url)
  const consent = consentState(settings, name, models)
  const hint = status?.ok ? modelHint(models, slot.model, slot.provider) : null
  const localOllama = slot.provider === 'ollama' && !settings.aiExternal?.[name]
  const missingText = hint === 'missing' && slot.model.trim() ? missingModelText(slot.model.trim(), localOllama, models.length) : null

  return (
    <fieldset className="ai-slot">
      <legend>{SLOT_LABELS[name]}</legend>
      <div className="row">
        <label className="field">
          Anbieter
          <select
            value={slot.preset}
            disabled={fixed('provider')}
            onChange={(e) => {
              const chosen = presets.find((p) => p.id === e.target.value)
              if (chosen) onChange(switchPreset(slot, chosen))
              setFreeModel(false)
            }}
          >
            {presetGroups(presets, slot.preset).map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field">
          Adresse
          <input
            value={slot.url}
            disabled={fixed('url')}
            placeholder={preset?.url || 'https://dienst.example.com/v1'}
            onChange={(e) => onChange({ ...slot, url: e.target.value })}
          />
        </label>
        <button className="btn secondary" onClick={onTest} disabled={checking}>
          {checking && <span className="spinner" />}Verbindung testen
        </button>
      </div>
      {fixed('provider') && <EnvHint path={fixedPath('provider')} />}
      {fixed('url') && <EnvHint path={fixedPath('url')} />}

      {key === 'otherAddress' && (
        <div className="row">
          <p className="muted">
            Der gespeicherte Schlüssel ({settings.aiKeys?.[name]?.hint || 'ohne Hinweis'}) gehört zu {settings.aiKeys?.[name]?.url || 'einer anderen Adresse'} und
            geht nicht an die Adresse oben. {preset?.key === 'none'
              ? 'Ein eigenes Ollama braucht keinen.'
              : 'Braucht sie einen Schlüssel, tragen Sie ihn hier ein; er ersetzt den bisherigen.'}
          </p>
          <button className="btn ghost small danger-ghost" onClick={props.onDeleteKey}>Schlüssel löschen</button>
        </div>
      )}
      {key !== 'none' && !(key === 'otherAddress' && preset?.key === 'none') && (
        <div className="row">
          {key === 'fromEnv' ? (
            <p className="muted">
              Der Schlüssel ist über die Umgebungsvariable <code>{settings.aiKeys?.[name]?.fromEnv}</code> festgelegt.
              {!fixed('url') && ' Er geht an die Adresse, die Sie hier speichern.'}
            </p>
          ) : key === 'set' && !replacingKey ? (
            <>
              <p className="muted">Schlüssel gespeichert ({settings.aiKeys?.[name]?.hint || 'ohne Hinweis'}).</p>
              <button className="btn secondary small" onClick={() => setReplacingKey(true)}>Ersetzen</button>
              <button className="btn ghost small danger-ghost" onClick={props.onDeleteKey}>Schlüssel löschen</button>
            </>
          ) : (
            <>
              <label className="field">
                API-Schlüssel
                <input type="password" value={keyInput} autoComplete="off" placeholder={key === 'optional' ? 'nur falls der Dienst einen verlangt' : ''} onChange={(e) => setKeyInput(e.target.value)} />
              </label>
              <button
                className="btn secondary"
                onClick={() => {
                  props.onKey(keyInput.trim())
                  setKeyInput('')
                  setReplacingKey(false)
                }}
                disabled={!keyInput.trim()}
              >
                Schlüssel speichern
              </button>
              {preset?.keyUrl && (
                <a className="btn secondary small" href={preset.keyUrl} target="_blank" rel="noreferrer">Schlüssel bekommen …</a>
              )}
            </>
          )}
        </div>
      )}

      <div className="row">
        <label className="field">
          Modell
          {showModelSelect ? (
            <select
              value={slot.model}
              onChange={(e) => {
                if (e.target.value === OTHER_MODEL) {
                  setFreeModel(true)
                  onChange({ ...slot, model: '' })
                } else {
                  onChange({ ...slot, model: e.target.value })
                }
              }}
            >
              {modelOptions(models, slot.model, slot.provider).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input
              value={slot.model}
              disabled={fixed('model')}
              placeholder={slot.provider === 'ollama' ? 'Name wie bei „ollama list“' : 'Name beim Dienst, z. B. gpt-5.4-nano'}
              onChange={(e) => onChange({ ...slot, model: e.target.value })}
            />
          )}
        </label>
        {slot.provider === 'openai' && (
          <label className="field">
            Versteht das Modell Bilder?
            <select value={visionValue(slot.vision)} onChange={(e) => onChange({ ...slot, vision: visionFromValue(e.target.value) })}>
              {VISION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {fixed('model') && <EnvHint path={fixedPath('model')} />}

      {checking && <p className="muted">Verbindung wird geprüft …</p>}
      {!checking && status?.ok && (missingText
        ? (
          <NoticeBox level="warning" action={missingText}>
            {/* Wie man es lädt, steht in der Warnung selbst (Durchsicht von N14) */}
            {localOllama && (
              <PullHint
                model={slot.model.trim()}
                url={slot.url}
                busy={Boolean(pull)}
                onPull={() => onPull(slot.model.trim(), suggestions.find((r) => r.name === slot.model.trim())?.sizeGb)}
              />
            )}
          </NoticeBox>
        )
        : (
          <div className="ok">
            {modelsAvailableText(models.length)}
          </div>
        ))}
      {!checking && status && !status.ok && (
        <NoticeBox level="warning">
          {status.error}
          {status.found && (
            <div className="row center">
              <span>Unter {status.found} antwortet Ollama.</span>
              <button className="btn secondary small" onClick={() => onAdopt(status.found!)}>Diese Adresse verwenden</button>
            </div>
          )}
        </NoticeBox>
      )}

      {suggestions.length > 0 && (
        <details className="extra-details" open={!slot.model.trim()}>
          <summary>Empfehlungen{recommendations?.updated ? ` (Stand ${fmtDate(recommendations.updated)})` : ''}</summary>
          <ul className="recommendations">
            {suggestions.map((r) => (
              <li key={r.name}>
                <div>
                  <strong>{r.name}</strong>
                  {r.sizeGb ? ` · ${r.sizeGb.toLocaleString('de-DE')} GB` : ''}
                  {r.installed ? ' · installiert' : ''}
                  {r.scores?.text != null && ` · ${r.scores.text} % bei PDFs mit Textebene`}
                  {r.scores?.photo != null && `, ${r.scores.photo} % bei Fotos`}
                </div>
                <div className="muted">{r.note}</div>
                <div className="row">
                  <button className="btn secondary small" onClick={() => onChange({ ...slot, model: r.name, vision: slot.provider === 'openai' ? r.vision : slot.vision })}>
                    Übernehmen
                  </button>
                  {localOllama && !r.installed && (
                    <button className="btn secondary small" onClick={() => onPull(r.name, r.sizeGb)} disabled={Boolean(pull)}>
                      Laden …
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {pull && (
        <div className="ok">
          <div className="row center">
            <span className="spinner" />
            <span>„{pull.model}“: {pullText(pull.progress)}</span>
            <button className="btn secondary small" onClick={onCancelPull}>Abbrechen</button>
          </div>
        </div>
      )}

      {hint === 'noVision' && (
        <NoticeBox level="warning" action={<>„{slot.model.trim()}“ versteht keine Bilder. PDFs mit Textebene wertet es aus, Fotos und gescannte PDFs nicht.</>} />
      )}

      {consent && !consent.given && (
        <NoticeBox level="warning">
          {consent.kind === 'external'
            ? `Belege gehen an ${consent.target}, einen Dienst außerhalb dieses Rechners und des Heimnetzes.`
            : `Das Modell „${consent.target}“ läuft nicht auf diesem Rechner, Ollama reicht die Belege an einen Cloud-Dienst weiter.`}
          {' '}In Belegen stehen personenbezogene Daten, etwa Namen und Adressen. Wer sie einem
          Dienst gibt, braucht dafür in der Regel einen Vertrag zur Auftragsverarbeitung mit dem
          Anbieter. Ohne Bestätigung schickt Mietfuchs nichts dorthin.
          {preset?.notice && <> {preset.notice}</>}
          <div className="row center">
            <button className="btn secondary small" onClick={props.onConsent}>Übermittlung bestätigen</button>
            {preset?.privacyUrl && (
              <a href={preset.privacyUrl} target="_blank" rel="noreferrer">Bedingungen des Anbieters</a>
            )}
          </div>
        </NoticeBox>
      )}
      {consent?.given && (
        <div className="row center">
          <p className="muted">Übermittlung an {consent.target} bestätigt am {fmtDate(consent.given.date)}.</p>
          <button className="btn secondary small" onClick={props.onRevoke}>Widerrufen</button>
        </div>
      )}
    </fieldset>
  )
}

// Nur für ein Ollama auf diesem Rechner oder im Heimnetz: wie man ein fehlendes Modell lädt
// Mietfuchs kann das Modell selbst laden (#33). Der Befehl fürs Terminal bleibt daneben stehen,
// denn wer lieber dort arbeitet, soll das weiter können.
function PullHint({ model, url, onPull, busy }: { model: string; url: string; onPull: () => void; busy: boolean }) {
  const toast = useToast()
  const { text, command } = pullInstructions(model, url)
  const copy = async () => {
    if (await copyText(command)) toast('Befehl kopiert.')
    else toast('Kopieren ging nicht. Bitte den Befehl von Hand markieren.', 'error')
  }
  return (
    <>
      <div className="row">
        <button className="btn secondary" onClick={onPull} disabled={busy}>Modell laden</button>
        <span className="muted">oder {text.replace(/^Zum Laden im/, 'im')}</span>
      </div>
      <div className="command-box">
        <pre tabIndex={0}><code>{command}</code></pre>
        <button className="btn secondary" onClick={() => void copy()}>Befehl kopieren</button>
      </div>
    </>
  )
}
