// Durchlaufprobe P1 (#1341) über die Belegbuchung aus dem Eingang: Ein Beleg ist die Summe seiner gebuchten Zeilen, und die
// steht als Summe seiner Positionen über alle Abrechnungszeiträume und über alle Steuerjahre da. Zufällige Belege mit
// mehreren Zeilen und einem Leistungszeitraum, der über Zeiträume reicht oder nicht; danach Anlegen, Verknüpfen weiterer
// Zeilen, Lösen, Ersetzen einer geschätzten Position und ein Wechsel des Rhythmus mit bestehenden Teilen. Welche Zeilen
// gebucht sind, führt nur der Test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { CostItem, LineDecision, LineFields, PeriodRules } from '../../shared/types.ts'
import { periodKey, startYearOf } from '../../shared/period.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity } from '../src/db/repository.ts'
import { properties } from '../src/db/schema.ts'
import { readStock } from '../src/db/read.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
import { saveAssessment, type AssessmentRecord } from '../src/db/assessments.ts'
import { bookAssessment, previewBooking } from '../src/db/booking.ts'
import { TAX_STOCK_PROPERTY as P } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { outflowProbe, receiptProbe, taxProbe, type Receipt } from '../testing/durchlauf/passThrough.ts'
import { itemsOf, sharesIn, taxLines } from '../testing/durchlauf/stockFacts.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 10)
const TODAY = '2032-12-31'
type World = { opened: OpenedDatabase; uploadDir: string }
async function withWorld(startMonth: number, work: (w: World) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-durchlauf-eingang-'))
  const uploadDir = path.join(dataDir, 'uploads')
  fs.mkdirSync(uploadDir, { recursive: true })
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: P, name: 'EG', areaM2: 80, participates: true })
      await db.update(properties).set({ periodStartMonth: startMonth }).where(eq(properties.id, P))
    })
    await work({ opened, uploadDir })
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
const fields = (description: string, category: string, amountCents: number): LineFields => ({ description, category, amountCents, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null })
let seq = 0
const newId = (): string => `neu-${++seq}`
async function book(w: World, r: AssessmentRecord, decisions: LineDecision[]): Promise<{ errors: string[]; confirm: string[]; done: boolean }> {
  const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, decisions, w.uploadDir))
  if (preview.errors.length > 0) return { errors: preview.errors.map(String), confirm: [], done: false }
  const outcome = await w.opened.write((db) => bookAssessment(db, r.assessment.id, decisions, preview.token, { uploadDir: w.uploadDir, newId }))
  return { errors: [], confirm: preview.confirm.map(String), done: outcome.kind === 'done' }
}

const years = (items: readonly CostItem[], share: ReturnType<typeof sharesIn>): number[] => {
  const all = items.flatMap((c) => [startYearOf(c.period), ...share(c).map((x) => x.year)])
  const [from, to] = [Math.min(...all) - 1, Math.max(...all) + 1]
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}
// Was dasteht, gegen das Gebuchte: je Beleg die Positionen mit seiner Datei (eine Position ohne Datei ist ihr eigener Beleg).
async function probe(w: World, booked: ReadonlyMap<string, number>, at: string): Promise<CostItem[]> {
  const stock = await w.opened.read(readStock)
  const items = itemsOf(stock, P)
  const receipts: Receipt[] = [...booked].map(([file, enteredCents]) => ({ label: file, enteredCents, partIds: items.filter((c) => (c.invoiceFile ?? c.id) === file).map((c) => c.id) }))
  assert.deepEqual(receiptProbe(receipts, items), [], at)
  assert.deepEqual(items.filter((c) => !booked.has(c.invoiceFile ?? c.id)).map((c) => c.id), [], `${at}: Position ohne Beleg`)
  const share = sharesIn(stock, P)
  assert.deepEqual(outflowProbe(items, share), [], at)
  if (items.length > 0) assert.deepEqual(taxProbe(items, taxLines(stock, P, years(items, share), TODAY).lines), [], at)
  return items
}

test('P1 über die Belegbuchung: Anlegen, Verknüpfen, Lösen, Ersetzen und Wechsel des Rhythmus mit bestehenden Teilen', async () => {
  const seen = { created: 0, split: 0, linked: 0, released: 0, replaced: 0, changed: 0, refused: 0 }
  for (let seed = FROM; seed <= TO; seed++) {
    const rnd = makeRng(seed * 6_007 + 13)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const startMonth = seed % 2 === 0 ? 1 : 7
    const target = periodKey(startMonth === 1 ? '2026-01' : '2026-07')
    await withWorld(startMonth, async (w) => {
      // Je Beleg (oder Position ohne Beleg) die Summe dessen, was gebucht ist
      const booked = new Map<string, number>()
      const receipt = async (file: string, amounts: readonly number[], category: string, service: { from: string; to: string } | null): Promise<AssessmentRecord> => {
        fs.writeFileSync(path.join(w.uploadDir, file), `%PDF ${file}`)
        return w.opened.write((db) => saveAssessment(db, {
          file, propertyId: P, year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: target, vendor: 'Gemeinde', invoiceDate: '2026-11-15', serviceFrom: service?.from ?? null, serviceTo: service?.to ?? null,
          totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
          lines: amounts.map((amountCents, i) => ({ description: `${category} ${i}`, category, categoryGuessed: false, amountCents, labor35aCents: null })),
        }, { id: `a-${file}`, now: '2026-12-18T00:00:00Z' }))
      }
      for (let k = 0; k < 2; k++) {
        const at = `Startwert ${seed}, Beleg ${k}`
        const file = `beleg-${seed}-${k}.pdf`
        const amounts = Array.from({ length: int(2, 4) }, () => (rnd() < 0.1 ? -1 : 1) * int(100, 400_000))
        const category = k === 0 ? 'Grundsteuer' : 'Gebäudereinigung'
        // Leistung über mehrere Zeiträume, in einem, oder ohne Angabe
        const serviceFrom = `${int(2025, 2026)}-${String(int(1, 12)).padStart(2, '0')}-01`
        const service = rnd() < 0.2 ? null : { from: serviceFrom, to: new Date(Date.parse(`${serviceFrom}T00:00:00Z`) + int(20, 500) * 86_400_000).toISOString().slice(0, 10) }
        const r = await receipt(file, amounts, category, service)
        const created = await book(w, r, [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields(`${category} 0`, category, amounts[0] ?? 0) }])
        if (!created.done) { seen.refused++; continue }
        booked.set(file, amounts[0] ?? 0)
        seen.created++
        const parts = (await probe(w, booked, `${at}: angelegt`)).filter((c) => c.invoiceFile === file)
        if (parts.length > 1) seen.split++
        const on = new Set<number>()
        for (let i = 1; i < amounts.length; i++) {
          const part = parts[int(0, parts.length - 1)] ?? assert.fail('kein Teil')
          const linked = await book(w, r, [{ idx: i, action: 'link', costItemId: part.id, despiteCandidates: true }])
          if (!linked.done) { seen.refused++; continue }
          on.add(i)
          booked.set(file, (booked.get(file) ?? 0) + (amounts[i] ?? 0))
          seen.linked++
          await probe(w, booked, `${at}: Zeile ${i} verknüpft`)
        }
        for (const i of [...on].filter(() => rnd() < 0.5)) {
          const released = await book(w, r, [{ idx: i, action: 'release', despiteCandidates: true }])
          if (!released.done) { seen.refused++; continue }
          booked.set(file, (booked.get(file) ?? 0) - (amounts[i] ?? 0))
          seen.released++
          await probe(w, booked, `${at}: Zeile ${i} gelöst`)
        }
      }
      // Ersetzen: eine geschätzte Position ohne Beleg, dann der Bescheid darauf. Es zählt der Bescheid, nicht beides.
      const estimate = `geschaetzt-${seed}`
      await w.opened.write((db) => createEntity(db, 'costItems', estimate, { propertyId: P, period: target, category: 'Müllabfuhr', description: 'Müll geschätzt', amountCents: int(10_000, 30_000), key: 'area', taxYear: 2026 }))
      booked.set(estimate, itemsOf(await w.opened.read(readStock), P).find((c) => c.id === estimate)?.amountCents ?? assert.fail())
      await probe(w, booked, `Startwert ${seed}: Schätzung`)
      const notice = int(10_000, 40_000)
      const r = await receipt(`bescheid-${seed}.pdf`, [notice], 'Müllabfuhr', null)
      const replaced = await book(w, r, [{ idx: 0, action: 'link', costItemId: estimate, despiteCandidates: true }])
      if (replaced.done) {
        booked.delete(estimate)
        booked.set(`bescheid-${seed}.pdf`, notice)
        seen.replaced++
        await probe(w, booked, `Startwert ${seed}: Schätzung durch den Bescheid ersetzt`)
      } else seen.refused++
      // Wechsel des Rhythmus mitten durch bestehende Teile: Jeder Beleg behält seine Summe
      const rules: PeriodRules = { startMonth, changes: [`2026-${String(int(2, 11)).padStart(2, '0')}`] }
      const plan = await w.opened.read((db) => previewPeriodChange(db, P, rules, '2026-12-18'))
      if (plan !== null && plan.blocked.length === 0) {
        const groups = Object.fromEntries(plan.groups.map((g) => [g.id, g.suggested || g.options[int(0, Math.max(0, g.options.length - 1))]?.key || '']))
        const done = await w.opened.write((db) => applyPeriodChange(db, P, rules, { understood: true, groups, overrides: {}, taxYears: {}, token: plan.token }, newId, '2026-12-18'))
        if (done !== null && !('error' in done)) { seen.changed++; await probe(w, booked, `Startwert ${seed}: nach dem Wechsel auf ${rules.changes.join(', ')}`) } else seen.refused++
      } else seen.refused++
    })
  }
  const n = TO - FROM + 1
  if (process.env.DURCHLAUF_ZEIGEN) console.log(seen)
  assert.ok(seen.created >= n && seen.split >= n / 3 && seen.linked >= n && seen.released >= n / 2 && seen.replaced >= n / 2 && seen.changed >= n / 3, JSON.stringify(seen))
})
