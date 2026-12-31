// Wohnungen aus einer Tabelle einlesen (#1019): planen gegen ein Objekt, derselbe Ablauf wie bei Kosten und Zahlungen (#1024).
//
// Grundsätze:
// - **Vorhandenes bleibt.** Eine Einheit mit gleichem Namen wird nie überschrieben: Leeres ergänzt „Einlesen“ nur auf Wahl,
//   Abweichendes nennt die Zeile. Die Fläche gilt nie als leer, denn jede Änderung verschiebt die Verteilung.
// - **Jede zusätzliche Fläche verschiebt sie auch**: Summenzeilen, Doppeltes und unwahrscheinlich Großes bestätigt der Vermieter.
// - **Nur, was das Formular kennt**; ohne Angabe gilt dessen Voreinstellung (vermietet, Art nicht gewählt).
import {
  areaText, UNIT_IMPORT_COLUMNS, UNIT_USAGE_WORDS, type UnitImportColumn, type UnitImportDecisions, type UnitImportPreview, type UnitImportQuestion, type UnitImportRow,
} from '../../../shared/unitImport.ts'
import { SKIP_VALUE } from '../../../shared/tableImport.ts'
import type { Property, PropertyKind, Unit, UnitKind, UnitUsage } from '../../../shared/types.ts'
import { kindAt, UNIT_KIND_LABELS, UNIT_KIND_NOUNS, UNIT_KINDS } from '../../../shared/unitKind.ts'
import { UNIT_USAGES, usageAt, usageFlags } from '../../../shared/unitUsage.ts'
import { andList } from '../../../shared/wording.ts'
import { quantityStyle, readQuantity } from './cellValues.ts'
import { aboveNotice, cellText, filledCells, headerKey, headerTests, layoutOf, quotedList, unreadNotices } from './columns.ts'
import type { CsvOptions, CsvTable } from './csv.ts'
import { answerOf, askBoard, decisionsOf, importToken, noImport, propertySections, settled } from './importPlan.ts'
import { fold, loose, plain } from './tableText.ts'

export const UNIT_IMPORT_MAX = 500
const UNIT_SPLIT = 'zum Beispiel je Haus'
export const UNIT_TEMPLATE: readonly (readonly string[])[] = [
  ['Name der Wohnung', 'Etage', 'Fläche (m²)', 'Art der Einheit', 'Nutzung', 'Zimmerzahl'],
  ['EG links', 'EG', '65,5', 'Wohnung', 'vermietet', '3'],
  ['Dachgeschoss', 'DG', '48', 'Wohnung', 'Eigennutzung', '2'],
  ['Stellplatz 1', '', '0', 'Stellplatz', 'vermietet', ''],
]
const countOf = (n: number): string => (n === 1 ? 'Eine Wohnung' : `${n.toLocaleString('de-DE')} Wohnungen`)
export function unitImportTitle({ creates, fills }: Pick<UnitImportPlan, 'creates' | 'fills'>): string {
  if (creates.length === 0) return `${countOf(fills.length)} aus einer Tabelle ergänzt`
  return `${countOf(creates.length)} aus einer Tabelle eingelesen${fills.length === 0 ? '' : `, ${fills.length.toLocaleString('de-DE')} ergänzt`}`
}

// ---------- Spalten ----------

const COLUMN_NAMES: Record<UnitImportColumn, readonly string[]> = {
  name: ['namederwohnung', 'name', 'wohnung', 'einheit', 'wohneinheit', 'mieteinheit', 'mietobjekt', 'whg', 'bezeichnung', 'wohnungsname', 'wohnungsbezeichnung', 'wohnungsnummer', 'wohnungsnr', 'whgnr', 'einheitnr', 'we', 'wenr'],
  floor: ['etage', 'stockwerk', 'geschoss', 'stock', 'lage', 'ebene'],
  area: ['flaeche', 'wohnflaeche', 'nutzflaeche', 'wohnnutzflaeche', 'groesse', 'wohnungsgroesse', 'qm', 'm2', 'flaecheqm', 'flaechem2', 'flaecheinqm', 'flaecheinm2', 'wohnflaecheqm', 'wohnflaechem2', 'wohnflaecheinqm', 'wohnflaecheinm2'],
  kind: ['artdereinheit', 'art', 'typ', 'einheitstyp', 'nutzungsart', 'wohnungstyp', 'objektart'],
  usage: ['nutzung', 'status', 'vermietung', 'verwendung'],
  rooms: ['zimmerzahl', 'zimmer', 'raeume', 'anzahlzimmer', 'zi', 'zimmeranzahl'],
  mea: ['miteigentumsanteile', 'miteigentumsanteil', 'mea', 'anteile', 'tausendstel'],
  property: ['objekt', 'haus', 'gebaeude', 'liegenschaft', 'immobilie'],
  note: ['notiz', 'notizen', 'bemerkung', 'bemerkungen', 'anmerkung', 'kommentar', 'hinweis'],
}
const TENANT_NAMES = ['mieter', 'mietername', 'einzug', 'auszug', 'mietbeginn', 'personen', 'kaltmiete', 'vorauszahlung', 'miete', 'warmmiete', 'nebenkosten']
const NO_TARGET = [...TENANT_NAMES, 'adresse', 'anschrift', 'strasse', 'plz', 'ort', 'baujahr']
const byHeader = new Map<string, UnitImportColumn>(UNIT_IMPORT_COLUMNS.flatMap(({ id }) => COLUMN_NAMES[id].map((n) => [n, id] as const)))
const columnOf = (cell: string): UnitImportColumn | undefined => byHeader.get(headerKey(cell)) ?? byHeader.get(plain(cell))
const HEADER = headerTests((cell) => columnOf(cell) !== undefined || NO_TARGET.includes(headerKey(cell)))
export const UNIT_TABLE: CsvOptions = { isHeader: HEADER.couldBeHeader, split: UNIT_SPLIT }

// ---------- Art und Nutzung ----------

const KIND_WORDS: Record<UnitKind, RegExp> = {
  wohnung: /^(?:whg|wohnraum|wohnen|app?art(?:e)?ment|studio|\w*wohnung)$/,
  gewerbe: /^(?:gewerbe(?:einheit|flaeche|raum)?|laden(?:lokal|geschaeft)?|buero|praxis|gewerbelich|gewerblich)$/,
  stellplatz: /^(?:\w*stellplatz|\w*garage|garagenplatz|carport|parkplatz|tg)$/,
  lager: /^(?:lager(?:raum)?|keller(?:raum)?|abstellraum)$/,
}
const kindOf = (cell: string): UnitKind | null => UNIT_KINDS.find((k) => plain(UNIT_KIND_LABELS[k]) === plain(cell) || KIND_WORDS[k].test(plain(cell).replace(/\d+$/, ''))) ?? null
// Ohne Spalte „Art“ sagt es der Name: „Stellplatz 3“, „TG 12“, „Keller links“, nicht „Wohnung über Garage“
const kindInName = (name: string): UnitKind | null => {
  const kind = kindOf(loose(name).split(' ')[0] ?? '')
  return kind === 'stellplatz' || kind === 'lager' ? kind : null
}
const USAGE_NAMES: Record<UnitUsage, readonly string[]> = {
  vermietet: ['vermietet', 'fremdvermietet', 'vermietetanteiltraegtdermieter'],
  eigen: ['eigennutzung', 'selbstgenutzt', 'selbstnutzung', 'eigengenutzt', 'selbstbewohnt', 'eigenbedarf', 'eigen', 'eigennutzunganteiltraegtdervermieter'],
  ausgenommen: ['nichtbeteiligt', 'ausgenommen', 'nichtbeteiligtbleibtaussenvor'],
}
const usageOf = (cell: string): UnitUsage | null => UNIT_USAGES.find((u) => USAGE_NAMES[u].includes(plain(cell))) ?? null
const FLOOR = /^(?:eg|ug|kg|dg|souterrain|erdgeschoss|dachgeschoss|\d{1,2} ?(?:og|stock|etage)|og ?\d{0,2})$/

const mostly = (cells: readonly string[], test: (c: string) => boolean): boolean => {
  const filled = filledCells(cells)
  return filled.length > 0 && filled.filter(test).length * 2 > filled.length
}
const isNumber = (c: string): boolean => 'value' in readQuantity(c, 'german')
function suggestByHeader(header: readonly string[], contents: readonly string[][]): (UnitImportColumn | null)[] {
  const used = new Set<UnitImportColumn>()
  const out = header.map((cell, i): UnitImportColumn | null => {
    let id = columnOf(cell)
    // „Nutzung“ und „Art“ sagen mal, was die Einheit ist, mal, wer sie nutzt
    if (id === 'usage' && mostly(contents[i] ?? [], (c) => kindOf(c) !== null)) id = 'kind'
    else if (id === 'kind' && mostly(contents[i] ?? [], (c) => usageOf(c) !== null)) id = 'usage'
    if (id === undefined || (used.has(id) && id !== 'note')) return null
    used.add(id)
    return id
  })
  // Heißt keine Spalte wie ein Name, benennt die Lage die Wohnung („EG links“)
  return used.has('name') ? out : out.map((id) => (id === 'floor' ? 'name' : id))
}
function suggestByContent(columns: readonly string[][]): (UnitImportColumn | null)[] {
  const used = new Set<UnitImportColumn>()
  const once = (id: UnitImportColumn): UnitImportColumn | null => (used.has(id) ? null : (used.add(id), id))
  const isArea = (c: string): boolean => { const r = readQuantity(c, 'german'); return 'value' in r && (r.value === 0 || r.value >= 8) }
  const out = columns.map((cells) => (mostly(cells, (c) => usageOf(c) !== null) ? once('usage') : mostly(cells, (c) => kindOf(c) !== null) ? once('kind') : mostly(cells, isArea) ? once('area')
    : mostly(cells, isNumber) ? null : mostly(cells, (c) => FLOOR.test(loose(c))) ? once('floor') : filledCells(cells).length > 0 ? once('name') : null))
  return used.has('name') ? out : out.map((id) => (id === 'floor' ? 'name' : id))
}

// ---------- Der Plan ----------

export type UnitImportStock = { property: { id: string; name: string; kind: PropertyKind | null }; properties: readonly Pick<Property, 'id' | 'name'>[]; units: readonly Unit[]; today: string }
export type UnitBody = Partial<Pick<Unit, 'name' | 'areaM2' | 'participates' | 'selfUsed' | 'kind' | 'floor' | 'rooms' | 'mea' | 'notes'>>
export type UnitImportPlan = Omit<UnitImportPreview, 'token'> & { creates: UnitBody[]; fills: { id: string; body: UnitBody }[] }

// Diese Wörter allein sind sicher eine Summe; `SUM_LIKE` und die Fläche selbst fragen nur, denn „Haus“ kann auch vermietet sein
const SUM = /^(?:zwischen|gesamt)?summe|^(?:ins)?gesamt(?:$|flaeche|wohnflaeche|nutzflaeche)|^(?:wohn|nutz|wohnnutz)?flaechen?(?:ges|(?:ins)?gesamt)$|^total$/
const SUM_LIKE = /\b(?:summe|(?:ins)?gesamt\w*|ges|total)\b/
const LARGE_M2 = 1000
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.005
// So groß wie die Zeilen darüber zusammen, auch leicht gerundet
const isTotal = (area: number, list: readonly number[]): boolean => {
  const parts = list.filter((x) => x > 0)
  const sum = sumOf(parts)
  return parts.length > 1 && Math.abs(area - sum) <= Math.max(1, sum / 100)
}
const kindWord = (k: UnitKind | null): string => (k === null ? 'nicht gewählt' : UNIT_KIND_NOUNS[k])
const NO_KIND = 'none'
const sumOf = (list: readonly number[]): number => Math.round(list.reduce((a, b) => a + b, 0) * 1000) / 1000

export async function planUnitImport(table: CsvTable, stock: UnitImportStock, decisions: UnitImportDecisions, check: (id: string | null, body: UnitBody) => Promise<string | null>): Promise<UnitImportPlan> {
  const { header, asked, at, all, headCells, rows, width, contents, indexes, headerLine } = layoutOf(table, HEADER, (c) => suggestByContent(c).map((id) => id === 'area'), decisions.header)
  const suggested = header && HEADER.knownCount(headCells) > 0 ? suggestByHeader(headCells, contents) : suggestByContent(contents.map((c) => c.slice(asked ? at + 1 : 0, 50 + at)))
  const targets = indexes.map((i) => (decisions.columns?.[i] !== undefined ? decisions.columns[i] ?? null : suggested[i] ?? null))
  const columns = indexes.map((i) => ({ name: (header ? headCells[i] : '') || `Spalte ${i + 1}`, sample: contents[i]?.find((c) => c !== '')?.slice(0, 80) ?? null, target: targets[i] ?? null }))
  const has = (id: UnitImportColumn): boolean => targets.includes(id)
  const columnCells = (id: UnitImportColumn): string[] => contents[targets.indexOf(id)] ?? []

  const notices: UnitImportPlan['notices'] = []
  if (stock.properties.length > 1 && !has('property')) notices.push({ level: 'hint', text: `Eingelesen wird in das Objekt „${stock.property.name}“. Stehen mehrere Objekte in der Tabelle, ordnen Sie die Spalte mit dem Objekt zu.` })
  if (header && headCells.some((c) => TENANT_NAMES.includes(headerKey(c)))) notices.push({ level: 'hint', text: 'Hier entstehen nur die Wohnungen. Mieter und Mieten lesen Sie danach im Reiter „Mietverhältnisse“ ein.' })
  notices.push(...aboveNotice(all, at, header))
  if (asked) notices.push({ level: 'warning', text: `Ist ${at === 0 ? 'die erste Zeile' : `Zeile ${all[at]?.line.toLocaleString('de-DE')}`} die Überschrift? Dort steht ${quotedList(filledCells(headCells))}. Dann setzen Sie das Häkchen, sonst zählt sie als Wohnung.` })
  notices.push(...unreadNotices(columns.filter((c) => c.target === null && c.sample !== null).map((c) => ({ ...c, minor: header && ['nr', 'lfdnr', 'id', ...TENANT_NAMES].includes(headerKey(c.name)) })), decisions.columns !== undefined))

  const nothing = (problem: string): UnitImportPlan => ({ header, headerLine, notices, columns, remark: null, ...noImport(problem, rows.length), creates: [], fills: [] })
  if (rows.length === 0) return nothing('Die Tabelle enthält nur die Spaltennamen und keine Wohnungen.')
  if (rows.length > UNIT_IMPORT_MAX) return nothing(`Höchstens ${UNIT_IMPORT_MAX} Zeilen lassen sich auf einmal einlesen. Bitte teilen Sie die Tabelle auf, ${UNIT_SPLIT}.`)
  const twice = targets.find((t, i) => t !== null && t !== 'note' && targets.indexOf(t) !== i)
  if (twice) return nothing(`„${UNIT_IMPORT_COLUMNS.find((c) => c.id === twice)?.label}“ ist zwei Spalten zugeordnet. Bitte wählen Sie eine davon, die andere lassen Sie aus oder nehmen sie in die Notiz.`)
  if (!has('name')) return nothing('Bitte wählen Sie, in welcher Spalte der Name der Wohnung steht, etwa „EG links“.')
  if (!has('area')) return nothing('Bitte wählen Sie, in welcher Spalte die Fläche steht. Nach ihr verteilt Mietfuchs die Kosten.')
  if (!has('usage')) notices.push({ level: 'hint', text: 'Die Tabelle nennt keine Nutzung: Neue Wohnungen gelten als vermietet, auch leerstehende. Wohnen Sie selbst im Haus, stellen Sie Ihre Wohnung danach auf „Eigennutzung“.' })

  const { ask, questions } = askBoard<UnitImportQuestion['field']>(decisions)
  const skip = { value: SKIP_VALUE, label: 'Nicht einlesen' }
  const style = quantityStyle([...columnCells('area'), ...columnCells('mea')])
  const sections = propertySections(stock.properties, header ? all.slice(0, at).map((r) => r.cells) : [], () => false)
  const creates: UnitBody[] = []
  const fills: UnitImportPlan['fills'] = []
  const out: UnitImportRow[] = []
  const matched = new Map<string, number>()
  const made: { line: number; key: string }[] = []
  // Flächen für den Vergleich mit einer Summe: seit der letzten Summe oder Überschrift und in der ganzen Tabelle
  type Measured = { area: number; parking: boolean }
  let above: Measured[] = []
  const overall: Measured[] = []
  const totals = (area: number): boolean => [above, overall].some((l) => isTotal(area, l.map((x) => x.area)) || isTotal(area, l.filter((x) => !x.parking).map((x) => x.area)))
  const keyOf = (name: string): string => loose(name) || name
  // Eine Eigentumswohnung ist meist eine einzige Einheit; steht in der Tabelle die ganze Gemeinschaft, zählt nur die eigene
  const condo = stock.property.kind === 'etw'
  const flats = new Set(!condo ? [] : [
    ...stock.units.filter((u) => !['stellplatz', 'lager'].includes(kindAt(u, stock.today, stock.units.find((p) => p.id === u.parentUnitId)) ?? kindInName(u.name) ?? '')).map((u) => keyOf(u.name)),
    ...rows.flatMap(({ cells }) => {
      const cell = (id: UnitImportColumn): string => (has(id) ? cellText(cells[targets.indexOf(id)] ?? '') : '')
      const elsewhere = stock.properties.some((p) => p.id !== stock.property.id && loose(p.name) === loose(cell('property')))
      const parking = ['stellplatz', 'lager'].includes(kindOf(cell('kind')) ?? kindInName(cell('name')) ?? '')
      return cell('name') === '' || !('value' in readQuantity(cell('area'), style)) || parking || elsewhere || SUM.test(plain(cell('name'))) ? [] : [keyOf(cell('name'))]
    }),
  ])

  for (const { line, cells: rawCells } of rows) {
    const cells = rawCells.map(cellText)
    const text = (id: UnitImportColumn): string => (has(id) ? (cells[targets.indexOf(id)] ?? '').replace(/\s*[\r\n]+\s*/g, ' ') : '')
    const [name, floor] = [text('name'), text('floor')]
    const row: UnitImportRow = { line, kind: 'new', action: null, description: name, amountCents: null, areaM2: null, unitKind: null, usage: null, details: floor === '' ? [] : [{ label: 'Etage', value: floor }], notes: [] }
    out.push(row)
    const end = (kind: UnitImportRow['kind'], ...notes: string[]) => { row.kind = kind; row.notes.unshift(...notes) }
    const answer = answerOf(decisions, line)
    const filled = filledCells(cells)

    if (header && cells.join('\n') === headCells.map(cellText).join('\n')) { end('heading', 'Hier stehen Spaltennamen, keine Wohnung.'); continue }
    const said = filled.filter((c) => !isNumber(c))
    if (said.length > 0 && said.every((c) => SUM.test(plain(c)))) { above = []; end('heading', 'Das ist eine Summe, keine Wohnung. Sie wird nicht eingelesen.'); continue }
    if (sections.enter(cells)) { above = []; end('heading', 'Eine Überschrift; sie sagt, zu welchem Objekt die Zeilen darunter gehören.'); continue }
    if (cells.slice(width).some((c) => c !== '')) { end('rejected', 'Die Zeile hat mehr Spalten als die Zeile mit den Spaltennamen. Steht das Trennzeichen in einem Text, gehört er in Anführungszeichen.'); continue }

    // Erst lesen, dann fragen: Eine unlesbare Zeile fragt nach nichts
    const problems: string[] = []
    const number = (id: 'area' | 'rooms' | 'mea', label: string, least: number): number | null => {
      if (text(id) === '') return null
      const read = readQuantity(text(id), style)
      if ('value' in read && read.value >= least) return read.value
      problems.push(`${label}: ${'value' in read ? `„${text(id)}“ ist zu klein.` : read.problem}`)
      return null
    }
    const kindText = text('kind')
    const named = kindText === '' ? kindInName(name) : null
    const readKind = kindOf(kindText) ?? named
    if (name === '') problems.push('Der Name der Wohnung fehlt.')
    let area = number('area', 'Fläche', 0)
    const [rooms, mea] = [number('rooms', 'Zimmerzahl', 0.5), number('mea', 'Miteigentumsanteile', 0)]
    if (area === null && text('area') === '') {
      if (readKind === 'stellplatz' || readKind === 'lager') { area = 0; row.notes.push('Ohne Fläche in der Tabelle: eingetragen werden 0 m², die Einheit trägt dann keine Kosten nach Fläche.') }
      else problems.push('Die Fläche fehlt. Tragen Sie für Garage, Stellplatz oder Lager 0 ein.')
    }
    const note = targets.flatMap((t, i) => {
      if (t !== 'note' || (cells[i] ?? '') === '') return []
      const label = header ? headCells[i] ?? '' : ''
      return [label === '' || COLUMN_NAMES.note.includes(headerKey(label)) ? cells[i] ?? '' : `${label}: ${cells[i]}`]
    }).join('\n')
    if (rooms !== null) row.details.push({ label: 'Zimmer', value: rooms.toLocaleString('de-DE') })
    if (mea !== null) row.details.push({ label: 'Miteigentumsanteile', value: mea.toLocaleString('de-DE', { maximumFractionDigits: 6 }) })
    if (note !== '') row.details.push({ label: 'Notiz', value: note })
    row.areaM2 = area
    if (problems.length > 0 || area === null) { end('rejected', ...problems); continue }
    // Eine Summe ohne das Wort; sie zählt in der nächsten nicht noch einmal mit
    const total = totals(area)
    if (total) above = []
    else for (const list of [above, overall]) list.push({ area, parking: readKind === 'stellplatz' || readKind === 'lager' })

    let open = false
    // Objekt: aus der Spalte, sonst aus der Überschrift darüber, wie bei den Kosten
    const section = sections.current()
    const cellName = text('property')
    if (has('property') || section !== null) {
      const said = cellName !== '' || section === null ? cellName : 'unknown' in section ? section.unknown : section.property.name
      const hits = cellName === '' && section !== null && 'property' in section ? [section.property] : said === '' ? [] : stock.properties.filter((p) => loose(p.name) === loose(said))
      const [hit] = hits
      if (hits.length === 1 && hit && hit.id !== stock.property.id) { end('other', `Gehört zum Objekt „${hit.name}“. Wechseln Sie dorthin und lesen Sie die Tabelle noch einmal ein.`); continue }
      if (hits.length !== 1 && !(said === '' && stock.properties.length === 1)) {
        const where = ask('property', said, line, [{ value: 'here', label: `Gehört zu „${stock.property.name}“` }, skip])
        if (where === SKIP_VALUE) { end('left'); continue }
        if (where === null) open = true
      }
    }
    let kind = readKind
    if (kindText !== '' && kind === null) {
      const chosen = ask('kind', kindText, line, [...UNIT_KINDS.map((k) => ({ value: k as string, label: UNIT_KIND_LABELS[k] })), { value: NO_KIND, label: 'Ohne Angabe' }, skip])
      if (chosen === SKIP_VALUE) { end('left'); continue }
      if (chosen === null) open = true
      else kind = UNIT_KINDS.find((k) => k === chosen) ?? null
    }
    const parking = kind === 'stellplatz' || kind === 'lager'
    const usageText = text('usage')
    let usage = has('usage') ? usageOf(usageText) : null
    if (has('usage') && usage === null) {
      const chosen = ask('usage', usageText, line, [...UNIT_USAGES.map((u) => ({ value: u as string, label: UNIT_USAGE_WORDS[u] })), skip], { suggestion: 'vermietet', hint: 'Eine leerstehende Wohnung, die Sie vermieten wollen, zählt als vermietet; ihren Anteil tragen Sie, solange niemand dort wohnt. „Nicht beteiligt“ nimmt die Fläche aus der Verteilung und belastet die übrigen Mieter.' })
      if (chosen === SKIP_VALUE) { end('left'); continue }
      if (chosen === null) open = true
      usage = UNIT_USAGES.find((u) => u === chosen) ?? null
    }

    // Vorhandene Einheiten mit diesem Namen, jede nur einmal: zuerst eine ohne Abweichung
    const key = keyOf(name)
    const same = stock.units.filter((u) => (loose(u.name) || u.name) === key && !matched.has(u.id))
    const differences = (u: Unit): string[] => {
      const [was, use] = [kindAt(u, stock.today, stock.units.find((p) => p.id === u.parentUnitId)), usageAt(u, stock.today)]
      const other = (label: string, a: string, b: string) => `${label} ${a} (gespeichert ${b})`
      return [
        // Ein Stellplatz, der bewusst mit 0 m² angelegt ist, weicht nicht ab
        ...(near(area ?? 0, u.areaM2) || (u.areaM2 === 0 && parking) ? [] : [other('Fläche', areaText(area ?? 0), areaText(u.areaM2))]),
        ...(kind === null || named !== null || was === null || was === kind ? [] : [other('Art', kindWord(kind), kindWord(was))]),
        ...(usage === null || use === usage ? [] : [other('Nutzung', UNIT_USAGE_WORDS[usage], UNIT_USAGE_WORDS[use])]),
        ...(floor === '' || !u.floor || loose(u.floor) === loose(floor) ? [] : [other('Etage', `„${floor}“`, `„${u.floor}“`)]),
        ...(rooms === null || u.rooms == null || near(rooms, u.rooms) ? [] : [other('Zimmer', rooms.toLocaleString('de-DE'), u.rooms.toLocaleString('de-DE'))]),
        ...(mea === null || u.mea == null || Math.abs(mea - u.mea) < 1e-9 ? [] : [other('Miteigentumsanteile', mea.toLocaleString('de-DE'), u.mea.toLocaleString('de-DE'))]),
      ]
    }
    const unit = same.find((u) => differences(u).length === 0) ?? same[0]
    if (unit && !open) {
      matched.set(unit.id, line)
      const differs = differences(unit)
      row.unitKind = kind
      row.usage = usage
      const missing: [string, UnitBody][] = [
        ...(kind !== null && named === null && kindAt(unit, stock.today) === null && !unit.parentUnitId && !unit.kindChanges?.length ? [[`Art ${kindWord(kind)}`, { kind }] as [string, UnitBody]] : []),
        ...(floor !== '' && !unit.floor ? [[`Etage „${floor}“`, { floor }] as [string, UnitBody]] : []),
        ...(rooms !== null && unit.rooms == null ? [[`Zimmer ${rooms.toLocaleString('de-DE')}`, { rooms }] as [string, UnitBody]] : []),
        ...(mea !== null && unit.mea == null ? [[`Miteigentumsanteile ${mea.toLocaleString('de-DE')}`, { mea }] as [string, UnitBody]] : []),
        ...(note !== '' && !unit.notes ? [['Notiz', { notes: note }] as [string, UnitBody]] : []),
      ]
      row.notes = differs.length > 0 ? [`Schon angelegt, aber anders: ${andList(differs)}. Mietfuchs ändert das nicht. Stimmt die Tabelle, berichtigen Sie die Wohnung selbst${near(area, unit.areaM2) ? '' : '; eine andere Fläche verschiebt jede noch offene Abrechnung'}.`] : []
      // Bei mehreren gleichen Namen und einer Abweichung ist nicht sicher, welche gemeint ist
      if (missing.length === 0 || (differs.length > 0 && same.length > 1)) { end('known', ...(differs.length > 0 ? [] : ['Genau so schon angelegt.'])); continue }
      const body = missing.reduce<UnitBody>((a, [, b]) => ({ ...a, ...b }), {})
      const refused = await check(unit.id, body)
      if (refused !== null) { end('known', `Ergänzen geht nicht: ${refused}`); continue }
      end('existing')
      row.notes.push(`${differs.length > 0 ? 'L' : 'Schon angelegt; l'}eer ist dort noch: ${andList(missing.map(([label]) => label))}.`)
      if (body.mea !== undefined) row.notes.push('Das ändert jede noch offene Abrechnung, die Kosten nach Miteigentumsanteilen verteilt.')
      if (answer !== 'fill') continue
      row.action = 'fill'
      fills.push({ id: unit.id, body })
      continue
    }

    row.unitKind = kind
    // Ein Stellplatz mit Fläche trägt Kosten nach Wohnfläche mit; ob er das soll, weiß nur der Vermieter
    if (area > 0 && parking && !unit) {
      const chosen = ask('parkingArea', '', line, [{ value: 'zero', label: 'Mit 0 m² anlegen: trägt keine Kosten nach Fläche' }, { value: 'keep', label: 'Fläche übernehmen: trägt Kosten nach Fläche mit' }], { id: 'parkingArea', suggestion: 'zero' })
      if (chosen === null) open = true
      if (chosen === 'zero') { row.notes.push(`In der Tabelle stehen ${areaText(area)}, angelegt wird mit 0 m².`); area = 0; row.areaM2 = 0 }
    }
    if (open) { end(answer === 'skip' ? 'left' : 'open'); continue }
    if (named !== null) row.notes.push(`Art aus dem Namen: ${kindWord(named)}.`)
    row.usage = usage ?? 'vermietet'
    const body: UnitBody = {
      name, areaM2: area, ...usageFlags(row.usage), ...(kind === null ? {} : { kind }), ...(floor === '' ? {} : { floor }), ...(rooms === null ? {} : { rooms }), ...(mea === null ? {} : { mea }), ...(note === '' ? {} : { notes: note }),
    }
    const refused = await check(null, body)
    if (refused !== null) { end('rejected', refused); continue }
    const earlier = made.find((m) => m.key === key)?.line ?? [...matched].find(([id]) => stock.units.some((u) => u.id === id && (loose(u.name) || u.name) === key))?.[1]
    if (total || SUM_LIKE.test(fold(name))) end('doubt', `${total ? 'Die Fläche ist so groß wie die Zeilen darüber zusammen' : 'Der Name klingt nach einer Summe'}. Ist das wirklich eine Wohnung?`)
    else if (earlier !== undefined) end('repeated', `Heißt wie Zeile ${earlier}. Gehört sie zu einem anderen Haus, ordnen Sie die Spalte mit dem Objekt zu oder lassen Sie die Zeile aus.`)
    else if (condo && (flats.size > 1 || stock.units.length + creates.length > 0)) end('doubt', 'Das Objekt ist eine Eigentumswohnung. Ist das Ihre Einheit? Die übrigen Einheiten der Gemeinschaft lassen Sie aus: Sonst verteilt Mietfuchs Ihre Kosten auch auf sie, und auf Ihre Mieter fällt zu wenig.')
    // #1615: Einem bewohnten Zimmer mit 0 m² fehlt die Fläche; ob eine Zeile ein Zimmer ist, weiß die Tabelle nicht.
    else if (area === 0 && !parking && row.usage !== 'ausgenommen') {
      row.noArea = true
      end('doubt', kind === null
        ? 'In der Tabelle stehen 0 m². Für einen Stellplatz, ein Lager oder Ähnliches ist das richtig: Geben Sie in der Tabelle die Art an, oder wählen Sie „Trotzdem einlesen“. Eine bewohnte Wohnung und ein bewohntes Zimmer brauchen ihre Fläche, sonst stimmt die Verteilung nicht; tragen Sie sie in der Tabelle ein.'
        : `In der Tabelle stehen 0 m². Als Art ist „${kindWord(kind)}“ angegeben, und dafür braucht Mietfuchs die Fläche, sonst stimmt die Verteilung nicht. Tragen Sie sie in der Tabelle ein. Mit „Trotzdem einlesen“ legen Sie die Einheit mit 0 m² an.`)
    }
    else if (area >= LARGE_M2) end('doubt', `${areaText(area)} sind ungewöhnlich viel für eine Wohnung. Stimmt das Komma?`)
    if (!(answer === 'create' || (answer !== 'skip' && row.kind === 'new'))) continue
    row.action = 'create'
    made.push({ line, key })
    creates.push(body)
  }

  // Was die Tabelle für die Verteilung im ganzen Haus heißt
  const before = stock.units.map((u) => u.areaM2)
  const after = sumOf([...before, ...creates.map((b) => b.areaM2 ?? 0)])
  const remark = creates.length === 0 ? null : [
    before.length === 0 && condo ? `Zusammen sind es ${areaText(after)}.` : before.length === 0 ? `Zusammen sind es ${areaText(after)}. Vergleichen Sie das mit der Fläche des ganzen Hauses: Fehlt eine Wohnung, tragen die übrigen Mieter zu viel.`
      : `Im Objekt ${before.length === 1 ? 'steht schon eine Einheit' : `stehen schon ${before.length} Einheiten`} mit ${areaText(sumOf(before))}, danach sind es ${before.length + creates.length} mit ${areaText(after)}. Prüfen Sie, dass keine doppelt ist: Offene Abrechnungen verteilen sich auf alle, abgeschlossene ändern sich nicht.`,
    ...(condo && before.length + creates.length > 1 ? ['Bei einer Eigentumswohnung legen Sie nur die eigene an, nicht die übrigen Wohnungen des Hauses.'] : []),
  ].join(' ')
  return { header, headerLine, notices, columns, remark, problem: null, questions: questions(), rows: out, creates, fills, ...settled(out, decisions, 0) }
}

export const unitImportToken = (plan: UnitImportPlan): string => importToken(plan, [plan.creates, plan.fills, plan.remark])
export const unitDecisionsOf = (raw: unknown): UnitImportDecisions | null => decisionsOf(raw, UNIT_IMPORT_COLUMNS)
