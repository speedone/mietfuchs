// Gespeicherte Ansichten der Berichte (#1147): Kacheln oben auf der Seite „Berichte“ (`SavedViewTiles`), „Ansicht speichern“ und
// die offene Ansicht in der Leiste des Berichts (`SaveViewButton`, `OpenViewRow`), dazu zwei kleine Fenster. Regeln und Sätze in
// reportViewState.ts. Ein Bericht ist kein Formular: Eine geänderte Ansicht fragt beim Verlassen nie nach.
import { useEffect, useRef, useState } from 'react'
import { api, errorText } from '../api'
import { propertyName } from '../propertyView'
import { emptyCosts, choiceOf, hasGone, isChanged, nextSettings, openSettings, placeWords, settingsOf, summaryText, timeChoice, viewStanding } from '../reportViewState'
import type { ReportSelection } from '../reportFilterState'
import type { ReportStock } from '../reports'
import { loadReportViews, useSavedViews, type SavedViews } from '../savedReportViews'
import { ifUnchanged, isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import { readStoredChoice } from '../storedChoice'
import type { FilterGroup } from '../tableView'
import { useSaving } from '../useSaving'
import { focusPageTitle } from '../focus'
import { REPORT_VIEW_NAME_LONG, REPORT_VIEW_NAME_MAX, REPORT_VIEW_NAME_MISSING, reportViewName, reportViewNameTaken, viewWithName } from '../../../shared/reportViews.ts'
import type { Property, SavedReportView } from '../../../shared/types.ts'
import Card from './Card'
import Drawer from './Drawer'
import { ErrorSummary, useFormError } from './ErrorSummary'
import Field from './Field'
import { useConfirm, useToast } from './feedback'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'

const STALE_FIELDS: StaleFields = { name: 'Name', settings: 'Auswahl' }
const NAME_HINT = 'Etwa „Offene Posten für die Steuerberatung“.'

function nameProblem(views: readonly SavedReportView[], name: string, ownId: string | null): string | null {
  const text = reportViewName(name)
  if (text === '') return REPORT_VIEW_NAME_MISSING
  if (text.length > REPORT_VIEW_NAME_MAX) return REPORT_VIEW_NAME_LONG
  const taken = viewWithName(views, text, ownId)
  return taken ? reportViewNameTaken(taken.name) : null
}

// ---------- Auf der Seite ----------

// Erst zu sehen, wenn es eine Ansicht gibt oder sie sich nicht laden ließen
export function SavedViewTiles({ saved, stock, properties, onOpen }: { saved: SavedViews; stock: ReportStock; properties: readonly Property[]; onOpen: (view: SavedReportView) => void }) {
  const [editing, setEditing] = useState<SavedReportView | null>(null)
  const { views, state, retry, reload } = saved
  if (state.phase === 'loading' || (state.phase === 'ready' && views.length === 0 && editing === null)) return null
  const done = (removed: boolean) => {
    setEditing(null)
    void reload().catch(() => { /* der alte Stand bleibt stehen */ })
    // Der Knopf „Bearbeiten“ verschwindet mit der Ansicht
    if (removed) focusPageTitle()
  }
  return (
    <section aria-labelledby="berichte-ansichten" className="no-print mb-4">
      <h2 id="berichte-ansichten" className="help-section">Gespeicherte Ansichten</h2>
      <LoadGate state={state} retry={retry} what="Gespeicherte Ansichten">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 list-none m-0 p-0">
          {views.map((v) => {
            const { reason } = viewStanding(v, stock)
            const text = v.settings.v === 1 ? summaryText(v.report, v.settings, properties) : ''
            return (
              <li key={v.id} className="flex">
                <Card level={3} title={v.name} className="flex flex-1 flex-col gap-2 m-0 wrap-anywhere">
                  {text !== '' && <p className="muted m-0">{text}</p>}
                  {reason !== null && <p className="text-s m-0">{reason}</p>}
                  <div className="mt-auto pt-1 flex flex-wrap gap-2">
                    {reason === null && <button type="button" className="btn small secondary" data-saved-view={v.id} onClick={() => onOpen(v)}>Ansehen{' '}<span className="sr-only">({v.name})</span></button>}
                    <button type="button" className="btn small secondary" onClick={() => setEditing(v)}>✎ Bearbeiten<span className="sr-only">: {v.name}</span></button>
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      </LoadGate>
      {editing && <EditViewDrawer view={editing} views={views} onClose={() => setEditing(null)} onDone={done} onStale={() => void reload().catch(() => {})} />}
    </section>
  )
}

function EditViewDrawer({ view, views, onClose, onDone, onStale }: { view: SavedReportView; views: readonly SavedReportView[]; onClose: () => void; onDone: (removed: boolean) => void; onStale: () => void }) {
  const [name, setName] = useState(view.name)
  const seen = useSeenRecord(view.id, [view], { load: () => loadReportViews(), adopt: (now) => setName(now.name) })
  const errors = useFormError<'name'>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const path = `/api/report-views/${encodeURIComponent(view.id)}`
  async function submit() {
    const problem = nameProblem(views, name, view.id)
    if (problem) return errors.show(problem, 'name')
    try {
      const next = await api<SavedReportView>(path, { method: 'PUT', body: JSON.stringify({ name: reportViewName(name), ...ifUnchanged(seen.current) }) })
      toast(`Ansicht „${next.name}“ gespeichert.`)
      onDone(false)
    } catch (e) {
      errors.show(staleText(e, seen.current, STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale()
    }
  }
  async function remove() {
    const ok = await confirm({ title: `Ansicht „${view.name}“ löschen?`, message: 'Gelöscht wird nur die gemerkte Auswahl. Der Bericht und Ihre Daten bleiben; über den Verlauf lässt sich die Ansicht zurückholen.', confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(path, { method: 'DELETE' })
      toast(`Ansicht „${view.name}“ gelöscht.`)
      onDone(true)
    } catch (e) {
      errors.show(errorText(e))
    }
  }
  return (
    <Drawer open title="Ansicht bearbeiten" onClose={onClose} value={name} busy={saving.busy} errors={errors} remove={{ onRemove: () => void remove() }} onSubmit={() => void saving.run(submit)}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <Field label="Name" required {...errors.field('name')} hint="Auswahl, Zeitraum und Filter ändern Sie im Bericht: Ansicht öffnen, neu wählen, „Änderungen speichern“.">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Drawer>
  )
}

// ---------- Im Bericht ----------

const openOf = (saved: SavedViews | null, sel: ReportSelection): SavedReportView | null => saved?.views.find((v) => v.id === saved.openId && v.report === sel.view && v.settings.v === 1) ?? null
// Der Haken steht in der Sitzung; der Bericht zeichnet seine Leiste neu, wenn er sich ändert
const currentChoice = (sel: ReportSelection): boolean | null => { const own = choiceOf(sel.view); return own ? readStoredChoice(own.key) : null }
const noneChosen = (sel: ReportSelection): boolean => sel.canChoose && sel.filter.properties.kind === 'some' && sel.chosen.length === 0
const focusReportTitle = () => document.querySelector<HTMLElement>('[data-report-title]')?.focus()

// Neben Drucken und CSV, solange keine Ansicht offen ist; dann steht alles in ihrer Zeile
export function SaveViewButton({ sel }: { sel: ReportSelection }) {
  const saved = useSavedViews()
  const [adding, setAdding] = useState(false)
  if (!saved || saved.state.phase !== 'ready') return null
  return (
    <>
      {(openOf(saved, sel) === null || adding) && !noneChosen(sel) && <button type="button" className="btn ghost" onClick={() => setAdding(true)}>Ansicht speichern</button>}
      {adding && <NewViewDrawer sel={sel} saved={saved} onClose={() => setAdding(false)} />}
    </>
  )
}

export function OpenViewRow({ sel, groups, loaded }: { sel: ReportSelection; groups: readonly FilterGroup[]; loaded: boolean }) {
  const saved = useSavedViews()
  const [adding, setAdding] = useState(false)
  const errors = useFormError()
  const saving = useSaving()
  const toast = useToast()
  const view = openOf(saved, sel)
  // Mit dem Speichern verschwindet der Knopf; der Fokus geht dann auf den Titel statt ins Leere
  const edited = view !== null && isChanged(sel.view, view.settings, sel.filter, sel.properties, currentChoice(sel))
  const changed = edited || (view !== null && hasGone(view.settings, sel.properties))
  const had = useRef(changed)
  useEffect(() => {
    if (had.current && !changed && (document.activeElement === null || document.activeElement === document.body)) focusReportTitle()
    had.current = changed
  }, [changed])
  if (!saved) return null
  if (!view) return <ErrorSummary errors={errors} />
  const missing = openSettings(sel.view, view.settings, sel.properties).missing
  const noCosts = loaded ? emptyCosts(groups) : null
  const all = [...missing, ...(noCosts ? [noCosts] : [])]
  async function save() {
    if (!view || !saved) return
    errors.clear()
    try {
      const settings = nextSettings(sel.view, view.settings, sel.filter, sel.properties, currentChoice(sel))
      const next = await api<SavedReportView>(`/api/report-views/${encodeURIComponent(view.id)}`, { method: 'PUT', body: JSON.stringify({ settings, ...ifUnchanged(view) }) })
      await saved.reload()
      toast(`Ansicht „${next.name}“ gespeichert: ${summaryText(next.report, next.settings, sel.properties)}.`)
    } catch (e) {
      errors.show(isStale(e) ? 'Die Ansicht wurde inzwischen geändert. Gespeichert wurde nichts. „Änderungen speichern“ ersetzt jetzt den neuen Stand; wollen Sie beide behalten, speichern Sie Ihre Auswahl als neue Ansicht.' : errorText(e))
      void saved.reload().catch(() => {})
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Gespeicherte Ansicht">
        <p className="m-0 min-w-0 wrap-anywhere">Ansicht <strong>{view.name}</strong>{edited && <span className="muted"> (geändert, nicht gespeichert)</span>}</p>
        {changed && !noneChosen(sel) && (
          <>
            <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(save)}>Änderungen speichern</button>
            <button type="button" className="btn small ghost" onClick={() => setAdding(true)}>Als neue Ansicht speichern</button>
          </>
        )}
      </div>
      <ErrorSummary errors={errors} />
      {all.length > 0 && <NoticeBox level="warning" title="Die Ansicht zeigt nicht alles, was gespeichert war" action={all.join(' ')} />}
      {adding && <NewViewDrawer sel={sel} saved={saved} onClose={() => setAdding(false)} />}
    </>
  )
}

function NewViewDrawer({ sel, saved, onClose }: { sel: ReportSelection; saved: SavedViews; onClose: () => void }) {
  const { scope, filter, current, properties } = sel
  const time = timeChoice(scope, filter.time, sel.year, sel.defaultYear)
  // Nur das Objekt der Seitenleiste zu sehen kann beides heißen: dieses Haus oder das jeweils gewählte
  const place = sel.canChoose && !scope.compares && filter.properties.kind === 'current' ? current : null
  const [form, setForm] = useState({ name: '', place: 'fixed', time: typeof time === 'string' ? 'moving' : time.preset })
  const errors = useFormError<'name'>()
  const saving = useSaving()
  const toast = useToast()
  const next = {
    ...filter,
    ...(place && form.place === 'fixed' ? { properties: { kind: 'some' as const, ids: [place.id] } } : {}),
    ...(typeof time === 'string' ? {} : { time: form.time === 'fixed' ? time.fixed.time : { kind: 'default' as const } }),
  }
  const settings = settingsOf(sel.view, next, properties, currentChoice(sel))
  async function submit() {
    const problem = nameProblem(saved.views, form.name, null)
    if (problem) return errors.show(problem, 'name')
    try {
      const view = await api<SavedReportView>('/api/report-views', { method: 'POST', body: JSON.stringify({ name: reportViewName(form.name), report: sel.view, settings }) })
      // Erst der Bericht, dann die Ansicht: Er zeigt, was gespeichert ist, und sie gilt nicht gleich als geändert
      sel.setFilter(next)
      saved.setOpenId(view.id)
      await saved.reload().catch(() => { /* steht beim nächsten Laden da */ })
      toast(`Ansicht „${view.name}“ gespeichert. Sie steht oben auf der Seite „Berichte“.`)
      onClose()
      setTimeout(focusReportTitle)
    } catch (e) {
      errors.show(errorText(e))
    }
  }
  return (
    <Drawer open title="Ansicht speichern" onClose={onClose} value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <div className="field-group">
        <Field label="Name" required {...errors.field('name')} hint={NAME_HINT}>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        {place && (
          <Field label="Objekt" hint={form.place === 'fixed' ? `Die Ansicht zeigt ${propertyName(place)}, gleich welches Objekt in der Seitenleiste gewählt ist.` : 'Die Ansicht geht mit: Sie zeigt das Objekt, das beim Öffnen in der Seitenleiste gewählt ist.'}>
            <select value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })}>
              <option value="fixed">{`Immer ${propertyName(place)}`}</option>
              <option value="moving">Jeweils das Objekt der Seitenleiste</option>
            </select>
          </Field>
        )}
        {sel.canChoose && !place && <p className="mt-3 mb-0">{settings.properties.kind === 'all' ? 'Die Ansicht zeigt alle Objekte, auch später angelegte.' : `Die Ansicht zeigt: ${placeWords(settings.properties)}.`}</p>}
        {typeof time === 'string' ? <p className="mt-3 mb-0">{time}</p> : (
          <Field label="Zeitraum" hint={form.time === 'fixed' ? time.fixedHint : time.movingHint}>
            <select value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value === 'fixed' ? 'fixed' : 'moving' })}>
              <option value="moving">{time.moving}</option>
              <option value="fixed">{time.fixed.label}</option>
            </select>
          </Field>
        )}
        <p className="muted mt-3 mb-0">Gemerkt wird die Auswahl samt Filtern und Gruppen, keine Zahlen: Beim Öffnen rechnet der Bericht mit den Daten, die dann erfasst sind.</p>
      </div>
    </Drawer>
  )
}
