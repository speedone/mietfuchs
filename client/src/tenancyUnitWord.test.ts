// #881, #882: Das Formular „Mietverhältnis“ nennt die Einheit nach ihrer Art statt immer „Wohnung“, ebenso die Heizung,
// die der Mieter selbst betreibt. Ohne gewählte Art bleibt alles wörtlich wie bisher.
import { describe, expect, test } from 'vitest'
import { HEATING_MODEL_LABELS, SELF_SUPPLY_KIND_OPTIONS, SELF_SUPPLY_TENANCY_HINT, documentsOnDelete, overlapQuestion, selfSupplyKindOptions, selfSupplyTenancyHint, tenancyRequired, tenancyUnitWord } from './tenancyModel'
import type { Tenancy, Unit } from './types'

const unit = (id: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: id, areaM2: 50, participates: true, ...patch })
const TODAY = '2026-12-12'

describe('#881: das Wort für die Einheit', () => {
  test('gewählte Einheit: das Wort ihrer Art am Einzug, ohne Art „Wohnung“', () => {
    const units = [unit('w'), unit('g', { kind: 'gewerbe' }), unit('s', { kind: 'stellplatz' }), unit('l', { kind: 'lager' }), unit('x', { kind: 'wohnung' })]
    expect(tenancyUnitWord(units, 'w', '2025-01-01', TODAY).noun).toBe('Wohnung')
    expect(tenancyUnitWord(units, 'x', '2025-01-01', TODAY).noun).toBe('Wohnung')
    expect(tenancyUnitWord(units, 'g', '2025-01-01', TODAY).noun).toBe('Gewerbeeinheit')
    expect(tenancyUnitWord(units, 's', '2025-01-01', TODAY).noun).toBe('Stellplatz')
    expect(tenancyUnitWord(units, 'l', '2025-01-01', TODAY).noun).toBe('Lager')
  })
  test('die Art gilt am Einzug (Umbau), ohne Einzug heute', () => {
    const units = [unit('u', { kind: 'gewerbe', kindChanges: [{ from: '2026-01-01', kind: 'wohnung' }] })]
    expect(tenancyUnitWord(units, 'u', '2025-06-01', TODAY).noun).toBe('Gewerbeeinheit')
    expect(tenancyUnitWord(units, 'u', '2026-06-01', TODAY).noun).toBe('Wohnung')
    expect(tenancyUnitWord(units, 'u', '', TODAY).noun).toBe('Wohnung')
  })
  test('keine gewählt: „Einheit“, sobald das Objekt eine Einheit anderer Art hat, sonst „Wohnung“', () => {
    expect(tenancyUnitWord([unit('w'), unit('g', { kind: 'gewerbe' })], '', '', TODAY).noun).toBe('Einheit')
    expect(tenancyUnitWord([unit('w'), unit('x', { kind: 'wohnung' })], '', '', TODAY).noun).toBe('Wohnung')
    expect(tenancyUnitWord([], '', '', TODAY).noun).toBe('Wohnung')
  })
  test('Pflichtfeld: Meldung nach der Art, ohne Wort wie bisher', () => {
    const form = { tenantName: 'A', unitId: '', start: '2025-06-01', personHistory: [{ persons: '1' }] }
    expect(tenancyRequired(form)).toEqual([{ field: 'unitId', short: 'Wohnung fehlt', text: 'Wohnung: Wählen Sie die Wohnung, die vermietet ist.' }])
    const word = tenancyUnitWord([unit('g', { kind: 'gewerbe' })], '', '', TODAY)
    expect(tenancyRequired(form, undefined, null, word)).toEqual([{ field: 'unitId', short: 'Einheit fehlt', text: 'Einheit: Wählen Sie die Einheit, die vermietet ist.' }])
  })
  test('Überschneidung: in derselben Einheit nach Art, mit passendem Artikel', () => {
    const bestand: Tenancy[] = [{ id: 't1', unitId: 's', tenantName: 'Alt', persons: 0, personHistory: [{ from: '2024-01-01', persons: 0 }], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }]
    const candidate = { unitId: 's', start: '2025-01-01', end: null }
    expect(overlapQuestion(candidate, bestand)?.message).toMatch(/^Dieses Mietverhältnis überschneidet sich in derselben Wohnung mit .*die Nebenkosten der Wohnung voll/)
    const stellplatz = tenancyUnitWord([unit('s', { kind: 'stellplatz' })], 's', '2025-01-01', TODAY)
    expect(overlapQuestion(candidate, bestand, stellplatz)?.message).toMatch(/^Dieses Mietverhältnis überschneidet sich auf demselben Stellplatz mit .*die Nebenkosten des Stellplatzes voll/)
    const lager = tenancyUnitWord([unit('s', { kind: 'lager' })], 's', '2025-01-01', TODAY)
    expect(overlapQuestion(candidate, bestand, lager)?.message).toMatch(/in demselben Lager mit .*die Nebenkosten des Lagers voll/)
  })
  test('Dokumente beim Löschen des Mietverhältnisses: Ordner unter der Einheit nach Art', () => {
    const lager = tenancyUnitWord([unit('l', { kind: 'lager' })], 'l', '2025-01-01', TODAY)
    expect(documentsOnDelete('tenancy', { documents: 1, documentsKeptAnyway: 0 }, lager)?.keep).toBe('1 Dokument bleibt erhalten, im Ordner „Mietverhältnis ab … (gelöscht)“ unter dem Lager.')
    expect(documentsOnDelete('tenancy', { documents: 1, documentsKeptAnyway: 0 })?.keep).toBe('1 Dokument bleibt erhalten, im Ordner „Mietverhältnis ab … (gelöscht)“ unter der Wohnung.')
  })
})

describe('#882: Heizung am Mietverhältnis', () => {
  test('„Mieter heizt selbst“ nennt auch Strom', () => {
    expect(HEATING_MODEL_LABELS.selfSupply).toBe('Mieter heizt selbst (eigener Vertrag für Brennstoff, Wärme oder Strom)')
  })
  test('Heizung in der Einheit nach Art, mit Wärmepumpe', () => {
    expect(SELF_SUPPLY_KIND_OPTIONS.find((o) => o.value === 'perUnit')?.label).toBe('Eine Heizung in der Wohnung, etwa eine Gastherme oder eine Wärmepumpe')
    const gewerbe = tenancyUnitWord([unit('g', { kind: 'gewerbe' })], 'g', '2025-01-01', TODAY)
    expect(selfSupplyKindOptions(gewerbe).find((o) => o.value === 'perUnit')?.label).toBe('Eine Heizung in der Gewerbeeinheit, etwa eine Gastherme oder eine Wärmepumpe')
    const lager = tenancyUnitWord([unit('l', { kind: 'lager' })], 'l', '2025-01-01', TODAY)
    expect(selfSupplyKindOptions(lager).find((o) => o.value === 'perUnit')?.label).toBe('Eine Heizung im Lager, etwa eine Gastherme oder eine Wärmepumpe')
    // Werte und Reihenfolge bleiben, nur die Beschriftung folgt der Art.
    expect(selfSupplyKindOptions(lager).map((o) => o.value)).toEqual(['', 'perUnit', 'central'])
  })
  test('der Satz unter der Auswahl: Strom und Wärmepumpe, Einheit nach Art, keine CO₂-Kosten bei Strom mit Fundstelle', () => {
    expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/^Der Mieter bezieht Brennstoff, Wärme oder Strom über einen eigenen Vertrag, etwa für eine Gastherme oder eine Wärmepumpe in der Wohnung/)
    expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/Heizt der Mieter mit Strom, etwa mit einer Wärmepumpe oder einer Nachtspeicherheizung, sind keine CO₂-Kosten aufzuteilen/)
    expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/\(§ 2 Abs\. 1 und 2 CO2KostAufG, Anlage 1 BEHG\)/)
    // Durchsicht S1: Das Gesetz gilt auch für gelieferte Wärme (§ 2 Abs. 1 Satz 2 CO2KostAufG); der Satz darf es nicht auf
    // Brennstoffe verengen, sonst läse ein Vermieter mit Fernwärme-Mieter, es gelte für ihn nicht.
    expect(SELF_SUPPLY_TENANCY_HINT).not.toMatch(/gilt nur für Brennstoffe/)
    expect(SELF_SUPPLY_TENANCY_HINT).toMatch(/in Brennstoffen nach dem Brennstoffemissionshandelsgesetz und in gelieferter Wärme auf; Strom ist kein solcher Brennstoff/)
    const gewerbe = tenancyUnitWord([unit('g', { kind: 'gewerbe' })], 'g', '2025-01-01', TODAY)
    expect(selfSupplyTenancyHint(gewerbe)).toMatch(/eine Gastherme oder eine Wärmepumpe in der Gewerbeeinheit/)
    expect(selfSupplyTenancyHint(gewerbe)).not.toMatch(/Wohnung/)
  })
})
