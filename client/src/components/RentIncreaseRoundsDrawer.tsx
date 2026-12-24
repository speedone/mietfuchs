// Die Ansicht der Runde (#1154): welche Schreiben zu einer Mieterhöhung gehören, wer zugestimmt hat und was vereinbart ist, auch
// für Ausgezogene und archivierte Objekte. Einstieg ist der Überblick der Mieterhöhungen, dorthin führt „Schließen“. Umbenennen,
// zuordnen, herausnehmen und auflösen ändern nur die Runde, nie ein Schreiben; „Rückgängig …“ nimmt genau diesen Schritt zurück.
// Rechnet nichts: Zeilen und Sätze aus rentIncreaseRoundsView.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ROUND_NAME_MAX_LENGTH } from '../../../shared/rentIncreaseGroup.ts'
import { foldSearch } from '../../../shared/search.ts'
import { cleanFeature } from '../../../shared/unitFeatures.ts'
import type { RentIncreaseRoundChange, RentIncreaseRounds } from '../../../shared/types.ts'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { toggleFile } from '../inboxSelection'
import { monthLabel } from '../monthText'
import { assignable, canFormRound, FORM_ROUND_LABEL, roundOptions, roundRows, roundSpec, roundSummary, severalProperties, type RoundRow } from '../rentIncreaseRoundsView'
import { TOOLS_FROM } from '../tableView'
import { useLoad } from '../useLoad'
import { useSaving } from '../useSaving'
import { useTableView } from '../useTableView'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import Field from './Field'
import LoadGate from './LoadGate'
import Table from './Table'
import TableTools, { groupedRows, SortHeader } from './TableTools'
import Term from './Term'
import UndoRun, { type UndoableRun } from './UndoRun'
import { useConfirm } from './feedback'

const URL = '/api/rent-increase-rounds'
const send = (path: string, method: string, body: unknown = {}) => api<RentIncreaseRoundChange>(`${URL}${path}`, { method, body: JSON.stringify(body) })
type Edit = { mode: 'rename'; name: string } | { mode: 'assign'; ids: string[] } | { mode: 'new'; name: string; ids: string[] }
const lettersText = (n: number): string => `${n} Schreiben`

export default function RentIncreaseRoundsDrawer({ roundId, onRound, onOpen, onClose }: {
  // Die gewählte Runde hält die Seite, damit sie nach „Öffnen“ wieder dasteht; `null`: die jüngste
  roundId: string | null
  onRound: (id: string | null) => void
  onOpen: (row: RoundRow, roundId: string) => void
  onClose: () => void
}) {
  const confirm = useConfirm()
  const errors = useFormError<'name'>()
  const saving = useSaving()
  const [data, setData] = useState<RentIncreaseRounds | null>(null)
  const [edit, setEdit] = useState<Edit | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const next = await api<RentIncreaseRounds>(URL, { signal })
    if (signal.aborted) return
    setData(next)
    // Noch keine Runde: Wer hierher kommt, will die erste bilden
    if (canFormRound(next)) setEdit((e) => e ?? { mode: 'new', name: '', ids: [] })
  }, [])
  const { state, retry } = useLoad(load)
  const [chosen, setChosen] = useState(roundId)
  const round = data?.rounds.find((r) => r.id === chosen) ?? data?.rounds[0] ?? null
  const id = round?.id ?? null
  const choose = (next: string | null) => { setChosen(next); onRound(next) }

  const rows = useMemo(() => (data && id !== null ? roundRows(data.letters, id, data.today) : []), [data, id])
  const spec = useMemo(() => roundSpec(rows), [rows])
  const several = severalProperties(rows)
  const summary = useMemo(() => roundSummary(rows), [rows])
  const view = useTableView({ id: 'mieterhoehungRunde', rows, spec })

  const [query, setQuery] = useState('')
  const [done, setDone] = useState<{ run: UndoableRun; back: string | null } | null>(null)
  const result = useRef<HTMLDivElement>(null)
  // Der Knopf, der den Fokus hatte, ist nach dem Schritt weg
  useEffect(() => { if (done !== null) result.current?.focus() }, [done])
  const panel = useRef<HTMLDivElement>(null)
  const mode = edit?.mode
  // Ist ein Formular offen, und an welcher Runde (`null`: neue Runde)? Ein Neuladen im Hintergrund liest es (#1196).
  const editOpen = useRef<{ roundId: string | null } | null>(null)
  useEffect(() => {
    if (mode === undefined) return
    const field = panel.current?.querySelector('input')
    field?.focus()
    if (mode === 'rename') field?.select()
  }, [mode])
  // Ohne Meldung zu (abgebrochen oder nichts geändert): zurück an den Knopf, der das Formular geöffnet hat, erst nach dem
  // Lauf, denn bis dahin sind die Knöpfe gesperrt. Fehlt er, bleibt der Fokus im Fenster.
  const body = useRef<HTMLDivElement>(null)
  const closed = useRef<Edit['mode'] | null>(null)
  useEffect(() => {
    if (mode !== undefined || saving.busy || closed.current === null) return
    const button = body.current?.querySelector<HTMLElement>(`[data-edit="${closed.current}"]`)
    closed.current = null
    ;(button ?? body.current)?.focus()
  }, [mode, saving.busy])
  const cancel = () => { closed.current = edit?.mode ?? null; start(null) }
  // Mit der Meldung verschwindet ihr Knopf unter dem Fokus
  const dismiss = () => { setDone(null); body.current?.focus() }
  // Was beim Schließen verloren ginge: ein leeres Formular ist keine Änderung, und nach dem Speichern ist nichts mehr offen
  const unsaved = edit === null || (edit.mode === 'rename' ? edit.name === round?.name : edit.ids.length === 0 && (edit.mode === 'assign' || edit.name === '')) ? null : edit
  const start = (next: Edit | null) => {
    errors.clear(); setQuery(''); setDone(null); setEdit(next)
    // Die gezeigte Runde ausdrücklich wählen: Ohne Wahl gilt die jüngste, und ein Neuladen könnte eine jüngere bringen,
    // an der das Formular dann speicherte (#1196).
    if (next !== null && id !== null) choose(id)
    editOpen.current = next === null ? null : { roundId: next.mode === 'new' ? null : id }
  }

  async function reload() {
    const next = await api<RentIncreaseRounds>(URL)
    setData(next)
    const at = editOpen.current?.roundId ?? null
    if (at !== null && !next.rounds.some((r) => r.id === at)) {
      start(null)
      errors.show('Diese Runde gibt es nicht mehr. Gespeichert wurde nichts.')
    }
  }
  async function change(run: () => Promise<RentIncreaseRoundChange>, text: (r: RentIncreaseRoundChange) => string, field?: 'name') {
    try {
      const r = await run()
      // Ohne `groupId` hat der Server nichts geschrieben, zurückzunehmen gibt es dann nichts
      if (r.groupId === null) cancel()
      else { start(null); setDone({ run: { groupId: r.groupId, text: text(r) }, back: id }) }
      if (r.id !== id) choose(r.id)
      await reload()
    } catch (e) {
      errors.show(errorText(e), field)
    }
  }
  async function submit() {
    if (edit === null || (id === null && edit.mode !== 'new')) return
    errors.clear()
    if (edit.mode !== 'assign' && cleanFeature(edit.name) === '') { errors.show('Bitte geben Sie der Runde einen Namen.', 'name'); return }
    if (edit.mode !== 'rename' && edit.ids.length === 0) { errors.show('Haken Sie mindestens ein Schreiben an.'); return }
    if (edit.mode === 'rename') await change(() => send(`/${id}`, 'PUT', { name: edit.name }), (r) => `Die Runde heißt jetzt „${r.name}“.`, 'name')
    else if (edit.mode === 'assign') await change(() => send(`/${id}/letters`, 'POST', { add: edit.ids }), (r) => `${lettersText(r.count)} der Runde „${r.name}“ zugeordnet.`)
    else await change(() => send('', 'POST', { name: edit.name, increaseIds: edit.ids }), (r) => `Die Runde „${r.name}“ ist aus ${lettersText(r.count)} gebildet.`, 'name')
  }
  async function takeOut(r: RoundRow) {
    if (id === null || round === null) return
    if (rows.length === 1 && !(await confirm({ title: 'Letztes Schreiben herausnehmen?', message: `Es ist das letzte Schreiben der Runde „${round.name}“. Ohne Schreiben gibt es sie nicht mehr; das Schreiben selbst bleibt.`, confirmLabel: 'Herausnehmen' }))) return
    await change(() => send(`/${id}/letters`, 'POST', { remove: [r.id] }), (c) => `Das Schreiben an ${r.tenantName} gehört nicht mehr zur Runde „${c.name}“.`)
  }
  async function dissolve() {
    if (id === null || round === null) return
    if (!(await confirm({ title: `Runde „${round.name}“ auflösen?`, message: `Kein Schreiben wird gelöscht: ${rows.length === 1 ? 'Das Schreiben bleibt' : `Die ${rows.length} Schreiben bleiben`} mit Stand und Beträgen am Mietverhältnis. Nur die Zusammenfassung als Runde verschwindet.`, confirmLabel: 'Auflösen', danger: true }))) return
    await change(() => send(`/${id}`, 'DELETE'), (r) => `Die Runde „${r.name}“ ist aufgelöst, die Schreiben bleiben.`)
  }

  const options = useMemo(() => (data && (mode === 'assign' || mode === 'new') ? assignable(data.letters, data.rounds, mode === 'assign' ? id : null) : []), [data, mode, id])
  const words = foldSearch(query).split(' ').filter((w) => w !== '')
  const found = options.filter((o) => (edit?.mode === 'assign' || edit?.mode === 'new' ? edit.ids.includes(o.id) : false) || words.every((w) => o.search.includes(w)))
  const nameField = (label: string, current: Extract<Edit, { name: string }>) => (
    <Field label={label} width="l" {...errors.field('name')}>
      <input value={current.name} maxLength={ROUND_NAME_MAX_LENGTH} onChange={(e) => setEdit({ ...current, name: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void saving.run(submit) } }} />
    </Field>
  )
  const letterChoice = (current: Extract<Edit, { ids: string[] }>) => (
    <fieldset className="m-0 p-0 border-0 grid gap-2">
      <legend className="sr-only">Schreiben für die Runde</legend>
      {options.length >= TOOLS_FROM && <Field label="Schreiben suchen" width="m"><input type="search" value={query} placeholder="Mieter, Objekt, Wohnung" onChange={(e) => setQuery(e.target.value)} /></Field>}
      <ul className="feature-list round-letters">
        {found.map((o) => (
          <li key={o.id}>
            <label className="checkline">
              <input type="checkbox" checked={current.ids.includes(o.id)} onChange={() => setEdit({ ...current, ids: [...toggleFile(new Set(current.ids), o.id)] })} />
              <span>{o.label}<span className="muted block">{o.note}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="muted m-0">{options.length === 0 ? 'Alle Schreiben stehen schon in dieser Runde.' : 'Kein Schreiben passt zur Suche.'}</p>}
    </fieldset>
  )

  // Ohne Runde (die erste wird gebildet) führt „Abbrechen“ dorthin zurück, woher das Fenster kam
  const editPanel = (edit: Edit) => (
    <div ref={panel} className="card grid gap-3 no-print">
      {edit.mode === 'rename' && nameField(`Neuer Name für „${round?.name ?? ''}“`, edit)}
      {edit.mode === 'new' && nameField('Name der neuen Runde', edit)}
      {edit.mode !== 'rename' && <p className="muted m-0">{edit.mode === 'assign' ? `Welche Schreiben gehören zur Runde „${round?.name ?? ''}“?` : 'Welche Schreiben gehören zusammen?'} Ein Schreiben steht in einer Runde; aus einer anderen wechselt es.</p>}
      {edit.mode !== 'rename' && letterChoice(edit)}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>
          {edit.mode === 'rename' ? 'Speichern' : edit.mode === 'assign' ? `${lettersText(edit.ids.length)} zuordnen` : `Runde aus ${lettersText(edit.ids.length)} bilden`}
        </button>
        <button type="button" className="btn secondary" disabled={saving.busy} onClick={() => { if (round === null) onClose(); else cancel() }}>Abbrechen</button>
      </div>
    </div>
  )

  const row = (r: RoundRow) => (
    <tr key={r.id} {...view.rowProps(r.id)}>
      <td data-label="Mieter">{r.tenantName}</td>
      {several && <td data-label="Objekt">{r.propertyName}</td>}
      <td data-label="Wohnung">{r.unitName}</td>
      <td data-label="Stand" className="whitespace-normal">
        <strong>{r.statusLabel}</strong>
        {r.notes.map((n) => <div key={n} className="muted cell-sub">{n}</div>)}
      </td>
      <td className="num" data-label="Bisherige Miete">{fmtEuro(r.fromCents)}</td>
      <td className="num" data-label="Verlangte Miete">{fmtEuro(r.toCents)}</td>
      <td className="num" data-label="Vereinbarte Miete">
        {r.agreedRentCents !== null ? fmtEuro(r.agreedRentCents) : <span className="muted">-</span>}
        {r.moreCents !== null && <div className="muted cell-sub">+ {fmtEuro(r.moreCents)}</div>}
      </td>
      <td data-label="Zugang">{r.receivedOn ? fmtDate(r.receivedOn) : <span className="muted">-</span>}</td>
      <td data-label="Neue Miete ab">{r.from ? monthLabel(r.from) : <span className="muted">-</span>}</td>
      <td className="actions no-print">
        <div className="flex gap-2 flex-wrap justify-end">
        <button type="button" className="btn small secondary" disabled={saving.busy} aria-label={`Schreiben an ${r.tenantName} öffnen`} onClick={() => { if (id !== null) onOpen(r, id) }}>Öffnen</button>
        <button type="button" className="btn small ghost" disabled={saving.busy} aria-label={`Herausnehmen: Schreiben an ${r.tenantName}`} onClick={() => void saving.run(() => takeOut(r))}>Herausnehmen</button>
        </div>
      </td>
    </tr>
  )

  return (
    <Drawer open title="Runden der Mieterhöhung" subtitle="Alle Objekte, Stand heute." width={1180} cancelLabel="Schließen" {...(edit === null ? { hint: 'Esc schließt' } : {})} onClose={onClose} value={unsaved} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}>
      <div ref={body} tabIndex={-1} role="group" aria-label="Runde der Mieterhöhung" className="outline-none">
      <LoadGate state={state} retry={retry} what="die Runden der Mieterhöhung">
        <div className="stack">
          {done !== null && (
            <div ref={result} tabIndex={-1} className="outline-none">
              <UndoRun key={done.run.groupId} run={done.run} onClose={dismiss} onUndone={async (shown) => {
                if (shown) dismiss()
                await reload()
                // Ein inzwischen offenes Formular gehört zur gewählten Runde: umgestellt, speicherte es an der falschen (#1196)
                if (shown && editOpen.current === null) choose(done.back)
              }} />
            </div>
          )}
          {data !== null && round === null && edit !== null && (
            <>
              <p className="muted m-0">Eine <Term id="rentIncreaseRound">Runde</Term> fasst Schreiben zusammen, die zusammengehören. Stand und Beträge stehen am Schreiben und ändern sich hier nicht.</p>
              {editPanel(edit)}
            </>
          )}
          {data !== null && edit === null && canFormRound(data) && (
            <div><button type="button" className="btn secondary" onClick={() => start({ mode: 'new', name: '', ids: [] })}>{FORM_ROUND_LABEL}</button></div>
          )}
          {data !== null && round === null && edit === null && !canFormRound(data) && <div className="empty">Es gibt keine Runde. Sie entsteht, wenn Sie im Überblick der Mieterhöhungen eine Gruppe bilden und die Schreiben anlegen.</div>}
          {data !== null && round !== null && (
            <>
              <p className="muted m-0">Eine <Term id="rentIncreaseRound">Runde</Term> fasst Schreiben zusammen, die zusammengehören. Stand und Beträge stehen am Schreiben und ändern sich hier nicht.</p>
              <div className="field-grid">
                <Field label="Runde" width="l">
                  <select value={round.id} disabled={saving.busy || edit !== null} onChange={(e) => { start(null); choose(e.target.value) }}>
                    {roundOptions(data.rounds, data.letters).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </Field>
              </div>
              {edit === null ? (
                <div className="flex gap-2 flex-wrap items-center no-print">
                  <button type="button" className="btn secondary" disabled={saving.busy} data-edit="rename" onClick={() => start({ mode: 'rename', name: round.name })}>Runde umbenennen …</button>
                  <button type="button" className="btn secondary" disabled={saving.busy} data-edit="assign" onClick={() => start({ mode: 'assign', ids: [] })}>Schreiben zuordnen …</button>
                  <button type="button" className="btn secondary" disabled={saving.busy} data-edit="new" onClick={() => start({ mode: 'new', name: '', ids: [] })}>Neue Runde …</button>
                  <button type="button" className="btn ghost danger-ghost ml-auto" disabled={saving.busy} onClick={() => void saving.run(dissolve)}>Runde auflösen …</button>
                </div>
              ) : (
                editPanel(edit)
              )}
              <div>{summary.map((s, i) => <p key={s} className="m-0">{i === 0 ? <strong>{s}</strong> : s}</p>)}</div>
              <TableTools view={view} noun={{ one: 'Schreiben', many: 'Schreiben', none: 'Kein Schreiben' }} searchIn="Mieter, Wohnung, Objekt"
                list={{ title: round.name, place: several ? 'Mehrere Objekte' : rows[0]?.propertyName ?? '', propertyOf: (r) => r.propertyId, context: [{ label: 'Stand', value: `heute, ${fmtDate(data.today)}` }, { label: 'Runde vom', value: fmtDate(round.createdOn) }, { label: 'Ergebnis', value: summary.join(' ') }] }} />
              <div hidden={view.noMatch}>
                <Table className="stacked" aria-label="Schreiben der Runde">
                  <thead>
                    <tr>
                      <SortHeader view={view} column="tenant">Mieter</SortHeader>
                      {several && <SortHeader view={view} column="property">Objekt</SortHeader>}
                      <SortHeader view={view} column="unit">Wohnung</SortHeader>
                      <SortHeader view={view} column="status">Stand</SortHeader>
                      <SortHeader view={view} column="before" className="num">Bisherige Miete</SortHeader>
                      <SortHeader view={view} column="wanted" className="num">Verlangte Miete</SortHeader>
                      <SortHeader view={view} column="agreed" className="num">Vereinbarte Miete</SortHeader>
                      <SortHeader view={view} column="received">Zugang</SortHeader>
                      <SortHeader view={view} column="from">Neue Miete ab</SortHeader>
                      <th className="no-print"><span className="sr-only">Aktion</span></th>
                    </tr>
                  </thead>
                  <tbody>{groupedRows(view, several ? 10 : 9, row)}</tbody>
                </Table>
              </div>
            </>
          )}
        </div>
      </LoadGate>
      </div>
    </Drawer>
  )
}
