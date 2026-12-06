// Der Eingang nimmt jede Datei (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md,
// Abschnitte 8 und 14.3). Ohne React und ohne Server: Vorschlag je Datei aus Name, Dateityp und Ordnerpfad.
//
// - `invoice`: Rechnung (am Namen erkannt, oder eine E-Rechnung als XML), geht wie bisher zur Auswertung.
// - `unclear`: PDF ohne Hinweis, oder ein Bild ohne Hinweis (Art „Foto“ als Vorschlag); geht wie bisher zur
//   Auswertung (mit KI unter der bestehenden Bestätigung, sonst nur gespeichert). Ein Bild bleibt unklar, weil der
//   Eingang ein Zählerfoto am Namen nicht erkennt (Handys nennen jedes Bild „IMG_…“); bisher wertete er jedes Bild aus.
//   Wer ein Foto als Dokument will, wählt „Ist keine Rechnung“ an der Karte.
// - `document`: Vertrag, Protokoll, Schreiben … am Namen oder Pfad erkannt. Geht nie an eine KI (Entwurf 14.3); der
//   Nutzer bestätigt Art, Platz und Datum mit „Passt“.
//
// Der Platz: ein Mietverhältnis, dessen Mietername (ein Wort ab vier Buchstaben, als ganzes Wort) im Namen oder Pfad
// steht, bei mehreren das mit dem jüngsten Beginn; sonst eine Wohnung, deren Name im Namen oder Pfad steht; sonst keiner
// (die Seite nimmt dann „Haus allgemein“ des gewählten Objekts). Die übrigen Ordner des Pfads unter dem gewählten Ordner
// sind der Vorschlag für „Ordner übernehmen“; ohne diese Wahl entsteht kein eigener Ordner.
import { looksLikeInvoice } from '../../shared/documents.ts'
import type { FolderAnchor } from '../../shared/archiveTree.ts'
import type { DocumentKind, Tenancy, Unit } from '../../shared/types.ts'
import { dateFromFileName } from './documentBatch'
import { isImageFile } from './documentForm'

export type IntakeTenancy = Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end'>
export type IntakeFile = { name: string; type: string; relativePath?: string }
export type IntakeContext = { units: readonly Unit[]; tenancies: readonly IntakeTenancy[]; today: string }
export type IntakeGuess = {
  as: 'invoice' | 'document' | 'unclear'
  kind: DocumentKind | null
  place: FolderAnchor | null
  date: string | null
  // Unterordner unter dem gewählten Ordner, ohne die, die den Platz ergeben haben (für „Ordner übernehmen“)
  folders: string[]
}

// Erkennung der Art am Wort, in dieser Reihenfolge (die genauere zuerst: „Messprotokoll“ ist ein Prüfnachweis).
const KIND_WORDS: readonly [DocumentKind, RegExp][] = [
  ['kaufvertrag', /kaufvertrag/],
  ['stellplatzvertrag', /stellplatz|garagenvertrag/],
  ['mietvertrag', /mietvertrag/],
  ['nachtrag', /nachtrag|mieterh(?:ö|oe)hung/],
  ['kuendigung', /k(?:ü|ue)ndigung/],
  ['pruefnachweis', /pr(?:ü|ue)f|wartung|messprotokoll|messbescheinigung|abgas/],
  ['uebergabeprotokoll', /(?:ü|ue)bergabe|protokoll/],
  ['kautionsnachweis', /kaution/],
  ['zustellnachweis', /zustell|einschreiben|r(?:ü|ue)ckschein/],
  ['angebot', /angebot|kostenvoranschlag/],
  ['versicherung', /versicherung|police/],
  ['grundbuch', /grundbuch/],
  ['teilungserklaerung', /teilungserkl/],
  ['darlehen', /darlehen|kredit/],
  ['energieausweis', /energieausweis/],
  ['bescheid', /bescheid/],
  ['schreiben', /schreiben|brief/],
]

const norm = (text: string): string => ` ${text.normalize('NFC').toLowerCase().replace(/[\s_\-.,;/()[\]]+/g, ' ').trim()} `
const kindIn = (text: string): DocumentKind | null => KIND_WORDS.find(([, re]) => re.test(text))?.[0] ?? null
const isXml = (f: IntakeFile): boolean => /\.xml$/i.test(f.name) || /\bxml\b/.test(f.type)
const isPdf = (f: IntakeFile): boolean => /\.pdf$/i.test(f.name) || f.type === 'application/pdf'

const tenantWords = (name: string): string[] =>
  name.normalize('NFC').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 4)

const NO_ANCHOR: FolderAnchor = { propertyId: null, unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null }

export function classifyIntake(file: IntakeFile, ctx: IntakeContext): IntakeGuess {
  const name = file.name.normalize('NFC')
  const segments = (file.relativePath ?? '').normalize('NFC').split('/').filter(Boolean).slice(0, -1)
  const nameText = norm(name.replace(/\.[^.]{1,10}$/, ''))
  const pathText = norm(segments.join(' / '))
  const all = `${nameText}${pathText}`

  // Platz: erst der Mieter, dann die Wohnung
  const unitOf = (id: string) => ctx.units.find((u) => u.id === id)
  const tenancyHits = ctx.tenancies
    .map((t) => ({ t, word: tenantWords(t.tenantName).find((w) => all.includes(` ${w} `)) }))
    .filter((x): x is { t: IntakeTenancy; word: string } => x.word !== undefined && unitOf(x.t.unitId) !== undefined)
    .sort((a, b) => (a.t.start < b.t.start ? 1 : a.t.start > b.t.start ? -1 : 0))
  let place: FolderAnchor | null = null
  let used: (segment: string) => boolean = () => false
  const hit = tenancyHits[0]
  if (hit) {
    const unit = unitOf(hit.t.unitId)
    place = { ...NO_ANCHOR, propertyId: unit?.propertyId ?? null, unitId: hit.t.unitId, tenancyId: hit.t.id }
    used = (segment) => norm(segment).includes(` ${hit.word} `)
  } else {
    const unit = ctx.units.find((u) => { const n = norm(u.name); return n.trim().length >= 3 && all.includes(n) })
    if (unit) {
      place = { ...NO_ANCHOR, propertyId: unit.propertyId, unitId: unit.id }
      used = (segment) => norm(segment).includes(norm(unit.name))
    }
  }
  const folders = segments.slice(1).filter((s) => !used(s))
  const date = dateFromFileName(name, ctx.today)
  const guess = (as: IntakeGuess['as'], kind: DocumentKind | null): IntakeGuess => ({ as, kind, place, date, folders })

  if (looksLikeInvoice(name) || isXml(file)) return guess('invoice', null)
  const ownKind = kindIn(nameText)
  if (ownKind) return guess('document', ownKind)
  if (isImageFile(name, file.type)) return guess('unclear', 'foto')
  const pathKind = kindIn(pathText)
  if (pathKind) return guess('document', pathKind)
  if (isPdf(file)) return guess('unclear', null)
  return guess('document', null)
}

// Eine Zeile „Dokument“ im Eingang, wie sie bestätigt wird
export type IntakeRow = { kind: DocumentKind | null; date: string; title: string; place: FolderAnchor | null; folderId: string | null }

export function intakeRowProblem(row: { kind: DocumentKind | null; date: string }): string | null {
  if (row.kind === null) return 'Bitte wählen Sie die Art des Dokuments.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return 'Bitte geben Sie ein Datum ein.'
  return null
}

// Rumpf für `POST /api/uploads/:file/as-document`: ein eigener Ordner bestimmt den Platz allein, sonst der genaueste
// Bezug (Mietverhältnis vor Wohnung), ohne Platz das gewählte Objekt („Haus allgemein“).
export function asDocumentBody(row: IntakeRow, propertyId: string | null): Record<string, string> {
  const base: Record<string, string> = { kind: row.kind ?? '', date: row.date, title: row.title }
  if (row.folderId) return { ...base, folderId: row.folderId }
  const property = row.place?.propertyId ?? propertyId
  const out: Record<string, string> = property ? { ...base, propertyId: property } : base
  if (row.place?.tenancyId) return { ...out, tenancyId: row.place.tenancyId }
  if (row.place?.unitId) return { ...out, unitId: row.place.unitId }
  return out
}

// „Ordner übernehmen“: je Ebene ein Schlüssel aus dem Pfad bis dorthin, damit zwei Dateien desselben Pfads denselben
// Ordner nehmen.
export function folderChainOf(names: readonly string[]): { key: string; name: string; parentKey: string | null }[] {
  return names.map((name, i) => ({ key: names.slice(0, i + 1).join('/'), name, parentKey: i === 0 ? null : names.slice(0, i).join('/') }))
}

// Der Platz als Wert eines Auswahlfelds: '' heißt „Haus allgemein“ des gewählten Objekts, `u:` eine Wohnung, `t:` ein
// Mietverhältnis. Die Optionen enthalten immer den Wert der Zeile (`placeOptions`), sonst zeigte der Browser einen
// anderen Eintrag, als gespeichert würde.
export const placeKeyOf = (anchor: FolderAnchor | null): string =>
  anchor?.tenancyId ? `t:${anchor.tenancyId}` : anchor?.unitId ? `u:${anchor.unitId}` : ''

export function anchorOfKey(key: string, ctx: Pick<IntakeContext, 'units' | 'tenancies'>, propertyId: string | null): FolderAnchor | null {
  if (key.startsWith('t:')) {
    const t = ctx.tenancies.find((x) => x.id === key.slice(2))
    const unit = t ? ctx.units.find((u) => u.id === t.unitId) : undefined
    return t && unit ? { ...NO_ANCHOR, propertyId: unit.propertyId, unitId: unit.id, tenancyId: t.id } : null
  }
  if (key.startsWith('u:')) {
    const unit = ctx.units.find((u) => u.id === key.slice(2))
    return unit ? { ...NO_ANCHOR, propertyId: unit.propertyId, unitId: unit.id } : null
  }
  return propertyId ? { ...NO_ANCHOR, propertyId } : null
}

export function placeOptions(ctx: Pick<IntakeContext, 'units' | 'tenancies'>): { value: string; label: string }[] {
  const unitName = (id: string) => ctx.units.find((u) => u.id === id)?.name ?? 'Wohnung'
  const year = (d: string) => d.slice(0, 4)
  return [
    { value: '', label: 'Haus allgemein' },
    ...ctx.units.map((u) => ({ value: `u:${u.id}`, label: u.name })),
    ...ctx.tenancies.filter((t) => ctx.units.some((u) => u.id === t.unitId))
      .map((t) => ({ value: `t:${t.id}`, label: `${unitName(t.unitId)}: ${t.tenantName} (ab ${year(t.start)}${t.end ? `, bis ${year(t.end)}` : ''})` })),
  ]
}
