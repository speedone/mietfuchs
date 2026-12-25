// Zugänge für andere Programme (#1244, Vorschau): anlegen, den Schlüssel einmal zeigen, widerrufen. Sätze und Prüfung in
// accessKeysView.ts.
//
// Der neue Schlüssel steht in der Karte und nicht in einem Fenster: Ein Fenster ist mit Esc oder einem Klick daneben zu,
// und der Schlüssel wäre verloren. Bis „Fertig“ fragt auch ein Seitenwechsel nach.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccessKeyCreated, AccessKeyInfo, AccessKeyList, KeyPermission } from '../../../shared/accessKeys.ts'
import { AI_DOCS_URL, aiPackageUrl, API_DOCS_URL, API_PRIVACY_URL } from '../../../shared/support.ts'
import {
  ADD_RECEIPTS_TEXT, AI_PACKAGE_TEXT, AI_TEXT, AI_TITLE, ALL_PROPERTIES_TEXT, apiReachText, BANK_TEXT, EMPTY_KEY_FORM, EMPTY_TEXT, INTRO_TEXT, keyInput, keyProblems, KIND_LABELS, LEAVE_KEY, LOST_TEXT, meterIdProperties, ONCE_TEXT, PREVIEW_TEXT, READ_TEXT, reloadFailedText, REVOKE_TEXT, scopeLine, usageLine, WRITE_NOTE, WRITE_ONLY_TEXT, WRITE_READINGS_TEXT, type KeyField, type KeyForm,
} from '../accessKeysView'
import { useAccess } from '../access'
import { api, errorText } from '../api'
import { reachOf } from '../calendarView'
import { copyText } from '../copyText'
import { useRefocus } from '../focus'
import { useOpenForm, useProperty } from '../property'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { localToday } from '../periodForm'
import Card from './Card'
import Drawer from './Drawer'
import EmptyState from './EmptyState'
import { useFormError } from './ErrorSummary'
import Field, { FieldMessage } from './Field'
import LoadGate from './LoadGate'
import MeterIds from './MeterIds'
import { NoticeBox } from './Notice'
import { useConfirm, useToast } from './feedback'

// `version`: die laufende Fassung, solange unbekannt `null`
export default function AccessKeysCard({ version }: { version: string | null }) {
  const { properties } = useProperty()
  const access = useAccess()
  const [list, setList] = useState<AccessKeyList | null>(null)
  const [form, setForm] = useState<KeyForm | null>(null)
  const [created, setCreated] = useState<AccessKeyCreated | null>(null)
  const errors = useFormError<KeyField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const keyBox = useRef<HTMLDivElement>(null)
  const { ref: card, refocus } = useRefocus<HTMLElement>()
  useOpenForm(created !== null, LEAVE_KEY)
  useEffect(() => { if (created) keyBox.current?.focus() }, [created])

  const loader = useCallback(async (signal: AbortSignal) => {
    const next = await api<AccessKeyList>('/api/access-keys', { signal })
    if (!signal.aborted) setList(next)
  }, [])
  const { state, retry, reload } = useLoad(loader)

  const open = () => {
    errors.clear()
    setForm(EMPTY_KEY_FORM)
  }
  const change = (next: Partial<KeyForm>, field?: KeyField) => {
    if (field) errors.clearField(field)
    setForm((f) => (f ? { ...f, ...next } : f))
  }
  const refresh = () => reload().catch((e: unknown) => toast(reloadFailedText(errorText(e)), 'error'))
  const submit = (f: KeyForm) => saving.run(async () => {
    const problems = keyProblems(f, localToday(), list?.keys.map((k) => k.name))
    if (problems.length > 0 || f.kind === '') return errors.report(problems)
    try {
      const answer = await api<AccessKeyCreated>('/api/access-keys', { method: 'POST', body: JSON.stringify(keyInput({ ...f, kind: f.kind })) })
      setForm(null)
      setCreated(answer)
      // Sofort: Scheitert das Neuladen, stünde sonst „Kein Zugang angelegt“ unter dem neuen Schlüssel
      setList((l) => (l ? { ...l, keys: [...l.keys, answer.entry] } : l))
    } catch (e) {
      return errors.show(errorText(e))
    }
    await refresh()
  })
  async function copy(text: string, what: string) {
    if (await copyText(text)) toast(`${what} kopiert.`)
    else toast('Kopieren ging nicht. Bitte markieren Sie den Text und kopieren Sie ihn von Hand.', 'error')
  }
  async function revoke(k: AccessKeyInfo) {
    if (!await confirm({ title: `Zugang „${k.name}“ widerrufen?`, message: REVOKE_TEXT, confirmLabel: 'Widerrufen', danger: true })) return
    try {
      await api(`/api/access-keys/${encodeURIComponent(k.id)}`, { method: 'DELETE' })
      if (created?.entry.id === k.id) setCreated(null)
      setList((l) => (l ? { ...l, keys: l.keys.filter((x) => x.id !== k.id) } : l))
      toast('Der Zugang ist widerrufen.')
    } catch (e) {
      toast(errorText(e), 'error')
    }
    await refresh()
    refocus()
  }
  // Der Knopf „Fertig“ verschwindet mit dem Schlüssel; der Fokus geht an die Karte zurück
  const done = () => {
    setCreated(null)
    refocus()
  }

  const right = (name: KeyPermission, label: string, text: string) => (
    <label className="checkline items-start">
      <input type="checkbox" checked={form?.[name] ?? false} onChange={(e) => change({ [name]: e.target.checked }, 'rights')} />
      <span>{label}<br /><span className="muted">{text}</span></span>
    </label>
  )

  const refusal = list?.createRefusal ?? null
  // Der neueste oben
  const keys = [...(list?.keys ?? [])].reverse()
  const meterProperties = meterIdProperties(keys, properties)
  const writes = keys.some((k) => k.permissions.some((p) => p === 'writeReadings' || p === 'addReceipts'))
  const packageUrl = aiPackageUrl(version)
  const address = `${window.location.origin}/api/v1`
  return (
    <Card ref={card} title={<>Zugänge für andere Programme <span className="badge">Vorschau</span></>}
      aside={list !== null && refusal === null && created === null && <button type="button" className="btn small secondary" onClick={open}>+ Zugang anlegen</button>}>
      <p tabIndex={-1} data-jump-focus="">{INTRO_TEXT}</p>
      <p className="muted">
        {PREVIEW_TEXT}{' '}
        <a href={API_DOCS_URL} target="_blank" rel="noreferrer">Anleitung zur Schnittstelle</a>
      </p>
      {created && (
        <div ref={keyBox} tabIndex={-1} role="group" aria-label={`Schlüssel für ${created.entry.name}`} className="stack border-y border-line py-4" data-new-key="">
          <h3>Schlüssel für „{created.entry.name}“</h3>
          <p>{ONCE_TEXT}</p>
          <div className="row">
            <code className="min-w-0 break-all select-all">{created.key}</code>
            <button type="button" className="btn" onClick={() => void copy(created.key, 'Schlüssel')}>Schlüssel kopieren</button>
          </div>
          {created.entry.kind === 'ai' && (
            <>
              {packageUrl !== null && <p>{AI_PACKAGE_TEXT}</p>}
              <div className="row">
                {packageUrl !== null && <a className="btn secondary" href={packageUrl} target="_blank" rel="noreferrer">Paket für KI-Programme herunterladen</a>}
                <a href={AI_DOCS_URL} target="_blank" rel="noreferrer">Anleitung: KI-Programm verbinden</a>
              </div>
            </>
          )}
          <div className="row"><button type="button" className="btn secondary" onClick={done}>Fertig</button></div>
        </div>
      )}
      <LoadGate state={state} retry={retry} what="die Zugänge">
        {list?.problem && <NoticeBox level="warning" title="Zugänge nicht lesbar">{list.problem}</NoticeBox>}
        {refusal !== null && <p className="muted">{refusal}</p>}
        {keys.length > 0 && (
          <div>
            <div className="row">
              <span className="min-w-0">Adresse der Schnittstelle: <code className="break-all">{address}</code></span>
              <button type="button" className="btn small ghost" onClick={() => void copy(address, 'Adresse')}>Adresse kopieren</button>
            </div>
            <p className="muted">{apiReachText(reachOf(access?.info ?? null, window.location.origin), writes)}</p>
          </div>
        )}
        {keys.length > 0 ? (
          <ul className="stack list-none m-0 p-0">
            {keys.map((k) => (
              <li key={k.id} className="row">
                <span className="min-w-0 grow basis-60">
                  <strong className="break-words">{k.name}</strong>{k.expired && <> <span className="badge red">abgelaufen</span></>}
                  <br />{scopeLine(k, properties)}
                  <br /><span className="muted">{usageLine(k)}</span>
                </span>
                <button type="button" className="btn small ghost danger-ghost ml-auto" onClick={() => void revoke(k)}>Widerrufen …<span className="sr-only">{`: ${k.name}`}</span></button>
              </li>
            ))}
          </ul>
        ) : refusal === null && !list?.problem && <EmptyState>{EMPTY_TEXT}</EmptyState>}
        {keys.length > 0 && created === null && <p className="muted">{LOST_TEXT}</p>}
        {meterProperties.length > 0 && <MeterIds properties={meterProperties} onCopy={(id) => void copy(id, 'Kennung')} />}
      </LoadGate>

      <Drawer open={form !== null} title="Zugang anlegen" value={form} busy={saving.busy} errors={errors} onClose={() => setForm(null)}
        onSubmit={() => { if (form) void submit(form) }}
        actions={form && <button type="button" className="btn" disabled={saving.busy} onClick={() => void submit(form)}>Anlegen</button>}>
        {form && (
          <>
            <Field label="Name" required width="l" hint="Woran Sie ihn wiedererkennen, etwa der Name des Programms." {...errors.field('name')}>
              <input value={form.name} autoComplete="off" onChange={(e) => change({ name: e.target.value }, 'name')} />
            </Field>
            <Field label="Wer benutzt den Zugang?" required {...errors.field('kind')}>
              <select value={form.kind} onChange={(e) => change({ kind: e.target.value === 'ai' ? 'ai' : e.target.value === 'program' ? 'program' : '' }, 'kind')}>
                <option value="">Bitte wählen</option>
                {(['program', 'ai'] as const).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
            </Field>
            {form.kind === 'ai' && <NoticeBox level="warning" title={AI_TITLE}><p>{AI_TEXT}</p><p><a href={API_PRIVACY_URL} target="_blank" rel="noreferrer">Mehr in der Datenschutzerklärung</a></p></NoticeBox>}
            <fieldset className="field-group" id={errors.field('rights').id} tabIndex={-1}>
              <legend className="field-legend">Was darf er?</legend>
              {errors.field('rights').error && <FieldMessage className="inline-message" error={errors.field('rights').error ?? ''} />}
              {right('read', 'Daten lesen', READ_TEXT)}
              {form.read && right('bank', 'Auch Kontakt- und Bankdaten', BANK_TEXT)}
              {right('writeReadings', 'Ablesungen schreiben', WRITE_READINGS_TEXT)}
              {right('addReceipts', 'Belege ablegen', ADD_RECEIPTS_TEXT)}
              {(form.writeReadings || form.addReceipts) && <p>{WRITE_NOTE}</p>}
              {!form.read && (form.writeReadings || form.addReceipts) && <p>{WRITE_ONLY_TEXT}</p>}
            </fieldset>
            <Field label="Welche Objekte?" hint={form.scope === 'all' ? ALL_PROPERTIES_TEXT : undefined}>
              <select value={form.scope} onChange={(e) => change({ scope: e.target.value === 'some' ? 'some' : 'all' }, 'properties')}>
                <option value="all">Alle Objekte</option>
                <option value="some">Nur ausgewählte</option>
              </select>
            </Field>
            {form.scope === 'some' && (
              <fieldset className="field-group" id={errors.field('properties').id} tabIndex={-1}>
                <legend className="field-legend">Ausgewählte Objekte</legend>
                {errors.field('properties').error && <FieldMessage className="inline-message" error={errors.field('properties').error ?? ''} />}
                {properties.map((p) => (
                  <label key={p.id} className="checkline">
                    <input type="checkbox" checked={form.properties.includes(p.id)}
                      onChange={(e) => change({ properties: e.target.checked ? [...form.properties, p.id] : form.properties.filter((id) => id !== p.id) }, 'properties')} />
                    <span>{p.name || 'Ohne Namen'}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <Field label="Gilt bis" hint="Leer lassen, wenn der Zugang nicht ablaufen soll." {...errors.field('expiresOn')}>
              <input type="date" value={form.expiresOn} onChange={(e) => change({ expiresOn: e.target.value }, 'expiresOn')} />
            </Field>
          </>
        )}
      </Drawer>
    </Card>
  )
}
