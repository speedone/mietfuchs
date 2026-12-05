// Stellplatz am Mietverhältnis über die Routen (#829): gespeichert und geliefert, ein Teilrumpf lässt ihn stehen, die
// Staffel gilt nur beim eigenen Posten, `null` entfernt alles, Unbekanntes ist eine 400; Mietkonto und Steuer führen
// den eigenen Posten, die Abrechnung der Nebenkosten nie.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { RentLedger, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import { jsonOf, startServer } from '../testing/api.ts'

test('#829 Stellplatz: speichern, lesen, Teilrumpf, Art wechseln, entfernen, Ablehnungen; Mietkonto und Steuer', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const put = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'PUT', body: JSON.stringify(body) })
    const a = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    await post('/api/costItems', { year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: a.id, tenantName: 'Mieter', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }],
    })
    assert.equal('parking' in t, false, 'ohne Angabe kein Stellplatz')
    const vorher = await s.api<unknown>('/api/settlement/2025')

    const t1 = await put<Tenancy>(`/api/tenancies/${t.id}`, {
      parking: 'separate', parkingLabel: '  Garage   3 ', parkingRents: [{ from: '2025-07', monthlyCents: 5500 }, { from: '2025-01', monthlyCents: 5000 }],
    })
    assert.equal(t1.parking, 'separate')
    assert.equal(t1.parkingLabel, 'Garage 3')
    assert.deepEqual(t1.parkingRents, [{ from: '2025-01', monthlyCents: 5000 }, { from: '2025-07', monthlyCents: 5500 }])
    const t2 = await put<Tenancy>(`/api/tenancies/${t.id}`, { notes: 'Schlüssel zur Garage übergeben' })
    assert.equal(t2.parking, 'separate', 'ein Teilrumpf lässt den Stellplatz stehen')
    assert.equal(t2.parkingRents?.length, 2)
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)?.parkingLabel, 'Garage 3')

    const ledger = await s.api<RentLedger>('/api/rentledger/2025')
    const row = ledger.rows.find((r) => r.tenancyId === t.id) ?? assert.fail('keine Zeile')
    assert.equal(row.parkingRentYearCents, 6 * 5000 + 6 * 5500)
    assert.equal(row.months[0]?.sollCents, 85000)
    const tax = await s.api<TaxReport>('/api/taxreport/2025')
    assert.equal(tax.income.parkingRentSollCents, 63000)
    assert.equal(tax.income.baseRentSollCents, 720000 + 63000)
    assert.deepEqual(await s.api<unknown>('/api/settlement/2025'), vorher, 'die Abrechnung liest den Stellplatz nicht')

    const refused: readonly [unknown, RegExp][] = [
      [{ parking: 'garage' }, /^Stellplatz: /],
      [{ parkingRents: [{ from: '2025-13', monthlyCents: 1 }] }, /^Miete des Stellplatzes: /],
      [{ parkingRents: [{ from: '2025-01', monthlyCents: -1 }] }, /^Miete des Stellplatzes: /],
      [{ parkingLabel: 'x'.repeat(101) }, /zu lang/],
      // Ein eigener Posten ohne Staffel stünde ohne Miete im Mietkonto (K5).
      [{ parkingRents: [] }, /^Stellplatz: .*\.$/],
    ]
    for (const [bad, pattern] of refused) {
      const res = await fetch(`${s.base}/api/tenancies/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bad) })
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.match((await jsonOf<{ error: string }>(res)).error, pattern)
    }
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((x) => x.id === t.id)?.parkingRents?.length, 2, 'nach der Ablehnung unverändert')

    // Mit der Wohnung vermietet: die Staffel fällt weg, auch wenn das Formular sie noch mitschickt.
    const t3 = await put<Tenancy>(`/api/tenancies/${t.id}`, { parking: 'included', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] })
    assert.equal(t3.parking, 'included')
    assert.equal(t3.parkingRents, undefined)
    assert.equal(t3.parkingLabel, 'Garage 3')
    const ohnePosten = (await s.api<RentLedger>('/api/rentledger/2025')).rows.find((r) => r.tenancyId === t.id) ?? assert.fail('keine Zeile')
    assert.equal(ohnePosten.months[0]?.sollCents, 80000)
    assert.equal('parkingRentYearCents' in ohnePosten, false)

    const t4 = await put<Tenancy>(`/api/tenancies/${t.id}`, { parking: null })
    assert.equal('parking' in t4, false)
    assert.equal('parkingLabel' in t4, false, 'ohne Stellplatz keine Bezeichnung')
  } finally {
    s.stop()
  }
})
