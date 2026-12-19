// Durchsicht 5 zu #1041: Die Aufschlüsselung im Schreiben zur Mieterhöhung nennt „mit Erhöhung“ die Vorauszahlungen, die
// das Mietkonto im Monat des Wirksamwerdens als Soll führt, wenn alle versandten Ankündigungen (Betriebs- und
// Heizkostenabrechnungen) in die Staffeln übernommen sind. Geprüft vom Bestand bis zur gedruckten Zeile: die Ankündigungen
// und die Übernahme rechnet der Server (`prepaymentAnnouncements`), die Zeilen der Client.
//
// Server wie in heatingTodo.berechnung.test.ts über einen Pfad in einer Variablen geladen: vitest lädt das Modul, die
// Typprüfung des Clients folgt ihm nicht; die Typen stehen deshalb hier.
import { expect, test } from 'vitest'
import type { AnnouncedPrepayment, PrepaymentEntry, PrepaymentStepPlan, PrepaymentTakeover, RentIncreaseBasis } from './types'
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
    { announced: AnnouncedPrepayment | null; announcedHeating: AnnouncedPrepayment | null; takeover: PrepaymentTakeover | null }
  planPrepaymentSteps: (i: unknown) => Omit<PrepaymentStepPlan, 'token'>
  stepWrites: (plan: Omit<PrepaymentStepPlan, 'token'>, tenancies: Tn[], chosen: string[]) => { schedule: 'prepayments' | 'heatingPrepayments'; entries: PrepaymentEntry[] }[]
}
const SAVE = new URL('../../server/src/rentIncreaseSave.ts', import.meta.url).href
const STEPS = new URL('../../server/src/prepaymentSteps.ts', import.meta.url).href
const server: Server = { ...(await import(/* @vite-ignore */ SAVE)), ...(await import(/* @vite-ignore */ STEPS)) }

const TODAY = '2026-12-19'
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/\u00a0/g, ' '))
const letterOf = (cents: number, from: string | null, extra: Partial<Letter> = {}): Letter => ({ tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', cents, from, ...extra })

// Die Grundlage, wie `buildBasis` sie für den Monat des Wirksamwerdens einfriert.
function basisOf(t: Tn, month: string, operating: Source[], heating: Source[], separateAt?: SeparateAt): RentIncreaseBasis {
  const { announced, announcedHeating, takeover } = server.prepaymentAnnouncements({ operating, heating, tenancy: t, month, today: TODAY, ...(separateAt ? { separateAt } : {}) })
  return {
    ...BASIS, plan: { ...BASIS.plan, effectiveFrom: month }, letter: { ...BASIS.letter, breakdown: true },
    prepayments: {
      operatingCents: rateAtMonth(t.prepayments, month), heatingCents: rateAtMonth(t.heatingPrepayments ?? [], month), flatRateCents: rateAtMonth(t.flatRates ?? [], month),
      ...(announced ? { announced } : {}), ...(announcedHeating ? { announcedHeating } : {}), ...(takeover ? { takeover } : {}),
    },
  }
}
const afterTotal = (b: RentIncreaseBasis): string | undefined => plain(rentIncreaseLetterView(b)).breakdown?.rows.find((r) => r.label === 'Summe im Monat')?.after

// M1: Eine ältere Ankündigung der Betriebskostenabrechnung samt Heizteil darf eine neuere der Heizkostenabrechnung (Weg d)
// nicht verdrängen. BK 2026 ohne Weg d, versandt 01.03.2027: 230 € ab 05/2027, davon 60 € Heizung, nicht übernommen. HK
// 2027 unter Weg d, versandt 01.03.2028: 80 € ab 05/2028. Wirksam ab 08/2028: 170 + 80 = 250 € neben 580 € Miete.
test('#1041 M1: neuere Heizkostenabrechnung schlägt ältere Ankündigung samt Heizteil', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }
  const separateAt: SeparateAt = (m) => m >= '2027-01'
  const bk: Source = { scope: 'all', sentAt: '2027-03-01', closedAt: '2027-02-15', periodTo: '2026-12-31', withoutHeating: false, letters: [letterOf(23000, '2027-05', { heatingCents: 6000 })] }
  const hk: Source = { scope: 'heating', sentAt: '2028-03-01', closedAt: '2028-02-15', periodTo: '2027-12-31', letters: [letterOf(8000, '2028-05')] }
  const b = basisOf(t, '2028-08', [bk], [hk], separateAt)
  expect(afterTotal(b)).toBe('830,00 €')
})

// M2: Eine alte Heizankündigung aus der Zeit von Weg d kommt nicht zurück, wenn danach eine Betriebskostenabrechnung die
// Heizung eingeschlossen hat. Weg d bis 12/2025, HK versandt 06/2025 mit 90 € ab 09/2025, nie übernommen; ab 01/2026 keine
// Heizvorauszahlung mehr. BK 2026 (ohne Weg d), versandt 03/2027, 230 € für alle Vorauszahlungen ab 05/2027, übernommen.
// Wirksam ab 08/2027: 580 + 230 = 810 €, nicht 900 €.
test('#1041 M2: keine alte Heizankündigung nach einer Ankündigung samt Heizung', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }, { from: '2027-05', monthlyCents: 23000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2026-01', monthlyCents: 0 }] }
  const separateAt: SeparateAt = (m) => m <= '2025-12'
  const hk: Source = { scope: 'heating', sentAt: '2025-06-15', closedAt: '2025-06-01', periodTo: '2024-12-31', letters: [letterOf(9000, '2025-09')] }
  const bk: Source = { scope: 'all', sentAt: '2027-03-01', closedAt: '2027-02-15', periodTo: '2026-12-31', withoutHeating: false, letters: [letterOf(23000, '2027-05')] }
  const b = basisOf(t, '2027-08', [bk], [hk], separateAt)
  const soll = monthSoll({ ...t, start: '2020-01-01', baseRents: [] }, '2027-08')
  expect(afterTotal(b)).toBe(fmtEuro(58000 + soll.prepayment + soll.heatingPrepayment).replace(/\u00a0/g, ' '))
  expect(afterTotal(b)).toBe('810,00 €')
  expect(b.prepayments.announcedHeating).toBeUndefined()
})

// Offener Punkt der fünften Durchsicht: Die Übernahme sperrt, weil Weg d vor dem Monat endet und keine Heizstaffel steht. Der
// angekündigte Betrag gilt nur den übrigen Betriebskosten, die Vorauszahlung für die Heizung steht nicht fest. Die Übersicht
// nennt dann den bekannten Teil und keine Summe (eine zu niedrige Summe wäre falsch).
test('#1041 gesperrt, Heizung offen: bekannter Teil, keine Summe', () => {
  const t: Tn = { id: 't1', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }, { from: '2027-01', monthlyCents: 0 }] }
  const separateAt: SeparateAt = (m) => m <= '2026-12'
  const bk: Source = { scope: 'all', sentAt: '2026-11-15', closedAt: '2026-11-01', periodTo: '2025-12-31', withoutHeating: true, letters: [letterOf(17000, '2027-02')] }
  const v = plain(rentIncreaseLetterView(basisOf(t, '2027-08', [bk], [], separateAt)))
  const labels = v.breakdown?.rows.map((r) => r.label) ?? []
  expect(labels).not.toContain('Vorauszahlungen insgesamt')
  expect(labels).not.toContain('Summe im Monat')
  expect(v.breakdown?.rows).toContainEqual({ label: 'Vorauszahlung auf die übrigen Betriebskosten (ohne Heizung)', before: '170,00 €', after: '170,00 €' })
  expect(v.breakdown?.note).toBe('Ihre Vorauszahlung für Heizung und Warmwasser ab August 2027 steht noch nicht fest; deshalb nennt die Übersicht keine Summe.')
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

test(`#1041 Invariante: Aufschlüsselung „mit Erhöhung“ = Soll nach Übernahme aller Ankündigungen (${STOCKS} Bestände)`, () => {
  let blockedSeen = 0
  let summedSeen = 0
  let openSeen = 0
  for (let seed = 1; seed <= STOCKS; seed++) {
    const r = rng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
    const cents = (): number => 100 * (50 + Math.floor(r() * 250))
    // Weg d je Anlage: Monate, in denen sie getrennt abrechnet (ein Abschnitt mit Beginn und Ende oder keiner).
    const years = ['2023', '2024', '2025', '2026', '2027']
    const span = (): [string, string] | null => {
      if (r() < 0.3) return null
      const a = `${pick(years)}-${pick(['01', '07'])}`
      const b = r() < 0.4 ? '9999-12' : `${pick(['2025', '2026', '2027', '2028'])}-${pick(['06', '12'])}`
      return a <= b ? [a, b] : [b, a]
    }
    const own = span()
    const other = r() < 0.4 ? span() : null
    const inSpan = (s: [string, string] | null, m: string): boolean => s !== null && m >= s[0] && m <= s[1]
    const separateAt: SeparateAt = (m, tenancyId) => tenancyId !== undefined ? inSpan(own, m) : inSpan(own, m) || inSpan(other, m)
    const withHeating = own !== null || r() < 0.4
    const t: Tn = {
      id: 't1', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: cents() }],
      heatingPrepayments: withHeating ? [{ from: '2020-01', monthlyCents: cents() }] : [],
      flatRates: r() < 0.3 ? [{ from: '2020-01', monthlyCents: 3000 }] : [],
    }
    // Abrechnungen in zufälliger Reihenfolge des Versands, je Jahr eine BK und, unter Weg d, eine HK.
    const operating: Source[] = []
    const heating: Source[] = []
    for (const y of ['2023', '2024', '2025', '2026', '2027']) {
      const periodTo = `${y}-12-31`
      const next = String(Number(y) + 1)
      const sentMonth = `${next}-${pick(['02', '03', '05', '08'])}`
      const from = r() < 0.08 ? null : addMonths(sentMonth, 2)
      if (r() < 0.75) {
        const withoutHeating = separateAt(`${y}-12`) || separateAt(`${next}-01`)
        const part = !withoutHeating && withHeating && r() < 0.6
        const total = cents() + (part ? 6000 : 0)
        const water = part && r() < 0.3 ? { coversWater: true } : {}
        operating.push({ scope: 'all', sentAt: `${sentMonth}-${pick(['01', '15'])}`, closedAt: `${next}-01-20`, periodTo, withoutHeating, letters: [letterOf(total, from, part ? { heatingCents: pick([4000, 6000, 8000]), ...water } : {})] })
      }
      if (inSpan(own, `${y}-12`) && r() < 0.8) {
        heating.push({ scope: 'heating', sentAt: `${addMonths(sentMonth, pick([-1, 0, 1]))}-10`, closedAt: `${next}-01-20`, periodTo, letters: [letterOf(cents(), r() < 0.08 ? null : addMonths(sentMonth, 3))] })
      }
    }
    // Übernommen: ein Teil der Ankündigungen steht schon in der Staffel, in der Reihenfolge des Versands.
    const replay = (start: Tn, sources: Source[], take: (s: Source) => boolean): { t: Tn; blocked: { from: string; schedule: string; heatingOpen: boolean }[] } => {
      let cur: Tn = { ...start, prepayments: [...start.prepayments], heatingPrepayments: [...(start.heatingPrepayments ?? [])] }
      const blocked: { from: string; schedule: string; heatingOpen: boolean }[] = []
      for (const s of [...sources].sort((a, b) => (a.sentAt ?? '').localeCompare(b.sentAt ?? ''))) {
        if (!take(s) || s.letters[0]?.from === null) continue
        const plan = server.planPrepaymentSteps({
          scope: s.scope, separate: s.scope === 'all' && s.withoutHeating === true, periodTo: s.periodTo, closedAt: s.closedAt, sentAt: s.sentAt,
          today: TODAY, errors: [], letters: s.letters, tenancies: [cur], months: {}, vatAt: () => null, heatingSeparateAt: separateAt,
        })
        const item = plan.items[0]
        // Eigene Klasse: gesperrt, weil Weg d vor dem Monat endet und keine Heizstaffel steht (Heizung offen).
        if (item?.state === 'blocked') blocked.push({ from: item.from, schedule: item.schedule, heatingOpen: s.scope === 'all' && s.withoutHeating === true && !separateAt(item.from) && rateAtMonth(cur.heatingPrepayments ?? [], item.from) === 0 })
        for (const w of server.stepWrites(plan, [cur], ['t1'])) cur = { ...cur, [w.schedule]: w.entries }
      }
      return { t: cur, blocked }
    }
    const all = [...operating, ...heating]
    const takenBefore = new Set(all.filter(() => r() < 0.4))
    const stock = replay(t, all, (s) => takenBefore.has(s)).t
    const effective = `${pick(['2026', '2027', '2028', '2029'])}-${pick(['01', '04', '08', '11'])}`
    const basis = basisOf(stock, effective, operating, heating, separateAt)
    // Unabhängig nachgerechnet: alle offenen Ankündigungen übernommen.
    const after = replay(stock, all, () => true)
    const sticking = after.blocked.filter((b) => b.from <= effective && !(b.schedule === 'heatingPrepayments' ? after.t.heatingPrepayments ?? [] : after.t.prepayments).some((e) => e.from > b.from && e.from <= effective))
    const rows = plain(rentIncreaseLetterView(basis)).breakdown?.rows ?? []
    const where = `Startwert ${seed}, wirksam ${effective}`
    const last = sticking.at(-1)
    if (last?.heatingOpen) {
      openSeen++
      expect(rows.map((x) => x.label), where).not.toContain('Summe im Monat')
      expect(rows.map((x) => x.label), where).not.toContain('Vorauszahlungen insgesamt')
      expect(rows.map((x) => x.label), where).toContain('Vorauszahlung auf die übrigen Betriebskosten (ohne Heizung)')
      continue
    }
    if (sticking.length > 0) {
      blockedSeen++
      expect(rows.map((x) => x.label), where).toContain('Vorauszahlungen insgesamt')
      continue
    }
    summedSeen++
    const soll = monthSoll({ ...after.t, start: '2020-01-01', baseRents: [] }, effective)
    const expected = fmtEuro(58000 + soll.prepayment + soll.heatingPrepayment + soll.flatRate).replace(/\u00a0/g, ' ')
    expect(rows.find((x) => x.label === 'Summe im Monat')?.after, where).toBe(expected)
  }
  // Beide Wege kommen vor, sonst prüfte der Test nichts.
  expect(blockedSeen).toBeGreaterThan(10)
  expect(summedSeen).toBeGreaterThan(100)
  expect(openSeen).toBeGreaterThan(0)
})
