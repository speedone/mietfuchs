import { describe, expect, test } from 'vitest'
import { caretakerTenancies, doneByCaretakerHint, showsDoneByCaretaker } from './costForm'
import type { Tenancy } from './types'
import { settleSelfKey, takePendingSelfKey, type PendingSelfKey, type SelfKeyMemo } from './costForm'
import { amountsVatKeyHint, showsAmountsVat } from './costForm'
import { OPERATING_PART_LABEL, OPERATING_POWER_KEPT } from '../../shared/operatingPower.ts'
import { categoryChoices, costNoteCount, costNoteProblems } from './costForm'
import { CATEGORIES } from './types'
import { GEWERBE_ONLY_CATEGORY } from '../../shared/categories.ts'
import { HEATING_PART_OPTIONS, deductionTaxYear, generalChoices, withGeneralChoice, deductionChoiceOf, deductionChoices, itemToForm as itemToFormOf, OPERATING_POWER_OPTIONS, showsDeductionLink, showsOperatingPower, withDeductionChoice, withOperatingPower, buildCostItemBody as buildBody } from './costForm'
import type { CostItem as CostItemOf } from './types'
import { calendarPeriod, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { serviceHomeOf } from './costForm'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import type { BillingPeriod, PeriodRules } from '../../shared/types.ts'
const periodOf = (rules: PeriodRules, key: string): BillingPeriod => periodOfKey(rules, periodKey(key)) ?? (() => { throw new Error(`kein Zeitraum ${key}`) })()
import { COST_NOTE_MAX, euro } from '../../shared/costItem.ts'
import type { CostKey, Meter, MeterRest, MeterType, SplitPreviewPart, Unit } from './types'
import { KEY_LABELS, matchCategory } from './types'
import { CHIMNEY_SWEEP_QUESTION, chimneySweepPlants, chimneySweepQuestion, toCentralHeating } from './costForm'
import {
  EMPTY_ITEM_FORM,
  needsSplitCheck,
  splitDecision,
  showsTaxYear,
  taxYearOptions,
  sameCostOf,
  amountProblem,
  buildCostItemBody,
  costKeyOptions,
  heatingTargetOptions,
  customSharesSumText,
  itemToForm,
  meterTypeOptions,
  costMeterTypeText,
  costMeterTypeHint,
  suggestedKey,
  waterMeterHint,
  amountsSumText, AMOUNTS_FEE_HELP, AMOUNTS_HELP, showsAmountsFeeHelp, smokeDetectorHint, descriptionHint, interestOnlyDescription,
  externalHint,
  externalMismatch,
  othersOfSourceCents,
  formPartOf,
  tenanciesForAmounts,
  categoryNotice,
  selfAmountUnits,
  externalTotalLabel,
  keyListText,
  showsKeyFields,
  showsTaxUnitField,
  taxScopeOf,
  TAX_SCOPE_SOME,
  toggleTaxUnit,
  withTaxUnit,
  withKey,
  withCategory,
  withLateContext,
  keepPaidOnYear,
  droppedPaidOnText,
  showsPaidOn,
  showsSpread,
  keepSpread,
  droppedSpreadText,
  spreadPreview,
  spreadChange,
  spreadDeleteText,
  spreadOptions,
  type ItemForm,
  costMeterTypes,
  showsMeterRest,
  withMeterRestKey,
  meterRestKeyOptions,
  meterRestChoices,
  withReference,
  toggleBehind,
  toggleRestUnit,
  withMeterRestType,
  keepMeterRest,
  meterRestDroppedText,
  subTargetOptions,
  subTargetValue,
  withSubTarget,
  meterRestChoiceOf,
  subGroupUnits,
  toggleSubUnit,
  restUnitChoices,
  showsRoomSplit,
  ROOM_SPLIT_OPTIONS,
  recipientUnits,
  namedRecipients,
} from './costForm'

const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ propertyId: 'objekt-1',
  id, name: id.toUpperCase(), areaM2: 50, participates: true, ...extra,
})
const UNITS = [unit('u1'), unit('u2')]
const form = (patch: Partial<ItemForm> = {}): ItemForm => ({
  ...EMPTY_ITEM_FORM, description: 'Test', amount: '100,00', ...patch,
})

// Der Kern von Issue #6: Ein Select zeigt den ersten Eintrag an, wenn sein Wert nicht in der
// Optionsliste steht - der State bleibt dabei unverändert. Gespeichert wird dann etwas
// anderes als das, was der Nutzer sieht. Diese Invariante schließt das für beide Selects aus.
describe('Auswahllisten enthalten immer den gewählten Wert', () => {
  const ALL_TYPES: (MeterType | '')[] = ['', 'kaltwasser', 'strom', 'waerme', 'sonstig']
  const AVAILABLE: MeterType[][] = [[], ['sonstig'], ['kaltwasser'], ['strom', 'waerme'], ['kaltwasser', 'sonstig']]

  test('Zählertyp: jeder Formularwert steht in der angebotenen Liste', () => {
    for (const available of AVAILABLE) {
      for (const chosen of ALL_TYPES) {
        // '' entspricht der Option „Bitte wählen", die das Formular immer anbietet
        const options: (MeterType | '')[] = ['', ...meterTypeOptions(available, chosen)]
        expect(options, `vorhanden=${available} gewählt=${chosen}`).toContain(chosen)
      }
    }
  })

  test('Umlageschlüssel: jeder Formularwert steht in der angebotenen Liste', () => {
    for (const available of AVAILABLE) {
      for (const chosen of Object.keys(KEY_LABELS) as CostKey[]) {
        expect(costKeyOptions(available, chosen), `vorhanden=${available} gewählt=${chosen}`).toContain(chosen)
      }
    }
  })

  test('Verbrauchsschlüssel wird ohne Wohnungszähler nicht angeboten', () => {
    expect(costKeyOptions([], 'area')).not.toContain('meter')
    expect(costKeyOptions(['sonstig'], 'area')).toContain('meter')
  })

  test('Ein leeres Formular hat keinen vorbelegten Zählertyp', () => {
    // Genau diese Vorbelegung war der Fehler: „kaltwasser" ohne passenden Zähler.
    expect(EMPTY_ITEM_FORM.meterType).toBe('')
  })

  test('Heizkostenverteiler stehen als Zählertyp nicht zur Wahl, Warmwasser schon (Heizung PR 4)', () => {
    expect(costMeterTypes([{ type: 'hkv', unitId: 'u1' }, { type: 'warmwasser', unitId: 'u1' }, { type: 'kaltwasser', unitId: null }])).toEqual(['warmwasser'])
    expect(costMeterTypes([{ type: 'hkv', unitId: 'u1' }])).toEqual([])
  })
})

describe('Validierung', () => {
  test('Verbrauchsumlage ohne Zählertyp wird abgelehnt', () => {
    const r = buildCostItemBody(form({ key: 'meter' }), UNITS, 2025)
    expect(r).toEqual({ error: 'Bei Verbrauchsumlage bitte einen Zählertyp wählen.' })
  })

  test('Direktzuordnung ohne Wohnung wird abgelehnt', () => {
    const r = buildCostItemBody(form({ key: 'direct' }), UNITS, 2025)
    expect(r).toHaveProperty('error')
  })

  test('Betrag und Beschreibung sind Pflicht', () => {
    expect(buildBody(form({ description: '  ' }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ amount: 'abc' }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ amount: '0' }), UNITS, 2025)).toHaveProperty('error')
  })

  test('§35a-Lohnanteil darf den Gesamtbetrag nicht übersteigen', () => {
    expect(buildCostItemBody(form({ labor35a: '150,00' }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ labor35a: '40,00' }), UNITS, 2025)).toHaveProperty('body')
  })

  test('Gutschrift (#139): ein negativer Betrag wird angenommen, mit „-“ und mit typografischem „−“', () => {
    for (const amount of ['-54,00', '-54', '−54,00', '− 54,00']) {
      const r = buildCostItemBody(form({ amount }), UNITS, 2025)
      expect(r, amount).toHaveProperty('body')
      expect((r as { body: Record<string, unknown> }).body.amountCents, amount).toBe(-5400)
    }
  })

  test('Betrag (#139): die Meldung nennt den Grund', () => {
    expect(buildCostItemBody(form({ description: '  ' }), UNITS, 2025)).toEqual({ error: 'Bitte eine Beschreibung angeben.' })
    expect((buildCostItemBody(form({ amount: '0' }), UNITS, 2025) as { error: string }).error).toMatch(/0 €/)
    expect((buildCostItemBody(form({ amount: '0,00' }), UNITS, 2025) as { error: string }).error).toMatch(/0 €/)
    expect((buildCostItemBody(form({ amount: '' }), UNITS, 2025) as { error: string }).error).toMatch(/Betrag/)
    expect((buildCostItemBody(form({ amount: 'abc' }), UNITS, 2025) as { error: string }).error).toMatch(/Gutschrift mit Minus/)
  })

  test('Gutschrift (#139): kein §35a-Lohnanteil, und die Meldung sagt warum', () => {
    // Bescheinigt werden nach § 35a EStG gezahlte Lohnkosten. Die Berechnung bescheinigte bei
    // einer Gutschrift ohnehin nichts (calc.ts warnt), die Steuerübersicht zählte den Lohnanteil
    // aber mit. Deshalb schon beim Erfassen ablehnen.
    const r = buildCostItemBody(form({ amount: '-54,00', labor35a: '10,00' }), UNITS, 2025)
    expect(r).toEqual({ error: 'Bei einer Gutschrift gibt es keinen §35a-Lohnanteil. Bitte das Feld leer lassen.' })
    expect(buildCostItemBody(form({ amount: '-54,00', labor35a: '0' }), UNITS, 2025)).toHaveProperty('body')
  })

  test('Gutschrift (#139): nicht nach Einzelbeträgen', () => {
    const r = buildCostItemBody(form({ amount: '-54,00', key: 'amounts' }), UNITS, 2025)
    expect(r).toEqual({ error: 'Bei einer Gutschrift sind Einzelbeträge nicht möglich; verteilen Sie sie bitte nach einem anderen Schlüssel.' })
  })

  test('amountProblem: an einer Zuführung zur Erhaltungsrücklage gibt es keinen §35a-Lohnanteil (#143)', () => {
    expect(amountProblem(90000, 20000, 'Zuführung Erhaltungsrücklage')).toMatch(/Erhaltungsrücklage/)
    expect(amountProblem(90000, 0, 'Zuführung Erhaltungsrücklage')).toBeNull()
    expect(amountProblem(90000, 20000, 'Gartenpflege')).toBeNull()
    expect(buildCostItemBody(form({ category: 'Zuführung Erhaltungsrücklage', amount: '900,00', labor35a: '200,00' }), UNITS, 2025)).toHaveProperty('error')
  })

  test('amountProblem (#139): dieselbe Prüfung wie das Formular, für übernommene Positionen', () => {
    expect(amountProblem(-5400, 0)).toBeNull()
    expect(amountProblem(10000, 4000)).toBeNull()
    expect(amountProblem(0, 0)).toMatch(/0 €/)
    expect(amountProblem(null, 0)).toMatch(/Gutschrift mit Minus/)
    expect(amountProblem(-5400, 1000)).toMatch(/Gutschrift gibt es keinen §35a-Lohnanteil/)
    expect(amountProblem(10000, 15000)).toMatch(/§35a-Lohnanteil/)
  })

  test('§35a-Lohnanteil darf nicht negativ sein', () => {
    expect(buildCostItemBody(form({ labor35a: '-10,00' }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ labor35a: '0' }), UNITS, 2025)).toHaveProperty('body')
  })
})

describe('Vereinbarte Prozentanteile', () => {
  test('deutsche Schreibweise wird als Prozent übernommen', () => {
    const r = buildCostItemBody(form({ key: 'custom', customShares: { u1: '33,33', u2: '66,67' } }), UNITS, 2025)
    expect(r).toHaveProperty('body')
    expect((r as { body: Record<string, unknown> }).body.customShares).toEqual({ u1: 33.33, u2: 66.67 })
  })

  test('Anteile über 100 % werden abgelehnt', () => {
    const r = buildCostItemBody(form({ key: 'custom', customShares: { u1: '60', u2: '60' } }), UNITS, 2025)
    expect(r).toHaveProperty('error')
    expect((r as { error: string }).error).toContain('120')
  })

  test('ohne jeden Anteil wird abgelehnt', () => {
    expect(buildCostItemBody(form({ key: 'custom', customShares: {} }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ key: 'custom', customShares: { u1: '0' } }), UNITS, 2025)).toHaveProperty('error')
  })

  test('unlesbare Eingabe wird abgelehnt, nicht stillschweigend verworfen', () => {
    const r = buildCostItemBody(form({ key: 'custom', customShares: { u1: 'viel' } }), UNITS, 2025)
    expect(r).toHaveProperty('error')
  })

  test('ausgenommene Wohnungen können keinen Anteil tragen', () => {
    const units = [unit('u1'), unit('u3', { participates: false })]
    const r = buildCostItemBody(form({ key: 'custom', customShares: { u1: '50', u3: '50' } }), units, 2025)
    expect((r as { body: Record<string, unknown> }).body.customShares).toEqual({ u1: 50 })
  })

  test('selbstgenutzte Wohnungen dürfen einen vereinbarten Anteil tragen', () => {
    const units = [unit('u1'), unit('u2', { participates: false, selfUsed: true })]
    const r = buildCostItemBody(form({ key: 'custom', customShares: { u1: '80', u2: '20' } }), units, 2025)
    expect((r as { body: Record<string, unknown> }).body.customShares).toEqual({ u1: 80, u2: 20 })
  })

  test('der Hinweistext nennt den Rest, den der Vermieter trägt', () => {
    expect(customSharesSumText(form({ customShares: { u1: '40', u2: '40' } }), UNITS))
      .toBe('80 % - die restlichen 20 % trägt der Vermieter')
    expect(customSharesSumText(form({ customShares: { u1: '50', u2: '50' } }), UNITS)).toBe('100 %')
    expect(customSharesSumText(form({ customShares: { u1: '80', u2: '80' } }), UNITS))
      .toBe('160 % - mehr als 100 % sind nicht möglich')
  })
})

describe('Felder eines nicht gewählten Schlüssels werden zurückgesetzt', () => {
  // undefined würde die generische PUT-Route überspringen - der alte Wert bliebe stehen.
  test('Wechsel von Verbrauch auf Fläche löscht den Zählertyp', () => {
    const r = buildCostItemBody(form({ key: 'area', meterType: 'kaltwasser' }), UNITS, 2025)
    const body = (r as { body: Record<string, unknown> }).body
    expect(body.meterType).toBeNull()
    expect(body.directUnitId).toBeNull()
    expect(body.customShares).toBeNull()
  })

  test('bei Verbrauchsumlage bleibt der Zählertyp erhalten', () => {
    const r = buildCostItemBody(form({ key: 'meter', meterType: 'sonstig' }), UNITS, 2025)
    expect((r as { body: Record<string, unknown> }).body.meterType).toBe('sonstig')
  })
})

describe('Bearbeiten einer gespeicherten Position', () => {
  test('Zählertyp und Anteile werden ins Formular übernommen', () => {
    const f = itemToForm({
      id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser',
      amountCents: 123456, key: 'meter', meterType: 'sonstig', labor35aCents: 1000,
      customShares: { u1: 33.33 },
    })
    expect(f.meterType).toBe('sonstig')
    expect(f.amount).toBe('1.234,56')
    expect(f.labor35a).toBe('10,00')
    expect(f.customShares).toEqual({ u1: '33,33' })
  })

  test('eine Position ohne Zählertyp füllt das Feld nicht mit einem geratenen Wert', () => {
    const f = itemToForm({ id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'G', amountCents: 100, key: 'area' })
    expect(f.meterType).toBe('')
  })

  test('der Rundlauf Formular → Rumpf verändert die Anteile nicht', () => {
    const original = { u1: 12.5, u2: 87.5 }
    const f = itemToForm({
      id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'X',
      amountCents: 50000, key: 'custom', customShares: original,
    })
    const r = buildCostItemBody(f, UNITS, 2025)
    expect((r as { body: Record<string, unknown> }).body.customShares).toEqual(original)
  })

  // #931: Die PUT-Route behält, was der Rumpf nicht nennt. Ein geleertes Feld muss deshalb als `null` hinausgehen und
  // nicht als `undefined`, das `JSON.stringify` weglässt.
  test('geleerter §35a-Lohn und Rechnungssteller gehen als null hinaus und löschen den gespeicherten Wert', () => {
    const f = itemToForm({
      id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Nicht umlagefähig', description: 'Einsatzpauschale',
      vendor: 'Torservice', amountCents: 2975, key: 'area', labor35aCents: 2460, invoiceFile: 'rechnung.pdf',
    })
    const r = buildCostItemBody({ ...f, labor35a: '', vendor: '  ' }, UNITS, 2025)
    if (!('body' in r)) throw new Error(r.error)
    const sent = JSON.parse(JSON.stringify(r.body)) as Record<string, unknown>
    expect(sent).toHaveProperty('labor35aCents', null)
    expect(sent).toHaveProperty('vendor', null)
  })
})

// ---------- Verteilbasis erweitern (#94) ----------

describe('Teilnehmer, Gemeinschaftsabrechnung und Einzelbeträge (#94)', () => {
  const t = (id: string, unitId: string, start = '2025-01-01', end: string | null = null) => ({
    id, unitId, tenantName: id, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [],
  })

  test('die beiden neuen Schlüssel werden angeboten', () => {
    expect(costKeyOptions([], 'area')).toEqual(expect.arrayContaining(['external', 'amounts']))
  })

  test('Teilnehmer: alle angehakt heißt null, damit neue Wohnungen dazugehören; bei Direktzuordnung nie', () => {
    const alle = buildCostItemBody(form({ key: 'area', participants: ['u1', 'u2'] }), UNITS, 2025)
    expect(alle).toMatchObject({ body: { participantUnitIds: null } })
    const eine = buildCostItemBody(form({ key: 'area', participants: ['u2'] }), UNITS, 2025)
    expect(eine).toMatchObject({ body: { participantUnitIds: ['u2'] } })
    expect(buildCostItemBody(form({ key: 'area', participants: [] }), UNITS, 2025)).toHaveProperty('error')
    const direkt = buildCostItemBody(form({ key: 'direct', directUnitId: 'u1', participants: ['u2'] }), UNITS, 2025)
    expect(direkt).toMatchObject({ body: { participantUnitIds: null } })
  })

  test('Gemeinschaft: die Angaben kommen als ein Wert in den Rumpf, ohne sie gibt es einen Fehler', () => {
    const r = buildCostItemBody(form({ key: 'external', amount: '620,00', externalMeasure: 'mea', externalTotal: '10.000', externalTotalAmount: '50.000,00' }), UNITS, 2025)
    expect(r).toMatchObject({ body: { key: 'external', externalBasis: { measure: 'mea', total: 10000, totalCents: 5000000 }, tenancyAmounts: null } })
    expect(buildCostItemBody(form({ key: 'external', externalTotal: '', externalTotalAmount: '50.000,00' }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ key: 'area', externalTotal: '10000', externalTotalAmount: '1,00' }), UNITS, 2025)).toMatchObject({ body: { externalBasis: null } })
  })

  test('Gemeinschaft: der rechnerische Anteil steht zum Vergleich unter dem Betrag', () => {
    const wohnungen = [unit('u1', { mea: 124 })]
    const text = externalHint(form({ key: 'external', amount: '620,00', externalMeasure: 'mea', externalTotal: '10000', externalTotalAmount: '50.000,00' }), wohnungen)
    expect(text).toMatch(/124 von 10\.000 MEA/)
    expect(text).toMatch(/620,00/)
  })

  test('Gemeinschaft: weicht der rechnerische Anteil um mehr als 1 € vom Betrag ab, ist er markiert (#144)', () => {
    const wohnungen = [unit('u1', { mea: 124 })]
    const angaben = { key: 'external' as const, externalMeasure: 'mea' as const, externalTotal: '10000', externalTotalAmount: '50.000,00' }
    // Toleranz wie die Warnung external.amount-mismatch in calc.ts: bis 1,00 € passt es.
    expect(externalMismatch(form({ ...angaben, amount: '620,00' }), wohnungen)).toBe(false)
    expect(externalMismatch(form({ ...angaben, amount: '621,00' }), wohnungen)).toBe(false)
    expect(externalMismatch(form({ ...angaben, amount: '621,01' }), wohnungen)).toBe(true)
    expect(externalHint(form({ ...angaben, amount: '400,00' }), wohnungen)).toMatch(/weicht um 220,00 € vom Betrag ab/)
    expect(externalHint(form({ ...angaben, amount: '620,00' }), wohnungen)).not.toMatch(/weicht/)
  })

  test('Zimmer mit 0 m² (#1627): Die Vorschau zählt es wie die Rechnung mit dem Durchschnitt der übrigen beteiligten', () => {
    const wg = (area: number, over: Partial<Unit> = {}) => [
      unit('a', { mea: 60, areaM2: 60 }), unit('wg', { mea: 80, areaM2: 80 }), unit('z1', { areaM2: 20, parentUnitId: 'wg' }), unit('z2', { areaM2: area, parentUnitId: 'wg', ...over }),
    ]
    // Nur A und Zimmer 1 nehmen teil: 60 + 80 × 20/40 = 100 von 1.000, 100 € von 1.000 €; ohne die Schätzung wären es 140.
    for (const measure of ['mea', 'area'] as const) {
      const f = form({ key: 'external' as const, externalMeasure: measure, externalTotal: '1000', externalTotalAmount: '1.000,00', amount: '100,00', participants: ['a', 'z1'] })
      expect(externalHint(f, wg(0))).toBe(externalHint(f, wg(20)))
      expect(externalHint(f, wg(0))).toMatch(/^Rechnerischer Anteil: 100 von 1\.000 .* = 100,00 €$/)
      expect(externalMismatch(f, wg(0))).toBe(false)
      // Ein Abstellraum zählt nicht mit: Zimmer 1 trägt die ganze Wohnung.
      expect(externalHint(f, wg(0, { participates: false }))).toMatch(/^Rechnerischer Anteil: 140 von 1\.000 /)
    }
    // Hat auch die Wohnung keine Fläche, ist es ohne Teilnehmer 60 + 20 + 20 = 100.
    const flatless = (area: number) => wg(area).map((u) => (u.id === 'wg' ? { ...u, areaM2: 0 } : u))
    const f = form({ key: 'external' as const, externalMeasure: 'area', externalTotal: '1000', externalTotalAmount: '1.000,00', amount: '100,00' })
    expect(externalHint(f, flatless(0))).toMatch(/^Rechnerischer Anteil: 100 von 1\.000 .* = 100,00 €$/)
  })

  test('Gemeinschaft mit Zimmern (#573, Gesamtdurchsicht C1): die Wohnung zählt einmal, wie in der Rechnung', () => {
    const wg = [
      unit('a', { mea: 60, areaM2: 60 }),
      unit('wg', { mea: 80, areaM2: 80 }),
      unit('z1', { areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { areaM2: 12, parentUnitId: 'wg' }),
      unit('z3', { areaM2: 16, parentUnitId: 'wg' }),
    ]
    const mea = { key: 'external' as const, externalMeasure: 'mea' as const, externalTotal: '1000', externalTotalAmount: '1.000,00', amount: '140,00' }
    expect(externalHint(form(mea), wg)).toBe('Rechnerischer Anteil: 140 von 1.000 MEA = 140,00 €')
    const units = { key: 'external' as const, externalMeasure: 'units' as const, externalTotal: '20', externalTotalAmount: '1.400,00', amount: '140,00' }
    expect(externalHint(form(units), wg)).toMatch(/^Rechnerischer Anteil: 2 von 20 .* = 140,00 €$/)
    expect(externalHint(form({ ...units, participants: ['a', 'z1', 'z3'] }), wg)).toMatch(/^Rechnerischer Anteil: 2 von 20 .* = 140,00 €$/)
    const area = { key: 'external' as const, externalMeasure: 'area' as const, externalTotal: '2000', externalTotalAmount: '2.000,00', amount: '140,00' }
    expect(externalMismatch(form(area), wg)).toBe(false)
  })

  test('Gemeinschaft: ein Teil einer aufgeteilten Rechnung wird am gekürzten Anteil gemessen (#454)', () => {
    // 2.000 € · 50/1.000 = 100 €, davon 184 von 214 Tagen im Zeitraum: 85,98 €.
    const wohnungen = [unit('u1', { mea: 50 })]
    const angaben = { key: 'external' as const, externalMeasure: 'mea' as const, externalTotal: '1000', externalTotalAmount: '2.000,00' }
    const part = { days: 184, of: 214 }
    expect(externalMismatch(form({ ...angaben, amount: '85,98' }), wohnungen, part)).toBe(false)
    expect(externalHint(form({ ...angaben, amount: '85,98' }), wohnungen, part)).toBe('Rechnerischer Anteil: 50 von 1.000 MEA · 184 von 214 Tagen des Leistungszeitraums = 85,98 €')
    expect(externalMismatch(form({ ...angaben, amount: '85,98' }), wohnungen), 'ohne Tagesanteil die ganze Rechnung').toBe(true)
    expect(externalMismatch(form({ ...angaben, amount: '50,00' }), wohnungen, part)).toBe(true)
    // Durchsicht, Befund 2: ein zweiter Teil derselben Rechnung im Zeitraum zählt mit.
    expect(externalMismatch(form({ ...angaben, amount: '50,00' }), wohnungen, { ...part, othersCents: 3598 })).toBe(false)
    expect(externalHint(form({ ...angaben, amount: '50,00' }), wohnungen, { ...part, othersCents: 3598 })).toMatch(/mit den übrigen Teilen dieser Rechnung im Zeitraum \(35,98 €\)/)
  })

  test('Gemeinschaft: die übrigen Teile im Zeitraum zählen nach Quelle, nicht nach gleichen Feldern (#455)', () => {
    const teil = (id: string, amountCents: number, sourceId?: string, period = periodKey('2025-01')): CostItemOf => ({ id, propertyId: 'o', period,
      category: 'Hauswart', description: 'Hausmeister (anteilig …)', amountCents, key: 'external', serviceFrom: '2025-01-01', serviceTo: '2025-12-31',
      ...(sourceId === undefined ? {} : { sourceId }) })
    const a = teil('a', 15781, 'q')
    // zwei Teile derselben Quelle im selben Zeitraum werden zusammen gemessen
    expect(othersOfSourceCents([a, teil('b', 8022, 'q')], a)).toBe(8022)
    // ein Teil derselben Quelle in einem anderen Zeitraum zählt nicht, einer einer anderen Quelle auch nicht
    expect(othersOfSourceCents([a, teil('b', 8022, 'q', periodKey('2025-07')), teil('c', 500, 'r')], a)).toBe(0)
    // zwei Positionen mit gleichem Familienschlüssel ohne gemeinsame Quelle werden einzeln gemessen
    const ohne = teil('a', 15781)
    expect(othersOfSourceCents([ohne, teil('b', 8022)], ohne)).toBe(0)
    expect(othersOfSourceCents([a, teil('b', 8022)], a)).toBe(0)
  })

  test('Gemeinschaft: Quelle, kein Tagesanteil, zwei Teile im Zeitraum → kein Hinweis (#455, Durchsicht I1)', () => {
    // Zwei Teile einer Quelle aus dem Datenschritt, Leistungszeitraum ganz im Zeitraum 2025: kein Tagesanteil, aber
    // zusammen die Rechnung. 2.000 € · 50/1.000 = 100 €, je Teil 50 €. Die Berechnung misst beide zusammen.
    const wohnungen = [unit('u1', { mea: 50 })]
    const angaben = { key: 'external' as const, externalMeasure: 'mea' as const, externalTotal: '1000', externalTotalAmount: '2.000,00' }
    const teil = (id: string, sourceId?: string): CostItemOf => ({ id, propertyId: 'o', period: periodKey('2025-01'), category: 'Hausgeld',
      description: `Hausgeld (Teil ${id})`, amountCents: 5000, key: 'external', serviceFrom: '2025-01-01', serviceTo: '2025-12-31',
      ...(sourceId === undefined ? {} : { sourceId }) })
    const jahr2025 = { from: '2025-01-01', to: '2025-12-31' }
    const a = teil('a', 'q')
    const part = formPartOf([a, teil('b', 'q')], a, jahr2025)
    expect(part).toEqual({ othersCents: 5000 })
    expect(externalMismatch(form({ ...angaben, amount: '50,00' }), wohnungen, part)).toBe(false)
    expect(externalHint(form({ ...angaben, amount: '50,00' }), wohnungen, part)).toBe('Rechnerischer Anteil: 50 von 1.000 MEA · mit den übrigen Teilen dieser Rechnung im Zeitraum (50,00 €) = 100,00 €')
    // Ohne Quelle und ohne Tagesanteil gibt es keinen Teil; mit Tagesanteil wie bisher.
    const ohne = teil('a')
    expect(formPartOf([ohne, teil('b')], ohne, jahr2025)).toBeNull()
    expect(externalMismatch(form({ ...angaben, amount: '50,00' }), wohnungen, formPartOf([ohne, teil('b')], ohne, jahr2025))).toBe(true)
    const rumpf = { ...a, period: periodKey('2025-07') }
    expect(formPartOf([rumpf], rumpf, { from: '2025-07-01', to: '2025-12-31' })).toEqual({ days: 184, of: 365, othersCents: 0 })
  })

  // #316 (S1-6d, Spezifikation 6.5): die Umsatzsteuer je Nutzer laut Messdienst, nur zu einem eingetragenen Einzelbetrag.
  test('Einzelbeträge: Umsatzsteuer je Mieter geht mit, höchstens der Einzelbetrag', () => {
    const ok = buildCostItemBody(form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '487,90', t2: '412,10' }, tenancyAmountsVat: { t1: '77,90', t2: '' } }), UNITS, 2025)
    expect(ok).toMatchObject({ body: { tenancyAmounts: { t1: 48790, t2: 41210 }, tenancyAmountsVat: { t1: 7790 } } })
    expect(buildCostItemBody(form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '487,90' } }), UNITS, 2025)).toMatchObject({ body: { tenancyAmountsVat: null } })
    expect(buildCostItemBody(form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '50,00' }, tenancyAmountsVat: { t1: '60,00' } }), UNITS, 2025)).toHaveProperty('error')
    // Durchsicht Geld K-a: Steuer nur für Mieter mit Einzelbetrag im Rumpf; eine stehengebliebene Angabe eines Mieters ohne
    // Einzelbetrag (nicht mehr sichtbar) geht nicht mit.
    expect(buildCostItemBody(form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '50,00' }, tenancyAmountsVat: { t2: '6,00' } }), UNITS, 2025)).toMatchObject({ body: { tenancyAmountsVat: null } })
    expect(buildCostItemBody(form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '50,00' }, tenancyAmountsVat: { t1: '5,00', t2: '6,00', fremd: '1,00' } }), UNITS, 2025)).toMatchObject({ body: { tenancyAmountsVat: { t1: 500 } } })
    expect(buildCostItemBody(form({ key: 'area', amount: '900,00', tenancyAmountsVat: { t1: '6,00' } }), UNITS, 2025)).not.toHaveProperty('body.tenancyAmountsVat')
  })

  // Durchsicht Geld K-b: Wer den Schlüssel wechselt, verliert die Steuer je Mieter; das sagt ein Satz am Feld.
  test('Einzelbeträge: Satz am Schlüssel, solange Steuer je Mieter eingetragen ist', () => {
    expect(amountsVatKeyHint(form({ key: 'amounts', tenancyAmountsVat: { t1: '7,79' } }))).toMatch(/Umsatzsteuer je Mieter/)
    expect(amountsVatKeyHint(form({ key: 'amounts', tenancyAmountsVat: { t1: ' ' } }))).toBeNull()
    expect(amountsVatKeyHint(form({ key: 'area', tenancyAmountsVat: { t1: '7,79' } }))).toBeNull()
  })

  test('Einzelbeträge: je Mietverhältnis des Jahres, die Summe darf den Betrag nicht übersteigen', () => {
    const mieter = [t('t1', 'u1', '2025-01-01', '2025-06-30'), t('t2', 'u1', '2025-07-01'), t('alt', 'u2', '2020-01-01', '2024-12-31')]
    expect(tenanciesForAmounts(mieter, UNITS, 2025).map((x) => x.id)).toEqual(['t1', 't2'])
    const ok = buildCostItemBody(form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '300,00', t2: '400,00', alt: '' } }), UNITS, 2025)
    expect(ok).toMatchObject({ body: { key: 'amounts', tenancyAmounts: { t1: 30000, t2: 40000 }, externalBasis: null } })
    expect(buildCostItemBody(form({ key: 'amounts', amount: '100,00', tenancyAmounts: { t1: '120,00' } }), UNITS, 2025)).toHaveProperty('error')
    expect(buildCostItemBody(form({ key: 'amounts', amount: '100,00', tenancyAmounts: { t1: 'viel' } }), UNITS, 2025)).toHaveProperty('error')
    expect(amountsSumText(form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '300,00', t2: '400,00' } }), UNITS)).toMatch(/700,00.*100,00 .*Vermieter/)
  })

  test('eine gespeicherte Position füllt die neuen Felder', () => {
    const f = itemToForm({
      id: 'c', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Heizung', description: 'H', amountCents: 80000, key: 'amounts',
      participantUnitIds: ['u1'], tenancyAmounts: { t1: 30000 },
      externalBasis: { measure: 'area', total: 1240, totalCents: 100000 },
    })
    expect(f.participants).toEqual(['u1'])
    expect(f.tenancyAmounts).toEqual({ t1: '300,00' })
    expect([f.externalMeasure, f.externalTotal, f.externalTotalAmount]).toEqual(['area', '1.240', '1.000,00'])
    expect(itemToForm({ id: 'c', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 1, key: 'area' }).participants).toBeNull()
  })
})

describe('Hinweis an der Beschreibung (#1207)', () => {
  test('„nur der Zinsanteil“ benennt um und erledigt den Hinweis; bei reiner Tilgung gibt es das nicht', () => {
    const form = { category: 'Nicht umlagefähig', description: 'Kreditrate Januar' }
    const renamed = interestOnlyDescription(form)
    expect(renamed).toBe('Zinsanteil Kreditrate Januar')
    expect(descriptionHint({ ...form, description: renamed ?? '' })).toBeNull()
    expect(interestOnlyDescription({ ...form, description: 'Tilgung Januar' })).toBeNull()
    expect(interestOnlyDescription({ ...form, description: 'Disagio' })).toBeNull()
  })
  const at = (category: string, description: string) => descriptionHint({ category, description })
  test('Kreditrate und Disagio, gleich unter welcher Kostenart; Zinsen und die Rücklage nicht', () => {
    expect(at('Nicht umlagefähig', 'Kreditrate Januar')).toMatch(/nur den Zinsanteil laut Bank/)
    expect(at('Sonstige Betriebskosten', 'Tilgung')).toMatch(/die Tilgung nicht/)
    expect(at('Nicht umlagefähig', 'Disagio')).toMatch(/marktüblich/)
    expect(at('Nicht umlagefähig', 'Darlehenszinsen')).toBeNull()
    expect(at('Entnahme Erhaltungsrücklage', 'Dachsanierung')).toBeNull()
    expect(at('Sonstige Betriebskosten', 'Rauchwarnmelder')).toBe(smokeDetectorHint({ category: 'Sonstige Betriebskosten', description: 'Rauchwarnmelder' }))
  })
})

describe('Heizkostenart (#93)', () => {
  test('„Warmwasser“ und der Messdienst landen bei Heizung, nicht bei Wasser/Abwasser', () => {
    expect(matchCategory('Warmwasserkosten')).toBe('Heizung und Warmwasser')
    expect(matchCategory('Heizkostenabrechnung Techem')).toBe('Heizung und Warmwasser')
    expect(matchCategory('Frischwasser')).toBe('Wasser/Abwasser')
  })

  test('Reparaturen an der Heizung bleiben nicht umlagefähig, und kein Treffer mitten im Wort', () => {
    expect(matchCategory('Heizungsreparatur')).toBe('Nicht umlagefähig')
    expect(matchCategory('Wärmedämmung Fassade')).toBe('Nicht umlagefähig')
    expect(matchCategory('Distanzzuschlag')).toBe('Sonstige Betriebskosten')
    expect(matchCategory('ista Energieabrechnung')).toBe('Heizung und Warmwasser')
  })
})

describe('Kabelfernsehen (#107)', () => {
  test('ab dem Abrechnungsjahr 2024 steht am Formular ein Hinweis, vorher nicht', () => {
    expect(categoryNotice('Kabel/Antenne', 2023)).toBe('')
    expect(categoryNotice('Kabel/Antenne', 2024)).toMatch(/30\.06\.2024/)
    expect(categoryNotice('Kabel/Antenne', 2025)).toMatch(/nicht mehr umlagefähig/)
    expect(categoryNotice('Grundsteuer', 2025)).toBe('')
    // Derselbe Rechtsstand wie die Warnung der Abrechnung (#109): Betriebsstrom nur bei Anlagen vor
    // dem 01.12.2021, Prüfung und Einstellung nur bei einer Gemeinschaftsantenne.
    for (const y of [2024, 2025]) {
      expect(categoryNotice('Kabel/Antenne', y)).toMatch(/vor dem 01\.12\.2021/)
      expect(categoryNotice('Kabel/Antenne', y)).not.toMatch(/Wartung einer Antenne/)
    }
  })
})

describe('Eigenbeträge (#104)', () => {
  const EIGEN = [unit('u1', { participates: false, selfUsed: true }), unit('u2')]

  test('der Betrag der eigenen Wohnung wird gespeichert, gelesen und in die Summe gezählt', () => {
    const f = form({ key: 'amounts', amount: '3.000,00', tenancyAmounts: { t1: '1.240,00' }, selfAmounts: { u1: '1.600,00' } })
    expect(buildCostItemBody(f, EIGEN, 2025)).toMatchObject({ body: { tenancyAmounts: { t1: 124000 }, selfAmounts: { u1: 160000 } } })
    expect(amountsSumText(f, EIGEN)).toMatch(/2\.840,00.*160,00/)
    expect(buildCostItemBody(form({ key: 'amounts', amount: '1.000,00', tenancyAmounts: { t1: '600,00' }, selfAmounts: { u1: '500,00' } }), EIGEN, 2025)).toHaveProperty('error')
    expect(itemToForm({ id: 'c', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 1, key: 'amounts', selfAmounts: { u1: 160000 } }).selfAmounts).toEqual({ u1: '1.600,00' })
    expect(buildCostItemBody(form({ key: 'area', amount: '100,00', selfAmounts: { u1: '1,00' } }), EIGEN, 2025)).toMatchObject({ body: { selfAmounts: null } })
  })

  test('ein Eigenbetrag, dessen Feld nicht mehr erscheint, zählt nicht und wird nicht gespeichert', () => {
    // Befund der Durchsicht: Wohnung u2 war selbstgenutzt und ist jetzt vermietet. Ihr alter
    // Betrag stand unsichtbar im Formular, blockierte das Speichern und ließ sich nicht löschen.
    const f = form({ key: 'amounts', amount: '1.000,00', tenancyAmounts: { t1: '400,00', t2: '600,00' }, selfAmounts: { u2: '600,00' } })
    const r = buildCostItemBody(f, EIGEN, 2025)
    expect(r).not.toHaveProperty('error')
    expect(r).toMatchObject({ body: { selfAmounts: {} } })
    expect(amountsSumText(f, EIGEN)).not.toMatch(/eigene Wohnung/)
    // Dasselbe, wenn die eigene Wohnung an der Position nicht teilnimmt.
    const g = form({ key: 'amounts', amount: '1.000,00', participants: ['u2'], tenancyAmounts: { t1: '1.000,00' }, selfAmounts: { u1: '100,00' } })
    expect(buildCostItemBody(g, EIGEN, 2025)).toMatchObject({ body: { selfAmounts: {} } })
    expect(selfAmountUnits(EIGEN, ['u2'])).toEqual([])
    expect(selfAmountUnits(EIGEN, null).map((u) => u.id)).toEqual(['u1'])
  })
})

describe('Kleinigkeiten (#105)', () => {
  test('Gutschrift mit Einzelbeträgen: ein klarer Satz statt einer falschen Summenwarnung', () => {
    // Das Formular nimmt Beträge unter null ohnehin nicht an; eine Gutschrift kann aber über die
    // KI-Auswertung hereinkommen, und dann stand hier eine unsinnige Summenwarnung.
    const g = form({ key: 'amounts', amount: '-100,00', tenancyAmounts: { t1: '50,00' } })
    expect(amountsSumText(g, UNITS)).toMatch(/Gutschrift/)
  })

  test('Teilnehmer: der Hinweis zur Gemeinschaftsabrechnung und die Mieterliste der Einzelbeträge beachten sie', () => {
    const units = [unit('u1', { mea: 60 }), unit('u2', { mea: 40 })]
    const f = form({ key: 'external', amount: '100,00', externalMeasure: 'mea', externalTotal: '1.000', externalTotalAmount: '2.000,00', participants: ['u1'] })
    expect(externalHint(f, units)).toMatch(/60 von 1\.000 MEA/)
    const t = (id: string, unitId: string) => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    expect(tenanciesForAmounts([t('a', 'u1'), t('b', 'u2')], units, 2025, ['u2']).map((x) => x.id)).toEqual(['b'])
  })

  test('die Summe der Anlage behält beim erneuten Speichern ihre Nachkommastellen', () => {
    const f = itemToForm({ id: 'c', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'X', description: 'X', amountCents: 1, key: 'external', externalBasis: { measure: 'mea', total: 1000.125, totalCents: 1 } })
    expect(f.externalTotal).toBe('1.000,125')
  })
})

describe('Durchsicht zu #105', () => {
  test('Einzelbeträge abgewählter Teilnehmer zählen nicht und werden nicht gespeichert', () => {
    const t = (id: string, unitId: string) => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
    const tenancies = [t('t1', 'u1'), t('t2', 'u2')]
    const f = form({ key: 'amounts', amount: '1.000,00', participants: ['u2'], tenancyAmounts: { t1: '600,00', t2: '500,00' } })
    expect(amountsSumText(f, UNITS, tenancies, 2025)).toMatch(/^Summe 500,00/)
    expect(buildCostItemBody(f, UNITS, 2025, tenancies)).toMatchObject({ body: { tenancyAmounts: { t2: 50000 } } })
  })
})

describe('Kabelanlage am Objekt (#121)', () => {
  test('ist die Anlage ab dem 01.12.2021 errichtet, sagt das Formular es schon ab 2021', () => {
    expect(categoryNotice('Kabel/Antenne', 2022, false)).toMatch(/nie umlagefähig/)
    expect(categoryNotice('Kabel/Antenne', 2020, false)).toBe('')
    expect(categoryNotice('Kabel/Antenne', 2023, null)).toBe('')
    expect(categoryNotice('Kabel/Antenne', 2025, true)).toMatch(/nicht mehr umlagefähig/)
  })
})

describe('Vorschlag des Schlüssels je Kostenart (#142)', () => {
  const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true, ...over })
  const meter = (unitId: string | null, type: MeterType = 'kaltwasser'): Meter => ({ id: `m-${unitId}`, propertyId: 'p', name: 'Zähler', unitId, type, unit: 'm³' })
  const zwei = [unit('a'), unit('b')]

  test('Wasser/Abwasser, jede beteiligte Wohnung hat einen Kaltwasserzähler: nach Verbrauch, Zählertyp Kaltwasser', () => {
    expect(suggestedKey('Wasser/Abwasser', zwei, [meter('a'), meter('b')])).toEqual({ key: 'meter', meterType: 'kaltwasser' })
  })

  test('nur eine von zwei Wohnungen hat einen Zähler: kein Verbrauchsvorschlag, sonst zahlte einer die Lücke', () => {
    expect(suggestedKey('Wasser/Abwasser', zwei, [meter('a')])).toEqual({ key: 'persons', meterType: '' })
    // ein Hauptzähler allein ändert daran nichts
    expect(suggestedKey('Wasser/Abwasser', zwei, [meter('a'), meter(null)])).toEqual({ key: 'persons', meterType: '' })
  })

  test('eine Wohnung ohne Wasseranschluss braucht keinen Zähler; selbstgenutzte und nicht beteiligte zählen nicht mit', () => {
    const units = [unit('a'), unit('garage', { noConnection: ['kaltwasser'] }), unit('eigen', { participates: false, selfUsed: true }), unit('aus', { participates: false })]
    expect(suggestedKey('Wasser/Abwasser', units, [meter('a')])).toEqual({ key: 'meter', meterType: 'kaltwasser' })
  })

  test('ohne Kaltwasserzähler oder ohne beteiligte Wohnung bleibt es bei der Personenzahl', () => {
    expect(suggestedKey('Wasser/Abwasser', zwei, [])).toEqual({ key: 'persons', meterType: '' })
    expect(suggestedKey('Wasser/Abwasser', zwei, [meter('a', 'strom'), meter('b', 'strom')])).toEqual({ key: 'persons', meterType: '' })
    expect(suggestedKey('Wasser/Abwasser', [], [])).toEqual({ key: 'persons', meterType: '' })
  })

  // Erste Schritte (#447): Ohne Wohnungszähler fehlt „nach Verbrauch“ in der Auswahl, und niemand sagte, warum.
  test('Wasser ohne Kaltwasserzähler an einer Wohnung: ein Satz am Schlüssel nennt die Seite Zähler', () => {
    const water = { category: 'Wasser/Abwasser', key: 'persons' as CostKey }
    expect(waterMeterHint(water, [], zwei, 'mfh')).toBe('Haben die Wohnungen Wasserzähler? Legen Sie sie zuerst unter „Zähler“ an; dann steht hier „nach Verbrauch (Zähler)“ zur Wahl.')
    // Ein Hauptzähler ändert daran nichts
    expect(waterMeterHint(water, [meter(null)], zwei, null)).toMatch(/dann steht hier/)
    // Mit einem Kaltwasserzähler an einer Wohnung, bei anderen Kostenarten und beim gespeicherten Verbrauchsschlüssel kein Satz
    expect(waterMeterHint(water, [meter('a')], zwei, 'mfh')).toBeNull()
    expect(waterMeterHint({ category: 'Müllabfuhr', key: 'persons' }, [], zwei, 'mfh')).toBeNull()
    expect(waterMeterHint({ category: 'Wasser/Abwasser', key: 'meter' }, [], zwei, 'mfh')).toBeNull()
  })

  // Durchsicht: dieselben Ausnahmen wie der Hinweis key.water-not-by-meter der Berechnung
  test('kein Satz bei einer Eigentumswohnung und bei weniger als zwei genutzten Einheiten', () => {
    const water = { category: 'Wasser/Abwasser', key: 'persons' as CostKey }
    expect(waterMeterHint(water, [], zwei, 'etw')).toBeNull()
    expect(waterMeterHint(water, [], [unit('a')], 'mfh')).toBeNull()
    expect(waterMeterHint(water, [], [unit('a'), unit('aus', { participates: false })], 'mfh')).toBeNull()
    // Die selbstgenutzte Wohnung ist genutzt
    expect(waterMeterHint(water, [], [unit('a'), unit('eigen', { participates: false, selfUsed: true })], 'mfh')).not.toBeNull()
  })

  test('steht „nach Verbrauch (Zähler)“ wegen eines Zählers anderer Sparte schon in der Auswahl, verspricht der Satz es nicht erst', () => {
    const water = { category: 'Wasser/Abwasser', key: 'persons' as CostKey }
    const text = waterMeterHint(water, [meter('a', 'strom')], zwei, 'mfh')
    expect(costKeyOptions(costMeterTypes([meter('a', 'strom')]), 'persons')).toContain('meter')
    expect(text).toBe('Haben die Wohnungen Wasserzähler? Legen Sie sie zuerst unter „Zähler“ an; dann lässt sich das Wasser nach Verbrauch mit dem Zählertyp „Kaltwasser“ verteilen.')
  })

  test('andere Kostenarten unverändert', () => {
    expect(suggestedKey('Müllabfuhr', zwei, [meter('a'), meter('b')])).toEqual({ key: 'persons', meterType: '' })
    expect(suggestedKey('Grundsteuer', zwei, [meter('a'), meter('b')])).toEqual({ key: 'area', meterType: '' })
  })

  test('der Vorschlag steht in beiden Auswahllisten, angezeigt wird also, was gespeichert wird', () => {
    const s = suggestedKey('Wasser/Abwasser', zwei, [meter('a'), meter('b')])
    expect(costKeyOptions(['kaltwasser'], s.key)).toContain(s.key)
    expect(meterTypeOptions(['kaltwasser'], s.meterType)).toContain(s.meterType)
  })
})

describe('Kleinigkeiten aus der Browser-Abnahme (#142)', () => {
  test('Summe in der Anlage: gemeint sind die Anteile, nicht die Kosten, und zwar je Maßstab', () => {
    expect(externalTotalLabel('mea')).toBe('Summe der Miteigentumsanteile in der Anlage (z. B. 1.000 MEA)')
    expect(externalTotalLabel('area')).toBe('Summe der Wohnflächen in der Anlage (z. B. 1.240 m²)')
    expect(externalTotalLabel('units')).toBe('Zahl der Einheiten in der Anlage (z. B. 24)')
    // Die Meldung beim Speichern sagt dasselbe.
    const r = buildCostItemBody(form({ key: 'external', amount: '100,00' }), UNITS, 2025)
    expect(r).toEqual({ error: 'Bitte aus der Gemeinschaftsabrechnung die Summe der Anteile in der Anlage und die Kosten der Gemeinschaft eintragen.' })
  })

  test('Einzelbeträge: „den Rest trägt der Vermieter“, und ohne Rest steht kein Rest da', () => {
    expect(amountsSumText(form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '300,00', t2: '400,00' } }), UNITS))
      .toBe('Summe 700,00 € - den Rest von 100,00 € trägt der Vermieter (etwa für Leerstand oder einen CO₂-Anteil, den der Messdienst vorab abgezogen hat)')
    expect(amountsSumText(form({ key: 'amounts', amount: '700,00', tenancyAmounts: { t1: '300,00', t2: '400,00' } }), UNITS))
      .toBe('Summe 700,00 € - der Rechnungsbetrag ist vollständig verteilt')
    // Laienprobe B24: leer heißt nicht „vollständig verteilt“.
    expect(amountsSumText(form({ key: 'amounts', amount: '', tenancyAmounts: {} }), UNITS)).toBe('Noch keine Beträge eingetragen.')
    expect(amountsSumText(form({ key: 'amounts', amount: '500,00', tenancyAmounts: {} }), UNITS)).toBe('Noch keine Beträge eingetragen.')
    expect(amountsSumText(form({ key: 'amounts', amount: '', tenancyAmounts: { t1: '300,00' } }), UNITS)).toBe('Summe 300,00 € - bitte oben den Rechnungsbetrag eintragen')
  })

  test('Nicht umlagefähig: kein Schlüssel im Formular, in der Liste „trägt der Vermieter“', () => {
    expect(showsKeyFields('Nicht umlagefähig')).toBe(false)
    expect(showsKeyFields('Zuführung Erhaltungsrücklage')).toBe(false)
    expect(showsKeyFields('Grundsteuer')).toBe(true)
    const base = { id: 'c', propertyId: 'p', year: 2025, description: 'X', amountCents: 100 } as const
    expect(keyListText({ ...base, category: 'Nicht umlagefähig', key: 'persons' })).toBe('trägt der Vermieter')
    expect(keyListText({ ...base, category: 'Grundsteuer', key: 'persons' })).toBe('nach Personenzahl')
  })

  test('Nicht umlagefähig: gespeichert wird kein Schlüssel mit Zuordnungen, sondern die neutrale Vorgabe', () => {
    // Die Berechnung liest den Schlüssel einer nicht umlagefähigen Position nicht (calc.ts,
    // `isNotAllocable`); eine Direktzuordnung ohne Wohnung darf das Speichern deshalb nicht aufhalten,
    // und Anteile, Teilnehmer oder Einzelbeträge bleiben nicht als tote Angaben stehen.
    const f = form({
      category: 'Nicht umlagefähig', amount: '500,00', key: 'custom', customShares: { u1: '40' }, participants: ['u1'],
      directUnitId: 'u1', meterType: 'kaltwasser', tenancyAmounts: { t1: '10,00' },
    })
    expect(buildCostItemBody(f, UNITS, 2025)).toMatchObject({
      body: { key: 'area', directUnitId: null, meterType: null, customShares: null, participantUnitIds: null, externalBasis: null, tenancyAmounts: null, selfAmounts: null },
    })
    expect(buildCostItemBody(form({ category: 'Zuführung Erhaltungsrücklage', amount: '900,00', key: 'direct', directUnitId: '' }), UNITS, 2025))
      .toMatchObject({ body: { key: 'area', directUnitId: null } })
  })

  test('Nicht umlagefähig: für die Steuer einer Einheit zuordenbar, sonst das ganze Gebäude (#163)', () => {
    // Die Abrechnung liest den Schlüssel weiter nicht; die Steuerübersicht teilt damit auf: eine
    // Badrenovierung der vermieteten Wohnung voll abziehbar, eine der eigenen gar nicht.
    expect(showsTaxUnitField('Nicht umlagefähig')).toBe(true)
    expect(showsTaxUnitField('Zuführung Erhaltungsrücklage')).toBe(false)
    expect(showsTaxUnitField('Grundsteuer')).toBe(false)
    const f = withTaxUnit(form({ category: 'Nicht umlagefähig', amount: '4.000,00' }), 'u1')
    expect(f).toMatchObject({ key: 'direct', directUnitId: 'u1' })
    expect(buildCostItemBody(f, UNITS, 2025)).toMatchObject({ body: { key: 'direct', directUnitId: 'u1', customShares: null, participantUnitIds: null } })
    // Zurück auf das ganze Gebäude: der neutrale Schlüssel ohne Einheit.
    const g = withTaxUnit(f, '')
    expect(g).toMatchObject({ key: 'area', directUnitId: '' })
    expect(buildCostItemBody(g, UNITS, 2025)).toMatchObject({ body: { key: 'area', directUnitId: null } })
    // In der Liste steht, wen die Position betrifft.
    const base = { id: 'c', propertyId: 'p', year: 2025, description: 'X', amountCents: 100 } as const
    expect(keyListText({ ...base, category: 'Nicht umlagefähig', key: 'direct', directUnitId: 'u1' }, UNITS)).toBe('trägt der Vermieter · betrifft U1')
    expect(keyListText({ ...base, category: 'Nicht umlagefähig', key: 'area' }, UNITS)).toBe('trägt der Vermieter')
  })

  test('Nicht umlagefähig: nur bestimmte Einheiten betroffen, etwa das Dach des Hinterhauses (#163, Durchsicht)', () => {
    const base = form({ category: 'Nicht umlagefähig', amount: '3.000,00' })
    expect(taxScopeOf(base)).toBe('')
    const einige = withTaxUnit(base, TAX_SCOPE_SOME)
    expect(taxScopeOf(einige)).toBe(TAX_SCOPE_SOME)
    // Ohne gewählte Einheit wird nicht gespeichert.
    expect(buildCostItemBody(einige, UNITS, 2025)).toEqual({ error: 'Bitte mindestens eine Einheit wählen, die diese Position betrifft.' })
    const hinterhaus = toggleTaxUnit(einige, 'u2', true)
    expect(hinterhaus.participants).toEqual(['u2'])
    expect(buildCostItemBody(hinterhaus, UNITS, 2025)).toMatchObject({ body: { key: 'area', directUnitId: null, participantUnitIds: ['u2'] } })
    expect(taxScopeOf(toggleTaxUnit(hinterhaus, 'u2', false))).toBe(TAX_SCOPE_SOME)
    // Zurück auf das ganze Gebäude oder eine Einheit: keine Teilnehmer mehr.
    expect(withTaxUnit(hinterhaus, '')).toMatchObject({ key: 'area', participants: null })
    expect(withTaxUnit(hinterhaus, 'u1')).toMatchObject({ key: 'direct', directUnitId: 'u1', participants: null })
    // Gespeicherte Teilnehmer kommen als „bestimmte Einheiten“ zurück, und die Liste nennt sie.
    const stored = { id: 'c', propertyId: 'p', period: calendarPeriod(2025), description: 'Dach', amountCents: 300000, category: 'Nicht umlagefähig', key: 'area', participantUnitIds: ['u2'] } as const
    expect(taxScopeOf(itemToForm({ ...stored, participantUnitIds: ['u2'] }))).toBe(TAX_SCOPE_SOME)
    expect(keyListText({ ...stored, participantUnitIds: ['u2'] }, UNITS)).toBe('trägt der Vermieter · betrifft U2')
    // Wer von einer umlagefähigen Kostenart wechselt, nimmt keine alten Teilnehmer mit.
    const vorher = form({ category: 'Grundsteuer', key: 'area', participants: ['u1'] })
    expect(withCategory(vorher, 'Nicht umlagefähig', UNITS, [])).toMatchObject({ key: 'area', participants: null, directUnitId: '' })
  })

  test('Verbrauchsschlüssel: gibt es nur einen Zählertyp, ist er vorgewählt und gespeichert', () => {
    expect(withKey(form(), 'meter', ['kaltwasser'])).toMatchObject({ key: 'meter', meterType: 'kaltwasser' })
    // Bei zwei Typen wählt der Mensch.
    expect(withKey(form(), 'meter', ['kaltwasser', 'waerme'])).toMatchObject({ key: 'meter', meterType: '' })
    // Eine schon getroffene Wahl bleibt.
    expect(withKey(form({ meterType: 'sonstig' }), 'meter', ['kaltwasser'])).toMatchObject({ meterType: 'sonstig' })
    expect(withKey(form(), 'area', ['kaltwasser'])).toMatchObject({ key: 'area', meterType: '' })
  })
})

describe('Kostenart wechseln (Durchsicht zu #142)', () => {
  const unit = (id: string): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true })
  const meter = (unitId: string): Meter => ({ id: `m-${unitId}`, propertyId: 'p', name: 'Zähler', unitId, type: 'kaltwasser', unit: 'm³' })
  const units = [unit('a'), unit('b')]
  const meters = [meter('a'), meter('b')]

  test('eine neue Position bekommt den Vorschlag der Kostenart', () => {
    expect(withCategory(form(), 'Wasser/Abwasser', units, meters)).toMatchObject({ category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' })
  })

  test('eine bestehende behält ihren Schlüssel, außer sie wird aus „nicht umlagefähig“ umlagefähig', () => {
    const bestehend = form({ id: 'c', category: 'Grundsteuer', key: 'persons' })
    expect(withCategory(bestehend, 'Wasser/Abwasser', units, meters)).toMatchObject({ key: 'persons', meterType: '' })
    // Die neutrale Vorgabe „area“ einer nicht umlagefähigen Position ist keine Wahl des Nutzers.
    const verwaltung = form({ id: 'c', category: 'Nicht umlagefähig', key: 'area' })
    expect(withCategory(verwaltung, 'Wasser/Abwasser', units, meters)).toMatchObject({ key: 'meter', meterType: 'kaltwasser' })
    expect(withCategory(verwaltung, 'Zuführung Erhaltungsrücklage', units, meters)).toMatchObject({ key: 'area' })
  })
})

// Rückfrage „Dieselbe Rechnung?“ beim Anlegen (Befund gegen 0.10.0-rc.1): Eine Gutschrift ist nie
// dieselbe Rechnung wie eine Rechnung derselben Kostenart. Die Rückfrage riet sonst, statt der
// Gutschrift die vorhandene Rechnung zu bearbeiten.
describe('Rückfrage nach derselben Rechnung', () => {
  const rechnung = { id: 'r', propertyId: 'p', period: calendarPeriod(2026), category: 'Wasser', description: 'Wasser 2026', amountCents: 84000 }
  const gutschrift = { id: 'g', propertyId: 'p', period: calendarPeriod(2026), category: 'Wasser', description: 'Gutschrift Wasser', amountCents: -5745 }
  const body = (amountCents: number | null) => ({ category: 'Wasser', description: 'Wasser', vendor: '', amountCents })
  test('eine Gutschrift fragt nur nach Gutschriften, eine Rechnung nur nach Rechnungen (rc.1)', () => {
    expect(sameCostOf([rechnung, gutschrift], body(-5745), 'p', 2026).map((i) => i.id)).toEqual(['g'])
    expect(sameCostOf([rechnung], body(-5745), 'p', 2026)).toEqual([])
    expect(sameCostOf([rechnung, gutschrift], body(84000), 'p', 2026).map((i) => i.id)).toEqual(['r'])
  })
  // Praxistest 0.22: zweite Heizöl-Lieferung desselben Lieferanten, mit Rechnungsdatum aus dem Formular
  test('Praxistest 0.22: eine zweite Lieferung mit anderem Rechnungsdatum fragt nicht', () => {
    const maerz = { id: 'm', propertyId: 'p', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizöl', vendor: 'Ölhandel', amountCents: 315000, invoiceDate: '2025-03-12' }
    const oktober = (invoiceDate: string) => ({ category: 'Heizung und Warmwasser', description: 'Heizöl Lieferung', vendor: 'Ölhandel', amountCents: 408000, invoiceDate })
    expect(sameCostOf([maerz], oktober('2025-10-20'), 'p', 2025)).toEqual([])
    expect(sameCostOf([maerz], oktober('2025-03-12'), 'p', 2025).map((i) => i.id)).toEqual(['m'])
  })
  // #721: Die Rückfrage kam bei „Wartung Ölheizung“ gegen „Heizöl“ und bei Wartungen an verschiedenen Wohnungen.
  test('#721: Heizung mit anderem Betrag und anderer Beschreibung fragt nicht, mit gleichem Betrag schon', () => {
    const oel = { id: 'o', propertyId: 'p', period: calendarPeriod(2026), category: 'Heizung und Warmwasser', description: 'Heizöl 2.300 Liter', amountCents: 218500 }
    const wartung = (amountCents: number) => ({ category: 'Heizung und Warmwasser', description: 'Wartung Ölheizung', vendor: '', amountCents })
    expect(sameCostOf([oel], wartung(26000), 'p', 2026)).toEqual([])
    expect(sameCostOf([oel], wartung(218500), 'p', 2026).map((i) => i.id)).toEqual(['o'])
  })
  test('#721: Direktzuordnung an eine andere Wohnung fragt nicht, an dieselbe schon', () => {
    const eg = { id: 'w', propertyId: 'p', period: calendarPeriod(2026), category: 'Heizung und Warmwasser', description: 'Wartung Therme', amountCents: 14500, key: 'direct' as const, directUnitId: 'eg' }
    const neu = (directUnitId: string) => ({ category: 'Heizung und Warmwasser', description: 'Wartung Therme', vendor: '', amountCents: 14500, key: 'direct' as const, directUnitId })
    expect(sameCostOf([eg], neu('og'), 'p', 2026)).toEqual([])
    expect(sameCostOf([eg], neu('eg'), 'p', 2026).map((i) => i.id)).toEqual(['w'])
  })
})

describe('Leistungszeitraum, Jahr der Zahlung, Brennstoff (#208)', () => {
  const units = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }]
  const form = (over: Partial<ItemForm>): ItemForm => ({ ...EMPTY_ITEM_FORM, category: 'Grundsteuer', description: 'Grundsteuer 2025', amount: '480,00', ...over })

  test('der Rumpf trägt Leistungszeitraum, Jahr der Zahlung und Brennstoffmerkmal', () => {
    const built = buildCostItemBody(form({ serviceFrom: '2025-01-01', serviceTo: '2025-12-31', taxYear: '2025' }), units, 2025)
    if ('error' in built) return expect.unreachable(built.error)
    expect([built.body.serviceFrom, built.body.serviceTo, built.body.taxYear, built.body.heatingPart]).toEqual(['2025-01-01', '2025-12-31', 2025, null])
    const leer = buildCostItemBody(form({}), units, 2025)
    if ('error' in leer) return expect.unreachable(leer.error)
    expect([leer.body.serviceFrom, leer.body.serviceTo, leer.body.taxYear]).toEqual([null, null, null])
  })

  test('Leistungszeitraum: beide oder keines, Beginn nicht nach dem Ende', () => {
    expect(buildCostItemBody(form({ serviceFrom: '2025-01-01' }), units, 2025)).toEqual({ error: 'Für „Grundsteuer 2025“ fehlt ein Ende des Leistungszeitraums. Bitte tragen Sie Beginn und Ende ein oder lassen Sie beide leer.' })
    expect(buildCostItemBody(form({ serviceFrom: '2025-12-31', serviceTo: '2025-01-01' }), units, 2025)).toEqual({ error: 'Der Leistungszeitraum von „Grundsteuer 2025“ endet vor seinem Beginn.' })
  })

  test('Brennstoff/Energie nur bei Heizkosten; bei anderer Kostenart fällt es weg', () => {
    const heiz = buildCostItemBody(form({ category: 'Heizung und Warmwasser', description: 'Gas', key: 'area', heatingPart: 'fuel' }), units, 2025)
    if ('error' in heiz) return expect.unreachable(heiz.error)
    expect(heiz.body.heatingPart).toBe('fuel')
    const kalt = buildCostItemBody(form({ heatingPart: 'fuel' }), units, 2025)
    if ('error' in kalt) return expect.unreachable(kalt.error)
    expect(kalt.body.heatingPart).toBeNull()
    // Nachprüfung von #237: Betrieb und Messdienst lassen sich ausdrücklich angeben, ohne Angabe bleibt null.
    for (const part of ['operating', 'metering'] as const) {
      const b = buildCostItemBody(form({ category: 'Heizung und Warmwasser', description: 'Wartung', key: 'area', heatingPart: part }), units, 2025)
      if ('error' in b) return expect.unreachable(b.error)
      expect(b.body.heatingPart).toBe(part)
    }
    const ohne = buildCostItemBody(form({ category: 'Heizung und Warmwasser', description: 'Wartung', key: 'area', heatingPart: '' }), units, 2025)
    if ('error' in ohne) return expect.unreachable(ohne.error)
    expect(ohne.body.heatingPart).toBeNull()
  })

  test('Aufteilen nur bei kalten Kosten mit Leistungszeitraum', () => {
    const built = buildCostItemBody(form({ serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }), units, 2025)
    if ('error' in built) return expect.unreachable(built.error)
    expect(needsSplitCheck(built.body)).toBe(true)
    expect(needsSplitCheck({ ...built.body, category: 'Heizung und Warmwasser' })).toBe(false)
    expect(needsSplitCheck({ ...built.body, serviceFrom: null, serviceTo: null })).toBe(false)
  })

  test('Die Rückfrage nennt die Beträge je Zeitraum; ohne Jahr der Zahlung oder bei Abschluss eine Meldung', () => {
    const parts: SplitPreviewPart[] = [
      { period: periodKey('2025-01'), label: '01.01.–30.04.2025', days: 120, amountCents: 15781, labor35aCents: null, description: 'G', needsTaxYear: false, closed: false, startYear: 2025, endYear: 2025 },
      { period: periodKey('2025-05'), label: '2025/2026', days: 245, amountCents: 32219, labor35aCents: null, description: 'G', needsTaxYear: true, closed: false, startYear: 2025, endYear: 2026 },
    ]
    // `euro` setzt vor das Eurozeichen ein geschütztes Leerzeichen; die Erwartung nimmt es deshalb von dort.
    expect(splitDecision(parts, '2025')).toEqual({ message: `Die Rechnung betrifft 2 Abrechnungszeiträume. Mietfuchs legt je Zeitraum eine Position an: 01.01.–30.04.2025: ${euro(15781)}, 2025/2026: ${euro(32219)}.` })
    expect(euro(15781).replace('\u00a0', ' ')).toBe('157,81 €')
    expect(splitDecision(parts, '')).toEqual({ error: 'Bitte wählen Sie das Jahr der Zahlung (für die Steuer): Ein Teil der Rechnung gehört in den Zeitraum 2025/2026, der über zwei Kalenderjahre reicht.', needsTaxYear: true })
    const [rumpf, voll] = parts
    if (!rumpf || !voll) return expect.unreachable('zwei Teile gebaut')
    expect(splitDecision([{ ...rumpf, closed: true }, voll], '2025')).toEqual({ error: 'Die Abrechnung 01.01.–30.04.2025 ist abgeschlossen. Öffnen Sie sie wieder, wenn die Rechnung anteilig hinein soll.', needsTaxYear: false })
  })

  // Durchsicht von #255 PR 2, K2: Ein Abzug beim Betriebsstrom hat kein Feld für das Jahr der Zahlung (#267) und steht
  // immer im Zeitraum seiner Stromrechnung; die Rückfrage verlangt deshalb kein Jahr, sondern sagt, warum es nicht geht.
  test('Abzug beim Betriebsstrom über zwei Zeiträume: kein Jahr verlangt, sondern der Grund', () => {
    const parts: SplitPreviewPart[] = [
      { period: periodKey('2025-01'), label: '01.01.–30.04.2025', days: 120, amountCents: -1578, labor35aCents: null, description: 'A', needsTaxYear: false, closed: false, startYear: 2025, endYear: 2025 },
      { period: periodKey('2025-05'), label: '2025/2026', days: 245, amountCents: -3222, labor35aCents: null, description: 'A', needsTaxYear: true, closed: false, startYear: 2025, endYear: 2026 },
    ]
    for (const taxYear of ['', '2025']) {
      const d = splitDecision(parts, taxYear, true)
      if (!('error' in d)) return expect.unreachable('angenommen')
      expect(d.needsTaxYear).toBe(false)
      expect(d.error).toBe('Ein Abzug beim Betriebsstrom lässt sich nicht auf mehrere Abrechnungszeiträume aufteilen: Er steht immer im Zeitraum seiner Stromrechnung. Wählen Sie den Leistungszeitraum innerhalb dieses Zeitraums oder lassen Sie ihn leer.')
    }
  })

  test('Jahr der Zahlung: bei zwei Kalenderjahren oder einem gespeicherten anderen Jahr, Auswahl über die übliche Spanne (#478)', () => {
    expect(showsTaxYear({ from: '2025-05-01', to: '2026-04-30' }, false)).toBe(true)
    expect(showsTaxYear({ from: '2025-01-01', to: '2025-12-31' }, false)).toBe(false)
    expect(showsTaxYear({ from: '2025-01-01', to: '2025-12-31' }, true)).toBe(true)
    // Ein gespeichertes Jahr, das vom Kalenderjahr abweicht (etwa nach einem Wechsel des Zeitraums), bleibt sichtbar.
    expect(showsTaxYear({ from: '2025-01-01', to: '2025-12-31' }, false, 2026)).toBe(true)
    expect(showsTaxYear({ from: '2025-01-01', to: '2025-12-31' }, false, 2025)).toBe(false)
    expect(showsTaxYear({ from: '2025-01-01', to: '2025-12-31' }, false, null)).toBe(false)
    // Dieselbe Spanne wie beim Datum (Beginn − 1 bis Ende + 3), ein gespeichertes Jahr außerhalb kommt dazu.
    expect(taxYearOptions({ startYear: 2025, endYear: 2026 })).toEqual([2024, 2025, 2026, 2027, 2028, 2029])
    expect(taxYearOptions({ startYear: 2025, endYear: 2025 }, 2031)).toEqual([2024, 2025, 2026, 2027, 2028, 2031])
    expect(taxYearOptions({ startYear: 2025, endYear: 2025 }, 2020)).toEqual([2020, 2024, 2025, 2026, 2027, 2028])
    expect(taxYearOptions({ startYear: 2025, endYear: 2025 }, 2026)).toEqual([2024, 2025, 2026, 2027, 2028])
  })
})

test('Ein schon aufgeteilter Teil, dessen Leistungszeitraum und Zeitraum bleiben, wird nicht erneut aufgeteilt (#208)', () => {
  // Jeder Teil trägt den ganzen Leistungszeitraum der Rechnung. Wer nur den Betrag berichtigt, soll
  // nicht ein zweites Mal gefragt werden; der Server nimmt die unveränderte Position ohnehin an.
  const units: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }]
  const built = buildCostItemBody({ ...EMPTY_ITEM_FORM, category: 'Grundsteuer', description: 'Grundsteuer 2025 (anteilig 01.01.–30.04.2025)', amount: '157,81', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }, units, 2025)
  if ('error' in built) return expect.unreachable(built.error)
  const before = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31', period: calendarPeriod(2025), category: 'Grundsteuer' }
  expect(needsSplitCheck(built.body, before)).toBe(false)
  expect(needsSplitCheck(built.body, { ...before, serviceTo: '2025-06-30' })).toBe(true)
  expect(needsSplitCheck(built.body, { ...before, period: periodKey('2024-01') })).toBe(true)
})

test('Eine Heizposition, die zur kalten wird, geht durch die Rückfrage zum Aufteilen (Nachprüfung von #226)', () => {
  const units: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }]
  const built = buildCostItemBody({ ...EMPTY_ITEM_FORM, category: 'Grundsteuer', description: 'Wartung', amount: '1000,00', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }, units, 2025)
  if ('error' in built) return expect.unreachable(built.error)
  const before = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31', period: calendarPeriod(2025), category: 'Heizung und Warmwasser' }
  expect(needsSplitCheck(built.body, before)).toBe(true)
  expect(needsSplitCheck(built.body, { ...before, category: 'Grundsteuer' })).toBe(false)
})

test('Der Schlüssel „nach Heizkostenverordnung“ steht nur bei einer Position, die ihn schon hat (Heizung PR 10, bis Task 12)', () => {
  expect(costKeyOptions([], 'area')).not.toContain('heatingSystem')
  expect(costKeyOptions([], 'heatingSystem')).toContain('heatingSystem')
})

describe('Eigene Heizkostenabrechnung im Kostenformular (Heizung PR 10)', () => {
  test('bei einer Anlage mit eigener Abrechnung gibt es nur den Schlüssel nach Heizkostenverordnung', () => {
    expect(costKeyOptions([], 'area', true)).toEqual(['heatingSystem'])
    expect(costKeyOptions([], 'area', false)).not.toContain('heatingSystem')
    expect(costKeyOptions(['waerme'], 'heatingSystem', false)).toContain('heatingSystem')
  })
  test('Ziel: bei eigener Abrechnung nach der Warmwasserbereitung, bei freien Schlüsseln „beides“ oder „nur Heizung“', () => {
    expect(heatingTargetOptions(true, 'combined', 'fuel').map((o) => o.value)).toEqual(['both'])
    expect(heatingTargetOptions(true, 'separate', 'metering').map((o) => o.value)).toEqual(['heating', 'water'])
    expect(heatingTargetOptions(false, 'combined', '').map((o) => o.value)).toEqual(['', 'heating'])
  })
  test('Teil und Ziel gehen in den Rumpf, nur bei Heizkosten; nach Heizkostenverordnung sind beide Pflicht', () => {
    const heiz = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser', description: 'Wartung', amount: '240,00', key: 'heatingSystem' as const, heatingPart: 'operating' as const, heatingTarget: 'both' as const }
    const r = buildCostItemBody(heiz, [], 2025)
    expect('body' in r && [r.body.key, r.body.heatingPart, r.body.heatingTarget]).toEqual(['heatingSystem', 'operating', 'both'])
    const kalt = buildCostItemBody({ ...heiz, category: 'Müllabfuhr', key: 'area' }, [], 2025)
    expect('body' in kalt && [kalt.body.heatingPart, kalt.body.heatingTarget]).toEqual([null, null])
    expect(buildCostItemBody({ ...heiz, heatingTarget: '' }, [], 2025)).toEqual({ error: expect.stringMatching(/Ziel/) })
    expect(buildCostItemBody({ ...heiz, heatingPart: '' }, [], 2025)).toEqual({ error: expect.stringMatching(/Teil der Heizkosten/) })
  })
  test('itemToForm liest das Ziel zurück', () => {
    const f = itemToForm({ id: 'c', propertyId: 'p', period: periodKey('2025-01'), category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 1, key: 'heatingSystem', heatingPart: 'fuel', heatingTarget: 'both' })
    expect([f.heatingPart, f.heatingTarget]).toEqual(['fuel', 'both'])
  })
})

// ---------- Betriebsstrom (Heizung PR 15, #212) ----------

test('Betriebsstrom: Frage nur bei Heizkosten mit Teil Betrieb oder ohne Teil; der Rumpf trägt Kennzeichnung und Grundlage', () => {
  const heiz = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser', operatingPower: 'included' as const, operatingPowerBasis: 'Pumpe 45 W' }
  expect(showsOperatingPower(heiz)).toBe(true)
  expect(showsOperatingPower({ ...heiz, heatingPart: 'operating' })).toBe(true)
  expect(showsOperatingPower({ ...heiz, heatingPart: 'fuel' })).toBe(false)
  expect(withOperatingPower({ a: 1 }, heiz)).toEqual({ a: 1, operatingPower: 'included', operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: 'Pumpe 45 W', operatingPowerReported: null })
  // Teil „Brennstoff“: keine Kennzeichnung, auch wenn das Formular sie noch hält.
  expect(withOperatingPower({ a: 1 }, { ...heiz, heatingPart: 'fuel' })).toEqual({ a: 1, operatingPower: null, operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: null })
  // Ohne Kennzeichnung fällt auch die Grundlage weg (Bedingung …_basis_valid).
  expect(withOperatingPower({ a: 1 }, { ...heiz, operatingPower: '' })).toEqual({ a: 1, operatingPower: null, operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: null })
  expect(withOperatingPower({ a: 1 }, { ...EMPTY_ITEM_FORM, category: 'Grundsteuer' })).toEqual({ a: 1 })
  expect(OPERATING_POWER_OPTIONS.map((o) => o.value)).toEqual(['', 'included'])
})

// Review Focus 3 und P-W2: Das Formular liest Kennzeichnung, Verweis und Grundlage eines Abzugs ein und
// schickt sie unverändert zurück; ein von Hand erfasster Abzug lässt sich verknüpfen.
test('Betriebsstrom: Abzug am Allgemeinstrom bleibt beim Bearbeiten erhalten und lässt sich verknüpfen', () => {
  const bs: CostItemOf = { id: 'bs', propertyId: 'o', period: periodKey('2025-01'), category: 'Heizung und Warmwasser', description: 'Betriebsstrom Heizung (geschätzt)', amountCents: 14784, key: 'area', operatingPower: 'included' }
  const ab: CostItemOf = { id: 'ab', propertyId: 'o', period: periodKey('2026-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug', amountCents: -14784, key: 'area', operatingPower: 'deduction', operatingPowerItemId: 'bs', operatingPowerGeneralId: 'strom', operatingPowerBasis: 'Grundlage' }
  const form = itemToFormOf(ab)
  expect([form.operatingPower, form.operatingPowerItemId, form.operatingPowerGeneralId, form.operatingPowerBasis]).toEqual(['deduction', 'bs', 'strom', 'Grundlage'])
  expect(withOperatingPower({ a: 1 }, form)).toEqual({ a: 1, operatingPower: 'deduction', operatingPowerItemId: 'bs', operatingPowerGeneralId: 'strom', operatingPowerBasis: 'Grundlage', operatingPowerReported: null })
  // Über buildCostItemBody: der Rumpf, den das Formular wirklich schickt.
  const built = buildBody(form, [], 2026)
  if ('error' in built) throw new Error(built.error)
  expect([built.body.operatingPower, built.body.operatingPowerItemId, built.body.operatingPowerGeneralId, built.body.operatingPowerBasis]).toEqual(['deduction', 'bs', 'strom', 'Grundlage'])
  // Die Auswahl bei einem Abzug (negativer Betrag am Allgemeinstrom): kein Abzug, Messdienst, jeder Betriebsstrom.
  expect(showsDeductionLink(form)).toBe(true)
  expect(showsDeductionLink({ ...form, amount: '10,00' })).toBe(false)
  // #270: Mit Messdienst stehen beide Antworten zur Wahl, gemeldet oder selbst getragen.
  expect(deductionChoices([bs, ab], { service: true })).toEqual([
    { value: '', label: 'Nein, kein Abzug des Betriebsstroms' },
    { value: 'service', label: 'Ja, der Betrag ist dem Messdienst als Betriebsstrom gemeldet' },
    { value: 'kept', label: OPERATING_POWER_KEPT },
    { value: 'bs', label: 'Ja, zu „Betriebsstrom Heizung (geschätzt)“ (2025, 147,84\u00a0€)' },
  ])
  expect(deductionChoiceOf(form, { service: true })).toBe('bs')
  // #268: Ohne Messdienst im Zeitraum heißt der Abzug ohne Verweis „selbst getragen“; gespeichert wird dasselbe.
  expect(deductionChoices([bs], { service: false })).toEqual([
    { value: '', label: 'Nein, kein Abzug des Betriebsstroms' },
    { value: 'kept', label: OPERATING_POWER_KEPT },
    { value: 'bs', label: 'Ja, zu „Betriebsstrom Heizung (geschätzt)“ (2025, 147,84 €)' },
  ])
  expect(OPERATING_POWER_KEPT).toBe('Ja, ich lege ihn nicht um und trage ihn selbst')
  const hand ={ ...EMPTY_ITEM_FORM, category: 'Beleuchtung/Allgemeinstrom', amount: '-147,84' }
  expect(deductionChoiceOf(hand, { service: false })).toBe('')
  const verknuepft = withDeductionChoice(withDeductionChoice(hand, 'kept'), 'bs')
  expect(withOperatingPower({}, verknuepft)).toEqual({ operatingPower: 'deduction', operatingPowerItemId: 'bs', operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: null })
  expect(withOperatingPower({}, withDeductionChoice(hand, 'service'))).toEqual({ operatingPower: 'deduction', operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: true })
  expect(withOperatingPower({}, withDeductionChoice(hand, 'kept'))).toEqual({ operatingPower: 'deduction', operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: false })
  expect(withOperatingPower({}, withDeductionChoice({ ...verknuepft, operatingPowerGeneralId: 'strom' }, ''))).toEqual({ operatingPower: null, operatingPowerItemId: null, operatingPowerGeneralId: null, operatingPowerBasis: null, operatingPowerReported: null })
})

// #270: Der angezeigte Wert entspricht dem gespeicherten. Ohne Angabe gilt der Abzug ohne Verweis bei Messdienst als
// gemeldet, sonst als selbst getragen; ohne Messdienst gibt es nur „selbst getragen“.
test('Betriebsstrom (#270): Abzug ohne Verweis zeigt „gemeldet“ oder „selbst getragen“ nach Angabe und Messdienst', () => {
  const ohneVerweis: CostItemOf = { id: 'ab', propertyId: 'o', period: periodKey('2025-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug', amountCents: -14784, key: 'area', operatingPower: 'deduction', operatingPowerGeneralId: 'strom' }
  const keine = itemToFormOf(ohneVerweis)
  const nein = itemToFormOf({ ...ohneVerweis, operatingPowerReported: false })
  const ja = itemToFormOf({ ...ohneVerweis, operatingPowerReported: true })
  expect([keine.operatingPowerReported, nein.operatingPowerReported, ja.operatingPowerReported]).toEqual([null, false, true])
  // Durchsicht S1: Ohne Angabe zeigt die Auswahl einen eigenen Eintrag, damit „gemeldet“ eine echte Wahl ist.
  expect([keine, nein, ja].map((f) => deductionChoiceOf(f, { service: true }))).toEqual(['unanswered', 'kept', 'service'])
  expect(deductionChoices([], { service: true, unanswered: true })).toEqual([
    { value: '', label: 'Nein, kein Abzug des Betriebsstroms' },
    { value: 'unanswered', label: 'Ohne Angabe (gilt als dem Messdienst gemeldet)' },
    { value: 'service', label: 'Ja, der Betrag ist dem Messdienst als Betriebsstrom gemeldet' },
    { value: 'kept', label: OPERATING_POWER_KEPT },
  ])
  expect(deductionChoices([], { service: false, unanswered: true }).map((o) => o.value)).toEqual(['', 'kept'])
  expect(withDeductionChoice(ja, 'unanswered').operatingPowerReported).toBe(null)
  expect([keine, nein, ja].map((f) => deductionChoiceOf(f, { service: false }))).toEqual(['kept', 'kept', 'kept'])
  // Unverändert gespeichert bleibt die Angabe, wie sie war.
  expect(withOperatingPower({}, keine).operatingPowerReported).toBe(null)
  expect(withOperatingPower({}, nein).operatingPowerReported).toBe(false)
  const built = buildBody(nein, [], 2025)
  if ('error' in built) throw new Error(built.error)
  expect(built.body.operatingPowerReported).toBe(false)
})

// Durchsicht von #252, G-K3: Ein Abzug nennt seine Stromrechnung, und das Formular übernimmt deren Verteilung.
test('Betriebsstrom: Abzug wählt seine Stromrechnung desselben Zeitraums und übernimmt ihre Verteilung', () => {
  const strom: CostItemOf = { id: 'strom', propertyId: 'o', period: periodKey('2025-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025', amountCents: 100000, key: 'units', participantUnitIds: ['u1', 'u2'] }
  const alt: CostItemOf = { ...strom, id: 'alt', period: periodKey('2024-01'), description: 'Hausstrom 2024' }
  const abzug: CostItemOf = { ...strom, id: 'ab', amountCents: -100, operatingPower: 'deduction', operatingPowerGeneralId: 'strom' }
  expect(generalChoices([strom, alt, abzug], periodKey('2025-01'))).toEqual([
    { value: '', label: 'Bitte wählen …' },
    { value: 'strom', label: 'Hausstrom 2025 · 1.000,00\u00a0€' },
  ])
  const hand = withDeductionChoice({ ...EMPTY_ITEM_FORM, category: 'Beleuchtung/Allgemeinstrom', amount: '-300,00', key: 'area' }, 'service')
  const mit = withGeneralChoice(hand, 'strom', [strom])
  expect([mit.operatingPowerGeneralId, mit.key, mit.participants]).toEqual(['strom', 'units', ['u1', 'u2']])
  expect(withOperatingPower({}, mit)).toMatchObject({ operatingPower: 'deduction', operatingPowerGeneralId: 'strom' })
  expect(withGeneralChoice(mit, '', [strom]).operatingPowerGeneralId).toBe('')
})

// Durchsicht des Endstands von #258: Der Abzug ist ein Ausschnitt seiner Stromrechnung und übernimmt auch, wer sie laut
// Mietvertrag nicht trägt; sonst bekäme dieser Mieter aus dem Abzug eine Gutschrift.
test('Betriebsstrom: Abzug übernimmt „nicht vereinbart“ seiner Stromrechnung', () => {
  const strom: CostItemOf = { id: 'strom', propertyId: 'o', period: periodKey('2025-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025', amountCents: 100000, key: 'area', notAgreedTenancyIds: ['t1'] }
  const hand = withDeductionChoice({ ...EMPTY_ITEM_FORM, category: 'Beleuchtung/Allgemeinstrom', amount: '-300,00', key: 'area', notAgreed: ['t9'] }, 'service')
  expect(withGeneralChoice(hand, 'strom', [strom]).notAgreed).toEqual(['t1'])
  expect(withGeneralChoice(hand, 'strom', [{ ...strom, notAgreedTenancyIds: null }]).notAgreed).toEqual([])
})

// #267: Ein Abzug beim Betriebsstrom hat kein eigenes Jahr der Zahlung; das Formular nennt das seiner Stromrechnung und
// schickt keines, auch wenn eines eingelesen wurde (aus der Zeit vor #267).
test('Betriebsstrom: Abzug im Steuerjahr seiner Stromrechnung, kein eigenes Jahr im Rumpf', () => {
  const strom: CostItemOf = { id: 'strom', propertyId: 'o', period: periodKey('2025-05'), category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025/26', amountCents: 100000, key: 'units', taxYear: 2026 }
  const ab: CostItemOf = { id: 'ab', propertyId: 'o', period: periodKey('2025-05'), category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug', amountCents: -10000, key: 'units', taxYear: 2025, operatingPower: 'deduction', operatingPowerGeneralId: 'strom' }
  const form = itemToFormOf(ab)
  expect(deductionTaxYear(form, [strom, ab])).toBe(2026)
  expect(deductionTaxYear(form, [{ ...strom, taxYear: undefined }])).toBe(2025)
  expect(deductionTaxYear({ ...form, operatingPowerGeneralId: '' }, [strom])).toBeNull()
  expect(deductionTaxYear({ ...form, operatingPower: '' }, [strom])).toBeNull()
  const built = buildBody(form, [], 2025)
  if ('error' in built) throw new Error(built.error)
  expect(built.body.taxYear).toBeNull()
})

// #721: Die Frage stand an jeder Position „Heizung und Warmwasser“ ohne Teil, auch bei Heizöl, Gasrechnung und Wartung.
// Ohne Teil erscheint sie nur noch, wo die Beschreibung Strom nennt oder die Antwort schon gespeichert ist; mit dem Teil
// „Betrieb“ wie bisher immer, denn dorthin führen die Hinweise der Abrechnung.
test('#721 Betriebsstrom: ohne Teil fragt das Formular nur, wo die Position Betriebsstrom sein kann; eine gespeicherte Antwort bleibt', () => {
  const heiz = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser' }
  for (const description of ['Heizöl 2.300 Liter', 'Gasrechnung Stadtwerke', 'Wartung Ölheizung', 'Schornsteinfeger', 'Wartung Wärmepumpe', '']) {
    expect(showsOperatingPower({ ...heiz, description }), description).toBe(false)
  }
  for (const description of ['Betriebsstrom Heizung (geschätzt)', 'Strom Heizungsanlage', 'Umwälzpumpe und Regelung', 'Heizung elektrisch, Anteil Hausstrom']) {
    expect(showsOperatingPower({ ...heiz, description }), description).toBe(true)
  }
  // Mit dem Teil „Betrieb“ immer, gleich wie die Position heißt.
  expect(showsOperatingPower({ ...heiz, description: 'Wartung Ölheizung', heatingPart: 'operating' })).toBe(true)
  // Eine gespeicherte Antwort geht nicht verloren: Die Frage bleibt sichtbar, und der Rumpf trägt sie weiter.
  const gespeichert = { ...heiz, description: 'Heizung Nebenkosten', operatingPower: 'included' as const, operatingPowerBasis: 'Pumpe 45 W' }
  expect(showsOperatingPower(gespeichert)).toBe(true)
  expect(withOperatingPower({}, gespeichert)).toMatchObject({ operatingPower: 'included', operatingPowerBasis: 'Pumpe 45 W' })
  // Ohne Antwort und ohne Frage bleibt der Rumpf ohne Kennzeichnung, wie bisher bei „Nein“.
  expect(withOperatingPower({}, { ...heiz, description: 'Heizöl' })).toMatchObject({ operatingPower: null, operatingPowerBasis: null })
})

// Durchsicht von #721 (M3): „Brenner und Pumpe“, eine leere Beschreibung an einer Wärmepumpe oder „Wärmepumpe 2025“ dort
// sahen die Frage nie; der Hinweis „Abzug des Betriebsstroms fehlt“ verweist aber auf sie. Heizöl, Gasrechnung und
// Wartung ohne Teil bleiben ohne Frage.
test('Durchsicht #721 Betriebsstrom: ohne Teil auch bei Pumpe und Brenner und an einer Anlage, die Strom zur Wärmeerzeugung nimmt', () => {
  const heiz = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser' }
  expect(showsOperatingPower({ ...heiz, description: 'Brenner und Pumpe' }, 'gas')).toBe(true)
  expect(showsOperatingPower({ ...heiz, description: 'Pumpenstrom' })).toBe(true)
  expect(showsOperatingPower({ ...heiz, description: '' }, 'heatPump')).toBe(true)
  expect(showsOperatingPower({ ...heiz, description: 'Wärmepumpe 2025' }, 'heatPump')).toBe(true)
  expect(showsOperatingPower({ ...heiz, description: 'Heizstab' }, 'electric')).toBe(true)
  for (const description of ['Heizöl 2.300 Liter', 'Gasrechnung Stadtwerke', 'Wartung Ölheizung', '']) {
    expect(showsOperatingPower({ ...heiz, description }, 'oil'), description).toBe(false)
    expect(showsOperatingPower({ ...heiz, description }, 'gas'), description).toBe(false)
  }
  // Der Weg des Hinweises: Mit dem dort genannten Teil erscheint die Frage immer.
  const operating = HEATING_PART_OPTIONS.find((o) => o.label === OPERATING_PART_LABEL) ?? expect.unreachable()
  expect(operating.value).toBe('operating')
  expect(showsOperatingPower({ ...heiz, description: '', heatingPart: operating.value }, 'gas')).toBe(true)
})

// Nachprüfung von #721 (M-C): An einer Wärmepumpe fragte das Formular ohne Teil bei jeder Position, auch bei Wartung,
// Schornsteinfeger und Messdienst; ein „Ja“ dort unterdrückt den Hinweis „Abzug des Betriebsstroms fehlt“. Und Pumpe oder
// Brenner in einer Tätigkeit („Reparatur Brenner“) ist Wartung, kein Betriebsstrom.
test('Nachprüfung #721 Betriebsstrom: keine Frage bei Wartung, Schornsteinfeger und Messdienst an der Wärmepumpe und bei Tätigkeiten an Pumpe oder Brenner', () => {
  const heiz = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser' }
  for (const description of ['Wartung Wärmepumpe', 'Schornsteinfeger', 'Messdienst']) {
    expect(showsOperatingPower({ ...heiz, description }, 'heatPump'), description).toBe(false)
    expect(showsOperatingPower({ ...heiz, description }, 'electric'), description).toBe(false)
  }
  for (const description of ['Wärmepumpe 2025', '']) {
    expect(showsOperatingPower({ ...heiz, description }, 'heatPump'), description).toBe(true)
  }
  for (const description of ['Reparatur Brenner', 'Ölbrenner Service', 'Heizungspumpe getauscht', 'Pumpe Reparatur', 'Elektriker Heizung']) {
    expect(showsOperatingPower({ ...heiz, description }, 'gas'), description).toBe(false)
  }
  expect(showsOperatingPower({ ...heiz, description: 'Umwälzpumpe Strom' }, 'gas')).toBe(true)
})

// Durchsicht von #252, R-W2: Bei Wärmepumpe und Stromheizung fragt das Formular auch an der Strom-Position
// (Teil „Brennstoff“), ob sie über den Zähler des Hauses läuft; bei Gas nicht.
test('Betriebsstrom: Strom zur Wärmeerzeugung bei Wärmepumpe und Stromheizung lässt sich kennzeichnen', () => {
  const wp = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser', heatingPart: 'fuel' as const, operatingPower: 'included' as const }
  expect(showsOperatingPower(wp, 'heatPump')).toBe(true)
  expect(showsOperatingPower(wp, 'electric')).toBe(true)
  expect(showsOperatingPower(wp, 'gas')).toBe(false)
  expect(showsOperatingPower(wp)).toBe(false)
  expect(withOperatingPower({}, wp, 'heatPump')).toMatchObject({ operatingPower: 'included' })
  expect(withOperatingPower({}, wp, 'gas')).toMatchObject({ operatingPower: null })
  const built = buildBody({ ...wp, amount: '600,00', description: 'Strom der Wärmepumpe' }, [], 2025, undefined, 'heatPump')
  if ('error' in built) throw new Error(built.error)
  expect(built.body.operatingPower).toBe('included')
})

// #96 PR 1 (A3, Durchsicht R-B, R-G): An der Entnahme aus der Erhaltungsrücklage gibt es kein Zahlungsdatum. Wer eine
// datierte Position umstellt, behält ihr Steuerjahr: Das Jahr des Datums geht in das Jahr der Zahlung, im
// Formularzustand und damit **vor** `costItemBody`, das das Datum danach leert. Eine Zahl wandert dadurch nicht.
describe('Entnahme Erhaltungsrücklage (#96)', () => {
  const P2025 = { from: '2025-01-01', to: '2025-12-31' }
  test('Umstellen einer datierten Position: das abweichende Jahr des Datums wird zum Jahr der Zahlung, costItemBody schickt es ohne Datum', () => {
    const datiert = form({ category: 'Nicht umlagefähig', amount: '1.240,00', paidOn: '2026-02-10' })
    const umgestellt = keepPaidOnYear(datiert, withCategory(datiert, 'Entnahme Erhaltungsrücklage', UNITS, []), P2025)
    expect(umgestellt).toMatchObject({ category: 'Entnahme Erhaltungsrücklage', taxYear: '2026' })
    expect(droppedPaidOnText(umgestellt, P2025)).toBe('Das Zahlungsdatum 10.02.2026 entfällt, die Position bleibt für die Steuer im Jahr 2026.')
    const built = buildCostItemBody(umgestellt, UNITS, calendarYearPeriod(2025))
    if ('error' in built) return expect.unreachable(built.error)
    expect(built.body).toMatchObject({ category: 'Entnahme Erhaltungsrücklage', taxYear: 2026, paidOn: null })
  })
  test('gleiches Jahr: kein Jahr der Zahlung, das Datum entfällt ohne Folge', () => {
    const datiert = form({ category: 'Nicht umlagefähig', paidOn: '2025-06-01' })
    const umgestellt = keepPaidOnYear(datiert, withCategory(datiert, 'Entnahme Erhaltungsrücklage', UNITS, []), P2025)
    expect(umgestellt.taxYear).toBe('')
    expect(droppedPaidOnText(umgestellt, P2025)).toBe('Das Zahlungsdatum 01.06.2025 entfällt, die Position bleibt für die Steuer im Jahr 2025.')
    const built = buildCostItemBody(umgestellt, UNITS, calendarYearPeriod(2025))
    if ('error' in built) return expect.unreachable(built.error)
    expect(built.body).toMatchObject({ taxYear: null, paidOn: null })
  })
  test('Zeitraum über zwei Kalenderjahre: das Jahr des Datums wird immer übernommen, denn dort ist es Pflicht', () => {
    const p = { from: '2025-05-01', to: '2026-04-30' }
    const datiert = form({ category: 'Nicht umlagefähig', paidOn: '2025-09-01', taxYear: '2026' })
    expect(keepPaidOnYear(datiert, withCategory(datiert, 'Entnahme Erhaltungsrücklage', UNITS, []), p).taxYear).toBe('2025')
  })
  test('ohne Datum oder zu einer anderen Kostenart: nichts übertragen, kein Satz', () => {
    const ohne = form({ category: 'Nicht umlagefähig' })
    expect(keepPaidOnYear(ohne, withCategory(ohne, 'Entnahme Erhaltungsrücklage', UNITS, []), P2025).taxYear).toBe('')
    const datiert = form({ category: 'Nicht umlagefähig', paidOn: '2026-02-10' })
    expect(keepPaidOnYear(datiert, withCategory(datiert, 'Grundsteuer', UNITS, []), P2025)).toMatchObject({ taxYear: '', paidOn: '2026-02-10' })
    expect(droppedPaidOnText(datiert, P2025)).toBeNull()
  })
  test('kein Datumsfeld, das Jahr ist auch im Kalenderzeitraum sichtbar; Zuordnung für die Steuer wie „Nicht umlagefähig“', () => {
    const e = form({ category: 'Entnahme Erhaltungsrücklage' })
    expect(showsPaidOn(e)).toBe(false)
    expect(showsPaidOn(form({ category: 'Zuführung Erhaltungsrücklage' }))).toBe(false)
    expect(showsTaxYear(P2025, false, null, 'Entnahme Erhaltungsrücklage')).toBe(true)
    expect(showsTaxYear(P2025, false, null, 'Zuführung Erhaltungsrücklage')).toBe(false)
    expect(showsTaxYear(P2025, false, null, 'Nicht umlagefähig')).toBe(false)
    expect(showsTaxUnitField('Entnahme Erhaltungsrücklage')).toBe(true)
    expect(showsKeyFields('Entnahme Erhaltungsrücklage')).toBe(false)
    // Wie „Nicht umlagefähig“ ein erlaubter §35a-Lohnanteil (für den Vermieter ohne Wirkung, nur durchgereicht).
    expect(amountProblem(124000, 30000, 'Entnahme Erhaltungsrücklage')).toBeNull()
    expect(matchCategory('Dachsanierung aus der Rücklage')).toBe('Entnahme Erhaltungsrücklage')
  })
})

// Durchsicht #96 PR 1, M1 und S1: Was im Formular als Jahr der Zahlung steht, ist sichtbar und steht in der Auswahl,
// auch nach dem Zurückstellen von der Entnahme und auch außerhalb der üblichen Spanne.
describe('Jahr der Zahlung nach dem Umstellen (#96, Durchsicht)', () => {
  const P2025 = { from: '2025-01-01', to: '2025-12-31' }
  test('M1: ein Jahr im Formular, das vom Kalenderjahr abweicht, hält das Feld sichtbar', () => {
    expect(showsTaxYear(P2025, false, null, 'Nicht umlagefähig', '2026')).toBe(true)
    expect(showsTaxYear(P2025, false, null, 'Nicht umlagefähig', '2025')).toBe(false)
    expect(showsTaxYear(P2025, false, null, 'Nicht umlagefähig', '')).toBe(false)
  })
  test('S1: das Jahr im Formular steht in den Optionen, auch außerhalb der Spanne', () => {
    const datiert = form({ category: 'Nicht umlagefähig', paidOn: '2030-03-10' })
    const umgestellt = keepPaidOnYear(datiert, withCategory(datiert, 'Entnahme Erhaltungsrücklage', UNITS, []), P2025)
    expect(umgestellt.taxYear).toBe('2030')
    expect(taxYearOptions({ startYear: 2025, endYear: 2025 }, null, Number(umgestellt.taxYear))).toEqual([2024, 2025, 2026, 2027, 2028, 2030])
    expect(taxYearOptions({ startYear: 2025, endYear: 2025 }, 2031, 2030)).toEqual([2024, 2025, 2026, 2027, 2028, 2030, 2031])
  })
})

// #262 PR 3 (Entwurf E-9): die Wahl der Verteilung nach § 82b EStDV im Kostenformular. Das Feld nur, wo `allowsSpread`
// gilt (shared/spread.ts); sonst schickt der Rumpf `null`, damit ein Wechsel der Kostenart nicht in eine Ablehnung (400)
// läuft. Die Rückfragen sind die des Servers (`spreadQuestions`).
describe('Verteilung nach § 82b EStDV (#262 PR 3)', () => {
  const P2026 = calendarYearPeriod(2026)
  const KEY = calendarPeriod(2026)
  test('das Feld nur bei „Nicht umlagefähig“ und „Entnahme Erhaltungsrücklage“ mit einem Betrag über 0', () => {
    expect(showsSpread(form({ category: 'Nicht umlagefähig' }))).toBe(true)
    expect(showsSpread(form({ category: 'Entnahme Erhaltungsrücklage' }))).toBe(true)
    expect(showsSpread(form({ category: 'Zuführung Erhaltungsrücklage' }))).toBe(false)
    expect(showsSpread(form({ category: 'Grundsteuer' }))).toBe(false)
    expect(showsSpread(form({ category: 'Nicht umlagefähig', amount: '-50,00' }))).toBe(false)
    expect(showsSpread(form({ category: 'Nicht umlagefähig', amount: '0' }))).toBe(false)
    // Solange noch kein Betrag dasteht, bleibt das Feld (es flackert nicht beim Tippen).
    expect(showsSpread(form({ category: 'Nicht umlagefähig', amount: '' }))).toBe(true)
  })
  test('Optionen: der gespeicherte Wert steht in der Auswahl, angezeigt wie gespeichert', () => {
    const f = itemToForm({ id: 'x', propertyId: 'p', period: KEY, category: 'Nicht umlagefähig', description: 'Dach', amountCents: 1_000_000, key: 'area', spreadYears: 3 } as CostItemOf)
    expect(f.spreadYears).toBe('3')
    expect(spreadOptions.map((o) => o.value)).toContain(f.spreadYears)
    expect(spreadOptions.find((o) => o.value === f.spreadYears)?.label).toBe('auf 3 Jahre')
    expect(itemToForm({ id: 'y', propertyId: 'p', period: KEY, category: 'Grundsteuer', description: 'GS', amountCents: 1, key: 'area' } as CostItemOf).spreadYears).toBe('')
  })
  test('costItemBody schickt die Wahl als Zahl, ohne Wahl und wo nicht verteilt werden kann `null`', () => {
    const b = (f: ItemForm) => { const r = buildCostItemBody(f, UNITS, P2026); if ('error' in r) return expect.unreachable(r.error); return r.body }
    expect(b(form({ category: 'Nicht umlagefähig', spreadYears: '3' })).spreadYears).toBe(3)
    expect(b(form({ category: 'Nicht umlagefähig', spreadYears: '' })).spreadYears).toBeNull()
    expect(b(form({ category: 'Grundsteuer', spreadYears: '3' })).spreadYears).toBeNull()
    expect(b(form({ category: 'Nicht umlagefähig', amount: '-10,00', spreadYears: '3' })).spreadYears).toBeNull()
  })
  test('Wechsel der Kostenart leert die Wahl und sagt es', () => {
    const verteilt = form({ id: 'x', category: 'Nicht umlagefähig', spreadYears: '4' })
    const um = keepSpread(withCategory(verteilt, 'Grundsteuer', UNITS, []))
    expect(um.spreadYears).toBe('')
    expect(keepSpread(withCategory(verteilt, 'Entnahme Erhaltungsrücklage', UNITS, [])).spreadYears).toBe('4')
    const stored = { spreadYears: 4 as const, category: 'Nicht umlagefähig' }
    expect(droppedSpreadText(stored, um)).toBe('Die Verteilung auf 4 Jahre entfällt: Die Kostenart „Grundsteuer“ lässt sich für die Steuer nicht verteilen. Vor dem Speichern fragt Mietfuchs nach.')
    expect(droppedSpreadText(stored, form({ category: 'Nicht umlagefähig', amount: '-5,00', spreadYears: '4' }))).toBe('Die Verteilung auf 4 Jahre entfällt: Eine Gutschrift wird nicht verteilt, sie mindert die Werbungskosten im Jahr, in dem sie eingeht. Vor dem Speichern fragt Mietfuchs nach.')
    expect(droppedSpreadText(stored, verteilt)).toBeNull()
    expect(droppedSpreadText(undefined, um)).toBeNull()
  })
  test('Vorschau der Jahre aus Zahlungsdatum, Jahr der Zahlung und Zeitraum, mit den Raten auf den Cent', () => {
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '10.000,00', spreadYears: '3' }), P2026)?.replace(/\u00a0/g, ' '))
      .toBe('Abzug 2026 bis 2028: 3.333,34 €, 3.333,33 € und 3.333,33 €, vom ganzen Betrag gerechnet; ein privater Teil geht vorher ab, die Steuerübersicht nennt die Raten.')
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '10.000,00', spreadYears: '2', paidOn: '2027-01-15' }), P2026))
      .toMatch(/^Abzug 2027 bis 2028: je 5\.000,00\s€/)
    expect(spreadPreview(form({ category: 'Entnahme Erhaltungsrücklage', amount: '1.000,00', spreadYears: '5', taxYear: '2027' }), P2026)).toMatch(/^Abzug 2027 bis 2031: je 200,00\s€/)
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '1.000,00', spreadYears: '' }), P2026)).toBeNull()
    expect(spreadPreview(form({ category: 'Grundsteuer', amount: '1.000,00', spreadYears: '2' }), P2026)).toBeNull()
    // Durchsicht S3: mit dem Ende am Objekt die Raten bis dahin und der Rest; im Jahr der Zahlung nicht verteilt.
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '10.000,00', spreadYears: '5' }), P2026, 2027)?.replace(/\u00a0/g, ' '))
      .toMatch(/^Abzug 2026 bis 2027 \(Rest 2027\): 2\.000,00 € und 8\.000,00 €, vom ganzen Betrag/)
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '10.000,00', spreadYears: '5' }), P2026, 2026)?.replace(/\u00a0/g, ' '))
      .toMatch(/^Nicht verteilt: Die Verteilung endet am Objekt 2026, im Jahr der Zahlung; Abzug ganz 2026\./)
    expect(spreadPreview(form({ category: 'Nicht umlagefähig', amount: '10.000,00', spreadYears: '2' }), P2026, 2025)).toMatch(/^Abzug 2026 bis 2027: je 5\.000,00\s€/)
  })
  test('Rückfragen wie der Server: beim Ändern ja, beim Anlegen nein, beim Löschen mit den entfallenden Anteilen', () => {
    const stored = { period: KEY, spreadYears: 3 as const }
    expect(spreadChange(null, { period: KEY, paidOn: null, taxYear: null, spreadYears: 3 })).toEqual([])
    const asked = spreadChange(stored, { period: KEY, paidOn: null, taxYear: null, spreadYears: null })
    expect(asked[0]).toBe('Ohne Verteilung zählt die Position für die Steuer ganz im Jahr 2026; die Anteile 2027 bis 2028 entfallen.')
    expect(asked).toContain('Die Wahl ist an die Erklärung des ersten Jahres gebunden.')
    expect(spreadChange(stored, { period: KEY, paidOn: null, taxYear: null, spreadYears: 3 })).toEqual([])
    expect(spreadChange(stored, { period: KEY, paidOn: '2027-02-01', taxYear: null, spreadYears: 3 })[0]).toBe('Die Verteilung beginnt dann 2027 statt 2026: Abzug 2027 bis 2029 statt 2026 bis 2028.')
    expect(spreadChange(stored, { period: KEY, paidOn: null, taxYear: null, spreadYears: 5 }, ['01.01.–30.06.2027'])).toContain('Die Wahl gilt für die ganze Rechnung und wird auch an den übrigen Teilen (01.01.–30.06.2027) gespeichert.')
    expect(spreadDeleteText(stored)).toMatch(/^Die Anteile 2027 bis 2028 entfallen damit\. Die Wahl ist an die Erklärung des ersten Jahres gebunden\./)
    expect(spreadDeleteText({ period: KEY })).toBe('')
    // K2: eine nie gerechnete Wahl (Ablage von Hand an einer Grundsteuer) nennt keine entfallenden Anteile.
    expect(spreadDeleteText({ period: KEY, spreadYears: 3, category: 'Grundsteuer', amountCents: 60_000 })).toMatch(/^An dieser Position war eine Verteilung gespeichert, die Mietfuchs nie gerechnet hat/)
  })
})

// ---------- Bezugszähler und verteilter Rest (#98, Entwurf 2026-11-04-virtuelle-zaehler-design.md, „Oberfläche“) ----------
describe('Allgemeinverbrauch im Kostenformular (#98)', () => {
  const u = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id.toUpperCase(), areaM2: 50, participates: true, ...over })
  const units = [u('eg'), u('og'), u('garage', { areaM2: 0 })]
  const m = (id: string, unitId: string | null, over: Partial<Meter> = {}): Meter => ({ id, propertyId: 'p', name: id, unitId, type: 'kaltwasser', unit: 'm³', ...over })
  const meters: Meter[] = [
    m('haupt', null),
    m('wg', null, { scope: 'common', name: 'WG-Zähler' }),
    m('garten', null, { scope: 'common', name: 'Garten' }),
    m('w-eg', 'eg'), m('w-og', 'og'),
    m('s-eg', 'eg', { type: 'strom' }),
    m('heiz', null, { scope: 'common', heatingPlantId: 'pl', heatingRole: 'supply' }),
  ]
  const water = (patch: Partial<ItemForm> = {}) => form({ category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', ...patch })
  const on = (patch: Partial<MeterRest> = {}): MeterRest => ({ referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [], ...patch })

  test('ohne Angabe ist nichts eingeschaltet, der Rumpf schickt null (wie bisher)', () => {
    expect(EMPTY_ITEM_FORM.meterRest).toBeNull()
    expect(showsMeterRest(water())).toBe(true)
    const built = buildCostItemBody(water(), units, 2025)
    if (!('body' in built)) return expect.fail(JSON.stringify(built))
    expect(built.body.meterRest).toBeNull()
  })

  test('nur nach Verbrauch bei Kaltwasser, Strom und Sonstigem, nie bei Heizung', () => {
    expect(showsMeterRest(water({ key: 'area' }))).toBe(false)
    expect(showsMeterRest(water({ meterType: 'warmwasser' }))).toBe(false)
    expect(showsMeterRest(water({ meterType: 'strom' }))).toBe(true)
    expect(showsMeterRest(water({ meterType: 'sonstig' }))).toBe(true)
    expect(showsMeterRest(water({ meterType: '' }))).toBe(false)
    expect(showsMeterRest(water({ category: 'Heizung und Warmwasser' }))).toBe(false)
  })

  test('Einschalten: Hauptzähler, ohne Liste, keine Zwischenzähler; der Rumpf trägt die Angabe', () => {
    const f = withMeterRestKey(water(), 'persons')
    expect(f.meterRest).toEqual(on({ key: 'persons' }))
    expect(withMeterRestKey(f, 'off').meterRest).toBeNull()
    expect(withMeterRestKey(f, 'meter').meterRest).toEqual(on({ key: 'meter' }))
    const built = buildCostItemBody(f, units, 2025)
    if (!('body' in built)) return expect.fail(JSON.stringify(built))
    expect(built.body.meterRest).toEqual(on({ key: 'persons' }))
  })

  test('Auswahl: nur die Sparte der Position, ohne Heizanlage; gespeicherte Werte stehen immer darin', () => {
    const c = meterRestChoices(withMeterRestKey(water(), 'area'), meters, units)
    expect(c.references.map((o) => o.value)).toEqual(['', 'wg', 'garten'])
    expect(c.references[0]?.label).toBe('Hauptzähler „haupt“')
    expect(c.behind.map((o) => o.value)).toEqual(['w-eg', 'w-og'])
    expect(c.behind[0]?.label).toBe('w-eg (EG)')
    expect(c.subs.map((o) => o.value)).toEqual(['wg', 'garten'])
    // Ein Bezugszähler ist kein Zwischenzähler.
    const wg = withReference(withMeterRestKey(water(), 'area'), 'wg', meters, units)
    expect(meterRestChoices(wg, meters, units).subs.map((o) => o.value)).toEqual(['garten'])
    // Ein gespeicherter Bezug, den die Liste nicht kennt, steht trotzdem darin (angezeigt gleich gespeichert).
    const odd = water({ meterRest: on({ referenceMeterId: 'weg', behindMeterIds: [] }) })
    expect(meterRestChoices(odd, meters, units).references.map((o) => o.value)).toContain('weg')
    // Die Wahl „Verbrauch ohne eigenen Zähler“: fünf Antworten; „wie bisher“ mit Zwischenzähler zeigt sie als „tragen Sie“.
    expect(meterRestKeyOptions().map((o) => o.value)).toEqual(['off', 'meter', 'area', 'persons', 'units'])
    expect(meterRestChoiceOf(water({ meterRest: on({ key: 'standard' }) }))).toBe('off')
    expect(meterRestChoiceOf(water())).toBe('off')
    // Durchsicht: Ein gespeicherter Zähler dahinter, den die Liste nicht mehr anbietet, steht als Häkchen darin.
    const strayBehind = water({ meterRest: on({ referenceMeterId: 'wg', behindMeterIds: ['s-eg'] }) })
    expect(meterRestChoices(strayBehind, meters, units).behind.map((o) => o.value)).toContain('s-eg')
  })

  test('Bezug ungleich Hauptzähler: die Liste ist mit den Zählern der Verteilbasis vorbelegt', () => {
    const f = withReference(withMeterRestKey(water(), 'area'), 'wg', meters, units)
    expect(f.meterRest).toMatchObject({ referenceMeterId: 'wg', behindMeterIds: ['w-eg', 'w-og'] })
    // Mit Teilnehmern nur deren Zähler.
    const og = withReference(withMeterRestKey(water({ participants: ['og'] }), 'area'), 'wg', meters, units)
    expect(og.meterRest?.behindMeterIds).toEqual(['w-og'])
    // Zurück zum Hauptzähler: wieder ohne Liste (alle Zähler der Wohnungen).
    expect(withReference(f, '', meters, units).meterRest).toMatchObject({ referenceMeterId: null, behindMeterIds: null })
    // Wer einen Zähler abhakt, nimmt ihn aus der Liste; eine leere Liste ist eine Angabe (Allgemeinstrom).
    const none = toggleBehind(toggleBehind(f, 'w-eg', false), 'w-og', false)
    expect(none.meterRest?.behindMeterIds).toEqual([])
    expect('body' in buildCostItemBody(none, units, 2025)).toBe(true)
  })

  test('Problem am Feld, wenn bei einem Bezug ungleich Hauptzähler keine Liste gewählt ist', () => {
    const f = water({ meterRest: on({ referenceMeterId: 'wg', behindMeterIds: null }) })
    const built = buildCostItemBody(f, units, 2025)
    if (!('problems' in built)) return expect.fail('ohne Liste gespeichert')
    expect(built.problems).toEqual([{ field: 'meterRest', short: 'Bitte wählen', text: expect.stringMatching(/^Zähler hinter dem Bezugszähler: /) }])
  })

  test('Durchsicht I2: Wechsel weg und zurück stellt die Angabe wieder her; gesendet wird sie nur, wo sie gilt', () => {
    const f = withReference(withMeterRestKey(water(), 'area'), 'wg', meters, units)
    const area = withKey(f, 'area', ['kaltwasser'])
    expect(meterRestDroppedText(area)).toMatch(/werden beim Speichern entfernt/)
    const built = buildCostItemBody(area, units, 2025)
    if (!('body' in built)) return expect.fail(JSON.stringify(built))
    expect(built.body.meterRest).toBeNull()
    const back = withKey(area, 'meter', ['kaltwasser'])
    expect(back.meterRest).toEqual(f.meterRest)
    expect(meterRestDroppedText(back)).toBeNull()
    // Sparte ohne Bezugszähler und zurück.
    const warm = withMeterRestType(f, 'warmwasser')
    expect(meterRestDroppedText(warm)).toMatch(/werden beim Speichern entfernt/)
    expect(withMeterRestType(warm, 'kaltwasser').meterRest).toEqual(f.meterRest)
    // Andere passende Sparte: die Zähler fallen mit Satz heraus, die Antwort bleibt; zurück gelten sie wieder.
    const power = withMeterRestType(f, 'strom')
    expect(power.meterRest).toEqual(on({ key: 'area' }))
    expect(meterRestDroppedText(power)).toMatch(/^Bezugszähler, Zähler dahinter und Zwischenzähler der Sparte „Kaltwasser“/)
    const again = withMeterRestType(power, 'kaltwasser')
    expect(again.meterRest).toEqual(f.meterRest)
    expect(meterRestDroppedText(again)).toBeNull()
    // Über eine dritte Sparte hinweg ebenso.
    expect(withMeterRestType(withMeterRestType(power, 'warmwasser'), 'kaltwasser').meterRest).toEqual(f.meterRest)
    // Ohne Angabe gibt es nichts zu sagen.
    expect(meterRestDroppedText(withKey(water(), 'area', ['kaltwasser']))).toBeNull()
  })

  // Abschlussdurchsicht I4: gemerkt wird je Sparte, bei jedem Wechsel neu. Vorher kam beim Zurück auf Strom die Angabe zum
  // Kaltwasser wieder, und die Einstellung zum Allgemeinstrom war still verloren.
  test('Sparte wechseln: jede Sparte behält ihre eigene Angabe, auch nach Bearbeiten', () => {
    const elec: Meter[] = [...meters, m('as', null, { type: 'strom', scope: 'common', name: 'Allgemeinstrom' })]
    const wasser = withSubTarget(withMeterRestKey(water(), 'area'), 'garten', 'excluded', units)
    const strom = withReference(withMeterRestType(wasser, 'strom'), 'as', elec, units)
    expect(strom.meterRest?.referenceMeterId).toBe('as')
    const sonst = withMeterRestType(strom, 'sonstig')
    expect(sonst.meterRest?.referenceMeterId).toBeNull()
    const back = withMeterRestType(sonst, 'strom')
    expect(back.meterRest).toEqual(strom.meterRest)
    expect(withMeterRestType(back, 'kaltwasser').meterRest).toEqual(wasser.meterRest)
  })

  // M4: Eine andere Kostenart nimmt den Vorschlag, nie die Angabe der bisherigen Sparte.
  test('Kostenart wechseln: der Vorschlag für Strom bekommt nicht den Rest-Schlüssel des Wassers', () => {
    const wasser = withMeterRestKey(water(), 'persons')
    const strom = keepMeterRest(wasser, { ...wasser, category: 'Beleuchtung/Allgemeinstrom', meterType: 'strom', meterRest: null, meterRestKept: {} })
    expect(strom.meterRest).toBeNull()
  })

  test('Abschlussdurchsicht I2: Zwischenzähler bei „tragen Sie (wie bisher)“ speichert den Rest-Schlüssel standard, mit und ohne Eigennutzung', () => {
    // Einliegerwohnung des Vermieters ohne Zähler, die übrigen gemessen; Gartenwasser zählt beim Abwasser nicht.
    const own = [u('elw', { participates: false, selfUsed: true }), u('eg'), u('og')]
    const f = withSubTarget(water(), 'garten', 'excluded', own)
    expect(meterRestChoiceOf(f)).toBe('off')
    const built = buildCostItemBody(f, own, 2025)
    if (!('body' in built)) return expect.fail(JSON.stringify(built))
    expect(built.body.meterRest).toEqual({ key: 'standard', referenceMeterId: null, behindMeterIds: null, unitIds: null, subMeters: [{ meterId: 'garten', target: 'excluded' }] })
    // Ohne selbstgenutzte Einheit derselbe Schlüssel: Wer den Rest trägt, entscheidet die Abrechnung wie bisher (#116).
    expect(withSubTarget(water(), 'garten', 'landlord', units).meterRest).toMatchObject({ key: 'standard', subMeters: [{ meterId: 'garten', target: 'landlord' }] })
    // Der letzte Zwischenzähler weg: wieder ohne Angabe.
    expect(withSubTarget(f, 'garten', 'none', own).meterRest).toBeNull()
    // „tragen Sie“ aus einer anderen Antwort behält die Zwischenzähler am Hauptzähler; ohne sie ohne Angabe.
    const area = withSubTarget(withReference(withMeterRestKey(water(), 'area'), 'wg', meters, units), 'garten', 'excluded', units)
    expect(withMeterRestKey(area, 'off', units).meterRest).toEqual(on({ key: 'standard', subMeters: [{ meterId: 'garten', target: 'excluded' }] }))
    expect(withMeterRestKey(withMeterRestKey(water(), 'area'), 'off', units).meterRest).toBeNull()
  })

  // Nachprüfung der Abschlussdurchsicht: „wie bisher“ nur mit allen Wohnungen und am Hauptzähler; sonst eine Meldung am Feld statt eines Rumpfs,
  // den der Server ablehnte. Auch wenn die Teilnehmer erst danach eingeschränkt werden.
  test('„tragen Sie (wie bisher)“ mit Zwischenzähler und eingeschränkten Teilnehmern: Meldung statt Rumpf', () => {
    const limited = withSubTarget(water({ participants: ['eg'] }), 'garten', 'landlord', units)
    const built = buildCostItemBody(limited, units, 2025)
    if (!('problems' in built)) return expect.fail(JSON.stringify(built))
    expect(built.problems.map((p) => p.text).join(' ')).toMatch(/„wie bisher: nach den Wohnungszählern“ geht nur/)
    const later = { ...withSubTarget(water(), 'garten', 'landlord', units), participants: ['eg'] }
    expect('problems' in buildCostItemBody(later, units, 2025)).toBe(true)
    // Alle Wohnungen angehakt heißt alle: keine Meldung.
    const all = { ...later, participants: ['eg', 'og', 'garage'] }
    expect('body' in buildCostItemBody(all, units, 2025)).toBe(true)
  })

  test('Abschlussdurchsicht I2: gespeicherte Schlüssel Vermieter und Eigenanteil stehen als eigene Antwort da und bleiben beim Speichern', () => {
    const landlord = water({ meterRest: on({ key: 'landlord' }) })
    expect(meterRestChoiceOf(landlord)).toBe('landlord')
    expect(meterRestKeyOptions(landlord.meterRest).map((o) => o.value)).toEqual(['off', 'meter', 'area', 'persons', 'units', 'landlord'])
    expect(meterRestChoiceOf(water({ meterRest: on({ key: 'selfUse' }) }))).toBe('selfUse')
    // Ohne Zwischenzähler bleibt die gespeicherte Angabe stehen, auch wenn ein Zwischenzähler wieder herausgenommen wird.
    const kept = withSubTarget(withSubTarget(landlord, 'garten', 'excluded', units), 'garten', 'none', units)
    expect(kept.meterRest).toEqual(on({ key: 'landlord' }))
    // „tragen Sie (wie bisher)“ gewählt: ohne Zwischenzähler wieder ohne Angabe.
    expect(withMeterRestKey(landlord, 'off', units).meterRest).toBeNull()
  })

  // Browserprüfung 0.16.0 (S6): Am Zwischenzähler stand nur „tragen Sie“, direkt neben „tragen Sie (wie bisher)“ beim Rest,
  // das etwas anderes bedeutet. Die Antwort am Zwischenzähler nennt den Vermieter und ist von jeder Antwort beim Rest
  // verschieden.
  test('Zwischenzähler: „tragen Sie als Vermieter“, nicht zu verwechseln mit den Antworten beim Rest', () => {
    const f = withMeterRestKey(water(), 'area')
    const labels = subTargetOptions(f, 'garten', units)
    expect(labels.find((o) => o.value === 'landlord')?.label).toBe('tragen Sie als Vermieter')
    const restLabels = meterRestKeyOptions({ ...on({ key: 'landlord' }) }).map((o) => o.label)
    for (const o of labels) expect(restLabels).not.toContain(o.label)
    expect(labels.every((o) => o.label !== 'tragen Sie')).toBe(true)
  })

  test('Zwischenzähler mit Ziel: angezeigter Wert gleich gespeichertem, die Garage direkt', () => {
    const f = withMeterRestKey(water(), 'area')
    const values = subTargetOptions(f, 'garten', units).map((o) => o.value)
    expect(values).toEqual(['none', 'excluded', 'landlord', 'selfUse', 'area', 'persons', 'units', 'direct:eg', 'direct:og', 'direct:garage'])
    const garage = withSubTarget(f, 'garten', 'direct:garage', units)
    expect(garage.meterRest?.subMeters).toEqual([{ meterId: 'garten', target: { key: 'direct', unitIds: ['garage'] } }])
    expect(subTargetValue(garage, 'garten')).toBe('direct:garage')
    expect(withSubTarget(garage, 'garten', 'none', units).meterRest?.subMeters).toEqual([])
    expect(withSubTarget(f, 'garten', 'excluded', units).meterRest?.subMeters).toEqual([{ meterId: 'garten', target: 'excluded' }])
  })

  test('Durchsicht I4: eine Gruppe auf gewählte Wohnungen (Waschküche, Gartenwasser an die Nutzer)', () => {
    const f = withSubTarget(withMeterRestKey(water(), 'area'), 'garten', 'persons', units)
    expect(subGroupUnits(f, 'garten')).toEqual(['eg', 'og', 'garage'])
    const two = toggleSubUnit(f, 'garten', 'garage', false)
    expect(two.meterRest?.subMeters).toEqual([{ meterId: 'garten', target: { key: 'persons', unitIds: ['eg', 'og'] } }])
    expect(subTargetValue(two, 'garten')).toBe('persons')
    // Ein anderer Gruppenschlüssel behält die Wohnungen.
    expect(withSubTarget(two, 'garten', 'area', units).meterRest?.subMeters).toEqual([{ meterId: 'garten', target: { key: 'area', unitIds: ['eg', 'og'] } }])
    // Keine Wohnung: Meldung am Feld.
    const none = toggleSubUnit(toggleSubUnit(two, 'garten', 'eg', false), 'garten', 'og', false)
    const built = buildCostItemBody(none, units, 2025)
    if (!('problems' in built)) return expect.fail('ohne Wohnung gespeichert')
    expect(built.problems.map((p) => p.text)).toEqual([expect.stringMatching(/^Zwischenzähler: /)])
  })

  test('nur auf bestimmte Wohnungen: abgewählt wird die Liste, alle angehakt heißt alle, keine ist eine Meldung', () => {
    const f = withMeterRestKey(water(), 'area')
    const basis = ['eg', 'og', 'garage']
    const two = toggleRestUnit(f, 'garage', false, basis)
    expect(two.meterRest?.unitIds).toEqual(['eg', 'og'])
    expect(toggleRestUnit(two, 'garage', true, basis).meterRest?.unitIds).toBeNull()
    const none = toggleRestUnit(toggleRestUnit(two, 'eg', false, basis), 'og', false, basis)
    expect(none.meterRest?.unitIds).toEqual([])
    const built = buildCostItemBody(none, units, 2025)
    if (!('problems' in built)) return expect.fail('ohne Empfänger gespeichert')
    expect(built.problems).toEqual([{ field: 'meterRest', short: 'Bitte wählen', text: expect.stringMatching(/wenigstens eine Wohnung/) }])
  })

  test('Durchsicht I3: Teilnehmer eingegrenzt, Empfänger und Gruppen außerhalb sind sichtbar und eine Meldung', () => {
    const f = toggleSubUnit(withSubTarget(toggleRestUnit(withMeterRestKey(water(), 'area'), 'garage', false, ['eg', 'og', 'garage']), 'garten', 'units', units), 'garten', 'eg', false)
    const narrowed = { ...f, participants: ['og', 'garage'] }
    expect(restUnitChoices(narrowed, units, narrowed.meterRest?.unitIds ?? null)).toEqual([
      { id: 'og', label: 'OG', outside: false }, { id: 'garage', label: 'GARAGE', outside: false }, { id: 'eg', label: 'EG (nicht beteiligt)', outside: true },
    ])
    const built = buildCostItemBody(narrowed, units, 2025)
    if (!('problems' in built)) return expect.fail('außerhalb der Teilnehmer gespeichert')
    expect(built.problems).toEqual([{ field: 'meterRest', short: 'Nicht beteiligt', text: expect.stringMatching(/EG ist nicht an dieser Position beteiligt/) }])
    // Häkchen heraus: geht durch.
    const fixed = toggleRestUnit(narrowed, 'eg', false, ['og', 'garage'])
    expect('body' in buildCostItemBody(fixed, units, 2025)).toBe(true)
  })

  test('Formular aus einer gespeicherten Position und zurück: die Angabe bleibt, wie sie ist', () => {
    const rest = on({ referenceMeterId: 'wg', behindMeterIds: ['w-og'], key: 'units', unitIds: ['og'], subMeters: [{ meterId: 'garten', target: 'selfUse' }] })
    const item: CostItemOf = { id: 'c1', propertyId: 'p', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 10_000, key: 'meter', meterType: 'kaltwasser', meterRest: rest }
    const f = itemToForm(item)
    expect(f.meterRest).toEqual(rest)
    const built = buildCostItemBody(f, units, 2025)
    if (!('body' in built)) return expect.fail(JSON.stringify(built))
    expect(built.body.meterRest).toEqual(rest)
    expect(itemToForm({ ...item, meterRest: undefined }).meterRest).toBeNull()
  })
})

// Abschlussdurchsicht von #98, I1: Der Abzug beim Betriebsstrom übernimmt auch Bezugszähler und Rest seiner Stromrechnung.
test('Betriebsstrom: Abzug übernimmt Bezugszähler und Rest der Stromrechnung', () => {
  const meterRest: MeterRest = { referenceMeterId: 'as', behindMeterIds: [], key: 'area', unitIds: null, subMeters: [] }
  const strom: CostItemOf = { id: 'strom', propertyId: 'o', period: periodKey('2025-01'), category: 'Beleuchtung/Allgemeinstrom', description: 'Hausstrom 2025', amountCents: 100000, key: 'meter', meterType: 'strom', meterRest }
  const hand = withDeductionChoice({ ...EMPTY_ITEM_FORM, category: 'Beleuchtung/Allgemeinstrom', amount: '-300,00', key: 'area' }, 'service')
  const mit = withGeneralChoice(hand, 'strom', [strom])
  expect([mit.key, mit.meterType, mit.meterRest]).toEqual(['meter', 'strom', meterRest])
})

// Zimmer einer Wohnung (#573): Der Zähler der Wohnung geht auf die Zimmer, nach Fläche oder Personentagen.
describe('Zähler der Wohnung auf die Zimmer verteilen', () => {
  const wg = unit('wg', { name: 'WG' })
  const z1 = unit('z1', { parentUnitId: 'wg' })
  const z2 = unit('z2', { parentUnitId: 'wg' })
  const flatMeter = { type: 'kaltwasser' as const, unitId: 'wg' }
  const meterForm = (patch: Partial<ItemForm> = {}) => form({ key: 'meter', meterType: 'kaltwasser', ...patch })

  test('die Auswahl steht nur bei Verbrauch einer Sparte, wenn in der Basis eine Wohnung mit Zimmern und Zähler der Sparte liegt', () => {
    const units = [wg, z1, z2, unit('eg')]
    expect(showsRoomSplit(meterForm(), units, [flatMeter])).toBe(true)
    // andere Sparte als der Zähler der Wohnung
    expect(showsRoomSplit(meterForm({ meterType: 'strom' }), units, [flatMeter])).toBe(false)
    // kein Zähler an der Wohnung
    expect(showsRoomSplit(meterForm(), units, [{ type: 'kaltwasser', unitId: 'eg' }])).toBe(false)
    // keine Wohnung mit Zimmern
    expect(showsRoomSplit(meterForm(), [unit('eg'), unit('og')], [{ type: 'kaltwasser', unitId: 'eg' }])).toBe(false)
    // anderer Schlüssel
    expect(showsRoomSplit(meterForm({ key: 'area' }), units, [flatMeter])).toBe(false)
    // Teilnehmer ohne ein Zimmer der Wohnung: die Wohnung liegt nicht in der Basis
    expect(showsRoomSplit(meterForm({ participants: ['eg'] }), units, [flatMeter])).toBe(false)
    expect(showsRoomSplit(meterForm({ participants: ['z1', 'eg'] }), units, [flatMeter])).toBe(true)
  })

  test('die Optionen: Fläche und Personentage, der Wert der Auswahl steht in den Optionen', () => {
    expect(ROOM_SPLIT_OPTIONS.map((o) => o.label)).toEqual(['Fläche', 'Personentagen'])
    for (const choice of ['area', 'persons'] as const) {
      expect(ROOM_SPLIT_OPTIONS.map((o) => o.value)).toContain(itemToFormOf({ ...itemOf('meter'), roomSplit: choice }).roomSplit)
    }
    // ohne Angabe zeigt die Auswahl „Fläche“, das ist die Voreinstellung der Berechnung
    expect(itemToFormOf(itemOf('meter')).roomSplit).toBe('area')
  })

  test('gespeichert wird roomSplit nur beim Schlüssel „nach Verbrauch“; Fläche ist die Voreinstellung und bleibt ungespeichert', () => {
    const units = [wg, z1, z2]
    const persons = buildCostItemBody(meterForm({ roomSplit: 'persons' }), units, 2025)
    expect(persons).toHaveProperty('body.roomSplit', 'persons')
    expect(buildCostItemBody(meterForm({ roomSplit: 'area' }), units, 2025)).toHaveProperty('body.roomSplit', null)
    const other = buildCostItemBody(form({ key: 'area', roomSplit: 'persons' }), units, 2025)
    expect(other).toHaveProperty('body.roomSplit', null)
  })

  test('Rundlauf: eine gespeicherte Personentage-Position bleibt Personentage', () => {
    const f = itemToFormOf({ ...itemOf('meter'), roomSplit: 'persons' })
    expect(buildCostItemBody({ ...f, meterType: 'kaltwasser' }, [wg, z1, z2], 2025)).toHaveProperty('body.roomSplit', 'persons')
  })
})

// Die Wohnung mit Zimmern bekommt selbst keinen Anteil (guardRoomRecipients, 400): Die Empfängerlisten des Formulars bieten sie nicht an.
describe('Wohnung mit Zimmern als Empfänger', () => {
  const wg = unit('wg', { name: 'WG' })
  const units = [wg, unit('z1', { parentUnitId: 'wg' }), unit('z2', { parentUnitId: 'wg' }), unit('eg')]

  test('ohne Nennung steht sie nicht in der Auswahl; was gespeichert ist, bleibt sichtbar', () => {
    expect(recipientUnits(units, []).map((u) => u.id)).toEqual(['z1', 'z2', 'eg'])
    expect(recipientUnits(units, ['wg']).map((u) => u.id)).toEqual(['wg', 'z1', 'z2', 'eg'])
  })

  test('genannt ist sie als Direktzuordnung, Teilnehmer, Anteil, Eigenbetrag, Empfänger des Rests oder Zielgruppe', () => {
    expect(namedRecipients(form({ directUnitId: 'wg' }))).toEqual(['wg'])
    expect(namedRecipients(form({ participants: ['wg', 'eg'] }))).toEqual(['wg', 'eg'])
    expect(namedRecipients(form({ customShares: { wg: '50', eg: '' } }))).toEqual(['wg'])
    expect(namedRecipients(form({ selfAmounts: { wg: '1,00', eg: '' } }))).toEqual(['wg'])
    const rest: MeterRest = { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: ['wg'], subMeters: [{ meterId: 'm', target: { key: 'area', unitIds: ['eg'] } }] }
    expect(namedRecipients(form({ meterRest: rest }))).toEqual(['wg', 'eg'])
    expect(namedRecipients(form())).toEqual([])
  })

  test('Teilnehmer: alle Zimmer und die Einheit angehakt heißt alle, auch wenn die Wohnung in der Liste fehlt', () => {
    const built = buildCostItemBody(form({ key: 'area', participants: ['z1', 'z2', 'eg'] }), recipientUnits(units, []), 2025)
    expect(built).toHaveProperty('body.participantUnitIds', null)
  })
})
const itemOf = (key: CostKey): CostItemOf => ({
  id: 'c1', propertyId: 'objekt-1', period: periodKey('2025-01'), category: 'Wasser', description: 'Wasser', amountCents: 10000, key, meterType: 'kaltwasser',
})

// Messdienst mit Vorauszahlungen: Druckt die Einzelabrechnung Kosten, Vorauszahlung und Saldo, gehören die Kosten ins Feld.
// Wer den Saldo einträgt, rechnet die Vorauszahlung doppelt an (sie steht in der Staffel des Mietverhältnisses). Der Satz
// am Feld sagt es, und ein negativer Betrag (ein Guthaben) wird nicht mehr still als 0 gezählt.
describe('Einzelbeträge: die Kosten des Mieters, nicht sein Saldo', () => {
  test('der Satz am Feld nennt Kosten, Vorauszahlung und Saldo', () => {
    expect(AMOUNTS_HELP).toBe('Die Kosten je Mieter aus der Einzelabrechnung, etwa vom Messdienst; rechnet er mehrere Kostenarten in einer Abrechnung ab, nur den Teil dieser Kostenart (bei Heizung und Warmwasser die Zwischensumme der Heiz- und Warmwasserkosten, nicht die Gesamtkosten des Nutzers). Nennt sie auch Vorauszahlungen und eine Nachzahlung oder ein Guthaben, tragen Sie die Kosten ein, nicht diesen Saldo: Die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an. Bei einem Mieterwechsel teilt der Messdienst selbst auf; den Rest trägt der Vermieter.')
  })
  test('ein negativer Einzelbetrag ist ein Saldo und wird benannt, statt als 0 zu zählen', () => {
    const f = form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '-45,20', t2: '400,00' } })
    expect(amountsSumText(f, UNITS)).toBe('Ein Einzelbetrag ist negativ. Einzutragen sind die Kosten, nie ein Guthaben oder eine Nachzahlung; die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an.')
    const own = [unit('u1', { participates: false, selfUsed: true }), unit('u2')]
    expect(amountsSumText(form({ key: 'amounts', amount: '800,00', selfAmounts: { u1: '-1' } }), own)).toMatch(/^Ein Einzelbetrag ist negativ/)
    // Speichern lässt sich das nicht, mit demselben Satz.
    expect(buildCostItemBody(f, UNITS, 2025)).toEqual({ error: 'Ein Einzelbetrag ist negativ. Einzutragen sind die Kosten, nie ein Guthaben oder eine Nachzahlung; die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an.' })
    expect(amountsSumText(form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '300,00', t2: '400,00' } }), UNITS)).toMatch(/700,00.*100,00 .*Vermieter/)
  })
})

// Bedienprüfung mit einer Musterabrechnung (27.11.2026): Ist die Heizung als „Messdienst“ eingerichtet, blieb eine neue
// Position „Heizung und Warmwasser“ auf „nach Wohnfläche“; wer nicht umstellte, verteilte die Heizkosten nach Fläche.
describe('Heizposition bei Abrechnung durch einen Messdienst', () => {
  const unit = (id: string): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true })
  const base = { items: [], year: 2025, propertyKind: null }
  test('eine neue Position „Heizung und Warmwasser“ bekommt „Einzelbeträge“ vorgeschlagen', () => {
    expect(withCategory(form(), 'Heizung und Warmwasser', [unit('a')], [], { ...base, serviceHeating: true })).toMatchObject({ key: 'amounts' })
    expect(withCategory(form(), 'Heizung und Warmwasser', [unit('a')], [], { ...base, serviceHeating: false })).toMatchObject({ key: 'area' })
    expect(withCategory(form(), 'Heizung und Warmwasser', [unit('a')], [], base)).toMatchObject({ key: 'area' })
    // Andere Kostenarten bleiben bei ihrem Vorschlag.
    expect(withCategory(form(), 'Grundsteuer', [unit('a')], [], { ...base, serviceHeating: true })).toMatchObject({ key: 'area' })
  })
  test('der Satz zum Rest nennt neben dem Leerstand den vorab abgezogenen CO₂-Anteil', () => {
    expect(amountsSumText(form({ key: 'amounts', amount: '800,00', tenancyAmounts: { t1: '300,00', t2: '400,00' } }), UNITS))
      .toBe('Summe 700,00 € - den Rest von 100,00 € trägt der Vermieter (etwa für Leerstand oder einen CO₂-Anteil, den der Messdienst vorab abgezogen hat)')
  })
})

// #724: Die Rechnung des Schornsteinfegers bei einer zentralen Heizanlage mit eigener Heizkostenabrechnung.
describe('#724: Schornsteinfeger bei zentraler Heizung', () => {
  const plant = (over: Partial<Parameters<typeof chimneySweepPlants>[0][number]> = {}) => ({ id: 'hp1', supply: 'central' as const, method: 'self' as const, source: 'building' as const, endsOn: null, ...over })
  const jahr = calendarYearPeriod(2025)
  const form = { ...EMPTY_ITEM_FORM, category: 'Schornsteinfeger', description: 'Schornsteinfeger 2025', amount: '120,00', key: 'units' as const, participants: ['u1'], notAgreed: ['t1'], directUnitId: 'u1' }

  test('gefragt wird nur bei „Schornsteinfeger“ und nur neben einer laufenden zentralen Anlage mit eigener Heizkostenabrechnung', () => {
    expect(chimneySweepQuestion(form, [plant()], jahr)).toBe(CHIMNEY_SWEEP_QUESTION)
    expect(CHIMNEY_SWEEP_QUESTION.text).toContain('§ 7 Abs. 2 HeizkostenV')
    expect(CHIMNEY_SWEEP_QUESTION.text).toContain('Kaminöfen, Gasthermen einzelner Wohnungen')
    expect(CHIMNEY_SWEEP_QUESTION.button).toBe('Auf „Heizung und Warmwasser“ umstellen')
    expect(chimneySweepQuestion({ ...form, category: 'Gartenpflege' }, [plant()], jahr)).toBeNull()
    expect(chimneySweepQuestion(form, [], jahr)).toBeNull()
    // Messdienst und freie Schlüssel: Das Umstellen ergäbe dort keine Position nach Heizkostenverordnung.
    expect(chimneySweepQuestion(form, [plant({ method: 'service' })], jahr)).toBeNull()
    expect(chimneySweepQuestion(form, [plant({ method: 'manual' })], jahr)).toBeNull()
    // Etagenheizung und stillgelegte Anlage.
    expect(chimneySweepQuestion(form, [plant({ supply: 'perUnit' })], jahr)).toBeNull()
    expect(chimneySweepQuestion(form, [plant({ endsOn: '2024-12-31' })], jahr)).toBeNull()
    expect(chimneySweepQuestion(form, [plant({ endsOn: '2025-03-31' })], jahr)).toBe(CHIMNEY_SWEEP_QUESTION)
  })

  test('Umstellen: Kostenart, Schlüssel und Teil „Betrieb“; Beschreibung und Betrag bleiben; nichts von der alten Zuordnung geht mit', () => {
    const nach = toCentralHeating(form)
    expect(nach).toMatchObject({ category: 'Heizung und Warmwasser', key: 'heatingSystem', heatingPart: 'operating', heatingTarget: '', description: 'Schornsteinfeger 2025', amount: '120,00', participants: null, notAgreed: [], named: [], pendingWhy: [], directUnitId: '', meterType: '' })
    // Die Anlage der Position: die einzige, die in Frage kommt, sonst bleibt die Wahl beim Vermieter.
    expect(chimneySweepPlants([plant(), plant({ id: 'hp2', method: 'service' })], jahr).map((p) => p.id)).toEqual(['hp1'])
    expect(chimneySweepPlants([plant(), plant({ id: 'hp2' })], jahr).map((p) => p.id)).toEqual(['hp1', 'hp2'])
  })

  // Durchsicht M2: Die eigene Heizkostenabrechnung gilt erst ab 2026. Für eine Position 2025 nähme der Server den
  // Schlüssel „nach Heizkostenverordnung“ nicht an (400), und die Berechnung meldete `heating.target-invalid`.
  test('Durchsicht M2: gefragt wird nur, wenn die eigene Heizkostenabrechnung im Zeitraum der Position gilt', () => {
    const ab2026 = plant({ selfSpans: [{ from: periodKey('2026-01'), until: null }] })
    expect(chimneySweepQuestion(form, [ab2026], jahr)).toBeNull()
    expect(chimneySweepQuestion(form, [ab2026], calendarYearPeriod(2026))).toBe(CHIMNEY_SWEEP_QUESTION)
    // Zurückgeschaltet zum 01.01.2026: 2025 rechnet noch nach der Verordnung, 2026 nicht mehr.
    const bis2026 = plant({ method: 'manual', selfSpans: [{ from: periodKey('2024-01'), until: periodKey('2026-01') }] })
    expect(chimneySweepQuestion(form, [bis2026], jahr)).toBe(CHIMNEY_SWEEP_QUESTION)
    expect(chimneySweepQuestion(form, [bis2026], calendarYearPeriod(2026))).toBeNull()
    // Eigene Heizperiode der Anlage: gefragt wird mit dem Schlüssel, den die Position bekäme.
    expect(chimneySweepPlants([ab2026], jahr, () => periodKey('2026-01')).map((p) => p.id)).toEqual(['hp1'])
  })

  // Durchsicht S5: Direkt einer Wohnung zugeordnet ist es die Feuerstätte dieser Wohnung; die Berechnung fragt dort nicht.
  test('Durchsicht S5: beim Schlüssel „direkt“ fragt das Formular nicht', () => {
    expect(chimneySweepQuestion({ ...form, key: 'direct' }, [plant()], jahr)).toBeNull()
  })
})

// #714: Nennt die Beschreibung einer umlagefähigen Position Rauchwarnmelder, sagt das Formular gleich, dass die Miete der
// Geräte nicht umlagefähig ist; nur Wartung oder „Nicht umlagefähig“ braucht keinen Satz.
describe('#714: Rauchwarnmelder im Kostenformular', () => {
  test('Miete genannt, unklar, nur Wartung, nicht umlagefähig', () => {
    expect(smokeDetectorHint(form({ category: 'Sonstige Betriebskosten', description: 'Rauchwarnmelder Miete und Wartung' }))).toBe('Die Miete von Rauchwarnmeldern ist nicht umlagefähig, ebenso wenig ihr Kauf (BGH VIII ZR 379/20); umlegbar sind nur die Kosten der Wartung als sonstige Betriebskosten, wenn der Mietvertrag sie nennt (BGH VIII ZR 117/21). Erfassen Sie die Miete als eigene Position mit der Kostenart „Nicht umlagefähig“ und hier nur die Wartung; enthält die Position nur die Miete, ändern Sie ihre Kostenart. Trennt die Rechnung beides nicht, fragen Sie den Anbieter nach dem Anteil der Miete. Der Hinweis richtet sich nach der Beschreibung.')
    expect(smokeDetectorHint(form({ category: 'Sonstige Betriebskosten', description: 'Rauchwarnmelder' }))).toMatch(/^Enthält der Betrag Miete, Kauf oder Einbau der Geräte\?/)
    expect(smokeDetectorHint(form({ category: 'Sonstige Betriebskosten', description: 'Rauchwarnmelder Wartung' }))).toBeNull()
    expect(smokeDetectorHint(form({ category: 'Nicht umlagefähig', description: 'Rauchwarnmelder Miete' }))).toBeNull()
    expect(smokeDetectorHint(form({ category: 'Sonstige Betriebskosten', description: 'Dachrinne' }))).toBeNull()
  })
})

// #713: der Satz zur Nutzerwechselgebühr steht nur, wo ein Messdienst abrechnet, und warnt vor der zweiten Position.
test('#713: Satz zur Nutzerwechselgebühr bei Einzelbeträgen nur für Heizung und Wasser', () => {
  expect(showsAmountsFeeHelp('Heizung und Warmwasser')).toBe(true)
  expect(showsAmountsFeeHelp('Wasser/Abwasser')).toBe(true)
  expect(showsAmountsFeeHelp('Gartenpflege')).toBe(false)
  expect(AMOUNTS_FEE_HELP).toMatch(/ziehen Sie sie von seinem Betrag ab, wenn der Mietvertrag sie ihm nicht auferlegt \(BGH VIII ZR 19\/07\)\. Der Betrag der Position bleibt.*eine eigene Position legen Sie dafür nicht an\./)
})

// B19 unter Last (#704): Die Vorbelegung „Einzelbeträge“ hing am Wechsel der Kostenart. Kamen die Heizanlagen erst danach an,
// blieb der Schlüssel auf „nach Wohnfläche“. Der Vorschlag folgt jetzt dem später geladenen Stand, nie gegen eine Wahl.
describe('Vorschlag, dessen Grundlage nach der Wahl der Kostenart ankommt', () => {
  const unit = (id: string): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true })
  const units = [unit('a')]
  const before = { items: [], year: 2025, propertyKind: null }
  const after = { ...before, serviceHeating: true }
  test('unberührt: Die Messdienst-Anlage kommt an, der Schlüssel wird „Einzelbeträge“', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], before)
    expect(opened.key).toBe('area')
    expect(withLateContext(opened, units, [], after)).toMatchObject({ key: 'amounts' })
  })
  test('ohne neue Grundlage kommt dasselbe Formular zurück', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], before)
    expect(withLateContext(opened, units, [], before)).toBe(opened)
  })
  test('eine Wahl des Nutzers bleibt, auch dieselbe wie der Vorschlag', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], before)
    const chosen = withKey(opened, 'custom', [], before)
    expect(withLateContext(chosen, units, [], after)).toBe(chosen)
    const back = withKey(chosen, 'area', [], before)
    expect(withLateContext(back, units, [], after)).toBe(back)
  })
  test('angefasste Angaben zum Schlüssel (Teilnehmer) zählen als Wahl', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], before)
    const touched = { ...opened, participants: ['a'] }
    expect(withLateContext(touched, units, [], after)).toBe(touched)
  })
  test('eine bestehende Position behält ihren Schlüssel', () => {
    const stored = { ...form({ id: 'c1', category: 'Heizung und Warmwasser', key: 'area' }), proposed: null }
    expect(withLateContext(stored, units, [], after)).toBe(stored)
  })
  // Durchsicht M1: Nicht nur die Angaben zum Schlüssel, jede Eingabe außer Betrag, Rechnungssteller, Beleg und Daten beendet
  // die späte Vorbelegung. Sonst setzte das Vorjahr „nach Wohnfläche“, und getippte Einzelbeträge wären unsichtbar.
  const prior: CostItemOf = { id: 'v', propertyId: 'p', period: periodKey('2024-01'), category: 'Heizung und Warmwasser', description: 'Heizung 2024', amountCents: 100000, key: 'area' }
  const service = { ...before, serviceHeating: true }
  const withPrior = { ...service, items: [prior] }
  test('späte Positionen: unberührt gilt der Schlüssel des Vorjahres', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], service)
    expect(opened.key).toBe('amounts')
    expect(withLateContext(opened, units, [], withPrior)).toMatchObject({ key: 'area' })
  })
  test('späte Positionen: getippte Einzelbeträge beenden die Vorbelegung', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], service)
    const typed = { ...opened, tenancyAmounts: { t1: '300,00' } }
    expect(withLateContext(typed, units, [], withPrior)).toBe(typed)
  })
  // Nachprüfung: Die Beschreibung tippt man üblich gleich nach der Kostenart. Sie beendet die späte Vorbelegung nicht, sonst
  // wäre der ursprüngliche Fehler zurück; nur bei einer breiten Kostenart bestimmt sie den Vorschlag und beendet sie.
  test('Beschreibung getippt, dann kommt die Messdienst-Anlage: „Einzelbeträge“', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], before)
    const typed = { ...opened, description: 'Heizkosten 2025' }
    expect(withLateContext(typed, units, [], after)).toMatchObject({ key: 'amounts', description: 'Heizkosten 2025' })
  })
  test('„Sonstige Betriebskosten“: Die Beschreibung bestimmt den Vorschlag und beendet die späte Vorbelegung', () => {
    const other: CostItemOf = { id: 's', propertyId: 'p', period: periodKey('2024-01'), category: 'Sonstige Betriebskosten', description: 'Dachrinne', amountCents: 10000, key: 'units' }
    const opened = withCategory(form(), 'Sonstige Betriebskosten', units, [], before)
    expect(withLateContext(opened, units, [], { ...before, items: [other] })).toBe(opened)
    const typed = { ...opened, description: 'Dachrinne' }
    expect(withLateContext(typed, units, [], { ...before, items: [other] })).toBe(typed)
  })
  // Nachprüfung K1: Was der Wechsel der Kostenart stehen lässt (Einzelbeträge, Zimmer, Teil und Ziel, Angaben zum Vertrag),
  // ist eine Eingabe; der Vorschlag danach gilt nicht als unberührt, und die Beträge bleiben sichtbar.
  test('Heizung mit Einzelbeträgen → Grundsteuer → Heizung: Das Vorjahr ändert den Schlüssel nicht', () => {
    const heating = withCategory(form(), 'Heizung und Warmwasser', units, [], service)
    const typed = { ...heating, tenancyAmounts: { t1: '300,00' } }
    const back = withCategory(withCategory(typed, 'Grundsteuer', units, [], service), 'Heizung und Warmwasser', units, [], service)
    expect(back).toMatchObject({ key: 'amounts', tenancyAmounts: { t1: '300,00' } })
    expect(withLateContext(back, units, [], withPrior)).toBe(back)
  })
  test.each([
    ['selfAmounts', { selfAmounts: { a: '10,00' } }],
    ['roomSplit', { roomSplit: 'persons' as const }],
    ['heatingPart', { heatingPart: 'fuel' as const }],
    ['heatingTarget', { heatingTarget: 'both' as const }],
    ['notAgreed', { notAgreed: ['t1'] }],
    ['named', { named: ['t1'] }],
  ])('stehen gebliebene Eingabe (%s) verhindert die späte Vorbelegung', (_name, patch) => {
    const changed = withCategory({ ...form(), ...patch }, 'Heizung und Warmwasser', units, [], before)
    expect(withLateContext(changed, units, [], after)).toBe(changed)
  })
  test('Betrag, Rechnungssteller, Beleg und Daten beenden sie nicht', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], service)
    const typed = { ...opened, amount: '1.200,00', vendor: 'Stadtwerke', invoiceFile: 'r.pdf', paidOn: '2025-03-01', serviceFrom: '2025-01-01', serviceTo: '2025-12-31', taxYear: '2025' }
    expect(withLateContext(typed, units, [], withPrior)).toMatchObject({ key: 'area', amount: '1.200,00', vendor: 'Stadtwerke', invoiceFile: 'r.pdf' })
  })
  // Durchsicht #703, H4: Die Notiz verteilt nichts; wer sie gleich nach der Kostenart tippt, behält die späte Vorbelegung.
  test('die Notiz beendet sie nicht', () => {
    const opened = withCategory(form(), 'Heizung und Warmwasser', units, [], service)
    const typed = { ...opened, note: 'Abrechnung des Messdienstes kommt im Mai' }
    expect(withLateContext(typed, units, [], withPrior)).toMatchObject({ key: 'area', note: 'Abrechnung des Messdienstes kommt im Mai' })
  })
  const water: Meter = { id: 'k', propertyId: 'p', name: 'KW a', unitId: 'a', type: 'kaltwasser', unit: 'm³' }
  test('späte Zähler: Kaltwasser an allen Wohnungen, unberührt wird „nach Verbrauch“', () => {
    const opened = withCategory(form(), 'Wasser/Abwasser', units, [], before)
    expect(opened.key).not.toBe('meter')
    expect(withLateContext(opened, units, [water], before)).toMatchObject({ key: 'meter', meterType: 'kaltwasser' })
  })
  test('späte Zähler: eine andere Eingabe (Aufteilung auf Zimmer) beendet die Vorbelegung', () => {
    const opened = withCategory(form(), 'Wasser/Abwasser', units, [], before)
    const typed = { ...opened, roomSplit: 'persons' as const }
    expect(withLateContext(typed, units, [water], before)).toBe(typed)
  })
  test('auf zentrale Heizung umgestellt ist kein Vorschlag mehr', () => {
    const opened = withCategory(form(), 'Grundsteuer', units, [], before)
    const central = toCentralHeating(opened)
    expect(withLateContext(central, units, [], after)).toBe(central)
  })
})

// #690 (Durchsicht): Was das Formular beim Wechsel in eine Heizperiode der eigenen Abrechnung selbst setzt (Schlüssel,
// Teilnehmer, das einzige passende Ziel), nimmt es beim Zurückwechseln selbst zurück. Was von Hand gewählt ist, bleibt.
describe('#690: Schlüssel und Ziel beim Wechsel der Heizperiode', () => {
  const frei = { ...EMPTY_ITEM_FORM, category: 'Heizung und Warmwasser', key: 'area' as const, participants: ['a', 'b'], heatingTarget: '' as const }
  // #792 (wackelnder Test „#690 mit #724“ in Kosten.test.tsx): „Auf Heizung und Warmwasser umstellen“ merkte den
  // freien Schlüssel sofort im Speicher. Lief danach noch ein Effekt des vorigen Stands (altes Formular, freie Schlüssel),
  // leerte `settleSelfKey` den Speicher, und der Wechsel in „läuft noch“ ließ „nach Heizkostenverordnung“ stehen. Unter
  // Last nachgestellt (Antworten verzögert): 6 von 10 Läufen rot. Gemerkt wird jetzt für das umgestellte Formular und erst
  // übernommen, wenn der Effekt dieses Formular sieht.
  test('#792: ein Lauf mit dem Formular vor dem Umstellen verliert den gemerkten Schlüssel nicht', () => {
    const vorher = { ...EMPTY_ITEM_FORM, category: 'Schornsteinfeger', key: 'area' as const }
    const umgestellt = toCentralHeating(vorher)
    let pending: PendingSelfKey | null = { form: umgestellt, key: { key: vorher.key, participants: vorher.participants } }
    let memo: SelfKeyMemo | null = null
    // Der verspätete Effekt des alten Stands: anderes Formular, also bleibt das Gemerkte liegen.
    let taken = takePendingSelfKey(vorher, memo, pending)
    expect(taken.pending).toBe(pending)
    memo = settleSelfKey(vorher, false, [], taken.memo).memo
    // Der Effekt des umgestellten Formulars übernimmt es.
    taken = takePendingSelfKey(umgestellt, memo, taken.pending)
    pending = taken.pending
    expect(pending).toBeNull()
    const hin = settleSelfKey(umgestellt, true, ['heating'], taken.memo)
    // Wechsel in eine Heizperiode ohne eigene Abrechnung: der freie Schlüssel von vorher kommt zurück.
    const zurueck = settleSelfKey(hin.form, false, ['', 'heating'], hin.memo)
    expect(zurueck.form.key).toBe('area')
  })
  test('hin erzwungen, zurück wiederhergestellt: Schlüssel, Teilnehmer und Ziel', () => {
    const hin = settleSelfKey(frei, true, ['heating'], null)
    expect(hin.form).toMatchObject({ key: 'heatingSystem', participants: null, heatingTarget: 'heating' })
    expect(hin.memo).not.toBeNull()
    // Derselbe Zustand noch einmal: nichts ändert sich, das Gemerkte bleibt.
    const nochmal = settleSelfKey(hin.form, true, ['heating'], hin.memo)
    expect(nochmal.form).toBe(hin.form)
    expect(nochmal.memo).toEqual(hin.memo)
    const zurueck = settleSelfKey(hin.form, false, ['', 'heating'], hin.memo)
    expect(zurueck.form).toMatchObject({ key: 'area', participants: ['a', 'b'], heatingTarget: '' })
    expect(zurueck.memo).toBeNull()
  })
  test('ein von Hand gewähltes Ziel bleibt, der erzwungene Schlüssel geht zurück', () => {
    const hin = settleSelfKey(frei, true, ['both', 'heating', 'water'], null)
    expect(hin.form).toMatchObject({ key: 'heatingSystem', heatingTarget: '' })
    const gewaehlt = { ...hin.form, heatingTarget: 'heating' as const }
    const zurueck = settleSelfKey(gewaehlt, false, ['', 'heating'], settleSelfKey(gewaehlt, true, ['both', 'heating', 'water'], hin.memo).memo)
    expect(zurueck.form).toMatchObject({ key: 'area', participants: ['a', 'b'], heatingTarget: 'heating' })
  })
  test('ein nach dem Erzwingen von Hand geändertes Ziel bleibt', () => {
    const hin = settleSelfKey({ ...frei, heatingPart: 'operating' }, true, ['heating'], null)
    const andere = { ...hin.form, heatingTarget: 'water' as const }
    expect(settleSelfKey(andere, false, ['', 'heating'], hin.memo).form).toMatchObject({ key: 'area', heatingTarget: 'water' })
  })
  test('ohne Gemerktes ändert das Zurückwechseln nichts (gespeicherte Position nach Heizkostenverordnung)', () => {
    const gespeichert = { ...frei, key: 'heatingSystem' as const, participants: null, heatingTarget: 'heating' as const }
    const r = settleSelfKey(gespeichert, false, ['', 'heating'], null)
    expect(r.form).toBe(gespeichert)
    expect(r.memo).toBeNull()
  })
  test('bei eigener Abrechnung von Anfang an: wie bisher, ein einziges Ziel füllt das leere Feld', () => {
    const r = settleSelfKey({ ...frei, key: 'heatingSystem' as const, participants: null }, true, ['both'], null)
    expect(r.form.heatingTarget).toBe('both')
  })
})

// #830, Durchsicht M2: Der Haken „vom Mieter als Hauswart erledigt“ steht nur, wo ein Mieter des Objekts diese Arbeit im
// Zeitraum selbst erledigt, oder wo er schon gesetzt ist; der Satz darunter nennt, wer nicht mitträgt.
describe('Vom Mieter als Hauswart erledigt', () => {
  const units: Unit[] = [{ id: 'u1', propertyId: 'p', name: 'EG', areaM2: 50, participates: true }]
  const mieter = (over: Partial<Tenancy> = {}): Tenancy => ({
    id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
    prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
  })
  const year = calendarYearPeriod(2025)
  test('sichtbar nur mit passender Tätigkeit im Zeitraum', () => {
    const garten = mieter({ caretakerTasks: [{ task: 'Gartenpflege', from: '2025-07' }] })
    expect(caretakerTenancies({ category: 'Gartenpflege' }, units, [garten], year)).toEqual([{ tenancyId: 't1', label: 'Becker (EG)' }])
    expect(caretakerTenancies({ category: 'Gebäudereinigung' }, units, [garten], year)).toEqual([])
    expect(caretakerTenancies({ category: 'Gartenpflege' }, units, [mieter({ caretakerTasks: [{ task: 'Gartenpflege', from: '2026-01' }] })], year)).toEqual([])
    expect(caretakerTenancies({ category: 'Gartenpflege' }, units, [mieter()], year)).toEqual([])
    // Ein krumm gespeicherter Tag oder Monat (alter Bestand, #1363): kein Haken und kein Absturz des Formulars.
    for (const krumm of [{ start: '2025-1-5' }, { end: '31.12.2025' }, { caretakerTasks: [{ task: 'Gartenpflege' as const, from: '2025-7' }] }, { caretakerTasks: [{ task: 'Gartenpflege' as const, from: '2025-01', until: 'Ende' }] }]) {
      expect(caretakerTenancies({ category: 'Gartenpflege' }, units, [mieter({ caretakerTasks: [{ task: 'Gartenpflege', from: '2025-07' }], ...krumm })], year)).toEqual([])
    }
    expect(showsDoneByCaretaker({ category: 'Gartenpflege', doneByCaretaker: false }, [])).toBe(false)
    expect(showsDoneByCaretaker({ category: 'Gartenpflege', doneByCaretaker: true }, [])).toBe(true)
    expect(showsDoneByCaretaker({ category: 'Grundsteuer', doneByCaretaker: true }, [])).toBe(false)
  })
  test('der Satz nennt den Mieter; ohne Haken warnt er vor Gebühren und Firmen', () => {
    const found = [{ tenancyId: 't1', label: 'Becker (EG)' }]
    expect(doneByCaretakerHint({ doneByCaretaker: true }, found)).toMatch(/^Becker \(EG\) trägt diese Position für die Zeit der Hauswarttätigkeit nicht/)
    expect(doneByCaretakerHint({ doneByCaretaker: false }, found)).toMatch(/Gebühren der Gemeinde/)
  })
  test('Gegenprüfung: ein Wechsel der Kostenart nimmt den Haken heraus, auch zwischen zwei Tätigkeiten', () => {
    const form = { ...EMPTY_ITEM_FORM, id: 'k1', category: 'Gartenpflege', doneByCaretaker: true }
    expect(withCategory(form, 'Gebäudereinigung', units, []).doneByCaretaker).toBe(false)
    expect(withCategory(form, 'Gartenpflege', units, []).doneByCaretaker).toBe(true)
  })
  test('gesendet nur bei den Kostenarten der Tätigkeiten', () => {
    const form = { ...EMPTY_ITEM_FORM, category: 'Gartenpflege', description: 'Garten', amount: '100,00', key: 'area' as const, doneByCaretaker: true }
    expect(buildCostItemBody(form, units, 2025, [])).toMatchObject({ body: { doneByCaretaker: true } })
    expect(buildBody({ ...form, category: 'Grundsteuer' }, units, 2025, [])).toMatchObject({ body: { doneByCaretaker: false } })
  })
})

test('#316 Kostenart „nur Gewerbe laut Vertrag“: nur mit einer Gewerbeeinheit oder als gespeicherter Wert in der Auswahl', () => {
  const flat = { id: 'w', name: 'W', areaM2: 60, participates: true }
  const shop = { ...flat, id: 'l', kind: 'gewerbe' as const }
  const later = { ...flat, id: 'u', kindChanges: [{ from: '2027-01-01', kind: 'gewerbe' as const }] }
  expect(categoryChoices([flat], 'Grundsteuer')).not.toContain(GEWERBE_ONLY_CATEGORY)
  expect(categoryChoices([flat], 'Grundsteuer')).toEqual(CATEGORIES.filter((c) => c !== GEWERBE_ONLY_CATEGORY))
  expect(categoryChoices([flat, shop], 'Grundsteuer')).toContain(GEWERBE_ONLY_CATEGORY)
  expect(categoryChoices([later], '')).toContain(GEWERBE_ONLY_CATEGORY)
  expect(categoryChoices([flat], GEWERBE_ONLY_CATEGORY)).toContain(GEWERBE_ONLY_CATEGORY)
})

test('#316 Durchsicht M1: „nur Gewerbe laut Vertrag“ bietet nur Fläche, Einheiten, Personen, direkt und Anteile an', () => {
  expect(costKeyOptions(['strom'], 'area', false, [], GEWERBE_ONLY_CATEGORY)).toEqual(['area', 'persons', 'units', 'direct', 'custom'])
  // Ein schon gespeicherter anderer Schlüssel bleibt sichtbar (angezeigt = gespeichert); der Server lehnt ihn ab.
  expect(costKeyOptions(['strom'], 'meter', false, [], GEWERBE_ONLY_CATEGORY)).toContain('meter')
  expect(costKeyOptions(['strom'], 'area', false, [])).toContain('meter')
})

// Enthaltene Umsatzsteuer (#316, Plan S1-4.3): ohne Angabe kein Schlüssel im Rumpf, mit Angabe die drei Felder.
describe('Umsatzsteuer an der Kostenposition', () => {
  const units = [{ id: 'u1', propertyId: 'objekt-1', name: 'Laden', areaM2: 80, participates: true }]
  const item: CostItemOf = { id: 'c1', propertyId: 'objekt-1', period: periodKey('2026-01'), category: 'Hauswart', description: 'Hauswart', amountCents: 238000, key: 'area' }
  test('eine Position ohne Angabe schickt keinen Schlüssel dazu', () => {
    const built = buildBody(itemToFormOf(item), units, 2026)
    if (!('body' in built)) throw new Error(built.error)
    expect(['inputVatCents', 'inputVatByRate', 'invoiceDate'].filter((k) => k in built.body)).toEqual([])
  })
  test('19 % herausgerechnet: Steuer, Satz und Rechnungsdatum gehen mit', () => {
    const form = { ...itemToFormOf(item), inputVat: { choice: 'rate' as const, amount: '', rate: 19, parts: [], invoiceDate: '2026-03-01' } }
    const built = buildBody(form, units, 2026)
    if (!('body' in built)) throw new Error(built.error)
    expect(built.body).toMatchObject({ inputVatCents: 38000, invoiceDate: '2026-03-01' })
  })
  test('gespeicherte Angabe entfernt: null, damit der Server sie löscht', () => {
    const stored = { ...item, inputVatCents: 0 }
    const form = itemToFormOf(stored)
    expect(form.inputVat?.choice).toBe('none')
    const built = buildBody({ ...form, inputVat: { ...form.inputVat!, choice: '' } }, units, 2026)
    if (!('body' in built)) throw new Error(built.error)
    expect(built.body).toMatchObject({ inputVatCents: null, inputVatByRate: null, invoiceDate: null })
  })
  test('I8: Teil einer aufgeteilten Rechnung nur mit neuer Beschreibung behält seine Steuer', () => {
    const part: CostItemOf = { ...item, amountCents: 50001, inputVatCents: 7984, inputVatByRate: [{ rate: 19, included: true, netCents: 42017, vatCents: 7984 }] }
    const built = buildBody({ ...itemToFormOf(part), description: 'Hauswart Teil 2' }, units, 2026)
    if (!('body' in built)) throw new Error(built.error)
    expect(built.body).toMatchObject({ inputVatCents: 7984, inputVatByRate: part.inputVatByRate })
    const parts: CostItemOf = { ...item, amountCents: 667, inputVatCents: 107, inputVatByRate: [{ rate: 19, included: false, netCents: 560, vatCents: 107 }] }
    const kept = buildBody(itemToFormOf(parts), units, 2026)
    if (!('body' in kept)) throw new Error(kept.error)
    expect(kept.body).toMatchObject({ inputVatCents: 107, inputVatByRate: parts.inputVatByRate })
  })
  test('Teilbeträge, die den Betrag nicht treffen, sind eine Meldung am Feld', () => {
    const form = { ...itemToFormOf(item), inputVat: { choice: 'parts' as const, amount: '', rate: null, parts: [{ rate: 19, net: '100,00' }], invoiceDate: '' } }
    const built = buildBody(form, units, 2026)
    expect('problems' in built && built.problems.map((p) => p.field)).toEqual(['inputVat'])
  })
})

// Durchsicht D3 (#316): Hat ein Mietverhältnis keine steuerpflichtige Stufe mehr, blieb das Feld „darin Umsatzsteuer“
// verborgen, der gespeicherte Wert ging aber weiter mit und wirkte (er mindert den Rest, den die übrigen Mieter teilen).
// Das Formular zeigt, was gespeichert wird: Das Feld bleibt sichtbar, solange ein Wert drinsteht, damit man ihn löschen kann.
describe('Einzelbeträge: Feld der Umsatzsteuer je Mieter', () => {
  const mieter = (over: Partial<Tenancy> = {}): Tenancy => ({
    id: 't1', unitId: 'u1', tenantName: 'Laden', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
    prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
  })
  const step = (treatment: 'opted' | 'exempt') => ({ from: '2025-01', treatment, onTop: 'yes' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: null, consentOn: null })
  test('sichtbar mit steuerpflichtiger Stufe oder mit eingetragenem Wert, sonst nicht', () => {
    expect(showsAmountsVat(mieter({ vat: [step('opted')] }), form({ key: 'amounts' }))).toBe(true)
    expect(showsAmountsVat(mieter({ vat: [step('exempt')] }), form({ key: 'amounts' }))).toBe(false)
    expect(showsAmountsVat(mieter(), form({ key: 'amounts' }))).toBe(false)
    // Nur noch steuerfrei, aber ein Wert gespeichert: sichtbar, und er geht mit, wie er dasteht.
    const stale = form({ key: 'amounts', amount: '900,00', tenancyAmounts: { t1: '487,90' }, tenancyAmountsVat: { t1: '77,90' } })
    expect(showsAmountsVat(mieter({ vat: [step('exempt')] }), stale)).toBe(true)
    expect(buildCostItemBody(stale, UNITS, 2025)).toMatchObject({ body: { tenancyAmountsVat: { t1: 7790 } } })
    expect(showsAmountsVat(mieter(), form({ key: 'amounts', tenancyAmountsVat: { t1: ' ' } }))).toBe(false)
  })
})

// Praxistest vor 0.22: Wasser „nach Verbrauch, Kaltwasser“ verteilt über Kalt- und Warmwasserzähler zusammen (calc.ts,
// `measures`, § 8 Abs. 2 HeizkostenV), die Liste nannte nur „Kaltwasser“. Beschriftung und Erklärung sagen es jetzt.
describe('Zählertyp Kaltwasser samt Warmwasserzählern', () => {
  test('nennt die Warmwasserzähler nur, wenn es welche an Wohnungen gibt', () => {
    expect(costMeterTypeText('kaltwasser', ['kaltwasser', 'warmwasser'])).toBe('Kaltwasser (mit den Warmwasserzählern)')
    expect(costMeterTypeText('kaltwasser', ['kaltwasser'])).toBe('Kaltwasser')
    expect(costMeterTypeText('warmwasser', ['kaltwasser', 'warmwasser'])).toBe('Warmwasser')
  })
  test('erklärt am Feld, warum die Warmwasserzähler mitzählen', () => {
    expect(costMeterTypeHint('kaltwasser', ['kaltwasser', 'warmwasser'])).toBe('Beim Kaltwasser zählen die Warmwasserzähler der Wohnungen mit: Auch das erwärmte Wasser ist Frischwasser, und der Hauptzähler misst beides. Verteilt wird nach dem ganzen Wasserverbrauch jeder Wohnung. Erwärmt ein Boiler oder Durchlauferhitzer das Wasser erst in der Wohnung, entfernen Sie dort unter „Weitere Angaben - Anschlüsse“ das Häkchen „Warmwasser“; sonst zählt es doppelt.')
    expect(costMeterTypeHint('kaltwasser', ['kaltwasser'])).toBeNull()
    expect(costMeterTypeHint('warmwasser', ['warmwasser'])).toBeNull()
    expect(costMeterTypeHint('', ['kaltwasser', 'warmwasser'])).toBeNull()
  })
})

// Notiz an der Kostenposition (#703): ins Formular gelesen, getrimmt gesendet, leer als `null`, das eine gespeicherte
// entfernt. Sie verteilt nichts.
describe('Notiz (#703)', () => {
  const stored: CostItemOf = { id: 'n1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 48000, key: 'area', note: 'Bescheid kommt im März' }
  test('ins Formular gelesen, ohne Notiz leer', () => {
    expect(itemToForm(stored).note).toBe('Bescheid kommt im März')
    expect(itemToForm({ ...stored, note: undefined }).note).toBe('')
    expect(EMPTY_ITEM_FORM.note).toBe('')
  })
  test('getrimmt gesendet, leer oder nur Leerzeichen als null', () => {
    const body = (note: string) => {
      const r = buildCostItemBody(form({ note }), UNITS, 2025)
      if (!('body' in r)) return expect.unreachable(r.error)
      return r.body.note
    }
    expect(body('  2/3 Haus A,\n1/3 Haus B  ')).toBe('2/3 Haus A,\n1/3 Haus B')
    expect(body('')).toBeNull()
    expect(body('   ')).toBeNull()
  })
  test('die Grenze steht für beide Seiten an einer Stelle', () => {
    expect(COST_NOTE_MAX).toBe(2000)
  })
  // Durchsicht #703, S2: Nichts wird still gekürzt. Nahe der Grenze zählt das Feld mit, darüber meldet es sich mit Satz.
  // Eine gespeicherte Notiz über der Grenze (zusammengefasst) sperrt das Speichern nicht, solange sie unverändert bleibt.
  test('Zähler erst nahe der Grenze, mit deutschen Zahlen', () => {
    expect(costNoteCount('a'.repeat(1799))).toBeNull()
    expect(costNoteCount('a'.repeat(1950))).toBe('1.950 von 2.000 Zeichen')
    expect(costNoteCount(`  ${'a'.repeat(1950)}  `)).toBe('1.950 von 2.000 Zeichen')
    expect(costNoteCount('a'.repeat(2050))).toBe('2.050 von 2.000 Zeichen')
  })
  test('über der Grenze ein Fehler am Feld, bis zur Grenze keiner', () => {
    expect(costNoteProblems('a'.repeat(2000), undefined)).toEqual([])
    expect(costNoteProblems(`${'a'.repeat(2000)}   `, undefined)).toEqual([])
    const [problem, ...rest] = costNoteProblems('a'.repeat(2050), undefined)
    expect(rest).toEqual([])
    expect(problem).toEqual({ field: 'note', short: 'Zu lang: 2.050 von 2.000 Zeichen', text: 'Notiz: Sie ist mit 2.050 Zeichen zu lang (höchstens 2.000). Bitte kürzen Sie sie.' })
  })
  test('eine gespeicherte Notiz über der Grenze bleibt speicherbar, solange sie unverändert ist', () => {
    const merged = 'a'.repeat(3002)
    expect(costNoteProblems(merged, merged)).toEqual([])
    expect(costNoteProblems(`${merged}b`, merged)).toHaveLength(1)
  })
})

// #983: Liegt der Leistungszeitraum ganz in einem anderen Abrechnungszeitraum, fragt das Formular vor dem Speichern und
// bietet ihn an; dieselbe Regel wie der Server (`periodOfService`).
describe('Leistungszeitraum in einem anderen Zeitraum (#983)', () => {
  const rules = { startMonth: 8, changes: ['2027-01'] }
  const chosen = periodOf(rules, '2025-08')
  const form: ItemForm = { ...EMPTY_ITEM_FORM, category: 'Gebäudereinigung', description: 'Reinigung November', serviceFrom: '2026-11-01', serviceTo: '2026-11-30', taxYear: '2026' }
  test('bietet den Rumpf an; das Jahr der Zahlung fällt dort weg, wenn es das Kalenderjahr des Rumpfs ist', () => {
    const h = serviceHomeOf(form, chosen, rules, null)
    expect(h?.home.key).toBe('2026-08')
    expect(h?.message).toMatch(/liegt ganz im Abrechnungszeitraum 01\.08\.–31\.12\.2026/)
    expect(h?.moved?.taxYear).toBe('')
  })
  test('fragt nicht im richtigen Zeitraum, ohne Leistungszeitraum, bei Heizkosten und nicht umlagefähigen Kosten, über zwei Zeiträume und unverändert', () => {
    expect(serviceHomeOf(form, periodOf(rules, '2026-08'), rules, null)).toBeNull()
    expect(serviceHomeOf({ ...form, serviceFrom: '', serviceTo: '' }, chosen, rules, null)).toBeNull()
    expect(serviceHomeOf({ ...form, category: HEATING_CATEGORY }, chosen, rules, null)).toBeNull()
    expect(serviceHomeOf({ ...form, category: 'Nicht umlagefähig' }, chosen, rules, null)).toBeNull()
    expect(serviceHomeOf({ ...form, serviceFrom: '2026-07-01' }, chosen, rules, null)).toBeNull()
    expect(serviceHomeOf(form, chosen, rules, { category: 'Gebäudereinigung', serviceFrom: '2026-11-01', serviceTo: '2026-11-30', period: periodKey('2025-08') })).toBeNull()
    expect(serviceHomeOf(form, chosen, rules, { category: 'Gebäudereinigung', serviceFrom: '2026-11-01', serviceTo: '2026-11-30', period: periodKey('2025-08'), sourceId: 'q' })).toBeNull()
  })
  // Durchsicht: Ein alter Teil einer aufgeteilten Rechnung (vor #455, ohne Quelle) wechselt den Zeitraum nicht; der
  // Server lehnt ihn ab (`isSplitPart` in requireServiceHome), das Formular fragt also nicht.
  test('fragt nicht an einem alten Teil einer aufgeteilten Rechnung ohne Quelle', () => {
    const legacyPart = { category: 'Gebäudereinigung', serviceFrom: '2026-06-01', serviceTo: '2026-11-30', period: periodKey('2025-08') }
    expect(serviceHomeOf(form, chosen, rules, legacyPart)).toBeNull()
  })
  // Durchsicht: Einzelbeträge gehören zu den Mietern des gewählten Zeitraums; verschoben fiele der Betrag eines Mieters,
  // der dort nicht wohnt, still weg und ginge an den Vermieter. Dann nur der Rat, im richtigen Zeitraum neu einzutragen.
  test('mit Einzelbeträgen je Mieter kein Verschieben, sondern der Rat, sie im richtigen Zeitraum einzutragen', () => {
    const h = serviceHomeOf({ ...form, key: 'amounts', tenancyAmounts: { t1: '120,00' } }, chosen, rules, null)
    expect(h?.moved).toBeNull()
    expect(h?.advice).toMatch(/Beträge je Mieter/)
    expect(serviceHomeOf({ ...form, key: 'amounts', tenancyAmounts: { t1: ' ' } }, chosen, rules, null)?.moved).not.toBeNull()
  })
  test('in einen Zeitraum über zwei Kalenderjahre nur mit Jahr der Zahlung', () => {
    const rumpf = periodOf(rules, '2026-08')
    const back = { ...form, serviceFrom: '2026-02-01', serviceTo: '2026-02-28' }
    expect(serviceHomeOf({ ...back, taxYear: '' }, rumpf, rules, null)?.moved).toBeNull()
    expect(serviceHomeOf({ ...back, taxYear: '' }, rumpf, rules, null)?.advice).toMatch(/Jahr der Zahlung/)
    expect(serviceHomeOf(back, rumpf, rules, null)?.moved?.taxYear).toBe('2026')
  })
})
