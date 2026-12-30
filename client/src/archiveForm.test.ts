// Objekte archivieren (#802, Entwurf 15): Formular, Rumpf, Auswahllisten und Banner ohne Oberfläche.
import { describe, expect, it } from 'vitest'
import type { CostItem, Property } from './types'
import { archiveBody, archiveCheckUrl, archiveCockpitLine, archiveFormProblems, archivedBanner, emptyArchiveForm, propertyGroups, spreadOpenAfter, spreadPaidAfter } from './archiveForm'

const p = (id: string, name: string, archivedOn?: string): Property => ({ id, name, kind: 'mfh', address: '', ...(archivedOn ? { archivedOn, archiveReason: 'verkauft' as const } : {}) }) as Property

describe('archiveForm', () => {
  it('fragt die Prüfung mit dem eingegebenen Übergang, ohne gültigen Tag ohne Angabe', () => {
    expect(archiveCheckUrl('o1', '2026-06-30')).toBe('/api/properties/o1/archive-check?archivedOn=2026-06-30')
    expect(archiveCheckUrl('o1', '')).toBe('/api/properties/o1/archive-check')
    expect(archiveCheckUrl('o1', '2026-6')).toBe('/api/properties/o1/archive-check')
    // Integrationsdurchsicht 0.22: der Grund entscheidet, ob laufende Mietverhältnisse genannt werden
    expect(archiveCheckUrl('o1', '2025-12-31', 'verkauft')).toBe('/api/properties/o1/archive-check?archivedOn=2025-12-31&reason=verkauft')
    expect(archiveCheckUrl('o1', '', 'uebertragen')).toBe('/api/properties/o1/archive-check?reason=uebertragen')
    expect(archiveCheckUrl('o1', '2025-12-31', '')).toBe('/api/properties/o1/archive-check?archivedOn=2025-12-31')
  })
  it('verlangt Übergang und Grund, Kaufvertrag nur beim Verkauf und nicht nach dem Übergang', () => {
    expect(archiveFormProblems(emptyArchiveForm())).toEqual({ archivedOn: expect.stringMatching(/Übergang/), reason: expect.stringMatching(/Grund/) })
    expect(archiveFormProblems({ archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: '2026-07-01' })).toEqual({ saleContractOn: expect.stringMatching(/vor dem Übergang|nach dem Übergang/) })
    expect(archiveFormProblems({ archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: '2026-04-01' })).toEqual({})
  })
  it('schickt den Kaufvertrag nur beim Verkauf', () => {
    expect(archiveBody({ archivedOn: '2026-06-30', reason: 'selbstgenutzt', saleContractOn: '2026-04-01' })).toEqual({ archivedOn: '2026-06-30', reason: 'selbstgenutzt', saleContractOn: null })
    expect(archiveBody({ archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: '' })).toEqual({ archivedOn: '2026-06-30', reason: 'verkauft', saleContractOn: null })
  })
  it('Auswahl: Archivierte nur mit Haken, das gewählte immer, in eigener Gruppe', () => {
    const all = [p('a', 'Lindenweg'), p('b', 'Ahornweg', '2026-06-30')]
    expect(propertyGroups(all, 'a', false)).toEqual([{ label: null, options: [{ value: 'a', label: 'Lindenweg' }] }])
    expect(propertyGroups(all, 'b', false)).toEqual([
      { label: null, options: [{ value: 'a', label: 'Lindenweg' }] },
      { label: 'Archiviert', options: [{ value: 'b', label: 'Ahornweg (archiviert)' }] },
    ])
    expect(propertyGroups(all, 'a', true)[1]?.options.map((o) => o.value)).toEqual(['b'])
  })
  it('Banner nennt Tag und Grund', () => {
    expect(archivedBanner(p('b', 'Ahornweg', '2026-06-30'))).toBe('Archiviert seit 30.06.2026 (verkauft)')
    expect(archivedBanner(p('a', 'Lindenweg'))).toBeNull()
  })
  it('Rest nach § 82b offen, wenn eine Verteilung über das Jahr des Übergangs hinausreicht', () => {
    const item = (over: Partial<CostItem>) => ({ id: 'c', propertyId: 'a', period: '2024-01', category: 'Nicht umlagefähig', description: 'Dach', amountCents: 1, key: 'area', ...over }) as CostItem
    expect(spreadOpenAfter([item({ spreadYears: 3 })], '2026-06-30')).toBe(false)
    expect(spreadOpenAfter([item({ spreadYears: 4 })], '2026-06-30')).toBe(true)
    expect(spreadOpenAfter([item({})], '2026-06-30')).toBe(false)
    // #1521: Ein älteres eingetragenes Jahr hat die Verteilung schon beendet; für später Bezahltes gilt es nicht.
    expect(spreadOpenAfter([item({ spreadYears: 5, paidOn: '2024-02-01' })], '2026-06-30', 2025)).toBe(false)
    expect(spreadOpenAfter([item({ spreadYears: 5, paidOn: '2026-02-01' })], '2026-06-30', 2025)).toBe(true)
    // #1521: erst nach dem Übergang bezahlt, und eine Wahl, die die Steuer nicht rechnet
    expect(spreadOpenAfter([item({ spreadYears: 4, paidOn: '2027-02-01' })], '2026-06-30')).toBe(false)
    expect(spreadOpenAfter([item({ spreadYears: 4, category: 'Grundsteuer' })], '2026-06-30')).toBe(false)
  })
  it('#1521: erst nach dem Jahr des Übergangs bezahlt, dann wird nicht mehr verteilt', () => {
    const item = (over: Partial<CostItem>) => ({ id: 'c', propertyId: 'a', period: '2026-01', category: 'Nicht umlagefähig', description: 'Dach', amountCents: 120000, key: 'area', spreadYears: 3, ...over }) as CostItem
    expect(spreadPaidAfter([item({})], '2025-06-30')).toBe(true)
    expect(spreadPaidAfter([item({ paidOn: '2025-12-01' })], '2025-06-30')).toBe(false)
    expect(spreadPaidAfter([item({ spreadYears: undefined }), item({ category: 'Grundsteuer' })], '2025-06-30')).toBe(false)
    // Schon mit dem eingetragenen Jahr nicht verteilt: Es ändert sich nichts
    expect(spreadPaidAfter([item({})], '2025-06-30', 2026)).toBe(false)
  })
  it('Cockpit über alle Objekte: eine Zeile je archiviertem Objekt', () => {
    expect(archiveCockpitLine('Ahornweg', 3)).toBe('Ahornweg (archiviert): 3 Dinge offen')
    expect(archiveCockpitLine('Ahornweg', 1)).toBe('Ahornweg (archiviert): 1 Ding offen')
    expect(archiveCockpitLine('Ahornweg', 0)).toBe('Ahornweg (archiviert): nichts offen')
  })
})
