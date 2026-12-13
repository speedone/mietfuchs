// Umstieg brutto erfasster Staffeln (#316, Plan S1-4.4, Spezifikation 15.11): „Umsatzsteuer kommt hinzu“ allein lässt die
// Beträge brutto (`amountsBasis 'gross'`, E21); erst der bestätigte Umstieg (`PUT /api/tenancies/:id/vat-convert`) stellt
// die Stufen ab dem Monat der Option auf netto, in einer Gruppe des Verlaufs. Vorschau mit GET. Abgeschlossene
// Abrechnungen bleiben eingefroren.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MonthVat, RentLedger, Tenancy, TenancyVatStep, Unit } from '../../shared/types.ts'
import { monthSollWithVat } from '../../shared/monthRate.ts'
import { keepAmountsBasis } from '../../shared/vatConvert.ts'
import { vatTreatmentAt } from '../../shared/vat.ts'
import { startServer, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

const step = (from: string, patch: Partial<TenancyVatStep> = {}): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null, ...patch })

async function shop(s: Server, vat: TenancyVatStep[]): Promise<Tenancy> {
  const unit = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 120, participates: true, kind: 'gewerbe' })
  return post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Bäckerei Korn', persons: 1, start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 35700 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 238000 }],
    vat,
  })
}
const tenancyOf = async (s: Server, id: string): Promise<Tenancy> =>
  (await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === id) ?? assert.fail('Mietverhältnis fehlt')

test('Umstieg nicht bestätigt bleibt gespeichert, die Bestätigung stellt um, der Rücksprung zurück', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-01')])
    assert.equal((await tenancyOf(s, t.id)).vat?.[0]?.amountsBasis, 'gross')
    // Vorschau: 238,00 brutto wird 200,00 + 38,00, 357,00 wird 300,00 + 57,00.
    const preview = await s.api<{ rows: { component: string; grossCents: number; netCents: number; vatCents: number; offCents: number }[] }>(`/api/tenancies/${t.id}/vat-convert?from=2026-01`)
    assert.deepEqual(preview.rows.map((r) => [r.component, r.grossCents, r.netCents, r.vatCents, r.offCents]), [
      ['baseRents', 238000, 200000, 38000, 0],
      ['prepayments', 35700, 30000, 5700, 0],
    ])
    const before = (await journalOf(s, '?limit=50')).length
    const res = await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })
    assert.equal(res.status, 200)
    const after = await tenancyOf(s, t.id)
    assert.equal(after.vat?.[0]?.amountsBasis, 'net')
    assert.deepEqual(after.baseRents.map((r) => [r.from, r.monthlyCents]), [['2026-01', 200000]])
    assert.deepEqual(after.prepayments.map((r) => [r.from, r.monthlyCents]), [['2026-01', 30000]])
    assert.equal((await journalOf(s, '?limit=50')).length, before + 1)
    const group = await newest(s)
    assert.equal(group.description, 'Beträge auf netto umgestellt')
    // Ein zweites Mal gibt es nichts umzustellen.
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })).status, 409)
    await revert(s, group.id)
    const back = await tenancyOf(s, t.id)
    assert.equal(back.vat?.[0]?.amountsBasis, 'gross')
    assert.deepEqual(back.baseRents.map((r) => [r.from, r.monthlyCents]), [['2026-01', 238000]])
  } finally {
    s.stop()
  }
})

test('Umstieg ab einem Monat mitten in der Stufe teilt sie, nach dem Ende der Option gilt der alte Betrag', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-07'), step('2027-01', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-07' })).status, 200)
    const after = await tenancyOf(s, t.id)
    assert.deepEqual(after.baseRents.map((r) => [r.from, r.monthlyCents]), [['2026-01', 238000], ['2026-07', 200000], ['2027-01', 238000]])
    assert.deepEqual(after.prepayments.map((r) => [r.from, r.monthlyCents]), [['2026-01', 35700], ['2026-07', 30000], ['2027-01', 35700]])
    assert.deepEqual(after.vat?.map((v) => v.amountsBasis), ['net', 'gross'])
  } finally {
    s.stop()
  }
})

test('Umstieg: unbekannte Stufe oder ohne Zuschlag wird abgelehnt', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-01', { onTop: 'no' })])
    const res = await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })
    assert.equal(res.status, 409)
    assert.match(String((await res.json() as { error?: string }).error), /nichts umzustellen/)
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: 'Juli' })).status, 400)
    assert.equal((await send(s, 'PUT', '/api/tenancies/gibt-es-nicht/vat-convert', { from: '2026-01' })).status, 404)
  } finally {
    s.stop()
  }
})

test('Umstieg: eine abgeschlossene Abrechnung bleibt eingefroren', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-01')])
    // Ohne enthaltene Umsatzsteuer (eigener Hauswart); ohne Angabe sperrte `vat.input-unknown` den Abschluss (S1-6a.3).
    await post(s, '/api/costItems', { period: '2026-01', category: 'Hauswart', description: 'Hauswart', amountCents: 120000, key: 'area', inputVatCents: 0 })
    assert.equal((await send(s, 'POST', '/api/settlement/2026-01/close', { despiteWarnings: true })).status, 201)
    // Der eingefrorene Stand bleibt. `deviation` vergleicht mit der heutigen Rechnung: Das Soll der Vorauszahlung ist vor
    // und nach dem Umstieg gleich (S1-5), aber die Steuer auf die Kosten kommt jetzt hinzu (vorher „enthalten“, E21):
    // 1.200,00 × 19 % = 228,00 mehr für den Mieter. Genau diese Abweichung und keine andere.
    const frozenOf = async () => {
      const { deviation, ...rest } = await (await send(s, 'GET', '/api/settlement/2026-01')).json() as Record<string, unknown> & { deviation: { deviations: { differenceCents: number }[] } }
      return { rest, deviations: deviation.deviations.map((d) => d.differenceCents) }
    }
    const frozen = await frozenOf()
    assert.deepEqual(frozen.deviations, [])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })).status, 200)
    const after = await frozenOf()
    assert.deepEqual(after.rest, frozen.rest)
    assert.deepEqual(after.deviations, [-22800])
  } finally {
    s.stop()
  }
})

test('ohne Bestätigung brutto enthalten: das Soll ist vor und nach dem Umstieg gleich, wenn die Rundung aufgeht', () => {
  const t = { start: '2026-01-01', end: null, baseRents: [{ from: '2026-01', monthlyCents: 238000 }], prepayments: [{ from: '2026-01', monthlyCents: 35700 }] }
  const month = (basis: 'gross' | 'net'): MonthVat => vatTreatmentAt({ vat: [step('2026-01', { amountsBasis: basis })] }, 'gewerbe', 'regular', '2026-03')
  assert.equal(month('gross').onTop, 'no', 'nicht bestätigt: die Steuer steckt im Betrag')
  const before = monthSollWithVat(t, '2026-03', month('gross'))
  const after = monthSollWithVat({ ...t, baseRents: [{ from: '2026-01', monthlyCents: 200000 }], prepayments: [{ from: '2026-01', monthlyCents: 30000 }] }, '2026-03', month('net'))
  assert.deepEqual(after.gross, before.gross)
  assert.equal(after.vat.baseRent, 38000)
})

// Durchsicht S1-4: `amountsBasis 'net'` setzt nur der bestätigte Umstieg, und nur für die Monate, die er umgestellt hat.
// Ein gewöhnliches Speichern, das die Option vorzieht, erklärte sonst brutto erfasste Monate zu netto.
test('netto nur aus dem Umstieg: die Option vorgezogen trägt brutto, sonst lehnt der Server ab', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-07')])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-07' })).status, 200)
    const converted = await tenancyOf(s, t.id)
    // Vorgezogen auf 2026-01, mit netto: abgelehnt, nichts geschrieben.
    const moved = await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: [step('2026-01', { amountsBasis: 'net' })] })
    assert.equal(moved.status, 400)
    assert.match(String((await moved.json() as { error?: string }).error), /umgestellt/)
    assert.deepEqual((await tenancyOf(s, t.id)).vat, converted.vat)
    // Ein neues Mietverhältnis mit netto ebenso.
    const unit = await post<Unit>(s, '/api/units', { name: 'Büro', areaM2: 40, participates: true, kind: 'gewerbe' })
    const fresh = await send(s, 'POST', '/api/tenancies', { unitId: unit.id, tenantName: 'Kanzlei', persons: 1, start: '2026-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], vat: [step('2026-01', { amountsBasis: 'net' })] })
    assert.equal(fresh.status, 400)
    // Brutto für die vorgezogenen Monate, netto ab dem Umstieg: angenommen. Unverändertes Speichern auch.
    const ok = await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: [step('2026-01'), step('2026-07', { amountsBasis: 'net' })] })
    assert.equal(ok.status, 200)
    assert.deepEqual((await tenancyOf(s, t.id)).vat?.map((v) => [v.from, v.amountsBasis]), [['2026-01', 'gross'], ['2026-07', 'net']])
    // Netto heißt je Monat, was der Umstieg umgestellt hat: Ein Ende danach darf netto tragen (die Beträge sind dort netto).
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: [step('2026-01'), step('2026-07', { amountsBasis: 'net' }), step('2027-01', { treatment: 'exempt', onTop: 'no', amountsBasis: 'net', endReason: 'contractEnd' })] })).status, 200)
    // Ein Umstieg, der vor einem schon gespeicherten Ende aufhört, lässt die Monate danach brutto: Dort ist netto falsch.
    const ended = await shop(s, [step('2026-07'), step('2027-01', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${ended.id}/vat-convert`, { from: '2026-07' })).status, 200)
    assert.equal((await send(s, 'PUT', `/api/tenancies/${ended.id}`, { vat: [step('2026-07', { amountsBasis: 'net' })] })).status, 400)
    assert.equal((await send(s, 'PUT', `/api/tenancies/${ended.id}`, { vat: [step('2026-07', { amountsBasis: 'net' }), step('2027-01', { treatment: 'exempt', onTop: 'no', amountsBasis: 'net', endReason: 'contractEnd' })] })).status, 400)
  } finally {
    s.stop()
  }
})

// Plan S1-4.4, Review Focus 1: Der Umstieg ändert, wie die Beträge erfasst sind, nicht, was der Mieter schuldet. Vor und
// nach dem Umstieg zeigt das Mietkonto je Monat dasselbe Soll, Gezahlte und Offene. Rot, bis das Mietkonto die Steuer der
// Monate kennt (`vatMonths`, S1-5): bis dahin sieht es nur die Nettobeträge.
test('Umstieg der Staffeln lässt Salden des Mietkontos gleich', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-01')])
    // Volle Zahlungen im Januar und Februar, im März ein Teil, April offen.
    for (const [date, amountCents] of [['2026-01-03', 273700], ['2026-02-03', 273700], ['2026-03-03', 100000]] as const) {
      await post(s, '/api/payments', { tenancyId: t.id, date, amountCents })
    }
    const balances = async () => {
      const ledger = await s.api<RentLedger>('/api/rentledger/2026')
      const row = ledger.rows.find((r) => r.tenancyId === t.id) ?? assert.fail('Zeile des Mietkontos fehlt')
      return row.months.map((m) => [m.month, m.sollCents, m.paidCents, m.openPrepaymentCents + m.openRentCents, m.status])
    }
    const before = await balances()
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })).status, 200)
    assert.deepEqual(await balances(), before)
  } finally {
    s.stop()
  }
})

// Durchsicht S1-4: Umgestellt wird nur, wo die Option im Monat gilt (`vatTreatmentAt`). Die Vorschau nennt die übrigen
// Monate mit Grund; gilt sie in keinem Monat der Stufe, antwortet der Server 409 mit Satz.
test('Umstieg: Antwort „Nein“ für 2027 stellt 2027 nicht um', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-07')])
    await s.api(`/api/tenancies/${t.id}`, { method: 'PUT', body: JSON.stringify({ vatConfirmations: [{ year: 2027, answer: 'no', confirmedOn: '2027-01-05' }] }) })
    const preview = await s.api<{ from: string; until: string | null; skipped: { from: string; until: string | null; reason: string }[] }>(`/api/tenancies/${t.id}/vat-convert?from=2026-07`)
    assert.deepEqual([preview.from, preview.until, preview.skipped], ['2026-07', '2027-01', [{ from: '2027-01', until: null, reason: 'option-refused' }]])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-07' })).status, 200)
    const after = await tenancyOf(s, t.id)
    assert.deepEqual(after.baseRents.map((r) => [r.from, r.monthlyCents]), [['2026-01', 238000], ['2026-07', 200000], ['2027-01', 238000]])
    assert.deepEqual(after.vat?.map((v) => [v.from, v.treatment, v.amountsBasis]), [['2026-07', 'opted', 'net'], ['2027-01', 'opted', 'gross']])
  } finally {
    s.stop()
  }
})

test('Umstieg: Einheit ohne Art, nichts umstellbar: 409 mit Grund, nichts geschrieben', async () => {
  const s = await startServer()
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'Raum', areaM2: 30, participates: true })
    const t = await post<Tenancy>(s, '/api/tenancies', {
      unitId: unit.id, tenantName: 'Atelier', persons: 1, start: '2026-01-01', end: null,
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 119000 }], vat: [step('2026-01')],
    })
    for (const method of ['GET', 'PUT'] as const) {
      const res = method === 'GET' ? await send(s, 'GET', `/api/tenancies/${t.id}/vat-convert?from=2026-01`) : await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })
      assert.equal(res.status, 409, method)
      assert.match(String((await res.json() as { error?: string }).error), /nicht als Gewerbe eingetragen/)
    }
    assert.deepEqual((await tenancyOf(s, t.id)).baseRents.map((r) => r.monthlyCents), [119000])
  } finally {
    s.stop()
  }
})

// Übergabe aus S1-4, bekannte Lücke: Wird das Ende der Option nach einem Umstieg vorgezogen und später entfernt, blieb die
// Option „netto“ auch für Monate, deren Staffel wieder brutto ist. Seit S1-5 liest das Soll die Grundlage: 2.380,00 brutto
// bekäme 19 % obendrauf. Das Formular teilt deshalb auch das Ende der Option an der Grenze der gespeicherten Grundlage
// (`keepAmountsBasis`), und der Server lehnt das Entfernen ohne diese Grenze ab.
test('Ende der Option vorgezogen und entfernt: Monate mit brutto erfassten Beträgen bekommen keine Steuer obendrauf', async () => {
  const s = await startServer()
  try {
    const t = await shop(s, [step('2026-07'), step('2027-01', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-07' })).status, 200)
    const stored = async () => (await tenancyOf(s, t.id)).vat ?? []
    const end = step('2026-10', { treatment: 'exempt', onTop: 'no', endReason: 'contractEnd' })
    const moved = keepAmountsBasis(await stored(), [step('2026-07'), end])
    assert.deepEqual(moved.map((v) => [v.from, v.treatment, v.amountsBasis]), [['2026-07', 'opted', 'net'], ['2026-10', 'exempt', 'net'], ['2027-01', 'exempt', 'gross']])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: moved })).status, 200)
    // Ohne die Grenze (ein Aufruf von außen): abgelehnt.
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: [step('2026-07', { amountsBasis: 'net' })] })).status, 400)
    const removed = keepAmountsBasis(await stored(), [step('2026-07')])
    assert.deepEqual(removed.map((v) => [v.from, v.amountsBasis]), [['2026-07', 'net'], ['2027-01', 'gross']])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}`, { vat: removed })).status, 200)
    const ledger = await s.api<RentLedger>('/api/rentledger/2027')
    const row = ledger.rows.find((r) => r.tenancyId === t.id) ?? assert.fail('Zeile fehlt')
    // 2.380,00 + 357,00 brutto erfasst, die Steuer steckt darin.
    assert.equal(row.months[2]?.sollCents, 238000 + 35700)
  } finally {
    s.stop()
  }
})

// Praxistest 0.22: Wer die Option zum ersten Mal einträgt, sagt im Formular, ob die Beträge netto oder brutto stehen. Mit
// „netto“ schickt das Formular `vatEnteredNet: true`; der Server nimmt netto dann an, aber nur ohne gespeicherte Option
// und nur für Monate mit Option. Ohne die Erklärung bleibt es bei der Ablehnung (oben).
test('netto beim ersten Eintragen der Option: mit Erklärung angenommen, mit gespeicherter Option nicht', async () => {
  const s = await startServer()
  try {
    const unit = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' })
    const base = { unitId: unit.id, tenantName: 'Bäckerei Krume', persons: 1, start: '2026-01-01', end: null, prepayments: [{ from: '2026-01', monthlyCents: 38000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 145000 }] }
    const created = await send(s, 'POST', '/api/tenancies', { ...base, vat: [step('2026-01', { amountsBasis: 'net' })], vatEnteredNet: true })
    assert.equal(created.status, 201)
    const t = await created.json() as Tenancy
    assert.deepEqual(t.vat?.map((v) => [v.from, v.amountsBasis]), [['2026-01', 'net']])
    assert.deepEqual(t.baseRents.map((r) => r.monthlyCents), [145000])
    assert.equal('vatEnteredNet' in t, false)
    // Ein Ende der Option darf die Erklärung nicht netto machen; nur Monate mit Option.
    const exemptNet = await send(s, 'POST', '/api/tenancies', { ...base, tenantName: 'Zwei', vat: [step('2026-01', { amountsBasis: 'net' }), step('2027-01', { treatment: 'exempt', onTop: 'no', amountsBasis: 'net', endReason: 'contractEnd' })], vatEnteredNet: true })
    assert.equal(exemptNet.status, 400)
    // Mit gespeicherter Option (brutto) gilt der Umstieg mit Vorschau, auch mit Erklärung.
    const stored = await shop(s, [step('2026-01')])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${stored.id}`, { vat: [step('2026-01', { amountsBasis: 'net' })], vatEnteredNet: true })).status, 400)
    // Bestehendes Mietverhältnis ohne Option: die Option zum ersten Mal mit „netto“.
    const plain = await post<Tenancy>(s, '/api/tenancies', { ...base, tenantName: 'Drei' })
    const opted = await send(s, 'PUT', `/api/tenancies/${plain.id}`, { vat: [step('2026-07', { amountsBasis: 'net' })], vatEnteredNet: true })
    assert.equal(opted.status, 200)
  } finally {
    s.stop()
  }
})

// Durchsicht fix/praxis-ui M1: Wird der Beginn einer gespeicherten Option vorgezogen, fragt das Formular für die neuen Monate
// erneut netto oder brutto. Mit Erklärung nimmt der Server netto für Monate vor der frühesten gespeicherten Option an, und
// nur dafür: Ab dem gespeicherten Beginn bleibt es beim Umstieg mit Vorschau.
test('M1: vorgezogener Beginn mit „netto“: neue Monate angenommen, gespeicherte brutto-Monate nicht', async () => {
  const s = await startServer()
  try {
    const stored = await shop(s, [step('2025-01')])
    // Vorziehen auf 07.2024, neue Monate netto, ab 2025-01 brutto wie gespeichert: angenommen.
    const early = await send(s, 'PUT', `/api/tenancies/${stored.id}`, { vat: [step('2024-07', { amountsBasis: 'net' }), step('2025-01')], vatEnteredNet: true })
    assert.equal(early.status, 200, await early.clone().text())
    const t = await early.json() as Tenancy
    assert.deepEqual(t.vat?.map((v) => [v.from, v.amountsBasis]), [['2024-07', 'net'], ['2025-01', 'gross']])
    // Netto auch für die gespeicherten Monate ab 2025-01: abgelehnt, das ist der Umstieg.
    const stored2 = await shop(s, [step('2025-01')])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${stored2.id}`, { vat: [step('2024-07', { amountsBasis: 'net' })], vatEnteredNet: true })).status, 400)
    // Ohne Erklärung bleibt das Vorziehen mit netto abgelehnt.
    const stored3 = await shop(s, [step('2025-01')])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${stored3.id}`, { vat: [step('2024-07', { amountsBasis: 'net' }), step('2025-01')] })).status, 400)
  } finally {
    s.stop()
  }
})

// #890: Ein Stellplatz mit Umsatzsteuer (Stufe `parking`), dessen Miete brutto erfasst ist, wird wie die Option umgestellt.
test('#890: Stellplatz mit Umsatzsteuer, brutto erfasst: Umstieg auf netto wie bei der Option', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ vatStatus: [{ from: '2020-01-01', status: 'regular' }] }) })
    const unit = await post<Unit>(s, '/api/units', { name: 'Stellplatz 4', areaM2: 0, participates: false, kind: 'stellplatz' })
    const t = await post<Tenancy>(s, '/api/tenancies', {
      unitId: unit.id, tenantName: 'Nachbar Lenz', persons: 1, start: '2026-01-01', end: null,
      prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 5950 }], vat: [step('2026-01', { treatment: 'parking' })],
    })
    const preview = await s.api<{ rows: { component: string; grossCents: number; netCents: number; vatCents: number }[] }>(`/api/tenancies/${t.id}/vat-convert?from=2026-01`)
    assert.deepEqual(preview.rows.map((r) => [r.component, r.grossCents, r.netCents, r.vatCents]), [['baseRents', 5950, 5000, 950]])
    assert.equal((await send(s, 'PUT', `/api/tenancies/${t.id}/vat-convert`, { from: '2026-01' })).status, 200)
    const after = await tenancyOf(s, t.id)
    assert.deepEqual(after.baseRents.map((r) => r.monthlyCents), [5000])
    assert.deepEqual(after.vat?.map((v) => [v.treatment, v.amountsBasis]), [['parking', 'net']])
    const ledger = await s.api<RentLedger>('/api/rentledger/2026')
    assert.equal(ledger.rows[0]?.months[0]?.sollCents, 5950, 'der Mieter schuldet dasselbe')
  } finally {
    s.stop()
  }
})
