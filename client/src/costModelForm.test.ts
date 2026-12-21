// Die Frage „Wie zahlt der Mieter die Betriebskosten?“ im Formular des Mietverhältnisses (#765): welche Beträge darunter
// stehen und wann das Formular anbietet, die Vorauszahlung als Pauschale zu übernehmen.
import { expect, test } from 'vitest'
import { amountGroups, costModelSaveQuestion, costModelSaveQuestions, partialFlatRateNote, offersFlatRateTakeover, offersPrepaymentTakeback, takeBackAsPrepayment, takeOverAsFlatRate } from './costModelForm'

const rows = (...amounts: string[]) => amounts.map((amount, i) => ({ from: i === 0 ? '' : `0${i + 1}.2026`, amount }))
const blank = [{ from: '', amount: '' }]
const form = (over: Partial<Parameters<typeof amountGroups>[0]> = {}) => ({
  costModel: 'settlement' as const, heatingModel: 'settlement' as const, prepayments: blank, flatRates: [], ...over,
})

test('Abrechnung: die Vorauszahlung steht darunter, keine Pauschale', () => {
  expect(amountGroups(form())).toEqual({ prepayment: true, flatRate: false })
})

test('Pauschale für alles: die Pauschale steht darunter, die leere Vorauszahlung nicht', () => {
  expect(amountGroups(form({ costModel: 'flatRate', heatingModel: 'flatRate' }))).toEqual({ prepayment: false, flatRate: true })
})

test('in der Miete enthalten: kein Betragsfeld', () => {
  expect(amountGroups(form({ costModel: 'inclusive', heatingModel: 'inclusive' }))).toEqual({ prepayment: false, flatRate: false })
})

test('wird ein Teil weiter abgerechnet, bleibt die Vorauszahlung neben der Pauschale', () => {
  expect(amountGroups(form({ costModel: 'flatRate' }))).toEqual({ prepayment: true, flatRate: true })
  expect(amountGroups(form({ costModel: 'inclusive', heatingModel: 'settlement' }))).toEqual({ prepayment: true, flatRate: false })
  // Heizt der Mieter selbst, rechnet Mietfuchs Wartung und Betriebsstrom weiter ab.
  expect(amountGroups(form({ costModel: 'inclusive', heatingModel: 'selfSupply' }))).toEqual({ prepayment: true, flatRate: false })
})

test('eine eingetragene Vorauszahlung verschwindet nie still, auch wenn nichts mehr abgerechnet wird', () => {
  expect(amountGroups(form({ costModel: 'inclusive', heatingModel: 'inclusive', prepayments: rows('150,00') }))).toEqual({ prepayment: true, flatRate: false })
})

test('Wechsel auf Pauschale mit Vorauszahlung: das Formular bietet die Übernahme an', () => {
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: rows('150,00') }))).toBe(true)
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', heatingModel: 'inclusive', prepayments: rows('150,00') }))).toBe(true)
})

test('keine Übernahme ohne Vorauszahlung, mit schon eingetragener Pauschale oder solange ein Teil abgerechnet wird', () => {
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', heatingModel: 'flatRate' }))).toBe(false)
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: rows('150,00'), flatRates: rows('90,00') }))).toBe(false)
  // Die Vorauszahlung deckt dann noch die Heizung: welcher Teil pauschal wird, weiß nur der Vertrag.
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', prepayments: rows('150,00') }))).toBe(false)
  expect(offersFlatRateTakeover(form({ costModel: 'flatRate', heatingModel: 'selfSupply', prepayments: rows('150,00') }))).toBe(false)
  expect(offersFlatRateTakeover(form({ costModel: 'inclusive', heatingModel: 'inclusive', prepayments: rows('150,00') }))).toBe(false)
  expect(offersFlatRateTakeover(form({ prepayments: rows('150,00') }))).toBe(false)
})

test('Übernahme: die Zeilen der Vorauszahlung werden die Pauschale, die Vorauszahlung ist danach leer', () => {
  const before = form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: [...rows('150,00', '160,00'), { from: '', amount: '' }] })
  const after = takeOverAsFlatRate(before)
  expect(after.flatRates).toEqual(rows('150,00', '160,00'))
  expect(after.prepayments).toEqual(blank)
  expect(offersFlatRateTakeover(after)).toBe(false)
  expect(amountGroups(after)).toEqual({ prepayment: false, flatRate: true })
})

// Nacharbeit A1: Ein Wechsel des Modells löscht nie still einen eingetragenen Betrag. Die Übernahme ist umkehrbar, und
// was das Speichern verwerfen oder ohne Abrechnung stehen lassen würde, fragt das Formular vorher.
const steps = [{ from: '', amount: '240,00' }, { from: '01.2025', amount: '280,00' }]

test('Rückweg: wieder auf Abrechnung mit Pauschale und ohne Vorauszahlung bietet „Pauschale als Vorauszahlung übernehmen“ an', () => {
  const back = form({ flatRates: steps, prepayments: blank })
  expect(offersPrepaymentTakeback(back)).toBe(true)
  const after = takeBackAsPrepayment(back)
  expect(after.prepayments).toEqual(steps)
  expect(after.flatRates).toEqual([])
  expect(offersPrepaymentTakeback(after)).toBe(false)
  // Hin und zurück ergibt die Stufen von vorher.
  const there = takeOverAsFlatRate(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: steps }))
  expect(takeBackAsPrepayment({ ...there, costModel: 'settlement', heatingModel: 'settlement' }).prepayments).toEqual(steps)
})

test('kein Rückweg, solange eine Pauschale gewählt ist, ohne Pauschale oder mit eingetragener Vorauszahlung', () => {
  expect(offersPrepaymentTakeback(form({ costModel: 'flatRate', flatRates: steps }))).toBe(false)
  expect(offersPrepaymentTakeback(form())).toBe(false)
  expect(offersPrepaymentTakeback(form({ flatRates: steps, prepayments: rows('100,00') }))).toBe(false)
  expect(offersPrepaymentTakeback(form({ costModel: 'inclusive', heatingModel: 'inclusive', flatRates: steps }))).toBe(false)
})

test('Rückfrage beim Speichern: eine eingetragene Pauschale ohne Pauschal-Modell würde verworfen, mit Betrag und Stufen', () => {
  const q = costModelSaveQuestion(form({ flatRates: steps, prepayments: blank }), { costModel: 'flatRate', heatingModel: 'flatRate' })
  expect(q?.title).toBe('Pauschale wird nicht gespeichert')
  expect(q?.message.replace(/\u00a0/g, ' ')).toContain('240,00 € ab Einzug und 280,00 € ab Januar 2025')
  expect(q?.message).toContain('„Pauschale als Vorauszahlung übernehmen“')
  expect(q).toMatchObject({ confirmLabel: 'Pauschale verwerfen und speichern', cancelLabel: 'Zurück zum Formular', danger: true })
})

test('Rückfrage beim Speichern: Vorauszahlung bleibt bei einem Modell ohne Abrechnung stehen, nur nach einem Wechsel des Modells', () => {
  const inclusive = form({ costModel: 'inclusive', heatingModel: 'inclusive', prepayments: steps })
  const q = costModelSaveQuestion(inclusive, { costModel: 'settlement', heatingModel: 'settlement' })
  expect(q?.title).toBe('Vorauszahlung ohne Abrechnung')
  expect(q?.message.replace(/\u00a0/g, ' ')).toContain('240,00 € ab Einzug und 280,00 € ab Januar 2025')
  expect(q?.message).toMatch(/Mietkonto/)
  // Neu angelegt zählt wie ein Wechsel; ein schon so gespeichertes Mietverhältnis fragt nicht bei jedem Speichern.
  expect(costModelSaveQuestion(inclusive, null)?.title).toBe('Vorauszahlung ohne Abrechnung')
  expect(costModelSaveQuestion(inclusive, { costModel: 'inclusive', heatingModel: 'inclusive' })).toBeNull()
})

test('keine Rückfrage, wenn nichts verloren geht oder stehen bleibt', () => {
  expect(costModelSaveQuestion(form({ prepayments: steps }), null)).toBeNull()
  expect(costModelSaveQuestion(form({ costModel: 'flatRate', heatingModel: 'flatRate', flatRates: steps }), null)).toBeNull()
  expect(costModelSaveQuestion(form({ costModel: 'flatRate', prepayments: steps, flatRates: rows('90,00') }), null)).toBeNull()
})

// #761: „Pauschale“ gewählt, die Vorauszahlung blieb stehen, die Pauschale leer, und gespeichert wurde ohne Rückfrage.
test('#761: Pauschale gewählt, aber keine eingetragen: Rückfrage, bei weiter abgerechnetem Teil mit der Vorauszahlung', () => {
  const kalt = form({ costModel: 'flatRate', prepayments: steps })
  const q = costModelSaveQuestion(kalt, { costModel: 'settlement', heatingModel: 'settlement' })
  expect(q?.title).toBe('Pauschale nicht eingetragen')
  expect(q?.message.replace(/\u00a0/g, ' ')).toBe('Gewählt ist eine Pauschale, eingetragen ist aber keine: Das Mietkonto verlangt dann keine Pauschale neben der Miete, und abgerechnet wird dieser Teil nicht. Die eingetragene Vorauszahlung (240,00 € ab Einzug und 280,00 € ab Januar 2025) bleibt und wird in der Abrechnung ganz auf Heizung und Warmwasser angerechnet. Gehört ein Teil davon jetzt zur Pauschale, tragen Sie ihn als Pauschale ein und senken Sie die Vorauszahlung.')
  expect(q).toMatchObject({ confirmLabel: 'Ohne Pauschale speichern', cancelLabel: 'Zurück zum Formular', danger: false })
  expect(costModelSaveQuestion(form({ heatingModel: 'flatRate', prepayments: steps }), null)?.message).toMatch(/ganz auf die übrigen Betriebskosten angerechnet/)
  // Ganz pauschal ohne Vorauszahlung: nur der erste Satz; mit Vorauszahlung die Frage mit der Übernahme (wie bisher).
  expect(costModelSaveQuestion(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: blank }), null)?.message).toMatch(/abgerechnet wird dieser Teil nicht\.$/)
  expect(costModelSaveQuestions(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: steps }), null).map((x) => x.title)).toEqual(['Vorauszahlung ohne Abrechnung'])
  // Mit eingetragener Pauschale oder schon so gespeichert: keine Frage.
  expect(costModelSaveQuestion(form({ costModel: 'flatRate', prepayments: steps, flatRates: rows('90,00') }), null)).toBeNull()
  expect(costModelSaveQuestion(kalt, { costModel: 'flatRate', heatingModel: 'settlement' })).toBeNull()
})

// Nacharbeit B3: Warum die Übernahme nur angeboten wird, wenn nichts mehr abgerechnet wird, sagt ein Satz.
test('partialFlatRateNote: wird ein Teil weiter abgerechnet, sagt ein Satz, wofür die Vorauszahlung bleibt', () => {
  expect(partialFlatRateNote(form({ costModel: 'flatRate', prepayments: steps }))).toMatch(/^Die Vorauszahlung gilt weiter für Heizung und Warmwasser/)
  expect(partialFlatRateNote(form({ heatingModel: 'flatRate', prepayments: steps }))).toMatch(/^Die Vorauszahlung gilt weiter für die übrigen Betriebskosten/)
  expect(partialFlatRateNote(form({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: steps }))).toBeNull()
  expect(partialFlatRateNote(form({ prepayments: steps }))).toBeNull()
})

// #765, letzte Runde: Eine eigene Heizvorauszahlung, die stehen bliebe, obwohl Heizung und Warmwasser nicht mehr
// abgerechnet werden, fragt wie die Vorauszahlung, mit Betrag und Stufen; nur nach einem Wechsel des Modells.
test('Rückfrage: Heizvorauszahlung ohne Abrechnung bei Heizung in der Miete enthalten oder als Pauschale', () => {
  const heat = [{ from: '', amount: '120,00' }, { from: '01.2025', amount: '130,00' }]
  const inclusive = { ...form({ heatingModel: 'inclusive', prepayments: steps }), heatingPrepayments: heat }
  const qs = costModelSaveQuestions(inclusive, { costModel: 'settlement', heatingModel: 'settlement' })
  expect(qs.map((q) => q.title)).toEqual(['Heizvorauszahlung ohne Abrechnung'])
  expect(qs[0]?.message.replace(/\u00a0/g, ' ')).toContain('120,00 € ab Einzug und 130,00 € ab Januar 2025')
  expect(costModelSaveQuestions({ ...inclusive, heatingModel: 'flatRate', flatRates: rows('50,00') }, { costModel: 'settlement', heatingModel: 'settlement' }).map((q) => q.title)).toEqual(['Heizvorauszahlung ohne Abrechnung'])
  // Schon so gespeichert: keine Frage bei jedem Speichern; wird die Heizung abgerechnet, auch keine.
  expect(costModelSaveQuestions(inclusive, { costModel: 'settlement', heatingModel: 'inclusive' })).toEqual([])
  expect(costModelSaveQuestions({ ...form({ prepayments: steps }), heatingPrepayments: heat }, null)).toEqual([])
  // Bleibt beides stehen, kommen beide Fragen nacheinander; die erste gibt `costModelSaveQuestion`.
  const both = { ...form({ costModel: 'inclusive', heatingModel: 'inclusive', prepayments: steps }), heatingPrepayments: heat }
  expect(costModelSaveQuestions(both, null).map((q) => q.title)).toEqual(['Vorauszahlung ohne Abrechnung', 'Heizvorauszahlung ohne Abrechnung'])
  expect(costModelSaveQuestion(both, null)?.title).toBe('Vorauszahlung ohne Abrechnung')
})
