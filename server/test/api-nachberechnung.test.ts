// Vorbehalt je Kostenart beim Abschließen und Nachberechnung dazu (#1021) über die Routen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { BookingPreview, CostItem, DepositStatementInfo, LineDecision, Payment, Settlement, SettlementClaims, SupplementPreview, SupplementsAnswer, UpcomingDeadlines } from '../../shared/types.ts'
import { assessmentOf, errorFrom, evaluate, postJson, putJson, restore, withEnv, withOllama, type Server } from '../testing/api.ts'
import { bearer, createKey } from '../testing/apiV1.ts'
import { house, json, ok, post } from '../testing/dispatchHouse.ts'

const settlement = (s: Server) => s.api<Settlement>('/api/settlement/2025')
const without = (s: Settlement) => {
  const { closed: _c, deviation: _d, reservations: _r, letters, ...rest } = s
  return { ...rest, letters: Object.fromEntries(Object.entries(letters ?? {}).map(([id, l]) => { const { reservation: _x, ...x } = l; return [id, x] })) }
}

test('#1021: Der Vorbehalt friert im Stand und in jedem Anschreiben ein; alles andere bleibt gleich', () => withEnv({ NKA_TEST_TODAY: '2026-03-01' }, async (s) => {
  await house(s)
  assert.match(await errorFrom(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Nicht umlagefähig'] })), /nicht umlagefähig/)
  assert.equal((await json(s, 'POST', '/api/settlement/2025/close', { reservations: 'Grundsteuer' })).status, 400)
  // Ohne Vorbehalt kein Feld
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: [] }), 201)
  const plain = await settlement(s)
  assert.equal(plain.reservations, undefined)
  assert.ok(Object.values(plain.letters ?? {}).every((l) => !('reservation' in l)))
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))

  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Müllabfuhr', 'Grundsteuer', 'Müllabfuhr'] }), 201)
  const reserved = await settlement(s)
  assert.deepEqual(reserved.reservations, ['Grundsteuer', 'Müllabfuhr'])
  const texts = Object.values(reserved.letters ?? {}).map((l) => l.reservation)
  assert.equal(texts.length, 2)
  assert.ok(texts.every((t) => t?.includes('„Grundsteuer“ und „Müllabfuhr“')))
  assert.deepEqual(without(reserved), without(plain))
}))

const URL_ = '/api/settlement/2025/supplements'
const taxItem = async (s: Server) => (await s.api<CostItem[]>('/api/costItems')).find((c) => c.category === 'Grundsteuer' && c.period === '2025-01') ?? assert.fail('keine Grundsteuer')
const raiseTax = async (s: Server, amountCents: number) => { const item = await taxItem(s); await ok(await json(s, 'PUT', `/api/costItems/${item.id}`, { ...item, amountCents })) }
const preview = async (s: Server, body: object) => {
  const res = await json(s, 'POST', `${URL_}/preview`, body)
  await ok(res)
  return await res.json() as SupplementPreview
}

test('#1021: Nachberechnung aus dem Unterschied, eingefroren, mit Schreiben; Abrechnung unverändert', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  const { a, b } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  const original = await settlement(s)
  assert.deepEqual((await s.api<SupplementsAnswer>(URL_)).open, ['Grundsteuer'])

  // Noch nichts geändert: Vorschau mit Hinweis
  assert.match((await preview(s, { categories: ['Grundsteuer'] })).notes.join(' '), /hat sich seit dem Abschluss nichts geändert/)
  await raiseTax(s, 230001)
  assert.match(await errorFrom(await json(s, 'POST', `${URL_}/preview`, { categories: ['Müllabfuhr'] })), /nicht mit Vorbehalt für „Müllabfuhr“/)
  const p = await preview(s, { categories: ['Grundsteuer'] })
  assert.equal(p.lateCents, 0)
  assert.equal(p.stand.statements.reduce((x, st) => x + st.balanceCents, 0), -30001)
  assert.match(await errorFrom(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token: 'alt' })), /inzwischen geändert/)
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token: p.token }), 201)

  const { supplements, open } = await s.api<SupplementsAnswer>(URL_)
  assert.deepEqual(open, [])
  for (const key of Object.keys(p.stand) as (keyof typeof p.stand)[]) assert.deepEqual(supplements[0]?.stand[key], p.stand[key])
  // Abrechnung + Nachberechnung = heutige vollständige Abrechnung, keine Abweichung mehr
  const after = await settlement(s)
  const { deviation, ...rest } = after
  const { deviation: _d, ...originalRest } = original
  assert.deepEqual(rest, originalRest)
  assert.deepEqual(deviation?.deviations, [])
  const adler = supplements[0]?.stand.statements.find((x) => x.tenancyId === a.id) ?? assert.fail()
  assert.equal(adler.balanceCents, -15001 + (supplements[0]?.stand.statements.find((x) => x.tenancyId === b.id)?.balanceCents === -15001 ? 1 : 0))
  const letter = supplements[0]?.stand.letters[a.id] ?? assert.fail()
  assert.match(letter.intro, /^in der Betriebskostenabrechnung 2025, versandt am 01\.03\.2026, blieb die Abrechnung der Kostenart „Grundsteuer“ vorbehalten\./)
  assert.match(letter.result, /Nachzahlung von 150,0[01].€\. Bitte überweisen/)

  // Wieder öffnen gesperrt, solange es sie gibt; versendet nicht löschbar
  assert.match(await errorFrom(await json(s, 'DELETE', '/api/settlement/2025/close')), /Nachberechnung/)
  const url = `${URL_}/${supplements[0]?.id}`
  assert.match(await errorFrom(await json(s, 'PUT', url, { sentAt: '2027-01-01' })), /nach heute/)
  await ok(await json(s, 'PUT', url, { sentAt: '2026-06-01' }))
  assert.match(await errorFrom(await json(s, 'DELETE', url)), /als versendet eingetragen/)

  // Eine zweite rechnet auf der ersten weiter
  await raiseTax(s, 210001)
  const second = await preview(s, { categories: ['Grundsteuer'] })
  assert.equal(second.stand.statements.reduce((x, st) => x + st.balanceCents, 0), 20000)
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token: second.token }), 201)
  assert.match(await errorFrom(await json(s, 'DELETE', url)), /letzte Nachberechnung|versendet/)
  assert.deepEqual((await settlement(s)).deviation?.deviations, [])
  const list = (await s.api<SupplementsAnswer>(URL_)).supplements
  await ok(await json(s, 'DELETE', `${URL_}/${list[1]?.id}`))
  await ok(await json(s, 'PUT', url, { sentAt: null }))
  await ok(await json(s, 'DELETE', url))
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
}))

test('#1021: Nach der Frist nur Guthaben, außer binnen drei Monaten nach Eingang oder ausdrücklich gefordert', () => withEnv({ NKA_TEST_TODAY: '2027-05-10' }, async (s) => {
  const { a } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  await raiseTax(s, 240000)
  const categories = ['Grundsteuer']
  const late = await preview(s, { categories })
  assert.equal(late.lateCents, 40000)
  assert.deepEqual(late.stand.statements.map((x) => [x.balanceCents, x.rows.length, x.withheld?.cents]), [[0, 0, 20000], [0, 0, 20000]])
  assert.match(late.stand.letters[a.id]?.after.join(' ') ?? '', /„Grundsteuer“ wird nichts nachgefordert/)
  const claimed = await preview(s, { categories, claimLate: true })
  assert.deepEqual([claimed.lateCents, claimed.stand.statements.map((x) => x.balanceCents)], [40000, [-20000, -20000]])
  // Eingang am 10.02.2027: bis 10.05.2027 (heute) rechtzeitig, mit Begründung im Schreiben
  const inTime = await preview(s, { categories, receivedOn: '2027-02-10' })
  assert.deepEqual([inTime.stand.limit, inTime.lateCents, inTime.stand.statements.map((x) => x.balanceCents)], ['2027-05-10', 0, [-20000, -20000]])
  assert.match(inTime.stand.letters[a.id]?.intro ?? '', /§ 556 Abs\. 3 Satz 3 BGB/)
  assert.equal((await preview(s, { categories, receivedOn: '2027-02-09' })).lateCents, 40000)
  // Eingang noch vor Ablauf der Frist (hier 31.12.2026): keine drei Monate, und das Schreiben behauptet nichts Falsches
  for (const receivedOn of ['2026-12-01', '2026-12-31']) {
    const before = await preview(s, { categories, receivedOn })
    assert.deepEqual([before.stand.limit, before.lateCents, before.stand.statements.map((x) => x.balanceCents)], ['2026-12-31', 40000, [0, 0]], receivedOn)
    const anyway = await preview(s, { categories, receivedOn, claimLate: true })
    assert.deepEqual(anyway.stand.statements.map((x) => x.balanceCents), [-20000, -20000])
    assert.doesNotMatch(anyway.stand.letters[a.id]?.intro ?? '', /lagen vorher nicht vor/)
  }
  // Ein niedrigerer Bescheid ergibt auch nach der Frist ein Guthaben
  await raiseTax(s, 180000)
  const credit = await preview(s, { categories })
  assert.deepEqual([credit.lateCents, credit.stand.statements.map((x) => x.balanceCents)], [0, [10000, 10000]])
}))

// M1 der Nachprüfung (BGH VIII ZR 190/06, Rn. 13): Eine neue Position senkt das Guthaben aus einer entfallenen nur, wenn der
// Vermieter bestätigt, dass sie dieselbe Leistung betrifft.
test('#1021: Nach der Frist zählt eine neue Position gegen eine entfallene nur mit bestätigter Zuordnung', () => withEnv({ NKA_TEST_TODAY: '2027-02-01' }, async (s) => {
  const { a } = await house(s)
  const category = 'Sach- und Haftpflichtversicherung'
  const add = async (description: string, amountCents: number, of = category) => {
    const res = await json(s, 'POST', '/api/costItems', { period: '2025-01', category: of, description, amountCents, key: 'area' })
    await ok(res, 201)
    return (await res.json() as CostItem).id
  }
  await add('Gebäudeversicherung', 100000)
  const twice = await add('Gebäudeversicherung (doppelt gebucht)', 100000)
  const estimate = await add('Müll geschätzt', 20000, 'Müllabfuhr')
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: [category, 'Müllabfuhr'], sentAt: '2026-03-01' }), 201)
  await ok(await json(s, 'DELETE', `/api/costItems/${twice}`))
  const liability = await add('Haftpflicht', 40000)
  const both = { categories: [category] }
  const p = await preview(s, both)
  assert.deepEqual(p.stand.statements.map((x) => [x.balanceCents, x.withheld?.cents]), [[50000, 20000], [50000, 20000]], 'volles Guthaben, die Haftpflicht bleibt zurück')
  assert.equal(p.lateCents, 40000)
  assert.deepEqual(p.replacements, [{ costItemId: liability, category, description: 'Haftpflicht', totalCents: 40000, options: [{ costItemId: twice, description: 'Gebäudeversicherung (doppelt gebucht)', totalCents: 100000, lessCents: 40000 }] }], 'andere Bezeichnung: kein Vorschlag, aber die Folge der Zuordnung')
  assert.match(p.stand.letters[a.id]?.after.join(' ') ?? '', /„Sach- und Haftpflichtversicherung“ wird darüber hinaus nichts nachgefordert/)
  // Bestätigt zählt der Unterschied, und angelegt wird genau das
  const replaces = { [liability]: twice }
  const confirmed = await preview(s, { ...both, replaces })
  assert.equal(confirmed.replacements?.[0]?.options[0]?.lessCents, 40000, 'auch bestätigt dieselbe Folge')
  assert.deepEqual([confirmed.lateCents, confirmed.stand.statements.map((x) => [x.balanceCents, x.withheld])], [0, [[30000, undefined], [30000, undefined]]])
  assert.match(await errorFrom(await json(s, 'POST', URL_, { ...both, token: confirmed.token })), /inzwischen geändert/)
  assert.match(await errorFrom(await json(s, 'POST', `${URL_}/preview`, { ...both, replaces: [1] })), /Zuordnung/)

  // Schätzung 200 € durch den Bescheid 260 € ersetzt, zusammen mit einer entfallenen Doppelbuchung derselben Kostenart
  await ok(await json(s, 'DELETE', `/api/costItems/${estimate}`))
  const notice = await add('Müllbescheid', 26000, 'Müllabfuhr')
  const waste = await preview(s, { categories: ['Müllabfuhr'] })
  assert.deepEqual([waste.lateCents, waste.stand.statements.map((x) => x.balanceCents)], [26000, [10000, 10000]])
  // Dieselbe Leistung: 60 € mehr, nicht gefordert, kein Guthaben
  const higher = await preview(s, { categories: ['Müllabfuhr'], replaces: { [notice]: estimate } })
  assert.deepEqual([higher.lateCents, higher.stand.statements.map((x) => x.balanceCents)], [6000, [0, 0]])
  // Eine Zuordnung über Kostenarten hinweg oder zu einer Position, die es noch gibt, zählt nicht
  const wrong = await preview(s, { categories: [category, 'Müllabfuhr'], replaces: { [notice]: twice, [liability]: estimate } })
  assert.equal(wrong.lateCents, 66000)
}))

test('#1021: Schätzung, Bescheid und entfernte Doppelbuchung derselben Kostenart nach der Frist', () => withEnv({ NKA_TEST_TODAY: '2027-02-01' }, async (s) => {
  await house(s)
  const add = async (description: string, amountCents: number) => {
    const res = await json(s, 'POST', '/api/costItems', { period: '2025-01', category: 'Müllabfuhr', description, amountCents, key: 'area' })
    await ok(res, 201)
    return (await res.json() as CostItem).id
  }
  const [estimate, twice] = [await add('Schätzung', 20000), await add('Doppelt gebucht', 100000)]
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Müllabfuhr'], sentAt: '2026-03-01' }), 201)
  for (const id of [estimate, twice]) await ok(await json(s, 'DELETE', `/api/costItems/${id}`))
  const notice = await add('Bescheid', 26000)
  const categories = ['Müllabfuhr']
  const open = await preview(s, { categories })
  assert.deepEqual([open.lateCents, open.stand.statements.map((x) => x.balanceCents)], [26000, [60000, 60000]])
  assert.deepEqual(open.replacements?.map((r) => [r.costItemId, r.options.length, r.suggested]), [[notice, 2, undefined]], 'keine Bezeichnung passt: kein Vorschlag')
  assert.deepEqual(open.replacements?.[0]?.options.map((o) => [o.costItemId, o.lessCents]), [[estimate, 20000], [twice, 26000]])
  const assigned = await preview(s, { categories, replaces: { [notice]: estimate } })
  assert.deepEqual([assigned.lateCents, assigned.stand.statements.map((x) => x.balanceCents)], [6000, [50000, 50000]], 'die Doppelbuchung bleibt volles Guthaben')
}))

test('#1021: Ein gewechselter Umlageschlüssel steht mit beiden Schlüsseln da, das Schreiben behauptet nicht denselben', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  const { a } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'] }), 201)
  await raiseTax(s, 230000)
  assert.match((await preview(s, { categories: ['Grundsteuer'] })).stand.letters[a.id]?.intro ?? '', /nach demselben Umlageschlüssel/)
  await ok(await json(s, 'PUT', `/api/costItems/${(await taxItem(s)).id}`, { ...await taxItem(s), key: 'units' }))
  const p = await preview(s, { categories: ['Grundsteuer'] })
  const row = p.stand.statements[0]?.rows[0] ?? assert.fail()
  assert.ok(row.beforeKeyLabel && row.beforeKeyLabel !== row.keyLabel, JSON.stringify(row))
  assert.doesNotMatch(p.stand.letters[a.id]?.intro ?? '', /demselben Umlageschlüssel/)
}))

test('#1021: Im Verlauf steht die Nachberechnung mit Zeitraum; zurücknehmen lässt sie sich dort nicht', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'] }), 201)
  await raiseTax(s, 230000)
  const { token } = await preview(s, { categories: ['Grundsteuer'] })
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token }), 201)
  const [entry] = await s.api<{ id: number; title: string }[]>('/api/journal')
  assert.equal(entry?.title, 'Nachberechnung angelegt: 2025')
  const res = await json(s, 'POST', `/api/journal/${entry?.id}/revert/preview`, { mode: 'including' })
  assert.match(await res.text(), /legt eine Nachberechnung an.*Eine Nachberechnung ist eingefroren/s)
}))

test('#1021: Offener Posten, Zahlung, Fristen, Kaution, Schnittstelle und Backup', () => withEnv({ NKA_TEST_TODAY: '2026-11-01' }, async (s) => {
  const { a, b, propertyId } = await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  const deadlines = async () => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.flatMap((i) => (i.kind === 'reservation' || (i.kind === 'objection' && i.supplement) ? [i] : []))
  assert.deepEqual((await deadlines()).map((i) => [i.id, i.date]), [['reservation:2025-01', '2026-12-31']])
  await raiseTax(s, 230000)
  const { token } = await preview(s, { categories: ['Grundsteuer'] })
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token }), 201)
  const id = (await s.api<SupplementsAnswer>(URL_)).supplements[0]?.id
  assert.deepEqual((await deadlines()).map((i) => i.id), ['reservation:2025-01:1'])

  // Eigener Posten neben dem der Abrechnung; eine Zahlung lässt sich ihm zuordnen
  const claims = async () => (await s.api<SettlementClaims>('/api/settlement-claims')).claims.filter((c) => c.tenancyId === a.id).map((c) => [c.label, c.designation, c.dueCents, c.openCents])
  const key = `objekt:${propertyId}|supplement-1|2025-01`
  assert.deepEqual(await claims(), [['Abrechnung 2025', `objekt:${propertyId}|2025-01`, 40000, 40000], ['Nachberechnung zur Abrechnung 2025', key, 15000, 15000]])
  const pay = (over: object) => json(s, 'POST', '/api/payments', { tenancyId: a.id, date: '2026-10-20', amountCents: 5000, kind: 'settlement', designatedSettlement: key, ...over })
  await ok(await pay({}), 201)
  assert.match(await errorFrom(await pay({ designatedSettlement: `objekt:${propertyId}|supplement-2|2025-01` })), /Diese Nachberechnung gibt es nicht/)
  assert.deepEqual((await claims()).map((c) => c[3]), [40000, 10000])
  const statement = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === b.id)
  assert.deepEqual([statement?.last?.label, statement?.last?.balanceCents, statement?.last?.openCents], ['2025 mit Nachberechnung', -55000, -55000])

  // Mit zugeordneter Zahlung oder Raten nicht löschbar: Die nächste bekäme dieselbe Nummer und erbte sie
  const [payment] = (await s.api<Payment[]>('/api/payments')).filter((p) => p.designatedSettlement === key)
  assert.match(await errorFrom(await json(s, 'DELETE', `${URL_}/${id}`)), /1 Zahlung.*zugeordnet/)
  await ok(await json(s, 'DELETE', `/api/payments/${payment?.id}`))
  await ok(await json(s, 'POST', '/api/installment-plans', { tenancyId: a.id, subject: 'settlement', designation: key, agreedOn: '2026-10-20', rates: [{ dueOn: '2026-12-01', cents: 7500 }, { dueOn: '2027-01-01', cents: 7500 }] }), 201)
  assert.match(await errorFrom(await json(s, 'DELETE', `${URL_}/${id}`)), /Ratenvereinbarung/)
  const [plan] = await s.api<{ id: string }[]>('/api/installment-plans')
  await ok(await json(s, 'DELETE', `/api/installment-plans/${plan?.id}`))
  await ok(await json(s, 'DELETE', `${URL_}/${id}`))
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token }), 201)
  assert.deepEqual((await claims()).map((c) => c[3]), [40000, 15000])
  const again = (await s.api<SupplementsAnswer>(URL_)).supplements[0]?.id
  // Die Berichte zeigen nur die Abrechnung und sagen es
  const overview = await s.api<{ parts: { deviation: string | null }[] }>('/api/settlement-overview?scope=property&period=2025')
  assert.match(overview.parts[0]?.deviation ?? '', /eine Nachberechnung.*nicht enthalten/)
  const history = await s.api<{ periods: { key: string; deviation: string | null }[] }>('/api/result-history')
  assert.match(history.periods.find((p) => p.key === '2025-01')?.deviation ?? '', /eine Nachberechnung.*nicht enthalten/)
  await ok(await json(s, 'PUT', `${URL_}/${again}`, { sentAt: '2026-10-15' }))
  assert.deepEqual(await deadlines(), [], 'versendet; die Einwendungsfrist endet erst 2027')

  const { key: access } = await createKey(s)
  const v1 = async (path: string): Promise<{ supplementCount?: number }> => (await fetch(`${s.base}/api/v1/properties/${propertyId}/${path}`, { headers: bearer(access) })).json() as { supplementCount?: number }
  assert.equal((await v1('settlements/2025')).supplementCount, 1)
  const items = JSON.stringify(await v1('open-items'))
  assert.match(items, /"kind":"supplement","periodKey":"2025-01"/)

  const before = await s.api<SupplementsAnswer>(URL_)
  const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
  await ok(await json(s, 'PUT', `${URL_}/${again}`, { sentAt: null }))
  await ok(await json(s, 'DELETE', `${URL_}/${again}`))
  assert.equal((await restore(s, backup)).status, 200)
  assert.deepEqual(await s.api<SupplementsAnswer>(URL_), before)
}))

test('#1021: Eine bezahlte Folgeabrechnung bleibt bezahlt, offen ist die Nachberechnung; Kaution, Steuer und Schnittstelle ebenso', () => withEnv({ NKA_TEST_TODAY: '2027-06-01' }, async (s) => {
  const { a, propertyId } = await house(s)
  await post(s, '/api/costItems', { period: '2026-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
  // Adler allein in 2026 mit EG: Anteil 1.000 €, Vorauszahlung 600 €, Nachzahlung 400 € wie 2025
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  await ok(await json(s, 'POST', '/api/settlement/2026/close', { sentAt: '2027-03-01' }), 201)
  for (const date of ['2026-04-01', '2027-04-01']) await ok(await json(s, 'POST', '/api/payments', { tenancyId: a.id, date, amountCents: 40000, kind: 'settlement' }), 201)
  const claims = async () => Object.fromEntries((await s.api<SettlementClaims>('/api/settlement-claims')).claims.filter((c) => c.tenancyId === a.id).map((c) => [c.label, c.openCents]))
  assert.deepEqual(await claims(), { 'Abrechnung 2026': 0, 'Abrechnung 2025': 0 })
  await raiseTax(s, 230000)
  const body = { categories: ['Grundsteuer'], receivedOn: '2027-05-15' }
  await ok(await json(s, 'POST', URL_, { ...body, token: (await preview(s, body)).token }), 201)
  assert.deepEqual(await claims(), { 'Abrechnung 2026': 0, 'Abrechnung 2025': 0, 'Nachberechnung zur Abrechnung 2025': 15000 })
  const { key } = await createKey(s)
  const items = await (await fetch(`${s.base}/api/v1/properties/${propertyId}/open-items`, { headers: bearer(key) })).json() as { accounts: { tenancyId: string; claims: { label: string; tenantStillOwesCents: number }[] }[] }
  assert.deepEqual(items.accounts.find((x) => x.tenancyId === a.id)?.claims.map((c) => [c.label, c.tenantStillOwesCents]), [['Nachberechnung zur Abrechnung 2025', 15000]])
  const last = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === a.id)?.last
  assert.deepEqual([last?.label, last?.openCents], ['2026', 0])
}))

test('#1021: Wechselt eine Position nach dem Abschluss die Kostenart, ist sie nicht noch einmal zu zahlen und nicht zu erstatten', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  await house(s)
  const res = await json(s, 'POST', '/api/costItems', { period: '2025-01', category: 'Sonstige Betriebskosten', description: 'Grundabgaben', amountCents: 30000, key: 'area' })
  await ok(res, 201)
  const item = await res.json() as CostItem
  const move = async (over: Partial<CostItem>) => ok(await json(s, 'PUT', `/api/costItems/${item.id}`, { ...item, ...over }))
  const balances = async (body: object = {}) => { const p = await preview(s, { categories: ['Grundsteuer'], ...body }); return [p.stand.statements.map((x) => x.balanceCents), p.notes.filter((n) => n.includes('andere')).length] }
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  await move({ category: 'Grundsteuer' })
  assert.deepEqual(await balances(), [[0, 0], 0], 'je 150 € stehen schon in der Abrechnung')
  await move({ category: 'Grundsteuer', amountCents: 34000 })
  assert.deepEqual(await balances(), [[-2000, -2000], 0], 'nur der Unterschied')
  await move({})
  // Umgekehrt: abgerechnet als Grundsteuer, danach unter Sonstige Betriebskosten
  const tax = await taxItem(s)
  await ok(await json(s, 'PUT', `/api/costItems/${tax.id}`, { ...tax, category: 'Sonstige Betriebskosten' }))
  assert.deepEqual(await balances(), [[0, 0], 0])
  await ok(await json(s, 'PUT', `/api/costItems/${tax.id}`, { ...tax, category: 'Sonstige Betriebskosten', amountCents: 180000 }))
  const p = await preview(s, { categories: ['Grundsteuer'] })
  assert.deepEqual(p.stand.statements.map((x) => [x.balanceCents, x.rows[0]?.category]), [[10000, 'Grundsteuer'], [10000, 'Grundsteuer']])
  // Nicht mehr umlagefähig: Der Anteil ist ganz zurückzugeben
  await ok(await json(s, 'PUT', `/api/costItems/${tax.id}`, { ...tax, category: 'Nicht umlagefähig' }))
  assert.deepEqual((await balances())[0], [100000, 100000])
}))

test('#1021: Die zweite Nachberechnung nennt, was sie von der ersten nachholt, und bezieht § 35a auf beide', () => withEnv({ NKA_TEST_TODAY: '2027-05-10' }, async (s) => {
  const { a } = await house(s)
  const add = await json(s, 'POST', '/api/costItems', { period: '2025-01', category: 'Gartenpflege', description: 'Garten', amountCents: 50000, key: 'area', labor35aCents: 20000 })
  await ok(add, 201)
  const garden = await add.json() as CostItem
  const categories = ['Grundsteuer', 'Gartenpflege']
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: categories, sentAt: '2026-03-01' }), 201)
  await raiseTax(s, 215000)
  await ok(await json(s, 'PUT', `/api/costItems/${garden.id}`, { ...garden, amountCents: 46000, labor35aCents: 18000 }))
  const first = await preview(s, { categories })
  // Grundsteuer +75 € zurückgehalten, Garten −20 €
  assert.deepEqual([first.stand.statements[0]?.withheld?.cents, first.stand.statements[0]?.balanceCents, first.lateEarlier], [7500, 2000, undefined])
  assert.match(first.stand.letters[a.id]?.after.join(' ') ?? '', /gegenüber der Bescheinigung zur Abrechnung um: .*−10,00/)
  await ok(await json(s, 'POST', URL_, { categories, token: first.token }), 201)
  await ok(await json(s, 'PUT', `/api/costItems/${garden.id}`, { ...garden, amountCents: 40000, labor35aCents: 15000 }))
  await raiseTax(s, 220000)
  // Grundsteuer jetzt +100 €, davon 75 € schon bei der ersten zurückgeblieben; Garten noch einmal −30 €
  const second = await preview(s, { categories, claimLate: true })
  assert.deepEqual(second.stand.statements.map((x) => x.balanceCents), [-7000, -7000])
  assert.deepEqual(second.lateEarlier, [{ tenantName: 'Adler', cents: 7500 }, { tenantName: 'Berger', cents: 7500 }])
  assert.deepEqual((await preview(s, { categories })).lateEarlier, second.lateEarlier, 'auch vor der Wahl')
  assert.match(second.stand.letters[a.id]?.after.join(' ') ?? '', /gegenüber der Bescheinigung zur Abrechnung und der früheren Nachberechnung um: .*−15,00/)
  // Sinkt die Grundsteuer wieder unter das Zurückgebliebene, zählt nur, was davon noch da ist
  await raiseTax(s, 206000)
  assert.deepEqual((await preview(s, { categories })).lateEarlier?.map((x) => x.cents), [3000, 3000])
}))

test('#1021: Der Abschluss mit Vorbehalt hält an Heizzeilen die Anlage fest, ohne Vorbehalt bleibt der Stand wie bisher', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  await house(s)
  const { plant } = await post<{ plant: { id: string } }>(s, '/api/heating-plants', { energy: 'gas', method: 'manual' })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 120000, key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel' })
  const noted = async () => (await settlement(s)).statements.map((st) => st.rows.map((r) => r.heatingPlant ?? null))
  const close = async (reservations: string[]) => {
    const body = { reservations, sentAt: '2026-03-01' }
    const asked = await json(s, 'POST', '/api/settlement/2025/close', body)
    return asked.status === 201 ? asked : json(s, 'POST', '/api/settlement/2025/close', { ...body, despiteErrors: (await asked.json() as { errorToken?: string }).errorToken })
  }
  await ok(await close([]), 201)
  assert.deepEqual((await noted()).flat().filter((x) => x !== null), [])
  await ok(await json(s, 'DELETE', '/api/settlement/2025/close'))
  await ok(await close(['Heizung und Warmwasser']), 201)
  assert.deepEqual((await noted()).map((rows) => rows.filter((x) => x !== null)), [[{ id: plant.id, part: 'fuel' }], [{ id: plant.id, part: 'fuel' }]])
}))

// #1360: Grundsteuer 2.000 € ist mit Vorbehalt abgerechnet, im April kommt eine Nachveranlagung über 300 €. Ohne Rückfrage ersetzte
// das Verknüpfen den Betrag, und aus der Nachzahlung wurde ein Guthaben von 1.700 €.
test('#1360: Verknüpfen mit einer abgerechneten Position bucht nicht ungefragt; zusätzlich angelegt fordert die Nachberechnung 300 € nach', () => withOllama(async (s) => {
  await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  const item = await taxItem(s)
  const { id } = assessmentOf(await evaluate(s, 'NACHVERANLAGUNG', { propertyId: 'objekt-1' }))
  await ok(await putJson(s, `/api/assessments/${id}`, { year: 2025, propertyId: 'objekt-1' }))
  const plan = async (decisions: LineDecision[]) => await (await postJson(s, `/api/assessments/${id}/plan`, { decisions })).json() as BookingPreview
  const link: LineDecision[] = [{ idx: 0, action: 'link', costItemId: item.id }]
  const asked = await plan(link)
  // Auch wer die Vorschau übergeht, bucht nicht ohne Antwort
  const refused = await postJson(s, `/api/assessments/${id}/book`, { decisions: link, token: asked.token })
  assert.equal(refused.status, 400)
  assert.match(await errorFrom(refused), /2\.000,00\s€.*2\.300,00\s€/)
  assert.equal((await taxItem(s)).amountCents, 200000)

  const view = await s.api<{ lines: { suggestion: { fields: Extract<LineDecision, { action: 'create' }>['fields'] } }[] }>(`/api/assessments/${id}`)
  const create: LineDecision[] = [{ idx: 0, action: 'create', fields: view.lines[0]?.suggestion.fields ?? assert.fail(), besides: asked.confirm[0]?.besides ?? assert.fail('kein Ausweg') }]
  const next = await plan(create)
  assert.deepEqual([next.errors, next.confirm], [[], []])
  await ok(await postJson(s, `/api/assessments/${id}/book`, { decisions: create, token: next.token }))
  assert.deepEqual((await s.api<CostItem[]>('/api/costItems')).filter((c) => c.category === 'Grundsteuer').map((c) => [c.period, c.amountCents, c.key]).sort(), [['2025-01', 200000, 'area'], ['2025-01', 30000, 'area']])
  // Je Mieter die Hälfte von 300 €
  assert.deepEqual((await preview(s, { categories: ['Grundsteuer'] })).stand.statements.map((x) => x.balanceCents), [-15000, -15000])
}, { env: { NKA_TEST_TODAY: '2026-06-01' }, invoices: { NACHVERANLAGUNG: { vendor: 'Stadt Musterstadt', invoiceDate: '2026-04-20', totalGrossEur: 300, positions: [{ description: 'Grundsteuer Nachveranlagung', category: 'Grundsteuer', amountEur: 300 }] } } }))

test('#1525: Eine Nachberechnung ohne Änderung erledigt den Vorbehalt, gelöscht ist er wieder offen', () => withEnv({ NKA_TEST_TODAY: '2026-06-01' }, async (s) => {
  await house(s)
  await ok(await json(s, 'POST', '/api/settlement/2025/close', { reservations: ['Grundsteuer'], sentAt: '2026-03-01' }), 201)
  const p = await preview(s, { categories: ['Grundsteuer'] })
  assert.ok(p.stand.statements.every((st) => st.balanceCents === 0 && !st.withheld && st.rows.every((r) => r.differenceCents === 0)))
  await ok(await json(s, 'POST', URL_, { categories: ['Grundsteuer'], token: p.token }), 201)
  const { open, supplements } = await s.api<SupplementsAnswer>(URL_)
  assert.deepEqual([open, supplements.length], [[], 1])
  await ok(await json(s, 'DELETE', `${URL_}/${supplements[0]?.id}`))
  assert.deepEqual((await s.api<SupplementsAnswer>(URL_)).open, ['Grundsteuer'])
}))
