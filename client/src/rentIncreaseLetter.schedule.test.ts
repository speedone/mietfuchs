// Durchsicht 5 und 6 zu #1041: Die Aufschlüsselung im Schreiben zur Mieterhöhung nennt die Vorauszahlungen, die die
// Staffeln im Monat des Wirksamwerdens tragen (das Soll des Mietkontos), und nichts anderes; eine Ankündigung, die die
// Staffel noch nicht trägt, nennt nur ein Satz. Geprüft vom Bestand bis zur gedruckten Zeile: die Ankündigungen rechnet der
// Server (`prepaymentAnnouncements`), Zeilen und Sätze der Client.
//
// Server wie in heatingTodo.berechnung.test.ts über einen Pfad in einer Variablen geladen: vitest lädt das Modul, die
// Typprüfung des Clients folgt ihm nicht; die Typen stehen deshalb hier.
import { expect, test } from 'vitest'
import type { AnnouncedPrepayment, PrepaymentEntry, RentIncreaseBasis } from './types'
import { rentIncreaseLetterView } from './rentIncreaseLetter'
import { monthSoll, rateAtMonth } from '../../shared/monthRate.ts'
import { addMonths } from '../../shared/monthlyInfo.ts'
import { fmtEuro } from './api'
import { BASIS } from './testing/rentIncreaseBasis'

type Letter = { tenancyId: string; tenantName: string; unitName: string; cents: number; from: string | null; heatingCents?: number; coversWater?: boolean }
type Source = { scope: 'all' | 'heating'; sentAt: string | null; closedAt: string; periodTo: string; letters: Letter[]; withoutHeating?: boolean }
type Tn = { id: string; end: string | null; prepayments: PrepaymentEntry[]; heatingPrepayments?: PrepaymentEntry[]; flatRates?: PrepaymentEntry[] }
type SeparateAt = (month: string, tenancyId?: string) => boolean
type Server = {
  prepaymentAnnouncements: (i: { operating: Source[]; heating: Source[]; tenancy: Tn; month: string; today: string; separateAt?: SeparateAt }) =>
    { announced: AnnouncedPrepayment | null; announcedHeating: AnnouncedPrepayment | null }
}
const SAVE = new URL('../../server/src/rentIncreaseSave.ts', import.meta.url).href
const server: Server = await import(/* @vite-ignore */ SAVE)

const TODAY = '2026-12-19'
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/\u00a0/g, ' '))
const euro = (c: number): string => fmtEuro(c).replace(/\u00a0/g, ' ')
const letterOf = (cents: number, from: string | null, extra: Partial<Letter> = {}): Letter => ({ tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', cents, from, ...extra })

// Die Grundlage, wie `buildBasis` sie für den Monat des Wirksamwerdens einfriert.
function basisOf(t: Tn, month: string, operating: Source[], heating: Source[], separateAt?: SeparateAt): RentIncreaseBasis {
  const { announced, announcedHeating } = server.prepaymentAnnouncements({ operating, heating, tenancy: t, month, today: TODAY, ...(separateAt ? { separateAt } : {}) })
  return {
    ...BASIS, plan: { ...BASIS.plan, effectiveFrom: month }, letter: { ...BASIS.letter, breakdown: true },
    prepayments: {
      operatingCents: rateAtMonth(t.prepayments, month), heatingCents: rateAtMonth(t.heatingPrepayments ?? [], month), flatRateCents: rateAtMonth(t.flatRates ?? [], month),
      ...(announced ? { announced } : {}), ...(announcedHeating ? { announcedHeating } : {}),
    },
  }
}
const afterTotal = (b: RentIncreaseBasis): string | undefined => plain(rentIncreaseLetterView(b)).breakdown?.rows.find((r) => r.label === 'Summe im Monat')?.after
const introOf = (b: RentIncreaseBasis): string => plain(rentIncreaseLetterView(b)).paragraphs.find((x) => x.startsWith('Zur Übersicht')) ?? ''

// M1 (Durchsicht 5): Eine ältere Ankündigung der Betriebskostenabrechnung samt Heizteil verdrängt eine neuere der
// Heizkostenabrechnung (Weg d) nicht. Keine ist in der Staffel; die Übersicht nennt die Staffeln, der Satz beide Ankündigungen.
test('#1041 M1: neuere Heizkostenabrechnung, beide Ankündigungen nicht in der Staffel', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const separateAt: SeparateAt = (m) => m >= '2027-01'
  const bk: Source = { scope: 'all', sentAt: '2027-03-01', closedAt: '2027-02-15', periodTo: '2026-12-31', withoutHeating: false, letters: [letterOf(23000, '2027-05', { heatingCents: 6000 })] }
  const hk: Source = { scope: 'heating', sentAt: '2028-03-01', closedAt: '2028-02-15', periodTo: '2027-12-31', letters: [letterOf(8000, '2028-05')] }
  const b = basisOf(t, '2028-08', [bk], [hk], separateAt)
  expect(afterTotal(b)).toBe('790,00 €')
  expect(introOf(b)).toMatch(/Die mit der Betriebskostenabrechnung mitgeteilte Vorauszahlung von 230,00 € ab Mai 2027 und die mit der Heizkostenabrechnung mitgeteilte Vorauszahlung auf die Heiz- und Warmwasserkosten von 80,00 € ab Mai 2028 sind in dieser Übersicht noch nicht berücksichtigt\.$/)
})

// M2 (Durchsicht 5): Eine alte Heizankündigung aus der Zeit von Weg d kommt nicht zurück, wenn danach eine
// Betriebskostenabrechnung die Heizung eingeschlossen hat. Wirksam ab 08/2027: 580 + 230 = 810 €, nicht 900 €.
test('#1041 M2: keine alte Heizankündigung nach einer Ankündigung samt Heizung', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }, { from: '2027-05', monthlyCents: 23000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2026-01', monthlyCents: 0 }] }
  const separateAt: SeparateAt = (m) => m <= '2025-12'
  const hk: Source = { scope: 'heating', sentAt: '2025-06-15', closedAt: '2025-06-01', periodTo: '2024-12-31', letters: [letterOf(9000, '2025-09')] }
  const bk: Source = { scope: 'all', sentAt: '2027-03-01', closedAt: '2027-02-15', periodTo: '2026-12-31', withoutHeating: false, letters: [letterOf(23000, '2027-05')] }
  const b = basisOf(t, '2027-08', [bk], [hk], separateAt)
  const soll = monthSoll({ ...t, start: '2020-01-01', baseRents: [] }, '2027-08')
  expect(afterTotal(b)).toBe(euro(58000 + soll.prepayment + soll.heatingPrepayment))
  expect(afterTotal(b)).toBe('810,00 €')
  expect(b.prepayments.announcedHeating).toBeUndefined()
})

// Weg d endet vor dem Monat, die Ankündigung der übrigen Betriebskosten steht nicht in der Staffel: Die Übersicht nennt die
// Staffeln mit Summe, der Satz die Ankündigung (vorher: keine Summe, Durchsicht 6 Fall E).
test('#1041 Ankündigung nicht übernommen: Staffeln mit Summe, Satz zur Ankündigung', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2027-01', monthlyCents: 0 }] }
  const separateAt: SeparateAt = (m) => m <= '2026-12'
  const bk: Source = { scope: 'all', sentAt: '2026-11-15', closedAt: '2026-11-01', periodTo: '2025-12-31', withoutHeating: true, letters: [letterOf(17000, '2027-02')] }
  const b = basisOf(t, '2027-08', [bk], [], separateAt)
  const v = plain(rentIncreaseLetterView(b))
  expect(v.breakdown?.rows.slice(1)).toEqual([
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Summe im Monat', before: '650,00 €', after: '730,00 €', total: true },
  ])
  expect(v.breakdown?.note).toBeUndefined()
  expect(introOf(b)).toMatch(/Die mit der Betriebskostenabrechnung mitgeteilte Vorauszahlung von 170,00 € ab Februar 2027 ist in dieser Übersicht noch nicht berücksichtigt\.$/)
  // Gilt die Ankündigung erst nach dem Wirksamwerden, betrifft sie die Übersicht nicht.
  expect(introOf(basisOf(t, '2027-01', [bk], [], separateAt))).not.toMatch(/berücksichtigt/)
})

// Durchsicht 6 zu #1041: Die Beträge der Übersicht kommen nur aus den Staffeln im Monat des Wirksamwerdens. Fälle der
// Geldprüfung, in denen das Nachspielen der Ankündigungen eine von Hand geänderte Staffel überschrieb.
const rowsOf = (b: RentIncreaseBasis) => plain(rentIncreaseLetterView(b)).breakdown?.rows ?? []
test('#1041 Fall A: übernommen mit verschobenem Monat, nicht ein zweites Mal', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 18000 }, { from: '2027-03', monthlyCents: 20000 }] }
  const bk: Source = { scope: 'all', sentAt: '2026-11-15', closedAt: '2026-11-01', periodTo: '2025-12-31', withoutHeating: false, letters: [letterOf(20000, '2027-01')] }
  expect(afterTotal(basisOf(t, '2027-02', [bk], []))).toBe('760,00 €')
})
test('#1041 Fall B: übernommen mit berichtigtem Betrag', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 18000 }, { from: '2027-01', monthlyCents: 19000 }] }
  const bk: Source = { scope: 'all', sentAt: '2026-11-15', closedAt: '2026-11-01', periodTo: '2025-12-31', withoutHeating: false, letters: [letterOf(20000, '2027-01')] }
  expect(afterTotal(basisOf(t, '2027-02', [bk], []))).toBe('770,00 €')
})
test('#1041 Fall D\': gesperrte Ankündigung, von Hand in beide Staffeln eingetragen', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }, { from: '2027-05', monthlyCents: 17000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2027-05', monthlyCents: 8000 }] }
  const bk: Source = { scope: 'all', sentAt: '2027-03-01', closedAt: '2027-02-15', periodTo: '2026-12-31', withoutHeating: false, letters: [letterOf(23000, '2027-05')] }
  const b = basisOf(t, '2027-08', [bk], [])
  expect(rowsOf(b).map((r) => r.label)).not.toContain('Vorauszahlungen insgesamt')
  expect(afterTotal(b)).toBe('830,00 €')
})
test('#1041 Fall E: Weg d endet, Betrag samt Heizung von Hand eingetragen', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }, { from: '2027-02', monthlyCents: 23000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2027-01', monthlyCents: 0 }] }
  const separateAt: SeparateAt = (m) => m <= '2026-12'
  const bk: Source = { scope: 'all', sentAt: '2026-11-15', closedAt: '2026-11-01', periodTo: '2025-12-31', withoutHeating: true, letters: [letterOf(17000, '2027-02')] }
  const b = basisOf(t, '2027-08', [bk], [], separateAt)
  expect(rowsOf(b)).toContainEqual({ label: 'Vorauszahlung auf die Betriebskosten', before: '230,00 €', after: '230,00 €' })
  expect(afterTotal(b)).toBe('810,00 €')
})

// Zufallsbestände mit festem Startwert.
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let x = a
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
const STOCKS = 400

// Durchsicht 6 zu #1041, S1: unabhängiges Orakel. Die Staffeln sind von Hand bearbeitet (Stufen mit beliebigem Monat und
// Betrag, auch 0, neben oder statt einer Übernahme), die Ankündigungen zufällig. Erwartet wird, was die Staffeln im Monat
// tragen (eigene kleinste Funktion, nicht `rateAtMonth`), in jeder Zeile und in der Summe; jeder Betrag eines Satzes, der
// sagt, die Vorauszahlung bleibe oder ändere sich nicht, steht in der Tabelle; eine Ankündigung mit Betrag ab einem Monat
// bis zum Wirksamwerden nennt der Satz „noch nicht berücksichtigt“, und dann trägt die Staffel ab zwei Monaten davor keine Stufe.
const atMonth = (entries: readonly PrepaymentEntry[], month: string): number => {
  let cents = 0
  let since = ''
  for (const e of entries) if (e.from <= month && e.from >= since) { cents = e.monthlyCents; since = e.from }
  return cents
}
const AMOUNT = /\d{1,3}(?:\.\d{3})*,\d{2} €/g

test(`#1041 Invariante: Übersicht und Sätze nach den Staffeln (${STOCKS} von Hand bearbeitete Bestände)`, () => {
  let pendingSeen = 0
  let neutralSeen = 0
  let unchangedSeen = 0
  for (let seed = 1; seed <= STOCKS; seed++) {
    const r = rng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
    const cents = (): number => 100 * (50 + Math.floor(r() * 250))
    const month = (): string => `${pick(['2024', '2025', '2026', '2027', '2028', '2029'])}-${pick(['01', '02', '03', '05', '07', '09', '11'])}`
    const years = ['2023', '2024', '2025', '2026', '2027']
    const span = (): [string, string] | null => {
      if (r() < 0.3) return null
      const a = `${pick(years)}-${pick(['01', '07'])}`
      const b = r() < 0.4 ? '9999-12' : `${pick(['2025', '2026', '2027', '2028'])}-${pick(['06', '12'])}`
      return a <= b ? [a, b] : [b, a]
    }
    const own = span()
    const inSpan = (s: [string, string] | null, m: string): boolean => s !== null && m >= s[0] && m <= s[1]
    const separateAt: SeparateAt = (m) => inSpan(own, m)
    const withHeating = own !== null || r() < 0.4
    // Von Hand bearbeitet: null bis drei Stufen je Staffel, in beliebiger Reihenfolge eingetragen.
    const edited = (base: number): PrepaymentEntry[] => {
      const out = [{ from: '2020-01', monthlyCents: base }]
      const n = Math.floor(r() * 4)
      for (let k = 0; k < n; k++) out.push({ from: month(), monthlyCents: r() < 0.15 ? 0 : cents() })
      return [...new Map(out.map((e) => [e.from, e])).values()].sort(() => r() - 0.5)
    }
    const t: Tn = {
      id: 't1', end: null,
      prepayments: edited(cents()),
      heatingPrepayments: withHeating ? edited(cents()) : [],
      flatRates: r() < 0.3 ? [{ from: '2020-01', monthlyCents: 3000 }] : [],
    }
    const operating: Source[] = []
    const heating: Source[] = []
    for (const y of years) {
      const periodTo = `${y}-12-31`
      const next = String(Number(y) + 1)
      const sentMonth = `${next}-${pick(['02', '03', '05', '08'])}`
      const from = r() < 0.08 ? null : addMonths(sentMonth, 2)
      if (r() < 0.75) {
        const withoutHeating = separateAt(`${y}-12`) || separateAt(`${next}-01`)
        const part = !withoutHeating && withHeating && r() < 0.6
        const water = part && r() < 0.3 ? { coversWater: true } : {}
        operating.push({ scope: 'all', sentAt: `${sentMonth}-${pick(['01', '15'])}`, closedAt: `${next}-01-20`, periodTo, withoutHeating, letters: [letterOf(cents() + (part ? 6000 : 0), from, part ? { heatingCents: pick([4000, 6000, 8000]), ...water } : {})] })
      }
      if (inSpan(own, `${y}-12`) && r() < 0.8) {
        heating.push({ scope: 'heating', sentAt: `${addMonths(sentMonth, pick([-1, 0, 1]))}-10`, closedAt: `${next}-01-20`, periodTo, letters: [letterOf(cents(), r() < 0.08 ? null : addMonths(sentMonth, 3))] })
      }
    }
    const effective = `${pick(['2026', '2027', '2028', '2029'])}-${pick(['01', '04', '08', '11'])}`
    const basis = basisOf(t, effective, operating, heating, separateAt)
    const v = plain(rentIncreaseLetterView(basis))
    const rows = v.breakdown?.rows ?? []
    const where = `Startwert ${seed}, wirksam ${effective}`
    const op = atMonth(t.prepayments, effective)
    const ht = atMonth(t.heatingPrepayments ?? [], effective)
    const flat = atMonth(t.flatRates ?? [], effective)
    const amount = (label: string): string | undefined => rows.find((x) => x.label === label)?.after
    expect(amount('Vorauszahlung auf die Betriebskosten'), where).toBe(op > 0 ? euro(op) : undefined)
    expect(rows.filter((x) => /Heiz|Heizung/.test(x.label) && !x.total).map((x) => x.after), where).toEqual(ht > 0 ? [euro(ht)] : [])
    expect(amount('Summe im Monat'), where).toBe(euro(58000 + op + ht + flat))
    expect(rows.find((x) => x.label === 'Summe im Monat')?.before, where).toBe(euro(50000 + op + ht + flat))
    // Sätze: was „bleibt“ oder „ändert dieses Schreiben nicht“, steht so in der Tabelle.
    const table = new Set(rows.filter((x) => !x.total).map((x) => x.after))
    const text = v.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen') || x.startsWith('Die Betriebskostenpauschale') || x.startsWith('Die Pauschale')) ?? ''
    for (const sentence of text.split(/(?<=\.) /)) {
      if (!/unverändert|ändert dieses Schreiben nicht/.test(sentence)) continue
      for (const a of sentence.match(AMOUNT) ?? []) { unchangedSeen++; expect(table.has(a), `${where}: ${sentence}`).toBe(true) }
    }
    // Ankündigungen mit Betrag bis zum Wirksamwerden: nur, wenn die Staffel keine Stufe ab zwei Monaten davor trägt, und
    // immer mit dem Satz „noch nicht berücksichtigt“.
    const intro = v.paragraphs.find((x) => x.startsWith('Zur Übersicht')) ?? ''
    const a = basis.prepayments.announced
    const h = basis.prepayments.announcedHeating
    for (const [x, schedule] of [[a, t.prepayments], [h, t.heatingPrepayments ?? []]] as const) {
      if (x === undefined) continue
      if ('neutral' in x) { neutralSeen++; continue }
      expect(schedule.some((e) => e.from >= addMonths(x.from, -2)), where).toBe(false)
      if (x.from <= effective) {
        pendingSeen++
        expect(intro, where).toContain(`${euro(x.cents)} ab`)
        expect(intro, where).toMatch(/noch nicht berücksichtigt\.$/)
      }
    }
    const pending = [a, h].some((x) => x !== undefined && !('neutral' in x) && x.from <= effective)
    if (!pending) expect(intro, where).not.toMatch(/berücksichtigt/)
  }
  // Alle Wege kommen vor, sonst prüfte der Test nichts.
  expect(pendingSeen).toBeGreaterThan(20)
  expect(neutralSeen).toBeGreaterThan(20)
  expect(unchangedSeen).toBeGreaterThan(50)
})
