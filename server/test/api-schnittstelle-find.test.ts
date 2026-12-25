// Nachschlagen, Suche und Posteingang der Schnittstelle (#1304) gegen den echten Server. Die Objektgrenze und die Rechte über
// zufällige Bestände prüft schnittstelle-suche.test.ts, den Freitext jeder Spalte api-schnittstelle-texte.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Property, Tenancy, UploadEntry } from '../../shared/types.ts'
import { bearer, call, createKey, startFixture } from '../testing/apiV1.ts'
import { startServer } from '../testing/api.ts'

const upload = async (s: { base: string }, name: string, propertyId?: string): Promise<void> => {
  const form = new FormData()
  form.append('file', new Blob([`%PDF-1.4 ${name}`], { type: 'application/pdf' }), name)
  const res = await fetch(`${s.base}/api/upload${propertyId ? `?property=${propertyId}` : ''}`, { method: 'POST', body: form })
  assert.ok(res.ok, await res.clone().text())
}

test('Suche: E-Mail, Telefon, abweichende Anschrift und IBAN finden ohne „Kontakt- und Bankdaten“ nichts, die Mieternummer schon', async () => {
  const s = await startFixture('0.28.0')
  try {
    const [p] = await s.api<Property[]>('/api/properties')
    const [t] = await s.api<Tenancy[]>(`/api/tenancies?property=${p?.id}`)
    assert.ok(t)
    const contact = { email: 'geheim@example.org', phone: '0171 5550199', correspondenceAddress: 'Geheimgasse 7', iban: 'DE02120300000000202051' }
    await s.api(`/api/tenancies/${t.id}?property=${p?.id}`, { method: 'PUT', body: JSON.stringify({ ...t, ...contact, tenantNumber: 'MN-4711' }) })
    const { key } = await createKey(s)
    const { key: bank } = await createKey(s, { name: 'Bank', permissions: ['read', 'bank'] })
    const hits = async (k: string, query: string) => (await call(s, k, `/search?query=${encodeURIComponent(query)}`)).body.totalHits
    for (const value of [...Object.values(contact), '01715550199']) assert.deepEqual([await hits(key, value), (await hits(bank, value)) > 0], [0, true], value)
    assert.equal(await hits(key, 'MN-4711'), 1)
  } finally {
    await s.stop()
  }
})

for (const fixture of ['0.28.0', '0.28.0+heizung']) {
  test(`Posteingang: dieselben Belege wie im Eingang der Oberfläche, Bestand der Version ${fixture}`, async () => {
    const s = await startFixture(fixture)
    try {
      await upload(s, 'Geheim-Scan.pdf')
      const { key } = await createKey(s)
      const own = (await s.api<UploadEntry[]>('/api/uploads?unlinked=1')).filter((u) => u.kind !== 'meterPhoto')
      const { body } = await call(s, key, '/inbox')
      assert.ok(own.length > 0)
      assert.deepEqual(body.receipts.map((r: any) => r.sha256).sort(), own.map((u) => u.sha256).sort())
      assert.equal(body.withoutPropertyHidden, false)
      assert.ok(body.receipts.some((r: any) => r.fileName === 'Geheim-Scan.pdf'))
      assert.equal((await call(s, key, '/search?query=geheim-scan')).body.hits[0].kind, 'receipt')
      // Ein Zugang für ein Objekt sieht den Beleg ohne Objekt nicht, weder in der Liste noch als Zahl
      const [first] = await s.api<Property[]>('/api/properties')
      const { key: one } = await createKey(s, { name: 'eins', properties: [first?.id ?? ''] })
      const mine = await call(s, one, '/inbox')
      assert.equal(mine.body.withoutPropertyHidden, true)
      assert.ok(mine.body.receipts.every((r: any) => r.propertyId === first?.id) && !mine.text.includes('Geheim'))
      assert.equal((await call(s, one, '/search?query=geheim-scan')).body.totalHits, 0)
    } finally {
      await s.stop()
    }
  })
}

test('Suche: Jeder Treffer steht mit derselben Kennung und Bezeichnung in der Liste seiner Art', async () => {
  const s = await startFixture('0.28.0+heizung')
  try {
    const { key } = await createKey(s)
    const [p, other] = (await call(s, key, '/properties')).body.properties
    const units = (await call(s, key, `/properties/${p.id}/units`)).body.units
    const tenancies = (await call(s, key, `/properties/${p.id}/tenancies`)).body.tenancies
    for (const t of tenancies) {
      const { hits } = (await call(s, key, `/search?query=${encodeURIComponent(t.tenantName)}&kind=tenancy&propertyId=${p.id}`)).body
      const hit = hits.find((h: any) => h.id === t.id) ?? assert.fail(`${t.tenantName} fehlt`)
      assert.deepEqual([hit.tenantName, hit.unitName, hit.date, hit.propertyName], [t.tenantName, units.find((u: any) => u.id === t.unitId).name, t.start, p.name])
    }
    let costs = 0
    for (const h of (await call(s, key, `/search?query=Grundsteuer&kind=cost&propertyId=${p.id}`)).body.hits) {
      const list = (await call(s, key, `/properties/${p.id}/costs/${h.periodKey}`)).body.costs
      const c = list.find((x: any) => x.id === h.id) ?? assert.fail(h.id)
      assert.deepEqual([c.category, c.amountCents], [h.category, h.amountCents])
      costs++
    }
    assert.ok(costs > 0)
    const { key: one } = await createKey(s, { name: 'eins', properties: [p.id] })
    for (const at of ['/inbox?x=1', '/search?query=Einheit']) {
      const [foreign, missing] = [await call(s, one, `${at.replace('x=1', '')}${at.includes('x=1') ? '' : '&'}propertyId=${other.id}`), await call(s, one, `${at.replace('x=1', '')}${at.includes('x=1') ? '' : '&'}propertyId=gibt-es-nicht`)]
      assert.deepEqual([foreign.status, foreign.text], [404, missing.text])
    }
  } finally {
    await s.stop()
  }
})

test('Nachschlagen: Jeder gültige Schlüssel genügt, ohne ihn gibt es nichts, und Eingabefehler wiederholen nichts', async () => {
  const s = await startServer()
  try {
    const { key } = await createKey(s, { name: 'nur schreiben', permissions: ['writeReadings'] })
    for (const at of ['/law-rules', '/law-rules/bgb.rent-cap', '/glossary?query=Kaution', '/glossary/annuity']) {
      assert.equal((await call(s, key, at)).status, 200, at)
      assert.equal((await fetch(`${s.base}/api/v1${at}`)).status, 401, at)
      assert.equal((await fetch(`${s.base}/api/v1${at}`, { headers: bearer('mietfuchs_falsch') })).status, 401, at)
    }
    for (const at of ['/search?query=Kaution', '/inbox', '/properties']) assert.equal((await call(s, key, at)).status, 403, at)
    const { key: reads } = await createKey(s)
    for (const at of ['/search', '/search?query=W', '/search?query=Weber&kind=Weber', '/search?query=Weber&offset=Weber', '/search?query=Weber&propertyId=W%2Fb', '/glossary?topic=Weber', '/law-rules?name=Weber', '/search?query=Weber&query=Weber']) {
      const res = await call(s, reads, at)
      assert.equal(res.status, 400, `${at}: ${res.text}`)
      assert.ok(!res.text.includes('Weber'), res.text)
    }
    assert.ok(!(await call(s, reads, '/search?query=Weber')).text.includes('Weber'), 'der Suchtext steht nicht in der Antwort')
    const doc = (await call(s, reads, '/openapi.json')).body
    assert.match(doc.paths['/glossary'].get.description, /Kein besonderes Recht nötig/)
    assert.match(doc.paths['/search'].get.description, /Nötiges Recht: „Lesen“/)
  } finally {
    await s.stop()
  }
})
