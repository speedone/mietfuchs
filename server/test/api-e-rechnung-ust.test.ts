// Enthaltene Umsatzsteuer aus der E-Rechnung (#316, Plan S1-4.3, Spezifikation 15.1 „vorbelegt ohne Rückfrage aus einer
// E-Rechnung“): Der Weg Eingang → Auswertung → Buchung → Position trägt die Steuer der Aufschlüsselung (BG-23) je Zeile mit,
// aber nur im Objekt mit einem Mietverhältnis mit Umsatzsteuer im Zeitraum. Wer keine Umsatzsteuer hat, merkt nichts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AssessmentView, BookingPreview, CostItem, LineDecision, LineFields, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { type ClientSettings, PDF, type UploadBody, jsonOf, postJson, startServer, type Server } from '../testing/api.ts'
import { S7, S19, invoice, line, xmlOf } from '../testing/eInvoiceXml.ts'

const UNREACHABLE = 'http://127.0.0.1:9'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const option = (from: string): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null })

// Hausmeister 2.000,00 netto zu 19 % (2.380,00, darin 380,00) und Wasser 500,00 netto zu 7 % (535,00, darin 35,00).
const RECHNUNG = xmlOf(invoice({
  syntax: 'cii', number: 'R-2026-7', issueDate: '2026-03-14', deliveryDate: '2026-03-10', dueDate: '2026-03-28',
  lines: [line(200000, 'Hausmeisterdienst März', { id: '1', vat: S19 }), line(50000, 'Wasser und Abwasser', { id: '2', vat: S7 })],
}))

async function setUp(s: Server, withVat: boolean): Promise<void> {
  await s.api<ClientSettings>('/api/settings', { method: 'PUT', body: JSON.stringify({ ollamaUrl: UNREACHABLE }) })
  const unit = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 120, participates: true, kind: 'gewerbe' })
  await post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 30000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 200000 }],
    ...(withVat ? { vat: [option('2026-01')] } : {}),
  })
}

async function evaluate(s: Server): Promise<AssessmentView> {
  const fd = new FormData()
  fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'zugferd.pdf')
  fd.append('eInvoiceXml', new Blob([RECHNUNG], { type: 'application/xml' }), 'factur-x.xml')
  const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: fd })
  assert.equal(res.status, 200)
  const body = await jsonOf<UploadBody>(res)
  const a = body.assessment ?? assert.fail(`keine Auswertung: ${JSON.stringify(body)}`)
  assert.equal(a.source, 'e-rechnung')
  return a
}

async function book(s: Server, a: AssessmentView, decisions: LineDecision[]): Promise<BookingPreview> {
  const preview = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan`, { decisions }))
  const res = await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token })
  assert.equal(res.status, 200, JSON.stringify(await res.json()))
  return preview
}

const fieldsOf = (a: AssessmentView, idx: number): LineFields => a.lines.find((l) => l.idx === idx)?.suggestion?.fields ?? assert.fail(`kein Vorschlag zu Zeile ${idx}`)
const items = (s: Server) => s.api<CostItem[]>('/api/costItems')
const byAmount = (list: CostItem[], cents: number): CostItem => list.find((c) => c.amountCents === cents) ?? assert.fail(`keine Position über ${cents}`)

test('E-Rechnung: Eingang, Buchung und Position tragen die enthaltene Umsatzsteuer je Zeile', async () => {
  const s = await startServer()
  try {
    await setUp(s, true)
    const a = await evaluate(s)
    assert.equal(a.inputVatApplies, true)
    assert.deepEqual(a.lines.map((l) => [l.amountCents, l.inputVatCents]), [[238000, 38000], [53500, 3500]])
    const preview = await book(s, a, [{ idx: 0, action: 'create', fields: fieldsOf(a, 0) }, { idx: 1, action: 'create', fields: fieldsOf(a, 1) }])
    assert.ok(preview.notices.some((n) => n.includes('380,00') && n.includes('E-Rechnung')), preview.notices.join(' | '))
    const list = await items(s)
    const caretaker = byAmount(list, 238000)
    assert.equal(caretaker.inputVatCents, 38000)
    assert.deepEqual(caretaker.inputVatByRate, [{ rate: 19, included: false, netCents: 200000, vatCents: 38000 }])
    assert.equal(caretaker.invoiceDate, '2026-03-14')
    assert.equal(byAmount(list, 53500).inputVatCents, 3500)
  } finally {
    s.stop()
  }
})

test('E-Rechnung ohne Mieter mit Umsatzsteuer: Position ohne Angabe wie bisher', async () => {
  const s = await startServer()
  try {
    await setUp(s, false)
    const a = await evaluate(s)
    assert.notEqual(a.inputVatApplies, true)
    const preview = await book(s, a, [{ idx: 0, action: 'create', fields: fieldsOf(a, 0) }])
    assert.ok(!preview.notices.some((n) => n.includes('Umsatzsteuer')), preview.notices.join(' | '))
    const caretaker = byAmount(await items(s), 238000)
    assert.equal(caretaker.inputVatCents ?? null, null)
    assert.equal(caretaker.inputVatByRate ?? null, null)
    assert.equal(caretaker.invoiceDate ?? null, null)
  } finally {
    s.stop()
  }
})

test('E-Rechnung: zwei Zeilen an einer Position ergeben die Summe der Steuer je Satz', async () => {
  const s = await startServer()
  try {
    await setUp(s, true)
    const a = await evaluate(s)
    await book(s, a, [{ idx: 0, action: 'create', fields: fieldsOf(a, 0) }])
    const target = byAmount(await items(s), 238000)
    await book(s, a, [{ idx: 1, action: 'link', costItemId: target.id }])
    const item = (await items(s)).find((c) => c.id === target.id) ?? assert.fail('Position fehlt')
    assert.equal(item.amountCents, 291500)
    assert.equal(item.inputVatCents, 41500)
    assert.deepEqual(item.inputVatByRate, [
      { rate: 7, included: false, netCents: 50000, vatCents: 3500 },
      { rate: 19, included: false, netCents: 200000, vatCents: 38000 },
    ])
  } finally {
    s.stop()
  }
})

test('E-Rechnung: ein berichtigter Betrag übernimmt keine Steuer, eine Steuer von Hand weicht mit Hinweis', async () => {
  const s = await startServer()
  try {
    await setUp(s, true)
    const a = await evaluate(s)
    // Angelegt mit anderem Betrag: Die Steuer der Zeile passt nicht mehr dazu.
    await book(s, a, [{ idx: 1, action: 'create', fields: { ...fieldsOf(a, 1), amountCents: 60000 } }])
    assert.equal(byAmount(await items(s), 60000).inputVatCents ?? null, null)
    // Eine Schätzung mit Steuer von Hand; die Zeile, mit berichtigtem Betrag verknüpft, trägt keine Angabe.
    const estimate = await post<CostItem>(s, '/api/costItems', {
      period: '2026-01', category: 'Hauswart', description: 'Hauswart', amountCents: 300000, key: 'area', inputVatCents: 47899, invoiceDate: '2026-01-05',
    })
    const preview = await book(s, a, [{ idx: 0, action: 'link', costItemId: estimate.id, amountCents: 240000 }])
    assert.ok(preview.notices.some((n) => n.includes('478,99') && n.includes('Umsatzsteuer')), preview.notices.join(' | '))
    const item = (await items(s)).find((c) => c.id === estimate.id) ?? assert.fail('Position fehlt')
    assert.equal(item.amountCents, 240000)
    assert.equal(item.inputVatCents ?? null, null)
    assert.equal(item.inputVatByRate ?? null, null)
  } finally {
    s.stop()
  }
})

// Durchsicht S1-4 (bookingPlan.ts, `known.every`): Kennt nur eine von zwei Zeilen an der Position ihre Steuer (die andere
// mit berichtigtem Betrag verknüpft), steht an der Position keine Summe aus nur einer Zeile, sondern keine Angabe mit Hinweis.
test('E-Rechnung: zwei Zeilen, nur eine mit Steuer: keine halbe Summe an der Position', async () => {
  const s = await startServer()
  try {
    await setUp(s, true)
    const a = await evaluate(s)
    await book(s, a, [{ idx: 0, action: 'create', fields: fieldsOf(a, 0) }])
    const target = byAmount(await items(s), 238000)
    assert.equal(target.inputVatCents, 38000)
    const preview = await book(s, a, [{ idx: 1, action: 'link', costItemId: target.id, amountCents: 60000 }])
    const item = (await items(s)).find((c) => c.id === target.id) ?? assert.fail('Position fehlt')
    assert.equal(item.amountCents, 298000)
    assert.equal(item.inputVatCents ?? null, null)
    assert.equal(item.inputVatByRate ?? null, null)
    assert.ok(preview.notices.some((n) => n.includes('380,00') && n.includes('entfernt')), preview.notices.join(' | '))
  } finally {
    s.stop()
  }
})
