import { describe, expect, test } from 'vitest'
import { filterTerms, letterOf, sortedTerms, type TermEntry } from './glossaryView'

describe('Begriffslexikon (#113)', () => {
  test('alphabetisch nach deutscher Sortierung, Umlaute an ihrem Platz', () => {
    const titles = sortedTerms().map((t) => t.title)
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'de')))
    expect(titles.indexOf('Umlagefähige Betriebskosten')).toBeLessThan(titles.indexOf('Verbrauchsschlüssel'))
  })

  test('die Suche findet im Titel, in der Erklärung und in der Rechtsgrundlage, ohne Groß- und Kleinschreibung', () => {
    const ids = (q: string) => filterTerms(sortedTerms(), q).map((t) => t.id)
    expect(ids('mea')).toContain('mea')
    expect(ids('HEIZKOSTENV')).toContain('heatingCostOrdinance')
    expect(ids('§ 35a')).toContain('labor35a')
    expect(ids('  ')).toHaveLength(sortedTerms().length)
    expect(ids('gibt es nicht')).toEqual([])
  })

  // #765: Die ausführliche Erklärung steht nur auf der Seite, wird aber mit durchsucht.
  test('die Suche findet auch ein Wort, das nur in der ausführlichen Erklärung (`more`) steht', () => {
    const entry: TermEntry = { id: 'mea', topic: 'condo', title: 'Probe', short: 'Kurz.', more: ['Erster Absatz.', 'Der Zweitwohnungsteuerbescheid kommt nur hier vor.'], example: '1 Euro', needed: 'Nein.' }
    expect(filterTerms([entry], 'zweitwohnungsteuerbescheid')).toEqual([entry])
    expect(filterTerms([{ ...entry, more: undefined }], 'zweitwohnungsteuerbescheid')).toEqual([])
  })
})

// Durchsicht von N10: Ein Titel, der nicht mit einem Buchstaben beginnt, steht unter „#“, nicht unter „§“ oder „2“.
test('Anfangsbuchstaben: Umlaut beim Grundbuchstaben, Ziffern und Zeichen unter #', () => {
  expect(letterOf('Überschuss')).toBe('U')
  expect(letterOf('§ 35a EStG')).toBe('#')
  expect(letterOf('2-Personen-Haushalt')).toBe('#')
  expect(letterOf('„Kalte“ Kosten')).toBe('#')
})
