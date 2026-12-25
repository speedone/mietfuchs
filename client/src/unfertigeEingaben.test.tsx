// @vitest-environment jsdom
// Unfertige und krumme Tage in der Oberfläche (#1343): Die gemeinsame Zeitlogik (shared/time) wirft bei einem Text, der
// kein Tag ist. Ein Formular bekommt solche Texte ständig: Beim Tippen meldet der Browser „0002-01-01“ und
// „0202-12-31“, ein alter Bestand trägt „2020-1-5“ oder den Monat 13, und genau dort soll man es berichtigen können.
// Jede Stelle der Oberfläche, die damit rechnet, liefert dann „nichts“ (`readableOr` in shared/time/day.ts) und stürzt nicht ab.
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { Tenancy, Unit } from './types'
import SmallRepairField from './components/SmallRepairField'
import { smallRepairPreview } from './smallRepairForm'
import { partialMonthNote } from './tenancyModel'
import { caretakerTenancies } from './costForm'
import { transferLead } from './despiteErrors'
import { selfUnitsWithoutPersons } from './cockpitChecks'
import { depositRates } from '../../shared/depositRates.ts'
import { archiveQuestion } from '../../shared/archive.ts'
import { rentedWithin as rentedShared, tenancyRentedWithin } from '../../shared/unitUsage.ts'
import { rentedWithin, selfUsedWithin } from './usageWithin'
import { readableOr } from '../../shared/time/day.ts'
import { calendarYearPeriod } from '../../shared/period.ts'

vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), api: vi.fn(() => new Promise(() => {})) }))

// Was ein Datumsfeld beim Tippen meldet, und was in einem alten Bestand stehen kann.
const PARTIAL = ['0002-01-01', '0202-12-31', '', '2025-13-01', '2025-00-10', '2020-1-5', '31.12.2025', 'Frühjahr']
// Die ersten beiden gibt es, nur meint sie niemand. Der Rest ist kein Tag, auch der Monat 13 und der Monat 0 nicht
// (#1374: Überlauf nur bei möglichem Tag und Monat); dort gibt es „nichts“.
const UNREADABLE = ['', '2025-13-01', '2025-00-10', '2020-1-5', '31.12.2025', 'Frühjahr']
const tenancy = (over: Partial<Tenancy> = {}): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
  smallRepair: { perRepairCents: 10000, yearCents: 15000, yearPercentTenths: 80, yearBasis: 'cold' }, depositCents: 150000, ...over,
})
const unit: Unit = { id: 'u1', propertyId: 'p', name: 'EG', areaM2: 50, participates: true }
const year = calendarYearPeriod(2025)

describe('Unfertige Tage: Die Oberfläche rechnet nicht und stürzt nicht ab', () => {
  it('Kleinreparatur: Vorschau beim Tippen des Reparaturtags und bei krummem Einzug', () => {
    for (const repairedOn of PARTIAL) {
      expect(() => smallRepairPreview({ tenancyId: 't1', repairedOn }, null, 5000, 'Wasserhahn', tenancy(), undefined), repairedOn).not.toThrow()
      expect(() => render(<SmallRepairField category="Nicht umlagefähig" value={{ tenancyId: 't1', repairedOn }} onChange={() => {}} units={[unit]} tenancies={[tenancy()]} propertyId="p" itemId={null} amount="50,00" description="Wasserhahn" />), repairedOn).not.toThrow()
    }
    // Ein Tag, den es gibt, in einem Jahr mitten im Tippen: gerechnet wird trotzdem ohne Fehler.
    expect(smallRepairPreview({ tenancyId: 't1', repairedOn: '2025-06-01' }, null, 5000, 'Wasserhahn', tenancy(), undefined)?.line.tenantCents).toBe(5000)
    // Lesbar krumm gespeichert (#1374): gerechnet wird mit dem gelesenen Tag wie auf dem Server.
    const clean = smallRepairPreview({ tenancyId: 't1', repairedOn: '2025-06-01' }, null, 5000, 'Wasserhahn', tenancy({ start: '2020-01-05', end: '2025-12-31' }), undefined)
    expect(clean?.yearLimitCents).toBe(15000)
    expect(smallRepairPreview({ tenancyId: 't1', repairedOn: '2025-06-01' }, null, 5000, 'Wasserhahn', tenancy({ start: '2020-1-5', end: '31.12.2025' }), undefined)).toEqual(clean)
    // Mitten im Tippen meldet das Feld das Jahr 202: Die Reparatur läge vor dem Einzug, der Server lehnte sie ab. Keine
    // Vorschau statt „Anteil 0,00 €“; ebenso nach dem Auszug.
    for (const repairedOn of ['0002-01-01', '0202-12-31', '2023-12-31', '2026-01-01']) {
      expect(smallRepairPreview({ tenancyId: 't1', repairedOn }, null, 5000, 'Wasserhahn', tenancy({ end: '2025-12-31' }), undefined), repairedOn).toBeNull()
    }
    for (const start of ['', '2025-13-01', '2025-00-10', 'Frühjahr']) {
      expect(smallRepairPreview({ tenancyId: 't1', repairedOn: '2025-06-01' }, null, 5000, 'Wasserhahn', tenancy({ start }), undefined), start).toBeNull()
      expect(() => render(<SmallRepairField category="Nicht umlagefähig" value={{ tenancyId: 't1', repairedOn: '2025-06-01' }} onChange={() => {}} units={[unit]} tenancies={[tenancy({ start })]} propertyId="p" itemId={null} amount="50,00" description="Wasserhahn" />), start).not.toThrow()
    }
  })

  it('Mietverhältnis: der Satz zum angebrochenen Monat', () => {
    const rows = [{ from: '01.2025', amount: '500' }]
    for (const day of PARTIAL) expect(() => partialMonthNote(rows, day, '', 'baseRent'), `Einzug ${day}`).not.toThrow()
    for (const day of UNREADABLE) {
      expect(partialMonthNote(rows, day, '', 'baseRent'), `Einzug ${day}`).toBeNull()
      expect(() => partialMonthNote(rows, '2025-01-15', day, 'baseRent'), `Auszug ${day}`).not.toThrow()
    }
    expect(partialMonthNote(rows, '2025-01-15', '', 'baseRent')).toMatch(/17 von 31 Tagen/)
  })

  it('Kostenformular, Cockpit, Vertrag: Fragen an gespeicherte Mietverhältnisse und Zeiträume', () => {
    for (const day of PARTIAL) {
      expect(() => caretakerTenancies({ category: 'Gartenpflege' }, [unit], [tenancy({ start: day, caretakerTasks: [{ task: 'Gartenpflege', from: '2025-01' }] })], year), day).not.toThrow()
      expect(() => [tenancyRentedWithin(unit, { start: day, end: null }, year.from, year.to), rentedWithin(unit, day, year.to), selfUsedWithin(unit, year.from, day)], day).not.toThrow()
      expect(() => selfUnitsWithoutPersons([unit], 'u1', day, year.to), day).not.toThrow()
    }
    for (const day of UNREADABLE) {
      expect(caretakerTenancies({ category: 'Gartenpflege' }, [unit], [tenancy({ start: day, caretakerTasks: [{ task: 'Gartenpflege', from: '2025-01' }] })], year), day).toEqual([])
      expect(tenancyRentedWithin(unit, { start: day, end: null }, year.from, year.to), day).toBe(false)
      expect(rentedWithin(unit, day, year.to), day).toBe(false)
      expect(selfUsedWithin({ ...unit, participates: false, selfUsed: true }, year.from, day), day).toBe(false)
    }
    expect(rentedWithin(unit, year.from, year.to)).toBe(true)
    // Die gemeinsame Funktion wirft: Der Server soll nie still „nein“ rechnen. Und keine Datei der Oberfläche holt sie
    // sich an usageWithin.ts vorbei.
    expect(() => rentedShared(unit, year.from, '2025-13-01')).toThrow(RangeError)
    const direct = Object.entries(import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)
      .filter(([file, source]) => !/\.test\.tsx?$/.test(file) && file !== './usageWithin.ts' && /import \{[^}]*\b(rentedWithin|selfUsedWithin)\b[^}]*\} from '[./]*shared\/unitUsage\.ts'/.test(source)).map(([file]) => file)
    expect(direct).toEqual([])
  })

  it('Verkauf und Kaution: krummer Tag am Objekt oder Einzug', () => {
    for (const day of PARTIAL) {
      expect(() => transferLead([{ code: 'prepayment.transfer', level: 'hint', title: '', text: '' }], { archivedOn: day, archiveReason: 'verkauft', state: null }, '2025'), day).not.toThrow()
      expect(() => readableOr(() => archiveQuestion({ archivedOn: day, archiveReason: 'verkauft', spreadOpen: false, state: null }), null), day).not.toThrow()
      expect(() => readableOr(() => depositRates(tenancy({ start: day }), [], null, null, '2025-06-01'), null), day).not.toThrow()
    }
  })

  it('`readableOr` fängt nur den unlesbaren Tag, jeden anderen Fehler nicht', () => {
    expect(() => readableOr(() => { throw new Error('anderes') }, 0)).toThrow('anderes')
    expect(() => readableOr(() => { throw new RangeError('Im Monat 2025-01 besteht das Mietverhältnis nicht.') }, 0)).toThrow(/besteht/)
  })
})
