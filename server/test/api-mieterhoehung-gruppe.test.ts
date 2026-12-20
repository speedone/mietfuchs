// Mieterhöhung für eine Gruppe von Wohnungen über die Routen (#1044): Auswahl ohne die Wohnungen der Gruppe, je Mitglied
// der Plan des Fensters, die Sperre gegen eine Wohnung der Gruppe als Vergleich, Anlegen aller Entwürfe in einem
// Schritt (alle oder keiner, ein Eintrag im Verlauf). Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn
// setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, RentComparableOffer, RentIncreaseGroupPlan, RentIncreasePlan, RentIncreaseView, Tenancy, Unit } from '../../shared/types.ts'
import { startServerIn } from '../testing/api.ts'

const BASE = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, persons: 1, rentIncreaseExcluded: false }
const CONFIRMED = { allStepsEntered: true, residential: true, noThirdPartyFunds: true }

test('#1044 Gruppe: Auswahl, Plan je Mitglied wie das Fenster, Sperre, Anlegen alle oder keiner in einem Schritt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  const raw = (url: string, body: unknown) => fetch(`${s.base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const post = async <T>(url: string, body: unknown): Promise<T> => {
    const res = await raw(url, body)
    assert.ok(res.ok, `${url}: ${res.status} ${await res.clone().text()}`)
    return res.json() as Promise<T>
  }
  try {
    const a = await post<Property>('/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', rentCapReduced: false, state: 'BY' })
    const b = await post<Property>('/api/properties', { name: 'Haus B', kind: 'mfh', address: 'Ahornweg 3\n12345 Musterstadt', rentCapReduced: true, state: 'BY' })
    const unit = (p: Property, name: string, areaM2: number) => post<Unit>(`/api/units?property=${p.id}`, { name, areaM2, participates: true, floor: name })
    const tenancy = (p: Property, u: Unit, tenantName: string, cents: number) => post<Tenancy>(`/api/tenancies?property=${p.id}`, { ...BASE, unitId: u.id, tenantName, start: '2020-01-01', rentKind: 'free', baseRents: [{ from: '2020-01', monthlyCents: cents, reason: 'agreement' }] })
    const u1 = await unit(a, 'EG', 60)
    const u2 = await unit(a, 'OG', 62)
    const u3 = await unit(b, 'EG', 58)
    const c1 = await unit(a, 'DG', 61)
    const c2 = await unit(b, 'OG', 63)
    const t1 = await tenancy(a, u1, 'Anna Roth', 48000)
    const t2 = await tenancy(a, u2, 'Ben Kurz', 50000)
    const t3 = await tenancy(b, u3, 'Cem Ay', 46000)
    await tenancy(a, c1, 'Vergleich 1', 67100)
    await tenancy(b, c2, 'Vergleich 2', 69300)

    // Auswahl: die Wohnungen der Gruppe stehen unter „nicht angeboten“
    const offer = await s.api<RentComparableOffer>(`/api/rent-increase-group/comparables?tenancies=${t1.id},${t2.id},${t3.id}`)
    assert.deepEqual(offer.candidates.map((c) => c.unitId).sort(), [c1.id, c2.id].sort())
    assert.deepEqual(offer.skipped.map((x) => x.unitId).sort(), [u2.id, u3.id].sort())
    assert.ok(offer.skipped.every((x) => x.reason.startsWith('Gehört zu dieser Gruppe')))

    const comparable = (unitId: string | null, perM2: number) => ({ address: 'Gartenweg 1, 12345 Musterstadt', location: 'DG', areaM2: 61, centsPerM2: perM2, ...(unitId ? { unitId } : {}) })
    const comparables = [comparable(c1.id, 1100), comparable(c2.id, 1100), comparable(null, 1150)]
    const shared = { receivedOn: null, ...CONFIRMED, rentCaps: { [a.id]: 'no', [b.id]: 'yes' }, comparisonCentsPerM2: 1100 }
    const balcony = [{ label: 'Balkon', kind: 'percent', amount: 300, byTenant: false }]
    const member = (t: Tenancy, over: Record<string, unknown> = {}) => ({ tenancyId: t.id, features: [], include: true, ...over })
    const members = [member(t1, { features: balcony }), member(t2), member(t3)]
    const letter = { comparables, allTenantsNamed: true, extraParagraph: '', breakdown: false }
    const letterByProperty = { [a.id]: { qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true }, [b.id]: { qualifiedSurvey: 'no', qualified: null, severalLandlords: true, allLandlordsNamed: true } }

    const plan = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members, letter })
    assert.equal(plan.problem, null)
    assert.deepEqual(plan.members.map((m) => m.tenancyId), [t1.id, t2.id, t3.id])
    // Je Mitglied gleich dem Fenster mit demselben ausdrücklichen Zugang
    for (const [i, m] of plan.members.entries()) {
      const t = [t1, t2, t3][i] ?? assert.fail('Mitglied fehlt')
      const property = i === 2 ? b : a
      const single = await post<RentIncreasePlan & { token: string }>(`/api/tenancies/${t.id}/rent-increase/plan?property=${property.id}`, {
        kind: 'comparison', ...CONFIRMED, receivedOn: m.plan.receivedOn, rentCap: i === 2 ? 'yes' : 'no', comparisonCentsPerM2: 1100, ...(i === 0 ? { features: balcony } : {}),
      })
      assert.deepEqual(m.plan, single, t.tenantName)
      assert.equal(m.plan.state, 'possible', m.plan.reasons.join(' '))
    }
    assert.equal(plan.members[2]?.plan.cap?.percent, 15, 'Verordnung für Haus B')
    // Ohne Namen des Vermieters und Briefpapier: der Satz je Objekt, wie im Fenster
    assert.deepEqual(Object.keys(plan.senders).sort(), [a.id, b.id].sort())
    assert.ok(plan.senders[a.id], 'Name des Vermieters fehlt')

    // Sperre: eine Wohnung der Gruppe als Vergleich; abgehakt (kein Schreiben) ist sie wieder erlaubt
    const withMember = { ...letter, comparables: [comparable(u2.id, 1100), comparables[1], comparables[2]] }
    const blocked = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members, letter: withMember })
    assert.match(blocked.problem ?? '', /Vergleichswohnung 1 \(Haus A, OG\) gehört selbst zu dieser Gruppe/)
    const unchecked = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members: [members[0], member(t2, { include: false }), members[2]], letter: withMember })
    assert.equal(unchecked.problem, null)
    const refused = await raw('/api/rent-increase-group', { shared, members: members.map((m, i) => ({ ...m, token: blocked.members[i]?.plan.token })), letter: withMember, letterByProperty })
    assert.equal(refused.status, 400)
    assert.match(((await refused.json()) as { error: string }).error, /gehört selbst zu dieser Gruppe/)

    // Qualifizierter Mietspiegel: seine Angaben gehören je Wohnung ins Schreiben, nicht in der Gruppe
    const qualified = await raw('/api/rent-increase-group', { shared, members: members.map((m, i) => ({ ...m, token: plan.members[i]?.plan.token })), letter, letterByProperty: { ...letterByProperty, [b.id]: { ...letterByProperty[b.id], qualifiedSurvey: 'yes' } } })
    assert.equal(qualified.status, 400)
    assert.match(((await qualified.json()) as { error: string }).error, /^Cem Ay: Gibt es für die Gemeinde einen qualifizierten Mietspiegel/)

    // Alle oder keiner: eine alte Marke, und nichts ist angelegt
    const tokens = plan.members.map((m) => m.plan.token)
    const stale = await raw('/api/rent-increase-group', { shared, members: members.map((m, i) => ({ ...m, token: i === 1 ? 'alt' : tokens[i] })), letter, letterByProperty })
    assert.equal(stale.status, 409)
    const staleBody = await stale.json() as { error: string; plan: RentIncreaseGroupPlan }
    assert.match(staleBody.error, /Ben Kurz/)
    assert.equal(staleBody.plan.members.length, 3)
    for (const t of [t1, t2, t3]) assert.deepEqual(await s.api<RentIncreaseView[]>(`/api/tenancies/${t.id}/rent-increases`), [], t.tenantName)

    // Anlegen: je Mietverhältnis ein Entwurf mit eigener Grundlage, ein Eintrag im Verlauf
    const before = await s.api<{ id: string }[]>('/api/journal?limit=50')
    const created = await post<{ created: RentIncreaseView[] }>('/api/rent-increase-group', {
      shared, members: [members[0], { ...members[1], recipientName: 'Ben und Bea Kurz' }, members[2]].map((m, i) => ({ ...m, token: tokens[i] })), letter, letterByProperty,
    })
    assert.equal(created.created.length, 3)
    for (const [i, d] of created.created.entries()) {
      const m = plan.members[i] ?? assert.fail('Plan fehlt')
      assert.equal(d.tenancyId, m.tenancyId)
      assert.equal(d.status, 'draft')
      assert.deepEqual(d.basis.letter.comparables, comparables)
      assert.equal(d.basis.request.receivedOn, m.plan.receivedOn, 'Zugang ausdrücklich eingefroren')
      const { token: _t, ...bare } = m.plan
      assert.deepEqual(d.basis.plan, bare)
    }
    assert.equal(created.created[1]?.basis.letter.recipientName, 'Ben und Bea Kurz')
    // #1052: ohne Wahl der Ausstattung bleibt das Schreiben wie bisher (kein Feld `equipment`)
    assert.ok(created.created.every((d) => !('equipment' in d.basis.letter)))
    assert.equal(created.created[0]?.basis.letter.recipientName, 'Anna Roth')
    assert.equal(created.created[2]?.basis.letter.severalLandlords, true, 'Angabe des Objekts B')
    assert.equal(created.created[0]?.basis.letter.severalLandlords, false)
    assert.equal(created.created[2]?.basis.rentCap?.answer, 'yes')
    const after = await s.api<{ id: string; title: string }[]>('/api/journal?limit=50')
    assert.equal(after.length, before.length + 1)
    assert.equal(after[0]?.title, 'Mieterhöhungen für mehrere Wohnungen als Entwurf angelegt')

    // Durchsicht S3: Die Rechnung nennt das offene Verlangen je Mitglied, damit das Fenster die Zeile sperrt
    const replanned = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members, letter })
    assert.deepEqual(replanned.members.map((m) => m.open), [true, true, true])
    assert.deepEqual(plan.members.map((m) => m.open), [false, false, false])
    // Danach ist für jedes ein Verlangen offen: Ein zweites Anlegen legt keines an
    const again = await raw('/api/rent-increase-group', { shared, members: members.map((m, i) => ({ ...m, token: tokens[i] })), letter, letterByProperty })
    assert.equal(again.status, 409)

    // Das Fenster eines Mietverhältnisses: die eigene Wohnung nicht als Vergleich
    const t1Plan = await post<{ token: string }>(`/api/tenancies/${t2.id}/rent-increase/plan?property=${a.id}`, { kind: 'comparison', ...CONFIRMED, comparisonCentsPerM2: 1100 })
    const self = await raw(`/api/tenancies/${t2.id}/rent-increases?property=${a.id}`, {
      request: { kind: 'comparison', ...CONFIRMED, comparisonCentsPerM2: 1100 }, token: t1Plan.token,
      letter: { justification: 'comparables', comparables: [comparable(u2.id, 1100), comparables[1], comparables[2]], qualifiedSurvey: 'no', recipientName: 'Ben Kurz', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' },
    })
    assert.equal(self.status, 409, 'Ben Kurz hat schon ein offenes Verlangen')

    // Fehler im Rumpf und ungleiche Gruppen
    for (const [body, status] of [
      [{ shared, members: [members[0]], letter }, 400],
      [{ shared, members: [members[0], member({ ...t1, id: 'gibt-es-nicht' })], letter }, 404],
      [{ shared: { ...shared, receivedOn: 'morgen' }, members, letter }, 400],
    ] as const) {
      const res = await raw('/api/rent-increase-group/plan', body)
      assert.equal(res.status, status, JSON.stringify(body).slice(0, 120))
    }
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

test('#1044 Fenster eines Mietverhältnisses: die eigene Wohnung als Vergleichswohnung lehnt der Server ab', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const post = async <T>(url: string, body: unknown): Promise<T> => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
    const a = await post<Property>('/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', rentCapReduced: false, state: 'BY' })
    const u = await post<Unit>(`/api/units?property=${a.id}`, { name: 'EG', areaM2: 60, participates: true })
    const t = await post<Tenancy>(`/api/tenancies?property=${a.id}`, { ...BASE, unitId: u.id, tenantName: 'Anna Roth', start: '2020-01-01', rentKind: 'free', baseRents: [{ from: '2020-01', monthlyCents: 48000, reason: 'agreement' }] })
    const request = { kind: 'comparison', ...CONFIRMED, comparisonCentsPerM2: 1100 }
    const plan = await post<{ token: string }>(`/api/tenancies/${t.id}/rent-increase/plan?property=${a.id}`, request)
    const c = (unitId?: string) => ({ address: 'Weg 1', location: 'EG', areaM2: 60, centsPerM2: 1100, ...(unitId ? { unitId } : {}) })
    const res = await fetch(`${s.base}/api/tenancies/${t.id}/rent-increases?property=${a.id}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request, token: plan.token, letter: { justification: 'comparables', comparables: [c(), c(u.id), c()], qualifiedSurvey: 'no', recipientName: 'Anna Roth', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' } }),
    })
    assert.equal(res.status, 400)
    assert.match(((await res.json()) as { error: string }).error, /Vergleichswohnung 2 \(Haus A, EG\) ist die Wohnung dieses Mietverhältnisses/)
    assert.deepEqual(await s.api<RentIncreaseView[]>(`/api/tenancies/${t.id}/rent-increases`), [])
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

// #1052 mit #1044: Die Ausstattung je Wohnung wählt die Gruppe wie das Fenster; der Entwurf eines Mitglieds ist derselbe
// wie der des Fensters für dieselben Eingaben (Grundlage gleich, ohne Kennung und Tag), auch mit Ausstattung. Dieselben
// Regeln: kein Zuschlag für den Einbau des Mieters, kein Betrag für ein Gerät; ohne Wahl bleibt das Schreiben wie bisher.
test('#1044 #1075 Gruppe mit Ausstattung und verlangter Miete je Wohnung: Entwurf gleich dem des Fensters, dieselben Regeln', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  const raw = (url: string, body: unknown, method = 'POST') => fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const post = async <T>(url: string, body: unknown): Promise<T> => {
    const res = await raw(url, body)
    assert.ok(res.ok, `${url}: ${res.status} ${await res.clone().text()}`)
    return res.json() as Promise<T>
  }
  try {
    const a = await post<Property>('/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', landlordName: 'Vera Vermieter', rentCapReduced: false, state: 'BY' })
    const unit = (name: string) => post<Unit>(`/api/units?property=${a.id}`, { name, areaM2: 60, participates: true, floor: name })
    const tenancy = (u: Unit, tenantName: string) => post<Tenancy>(`/api/tenancies?property=${a.id}`, { ...BASE, unitId: u.id, tenantName, start: '2020-01-01', rentKind: 'free', baseRents: [{ from: '2020-01', monthlyCents: 48000, reason: 'agreement' }] })
    const u1 = await unit('EG')
    const u2 = await unit('OG')
    const t1 = await tenancy(u1, 'Anna Roth')
    const t2 = await tenancy(u2, 'Ben Kurz')
    const at = `/api/equipment?property=${a.id}`
    const kitchen = await post<{ id: string }>(at, { kind: 'kitchen', label: 'Einbauküche', quantity: 1, unitId: u1.id })
    const awning = await post<{ id: string }>(at, { kind: 'other', label: 'Markise', quantity: 1, unitId: u1.id, ownership: 'tenant', tenantTenancyId: t1.id })
    const alarms = await post<{ id: string }>(at, { kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 2, unitId: u1.id })
    const kitchen2 = await post<{ id: string }>(at, { kind: 'kitchen', label: 'Einbauküche', quantity: 1, unitId: u2.id })

    const comparables = [1, 2, 3].map((i) => ({ address: `Vergleichsweg ${i}, 12345 Musterstadt`, location: 'EG', areaM2: 60, centsPerM2: 1100 }))
    const shared = { receivedOn: null, ...CONFIRMED, rentCaps: { [a.id]: 'no' }, comparisonCentsPerM2: 1100 }
    const kitchenFeature = [{ label: 'Einbauküche', kind: 'percent', amount: 300, byTenant: false }]
    const letter = { comparables, allTenantsNamed: true, extraParagraph: '' }
    const letterByProperty = { [a.id]: { qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true } }
    const create = async (members: Record<string, unknown>[]) => {
      const plan = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members, letter })
      return raw('/api/rent-increase-group', { shared, letter, letterByProperty, members: members.map((m, i) => ({ ...m, token: plan.members[i]?.plan.token })) })
    }
    const m1 = { tenancyId: t1.id, include: true, features: kitchenFeature, equipmentIds: [kitchen.id, awning.id, alarms.id] }
    const m2 = { tenancyId: t2.id, include: true, features: [], equipmentIds: [kitchen2.id] }

    // Dieselben Regeln wie im Fenster: kein Zuschlag für den Einbau des Mieters, keiner für ein Gerät; nichts angelegt
    const tenantSurcharge = await create([{ ...m1, features: [{ label: 'Markise', kind: 'percent', amount: 200, byTenant: false }] }, m2])
    assert.equal(tenantSurcharge.status, 400)
    assert.match(((await tenantSurcharge.json()) as { error: string }).error, /^Anna Roth: .*„Markise“ hat der Mieter auf eigene Kosten eingebaut/)
    const device = await create([{ ...m1, features: [{ label: 'Rauchwarnmelder', kind: 'perM2', amount: 10, byTenant: false }] }, m2])
    assert.equal(device.status, 400)
    assert.match(((await device.json()) as { error: string }).error, /Geräten und Anlagen/)
    // Ein Abschlag für den Einbau des Mieters geht (vom Mieter geschaffen, außer Betracht)
    assert.equal((await s.api<RentIncreaseView[]>(`/api/tenancies/${t1.id}/rent-increases`)).length, 0)

    // #1075: eine verlangte Miete über dem Höchstbetrag lehnt das Anlegen ab wie das Fenster (Höchstbetrag hier die
    // Kappungsgrenze, 480,00 € + 20 % = 576,00 €); nichts angelegt
    const above = await create([{ ...m1, requestedCents: 57601 }, m2])
    assert.equal(above.status, 400)
    assert.match(((await above.json()) as { error: string }).error, /^Anna Roth: Aus dieser Rechnung lässt sich kein Schreiben machen\. Die gewünschte Miete von 576,01 € liegt über dem Höchstbetrag\. Verlangen können Sie höchstens 576,00 €\./)
    const notAbove = await create([{ ...m1, requestedCents: 48000 }, m2])
    assert.equal(notAbove.status, 400)
    assert.match(((await notAbove.json()) as { error: string }).error, /^Anna Roth: Aus dieser Rechnung lässt sich kein Schreiben machen\. Die gewünschte Miete von 480,00 € liegt nicht über der bisherigen Miete/)
    assert.equal((await s.api<RentIncreaseView[]>(`/api/tenancies/${t2.id}/rent-increases`)).length, 0)

    const res = await create([{ ...m1, requestedCents: 55000 }, m2])
    assert.equal(res.status, 201, await res.clone().text())
    const { created } = (await res.json()) as { created: RentIncreaseView[] }
    const group1 = created.find((d) => d.tenancyId === t1.id) ?? assert.fail('Entwurf für Anna Roth fehlt')
    const group2 = created.find((d) => d.tenancyId === t2.id) ?? assert.fail('Entwurf für Ben Kurz fehlt')
    // Jede Wohnung hat ihre eigene Ausstattung
    assert.deepEqual(group1.basis.letter.equipment?.map((e) => e.label), ['Einbauküche', 'Markise', 'Rauchwarnmelder'])
    assert.deepEqual(group2.basis.letter.equipment?.map((e) => e.label), ['Einbauküche'])
    // #1075: die verlangte Miete je Mitglied, ohne Angabe der Höchstbetrag wie bisher
    assert.equal(group1.toCents, 55000)
    assert.equal(group1.basis.request.requestedCents, 55000)
    assert.equal(group2.toCents, 57600)
    assert.equal('requestedCents' in group2.basis.request, false)

    // Das Fenster mit denselben Eingaben: derselbe Entwurf
    await raw(`/api/rent-increases/${group1.id}`, { token: group1.token }, 'DELETE')
    const request = { kind: 'comparison', receivedOn: group1.basis.plan.receivedOn, ...CONFIRMED, rentCap: 'no', comparisonCentsPerM2: 1100, features: kitchenFeature, requestedCents: 55000 }
    const single = await s.api<RentIncreasePlan & { token: string }>(`/api/tenancies/${t1.id}/rent-increase/plan?property=${a.id}`, { method: 'POST', body: JSON.stringify(request) })
    const singleLetter = { justification: 'comparables', comparables, qualifiedSurvey: 'no', recipientName: 'Anna Roth', severalLandlords: false, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' }
    const window = await raw(`/api/tenancies/${t1.id}/rent-increases?property=${a.id}`, { request, letter: singleLetter, equipmentIds: [kitchen.id, awning.id, alarms.id], token: single.token })
    assert.equal(window.status, 201, await window.clone().text())
    const fromWindow = (await window.json()) as RentIncreaseView
    assert.deepEqual(group1.basis, fromWindow.basis)
  } finally {
    s.stop()
  }
})
