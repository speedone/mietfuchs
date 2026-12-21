// Gesamtsicht über alle Objekte über die echte Route (#96 PR 3, Entwurf 2026-10-30-steuer-objekt-ruecklage-design.md,
// Teil C): `GET /api/tax/overview?year=`, installationsweit wie Belege und Backup. Drei Objekte: ein Haus mit
// Mietverhältnis an Angehörige, Zehn-Tage-Regel und verteilter Reparatur (#262), eine leere Eigentumswohnung mit
// Werbungskosten (Leerstand: Nummer) und ein Objekt ganz ohne (keine Nummer). Jede Zahl ist die der Steuerseite des
// Objekts (`/api/taxreport`), die Summe die Summe der Objekte. Die Invariante über Zufallsbestände steht in
// invariant-steuer-gesamt.test.ts, dort auch das Objekt mit Fehler.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonOf, startServer } from '../testing/api.ts'
import type { Property, TaxOverview, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import type { SurplusYears } from '../../shared/surplusYears.ts'
import { SURPLUS_CSV_HEADER } from '../src/surplusYears.ts'

test('Gesamtsicht: je Objekt die Zahlen der Steuerseite (Zeile 32, Raten), Summe, Nummer nur mit Vermietung, 400 ohne Jahr', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    // In der Reihenfolge der Anlage: Haus, Garagen (leer), Wohnung (Leerstand).
    const garagen = await post<Property>('/api/properties', { name: 'Garagenhof', kind: 'sonstiges', address: '' })
    const wohnung = await post<Property>('/api/properties', { name: 'Wohnung Lindenstraße', kind: 'etw', address: '' })

    const eg = await post<Unit>('/api/units', { propertyId: haus.id, name: 'EG', areaM2: 80, participates: true })
    const tochter = await post<Tenancy>(`/api/tenancies?property=${haus.id}`, {
      unitId: eg.id, tenantName: 'Tochter', persons: 1, start: '2024-01-01', end: null, personHistory: [], relative: true,
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
    })
    for (let m = 1; m <= 12; m++) await post(`/api/payments?property=${haus.id}`, { tenancyId: tochter.id, date: `2024-${String(m).padStart(2, '0')}-03`, amountCents: 50000 })
    // Die Januarmiete am 28.12.2024 gezahlt: zählt nach der Zehn-Tage-Regel 2025 (Zeile 32), nach Datum 2024.
    await post(`/api/payments?property=${haus.id}`, { tenancyId: tochter.id, date: '2024-12-28', amountCents: 50000 })
    for (let m = 2; m <= 12; m++) await post(`/api/payments?property=${haus.id}`, { tenancyId: tochter.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 50000 })
    await post(`/api/costItems?property=${haus.id}`, { period: '2025-01', category: 'Nicht umlagefähig', description: 'Dachsanierung', amountCents: 900_000, key: 'area', spreadYears: 3 })
    await post(`/api/costItems?property=${haus.id}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 40_000, key: 'area' })

    await post<Unit>('/api/units', { propertyId: wohnung.id, name: 'ETW', areaM2: 70, participates: true })
    await post(`/api/costItems?property=${wohnung.id}`, { period: '2025-01', category: 'Nicht umlagefähig', description: 'Malerarbeiten', amountCents: 120_000, key: 'area' })

    for (const year of [2025, 2026]) {
      // Ohne `?property=`, obwohl es drei Objekte gibt.
      const overview = await s.api<TaxOverview>(`/api/tax/overview?year=${year}`)
      assert.equal(overview.year, year)
      assert.deepEqual(overview.rows.map((r) => r.propertyId), [haus.id, garagen.id, wohnung.id])
      assert.deepEqual(overview.rows.map((r) => r.name), [haus.name, 'Garagenhof', 'Wohnung Lindenstraße'])
      const pages = await Promise.all(overview.rows.map((r) => s.api<TaxReport>(`/api/taxreport/${year}?property=${r.propertyId}`)))
      let income = 0
      let deductible = 0
      let surplus = 0
      overview.rows.forEach((row, k) => {
        const page = pages[k] ?? assert.fail('Seite fehlt')
        if (!row.ok) assert.fail(row.error)
        assert.equal(row.sums.incomeCents, page.income.received?.totalCents, `${year} ${row.name}: Zeile 32`)
        assert.equal(row.sums.deductibleCents, page.expenses.deductibleCents, `${year} ${row.name}: abziehbar`)
        assert.equal(row.sums.deferredCents, page.expenses.deferredCents ?? 0, `${year} ${row.name}: verteilt`)
        assert.equal(row.sums.privateCents, page.expenses.privateCents, `${year} ${row.name}: privat`)
        assert.equal(row.sums.surplusCents, page.surplusReceivedCents, `${year} ${row.name}: Überschuss`)
        income += row.sums.incomeCents
        deductible += row.sums.deductibleCents
        surplus += row.sums.surplusCents
      })
      assert.deepEqual([overview.totals.incomeCents, overview.totals.deductibleCents, overview.totals.surplusCents], [income, deductible, surplus], `${year}: Summe`)
      const [h, g, w] = overview.rows
      if (!h?.ok || !g?.ok || !w?.ok) assert.fail('Zeile mit Fehler')
      assert.deepEqual([h.number, g.number, w.number], year === 2025 ? [1, null, 2] : [1, null, null], `${year}: Nummern`)
      assert.equal(g.hasRental, false)
      if (year === 2025) {
        // Zeile 32 mit der Januarmiete aus dem Dezember, nach Datum ohne; Angehörige in Zeile 19.
        assert.equal(h.sums.incomeCents, 600_000)
        assert.equal(pages[0]?.income.paidCents, 550_000, 'nach Datum: elf Monate')
        assert.equal(h.sums.incomeLines.relatives, 600_000)
        // Dach: Rate 1 von 3 (3.000 €) und Grundsteuer; 6.000 € in Folgejahre.
        assert.equal(h.sums.deductibleCents, 340_000)
        assert.equal(h.sums.deferredCents, 600_000)
        // Leerstand mit Werbungskosten: Nummer 2.
        assert.equal(w.hasRental, true)
        assert.equal(w.sums.deductibleCents, 120_000)
      } else {
        assert.equal(h.sums.deferredCents, -300_000, '2026: Rate 2 aus 2025')
      }
    }

    for (const bad of ['', '?year=', '?year=abc', '?year=2025.5']) {
      const res = await fetch(`${s.base}/api/tax/overview${bad}`)
      assert.equal(res.status, 400, bad)
      assert.match((await jsonOf<{ error: string }>(res)).error, /Jahr/)
    }
  } finally {
    s.stop()
  }
})

// Durchsicht S2: Eine Januarmiete, die am 28.12. vor dem Mietbeginn am 01.01. eingeht, gehört nach § 11 Abs. 1 Satz 2
// EStG ins neue Jahr. Im alten Jahr hat das Objekt dann keine Vermietung und keine Nummer, auch wenn der Kontoauszug die
// Zahlung dort zeigt.
test('Gesamtsicht: Januarmiete Ende Dezember vor Mietbeginn ergibt im alten Jahr keine Vermietung', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    const neu = await post<Property>('/api/properties', { name: 'Neubau', kind: 'efh', address: '' })
    const eg = await post<Unit>('/api/units', { propertyId: neu.id, name: 'Haus', areaM2: 120, participates: true })
    const t = await post<Tenancy>(`/api/tenancies?property=${neu.id}`, {
      unitId: eg.id, tenantName: 'Neumann', persons: 2, start: '2026-01-01', end: null, personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 100000 }],
    })
    await post(`/api/payments?property=${neu.id}`, { tenancyId: t.id, date: '2025-12-28', amountCents: 100000 })
    const page2025 = await s.api<TaxReport>(`/api/taxreport/2025?property=${neu.id}`)
    assert.equal(page2025.income.paidCents, 100000, 'nach Datum 2025')
    assert.equal(page2025.income.received?.totalCents, 0, 'Zeile 32 2025')
    const o2025 = await s.api<TaxOverview>('/api/tax/overview?year=2025')
    const row = o2025.rows.find((r) => r.propertyId === neu.id) ?? assert.fail('Zeile fehlt')
    if (!row.ok) assert.fail(row.error)
    assert.equal(row.hasRental, false)
    assert.equal(row.number, null)
    const o2026 = await s.api<TaxOverview>('/api/tax/overview?year=2026')
    const row26 = o2026.rows.find((r) => r.propertyId === neu.id) ?? assert.fail('Zeile fehlt')
    if (!row26.ok) assert.fail(row26.error)
    assert.equal(row26.sums.incomeCents, 100000)
    assert.equal(row26.number, 1, 'das erste Objekt ist leer, das Neubau-Objekt bekommt 2026 die 1')
  } finally {
    s.stop()
  }
})

// Überschuss je Objekt über die Jahre (#1100): `GET /api/tax/overview/years` ist je Jahr dieselbe Gesamtsicht. Jede Zahl
// eines Objekts gleicht der Seite Steuer des Jahres (`/api/taxreport/:year`), jede Summe `GET /api/tax/overview?year=`,
// centgenau. Jahre ohne Vermietung fehlen; die Veränderung zum Vorjahr nur gegen ein gezeigtes Vorjahr.
test('Überschuss über die Jahre: je Jahr die Zahlen der Steuerseite und der Gesamtsicht, Jahre ohne Vermietung und führende Nulljahre fehlen, CSV', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const [haus] = await s.api<Property[]>('/api/properties')
    if (!haus) assert.fail('kein Objekt')
    const garagen = await post<Property>('/api/properties', { name: 'Garagenhof', kind: 'sonstiges', address: '' })
    const wohnung = await post<Property>('/api/properties', { name: 'Wohnung Lindenstraße', kind: 'etw', address: '' })

    const eg = await post<Unit>('/api/units', { propertyId: haus.id, name: 'EG', areaM2: 80, participates: true })
    const mieter = await post<Tenancy>(`/api/tenancies?property=${haus.id}`, {
      unitId: eg.id, tenantName: 'Berger', persons: 1, start: '2023-01-01', end: null, personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2023-01', monthlyCents: 50000 }],
    })
    for (const year of [2023, 2024, 2025]) {
      for (let m = 1; m <= 12; m++) await post(`/api/payments?property=${haus.id}`, { tenancyId: mieter.id, date: `${year}-${String(m).padStart(2, '0')}-03`, amountCents: year === 2025 ? 55000 : 50000 })
    }
    await post(`/api/costItems?property=${haus.id}`, { period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 40_000, key: 'area' })
    await post(`/api/costItems?property=${haus.id}`, { period: '2025-01', category: 'Nicht umlagefähig', description: 'Dachsanierung', amountCents: 900_000, key: 'area', spreadYears: 3 })
    // Wohnung: Werbungskosten 2021 und 2023, dazwischen nichts (2022 fehlt, 2023 ohne Veränderung zum Vorjahr)
    await post<Unit>('/api/units', { propertyId: wohnung.id, name: 'ETW', areaM2: 70, participates: true })
    await post(`/api/costItems?property=${wohnung.id}`, { period: '2021-01', category: 'Nicht umlagefähig', description: 'Malerarbeiten', amountCents: 120_000, key: 'area' })
    await post(`/api/costItems?property=${wohnung.id}`, { period: '2023-01', category: 'Nicht umlagefähig', description: 'Fenster', amountCents: 80_000, key: 'area' })

    // Garagenhof: vermietet 2019 bis 2022, Geld nur 2021. 2019 und 2020 (nur Mietverhältnis, 0 €) fehlen, 2022 bleibt
    const box = await post<Unit>('/api/units', { propertyId: garagen.id, name: 'Box 1', areaM2: 15, participates: true })
    const garage = await post<Tenancy>(`/api/tenancies?property=${garagen.id}`, {
      unitId: box.id, tenantName: 'Kraus', persons: 1, start: '2019-01-01', end: '2022-12-31', personHistory: [],
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2019-01', monthlyCents: 5000 }],
    })
    await post(`/api/payments?property=${garagen.id}`, { tenancyId: garage.id, date: '2021-06-03', amountCents: 10_000 })

    const data = await s.api<SurplusYears>('/api/tax/overview/years')
    const thisYear = new Date().getUTCFullYear()
    assert.equal(data.fromYear, 2020, 'ein Jahr vor der ersten Zahlung oder Kostenposition, nicht ab dem Mietverhältnis 2019')
    assert.equal(data.toYear, thisYear)
    assert.deepEqual(data.properties.map((p) => p.name), [haus.name, 'Garagenhof', 'Wohnung Lindenstraße'])
    const cellsOf = (id: string) => (data.properties.find((p) => p.propertyId === id) ?? assert.fail('Objekt fehlt')).cells
    assert.deepEqual(cellsOf(garagen.id).map((c) => c.year), [2021, 2022], 'führende Jahre ohne Betrag fehlen, ein Nulljahr danach bleibt')
    assert.deepEqual(cellsOf(wohnung.id).map((c) => c.year), [2021, 2023])
    // Haus: Mietverhältnis seit 2023 läuft weiter, also jedes Jahr bis heute
    assert.deepEqual(cellsOf(haus.id).map((c) => c.year), Array.from({ length: thisYear - 2022 }, (_, i) => 2023 + i))
    assert.deepEqual(data.totals.map((t) => t.year), Array.from({ length: thisYear - 2020 }, (_, i) => 2021 + i), 'Summe ab dem ersten Jahr mit Betrag')

    let compared = 0
    for (let year = data.fromYear; year <= thisYear; year++) {
      const overview = await s.api<TaxOverview>(`/api/tax/overview?year=${year}`)
      const total = data.totals.find((t) => t.year === year)
      const amount = (r: (typeof overview.rows)[number]) => r.ok && (r.sums.incomeCents !== 0 || r.sums.deductibleCents !== 0)
      if (year < 2021) {
        // Vor dem ersten Betrag: vermietet, aber 0 € in Einnahmen und Werbungskosten
        assert.ok(!overview.rows.some(amount), `${year}: kein Betrag`)
        if (year >= 2019) assert.ok(overview.rows.some((r) => r.ok && r.hasRental), `${year}: vermietet`)
        assert.equal(total, undefined, `${year}: führendes Nulljahr ohne Summe`)
        for (const row of overview.rows) assert.equal(cellsOf(row.propertyId).find((c) => c.year === year), undefined, `${year} ${row.name}`)
        continue
      }
      if (overview.rows.some((r) => r.ok && r.hasRental)) {
        if (!total) assert.fail(`${year}: Summe fehlt`)
        assert.deepEqual(total.sums, { incomeCents: overview.totals.incomeCents, deductibleCents: overview.totals.deductibleCents, surplusCents: overview.totals.surplusCents }, `${year}: Summe`)
      } else {
        assert.equal(total, undefined, `${year}: ohne Vermietung keine Summe`)
      }
      for (const row of overview.rows) {
        if (!row.ok) assert.fail(row.error)
        const cells = cellsOf(row.propertyId)
        const cell = cells.find((c) => c.year === year)
        if (!row.hasRental) { assert.equal(cell, undefined, `${year} ${row.name}: ohne Vermietung`); continue }
        if (!amount(row) && !cells.some((c) => c.year < year)) { assert.equal(cell, undefined, `${year} ${row.name}: führendes Nulljahr`); continue }
        if (!cell?.ok) assert.fail(`${year} ${row.name}: Zelle fehlt`)
        const page = await s.api<TaxReport>(`/api/taxreport/${year}?property=${row.propertyId}`)
        assert.deepEqual(cell.sums, { incomeCents: page.income.received?.totalCents, deductibleCents: page.expenses.deductibleCents, surplusCents: page.surplusReceivedCents }, `${year} ${row.name}: Seite Steuer`)
        compared++
      }
    }
    assert.ok(compared >= 6, `verglichen: ${compared}`)
    const h2025 = cellsOf(haus.id).find((c) => c.year === 2025)
    if (!h2025?.ok) assert.fail('2025 fehlt')
    // 12 × 550 € Miete; Grundsteuer läuft nur 2024; Dach: Rate 1 von 3
    assert.deepEqual(h2025.sums, { incomeCents: 660_000, deductibleCents: 300_000, surplusCents: 360_000 })

    // CSV für ein Objekt und für alle
    const csvRes = await fetch(`${s.base}/api/tax/overview/years?format=csv&scope=property&property=${haus.id}`)
    assert.equal(csvRes.status, 200)
    assert.match(csvRes.headers.get('content-disposition') ?? '', /attachment/)
    // Dateiname wie die übrigen CSV-Dateien klein mit Bindestrichen (Integrationsdurchsicht 0.28)
    assert.equal(haus.name, '', 'das Objekt der leeren Datenbank hat noch keinen Namen')
    assert.match(csvRes.headers.get('content-disposition') ?? '', /filename="?ueberschuss-je-jahr-objekt\.csv"?$/)
    const etwRes = await fetch(`${s.base}/api/tax/overview/years?format=csv&scope=property&property=${wohnung.id}`)
    assert.match(etwRes.headers.get('content-disposition') ?? '', /filename\*=UTF-8''ueberschuss-je-jahr-Wohnung-Lindenstra%C3%9Fe\.csv/)
    const csv = await csvRes.text()
    const lines = csv.replace(/^\ufeff/, '').trimEnd().split('\r\n')
    assert.equal(lines[0], SURPLUS_CSV_HEADER)
    assert.equal(lines[1], `2023;${haus.name};6000,00;0,00;6000,00;;;`)
    assert.equal(lines[2], `2024;${haus.name};6000,00;400,00;5600,00;-400,00;-6,7;`)
    assert.equal(lines[3], `2025;${haus.name};6600,00;3000,00;3600,00;-2000,00;-35,7;`)
    const allRes = await fetch(`${s.base}/api/tax/overview/years?format=csv&scope=all`)
    assert.match(allRes.headers.get('content-disposition') ?? '', /filename="?ueberschuss-je-jahr-alle-Objekte\.csv"?$/)
    const all = (await allRes.text()).replace(/^\ufeff/, '').trimEnd().split('\r\n')
    assert.equal(all[1], '2021;Alle Objekte;100,00;1200,00;-1100,00;;;', 'beginnt mit dem ersten Betrag')
    assert.equal(all[2], '2022;Alle Objekte;0,00;0,00;0,00;1100,00;100,0;', 'Nulljahr zwischen Beträgen bleibt')
    assert.equal(all[3], '2023;Alle Objekte;6000,00;800,00;5200,00;5200,00;;', 'Vorjahr 0: ohne Prozent')

    for (const bad of ['?format=pdf', '?format=csv&scope=keins', '?format=csv&scope=property']) {
      const res = await fetch(`${s.base}/api/tax/overview/years${bad}`)
      assert.equal(res.status, 400, bad)
    }
    // JSON ist installationsweit: Der Umfang zählt dort nicht (Durchsicht C1)
    for (const ignored of ['?scope=property', '?scope=keins']) {
      const res = await fetch(`${s.base}/api/tax/overview/years${ignored}`)
      assert.equal(res.status, 200, ignored)
      assert.deepEqual(await res.json(), data, ignored)
    }
  } finally {
    s.stop()
  }
})
