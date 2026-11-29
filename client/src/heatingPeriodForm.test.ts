import { describe, expect, test } from 'vitest'
import {
  heatingPeriodAnswersOf, heatingPeriodForm, heatingPeriodSummary, heatingRulesBody, initialHeatingPeriodAnswers, initialSeparateAnswers,
  heatingWays, mergeEarlierNote, separateActions, separateAnswersOf, separateOffBody, separatePanelIntro, separateSavedText, splitHint, suggestedWay,
  coversWaterNote, SECOND_PREPAYMENT_HELP, SECOND_PREPAYMENT_OPTIONS, SECOND_PREPAYMENT_OWN_PERIOD_NOTE, secondPrepaymentBody, secondPrepaymentState, secondPrepaymentValue,
} from './heatingPeriodForm'
import { CALENDAR_RULES, periodKey as k } from '../../shared/period.ts'
import type { HeatingPeriodChangePreview, HeatingPlant, SeparatePreview } from './types'

const plant = (over: Partial<HeatingPlant> = {}): HeatingPlant => ({
  id: 'hp1', propertyId: 'objekt-1', name: '', energy: 'gas', supply: 'central', method: 'service', separateSettlement: null,
  devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
  warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: null, periodChanges: [], separateSpans: [], units: null, newDevicesInstall: null, nonResidential: false, restriction: 'none', districtEtsNew: false, secondPrepaymentCoversWater: false, endsOn: null, replacesPlantId: null, buildingWith: null, takesOverStock: null, hotWater: 'combined', capture: null, areaBasisHeat: 'area', heatPumpInstalledOn: null, heatGeneration: null, heatPumpMajority: null, hcaModel: null, operatingPowerHandling: null, contracting: false, heatDeliverySince: null, previousSupply: null, switchAnnouncedOn: null, gmodg43InstalledOn: null, emergencyInstall: null, emergencyPriorDuty: null, newBuildingFirstUse: null, buildingApplicationBefore20260513: null, ...over,
})

describe('Zeitraum der Heizung (Entwurf 11.2 Schritt 3)', () => {
  test('Vorgabe: wie das Objekt; mit eigener Heizperiode ihr Beginnmonat', () => {
    expect(heatingPeriodForm(plant())).toEqual({ choice: 'object', mode: 'start', month: 5, from: '', separate: '' })
    expect(heatingPeriodForm(plant({ periodStartMonth: 7, separateSettlement: true }))).toEqual({ choice: 'own', mode: 'start', month: 7, from: '', separate: 'yes' })
  })
  test('Regeln: wie das Objekt, von Anfang an, ab einem Monat', () => {
    expect(heatingRulesBody({ choice: 'object', mode: 'start', month: 5, from: '', separate: '' }, plant(), CALENDAR_RULES)).toEqual({ rules: null })
    expect(heatingRulesBody({ choice: 'own', mode: 'start', month: 5, from: '', separate: '' }, plant(), CALENDAR_RULES)).toEqual({ rules: { startMonth: 5, changes: [] } })
    expect(heatingRulesBody({ choice: 'own', mode: 'change', month: 5, from: '2026-01', separate: '' }, plant({ periodStartMonth: 5 }), CALENDAR_RULES)).toEqual({ rules: { startMonth: 5, changes: ['2026-01'] } })
    expect(heatingRulesBody({ choice: 'own', mode: 'change', month: 5, from: '', separate: '' }, plant(), CALENDAR_RULES)).toEqual({ error: 'Bitte geben Sie den Monat an, ab dem die Heizung im neuen Zeitraum abrechnet.', field: 'from', short: 'Monat fehlt' })
  })
  test('Vorgeschlagener Weg: getrennt → d, sonst b bei vorhandenen Daten, sonst a; immer mit dem Mietvertrag', () => {
    expect(suggestedWay({ differs: false, separate: 'yes', hasCalendarData: true })).toBe(null)
    expect(suggestedWay({ differs: true, separate: 'yes', hasCalendarData: true })?.way).toBe('d')
    expect(suggestedWay({ differs: true, separate: 'no', hasCalendarData: true })?.way).toBe('b')
    expect(suggestedWay({ differs: true, separate: 'unknown', hasCalendarData: false })?.way).toBe('a')
    expect(suggestedWay({ differs: true, separate: 'no', hasCalendarData: true })?.text).toMatch(/Zustimmung der Mieter/)
  })
  test('Zusammenfassung in der Karte', () => {
    expect(heatingPeriodSummary(plant(), CALENDAR_RULES)).toEqual(['Zeitraum der Heizung: wie das Objekt'])
    expect(heatingPeriodSummary(plant({ periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2026-01', until: null }] }), CALENDAR_RULES)).toEqual([
      'Zeitraum der Heizung: Mai bis April',
      'Heizkosten getrennt abgerechnet ab Januar 2026',
    ])
  })
})

describe('Antworten zu den Vorschauen', () => {
  const wechsel: HeatingPeriodChangePreview = {
    rules: { startMonth: 5, changes: [] }, periods: [], newShort: [], blocked: [], moves: [], endsSeparate: [], effects: [], token: 'w1',
    groups: [{ from: k('2026-01'), fromLabel: '2026', items: [{ costItemId: 'c1', description: 'Gas', amountCents: 100000 }], options: [{ key: k('2025-05'), label: '2025/2026', range: '01.05.2025–30.04.2026' }], suggested: k('2025-05') }],
    overrides: [{ tenancyId: 't1', tenantName: 'A', from: [], ask: [{ kind: 'heating', period: k('2025-05'), label: '01.05.–31.12.2025', months: '05–12/2025' }, { kind: 'total', period: k('2026-01'), label: '2026', months: '01–12/2026' }] }],
  }
  test('Wechsel: Gruppen vorbelegt, Beträge oder „keine Korrektur“', () => {
    const form = initialHeatingPeriodAnswers(wechsel)
    expect(form.groups).toEqual({ '2026-01': '2025-05' })
    expect(heatingPeriodAnswersOf(wechsel, form)).toEqual({ error: 'Bitte tragen Sie für A den Betrag 05–12/2025 ein oder setzen Sie „keine Korrektur“.' })
    const ok = heatingPeriodAnswersOf(wechsel, { ...form, amounts: { 't1|heating|2025-05': '900,00' }, none: { 't1|total|2026-01': true } })
    expect(ok).toEqual({ groups: { '2026-01': '2025-05' }, moves: {}, overrides: { t1: { '2025-05': 90000 } }, totals: { t1: { '2026-01': null } }, token: 'w1' })
  })
  const ein: SeparatePreview = {
    separate: true, way: 'separate', month: '2026-01', earliestMonth: null, until: null, earliestUntil: null, share: null, keep: [], merge: [], blocked: [], deadlines: [], effects: [], token: 's1',
    steps: [{ tenancyId: 't1', tenantName: 'A', rows: [{ from: '2026-01', totalCents: 30000, heatingCents: 12300 }] }],
    overrides: [{ tenancyId: 't1', tenantName: 'A', period: k('2026-01'), label: '2026', cents: 330000,
      asks: [{ kind: 'total', period: k('2026-01'), label: '2026', months: '01–12/2026' }, { kind: 'heating', period: k('2025-05'), label: '2025/2026', months: '01–04/2026' }],
      remainder: { period: k('2026-05'), label: '2026/2027', months: '05–12/2026' } }],
  }
  test('Einschalten: Heizanteil vorbelegt, Korrekturen verlangt, Rest wird angezeigt', () => {
    const form = initialSeparateAnswers(ein)
    expect(form.steps).toEqual({ 't1|2026-01': '123,00' })
    expect(separateAnswersOf(ein, form)).toEqual({ error: 'Bitte tragen Sie für A „2026“ ein.' })
    const ok = separateAnswersOf(ein, { ...form, amounts: { 't1|total|2026-01': '2.124,00', 't1|heating|2025-05': '300,00' } })
    expect(ok).toEqual({ steps: { t1: { '2026-01': 12300 } }, totals: { t1: { '2026-01': 212400 } }, overrides: { t1: { '2025-05': 30000 } }, merge: true, token: 's1' })
    expect(separateAnswersOf(ein, { ...form, steps: { 't1|2026-01': '400,00' } })).toEqual({ error: 'Der Heizanteil von A ab 01/2026 liegt über der Vorauszahlung von 300,00 €.' })
  })
})

describe('Drei Wege, wenn der Messdienst anders abrechnet (Nutzerwunsch, BGH VIII ZR 240/07)', () => {
  test('Alle drei Wege mit Vor- und Nachteilen; Vorgabe Weg 1 bei gemeinsamer Vorauszahlung', () => {
    const ways = heatingWays({ objectCalendar: true, separate: 'no' })
    expect(ways.map((w) => w.id)).toEqual(['own', 'object', 'service'])
    expect(ways.map((w) => w.title)).toEqual([
      'Kalenderjahr, Heizung in der Heizperiode des Messdienstes',
      'Alles auf den Zeitraum des Messdienstes umstellen',
      'Den Messdienst auf den 31.12. umstellen lassen',
    ])
    expect(ways.filter((w) => w.recommended).map((w) => w.id)).toEqual(['own'])
    for (const w of ways) {
      expect(w.pros.length).toBeGreaterThan(0)
      expect(w.cons.length).toBeGreaterThan(0)
    }
    expect(ways[0]?.example).toBe('Beispiel: Der Messdienst rechnet von Mai bis April ab. Die Heizperiode 01.05.2025–30.04.2026 steht in der Betriebskostenabrechnung 2026, dem Jahr, in dem sie endet.')
    expect(ways[0]?.why).toMatch(/BGH, Urteil vom 30\.04\.2008, VIII ZR 240\/07/)
    // Auch Weg 1 nennt den Vorbehalt des Mietvertrags (Durchsicht von #231, Minor 8).
    expect(ways[0]?.cons.join(' ')).toMatch(/Zustimmung der Mieter/)
  })
  test('Ohne Antwort zur Vorauszahlung bleibt Weg 1 die Vorgabe, mit Vorbehalt; bei getrennter Abrechnung keine Vorgabe unter den drei', () => {
    expect(heatingWays({ objectCalendar: true, separate: '' }).filter((w) => w.recommended).map((w) => w.id)).toEqual(['own'])
    expect(heatingWays({ objectCalendar: true, separate: '' })[0]?.why).toMatch(/sofern Ihre Mieter eine einzige Vorauszahlung für alle Nebenkosten zahlen/)
    // Laienprobe B14: das Beispiel nach dem Zeitraum des Objekts.
    expect(heatingWays({ objectCalendar: false, separate: '' })[0]?.example).toMatch(/des Zeitraums, in dem der 30\.04\.2026 liegt/)
    expect(heatingWays({ objectCalendar: true, separate: 'yes' }).some((w) => w.recommended)).toBe(false)
  })
})

// Sichtprüfung E7: Nach „Übernehmen“ mit „getrennt: Ja“ stand ein zweites Feld „Ab welchem Monat?“
// ohne Überschrift da, und niemand erfuhr, dass das der zweite Schritt ist und wozu der Monat dient.
describe('Getrennte Heizkostenabrechnung: Überschrift und Satz zum Monat', () => {
  test('nach dem Zeitraum der zweite Schritt', () => {
    const intro = separatePanelIntro({ separateOn: false, own: true, afterPeriodChange: true })
    expect(intro.title).toBe('Schritt 2 von 2: Getrennte Heizkostenabrechnung einschalten')
    expect(intro.monthLabel).toBe('Ab welchem Monat zahlen die Mieter eine eigene Heizkostenvorauszahlung?')
    expect(intro.text).toMatch(/eigene Heizkostenabrechnung mit eigener Frist/)
    expect(intro.text).toMatch(/Vorschau/)
  })
  test('einschalten von Hand, ausschalten, Vorauszahlung aufteilen', () => {
    expect(separatePanelIntro({ separateOn: false, own: true, afterPeriodChange: false }).title).toBe('Getrennte Heizkostenabrechnung einschalten')
    const off = separatePanelIntro({ separateOn: true, own: true, afterPeriodChange: false })
    expect([off.title, off.monthLabel]).toEqual(['Getrennte Heizkostenabrechnung ausschalten', 'Ab welcher Heizperiode wieder gemeinsam? (Monat ihres Beginns)'])
    expect(off.text).toMatch(/Betriebskostenabrechnung/)
    expect(separatePanelIntro({ separateOn: false, own: false, afterPeriodChange: false }).title).toBe('Vorauszahlung aufteilen')
  })
})

// #704: Rechnet die Heizung im Zeitraum des Objekts ab, ließ sich die Vorauszahlung nicht aufteilen: Der Knopf erschien
// nur, wenn die Antwort „getrennt“ schon gespeichert war, und gefragt wurde sie nur bei eigener Heizperiode.
describe('#704: Wege zur getrennten Vorauszahlung je Anlage', () => {
  const split = { mode: 'on', label: 'Vorauszahlung aufteilen' }
  const merge = { mode: 'off', label: 'Vorauszahlung wieder zusammenführen' }
  test('wie das Objekt: aufteilen geht immer, zusammenführen erst danach', () => {
    expect(separateActions(plant({ periodStartMonth: null, separateSettlement: null }))).toEqual([split])
    expect(separateActions(plant({ periodStartMonth: null, separateSettlement: false }))).toEqual([split])
    expect(separateActions(plant({ periodStartMonth: null, separateSettlement: true }))).toEqual([split, merge])
  })
  test('eigene Heizperiode: wie bisher ein Knopf, ein oder aus', () => {
    expect(separateActions(plant({ periodStartMonth: 5 }))).toEqual([{ mode: 'on', label: 'Getrennte Heizkostenabrechnung einschalten' }])
    expect(separateActions(plant({ periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2026-01', until: null }] }))).toEqual([{ mode: 'off', label: 'Getrennte Heizkostenabrechnung ausschalten' }])
  })
  // Durchsicht M1, M2: Die Knöpfe folgen dem, was der Server annimmt (offene Spanne, gespeicherte Antwort), nicht dem Rhythmus.
  test('offene Spanne bei einer Anlage wie das Objekt (Weg d, danach Zeitraum umgestellt): nur ausschalten, mit der Heizperiode', () => {
    const p = plant({ periodStartMonth: null, separateSettlement: true, separateSpans: [{ from: '2026-05', until: null }] })
    expect(separateActions(p)).toEqual([{ mode: 'off', label: 'Getrennte Heizkostenabrechnung ausschalten' }])
    expect(separateOffBody(p, '2027-01')).toEqual({ separate: false, until: '2027-01' })
    expect(separateOffBody(p, '')).toEqual({ separate: false })
    expect(separateOffBody(plant({ periodStartMonth: null, separateSettlement: true }), '2027-01')).toEqual({ separate: false, month: '2027-01' })
    expect(separateOffBody(plant({ periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2026-05', until: null }] }), '2027-05')).toEqual({ separate: false, until: '2027-05' })
  })
  test('eigene Heizperiode, aufgeteilt ohne Spanne (H = P aufgeteilt, dann eigene Heizperiode): es gibt einen Rückweg', () => {
    const p = plant({ periodStartMonth: 5, separateSettlement: true })
    expect(separateActions(p)).toEqual([{ mode: 'on', label: 'Getrennte Heizkostenabrechnung einschalten' }, merge])
    expect(separateOffBody(p, '2027-01')).toEqual({ separate: false, month: '2027-01' })
  })
  // Durchsicht M5: Nach einem Kesseltausch lehnt der Server das Aufteilen ab; dann gibt es weder Knopf noch Satz.
  test('Kesseltausch: kein Knopf, der nur in eine Ablehnung führt', () => {
    expect(separateActions(plant({ periodStartMonth: null, endsOn: '2025-06-30' }))).toEqual([])
    expect(separateActions(plant({ periodStartMonth: null, replacesPlantId: 'alt' }))).toEqual([])
    expect(separateActions(plant({ periodStartMonth: null, replacesPlantId: 'alt', separateSettlement: true }))).toEqual([merge])
    expect(splitHint(plant({ periodStartMonth: null, endsOn: '2025-06-30' }))).toBeNull()
    // Nachprüfung: auch bei eigener Heizperiode lehnt der Server nach einem Kesseltausch ab.
    expect(separateActions(plant({ periodStartMonth: 5, replacesPlantId: 'alt' }))).toEqual([])
    expect(separateActions(plant({ periodStartMonth: 5, replacesPlantId: 'alt', separateSettlement: true, separateSpans: [{ from: '2026-05', until: null }] }))).toEqual([{ mode: 'off', label: 'Getrennte Heizkostenabrechnung ausschalten' }])
  })
  test('das Fenster heißt wie sein Knopf, und der Satz in der Karte sagt, wozu der Knopf da ist', () => {
    expect(separatePanelIntro({ separateOn: true, own: false, afterPeriodChange: false }).title).toBe('Vorauszahlung wieder zusammenführen')
    expect(separatePanelIntro({ separateOn: true, own: true, span: false, afterPeriodChange: false }).title).toBe('Vorauszahlung wieder zusammenführen')
    expect(separatePanelIntro({ separateOn: true, own: false, span: true, afterPeriodChange: false }).title).toBe('Getrennte Heizkostenabrechnung ausschalten')
    expect(splitHint(plant({ periodStartMonth: null, separateSettlement: null }))).toBe('Zahlen Ihre Mieter laut Mietvertrag eine eigene Vorauszahlung für Heizung und Warmwasser neben der für die übrigen Nebenkosten? Mit „Vorauszahlung aufteilen“ führt Mietfuchs beide getrennt, und die Abrechnung weist sie getrennt aus.')
    expect(splitHint(plant({ periodStartMonth: null, separateSettlement: true }))).toBe('Die Vorauszahlung ist aufgeteilt in Heizung und übrige Nebenkosten. Mit „Vorauszahlung aufteilen“ ändern Sie die Aufteilung, etwa für ein Mietverhältnis, dem die Heizvorauszahlung fehlt.')
    expect(splitHint(plant({ periodStartMonth: 5 }))).toBeNull()
  })
  test('die Meldung nach dem Speichern nennt, was geschehen ist', () => {
    expect(separateSavedText({ separate: true, way: 'samePeriod' })).toBe('Vorauszahlung aufgeteilt. Neue Mietverhältnisse bekommen ihre Heizvorauszahlung im Formular des Mietverhältnisses.')
    expect(separateSavedText({ separate: false, way: 'samePeriod' })).toBe('Vorauszahlung wieder zusammengeführt.')
    expect(separateSavedText({ separate: true, way: 'separate' })).toBe('Getrennte Heizkostenabrechnung eingeschaltet.')
    expect(separateSavedText({ separate: false, way: 'separate' })).toBe('Getrennte Heizkostenabrechnung ausgeschaltet.')
  })
})

// #712: Die Wahl, was die zweite Vorauszahlung deckt, gibt es nur bei aufgeteilter Vorauszahlung in einer gemeinsamen
// Abrechnung; bei einer eigenen Heizperiode steht der Satz, warum nicht.
describe('#712: Was deckt die zweite Vorauszahlung?', () => {
  test('Auswahl nur bei aufgeteilter Vorauszahlung im Zeitraum des Objekts; Wert und Rumpf entsprechen sich', () => {
    expect(secondPrepaymentState(plant({ periodStartMonth: null, separateSettlement: true }))).toEqual({ kind: 'choice' })
    expect(secondPrepaymentState(plant({ periodStartMonth: null, separateSettlement: false }))).toBeNull()
    expect(secondPrepaymentState(plant({ periodStartMonth: null, separateSettlement: null }))).toBeNull()
    expect(SECOND_PREPAYMENT_OPTIONS).toEqual([{ value: 'heating', label: 'Heizung und Warmwasser' }, { value: 'water', label: 'Heizung, Warmwasser und Wasser/Abwasser' }])
    for (const flag of [false, true]) {
      const value = secondPrepaymentValue(plant({ secondPrepaymentCoversWater: flag }))
      expect(SECOND_PREPAYMENT_OPTIONS.some((o) => o.value === value)).toBe(true)
      expect(secondPrepaymentBody(value)).toEqual({ secondPrepaymentCoversWater: flag })
    }
  })
  test('eigene Heizperiode oder Weg d: keine Auswahl, sondern der Satz, warum; ohne zwei Vorauszahlungen nichts', () => {
    const note = { kind: 'note', text: SECOND_PREPAYMENT_OWN_PERIOD_NOTE }
    // Durchsicht S1: Wer nie etwas gewählt hat, sieht bei Weg d nichts Neues; nur eine stehengebliebene Angabe wird genannt.
    expect(secondPrepaymentState(plant({ periodStartMonth: 5, separateSpans: [{ from: '2025-05', until: null }] }))).toBeNull()
    expect(secondPrepaymentState(plant({ periodStartMonth: null, separateSpans: [{ from: '2025-05', until: null }] }))).toBeNull()
    expect(secondPrepaymentState(plant({ periodStartMonth: 5, separateSettlement: true }))).toBeNull()
    expect(secondPrepaymentState(plant({ periodStartMonth: 5, secondPrepaymentCoversWater: true }))).toEqual(note)
    expect(secondPrepaymentState(plant({ periodStartMonth: 5, separateSpans: [{ from: '2025-05', until: null }], secondPrepaymentCoversWater: true }))).toEqual(note)
    expect(secondPrepaymentState(plant({ periodStartMonth: 5, separateSettlement: false }))).toBeNull()
    expect(SECOND_PREPAYMENT_OWN_PERIOD_NOTE).toMatch(/wirkt Ihre Angabe nicht.*rechnet nur Heizung und Warmwasser ab/)
    // Eine stillgelegte Anlage (Kesseltausch) fragt nicht: Es gilt die Angabe der Nachfolgerin.
    expect(secondPrepaymentState(plant({ periodStartMonth: null, separateSettlement: true, endsOn: '2025-06-30' }))).toBeNull()
  })
  test('der Satz in der Karte nennt die Aufteilung, wie die Auswahl sie führt', () => {
    expect(splitHint(plant({ periodStartMonth: null, separateSettlement: true, secondPrepaymentCoversWater: true })))
      .toBe('Die Vorauszahlung ist aufgeteilt in Heizung, Warmwasser und Wasser/Abwasser und übrige Nebenkosten. Mit „Vorauszahlung aufteilen“ ändern Sie die Aufteilung, etwa für ein Mietverhältnis, dem die zweite Vorauszahlung fehlt.')
    expect(splitHint(plant({ periodStartMonth: null, separateSettlement: true })))
      .toBe('Die Vorauszahlung ist aufgeteilt in Heizung und übrige Nebenkosten. Mit „Vorauszahlung aufteilen“ ändern Sie die Aufteilung, etwa für ein Mietverhältnis, dem die Heizvorauszahlung fehlt.')
  })
  test('der Satz zur Auswahl sagt, was sich ändert und was an den Staffeln zu beachten ist', () => {
    expect(SECOND_PREPAYMENT_HELP).toMatch(/ändert keine Summe der Abrechnung/)
    expect(SECOND_PREPAYMENT_HELP).toMatch(/Mietfuchs verschiebt keine Beträge zwischen den Staffeln/)
  })
})

// Durchsicht M3 und S3 von #712
test('#712: an den Eingabefeldern der zweiten Vorauszahlung steht, dass sie auch Wasser deckt; nur wo die Angabe wirkt', () => {
  const base = { periodStartMonth: null, periodChanges: [], separateSpans: [], separateSettlement: true, endsOn: null }
  expect(coversWaterNote({ ...base, secondPrepaymentCoversWater: true })).toBe('Die Heizvorauszahlung deckt hier auch Wasser und Abwasser (Stammdaten → Heizung, „Was deckt die zweite Vorauszahlung?“).')
  expect(coversWaterNote({ ...base, secondPrepaymentCoversWater: false })).toBeNull()
  expect(coversWaterNote({ ...base, secondPrepaymentCoversWater: true, periodStartMonth: 5 })).toBeNull()
  expect(coversWaterNote({ ...base, secondPrepaymentCoversWater: true, separateSpans: [{ from: '2025-05', until: null }] })).toBeNull()
  expect(coversWaterNote(null)).toBeNull()
  expect(SECOND_PREPAYMENT_HELP).toMatch(/tragen Sie ihn unter Stammdaten am Mietverhältnis ab demselben Monat in die Heizvorauszahlung um; die Summe beider bleibt, was der Mieter zahlt\./)
})

// #760 (Nachprüfung K-a, K-b): Gilt nach einem Zusammenführen ab einem späteren Monat in offenen Abrechnungen noch eine
// Heizstufe, bleibt der Knopf, die Karte nennt den Stand statt der Frage nach dem Mietvertrag, und das Fenster nennt den
// frühesten offenen Monat als zweite Möglichkeit.
test('Heizstufe in offenen Abrechnungen: Knopf, Stand statt Frage, früherer Monat im Fenster (#760)', () => {
  const open = plant({ periodStartMonth: null, separateSettlement: false, openHeatingSplit: { from: '2024-01', tenancies: [{ tenantName: 'Emil Ernst', unitName: 'EG' }] } })
  expect(separateActions(open).map((a) => a.label)).toContain('Vorauszahlung wieder zusammenführen')
  expect(separateActions(plant({ periodStartMonth: null, separateSettlement: false })).map((a) => a.label)).not.toContain('Vorauszahlung wieder zusammenführen')
  expect(splitHint(open)).toBe('In noch nicht abgeschlossenen Abrechnungen gilt ab Januar 2024 eine eigene Heizvorauszahlung für Emil Ernst (EG). Mit „Vorauszahlung wieder zusammenführen“ ab Januar 2024 gibt es wieder eine gemeinsame Vorauszahlung.')
  expect(mergeEarlierNote({ openFrom: '2024-01' })).toBe('Soll die Heizanlage danach entfernt werden, führen Sie ab Januar 2024 zusammen: Schon ab diesem Monat gilt in noch nicht abgeschlossenen Abrechnungen eine eigene Heizvorauszahlung, und erst wenn sie von dort an zusammengeführt ist, lässt sich die Anlage entfernen.')
  expect(mergeEarlierNote({})).toBeNull()
})
