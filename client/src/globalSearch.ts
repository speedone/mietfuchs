// Die globale Suche (#1060, Entwurf docs/superpowers/specs/2026-12-19-globale-suche-design.md) als reine Regel: Seiten,
// Einstellungen, Anleitungen und Begriffe sucht der Client selbst (sie stehen im Code), die Daten aller Objekte der
// Server (`GET /api/search`). Von hier kommen Gruppen, Reihenfolge, die Zeilen des Fensters, „Öffnet: …“ und das
// Sprungziel; das Fenster (components/SearchDialog.tsx) rendert nur, App.tsx springt.
import { foldSearch, matchTier, SEARCH_DATA_KINDS, SEARCH_LIMIT, SEARCH_MIN_LENGTH, searchWords, type SearchDataKind, type SearchHit, type SearchResponse, type SearchTier } from '../../shared/search.ts'
import type { GuideId } from '../../shared/guides.ts'
import type { TermId } from '../../shared/glossary.ts'
import type { JumpTarget } from './focus'
import { NAV, PAGE_VIEWS, tabLabel, type NavTarget, type Tab } from './nav'
import { searchHelp, TERM_TOPIC_LABELS, type Segment } from './helpView'

export type LocalHit =
  | { kind: 'page' | 'setting'; id: string; title: string; detail: string; tier: SearchTier; target: NavTarget }
  | { kind: 'guide'; id: GuideId; title: string; detail: string; tier: SearchTier }
  | { kind: 'term'; id: TermId; title: string; detail: string; tier: SearchTier }
export type SearchItem = SearchHit | LocalHit

const isData = (item: SearchItem): item is SearchHit => (SEARCH_DATA_KINDS as readonly string[]).includes(item.kind)

// Kürzel im Abzeichen vor jeder Zeile (freigegebener Entwurf des Fensters); für Vorleser steht der Name der Gruppe.
export const BADGES: Record<SearchItem['kind'], string> = {
  tenancy: 'MV', unit: 'WE', property: 'OB', costItem: 'KP', payment: 'ZA', claim: 'FO', meter: 'ZÄ', receipt: 'BE', damage: 'ME',
  equipment: 'AU', contractor: 'DL', loan: 'DA', document: 'DO', page: 'SE', setting: 'EI', guide: 'AN', term: 'LX',
}
const GROUP_LABELS: Record<SearchDataKind, { many: string }> = {
  tenancy: { many: 'Mietverhältnisse' }, unit: { many: 'Wohnungen' }, property: { many: 'Objekte' },
  costItem: { many: 'Kostenpositionen' }, payment: { many: 'Zahlungen' }, claim: { many: 'Forderungen' }, meter: { many: 'Zähler' }, receipt: { many: 'Belege' },
  damage: { many: 'Meldungen' }, equipment: { many: 'Ausstattung' }, contractor: { many: 'Dienstleister' }, loan: { many: 'Darlehen' }, document: { many: 'Dokumente' },
}
export const LOCAL_SECTION = 'Seiten und Lexikon'

// Stichwörter, unter denen man eine Seite oder einen Reiter sucht, ohne ihren Namen zu kennen.
const PAGE_WORDS: Partial<Record<NavTarget, string>> = {
  cockpit: 'Übersicht Start Stand Fristen',
  eingang: 'Belege hochladen KI Auswertung Rechnung ablegen',
  zaehler: 'Ablesung Zählerstand Wasser Strom Wärme',
  kosten: 'Rechnungen Betriebskosten Positionen',
  mietkonto: 'Miete Zahlungen Rückstand Mahnung Kaution',
  heizkosten: 'Heizung HeizkostenV CO2 Brennstoff',
  abrechnung: 'Nebenkostenabrechnung Betriebskostenabrechnung Anschreiben drucken PDF',
  steuer: 'Anlage V Werbungskosten Einkommensteuer',
  stammdaten: 'Objekt Wohnungen Mieter Mietverhältnisse Mieteinzug anderes Programm',
  unterlagen: 'Dokumente Verträge Ordner Archiv',
  wartung: 'Geräte Prüfungen Rauchwarnmelder Schäden Reparatur Handwerker Firma',
  hilfe: 'Anleitung Lexikon Begriffe Fragen',
  // Bis #1128 hieß die Seite „Auswertungen“
  berichte: 'Auswertungen Reports',
  'berichte:occupancy': 'Stellplatzübersicht Stellplätze Garagen Leerstand',
}
const SETTING_WORDS: Record<keyof typeof PAGE_VIEWS.einstellungen, string> = {
  briefe: 'Vermieter Bankverbindung IBAN Briefpapier Logo Vorlagen für Schreiben verwalten Briefvorlagen eigene Briefe Umsatzsteuer',
  ki: 'KI Anbieter Schlüssel Modell Ollama',
  daten: 'Backup Sicherung einspielen Export Datenordner Rechtswerte',
  verlauf: 'Rückgängig Änderungen Protokoll',
  zugang: 'Passwort Anmeldung Heimnetz Handy Geräte Zugänge Schnittstelle API Schlüssel KI Programme',
  ueber: 'Version Update Lizenz',
}

const plain = (segments: readonly Segment[]): string => segments.map((s) => s.text).join('')

// Seiten, Reiter, Einstellungen und die Treffer der Hilfe zur Anfrage, die besten zuerst.
export function localSearch(query: string, { hasHeatingPlant, multiProperty = true }: { hasHeatingPlant: boolean; multiProperty?: boolean }): LocalHit[] {
  const words = searchWords(query)
  if (query.trim().length < SEARCH_MIN_LENGTH || words.length === 0) return []
  const out: LocalHit[] = []
  const add = (kind: 'page' | 'setting', target: NavTarget, title: string, more: string) => {
    const tier = matchTier(words, foldSearch(title), foldSearch(`${title} ${more}`))
    if (tier !== null) out.push({ kind, id: target, title, detail: kind === 'page' ? 'Seite' : 'Einstellungen', tier, target })
  }
  for (const item of NAV.flatMap((g) => g.items)) {
    if (item.id === 'heizkosten' && !hasHeatingPlant) continue
    if (item.id !== 'einstellungen') add('page', item.id, item.label, PAGE_WORDS[item.id] ?? '')
    const views = (PAGE_VIEWS as Partial<Record<Tab, Readonly<Record<string, string>>>>)[item.id]
    for (const [view, label] of Object.entries(views ?? {})) {
      const target = `${item.id}:${view}` as NavTarget
      if (target === 'berichte:tenantResultsAll' && !multiProperty) continue
      if (item.id === 'einstellungen') add('setting', target, `Einstellungen › ${label}`, SETTING_WORDS[view as keyof typeof SETTING_WORDS] ?? '')
      else add('page', target, `${item.label} › ${label}`, PAGE_WORDS[target] ?? '')
    }
  }
  // Anleitungen und Begriffe wie die Hilfe; deren Stufen (3 Titelanfang, 2 im Titel, 1 im Text) in die der Suche
  const tierOf = (rank: number): SearchTier => (rank >= 3 ? 1 : rank === 2 ? 3 : 4)
  const help = searchHelp(query)
  for (const g of help.guides) out.push({ kind: 'guide', id: g.id, title: plain(g.title), detail: 'Anleitung', tier: tierOf(g.rank) })
  for (const t of help.terms) out.push({ kind: 'term', id: t.id, title: plain(t.title), detail: `Lexikon · ${TERM_TOPIC_LABELS[t.topic]}`, tier: tierOf(t.rank) })
  return out.map((h, i) => ({ h, i })).sort((a, b) => a.h.tier - b.h.tier || a.i - b.i).map((x) => x.h)
}

export type SearchSection = {
  key: SearchDataKind | 'local'
  label: string
  total: number
  items: SearchItem[]
  // Der Server hat mehr als SEARCH_LIMIT gefunden
  note: string | null
}

// Gruppen in fester Reihenfolge (vorhersehbar beim Tippen, Durchsicht des Entwurfs K2), Seiten und Lexikon zuletzt.
export function searchSections(response: SearchResponse | null, local: readonly LocalHit[]): SearchSection[] {
  const out: SearchSection[] = []
  // Trifft die Suche den Namen eines Objekts besser als jeden Mieter und jede Wohnung, steht das Objekt zuerst (#1168): Die übrigen
  // Treffer sind dann nur, was darin liegt
  const best = (kind: SearchDataKind): number => Math.min(...(response?.groups.find((g) => g.kind === kind)?.hits ?? []).map((h) => h.tier))
  const objectFirst = best('property') < Math.min(best('tenancy'), best('unit'))
  const kinds = objectFirst ? ['property' as const, ...SEARCH_DATA_KINDS.filter((k) => k !== 'property')] : SEARCH_DATA_KINDS
  for (const kind of kinds) {
    const g = response?.groups.find((x) => x.kind === kind)
    if (!g || g.hits.length === 0) continue
    out.push({ key: kind, label: GROUP_LABELS[kind].many, total: g.total, items: g.hits, note: g.total > g.hits.length ? `Die ersten ${g.hits.length} von ${g.total}. Suchen Sie genauer.` : null })
  }
  if (local.length > 0) out.push({ key: 'local', label: LOCAL_SECTION, total: local.length, items: [...local], note: null })
  return out
}

export const hitCount = (sections: readonly SearchSection[]): number => sections.reduce((n, s) => n + s.total, 0)
export const hitCountText = (n: number): string => (n === 1 ? '1 Treffer' : `${n} Treffer`)

// Die Zeilen je Gruppe: fünf, darunter „Alle N … anzeigen“ als eigene Option, aufgeklappt alle (höchstens SEARCH_LIMIT).
export const SHOWN_PER_SECTION = 5
export type ListEntry =
  | { type: 'item'; item: SearchItem; section: SearchSection['key'] }
  | { type: 'more'; section: SearchSection['key']; count: number; label: string }
export function listEntries(sections: readonly SearchSection[], expanded: ReadonlySet<string>, per = SHOWN_PER_SECTION): ListEntry[][] {
  return sections.map((s) => {
    const open = expanded.has(s.key)
    const items: ListEntry[] = (open ? s.items.slice(0, SEARCH_LIMIT) : s.items.slice(0, per)).map((item) => ({ type: 'item', item, section: s.key }))
    if (!open && s.total > per) items.push({ type: 'more', section: s.key, count: s.total, label: `Alle ${s.total} ${s.label} anzeigen` })
    return items
  })
}

// Die Zeile unter dem Titel: das erste Glied des Kontexts (Wohnung, Art), dann ab zwei Objekten das Objekt, dann der Rest
// („Wohnung 3 · Lindenweg 12 · seit 04/2024“).
export function contextText(item: SearchItem, multiProperty: boolean): string {
  if (!isData(item)) return item.detail
  const parts = item.detail === '' ? [] : item.detail.split(' · ')
  const place = item.propertyName && (multiProperty || item.archived) ? `${item.propertyName}${item.archived ? ' (archiviert)' : ''}` : null
  if (place === null) return parts.join(' · ')
  return [...parts.slice(0, 1), place, ...parts.slice(1)].join(' · ')
}

// „Öffnet: …“ im Fuß des Fensters. `periodLabelOf`: Bezeichnung eines Zeitraums nach den Regeln seines Objekts.
export function targetText(item: SearchItem, periodLabelOf: (propertyId: string | null, key: string) => string): string {
  const where = (text: string): string => (isData(item) && item.propertyName ? `${text} · ${item.propertyName}` : text)
  switch (item.kind) {
    case 'tenancy': return where('Akte des Mieters')
    case 'unit': return where('Akte der Einheit')
    case 'property': return where('Akte des Objekts')
    case 'costItem': return where(`Kosten › Positionen${item.period ? ` ${periodLabelOf(item.propertyId, item.period)}` : ''}`)
    case 'payment': return where(`Mietkonto › Zahlungen${item.calendarYear ? ` ${item.calendarYear}` : ''}`)
    case 'claim': return where('Mietkonto › Sonstige Forderungen')
    case 'meter': return where('Zähler')
    case 'receipt': return where(item.inInbox ? 'Eingang' : item.atLoan ? 'Unterlagen › Darlehen' : 'Unterlagen › Nach Kostenart')
    case 'damage': return where('Ausstattung & Wartung › Erledigt & Schäden')
    case 'equipment': return where('Ausstattung & Wartung › Geräte')
    case 'loan': return where('Stammdaten › Objekt › Darlehen')
    case 'contractor': return 'Ausstattung & Wartung › Dienstleister'
    case 'document': return where('Unterlagen')
    case 'page': case 'setting': return item.title
    case 'guide': return `${tabLabel('hilfe')} › Anleitung`
    case 'term': return `${tabLabel('hilfe')} › Lexikon`
  }
}

// Wohin Enter führt. `page`: erst in Objekt (und Zeitraum, Kalenderjahr), dann auf die Seite mit dem Ziel; dieselben
// Ziele wie „Hier beheben →“ (focus.ts). Belege und Dokumente haben ihren eigenen Weg (`openReceipt`, Unterlagen).
export type SearchJump =
  | { via: 'page'; propertyId: string | null; period?: string; calendarYear?: number; target: NavTarget; focus: JumpTarget | null }
  // Die Akte (#1168): alles zu Mieter, Wohnung oder Objekt; „Bearbeiten“ steht darin
  | { via: 'tenancyFile'; tenancyId: string; propertyId: string | null; name: string }
  | { via: 'unitFile'; unitId: string; propertyId: string; name: string }
  | { via: 'propertyFile'; propertyId: string; name: string }
  | { via: 'receipt'; file: string }
  | { via: 'document'; id: string }
  | { via: 'guide'; id: GuideId }
  | { via: 'term'; id: TermId }
export function jumpOf(item: SearchItem): SearchJump {
  const page = (target: NavTarget, focus: JumpTarget | null, more: { period?: string; calendarYear?: number } = {}): SearchJump =>
    ({ via: 'page', propertyId: isData(item) ? item.propertyId : null, ...more, target, focus })
  switch (item.kind) {
    case 'tenancy': return { via: 'tenancyFile', tenancyId: item.id, propertyId: item.propertyId, name: item.title }
    // Ohne Objekt gäbe es nichts zu laden
    case 'unit': return item.propertyId === null ? page('stammdaten', { kind: 'unit', id: item.id }) : { via: 'unitFile', unitId: item.id, propertyId: item.propertyId, name: item.title }
    case 'property': return { via: 'propertyFile', propertyId: item.id, name: item.title }
    case 'costItem': return page('kosten', { kind: 'costItem', id: item.id }, item.period ? { period: item.period } : {})
    // Das Mietkonto rechnet im Kalenderjahr; den Abrechnungszeitraum nur mitwechseln, wenn er dieses Jahr ist (Schlüssel
    // JJJJ-01, Durchsicht des Entwurfs M4)
    case 'payment': return page('mietkonto:zahlungen', { kind: 'payment', id: item.id }, {
      ...(item.period && item.calendarYear !== undefined && item.period === `${item.calendarYear}-01` ? { period: item.period } : {}),
      ...(item.calendarYear !== undefined ? { calendarYear: item.calendarYear } : {}),
    })
    case 'claim': return page('mietkonto:zahlungen', { kind: 'claim', id: item.id }, item.calendarYear !== undefined ? { calendarYear: item.calendarYear } : {})
    case 'meter': return page('zaehler', { kind: 'meter', id: item.id })
    case 'equipment': return page('wartung', { kind: 'equipment', id: item.id })
    case 'loan': return page('stammdaten:objekt', { kind: 'loan', id: item.id })
    case 'damage': return page('wartung', { kind: 'damage', id: item.id })
    case 'contractor': return page('wartung', { kind: 'contractor', id: item.id })
    // Ein Beleg nur am Darlehen (#1148) steht im Ordner des Darlehens, nicht unter einer Kostenart
    case 'receipt': return item.atLoan ? { via: 'document', id: item.id } : { via: 'receipt', file: item.id }
    case 'document': return { via: 'document', id: item.id }
    case 'page': case 'setting': return { via: 'page', propertyId: null, target: item.target, focus: null }
    case 'guide': return { via: 'guide', id: item.id }
    case 'term': return { via: 'term', id: item.id }
  }
}

// Öffnet die Taste das Suchfenster? Strg+K bzw. ⌘K überall, „/“ nur außerhalb eines Feldes; nie, solange ein Dialog offen
// ist (Seitenfenster, Menüblatt, Rückfrage, Erklärung eines Begriffs), und nicht, wenn die Seite die Taste schon genommen
// hat (die Hilfe nimmt „/“ für ihr Suchfeld; ihr Lauscher sitzt am Dokument und läuft vor dem am Fenster).
export function opensSearch(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; defaultPrevented: boolean },
  where: { inField: boolean; dialogOpen: boolean },
): boolean {
  if (e.defaultPrevented || where.dialogOpen || e.altKey) return false
  if (e.key.toLowerCase() === 'k') return (e.ctrlKey || e.metaKey) && !e.shiftKey
  return e.key === '/' && !e.ctrlKey && !e.metaKey && !where.inField
}

// Der Hinweis am Knopf „Suchen …“: auf Apple-Geräten ⌘, sonst Strg. `platform` aus `navigator.platform`.
export function shortcutLabel(platform: string): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘ K' : 'Strg K'
}
