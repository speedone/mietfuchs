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
type Tn = { id: string; end: string | null; start?: string; prepayments: PrepaymentEntry[]; heatingPrepayments?: PrepaymentEntry[]; flatRates?: PrepaymentEntry[] }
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

// Durchsicht 6 und 7 zu #1041: unabhängiges Orakel. Der Generator weiß, ob er eine Ankündigung übernommen hat: Er schreibt
// die Stufe der Übernahme selbst (in die Staffel, in die die Übernahme schreibt, bis zwei Monate verschoben, mit dem
// angekündigten oder einem berichtigten Betrag) und hält es fest. Daneben bearbeitet er die Staffeln von Hand (Stufen mit
// beliebigem Betrag, auch 0, außerhalb des Fensters der Ankündigung) und lässt das Mietverhältnis auch im Fenster beginnen.
// Erwartet wird, was die Staffeln im Monat tragen (eigene kleinste Funktion, nicht `rateAtMonth`), in jeder Zeile und in
// der Summe; jeder Betrag eines Satzes, der sagt, die Vorauszahlung bleibe oder ändere sich nicht, steht in der Tabelle; der
// Satz „noch nicht berücksichtigt“ genau dann, wenn eine Ankündigung nicht übernommen ist und bis zum Wirksamwerden gilt.
// Bekannte Grenze (server/src/CLAUDE.md): Eine Stufe aus anderem Grund im Fenster zählt als Übernahme; solche Bestände
// erzeugt der Generator absichtlich und lässt dort beides gelten.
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
  let takenSeen = 0
  let startInWindowSeen = 0
  let ambiguousSeen = 0
  for (let seed = 1; seed <= STOCKS; seed++) {
    const r = rng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
    const cents = (): number => 100 * (50 + Math.floor(r() * 250))
    const month = (): string => `${pick(['2024', '2025', '2026', '2027', '2028', '2029'])}-${pick(['01', '02', '03', '05', '07', '09', '11'])}`
    // Zwei Arten: Weg d (die eigene Anlage rechnet immer getrennt ab; Betriebskostenabrechnung ohne Heizung, dazu eine
    // Heizkostenabrechnung) oder keine getrennte Abrechnung (Betriebskostenabrechnung samt Heizung, bei Heizstaffel mit Teil).
    const separate = r() < 0.4
    const separateAt: SeparateAt | undefined = separate ? () => true : undefined
    const withHeating = separate || r() < 0.4
    const y = pick(['2024', '2025', '2026', '2027'])
    const next = String(Number(y) + 1)
    const periodTo = `${y}-12-31`
    const sentMonth = `${next}-${pick(['02', '03', '05', '08'])}`
    type Ann = { scope: 'all' | 'heating'; from: string | null; cents: number; heatingCents?: number }
    const anns: Ann[] = []
    const operating: Source[] = []
    const heating: Source[] = []
    if (r() < 0.85) {
      const part = !separate && withHeating && r() < 0.6
      const ann: Ann = { scope: 'all', from: r() < 0.08 ? null : addMonths(sentMonth, 2), cents: cents() + (part ? 6000 : 0), ...(part ? { heatingCents: pick([4000, 6000, 8000]) } : {}) }
      anns.push(ann)
      const water = part && r() < 0.3 ? { coversWater: true } : {}
      operating.push({ scope: 'all', sentAt: `${sentMonth}-${pick(['01', '15'])}`, closedAt: `${next}-01-20`, periodTo, withoutHeating: separate, letters: [letterOf(ann.cents, ann.from, part ? { heatingCents: ann.heatingCents, ...water } : {})] })
    }
    if (separate && r() < 0.8) {
      const hSent = addMonths(sentMonth, pick([-1, 0, 1]))
      const ann: Ann = { scope: 'heating', from: r() < 0.08 ? null : addMonths(hSent, 2 + Math.floor(r() * 2)), cents: cents() }
      anns.push(ann)
      heating.push({ scope: 'heating', sentAt: `${hSent}-10`, closedAt: `${next}-01-20`, periodTo, letters: [letterOf(ann.cents, ann.from)] })
    }
    const windowOf = (a: Ann): [string, string] | null => a.from === null ? null : [addMonths(a.from, -2), addMonths(a.from, 2)]
    const inWindow = (w: [string, string] | null, m: string): boolean => w !== null && m >= w[0] && m <= w[1]
    // Beginn des Mietverhältnisses: lange davor oder im Fenster einer Ankündigung (die erste Stufe ist keine Übernahme).
    const anchor = anns.find((a) => a.from !== null)
    const start = anchor !== undefined && r() < 0.3 ? addMonths(anchor.from as string, pick([-2, -1, 0])) : '2020-01'
    if (start !== '2020-01') startInWindowSeen++
    const scheduleOf = (scope: 'all' | 'heating', s: 'prepayments' | 'heatingPrepayments'): boolean => (scope === 'all') === (s === 'prepayments')
    const steps: Record<'prepayments' | 'heatingPrepayments', PrepaymentEntry[]> = {
      prepayments: [{ from: start, monthlyCents: cents() }],
      heatingPrepayments: withHeating ? [{ from: start, monthlyCents: cents() }] : [],
    }
    // Von Hand: null bis zwei Stufen je Staffel, außerhalb des Fensters der Ankündigung, die diese Staffel übernimmt.
    for (const s of ['prepayments', 'heatingPrepayments'] as const) {
      if (s === 'heatingPrepayments' && !withHeating) continue
      const own = anns.filter((a) => scheduleOf(a.scope, s)).map(windowOf)
      for (let k = Math.floor(r() * 3); k > 0; k--) {
        const m = month()
        if (m <= start || own.some((w) => inWindow(w, m))) continue
        steps[s].push({ from: m, monthlyCents: r() < 0.15 ? 0 : cents() })
      }
    }
    // Übernahmen, die der Generator selbst schreibt, und absichtlich mehrdeutige Stufen aus anderem Grund im Fenster.
    const taken = new Map<Ann, boolean>()
    const ambiguous = new Set<Ann>()
    for (const a of anns) {
      if (a.from === null) continue
      const roll = r()
      const target = a.scope === 'all' ? 'prepayments' : 'heatingPrepayments'
      const m = addMonths(a.from, pick([-2, -1, 0, 1, 2]))
      if (m <= start) { taken.set(a, false); continue }
      if (roll < 0.45) {
        taken.set(a, true)
        const amount = r() < 0.7 ? a.cents - (a.heatingCents ?? 0) : cents()
        steps[target].push({ from: m, monthlyCents: amount })
        if (a.heatingCents !== undefined) steps.heatingPrepayments.push({ from: m, monthlyCents: a.heatingCents })
      } else {
        taken.set(a, false)
        if (roll > 0.9) { ambiguous.add(a); steps[target].push({ from: m, monthlyCents: cents() }) }
      }
    }
    const dedupe = (xs: PrepaymentEntry[]): PrepaymentEntry[] => [...new Map(xs.map((e) => [e.from, e])).values()].sort(() => r() - 0.5)
    const t: Tn = {
      id: 't1', end: null, start: `${start}-01`,
      prepayments: dedupe(steps.prepayments),
      heatingPrepayments: dedupe(steps.heatingPrepayments),
      flatRates: r() < 0.3 ? [{ from: '2020-01', monthlyCents: 3000 }] : [],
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
    // Der Satz „noch nicht berücksichtigt“ genau für jede nicht übernommene Ankündigung bis zum Wirksamwerden.
    const intro = v.paragraphs.find((x) => x.startsWith('Zur Übersicht')) ?? ''
    let pending = false
    let unsure = false
    for (const a of anns) {
      if (a.from === null) continue
      if (taken.get(a) === true) takenSeen++
      if (ambiguous.has(a)) { ambiguousSeen++; unsure = true; continue }
      const frozen = a.scope === 'all' ? basis.prepayments.announced : basis.prepayments.announcedHeating
      if (taken.get(a) === true && a.from > effective) {
        if (frozen !== undefined && 'neutral' in frozen) neutralSeen++
      }
      if (taken.get(a) === true || a.from > effective) continue
      pending = true
      pendingSeen++
      expect(intro, where).toContain(`${euro(a.cents)} ab`)
    }
    if (!unsure) {
      if (pending) expect(intro, where).toMatch(/noch nicht berücksichtigt\.$/)
      else expect(intro, where).not.toMatch(/berücksichtigt/)
    }
  }
  // Alle Wege kommen vor, sonst prüfte der Test nichts.
  expect(pendingSeen).toBeGreaterThan(20)
  expect(neutralSeen).toBeGreaterThan(10)
  expect(takenSeen).toBeGreaterThan(50)
  expect(startInWindowSeen).toBeGreaterThan(20)
  expect(ambiguousSeen).toBeGreaterThan(5)
  expect(unchangedSeen).toBeGreaterThan(50)
})
