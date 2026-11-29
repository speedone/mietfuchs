// Die Frage „Wie zahlt der Mieter die Nebenkosten?“ im Formular des Mietverhältnisses (#765): welche Beträge darunter
// stehen und wann das Formular anbietet, die Vorauszahlung als Pauschale zu übernehmen.
import { expect, test } from 'vitest'
import { amountGroups, offersFlatRateTakeover, takeOverAsFlatRate } from './costModelForm'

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
