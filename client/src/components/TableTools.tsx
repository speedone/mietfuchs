// Werkzeuge einer Tabelle (#1051, Entwurf docs/superpowers/specs/2026-12-19-tabellen-design.md), für jede Liste und jede Breite
// gleich. Eine Zeile: Umfang, Suchen, „Filter (2)“, „Gruppieren nach“, rechts Drucken und CSV. „Filter“ klappt den Bereich mit
// Chips und Grenzen auf (FilterTools.tsx); was gesetzt ist, steht darunter als Marke zum Abwählen, daneben die Trefferzahl.
// Am Handy steht im Filterbereich dazu „Sortieren nach“, denn die Köpfe sind dort versteckt.
//
// Bei kleinen Beständen (`TOOLS_FROM`) stehen nur Drucken und CSV da, sortiert wird über die Köpfe (`SortHeader`). Zeilen, die
// nicht passen, blendet die Seite über `view.rowProps` aus; passt keine, blendet sie die Tabelle aus (`view.noMatch`), und hier
// steht der Satz dazu. Gruppen, Summen, Grenzen und Spalten nennt die Beschreibung der Liste (TableSpec), `list` ihren Titel;
// die Zeilen je Gruppe zeichnet die Seite über `groupedRows` (#1139, #1140).
import { useId, type ReactNode } from 'react'
import Field from './Field'
import { FilterButton, FilterMarks, FilterPanel, useFilterPanel } from './FilterTools'
import ListPrint from './ListPrint'
import { useToast } from './feedback'
import { saveBlob } from '../download'
import { listCsv, listFilename, listPlan, listPrint, narrowedText, type ListSection } from '../listExport'
import { filterMarks } from '../filterView'
import { useOptionalProperty } from '../property'
import { useSettled } from '../useSettled'
import { columnIn, parseSortValue, sortOptions, sortValue, visibleFilters, visibleRanges } from '../tableView'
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

// Dasselbe für Karten (Mietkonto je Mieter, Eingang): eine Überschrift über den Karten jeder Gruppe, alles unter denselben
// Schlüsseln in einem Elternteil. `item`: in einer Aufzählung steht auch die Überschrift in einem `li`. `page`: die Karten, die
// schon zu sehen sind („Weitere anzeigen“); Zahl und Summe im Kopf gelten trotzdem der ganzen Gruppe.
export function groupedCards<R>(view: Pick<TableView<R>, 'groups' | 'rows'>, card: (r: R) => ReactNode, { rows = view.rows, item = false, page }: { rows?: readonly R[]; item?: boolean; page?: readonly R[] } = {}): ReactNode[] {
  const groups = view.groups(rows)
  if (groups === null) return (page ?? rows).map(card)
  const paged = page && new Set(page)
  return groups.flatMap((g) => {
    const own = paged ? g.rows.filter((r) => paged.has(r)) : g.rows
    if (paged && own.length === 0) return []
    const key = `gruppe:${g.key}`
    const text = <>{g.label} <span className="muted font-normal">{`(${g.count})${g.sums !== null ? ` · ${g.sums}` : ''}`}</span></>
    const head = g.count === 0 ? null : item ? <li key={key} className="card-group"><h3>{text}</h3></li> : <h2 key={key} className="card-group">{text}</h2>
    return [head, ...own.map(card)]
  })
}

// Was „Liste drucken“ und „Als CSV exportieren“ über die Liste wissen müssen. `place`: das Objekt im Kopf des Blatts und im Dateinamen,
// Vorgabe das gewählte; wer es setzt, sagt mit `propertyOf` je Zeile, zu welchem Objekt sie gehört (`null`: zu keinem), sonst
// nennte das Blatt den falschen Vermieter (#1223); `context`: weitere Angaben im Kopf (Zeitraum, Vergleichsmiete); `tag`: Zusatz im Dateinamen;
// `sections`: Teile mit eigener Überschrift, wo die Seite die Liste teilt; `leftOut`: was dabei fehlt, als Satz;
// `wait`: warum beides gerade noch nicht geht (es wird geladen), dann sind die Knöpfe gesperrt und der Satz steht da.
export type ListInfo<R> = ListPlace<R> & {
  title: string
  context?: { label: string; value: string }[]
  tag?: string
  sections?: ListSection<R>[]
  // Fasst auf dem Blatt gleiche Zeilen zusammen, wie die Seite es zeigt („6 Wohnungen“); gezählt wird weiter jede Zeile
  merge?: (rows: readonly R[]) => readonly R[]
  leftOut?: string | null
  wait?: string | null
}

type ListPlace<R> = { place?: undefined; propertyOf?: undefined } | { place: string; propertyOf: (row: R) => string | null }

function ListActions<R>({ view, list, noun, narrowed, reasonId }: { view: TableView<R>; list: ListInfo<R>; noun: TableNoun; narrowed: string; reasonId: string }) {
  const waiting = !!list.wait
  const toast = useToast()
  const current = useOptionalProperty()?.property
  const place = list.place ?? current?.name ?? ''
  const shown = { spec: view.spec, state: view.state, result: view.result }
  // Die Objekte der gedruckten Zeilen: Wer die Liste auf ein Haus eingrenzt, bekommt nur dessen Vermieter
  const about = (): (string | null)[] => {
    const { propertyOf } = list
    if (!propertyOf) return current ? [current.id] : []
    const rows = (list.sections ? list.sections.flatMap((s) => s.rows) : view.result.rows).filter((r) => view.result.counted.has(view.spec.key(r)))
    return [...new Set(rows.map(propertyOf))]
  }
  const print = () => {
    const plan = listPlan(shown, list.sections, list.merge)
    const sheet = listPrint(list.title, plan, [
      ...(place !== '' ? [{ label: 'Objekt', value: place }] : []),
      ...(list.context ?? []),
      narrowed !== '' ? { label: 'Gezeigt', value: `${plan.count} von ${countText(view.result.total, noun)} (${narrowed})` } : { label: 'Anzahl', value: String(plan.count) },
      ...(plan.groupedBy !== null ? [{ label: 'Gruppiert nach', value: plan.groupedBy }] : []),
      ...(plan.sortedBy !== null ? [{ label: 'Sortiert nach', value: plan.sortedBy }] : []),
      ...(list.leftOut ? [{ label: 'Nicht auf dieser Liste', value: list.leftOut }] : []),
    ])
    return { ...sheet, about: about() }
  }
  const csv = () => {
    saveBlob(new Blob([listCsv(shown, list.sections)], { type: 'text/csv;charset=utf-8' }), listFilename(list.title, place, list.tag))
    const count = listPlan(shown, list.sections).count
    toast(`${count} ${count === 1 ? noun.one : noun.many} als CSV exportiert.${list.leftOut ? ` Nicht dabei: ${list.leftOut}.` : ''}`)
  }
  return (
    <span className="table-list-actions">
      <ListPrint list={print} about={[]} quiet tag={list.tag} disabled={waiting} describedBy={waiting ? reasonId : undefined} />
      <button type="button" className="btn ghost" aria-label="Als CSV exportieren" disabled={waiting} aria-describedby={waiting ? reasonId : undefined} onClick={csv}>Als CSV</button>
    </span>
  )
}

// Im Feld stehen nur die ersten beiden, mehr schneidet es ab; alles nennt die Beschreibung für Vorleser und der Tooltip.
const shortHint = (searchIn: string | undefined): string | undefined => {
  const words = (searchIn ?? '').split(', ')
  return words.length > 2 ? `${words.slice(0, 2).join(', ')} …` : searchIn
}

// Nach „von“: „von 1 Beleg“, „von 12 Belegen“
const countText = (n: number, noun: TableNoun): string => `${n} ${n === 1 ? noun.one : noun.of ?? noun.many}`

// `search={false}`: Die Seite hat schon eine Suche über mehr als diese Tabelle (Unterlagen: über alle Ordner, #1051 Schritt 3);
// eine zweite stünde daneben. Dann gibt es nur Chips, Sortierfeld und Stand, und Knopf und Satz nennen nur den Filter.
type SearchProps = { search?: true; searchIn: string } | { search: false; searchIn?: never }

export default function TableTools<R>({ view, noun, searchIn, search = true, sortAlways = false, sortFew = false, scope, label, list }: SearchProps & {
  view: TableView<R>
  noun: TableNoun
  // `searchIn`: worin gesucht wird („Wohnung, Mieter, Objekt“), als Platzhalter und als Beschreibung für Vorleser; ein
  // Hinweis über dem Feld machte die Zeile höher.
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
  const statusText = !result.narrowed ? '' : view.noMatch ? `${noun.none} passt ${search ? 'zu Suche und Filter' : 'zum Filter'}.` : `${visible} von ${countText(result.total, noun)}`
  // Leer sofort, sonst erst nach einer Pause im Tippen: Der Vorleser sagte sonst jeden Zwischenstand an.
  const settled = useSettled(statusText)
  const announced = statusText === '' ? '' : settled
  const groups = visibleFilters(view.source, view.spec.filters ?? [], state.filters)
  const ranges = visibleRanges(view.source, view.spec, state)
  const marks = filterMarks(groups, ranges, state)
  const groupings = view.spec.groupings ?? []
  const sorts = view.spec.columns.some((c) => columnIn(c, 'sort'))
  const printNote = narrowedText(view.spec, state)
  const panel = useFilterPanel()
  const own = useId()
  const reasonId = `${own}-grund`
  const searchId = `${own}-sucht`
  const hasFilters = groups.length > 0 || ranges.length > 0
  const sortField = (
    <Field label="Sortieren nach" className={sortAlways ? undefined : 'table-sort-narrow'}>
      <select value={sortValue(state.sort)} onChange={(e) => view.setSort(parseSortValue(e.target.value))}>
        {sortOptions(view.spec.columns).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  )
  // Ohne Filter gibt es am Handy trotzdem etwas aufzuklappen: „Sortieren nach“.
  const onlySort = !hasFilters && sorts && !sortAlways
  const actions = list && result.visible > 0 && <ListActions view={view} list={list} noun={noun} narrowed={result.narrowed ? printNote : ''} reasonId={reasonId} />
  // Ohne Zeilen gibt es nichts zu suchen; ein gemerkter Filter stünde sonst allein da
  if (view.source.length === 0 && scope === undefined) return null
  return (
    <>
      {!view.tools && (sortFew || actions) && <div className="table-bar no-print">{sortFew && sortField}{actions}</div>}
      {view.tools && (
        <div role={search ? 'search' : 'group'} aria-label={label ?? (search ? `${noun.many} durchsuchen und filtern` : `${noun.many} filtern und sortieren`)} className="table-tools no-print" onKeyDown={panel.onKeyDown}>
          <div className="table-bar">
            {scope}
            {search && (
              <Field label="Suchen" width="full" className="table-search">
                <input type="search" value={state.query} placeholder={shortHint(searchIn)} aria-describedby={searchId} title={`Sucht in: ${searchIn ?? ''}`} onChange={(e) => view.setQuery(e.target.value)} />
              </Field>
            )}
            {search && <span id={searchId} className="sr-only">{`Sucht in: ${searchIn ?? ''}`}</span>}
            {(hasFilters || onlySort) && <FilterButton panel={panel} count={marks.length} label={onlySort ? 'Sortieren' : 'Filter'} className={onlySort ? 'table-sort-narrow' : ''} />}
            {sortAlways && sorts && sortField}
            {groupings.length > 0 && (
              <Field label="Gruppieren nach">
                <select value={state.group ?? ''} onChange={(e) => view.setGroup(e.target.value === '' ? null : e.target.value)}>
                  <option value="">Keine Gruppen</option>
                  {groupings.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                </select>
              </Field>
            )}
            {actions}
          </div>
          <FilterPanel panel={panel} groups={groups} ranges={ranges} value={state} onChange={view.setFilter} className={onlySort ? 'table-sort-narrow' : ''}>
            {!sortAlways && sorts && sortField}
          </FilterPanel>
        </div>
      )}
      {list?.wait && result.visible > 0 && <p id={reasonId} className="muted text-s m-0 no-print">{list.wait}</p>}
      {/* Immer im Baum, damit Vorleser die Änderung hören; der Text kommt erst nach einer Pause im Tippen. */}
      <div className="table-status no-print">
        {/* Passt nichts, steht der Satz sofort sichtbar da (die Tabelle ist schon weg, Durchsicht K2); die Ansage bleibt
            verzögert und dann nur für Vorleser. */}
        {view.noMatch && <p aria-hidden="true" className="empty m-0">{statusText}</p>}
        <p role="status" className={view.noMatch ? 'sr-only' : 'muted text-s m-0'}>{announced}</p>
        <FilterMarks panel={panel} marks={marks} value={state} onChange={view.setFilter} onReset={view.reveal} />
        {/* Nur gesucht, und nichts passt: Das Feld steht darüber, der Weg zurück auch hier */}
        {view.noMatch && marks.length === 0 && <button type="button" className="btn small ghost" onClick={view.reveal}>Suche zurücksetzen</button>}
      </div>
      {result.narrowed && <p className="print-only muted">{`Gezeigt: ${visible} von ${countText(result.total, noun)} (${printNote})`}</p>}
    </>
  )
}
