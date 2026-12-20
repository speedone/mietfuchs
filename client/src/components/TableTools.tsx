// Werkzeuge einer Tabelle (#1051, Entwurf docs/superpowers/specs/2026-12-19-tabellen-design.md): über der Tabelle
// Umfang, Suche, Filter als Chips, am Handy „Sortieren nach“ (die Köpfe sind dort versteckt) und der Stand der Auswahl;
// im Kopf `SortHeader`. Bei kleinen Beständen steht oben nichts (`TOOLS_FROM`), sortiert wird dann nur über die Köpfe.
// Zeilen, die nicht passen, blendet die Seite über `view.rowProps` aus; passt keine, blendet sie die Tabelle aus
// (`view.noMatch`), und hier steht der Satz dazu.
import { useEffect, useState, type ReactNode } from 'react'
import Field from './Field'
import { parseSortValue, sortOptions, sortValue, visibleFilters } from '../tableView'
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

export default function TableTools<R>({ view, noun, searchIn, search = true, sortAlways = false, sortFew = false, scope, label }: SearchProps & {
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
}) {
  const { state, result } = view
  // Gezählt wird, was zu sehen ist, festgehaltene Zeilen eingeschlossen (Integrationsdurchsicht S2): „n von m“, der
  // Druckvermerk und die Summen der Seiten nennen dieselbe Zahl.
  const visible = result.visible
  const what = search ? 'Suche und Filter' : 'Filter'
  const statusText = !result.narrowed ? '' : view.noMatch ? `${noun.none} passt ${search ? 'zu Suche und Filter' : 'zum Filter'}.` : `${visible} von ${countText(result.total, noun)}`
  const announced = useSettled(statusText)
  const groups = visibleFilters(view.source, view.spec.filters ?? [], state.filters)
  const chosenLabels = (view.spec.filters ?? []).filter((f) => state.filters.includes(f.id)).map((f) => f.label)
  const query = state.query.trim()
  const printNote = [query !== '' ? `Suche „${query}“` : '', chosenLabels.length > 0 ? `Filter: ${chosenLabels.join(', ')}` : ''].filter(Boolean).join(', ')
  const sortField = (
    <Field label="Sortieren nach" className={sortAlways ? undefined : 'table-sort-narrow'}>
      <select value={sortValue(state.sort)} onChange={(e) => view.setSort(parseSortValue(e.target.value))}>
        {sortOptions(view.spec.columns).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  )
  return (
    <>
      {!view.tools && sortFew && <div className="no-print">{sortField}</div>}
      {view.tools && (
        <div role={search ? 'search' : 'group'} aria-label={label ?? (search ? `${noun.many} durchsuchen und filtern` : `${noun.many} filtern und sortieren`)} className="table-tools no-print">
          <div className="field-grid">
            {scope}
            {search && (
              <Field label="Suchen" width="m" hint={`Sucht in: ${searchIn ?? ''}`}>
                <input type="search" value={state.query} onChange={(e) => view.setQuery(e.target.value)} />
              </Field>
            )}
            {sortField}
          </div>
          {groups.map((g) => (
            <div key={g.group} role="group" aria-label={g.group} className="table-chips">
              <span className="muted text-s">{g.group}:</span>
              {g.chips.map((c) => (
                <button key={c.id} type="button" aria-pressed={c.pressed} onClick={() => view.toggleFilter(c.id)}
                  className="btn secondary small rounded-full aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent">
                  {c.label} <span className="muted">({c.count})</span>
                </button>
              ))}
            </div>
          ))}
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
      </div>
      {result.narrowed && <p className="print-only muted">{`Gezeigt: ${visible} von ${countText(result.total, noun)} (${printNote})`}</p>}
    </>
  )
}
