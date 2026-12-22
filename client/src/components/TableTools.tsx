// Werkzeuge einer Tabelle (#1051, Entwurf docs/superpowers/specs/2026-12-19-tabellen-design.md): über der Tabelle
// Umfang, Suche, Filter als Chips, am Handy „Sortieren nach“ (die Köpfe sind dort versteckt) und der Stand der Auswahl;
// im Kopf `SortHeader`. Bei kleinen Beständen steht oben nichts (`TOOLS_FROM`), sortiert wird dann nur über die Köpfe.
// Zeilen, die nicht passen, blendet die Seite über `view.rowProps` aus; passt keine, blendet sie die Tabelle aus
// (`view.noMatch`), und hier steht der Satz dazu.
//
// Seit #1139 (Entwurf, Schritt 4) auch „Gruppieren nach“, Filter von … bis, „Liste drucken“ und „Als CSV exportieren“,
// für jede Liste gleich: Die Beschreibung der Liste (TableSpec) nennt Gruppen, Summen, Grenzen und Spalten, `list` ihren
// Titel. Die Zeilen je Gruppe zeichnet die Seite über `groupedRows`. Am Handy stehen nur Umfang, Suche und ein Knopf da, der
// das Übrige aufklappt.
import { useEffect, useId, useState, type ReactNode } from 'react'
import DisclosureButton from './DisclosureButton'
import Field, { FieldMessage } from './Field'
import ListPrinter from './ListSheet'
import { useToast } from './feedback'
import { fmtDate } from '../api'
import { saveBlob } from '../download'
import { listCsv, listFilename, listPlan, narrowedText, type ListPlan, type ListSection } from '../listExport'
import { localToday } from '../periodForm'
import { useOptionalProperty } from '../property'
import { activeRanges, columnIn, parseSortValue, rangeProblem, sortOptions, sortValue, visibleFilters, visibleRanges, type FilterGroup, type TableRange } from '../tableView'
import type { TableView } from '../useTableView'

// `none`: der Satz, wenn nichts passt („Keine Wohnung“, „Kein Zähler“); `of`: die Mehrzahl nach „von“, wo der Dativ anders
// lautet („3 von 12 Belegen“), sonst `many`
export type TableNoun = { one: string; many: string; none: string; of?: string }

// Der Kopf einer sortierbaren Spalte (Muster „Sortable Table“ der APG): ein Knopf mit dem Namen der Spalte, `aria-sort`
// nur an der sortierten. Der Pfeil ist für Vorleser leer; ohne Sortierung zeigt er sich erst beim Überfahren und Fokus.
export function SortHeader<R>({ view, column, className, children }: { view: TableView<R>; column: string; className?: string; children: ReactNode }) {
  const sort = view.state.sort?.column === column ? view.state.sort.dir : null
  return (
    <th className={className} {...(sort ? { 'aria-sort': sort === 'asc' ? 'ascending' : 'descending' } : {})}>
      <button type="button" className="th-sort" onClick={() => view.clickSort(column)}>
        {children}
        <span className={sort ? 'th-sort-arrow' : 'th-sort-arrow idle'} aria-hidden="true">{sort === 'asc' ? '↑' : sort === 'desc' ? '↓' : '↕'}</span>
      </button>
    </th>
  )
}

// Die Zeilen einer Tabelle, mit Kopfzeile je Gruppe, sobald „Gruppieren nach“ gewählt ist. Alles bleibt in einem `tbody` unter
// denselben Schlüsseln: Eigene `tbody` je Gruppe hängten die Zeilen beim Gruppieren neu ein, und Entwürfe je Zeile wären weg.
// Der Kopf gilt für die Zeilen darunter (`scope="colgroup"`, Muster „Tables with multi-level headers“ der WAI). `span`: Zahl
// der Spalten; `rows`: ein Teil der Liste, den die Seite für sich zeigt.
export function groupedRows<R>(view: Pick<TableView<R>, 'groups' | 'rows'>, span: number, row: (r: R) => ReactNode, rows: readonly R[] = view.rows): ReactNode[] {
  const groups = view.groups(rows)
  if (groups === null) return rows.map(row)
  return groups.flatMap((g) => [
    <tr key={`gruppe:${g.key}`} className={g.count === 0 ? 'group-head hidden' : 'group-head'} hidden={g.count === 0 || undefined}>
      <th scope="colgroup" colSpan={span}>{g.label} <span className="muted font-normal">{`(${g.count})${g.sums !== null ? ` · ${g.sums}` : ''}`}</span></th>
    </tr>,
    ...g.rows.map(row),
  ])
}

// Ab so vielen Chips stehen nur die ersten da und der Rest hinter einem Knopf (50 Objekte füllten sonst den Schirm).
const MANY_CHIPS = 8

function Chips({ group: g, onToggle }: { group: FilterGroup; onToggle: (id: string) => void }) {
  const [all, setAll] = useState(false)
  const id = useId()
  const more = g.chips.length > MANY_CHIPS + 1
  const listed = more && !all ? g.chips.filter((c, i) => i < MANY_CHIPS || c.pressed) : g.chips
  return (
    <div id={id} role="group" aria-label={g.group} className="table-chips">
      <span className="muted text-s">{g.group}:</span>
      {listed.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.pressed} onClick={() => onToggle(c.id)}
          className="btn secondary small rounded-full aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent">
          {c.label} <span className="muted">({c.count})</span>
        </button>
      ))}
      {more && <DisclosureButton open={all} onToggle={() => setAll(!all)} closedLabel={`Alle ${g.chips.length} zeigen`} openLabel="Weniger zeigen" controls={id} className="btn small ghost" />}
    </div>
  )
}

function RangeFields<R>({ range, view }: { range: TableRange<R>; view: TableView<R> }) {
  const id = useId()
  const value = view.state.ranges?.[range.id] ?? { from: '', to: '' }
  const problem = rangeProblem(range, value)
  const field = (side: 'from' | 'to', word: string) => (
    <label className="table-range-side">
      <span className="muted text-s">{word}</span>
      <input inputMode="decimal" value={value[side]} aria-label={`${range.label} ${word}, in ${range.unit}`} aria-invalid={problem !== null || undefined} aria-describedby={problem !== null ? id : undefined}
        onChange={(e) => view.setRange(range.id, { ...value, [side]: e.target.value })} />
    </label>
  )
  return (
    <div role="group" aria-label={`${range.label} von bis`} className="table-range">
      <span className="muted text-s">{`${range.label}${range.unit === range.label ? '' : ` (${range.unit})`}:`}</span>
      {field('from', 'von')}
      {field('to', 'bis')}
      {problem !== null && <FieldMessage id={id} error={problem} announce />}
    </div>
  )
}

// Was „Liste drucken“ und „Als CSV exportieren“ über die Liste wissen müssen. `place`: das Objekt im Kopf des Blatts und im Dateinamen,
// Vorgabe das gewählte; `context`: weitere Angaben im Kopf (Zeitraum, Vergleichsmiete); `tag`: Zusatz im Dateinamen;
// `sections`: Teile mit eigener Überschrift, wo die Seite die Liste teilt; `leftOut`: was dabei fehlt, als Satz.
export type ListInfo<R> = {
  title: string
  place?: string
  context?: { label: string; value: string }[]
  tag?: string
  sections?: ListSection<R>[]
  leftOut?: string | null
}
export type PrintedList = { title: string; head: { label: string; value: string }[]; plan: ListPlan; noun: TableNoun }

function ListActions<R>({ view, list, noun, narrowed }: { view: TableView<R>; list: ListInfo<R>; noun: TableNoun; narrowed: string }) {
  const toast = useToast()
  const property = useOptionalProperty()?.property?.name ?? ''
  const place = list.place ?? property
  const [printing, setPrinting] = useState<PrintedList | null>(null)
  const shown = { spec: view.spec, state: view.state, result: view.result }
  const print = () => {
    const plan = listPlan(shown, list.sections)
    setPrinting({
      title: list.title,
      noun,
      plan,
      head: [
        ...(place !== '' ? [{ label: 'Objekt', value: place }] : []),
        ...(list.context ?? []),
        { label: 'Stand', value: fmtDate(localToday()) },
        ...(narrowed !== '' ? [{ label: 'Gezeigt', value: `${plan.count} von ${countText(view.result.total, noun)} (${narrowed})` }] : [{ label: 'Anzahl', value: String(plan.count) }]),
        ...(plan.groupedBy !== null ? [{ label: 'Gruppiert nach', value: plan.groupedBy }] : []),
        ...(plan.sortedBy !== null ? [{ label: 'Sortiert nach', value: plan.sortedBy }] : []),
        ...(list.leftOut ? [{ label: 'Nicht auf dieser Liste', value: list.leftOut }] : []),
      ],
    })
  }
  const csv = () => {
    saveBlob(new Blob([listCsv(shown, list.sections)], { type: 'text/csv;charset=utf-8' }), listFilename(list.title, place, list.tag))
    const count = listPlan(shown, list.sections).count
    toast(`${count} ${count === 1 ? noun.one : noun.many} als CSV exportiert.${list.leftOut ? ` Nicht dabei: ${list.leftOut}.` : ''}`)
  }
  return (
    <>
      <span className="table-list-actions">
        <button type="button" className="btn small ghost" onClick={print}>Liste drucken</button>
        <button type="button" className="btn small ghost" onClick={csv}>Als CSV exportieren</button>
      </span>
      {printing && <ListPrinter printed={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}

// Der Text erst nach einer Pause von 400 ms; leer sofort.
function useSettled(text: string): string {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (text === '') { setShown(''); return }
    const t = setTimeout(() => setShown(text), 400)
    return () => clearTimeout(t)
  }, [text])
  return shown
}

// Nach „von“: „von 1 Beleg“, „von 12 Belegen“
const countText = (n: number, noun: TableNoun): string => `${n} ${n === 1 ? noun.one : noun.of ?? noun.many}`

// `search={false}`: Die Seite hat schon eine Suche über mehr als diese Tabelle (Unterlagen: über alle Ordner, #1051 Schritt 3);
// eine zweite stünde daneben. Dann gibt es nur Chips, Sortierfeld und Stand, und Knopf und Satz nennen nur den Filter.
type SearchProps = { search?: true; searchIn: string } | { search: false; searchIn?: never }

export default function TableTools<R>({ view, noun, searchIn, search = true, sortAlways = false, sortFew = false, scope, label, list }: SearchProps & {
  view: TableView<R>
  noun: TableNoun
  // Worin gesucht wird („Wohnung, Mieter, Objekt“), als Hinweis unter dem Feld: Als Platzhalter würde die Aufzählung
  // im Feld abgeschnitten (Browserlauf).
  // `sortAlways`: Karten statt Tabelle (Eingang) haben keine Köpfe; „Sortieren nach“ steht dann bei jeder Breite.
  sortAlways?: boolean
  // `sortFew`: „Sortieren nach“ für schmale Fenster auch unter zehn Zeilen (Unterlagen: Sie hatten ein Feld „Sortieren“ bei
  // jeder Größe, am Handy sind die Köpfe versteckt; Durchsicht Schritt 3, S1)
  sortFew?: boolean
  // Ein Feld für den Umfang (Wohnungen: dieses Objekt oder alle), vor der Suche
  scope?: ReactNode
  // Name der Suchgruppe für Vorleser; Vorgabe „<Mehrzahl> durchsuchen und filtern“
  label?: string
  // Titel und Angaben für „Liste drucken“ und „Als CSV exportieren“; ohne gibt es beides nicht
  list?: ListInfo<R>
}) {
  const { state, result } = view
  // Gezählt wird, was zu sehen ist, festgehaltene Zeilen eingeschlossen (Integrationsdurchsicht S2): „n von m“, der
  // Druckvermerk und die Summen der Seiten nennen dieselbe Zahl.
  const visible = result.visible
  const what = search ? 'Suche und Filter' : 'Filter'
  const statusText = !result.narrowed ? '' : view.noMatch ? `${noun.none} passt ${search ? 'zu Suche und Filter' : 'zum Filter'}.` : `${visible} von ${countText(result.total, noun)}`
  const announced = useSettled(statusText)
  const groups = visibleFilters(view.source, view.spec.filters ?? [], state.filters)
  const ranges = visibleRanges(view.source, view.spec, state)
  const activeCount = activeRanges(view.spec, state).length
  const groupings = view.spec.groupings ?? []
  const sorts = view.spec.columns.some((c) => columnIn(c, 'sort'))
  const printNote = narrowedText(view.spec, state)
  // Am Handy steht nur die Suche da; der Knopf nennt, wie viel darunter gewählt ist.
  const [open, setOpen] = useState(false)
  // Eine gemerkte Grenze soll man sehen, ohne aufzuklappen
  const [moreOpen, setMoreOpen] = useState(activeCount > 0)
  const moreId = useId()
  const rangesId = useId()
  const chosenCount = state.filters.length + activeCount + (state.group !== undefined ? 1 : 0)
  const counted = (label: string, n: number) => (n > 0 ? `${label} (${n} aktiv)` : label)
  const sortField = (
    <Field label="Sortieren nach" className={sortAlways ? 'table-more' : 'table-sort-narrow table-more'}>
      <select value={sortValue(state.sort)} onChange={(e) => view.setSort(parseSortValue(e.target.value))}>
        {sortOptions(view.spec.columns).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  )
  return (
    <>
      {!view.tools && sortFew && <div className="no-print">{sortField}</div>}
      {view.tools && (
        <div role={search ? 'search' : 'group'} aria-label={label ?? (search ? `${noun.many} durchsuchen und filtern` : `${noun.many} filtern und sortieren`)} className="table-tools no-print" data-open={open || undefined}>
          <div className="field-grid">
            {scope}
            {search && (
              <Field label="Suchen" width="m" hint={`Sucht in: ${searchIn ?? ''}`}>
                <input type="search" value={state.query} onChange={(e) => view.setQuery(e.target.value)} />
              </Field>
            )}
            <DisclosureButton open={open} onToggle={() => setOpen(!open)} closedLabel={counted('Filter und Sortierung', chosenCount)} openLabel="Filter und Sortierung schließen" controls={moreId} className="btn small secondary table-more-toggle" />
            {sorts && sortField}
            {groupings.length > 0 && (
              <Field label="Gruppieren nach" className="table-more">
                <select value={state.group ?? ''} onChange={(e) => view.setGroup(e.target.value === '' ? null : e.target.value)}>
                  <option value="">Keine Gruppen</option>
                  {groupings.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                </select>
              </Field>
            )}
          </div>
          <div id={moreId} className="table-more table-more-filters">
            {groups.map((g) => <Chips key={g.group} group={g} onToggle={view.toggleFilter} />)}
            {ranges.length > 0 && (
              <>
                <DisclosureButton open={moreOpen} onToggle={() => setMoreOpen(!moreOpen)} closedLabel={counted('Von … bis filtern', activeCount)} openLabel="Von … bis schließen" controls={rangesId} className="btn small ghost table-ranges-toggle" />
                <div id={rangesId} className="table-ranges" data-open={moreOpen || undefined}>
                  {ranges.map((x) => <RangeFields key={x.id} range={x} view={view} />)}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {/* Immer im Baum, damit Vorleser die Änderung hören; der Text kommt erst nach einer Pause im Tippen, sonst sagte
          der Vorleser jeden Zwischenstand an. Passt nichts, ersetzt der Satz die Zahl; der Knopf steht nur einmal da. */}
      <div className="table-status no-print">
        {/* Passt nichts, steht der Satz sofort sichtbar da (die Tabelle ist schon weg, Durchsicht K2); die Ansage bleibt
            verzögert und dann nur für Vorleser. */}
        {view.noMatch && <p aria-hidden="true" className="empty m-0">{statusText}</p>}
        <p role="status" className={view.noMatch ? 'sr-only' : 'muted text-s m-0'}>{announced}</p>
        {result.narrowed && <button type="button" className="btn small ghost" onClick={view.reveal}>{`${what} zurücksetzen`}</button>}
        {list && result.visible > 0 && <ListActions view={view} list={list} noun={noun} narrowed={result.narrowed ? printNote : ''} />}
      </div>
      {result.narrowed && <p className="print-only muted">{`Gezeigt: ${visible} von ${countText(result.total, noun)} (${printNote})`}</p>}
    </>
  )
}
