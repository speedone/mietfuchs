// Wächter (#1148): Steuerübersicht, Abrechnung und Mietkonto lesen kein Darlehen. Tilgung ist keine Ausgabe der Steuer, und
// Zinsen stehen dort nur aus den Kostenpositionen; ein Darlehen daneben zählte sie doppelt. Geprüft wird das Ergebnis (mit
// und ohne Darlehen Byte für Byte gleich) und der Bezug der Rechenmodule.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { Loan, Property, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, serverRoot, storedDb, withEnv } from '../testing/api.ts'

const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

test('Steuerübersicht, Abrechnung, Mietkonto und Bestand sind mit Darlehen dieselben wie ohne', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-12-05' }, async (s) => {
    const [property] = await s.api<Property[]>('/api/properties')
    const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const tenancy = await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Muster', persons: 2, start: '2024-01-01', end: null, baseRents: [{ from: '2024-01', monthlyCents: 80_000 }], prepayments: [{ from: '2024-01', monthlyCents: 10_000 }], prepaymentOverrides: {} })
    await post(s, '/api/payments', { tenancyId: tenancy.id, date: '2025-01-03', amountCents: 90_000 })
    await post(s, '/api/costItems', { year: 2025, category: 'Grundsteuer', description: 'Bescheid', amountCents: 40_000, key: 'area' })
    await post(s, '/api/costItems', { year: 2025, category: 'Nicht umlagefähig', description: 'Schuldzinsen', amountCents: 600_000, key: 'area' })
    const read = async () => {
      const out: Record<string, string> = {}
      for (const url of ['/api/taxreport/2025', '/api/settlement/2025', '/api/rentledger/2025', `/api/settlement/2025?property=${property?.id}`]) {
        const res = await fetch(`${s.base}${url}`)
        assert.equal(res.status, 200, `${url}: ${await res.clone().text()}`)
        out[url] = await res.text()
      }
      return { out, stock: await storedDb(s) }
    }
    const before = await read()
    const loan = await post<Loan>(s, '/api/loans', { label: 'Kauf', amountCents: 20_000_000, paidOutOn: '2024-12-31', terms: [{ validFrom: null, rateMilli: 3800, paymentCents: 100_000, repaymentKind: 'annuity', fixedUntil: null }] })
    // Mit Konditionen und ohne Bankwert gibt es eine Schätzung; auch sie erreicht keine dieser Seiten
    assert.deepEqual(await read(), before)
    await s.api(`/api/loans/${loan.id}/years/2025`, { method: 'PUT', body: JSON.stringify({ interestCents: 600_000, principalCents: 400_000, balanceCents: 19_000_000 }) })
    await post(s, `/api/loans/${loan.id}/repayments`, { kind: 'extra', date: '2025-05-02', amountCents: 100_000 })
    assert.deepEqual(await read(), before)
  })
})

test('Die Rechenmodule von Steuer, Abrechnung und Mietkonto beziehen kein Darlehen, auch nicht mittelbar', () => {
  const src = path.join(serverRoot, 'src')
  const roots = ['calc.ts', 'propertyMemo.ts', 'taxOverview.ts', 'taxReceipts.ts', 'ledgerStatements.ts', 'surplusYears.ts'].map((f) => path.join(src, f))
  for (const root of roots) assert.ok(fs.existsSync(root), `${root} heißt anders: Liste nachziehen`)
  const seen = new Set<string>()
  const walk = (file: string, via: string[]): void => {
    // Das Repository schreibt den ganzen Bestand und kennt Darlehen; was die Rechnung daraus liest (`readStock`), prüft oben `stock`.
    if (seen.has(file) || !file.endsWith('.ts') || file.endsWith('/db/repository.ts')) return
    seen.add(file)
    assert.ok(!/\/(loans|loanShares|loanEstimate|loanLife|loanFlow)\.ts$/.test(file), `${[...via, file].map((f) => path.relative(serverRoot, f)).join(' → ')}`)
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export)(?! type)[^'"\n]*?from '(\.[^']+)'/gm)) walk(path.resolve(path.dirname(file), m[1] as string), [...via, file])
  }
  for (const root of roots) walk(root, [])
  assert.ok(seen.size > roots.length)
})
