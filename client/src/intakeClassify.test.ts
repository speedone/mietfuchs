import { describe, expect, it } from 'vitest'
import type { Unit } from './types'
import { asDocumentBody, classifyIntake, folderChainOf, intakeRowProblem, type IntakeTenancy } from './intakeClassify'

const unit = (id: string, name: string): Unit => ({ propertyId: 'p1', id, name, areaM2: 50, participates: true })
const units = [unit('u1', 'EG links'), unit('u2', 'OG rechts')]
const tenancies: IntakeTenancy[] = [
  { id: 't-alt', unitId: 'u1', tenantName: 'Meier', start: '2015-01-01', end: '2020-12-31' },
  { id: 't1', unitId: 'u1', tenantName: 'Anna Schulz', start: '2021-03-01', end: null },
  { id: 't2', unitId: 'u2', tenantName: 'Weber, Paul', start: '2019-05-01', end: null },
]
const ctx = { units, tenancies, today: '2026-12-05' }
const file = (name: string, type = 'application/pdf', relativePath?: string) => ({ name, type, ...(relativePath ? { relativePath } : {}) })

describe('classifyIntake: örtlich, aus Name, Typ und Pfad (Entwurf 8, 14.3)', () => {
  it('Mietvertrag mit Mieternamen: Dokument „Mietvertrag“ beim Mietverhältnis', () => {
    const r = classifyIntake(file('Mietvertrag_Schulz_2021.pdf'), ctx)
    expect(r.as).toBe('document')
    expect(r.kind).toBe('mietvertrag')
    expect(r.place).toEqual({ propertyId: 'p1', unitId: 'u1', tenancyId: 't1', equipmentId: null, damageId: null, workId: null })
  })

  it('ein Bild ohne weiteren Hinweis ist unklar mit Art „Foto“ als Vorschlag (es kann ein Zählerfoto sein)', () => {
    const r = classifyIntake(file('IMG_2025.jpg', 'image/jpeg'), ctx)
    expect(r.as).toBe('unclear')
    expect(r.kind).toBe('foto')
    expect(r.place).toBeNull()
  })

  it('ein Bild mit Art im Namen ist ein Dokument dieser Art', () => {
    expect(classifyIntake(file('Übergabe Küche.jpg', 'image/jpeg'), ctx)).toMatchObject({ as: 'document', kind: 'uebergabeprotokoll' })
  })

  it('Rechnung am Namen erkannt; eine E-Rechnung als XML ist Rechnung', () => {
    expect(classifyIntake(file('Rechnung_4711.pdf'), ctx)).toMatchObject({ as: 'invoice', kind: null })
    expect(classifyIntake(file('Quittung Hausmeister.jpg', 'image/jpeg'), ctx).as).toBe('invoice')
    expect(classifyIntake(file('xrechnung.xml', 'text/xml'), ctx).as).toBe('invoice')
  })

  it('ein PDF ohne Hinweis ist unklar und geht wie bisher zur Auswertung', () => {
    expect(classifyIntake(file('scan0001.pdf'), ctx)).toMatchObject({ as: 'unclear', kind: null })
  })

  it('andere Dateien ohne Hinweis sind Dokumente, die Art bleibt offen', () => {
    expect(classifyIntake(file('Notizen.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), ctx)).toMatchObject({ as: 'document', kind: null })
  })

  it('Pfad nennt die Wohnung: Platz an der Wohnung', () => {
    const r = classifyIntake(file('Übergabe.pdf', 'application/pdf', 'Haus/EG links/Übergabe.pdf'), ctx)
    expect(r.as).toBe('document')
    expect(r.kind).toBe('uebergabeprotokoll')
    expect(r.place).toEqual({ propertyId: 'p1', unitId: 'u1', tenancyId: null, equipmentId: null, damageId: null, workId: null })
    expect(r.folders).toEqual([])
  })

  it('Pfad nennt den Mieter, Unterordner bleiben als Vorschlag für „Ordner übernehmen“', () => {
    const r = classifyIntake(file('Brief.pdf', 'application/pdf', 'Mieter/Weber/Schriftverkehr 2024/Brief.pdf'), ctx)
    expect(r.place?.tenancyId).toBe('t2')
    expect(r.kind).toBe('schreiben')
    // Der gewählte Ordner selbst und der Mieter sind kein eigener Ordner
    expect(r.folders).toEqual(['Schriftverkehr 2024'])
  })

  it('ein früherer Mieter wird auch gefunden; bei zwei Treffern zählt der jüngste Beginn', () => {
    expect(classifyIntake(file('Kündigung Meier.pdf'), ctx).place?.tenancyId).toBe('t-alt')
    const twice = [...tenancies, { id: 't3', unitId: 'u2', tenantName: 'Schulz', start: '2023-01-01', end: null }]
    expect(classifyIntake(file('Kaution Schulz.pdf'), { ...ctx, tenancies: twice }).place?.tenancyId).toBe('t3')
  })

  it('kurze Namensteile und Wörter im Wort zählen nicht', () => {
    const r = classifyIntake(file('Mietvertrag_Schulzenhof.pdf'), ctx)
    expect(r.place).toBeNull()
  })

  it('Datum aus dem Namen, sonst keines', () => {
    expect(classifyIntake(file('Protokoll_2024-05-31.pdf'), ctx).date).toBe('2024-05-31')
    expect(classifyIntake(file('Mietvertrag_Schulz_2021.pdf'), ctx).date).toBeNull()
  })
})

describe('Rumpf und Prüfung der Zeile', () => {
  it('Rumpf: Art, Datum, Titel, Platz oder Ordner', () => {
    const place = { propertyId: 'p1', unitId: 'u1', tenancyId: 't1', equipmentId: null, damageId: null, workId: null }
    expect(asDocumentBody({ kind: 'mietvertrag', date: '2021-02-15', title: 'Mietvertrag Schulz', place, folderId: null }, 'p1'))
      .toEqual({ kind: 'mietvertrag', date: '2021-02-15', title: 'Mietvertrag Schulz', propertyId: 'p1', tenancyId: 't1' })
    expect(asDocumentBody({ kind: 'foto', date: '2025-01-01', title: 'IMG', place: null, folderId: null }, 'p1'))
      .toEqual({ kind: 'foto', date: '2025-01-01', title: 'IMG', propertyId: 'p1' })
    expect(asDocumentBody({ kind: 'foto', date: '2025-01-01', title: 'IMG', place, folderId: 'f1' }, 'p1'))
      .toEqual({ kind: 'foto', date: '2025-01-01', title: 'IMG', folderId: 'f1' })
  })

  it('ohne Art oder Datum ist die Zeile nicht bereit', () => {
    expect(intakeRowProblem({ kind: null, date: '2025-01-01' })).toMatch(/Art/)
    expect(intakeRowProblem({ kind: 'foto', date: '' })).toMatch(/Datum/)
    expect(intakeRowProblem({ kind: 'foto', date: '2025-01-01' })).toBeNull()
  })

  it('Ordnerkette: Schlüssel je Ebene, damit gleiche Pfade denselben Ordner nehmen', () => {
    expect(folderChainOf(['Mieter', 'Schriftverkehr 2024'])).toEqual([
      { key: 'Mieter', name: 'Mieter', parentKey: null },
      { key: 'Mieter/Schriftverkehr 2024', name: 'Schriftverkehr 2024', parentKey: 'Mieter' },
    ])
  })
})

describe('Platz als Auswahl', () => {
  it('Hin und zurück, ohne Platz das gewählte Objekt', async () => {
    const { anchorOfKey, placeKeyOf, placeOptions } = await import('./intakeClassify')
    const place = classifyIntake(file('Mietvertrag_Schulz.pdf'), ctx).place
    expect(placeKeyOf(place)).toBe('t:t1')
    expect(anchorOfKey('t:t1', ctx, 'p1')).toEqual(place)
    expect(anchorOfKey('u:u2', ctx, 'p1')?.unitId).toBe('u2')
    expect(anchorOfKey('', ctx, 'p1')).toEqual({ propertyId: 'p1', unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null })
    expect(placeOptions(ctx).map((o) => o.value)).toEqual(['', 'u:u1', 'u:u2', 't:t-alt', 't:t1', 't:t2'])
    expect(placeOptions(ctx).find((o) => o.value === 't:t-alt')?.label).toBe('EG links: Meier (ab 2015, bis 2020)')
  })
})
