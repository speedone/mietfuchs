// Zugänge für andere Programme (#1244), Kern ohne Server: Datei, Schlüssel, Rechte, Bezeichnungen, und die Texte des
// Rechenwegs ohne das Recht auf Namen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { KeyPermission } from '../../shared/accessKeys.ts'
import { keyBody, newDir } from '../testing/apiV1.ts'
import { apiErrors } from '../src/api/routes.ts'
import { RouteProblem } from '../src/requestContext.ts'
import { createAccessKeys } from '../src/api/keysServer.ts'
import { bearerOf, carriesKey, createKeyStore, KEYS_FILE, keyHashOf, letterOf, newKey } from '../src/api/keys.ts'
import { safeBasis, safeCategory, safeKeyLabel, safeSteps } from '../src/api/safeText.ts'

const TODAY = '2026-05-10'
function setup({ now = Date.parse(`${TODAY}T10:00:00Z`) } = {}) {
  const dataDir = newDir()
  const clock = { now, today: TODAY }
  const lines: string[] = []
  const open = () => createKeyStore({ dataDir, today: () => clock.today, now: () => clock.now, logError: (l) => lines.push(l) })
  const file = path.join(dataDir, KEYS_FILE)
  return { dataDir, clock, lines, open, file, read: () => JSON.parse(fs.readFileSync(file, 'utf8')) }
}

test('Zugang: Der Schlüssel steht nur in der Antwort, in der Datei nur sein Prüfwert', () => {
  const t = setup()
  const store = t.open()
  const { key, entry } = store.create(keyBody(), [])
  assert.match(key, /^mietfuchs_[A-Za-z0-9_-]{43}$/)
  const text = fs.readFileSync(t.file, 'utf8')
  assert.ok(!text.includes(key) && !text.includes(key.slice(10)))
  assert.ok(text.includes(keyHashOf(key)))
  assert.ok(!JSON.stringify([entry, store.list()]).includes(keyHashOf(key)), 'auch der Prüfwert geht nicht hinaus')
  assert.equal(store.match(key).status, 'ok')
  assert.equal(t.open().match(key).status, 'ok', 'auch nach einem Neustart')
  for (const wrong of ['', key.slice(0, -1), `${key}x`, key.toUpperCase(), key.slice(10), newKey()]) assert.equal(store.match(wrong).status, 'invalid', wrong)
  assert.deepEqual(fs.readdirSync(t.dataDir), [KEYS_FILE], 'keine Zwischendatei bleibt liegen')
  if (process.platform !== 'win32') assert.equal(fs.statSync(t.file).mode & 0o777, 0o600)
})

test('Zugang: widerrufen und abgelaufen gelten nicht, am letzten Tag noch', () => {
  const t = setup()
  const store = t.open()
  const a = store.create(keyBody({ name: 'A', expiresOn: '2026-05-10' }), [])
  const b = store.create(keyBody({ name: 'B' }), [])
  assert.equal(store.match(a.key).status, 'ok')
  t.clock.today = '2026-05-11'
  assert.equal(store.match(a.key).status, 'expired')
  assert.equal(store.list()[0]?.expired, true)
  store.remove(b.entry.id)
  assert.equal(store.match(b.key).status, 'invalid')
  assert.equal(t.open().match(b.key).status, 'invalid')
  assert.throws(() => store.remove(b.entry.id), /gibt es nicht/)
})

test('Zugang: Eine beschädigte Datei öffnet nichts, ein unbekanntes Recht gilt nicht', () => {
  const t = setup()
  const { key } = t.open().create(keyBody({ permissions: ['read', 'names'] }), [])
  const good = t.read()
  const write = (change: (entry: any) => void) => {
    const next = structuredClone(good)
    change(next.keys[0])
    fs.writeFileSync(t.file, JSON.stringify(next))
  }
  write((k) => { k.permissions = ['read', 'write', 'admin'] })
  const m = t.open().match(key)
  assert.deepEqual(m.status === 'ok' && m.key.permissions, ['read'])
  const broken: [string, (k: any) => void][] = [
    ['ohne Rechte', (k) => { delete k.permissions }], ['Objekte als Text', (k) => { k.properties = 'jedes' }], ['Objekte fehlen', (k) => { delete k.properties }],
    ['Ablauf unlesbar', (k) => { k.expiresOn = 'nie' }], ['Ablauf fehlt', (k) => { delete k.expiresOn }], ['Prüfwert zu kurz', (k) => { k.keyHash = 'ab' }], ['fremde Art', (k) => { k.kind = 'mensch' }],
  ]
  for (const [what, change] of broken) {
    write(change)
    const store = t.open()
    assert.equal(store.match(key).status, 'invalid', what)
    assert.match(store.problem() ?? '', /beschädigt/, what)
  }
  for (const text of ['', '{', '[]', '{"version":2,"keys":[]}', JSON.stringify({ ...good, version: 2 })]) {
    fs.writeFileSync(t.file, text)
    assert.equal(t.open().match(key).status, 'invalid', text)
  }
  // Ein gültiger Eintrag neben einem kaputten gilt ebenfalls nicht
  fs.writeFileSync(t.file, JSON.stringify({ version: 1, keys: [...good.keys, { id: 'x' }] }))
  const store = t.open()
  assert.equal(store.match(key).status, 'invalid')
  assert.ok(t.lines.every((l) => !l.includes(key)))
  // Neu anlegen schreibt eine frische Datei
  const fresh = store.create(keyBody({ name: 'Neu' }), [])
  assert.equal(store.problem(), null)
  assert.equal(t.open().match(fresh.key).status, 'ok')
})

test('Zugang: Angaben werden geprüft', () => {
  const t = setup()
  const store = t.open()
  const refused = (over: Record<string, unknown>, pattern: RegExp) => assert.throws(() => store.create({ ...keyBody(), ...over }, ['haus']), pattern)
  refused({ name: ' \u202e ' }, /Namen/)
  refused({ name: 'x'.repeat(61) }, /60 Zeichen/)
  refused({ kind: 'mensch' }, /wer den Zugang benutzt/)
  refused({ permissions: ['read', 'write'] }, /Rechte/)
  refused({ properties: [] }, /mindestens ein Objekt/)
  refused({ properties: undefined }, /mindestens ein Objekt/)
  refused({ properties: ['haus', 'fremd'] }, /gibt es nicht/)
  refused({ expiresOn: '2026-02-30' }, /kein gültiges Datum/)
  refused({ expiresOn: '2026-05-09' }, /Vergangenheit/)
  assert.throws(() => store.create(null, []), /Namen/)
  store.create(keyBody({ name: 'Doppelt' }), [])
  refused({ name: 'doppelt' }, /gibt es schon/)
  // Jedes Recht nur auf Wunsch; Namen und Bankdaten bringen das Lesen mit, Schreiben nicht
  refused({ permissions: [] }, /mindestens ein Recht/)
  const rights = (name: string, permissions: KeyPermission[]) => store.create(keyBody({ name, permissions }), []).entry.permissions
  assert.deepEqual(rights('liest', ['read']), ['read'])
  assert.deepEqual(rights('nennt', ['names']), ['read', 'names'])
  assert.deepEqual(rights('schreibt', ['addReceipts', 'writeReadings']), ['writeReadings', 'addReceipts'])
})

test('Zugang: Zuletzt benutzt steht genau in der Liste und höchstens stündlich in der Datei', () => {
  const t = setup()
  const store = t.open()
  const { entry } = store.create(keyBody(), [])
  store.noteUsed(entry.id)
  const first = t.read().keys[0].lastUsedAt
  assert.equal(first, new Date(t.clock.now).toISOString())
  t.clock.now += 59 * 60_000
  store.noteUsed(entry.id)
  assert.equal(t.read().keys[0].lastUsedAt, first)
  assert.equal(store.list()[0]?.lastUsedAt, new Date(t.clock.now).toISOString())
  t.clock.now += 60_000
  store.noteUsed(entry.id)
  assert.notEqual(t.read().keys[0].lastUsedAt, first)
})

test('Zugang: Bezeichnungen bleiben, wenn Mietverhältnisse dazukommen oder wegfallen, und gelten je Zugang', () => {
  const t = setup()
  const store = t.open()
  const a = store.create(keyBody({ name: 'A' }), []).entry.id
  const b = store.create(keyBody({ name: 'B' }), []).entry.id
  assert.deepEqual([...store.labels(a, 'tenancy', ['t1', 't2'])], [['t1', 'Mieter A'], ['t2', 'Mieter B']])
  // t1 ist gelöscht, t0 kommt dazu: Der Buchstabe A wird nicht neu vergeben
  const later = t.open().labels(a, 'tenancy', ['t0', 't2'])
  assert.equal(later.get('t2'), 'Mieter B')
  assert.equal(later.get('t0'), 'Mieter C')
  // Ein anderer Zugang zählt für sich: Aus Lücken lässt sich nicht auf Objekte schließen, die er nicht sieht
  assert.equal(store.labels(b, 'tenancy', ['t2']).get('t2'), 'Mieter A')
  assert.equal(store.labels(b, 'unit', ['u9']).get('u9'), 'Einheit 1')
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(letterOf), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
})

test('Zugang: Die Kopfzeile Authorization', () => {
  const key = newKey()
  assert.equal(bearerOf(`Bearer ${key}`), key)
  assert.equal(bearerOf(`bearer  ${key} `), key)
  for (const other of [undefined, '', 'Bearer', 'Basic abc', key, `Bearer ${key} noch etwas`]) assert.equal(bearerOf(other), null, String(other))
  assert.equal(carriesKey(`Bearer ${key}x`), true, 'auch ein ungültiger')
  assert.equal(carriesKey('Bearer etwas-anderes'), false, 'die Anmeldung eines Proxys davor zählt nicht')
})

test('Texte ohne Namensrecht: nur bekannte Formen, Freitext in keiner Verkleidung', () => {
  for (const ok of ['62,5 von 240 m²', '1 von 3 Einheiten · 181/365 Tage', '365 von 1.095 Personentagen (davon 31 Leerstand)', '62 von 240 m² 01.01.–30.06.2025; 62 von 180 m² 01.07.–31.12.2025', '85 von 1.000 MEA · Kosten der Gemeinschaft 7.200,00 €']) {
    assert.equal(safeBasis(ok), ok)
  }
  for (const bad of ['Direktzuordnung EG links', 'Direktzuordnung 0170 1234567', '62 von 240 m²; Frau Weber', '62 von 240 m²\nFrau Weber', '12 von 40 Weber', '12 von 40 m³ (gemessen); geschätzt: „Bad Weber“ Stand vom 31.12.2025', 'Anzeige vom 01.02.2025']) {
    assert.equal(safeBasis(bad), null, bad)
  }
  const step = (label: string, value: string) => ({ label, value })
  const good = [step('Rechnungsbetrag', '1.234,56 €'), step('Umlageschlüssel', 'Wohnfläche'), step('Rechnung', '1.234,56 € × 25,123456 % = 310,1655 €'), step('Ergebnis, auf Cent gerundet', '-0,05 €')]
  assert.deepEqual(safeSteps(good), { steps: good, complete: true })
  for (const bad of [step('Grundlage der Schätzung', '1,00 €'), step('Rechnungsbetrag', 'Weber'), step('Rechnungsbetrag', '1,00 € Weber'), step('Umlageschlüssel', 'Weber'), step('constructor', '1,00 €'), step('davon Leerstand', 'EG rechts: 31 Tage × 1 Person = 31 Personentage')]) {
    assert.deepEqual(safeSteps([bad]), { steps: [], complete: false }, JSON.stringify(bad))
  }
  assert.equal(safeCategory('Grundsteuer'), 'Grundsteuer')
  assert.equal(safeCategory('Hausmeister Weber'), 'Andere Kostenart')
  assert.equal(safeKeyLabel({ key: 'area', keyLabel: 'Fläche Weber' }), 'Wohnfläche')
  assert.equal(safeKeyLabel({ keyLabel: 'Weber' }), 'Anderer Schlüssel')
})

test('Zugang: Wer während des Anlegens die Berechtigung verliert, bekommt keinen', async () => {
  const dataDir = newDir()
  let allowed = true
  const keys = createAccessKeys({
    dataDir, today: () => TODAY, mayManage: () => allowed, atThisComputer: () => true, writeProtected: () => true, movedAway: () => false,
    // Das Zurücksetzen des Passworts trifft genau zwischen die erste Prüfung und das Speichern
    propertyIds: async () => { allowed = false; keys.removeAll(); return [] },
  })
  const app = express().use(express.json())
  keys.install(app)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise((resolve) => server.once('listening', resolve))
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/access-keys`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(keyBody()),
    })
    assert.equal(res.status, 403)
    assert.ok(!fs.existsSync(path.join(dataDir, KEYS_FILE)) || JSON.parse(fs.readFileSync(path.join(dataDir, KEYS_FILE), 'utf8')).keys.length === 0)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

// #1247: Beim Hochladen sagt der feste Satz, was an der Datei nicht passt; beim Lesen könnte ein Satz einer internen Route Namen nennen
test('Fehler: Der Satz einer internen Route geht nur beim Schreiben hinaus', () => {
  const answer = (method: string): string => {
    let sent = ''
    const res = { headersSent: false, status: () => res, json: (body: unknown) => { sent = JSON.stringify(body) } }
    apiErrors(() => {})(new RouteProblem(409, 'Anlage Weber fehlt'), { method } as never, res as never, () => {})
    return sent
  }
  assert.doesNotMatch(answer('GET'), /Weber/)
  assert.match(answer('POST'), /Weber/)
})
