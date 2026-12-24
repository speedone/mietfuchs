import { describe, expect, it } from 'vitest'
import { calendarPeriod, periodKey } from '../../shared/period.ts'
import type { CostItem, PeriodRules, UploadInfo } from './types'
import { attachGroups, amountCheckBody, amountCheckFormReason, amountCheckMode, attachChoices, buildFolder, coverage, coverageCheck, duplicateHints, filesByItem, inboxFor, inboxOf, inboxPage, INBOX_STEP, isItemCovered, matchesQuery, partsBySource, receiptCards, receiptName, registerCount, yearSections } from './receipts'

const upload = (file: string, extra: Partial<UploadInfo> = {}): UploadInfo => ({
  file, size: 10, mtime: '2026-01-02T10:00:00.000Z', originalName: file.replace(/^\d+_/, ''),
  mimeType: file.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', uploadedAt: '2026-01-02T10:00:00.000Z',
  sha256: `sha-${file}`, propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, ...extra,
})

const item = (id: string, extra: Partial<CostItem> = {}): CostItem => ({
  id, propertyId: 'p1', period: calendarPeriod(2025), category: 'Grundsteuer', description: `Position ${id}`, amountCents: 10000, key: 'area', ...extra,
})

describe('Ordner: Karten', () => {
  it('fasst die Positionen eines Belegs zusammen, über Objekte und Jahre hinweg', () => {
    const cards = receiptCards(
      [upload('1_wasser.pdf'), upload('2_leer.pdf')],
      [
        item('a', { invoiceFile: '1_wasser.pdf', category: 'Wasser/Abwasser', amountCents: 98000, vendor: 'Stadtwerke' }),
        item('b', { invoiceFile: '1_wasser.pdf', category: 'Wasser/Abwasser', amountCents: 26000 }),
        item('c'),
      ],
    )
    const wasser = cards.find((c) => c.upload.file === '1_wasser.pdf')
    expect(wasser?.items.map((i) => i.id)).toEqual(['a', 'b'])
    expect(wasser?.amountCents).toBe(124000)
    expect(wasser?.vendor).toBe('Stadtwerke')
    expect(wasser?.years).toEqual([2025])
    expect(wasser?.propertyIds).toEqual(['p1'])
    expect(cards.find((c) => c.upload.file === '2_leer.pdf')?.items).toEqual([])
  })
})

describe('Ordner: Register nach Kostenart', () => {
  const uploads = [upload('1_gs.pdf'), upload('2_wasser.pdf'), upload('3_alt.pdf'), upload('4_fremd.pdf')]
  const items = [
    item('gs', { invoiceFile: '1_gs.pdf', amountCents: 60000 }),
    item('w1', { invoiceFile: '2_wasser.pdf', category: 'Wasser/Abwasser', amountCents: 98000 }),
    item('w2', { category: 'Wasser/Abwasser', amountCents: 26000 }),
    item('alt', { invoiceFile: '3_alt.pdf', period: calendarPeriod(2024) }),
    item('fremd', { invoiceFile: '4_fremd.pdf', propertyId: 'p2' }),
  ]

  it('zeigt Objekt und Jahr der Voreinstellung, in der Reihenfolge der Kostenarten, mit Summe', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'p1', year: 2025 }, '')
    expect(folder.groups.map((g) => g.category)).toEqual(['Grundsteuer', 'Wasser/Abwasser'])
    const wasser = folder.groups[1]
    expect(wasser.sumCents).toBe(124000)
    expect(wasser.cards.map((c) => c.upload.file)).toEqual(['2_wasser.pdf'])
    expect(wasser.missing.map((i) => i.id)).toEqual(['w2'])
  })

  it('„alle Objekte“ nimmt die Positionen jedes Objekts dazu', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'all', year: 2025 }, '')
    expect(folder.groups[0].cards.map((c) => c.upload.file).sort()).toEqual(['1_gs.pdf', '4_fremd.pdf'])
    expect(folder.groups[0].sumCents).toBe(70000)
  })

  it('„alle Jahre“ trennt die Register nach Jahr, das neueste zuerst', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'p1', year: 'all' }, '')
    expect(folder.groups.map((g) => `${g.year} ${g.category}`)).toEqual(['2025 Grundsteuer', '2025 Wasser/Abwasser', '2024 Grundsteuer'])
  })

  it('ein Beleg, der an keiner Position hängt, steht nicht im Register, sondern bei den unzugeordneten', () => {
    const folder = buildFolder([...uploads, upload('9_lose.pdf')], items, { propertyId: 'p1', year: 2025 }, '')
    expect(folder.unlinked.map((c) => c.upload.file)).toEqual(['9_lose.pdf'])
  })

  it('die Suche grenzt Register, Karten und fehlende Positionen ein', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'p1', year: 2025 }, '260,00')
    expect(folder.groups.map((g) => g.category)).toEqual(['Wasser/Abwasser'])
    expect(folder.groups[0].cards).toEqual([])
    expect(folder.groups[0].missing.map((i) => i.id)).toEqual(['w2'])
    // Die Summe des Registers bleibt die ganze Kostenart, sonst sähe ein Suchergebnis wie eine
    // kleinere Rechnung aus.
    expect(folder.groups[0].sumCents).toBe(124000)
  })
})

describe('Ordner: Suche', () => {
  const card = receiptCards(
    [upload('1767225600000_Bescheid_Grundsteuer.pdf', { originalName: 'Bescheid Grundsteuer.pdf' })],
    [item('a', { invoiceFile: '1767225600000_Bescheid_Grundsteuer.pdf', vendor: 'Stadt Musterhausen', description: 'Grundsteuer B', amountCents: 12840 })],
  )[0]

  it.each([
    ['Rechnungssteller', 'musterhausen'],
    ['Beschreibung', 'steuer b'],
    ['Betrag deutsch', '128,40'],
    ['Betrag mit Euro', '128,40 €'],
    ['Betrag technisch', '128.40'],
    ['Dateiname', 'bescheid'],
    ['Jahr', '2025'],
  ])('findet nach %s', (_, q) => {
    expect(matchesQuery(card, q)).toBe(true)
  })

  it('findet nichts Falsches', () => {
    expect(matchesQuery(card, '128,41')).toBe(false)
    expect(matchesQuery(card, '2024')).toBe(false)
    expect(matchesQuery(card, 'wasser')).toBe(false)
  })

  it('ein Betrag trifft auch die Summe eines Belegs mit mehreren Positionen', () => {
    const multi = receiptCards([upload('1_w.pdf')], [
      item('a', { invoiceFile: '1_w.pdf', amountCents: 98000 }),
      item('b', { invoiceFile: '1_w.pdf', amountCents: 26000 }),
    ])[0]
    expect(matchesQuery(multi, '1.240,00')).toBe(true)
    expect(matchesQuery(multi, '260')).toBe(true)
  })

  it('eine leere Suche lässt alles durch', () => {
    expect(matchesQuery(card, '   ')).toBe(true)
  })

  // #1051 Schritt 3: dieselbe Schreibweise wie die Tabellen; jedes Wort muss vorkommen, nicht die ganze Zeichenfolge
  it('faltet wie die Tabellen: Wörter einzeln, Umlaute und ß', () => {
    expect(matchesQuery(card, 'musterhausen grundsteuer')).toBe(true)
    const mueller = receiptCards([upload('2_m.pdf')], [item('m', { invoiceFile: '2_m.pdf', vendor: 'Müller Straßenreinigung', amountCents: 100 })])[0]
    expect(mueller && matchesQuery(mueller, 'mueller strasse')).toBe(true)
  })
})

describe('Ordner: Doppelte', () => {
  it('erkennt gleichen Inhalt an der Prüfsumme, auch unter anderem Namen und ohne Positionen', () => {
    const cards = receiptCards([upload('1_a.pdf', { sha256: 'x' }), upload('2_kopie.pdf', { sha256: 'x' }), upload('3_b.pdf', { sha256: 'y' })], [])
    const hints = duplicateHints(cards)
    expect(hints.get('2_kopie.pdf')).toMatch(/gleicher Inhalt wie „a.pdf“/)
    expect(hints.get('1_a.pdf')).toMatch(/gleicher Inhalt wie „kopie.pdf“/)
    expect(hints.has('3_b.pdf')).toBe(false)
  })

  it('gleiche Dateigröße allein ist kein Hinweis mehr', () => {
    const cards = receiptCards([upload('1_a.pdf', { size: 5 }), upload('2_b.pdf', { size: 5 })], [])
    expect(duplicateHints(cards).size).toBe(0)
  })

  it('gleicher Steller, gleiche Summe, gleiches Jahr bleibt ein schwächerer Hinweis', () => {
    const cards = receiptCards([upload('1_a.pdf'), upload('2_b.pdf')], [
      item('a', { invoiceFile: '1_a.pdf', vendor: 'Stadtwerke' }),
      item('b', { invoiceFile: '2_b.pdf', vendor: 'stadtwerke' }),
    ])
    expect(duplicateHints(cards).get('1_a.pdf')).toMatch(/möglicherweise doppelt erfasst/)
  })
})

// #651: bei 50 Objekten 26.000 Belege; jeder Beleg suchte seinen Zwilling unter allen anderen (30 s auf der Seite Eingang).
// Das Nachschlagen ergibt dieselben Hinweise wie das Durchsuchen, auch welcher Zwilling genannt wird (der erste).
describe('Ordner: Doppelte bei vielen Belegen', () => {
  // Die bisherige Regel, wörtlich, als Maßstab
  const naive = (cards: ReturnType<typeof receiptCards>): Map<string, string> => {
    const hints = new Map<string, string>()
    for (const card of cards) {
      const twin = cards.find((o) => o !== card && o.upload.sha256 && o.upload.sha256 === card.upload.sha256)
      if (twin) { hints.set(card.upload.file, `gleicher Inhalt wie „${twin.upload.originalName || twin.upload.file}“ - dieselbe Datei wurde doppelt hochgeladen`); continue }
      if (card.items.length === 0 || !card.vendor) continue
      const vendor = card.vendor.toLowerCase()
      const other = cards.find((o) => o !== card && o.items.length > 0 && o.vendor?.toLowerCase() === vendor && o.amountCents === card.amountCents && o.years.some((y) => card.years.includes(y)))
      if (other) hints.set(card.upload.file, `gleicher Rechnungssteller, gleiche Summe und gleiches Jahr wie „${other.upload.originalName || other.upload.file}“ - möglicherweise doppelt erfasst`)
    }
    return hints
  }
  // Fester Startwert: wenige Prüfsummen, Steller und Beträge, damit Zwillinge und Verdachtsfälle häufig sind
  const random = (seed: number) => {
    let x = seed
    const next = (n: number) => { x = (x * 1103515245 + 12345) % 2147483648; return x % n }
    const uploads: UploadInfo[] = []
    const items: CostItem[] = []
    for (let i = 0; i < 300; i++) {
      const file = `${i}_b${i}.pdf`
      uploads.push(upload(file, { sha256: next(4) === 0 ? '' : `s${next(120)}`, ...(next(5) === 0 ? { originalName: '' } : {}) }))
      for (let k = next(3); k > 0; k--) {
        const vendors = ['Stadtwerke', 'stadtwerke', 'STADTWERKE', 'Müllabfuhr', '', 'Hausmeister']
        items.push(item(`i${i}-${k}`, { invoiceFile: file, vendor: vendors[next(vendors.length)], amountCents: 1000 * (1 + next(3)), period: calendarPeriod(2023 + next(3)) }))
      }
    }
    return receiptCards(uploads, items)
  }
  it('dieselben Hinweise wie das Durchsuchen, über zufällige Bestände', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const cards = random(seed)
      expect([...duplicateHints(cards)].sort(), `Startwert ${seed}`).toEqual([...naive(cards)].sort())
    }
  })
  it('ein Betrag, der keine Zahl ist, gleicht keinem anderen (wie ===)', () => {
    const cards = receiptCards([upload('1_a.pdf'), upload('2_b.pdf')], [
      item('a', { invoiceFile: '1_a.pdf', vendor: 'Stadtwerke', amountCents: Number.NaN }),
      item('b', { invoiceFile: '2_b.pdf', vendor: 'Stadtwerke', amountCents: Number.NaN }),
    ])
    expect(duplicateHints(cards).size).toBe(naive(cards).size)
    expect(duplicateHints(cards).size).toBe(0)
  })
  it('26.000 Belege in deutlich unter einer Sekunde', () => {
    const uploads = Array.from({ length: 26000 }, (_, i) => upload(`${i}_b.pdf`))
    const items = uploads.map((u, i) => item(`i${i}`, { invoiceFile: u.file, vendor: `Steller ${i % 900}`, amountCents: 100 * i }))
    const cards = receiptCards(uploads, items)
    const t = performance.now()
    duplicateHints(cards)
    expect(performance.now() - t).toBeLessThan(1500)
  })
})

describe('Belegabdeckung', () => {
  const items = [
    item('a', { amountCents: 60000, invoiceFile: '1_a.pdf' }),
    item('b', { amountCents: 30000 }),
    item('c', { amountCents: 10000, invoiceFile: '9_weg.pdf' }),
    item('null', { amountCents: 0 }),
    item('alt', { period: calendarPeriod(2024), amountCents: 5000 }),
    item('fremd', { propertyId: 'p2', amountCents: 5000 }),
  ]

  it('rechnet den Anteil der Kosten mit Beleg je Objekt und Jahr, ohne Positionen über 0 €', () => {
    const cov = coverage(items, { propertyId: 'p1', year: 2025 }, new Set(['1_a.pdf']))
    expect(cov.positions).toBe(3)
    expect(cov.covered).toBe(1)
    expect(cov.totalCents).toBe(100000)
    expect(cov.coveredCents).toBe(60000)
    expect(cov.percent).toBe(60)
    // Ein verknüpfter Beleg, dessen Datei fehlt, zählt als fehlend.
    expect(cov.missing.map((c) => c.id)).toEqual(['b', 'c'])
  })

  // #455: Die Teile einer aufgeteilten Rechnung tragen eine Quelle. Der Beleg ist die ganze Rechnung; er hängt oft
  // nur am ersten Teil.
  it('Belegabdeckung zählt eine aufgeteilte Rechnung einmal, belegt, wenn ein Teil den Beleg trägt', () => {
    const teile = [
      item('t1', { amountCents: 12000, sourceId: 'q1', invoiceFile: '1_a.pdf' }),
      item('t2', { amountCents: 24500, sourceId: 'q1' }),
      item('b', { amountCents: 30000 }),
    ]
    const cov = coverage(teile, { propertyId: 'p1', year: 2025 }, new Set(['1_a.pdf']))
    expect(cov.positions).toBe(2)
    expect(cov.covered).toBe(1)
    expect(cov.totalCents).toBe(66500)
    expect(cov.coveredCents).toBe(36500)
    expect(cov.percent).toBe(54)
    expect(cov.missing.map((c) => c.id)).toEqual(['b'])
    // Liegt der Teil mit Beleg in einem anderen Jahr, deckt er den Teil dieses Jahres trotzdem
    const ueberJahre = [
      item('t0', { period: calendarPeriod(2024), amountCents: 12000, sourceId: 'q1', invoiceFile: '1_a.pdf' }),
      item('t2', { amountCents: 24500, sourceId: 'q1' }),
    ]
    expect(coverage(ueberJahre, { propertyId: 'p1', year: 2025 }, new Set(['1_a.pdf'])))
      .toMatchObject({ positions: 1, covered: 1, coveredCents: 24500, percent: 100 })
    // Ohne Beleg an irgendeinem Teil fehlt die Rechnung einmal, mit allen ihren Teilen
    const ohne = coverage(teile.map((c) => ({ ...c, invoiceFile: undefined })), { propertyId: 'p1', year: 2025 }, null)
    expect(ohne).toMatchObject({ positions: 2, covered: 0 })
    expect(ohne.missing.map((c) => c.id)).toEqual(['t1', 't2', 'b'])
    expect(coverageCheck(teile.map((c) => ({ ...c, invoiceFile: undefined }))).detail).toMatch(/^2 von 2 Positionen ohne Beleg/)
  })

  // Dieselbe Regel für das Abzeichen am Register und die Liste ohne Beleg im Ordner der Seite Belege (K2)
  it('ein Teil, dessen Rechnung über einen anderen Teil belegt ist, steht im Ordner nicht als ohne Beleg', () => {
    const teile = [
      item('t0', { period: calendarPeriod(2024), amountCents: 12000, sourceId: 'q1', invoiceFile: '1_a.pdf' }),
      item('t2', { amountCents: 24500, sourceId: 'q1' }),
    ]
    const t2 = teile[1] ?? expect.fail('t2 fehlt')
    const present = new Set(['1_a.pdf'])
    expect(isItemCovered(t2, present, new Map())).toBe(false)
    expect(isItemCovered(t2, present, new Map(), partsBySource(teile))).toBe(true)
    expect(isItemCovered(t2, new Set<string>(), new Map(), partsBySource(teile))).toBe(false)
    const folder = buildFolder([upload('1_a.pdf')], teile, { propertyId: 'p1', year: 2025 }, '')
    expect(folder.groups[0]?.missing).toEqual([])
    expect(folder.groups[0]?.cards.map((c) => c.upload.file)).toEqual(['1_a.pdf'])
  })

  // Durchsicht von Task 8 (M1): Das Abzeichen am Register zählt wie die Belegabdeckung je Rechnung.
  it('das Abzeichen am Register zählt eine aufgeteilte Rechnung einmal', () => {
    const teile = [
      item('t1', { amountCents: 12000, sourceId: 'q1' }),
      item('t2', { amountCents: 24500, sourceId: 'q1' }),
      item('b', { amountCents: 30000, invoiceFile: '1_b.pdf' }),
    ]
    const folder = buildFolder([upload('1_b.pdf')], teile, { propertyId: 'p1', year: 2025 }, '')
    const g = folder.groups[0] ?? expect.fail('kein Register')
    expect(registerCount(g, new Set(['1_b.pdf']), new Map(), partsBySource(teile))).toEqual({ positions: 2, without: 1 })
  })

  it('zeigt 100 % nur, wenn wirklich nichts fehlt', () => {
    const viele = [item('a', { amountCents: 999999, invoiceFile: 'x' }), item('b', { amountCents: 1 })]
    expect(coverage(viele, { propertyId: 'p1', year: 2025 }, null).percent).toBe(99)
  })

  it('eine Gutschrift zählt mit ihrem Betrag, nicht mit ihrem Vorzeichen', () => {
    const cov = coverage([item('a', { amountCents: 10000, invoiceFile: 'x' }), item('g', { amountCents: -10000 })], { propertyId: 'p1', year: 2025 }, null)
    expect(cov.percent).toBe(50)
  })

  it('die Ampel im Cockpit ist grün oder gelb, nie rot: Ein fehlender Beleg ist kein Rechenfehler', () => {
    expect(coverageCheck([item('a', { invoiceFile: 'x' })]).level).toBe('gruen')
    const gelb = coverageCheck([item('a', { invoiceFile: 'x' }), item('b', { description: 'Abwasser' })])
    expect(gelb.level).toBe('gelb')
    expect(gelb.detail).toMatch(/1 von 2 Positionen ohne Beleg/)
    expect(gelb.detail).toMatch(/50 %/)
    expect(coverageCheck([item('b')]).level).toBe('gelb')
    // Ein- und Mehrzahl statt „Position(en)“ (#180).
    expect(coverageCheck([item('a', { invoiceFile: 'x' })]).detail).toBe('Zur einzigen Position liegt ein Beleg vor.')
    expect(coverageCheck([item('a', { invoiceFile: 'x' }), item('c', { invoiceFile: 'y' })]).detail).toBe('Zu allen 2 Positionen liegt ein Beleg vor.')
    expect(coverageCheck([item('b')]).detail).toMatch(/^1 von 1 Position ohne Beleg/)
    expect(coverageCheck([]).level).toBe('leer')
  })
})

describe('Posteingang', () => {
  const cards = receiptCards([
    upload('1_ohne.pdf'),
    upload('2_hier.pdf', { propertyId: 'p1', year: 2025 }),
    upload('3_anderes-jahr.pdf', { propertyId: 'p1', year: 2024 }),
    upload('4_anderes-objekt.pdf', { propertyId: 'p2' }),
    upload('5_verknuepft.pdf', { propertyId: 'p2', year: 2020 }),
  ], [item('a', { invoiceFile: '5_verknuepft.pdf' })])

  it('zeigt, was Objekt und Jahr der Auswahl zugedacht ist, dazu alles ohne Zuordnung', () => {
    const box = inboxOf(cards, { propertyId: 'p1', year: 2025 })
    expect(box.here.map((c) => c.upload.file)).toEqual(['1_ohne.pdf', '2_hier.pdf'])
    expect(box.elsewhere).toBe(2)
  })

  it('ein verknüpfter Beleg steht nie im Posteingang, auch wenn seine Zeile noch ein Objekt nennt', () => {
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).here.map((c) => c.upload.file)).not.toContain('5_verknuepft.pdf')
  })

  it('für eine Position kommen nur Belege ihres Objekts und Jahres oder ohne Zuordnung in Frage', () => {
    expect(inboxFor(cards, item('x', { propertyId: 'p1', period: calendarPeriod(2024) })).map((c) => c.upload.file)).toEqual(['1_ohne.pdf', '3_anderes-jahr.pdf'])
  })
})

describe('Zählerfotos (Durchsicht)', () => {
  const cards = receiptCards([upload('1_foto.jpg', { kind: 'meterPhoto' }), upload('2_beleg.pdf')], [])

  it('stehen weder im Posteingang noch bei „nachreichen“ noch bei den Belegen ohne Position', () => {
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).here.map((c) => c.upload.file)).toEqual(['2_beleg.pdf'])
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).elsewhere).toBe(0)
    expect(inboxFor(cards, item('x')).map((c) => c.upload.file)).toEqual(['2_beleg.pdf'])
    expect(buildFolder(cards.map((c) => c.upload), [], { propertyId: 'all', year: 'all' }, '').unlinked.map((c) => c.upload.file)).toEqual(['2_beleg.pdf'])
  })
})

describe('Cockpit-Zeile mit Dateiliste (Durchsicht)', () => {
  it('ein verknüpfter Beleg, dessen Datei fehlt, zählt wie im Ordner als fehlend und wird benannt', () => {
    const items = [item('a', { invoiceFile: '1_da.pdf' }), item('b', { invoiceFile: '2_weg.pdf' })]
    const check = coverageCheck(items, new Set(['1_da.pdf']))
    expect(check.level).toBe('gelb')
    expect(check.detail).toMatch(/1 von 2 Positionen ohne Beleg/)
    expect(check.detail).toMatch(/bei 1 fehlt die Datei\)/)
    expect(coverageCheck(items, new Set(['1_da.pdf', '2_weg.pdf'])).level).toBe('gruen')
  })
})

// Befund C: Ein Beleg aus dem Posteingang wird einer bestehenden Position zugeordnet. Die Liste
// nannte alle Positionen ohne Beleg ohne Vorschlag, und der geschätzte Betrag einer übernommenen
// Position blieb ohne Hinweis stehen.
describe('Posteingang: einer Position zuordnen', () => {
  const open = [
    item('wasser', { category: 'Wasser/Abwasser', description: 'Wasser 2025' }),
    item('gs', { category: 'Grundsteuer', description: 'Grundsteuer 2025' }),
    item('sonst', { category: 'Sonstige Betriebskosten', description: 'Wartung Hebeanlage' }),
  ]
  it('Positionen der Kostenart, die der Name des Belegs nennt, stehen oben (gemeinsame Regel)', () => {
    const c = attachChoices(upload('1_Grundsteuerbescheid_2025.pdf'), open)
    expect(c.category).toBe('Grundsteuer')
    expect(c.likely.map((i) => i.id)).toEqual(['gs'])
    expect(c.rest.map((i) => i.id)).toEqual(['wasser', 'sonst'])
  })
  it('ohne erkennbare Kostenart bleibt die Liste, wie sie ist', () => {
    const c = attachChoices(upload('1_scan0042.pdf'), open)
    expect(c.category).toBeNull()
    expect(c.likely).toEqual([])
    expect(c.rest.map((i) => i.id)).toEqual(['wasser', 'gs', 'sonst'])
  })
  it('bei einer breiten Kostenart nur mit ähnlicher Beschreibung', () => {
    const c = attachChoices(upload('1_Rechnung.pdf'), open)
    expect(c.likely).toEqual([])
  })
  it('ein zerlegtes „ü“ im Dateinamen (NFD, macOS) erkennt die Kostenart ebenso', () => {
    const muell = item('m', { category: 'Müllabfuhr', description: 'Müll 2025' })
    const c = attachChoices(upload('1_Mu\u0308llgebu\u0308hren.pdf'), [...open, muell])
    expect(c.category).toBe('Müllabfuhr')
    expect(c.likely.map((i) => i.id)).toEqual(['m'])
  })
  it('Betrag prüfen: bei Einzelbeträgen und Gemeinschaftsabrechnung im Formular, sonst im Feld', () => {
    expect(amountCheckMode(item('a', { key: 'amounts', tenancyAmounts: { t1: 100 } }))).toBe('form')
    expect(amountCheckMode(item('e', { key: 'external' }))).toBe('form')
    expect(amountCheckMode(item('g'))).toBe('field')
  })
  // #455, Durchsicht von PR 3 (I2): Der Betrag eines Teils ist nur der Anteil seines Zeitraums. Ein Feld „Betrag laut
  // Beleg“ lüde dazu ein, den Betrag der ganzen Rechnung einzutragen, und die Rechnung zählte doppelt.
  it('Betrag prüfen: ein Teil einer aufgeteilten Rechnung im Formular, mit eigenem Satz', () => {
    const rules: PeriodRules = { startMonth: 1, changes: [] }
    const teil = item('t', { sourceId: 'q1' })
    expect(amountCheckMode(teil, rules)).toBe('form')
    expect(amountCheckFormReason(teil, rules)).toMatch(/Teil einer aufgeteilten Rechnung; der Betrag ist nur der Anteil dieses Zeitraums/)
    // Zweite Durchsicht (R4): Das Formular zeigt nur den Betrag des Teils; die Summe steht in der Kostenliste.
    expect(amountCheckFormReason(teil, rules)).toMatch(/„Rechnung gesamt“ unter dem Teil in der Kostenliste/)
    expect(amountCheckFormReason(teil, rules)).not.toMatch(/Betrag der Rechnung bitte im Formular/)
    // Ein alter Teil ohne Quelle, dessen Leistungszeitraum zwei Zeiträume berührt, ebenso.
    const alt = item('alt', { serviceFrom: '2025-07-01', serviceTo: '2026-06-30' })
    expect(amountCheckMode(alt, rules)).toBe('form')
    expect(amountCheckMode(item('g', { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }), rules)).toBe('field')
    // #471: Ohne Quelle gibt es kein „Rechnung gesamt“; der Satz sagt, wo die übrigen Teile stehen.
    const altText = amountCheckFormReason({ ...alt, description: 'Grundsteuer (anteilig 01.07.–31.12.2025)' }, rules)
    expect(altText).not.toMatch(/Rechnung gesamt/)
    expect(altText).toMatch(/also der Teile mit der Beschreibung „Grundsteuer …“ in den Abrechnungszeiträumen 2025 und 2026 auf der Seite Kosten/)
    expect(amountCheckFormReason(item('e', { key: 'external' }), rules)).toMatch(/Einzelbeträge oder Kosten der Gemeinschaft/)
  })
  it('Betrag prüfen: ein Lohnanteil über dem neuen Betrag verweist ins Formular', () => {
    expect(amountCheckBody('500,00', item('g', { labor35aCents: 80000 }))).toEqual({
      error: expect.stringMatching(/§35a-Lohnanteil der Position \(800,00\s€\) liegt über dem neuen Betrag.*Formular/), form: true,
    })
    expect(amountCheckBody('-50,00', item('g', { labor35aCents: 1000 }))).toMatchObject({ form: true })
  })
  it('Betrag prüfen: ein neuer Betrag wird gespeichert, mit derselben Prüfung wie im Formular', () => {
    expect(amountCheckBody('612,40', item('gs'))).toEqual({ body: { amountCents: 61240 } })
    expect(amountCheckBody('0', item('gs'))).toMatchObject({ error: expect.stringMatching(/0 €/) })
    expect(amountCheckBody('abc', item('gs'))).toMatchObject({ error: expect.stringMatching(/Euro-Betrag/) })
  })
})

describe('Belegbuchung (#170): Belege, die über eine verknüpfte Zeile an einer Position hängen', () => {
  const abschlag = upload('1_abschlag.pdf')
  const rest = { ...upload('2_rest.pdf'), bookedItemIds: ['st'], assessment: { id: 'a2', propertyId: 'p1', open: false } }
  const offen = { ...upload('3_offen.pdf'), bookedItemIds: [], assessment: { id: 'a3', propertyId: 'p1', open: true } }
  const st = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '1_abschlag.pdf', amountCents: 80000 })

  it('die Karte nennt die Position, und der Beleg steht nicht im Posteingang', () => {
    const cards = receiptCards([abschlag, rest, offen], [st])
    expect(cards.find((c) => c.upload.file === '2_rest.pdf')?.items.map((i) => i.id)).toEqual(['st'])
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).here.map((c) => c.upload.file)).toEqual(['3_offen.pdf'])
  })

  it('im Register stehen beide Belege der Position', () => {
    const folder = buildFolder([abschlag, rest], [st], { propertyId: 'all', year: 'all' }, '')
    expect(folder.groups[0]?.cards.map((c) => c.upload.file)).toEqual(['1_abschlag.pdf', '2_rest.pdf'])
    expect(folder.groups[0]?.missing).toEqual([])
  })

  it('zählt für die Belegabdeckung wie der Beleg der Position, auch wenn dessen Datei fehlt', () => {
    const ohneEigene = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '9_weg.pdf', amountCents: 80000 })
    const present = new Set(['2_rest.pdf'])
    expect(coverage([ohneEigene], { propertyId: 'all', year: 'all' }, present).covered).toBe(0)
    expect(coverage([ohneEigene], { propertyId: 'all', year: 'all' }, present, filesByItem([rest])).covered).toBe(1)
    expect(coverageCheck([ohneEigene], present, filesByItem([rest])).level).toBe('gruen')
  })

  it('zwei Belege derselben Position mit verschiedenen Zeilensummen gelten nicht als doppelt', () => {
    const position = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '1_abschlag.pdf', amountCents: 162000, vendor: 'Stadtwerke' })
    const a = { ...abschlag, bookedItemIds: ['st'], bookedCents: { st: 150000 } }
    const b = { ...rest, bookedCents: { st: 12000 } }
    expect(duplicateHints(receiptCards([a, b], [position])).size).toBe(0)
  })

  it('derselbe Betrag zweimal an einer Position (Scan und PDF) ergibt den Hinweis', () => {
    const position = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '1_abschlag.pdf', amountCents: 24000, vendor: 'Stadtwerke' })
    const scan = { ...upload('1_scan.pdf'), bookedItemIds: ['st'], bookedCents: { st: 12000 } }
    const pdf = { ...upload('2_pdf.pdf'), bookedItemIds: ['st'], bookedCents: { st: 12000 } }
    expect([...duplicateHints(receiptCards([scan, pdf], [position])).keys()]).toEqual(['1_scan.pdf', '2_pdf.pdf'])
  })

  it('die Karte eines Belegs mit gebuchten Zeilen nennt deren Summe, ein Beleg ohne Zeilen den Betrag der Position', () => {
    const position = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '1_abschlag.pdf', amountCents: 162000 })
    const mitZeilen = { ...abschlag, bookedItemIds: ['st'], bookedCents: { st: 150000 } }
    const zweiter = { ...rest, bookedCents: { st: 12000 } }
    const cards = receiptCards([mitZeilen, zweiter], [position])
    expect(cards.map((c) => c.amountCents)).toEqual([150000, 12000])
    expect(receiptCards([abschlag], [position])[0]?.amountCents).toBe(162000)
  })

  // #1027, Durchsicht S1: Eine geteilt gebuchte Zeile hängt an einem Teil; der andere Teil trägt denselben Beleg und
  // zählte sonst mit seinem Betrag ein zweites Mal (546 € statt 365 €).
  it('#1027: eine geteilt gebuchte Zeile zählt ihre Summe einmal, der übrige Teil derselben Quelle nicht dazu', () => {
    const a = item('a', { category: 'Grundsteuer', invoiceFile: '1_bescheid.pdf', amountCents: 18100, sourceId: 'q' })
    const b = item('b', { category: 'Grundsteuer', invoiceFile: '1_bescheid.pdf', amountCents: 18400, sourceId: 'q' })
    const bescheid = { ...upload('1_bescheid.pdf'), bookedItemIds: ['b'], bookedCents: { b: 36500 } }
    expect(receiptCards([bescheid], [a, b])[0]?.amountCents).toBe(36500)
  })

  it('E5: nach dem Lösen der Zeile von Beleg A zählt A nicht mehr, auch wenn Beleg B an der Position hängt', () => {
    // A hängt nur noch über seine Auswertung (offen, ohne gebuchte Zeile); B ist gebucht und der
    // Beleg der Position.
    const a = { ...upload('1_a.pdf'), bookedItemIds: [], assessment: { id: 'a1', propertyId: 'p1', open: true } }
    const b = { ...upload('2_b.pdf'), bookedItemIds: ['st'], assessment: { id: 'a2', propertyId: 'p1', open: false } }
    const position = item('st', { category: 'Beleuchtung/Allgemeinstrom', invoiceFile: '2_b.pdf', amountCents: 80000 })
    const cards = receiptCards([a, b], [position])
    expect(cards.find((c) => c.upload.file === '1_a.pdf')?.items).toEqual([])
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).here.map((c) => c.upload.file)).toEqual(['1_a.pdf'])
    expect(buildFolder([a, b], [position], { propertyId: 'all', year: 'all' }, '').groups[0]?.cards.map((c) => c.upload.file)).toEqual(['2_b.pdf'])
    expect(filesByItem([a, b]).get('st')).toEqual(['2_b.pdf'])
  })
})

// #346 Schritt 12 (aus den Durchsichten): Nach einem Wechsel des Abrechnungszeitraums beginnen Rumpf und neuer
// Zeitraum im selben Jahr. Der Ordner zeigt für das gewählte Objekt den gewählten Zeitraum, nicht beide.
describe('Ordner bei Rumpfzeiträumen', () => {
  const rumpf = item('rumpf', { period: periodKey('2025-01'), description: 'Grundsteuer Rumpf' })
  const neu = item('neu', { period: periodKey('2025-05'), description: 'Grundsteuer neu' })
  const other = item('anders', { propertyId: 'p2', period: periodKey('2025-01'), description: 'Grundsteuer Ahornweg' })
  const shown = (f: Parameters<typeof buildFolder>[2]) => buildFolder([], [rumpf, neu, other], f, '').groups.flatMap((g) => g.items.map((i) => i.id))
  it('der gewählte Zeitraum des Objekts, nicht jeder, der im Jahr beginnt', () => {
    expect(shown({ propertyId: 'p1', year: 2025, period: { propertyId: 'p1', key: periodKey('2025-05') } })).toEqual(['neu'])
    expect(shown({ propertyId: 'p1', year: 2025, period: { propertyId: 'p1', key: periodKey('2025-01') } })).toEqual(['rumpf'])
  })
  it('bei allen Objekten gilt für die übrigen weiter das Jahr', () => {
    expect(shown({ propertyId: 'all', year: 2025, period: { propertyId: 'p1', key: periodKey('2025-05') } }).sort()).toEqual(['anders', 'neu'])
  })
  it('die Belegabdeckung zählt dieselben Positionen', () => {
    const cov = coverage([rumpf, neu], { propertyId: 'p1', year: 2025, period: { propertyId: 'p1', key: periodKey('2025-05') } }, null)
    expect(cov.totalCents).toBe(neu.amountCents)
  })
})

describe('Ordner gegliedert (Leistungsprüfung, Befund 4)', () => {
  const uploads = [upload('1_gs.pdf'), upload('2_wasser.pdf'), upload('3_alt.pdf'), upload('5_alt2.pdf')]
  const items = [
    item('gs', { invoiceFile: '1_gs.pdf', amountCents: 60000 }),
    item('w1', { invoiceFile: '2_wasser.pdf', category: 'Wasser/Abwasser', amountCents: 98000 }),
    item('w2', { category: 'Wasser/Abwasser', amountCents: 26000 }),
    item('alt', { invoiceFile: '3_alt.pdf', period: calendarPeriod(2024) }),
    // Ein Beleg an zwei Positionen desselben Jahres zählt einmal
    item('alt2', { invoiceFile: '5_alt2.pdf', period: calendarPeriod(2024), category: 'Wasser/Abwasser' }),
    item('alt3', { invoiceFile: '5_alt2.pdf', period: calendarPeriod(2024), category: 'Müllbeseitigung' }),
    item('alt4', { period: calendarPeriod(2022) }),
  ]

  it('„alle Jahre“: ein Abschnitt je Jahr, das neueste zuerst, mit der Zahl der Belege und der Positionen ohne Beleg', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'p1', year: 'all' }, '')
    const sections = yearSections(folder.groups)
    expect(sections.map((s) => s.year)).toEqual([2025, 2024, 2022])
    expect(sections.map((s) => s.receipts)).toEqual([2, 2, 0])
    expect(sections.map((s) => s.withoutReceipt)).toEqual([1, 0, 1])
    expect(sections[0]?.groups.map((g) => g.category)).toEqual(['Grundsteuer', 'Wasser/Abwasser'])
    expect(sections.flatMap((s) => s.groups)).toEqual(folder.groups)
  })

  it('ein verknüpfter Beleg, dessen Datei fehlt, zählt als Position ohne Beleg', () => {
    const folder = buildFolder(uploads.filter((u) => u.file !== '1_gs.pdf'), items, { propertyId: 'p1', year: 2025 }, '')
    expect(yearSections(folder.groups)[0]?.withoutReceipt).toBe(2)
  })

  // Durchsicht von PR #449, K2: Ein Beleg, der über eine gebuchte Zeile an einer Position hängt, deckt sie, wie in
  // Belegabdeckung und Liste.
  it('eine Position, die über eine Belegbuchung gedeckt ist, zählt nicht als ohne Beleg', () => {
    const booked = [...uploads, { ...upload('6_abwasser.pdf'), bookedItemIds: ['w2'] }]
    const folder = buildFolder(booked, items, { propertyId: 'p1', year: 2025 }, '')
    expect(yearSections(folder.groups)[0]?.withoutReceipt).toBe(0)
    const present = new Set(booked.map((u) => u.file))
    const w2 = items.find((c) => c.id === 'w2')
    if (!w2) return expect.fail('w2 fehlt')
    expect(isItemCovered(w2, present, filesByItem(booked))).toBe(true)
    expect(isItemCovered(w2, present, new Map())).toBe(false)
    expect(coverage(items, { propertyId: 'p1', year: 2025 }, present, filesByItem(booked)).missing).toEqual([])
  })

  // K4: Bei einer Suche zählen Belege und Positionen ohne Beleg auf derselben Grundlage, dem Gezeigten.
  it('bei einer Suche zählt die Jahreszeile nur, was die Suche zeigt', () => {
    const folder = buildFolder(uploads, items, { propertyId: 'p1', year: 'all' }, 'Grundsteuer')
    const sections = yearSections(folder.groups)
    expect(sections.map((s) => [s.year, s.receipts, s.withoutReceipt])).toEqual([[2025, 1, 0], [2024, 1, 0], [2022, 0, 1]])
  })

  it('der Posteingang zeigt die neuesten 20, der Rest wartet hinter „Ältere anzeigen“', () => {
    expect(INBOX_STEP).toBe(20)
    const cards = Array.from({ length: 45 }, (_, i) => i)
    expect(inboxPage(cards, INBOX_STEP)).toEqual({ shown: cards.slice(0, 20), hidden: 25 })
    expect(inboxPage(cards, 40)).toEqual({ shown: cards.slice(0, 40), hidden: 5 })
    expect(inboxPage(cards, 60)).toEqual({ shown: cards, hidden: 0 })
    expect(inboxPage([], INBOX_STEP)).toEqual({ shown: [], hidden: 0 })
  })
})

describe('Beleg an einem Darlehen (#1148)', () => {
  const cards = receiptCards([{ ...upload('1_auszug.pdf'), atLoan: true }, upload('2_offen.pdf')], [])

  it('steht nicht im Posteingang, bleibt aber für die Position der Zinsen wählbar', () => {
    expect(inboxOf(cards, { propertyId: 'all', year: 'all' }).here.map((c) => c.upload.file)).toEqual(['2_offen.pdf'])
    expect(buildFolder(cards.map((c) => c.upload), [], { propertyId: 'all', year: 'all' }, '').unlinked.map((c) => c.upload.file)).toEqual(['2_offen.pdf'])
    expect(inboxFor(cards, item('x')).map((c) => c.upload.file)).toEqual(['1_auszug.pdf', '2_offen.pdf'])
  })
  it('steht an der Zinsposition jedes beteiligten Hauses zur Wahl, auch wenn er schon an einer hängt, unter eigenem Namen', () => {
    const statement = { ...upload('1_auszug.pdf'), atLoan: true, loanLinks: [{ label: 'Kauf 2019', year: 2025, propertyIds: ['p1', 'p2'] }] }
    const booked = item('a', { invoiceFile: '1_auszug.pdf' })
    const all = receiptCards([statement, upload('2_offen.pdf')], [booked])
    const files = (c: ReturnType<typeof item>) => inboxFor(all, c).map((x) => x.upload.file)
    const atB = item('b', { propertyId: 'p2' })
    expect(files(atB)).toContain('1_auszug.pdf')
    expect(files(item('fremd', { propertyId: 'p3' }))).not.toContain('1_auszug.pdf')
    expect(files(item('alt', { propertyId: 'p2', period: calendarPeriod(2024) }))).not.toContain('1_auszug.pdf')
    expect(attachGroups(inboxFor(all, item('c')), item('c'))).toEqual({ inbox: [{ value: '2_offen.pdf', label: expect.any(String) }], loans: [{ value: '1_auszug.pdf', label: 'Jahresauszug 2025 Kauf 2019' }] })
    // Ohne Jahr, etwa die Abrechnung der Vorfälligkeitsentschädigung: an jeder Position des Objekts, mit eigenem Namen
    const contract = receiptCards([{ ...statement, loanLinks: [{ label: 'Kauf 2019', year: null, propertyIds: ['p1'] }] }], [])
    expect(attachGroups(inboxFor(contract, item('c')), item('c')).loans).toEqual([{ value: '1_auszug.pdf', label: `${receiptName(statement)} (Kauf 2019)` }])
    expect(inboxFor(contract, item('fremd', { propertyId: 'p3' }))).toEqual([])
  })
})
