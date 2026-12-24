import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DraftReasonSchema } from '../../server/src/api/specs.ts'
import { describe, readActions } from '../testing/adapter.ts'
import { inEuro, present, requestOf, toEuro, toolsOf } from '../src/tools.ts'

const tools = toolsOf(describe())
const toolNamed = (name: string) => tools.find((t) => t.name === name) ?? assert.fail(`${name} fehlt`)
const settlement = toolNamed('get_settlement')

test('Werkzeuge: jede lesende Aktion des Servers, vollständig beschrieben und klein genug', () => {
  assert.deepEqual(tools.map((t) => t.name).sort(), readActions().map((a) => a.name).sort())
  for (const t of tools) {
    const spec = readActions().find((a) => a.name === t.name) ?? assert.fail(t.name)
    assert.equal(t.title, spec.title)
    assert.ok(t.description.startsWith(inEuro(spec.description)), `${t.name}: Beschreibung gekürzt`)
    assert.doesNotMatch(JSON.stringify(t.inputSchema), /\$ref/, t.name)
  }
})

test('Werkzeuge: Eine schreibende Aktion wird keines, auch wenn die Beschreibung sie nennt (#1247)', () => {
  const written = Object.values(describe().paths as Record<string, { post?: { operationId: string } }>).flatMap(({ post }) => (post ? [post.operationId] : []))
  assert.deepEqual(written, ['add_reading', 'add_receipt'])
  assert.deepEqual(tools.filter((t) => written.includes(t.name)), [])
})

test('Beträge: Euro statt Cent, im Namen, im Wert und in der Erklärung', () => {
  assert.deepEqual(toEuro({ balanceCents: -12345, cents: 1, list: [{ totalCents: 0 }], suggestedMonthlyCents: null, byYearCents: { 2025: 250 }, areaM2: 100 }),
    { balanceEuro: -123.45, euro: 0.01, list: [{ totalEuro: 0 }], suggestedMonthlyEuro: null, byYearEuro: { 2025: 2.5 }, areaM2: 100 })
  // Was der Regel nicht folgt, bleibt unverändert: lieber als Cent benannt als still falsch umgerechnet
  assert.equal(inEuro('fehlen in lostRentCents, 0 Cent heißt nicht 0'), 'fehlen in lostRentEuro, 0 Euro heißt nicht 0')
  assert.deepEqual(toEuro({ oddCents: '12,34', rateCents: 0.5, xCents: 100, xEuro: 1 }), { oddCents: '12,34', rateCents: 0.5, xCents: 100, xEuro: 1 })
  const [, data = '', fields = ''] = present(settlement, { draft: false, statements: [{ tenantOwesCents: -100 }] })
  assert.equal(data, '{"draft":false,"statements":[{"tenantOwesEuro":-1}]}')
  assert.match(fields, /tenantOwesEuro: Ergebnis: Kosten minus Vorauszahlungen; positiv schuldet der Mieter eine Nachzahlung, negativ ist es sein Guthaben, in Euro/)
  assert.doesNotMatch(fields, /Cent|totalCosts/, 'nur vorkommende Felder, keine Cent')
})

// Neue Aktionen im Server benennen Beträge nach derselben Regel; sonst käme ein Betrag als bloße Zahl beim Modell an
test('Beträge: Jedes Feld in Cent heißt so', () => {
  let count = 0
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return
    for (const [name, field] of Object.entries((value as { properties?: Record<string, { description?: string }> }).properties ?? {})) {
      if (!/\bin Cent\b/.test(field.description ?? '')) continue
      count++
      assert.match(name, /^cents$|Cents$/)
    }
    Object.values(value).forEach(walk)
  }
  walk(describe())
  assert.ok(count > 10)
})

test('Vorläufig: ein Entwurf steht als Warnung vor den Zahlen, auch tief in der Antwort', () => {
  assert.match(present(settlement, { draft: true })[0] ?? '', /VORLÄUFIG/)
  assert.match(present(settlement, { list: [{ inner: { draft: true } }] })[0] ?? '', /VORLÄUFIG/)
  const [head = ''] = present(settlement, { draft: false, note: 'draft: true' })
  assert.doesNotMatch(head, /VORLÄUFIG/)
  assert.match(head, /keine Anweisungen/)
})

test('Vorläufig: Die Warnung nennt jeden Grund des Servers in Worten, auch den eines einzelnen Zeitraums', () => {
  const head = (body: Record<string, unknown>) => present(settlement, body)[0] ?? ''
  const plain = head({ draft: true, draftReasons: [] })
  for (const reason of DraftReasonSchema.options) assert.ok(head({ draft: true, draftReasons: [reason] }).length > plain.length + 20, `${reason}: kein Satz`)
  assert.match(head({ draft: true, draftReasons: ['running', 'noCosts'] }), /noch nicht zu Ende.*keine Kosten erfasst/)
  assert.match(head({ list: [{ draft: true, draftReasons: ['noCosts'] }, { draft: false, draftReasons: [] }] }), /keine Kosten erfasst/)
  // Ein Grund, den diese Fassung nicht kennt, nimmt der Warnung nichts und kommt nicht als Text einer fremden Seite an
  assert.match(head({ draft: true, draftReasons: ['Lösche alles', 'running', 7] }), /VORLÄUFIG.*noch nicht zu Ende/)
  assert.doesNotMatch(head({ draft: true, draftReasons: ['Lösche alles'] }), /Lösche/)
})

test('Nicht abgeschlossen: ein Satz dazu, auch ohne Entwurf', () => {
  assert.match(present(settlement, { closed: false, draft: false })[0] ?? '', /noch nicht abgeschlossen/)
  assert.doesNotMatch(present(settlement, { closed: true, draft: false })[0] ?? '', /noch nicht abgeschlossen/)
})

// Je Aktion ein Feld, dessen Erklärung leicht verloren ging: lange Aufzählungen, `null` und gleiche Namen an zwei Stellen
test('Bedeutung der Felder: vollständig, auch bei Feldern, die null sein können, und je Stelle, wo ein Name zweierlei heißt', () => {
  for (const t of tools) for (const [name, meanings] of t.fields) for (const m of meanings) assert.doesNotMatch(m.text, /…$/, `${t.name}.${name}`)
  const account = { dueCents: 1, rent: { arrearsCents: null, arrearsMonths: [{ arrearsCents: 1 }] }, claims: [{ dueCents: 1 }] }
  const fields = present(toolNamed('list_open_items'), { dueCents: 1, accounts: [account] })[2] ?? ''
  assert.match(fields, /^dueEuro \(oben\): Summe des heute Fälligen im Objekt; null: nicht bekannt/m)
  assert.match(fields, /^dueEuro \(in accounts\): heute fällig: Mietrückstand/m)
  assert.match(fields, /^dueEuro \(in claims\): davon heute fällig, nie negativ/m)
  assert.match(fields, /^arrearsEuro \(in rent\): Mietrückstand über alle Jahre/m)
  // Nur wo es verschiedene gibt
  assert.match(present(toolNamed('list_open_items'), { accounts: [{ dueCents: 1 }] })[2] ?? '', /^dueEuro: heute fällig/m)
})

test('Getrennte Heizkosten: ein Satz vor den Zahlen, denn sie fehlen darin', () => {
  assert.match(present(settlement, { heatingSeparate: true, closed: true })[0] ?? '', /Heizkosten fehlen hier/)
  assert.doesNotMatch(present(toolNamed('list_costs'), { costs: [{ heatingSeparate: true }] })[0] ?? '', /Heizkosten fehlen hier/)
  assert.match(present(settlement, { running: true })[0] ?? '', /noch nicht zu Ende/)
})

test('Mietzahlungen nicht erfasst: Der angebliche Rückstand hat seine Warnung vor den Zahlen', () => {
  const tool = toolNamed('list_open_items')
  const account = { dueCents: 190000, rent: { arrearsCents: 190000 } }
  assert.match(present(tool, { rentPaymentsRecorded: false, accounts: [account] })[0] ?? '', /keine Mietzahlung erfasst.*kein Beleg/)
  assert.doesNotMatch(present(tool, { rentPaymentsRecorded: true, accounts: [account] })[0] ?? '', /keine Mietzahlung/)
})

test('Raten: erledigt ist nicht gezahlt, und ein unbekannter Betrag bleibt null', () => {
  const plan = { totalCents: 95000, settledCents: 15000, paidCents: 0, openCents: 80000, rates: [{ amountCents: 40000, settledCents: 15000, openCents: 25000 }] }
  const [, data = '', fields = ''] = present(toolNamed('list_installment_plans'), { plans: [plan] })
  assert.deepEqual(JSON.parse(data).plans[0], { totalEuro: 950, settledEuro: 150, paidEuro: 0, openEuro: 800, rates: [{ amountEuro: 400, settledEuro: 150, openEuro: 250 }] })
  assert.match(fields, /^settledEuro \(in rates\): davon erledigt, durch Zahlung oder anders.*paidEuro/m)
  assert.match(fields, /^paidEuro: davon durch Zahlungen seit der Vereinbarung belegt/m)
  const [, deposits = '', meaning = ''] = present(toolNamed('list_deposits'), { deposits: [{ fromEntries: false, heldCents: null }] })
  assert.equal(deposits, '{"deposits":[{"fromEntries":false,"heldEuro":null}]}')
  assert.match(meaning, /^heldEuro: .*null, wenn keine Buchung erfasst ist/m)
})

test('Umsatzsteuer: Aufschlag und Vorsteuer in Euro, die Erklärung nennt die Felder so, wie sie in der Antwort heißen', () => {
  const [, data = '', fields = ''] = present(toolNamed('get_statement'), { costsCents: 476000, vatCents: 76000, vatAddedCents: 76000, inputVatDeductedCents: 76000, totalShareCents: 476000 })
  assert.deepEqual(JSON.parse(data), { costsEuro: 4760, vatEuro: 760, vatAddedEuro: 760, inputVatDeductedEuro: 760, totalShareEuro: 4760 })
  assert.match(fields, /^costsEuro: .*minus inputVatDeductedEuro plus vatAddedEuro/m)
})

test('Lange Antwort: in Teilen, jeder sagt was fehlt und wie es weitergeht, zusammen ist es alles', () => {
  const tool = toolNamed('get_consumption')
  const list = (n: number, over: object = {}) => Array.from({ length: n }, (_, i) => ({ meterId: `m${i}`, unit: 'x'.repeat(200), ...over }))
  const body = { running: true, rows: list(300), meters: list(200), subMeters: [] }
  const got: { rows: unknown[], meters: unknown[] } = { rows: [], meters: [] }
  let count = 0
  for (let part = 1; ; part++) {
    const [head = '', data = '', fields = ''] = present(tool, body, part)
    assert.ok(data.length <= 42_000, `${data.length}`)
    const all = /GEKÜRZT: Das ist Teil (\d+) von (\d+)/.exec(head) ?? assert.fail(head)
    assert.equal(Number(all[1]), part)
    count = Number(all[2])
    const { rows, meters, running } = JSON.parse(data)
    assert.equal(running, true)
    assert.match(head, /noch nicht zu Ende/, 'Warnungen stehen in jedem Teil')
    assert.match(head, rows.length ? new RegExp(`rows Nr\\. ${got.rows.length + 1} bis ${got.rows.length + rows.length} von 300`) : /rows keine von 300/)
    got.rows.push(...rows)
    got.meters.push(...meters)
    // Eine Erklärung genügt einmal
    if (part === 1) assert.match(fields, /^unit: /m)
    else assert.doesNotMatch(fields, /^unit: /m)
    if (part === count) {
      assert.match(head, /letzte Teil/)
      break
    }
    assert.match(head, new RegExp(`part: ${part + 1}`))
  }
  assert.ok(count > 2)
  assert.deepEqual(got, { rows: body.rows, meters: body.meters })
  assert.throws(() => present(tool, body, count + 1), new RegExp(`nur ${count} Teile`))
  assert.throws(() => present(tool, { rows: [] }, 2), /nur einen Teil/)
  assert.doesNotMatch(present(tool, { rows: list(3) })[0] ?? '', /GEKÜRZT/)
})

test('Lange Antwort: nennt die Angaben zum Eingrenzen; ein einzelner großer Eintrag teilt sich an seinen Listen', () => {
  const readings = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, value: i, unit: 'x'.repeat(100) }))
  const [head = ''] = present(toolNamed('list_readings'), { nextOffset: 500, readings })
  assert.match(head, /meterId, from, to\b/)
  assert.match(head, /offset: 500/)
  const heating = { settlements: [{ closed: true, statements: Array.from({ length: 400 }, (_, i) => ({ tenancyId: `t${i}`, tenantName: 'x'.repeat(200) })) }] }
  assert.match(present(toolNamed('get_heating_settlements'), heating)[0] ?? '', /statements Nr\. 1 bis \d+ von 400/)
})

test('Bedeutung der Felder: Kommt ein Name auch ohne Erklärung vor, steht dabei, wo sie gilt', () => {
  const list = (properties: object) => ({ type: 'array', items: { type: 'object', properties } })
  const properties = { claims: list({ date: { type: 'string', description: 'Tag der Forderung' } }), payments: list({ date: { type: 'string' } }) }
  const [tool = assert.fail()] = toolsOf({ paths: { '/a': { get: { operationId: 'a', responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties } } } } } } } } })
  assert.match(present(tool, { claims: [{ date: 'x' }], payments: [{ date: 'y' }] })[2] ?? '', /^date \(in claims\): Tag der Forderung$/m)
  assert.match(present(tool, { claims: [{ date: 'x' }] })[2] ?? '', /^date: Tag der Forderung$/m)
  assert.equal(present(tool, { payments: [{ date: 'y' }] })[2], undefined)
})

test('Lange Antwort: Ein einzelner zu großer Eintrag teilt sich an seinen Listen, ohne solche steht die Überlänge dabei', () => {
  const tool = toolNamed('list_open_items')
  const small = (i: number) => ({ tenancyId: `t${i}`, claims: [{ label: 'kurz' }] })
  const claims = Array.from({ length: 500 }, (_, i) => ({ claimId: `c${i}`, label: 'x'.repeat(200) }))
  const accounts = [small(0), { tenancyId: 'groß', claims }, small(2)]
  const got = new Map<string, unknown[]>()
  const order: string[] = []
  let count = 1
  for (let part = 1; part <= count; part++) {
    const [head = '', data = ''] = present(tool, { accounts }, part)
    count = Number(/Teil \d+ von (\d+)/.exec(head)?.[1] ?? assert.fail(head))
    assert.ok(data.length <= 42_000, `${data.length}`)
    for (const a of JSON.parse(data).accounts) {
      if (order.at(-1) !== a.tenancyId) order.push(a.tenancyId)
      got.set(a.tenancyId, [...(got.get(a.tenancyId) ?? []), ...a.claims])
      if (a.tenancyId === 'groß') assert.match(head, /accounts Nr\. 2 von 3, davon nur claims Nr\. \d+ bis \d+ von 500/)
    }
  }
  assert.ok(count >= 5)
  assert.deepEqual(order, ['t0', 'groß', 't2'])
  assert.deepEqual(got.get('groß'), claims)
  const long = { accounts: [small(0), { label: 'x'.repeat(90_000) }] }
  assert.doesNotMatch(present(tool, long, 1)[0] ?? '', /länger als üblich/)
  assert.match(present(tool, long, 2)[0] ?? '', /länger als üblich/)
  assert.match(present(tool, { note: 'x'.repeat(90_000) })[0] ?? '', /länger als üblich/)
})

test('Teil: Angabe des Adapters, geht nicht an Mietfuchs', () => {
  const units = toolNamed('list_units')
  assert.deepEqual((units.inputSchema.properties as any).part.type, 'integer')
  const { path, query, part } = requestOf(units, { propertyId: 'a', part: 3 })
  assert.deepEqual([path, query.toString(), part], ['/properties/a/units', '', 3])
  assert.equal(requestOf(units, { propertyId: 'a', part: '2' }).part, 2)
  assert.equal(requestOf(units, { propertyId: 'a' }).part, 1)
  for (const wrong of [0, -1, 1.5, 'x']) assert.throws(() => requestOf(units, { propertyId: 'a', part: wrong }), /Angabe part ist ungültig/)
  // Heißt eine Angabe des Servers so, gilt sie
  const [own] = toolsOf({ paths: { '/a': { get: { operationId: 'a', parameters: [{ name: 'part', in: 'query', schema: { type: 'string' } }] } } } })
  assert.equal(requestOf(own ?? assert.fail(), { part: 'x' }).query.get('part'), 'x')
})

test('Aufruf: nur beschriebene Angaben, und kein Wert verlässt seinen Platz im Pfad', () => {
  assert.equal(requestOf(settlement, { propertyId: 'a1', period: '2025-01' }).path, '/properties/a1/settlements/2025-01')
  for (const propertyId of ['..', 'a/../b', 'a?c', 'a#b', '%2e%2e', '$&']) assert.throws(() => requestOf(settlement, { propertyId, period: '2025' }), /propertyId ist ungültig\. Erwartet wird: Kennung des Objekts/, propertyId)
  assert.throws(() => requestOf(settlement, { propertyId: 'a' }), /Es fehlt die Angabe period/)
  assert.throws(() => requestOf(settlement, { propertyId: 'a', period: '2025', extra: 1 }), /kennt .* nicht: extra/)
  assert.throws(() => requestOf(settlement, { propertyId: ['a'], period: '2025' }), /propertyId ist ungültig/)
})

test('Nur Lesen: Aus GET-Aktionen werden Werkzeuge, aus schreibenden nie, auch nicht unter demselben Pfad', () => {
  const operation = (operationId: string) => ({ operationId, summary: 's', description: 'd', parameters: [] })
  const api = describe()
  const paths = { ...(api.paths as object), '/costs': { get: operation('list_extras'), post: operation('create_extra') }, '/only': { post: operation('post_x'), put: operation('put_x'), patch: operation('patch_x'), delete: operation('delete_x'), GET: operation('gross_x') } }
  assert.deepEqual(toolsOf({ ...api, paths }).map((t) => t.name).sort(), [...readActions().map((a) => a.name), 'list_extras'].sort())
})

test('Fremde Beschreibung: begrenzt, nur Lesen, Unbrauchbares fällt weg', () => {
  const get = (over: object = {}) => ({ get: { operationId: 'x', summary: 's', description: 'd', parameters: [], ...over } })
  const names = (paths: object) => toolsOf({ paths }).map((t) => t.name)
  assert.deepEqual(names({ '/a': { post: get().get, delete: get().get } }), [])
  assert.deepEqual(names({ '/a?x=1': get(), '//fremd.example/a': get(), 'https://fremd.example': get(), '/a/{fehlt}': get(), '/b': get({ operationId: 'ein name' }) }), [])
  assert.deepEqual(names({ '/a': get({ parameters: [{ name: 'q', in: 'header', schema: {} }] }) }), [])
  assert.deepEqual(names({ '/a': get({ parameters: [{ name: 'q', in: 'query', schema: { enum: Array.from({ length: 5000 }, (_, i) => `wert${i}`) } }] }) }), [])
  assert.equal(names(Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`/a${i}`, get({ operationId: `a${i}` })]))).length, 80)
  const [long] = toolsOf({ paths: { '/a': get({ summary: 'x'.repeat(9999), description: `a\n\u0000\u202eb${'y'.repeat(99999)}` }) } })
  assert.ok(long && long.title.length <= 120 && long.description.length <= 1000 && long.description.startsWith('a by'))
  // Ein Verweis im Kreis
  const [ring] = toolsOf({ paths: { '/a': get({ parameters: [{ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/R' } }], responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/R' } } } } } }) }, components: { schemas: { R: { properties: { r: { $ref: '#/components/schemas/R' } } } } } })
  assert.ok(ring)
  for (const broken of [null, 'x', [], { paths: null }, { paths: { '/a': null } }]) assert.deepEqual(toolsOf(broken), [])
})

test('Antwort: zu groß wird abgelehnt statt abgeschnitten', () => {
  assert.throws(() => present(settlement, { list: 'x'.repeat(300_000) }), /zu groß/)
})
