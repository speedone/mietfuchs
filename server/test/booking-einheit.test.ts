// Belegbuchung (#932): Nicht umlagefähige Kosten schon beim Buchen einer Wohnung zuordnen („Betrifft (für die
// Steuer)“, #163), statt danach die Position auf der Seite Kosten zu öffnen. Gespeichert wird dasselbe wie im Formular:
// Direktzuordnung an die Einheit. Ohne Wahl bleibt alles wie bisher (ganzes Gebäude).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { CostItem, LineDecision, LineFields } from '../../shared/types.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, createProperty } from '../src/db/repository.ts'
import { readStock } from '../src/db/read.ts'
import { saveAssessment, type AssessmentRecord } from '../src/db/assessments.ts'
import { bookAssessment, previewBooking, type BookingOutcome } from '../src/db/booking.ts'
import { parseDecisions } from '../src/bookingPlan.ts'
import type { NewLine } from '../src/assessment.ts'

type World = { opened: OpenedDatabase; uploadDir: string }

async function withWorld(work: (w: World) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-buchung-einheit-'))
  const uploadDir = path.join(dataDir, 'uploads')
  fs.mkdirSync(uploadDir, { recursive: true })
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await opened.write((db) => createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }))
    await work({ opened, uploadDir })
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

let seq = 0
const newId = () => `neu-${++seq}`
const line = (description: string, category: string, amountCents: number): NewLine =>
  ({ description, category, categoryGuessed: false, amountCents, labor35aCents: null })
const fields = (description: string, category: string, amountCents: number, extra: Partial<LineFields> = {}): LineFields =>
  ({ description, category, amountCents, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null, ...extra })

async function receipt(w: World, file: string, lines: NewLine[]): Promise<AssessmentRecord> {
  fs.writeFileSync(path.join(w.uploadDir, file), `%PDF ${file}`)
  return w.opened.write((db) => saveAssessment(db, {
    file, propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, vendor: 'Sanitär Beispiel', invoiceDate: '2025-06-15',
    totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, lines,
  }, { id: `a-${file}`, now: new Date(Date.UTC(2026, 9, 2, 0, 0, ++seq)).toISOString() }))
}
const plan = (w: World, r: AssessmentRecord, decisions: LineDecision[]) =>
  w.opened.read((db) => previewBooking(db, r.assessment.id, decisions, w.uploadDir))
async function book(w: World, r: AssessmentRecord, decisions: LineDecision[]): Promise<BookingOutcome> {
  const t = (await plan(w, r, decisions)).token
  return w.opened.write((db) => bookAssessment(db, r.assessment.id, decisions, t, { uploadDir: w.uploadDir, newId }))
}
const items = async (w: World): Promise<CostItem[]> => (await w.opened.read(readStock)).costItems
function done(o: BookingOutcome): { changed: boolean } {
  if (o.kind !== 'done') return assert.fail(`nicht gebucht: ${JSON.stringify(o)}`)
  return o
}
const create = (idx: number, f: LineFields): LineDecision => ({ idx, action: 'create', fields: f })

test('#932: Nicht umlagefähig mit gewählter Wohnung wird der Wohnung zugeordnet, wie „Betrifft (für die Steuer)“ im Formular', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'bad.pdf', [line('Badsanierung', 'Nicht umlagefähig', 450000), line('Entnahme', 'Entnahme Erhaltungsrücklage', 120000)])
    const decisions = [
      create(0, fields('Badsanierung EG', 'Nicht umlagefähig', 450000, { taxUnitId: 'u1' })),
      create(1, fields('Fenster OG', 'Entnahme Erhaltungsrücklage', 120000, { taxUnitId: 'u2' })),
    ]
    const p = await plan(w, r, decisions)
    assert.deepEqual([p.errors, p.confirm], [[], []])
    done(await book(w, r, decisions))
    const byName = new Map((await items(w)).map((i) => [i.description, i]))
    assert.deepEqual([byName.get('Badsanierung EG')?.key, byName.get('Badsanierung EG')?.directUnitId], ['direct', 'u1'])
    assert.deepEqual([byName.get('Fenster OG')?.key, byName.get('Fenster OG')?.directUnitId], ['direct', 'u2'])
    // Noch einmal dasselbe ist ohne Änderung (Doppelklick), eine andere Wohnung ein Widerspruch.
    assert.equal(done(await book(w, r, decisions)).changed, false)
    const other = await book(w, r, [create(0, fields('Badsanierung EG', 'Nicht umlagefähig', 450000, { taxUnitId: 'u2' }))])
    assert.equal(other.kind, 'conflict')
  })
})

test('#932: ohne Wahl bleibt es beim ganzen Gebäude, und eine Wohnung bei umlagefähigen Kosten ist keine Direktzuordnung', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'x.pdf', [line('Reparatur', 'Nicht umlagefähig', 30000), line('Müll', 'Müllabfuhr', 20000)])
    done(await book(w, r, [
      create(0, fields('Reparatur', 'Nicht umlagefähig', 30000, { taxUnitId: null })),
      create(1, fields('Müll', 'Müllabfuhr', 20000, { key: 'persons', taxUnitId: 'u1' })),
    ]))
    const byName = new Map((await items(w)).map((i) => [i.description, i]))
    assert.deepEqual([byName.get('Reparatur')?.key, byName.get('Reparatur')?.directUnitId ?? null], ['area', null])
    assert.deepEqual([byName.get('Müll')?.key, byName.get('Müll')?.directUnitId ?? null], ['persons', null])
  })
})

test('#932: eine Wohnung, die nicht (mehr) zum Objekt gehört, ist ein Fehler; nichts wird gebucht', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createProperty(db, 'objekt-2', { name: 'Zweites Haus' }))
    await w.opened.write((db) => createEntity(db, 'units', 'fremd', { propertyId: 'objekt-2', name: 'Fremd', areaM2: 50, participates: true }))
    const r = await receipt(w, 'y.pdf', [line('Reparatur', 'Nicht umlagefähig', 30000)])
    for (const unit of ['fremd', 'gibt-es-nicht']) {
      const decisions = [create(0, fields('Reparatur', 'Nicht umlagefähig', 30000, { taxUnitId: unit }))]
      const p = await plan(w, r, decisions)
      assert.equal(p.errors.length, 1, unit)
      assert.match(p.errors[0]?.message ?? '', /Reparatur.*gehört nicht zu diesem Objekt/)
      assert.equal((await book(w, r, decisions)).kind, 'refused')
    }
    assert.deepEqual(await items(w), [])
  })
})

test('#932: parseDecisions liest die gewählte Wohnung und lehnt eine unlesbare ab', () => {
  const f = fields('Reparatur', 'Nicht umlagefähig', 100)
  const parsed = parseDecisions([{ idx: 0, action: 'create', fields: { ...f, taxUnitId: 'u1' } }, { idx: 1, action: 'create', fields: { ...f, taxUnitId: null } }, { idx: 2, action: 'create', fields: f }])
  if (!('decisions' in parsed)) return assert.fail(parsed.error)
  assert.deepEqual(parsed.decisions.map((d) => (d.action === 'create' ? d.fields.taxUnitId : 'keine')), ['u1', undefined, undefined])
  for (const bad of [7, '', ['u1']]) assert.ok('error' in parseDecisions([{ idx: 0, action: 'create', fields: { ...f, taxUnitId: bad } }]), JSON.stringify(bad))
})
