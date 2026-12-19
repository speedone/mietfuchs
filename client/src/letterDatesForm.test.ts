// #1038: Termine der Vorlage des Anschreibens (alle Objekte, Objekt): Entwurf, Auswahl, Prüfung, Rumpf.
import { describe, expect, test } from 'vitest'
import { letterDatesBody, letterDatesDraftOf, letterDatesProblems, monthOptions } from './letterDatesForm'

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
    expect(monthOptions('property', 4)[0]).toEqual({ value: 'inherit', label: 'Wie in der Vorlage (4 Monate nach dem Brief)' })
    expect(monthOptions('installation', 2).map((o) => o.value)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'])
    expect(monthOptions('installation', 2).find((o) => o.value === '2')?.label).toBe('Übernächster Monat nach dem Brief (Vorgabe)')
    expect(monthOptions('installation', 2).find((o) => o.value === '1')?.label).toBe('Nächster Monat nach dem Brief')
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
