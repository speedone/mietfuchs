// Globale Suche (#1060): Seiten und Lexikon im Client, Gruppen in fester Reihenfolge, „Alle … anzeigen“, Kontext,
// „Öffnet: …“ und das Sprungziel je Art.
import { describe, expect, it } from 'vitest'
import type { SearchHit, SearchResponse, SearchTier } from '../../shared/search.ts'
import { contextText, hitCount, jumpOf, listEntries, localSearch, opensSearch, searchSections, shortcutLabel, targetText, BADGES, type SearchItem } from './globalSearch'

const hit = (over: Partial<SearchHit> & Pick<SearchHit, 'kind' | 'id'>): SearchHit => ({ propertyId: 'p1', propertyName: 'Lindenweg 12', title: 'Titel', detail: '', tier: 4, ...over })
const response = (groups: SearchResponse['groups']): SearchResponse => ({ query: 'x', groups })

describe('Seiten und Lexikon', () => {
  it('findet Seiten, Reiter und Einstellungen über Stichwörter, ohne Umlaut', () => {
    const titles = localSearch('backup', { hasHeatingPlant: false }).map((h) => h.title)
    expect(titles).toContain('Einstellungen › Daten & Sicherung')
    expect(localSearch('zaehler', { hasHeatingPlant: false })[0]).toMatchObject({ kind: 'page', title: 'Zähler', tier: 0 })
    expect(localSearch('heizkosten', { hasHeatingPlant: false }).some((h) => h.kind === 'page' && h.title === 'Heizkosten')).toBe(false)
    expect(localSearch('heizkosten', { hasHeatingPlant: true }).some((h) => h.kind === 'page' && h.title === 'Heizkosten')).toBe(true)
  })
  it('findet den Bericht „Belegung“, wer nach Stellplätzen oder freien Garagen sucht (#1276)', () => {
    for (const q of ['Stellplatz', 'Stellplätze', 'Stellplatzübersicht', 'Garage']) {
      expect(localSearch(q, { hasHeatingPlant: false }).some((h) => h.kind === 'page' && h.target === 'berichte:occupancy'), q).toBe(true)
    }
  })

  it('findet die Vorlagen für Briefe unter dem Namen der Karte und des Knopfes (#1309)', () => {
    for (const q of ['Vorlagen für Schreiben', 'Vorlagen verwalten', 'eigene Vorlagen', 'Briefvorlage']) {
      expect(localSearch(q, { hasHeatingPlant: false }).some((h) => h.kind === 'setting' && h.target === 'einstellungen:briefe'), q).toBe(true)
    }
  })

  // Durchsicht #1128: Die Seite „Berichte“ hieß vorher „Auswertungen“; beide Wörter und „Reports“ finden sie
  it('findet die Seite „Berichte“ unter ihrem alten Namen und als „Reports“', () => {
    for (const q of ['Auswertungen', 'Reports']) {
      expect(localSearch(q, { hasHeatingPlant: false }).some((h) => h.kind === 'page' && h.target === 'berichte')).toBe(true)
    }
  })
  it('nimmt Anleitungen und Begriffe aus der Suche der Hilfe', () => {
    const hits = localSearch('Umlageschlüssel', { hasHeatingPlant: false })
    expect(hits.some((h) => h.kind === 'term')).toBe(true)
    expect(localSearch('a', { hasHeatingPlant: false })).toEqual([])
  })
})

describe('Darlehen (#1148)', () => {
  it('springt zum Fenster des Darlehens in den Stammdaten', () => {
    const [entry] = searchSections(response([{ kind: 'loan', total: 1, hits: [hit({ kind: 'loan', id: 'l1' })] }]), [])
    expect(entry?.label).toBe('Darlehen')
    expect(jumpOf(entry?.items[0] as SearchItem)).toMatchObject({ target: 'stammdaten:objekt', focus: { kind: 'loan', id: 'l1' } })
  })
})

describe('Gruppen', () => {
  const local = localSearch('kosten', { hasHeatingPlant: false })
  const sections = searchSections(response([
    { kind: 'costItem', total: 7, hits: Array.from({ length: 7 }, (_, i) => hit({ kind: 'costItem', id: `c${i}`, tier: 4 })) },
    { kind: 'tenancy', total: 1, hits: [hit({ kind: 'tenancy', id: 't1' })] },
  ]), local)
  it('in der festen Reihenfolge, Seiten und Lexikon zuletzt', () => {
    expect(sections.map((s) => s.label)).toEqual(['Mietverhältnisse', 'Kostenpositionen', 'Seiten und Lexikon'])
    expect(hitCount(sections)).toBe(8 + local.length)
  })
  it('trifft die Suche den Namen eines Objekts besser als Mieter und Wohnungen, steht das Objekt zuerst (#1168)', () => {
    const of = (property: SearchTier, tenancy: SearchTier) => searchSections(response([
      { kind: 'tenancy', total: 1, hits: [hit({ kind: 'tenancy', id: 't1', tier: tenancy })] },
      { kind: 'unit', total: 1, hits: [hit({ kind: 'unit', id: 'u1', tier: 4 })] },
      { kind: 'property', total: 1, hits: [hit({ kind: 'property', id: 'p1', tier: property })] },
    ]), []).map((s) => s.key)
    expect(of(0, 4)).toEqual(['property', 'tenancy', 'unit'])
    expect(of(2, 2)).toEqual(['tenancy', 'unit', 'property'])
  })
  it('je Gruppe fünf, dann „Alle … anzeigen“; aufgeklappt alle', () => {
    const closed = listEntries(sections, new Set())
    const costs = closed[1] ?? []
    expect(costs.filter((e) => e.type === 'item')).toHaveLength(5)
    expect(costs.at(-1)).toMatchObject({ type: 'more', count: 7, label: 'Alle 7 Kostenpositionen anzeigen' })
    const open = listEntries(sections, new Set(['costItem']))
    expect((open[1] ?? []).filter((e) => e.type === 'item')).toHaveLength(7)
  })
  it('über dem Schnitt des Servers sagt die aufgeklappte Gruppe es', () => {
    const many = searchSections(response([{ kind: 'payment', total: 120, hits: Array.from({ length: 50 }, (_, i) => hit({ kind: 'payment', id: `z${i}` })) }]), [])
    expect(many[0]?.note).toBe('Die ersten 50 von 120. Suchen Sie genauer.')
    expect(listEntries(many, new Set())[0]?.at(-1)).toMatchObject({ type: 'more', label: 'Alle 120 Zahlungen anzeigen' })
  })
})

describe('Zeile und Ziel', () => {
  const t = hit({ kind: 'tenancy', id: 't1', title: 'Jürgen Müller', detail: 'Wohnung 3 · seit 04/2024' })
  it('Kontext mit Objekt ab zwei Objekten, archiviert genannt', () => {
    expect(contextText(t, true)).toBe('Wohnung 3 · Lindenweg 12 · seit 04/2024')
    expect(contextText(t, false)).toBe('Wohnung 3 · seit 04/2024')
    expect(contextText({ ...t, archived: true }, true)).toBe('Wohnung 3 · Lindenweg 12 (archiviert) · seit 04/2024')
    expect(BADGES.tenancy).toBe('MV')
  })
  it('„Öffnet: …“ nennt Seite, Reiter, Zeitraum und Objekt', () => {
    const label = (_p: string | null, key: string) => (key === '2026-01' ? '2026' : key)
    expect(targetText(hit({ kind: 'costItem', id: 'c1', period: '2026-01' }), label)).toBe('Kosten › Positionen 2026 · Lindenweg 12')
    expect(targetText(t, label)).toBe('Akte des Mieters · Lindenweg 12')
    expect(targetText(hit({ kind: 'payment', id: 'z', calendarYear: 2025 }), label)).toBe('Mietkonto › Zahlungen 2025 · Lindenweg 12')
    expect(targetText(hit({ kind: 'receipt', id: 'a.pdf', inInbox: true }), label)).toBe('Eingang · Lindenweg 12')
    expect(targetText(hit({ kind: 'receipt', id: 'a.pdf' }), label)).toBe('Unterlagen › Nach Kostenart · Lindenweg 12')
    const page = localSearch('zaehler', { hasHeatingPlant: false })[0] as SearchItem
    expect(targetText(page, label)).toBe('Zähler')
  })
  it('Sprungziele: dieselben wie „Hier beheben →“, neue nur für Zahlung, Gerät und Dokument', () => {
    expect(jumpOf(t)).toEqual({ via: 'tenancyFile', tenancyId: 't1', propertyId: 'p1', name: 'Jürgen Müller' })
    expect(jumpOf(hit({ kind: 'property', id: 'p1' }))).toEqual({ via: 'propertyFile', propertyId: 'p1', name: 'Titel' })
    expect(jumpOf(hit({ kind: 'costItem', id: 'c1', period: '2026-01' }))).toEqual({ via: 'page', propertyId: 'p1', period: '2026-01', target: 'kosten', focus: { kind: 'costItem', id: 'c1' } })
    expect(jumpOf(hit({ kind: 'payment', id: 'z1', period: '2025-01', calendarYear: 2025 }))).toEqual({ via: 'page', propertyId: 'p1', period: '2025-01', calendarYear: 2025, target: 'mietkonto:zahlungen', focus: { kind: 'payment', id: 'z1' } })
    // Abrechnungszeitraum nur mitwechseln, wenn er das Kalenderjahr ist (Durchsicht des Entwurfs, M4)
    expect(jumpOf(hit({ kind: 'claim', id: 't1|forderung:c1', calendarYear: 2025 }))).toEqual({ via: 'page', propertyId: 'p1', calendarYear: 2025, target: 'mietkonto:zahlungen', focus: { kind: 'claim', id: 't1|forderung:c1' } })
    expect(jumpOf(hit({ kind: 'payment', id: 'z1', period: '2025-07', calendarYear: 2025 }))).toEqual({ via: 'page', propertyId: 'p1', calendarYear: 2025, target: 'mietkonto:zahlungen', focus: { kind: 'payment', id: 'z1' } })
    expect(jumpOf(hit({ kind: 'meter', id: 'm1' }))).toEqual({ via: 'page', propertyId: 'p1', target: 'zaehler', focus: { kind: 'meter', id: 'm1' } })
    expect(jumpOf(hit({ kind: 'equipment', id: 'e1' }))).toEqual({ via: 'page', propertyId: 'p1', target: 'wartung', focus: { kind: 'equipment', id: 'e1' } })
    expect(jumpOf(hit({ kind: 'damage', id: 'x1' }))).toEqual({ via: 'page', propertyId: 'p1', target: 'wartung', focus: { kind: 'damage', id: 'x1' } })
    expect(jumpOf(hit({ kind: 'receipt', id: 'a.pdf' }))).toEqual({ via: 'receipt', file: 'a.pdf' })
    expect(jumpOf(hit({ kind: 'document', id: 'd1' }))).toEqual({ via: 'document', id: 'd1' })
    const term = localSearch('Umlageschlüssel', { hasHeatingPlant: false }).find((h) => h.kind === 'term') as SearchItem
    expect(jumpOf(term)).toMatchObject({ via: 'term' })
  })
})

describe('Tasten', () => {
  const key = (over: Partial<Parameters<typeof opensSearch>[0]>) => ({ key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, ...over })
  it('Strg+K und ⌘K überall, „/“ nur außerhalb von Feldern; nie über einem Dialog oder wenn die Seite die Taste schon nahm', () => {
    expect(opensSearch(key({ ctrlKey: true }), { inField: true, dialogOpen: false })).toBe(true)
    expect(opensSearch(key({ metaKey: true, key: 'K' }), { inField: false, dialogOpen: false })).toBe(true)
    expect(opensSearch(key({}), { inField: false, dialogOpen: false })).toBe(false)
    expect(opensSearch(key({ key: '/' }), { inField: false, dialogOpen: false })).toBe(true)
    expect(opensSearch(key({ key: '/' }), { inField: true, dialogOpen: false })).toBe(false)
    expect(opensSearch(key({ ctrlKey: true }), { inField: false, dialogOpen: true })).toBe(false)
    // Die Hilfe nimmt „/“ für ihr eigenes Suchfeld (Durchsicht des Entwurfs, M2)
    expect(opensSearch(key({ key: '/', defaultPrevented: true }), { inField: false, dialogOpen: false })).toBe(false)
    expect(opensSearch(key({ ctrlKey: true, shiftKey: true }), { inField: false, dialogOpen: false })).toBe(false)
  })
  it('Hinweis am Knopf nach Plattform', () => {
    expect(shortcutLabel('MacIntel')).toBe('⌘ K')
    expect(shortcutLabel('iPad')).toBe('⌘ K')
    expect(shortcutLabel('Win32')).toBe('Strg K')
    expect(shortcutLabel('Linux x86_64')).toBe('Strg K')
  })
})

it('„Ergebnis aller Objekte“ findet die Suche nur bei mehreren Objekten (#1144)', () => {
  const found = (multiProperty: boolean) => localSearch('Ergebnis aller Objekte', { hasHeatingPlant: false, multiProperty }).some((h) => h.kind === 'page' && h.target === 'berichte:tenantResultsAll')
  expect([found(false), found(true)]).toEqual([false, true])
})
