// Dokumente im Steuer-ZIP „Belege für die Steuer“ (#802, Entwurf 11.5, neu gegliedert nach
// docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 6 und 7.2). Neben den Belegen (taxReceipts.ts):
//
// - `00 Dauerunterlagen/`: was „gilt dauerhaft“ trägt und im Steuerjahr gilt (`validIn`): Verträge jedes
//   Mietverhältnisses, das im Jahr besteht (die frühere Regel des Ordners „Verträge“), Kaufvertrag, Darlehen,
//   Versicherung … ab ihrem Datum bis „gültig bis“.
// - übrige Dokumente mit Datum im Jahr nach Art (`kindFolder`): Bescheide, Rechnungen, Abrechnungen, Verträge (nicht
//   dauerhaft), Fotos und Nachweise, Weitere Dokumente.
// - Jeweils nur mit `inTaxZip`. Dokumente des Objekts, dazu die ohne Objekt (eigene Ordner ganz oben, etwa die
//   Finanzierung) in jedem Objekt desselben Vermieters unter `Ohne Objekt/` (`takesUnassignedDocuments`). `Dokumente.csv` listet sie (Nummer, Art, Datum, Titel, Bezug ohne
//   Mieternamen, Dauerunterlage, Pfad), Formelschutz wie `Übersicht.csv`. Eine Notiz hat keine Datei und steht nur in
//   der Liste.
// - Namen nach 7.2 (`exportFileName`): Datum, Art, Bezug (beim Mietverhältnis mit Nachnamen), Titel, Nummer.
//
// - Jahresauszüge der Bank an einem Darlehen (#1148) unter „Weitere Dokumente“, wenn das Objekt im Jahr beteiligt ist. Es
//   sind Belege aus `uploads/` (`source`); einer, der an einer Kostenposition hängt, ist schon unter den Belegen. Gerechnet
//   wird mit dem Darlehen hier nichts: Die Steuerübersicht liest keines.
//
// Ordnernamen und Spalten sind vor 1.0 festgelegt (#447); die Umsatzsteuer fügt „Ausgestellte Rechnungen“ hinzu.
import { DOCUMENT_KIND_LABELS, formatSerial, validIn } from '../../shared/documents.ts'
import { documentEntry } from '../../shared/archiveTree.ts'
import { documentSubject, exportFileName, exportPath, kindFolder, NO_PROPERTY_FOLDER, PERMANENT_FOLDER, type SubjectContext } from '../../shared/exportNames.ts'
import type { Property, Settings, StoredDocument } from '../../shared/types.ts'
import { csvField, textField } from './taxReceipts.ts'

export { PERMANENT_FOLDER }
export const OTHER_DOCUMENTS_FOLDER = 'Weitere Dokumente'
export const DOCUMENTS_CSV_HEADER = 'Nummer;Art;Datum;Titel;Bezug;Dauerunterlage;Dateiname'

type TenancySpan = { id: string, unitId: string, tenantName: string, start: string, end: string | null }
// `unassigned`: Bekommt dieses Objekt die Dokumente ohne Objekt (`takesUnassignedDocuments`)?
export type TaxDocumentContext = Omit<SubjectContext, 'tenancies'> & { tenancies: readonly TenancySpan[], unassigned: boolean }

// Dokumente ohne Objekt (eigene Ordner ganz oben, etwa die Finanzierung) gehören dem Vermieter aus den Einstellungen;
// sie kommen nur in das Steuer-ZIP eines Objekts desselben Vermieters (Durchsicht Steuer T1). Ein Objekt mit anderem
// Vermieter (Erbengemeinschaft, Haus der Eltern) bekommt sie nicht: Dessen Steuerberater sieht sonst fremde Darlehen.
export function takesUnassignedDocuments(property: Pick<Property, 'landlordName'> | undefined, settings: Pick<Settings, 'landlordName'>): boolean {
  // Wie `effectiveLandlord` (shared/landlord.ts): `null` am Objekt heißt „die Vorgabe aus den Einstellungen gilt“.
  return (property?.landlordName ?? settings.landlordName).trim() === settings.landlordName.trim()
}
const LOAN_SUBJECT = 'Darlehen'
export const UNASSIGNED_SUBJECT = 'Ohne Objekt (gilt für alle Objekte)'

const germanDay = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

export type TaxLoanStatement = { file: string, title: string, date: string, serial: number | null, originalName: string }
export function planTaxDocuments(docs: readonly StoredDocument[], ctx: TaxDocumentContext, propertyId: string, year: number, statements: readonly TaxLoanStatement[] = []): { files: { zipPath: string, file: string, source: 'document' | 'upload' }[], csv: string | null } {
  const span = new Map(ctx.tenancies.map((t) => [t.id, t]))
  const folderOf = (d: StoredDocument): string | null => {
    if (!d.inTaxZip || (d.propertyId === null ? !ctx.unassigned : d.propertyId !== propertyId)) return null
    const tenancy = d.tenancyId === null ? undefined : span.get(d.tenancyId)
    if (!validIn(d, year, tenancy)) return null
    const folder = kindFolder(d.kind, d.permanent)
    return d.propertyId === null ? `${folder}/${NO_PROPERTY_FOLDER}` : folder
  }
  const chosen = docs.flatMap((d) => {
    const folder = folderOf(d)
    return folder === null ? [] : [{ d, folder }]
  })
  // Dauerunterlagen zuerst, dann nach Ordner, je Ordner nach Datum und Titel (Zeichen für Zeichen, nicht nach der Locale).
  const rank = (f: string): string => (f.startsWith(PERMANENT_FOLDER) ? `0${f}` : `1${f}`)
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
  chosen.sort((a, b) => cmp(rank(a.folder), rank(b.folder)) || cmp(a.d.date, b.d.date) || cmp(a.d.title, b.d.title) || cmp(a.d.id, b.d.id))
  if (chosen.length === 0 && statements.length === 0) return { files: [], csv: null }

  const taken = new Set<string>()
  const files: { zipPath: string, file: string, source: 'document' | 'upload' }[] = []
  const lines = [DOCUMENTS_CSV_HEADER]
  for (const { d, folder } of chosen) {
    let zipPath = ''
    if (d.file) {
      const name = exportFileName(documentEntry(d, ''), { subject: documentSubject(d, ctx) })
      const segments = folder.split('/')
      zipPath = exportPath(segments, name)
      for (let n = 2; taken.has(zipPath); n++) zipPath = exportPath(segments, name, n)
      taken.add(zipPath)
      files.push({ zipPath, file: d.file, source: 'document' })
    }
    lines.push([d.serial !== null ? formatSerial(d.serial) : '', csvField(DOCUMENT_KIND_LABELS[d.kind]), germanDay(d.date), textField(d.title), textField(d.propertyId === null ? UNASSIGNED_SUBJECT : d.subjectLabel), d.permanent ? 'ja' : 'nein', textField(zipPath)].join(';'))
  }
  for (const s of statements) {
    const name = exportFileName({ source: 'upload', id: s.file, serial: s.serial, date: s.date, kind: 'sonstiges', title: s.title, amountCents: null, costItemId: null, generated: false, locked: false, retainUntil: null, permanent: false, file: s.file, originalName: s.originalName, category: null, allocable: null }, { subject: LOAN_SUBJECT })
    let zipPath = exportPath([OTHER_DOCUMENTS_FOLDER], name)
    for (let n = 2; taken.has(zipPath); n++) zipPath = exportPath([OTHER_DOCUMENTS_FOLDER], name, n)
    taken.add(zipPath)
    files.push({ zipPath, file: s.file, source: 'upload' })
    lines.push([s.serial !== null ? formatSerial(s.serial) : '', csvField(DOCUMENT_KIND_LABELS.sonstiges), germanDay(s.date), textField(s.title), textField(LOAN_SUBJECT), 'nein', textField(zipPath)].join(';'))
  }
  return { files, csv: `﻿${lines.join('\r\n')}\r\n` }
}
