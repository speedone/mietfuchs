import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAddress } from '../src/address.ts'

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
  assert.throws(() => parseAddress(''), /ungültig/)
})
