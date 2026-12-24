// „Brief schreiben“ (#1226): ein freier Brief an einen oder mehrere Empfänger, mit Vorlagen, Vorschau, Druck und Ablage in den
// Unterlagen. Text und Empfänger stehen in freeLetter.ts, der Druck in FreeLetterPrint.tsx. Wer die Empfänger sind,
// entscheidet der Aufrufer (`recipients`, dazu `picker` für eine Auswahl).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { EMPTY_FREE_LETTER, FREE_LETTER_NAME_MAX } from '../../../shared/freeLetter.ts'
import type { FreeLetterAudience, FreeLetterContent, FreeLetterTemplate, FreeLetterTexts, FiledLetterRef } from '../../../shared/types.ts'
import { api, errorText, fmtDate } from '../api'
import { DEPOSIT_SENDER_MISSING_TEXT, depositSenderMissing } from '../depositLetter'
import { FREE_LETTER_PLACE_NOTE, FREE_LETTER_TERMINATION, FREE_LETTER_UNCHECKED, freeLetter, freeLetterProblems, letterGaps, sameTexts, textsOf, type LetterRecipient } from '../freeLetter'
import { browserLinesNote, pageEdges } from '../letterDesignView'
import { letterPdfName, pdfBridge, type PdfProgressState } from '../pdfExport'
import { localToday } from '../periodForm'
import type { PrintOutput } from '../printJob'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import FreeLetterFields from './FreeLetterFields'
import FreeLetterPrint, { useLetterPrintDesigns, type LetterToPrint } from './FreeLetterPrint'
import { NoticeBox } from './Notice'
import PrintButtons, { PdfProgress } from './PrintButtons'
import { RentLetterBody } from './RentLetter'

export default function FreeLetterDrawer({ audience = 'tenant', initial = EMPTY_FREE_LETTER, title, subtitle, recipients, propertyName, filed = [], fileLabel, picker = null, pickerValue = null, noRecipient = 'Wählen Sie mindestens einen Empfänger.', beforePrint, onClose }: {
  audience?: FreeLetterAudience
  // Womit ein leerer Brief beginnt (aus einer Arbeit heraus der Betreff)
  initial?: FreeLetterTexts
  title: string
  subtitle?: string
  recipients: readonly LetterRecipient[]
  propertyName: (id: string) => string
  // Schon abgelegte Briefe an denselben Empfänger, als Ausgangstext
  filed?: readonly FiledLetterRef[]
  fileLabel: string
  picker?: ReactNode
  pickerValue?: unknown
  noRecipient?: string
  // Läuft vor Ablage und Druck (Anschrift merken); ein Fehler hält beides an
  beforePrint?: () => Promise<void>
  onClose: () => void
}) {
  const today = localToday()
  const toast = useToast()
  const confirm = useConfirm()
  const errors = useFormError<string>()
  const working = useSaving()
  const [templates, setTemplates] = useState<FreeLetterTemplate[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [source, setSource] = useState('')
  const [texts, setTexts] = useState<FreeLetterTexts>(initial)
  // Was schon irgendwo liegt (Vorlage, Unterlagen) oder unverändert daraus kommt: Schließen fragt dann nicht
  const [kept, setKept] = useState<FreeLetterTexts>(initial)
  const [name, setName] = useState('')
  const [file, setFile] = useState(true)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const [printing, setPrinting] = useState<{ letters: LetterToPrint[]; output: PrintOutput; title: string } | null>(null)
  const [progress, setProgress] = useState<PdfProgressState | null>(null)
  const pdfCancel = useRef(false)

  const load = useCallback(async () => {
    try {
      const list = await api<unknown>('/api/letter-templates')
      setTemplates(Array.isArray(list) ? (list as FreeLetterTemplate[]).filter((t) => t.audience === audience) : [])
      setLoadError('')
    } catch (e) {
      setLoadError(errorText(e))
    }
  }, [audience])
  useEffect(() => { void load() }, [load])

  const chosen = templates?.find((t) => `t:${t.id}` === source) ?? null
  const designs = useLetterPrintDesigns(recipients.map((r) => r.propertyId), propertyName)
  const gaps = recipients.flatMap((r) => { const g = letterGaps(texts, r); return g.length > 0 ? [{ key: r.key, name: r.name, unitName: r.unitName, text: g.join(' ') }] : [] })
  const shown = recipients.find((r) => r.key === previewKey) ?? recipients[0] ?? null
  const preview = shown ? freeLetter(texts, shown) : null
  const saving = printing?.output === 'pdf'
  const busy = working.busy || saving
  const blocked = recipients.length === 0 ? noRecipient : !designs.ready ? 'Logo und Briefpapier werden geladen …' : null
  const changed = !sameTexts(texts, kept)
  const canFile = recipients.every((r) => r.subject !== null)
  const linesNote = browserLinesNote(pageEdges())

  function choose(next: string) {
    void working.run(async () => {
      if (changed && !(await confirm({ title: 'Text ersetzen?', message: 'Ihr bisheriger Text ist nicht gespeichert und geht verloren.', confirmLabel: 'Ersetzen', danger: true }))) return
      try {
        const template = templates?.find((t) => `t:${t.id}` === next)
        const from: FreeLetterTexts = template ?? (next.startsWith('d:') ? await api<FreeLetterContent>(`/api/documents/${encodeURIComponent(next.slice(2))}/letter`) : initial)
        setTexts(textsOf(from))
        setKept(textsOf(from))
        setSource(next)
        setName(template?.name ?? '')
        errors.clear()
      } catch (e) {
        errors.set(errorText(e))
      }
    })
  }

  // `target`: die gewählte Vorlage überschreiben; ohne wird eine neue angelegt.
  function saveTemplate(target: FreeLetterTemplate | null) {
    void working.run(async () => {
      const problems = [
        ...(name.trim() === '' ? [{ field: 'name', short: 'Bitte geben Sie der Vorlage einen Namen.', text: 'Name der Vorlage: Bitte geben Sie der Vorlage einen Namen.' }] : []),
        ...freeLetterProblems(audience, texts, false),
      ]
      if (problems.length > 0) { errors.report(problems); return }
      try {
        const body = JSON.stringify({ audience, name, ...texts })
        const saved = await api<FreeLetterTemplate>(target ? `/api/letter-templates/${encodeURIComponent(target.id)}` : '/api/letter-templates', { method: target ? 'PUT' : 'POST', body })
        errors.clear()
        setKept(texts)
        setName(saved.name)
        await load()
        setSource(`t:${saved.id}`)
        toast(target ? 'Vorlage geändert.' : 'Vorlage gespeichert.')
      } catch (e) {
        errors.set(`Nicht gespeichert: ${errorText(e)}`)
      }
    })
  }
  function removeTemplate(t: FreeLetterTemplate) {
    void working.run(async () => {
      if (!(await confirm({ title: 'Vorlage löschen?', message: `Die Vorlage „${t.name}“ wird gelöscht. Ihr Text bleibt hier im Fenster stehen, abgelegte Briefe bleiben in den Unterlagen.`, confirmLabel: 'Löschen', danger: true }))) return
      try {
        await api(`/api/letter-templates/${encodeURIComponent(t.id)}`, { method: 'DELETE' })
        setSource('')
        setName('')
        setKept(EMPTY_FREE_LETTER)
        await load()
        toast('Vorlage gelöscht.')
      } catch (e) {
        errors.set(`Nicht gelöscht: ${errorText(e)}`)
      }
    })
  }

  function print(output: PrintOutput) {
    if (blocked !== null || busy) return
    void working.run(async () => {
      const problems = freeLetterProblems(audience, texts)
      if (problems.length > 0) { errors.report(problems); return }
      const ready = recipients.map((r) => ({ r, content: freeLetter(texts, r) }))
      try {
        await beforePrint?.()
      } catch (e) {
        errors.set(`Anschrift nicht gespeichert und nicht gedruckt: ${errorText(e)}`)
        return
      }
      if (file && canFile) {
        try {
          await api('/api/letters', { method: 'POST', body: JSON.stringify({ letters: ready.map(({ r, content }) => ({ ...r.subject, ...(r.contractor !== undefined ? { contractor: r.contractor } : {}), date: today, content })) }) })
          setKept(texts)
        } catch (e) {
          errors.set(`Nicht abgelegt und nicht gedruckt: ${errorText(e)}`)
          return
        }
      }
      errors.clear()
      pdfCancel.current = false
      setPrinting({
        output, title: recipients.length === 1 ? `Brief ${recipients[0]?.name ?? ''}` : `Briefe vom ${fmtDate(today)}`,
        letters: ready.map(({ r, content }) => ({ id: r.key, propertyId: r.propertyId, content, pdfName: letterPdfName({ when: today, what: 'Brief', unit: r.unitName, tenant: r.name }) })),
      })
    })
  }

  const many = recipients.length > 1
  return (
    <Drawer open title={title} {...(subtitle !== undefined ? { subtitle } : {})} width={720} cancelLabel="Schließen" hint="Strg+S druckt · Esc schließt"
      onClose={onClose} onSubmit={() => print('print')} busy={busy} value={changed ? { texts, pickerValue } : { texts: null, pickerValue }} errors={errors}
      actions={<>
        <PrintButtons className="btn" label={many ? `${recipients.length} Briefe drucken` : 'Drucken'} pdfLabel={many ? `${recipients.length} als PDF speichern …` : undefined}
          disabled={blocked !== null || busy} describedBy={blocked !== null ? 'free-letter-blocked' : undefined} onPrint={print} />
        {many && pdfBridge() && <PdfProgress progress={progress} onCancel={() => { pdfCancel.current = true }} />}
        {blocked !== null && <span id="free-letter-blocked" className="muted">{blocked}</span>}
      </>}>
      {designs.loaders}
      {picker}
      {loadError
        ? <NoticeBox level="error" action={`Ihre Vorlagen ließen sich nicht laden. ${loadError}`} fix={{ label: 'Erneut versuchen', onClick: () => void load() }} />
        : (
          <Field label="Womit beginnen?" hint={templates && templates.length === 0 ? 'Noch keine eigene Vorlage. Einen fertigen Text speichern Sie unten als Vorlage.' : undefined}>
            <select value={source} disabled={templates === null || busy} onChange={(e) => choose(e.target.value)}>
              <option value="">Leerer Brief</option>
              {templates && templates.length > 0 && <optgroup label="Eigene Vorlagen">{templates.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>}
              {filed.length > 0 && <optgroup label="Abgelegte Briefe">{filed.map((d) => <option key={d.id} value={`d:${d.id}`}>{`${fmtDate(d.date)}: ${d.title}`}</option>)}</optgroup>}
            </select>
          </Field>
        )}
      <FreeLetterFields audience={audience} texts={texts} errors={errors} onChange={setTexts}
        // An einen Dienstleister nur, was es zu ihm gibt: ohne Arbeit wären fünf Chips leer
        {...(audience === 'contractor' ? { offered: (field: string) => recipients.some((r) => (r.values[field] ?? '') !== '') } : {})} />
      <p className="muted m-0">{audience === 'tenant' ? `${FREE_LETTER_TERMINATION} ` : shown?.values.Ort ? `${FREE_LETTER_PLACE_NOTE} ` : ''}{FREE_LETTER_UNCHECKED}</p>
      <details className="extra-details">
        <summary>Als Vorlage speichern</summary>
        <p className="muted">Die Vorlage behält die Platzhalter und steht bei jedem Brief dieser Art unter „Womit beginnen?“, für alle Objekte.</p>
        <Field label="Name der Vorlage" {...errors.field('name')}>
          <input value={name} maxLength={FREE_LETTER_NAME_MAX} placeholder={audience === 'tenant' ? 'z. B. Hinweis Schornsteinfeger' : 'z. B. Reklamation'} onChange={(e) => { setName(e.target.value); errors.clearField('name') }} />
        </Field>
        <div className="flex gap-2 flex-wrap items-center">
          {chosen && <button type="button" className="btn secondary" disabled={busy || (!changed && name === chosen.name)} onClick={() => saveTemplate(chosen)}>Vorlage ändern</button>}
          <button type="button" className="btn secondary" disabled={busy || (chosen !== null && name.trim() === chosen.name)} onClick={() => saveTemplate(null)}>Als neue Vorlage speichern</button>
          {chosen && <button type="button" className="btn ghost" disabled={busy} onClick={() => removeTemplate(chosen)}>Vorlage löschen …</button>}
        </div>
      </details>
      {canFile && <label className="checkline">
        <input type="checkbox" checked={file} onChange={(e) => setFile(e.target.checked)} />
        <span>{fileLabel}<span className="muted"> Der Text liegt dann beim Drucken dort und lässt sich wieder öffnen und drucken. Ohne Haken wird der Brief nicht gespeichert.</span></span>
      </label>}
      {gaps.length > 0 && (
        <NoticeBox level="warning" title={many ? `Bei ${gaps.length} von ${recipients.length} Empfängern fehlen Angaben` : 'Es fehlen Angaben'} {...(many ? {} : { action: gaps[0]?.text ?? '' })}>
          {many && <ul>{gaps.map((g) => <li key={g.key}><strong>{g.name}{g.unitName && ` (${g.unitName})`}</strong>: {g.text}</li>)}</ul>}
        </NoticeBox>
      )}
      {designs.notices}
      {linesNote && <p className="muted m-0">{linesNote}</p>}
      {preview && designs.ready && depositSenderMissing(preview, designs.paper) && <p className="muted">{DEPOSIT_SENDER_MISSING_TEXT}</p>}
      {preview && (
        <section aria-label="Vorschau" className="field-group">
          <h3>Vorschau</h3>
          {many && (
            <Field label="Brief an">
              <select value={shown?.key ?? ''} onChange={(e) => setPreviewKey(e.target.value)}>
                {recipients.map((r) => <option key={r.key} value={r.key}>{r.unitName ? `${r.name} (${r.unitName})` : r.name}</option>)}
              </select>
            </Field>
          )}
          <address className="not-italic mb-4">{preview.head.recipient.map((l, i) => <div key={i}>{l}</div>)}</address>
          <div className="letter-body"><RentLetterBody view={{ kind: 'free', letter: preview }} /></div>
        </section>
      )}
      {printing && (
        <FreeLetterPrint letters={printing.letters} designs={designs} output={printing.output} title={printing.title}
          onProgress={setProgress} cancelled={() => pdfCancel.current} onDone={() => { setPrinting(null); setProgress(null) }} />
      )}
    </Drawer>
  )
}
