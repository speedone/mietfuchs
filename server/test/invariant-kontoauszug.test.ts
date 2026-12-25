// Invariante (#188, Teil 2): Die Verknüpfungen eines Kontoumsatzes übersteigen nie seinen Betrag. Zufällige Folgen aus
// Buchen (auch aufgeteilt und zu viel), Lösen, Ändern und Löschen verknüpfter Zahlungen und Kautionsbuchungen, mit
// festem Startwert; nach jedem angenommenen Schritt gilt für jeden Umsatz: Summe der zugeordneten Beträge hat sein
// Vorzeichen und ist dem Betrag nach höchstens so groß, und keine Zahlung hängt an zwei Umsätzen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { applyBankImport, applyBankLinks, readBankState, removeBankLink } from '../src/db/bank.ts'
import { createEntity, removeEntity, updateEntity } from '../src/db/repository.ts'
import { updateDepositEntry } from '../src/db/deposits.ts'
import { planBankLinks, type LinkDecision, type LinkPart } from '../src/bank/linkPlan.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import { suggestWithSettlement, type MatchContext } from '../src/bank/match.ts'
import type { DepositEntry, Payment } from '../../shared/types.ts'

function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SEQUENCES = 10
const STEPS = 30

test('Invariante: die Verknüpfungen übersteigen nie den Umsatz', async () => {
  const rnd = random(188)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  for (let seq = 0; seq < SEQUENCES; seq++) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-inv-bank-'))
    const opened = await openFreshDatabase(dir)
    let n = 0
    const newId = (): string => `id-${seq}-${++n}`
    try {
      await opened.write(async (db) => {
        await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true })
        await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 50, participates: true })
        await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'A', persons: 1, start: '2025-01-01' })
        await createEntity(db, 'tenancies', 't2', { unitId: 'u2', tenantName: 'B', persons: 1, start: '2025-01-01' })
        const txs: BankTransaction[] = Array.from({ length: 6 }, (_, i) => ({
          id: `x${i}`, accountId: 'a', importId: 'i', bookingDate: `2025-03-0${i + 1}`, valueDate: null,
          amountCents: (i % 3 === 2 ? -1 : 1) * int(1, 2000) * 100, counterpartyName: null, counterpartyIban: null, ultimatePartyName: null,
          purpose: `Umsatz ${i}`, bankReference: null, endToEndId: null, reversal: false, fingerprint: `f${i}`,
          batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
        }))
        await applyBankImport(db, {
          accounts: [{ id: 'a', iban: 'DE89370400440532013000', otherId: null, label: 'Konto', kind: 'rental', rentalConfirmedAt: '2025-01-01T00:00:00Z' }],
          imports: [{ id: 'i', accountId: 'a', fileSha256: 's', fileName: 'x.xml', format: 'camt.053', statementId: null, fromDate: '2025-03-01', toDate: '2025-03-31', openingBalanceCents: null, closingBalanceCents: null, importedAt: '2025-04-01T00:00:00Z', skippedDays: null, fingerprintVersion: 1 }],
          days: txs.map((t) => ({ accountId: 'a', date: t.bookingDate, importId: 'i', entryCount: 1, creditCents: Math.max(0, t.amountCents), debitCents: Math.max(0, -t.amountCents) })),
          transactions: txs, replaced: [], payers: [], openLines: { removeIds: [], add: [] },
        })
      })
      for (let step = 0; step < STEPS; step++) {
        await opened.write(async (db) => {
          const { ctx, views } = await readBankState(db, { monthlySollCents: () => null })
          const allLinks = views.flatMap((v) => v.links)
          const op = rnd()
          try {
            if (op < 0.45) {
              const open = views.filter((v) => v.openCents !== 0)
              const v = open[int(0, open.length - 1)]
              if (!v) return
              const sign = Math.sign(v.openCents)
              const partCount = int(1, 2)
              const parts: LinkPart[] = Array.from({ length: partCount }, () => {
                const cents = sign * int(1, Math.abs(v.openCents) + 500)
                const deposit = rnd() < 0.3
                return { tenancyId: rnd() < 0.5 ? 't1' : 't2', amountCents: cents, target: deposit ? { type: 'deposit', kind: sign > 0 ? 'received' : 'refunded' } : { type: 'newPayment', kind: 'rent' } }
              })
              const decisions: LinkDecision[] = [{ transactionId: v.id, parts }]
              const plan = planBankLinks(decisions, open.map((o) => ({ tx: o, openCents: o.openCents })), ctx)
              if (plan.problems.length === 0) await applyBankLinks(db, plan.writes, newId)
            } else if (op < 0.6) {
              const l = allLinks[int(0, allLinks.length - 1)]
              if (l) await removeBankLink(db, l.id, rnd() < 0.5)
            } else if (op < 0.85) {
              const l = allLinks[int(0, allLinks.length - 1)]
              if (!l) return
              const cents = int(1, 3000) * 100 * (rnd() < 0.2 ? -1 : 1)
              if (l.paymentId) {
                const p = ctx.payments.find((x) => x.id === l.paymentId)
                if (p) await updateEntity(db, 'payments', p.id, { ...p, amountCents: Math.sign(p.amountCents) * Math.abs(cents) * (rnd() < 0.1 ? -1 : 1), tenancyId: rnd() < 0.1 ? (p.tenancyId === 't1' ? 't2' : 't1') : p.tenancyId })
              } else if (l.depositEntryId) {
                await updateDepositEntry(db, l.depositEntryId, { amountCents: Math.abs(cents) }, newId)
              }
            } else {
              const l = allLinks.find((x) => x.paymentId)
              if (l?.paymentId) await removeEntity(db, 'payments', l.paymentId)
            }
          } catch (err) {
            // Abgelehnt ist erlaubt (Wächter, Stand der Kaution); geprüft wird, dass nichts Falsches stehen bleibt.
            if (!(err instanceof Error) || !('status' in err)) throw err
          }
        })
        await opened.write(async (db) => {
          const { views } = await readBankState(db, { monthlySollCents: () => null })
          const seen = new Set<string>()
          for (const v of views) {
            const sum = v.links.reduce((a, l) => a + l.cents, 0)
            assert.ok(v.links.every((l) => Math.sign(l.cents) === Math.sign(v.amountCents)), `Folge ${seq}, Schritt ${step}: Vorzeichen an ${v.id}`)
            assert.ok(Math.abs(sum) <= Math.abs(v.amountCents), `Folge ${seq}, Schritt ${step}: ${v.id} mit ${sum} über ${v.amountCents}`)
            for (const l of v.links) {
              const key = l.paymentId ?? l.depositEntryId ?? ''
              assert.ok(!seen.has(key), `Folge ${seq}, Schritt ${step}: Ziel ${key} an zwei Umsätzen`)
              seen.add(key)
            }
          }
        })
      }
    } finally {
      opened.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

// Invariante (#769): Dieselbe IBAN an mehreren laufenden Mietverhältnissen. Ein Vorschlag zu genau einem Mietverhältnis
// entsteht nur, wenn der Betrag zum Soll oder zu einer erfassten, unverknüpften Zahlung von genau einem passt, und gehört dann
// zu diesem. Grün ist er nur (Stufe 1), wenn er als Monatsmiete genau das Soll des Buchungsmonats trifft oder eine erfasste
// Zahlung dieses Mietverhältnisses bis 7 Tage entfernt verknüpft, und jedes andere laufende Mietverhältnis ein bekanntes Soll
// hat, das im Buchungs-, Vor- und Folgemonat nicht dem Betrag gleicht. Zufällige Soll-Beträge (auch je Monat verschieden,
// gleich oder unbekannt), erfasste Zahlungen und Kautionsbuchungen mit festem Startwert, geprüft über `suggestWithSettlement`.
test('Invariante: dieselbe IBAN an mehreren Mietverhältnissen gibt nur bei genau einem passenden Mietverhältnis einen Vorschlag, grün nur, wenn der Betrag sicher entscheidet', () => {
  const rnd = random(769)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const day = (n: number): string => `2025-03-${String(n).padStart(2, '0')}`
  const MONTHS = ['2025-02', '2025-03', '2025-04']
  let greens = 0
  for (let round = 0; round < 600; round++) {
    const count = int(2, 4)
    const ids = Array.from({ length: count }, (_, i) => `t${i}`)
    // Je Mietverhältnis und Monat ein Soll; manchmal unbekannt, manchmal anders im Vor- oder Folgemonat.
    const sollOf = new Map(ids.flatMap((id) => {
      const base = int(1, 4) * 10000
      return MONTHS.map((m): [string, number | null] => [`${id}:${m}`, rnd() < 0.1 ? null : rnd() < 0.15 ? int(1, 4) * 10000 : base])
    }))
    const amount = int(1, 4) * 10000
    const payments: Payment[] = Array.from({ length: int(0, 4) }, (_, i) => ({ id: `p${i}`, tenancyId: ids[int(0, count - 1)] ?? 't0', date: day(int(1, 28)), amountCents: int(1, 4) * 10000, kind: 'rent' }))
    const linked = new Set(payments.filter(() => rnd() < 0.3).map((p) => p.id))
    const deposits: DepositEntry[] = Array.from({ length: int(0, 3) }, (_, i) => ({ id: `d${i}`, tenancyId: ids[int(0, count - 1)] ?? 't0', date: day(int(1, 28)), amountCents: int(1, 4) * 10000, kind: 'received' }))
    const ctx: MatchContext = {
      tenancies: ids.map((id) => ({ id, iban: 'DE02120300000000202051', start: '2025-01-01', end: null })),
      payers: [], payments, linkedPaymentIds: linked, depositEntries: deposits, linkedDepositEntryIds: new Set(),
      monthlySollCents: (id, m) => sollOf.get(`${id}:${m}`) ?? null,
    }
    const tx: BankTransaction = {
      id: 'x', accountId: 'a', importId: 'i', bookingDate: day(15), valueDate: null, amountCents: amount, counterpartyName: null,
      counterpartyIban: 'DE02120300000000202051', ultimatePartyName: null, purpose: 'Miete', bankReference: null, endToEndId: null,
      reversal: false, fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
    }
    const soll = (id: string, m = '2025-03') => sollOf.get(`${id}:${m}`) ?? null
    const fitting = ids.filter((id) => soll(id) === amount
      || payments.some((p) => p.tenancyId === id && p.amountCents === amount && !linked.has(p.id) && Math.abs(Number(p.date.slice(8)) - 15) <= 15))
    const { suggestion, noSuggestion } = suggestWithSettlement(tx, ctx)
    if (fitting.length === 1) {
      const only = fitting[0] ?? assert.fail('kein Mietverhältnis')
      assert.equal(suggestion?.tenancyId, only, `Runde ${round}`)
      if (suggestion?.light === 'green') {
        greens++
        const others = ids.filter((id) => id !== only)
        assert.ok(others.every((id) => soll(id) !== null && MONTHS.every((m) => soll(id, m) !== amount)), `Runde ${round}: grün, obwohl ein anderes Soll unbekannt ist oder passt`)
        const t = suggestion.target
        const exact = t.type === 'newPayment' && t.kind === 'rent' && t.designatedMonth === undefined && soll(only) === amount
        const known = t.type === 'existingPayment' && payments.some((p) => p.id === t.paymentId && p.tenancyId === only && !linked.has(p.id) && Math.abs(Number(p.date.slice(8)) - 15) <= 7)
        assert.ok(exact || known, `Runde ${round}: grün nur als Monatsmiete oder erfasste Zahlung`)
      }
    } else if (suggestion !== null) {
      // Ohne eindeutigen Betrag ist ein Vorschlag (Stufen 2 und 3) nie grün.
      assert.notEqual(suggestion.light, 'green', `Runde ${round}: ${fitting.length} passen, also nie grün`)
    } else {
      assert.equal(noSuggestion?.reason, 'ambiguous', `Runde ${round}`)
    }
  }
  assert.ok(greens > 20, `zu wenig grüne Fälle im Zufallsbestand (${greens})`)
})

// Invariante (#769, Stufe 2): Eine Aufteilung auf mehrere Mietverhältnisse mit derselben IBAN entsteht nur, wenn der Betrag
// genau die Summe der Solls genau einer Auswahl von mindestens zwei ist, jedes laufende Soll bekannt ist und kein einzelnes
// passt; jeder Teil trägt das Soll seines Mietverhältnisses, verknüpft höchstens eine erfasste Zahlung dieses Mietverhältnisses
// gleichen Betrags bis 7 Tage entfernt, und der Vorschlag ist gelb. Ohne erfasste Zahlungen in der Nähe fehlt er nie.
test('Invariante: Sammelüberweisung nur bei genau einer passenden Auswahl, Teile in Höhe der Solls, nie grün', () => {
  const rnd = random(7692)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const day = (n: number): string => `2025-03-${String(n).padStart(2, '0')}`
  let collectives = 0
  for (let round = 0; round < 600; round++) {
    const count = int(2, 4)
    const ids = Array.from({ length: count }, (_, i) => `t${i}`)
    const sollOf = new Map<string, number | null>(ids.map((id) => [id, rnd() < 0.08 ? null : int(1, 6) * 5000]))
    const subsetOf = (mask: number) => ids.filter((_, i) => (mask & (1 << i)) !== 0)
    const sumOf = (sel: readonly string[]) => sel.reduce((a, id) => a + (sollOf.get(id) ?? 0), 0)
    // Meist die Summe einer zufälligen Auswahl, sonst ein beliebiger Betrag.
    const amount = rnd() < 0.7 ? sumOf(subsetOf(int(1, (1 << count) - 1))) || 5000 : int(1, 20) * 5000
    const payments: Payment[] = Array.from({ length: int(0, 2) }, (_, i) => ({ id: `p${i}`, tenancyId: ids[int(0, count - 1)] ?? 't0', date: day(int(1, 28)), amountCents: int(1, 6) * 5000, kind: 'rent' }))
    const ctx: MatchContext = {
      tenancies: ids.map((id) => ({ id, iban: 'DE02120300000000202051', start: '2025-01-01', end: null })),
      payers: [], payments, linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(),
      monthlySollCents: (id) => sollOf.get(id) ?? null,
    }
    const tx: BankTransaction = {
      id: 'x', accountId: 'a', importId: 'i', bookingDate: day(15), valueDate: null, amountCents: amount, counterpartyName: null,
      counterpartyIban: 'DE02120300000000202051', ultimatePartyName: null, purpose: 'Miete', bankReference: null, endToEndId: null,
      reversal: false, fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
    }
    const allKnown = ids.every((id) => sollOf.get(id) !== null)
    const single = ids.some((id) => sollOf.get(id) === amount || payments.some((p) => p.tenancyId === id && p.amountCents === amount && Math.abs(Number(p.date.slice(8)) - 15) <= 15))
    const matching = Array.from({ length: (1 << count) - 1 }, (_, k) => subsetOf(k + 1)).filter((sel) => sel.length >= 2 && sumOf(sel) === amount)
    const { suggestion } = suggestWithSettlement(tx, ctx)
    const parts = suggestion?.parts
    if (parts !== undefined) {
      collectives++
      const only = matching[0] ?? assert.fail(`Runde ${round}: Aufteilung ohne passende Auswahl`)
      assert.ok(allKnown && !single && matching.length === 1, `Runde ${round}: Aufteilung nur bei genau einer Auswahl`)
      assert.equal(suggestion?.light, 'yellow', `Runde ${round}`)
      assert.deepEqual(parts.map((p) => [p.tenancyId, p.amountCents]), only.map((id) => [id, sollOf.get(id)]), `Runde ${round}`)
      for (const p of parts) {
        const t = p.target
        if (t.type === 'existingPayment') assert.ok(payments.some((x) => x.id === t.paymentId && x.tenancyId === p.tenancyId && x.amountCents === p.amountCents && Math.abs(Number(x.date.slice(8)) - 15) <= 7), `Runde ${round}: falsche erfasste Zahlung`)
        else assert.deepEqual(t, { type: 'newPayment', kind: 'rent' }, `Runde ${round}`)
      }
    } else if (allKnown && !single && matching.length === 1) {
      const nearby = (matching[0] ?? []).some((id) => payments.some((p) => p.tenancyId === id && p.amountCents === sollOf.get(id) && Math.abs(Number(p.date.slice(8)) - 15) <= 15))
      assert.ok(nearby, `Runde ${round}: genau eine Auswahl passt, aber keine Aufteilung`)
    }
  }
  assert.ok(collectives > 30, `zu wenig Aufteilungen im Zufallsbestand (${collectives})`)
})

// Invariante (#769, Stufe 3): Ein gemerktes Mietverhältnis schlägt Mietfuchs nur vor, wenn jeder frühere Umsatz derselben
// IBAN und desselben Betrags, der gebucht oder beiseitegelegt ist (mindestens einer), ganz als Miete an genau dieses
// laufende Mietverhältnis ging; der Vorschlag ist dann gelb, Art Miete. Trifft das zu und entscheidet kein Betrag, fehlt er
// nie. Zufällige frühere Buchungen (andere Beträge, andere IBAN, Kaution oder Nachzahlung, Teilbuchung, beiseitegelegt,
// beendetes Mietverhältnis) mit festem Startwert.
test('Invariante: gemerkt nur, wenn alle früheren gleichen Eingänge als Miete an dasselbe laufende Mietverhältnis gingen, nie grün', () => {
  const rnd = random(7693)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const IBAN = 'DE02120300000000202051'
  const OTHER = 'DE44500105175407324931'
  let remembered = 0
  for (let round = 0; round < 600; round++) {
    const ids = ['t0', 't1', 't2', 'alt']
    // Die Solls sind groß, der Betrag klein: Stufe 1 und 2 entscheiden nie.
    const ctxBase = {
      tenancies: ids.map((id) => ({ id, iban: IBAN, start: '2025-01-01', end: id === 'alt' ? '2025-02-28' : null })),
      payers: [], payments: [], linkedPaymentIds: new Set<string>(), depositEntries: [], linkedDepositEntryIds: new Set<string>(),
      monthlySollCents: (id: string) => (id === 't0' ? 80000 : id === 't1' ? 90000 : 100000),
    }
    const amount = int(1, 2) * 950
    const history: NonNullable<MatchContext['bookedHistory']> = Array.from({ length: int(0, 4) }, (_, i) => {
      const cents = rnd() < 0.8 ? amount : 1900
      const to = rnd() < 0.7 ? 't1' : (ids[int(0, 3)] ?? 't0')
      const kind = rnd()
      const links = kind < 0.15 ? [] : kind < 0.25 ? [{ tenancyId: to, rent: false, cents }] : kind < 0.32 ? [{ tenancyId: to, rent: true, cents: cents - 100 }] : [{ tenancyId: to, rent: true, cents }]
      return { id: `h${i}`, bookingDate: `2025-0${int(1, 5)}-01`, counterpartyIban: rnd() < 0.9 ? IBAN : OTHER, amountCents: cents, setAside: links.length === 0 && rnd() < 0.5, links }
    })
    const tx: BankTransaction = {
      id: 'x', accountId: 'a', importId: 'i', bookingDate: '2025-04-01', valueDate: null, amountCents: amount, counterpartyName: null,
      counterpartyIban: IBAN, ultimatePartyName: null, purpose: 'Strom', bankReference: null, endToEndId: null,
      reversal: false, fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
    }
    const relevant = history.filter((b) => b.amountCents === amount && b.counterpartyIban === IBAN && b.bookingDate <= tx.bookingDate && (b.setAside || b.links.length > 0))
    const targets = new Set(relevant.flatMap((b) => b.links.map((l) => l.tenancyId)))
    const clean = relevant.length > 0 && relevant.every((b) => !b.setAside && b.links.every((l) => l.rent) && b.links.reduce((a, l) => a + l.cents, 0) === b.amountCents)
    const [target] = targets
    const expected = clean && targets.size === 1 && target !== 'alt' ? target : null
    const { suggestion } = suggestWithSettlement(tx, { ...ctxBase, bookedHistory: history })
    assert.equal(suggestion?.tenancyId ?? null, expected ?? null, `Runde ${round}`)
    if (suggestion) {
      remembered++
      assert.equal(suggestion.light, 'yellow', `Runde ${round}`)
      assert.deepEqual(suggestion.target, { type: 'newPayment', kind: 'rent' }, `Runde ${round}`)
    }
  }
  assert.ok(remembered > 30, `zu wenig gemerkte Fälle im Zufallsbestand (${remembered})`)
})
