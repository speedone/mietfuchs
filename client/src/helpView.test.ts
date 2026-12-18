// Die Startansicht von „Hilfe & Begriffe“: Suche mit Rangfolge, Markierung und Ausschnitt, die Gruppen der Anleitungen
// und die Themen des Lexikons, ohne DOM prüfbar.
import { describe, expect, test } from 'vitest'
import { GLOSSARY, TERM_TOPICS } from '../../shared/glossary.ts'
import { GUIDES, GUIDE_GROUPS } from '../../shared/guides.ts'
import { chooseTerm, chooseTopic, excerpt, firstSentence, GUIDE_GROUP_LABELS, guideGroups, guidesWithTerm, highlight, jumpToTerm, lexiconEntries, lexiconFilters, lexiconPane, nextStepWithPage, relatedGuides, relatedTerms, resultCountText, searchHelp, TERM_TOPIC_LABELS, termsOfTopic, topicCounts, type Segment } from './helpView'
import { letterOf, sortedTerms, type TermEntry } from './glossaryView'

const plain = (s: readonly Segment[]) => s.map((x) => x.text).join('')
const hits = (s: readonly Segment[]) => s.filter((x) => x.hit).map((x) => x.text)

describe('Markierung und Ausschnitt', () => {
  test('markiert jede Fundstelle ohne Rücksicht auf Groß- und Kleinschreibung und lässt den Text, wie er ist', () => {
    const s = highlight('Garage oder Stellplatz, die garage im Hof', 'GARAGE')
    expect(plain(s)).toBe('Garage oder Stellplatz, die garage im Hof')
    expect(hits(s)).toEqual(['Garage', 'garage'])
    expect(highlight('Garage', '')).toEqual([{ text: 'Garage', hit: false }])
    expect(highlight('Garage', 'Pauschale')).toEqual([{ text: 'Garage', hit: false }])
  })

  test('ein kurzer Text bleibt ganz, ein langer wird um die erste Fundstelle an Wortgrenzen gekürzt', () => {
    expect(plain(excerpt('Sie vermieten eine Garage.', 'garage'))).toBe('Sie vermieten eine Garage.')
    const long = `${'Vorne steht viel Text. '.repeat(10)}Hier ist der Garagenhof gemeint. ${'Hinten steht noch mehr. '.repeat(10)}`
    const s = excerpt(long, 'garagen')
    const text = plain(s)
    expect(hits(s)).toEqual(['Garagen'])
    expect(text.startsWith('… ')).toBe(true)
    expect(text.endsWith(' …')).toBe(true)
    // An Wortgrenzen: kein angeschnittenes Wort am Rand (vorher „… er, ein Haus“)
    const inner = text.slice(2, -2)
    expect(long.includes(inner)).toBe(true)
    expect(long.charAt(long.indexOf(inner) - 1)).toBe(' ')
    expect([' ', undefined, '']).toContain(long.charAt(long.indexOf(inner) + inner.length))
    expect(text.length).toBeLessThan(200)
  })

  test('ohne Fundstelle der Anfang des Texts', () => {
    const long = 'Wort '.repeat(80)
    const text = plain(excerpt(long, 'garage'))
    expect(long.startsWith(text.slice(0, -2))).toBe(true)
    expect(text.endsWith(' …')).toBe(true)
  })

  test('der erste Satz, ohne an Abkürzungen oder Paragrafen abzubrechen', () => {
    expect(firstSentence('Sie vermieten eine Eigentumswohnung. Die Kosten rechnet die Gemeinschaft ab.')).toBe('Sie vermieten eine Eigentumswohnung.')
    expect(firstSentence('Nach § 556 Abs. 3 BGB gilt das, z. B. bei einer Garage. Danach mehr.')).toBe('Nach § 556 Abs. 3 BGB gilt das, z. B. bei einer Garage.')
    expect(firstSentence('Ohne Punkt am Ende')).toBe('Ohne Punkt am Ende')
  })
})

describe('Suche über Anleitungen und Begriffe', () => {
  // #890, Durchsicht M1: Wer die Warnung „keine Stellplatz-Einheit“ sucht, findet den Begriff zur Umsatzsteuer der Garage.
  test('„Stellplatz-Einheit“ findet die Umsatzsteuer bei Garage und Stellplatz', () => {
    expect(searchHelp('Stellplatz-Einheit').terms.map((t) => t.id)).toContain('garageVat')
  })
  test('getrennt nach Anleitungen und Begriffen, Titelanfang vor Titel vor Text', () => {
    const r = searchHelp('garage')
    expect(r.guides.map((g) => g.id)).toEqual(['garage', 'properties'])
    expect(r.terms.map((t) => t.id)).toEqual(['garageVat', 'noConnection', 'parkingSpace', 'parkingComplex'])
    const vat = r.terms[0] ?? expect.fail('Begriff fehlt')
    expect(vat.topic).toBe('tax')
    expect(hits(vat.title)).toEqual(['Garage'])
    // Der Fundort im Text: bei „Mehrere Häuser“ steht „Garagenhof“ in „Trifft das auf Sie zu?“
    const props = r.guides[1] ?? expect.fail('Anleitung fehlt')
    expect(hits(props.excerpt)).toEqual(['Garage'])
    expect(plain(props.excerpt)).toContain('Garagenhof')
  })

  test('ein Treffer im Titel zeigt den Anfang der Erklärung, mit Markierung, wo das Wort dort auch steht', () => {
    const r = searchHelp('Leerstand')
    const vacancy = r.terms.find((t) => t.id === 'vacancy') ?? expect.fail('Leerstand fehlt')
    expect(plain(vacancy.excerpt)).toBe(GLOSSARY.vacancy.short)
    expect(r.terms[0]?.id).toBe('vacancy')
    expect(r.guides[0]?.id).toBe('tenantChange')
  })

  test('ein Wort nur in der ausführlichen Erklärung findet den Begriff und zeigt den Absatz mit der Fundstelle (#765)', () => {
    const entry: TermEntry = { id: 'mea', topic: 'condo', title: 'Probe', short: 'Kurz und knapp.', more: ['Erster Absatz.', 'Der Zweitwohnungsteuerbescheid kommt nur hier vor.'], example: '1 Euro', needed: 'Nein.' }
    const r = searchHelp('zweitwohnungsteuerbescheid', [], [entry])
    expect(r.terms.map((t) => t.id)).toEqual(['mea'])
    expect(hits(r.terms[0]?.excerpt ?? [])).toEqual(['Zweitwohnungsteuerbescheid'])
  })

  test('innerhalb derselben Stufe im Titel der kürzere Titel zuerst; im Text Anleitungen wie in den Daten, Begriffe nach dem Alphabet', () => {
    const r = searchHelp('heiz')
    const ranks = r.terms.map((t) => t.rank)
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a))
    const top = r.terms.filter((t) => t.rank === ranks[0]).map((t) => GLOSSARY[t.id].title.length)
    expect(top).toEqual([...top].sort((a, b) => a - b))
    const inText = r.terms.filter((t) => t.rank === 1).map((t) => GLOSSARY[t.id].title)
    expect(inText.length).toBeGreaterThan(1)
    expect(inText).toEqual([...inText].sort((a, b) => a.localeCompare(b, 'de')))
    const order = Object.keys(GUIDES)
    const textGuides = r.guides.filter((g) => g.rank === 1).map((g) => order.indexOf(g.id))
    expect(textGuides).toEqual([...textGuides].sort((a, b) => a - b))
  })

  test('Paragrafen und Issue-Nummern werden gefunden, Leerraum allein findet nichts', () => {
    expect(searchHelp('§ 35a').terms.map((t) => t.id)).toContain('labor35a')
    expect(searchHelp('#95').guides.map((g) => g.id)).toEqual(['properties', 'garage'])
    expect(searchHelp('  ')).toEqual({ guides: [], terms: [] })
    expect(searchHelp('gibt es nicht')).toEqual({ guides: [], terms: [] })
  })

  // Durchsicht von #488, S4: „CO2“ fand „CO₂“ nicht, „§556“ nicht „§ 556“.
  test('tiefgestellte Ziffern und ein Paragraf ohne Leerzeichen werden gefunden und markiert', () => {
    expect(searchHelp('CO2').guides.map((g) => g.id)).toContain('co2Costs')
    const co2 = searchHelp('co2')
    expect(co2.terms[0]?.id).toBe('co2Split')
    expect(hits(co2.terms[0]?.title ?? [])).toEqual(['CO₂'])
    const para = searchHelp('§556')
    expect(para.terms.map((t) => t.id)).toContain('settlementDeadline')
    const deadline = para.terms.find((t) => t.id === 'settlementDeadline') ?? expect.fail('Abrechnungsfrist fehlt')
    expect(hits(deadline.excerpt)).toContain('§ 556')
    // Die Markierung behält den Text, wie er dasteht
    expect(plain(highlight('Die CO₂-Kosten', 'co2'))).toBe('Die CO₂-Kosten')
  })

  test('die Trefferzahl für Vorleser, in Einzahl und Mehrzahl', () => {
    expect(resultCountText(2, 1)).toBe('2 Anleitungen und 1 Begriff gefunden.')
    expect(resultCountText(1, 0)).toBe('1 Anleitung und 0 Begriffe gefunden.')
    expect(resultCountText(0, 0)).toBe('Nichts gefunden.')
  })
})

describe('Gruppen und Themen', () => {
  test('jede Anleitung steht in genau einer Gruppe, in der Reihenfolge der Daten, und keine Gruppe ist leer', () => {
    const groups = guideGroups()
    expect(groups.map((g) => g.group)).toEqual([...GUIDE_GROUPS])
    expect(groups.flatMap((g) => g.guides.map((x) => x.id)).sort()).toEqual(Object.keys(GUIDES).sort())
    for (const g of groups) expect(g.guides.length, g.group).toBeGreaterThan(0)
    // Zuerst der Einstieg (#447), dann die Objekte
    expect(groups[0]?.guides.map((x) => x.id)).toEqual(['firstSettlement'])
    expect(groups[1]?.guides[0]?.id).toBe('granny')
    for (const g of GUIDE_GROUPS) expect(GUIDE_GROUP_LABELS[g]).toBeTruthy()
  })

  test('jedes Thema hat Begriffe und eine Beschriftung, zusammen alle', () => {
    const counts = topicCounts()
    expect(counts.map((c) => c.topic)).toEqual([...TERM_TOPICS])
    for (const c of counts) expect(c.count, c.topic).toBeGreaterThan(0)
    expect(counts.reduce((a, c) => a + c.count, 0)).toBe(Object.keys(GLOSSARY).length)
    for (const t of TERM_TOPICS) expect(TERM_TOPIC_LABELS[t]).toBeTruthy()
  })

  // Durchsicht von #488, K5: Heizperiode und getrennte Heizkostenabrechnung gehören zur Heizung.
  test('Heizperiode und getrennte Heizkostenabrechnung stehen bei der Heizung', () => {
    expect(GLOSSARY.heatingPeriod.topic).toBe('heating')
    expect(GLOSSARY.separateHeatingSettlement.topic).toBe('heating')
  })

  test('ein Thema zeigt nur seine Begriffe, alphabetisch; ohne Thema alle', () => {
    const all = sortedTerms()
    expect(termsOfTopic(all, null)).toEqual(all)
    const heating = termsOfTopic(all, 'heating')
    expect(heating.every((t) => t.topic === 'heating')).toBe(true)
    expect(heating.map((t) => t.id)).toContain('heatCostAllocator')
    expect(heating.map((t) => t.id)).not.toContain('mea')
  })
})

// #488, PR 2: „Nächster Schritt“ im Faden und „Ähnliche Anleitungen“
test('der nächste Schritt mit Seite überspringt Schritte in der Seitenleiste; nach dem letzten gibt es keinen', () => {
  const steps = GUIDES.properties.steps
  expect(steps[1]?.page).toBeUndefined()
  expect(nextStepWithPage(steps, 0)).toBe(2)
  expect(nextStepWithPage(steps, steps.length - 1)).toBeNull()
  expect(nextStepWithPage([{ text: 'a', page: 'kosten' }, { text: 'b' }], 0)).toBeNull()
})

test('ähnliche Anleitungen: höchstens drei aus derselben Gruppe, ohne die offene', () => {
  const related = relatedGuides('co2Costs')
  expect(related.length).toBe(3)
  expect(related.every((g) => g.group === 'heating' && g.id !== 'co2Costs')).toBe(true)
  expect(relatedGuides('tenantChange').every((g) => g.group === 'year' && g.id !== 'tenantChange')).toBe(true)
})

// #488, Teil 3: das Lexikon zweispaltig mit Themenfilter, „Kommt vor in“ und verwandten Begriffen
describe('Lexikon', () => {
  test('der Themenfilter: vorne „Alle“, dann jedes Thema mit seiner Zahl', () => {
    const filters = lexiconFilters()
    expect(filters[0]).toEqual({ topic: null, label: 'Alle', count: Object.keys(GLOSSARY).length })
    expect(filters.slice(1).map((f) => f.topic)).toEqual([...TERM_TOPICS])
    for (const f of filters.slice(1)) {
      expect(f.label).toBe(TERM_TOPIC_LABELS[f.topic ?? expect.fail('Thema fehlt')])
      expect(f.count).toBe(Object.values(GLOSSARY).filter((t) => t.topic === f.topic).length)
    }
  })

  test('die Liste: alphabetisch, der Anfangsbuchstabe am ersten Begriff jedes Buchstabens, Ü bei U', () => {
    const all = lexiconEntries(null)
    expect(all.map((e) => e.id)).toEqual(sortedTerms().map((t) => t.id))
    const letters = all.flatMap((e) => (e.letter ? [e.letter] : []))
    expect(new Set(letters).size).toBe(letters.length)
    expect(letters).not.toContain('Ü')
    expect(all[0]?.letter).toBe('A')
    // Jeder Begriff ohne eigenen Buchstaben hat denselben wie der vor ihm
    let current = ''
    for (const e of all) {
      current = e.letter ?? current
      expect(letterOf(e.title), e.title).toBe(current)
    }
    const condo = lexiconEntries('condo')
    expect(condo.map((e) => e.id).sort()).toEqual(Object.entries(GLOSSARY).filter(([, t]) => t.topic === 'condo').map(([id]) => id).sort())
    expect(condo[0]?.letter).toBeTruthy()
  })

  test('„Kommt vor in“: die Anleitungen, die den Begriff nennen, in der Reihenfolge der Daten', () => {
    const ids = guidesWithTerm('ownShare').map((g) => g.id)
    const expected = Object.entries(GUIDES).filter(([, g]) => (g.terms as readonly string[]).includes('ownShare')).map(([id]) => id)
    expect(ids).toEqual(expected)
    expect(ids).toContain('granny')
    expect(ids.length).toBeGreaterThan(1)
    // Ohne Anleitung, die ihn nennt, keine (Durchsicht S4: nicht an den heutigen Daten festgemacht)
    expect(guidesWithTerm('ownShare', [])).toEqual([])
  })

  test('verwandte Begriffe: dasselbe Thema, ohne den Begriff selbst, höchstens acht, gemeinsame Anleitungen zuerst', () => {
    const related = relatedTerms('heatCostAllocator')
    expect(related.length).toBe(8)
    expect(related.every((t) => t.topic === 'heating' && t.id !== 'heatCostAllocator')).toBe(true)
    const shared = (id: string) => Object.values(GUIDES).filter((g) => (g.terms as readonly string[]).includes(id) && (g.terms as readonly string[]).includes('heatCostAllocator')).length
    const counts = related.map((t) => shared(t.id))
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
    // Bei gleich vielen gemeinsamen Anleitungen nach dem Alphabet
    for (let i = 1; i < related.length; i++) {
      const [a, b] = [related[i - 1], related[i]]
      if (a && b && counts[i - 1] === counts[i]) expect(a.title.localeCompare(b.title, 'de')).toBeLessThan(0)
    }
    // Ein Thema mit wenigen Begriffen: alle übrigen
    const condo = Object.values(GLOSSARY).filter((t) => t.topic === 'condo').length
    expect(relatedTerms('mea').length).toBe(Math.min(8, condo - 1))
  })

  test('Sprung auf einen Begriff (Formular, Suche, Anleitung): Filter „Alle“, der Begriff gewählt', () => {
    expect(jumpToTerm('mea')).toEqual({ topic: null, term: 'mea' })
  })

  test('ein Thema wählen hebt die Wahl des Begriffs auf; ein Begriff behält das Thema, wenn er darin steht', () => {
    expect(chooseTopic('condo')).toEqual({ topic: 'condo', term: null })
    expect(chooseTerm({ topic: 'condo', term: null }, 'reserveFund')).toEqual({ topic: 'condo', term: 'reserveFund' })
    expect(chooseTerm({ topic: 'condo', term: 'mea' }, 'heatCostAllocator')).toEqual({ topic: null, term: 'heatCostAllocator' })
  })

  test('schmal: ohne gewählten Begriff die Liste, mit Begriff nur er', () => {
    expect(lexiconPane(null)).toBe('list')
    expect(lexiconPane('mea')).toBe('term')
  })
})

// Umsatzsteuer, Stufe 0 (#316, Plan 2026-12-06, PR S0-1): Texte vor der Rechnung mit Umsatzsteuer. Quellen nach der Spezifikation
// (sechste Fassung) 0.1, 0.2, 2.3, 2.4, 15.9, 15.16; Rechtszahlen aus dem Register.
describe('Umsatzsteuer, Stufe 0 (#316)', () => {
  const all = (id: keyof typeof GLOSSARY): string => {
    const t: { short: string; points?: readonly string[]; more?: readonly (string | { heading: string; text: string })[]; example: string; exampleMore?: readonly string[]; needed: string } = GLOSSARY[id]
    return [t.short, ...(t.points ?? []), ...(t.more ?? []).map((m) => (typeof m === 'string' ? m : `${m.heading} ${m.text}`)), t.example, ...(t.exampleMore ?? []), t.needed].join(' ')
  }

  test('Lexikon E-Rechnung 2026 nennt Termine, Frist und Duldung mit Quelle', () => {
    const t = GLOSSARY.eInvoice2026
    expect(t.topic).toBe('tax')
    expect(t.title).toBe('E-Rechnung für die Abrechnung 2026 an Mieter mit Option')
    const text = all('eInvoice2026')
    for (const part of ['31.12.2026', '30.06.2027', '§ 26a Abs. 2 Nr. 1', 'nicht im Gesetz', 'Voranmeldung', '25.000 €', 'Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.']) expect(text).toContain(part)
    // die Duldung mit ihrer Quelle, als Verwaltung und nicht als Gesetz
    expect(text).toMatch(/Frage 11.*nicht im Gesetz/s)
    expect(t.norm).toContain('§ 27 Abs. 38')
    expect(t.norm).toContain('§ 14 Abs. 2 Satz 2')
    // die Dauerrechnung ab 2027
    expect(text).toMatch(/Dauerrechnung.{0,300}§ 27 Abs\. 38 Nr\. 2.{0,20}UStAE 14\.1 Abs\. 19 Satz 4/s)
    // am Feld: Mietfuchs stellt die Rechnung beim Abschluss aus (S1-7)
    expect(t.short).toMatch(/Mietfuchs stellt sie beim Abschluss der Abrechnung aus/)
    // Durchsicht M1: Folge der sonstigen Rechnung samt rückwirkender Berichtigung; S3, S4: Kleinunternehmer und Befreiung
    expect(text).toContain('Außerhalb der Übergangsregeln berechtigt sie Ihren Mieter dem Grunde nach nicht zum Vorsteuerabzug (UStAE 15.2a Abs. 1 Sätze 3 und 4); eine später ausgestellte E-Rechnung, die auf sie verweist, berichtigt sie aber rückwirkend (UStAE 15.2a Abs. 7; BMF-FAQ Frage 12b).')
    expect(text).toContain('über einen Umsatz vor dem 01.01.2027')
    expect(text).toContain('Vermieten Sie daneben steuerpflichtig, etwa Stellplätze an Fremde: Lag Ihr Gesamtumsatz 2026 über 25.000 €')
    expect(text).toContain('steuerfreie Mieten zählen dabei nicht mit (§ 19 Abs. 2 Satz 1 Nr. 1 UStG)')
    expect(text).toContain('sofern das Finanzamt Sie nicht davon befreit hat (§ 18 Abs. 1 Satz 1, Abs. 2 UStG)')
  })

  test('Lexikon Option beenden trennt Rücknahme und Wegfall', () => {
    const t = GLOSSARY.optionEnd
    expect(t.topic).toBe('tax')
    const text = `${all('optionEnd')} ${t.norm ?? ''}`
    for (const part of ['§ 14c Abs. 1 Satz 2', '§ 14c Abs. 1 Satz 3', 'Zustimmung']) expect(text).toContain(part)
    expect(text).toMatch(/Wegfall|fallen[^.]*weg/)
    expect(text).toMatch(/Rücknahme|nehmen[^.]*zurück/)
    // Durchsicht S7
    expect(text).toContain('Weist ein Kleinunternehmer Umsatzsteuer aus, obwohl er dazu nicht berechtigt ist, schuldet er sie (§ 14c Abs. 2 Satz 1 UStG)')
    expect(text).toContain('Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung.')
  })

  test('Anleitung gemischt genutztes Haus: ähnliche Anleitungen, Lücke Umsatzsteuer mit #316; den Vorwegabzug gibt es (#1015)', () => {
    expect(relatedGuides('mixedUseHouse').length).toBeGreaterThan(0)
    const g = GUIDES.mixedUseHouse
    expect(g.gaps.some((x) => x.text.includes('Umsatzsteuer-Voranmeldung') && x.issue === 316)).toBe(true)
    expect(g.gaps.some((x) => x.text.includes('Vorwegabzug'))).toBe(false)
    expect(g.steps.some((x) => x.text.includes('„Vorwegabzug für Gewerbe“'))).toBe(true)
    expect(g.terms).toContain('commercialPreDeduction')
    expect(g.terms).toContain('eInvoice2026')
    expect(g.terms).toContain('optionEnd')
    // die Anleitung zur Garage nennt die Rechnung in ihrer Lücke zu #316 (#890: gerechnet wird die Steuer schon)
    expect(GUIDES.garage.gaps.some((x) => x.issue === 316 && x.text.includes('Rechnung'))).toBe(true)
  })
})

// Umsatzsteuer, Stufe 1 (#316, Plan 2026-12-06, PR S1-9): die Texte zum Stand von S1-1 bis S1-7. Quellen nach der
// Spezifikation 2.1 bis 2.4, 5.6, 15.1, 15.14, 15.16, 16.1 und 17.3; keine Zusage für spätere Fassungen.
describe('Umsatzsteuer, Stufe 1 (#316, S1-9)', () => {
  const all = (id: keyof typeof GLOSSARY): string => {
    const t: { short: string; points?: readonly string[]; more?: readonly (string | { heading: string; text: string })[]; example: string; exampleMore?: readonly string[]; needed: string } = GLOSSARY[id]
    return [t.short, ...(t.points ?? []), ...(t.more ?? []).map((m) => (typeof m === 'string' ? m : `${m.heading} ${m.text}`)), t.example, ...(t.exampleMore ?? []), t.needed].join(' ')
  }
  const NEW_TERMS = ['vatOption', 'vatConfirmation', 'prepaymentInvoice', 'vatOnBackPayment', 'parkingComplex', 'inputVat', 'municipalFees', 'invoiceNumber', 'invoiceCorrection', 'eInvoiceFormat', 'invoiceRetention', 'useCompensation', 'reverseCharge'] as const

  test('die neuen Einträge stehen im Thema Steuer, jeder mit Rechtsgrundlage', () => {
    for (const id of NEW_TERMS) {
      const t: { topic: string; norm?: string } = GLOSSARY[id]
      expect(t.topic, id).toBe('tax')
      expect(t.norm ?? '', id).toMatch(/§|UStAE|C-\d+\/\d+|ZR \d+\/\d+|R \d+\/\d+/)
    }
  })

  test('die Rechtsgrundlagen der Einträge, aus der Spezifikation gelesen', () => {
    const norm = (id: keyof typeof GLOSSARY): string => (GLOSSARY[id] as { norm?: string }).norm ?? ''
    expect(norm('vatOption')).toMatch(/§ 9 Abs\. 1 und 2.*§ 19 Abs\. 1 Satz 2 UStG.*UStAE 9\.1 Abs\. 6.*9\.2 Abs\. 3/)
    expect(norm('vatConfirmation')).toContain('UStAE 9.2 Abs. 4')
    expect(norm('prepaymentInvoice')).toMatch(/§ 14 Abs\. 5 Satz 2 UStG.*UStAE 14\.1 Abs\. 18 Satz 3.*14\.8 Abs\. 7, 10 und 11.*XI B 33\/12/)
    expect(norm('vatOnBackPayment')).toContain('UStAE 17.1 Abs. 2 Satz 4')
    expect(norm('vatOnBackPayment')).toMatch(/§ 17 Abs\. 1 Satz 8, § 18 Abs\. 1 Satz 3 UStG/)
    expect(norm('parkingComplex')).toMatch(/C-173\/88.*Rn\. 15 und 16.*UStAE 4\.12\.2 Abs\. 3/)
    expect(norm('inputVat')).toMatch(/XII ZR 29\/24.*Rn\. 19.*XII ZR 6\/20.*Rn\. 14.*UStAE 10\.1 Abs\. 3 Satz 4/)
    expect(norm('municipalFees')).toMatch(/§ 2b, § 27 Abs\. 22a UStG/)
    expect(norm('invoiceNumber')).toMatch(/§ 14 Abs\. 4 Satz 1 Nr\. 4 UStG.*UStAE 14\.5 Abs\. 10 und 11/)
    expect(norm('invoiceCorrection')).toMatch(/§ 14c Abs\. 1 Sätze 2 und 3.*§ 31 Abs\. 5 UStDV.*UStAE 14\.11 Abs\. 1 und 4.*14c\.1 Abs\. 5 Satz 4/)
    expect(norm('eInvoiceFormat')).toMatch(/§ 14 Abs\. 1.*§ 33 Satz 1 und 4 UStDV.*UStAE 14\.1 Abs\. 11 Satz 3/)
    expect(norm('invoiceRetention')).toMatch(/§ 14b Abs\. 1 .*UStG.*§ 147 Abs\. 3 Satz 5 AO/)
    expect(norm('useCompensation')).toContain('§ 546a BGB')
    expect(norm('reverseCharge')).toMatch(/§ 13b Abs\. 2 Nr\. 1, Abs\. 5 Satz 1 UStG/)
  })

  test('Steuer der Nachzahlung: Zeitraum der Zahlung, Satz nach dem Monat der Miete, die andere Lesart genannt', () => {
    const t = GLOSSARY.vatOnBackPayment
    expect(t.title).toBe('Steuer der Nachzahlung')
    const text = all('vatOnBackPayment')
    expect(text).toMatch(/Zeitraum, in dem der Mieter zahlt/)
    expect(text).toMatch(/Satz richtet sich weiter nach dem Monat der Miete/)
    expect(text).toMatch(/andere Lesart/)
    expect(text).toContain('UStAE 13.1 Abs. 1 Satz 3')
    // C5: 171,00 € Steuer der Nachzahlung, eine Rate von 500,00 € trägt 79,83 €
    expect(text).toMatch(/1\.071 €.*171 €.*500 €.*79,83 €/s)
  })

  test('Berichtigung nennt die Gründe der Oberfläche, die Zustimmung und die Steuer aus den Vorauszahlungen', () => {
    const text = all('invoiceCorrection')
    for (const part of ['Nutzung ohne Vorsteuerabzug', 'Option zurückgenommen', 'Falsch eingetragen', 'Zustimmung des Finanzamts vom', 'Guthaben im Mietkonto']) expect(text).toContain(part)
    expect(GLOSSARY.invoiceCorrection.example).toMatch(/2\.504 €.*2\.400 €.*104 €.*456 €/s)
  })

  test('Option nennt die Sperre bei teilweiser Nutzung und den Kleinunternehmer', () => {
    const text = all('vatOption')
    expect(text).toMatch(/nur einen Teil der Räume/)
    expect(text).toMatch(/Kleinunternehmer/)
    expect(text).toMatch(/räumlich/)
  })

  test('Stellplatz: der EuGH nennt den Gebäudekomplex, die unmittelbare Nähe steht nur bei der Verwaltung', () => {
    const text = all('parkingComplex')
    expect(text).toMatch(/Gebäudekomplex/)
    expect(text).toMatch(/unmittelbare[rn]? Nähe/)
    expect(text).toMatch(/offen/)
  })

  test('Aufbewahrung nennt die Sperre der ausgestellten Rechnungen; die Dokumentenablage sagt nicht mehr, Mietfuchs setze kein Schloss', () => {
    expect(all('invoiceRetention')).toMatch(/31\.12\. des achten Jahres/)
    expect(all('documentArchive')).not.toMatch(/setzt Mietfuchs selbst noch kein Schloss/)
    expect(all('documentArchive')).toMatch(/ausgestellte Rechnung/)
  })

  test('Anleitung „Laden mit Umsatzsteuer abrechnen“: Art der Einheit, Fragen am Mietverhältnis, Sammelerfassung und Umstieg der Staffeln', () => {
    const g = GUIDES.vatShop
    expect(g.title).toBe('Laden mit Umsatzsteuer abrechnen')
    const steps = g.steps.map((s) => s.text).join(' ')
    expect(steps).toContain('„Umsatzsteuer nachtragen“')
    expect(steps).toContain('„Beträge auf netto umstellen“')
    expect(steps).toContain('„Gewerbe (Laden, Praxis, Büro)“')
    expect(g.steps.some((s) => s.page === 'kosten' && s.text.includes('Umsatzsteuer nachtragen'))).toBe(true)
    expect(g.steps.some((s) => s.page === 'stammdaten' && s.text.includes('Beträge auf netto umstellen'))).toBe(true)
    for (const t of ['vatOption', 'prepaymentInvoice', 'inputVat', 'invoiceCorrection', 'eInvoice2026']) expect(g.terms).toContain(t)
  })

  // #890: Den Stellplatz rechnet Mietfuchs jetzt; er steht nicht mehr unter den Lücken des Ladens.
  test('„Was Mietfuchs (noch) nicht kann“ nennt Anlage V, Voranmeldung, Teiloption, Dauerrechnung und Restrechnung, ohne Zusage; den Vorwegabzug gibt es (#1015)', () => {
    const gaps = GUIDES.vatShop.gaps.map((x) => x.text).join(' ')
    expect(gaps).not.toContain('Stellplatz')
    for (const part of ['Anlage V', 'Voranmeldung', 'Teil der Räume', 'Dauerrechnung', 'Restrechnung']) expect(gaps).toContain(part)
    expect(gaps).not.toContain('Vorwegabzug')
    expect(GUIDES.vatShop.gaps.every((x) => x.issue === 316)).toBe(true)
    // keine Zusage für spätere Fassungen, in keiner Anleitung und keinem Eintrag zur Umsatzsteuer
    const vatTexts = JSON.stringify([GUIDES.vatShop, GUIDES.mixedUseHouse, GUIDES.garage, ...NEW_TERMS.map((id) => GLOSSARY[id])])
    expect(vatTexts).not.toMatch(/nächste[nmr]? (Release|Fassung|Version)|spätere[nmr]? (Release|Fassung|Version|Stufe)|kommt später|folgt später|demnächst|in Kürze|(?<![a-zäöüß])bald\b/i)
  })

  // Spezifikation 17.3: nicht im Original gelesen, also nie Quelle
  test('kein Eintrag und keine Anleitung zitiert VIII ZR 78/05, VIII ZR 251/05, C-332/14 oder die Anlage V 2026', () => {
    const norms = [
      ...Object.values(GLOSSARY).map((t) => (t as { norm?: string }).norm ?? ''),
      ...Object.values(GUIDES).flatMap((g) => g.caveats.map((c) => c.norm ?? '')),
    ]
    for (const unread of ['VIII ZR 78/05', 'VIII ZR 251/05', 'C-332/14', 'Anlage V 2026']) {
      expect(norms.filter((n) => n.includes(unread)), unread).toEqual([])
    }
  })
  // Durchsicht von S1-9: Texte sagen nur, was Mietfuchs rechnet und was die Quelle trägt.
  const text = (id: keyof typeof GLOSSARY): string => JSON.stringify(GLOSSARY[id])
  test('Durchsicht: Haus mit Laden nennt die Frist ehrlich, kein Anschreiben nach § 560, Begriff zur Umlage bei Gewerbe', () => {
    const mixed = JSON.stringify(GUIDES.mixedUseHouse)
    expect(mixed).not.toMatch(/Fristen stützen sich|die das Anschreiben von Mietfuchs ankündigt|als Hinweis statt als Ausschlussfrist\./)
    expect(mixed).toMatch(/Mietfuchs nennt sie trotzdem/)
    expect(GUIDES.mixedUseHouse.terms).toContain('commercialAllocation')
    expect(GUIDES.vatShop.terms).toContain('commercialAllocation')
  })
  test('Durchsicht: Umlage bei Gewerbe neutral für Stellplatz und Lager, Verwaltung als eigene Folgerung, Rn. 13', () => {
    expect(GLOSSARY.commercialAllocation.title).toMatch(/Gewerbe, Stellplatz oder Lager/)
    expect(text('commercialAllocation')).not.toMatch(/etwa die Verwaltung, erfasst/)
    expect(text('commercialAllocation')).toMatch(/nach Auffassung von Mietfuchs.*§ 1 Abs\. 2 Nr\. 1 BetrKV/)
    expect(GLOSSARY.commercialAllocation.norm).toMatch(/Rn\. 13\b.*§ 535 Abs\. 1 Satz 3\b/)
  })
  test('Durchsicht: E-Rechnung nach § 33 Satz 4 UStDV und § 14 Abs. 2 Satz 2 Nr. 1 mit Inland, ohne Kleinunternehmer', () => {
    expect(GLOSSARY.eInvoiceFormat.norm).toMatch(/§ 33 Satz 1 und 4 UStDV/)
    expect(text('eInvoiceFormat')).toMatch(/im Inland ansässig/)
    expect(text('eInvoiceFormat')).not.toMatch(/Kleinunternehmer/)
    const shop = GUIDES.vatShop.caveats.find((c) => c.text.includes('E-Rechnung')) ?? expect.fail('kein Hinweis zur E-Rechnung')
    expect(shop.text).toMatch(/im Inland ansässig/)
    expect(shop.norm).toMatch(/§ 33 Satz 4 UStDV/)
  })
  test('Durchsicht: Steuerschuld ohne „auch als Kleinunternehmer“, Rechnungsnummer in Weltzeit, Ablage mit dem Register', () => {
    expect(text('reverseCharge')).not.toMatch(/Kleinunternehmer/)
    expect(text('invoiceNumber')).toMatch(/Weltzeit/)
    expect(text('documentArchive')).toMatch(/des achten Jahres/)
  })
  test('Durchsicht: Teilweise Nutzung ist nicht wählbar; kein Text verspricht eine Antwort, die es nicht gibt', () => {
    expect(text('vatOption')).not.toMatch(/Steht für ein Jahr fest, dass der Mieter nur einen Teil/)
    expect(text('invoiceCorrection')).toMatch(/nur teilweise.*nicht von selbst/)
    expect(JSON.stringify(GUIDES.vatShop.gaps)).not.toMatch(/steht fest, dass der Mieter nur einen Teil/)
  })
})
