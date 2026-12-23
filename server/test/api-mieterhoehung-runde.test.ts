// Die Runde einer Mieterhöhung über die Routen (#1154): Sie entsteht mit der Gruppe, hängt am Schreiben und nicht am Mieter,
// lässt sich umbenennen, ergänzen und auflösen. Kein Schreiben geht dabei verloren, und jeder Schritt lässt sich zurücknehmen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Property, RentIncreaseGroupPlan, RentIncreaseOverview, RentIncreaseRound, RentIncreaseRounds, RentIncreaseView, Tenancy, Unit } from '../../shared/types.ts'
import { roundLetters } from '../src/rentIncreaseOverview.ts'
import { archive, databaseOfV080, errorFrom, jsonOf, postJson, putJson, restore, startServerIn, type Server } from '../testing/api.ts'
import { journalOf, newest, revert } from '../testing/revert.ts'

const CONFIRMED = { allStepsEntered: true, residential: true, noThirdPartyFunds: true }
const COMPARABLES = [1, 2, 3].map((i) => ({ address: `Vergleichsweg ${i}`, location: 'EG', areaM2: 60, centsPerM2: 1100 }))
type Created = { created: RentIncreaseView[]; round: RentIncreaseRound }
type World = { s: Server; stored: () => number; a: Property; b: Property; tenants: { t: Tenancy; p: Property; u: Unit }[]; group: (members: number[]) => Promise<Created>; single: (i: number) => Promise<RentIncreaseView>; rounds: () => Promise<RentIncreaseRounds> }

async function withWorld(run: (w: World) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-12-20' })
  try {
    const post = async <T>(url: string, body: unknown): Promise<T> => {
      const res = await postJson(s, url, body)
      assert.ok(res.ok, `${url}: ${res.status} ${await res.clone().text()}`)
      return jsonOf<T>(res)
    }
    const property = (name: string) => post<Property>('/api/properties', { name, kind: 'mfh', address: `${name} 1\n12345 Musterstadt`, rentCapReduced: false, state: 'BY' })
    const [a, b] = [await property('Haus A'), await property('Haus B')]
    const tenants: World['tenants'] = []
    for (const [p, name] of [[a, 'Anna Roth'], [a, 'Ben Kurz'], [b, 'Cem Ay'], [b, 'Dora Lenz']] as const) {
      const u = await post<Unit>(`/api/units?property=${p.id}`, { name: `Wohnung ${name}`, areaM2: 60, participates: true })
      const t = await post<Tenancy>(`/api/tenancies?property=${p.id}`, {
        persons: 1, personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, unitId: u.id, tenantName: name, start: '2020-01-01', rentKind: 'free', rentIncreaseExcluded: false,
        baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }],
      })
      tenants.push({ t, p, u })
    }
    const at = (i: number) => tenants[i] ?? assert.fail('Mieter fehlt')
    await run({
      s, a, b, tenants,
      // Zeilen in der Tabelle: Eine leere Runde liest niemand, sie soll aber auch nicht liegen bleiben
      stored: () => {
        const db = new DatabaseSync(path.join(dataDir, 'mietfuchs.sqlite'), { readOnly: true })
        try { return Number(db.prepare('SELECT count(*) AS n FROM rent_increase_rounds').get()?.n) } finally { db.close() }
      },
      rounds: () => s.api<RentIncreaseRounds>('/api/rent-increase-rounds'),
      group: async (list) => {
        const shared = { receivedOn: null, ...CONFIRMED, rentCaps: {}, comparisonCentsPerM2: 1100 }
        const letter = { comparables: COMPARABLES, allTenantsNamed: true, extraParagraph: '', breakdown: false }
        const own = { qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true }
        const members = list.map((i) => ({ tenancyId: at(i).t.id, features: [], include: true }))
        const plan = await post<RentIncreaseGroupPlan>('/api/rent-increase-group/plan', { shared, members, letter })
        return post<Created>('/api/rent-increase-group', { shared, members: members.map((m, i) => ({ ...m, token: plan.members[i]?.plan.token })), letter, letterByProperty: { [a.id]: own, [b.id]: own } })
      },
      single: async (i) => {
        const { t, p } = at(i)
        const request = { kind: 'comparison', ...CONFIRMED, comparisonCentsPerM2: 1100 }
        const plan = await post<{ token: string }>(`/api/tenancies/${t.id}/rent-increase/plan?property=${p.id}`, request)
        return post<RentIncreaseView>(`/api/tenancies/${t.id}/rent-increases?property=${p.id}`, {
          request, token: plan.token,
          letter: { justification: 'comparables', comparables: COMPARABLES, qualifiedSurvey: 'no', recipientName: t.tenantName, allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' },
        })
      },
    })
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
const inRound = (r: RentIncreaseRounds, id: string) => r.letters.filter((l) => l.roundId === id).map((l) => l.tenantName).sort()
const del = (s: Server, url: string, body: unknown = {}) => fetch(`${s.base}${url}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('Runde: entsteht mit der Gruppe in demselben Schritt, einzeln entsteht keine; der Name ist eindeutig', async () => {
  await withWorld(async ({ s, group, single, rounds }) => {
    const alone = await single(3)
    assert.deepEqual((await rounds()).rounds, [])
    assert.equal('rounds' in await s.api<RentIncreaseOverview>('/api/rent-increase-overview?scope=all'), false, 'ohne Runde fehlt das Feld')
    const before = (await journalOf(s)).length
    const first = await group([0, 2])
    assert.equal(first.round.name, 'Mieterhöhung Dezember 2026')
    assert.equal(first.round.createdOn, '2026-12-20')
    assert.equal((await journalOf(s)).length, before + 1, 'ein Eintrag im Verlauf')
    const now = await rounds()
    assert.deepEqual(inRound(now, first.round.id), ['Anna Roth', 'Cem Ay'])
    // Der Verlauf nennt Mieter und Runde statt der inneren Schlüssel
    const entry = await s.api<{ changes: { table: string; refs: Record<string, string> }[] }>(`/api/journal/${(await newest(s)).id}`)
    const refs = entry.changes.filter((c) => c.table === 'rent_increase_round_letters').map((c) => Object.values(c.refs).sort())
    assert.deepEqual(refs, [['Anna Roth, ab März 2027', 'Mieterhöhung Dezember 2026'], ['Cem Ay, ab März 2027', 'Mieterhöhung Dezember 2026']])
    // Auch das einzelne steht da, ohne Runde, damit man es zuordnen kann
    assert.equal(now.letters.find((l) => l.id === alone.id)?.roundId, null)
    const overview = await s.api<RentIncreaseOverview>('/api/rent-increase-overview?scope=all')
    assert.deepEqual(overview.rounds?.map((r) => [r.name, r.letters.map((l) => l.status)]), [['Mieterhöhung Dezember 2026', ['draft', 'draft']]])
    // Rückgängig nimmt Schreiben und Runde zusammen zurück
    await revert(s, (await newest(s)).id)
    assert.deepEqual((await rounds()).rounds, [])
    assert.deepEqual((await rounds()).letters.map((l) => l.id), [alone.id])
    await group([0, 1])
    // Zweite Gruppe im selben Monat
    assert.equal((await del(s, `/api/rent-increases/${alone.id}`, { token: alone.token })).status, 200)
    assert.equal((await group([2, 3])).round.name, 'Mieterhöhung Dezember 2026 (2)')
  })
})

test('Runde: Stand, Beträge und Fristen kommen aus dem Schreiben; Ausgezogene, verschobene Wohnung und archiviertes Objekt bleiben', async () => {
  await withWorld(async ({ s, a, b, tenants, group, rounds }) => {
    const { created, round } = await group([0, 1, 2])
    const [x, y] = [created[0] ?? assert.fail(), created[1] ?? assert.fail()]
    const sent = await jsonOf<RentIncreaseView>(await postJson(s, `/api/rent-increases/${x.id}/send`, { receivedOn: '2026-12-20', token: x.token }))
    const letter = async (id: string) => (await rounds()).letters.find((l) => l.id === id) ?? assert.fail('Schreiben fehlt')
    const consent = sent.basis.sentPlan?.consent ?? assert.fail('Frist fehlt')
    assert.deepEqual((await letter(x.id)).consent, consent)
    assert.equal((await letter(y.id)).consent, null, 'ein Entwurf hat keine Frist')
    // Es gilt die versandte Fassung, nicht der Entwurf (über die Route sind beide gleich, der Versand verlangt es)
    const later = { ...sent, basis: { ...sent.basis, sentPlan: { ...(sent.basis.sentPlan ?? assert.fail()), consent: { ...consent, consentEnd: '2027-03-31' } } } }
    const [own] = tenants
    assert.equal(roundLetters({ properties: [a], units: own ? [own.u] : [], tenancies: own ? [own.t] : [] }, [later], new Map())[0]?.consent?.consentEnd, '2027-03-31')
    const partial = await postJson(s, `/api/rent-increases/${x.id}/status`, { status: 'partial', agreedCents: 52000, decidedOn: '2026-12-20', token: sent.token })
    assert.equal(partial.status, 200, await partial.clone().text())
    const l = await letter(x.id)
    assert.deepEqual([l.status, l.fromCents, l.agreedCents, l.effectiveFrom, l.receivedOn, l.consent], ['partial', 50000, 52000, x.effectiveFrom, '2026-12-20', consent], 'zum Rest läuft die Klagefrist (#1178)')
    // Ebenso nach einer Ablehnung, nicht nach voller Zustimmung oder Rücknahme
    const consentAt = (status: RentIncreaseView['status']) => roundLetters({ properties: [a], units: own ? [own.u] : [], tenancies: own ? [own.t] : [] }, [{ ...sent, status }], new Map())[0]?.consent
    assert.deepEqual(consentAt('refused'), consent)
    assert.deepEqual([consentAt('agreed'), consentAt('withdrawn')], [null, null])
    // Auszug, Wohnung im anderen Objekt, Objekt verkauft
    const [anna] = tenants
    assert.ok(anna)
    assert.equal((await putJson(s, `/api/tenancies/${anna.t.id}?property=${a.id}`, { end: '2027-06-30' })).status, 200)
    assert.equal((await putJson(s, `/api/units/${anna.u.id}?property=${a.id}`, { propertyId: b.id })).status, 200)
    assert.equal((await letter(x.id)).propertyName, 'Haus B')
    assert.equal((await letter(x.id)).tenancyEnd, '2027-06-30')
    const archived = await putJson(s, `/api/properties/${a.id}/archive`, { archivedOn: '2026-12-01', reason: 'verkauft' })
    assert.equal(archived.status, 200, await archived.clone().text())
    const after = await rounds()
    assert.deepEqual(inRound(after, round.id), ['Anna Roth', 'Ben Kurz', 'Cem Ay'])
    assert.equal(after.letters.find((q) => q.id === y.id)?.archivedOn, '2026-12-01')
  })
})

test('Runde: ohne Änderung keine Nummer für „Rückgängig“; unsichtbare Zeichen im Namen fallen weg; leer bleibt keine Zeile liegen', async () => {
  await withWorld(async ({ s, stored, group, rounds }) => {
    type Change = { id: string | null; name: string; count: number; groupId: number | null }
    const { created, round } = await group([0, 1])
    const url = `/api/rent-increase-rounds/${round.id}`
    const before = (await journalOf(s)).length
    for (const res of [await putJson(s, url, { name: round.name }), await putJson(s, url, { name: ` ${round.name}\u200B ` }), await postJson(s, `${url}/letters`, { add: [created[0]?.id] }), await postJson(s, `${url}/letters`, { remove: ['gibt-es-nicht'] })]) {
      assert.equal(res.status, 200, await res.clone().text())
      const change = await jsonOf<Change>(res)
      assert.deepEqual([change.name, change.groupId], [round.name, null])
    }
    assert.equal((await journalOf(s)).length, before)
    assert.equal((await putJson(s, url, { name: '\u200B\u00AD' })).status, 400)
    assert.equal((await postJson(s, '/api/rent-increase-rounds', { name: `Mieterhöhung\u00AD Dezember 2026`, increaseIds: [created[0]?.id] })).status, 409)
    // Alle Schreiben wechseln: Die alte Runde ist weg, nicht nur unsichtbar
    assert.equal((await postJson(s, '/api/rent-increase-rounds', { name: 'Neu', increaseIds: created.map((x) => x.id) })).status, 201)
    assert.deepEqual((await rounds()).rounds.map((r) => r.name), ['Neu'])
    assert.equal(stored(), 1)
    for (const x of created) assert.equal((await del(s, `/api/rent-increases/${x.id}`, { token: x.token })).status, 200)
    assert.equal(stored(), 0)
  })
})

test('Runde: umbenennen, herausnehmen, zuordnen, neu bilden, auflösen, jeder Schritt mit Rückgängig', async () => {
  await withWorld(async ({ s, group, single, rounds }) => {
    const { created, round } = await group([0, 1, 2])
    const alone = await single(3)
    type Change = { id: string | null; count: number; groupId: number }
    const url = `/api/rent-increase-rounds/${round.id}`
    const names = async () => (await rounds()).rounds.map((r) => r.name)

    assert.equal((await putJson(s, url, { name: '  Runde   Winter ' })).status, 200)
    assert.deepEqual(await names(), ['Runde Winter'])
    assert.equal((await newest(s)).title, 'Runde „Mieterhöhung Dezember 2026“ in „Runde Winter“ umbenannt')
    for (const [body, status] of [[{ name: '' }, 400], [{ name: 'x'.repeat(81) }, 400], [{}, 400]] as const) assert.equal((await putJson(s, url, body)).status, status)

    const moved = await jsonOf<Change>(await postJson(s, `${url}/letters`, { add: [alone.id], remove: [created[0]?.id] }))
    assert.equal(moved.count, 2)
    assert.deepEqual(inRound(await rounds(), round.id), ['Ben Kurz', 'Cem Ay', 'Dora Lenz'])
    await revert(s, moved.groupId)
    assert.deepEqual(inRound(await rounds(), round.id), ['Anna Roth', 'Ben Kurz', 'Cem Ay'])

    // Eine zweite Runde: Ein Schreiben wechselt, es steht nie in zweien. Ein vergebener Name geht nicht noch einmal
    const taken = await postJson(s, '/api/rent-increase-rounds', { name: 'runde winter', increaseIds: [alone.id] })
    assert.equal(taken.status, 409)
    assert.match(await errorFrom(taken), /gibt es schon/)
    const second = await postJson(s, '/api/rent-increase-rounds', { name: 'Nachzügler', increaseIds: [alone.id, created[0]?.id] })
    assert.equal(second.status, 201)
    const { id: secondId } = await jsonOf<Change>(second)
    assert.ok(secondId)
    assert.deepEqual(inRound(await rounds(), secondId), ['Anna Roth', 'Dora Lenz'])
    assert.deepEqual(inRound(await rounds(), round.id), ['Ben Kurz', 'Cem Ay'])

    // Auflösen: die Schreiben bleiben
    const count = (await rounds()).letters.length
    const gone = await jsonOf<Change>(await del(s, url))
    assert.equal(gone.count, 2)
    assert.deepEqual(await names(), ['Nachzügler'])
    assert.equal((await rounds()).letters.length, count)
    await revert(s, gone.groupId)
    assert.deepEqual(inRound(await rounds(), round.id), ['Ben Kurz', 'Cem Ay'])

    // Die letzte Zeile herausgenommen oder ihr Entwurf gelöscht: Eine leere Runde bleibt nicht stehen
    const empty = await jsonOf<Change>(await postJson(s, `/api/rent-increase-rounds/${secondId}/letters`, { remove: [alone.id, created[0]?.id] }))
    assert.equal(empty.id, null)
    assert.deepEqual(await names(), ['Runde Winter'])
    for (const x of created.slice(1)) assert.equal((await del(s, `/api/rent-increases/${x.id}`, { token: x.token })).status, 200)
    assert.deepEqual(await names(), [])

    assert.equal((await putJson(s, '/api/rent-increase-rounds/gibt-es-nicht', { name: 'x' })).status, 404)
    assert.equal((await del(s, '/api/rent-increase-rounds/gibt-es-nicht')).status, 404)
    assert.equal((await postJson(s, '/api/rent-increase-rounds', { name: 'Neu', increaseIds: ['gibt-es-nicht'] })).status, 404)
    assert.equal((await postJson(s, '/api/rent-increase-rounds', { name: 'Neu', increaseIds: [] })).status, 400)
    assert.deepEqual(await names(), [])
  })
})

test('Runde: Aus älteren einzelnen Schreiben lässt sich die erste bilden, ab zweien und nur, solange es keine gibt', async () => {
  await withWorld(async ({ s, single, rounds }) => {
    const overview = () => s.api<RentIncreaseOverview>('/api/rent-increase-overview?scope=all')
    assert.equal('canFormRound' in await overview(), false)
    const one = await single(0)
    assert.equal('canFormRound' in await overview(), false, 'ein Schreiben ist keine Runde')
    const two = await single(2)
    const ready = await overview()
    assert.equal(ready.canFormRound, true)
    assert.equal('rounds' in ready, false)
    assert.equal((await postJson(s, '/api/rent-increase-rounds', { name: 'Winter 2026', increaseIds: [one.id, two.id] })).status, 201)
    assert.deepEqual((await rounds()).rounds.map((r) => r.name), ['Winter 2026'])
    const formed = await overview()
    assert.equal(formed.rounds?.length, 1)
    assert.equal('canFormRound' in formed, false)
  })
})

test('Runde: im Backup erhalten, ein älteres kommt ohne an; mit dem Mietverhältnis geht seine Zugehörigkeit', async () => {
  await withWorld(async ({ s, a, tenants, group, rounds }) => {
    const { round } = await group([0, 1])
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const anna = tenants[0] ?? assert.fail()
    assert.equal((await del(s, `/api/tenancies/${anna.t.id}?property=${a.id}`)).status, 200)
    assert.deepEqual(inRound(await rounds(), round.id), ['Ben Kurz'])
    assert.equal((await del(s, `/api/tenancies/${tenants[1]?.t.id}?property=${a.id}`)).status, 200)
    assert.deepEqual((await rounds()).rounds, [], 'eine Runde ohne Schreiben zeigt niemand')
    const back = await restore(s, backup)
    assert.equal(back.status, 200, JSON.stringify(back.body))
    assert.deepEqual(inRound(await rounds(), round.id), ['Anna Roth', 'Ben Kurz'])
    const old = await restore(s, archive({ 'mietfuchs.sqlite': await databaseOfV080(2025) }, null))
    assert.equal(old.status, 200, JSON.stringify(old.body))
    assert.deepEqual(await rounds(), { today: '2026-12-20', rounds: [], letters: [] })
  })
})
