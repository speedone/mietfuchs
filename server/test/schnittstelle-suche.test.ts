// Suche und Posteingang der Schnittstelle (#1304) ohne Server, über zufällige Bestände und Zugänge: Keine Antwort verrät, was
// außerhalb der Freigabe liegt. Gegen den echten Server prüfen api-schnittstelle-find.test.ts und api-schnittstelle-texte.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { KeyPermission } from '../../shared/accessKeys.ts'
import type { ApiStock, Caller, Source } from '../src/api/action.ts'
import { FIND_ACTIONS, type InboxFile } from '../src/api/find.ts'
import { HITS_PER_ANSWER, RECEIPTS_PER_ANSWER } from '../src/api/findSpecs.ts'
import { runAction } from '../src/api/routes.ts'

const [SEARCH, INBOX] = FIND_ACTIONS as [typeof FIND_ACTIONS[0], typeof FIND_ACTIONS[0]]
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const letters = (rnd: () => number): string => Array.from({ length: 6 }, () => 'bcdfghjklmnpqrstvwxz'[Math.floor(rnd() * 20)]).join('')

type World = { stock: ApiStock, inbox: InboxFile[], claims: Map<string, any[]>, words: { propertyId: string | null, need: KeyPermission | null, amount?: true, value: string }[] }
// `bank` füllt Kontakt- und Bankdaten: Mit einem anderen Startwert entsteht derselbe Bestand mit anderen
function worldOf(seed: number, { bank = 1, keep = () => true }: { bank?: number, keep?: (propertyId: string | null) => boolean } = {}): World {
  const rnd = random(seed)
  const nameRnd = random(seed * 31 + 1)
  const bankRnd = random(seed * 37 + bank)
  const words: World['words'] = []
  const text = (propertyId: string | null, need: KeyPermission | null): string => {
    const value = need === 'bank' ? `DE${10 + Math.floor(bankRnd() * 89)} ${Array.from({ length: 4 }, () => String(1000 + Math.floor(bankRnd() * 8999))).join(' ')} 00` : `Name${letters(nameRnd)}`
    words.push({ propertyId, need, value })
    return value
  }
  const amountOf = (propertyId: string | null): number => {
    const cents = 100_001 + Math.floor(rnd() * 90_000_000)
    words.push({ propertyId, need: null, amount: true, value: `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}` })
    return cents
  }
  const day = (): string => `202${3 + Math.floor(rnd() * 3)}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 10)}`
  const stock: any = { settings: { landlordName: '', address: '', iban: '', paymentDeadlineDays: 30 }, properties: [], units: [], tenancies: [], costItems: [], payments: [], claimPayments: [], meters: [], readings: [], heatingPlants: [], closedSettlements: [] }
  const claims = new Map<string, any[]>()
  const inbox: InboxFile[] = []
  const count = 2 + Math.floor(rnd() * 3)
  for (let i = 0; i < count; i++) {
    const p = `haus${i}x`
    stock.properties.push({ id: p, name: text(p, null), address: text(p, null), landlordName: text(p, null), landlordAddress: 'x', iban: text(p, 'bank'), kind: 'mfh', archivedOn: null })
    claims.set(p, [])
    for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) {
      const [u, t] = [`${p}-unit${k}`, `${p}-tenancy${k}`]
      stock.units.push({ id: u, propertyId: p, name: text(p, null), floor: text(p, null), address: '', areaM2: 50 })
      stock.tenancies.push({ id: t, unitId: u, tenantName: text(p, null), email: text(p, 'bank'), phone: text(p, 'bank'), correspondenceAddress: text(p, 'bank'), tenantNumber: text(p, null), iban: text(p, 'bank'), start: day(), end: null })
      stock.meters.push({ id: `${p}-meter${k}`, propertyId: p, unitId: rnd() < 0.5 ? u : null, type: rnd() < 0.5 ? 'strom' : 'kaltwasser', name: text(p, null), meterNumber: text(p, null), marketLocation: text(p, 'bank'), unit: 'kWh' })
      stock.payments.push({ id: `${p}-payment${k}`, tenancyId: t, date: day(), amountCents: amountOf(p), kind: 'rent', note: text(p, null) })
      // Dieselbe Art kommt überall vor, eine eigene Kostenart ist Freitext
      stock.costItems.push({ id: `${p}-cost${k}`, propertyId: p, period: '2025-01', category: rnd() < 0.6 ? 'Grundsteuer' : text(p, null), description: text(p, null), vendor: text(p, null), amountCents: amountOf(p), key: 'area' })
      claims.get(p)?.push({ tenancyId: t, claimId: `${p}-claim${k}`, amountCents: amountOf(p), date: day(), label: text(p, null), superseded: rnd() < 0.2 })
    }
  }
  for (let i = 0; i < 6; i++) {
    const at = rnd() < 0.3 ? null : `haus${Math.floor(rnd() * count)}x`
    const read = rnd() < 0.7 ? at : `haus${Math.floor(rnd() * count)}x`
    inbox.push({ sha256: `${String(at)}-receipt${i}`, propertyId: at, readPropertyId: read, year: 2025, receivedAt: `2025-0${1 + Math.floor(rnd() * 2)}-01T00:00:00Z`, status: 'toReview', invoiceDate: day(), readTotalCents: amountOf(at), fileName: text(at, null), issuer: text(at, null) })
  }
  const own = (x: { propertyId: string | null }) => keep(x.propertyId)
  const units = stock.units.filter(own)
  const unitIds = new Set(units.map((u: any) => u.id))
  const tenancies = stock.tenancies.filter((t: any) => unitIds.has(t.unitId))
  const tenancyIds = new Set(tenancies.map((t: any) => t.id))
  return {
    stock: { ...stock, properties: stock.properties.filter((p: any) => keep(p.id)), units, tenancies, meters: stock.meters.filter(own), costItems: stock.costItems.filter(own), payments: stock.payments.filter((p: any) => tenancyIds.has(p.tenancyId)) },
    inbox: inbox.filter((f) => keep(f.propertyId) && (f.readPropertyId === null || keep(f.readPropertyId))), claims, words,
  }
}
const sourceOf = (w: World): Source => ({ stock: async () => w.stock, today: () => '2026-05-01', find: { inbox: async () => w.inbox, claims: async (p: string) => w.claims.get(p) ?? [] } }) as unknown as Source
const callerOf = (granted: readonly KeyPermission[], properties: Caller['properties']): Caller => ({
  keyId: 'k', granted: new Set(granted), properties,
})
const ask = (w: World, caller: Caller, query: string, more: object = {}): Promise<any> => runAction(SEARCH, { query, ...more }, caller, sourceOf(w))
const inboxFor = (w: World, caller: Caller, more: object = {}): Promise<any> => runAction(INBOX, more, caller, sourceOf(w))

test('Invariante: Keine Antwort der Suche und des Posteingangs trägt eine Kennung, einen Namen oder Betrag außerhalb der Freigabe, und Verborgenes ändert sie nicht', async () => {
  let asked = 0
  let hits = 0
  let hidden = 0
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = random(seed * 7919)
    const world = worldOf(seed)
    const all = world.stock.properties.map((p) => p.id)
    const properties = rnd() < 0.25 ? 'all' as const : all.filter(() => rnd() < 0.5)
    const granted: KeyPermission[] = ['read', ...(rnd() < 0.4 ? ['bank' as const] : [])]
    const caller = callerOf(granted, properties)
    const free = (id: string | null) => properties === 'all' || (id !== null && properties.includes(id))
    const secret = world.words.filter((w) => !free(w.propertyId) || (w.need !== null && !granted.includes(w.need)))
    // Derselbe Bestand ohne die fremden Objekte und mit anderen Kontakt- und Bankdaten, wo das Recht fehlt
    const other = worldOf(seed, { bank: granted.includes('bank') ? 1 : 2, keep: free })
    const check = (answer: unknown, twin: unknown, at: string) => {
      const said = JSON.stringify(answer)
      assert.equal(said, JSON.stringify(twin), `${at}: Verborgenes ändert die Antwort`)
      for (const w of secret) assert.ok(!said.includes(w.amount ? `:${w.value.replace(',', '')}` : w.value), `${at}: ${w.value}`)
      for (const id of all) if (!free(id)) assert.ok(!said.includes(id), `${at}: ${id}`)
    }
    const pick = <T>(list: readonly T[], n: number): T[] => [...list].sort(() => rnd() - 0.5).slice(0, n)
    const queries = [...pick(world.words, 12), ...pick(secret, 12)].flatMap(({ value }) => [value, value.replaceAll(' ', ''), value.slice(0, 5)])
    for (const query of [...queries, ...all, 'Name', 'DE', '2025', '03.2024', 'Zahlung', 'Objekt', 'Grundsteuer', 'Andere', 'Strom', 'Beleg', 'rückstand', 'undefined', 'null', 'false']) {
      const answer = await ask(world, caller, query)
      check(answer, await ask(other, caller, query), `Bestand ${seed}, „${query}“`)
      asked++
      hits += answer.totalHits
      if (secret.some((w) => w.value === query) && answer.totalHits === 0) hidden++
    }
    check(await inboxFor(world, caller), await inboxFor(other, caller), `Bestand ${seed}, Posteingang`)
  }
  assert.ok(asked > 2000 && hits > 3000 && hidden > 250, `${asked} Fragen, ${hits} Treffer, ${hidden} verborgene`)
})

test('Suche: Mit den Rechten findet sie jeden Namen, jeden Betrag und jede IBAN, auch ohne Leerzeichen', async () => {
  const caller = callerOf(['read', 'bank'], 'all')
  for (let seed = 1; seed <= 10; seed++) {
    const w = worldOf(seed)
    const notes = new Set([...w.stock.payments.map((p) => p.note), ...[...w.claims.values()].flat().filter((c) => c.superseded).flatMap((c) => [c.label, `${Math.floor(c.amountCents / 100)},${String(c.amountCents % 100).padStart(2, '0')}`])])
    for (const { value } of w.words) {
      const { totalHits } = await ask(w, caller, value)
      assert.equal(totalHits > 0, !notes.has(value), value)
      if (value.startsWith('DE')) assert.ok((await ask(w, caller, value.replaceAll(' ', ''))).totalHits > 0, value)
    }
  }
})

test('Suche: Der genannte Mieter steht vor seinen Zahlungen, Teile hängen lückenlos aneinander', async () => {
  const w = worldOf(3)
  const caller = callerOf(['read'], 'all')
  const t = w.stock.tenancies[0] ?? assert.fail('ohne Mieter')
  const [first] = (await ask(w, caller, t.tenantName)).hits
  assert.deepEqual([first.kind, first.id], ['tenancy', t.id])
  const template = w.stock.payments[0] ?? assert.fail('ohne Zahlung')
  w.stock.payments = Array.from({ length: HITS_PER_ANSWER * 2 + 7 }, (_, i) => ({ ...template, id: `z${i}` }))
  const seen: string[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const page = await ask(w, caller, 'Zahlung', { kind: 'payment', offset: String(offset) })
    assert.equal(page.totalHits, HITS_PER_ANSWER * 2 + 7)
    assert.ok(page.hits.length <= HITS_PER_ANSWER)
    seen.push(...page.hits.map((h: any) => h.id))
    offset = page.nextOffset
  }
  assert.equal(new Set(seen).size, HITS_PER_ANSWER * 2 + 7)
})

test('Posteingang: Ohne Objekt nur für einen Zugang ohne Objektgrenze; ein gesperrtes Objekt gleicht einem unbekannten', async () => {
  const file = (over: Partial<InboxFile>): InboxFile => ({ sha256: 'a', propertyId: null, readPropertyId: null, year: null, receivedAt: '2025-01-01T00:00:00Z', status: 'notEvaluated', invoiceDate: null, readTotalCents: null, fileName: 'Rechnung.pdf', issuer: null, ...over })
  const w = { ...worldOf(2), inbox: [file({ sha256: 'lose' }), file({ sha256: 'eigen', propertyId: 'haus0x' }), file({ sha256: 'zwei', propertyId: 'haus0x', readPropertyId: 'haus1x' }), file({ sha256: 'fremd', propertyId: 'haus1x' })] }
  const ids = async (properties: Caller['properties'], more: object = {}) => (await inboxFor(w, callerOf(['read'], properties), more)).receipts.map((r: any) => r.sha256).sort()
  assert.deepEqual(await ids('all'), ['eigen', 'fremd', 'lose', 'zwei'])
  assert.deepEqual(await ids('all', { propertyId: 'haus0x' }), ['eigen', 'zwei'])
  assert.deepEqual(await ids(['haus0x']), ['eigen'], 'die Auswertung nennt ein gesperrtes Objekt')
  assert.deepEqual(await ids([]), [])
  assert.equal((await inboxFor(w, callerOf(['read'], ['haus0x']))).withoutPropertyHidden, true)
  const sentence = (propertyId: string, action: typeof ask | typeof inboxFor) => (action === ask ? ask(w, callerOf(['read'], ['haus0x']), 'x1', { propertyId }) : inboxFor(w, callerOf(['read'], ['haus0x']), { propertyId })).then(() => assert.fail('nicht abgelehnt'), (e: Error) => e.message)
  for (const a of [ask, inboxFor]) assert.equal(await sentence('haus1x', a), await sentence('gibt-es-nicht', a))
  const many = { ...w, inbox: Array.from({ length: RECEIPTS_PER_ANSWER + 3 }, (_, i) => file({ sha256: `b${i}` })) }
  const page = await inboxFor(many, callerOf(['read'], 'all'))
  assert.deepEqual([page.receipts.length, page.nextOffset, page.totalReceipts], [RECEIPTS_PER_ANSWER, RECEIPTS_PER_ANSWER, RECEIPTS_PER_ANSWER + 3])
  assert.equal((await inboxFor(many, callerOf(['read'], 'all'), { offset: String(page.nextOffset) })).receipts.length, 3)
})

test('Suche: Ohne das Leserecht gibt es weder Treffer noch Posteingang', async () => {
  const w = worldOf(1)
  for (const granted of [[], ['writeReadings'], ['bank']] as KeyPermission[][]) {
    await assert.rejects(ask(w, callerOf(granted, 'all'), 'Name'), /Lesen/)
    await assert.rejects(inboxFor(w, callerOf(granted, 'all')), /Lesen/)
  }
})
