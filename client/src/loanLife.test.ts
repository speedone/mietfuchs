// Wie lange ein Darlehen besteht (shared/loanLife.ts, #1148): die Wahrheitstabelle aller Kombinationen aus Ende, Ablösung,
// Restschuld laut Bank und Konditionen. Daneben die Invariante: Bericht, Jahrestabelle, Karte „Jahresauszüge der Bank“ und die
// Erinnerung an das Ende der Zinsbindung sagen je Jahr dasselbe, und kein Jahr mit offener Restschuld zeigt den vollen Geldfluss.
import { expect, test } from 'vitest'
import { loanEstimatesOf, loanFlowsOf, openPayoffsOf } from '../../server/src/loanFlow.ts'
import { cashRows, noLines, type CashRow } from '../../shared/cashFlow.ts'
import { estimateLoanBalance } from '../../shared/loanEstimate.ts'
import { loanEnd, openFixedRateEnd, openPayoff, openPayoffText } from '../../shared/loanLife.ts'
import type { Loan, LoanRepayment, LoanYear } from '../../shared/types.ts'
import { loanTable } from './loanEstimateView'
import { askedAfterEnd, missingYearValues } from './loanStatements'

const TODAY = '2026-12-31'
const YEARS = [2022, 2023, 2024, 2025, 2026]
const FLOW = 2_640_000
const FIXED = '2028-06-30'
// 300.000 €, 3,8 %, Rate 1.450 €: Mitte 2023 sind rund 278.000 € offen
const loanOf = (over: Partial<Loan>): Loan => ({
  id: 'L', label: 'Kauf', lender: null, iban: null, amountCents: 30_000_000, paidOutOn: '2020-01-01', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'p', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...over,
})
const terms = (known: boolean): Loan['terms'] =>
  [{ validFrom: null, rateMilli: known ? 3_800 : null, paymentCents: known ? 145_000 : null, repaymentKind: known ? 'annuity' : null, fixedUntil: FIXED }]
const payoff = (date: string, amountCents: number): LoanRepayment => ({ id: date, kind: 'payoff', date, amountCents, newLoanId: null })
const balance = (year: number, balanceCents: number): LoanYear => ({ year, interestCents: null, principalCents: null, balanceCents })

// Bericht und Schätzung sind reine Funktionen der Angaben, und kein Test ändert ein Darlehen nachträglich. Je Darlehen einmal
// gerechnet statt für jedes Jahr und jede Prüfung neu: Der Zufallstest lief unter Last sonst in die Zeitgrenze (#866).
const once = <T>(cache: WeakMap<Loan, Map<string, T>>, l: Loan, key: string, compute: () => T): T => {
  const known = cache.get(l) ?? new Map<string, T>()
  cache.set(l, known)
  const value = known.get(key) ?? compute()
  known.set(key, value)
  return value
}
const estimatesCache = new WeakMap<Loan, Map<string, ReturnType<typeof loanEstimatesOf>>>()
const reportCache = new WeakMap<Loan, Map<string, CashRow>>()
const report = (l: Loan, year: number, estimates: boolean): CashRow => once(reportCache, l, `${year} ${estimates}`, () => {
  const loans = loanFlowsOf([l], 'p', year, once(estimatesCache, l, 'alle', () => loanEstimatesOf([l], 2020, TODAY)))
  const openPayoffs = openPayoffsOf([l], 'p', year)
  const row = cashRows([{ name: 'Haus', years: [{ year, ok: true, lines: { ...noLines(), rent: FLOW }, financing: [], undated: [], ...(loans.length > 0 ? { loans } : {}), openPayoffs }] }], false, estimates)[0]
  if (!row) throw new Error(`${year} fehlt`)
  return row
})
const CONFLICT = /liegt nach der Ablösung|nach dem „Ende des Darlehens“|deckt nur einen Teil|Laut Bank besteht später/
// - zu Ende, F gilt als zu Ende, und der Bericht fragt nach, s geschätzt, T ebenso, und Bericht und Karte nennen die Teilablösung oder das spätere Ende,
// ? Jahreswerte fehlen, ! sie fehlen, und der Bericht nennt die Ursache
function stateOf(l: Loan, year: number): string {
  const r = report(l, year, true)
  const said = r.notes.join(' ')
  if (missingYearValues(l, year).length === 0) return said.includes('gilt seitdem trotzdem als abgelöst') ? 'F' : '-'
  if (r.after?.origin === 'estimate') return /deckt nur einen Teil|liegt nach der Ablösung/.test(said) ? 'T' : 's'
  return CONFLICT.test(said) ? '!' : '?'
}
// Kein Darlehen kostet etwas; eine Sondertilgung ist eingetragen und zählt in jedem Fall
const full = (r: CashRow): boolean => !r.withLoans || (r.after !== null && r.after.leftCents !== null && r.after.leftCents + r.after.extraCents === FLOW)
const states = (l: Loan): string => YEARS.map((y) => stateOf(l, y)).join('')

function agree(l: Loan, what: string): void {
  const end = loanEnd(l)
  const table = loanTable(l, 'p', TODAY).rows
  for (const year of YEARS) {
    const at = `${what}, ${year}`
    const asked = missingYearValues(l, year).length > 0
    const [plain, guessed] = [report(l, year, false), report(l, year, true)]
    const paid = l.repayments.some((r) => r.date.startsWith(`${year}-`))
    // Karte und Laufzeit
    expect(asked, at).toBe(end === null || end >= `${year}-01-01`)
    // Bericht: Wonach die Karte fragt, das fehlt dort, und umgekehrt
    expect(full(plain), at).toBe(!asked)
    if (!asked) expect(full(guessed), at).toBe(true)
    if (asked) expect(plain.notes.some((n) => n.includes('fehlen')), at).toBe(true)
    if (!asked && !paid) expect(plain.withLoans, at).toBe(false)
    // Mit Schätzung nur dann voller Geldfluss, wenn sie das Darlehen als getilgt sieht, und dann steht dabei, dass es eine ist
    if (asked && full(guessed)) expect(guessed.notes.join(' '), at).toMatch(/Schätzung/)
    // Jahrestabelle: Sie nennt eine Zahl oder einen Grund, nach dem Ende keines von beiden
    const row = table.find((r) => (r.kind === 'none' ? r.from <= year && year <= r.to : r.row.year === year))
    if (l.terms.some((t) => t.rateMilli !== null)) {
      if (guessed.after?.origin === 'estimate' && asked && !full(guessed)) expect(row?.kind, at).toBe('estimate')
      if (!asked && !paid && !l.years.some((y) => y.year === year)) expect(row, at).toBeUndefined()
      if (row?.kind === 'none') expect(asked, at).toBe(true)
    }
    // Nach dem eingetragenen Ende sagt die Karte, warum sie noch fragt
    if (asked && l.endsOn !== null && year > Number(l.endsOn.slice(0, 4))) expect(askedAfterEnd(l, year), at).not.toBeNull()
    // Eine offene Frage zur Ablösung steht in jedem Jahr im Bericht, mit und ohne Schätzung; wonach die Karte fragt, auch dort
    const open = openPayoff(l, year)
    for (const r of [plain, guessed]) expect(r.notes.filter((n) => /ganz abgelöst|liegt nach der Ablösung|noch eine Tilgung/.test(n)), at).toEqual(open === null ? [] : [`„Kauf“: ${openPayoffText(open)}`])
    if (asked && open !== null) expect(askedAfterEnd(l, year), at).toBe(openPayoffText(open))
    // Offene Restschuld laut Bank in diesem Jahr oder danach (über eine Rate hinaus): nie voller Geldfluss
    if (l.years.some((y) => y.year >= year && (y.balanceCents ?? 0) > 1_000_000)) expect([asked, full(guessed)], at).toEqual([true, false])
  }
  // Erinnerung an das Ende der Zinsbindung
  expect(openFixedRateEnd(l), what).toBe(end !== null && end <= FIXED ? null : FIXED)
}

const END = '2023-06-30'
const PAYOFFS: Record<string, LoanRepayment[]> = {
  keine: [], voll: [payoff('2023-07-10', 28_000_000)], teilweise: [payoff('2023-05-15', 10_000_000)],
  spät: [payoff('2025-02-15', 28_000_000)], 'spät, teilweise': [payoff('2025-02-15', 10_000_000)],
}
const BALANCES: Record<string, LoanYear[]> = {
  keine: [], 'null vor': [balance(2022, 0)], 'offen vor': [balance(2022, 28_300_000)], 'null im': [balance(2023, 0)], 'eine Rate im': [balance(2023, 145_000)],
  'offen im': [balance(2023, 17_000_000)], 'null nach': [balance(2024, 0)], 'offen nach': [balance(2024, 17_000_000)],
}
// Ablösung | Restschuld laut Bank vor, im, nach dem Endjahr 2023 | Ende 30.06.2023, Konditionen bekannt | Ende, Konditionen
// unbekannt | ohne Ende, bekannt | ohne Ende, unbekannt. Je Zelle die Jahre 2022 bis 2026. Ein Jahr mit eingetragener Restschuld ist `?`, denn dort fehlen die Zinsen, und geschätzt wird nicht.
// Ohne Konditionen ist die Rate unbekannt, und auch eine kleine Restschuld im Endjahr gilt als offen.
const TABLE = `
keine | keine | ss--- | ??--- | sssss | ?????
keine | null vor | ?---- | ?---- | ?---- | ?----
keine | offen vor | ?s--- | ??--- | ?ssss | ?????
keine | null im | s?--- | ??--- | s?--- | ??---
keine | eine Rate im | s?--- | ??!!! | s?sss | ?????
keine | offen im | s?!!! | ??!!! | s?sss | ?????
keine | null nach | ss--- | ??--- | ss?-- | ???--
keine | offen nach | s!?!! | ?!?!! | ss?ss | ?????
voll | keine | ss--- | ??--- | ss--- | ??---
voll | null vor | ?---- | ?---- | ?---- | ?----
voll | offen vor | ?s--- | ??--- | ?s--- | ??---
voll | null im | s?--- | ??--- | s?--- | ??---
voll | eine Rate im | s?--- | ??!!! | s?sss | ?????
voll | offen im | s?!!! | ??!!! | s?sss | ?????
voll | null nach | ss--- | ??--- | ss--- | ??---
voll | offen nach | s!?!! | ?!?!! | s!?ss | ?????
teilweise | keine | ss--- | ??--- | sTTTT | ??FFF
teilweise | null vor | ?---- | ?---- | ?---- | ?----
teilweise | offen vor | ?s--- | ??--- | ?TTTT | ??FFF
teilweise | null im | s?--- | ??--- | s?--- | ??---
teilweise | eine Rate im | s?--- | ??!!! | s?sss | ?????
teilweise | offen im | s?!!! | ??!!! | s?sss | ?????
teilweise | null nach | ss--- | ??--- | sT?-- | ??---
teilweise | offen nach | s!?!! | ?!?!! | ss?ss | ?????
spät | keine | s!!!- | ?!!!- | ssss- | ????-
spät | null vor | ?---- | ?---- | ?---- | ?----
spät | offen vor | ?!!!- | ?!!!- | ?sss- | ????-
spät | null im | s?--- | ??--- | s?--- | ??---
spät | eine Rate im | s?--- | ??!!- | s?ss- | ????-
spät | offen im | s?!!- | ??!!- | s?ss- | ????-
spät | null nach | s!?-- | ?!?-- | ss?-- | ???--
spät | offen nach | s!?!- | ?!?!- | ss?s- | ????-
spät, teilweise | keine | s!!!! | ?!!!F | sssTT | ????F
spät, teilweise | null vor | ?---- | ?---- | ?---- | ?----
spät, teilweise | offen vor | ?!!!! | ?!!!F | ?ssTT | ????F
spät, teilweise | null im | s?--- | ??--- | s?--- | ??---
spät, teilweise | eine Rate im | s?--- | ??!!- | s?ss- | ????-
spät, teilweise | offen im | s!!!! | ??!!F | s?sTT | ????F
spät, teilweise | null nach | s!?-- | ?!?-- | ss?-- | ???--
spät, teilweise | offen nach | s!!!! | ?!?!F | ss?TT | ????F`

test('Wahrheitstabelle: Ende, Ablösung, Restschuld laut Bank und Konditionen', () => {
  const got = Object.entries(PAYOFFS).flatMap(([p, repayments]) => Object.entries(BALANCES).map(([b, years]) => {
    const cells = ([[END, true], [END, false], [null, true], [null, false]] as const).map(([endsOn, known]) => {
      const l = loanOf({ endsOn, repayments, years, terms: terms(known) })
      agree(l, `Ablösung ${p}, Restschuld ${b}, Ende ${endsOn}, Konditionen ${known}`)
      return states(l)
    })
    return [p, b, ...cells].join(' | ')
  }))
  expect(got).toEqual(TABLE.trim().split('\n'))
})

// Die Ablösung am 30.06.2024 deckt 100, 80 oder 50 % der wirklichen Restschuld; der letzte Bankwert ist 1, 4 oder 10 Jahre alt.
// Je Zelle das Jahr 2025, mit Konditionen | ohne. Mit Konditionen entscheidet die Schätzung, wie alt der Bankwert auch ist. Ohne
// endet das Darlehen immer, und gefragt wird, wenn der Betrag weit unter der letzten bekannten Schuld liegt.
const TEMPO_TABLE = `
langsam | 1 | -- | T- | TF
langsam | 4 | -- | TF | TF
langsam | 10 | -F | TF | TF
langsam | keiner | -F | TF | TF
schnell | 1 | -- | TF | TF
schnell | 4 | -F | TF | TF
schnell | 10 | -F | TF | TF
schnell | keiner | -F | TF | TF`
test('Wahrheitstabelle: Alter des Bankwerts und Tilgungstempo', () => {
  const got = ([['langsam', 145_000], ['schnell', 200_000]] as const).flatMap(([tempo, paymentCents]) => [1, 4, 10, null].map((age) => {
    const cells = [1, 0.8, 0.5].map((share) => {
      const known = [{ validFrom: null, rateMilli: 3_800, paymentCents, repaymentKind: 'annuity' as const, fixedUntil: FIXED }]
      const base = loanOf({ paidOutOn: '2010-01-01', terms: known })
      const debtOn = (date: string): number => { const at = estimateLoanBalance(base, date); return 'balanceCents' in at ? at.balanceCents : expect.fail(at.reason) }
      const years = age === null ? [] : [balance(2024 - age, debtOn(`${2024 - age}-12-31`))]
      const repayments = [payoff('2024-06-30', Math.round(debtOn('2024-06-30') * share))]
      return [known, terms(false)].map((t) => {
        const l = loanOf({ paidOutOn: '2010-01-01', years, repayments, terms: t })
        agree(l, `${tempo}, ${age}, ${share}`)
        // Das passende Ende beantwortet jede Frage
        const ended = { ...l, endsOn: '2024-07-15' }
        agree(ended, `${tempo}, ${age}, ${share}, Ende`)
        expect([stateOf(ended, 2025), openPayoff(ended, 2024)]).toEqual(['-', null])
        return stateOf(l, 2025)
      }).join('')
    })
    return [tempo, age ?? 'keiner', ...cells].join(' | ')
  }))
  expect(got).toEqual(TEMPO_TABLE.trim().split('\n'))
})

test('Zahlung nach der Ablösung: gefragt wird auch bei einem passenden Betrag, bis ein passendes Ende eingetragen ist', () => {
  const paid = payoff('2023-07-10', 28_000_000)
  const extra: LoanRepayment = { ...payoff('2025-03-01', 500_000), kind: 'extra' }
  for (const known of [true, false]) for (const x of [
    { repayments: [paid, extra] }, { repayments: [paid], years: [{ year: 2025, interestCents: null, principalCents: 500_000, balanceCents: null }] },
  ]) {
    const l = loanOf({ terms: terms(known), ...x })
    expect(YEARS.map((y) => openPayoff(l, y)?.kind ?? null)).toEqual([null, 'later', 'later', 'later', 'later'])
    expect(openPayoff({ ...l, endsOn: '2023-07-10' }, 2026)).toBeNull()
  }
})

test('Ende erst nach der Teilablösung eingetragen: kein Rat mehr, den Tag der Ablösung einzutragen; was fehlt, ist genannt', () => {
  const partly = payoff('2023-09-01', 10_000_000)
  for (const known of [true, false]) {
    // Ohne Ende rät der Bericht dazu, ein späteres Ende ist die Antwort
    expect(report(loanOf({ terms: terms(known), repayments: [partly] }), 2023, true).notes.join(' ')).toMatch(/tragen Sie diesen Tag/)
    for (const endsOn of ['2023-12-15', '2025-12-15']) {
      const l = loanOf({ endsOn, terms: terms(known), repayments: [partly] })
      for (const y of YEARS) expect(report(l, y, true).notes.join(' '), `${endsOn}, ${y}`).not.toMatch(/tragen Sie diesen Tag/)
      agree(l, `Ende ${endsOn}, Konditionen ${known}`)
      expect(states(l)).toBe(endsOn === '2023-12-15' ? (known ? 'ss---' : '??---') : (known ? 'sTTT-' : '?!!!-'))
    }
    expect(report(loanOf({ endsOn: '2023-12-15', terms: terms(known), repayments: [partly] }), 2023, true).notes.join(' ')).toMatch(known ? /geschätzte Schlusszahlung/ : /Zinsen und Tilgung fehlen/)
  }
})

test('Schätzung sagt abgelöst, danach noch Zahlungen und ein späteres Ende: kein Rat zum Tag, sondern die Angaben prüfen', () => {
  const l = loanOf({ endsOn: '2026-06-30', terms: terms(true), repayments: [payoff('2023-05-15', 28_000_000), { ...payoff('2025-03-01', 500_000), kind: 'extra' }] })
  agree(l, 'zu hoch')
  expect(YEARS.map((y) => openPayoff(l, y)?.kind ?? null)).toEqual([null, 'tooHigh', 'tooHigh', 'tooHigh', 'tooHigh'])
  expect(report(l, 2024, false).notes.join(' ')).toMatch(/Prüfen Sie den Betrag der Ablösung/)
})

test('Ohne Konditionen messen die Bankwerte die Ablösung: Der Hinweis nennt weder Schätzung noch Konditionen', () => {
  const year = (y: number, balanceCents: number | null, principalCents: number | null): LoanYear => ({ year: y, interestCents: principalCents === null ? null : 200_000, principalCents, balanceCents })
  const over = { endsOn: '2026-06-30', years: [year(2022, 28_000_000, null), year(2023, null, 500_000), year(2024, null, 500_000)], repayments: [payoff('2023-03-15', 27_500_000)] }
  const l = loanOf(over)
  expect(openPayoff(l, 2023)?.kind).toBe('tooHigh')
  expect(report(l, 2023, false).notes.join(' ')).toMatch(/nach den eingetragenen Werten.*Prüfen Sie den Betrag der Ablösung\./)
  expect(report(l, 2023, false).notes.join(' ')).not.toMatch(/Schätzung|Konditionen/)
})

test('Teilablösung, Restschuld null laut Bank vor dem eingetragenen Ende: Der Hinweis sagt nicht, das Darlehen zähle bis zum Ende', () => {
  const l = loanOf({ endsOn: '2026-06-30', terms: terms(true), years: [balance(2025, 0)], repayments: [payoff('2023-05-15', 10_000_000)] })
  agree(l, 'Null vor dem Ende')
  const said = report(l, 2024, true).notes.join(' ')
  expect(said).toMatch(/liegt nach der Ablösung/)
  expect(said).not.toMatch(/bis dahin/)
})

// 1500 Startwerte in drei Teilen, jeder mit eigener Zeitgrenze; jeder Teil trifft alle Fälle oft genug
test.each([1, 501, 1001])('Zufall: Bericht, Jahrestabelle, Karte und Erinnerung sind sich in jedem Jahr einig, 500 Startwerte ab %i', (first) => {
  const seen = { ended: 0, open: 0, late: 0, conflict: 0 }
  for (let seed = first; seed < first + 500; seed++) {
    let st = (seed * 48271) % 2147483647
    const rnd = (): number => (st = (st * 48271) % 2147483647) / 2147483647
    const int = (n: number): number => Math.floor(rnd() * n)
    const date = (): string => `${2021 + int(6)}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const l = loanOf({
      endsOn: rnd() < 0.6 ? date() : null, terms: terms(rnd() < 0.6),
      years: [2021, ...YEARS].flatMap((y) => (rnd() < 0.25 ? [balance(y, [0, 145_000, 5_000_000, 17_000_000, 28_000_000][int(5)] ?? 0)] : [])),
      repayments: Array.from({ length: int(4) }, (_, i) => ({ ...payoff(date(), [2_000_000, 10_000_000, 28_000_000][int(3)] ?? 0), id: `r${i}`, kind: rnd() < 0.7 ? 'payoff' as const : 'extra' as const })),
    })
    agree(l, `Startwert ${seed} ${JSON.stringify([l.endsOn, l.terms[0]?.rateMilli, l.years.map((y) => [y.year, y.balanceCents]), l.repayments.map((r) => [r.kind, r.date, r.amountCents])])}`)
    const all = states(l)
    if (/[-F]$/.test(all)) seen.ended++
    else seen.open++
    if (all.includes('!')) seen.conflict++
    if (/![-F]/.test(all)) seen.late++
  }
  for (const [k, n] of Object.entries(seen)) expect(n, k).toBeGreaterThan(10)
})
