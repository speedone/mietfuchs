import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ACTIONS } from '../../server/src/api/handlers.ts'
import { describe } from '../testing/adapter.ts'
import { inEuro, present, requestOf, toEuro, toolsOf } from '../src/tools.ts'

const tools = toolsOf(describe())
const toolNamed = (name: string) => tools.find((t) => t.name === name) ?? assert.fail(`${name} fehlt`)
const settlement = toolNamed('get_settlement')

test('Werkzeuge: jede Aktion des Servers, vollständig beschrieben und klein genug', () => {
  assert.deepEqual(tools.map((t) => t.name).sort(), ACTIONS.map((a) => a.spec.name).sort())
  for (const t of tools) {
    const spec = ACTIONS.find((a) => a.spec.name === t.name)?.spec ?? assert.fail(t.name)
    assert.equal(t.title, spec.title)
    assert.ok(t.description.startsWith(inEuro(spec.description)), `${t.name}: Beschreibung gekürzt`)
    assert.doesNotMatch(JSON.stringify(t.inputSchema), /\$ref/, t.name)
  }
})

test('Beträge: Euro statt Cent, im Namen, im Wert und in der Erklärung', () => {
  assert.deepEqual(toEuro({ balanceCents: -12345, cents: 1, list: [{ totalCents: 0 }], suggestedMonthlyCents: null, byYearCents: { 2025: 250 }, areaM2: 100 }),
    { balanceEuro: -123.45, euro: 0.01, list: [{ totalEuro: 0 }], suggestedMonthlyEuro: null, byYearEuro: { 2025: 2.5 }, areaM2: 100 })
  // Was der Regel nicht folgt, bleibt unverändert: lieber als Cent benannt als still falsch umgerechnet
  assert.deepEqual(toEuro({ oddCents: '12,34', rateCents: 0.5, xCents: 100, xEuro: 1 }), { oddCents: '12,34', rateCents: 0.5, xCents: 100, xEuro: 1 })
  const [, data = '', fields = ''] = present(settlement, { draft: false, statements: [{ balanceCents: -100 }] })
  assert.equal(data, '{"draft":false,"statements":[{"balanceEuro":-1}]}')
  assert.match(fields, /balanceEuro: Ergebnis: Vorauszahlungen minus Kosten, positiv Guthaben, negativ Nachzahlung, in Euro/)
  assert.doesNotMatch(fields, /Cent|totalCosts/, 'nur vorkommende Felder, keine Cent')
})

// Neue Aktionen im Server benennen Beträge nach derselben Regel; sonst käme ein Betrag als bloße Zahl beim Modell an
test('Beträge: Jedes Feld in Cent heißt so', () => {
  let count = 0
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return
    for (const [name, field] of Object.entries((value as { properties?: Record<string, { description?: string }> }).properties ?? {})) {
      if (!/\bin Cent$/.test(field.description ?? '')) continue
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

test('Aufruf: nur beschriebene Angaben, und kein Wert verlässt seinen Platz im Pfad', () => {
  assert.equal(requestOf(settlement, { propertyId: 'a1', period: '2025-01' }).path, '/properties/a1/settlements/2025-01')
  for (const propertyId of ['..', 'a/../b', 'a?c', 'a#b', '%2e%2e', '$&']) assert.throws(() => requestOf(settlement, { propertyId, period: '2025' }), /propertyId ist ungültig\. Erwartet wird: Kennung des Objekts/, propertyId)
  assert.throws(() => requestOf(settlement, { propertyId: 'a' }), /Es fehlt die Angabe period/)
  assert.throws(() => requestOf(settlement, { propertyId: 'a', period: '2025', extra: 1 }), /kennt .* nicht: extra/)
  assert.throws(() => requestOf(settlement, { propertyId: ['a'], period: '2025' }), /propertyId ist ungültig/)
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
