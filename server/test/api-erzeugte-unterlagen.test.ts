// Integrationstests: Was Mietfuchs erzeugt, steht als Eintrag „von Mietfuchs“ beim Mietverhältnis (#802, Entwurf
// docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 14.2). Ohne Datei, mit Nummer, je
// ausdrücklichem Schritt eine Fassung (Abrechnung abschließen, Mieterhöhung als versendet vermerken); Vorschau und Druck
// erzeugen nichts. Eine PDF lässt sich dazulegen; im Steuer-ZIP steht der Eintrag im Inhaltsverzeichnis, als Datei nur mit
// PDF. Jeder Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import type { StoredDocument, Tenancy, Unit } from '../../shared/types.ts'
import { type Server, errorFrom, startServerIn } from '../testing/api.ts'

const TODAY = '2026-03-10'
const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

async function setup(): Promise<{ s: Server, tenancies: Tenancy[] }> {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: TODAY })
  const tenancies: Tenancy[] = []
  for (const [name, tenant] of [['EG', 'Schulz'], ['OG', 'Weber']] as const) {
    const unit = await post<Unit>(s, '/api/units', { name, areaM2: 60, participates: true })
    tenancies.push(await post<Tenancy>(s, '/api/tenancies', { unitId: unit.id, tenantName: tenant, persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }], prepaymentOverrides: {} }))
  }
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
  return { s, tenancies }
}
const generated = async (s: Server, tenancyId: string) =>
  (await s.api<StoredDocument[]>(`/api/documents?tenancy=${tenancyId}`)).filter((d) => d.generatedRef !== null)

test('Abrechnung abschließen legt je Mieter einen Eintrag „von Mietfuchs“ an; Druck nichts, erneuter Abschluss eine zweite Fassung', async () => {
  const { s, tenancies } = await setup()
  try {
    // Vorschau (Abruf der Abrechnung) erzeugt nichts
    await s.api('/api/settlement/2025')
    assert.deepEqual(await generated(s, tenancies[0]?.id ?? ''), [])

    const closing = await send(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-03-02' })
    assert.equal(closing.status, 201, await closing.clone().text())
    const serials: number[] = []
    for (const t of tenancies) {
      const [doc, ...more] = await generated(s, t.id)
      assert.ok(doc, `kein Eintrag bei ${t.tenantName}`)
      assert.equal(more.length, 0)
      assert.equal(doc.kind, 'abrechnung')
      assert.equal(doc.title, 'Nebenkostenabrechnung 2025')
      assert.equal(doc.date, '2026-03-02', 'Tag des Versands')
      assert.equal(doc.file, null)
      assert.equal(doc.inTaxZip, true)
      assert.match(doc.generatedRef ?? '', /^abrechnung:/)
      assert.doesNotMatch(doc.subjectLabel, /Schulz|Weber/, 'Bezug ohne Mieternamen')
      serials.push(doc.serial ?? assert.fail('ohne Nummer'))
    }
    assert.equal(new Set(serials).size, 2)

    // Ohne Datei: die Druckansicht zeigt ihn, die Datei-Route sagt es in einem Satz
    const [first] = await generated(s, tenancies[0]?.id ?? '')
    const noFile = await fetch(`${s.base}/api/documents/${first?.id}/file`)
    assert.equal(noFile.status, 404)
    assert.match(await errorFrom(noFile), /von Mietfuchs.*Druckansicht/)

    // Nachdruck: Versanddatum nachtragen erzeugt nichts Neues
    assert.equal((await send(s, 'PUT', '/api/settlement/2025/close', { sentAt: '2026-03-03' })).status, 200)
    assert.equal((await generated(s, tenancies[0]?.id ?? '')).length, 1)

    // Wiederöffnen behält die Fassung, ein neuer Abschluss legt eine zweite an
    assert.equal((await send(s, 'DELETE', '/api/settlement/2025/close')).status, 200)
    assert.equal((await generated(s, tenancies[0]?.id ?? '')).length, 1)
    assert.equal((await send(s, 'POST', '/api/settlement/2025/close', {})).status, 201)
    const both = await generated(s, tenancies[0]?.id ?? '')
    assert.equal(both.length, 2)
    assert.notEqual(both[0]?.generatedRef, both[1]?.generatedRef)
    assert.ok(both.some((d) => d.date === TODAY), 'ohne Versanddatum der Tag des Abschlusses')
  } finally {
    s.stop()
  }
})

test('Steuer-ZIP: ein Eintrag „von Mietfuchs“ steht im Inhaltsverzeichnis, als Datei erst mit dazugelegter PDF', async () => {
  const { s, tenancies } = await setup()
  try {
    const closing = await send(s, 'POST', '/api/settlement/2025/close', { sentAt: '2026-03-02' })
    assert.equal(closing.status, 201, await closing.clone().text())
    const [doc] = await generated(s, tenancies[0]?.id ?? '')
    if (!doc) return assert.fail('kein Eintrag')
    const zipOf = async () => new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2026`)).arrayBuffer()))
    const before = await zipOf()
    const csv = before.getEntry('Dokumente.csv')?.getData().toString('utf8') ?? assert.fail('Dokumente.csv fehlt')
    assert.match(csv, /;Abrechnung;02\.03\.2026;Nebenkostenabrechnung 2025;Mietverhältnis [^;]+;nein;\r\n/)
    assert.ok(!before.getEntries().some((e) => e.entryName.includes('Nebenkostenabrechnung')), 'ohne PDF keine Datei')

    // Nur eine PDF, nur an einen Eintrag ohne Datei
    const form = (name: string, content: string, type: string) => {
      const f = new FormData()
      f.append('file', new Blob([content], { type }), name)
      return f
    }
    const wrong = await fetch(`${s.base}/api/documents/${doc.id}/attach-pdf`, { method: 'POST', body: form('a.txt', 'x', 'text/plain') })
    assert.equal(wrong.status, 400)
    assert.match(await errorFrom(wrong), /PDF/)
    const ok = await fetch(`${s.base}/api/documents/${doc.id}/attach-pdf`, { method: 'POST', body: form('Abrechnung Schulz.pdf', '%PDF-1.4\n%gedruckt\n', 'application/pdf') })
    assert.equal(ok.status, 200, await ok.clone().text())
    const attached = (await ok.json()) as StoredDocument
    assert.ok(attached.file)
    assert.equal(attached.serial, doc.serial, 'die Nummer bleibt')
    assert.equal(await (await fetch(`${s.base}/api/documents/${doc.id}/file`)).text(), '%PDF-1.4\n%gedruckt\n')
    const twice = await fetch(`${s.base}/api/documents/${doc.id}/attach-pdf`, { method: 'POST', body: form('b.pdf', '%PDF-1.4\n', 'application/pdf') })
    assert.equal(twice.status, 409)

    const after = await zipOf()
    assert.ok(after.getEntries().some((e) => /Nebenkostenabrechnung 2025.*\.pdf$/.test(e.entryName)), after.getEntries().map((e) => e.entryName).join(', '))

    // Ein Dokument, das nicht von Mietfuchs ist, nimmt keine PDF dazu
    const note = await post<StoredDocument>(s, '/api/documents', { kind: 'notiz', date: TODAY, text: 'Anruf', tenancyId: tenancies[0]?.id })
    assert.equal((await fetch(`${s.base}/api/documents/${note.id}/attach-pdf`, { method: 'POST', body: form('n.pdf', '%PDF-1.4\n', 'application/pdf') })).status, 409)
  } finally {
    s.stop()
  }
})
