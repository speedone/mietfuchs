import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homeOnly, parseAddress, type Resolve } from '../src/address.ts'

test('Adresse: wie sie im Browser steht oder aus der Karte kopiert ist', () => {
  for (const [given, expected] of [
    ['http://localhost:3001', 'http://localhost:3001/'],
    [' localhost:3001/ ', 'http://localhost:3001/'],
    ['http://localhost:3001/api/v1', 'http://localhost:3001/'],
    ['http://192.168.178.20:3001/einstellungen?reiter=zugang#oben', 'http://192.168.178.20:3001/'],
    ['http://[fd00::12]:3001', 'http://[fd00::12]:3001/'],
    ['http://100.114.1.2:5180', 'http://100.114.1.2:5180/'],
    ['http://nas:3001', 'http://nas:3001/'],
    ['http://mietfuchs.fritz.box', 'http://mietfuchs.fritz.box/'],
    ['https://mietfuchs.example.de', 'https://mietfuchs.example.de/'],
  ] as const) assert.equal(parseAddress(given).href, expected, given)
})

test('Adresse: ohne HTTPS nur im eigenen Netz, nie mit Zugangsdaten', () => {
  for (const given of ['http://mietfuchs.example.de', 'http://8.8.8.8:3001', 'http://[2001:db8::1]:3001', 'http://localhost.example.de', 'http://172.32.0.1']) {
    assert.throws(() => parseAddress(given), /Ohne HTTPS/, given)
  }
  assert.throws(() => parseAddress('http://nutzer:geheim@localhost:3001'), (err: Error) => /keine Zugangsdaten/.test(err.message) && !err.message.includes('geheim'))
  assert.throws(() => parseAddress('file:///etc/passwd'), /http:\/\/ oder https/)
  assert.throws(() => parseAddress(' '), /keine Adresse .*„Adresse kopieren“/)
  assert.throws(() => parseAddress('http://:x'), /ungültig.*„Adresse kopieren“/)
})

test('Adresse: Der Schlüssel im falschen Feld wird erkannt und nirgends wiederholt', () => {
  for (const given of ['mietfuchs_AbC-123', ' MIETFUCHS_AbC-123 ', 'http://mietfuchs_AbC-123', 'https://mietfuchs_AbC-123/api/v1', 'http://localhost:3001 mietfuchs_AbC-123']) {
    assert.throws(() => parseAddress(given), (err: Error & { logged: string }) => /im Feld für die Adresse steht der Schlüssel/i.test(err.message) && !/abc-123/i.test(err.message + err.logged), given)
  }
})

// Ein Name wie nas.fritz.box ist nur im eigenen Netz zu Hause; in einem fremden kann er ins Internet führen
test('Ohne HTTPS: Ein Name führt nur zu Adressen im eigenen Netz', async () => {
  const lookup = (found: string[], all: boolean) => new Promise<unknown>((resolve, reject) => {
    const answer: Resolve = (_host, _options, done) => done(null, found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))
    homeOnly(answer)('nas.fritz.box', { all }, (err, address, family) => (err ? reject(err) : resolve(all ? address : [address, family])))
  })
  await assert.rejects(lookup(['8.8.8.8'], true), /nas\.fritz\.box.*außerhalb Ihres Netzes.*nicht gesendet/)
  await assert.rejects(lookup(['8.8.8.8', '2001:db8::1'], false), /außerhalb Ihres Netzes/)
  // Im Heimnetz nennt der Router oft auch die öffentliche IPv6-Adresse desselben Geräts
  assert.deepEqual(await lookup(['2001:db8::1', '192.168.178.20'], true), [{ address: '192.168.178.20', family: 4 }])
  assert.deepEqual(await lookup(['2001:db8::1', 'fe80::1%eth0'], false), ['fe80::1%eth0', 6])
})
