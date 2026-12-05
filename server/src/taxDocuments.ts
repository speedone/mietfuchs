// Dokumente im Steuer-ZIP „Belege für die Steuer“ (#802, Entwurf 11.5). Neben den Belegen (taxReceipts.ts):
//
// - Ordner „Verträge“: Mietvertrag, Nachtrag, Kündigung, Stellplatzvertrag jedes Mietverhältnisses, das im Steuerjahr
//   besteht, unabhängig vom Datum des Dokuments. Ein Vertrag ohne Mietverhältnis (es wurde gelöscht) zählt nach seinem
//   Datum.
// - Ordner „Weitere Dokumente“: übrige Dokumente mit Datum im Steuerjahr.
// - Jeweils nur mit `inTaxZip`, nur des Objekts; `Dokumente.csv` listet sie (Art, Datum, Titel, Bezug ohne Mieternamen,
//   Dateiname), Formelschutz wie `Übersicht.csv`. Eine Notiz hat keine Datei und steht nur in der Liste.
//
// Ordnernamen und Spalten sind vor 1.0 festgelegt (#447); die Umsatzsteuer fügt „Ausgestellte Rechnungen“ hinzu.
import path from 'node:path'
import { CONTRACT_KINDS, DOCUMENT_KIND_LABELS } from '../../shared/documents.ts'
import type { StoredDocument } from '../../shared/types.ts'
import { csvField, textField } from './taxReceipts.ts'

export const CONTRACTS_FOLDER = 'Verträge'
export const OTHER_DOCUMENTS_FOLDER = 'Weitere Dokumente'

type TenancySpan = { id: string, start: string, end: string | null }

const safeName = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim()
const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

export function planTaxDocuments(docs: readonly StoredDocument[], tenancies: readonly TenancySpan[], propertyId: string, year: number): { files: { zipPath: string, file: string }[], csv: string | null } {
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const span = new Map(tenancies.map((t) => [t.id, t]))
  const inYear = (d: StoredDocument) => d.date >= from && d.date <= to
  const folderOf = (d: StoredDocument): string | null => {
    if (!d.inTaxZip || d.propertyId !== propertyId) return null
    if (CONTRACT_KINDS.includes(d.kind)) {
      // Ohne lesbaren Beginn (Durchsicht K5) liefe das Mietverhältnis sonst in jedem Jahr; dann zählt das Datum.
      const known = d.tenancyId === null ? undefined : span.get(d.tenancyId)
      const t = known && /^\d{4}-\d{2}-\d{2}$/.test(known.start) ? known : undefined
      const runs = t ? t.start <= to && (t.end === null || t.end >= from) : inYear(d)
      return runs ? CONTRACTS_FOLDER : null
    }
    return inYear(d) ? OTHER_DOCUMENTS_FOLDER : null
  }
  const chosen = docs.flatMap((d) => {
    const folder = folderOf(d)
    return folder === null ? [] : [{ d, folder }]
  })
  // Verträge zuerst, je Ordner nach Datum und Titel (Zeichen für Zeichen, nicht nach der Locale).
  chosen.sort((a, b) => (a.folder === b.folder ? 0 : a.folder === CONTRACTS_FOLDER ? -1 : 1) || (a.d.date < b.d.date ? -1 : a.d.date > b.d.date ? 1 : 0) || (a.d.title < b.d.title ? -1 : a.d.title > b.d.title ? 1 : 0) || (a.d.id < b.d.id ? -1 : 1))
  if (chosen.length === 0) return { files: [], csv: null }

  const taken = new Set<string>()
  const files: { zipPath: string, file: string }[] = []
  const lines = ['Art;Datum;Titel;Bezug;Dateiname']
  for (const { d, folder } of chosen) {
    let zipPath = ''
    if (d.file) {
      const ext = path.extname(d.originalName ?? d.file).toLowerCase().slice(0, 10)
      const stem = safeName(`${d.date} ${d.title}`).slice(0, 150)
      zipPath = `${folder}/${stem}${ext}`
      for (let n = 2; taken.has(zipPath); n++) zipPath = `${folder}/${stem} (${n})${ext}`
      taken.add(zipPath)
      files.push({ zipPath, file: d.file })
    }
    lines.push([csvField(DOCUMENT_KIND_LABELS[d.kind]), germanDay(d.date), textField(d.title), textField(d.subjectLabel), textField(zipPath)].join(';'))
  }
  return { files, csv: `﻿${lines.join('\r\n')}\r\n` }
}
