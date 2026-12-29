// „Nachberechnung“ auf der Seite Abrechnung (#1021): nur an einer Abrechnung, die mit Vorbehalt abgeschlossen ist. Die Karte
// sagt, was noch offen ist, und führt die angelegten Nachberechnungen mit Versanddatum und Schreiben; das Fenster „anlegen“
// zeigt vor dem Einfrieren jede Zahl. Texte und Ansichten in supplementView.ts.
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { dayOfStamp } from '../../../shared/today.ts'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import type { JumpProps } from '../focus'
import { paperVars, PAPER_PAGE_CSS, type PrintedDesign } from '../letterDesignView'
import { letterPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import { startPrint, type PrintOutput } from '../printJob'
import { withProperty } from '../property'
import { sentAtRefusal } from '../sentAtStep'
import { softBreak } from '../softBreak'
import { backdatedText, choiceOf, confirmedReplaces, effectText, excuseText, keyChanges, lateEarlierText, lateShippingText, lateText, NOT_REPLACED, replacementLabel, REPLACEMENT_INTRO, reservationText, resultText, supplementCauseNotice, supplementLetterView, supplementTitle, unchangedCategories, unchangedQuestion, type Choice, type SupplementLetterView } from '../supplementView'
import type { Supplement, SupplementPreview, SupplementsAnswer } from '../types'
import { useSaving } from '../useSaving'
import Card from './Card'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import { LetterClose, LetterHead, PrintPages } from './Letter'
import { NoticeBox } from './Notice'
import PaymentQr from './PaymentQr'
import PrintButtons, { useSheetPdf } from './PrintButtons'
import { useLetterDesign } from './RentIncreaseLetter'
import Table from './Table'

type Common = { path: string; propertyId: string | null; onSaved: (a: SupplementsAnswer) => Promise<void> | void }

export default function SupplementCard({ path, propertyId, answer, periodTo, jump, onSaved }: Common & { answer: SupplementsAnswer; periodTo: string; jump: JumpProps }) {
  const [creating, setCreating] = useState(false)
  const [shown, setShown] = useState<Supplement | null>(null)
  const last = answer.supplements.at(-1)
  return (
    <Card title="Nachberechnung" tabIndex={-1} {...jump}
      aside={<button type="button" className="btn small secondary" onClick={() => setCreating(true)}>Nachberechnung anlegen …</button>}>
      <p className="muted">{reservationText(answer)}</p>
      {answer.supplements.length > 0 && (
        <Table className="stacked" aria-label="Nachberechnungen">
          <thead>
            <tr>
              <th scope="col">Kostenart</th>
              <th scope="col">Ergebnis</th>
              <th scope="col">Versendet am</th>
              <th scope="col"><span className="sr-only">Aktion</span></th>
            </tr>
          </thead>
          <tbody>
            {answer.supplements.map((s) => (
              <SupplementRow key={`${s.id}|${s.sentAt ?? ''}`} supplement={s} removable={s === last} path={path} propertyId={propertyId} periodTo={periodTo} onSaved={onSaved} onShow={() => setShown(s)} />
            ))}
          </tbody>
        </Table>
      )}
      {creating && <NewSupplementDrawer path={path} propertyId={propertyId} answer={answer} onSaved={onSaved} onClose={() => setCreating(false)} />}
      {shown && <SupplementLettersDrawer supplement={shown} propertyId={propertyId} onClose={() => setShown(null)} />}
    </Card>
  )
}

function SupplementRow({ supplement: s, removable, path, propertyId, periodTo, onSaved, onShow }: Common & { supplement: Supplement; removable: boolean; periodTo: string; onShow: () => void }) {
  const [sentAt, setSentAt] = useState(s.sentAt ?? '')
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const url = withProperty(`${path}/supplements/${encodeURIComponent(s.id)}`, propertyId)
  const late = lateShippingText(s, sentAt, localToday())
  const backdated = backdatedText(s, sentAt)
  const about = <span className="sr-only">{`(${supplementTitle(s)})`}</span>
  async function save() {
    const refusal = sentAtRefusal(sentAt, periodTo, localToday())
    if (refusal) { toast(refusal, 'error'); return }
    try {
      await onSaved(await api<SupplementsAnswer>(url, { method: 'PUT', body: JSON.stringify({ sentAt: sentAt || null }) }))
      toast(sentAt ? `Versanddatum ${fmtDate(sentAt)} gespeichert.` : 'Versanddatum entfernt.')
    } catch (e) { toast(errorText(e), 'error') }
  }
  async function remove() {
    if (s.keep) { toast(s.keep, 'error'); return }
    if (!(await confirm({ title: 'Nachberechnung löschen?', message: `Die Nachberechnung ${supplementTitle(s)} wird mit ihren Schreiben gelöscht. Sie können sie danach neu anlegen.`, confirmLabel: 'Löschen', danger: true }))) return
    try {
      await onSaved(await api<SupplementsAnswer>(url, { method: 'DELETE' }))
      toast('Nachberechnung gelöscht.')
    } catch (e) { toast(errorText(e), 'error') }
  }
  return (
    <>
    <tr>
      <td data-label="Kostenart">{s.stand.categories.join(', ')}<div className="muted">{`angelegt am ${fmtDate(dayOfStamp(s.createdAt))}`}</div></td>
      <td data-label="Ergebnis">{s.stand.statements.map((st) => <div key={st.tenancyId}>{`${st.tenantName}: ${resultText(st.balanceCents)}`}</div>)}</td>
      <td data-label="Versendet am">
        <span className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label={`Versendet am (${supplementTitle(s)})`} value={sentAt} disabled={saving.busy} onChange={(e) => setSentAt(e.target.value)} />
          {sentAt !== (s.sentAt ?? '') && <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(save)}>Speichern{' '}{about}</button>}
        </span>
      </td>
      <td className="actions"><div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-end">
        <button type="button" className="btn small secondary" onClick={onShow}>Schreiben …{' '}{about}</button>
        {removable && s.sentAt === null && <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(remove)}>Löschen{' '}{about}</button>}
      </div></td>
    </tr>
    {(late || backdated) && (
      <tr><td colSpan={4}><div role="status" className="field-group">
        {late && <NoticeBox level="warning" title="Nachzahlung nach der Frist?" action={late} />}
        {backdated && <NoticeBox level="warning" title="Versand vor dem Anlegen?" action={backdated} />}
      </div></td></tr>
    )}
    </>
  )
}

type CreateField = 'categories' | 'receivedOn'
function NewSupplementDrawer({ path, propertyId, answer, onSaved, onClose }: Common & { answer: SupplementsAnswer; onClose: () => void }) {
  const [categories, setCategories] = useState(() => (answer.open.length > 0 ? answer.open : answer.reservations))
  const [receivedOn, setReceivedOn] = useState('')
  const [claimLate, setClaimLate] = useState(false)
  // Je neuer Position die gewählte entfallene; an den Server geht nur, was bestätigt ist
  const [chosen, setChosen] = useState<Record<string, Choice>>({})
  const [preview, setPreview] = useState<{ key: string; data: SupplementPreview | null; error: string } | null>(null)
  const errors = useFormError<CreateField>()
  const confirm = useConfirm()
  const saving = useSaving()
  const toast = useToast()
  const request = { categories, receivedOn: receivedOn || null, claimLate, replaces: confirmedReplaces(chosen) }
  const key = JSON.stringify(request)
  const load = useCallback(async (signal?: AbortSignal) => {
    if (categories.length === 0) { setPreview({ key, data: null, error: '' }); return }
    try {
      const data = await api<SupplementPreview>(withProperty(`${path}/supplements/preview`, propertyId), { method: 'POST', body: key, ...(signal ? { signal } : {}) })
      if (!signal?.aborted) setPreview({ key, data, error: '' })
    } catch (e) {
      if (!signal?.aborted) setPreview({ key, data: null, error: errorText(e) })
    }
  }, [key, path, propertyId])
  useEffect(() => {
    const ctl = new AbortController()
    void load(ctl.signal)
    return () => ctl.abort()
  }, [load])
  const current = preview?.key === key ? preview : null
  const p = current?.data ?? null
  // Auch während neu gerechnet wird, sonst verschwände das eben bediente Kästchen samt Fokus
  const shown = (current ?? preview)?.data ?? null
  const replacements = claimLate ? [] : shown?.replacements ?? []
  // Auch am Haken: Vorausgewählt ist jede offene Kostenart, auch eine, deren Rechnung noch aussteht (#1525)
  const same = shown ? unchangedCategories(shown) : []
  const late = p ? lateText(p, answer.deadline) : null
  const earlier = p ? lateEarlierText(p) : null
  const excuse = p ? excuseText(p, answer.deadlinePassed) : null
  const cause = p ? supplementCauseNotice(p) : null
  const keys = p ? keyChanges(p.stand) : []
  async function submit() {
    if (categories.length === 0) { errors.report([{ field: 'categories', short: 'Kostenart wählen', text: 'Wählen Sie mindestens eine Kostenart.' }]); return }
    if (!p) return
    try {
      const next = await api<SupplementsAnswer>(withProperty(`${path}/supplements`, propertyId), { method: 'POST', body: JSON.stringify({ ...request, token: p.token }) })
      await onSaved(next)
      toast('Nachberechnung angelegt. Drucken Sie die Schreiben und tragen Sie danach das Versanddatum ein.')
      onClose()
    } catch (e) {
      errors.show(errorText(e))
      await load()
    }
  }
  // Die Rückfrage steht vor `saving.run`: Ein gesperrter Knopf bekäme nach „Abbrechen“ den Fokus nicht zurück
  const unchanged = p ? unchangedQuestion(p, answer.open) : null
  const restrained = p?.cause?.kind === 'calculation' || unchanged !== null
  async function create() {
    if (saving.busy) return
    if (unchanged && !(await confirm({ title: unchanged.title, message: unchanged.parts.map((t) => <p key={t}>{t}</p>), confirmLabel: 'Trotzdem anlegen', defaultChoice: 'cancel' }))) return
    await saving.run(submit)
  }
  return (
    <Drawer open title="Nachberechnung anlegen" width={720} onClose={onClose} value={{ categories, receivedOn, claimLate, chosen }} busy={saving.busy} errors={errors} onSubmit={() => void create()}
      actions={<button type="button" className={restrained ? 'btn secondary' : 'btn'} disabled={saving.busy || !p} onClick={() => void create()}>Nachberechnung anlegen</button>}>
      <div className="field-group">
        <p className="muted m-0">Mietfuchs rechnet den Zeitraum mit den heute erfassten Kosten und stellt nur den Unterschied bei den gewählten Kostenarten in Rechnung. Die Abrechnung selbst bleibt, wie sie versandt wurde.</p>
        <fieldset className="field-group">
          <legend className="field-legend">Kostenarten, zu denen jetzt alles vorliegt</legend>
          {answer.reservations.map((c) => (
            <label key={c} className="checkline">
              <input type="checkbox" checked={categories.includes(c)} onChange={(e) => setCategories(answer.reservations.filter((x) => (x === c ? e.target.checked : categories.includes(x))))} />{' '}
              {!answer.open.includes(c) ? `${c} (schon nachberechnet)` : categories.includes(c) && same.includes(c) ? `${c} (seit dem Abschluss nichts geändert)` : c}
            </label>
          ))}
        </fieldset>
        {answer.deadlinePassed && (
          <Field label="Rechnung oder Bescheid eingegangen am" width="s" {...errors.field('receivedOn')}
            hint="Nach der Abrechnungsfrist zählt, wann die Unterlagen bei Ihnen eingingen. Kamen mehrere an verschiedenen Tagen, nehmen Sie den frühesten oder legen Sie je Kostenart eine eigene Nachberechnung an.">
            <input type="date" value={receivedOn} max={localToday()} onChange={(e) => setReceivedOn(e.target.value)} />
          </Field>
        )}
        {current?.error && <NoticeBox level="error" title="Noch nicht möglich" action={current.error} />}
        {keys.length > 0 && (
          <NoticeBox level="warning" title="Umlageschlüssel geändert">
            {keys.map((k) => <div key={k}>{k}</div>)}
            <div>Das Schreiben rechnet mit dem neuen Schlüssel. War der Wechsel nicht gewollt oder nicht vereinbart, stellen Sie auf der Seite Kosten zuerst den bisherigen Schlüssel ein.</div>
          </NoticeBox>
        )}
        {cause && <NoticeBox level={cause.level} title={cause.title} action={cause.text} />}
        {excuse && <NoticeBox level="hint" title="Nach der Abrechnungsfrist" action={excuse} />}
        {p?.notes.map((n) => <NoticeBox key={n} level="hint" title="Bitte prüfen" action={n} />)}
        {replacements.length > 0 && (
          <NoticeBox level="warning" title="Ersetzt eine neue Rechnung eine frühere?">
            <div>{REPLACEMENT_INTRO}</div>
            {replacements.map((r) => {
              const c = choiceOf(r, chosen[r.costItemId])
              const set = (next: Partial<Choice>) => setChosen({ ...chosen, [r.costItemId]: { ...c, ...next } })
              return (
                <fieldset key={r.costItemId} className="field-group mt-2">
                  <legend className="field-legend">{`Neu: ${replacementLabel(r)}`}</legend>
                  <Field label="Ersetzt" {...(c.suggested ? { hint: 'Vorschlag, weil die Bezeichnung passt. Er zählt erst, wenn Sie ihn bestätigen.' } : {})}>
                    <select value={c.id} onChange={(e) => set({ id: e.target.value, confirmed: false })}>
                      <option value="">Bitte wählen</option>
                      <option value={NOT_REPLACED}>Keine, es sind andere Kosten</option>
                      {r.options.map((o) => <option key={o.costItemId} value={o.costItemId}>{replacementLabel(o)}</option>)}
                    </select>
                  </Field>
                  {c.id !== '' && c.id !== NOT_REPLACED && (
                    <>
                      <label className="checkline"><input type="checkbox" aria-describedby={`supplement-effect-${r.costItemId}`} checked={c.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} /> Ja, beide betreffen dieselbe Leistung</label>
                      <p id={`supplement-effect-${r.costItemId}`} className="m-0"><strong>{effectText(r, c.id)}</strong></p>
                    </>
                  )}
                </fieldset>
              )
            })}
          </NoticeBox>
        )}
        {late && (
          <NoticeBox level="warning" title="Frist für Nachzahlungen abgelaufen">
            <div>{late}</div>
            {earlier && <div>{earlier}</div>}
            <fieldset className="field-group mt-2">
              <legend className="field-legend">Wie weiter?</legend>
              <label className="checkline"><input type="radio" name="supplement-late" checked={!claimLate} onChange={() => setClaimLate(false)} /> Nur Guthaben weitergeben (empfohlen)</label>
              <label className="checkline"><input type="radio" name="supplement-late" checked={claimLate} onChange={() => setClaimLate(true)} /> Nachzahlungen trotzdem fordern, ich habe die Verspätung nicht zu vertreten</label>
            </fieldset>
          </NoticeBox>
        )}
        {p && (
          <Table className="stacked" aria-label="Ergebnis je Mieter">
            <thead><tr><th scope="col">Mieter</th><th scope="col" className="num">Bisher</th><th scope="col" className="num">Jetzt</th><th scope="col">Ergebnis</th></tr></thead>
            <tbody>
              {p.stand.statements.map((st) => (
                <tr key={st.tenancyId}>
                  <td data-label="Mieter">{st.tenantName}<div className="muted">{st.unitName}</div></td>
                  <td data-label="Bisher" className="num">{fmtEuro(st.rows.reduce((a, r) => a + r.beforeCents, 0))}</td>
                  <td data-label="Jetzt" className="num">{fmtEuro(st.rows.reduce((a, r) => a + r.nowCents, 0))}</td>
                  <td data-label="Ergebnis"><strong>{resultText(st.balanceCents)}</strong>{st.withheld && <div className="muted">{`${fmtEuro(st.withheld.cents)} mehr bei ${st.withheld.categories.join(', ')} nicht gefordert`}</div>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </Drawer>
  )
}

function LetterText({ view: v }: { view: SupplementLetterView }) {
  const qr = v.qr && <PaymentQr data={v.qr} />
  const qrLast = v.after.length < 2
  return (
    <>
      <p className="letter-subject">{v.subject}</p>
      <p>{v.salutation}</p>
      <p>{softBreak(v.intro)}</p>
      {v.rows.length > 0 && (
        <div className="reminder-letter-table">
          <Table aria-label="Aufstellung der Nachberechnung">
            <thead><tr><th scope="col">Kosten</th><th scope="col" className="num">Gesamt</th><th scope="col" className="num">Ihr Anteil bisher</th><th scope="col" className="num">Ihr Anteil jetzt</th><th scope="col" className="num">Unterschied</th></tr></thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.id}>
                  <td>{softBreak(r.label)}<div className="muted">{softBreak(r.detail)}</div></td>
                  <td className="num">{fmtEuro(r.totalCents)}</td><td className="num">{fmtEuro(r.beforeCents)}</td><td className="num">{fmtEuro(r.nowCents)}</td><td className="num">{fmtEuro(r.differenceCents)}</td>
                </tr>
              ))}
              <tr><td colSpan={4}><strong>{v.totalLabel}</strong></td><td className="num"><strong>{fmtEuro(v.totalCents)}</strong></td></tr>
            </tbody>
          </Table>
        </div>
      )}
      <p>{v.result}</p>
      {!qrLast && qr}
      {v.after.slice(0, -2).map((t) => <p key={t}>{t}</p>)}
      {/* Läuft das Schreiben über, kommt mit Belegsatz und Gruß noch ein Block aufs zweite Blatt: der Absatz davor, sonst der Code */}
      <LetterClose greeting={v.greeting} signature={v.signature}>{qrLast && qr}{v.after.slice(-2).map((t) => <p key={t}>{t}</p>)}</LetterClose>
    </>
  )
}

function Sheet({ view: v, design }: { view: SupplementLetterView; design: PrintedDesign }) {
  const paged = !!design.paper
  const letter = (
    <section className={paged ? 'letter letter-paged' : 'letter'} aria-label={`Schreiben an ${v.head.recipient[0] ?? ''}`}>
      <LetterHead {...v.head} foldMarks={false} logo={design.logo} paper={design.paper} />
      <div className="letter-body"><LetterText view={v} /></div>
    </section>
  )
  return paged ? <PrintPages footnote={null} paper follow={design.follow}>{letter}</PrintPages> : letter
}

function SupplementPrint({ title, output, pdfName, views, propertyId, onDone }: { title: string; output: PrintOutput; pdfName: string; views: SupplementLetterView[]; propertyId: string | null; onDone: () => void }) {
  const design = useLetterDesign(propertyId)
  const pdf = useSheetPdf(output, pdfName, 'body > .reminder-print')
  useEffect(() => {
    if (!design.ready) return
    document.body.classList.add('print-reminder')
    const job = startPrint({ title, pdf, onDone: () => { document.body.classList.remove('print-reminder'); onDone() } })
    return () => { job.cancel(); document.body.classList.remove('print-reminder') }
  }, [design.ready, output])
  return createPortal(
    <div className={design.paper ? 'reminder-print paper-print' : 'reminder-print'} style={design.margins ? paperVars(design.margins) : undefined}>
      {design.paper && <style>{PAPER_PAGE_CSS}</style>}
      {views.map((v) => <div key={v.tenancyId} className="supplement-print-item"><Sheet view={v} design={design} /></div>)}
    </div>,
    document.body,
  )
}

function SupplementLettersDrawer({ supplement: s, propertyId, onClose }: { supplement: Supplement; propertyId: string | null; onClose: () => void }) {
  const date = s.sentAt ?? localToday()
  const [scope, setScope] = useState('all')
  const [printing, setPrinting] = useState<{ views: SupplementLetterView[]; output: PrintOutput } | null>(null)
  const views = s.stand.statements.filter((st) => scope === 'all' || st.tenancyId === scope).flatMap((st) => { const v = supplementLetterView(s.stand, st.tenancyId, date); return v ? [v] : [] })
  const one = scope === 'all' ? null : s.stand.statements.find((st) => st.tenancyId === scope)
  return (
    <Drawer open title={`Schreiben zur Nachberechnung ${s.stand.categories.join(', ')}`} width={820} cancelLabel="Schließen" onClose={onClose} value={s.id} busy={printing?.output === 'pdf'}
      actions={<PrintButtons className="btn" disabled={printing?.output === 'pdf'} onPrint={(output) => setPrinting({ views, output })} />}>
      <Field label="Schreiben an" width="m">
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">Alle Mieter</option>
          {s.stand.statements.map((st) => <option key={st.tenancyId} value={st.tenancyId}>{`${st.tenantName} (${st.unitName})`}</option>)}
        </select>
      </Field>
      {views.map((v) => (
        <section key={v.tenancyId} aria-label={`Vorschau ${v.head.recipient[0] ?? ''}`} className="field-group">
          <h3>{v.head.recipient[0]}</h3>
          <div className="letter-body"><LetterText view={v} /></div>
        </section>
      ))}
      {printing && (
        <SupplementPrint title="Nachberechnung" output={printing.output} views={printing.views} propertyId={propertyId}
          pdfName={letterPdfName({ when: date, what: 'Nachberechnung', unit: one?.unitName, tenant: one?.tenantName ?? 'Alle Mieter' })} onDone={() => setPrinting(null)} />
      )}
    </Drawer>
  )
}
