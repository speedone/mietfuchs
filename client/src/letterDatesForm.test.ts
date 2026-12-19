// #1038: Termine der Vorlage des Anschreibens (alle Objekte, Objekt): Entwurf, Auswahl, Prüfung, Rumpf.
import { describe, expect, test } from 'vitest'
import { adjustFromHintText, adjustFromSource, DATES_WITHOUT_PLACEHOLDER, datesWithoutPlaceholder, draftDays, letterDatesBody, letterDatesDraftOf, letterDatesProblems, monthOptions, NEXT_MONTH_HINT, nextMonthChosen, shortPayDayHint } from './letterDatesForm'

describe('Termine der Vorlage (#1038)', () => {
  test('ohne Angabe: leere Tage, Monat wie die Vorgabe; der Rumpf nennt jede Angabe, `null` für geerbt', () => {
    const d = letterDatesDraftOf({}, 'installation')
    expect(d).toEqual({ creditDays: '', debitDays: '', adjustFromMonths: '2' })
    expect(letterDatesProblems(d)).toEqual([])
    // Bei allen Objekten ist der Monat der Vorgabe keine Angabe: so bleibt die Zeile leer wie vorher
    expect(letterDatesBody(d, 'installation')).toEqual({ creditDays: null, debitDays: null, adjustFromMonths: null })
    expect(letterDatesBody(letterDatesDraftOf({}, 'property'), 'property')).toEqual({ creditDays: null, debitDays: null, adjustFromMonths: null })
  })

  test('Objekt: „wie in der Vorlage“ mit dem geerbten Monat; der gespeicherte steht immer in den Optionen', () => {
    expect(letterDatesDraftOf({ adjustFromMonths: 3 }, 'property').adjustFromMonths).toBe('3')
    expect(monthOptions('property', 4)[0]).toEqual({ value: 'inherit', label: 'Wie in der Vorlage (4. Monat nach dem Monat des Briefs)' })
    expect(monthOptions('installation', 2).map((o) => o.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'])
    expect(monthOptions('installation', 2).find((o) => o.value === '2')?.label).toBe('Übernächster Monat nach dem Monat des Briefs (Vorgabe)')
    expect(monthOptions('installation', 2).find((o) => o.value === '1')?.label).toBe('Nächster Monat nach dem Monat des Briefs')
  })

  test('Tage als ganze Zahl; Einzug nie unter 14 Tagen; Rumpf mit Zahlen', () => {
    const d = { creditDays: ' 10 ', debitDays: '21', adjustFromMonths: '1' }
    expect(letterDatesProblems(d)).toEqual([])
    expect(letterDatesBody(d, 'installation')).toEqual({ creditDays: 10, debitDays: 21, adjustFromMonths: 1 })
    const bad = letterDatesProblems({ creditDays: '0', debitDays: '7', adjustFromMonths: '2' })
    expect(bad.map((p) => p.field)).toEqual(['creditDays', 'debitDays'])
    expect(bad[1]?.text).toMatch(/14 Kalendertage/)
    expect(letterDatesProblems({ creditDays: '1,5', debitDays: '', adjustFromMonths: '2' }).map((p) => p.field)).toEqual(['creditDays'])
  })
})

// Durchsicht #1038: Hinweise im Fenster, Beispielwerte der Vorschau, eindeutige Beschriftung.
describe('Termine der Vorlage, Durchsicht (#1038)', () => {
  test('„Ab Monat“ nennt die geltende Vorgabe und ihre Herkunft; beim nächsten Monat der Hinweis auf die Rückwirkung', () => {
    expect(adjustFromHintText({ months: 2, source: 'default' })).toMatch(/^Vorgabe von Mietfuchs: der übernächste Monat nach dem Monat des Briefs\./)
    expect(adjustFromHintText({ months: 3, source: 'installation' })).toMatch(/^Vorgabe der Vorlage: der 3\. Monat nach dem Monat des Briefs\./)
    expect(adjustFromHintText({ months: 1, source: 'property' })).toMatch(/^Vorgabe dieses Objekts: der nächste Monat nach dem Monat des Briefs\./)
    expect(adjustFromSource({ installation: {}, property: null })).toEqual({ months: 2, source: 'default' })
    expect(adjustFromSource({ installation: { adjustFromMonths: 3 }, property: {} })).toEqual({ months: 3, source: 'installation' })
    expect(adjustFromSource({ installation: { adjustFromMonths: 3 }, property: { adjustFromMonths: 1 } })).toEqual({ months: 1, source: 'property' })
    expect(NEXT_MONTH_HINT).toMatch(/vor der nächsten fälligen Miete zugeht.*§ 560 Abs\. 4 BGB.*VIII ZR 271\/10/)
    expect(nextMonthChosen({ creditDays: '', debitDays: '', adjustFromMonths: '1' }, 2)).toBe(true)
    expect(nextMonthChosen({ creditDays: '', debitDays: '', adjustFromMonths: 'inherit' }, 1)).toBe(true)
    expect(nextMonthChosen({ creditDays: '', debitDays: '', adjustFromMonths: 'inherit' }, 2)).toBe(false)
  })

  test('Beschriftung des Monats eindeutig: gezählt ab dem Monat des Briefs', () => {
    expect(monthOptions('installation', 2).find((o) => o.value === '3')?.label).toBe('3. Monat nach dem Monat des Briefs')
    expect(monthOptions('installation', 2).find((o) => o.value === '2')?.label).toBe('Übernächster Monat nach dem Monat des Briefs (Vorgabe)')
    expect(monthOptions('property', 4)[0]?.label).toBe('Wie in der Vorlage (4. Monat nach dem Monat des Briefs)')
  })

  test('Tage ohne Platzhalter im Text: Hinweis wie beim Monat', () => {
    const texts = { credit: 'Guthaben {Betrag}.', creditMovedOut: 'Guthaben {Betrag}.', backPaymentDebit: 'Einzug am {Einzugstag}.', backPayment: 'Bitte bis zum {Zahlungstag}.' }
    const days = { creditDays: 10, debitDays: 21 }
    expect(datesWithoutPlaceholder(days, texts)).toEqual(['creditDays'])
    expect(datesWithoutPlaceholder(days, { ...texts, creditMovedOut: 'am {Erstattungstag}' })).toEqual([])
    expect(datesWithoutPlaceholder(days, { ...texts, backPaymentDebit: 'Einzug bald.' })).toEqual(['creditDays', 'debitDays'])
    expect(datesWithoutPlaceholder({ creditDays: null, debitDays: null }, { ...texts, backPaymentDebit: 'x' })).toEqual([])
    expect(DATES_WITHOUT_PLACEHOLDER.creditDays).toMatch(/\{Erstattungstag\}/)
    expect(DATES_WITHOUT_PLACEHOLDER.debitDays).toMatch(/\{Einzugstag\}/)
  })

  test('Kurze Zahlungsfrist mit {Zahlungstag}: der Tag kann vor dem Zugang liegen', () => {
    expect(shortPayDayHint(7, 'Bitte bis zum {Zahlungstag}.')).toMatch(/7 Tage.*vor dem Zugang/)
    expect(shortPayDayHint(30, 'Bitte bis zum {Zahlungstag}.')).toBeNull()
    expect(shortPayDayHint(7, 'Bitte innerhalb von {Zahlungsfrist} Tagen.')).toBeNull()
  })

  test('Tage im Entwurf: eigene, sonst geerbte; Objekt: Meldung „wie in der Vorlage“', () => {
    expect(draftDays({ creditDays: '10', debitDays: '', adjustFromMonths: '2' }, { creditDays: null, debitDays: 21, adjustFromMonths: 2 })).toEqual({ creditDays: 10, debitDays: 21 })
    expect(draftDays({ creditDays: 'x', debitDays: '', adjustFromMonths: '2' }, { creditDays: 5, debitDays: null, adjustFromMonths: 2 })).toEqual({ creditDays: 5, debitDays: null })
    expect(letterDatesProblems({ creditDays: '0', debitDays: '', adjustFromMonths: '2' }, 'property')[0]?.text).toMatch(/Leer heißt: wie in der Vorlage\./)
  })
})
