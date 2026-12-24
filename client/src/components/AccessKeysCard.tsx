// Zugänge für andere Programme (#1244, Vorschau): anlegen, den Schlüssel einmal zeigen, widerrufen. Sätze und Prüfung in
// accessKeysView.ts.
//
// Der neue Schlüssel steht in der Karte und nicht in einem Fenster: Ein Fenster ist mit Esc oder einem Klick daneben zu,
// und der Schlüssel wäre verloren. Bis „Fertig“ fragt auch ein Seitenwechsel nach.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccessKeyCreated, AccessKeyInfo, AccessKeyList } from '../../../shared/accessKeys.ts'
import {
  AI_TEXT, AI_TITLE, ALL_PROPERTIES_TEXT, BANK_TEXT, EMPTY_KEY_FORM, INTRO_TEXT, keyInput, keyProblems, KIND_LABELS, NAMES_TEXT, ONCE_TEXT, READ_TEXT, REVOKE_TEXT, scopeLine, usageLine, type KeyField, type KeyForm,
} from '../accessKeysView'
import { api, errorText } from '../api'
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
import { NoticeBox } from './Notice'
import { useConfirm, useToast } from './feedback'

const DOCS_URL = 'https://github.com/speedone/mietfuchs/blob/main/docs/schnittstelle.md'

export default function AccessKeysCard() {
  const { properties } = useProperty()
  const [list, setList] = useState<AccessKeyList | null>(null)
  const [form, setForm] = useState<KeyForm | null>(null)
  const [created, setCreated] = useState<AccessKeyCreated | null>(null)
  const errors = useFormError<KeyField>()
  const saving = useSaving()
  const confirm = useConfirm()
  const toast = useToast()
  const keyBox = useRef<HTMLDivElement>(null)
  const { ref: card, refocus } = useRefocus<HTMLElement>()
  useOpenForm(created !== null)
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
  const submit = (f: KeyForm) => saving.run(async () => {
    const problems = keyProblems(f, localToday())
    if (problems.length > 0) return errors.report(problems)
    try {
      const answer = await api<AccessKeyCreated>('/api/access-keys', { method: 'POST', body: JSON.stringify(keyInput(f)) })
      setForm(null)
      setCreated(answer)
    } catch (e) {
      return errors.show(errorText(e))
    }
    await reload()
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
      toast('Der Zugang ist widerrufen.')
    } catch (e) {
      toast(errorText(e), 'error')
    }
    await reload()
    refocus()
  }
  // Der Knopf „Fertig“ verschwindet mit dem Schlüssel; der Fokus geht an die Karte zurück
  const done = () => {
    setCreated(null)
    refocus()
  }

  const refusal = list?.createRefusal ?? null
  const keys = list?.keys ?? []
  const address = `${window.location.origin}/api/v1`
  return (
    <Card ref={card} title={<>Zugänge für andere Programme <span className="badge">Vorschau</span></>}
      aside={list !== null && refusal === null && created === null && <button type="button" className="btn small secondary" onClick={open}>+ Zugang anlegen</button>}>
      <p tabIndex={-1} data-jump-focus="">{INTRO_TEXT}</p>
      <p className="muted">
        Als Vorschau kann sich die Schnittstelle mit jeder Version noch ändern.{' '}
        <a href={DOCS_URL} target="_blank" rel="noreferrer">Anleitung zur Schnittstelle</a>
      </p>
      {created && (
        <div ref={keyBox} tabIndex={-1} role="group" aria-label={`Schlüssel für ${created.entry.name}`} className="stack border-y border-line py-4" data-new-key="">
          <h3>Schlüssel für „{created.entry.name}“</h3>
          <p>{ONCE_TEXT}</p>
          <div className="row">
            <code className="min-w-0 break-all select-all">{created.key}</code>
            <button type="button" className="btn" onClick={() => void copy(created.key, 'Schlüssel')}>Schlüssel kopieren</button>
          </div>
          <div className="row">
            <span className="min-w-0">Adresse der Schnittstelle: <code className="break-all">{address}</code></span>
            <button type="button" className="btn ghost" onClick={() => void copy(address, 'Adresse')}>Adresse kopieren</button>
          </div>
          <div className="row"><button type="button" className="btn secondary" onClick={done}>Fertig</button></div>
        </div>
      )}
      <LoadGate state={state} retry={retry} what="die Zugänge">
        {list?.problem && <NoticeBox level="warning" title="Zugänge nicht lesbar">{list.problem}</NoticeBox>}
        {refusal !== null && <p className="muted">{refusal}</p>}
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
        ) : refusal === null && <EmptyState>Noch kein Programm hat Zugang zu Ihren Daten.</EmptyState>}
      </LoadGate>

      <Drawer open={form !== null} title="Zugang anlegen" value={form} busy={saving.busy} errors={errors} onClose={() => setForm(null)}
        onSubmit={() => { if (form) void submit(form) }}
        actions={form && <button type="button" className="btn" disabled={saving.busy} onClick={() => void submit(form)}>Anlegen</button>}>
        {form && (
          <>
            <Field label="Name" required width="l" hint="Woran Sie ihn wiedererkennen, etwa der Name des Programms." {...errors.field('name')}>
              <input value={form.name} autoComplete="off" onChange={(e) => change({ name: e.target.value }, 'name')} />
            </Field>
            <Field label="Wer benutzt den Zugang?">
              <select value={form.kind} onChange={(e) => change({ kind: e.target.value === 'ai' ? 'ai' : 'program' })}>
                {(['program', 'ai'] as const).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
            </Field>
            {form.kind === 'ai' && <NoticeBox level="warning" title={AI_TITLE}><p>{AI_TEXT}</p></NoticeBox>}
            <fieldset className="field-group">
              <legend className="field-legend">Was darf er lesen?</legend>
              <p>{READ_TEXT}</p>
              <label className="checkline items-start">
                <input type="checkbox" checked={form.names} onChange={(e) => change({ names: e.target.checked })} />
                <span>Auch Namen und Kontaktdaten<br /><span className="muted">{NAMES_TEXT}</span></span>
              </label>
              <label className="checkline items-start">
                <input type="checkbox" checked={form.bank} onChange={(e) => change({ bank: e.target.checked })} />
                <span>Auch Bankdaten<br /><span className="muted">{BANK_TEXT}</span></span>
              </label>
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
                {properties.map((p) => (
                  <label key={p.id} className="checkline">
                    <input type="checkbox" checked={form.properties.includes(p.id)}
                      onChange={(e) => change({ properties: e.target.checked ? [...form.properties, p.id] : form.properties.filter((id) => id !== p.id) }, 'properties')} />
                    <span>{p.name || 'Ohne Namen'}</span>
                  </label>
                ))}
                {errors.field('properties').error && <FieldMessage className="inline-message" error={errors.field('properties').error ?? ''} />}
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
