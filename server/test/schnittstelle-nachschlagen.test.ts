// Rechtsregeln und Lexikon über die Schnittstelle (#1304), ohne Server: vollständig, klein genug und ohne eigenes Recht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GLOSSARY } from '../../shared/glossary.ts'
import { LAW_PARAMS } from '../../shared/law/params.ts'
import { LAW_AS_OF } from '../../shared/law/register.ts'
import { RULES } from '../../shared/law/rules.ts'
import type { Caller, Source } from '../src/api/action.ts'
import { LOOKUP_ACTIONS } from '../src/api/lookup.ts'
import { runAction } from '../src/api/routes.ts'

// Ein Zugang, der sonst nichts darf, und eine Quelle, die jeden Griff in den Bestand meldet
const nobody: Caller = { keyId: 'k', granted: new Set(), properties: [] }
const nothing = new Proxy({}, { get: () => assert.fail('greift auf den Bestand zu') }) as Source
const ask = (name: string, input: object = {}): Promise<any> => runAction(LOOKUP_ACTIONS.find((a) => a.spec.name === name) ?? assert.fail(name), input, nobody, nothing)
// Ein Teil im KI-Paket (MAX_PART in mcp/src/tools.ts)
const LIMIT = 40_000

test('Rechtsregeln: jede Regel und jeder Wert steht in der Liste und lässt sich einzeln abrufen, mit Fundstelle, Gültigkeit und Stand', async () => {
  const { rules, lawAsOf } = await ask('list_law_rules')
  assert.equal(lawAsOf, LAW_AS_OF)
  assert.equal(new Set(rules.map((r: any) => r.id)).size, RULES.length + LAW_PARAMS.length, 'jede Kennung einmal')
  assert.ok(JSON.stringify(rules).length < LIMIT, String(JSON.stringify(rules).length))
  for (const { id, title } of rules) {
    const one = await ask('get_law_rule', { ruleId: id })
    assert.equal(one.title, title)
    assert.ok(JSON.stringify(one).length < LIMIT, id)
    assert.ok(one.versions.length > 0 && one.versions.every((v: any) => v.text !== ''), id)
    if (one.kind === 'value') for (const v of one.versions) assert.ok(v.source.cite && /^https:/.test(v.source.url) && v.source.retrievedOn <= LAW_AS_OF, id)
  }
  const rate = await ask('get_law_rule', { ruleId: 'ustg.standard-rate' })
  assert.deepEqual(rate.versions.map((v: any) => [v.text, v.validFrom, v.validTo]), [['19 %', '2007-01-01', '2020-06-30'], ['16 %', '2020-07-01', '2020-12-31'], ['19 %', '2021-01-01', null]])
  assert.equal((await ask('get_law_rule', { ruleId: 'tv-signal' })).versions[0].validTo, '2024-06-30')
})

test('Lexikon: jeder Begriff steht in der Liste und kommt einzeln vollständig', async () => {
  const { terms } = await ask('list_glossary')
  assert.deepEqual(terms.map((t: any) => t.id).sort(), Object.keys(GLOSSARY).sort())
  assert.ok(JSON.stringify(terms).length < LIMIT, String(JSON.stringify(terms).length))
  for (const [id, t] of Object.entries(GLOSSARY)) {
    const said = await ask('get_glossary_term', { termId: id })
    assert.ok(JSON.stringify(said).length < LIMIT, id)
    // Jeder Text des Begriffs kommt an, auch in einem Feld, das später dazukommt
    const leaves = (v: unknown): string[] => (typeof v === 'string' ? [v] : v !== null && typeof v === 'object' ? Object.values(v).flatMap(leaves) : [])
    const got = new Set(leaves(said))
    for (const text of leaves(t)) assert.ok(got.has(text), `${id}: ${text.slice(0, 60)}`)
  }
})

test('Nachschlagen: Der Suchtext findet, was in Titel, Text und Fundstelle steht, den Titel zuerst', async () => {
  const laws = async (query: string): Promise<string[]> => (await ask('list_law_rules', { query })).rules.map((r: any) => r.id)
  assert.equal((await laws('Kappungsgrenze'))[0], 'bgb.rent-cap')
  assert.ok((await laws('§ 556')).includes('bgb.deadline-months'))
  assert.ok((await laws('§556')).includes('bgb.deadline-months'))
  assert.deepEqual(await laws('gibtesnicht'), [])
  assert.deepEqual(await laws('€€'), [])
  const terms = (await ask('list_glossary', { query: 'annuitat' })).terms
  assert.equal(terms[0].id, 'annuity')
  const tax = (await ask('list_glossary', { topic: 'tax' })).terms
  assert.ok(tax.length > 5 && tax.every((t: any) => t.topic === 'tax'))
})

test('Nachschlagen: Unbekanntes ist ein deutscher Satz ohne die Eingabe', async () => {
  for (const id of ['Weber', 'constructor', '__proto__', 'toString']) {
    for (const [name, key] of [['get_law_rule', 'ruleId'], ['get_glossary_term', 'termId']] as const) {
      await assert.rejects(ask(name, { [key]: id }), (e: Error) => /gibt es|ungültig/.test(e.message) && !e.message.includes(id))
    }
  }
  for (const query of ['x', ' x ', 'x'.repeat(201)]) await assert.rejects(ask('list_glossary', { query }), /Suchtext ist ungültig/)
})
