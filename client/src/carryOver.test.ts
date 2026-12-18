// „Aus dem Vorjahr übernehmen“ (#141): Die Positionen des Vorjahres werden zur Vorlage, ohne
// Betrag und ohne Beleg. Gespeichert wird nur, was durch dieselbe Prüfung geht wie das Formular.
import { CALENDAR_RULES, calendarPeriod, calendarYearPeriod, contextOf, periodKey, periodOfKey } from '../../shared/period.ts'
import { describe, expect, test } from 'vitest'
import type { CostItem, HeatingPlant, Tenancy, Unit } from './types'
import { alreadyCarried, carryKeyDetails, carryOverBody, carryOverForm, carryOverRows, replaceYear, withCarryAmount, type CarryRow } from './carryOver'

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'p', name: 'EG', areaM2: 50, participates: true },
  { id: 'u2', propertyId: 'p', name: 'OG', areaM2: 70, participates: true },
]
let n = 0
const item = (over: Partial<CostItem> & Pick<CostItem, 'period' | 'category' | 'description'>): CostItem => ({
  id: `k${++n}`, propertyId: 'p', amountCents: 50000, key: 'area', ...over,
})
const rowOf = (rows: CarryRow[], description: string): CarryRow => {
  const r = rows.find((x) => x.source.description === description)
  if (!r) throw new Error(`keine Zeile ${description}`)
  return r
}

describe('Jahreszahl in der Beschreibung', () => {
  test('das Vorjahr als ganzes Wort wird ersetzt, andere Zahlen nicht', () => {
    expect(replaceYear('Grundsteuer 2025', 2025, 2026)).toBe('Grundsteuer 2026')
    expect(replaceYear('Abrechnung 01.01.2025–31.12.2025', 2025, 2026)).toBe('Abrechnung 01.01.2026–31.12.2026')
    expect(replaceYear('Rechnung 120250 vom Mai', 2025, 2026)).toBe('Rechnung 120250 vom Mai')
    expect(replaceYear('Hausgeld 2024/2025', 2025, 2026)).toBe('Hausgeld 2024/2026')
    expect(replaceYear('Wartung Aufzug', 2025, 2026)).toBe('Wartung Aufzug')
  })
})

describe('Vorlagen aus dem Vorjahr', () => {
  const items = [
    item({ period: calendarPeriod(2024), category: 'Grundsteuer', description: 'Grundsteuer 2024' }),
    item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', vendor: 'Stadt', invoiceFile: 'gs.pdf', labor35aCents: 0 }),
    item({ period: calendarPeriod(2025), category: 'Hauswart', description: 'Hauswart', key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 480000 }, labor35aCents: 3000 }),
    item({ period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung ista', key: 'amounts', tenancyAmounts: { t1: 30000 } }),
    item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Müll 2026' }),
    item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Müll 2025', key: 'persons' }),
  ]
  const rows = carryOverRows(items, 2026)

  test('nur das Vorjahr, mit neuer Beschreibung, ohne Betrag, Lohnanteil und Beleg; nichts angehakt', () => {
    expect(rows.map((r) => r.source.description)).toEqual(['Grundsteuer 2025', 'Hauswart', 'Heizung ista', 'Müll 2025'])
    const gs = rowOf(rows, 'Grundsteuer 2025')
    expect(gs).toMatchObject({ description: 'Grundsteuer 2026', vendor: 'Stadt', amount: '', labor35a: '', externalTotalAmount: '', checked: false })
    expect(rows.every((r) => !r.checked)).toBe(true)
  })

  test('schon im Jahr erfasst (gleiche Kostenart und Beschreibung) wird vermerkt', () => {
    expect(rowOf(rows, 'Müll 2025').already).toBe(true)
    expect(rowOf(rows, 'Grundsteuer 2025').already).toBe(false)
  })

  test('Einzelbeträge lassen sich nicht in einer Zeile übernehmen', () => {
    expect(rowOf(rows, 'Heizung ista').inline).toBe(false)
    expect(rowOf(rows, 'Hauswart').inline).toBe(true)
  })

  test('Durchsicht: eine schon erfasste Zeile wird durch einen Betrag nicht angehakt', () => {
    const muell = rowOf(rows, 'Müll 2025')
    expect(withCarryAmount(muell, '400,00', true).checked).toBe(false)
  })

  test('Durchsicht: vereinbarte Anteile mit Summe, Direktzuordnung mit Wohnung', () => {
    const anteile = carryKeyDetails(item({ period: calendarPeriod(2025), category: 'Hauswart', description: 'H', key: 'custom', customShares: { u1: 40, u2: 40 } }), UNITS)
    expect(anteile).toEqual({ text: 'EG: 40 % · OG: 40 % (zusammen 80 %)', warn: true })
    expect(carryKeyDetails(item({ period: calendarPeriod(2025), category: 'Hauswart', description: 'H', key: 'custom', customShares: { u1: 40, u2: 60 } }), UNITS)).toEqual({ text: 'EG: 40 % · OG: 60 %', warn: false })
    expect(carryKeyDetails(item({ period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'S', key: 'direct', directUnitId: 'u2' }), UNITS)).toEqual({ text: 'direkt OG', warn: false })
    expect(carryKeyDetails(item({ period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'S', key: 'direct', directUnitId: null }), UNITS)).toEqual({ text: 'Wohnung fehlt', warn: true })
  })

  test('ein eingetragener Betrag hakt die Zeile an, ein geleerter ab', () => {
    const gs = withCarryAmount(rowOf(rows, 'Grundsteuer 2025'), '610,00')
    expect(gs.checked).toBe(true)
    expect(withCarryAmount(gs, '').checked).toBe(false)
  })

  test('Rumpf: Schlüssel und Angaben des Vorjahres, Betrag des Jahres, kein Beleg', () => {
    const gs = withCarryAmount(rowOf(rows, 'Grundsteuer 2025'), '610,00')
    expect(carryOverBody(gs, UNITS, 2026)).toMatchObject({
      body: { period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer 2026', vendor: 'Stadt', amountCents: 61000, key: 'area', invoiceFile: null },
    })
  })

  test('Betrag fehlt: nicht übernehmbar, mit Grund', () => {
    const r = carryOverBody({ ...rowOf(rows, 'Grundsteuer 2025'), checked: true }, UNITS, 2026)
    expect(r).toEqual({ error: 'Betrag fehlt.' })
  })

  test('Gemeinschaftsabrechnung: Maßstab und Summe mit, die Kosten der Gemeinschaft sind neu einzutragen', () => {
    const hw = withCarryAmount(rowOf(rows, 'Hauswart'), '130,00')
    expect(carryOverBody(hw, UNITS, 2026)).toMatchObject({ error: expect.stringMatching(/Gemeinschaft/) })
    const ok = carryOverBody({ ...hw, externalTotalAmount: '52.000,00' }, UNITS, 2026)
    expect(ok).toMatchObject({ body: { key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 5200000 }, amountCents: 13000 } })
  })

  test('Einzelbeträge: ins Formular, nicht über die Zeile', () => {
    expect(carryOverBody(withCarryAmount(rowOf(rows, 'Heizung ista'), '900,00'), UNITS, 2026)).toMatchObject({ error: expect.stringMatching(/Formular/) })
  })

  test('0 € bleibt keine Kostenposition (#139)', () => {
    expect(carryOverBody(withCarryAmount(rowOf(rows, 'Grundsteuer 2025'), '0'), UNITS, 2026)).toMatchObject({ error: expect.stringMatching(/0 €/) })
  })
})

// Zusammenspiel mit der KI-Erfassung (Befund B): Erst kommt die Rechnung per KI, dann „Aus dem
// Vorjahr übernehmen“. Die KI beschreibt anders als die Vorlage, der Vergleich der Beschreibung
// traf nie, und die Zeile wurde angehakt und doppelt angelegt. Jetzt gilt die gemeinsame Regel
// aus shared/duplicates.ts.
describe('schon erfasst nach der gemeinsamen Regel', () => {
  test('KI-Beschreibung bei gleicher Kostenart: als erfasst erkannt, ein Betrag hakt nicht an', () => {
    const items = [
      item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', vendor: 'Stadt' }),
      item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Abgabenbescheid Stadt Musterstadt Q1–Q4', invoiceFile: 'gs.pdf' }),
    ]
    const row = rowOf(carryOverRows(items, 2026), 'Grundsteuer 2025')
    expect(row.already).toBe(true)
    expect(alreadyCarried(items, row, 2026)).toBe(true)
    expect(withCarryAmount(row, '610,00', row.already).checked).toBe(false)
  })

  test('eine Gutschrift des Vorjahres gilt nicht als erfasst, weil es eine Rechnung derselben Art gibt (rc.1)', () => {
    const items = [
      item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', vendor: 'Stadt' }),
      item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Erstattung Grundsteuer', vendor: 'Stadt', amountCents: -5745 }),
      item({ period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Abgabenbescheid', vendor: 'Stadt', invoiceFile: 'gs.pdf' }),
    ]
    const rows = carryOverRows(items, 2026)
    expect(rowOf(rows, 'Grundsteuer 2025').already).toBe(true)
    expect(rowOf(rows, 'Erstattung Grundsteuer').already).toBe(false)
  })

  test('breite Kostenart mit anderer Beschreibung und anderem Steller: nicht erfasst', () => {
    const items = [
      item({ period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'Wartung Hebeanlage 2025', vendor: 'Pumpen Huber' }),
      item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Reinigung Dachrinne', vendor: 'Dach Maier' }),
    ]
    expect(rowOf(carryOverRows(items, 2026), 'Wartung Hebeanlage 2025').already).toBe(false)
    // derselbe Steller schon: dann ist es wohl dieselbe Wartung
    const same = [items[0]!, item({ period: calendarPeriod(2026), category: 'Sonstige Betriebskosten', description: 'Jahresrechnung', vendor: 'Pumpen Huber GmbH' })]
    expect(rowOf(carryOverRows(same, 2026), 'Wartung Hebeanlage 2025').already).toBe(true)
  })

  test('eine schon übernommene Schwesterposition macht die andere nicht zu „erfasst“', () => {
    const items = [
      item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Restmüll 2025' }),
      item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Biomüll 2025' }),
      item({ period: calendarPeriod(2026), category: 'Müllabfuhr', description: 'Restmüll 2026' }),
    ]
    const rows = carryOverRows(items, 2026)
    expect(rowOf(rows, 'Restmüll 2025').already).toBe(true)
    expect(rowOf(rows, 'Biomüll 2025').already).toBe(false)
  })
})

describe('Nicht umlagefähig mit Einheit für die Steuer (#163)', () => {
  test('die Übernahme behält die Einheit, die die Position für die Steuer betrifft', () => {
    const items = [item({ period: calendarPeriod(2025), category: 'Nicht umlagefähig', description: 'Wartung Therme EG', key: 'direct', directUnitId: 'u1' })]
    const row = withCarryAmount(rowOf(carryOverRows(items, 2026), 'Wartung Therme EG'), '180,00')
    expect(carryOverBody(row, UNITS, 2026)).toMatchObject({ body: { category: 'Nicht umlagefähig', key: 'direct', directUnitId: 'u1' } })
  })
})

test('Mai bis April: die Übernahme verschiebt das Jahr der Zahlung um ein Jahr, sonst lehnte der Server jede Zeile ab (#208)', () => {
  // Ein Zeitraum über zwei Kalenderjahre verlangt das Jahr der Zahlung. Die Liste zeigt das Feld
  // nicht; übernommen wird der Rhythmus der Vorlage: 2024/2025 im Jahr 2025 gezahlt, also
  // 2025/2026 im Jahr 2026.
  const MAI = { startMonth: 5, changes: [] }
  const vorjahr = periodOfKey(MAI, periodKey('2024-05')) ?? expect.unreachable('2024-05')
  const jetzt = periodOfKey(MAI, periodKey('2025-05')) ?? expect.unreachable('2025-05')
  const items = [item({ period: periodKey('2024-05'), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 48000, key: 'area', taxYear: 2025 })]
  const [row] = carryOverRows(items, contextOf(jetzt, vorjahr))
  if (!row) return expect.unreachable('keine Zeile')
  const built = carryOverBody(withCarryAmount(row, '480,00'), UNITS, jetzt)
  if ('error' in built) return expect.unreachable(built.error)
  expect([built.body.period, built.body.taxYear]).toEqual(['2025-05', 2026])
  // Ohne Jahr der Zahlung an der Vorlage (Kalenderjahr) bleibt es leer.
  const [kalender] = carryOverRows([item({ period: calendarPeriod(2024), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 48000, key: 'area' })], 2025)
  if (!kalender) return expect.unreachable('keine Zeile')
  const k = carryOverBody(withCarryAmount(kalender, '480,00'), UNITS, 2025)
  if ('error' in k) return expect.unreachable(k.error)
  expect(k.body.taxYear).toBeNull()
})

test('Direkt nach einem Wechsel: Die Übernahme belegt das Jahr der Zahlung mit dem Startjahr des Ziels vor (Durchsicht von #226, I2)', () => {
  // Die Vorlagen stehen im Rumpf 01.01.–30.04.2025 und tragen kein Jahr der Zahlung; das Ziel
  // 2025/2026 reicht über zwei Kalenderjahre und verlangt eines. Ohne Vorbelegung lehnte der Server
  // jede Zeile ab.
  const RULES = { startMonth: 1, changes: ['2025-05'] }
  const rumpf = periodOfKey(RULES, periodKey('2025-01')) ?? expect.unreachable('2025-01')
  const ziel = periodOfKey(RULES, periodKey('2025-05')) ?? expect.unreachable('2025-05')
  const items = [item({ period: periodKey('2025-01'), category: 'Müllabfuhr', description: 'Müll', amountCents: 10000, key: 'area' })]
  const [row] = carryOverRows(items, contextOf(ziel, rumpf), ziel)
  if (!row) return expect.unreachable('keine Zeile')
  expect(row.taxYear).toBe('2025')
  const built = carryOverBody(withCarryAmount(row, '100,00'), UNITS, ziel)
  if ('error' in built) return expect.unreachable(built.error)
  expect(built.body.taxYear).toBe(2025)
  // Ein verschobenes Jahr außerhalb der Spanne wird in sie geklemmt: 2022/2023 im Jahr 2025
  // gezahlt, drei Zeiträume weiter wäre es 2028, erlaubt sind 2025 bis 2027.
  const MAI = { startMonth: 5, changes: [] }
  const alt = periodOfKey(MAI, periodKey('2022-05')) ?? expect.unreachable('2022-05')
  const neu = periodOfKey(MAI, periodKey('2025-05')) ?? expect.unreachable('2025-05')
  const vorlage = [item({ period: periodKey('2022-05'), category: 'Müllabfuhr', description: 'Müll', amountCents: 10000, key: 'area', taxYear: 2025 })]
  expect(carryOverRows(vorlage, contextOf(neu, alt), neu)[0]?.taxYear).toBe('2027')
  // Liegt das Ziel in einem Kalenderjahr, gibt es keines.
  expect(carryOverRows(vorlage, contextOf(neu, alt), { from: '2025-05-01', to: '2025-12-31' })[0]?.taxYear).toBe('')
})

// Eine Heizposition mit eigener Heizperiode gehört zum Abrechnungszeitraum, in dem ihre Heizperiode
// endet (client/src/costPeriods.ts). Das Vorjahr ist der Zeitraum davor nach derselben Regel, und die
// Übernahme bekommt die Heizperiode derselben Anlage, die im Ziel endet.
describe('Vorjahr mit eigener Heizperiode', () => {
  const plant = (over: Partial<HeatingPlant> = {}): HeatingPlant => ({
    id: 'hp1', propertyId: 'p', name: '', energy: 'gas', supply: 'central', method: 'service', separateSettlement: null,
    devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
    warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: 5, periodChanges: [], separateSpans: [], units: null, newDevicesInstall: null, nonResidential: false, restriction: 'none', districtEtsNew: false, secondPrepaymentCoversWater: false, endsOn: null, replacesPlantId: null, buildingWith: null, takesOverStock: null, hotWater: 'combined', capture: null, areaBasisHeat: 'area', heatPumpInstalledOn: null, heatGeneration: null, heatPumpMajority: null, operatingPowerHandling: null, contracting: false, heatDeliverySince: null, previousSupply: null, switchAnnouncedOn: null, gmodg43InstalledOn: null, emergencyInstall: null, emergencyPriorDuty: null, newBuildingFirstUse: null, buildingApplicationBefore20260513: null, ...over,
  })
  const at2026 = contextOf(calendarYearPeriod(2026), calendarYearPeriod(2025))
  const heizung = (period: string, over: Partial<CostItem> = {}) =>
    item({ period: periodKey(period), category: 'Heizung und Warmwasser', description: 'Messdienst Heizung', key: 'units', heatingPlantId: 'hp1', taxYear: 2025, ...over })

  test('die Heizposition der Heizperiode, die im Vorjahr endet, wird angeboten und landet in der, die im Ziel endet', () => {
    const items = [heizung('2024-05'), item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' })]
    const rows = carryOverRows(items, at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant()] })
    const row = rowOf(rows, 'Messdienst Heizung')
    expect(row.heating).toEqual({ plantId: 'hp1', period: '2025-05' })
    expect([row.inline, row.taxYear, row.already]).toEqual([true, '2026', false])
    const built = carryOverBody({ ...row, amount: '1.200,00' }, UNITS, calendarYearPeriod(2026))
    expect(built).toMatchObject({ body: { period: '2025-05', heatingPlantId: 'hp1', taxYear: 2026, amountCents: 120000 } })
    expect(rowOf(rows, 'Grundsteuer 2025').heating).toBe(null)
    // Ohne die Anlagen sah die Liste die Heizposition gar nicht (Schlüssel '2024-05' ist nicht '2025-01').
    expect(carryOverRows(items, at2026, calendarYearPeriod(2026)).map((r) => r.source.description)).toEqual(['Grundsteuer 2025'])
  })

  test('schon im Ziel erfasst: die Heizposition der Heizperiode, die dort endet', () => {
    const items = [heizung('2024-05'), heizung('2025-05', { description: 'Messdienst Heizung 2025/2026' })]
    const row = rowOf(carryOverRows(items, at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant()] }), 'Messdienst Heizung')
    expect(row.already).toBe(true)
  })

  test('enden im Ziel zwei Heizperioden der Anlage, wird nicht vorbelegt, sondern im Formular gefragt', () => {
    const items = [heizung('2024-05')]
    const row = rowOf(carryOverRows(items, at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant({ periodChanges: ['2027-01'] })] }), 'Messdienst Heizung')
    expect([row.heating, row.inline]).toEqual([null, false])
    expect(carryOverBody({ ...row, amount: '100' }, UNITS, calendarYearPeriod(2026))).toEqual({ error: expect.stringMatching(/Heizperiode.*Formular/) })
  })

  // Durchsicht: Eine Heizposition des Vorjahres ohne Anlage bekäme beim Speichern vom Server still die
  // einzige Anlage des Objekts, deren Heizperiode und ein Jahr der Zahlung (defaultHeatingPlant). Die
  // Zeile sagt das vorher und legt es ausdrücklich so an.
  test('Heizposition ohne Anlage: die Zeile nennt Anlage, Heizperiode und Jahr der Zahlung', () => {
    const ohne = heizung('2025-01', { heatingPlantId: undefined })
    const row = rowOf(carryOverRows([ohne], at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant({ name: 'Keller' })] }), 'Messdienst Heizung')
    expect(row.heating).toEqual({ plantId: 'hp1', period: '2025-05' })
    expect(row.heatingNote).toBe('Wird der Heizanlage „Keller“ zugeordnet: Heizperiode 2025/2026 (01.05.2025–30.04.2026), Jahr der Zahlung 2026.')
    expect(carryOverBody({ ...row, amount: '100' }, UNITS, calendarYearPeriod(2026))).toMatchObject({ body: { period: '2025-05', heatingPlantId: 'hp1', taxYear: 2026 } })
    const gleich = rowOf(carryOverRows([ohne], at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant({ periodStartMonth: null })] }), 'Messdienst Heizung')
    expect([gleich.heating, gleich.heatingNote]).toEqual([null, 'Wird der Heizanlage zugeordnet.'])
    const zwei = rowOf(carryOverRows([ohne], at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant(), plant({ id: 'hp2' })] }), 'Messdienst Heizung')
    expect([zwei.heating, zwei.heatingNote]).toEqual([null, undefined])
  })

  test('ohne eigene Heizperiode wie bisher', () => {
    const items = [heizung('2025-01', { taxYear: undefined })]
    const row = rowOf(carryOverRows(items, at2026, calendarYearPeriod(2026), { rules: CALENDAR_RULES, plants: [plant({ periodStartMonth: null })] }), 'Messdienst Heizung')
    expect(row.heating).toBe(null)
    expect(carryOverBody({ ...row, amount: '100' }, UNITS, calendarYearPeriod(2026))).toMatchObject({ body: { period: '2026-01' } })
  })
})

// Betriebsstrom (Heizung PR 15, #212): Die Kennzeichnung „läuft über den Hauszähler“ ist eine Tatsache der
// Anlage und kommt mit; die Grundlage der Schätzung gilt nur für ihr Jahr, und ein Abzug gehört zu dem
// Betriebsstrom, auf den er zeigt. Käme der Verweis mit, zählte der Abzug des neuen Jahres beim
// Betriebsstrom des Vorjahres, und beim neuen bliebe die Warnung stumm verfehlt.
test('Betriebsstrom: Übernahme behält die Kennzeichnung, nicht die Grundlage und keinen Abzug', () => {
  const bs = item({ period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Betriebsstrom 2025', heatingPart: 'operating', operatingPower: 'included', operatingPowerBasis: 'Pumpe 45 W' })
  const ab = item({ period: calendarPeriod(2025), category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom 2025', amountCents: -14784, operatingPower: 'deduction', operatingPowerItemId: bs.id, operatingPowerBasis: 'Pumpe 45 W' })
  const rows = carryOverRows([bs, ab], 2026)
  const neu = carryOverBody(withCarryAmount(rowOf(rows, 'Betriebsstrom 2025'), '150,00'), UNITS, 2026)
  if ('error' in neu) throw new Error(neu.error)
  expect([neu.body.operatingPower, neu.body.operatingPowerItemId, neu.body.operatingPowerBasis]).toEqual(['included', null, null])
  const abzug = carryOverBody(withCarryAmount(rowOf(rows, 'Abzug Betriebsstrom 2025'), '-150,00'), UNITS, 2026)
  if ('error' in abzug) throw new Error(abzug.error)
  expect([abzug.body.operatingPower, abzug.body.operatingPowerItemId, abzug.body.operatingPowerBasis]).toEqual([null, null, null])
})

test('Die Übernahme aus dem Vorjahr nimmt kein Zahlungsdatum mit (#255 PR 3, T12)', () => {
  const [row] = carryOverRows([item({ period: calendarPeriod(2024), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 48000, key: 'area', paidOn: '2025-02-15' })], 2025)
  if (!row) return expect.unreachable('keine Zeile')
  const built = carryOverBody(withCarryAmount(row, '480,00'), UNITS, 2025)
  if ('error' in built) return expect.unreachable(built.error)
  expect(built.body.paidOn).toBeNull()
})

// § 82b EStDV (#262, E-9): Die Wahl gilt je Aufwand; die Übernahme ist ein neuer Aufwand und wird nicht verteilt.
test('Die Übernahme aus dem Vorjahr nimmt keine Verteilung mit (#262)', () => {
  const [row] = carryOverRows([item({ period: calendarPeriod(2024), category: 'Nicht umlagefähig', description: 'Dachrinne', amountCents: 480000, key: 'area', spreadYears: 3 })], 2025)
  if (!row) return expect.unreachable('keine Zeile')
  const built = carryOverBody(withCarryAmount(row, '4.800,00'), UNITS, 2025)
  if ('error' in built) return expect.unreachable(built.error)
  expect(built.body.spreadYears).toBeNull()
})

describe('Mieterwechsel beim Übernehmen (#258)', () => {
  const TENANCIES = [
    { id: 't1', unitId: 'u1', tenantName: 'Max Muster', start: '2020-01-01', end: '2025-12-31' },
    { id: 't1b', unitId: 'u1', tenantName: 'Lea Schneider', start: '2026-01-01', end: null },
    { id: 't2', unitId: 'u2', tenantName: 'Ida Roth', start: '2020-01-01', end: null },
  ] as Tenancy[]
  const people = { units: UNITS, tenancies: TENANCIES }
  const src = (over: Partial<CostItem> = {}) => item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', notAgreedTenancyIds: ['t1', 't2'], ...over })
  const rowsFor = (s: CostItem) => carryOverRows([s], 2026, calendarYearPeriod(2026), undefined, people)

  test('neuer Mieter in derselben Wohnung wird gefragt, unverändertes Mietverhältnis bleibt', () => {
    const [row] = rowsFor(src())
    expect(row.newTenants).toEqual([{ unitId: 'u1', unitName: 'EG', tenancyId: 't1b', tenantName: 'Lea Schneider', ask: 'contract', answer: null }])
    expect(carryOverForm(row).notAgreed).toEqual(['t2'])
  })

  test('Antwort Nein übernimmt den neuen Mieter in die Liste, Ja nicht', () => {
    const [row] = rowsFor(src())
    const no = { ...row, newTenants: row.newTenants.map((n) => ({ ...n, answer: false })) }
    expect(carryOverForm(no).notAgreed).toEqual(['t2', 't1b'])
    const yes = { ...row, newTenants: row.newTenants.map((n) => ({ ...n, answer: true })) }
    expect(carryOverForm(yes).notAgreed).toEqual(['t2'])
  })

  test('Rumpf: ohne Antwort weder alter noch neuer Mieter, mit Nein der neue', () => {
    const [row] = rowsFor(src())
    const ready = { ...row, amount: '100' }
    const none = carryOverBody(ready, UNITS, calendarYearPeriod(2026), TENANCIES)
    expect(none).toMatchObject({ body: { notAgreedTenancyIds: ['t2'] } })
    const no = carryOverBody({ ...ready, newTenants: ready.newTenants.map((n) => ({ ...n, answer: false })) }, UNITS, calendarYearPeriod(2026), TENANCIES)
    expect(no).toMatchObject({ body: { notAgreedTenancyIds: expect.arrayContaining(['t2', 't1b']) } })
  })

  test('Sonstige: fragt nach „genannt“; Ja kommt in named, Nein in notAgreed', () => {
    const [row] = rowsFor(src({ category: 'Sonstige Betriebskosten', notAgreedTenancyIds: undefined, namedTenancyIds: ['t1'] }))
    expect(row.newTenants).toMatchObject([{ tenancyId: 't1b', ask: 'named', answer: null }])
    expect(carryOverForm(row).named).toEqual([])
    expect(carryOverForm({ ...row, newTenants: [{ ...row.newTenants[0], answer: true }] }).named).toEqual(['t1b'])
    expect(carryOverForm({ ...row, newTenants: [{ ...row.newTenants[0], answer: false }] }).notAgreed).toEqual(['t1b'])
  })

  test('ein Mietverhältnis ohne Nachfolger fällt weg, ohne Frage', () => {
    const [row] = carryOverRows([src({ notAgreedTenancyIds: ['t1'] })], 2026, calendarYearPeriod(2026), undefined, { units: UNITS, tenancies: TENANCIES.filter((t) => t.id !== 't1b') })
    expect(row.newTenants).toEqual([])
    expect(carryOverForm(row).notAgreed).toEqual([])
  })

  test('Wechsel mitten im Zeitraum: altes Mietverhältnis bleibt, das neue wird gefragt', () => {
    const mid = [{ ...TENANCIES[0], end: '2026-06-30' }, { ...TENANCIES[1], start: '2026-07-01' }, TENANCIES[2]] as Tenancy[]
    const [row] = carryOverRows([src()], 2026, calendarYearPeriod(2026), undefined, { units: UNITS, tenancies: mid })
    expect(row.newTenants).toMatchObject([{ tenancyId: 't1b', ask: 'contract', answer: null }])
    expect(carryOverForm(row).notAgreed).toEqual(['t1', 't2'])
  })

  test('noch nicht geladene Mietverhältnisse: die Kennungen bleiben', () => {
    const [row] = carryOverRows([src()], 2026, calendarYearPeriod(2026), undefined, { units: UNITS, tenancies: [] })
    expect(row.newTenants).toEqual([])
    expect(carryOverForm(row).notAgreed).toEqual(['t1', 't2'])
  })

  test('dieselbe Kennung steht nie in beiden Listen', () => {
    const [row] = rowsFor(src({ category: 'Sonstige Betriebskosten', notAgreedTenancyIds: ['t2'], namedTenancyIds: ['t1', 't2'] }))
    const form = carryOverForm({ ...row, newTenants: row.newTenants.map((n) => ({ ...n, answer: true })) })
    expect(form.notAgreed).toEqual(['t2'])
    expect(form.named.filter((id) => form.notAgreed.includes(id))).toEqual([])
    expect(form.named).toEqual(['t1b'])
  })

  // Durchsicht K3 (#801): Die Vereinbarung zum Schlüssel nach Geräten gilt je Mietvertrag; ein neuer Mieter derselben Wohnung
  // wird gefragt, ein ausgezogener fällt weg. Ein Nein heißt nur „nicht vereinbart“, nicht „trägt nicht“.
  test('Schlüssel nach Geräten: neuer Mieter wird nach der Vereinbarung gefragt, Ja nimmt ihn auf, Nein lässt ihn tragen', () => {
    const devices = src({ category: 'Sonstige Betriebskosten', key: 'devices', deviceKind: 'smokeAlarm', notAgreedTenancyIds: undefined, keyAgreedTenancyIds: ['t1', 't2'] })
    const [row] = rowsFor(devices)
    expect(row.newTenants).toMatchObject([{ tenancyId: 't1b', ask: 'keyAgreed', answer: null }])
    expect(carryOverForm(row).keyAgreed).toEqual(['t2'])
    const yes = carryOverForm({ ...row, newTenants: [{ ...row.newTenants[0], answer: true }] })
    expect(yes.keyAgreed).toEqual(['t2', 't1b'])
    const no = carryOverForm({ ...row, newTenants: [{ ...row.newTenants[0], answer: false }] })
    expect(no.keyAgreed).toEqual(['t2'])
    expect(no.notAgreed).toEqual([])
    const built = carryOverBody({ ...row, amount: '60', newTenants: [{ ...row.newTenants[0], answer: true }] }, UNITS, calendarYearPeriod(2026), TENANCIES)
    expect(built).toMatchObject({ body: { keyAgreedTenancyIds: expect.arrayContaining(['t2', 't1b']) } })
  })
})

// #98: Bezugszähler und Rest sind eine Angabe über das Haus wie der Schlüssel, keine Zahl des Jahres; die Übernahme
// trägt sie mit, sonst verteilte das neue Jahr den Allgemeinverbrauch still wieder wie ohne Angabe.
test('Aus dem Vorjahr übernehmen: Bezugszähler und Rest kommen mit (#98)', () => {
  const rest = { referenceMeterId: 'wg', behindMeterIds: ['w1'], key: 'area' as const, unitIds: null, subMeters: [{ meterId: 'garten', target: 'excluded' as const }] }
  const items = [item({ period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser 2025', key: 'meter', meterType: 'kaltwasser', meterRest: rest })]
  const row = rowOf(carryOverRows(items, 2026), 'Wasser 2025')
  expect(carryOverForm(row).meterRest).toEqual(rest)
  expect(carryOverBody(withCarryAmount(row, '480,00'), UNITS, 2026)).toMatchObject({ body: { key: 'meter', meterType: 'kaltwasser', meterRest: rest } })
})

// #830, Durchsicht M2: Die Markierung „vom Mieter als Hauswart erledigt“ gehört zur Rechnung und kommt mit.
describe('Vom Mieter als Hauswart erledigt', () => {
  test('die Markierung kommt mit, eine Position ohne sie bleibt ohne', () => {
    const rows = carryOverRows([
      item({ period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Garten 2025', doneByCaretaker: true }),
      item({ period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Baumschnitt Firma' }),
    ], 2026)
    const garten = withCarryAmount(rowOf(rows, 'Garten 2025'), '100,00')
    expect(carryOverBody(garten, UNITS, 2026)).toMatchObject({ body: { doneByCaretaker: true } })
    const baum = withCarryAmount(rowOf(rows, 'Baumschnitt Firma'), '300,00')
    expect(carryOverBody(baum, UNITS, 2026)).toMatchObject({ body: { doneByCaretaker: false } })
  })
})

// Umsatzsteuer (#316, Plan S1-4.3): Steuer, Aufstellung je Satz und Rechnungsdatum gehören zur einen Rechnung; die
// Übernahme ins nächste Jahr setzt sie nicht und schickt sie nicht mit.
test('Vorjahr übernimmt die Steuer nicht', () => {
  const items = [item({ period: calendarPeriod(2025), category: 'Hauswart', description: 'Hauswart 2025', amountCents: 238000, key: 'area', inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: true, netCents: 200000, vatCents: 38000 }], invoiceDate: '2025-03-01' })]
  const [row] = carryOverRows(items, 2026)
  if (!row) return expect.unreachable('keine Zeile')
  const form = carryOverForm(row)
  expect(form.inputVat?.choice ?? '').toBe('')
  expect(form.inputVat?.invoiceDate ?? '').toBe('')
  const built = carryOverBody(withCarryAmount(row, '2.380,00'), UNITS, 2026)
  if ('error' in built) return expect.unreachable(built.error)
  expect(['inputVatCents', 'inputVatByRate', 'invoiceDate'].filter((k) => k in built.body)).toEqual([])
})

// Notiz an der Kostenposition (#703): Sie ist die Gedächtnisstütze für das nächste Jahr („wie wird das gebucht?“) und kommt
// deshalb mit der Übernahme mit, anders als Betrag, Beleg und Zahlungsdatum.
test('#703: die Notiz der Vorlage kommt ins Formular und in den Rumpf der Übernahme', () => {
  const source = item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', note: 'Bescheid kommt im März, 2/3 Haus A' })
  const [row] = carryOverRows([source], 2026)
  if (!row) return expect.unreachable('keine Zeile')
  expect(carryOverForm(row).note).toBe('Bescheid kommt im März, 2/3 Haus A')
  const built = carryOverBody(withCarryAmount(row, '490,00'), UNITS, 2026)
  if ('error' in built) return expect.unreachable(built.error)
  expect(built.body.note).toBe('Bescheid kommt im März, 2/3 Haus A')
  const [without] = carryOverRows([item({ period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025' })], 2026)
  if (!without) return expect.unreachable('keine Zeile')
  const plain = carryOverBody(withCarryAmount(without, '490,00'), UNITS, 2026)
  if ('error' in plain) return expect.unreachable(plain.error)
  expect(plain.body.note).toBeNull()
})

// Vorwegabzug für Gewerbe (#1015): Ein Prozentsatz gilt weiter wie der Schlüssel; ein fester Betrag gehört zur einen
// Rechnung, die Übernahme geht dann über das Formular, das die Art behält und den Betrag leer lässt.
test('#1015: Prozentsatz kommt mit, fester Betrag nur über das Formular mit leerem Betrag', () => {
  const pct = item({ period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Müll', commercialShare: { mode: 'percent', basisPoints: 3000 } })
  const fixed = item({ period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Garten', commercialShare: { mode: 'amount', amountCents: 10000 } })
  const rows = carryOverRows([pct, fixed], 2026)
  const built = carryOverBody(withCarryAmount(rowOf(rows, 'Müll'), '900,00'), UNITS, 2026)
  if ('error' in built) return expect.unreachable(built.error)
  expect(built.body.commercialShare).toEqual({ mode: 'percent', basisPoints: 3000 })
  const row = rowOf(rows, 'Garten')
  expect(row.formReason).toMatch(/Vorwegabzugs für Gewerbe/)
  expect(row.inline).toBe(false)
  expect(carryOverForm(row)).toMatchObject({ commercialMode: 'amount', commercialValue: '' })
})
