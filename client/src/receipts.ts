// Die Seite Belege, Ordner und „Ohne Position“ (#170, #490), ohne DOM prüfbar (receipts.test.ts). „Posteingang“ heißt
// hier wie im Server, was die Oberfläche „Ohne Position“ nennt. Die Seiten BelegeOrdner.tsx und BelegeEingang.tsx rendern nur.
//
// Vorbild ist der Ordner aus Papier: ein Ordner je Objekt und Jahr, darin ein Register je
// Kostenart. Was Papier nicht kann, steht ebenfalls hier: suchen, Doppelte erkennen und zeigen,
// welche Position noch ohne Beleg ist.
//
// **Objekt und Jahr eines verknüpften Belegs ergeben sich aus seinen Positionen.** Ein Beleg, der
// an einer Position hängt, hat kein eigenes Objekt und kein eigenes Jahr; sonst gäbe es zwei
// Wahrheiten, die auseinanderlaufen, sobald jemand die Position verschiebt. Nur ein Beleg im
// Posteingang (an keiner Position) trägt sie selbst.
//
// Der Ordner gliedert nach Kalenderjahren, denn Belege tragen Kalenderjahre (#208, Entwurf 5.2:
// `uploads.year` bleibt); das Jahr einer Position ist das Jahr, in dem ihr Zeitraum beginnt. Für das Objekt der
// Seitenleiste gilt bei einem anderen Rhythmus der gewählte Zeitraum (`FolderFilter.period`, #346 Schritt 12).
import type { CostItem, PeriodKey, PeriodRules, UploadEntry, UploadInfo, UploadLinks, UploadLoanLink } from './types'
import { CATEGORIES, matchCategory } from './types'
import { fmtEuro, parseEuro } from './api'
import { amountProblem } from './costForm'
import { invoiceOf, sameCostCandidates } from '../../shared/duplicates.ts'
import { andList, countOf } from '../../shared/wording.ts'
import { CALENDAR_RULES, isCalendarRules, periodLabel, periodOfKey, periodsBetween, startYearOf } from '../../shared/period.ts'
import { loanFileTitle } from '../../shared/archiveTree.ts'
import { attachPeriods, inboxPeriodKey } from './inboxPeriod'
import { baseDescription, isInvoicePart } from '../../shared/splitPart.ts'
import { foldSearch, matchesWords, searchWords } from '../../shared/search.ts'

// Ein Beleg, wie GET /api/uploads ihn liefert. Die Angaben der Belegbuchung (#170) fehlen bei
// einem älteren Server und in Tests, die sie nicht brauchen.
export type ReceiptUpload = UploadInfo & Partial<UploadLinks> & Pick<UploadEntry, 'archive'>

// `period`: der in der Seitenleiste gewählte Zeitraum eines Objekts. Nach einem Wechsel des Rhythmus beginnen Rumpf und
// neuer Zeitraum im selben Jahr; für dieses Objekt gilt dann der Zeitraum, für die übrigen weiter das Jahr (#346 Schritt 12).
// Mit `rules` gilt der Zeitraum auch für den Posteingang (#1029, `inboxPeriodKey`): Belege dieses Objekts (oder ohne Objekt)
// stehen im Zeitraum, nicht im Kalenderjahr am Beleg. Nur bei abweichendem Rhythmus gesetzt (`inboxFilter`).
export type FolderFilter = { propertyId: string | 'all'; year: number | 'all'; period?: { propertyId: string; key: PeriodKey; rules?: PeriodRules } | null }

// Der Filter des Posteingangs für Objekt und Zeitraum der Seitenleiste (Eingang, Zahl am Reiter, Übersicht aller Objekte).
// `many`: mehr als ein Objekt; mit einem gilt „alle“. Beim Kalenderobjekt ohne `period`, wie vor #1029.
export function inboxFilter(a: { many: boolean; propertyId: string | null | undefined; year: number; key: PeriodKey; rules: PeriodRules }): FolderFilter {
  return {
    propertyId: a.many && a.propertyId ? a.propertyId : 'all',
    year: a.year,
    period: a.propertyId && !isCalendarRules(a.rules) ? { propertyId: a.propertyId, key: a.key, rules: a.rules } : null,
  }
}

export type ReceiptCard = {
  upload: ReceiptUpload
  // Alle Positionen, an denen der Beleg hängt, über Objekte und Jahre hinweg
  items: CostItem[]
  vendor: string | null
  amountCents: number
  propertyIds: string[]
  years: number[]
}

// Ein Register: eine Kostenart eines Jahres.
export type CategoryGroup = {
  key: string
  year: number
  category: string
  // Summe aller Positionen der Kostenart im Register, auch bei einer Suche
  sumCents: number
  items: CostItem[]
  cards: ReceiptCard[]
  // Positionen ohne Beleg
  missing: CostItem[]
}

export type Folder = {
  groups: CategoryGroup[]
  // Belege, die an keiner Position hängen
  unlinked: ReceiptCard[]
}

// Der Anzeigename eines Belegs: der Originalname, wie er beim Hochladen hieß.
// Zählerfotos aus dem Eingang liegen in derselben Ablage, belegen aber keine Kosten.
export const isReceipt = (c: ReceiptCard): boolean => c.upload.kind !== 'meterPhoto'

// Wartet auf eine Zuordnung: an keiner Position und an keinem Darlehen (#1148).
export const isUnassigned = (c: ReceiptCard): boolean => c.items.length === 0 && isReceipt(c) && c.upload.atLoan !== true

export const receiptName = (u: Pick<UploadInfo, 'originalName' | 'file'>): string => u.originalName || u.file

export function receiptCards(uploads: ReceiptUpload[], items: CostItem[]): ReceiptCard[] {
  const byFile = new Map<string, CostItem[]>()
  for (const c of items) {
    if (!c.invoiceFile) continue
    const list = byFile.get(c.invoiceFile) ?? []
    list.push(c)
    byFile.set(c.invoiceFile, list)
  }
  // #651: je gebuchter Zeile nachgeschlagen statt alle Positionen durchsucht; wie `find` gilt die erste Position einer Kennung
  const byId = new Map<string, CostItem>()
  for (const c of items) if (!byId.has(c.id)) byId.set(c.id, c)
  return uploads.map((upload) => {
    const linked = [...(byFile.get(upload.file) ?? [])]
    // Über gebuchte Zeilen der Auswertung (#170): Der zweite Beleg einer Position, etwa die
    // Restrechnung neben dem Abschlag, hängt an ihr, ohne ihr `invoiceFile` zu sein.
    for (const id of upload.bookedItemIds ?? []) {
      const c = byId.get(id)
      if (c && !linked.includes(c)) linked.push(c)
    }
    // Die übrigen Teile einer Quelle, an deren Teil eine Zeile dieses Belegs hängt (#1027, Durchsicht S1), zählen nicht:
    // Die Zeile trägt die ganze Rechnung.
    const bookedSources = new Set(linked.flatMap((c) => (c.sourceId && upload.bookedCents?.[c.id] !== undefined ? [c.sourceId] : [])))
    return {
      upload,
      items: linked,
      vendor: linked.find((c) => c.vendor)?.vendor ?? null,
      // Bei gebuchten Zeilen die Summe dieses Belegs, sonst der Betrag der Position (#170)
      amountCents: linked.reduce((a, c) => a + (upload.bookedCents?.[c.id] ?? (c.sourceId && bookedSources.has(c.sourceId) ? 0 : c.amountCents)), 0),
      propertyIds: [...new Set(linked.map((c) => c.propertyId))],
      years: [...new Set(linked.map((c) => startYearOf(c.period)))].sort((a, b) => b - a),
    }
  })
}

const inScope = (c: CostItem, f: FolderFilter): boolean =>
  (f.propertyId === 'all' || c.propertyId === f.propertyId) && (f.year === 'all'
    || (f.period && c.propertyId === f.period.propertyId ? c.period === f.period.key : startYearOf(c.period) === f.year))

// Die Reihenfolge der Register: wie die Kostenarten in der Oberfläche stehen, Unbekanntes danach.
const categoryRank = (category: string): number => {
  const i = CATEGORIES.indexOf(category)
  return i < 0 ? CATEGORIES.length : i
}

// Ein Betrag in der Suche: „128,40“, „128.40“, „128,40 €“, „1.240,00“ oder „260“. Eine
// vierstellige Zahl ohne Komma ist eher ein Jahr; sie wird trotzdem auch als Betrag versucht.
const amountOf = (query: string): number | null => (/\d/.test(query) && /^[\d.,\s€-]+$/.test(query) ? parseEuro(query.trim()) : null)

// Der Text in der Schreibweise der Tabellen (#1051 Schritt 3, `foldSearch`): jedes Wort der Suche muss vorkommen.
const textOf = (card: ReceiptCard): string =>
  foldSearch([card.upload.originalName, card.upload.file, card.vendor ?? '', ...card.items.flatMap((c) => [c.vendor ?? '', c.description, c.category])].join(' '))
const hasWords = (text: string, query: string): boolean => matchesWords(text, searchWords(query))

export function matchesQuery(card: ReceiptCard, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (/^\d{4}$/.test(q) && card.years.includes(Number(q))) return true
  const cents = amountOf(q)
  if (cents !== null && (card.amountCents === cents || card.items.some((c) => c.amountCents === cents))) return true
  return hasWords(textOf(card), q)
}

// Dieselbe Suche für eine Position ohne Beleg.
export function itemMatchesQuery(c: CostItem, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (/^\d{4}$/.test(q) && startYearOf(c.period) === Number(q)) return true
  const cents = amountOf(q)
  if (cents !== null && c.amountCents === cents) return true
  return hasWords(foldSearch([c.vendor ?? '', c.description, c.category].join(' ')), q)
}

export function buildFolder(uploads: ReceiptUpload[], items: CostItem[], filter: FolderFilter, query: string): Folder {
  const cards = receiptCards(uploads, items)
  const cardByFile = new Map(cards.map((c) => [c.upload.file, c]))
  const cardsByItem = new Map<string, ReceiptCard[]>()
  for (const card of cards) for (const id of card.upload.bookedItemIds ?? []) cardsByItem.set(id, [...(cardsByItem.get(id) ?? []), card])
  const parts = partsBySource(items)
  const groups = new Map<string, CategoryGroup>()
  for (const c of items) {
    if (!inScope(c, filter)) continue
    const year = startYearOf(c.period)
    const key = `${year}|${c.category}`
    let g = groups.get(key)
    if (!g) {
      g = { key, year, category: c.category, sumCents: 0, items: [], cards: [], missing: [] }
      groups.set(key, g)
    }
    g.sumCents += c.amountCents
    g.items.push(c)
    const cardsOf = (x: CostItem): ReceiptCard[] => {
      const own = x.invoiceFile ? cardByFile.get(x.invoiceFile) : undefined
      return [...(own ? [own] : []), ...(cardsByItem.get(x.id) ?? []).filter((y) => y !== own)]
    }
    // Ohne eigenen Beleg trägt ein Teil den Beleg seiner Rechnung (#455), wie in der Belegabdeckung.
    let all = cardsOf(c)
    if (all.length === 0 && c.sourceId) all = [...new Set((parts.get(c.sourceId) ?? []).filter((x) => x.id !== c.id).flatMap(cardsOf))]
    if (all.length === 0) {
      // Ohne Beleg, oder der verknüpfte Beleg liegt nicht mehr im Ordner: beides fehlt.
      if (itemMatchesQuery(c, query)) g.missing.push(c)
    } else {
      for (const card of all) if (!g.cards.includes(card) && matchesQuery(card, query)) g.cards.push(card)
    }
  }
  const sorted = [...groups.values()]
    .filter((g) => !query.trim() || g.cards.length > 0 || g.missing.length > 0)
    .sort((a, b) => b.year - a.year || categoryRank(a.category) - categoryRank(b.category) || a.category.localeCompare(b.category, 'de'))
  const unlinked = cards.filter((c) => isUnassigned(c) && matchesQuery(c, query))
  return { groups: sorted, unlinked }
}

// ---------- Gliederung (Leistungsprüfung, Befund 4) ----------

// Mit „Belege aller Jahre zeigen“ stehen die Register je Jahr in einem eigenen Abschnitt, aufgeklappt nur
// das gewählte Jahr. Über zehn Jahre standen sonst alle Register offen untereinander. Erwartet die Register
// aus `buildFolder` (nach Jahr absteigend sortiert). Beide Zahlen zählen, was gezeigt wird, bei einer Suche also
// nur die Treffer (Durchsicht von PR #449, K4): `receipts` jeden Beleg einmal, auch wenn er an Positionen mehrerer
// Kostenarten hängt, `withoutReceipt` die Positionen ohne Beleg wie die Liste darunter (`missing`), also auch
// gedeckt über eine Belegbuchung (K2).
export type YearSection = { year: number; groups: CategoryGroup[]; receipts: number; withoutReceipt: number }

export function yearSections(groups: readonly CategoryGroup[]): YearSection[] {
  const sections: YearSection[] = []
  const files = new Map<number, Set<string>>()
  for (const g of groups) {
    let s = sections.at(-1)
    if (!s || s.year !== g.year) {
      s = { year: g.year, groups: [], receipts: 0, withoutReceipt: 0 }
      sections.push(s)
      files.set(g.year, new Set())
    }
    s.groups.push(g)
    const seen = files.get(g.year)
    for (const c of g.cards) seen?.add(c.upload.file)
    s.receipts = seen?.size ?? 0
    s.withoutReceipt += g.missing.length
  }
  return sections
}

// Der Posteingang zeigt die neuesten Belege zuerst und davon `INBOX_STEP`; „Ältere anzeigen“ holt jeweils
// so viele dazu. 420 Karten untereinander waren nicht mehr zu lesen.
export const INBOX_STEP = 20

export function inboxPage<T>(cards: readonly T[], count: number): { shown: T[]; hidden: number } {
  const shown = cards.slice(0, Math.max(0, count))
  return { shown, hidden: cards.length - shown.length }
}

// Hinweise auf doppelte Belege. **Gleicher Inhalt** erkennt die Prüfsumme sicher, auch unter
// anderem Namen und bevor der Beleg an einer Position hängt. Gleicher Rechnungssteller, gleiche
// Summe und gleiches Jahr ist dagegen nur ein Verdacht: zwei Abschläge desselben Versorgers
// sehen genauso aus. Die frühere Regel „gleiche Dateigröße“ entfällt, denn dafür gibt es jetzt
// die Prüfsumme, und gleich groß sind auch zwei verschiedene Scans desselben Geräts.
export function duplicateHints(cards: ReceiptCard[]): Map<string, string> {
  // #651: nachgeschlagen statt je Beleg alle anderen durchsucht (26.000 Belege: 30 s). In der Reihenfolge der Karten,
  // damit wie bei `find` der erste Zwilling genannt wird.
  const bySha = new Map<string, ReceiptCard[]>()
  const byVendorAmount = new Map<string, Map<number, ReceiptCard[]>>()
  for (const o of cards) {
    const sha = o.upload.sha256
    if (sha) {
      const list = bySha.get(sha)
      if (list) list.push(o)
      else bySha.set(sha, [o])
    }
    // Ein Betrag, der keine Zahl ist, gleicht keinem (wie ===); als Schlüssel einer Map wäre er sich selbst gleich
    if (o.items.length === 0 || !o.vendor || Number.isNaN(o.amountCents)) continue
    const vendor = o.vendor.toLowerCase()
    const amounts = byVendorAmount.get(vendor) ?? new Map<number, ReceiptCard[]>()
    byVendorAmount.set(vendor, amounts)
    const list = amounts.get(o.amountCents)
    if (list) list.push(o)
    else amounts.set(o.amountCents, [o])
  }
  const hints = new Map<string, string>()
  for (const card of cards) {
    const sha = card.upload.sha256
    const twin = sha ? bySha.get(sha)?.find((o) => o !== card) : undefined
    if (twin) {
      hints.set(card.upload.file, `gleicher Inhalt wie „${receiptName(twin.upload)}“ - dieselbe Datei wurde doppelt hochgeladen`)
      continue
    }
    if (card.items.length === 0 || !card.vendor) continue
    const other = byVendorAmount.get(card.vendor.toLowerCase())?.get(card.amountCents)?.find((o) =>
      o !== card && o.years.some((y) => card.years.includes(y)))
    if (other) {
      hints.set(card.upload.file, `gleicher Rechnungssteller, gleiche Summe und gleiches Jahr wie „${receiptName(other.upload)}“ - möglicherweise doppelt erfasst`)
    }
  }
  return hints
}

// ---------- Belegabdeckung (#170) ----------

export type Coverage = {
  positions: number
  covered: number
  totalCents: number
  coveredCents: number
  // Anteil der Kosten mit Beleg, abgerundet: 100 % heißt, es fehlt wirklich nichts
  percent: number
  missing: CostItem[]
}

// Je Position die Belege, die über gebuchte Zeilen an ihr hängen (#170).
// Ob eine Position einen Beleg hat: ihren eigenen oder einen, der nur über eine verknüpfte Zeile an ihr hängt
// (Belegbuchung); gezählt wird nur eine vorhandene Datei, ohne Dateiliste (`null`) jeder Verweis. Dieselbe Regel
// für Belegabdeckung, Cockpit und das Abzeichen am Register (Durchsicht von PR #449, K2).
//
// Eine aufgeteilte Rechnung (#455) ist mit einem Beleg belegt: Mit `parts` (aus `partsBySource`) deckt der Beleg
// eines Teils auch die übrigen Teile derselben Quelle, gleich in welchem Zeitraum sie stehen.
export function isItemCovered(c: CostItem, present: ReadonlySet<string> | null, booked: ReadonlyMap<string, readonly string[]>, parts: ReadonlyMap<string, readonly CostItem[]> = new Map()): boolean {
  const own = (x: CostItem) => [x.invoiceFile, ...(booked.get(x.id) ?? [])].some((f) => !!f && (present === null || present.has(f)))
  return own(c) || (!!c.sourceId && (parts.get(c.sourceId) ?? []).some((x) => x.id !== c.id && own(x)))
}

// Die Teile je Quelle (#455), über alle Zeiträume; Positionen ohne Quelle fehlen.
export function partsBySource(items: readonly CostItem[]): Map<string, CostItem[]> {
  const out = new Map<string, CostItem[]>()
  for (const c of items) if (c.sourceId) out.set(c.sourceId, [...(out.get(c.sourceId) ?? []), c])
  return out
}

// Das Abzeichen am Register (Belege.tsx): Rechnungen und Rechnungen ohne Beleg, gezählt wie in der Belegabdeckung
// (#455, die Teile einer Quelle sind eine Rechnung).
export function registerCount(g: Pick<CategoryGroup, 'items'>, present: ReadonlySet<string> | null, booked: ReadonlyMap<string, readonly string[]>, parts: ReadonlyMap<string, readonly CostItem[]>): { positions: number; without: number } {
  return {
    positions: new Set(g.items.map(invoiceOf)).size,
    without: new Set(g.items.filter((c) => !isItemCovered(c, present, booked, parts)).map(invoiceOf)).size,
  }
}

export function filesByItem(uploads: readonly Pick<ReceiptUpload, 'file' | 'bookedItemIds'>[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const u of uploads) for (const id of u.bookedItemIds ?? []) out.set(id, [...(out.get(id) ?? []), u.file])
  return out
}

// Welcher Anteil der erfassten Kosten durch einen Beleg gedeckt ist. Gemessen am **Betrag** und
// nicht an der Zahl der Positionen, denn ein fehlender Grundsteuerbescheid wiegt schwerer als
// eine fehlende Quittung über 4 €; die Zahl der Positionen steht daneben. Eine Gutschrift zählt
// mit ihrem Betrag, sonst höbe sie eine gleich hohe Rechnung auf, und eine Position über 0 €
// zählt gar nicht: Für sie gibt es nichts zu belegen.
//
// `present` sind die Dateien, die in der Ablage liegen. Ein Verweis auf eine Datei, die fehlt,
// deckt nichts. Ohne die Liste (Cockpit) zählt der Verweis.
//
// Gezählt wird je Rechnung (#455): Die Teile einer Quelle sind eine Position, belegt, wenn einer von ihnen den Beleg
// trägt, auch einer außerhalb der Auswahl (`parts`, Vorgabe aus `items`). Die Beträge sind die der Teile in der
// Auswahl; `missing` nennt jeden Teil.
export function coverage(items: CostItem[], filter: FolderFilter, present: Set<string> | null, booked: ReadonlyMap<string, readonly string[]> = new Map(), parts: ReadonlyMap<string, readonly CostItem[]> = partsBySource(items)): Coverage {
  const relevant = items.filter((c) => inScope(c, filter) && c.amountCents !== 0)
  const isCovered = (c: CostItem) => isItemCovered(c, present, booked, parts)
  const covered = relevant.filter(isCovered)
  const positions = new Set(relevant.map(invoiceOf)).size
  const coveredPositions = new Set(covered.map(invoiceOf)).size
  const totalCents = relevant.reduce((a, c) => a + Math.abs(c.amountCents), 0)
  const coveredCents = covered.reduce((a, c) => a + Math.abs(c.amountCents), 0)
  const percent = totalCents === 0 ? 100 : Math.floor((coveredCents / totalCents) * 100)
  return {
    positions,
    covered: coveredPositions,
    totalCents,
    coveredCents,
    percent: coveredPositions < positions ? Math.min(percent, 99) : 100,
    missing: relevant.filter((c) => !isCovered(c)),
  }
}

// Die Zeile „Belege vollständig“ im Cockpit, für die Positionen eines Objekts und Jahres. **Nie
// rot**: Rot heißt dort, die Abrechnung lässt sich so nicht erstellen. Ein fehlender Beleg ändert
// keine Zahl; er wird erst wichtig, wenn ein Mieter Einsicht verlangt (§ 556 Abs. 4 BGB).
//
// `present`: die Dateien in der Ablage. Mit ihr zählt ein Verweis auf eine fehlende Datei wie im
// Ordner als fehlend, und die Zeile sagt es; sonst widersprächen Cockpit und Ordner
// einander (Durchsicht). Ohne sie (Liste nicht geladen) zählt der Verweis.
//
// `parts`: die Teile je Rechnung über alle Zeiträume (#455), damit der Beleg eines Teils im Vorzeitraum auch hier zählt.
export function coverageCheck(yearItems: CostItem[], present: Set<string> | null = null, booked: ReadonlyMap<string, readonly string[]> = new Map(), parts: ReadonlyMap<string, readonly CostItem[]> = partsBySource(yearItems)): { level: 'gruen' | 'gelb' | 'leer'; detail: string } {
  const cov = coverage(yearItems, { propertyId: 'all', year: 'all' }, present, booked, parts)
  // Je Rechnung, wie `positions` (#455)
  const fileGone = new Set(cov.missing.filter((c) => c.invoiceFile).map(invoiceOf)).size
  if (cov.positions === 0) return { level: 'leer', detail: 'Noch keine Kosten erfasst, also auch nichts zu belegen.' }
  if (cov.covered === cov.positions) {
    return { level: 'gruen', detail: cov.positions === 1 ? 'Zur einzigen Position liegt ein Beleg vor.' : `Zu allen ${cov.positions} Positionen liegt ein Beleg vor.` }
  }
  const ohne = cov.positions - cov.covered
  return {
    level: 'gelb',
    detail: `${ohne} von ${countOf(cov.positions, 'Position', 'Positionen')} ohne Beleg${fileGone > 0 ? ` (bei ${fileGone} fehlt die Datei)` : ''} · ${cov.percent} % der Kosten belegt. Das ändert keine Zahl der Abrechnung, aber Mieter dürfen die Belege einsehen.`,
  }
}

// ---------- Posteingang (#170) ----------
//
// „Unverknüpft“ ist ein Arbeitsschritt und kein Fehlerzustand: Ein Beleg kommt an, liegt im
// Posteingang und wird von dort einer Position zugeordnet oder per KI ausgewertet. Objekt und
// Jahr trägt er nur dort; sie sagen, wohin er gedacht ist.

const fitsPlacement = (u: UploadInfo, propertyId: string | 'all', year: number | 'all'): boolean =>
  (propertyId === 'all' || u.propertyId === null || u.propertyId === propertyId) &&
  (year === 'all' || u.year === null || u.year === year)

// Wie `fitsPlacement`, bei abweichendem Rhythmus des Objekts der Auswahl nach dem Zeitraum (#1029)
const fitsInbox = (u: ReceiptUpload, f: FolderFilter): boolean => {
  const p = f.period
  if (!p?.rules || f.year === 'all' || (u.propertyId !== null && u.propertyId !== p.propertyId)) return fitsPlacement(u, f.propertyId, f.year)
  if (f.propertyId !== 'all' && u.propertyId !== null && u.propertyId !== f.propertyId) return false
  const key = inboxPeriodKey(p.rules, u)
  return key === null || key === p.key
}

// Die Belege des Posteingangs für die Auswahl, und wie viele anderen Objekten oder Jahren
// zugedacht sind. Ein Beleg ohne Zuordnung steht überall, denn er wartet auf genau die.
export function inboxOf(cards: ReceiptCard[], filter: FolderFilter): { here: ReceiptCard[]; elsewhere: number } {
  const unlinked = cards.filter(isUnassigned)
  const here = unlinked.filter((c) => fitsInbox(c.upload, filter))
  return { here, elsewhere: unlinked.length - here.length }
}

// Was ein Beleg an den Darlehen eines Objekts ist (#1148): ein Jahresauszug oder, ohne Jahr, ein anderes Dokument.
export const loanStatements = (u: ReceiptUpload, propertyId: string): UploadLoanLink[] => (u.loanLinks ?? []).filter((l) => l.propertyIds.includes(propertyId))
// „Jahresauszug 2025 Kauf 2019“, wie in den Unterlagen; ein anderes Dokument mit seinem Dateinamen und dem Darlehen
export const statementName = (u: ReceiptUpload, l: UploadLoanLink): string => (l.year === null ? `${receiptName(u)} (${l.label})` : loanFileTitle(l.label, l.year, ''))

// Ein Jahresauszug passt zur Position, wenn sein Jahr in ihren Zeitraum reicht, gleich welchem Objekt der Beleg zugedacht ist
// und ob er schon an einer anderen Position hängt. Ein Dokument ohne Jahr (die Abrechnung der Vorfälligkeitsentschädigung)
// steht an jeder Position zur Wahl. Ohne `loanLinks` (älterer Server) zählt das Jahr des Belegs.
function statementFits(card: ReceiptCard, c: CostItem, rules: PeriodRules | undefined): boolean {
  if (card.upload.atLoan !== true) return false
  const years = card.upload.loanLinks === undefined ? [card.upload.year] : loanStatements(card.upload, c.propertyId).map((l) => l.year)
  const p = periodOfKey(rules ?? CALENDAR_RULES, c.period)
  const [first, last] = p ? [Number(p.from.slice(0, 4)), Number(p.to.slice(0, 4))] : [startYearOf(c.period), startYearOf(c.period)]
  return years.some((y) => (y === null || (y >= first && y <= last)))
}

// Die Auswahl an einer Position ohne Beleg, getrennt nach Herkunft: Ein Jahresauszug liegt am Darlehen und nicht im Eingang.
export function attachGroups(cards: readonly ReceiptCard[], c: CostItem): { inbox: { value: string; label: string }[]; loans: { value: string; label: string }[] } {
  const option = (card: ReceiptCard, label: string) => ({ value: card.upload.file, label })
  return {
    inbox: cards.filter((x) => x.upload.atLoan !== true).map((x) => option(x, receiptName(x.upload))),
    loans: cards.filter((x) => x.upload.atLoan === true).map((x) => option(x, loanStatements(x.upload, c.propertyId).map((l) => statementName(x.upload, l)).join(', ') || receiptName(x.upload))),
  }
}

// Welche Belege des Posteingangs für eine Position in Frage kommen, dazu die Jahresauszüge der Darlehen (#1148): Der Auszug
// gehört auch zur Position der Zinsen, ohne zweites Hochladen. `rules`: die Regeln des Objekts der Position; bei
// abweichendem Rhythmus zählt der Zeitraum (#1030, `attachPeriods`), sonst wie bisher das Jahr.
export function inboxFor(cards: ReceiptCard[], c: CostItem, rules?: PeriodRules): ReceiptCard[] {
  const byPeriod = rules !== undefined && !isCalendarRules(rules)
  return cards.filter((card) => (card.upload.atLoan === true ? statementFits(card, c, rules) && !card.items.some((i) => i.id === c.id) : card.items.length === 0 && isReceipt(card) && (byPeriod
    ? (card.upload.propertyId === null || card.upload.propertyId === c.propertyId)
      && (card.upload.year === null || attachPeriods(rules, card.upload).includes(c.period))
    : fitsPlacement(card.upload, c.propertyId, startYearOf(c.period)))))
}

// ---------- Einer Position zuordnen (Befund C) ----------

// Die Positionen, denen ein Beleg aus dem Posteingang zugeordnet werden kann, geteilt in die, die
// nach der gemeinsamen Regel (shared/duplicates.ts) zur Kostenart passen, die der Name des Belegs
// nennt, und die übrigen. Mehr als den Namen weiß der Posteingang über den Beleg nicht; erkennt er
// keine Kostenart, bleibt die Liste, wie sie ist. Die Reihenfolge der übergebenen Liste bleibt.
export function attachChoices(u: UploadInfo, candidates: readonly CostItem[]): { category: string | null; likely: CostItem[]; rest: CostItem[] } {
  // NFC: macOS liefert Dateinamen zerlegt („u“ und Trema), matchCategory sucht das „ü“.
  const name = (u.originalName || u.file).normalize('NFC').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ')
  const category = matchCategory(name)
  // Ohne Kostenart (#1207) gibt es keine Gruppe „Passend zu …“; die Liste bleibt, wie sie ist.
  if (category === '') return { category: null, likely: [], rest: [...candidates] }
  const likely = candidates.filter((c) => sameCostCandidates([c], { propertyId: c.propertyId, period: c.period, category, description: name }).length > 0)
  return { category: likely.length > 0 ? category : null, likely, rest: candidates.filter((c) => !likely.includes(c)) }
}

// Bei Einzelbeträgen je Mieter und „laut Gemeinschaftsabrechnung“ hängt der Betrag an weiteren
// Angaben (Einzelbeträge, Kosten der Gemeinschaft); ihn allein zu ändern, ließe sie auseinanderlaufen.
// Ein Teil einer aufgeteilten Rechnung (#455, Durchsicht von PR 3, I2) trägt nur den Anteil seines Zeitraums; ein Feld
// „Betrag laut Beleg“ lüde dazu ein, den Betrag der ganzen Rechnung einzutragen, und sie zählte doppelt. Im Formular
// wird der Betrag der Rechnung aufgeteilt.
// Ohne die Regeln des Objekts zählt nur die Quelle.
export const amountCheckIsPart = (item: CostItem, rules?: PeriodRules): boolean => (rules ? isInvoicePart(rules, item) : !!item.sourceId)

export function amountCheckMode(item: CostItem, rules?: PeriodRules): 'field' | 'form' {
  if (amountCheckIsPart(item, rules)) return 'form'
  return item.key === 'amounts' || item.key === 'external' ? 'form' : 'field'
}

function oldPartsWhere(item: CostItem, rules?: PeriodRules): string {
  if (!rules || item.serviceFrom === undefined || item.serviceTo === undefined) return ''
  const labels = periodsBetween(rules, item.serviceFrom, item.serviceTo).map(periodLabel)
  if (labels.length < 2) return ''
  const base = baseDescription(item.description)
  const name = base === item.description ? `„${base}“` : `„${base} …“`
  return `, also der Teile mit der Beschreibung ${name} in den Abrechnungszeiträumen ${andList(labels)} auf der Seite Kosten`
}

// Warum „Betrag prüfen“ ins Formular führt.
export function amountCheckFormReason(item: CostItem, rules?: PeriodRules): string {
  if (amountCheckIsPart(item, rules)) {
    // Das Formular zeigt nur den Betrag des Teils (zweite Durchsicht, R4); die Summe der Teile steht in der Kostenliste,
    // bei einem alten Teil ohne Quelle nicht. Dann sagt der Satz, wo die übrigen Teile stehen (#471): in den
    // Abrechnungszeiträumen, die der Leistungszeitraum berührt, mit derselben Beschreibung ohne den Zusatz.
    const where = item.sourceId ? ' („Rechnung gesamt“ unter dem Teil in der Kostenliste)' : oldPartsWhere(item, rules)
    return 'Diese Position ist ein Teil einer aufgeteilten Rechnung; der Betrag ist nur der Anteil dieses Zeitraums, nicht der Betrag des Belegs. ' +
      `Mit dem Beleg vergleichen Sie die Summe aller Teile${where}; im Formular setzen Sie einen Teil nie auf den Betrag des Belegs.`
  }
  return 'Bei dieser Position prüfen Sie den Betrag im Formular: Er hängt an weiteren Angaben (Einzelbeträge oder Kosten der Gemeinschaft).'
}

// ---------- Zuordnung lösen (Ordner) ----------

// Ob sich ein Beleg im Ordner von einer Position lösen lässt: nur, wenn er von Hand an ihr hängt (`invoiceFile`) und
// keine gebuchte Zeile seiner Auswertung an ihr. Was die Belegbuchung verknüpft hat, löst die Auswertung („Auswertung
// zeigen“), sonst bliebe die Zeile gebucht und der Beleg hinge weiter an der Position.
export function canReleaseReceipt(upload: ReceiptUpload, item: CostItem): boolean {
  return item.invoiceFile === upload.file && !(upload.bookedItemIds ?? []).includes(item.id)
}

// Was für einen Teil einer aufgeteilten Rechnung (#455) nach dem Lösen gilt: Der Beleg eines Teils belegt auch die
// übrigen (`isItemCovered`). Nach dem Aufteilen tragen meist alle Teile denselben Beleg; wer einen löst, lässt die
// Rechnung belegt (`covered`). Erst mit dem letzten Teil, der einen Beleg trägt, ist die ganze Rechnung ohne Beleg
// (`uncovered`). `none`: kein Teil mit Quelle. Gerechnet wird mit dem Stand nach dem Lösen.
export type ReleaseSplit = 'none' | 'covered' | 'uncovered'
export function releaseSplit(item: CostItem, items: readonly CostItem[], present: ReadonlySet<string> | null, booked: ReadonlyMap<string, readonly string[]>): ReleaseSplit {
  if (!item.sourceId) return 'none'
  const after = items.map((c) => (c.id === item.id ? { ...c, invoiceFile: undefined } : c))
  const released = after.find((c) => c.id === item.id) ?? { ...item, invoiceFile: undefined }
  return isItemCovered(released, present, booked, partsBySource(after)) ? 'covered' : 'uncovered'
}

// Die Rückfrage vor dem Lösen. `others`: an wie vielen weiteren Positionen der Beleg hängt; ohne weitere steht er
// danach im Eingang. `split`: siehe `releaseSplit`. `closedLabel`: Die Abrechnung des Zeitraums der Position ist
// abgeschlossen; sie bleibt, wie sie ist, aber Mappen und Belegkopien dieses Zeitraums ändern sich.
export function releaseQuestion(upload: Pick<UploadInfo, 'originalName' | 'file'>, item: Pick<CostItem, 'description'>, others: number, split: ReleaseSplit, closedLabel: string | null = null): { title: string; message: string } {
  const after = others === 0
    ? 'Der Beleg bleibt gespeichert und steht danach im Eingang unter „Ohne Position“.'
    : `Der Beleg bleibt an ${others === 1 ? '1 weiteren Position' : `${others} weiteren Positionen`}.`
  const part = split === 'covered'
    ? ' Die Position ist ein Teil einer aufgeteilten Rechnung und gilt weiter als belegt, weil ein anderer Teil den Beleg der Rechnung trägt.'
    : split === 'uncovered'
      ? ' Die Position ist ein Teil einer aufgeteilten Rechnung: Danach trägt kein Teil mehr einen Beleg, die ganze Rechnung ist ohne Beleg.'
      : ''
  const closed = closedLabel === null ? '' : ` Die Abrechnung ${closedLabel} ist abgeschlossen und bleibt, wie sie verschickt wurde. Belegmappe, Belege für die Steuer und Belegkopien dieses Zeitraums führen den Beleg an dieser Position danach nicht mehr.`
  return {
    title: 'Zuordnung lösen?',
    message: `„${receiptName(upload)}“ hängt danach nicht mehr an „${item.description}“. Betrag und Angaben der Position bleiben. ${after}${part}${closed}`,
  }
}

// „Betrag prüfen“ nach dem Zuordnen: Eine aus dem Vorjahr übernommene Position trägt einen
// geschätzten Betrag, der Beleg den wirklichen. Gespeichert wird nur der Betrag, mit derselben
// Prüfung wie im Formular; der Lohnanteil der Position bleibt.
export function amountCheckBody(amount: string, item: CostItem): { error: string; form?: boolean } | { body: { amountCents: number } } {
  const cents = parseEuro(amount)
  const labor = item.labor35aCents ?? 0
  // Ein Lohnanteil, der zum neuen Betrag nicht passt, lässt sich nur im Formular anpassen.
  if (cents !== null && labor > 0 && (cents < 0 || labor > cents)) {
    return { error: `Der §35a-Lohnanteil der Position (${fmtEuro(labor)}) liegt über dem neuen Betrag. Passen Sie ihn bitte im Formular an.`, form: true }
  }
  const problem = amountProblem(cents, labor, item.category)
  if (problem !== null || cents === null) return { error: problem ?? 'Bitte einen Betrag angeben.' }
  return { body: { amountCents: cents } }
}
