// Die Logik der Seite „Unterlagen“ (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md,
// 5.3, 5.4), ohne DOM (unterlagenView.test.ts): Suche über den Baum, Pfadzeile, Tastatur des Baums nach dem W3C-Muster
// „treeview“, Sichten nach Jahr und Art, Sortieren, der Platz eines Ordners als Rumpf zum Ablegen, die Ziele von
// „Verschieben nach …“ und der Zustand der Seite (je Sitzung, wie die Ansicht der Seite Belege). Sortiert und gefiltert
// werden die Listen über den Baustein der Tabellen (#1051 Schritt 3, `archiveTableSpec`); gesucht wird mit derselben
// Schreibweise wie dort (`searchWords`, `foldSearch`).
// Den Baum selbst leitet shared/archiveTree.ts ab, aus dem, was `GET /api/archive` liefert.
import { entriesBelow, tenancyLabelName, type ArchiveEntry, type ArchiveInput, type ArchiveNode } from '../../shared/archiveTree.ts'
import { DOCUMENT_KIND_LABELS, formatSerial, validIn } from '../../shared/documents.ts'
import { compareName } from '../../shared/compareName.ts'
import { euroText } from '../../shared/exportNames.ts'
import type { DocumentKind } from '../../shared/types.ts'
import { centsSearchText, foldSearch, matchesWords, searchWords } from '../../shared/search.ts'
import { fmtDate } from './api'
import type { TableSpec } from './tableView'
import type { FileTarget } from './tenancyFileContext'

// `propertyId`: das Objekt des Ordners, `null` bei einer Unterlage ohne Objekt
export type Hit = { entry: ArchiveEntry; path: string[]; nodeId: string; propertyId: string | null }

// Alle Einträge mit dem Pfad ihres Knotens (Bezeichnungen ab der obersten Ebene). Verweise (#892, Schaden im Ordner des
// Mieters) zählen nicht: Ihre Einträge stehen schon am Original, Suche und Sichten nennen jeden einmal.
export function allHits(tree: readonly ArchiveNode[]): Hit[] {
  return hitsWithNumbers(tree).map(({ hit }) => hit)
}

// Wie `allHits`, dazu die Mieternummern auf dem Weg (#902): Sie stehen nicht im Pfad, die Suche findet sie trotzdem.
function hitsWithNumbers(tree: readonly ArchiveNode[]): { hit: Hit; numbers: string[] }[] {
  const out: { hit: Hit; numbers: string[] }[] = []
  // Ein Beleg an zwei Darlehen (#1148) steht in beiden Ordnern und zählt hier einmal.
  const seen = new Set<string>()
  const walk = (n: ArchiveNode, path: string[], numbers: string[], above: string | null): void => {
    if (n.refOf !== null) return
    const propertyId = n.kind === 'property' ? n.anchor.propertyId : above
    const here = [...path, n.label]
    const nums = n.tenantNumber ? [...numbers, n.tenantNumber] : numbers
    for (const entry of n.entries) {
      const key = archiveRowKey(entry)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ hit: { entry, path: here, nodeId: n.id, propertyId }, numbers: nums })
    }
    n.children.forEach((c) => walk(c, here, nums, propertyId))
  }
  tree.forEach((n) => walk(n, [], [], null))
  return out
}

export const entryKindLabel = (kind: ArchiveEntry['kind']): string => DOCUMENT_KIND_LABELS[kind]

function haystack(h: Hit, numbers: readonly string[]): string {
  const e = h.entry
  const serial = e.serial !== null ? `${formatSerial(e.serial)} ${e.serial}` : ''
  const amount = e.amountCents !== null ? `${euroText(e.amountCents).replace(' €', '')} ${centsSearchText(e.amountCents)}` : ''
  return foldSearch([e.title, entryKindLabel(e.kind), h.path.join(' '), ...numbers, e.originalName ?? '', serial, amount, e.category ?? ''].join(' '))
}

// Dieselbe Schreibweise wie die Tabellen (#1051): klein, ohne Akzente, ß als ss, ae/oe/ue wie a/o/u
const wordsOf = (query: string): string[] => searchWords(query)

// Suche (5.4): Titel, Art, Bezug (Objekt, Wohnung, Mieter aus dem Pfad, Mieternummer), Originalname, Belegnummer mit und
// ohne Nullen, Betrag („412,30“). Jedes Wort muss vorkommen; nach Datum, die neuesten zuerst.
export function searchArchive(tree: readonly ArchiveNode[], query: string): Hit[] {
  const words = wordsOf(query)
  if (words.length === 0) return []
  return sortHits(hitsWithNumbers(tree).filter(({ hit, numbers }) => {
    const text = haystack(hit, numbers)
    return matchesWords(text, words)
  }).map(({ hit }) => hit))
}

// Ein Mietverhältnis als Treffer der Suche (#902): Name oder Mieternummer passen, auch ohne Unterlagen im Ordner.
export type TenancyHit = { nodeId: string; label: string; tenantNumber: string | null; path: string[] }

// Wie die übrigen Treffer der Seite: Jedes Wort muss irgendwo vorkommen, in Name, Mieternummer oder Platz (Objekt,
// Wohnung), damit „Schulz EG“ trifft (Durchsicht K2). Der Zeitraum der Bezeichnung („seit 2021“) zählt nicht, sonst
// listete eine Jahreszahl jedes Mietverhältnis. Verweise zählen nicht. In der Reihenfolge des Baums.
export function searchTenancies(tree: readonly ArchiveNode[], query: string): TenancyHit[] {
  const words = wordsOf(query)
  if (words.length === 0) return []
  const out: TenancyHit[] = []
  const walk = (n: ArchiveNode, path: string[]): void => {
    if (n.refOf !== null) return
    if (n.kind === 'tenancy') {
      const text = foldSearch([tenancyLabelName(n.label), n.tenantNumber ?? '', ...path].join(' '))
      if (matchesWords(text, words)) out.push({ nodeId: n.id, label: n.label, tenantNumber: n.tenantNumber ?? null, path })
    }
    n.children.forEach((c) => walk(c, [...path, n.label]))
  }
  tree.forEach((n) => walk(n, []))
  return out
}

const byDateDesc = (a: ArchiveEntry, b: ArchiveEntry): number =>
  (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || (a.serial ?? 0) - (b.serial ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const sortHits = (hits: Hit[]): Hit[] => hits.sort((a, b) => byDateDesc(a.entry, b.entry))

// Die Listen der Unterlagen (Ordner, Sichten, Treffer) als Tabelle (#1051 Schritt 3): Spalten zum Sortieren und die Art
// als Chip. Ursprünglich ist „neueste zuerst“, so kommen die Einträge an (`sortHits`, `folderRows`). Gesucht wird nicht
// in der Tabelle: Die Suche der Seite gilt allen Ordnern (`searchArchive`), eine zweite stünde daneben.
export const archiveRowKey = (e: Pick<ArchiveEntry, 'source' | 'id'>): string => `${e.source}:${e.id}`
const KIND_ORDER = Object.keys(DOCUMENT_KIND_LABELS) as ArchiveEntry['kind'][]
// Was die Zeile im Ordner neben Art und Titel sagt, für Blatt und CSV (#1140)
const entryRemark = (e: ArchiveEntry, lock: string | null = null): string | null =>
  [e.permanent && 'dauerhaft', e.generated && 'von Mietfuchs', e.retainUntil && !e.locked && `Aufbewahren bis ${fmtDate(e.retainUntil)}`, lock].filter(Boolean).join('; ') || null
export const archiveTableSpec: TableSpec<Hit> = {
  key: (h) => archiveRowKey(h.entry),
  text: (h) => haystack(h, []),
  columns: [
    { id: 'serial', label: 'Nr.', value: (h) => h.entry.serial, show: (h) => (h.entry.serial !== null ? formatSerial(h.entry.serial) : '') },
    { id: 'date', label: 'Datum', value: (h) => h.entry.date, format: 'date', then: (h) => h.entry.serial },
    { id: 'kind', label: 'Art', value: (h) => entryKindLabel(h.entry.kind), then: (h) => h.entry.date },
    { id: 'title', label: 'Titel', value: (h) => h.entry.title },
    { id: 'place', label: 'Platz', value: (h) => h.path.join(' › ') },
    { id: 'amount', label: 'Betrag', value: (h) => h.entry.amountCents, format: 'cents' },
    { id: 'file', label: 'Datei', value: (h) => h.entry.originalName, in: ['csv'] },
    { id: 'hint', label: 'Hinweis', value: (h) => entryRemark(h.entry), in: ['print', 'csv'] },
  ],
  groupings: [
    { id: 'kind', label: 'Art', of: (h) => ({ key: h.entry.kind, label: entryKindLabel(h.entry.kind) }) },
    { id: 'year', label: 'Jahr', of: (h) => { const y = h.entry.date.slice(0, 4); return { key: y, label: y, order: -Number(y) } } },
    { id: 'place', label: 'Platz', of: (h) => { const place = h.path.join(' › '); return { key: place, label: place } } },
  ],
  filters: [...KIND_ORDER].sort((a, b) => compareName(entryKindLabel(a), entryKindLabel(b)))
    .map((k) => ({ id: `kind-${k}`, label: entryKindLabel(k), group: 'Art', test: (h: Hit) => h.entry.kind === k })),
}
// Die Spalten ohne „Platz“: im Ordner steht jeder Eintrag an demselben.
// `lock`: die Aufbewahrungspflicht eines gesperrten Dokuments, als Satz wie in der Zeile.
export const folderListSpec = (lock: (e: ArchiveEntry) => string | null): TableSpec<Hit> => ({
  ...archiveTableSpec,
  columns: archiveTableSpec.columns.filter((c) => c.id !== 'place').map((c) => (c.id === 'hint' ? { ...c, value: (h: Hit) => entryRemark(h.entry, lock(h.entry)) } : c)),
  groupings: archiveTableSpec.groupings?.filter((g) => g.id !== 'place'),
})
export const folderTableSpec: TableSpec<Hit> = folderListSpec(() => null)

// Die Einträge eines Ordners als Zeilen der Tabelle, neueste zuerst.
export function folderRows(node: ArchiveNode, path: readonly ArchiveNode[]): Hit[] {
  const labels = path.map((n) => n.label)
  const propertyId = path.find((n) => n.kind === 'property')?.anchor.propertyId ?? null
  return [...node.entries].sort(byDateDesc).map((entry) => ({ entry, path: labels, nodeId: node.id, propertyId }))
}

// Der Weg von oben bis zum Knoten (Pfadzeile); leer, wenn es ihn nicht gibt.
export function nodePath(tree: readonly ArchiveNode[], id: string): ArchiveNode[] {
  for (const n of tree) {
    if (n.id === id) return [n]
    const below = nodePath(n.children, id)
    if (below.length > 0) return [n, ...below]
  }
  return []
}

// ---------- Tastatur (W3C „treeview“) ----------

// `posInSet`/`setSize`: Stelle und Zahl der Geschwister unter demselben Elternknoten (aria-posinset/-setsize; in einem
// flachen Baum rechnet der Vorleser sie nicht selbst).
export type TreeRow = { id: string; level: number; parentId: string | null; hasChildren: boolean; posInSet: number; setSize: number; node: ArchiveNode }

// Die sichtbaren Zeilen: alles unter aufgeklappten Knoten.
export function treeRows(tree: readonly ArchiveNode[], expanded: ReadonlySet<string>): TreeRow[] {
  const out: TreeRow[] = []
  const walk = (n: ArchiveNode, level: number, parentId: string | null, posInSet: number, setSize: number): void => {
    out.push({ id: n.id, level, parentId, hasChildren: n.children.length > 0, posInSet, setSize, node: n })
    if (expanded.has(n.id)) n.children.forEach((c, i) => walk(c, level + 1, n.id, i + 1, n.children.length))
  }
  tree.forEach((n, i) => walk(n, 1, null, i + 1, tree.length))
  return out
}

export type TreeAction = { focus: string } | { expand: string } | { collapse: string } | { select: string }

export function treeKey(key: string, current: string, rows: readonly TreeRow[], expanded: ReadonlySet<string>): TreeAction | null {
  const at = rows.findIndex((r) => r.id === current)
  const row = rows[at]
  if (!row) return null
  const to = (r: TreeRow | undefined): TreeAction | null => (r ? { focus: r.id } : null)
  switch (key) {
    case 'ArrowDown': return to(rows[at + 1])
    case 'ArrowUp': return to(rows[at - 1])
    case 'Home': return to(rows[0])
    case 'End': return to(rows[rows.length - 1])
    case 'ArrowRight':
      if (!row.hasChildren) return null
      return expanded.has(row.id) ? to(rows[at + 1]) : { expand: row.id }
    case 'ArrowLeft':
      if (row.hasChildren && expanded.has(row.id)) return { collapse: row.id }
      return row.parentId !== null ? { focus: row.parentId } : null
    case 'Enter':
    case ' ':
      return { select: row.id }
    default:
      return null
  }
}

// ---------- Sichten (5.4, 6) ----------

export type ArchiveViewKind = 'tree' | 'year' | 'kind' | 'category' | 'discard'
export const VIEW_OPTIONS: readonly { value: ArchiveViewKind; label: string }[] = [
  { value: 'tree', label: 'Ordner' },
  { value: 'year', label: 'Nach Jahr' },
  { value: 'kind', label: 'Nach Art' },
  { value: 'category', label: 'Nach Kostenart' },
  // Ordner früherer Mieter nach Ablauf der Fristen (#802, Entwurf 5.1a, shared/discard.ts); listet nur
  { value: 'discard', label: 'Kann weg' },
]

// Die Jahre aller Einträge, das jüngste zuerst.
export function yearsOf(tree: readonly ArchiveNode[]): string[] {
  return [...new Set(allHits(tree).map((h) => h.entry.date.slice(0, 4)))].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
}

// Die Arten, die vorkommen, in der Reihenfolge der Beschriftungen.
export function kindsOf(tree: readonly ArchiveNode[]): ArchiveEntry['kind'][] {
  return [...new Set(allHits(tree).map((h) => h.entry.kind))].sort((a, b) => compareName(entryKindLabel(a), entryKindLabel(b)))
}

// Sicht „nach Jahr“: oben die Dauerunterlagen, die im Jahr gelten (`validIn`, Entwurf 6), darunter die Unterlagen mit
// Datum im Jahr. Sicht „nach Art“: alle Einträge der Art über alle Objekte.
export function viewEntries(tree: readonly ArchiveNode[], input: Pick<ArchiveInput, 'documents' | 'tenancies'>, view: { view: ArchiveViewKind; year: string; kind: ArchiveEntry['kind'] | '' }): { permanent: Hit[]; entries: Hit[] } {
  const hits = allHits(tree)
  if (view.view === 'kind') return { permanent: [], entries: sortHits(hits.filter((h) => h.entry.kind === view.kind)) }
  if (view.view !== 'year' || !/^\d{4}$/.test(view.year)) return { permanent: [], entries: [] }
  const year = Number(view.year)
  const docs = new Map(input.documents.map((d) => [d.id, d]))
  const tenancies = new Map(input.tenancies.map((t) => [t.id, t]))
  const permanent: Hit[] = []
  const entries: Hit[] = []
  for (const h of hits) {
    const d = h.entry.source === 'document' ? docs.get(h.entry.id) : undefined
    if (d && d.permanent) {
      if (validIn(d, year, d.tenancyId !== null ? tenancies.get(d.tenancyId) : undefined)) permanent.push(h)
    } else if (h.entry.date.startsWith(view.year)) entries.push(h)
  }
  return { permanent: sortHits(permanent), entries: sortHits(entries) }
}

// ---------- Ablegen, Ordner, Verschieben ----------

// Wo man ablegen und eigene Ordner anlegen kann: an jedem Platz, nicht an Gruppen (Geräte, Schäden, Arbeiten, Frühere
// Mieter, Archivierte Objekte) und nicht am Objekt selbst, dessen Abgelegtes unter Haus allgemein liegt (außer der
// vermieteten Eigentumswohnung, die eine Ebene ist).
export function canHoldFolders(n: ArchiveNode): boolean {
  if (n.kind === 'property') return n.anchor.unitId !== null
  return ['common', 'unit', 'tenancy', 'device', 'damage', 'work', 'folder'].includes(n.kind)
}

// Die Kennung eines eigenen Ordners, auch im Verweis (#892), dessen Knoten `ref:<Mietverhältnis>:folder:<Kennung>` heißt.
export const folderIdOf = (n: Pick<ArchiveNode, 'id' | 'refOf'>): string => (n.refOf ?? n.id).slice('folder:'.length)

// Die Kennung, die ein neuer eigener Ordner unter `parent` im Baum trägt: im Verweis mit dessen Präfix (Durchsicht #892),
// damit die Auswahl im Ordner des Mieters bleibt.
export function createdFolderId(parent: Pick<ArchiveNode, 'id' | 'refOf'> | null, folderId: string): string {
  const prefix = parent && parent.refOf !== null ? parent.id.slice(0, parent.id.length - parent.refOf.length) : ''
  return `${prefix}folder:${folderId}`
}

// Wo das Original eines Verweises steht (Pfad bis zu seiner Gruppe), für den Hinweis im Verweis; sonst null.
export function refOrigin(tree: readonly ArchiveNode[], n: Pick<ArchiveNode, 'refOf'>): string | null {
  if (n.refOf === null) return null
  const path = nodePath(tree, n.refOf)
  return path.length > 1 ? path.slice(0, -1).map((x) => x.label).join(' › ') : null
}

// Der Rumpf zum Ablegen eines Dokuments an diesem Platz: der Bezug aus dem Anker, im eigenen Ordner dazu `folderId`.
export function documentPlaceBody(n: ArchiveNode): { propertyId: string | null; fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  for (const k of ['unitId', 'tenancyId', 'equipmentId', 'damageId', 'workId'] as const) {
    const v = n.anchor[k]
    if (v !== null) fields[k] = v
  }
  if (n.custom) fields.folderId = folderIdOf(n)
  return { propertyId: n.anchor.propertyId, fields }
}

// Rumpf für einen neuen eigenen Ordner an diesem Knoten (oben ohne Knoten: ganz oben, ohne Objekt).
export function folderCreateBody(n: ArchiveNode | null, name: string): Record<string, unknown> {
  if (n === null) return { name, anchor: {} }
  if (n.custom) return { name, parentFolderId: folderIdOf(n) }
  return { name, anchor: n.anchor }
}

const anchorKey = (n: Pick<ArchiveNode, 'anchor'>): string => JSON.stringify(n.anchor)
const isBound = (n: Pick<ArchiveNode, 'anchor'>): boolean => n.anchor.equipmentId !== null || n.anchor.damageId !== null || n.anchor.workId !== null

export type MoveTarget = { id: string; label: string; node: ArchiveNode | null }

// Die Plätze für „+ Dokument anlegen“ ohne gewählten Ordner (#1004): jeder Platz, der Dokumente und eigene Ordner aufnimmt,
// mit seinem Pfad, ohne Verweise (#892, derselbe Platz wie das Original).
export type DocumentPlace = { id: string; label: string; propertyId: string | null; fields: Record<string, string> }

export function documentPlaces(tree: readonly ArchiveNode[]): DocumentPlace[] {
  const out: DocumentPlace[] = []
  const walk = (n: ArchiveNode, path: string[]): void => {
    if (n.refOf !== null) return
    const label = [...path, n.label].join(' › ')
    if (canHoldFolders(n)) {
      const body = documentPlaceBody(n)
      out.push({ id: n.id, label, propertyId: body.propertyId, fields: body.fields })
    }
    n.children.forEach((c) => walk(c, [...path, n.label]))
  }
  tree.forEach((n) => walk(n, []))
  return out
}

// Die Ziele von „Verschieben nach …“ (5.1, 5.2): Ein Beleg geht nur in eigene Ordner seines Objekts oder zurück an den
// Platz seiner Position (`id` leer); ein Dokument an jeden Platz, eines an Gerät, Schaden oder Arbeit nur an denselben
// Platz und seine eigenen Ordner. Der jetzige Platz steht nicht in der Liste, ein Verweis (#892) auch nicht: Er ist
// derselbe Platz wie sein Original.
export function moveTargets(tree: readonly ArchiveNode[], entry: ArchiveEntry, propertyId: string | null): MoveTarget[] {
  const here = allHits(tree).find((h) => h.entry.source === entry.source && h.entry.id === entry.id)
  const current = here ? nodePath(tree, here.nodeId).at(-1) ?? null : null
  const out: MoveTarget[] = []
  const walk = (n: ArchiveNode, path: string[]): void => {
    const label = [...path, n.label].join(' › ')
    if (n.refOf !== null) return
    if (n.id !== current?.id && canHoldFolders(n)) {
      if (entry.source === 'upload') {
        if (n.custom && n.anchor.propertyId === propertyId) out.push({ id: n.id, label, node: n })
      } else if (current && isBound(current) ? anchorKey(n) === anchorKey(current) : !isBound(n)) {
        out.push({ id: n.id, label, node: n })
      }
    }
    n.children.forEach((c) => walk(c, [...path, n.label]))
  }
  tree.forEach((n) => walk(n, []))
  if (entry.source === 'upload' && current?.custom) out.unshift({ id: '', label: entry.costItemId === null ? 'Zurück zum Darlehen' : 'Zurück an den Platz der Kostenposition', node: null })
  return out
}

// Rumpf für `PUT /api/documents/:id/place` bzw. `/api/uploads/:file/place`.
export function placeBody(entry: ArchiveEntry, target: MoveTarget): Record<string, string | null> {
  if (entry.source === 'upload') return { folderId: target.node?.custom ? folderIdOf(target.node) : null }
  const n = target.node
  if (!n) return { folderId: null }
  if (n.custom) return { folderId: folderIdOf(n) }
  return { folderId: null, propertyId: n.anchor.propertyId, unitId: n.anchor.unitId, tenancyId: n.anchor.tenancyId, equipmentId: n.anchor.equipmentId, damageId: n.anchor.damageId, workId: n.anchor.workId }
}

// Wie viel ein eigener Ordner enthält, für die Rückfrage beim Löschen (Inhalt wandert eine Ebene hoch).
export function folderContentCount(n: ArchiveNode): { entries: number; folders: number } {
  return { entries: entriesBelow(n).length, folders: n.children.length }
}

export function zipHref(what: { node: string } | { view: string }): string {
  return 'node' in what ? `/api/archive/zip?node=${encodeURIComponent(what.node)}` : `/api/archive/zip?view=${encodeURIComponent(what.view)}`
}

export const isDocumentKindEntry = (kind: ArchiveEntry['kind']): kind is DocumentKind => kind !== 'rechnung'

// ---------- Zustand der Seite (5.4: überlebt das Neuladen) ----------

export type UnterlagenState = {
  expanded: string[]
  selected: string | null
  query: string
  view: ArchiveViewKind
  year: string
  kind: ArchiveEntry['kind'] | ''
}
export const EMPTY_UNTERLAGEN_STATE: UnterlagenState = { expanded: [], selected: null, query: '', view: 'tree', year: '', kind: '' }
export const UNTERLAGEN_KEY = 'mietfuchs.unterlagen'

// Je Sitzung (sessionStorage), wie die Ansicht der Seite Belege. Was nicht passt, verwirft das Ganze. Die Sortierung steht
// seit #1051 bei den Tabellen (localStorage, `mietfuchs.tabelle.unterlagen.*`); ein älterer Zustand mit `sort` gilt weiter.
export function readUnterlagenState(): UnterlagenState {
  try {
    const raw = sessionStorage.getItem(UNTERLAGEN_KEY)
    if (!raw) return EMPTY_UNTERLAGEN_STATE
    const p = JSON.parse(raw) as Record<string, unknown>
    const ok = Array.isArray(p.expanded) && p.expanded.every((x) => typeof x === 'string')
      && (p.selected === null || typeof p.selected === 'string') && typeof p.query === 'string'
      && VIEW_OPTIONS.some((v) => v.value === p.view) && typeof p.year === 'string' && typeof p.kind === 'string'
    if (!ok) return EMPTY_UNTERLAGEN_STATE
    const { sort: _old, ...state } = p
    return state as UnterlagenState
  } catch {
    return EMPTY_UNTERLAGEN_STATE
  }
}

// Der Ordner, in dem ein Dokument steht (Sprung aus der globalen Suche, #1060); ein Verweis (#892) zeigt nur, was am
// Original steht, und zählt nicht. `null`, wenn es das Dokument im Baum nicht (mehr) gibt.
export function documentNodeOf(nodes: readonly ArchiveNode[], documentId: string): string | null {
  for (const n of nodes) {
    if (n.refOf !== null) continue
    if (n.entries.some((e) => e.id === documentId)) return n.id
    const below = documentNodeOf(n.children, documentId)
    if (below !== null) return below
  }
  return null
}

// Ein Sprung von außen in einen Ordner (Steckbrief einer Wohnung, #801): gewählt, Pfad aufgeklappt, Baum statt Suche
// und Sicht; das Übrige bleibt, wie es war. Die Seite liest den Zustand beim Einhängen.
export function showInArchive(nodeId: string, ancestors: readonly string[]): void {
  const s = readUnterlagenState()
  writeUnterlagenState({ ...s, selected: nodeId, query: '', view: 'tree', expanded: [...new Set([...s.expanded, ...ancestors])] })
}

export function writeUnterlagenState(state: UnterlagenState): void {
  try {
    sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify(state))
  } catch {
    // Ohne Speicher gilt der Zustand nur bis zum Neuladen.
  }
}

// Belege, die im Eingang auf eine Position warten (#802, Entwurf 8): ohne Position, nicht gebucht, kein Zählerfoto. Dieselbe
// Regel wie `inboxOf` in receipts.ts, nur über alle Objekte und Jahre; die Seite Unterlagen zeigt sie nicht, sie nennt die Zahl.
export function inboxWaiting(input: Pick<ArchiveInput, 'uploads' | 'costItems' | 'uploadLinks' | 'loans'>): number {
  const linked = new Set([...input.costItems.flatMap((c) => (c.invoiceFile ? [c.invoiceFile] : [])), ...(input.loans ?? []).flatMap((l) => l.files.map((f) => f.file))])
  // Gebucht zählt nur eine Position, die es gibt (wie `receiptCards`).
  const items = new Set(input.costItems.map((c) => c.id))
  const booked = (file: string): boolean => (input.uploadLinks[file] ?? []).some((id) => items.has(id))
  return input.uploads.filter((u) => u.kind !== 'meterPhoto' && !linked.has(u.file) && !booked(u.file)).length
}

// „Auf Sie“, nicht „eingeordnet zu werden“: Eine offene Auswertung steht dort unter „Zu prüfen“ (Durchsicht).
export const inboxWaitingText = (n: number): string =>
  n === 1 ? 'Im Eingang wartet 1 Datei auf Sie.' : `Im Eingang warten ${n} Dateien auf Sie.`

// Kopf und Dateiname des Blatts eines Ordners (#1140): das Objekt nur, wenn der Ordner in einem liegt, und jeder Name einmal.
export function folderSheet(path: readonly Pick<ArchiveNode, 'kind' | 'label'>[]): { title: string; place: string; propertyOf: (h: Hit) => string | null; context: { label: string; value: string }[] } {
  const folders = path.filter((n) => n.kind !== 'property')
  const own = path.at(-1)
  return {
    title: own && own.kind !== 'property' ? `Unterlagen: ${own.label}` : 'Unterlagen',
    place: path.find((n) => n.kind === 'property')?.label ?? '',
    propertyOf: (h) => h.propertyId,
    context: folders.length > 1 ? [{ label: 'Ordner', value: folders.map((n) => n.label).join(' › ') }] : [],
  }
}

// Die Akte zu einem Ordner (#1168): am Objekt und an „Haus allgemein“ die des Objekts, an Wohnung und Mietverhältnis deren eigene
export function nodeFile(node: Pick<ArchiveNode, 'kind' | 'label' | 'anchor'>, propertyName: string): FileTarget | null {
  const { propertyId, unitId, tenancyId } = node.anchor
  if (node.kind === 'tenancy' && tenancyId !== null) return { tenancyId, propertyId, name: tenancyLabelName(node.label) }
  if (propertyId === null) return null
  if (node.kind === 'unit' && unitId !== null) return { unitId, propertyId, name: node.label }
  return node.kind === 'property' || node.kind === 'common' ? { propertyId, name: propertyName } : null
}
