// ZIP der Unterlagen (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 5.3, 5.4, 7.2):
// je Knoten des Baums (`node`, die Ordner darunter als echte Ordner, eigene eingeschlossen) oder je Sicht (`view`, nach
// Art gegliedert wie das Steuer-ZIP). Rein: plant Pfade, Notizen und `00 Inhaltsverzeichnis.csv`; die Route liest die
// Dateien. Das Inhaltsverzeichnis als PDF fehlt noch (pdf-lib ist nur im Client installiert).
import { buildArchiveTree, findNode, type ArchiveEntry, type ArchiveInput, type ArchiveNode } from '../../shared/archiveTree.ts'
import { isDocumentKind, validIn } from '../../shared/documents.ts'
import { INVENTORY_HEADER, documentSubject, exportFileName, exportPath, inventoryRows, kindFolder } from '../../shared/exportNames.ts'
import type { DocumentKind, StoredDocument } from '../../shared/types.ts'
import { csvField, textField } from './taxReceipts.ts'

export type ArchiveView = { kind: 'year', year: number } | { kind: 'kind', documentKind: DocumentKind } | { kind: 'category', category: string }

export function viewOf(raw: unknown): ArchiveView | null {
  if (typeof raw !== 'string') return null
  const m = /^(year|kind|category):(.+)$/.exec(raw)
  if (!m) return null
  const value = m[2] as string
  if (m[1] === 'year') return /^\d{4}$/.test(value) ? { kind: 'year', year: Number(value) } : null
  if (m[1] === 'kind') return isDocumentKind(value) ? { kind: 'kind', documentKind: value } : null
  return { kind: 'category', category: value }
}

export type ArchiveZipPlan = {
  files: { zipPath: string, source: 'document' | 'upload', file: string }[]
  notes: { zipPath: string, text: string }[]
  csv: string
}

// Die Kette der Bezeichnungen bis zu einem Knoten (für „Platz im Baum“).
function pathTo(nodes: ArchiveNode[], id: string, trail: string[] = []): string[] | null {
  for (const n of nodes) {
    const here = [...trail, n.label]
    if (n.id === id) return here
    const hit = pathTo(n.children, id, here)
    if (hit) return hit
  }
  return null
}

type Item = { entry: ArchiveEntry, dirs: string[], place: string[] }

// Ein Verweis (#892, Schaden im Ordner des Mieters) zählt nur, wenn sein Original nicht im selben Zweig steht; sonst
// stünden dieselben Unterlagen zweimal bzw. an der Stelle des Mieters statt am Schaden.
function originalsBelow(n: ArchiveNode, out = new Set<string>()): Set<string> {
  if (n.refOf === null) out.add(n.id)
  n.children.forEach((c) => originalsBelow(c, out))
  return out
}

function collect(n: ArchiveNode, dirs: string[], place: string[], out: Item[], originals: ReadonlySet<string> = originalsBelow(n)): void {
  for (const entry of n.entries) out.push({ entry, dirs, place })
  for (const c of n.children) {
    if (c.refOf !== null && originals.has(c.refOf)) continue
    collect(c, [...dirs, c.label], [...place, c.label], out, originals)
  }
}

export function planArchiveZip(input: ArchiveInput, today: string, target: { node: string } | { view: ArchiveView }): ArchiveZipPlan | null {
  const tree = buildArchiveTree(input, { today })
  const items: Item[] = []
  if ('node' in target) {
    const root = findNode(tree, target.node)
    if (!root) return null
    const place = pathTo(tree, root.id) ?? [root.label]
    collect(root, [], place, items)
  } else {
    const all: Item[] = []
    const originals = new Set(tree.flatMap((n) => [...originalsBelow(n)]))
    for (const n of tree) collect(n, [n.label], [n.label], all, originals)
    const docs = new Map(input.documents.map((d) => [d.id, d]))
    const tenancies = new Map(input.tenancies.map((t) => [t.id, t]))
    const view = target.view
    for (const it of all) {
      const doc = it.entry.source === 'document' ? docs.get(it.entry.id) : undefined
      let folder: string | null = null
      if (view.kind === 'year') {
        const valid = doc ? validIn(doc, view.year, doc.tenancyId === null ? undefined : tenancies.get(doc.tenancyId)) : it.entry.date.startsWith(`${view.year}-`)
        if (valid) folder = kindFolder(it.entry.kind, doc?.permanent === true)
      } else if (view.kind === 'kind') {
        if (it.entry.kind === view.documentKind) folder = kindFolder(it.entry.kind, false)
      } else if (it.entry.source === 'upload' && it.entry.category === view.category) {
        folder = kindFolder('rechnung', false)
      }
      if (folder !== null) items.push({ entry: it.entry, dirs: [folder], place: it.place })
    }
  }
  return planFiles(items, input)
}

function planFiles(items: Item[], input: ArchiveInput): ArchiveZipPlan {
  const docs = new Map(input.documents.map((d) => [d.id, d]))
  const etw = new Set(input.properties.filter((p) => p.kind === 'etw').map((p) => p.id))
  const units = new Map(input.units.map((u) => [u.id, u]))
  const items2 = new Map(input.costItems.map((c) => [c.id, c]))
  const atLoan = new Set((input.loans ?? []).flatMap((l) => l.files.map((f) => f.file)))
  const subjectOf = (entry: ArchiveEntry): string => {
    const doc: StoredDocument | undefined = entry.source === 'document' ? docs.get(entry.id) : undefined
    if (doc) return documentSubject(doc, { tenancies: input.tenancies, units: input.units, community: doc.propertyId !== null && etw.has(doc.propertyId) })
    const item = entry.costItemId === null ? undefined : items2.get(entry.costItemId)
    if (!item && entry.source === 'upload' && atLoan.has(entry.id)) return 'Darlehen'
    const unit = item?.directUnitId ? units.get(item.directUnitId) : undefined
    return unit?.name ?? (item && etw.has(item.propertyId) ? 'Gemeinschaft' : 'Haus')
  }
  // Je Eintrag nur einmal (eine Sicht über mehrere Zweige).
  const seen = new Set<string>()
  const files: ArchiveZipPlan['files'] = []
  const notes: ArchiveZipPlan['notes'] = []
  const listed: { entry: ArchiveEntry, subject: string, place: string }[] = []
  const taken = new Set<string>()
  for (const { entry, dirs, place } of items) {
    const key = `${entry.source}:${entry.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const subject = subjectOf(entry)
    const name = exportFileName(entry, { subject })
    let zipPath = exportPath(dirs, name)
    for (let n = 2; taken.has(zipPath); n++) zipPath = exportPath(dirs, name, n)
    taken.add(zipPath)
    const doc = entry.source === 'document' ? docs.get(entry.id) : undefined
    if (entry.file !== null) files.push({ zipPath, source: entry.source, file: entry.file })
    else if (doc?.text) notes.push({ zipPath, text: doc.text })
    listed.push({ entry, subject, place: place.join(' › ') })
  }
  const rows = inventoryRows(listed)
  const csv = inventoryCsv(rows)
  return { files, notes, csv }
}

// Die Spalte „Betrag“ ist eine Zahl und geht ohne Schutz gegen Formeln hinaus, wie die Beträge der Übersicht.csv
// (`euro` in taxReceipts.ts); sonst bekäme eine Gutschrift „-12,00“ einen Apostroph (Durchsicht Steuer T4).
const AMOUNT_COLUMN = INVENTORY_HEADER.indexOf('Betrag')
export function inventoryCsv(rows: readonly (readonly string[])[]): string {
  return `\ufeff${rows.map((r) => r.map((cell, i) => (i === AMOUNT_COLUMN ? csvField(cell) : textField(cell))).join(';')).join('\r\n')}\r\n`
}
