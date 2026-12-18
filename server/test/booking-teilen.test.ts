// Ein Beleg aus dem Eingang, dessen Leistungszeitraum über mehrere Abrechnungszeiträume reicht (#1027): Das Buchen teilt
// ihn wie das Formular nach Tagen (serviceSplit.ts), mit derselben Funktion, derselben Rundung und einer Quelle
// (`cost_sources`). Vorher stand der ganze Betrag als eine Position in einem Zeitraum; die Summen gingen auf, deshalb
// sahen die Invarianten es nicht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { BillingPeriod, CostItem, LineDecision, LineFields, PeriodKey, PeriodRules, StoredAssessment, StoredAssessmentLine } from '../../shared/types.ts'
import { CALENDAR_RULES, periodKey, periodsBetween } from '../../shared/period.ts'
import { rngOf } from '../testing/revertFlows.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, previewCostItemSplit, removeEntity } from '../src/db/repository.ts'
import { costSources, periodChanges as periodChangesTable, properties } from '../src/db/schema.ts'
import { readStock } from '../src/db/read.ts'
import { saveAssessment, type AssessmentRecord, type NewAssessment } from '../src/db/assessments.ts'
import { bookAssessment, previewBooking, viewAssessment } from '../src/db/booking.ts'
import { planBooking } from '../src/bookingPlan.ts'
import { SPLIT_TIE, splitByService } from '../src/serviceSplit.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'

type World = { opened: OpenedDatabase; uploadDir: string }

async function withWorld(work: (w: World) => Promise<void>, startMonth = 7): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-buchung-teilen-'))
  const uploadDir = path.join(dataDir, 'uploads')
  fs.mkdirSync(uploadDir, { recursive: true })
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await db.update(properties).set({ periodStartMonth: startMonth }).where(eq(properties.id, 'objekt-1'))
    })
    await work({ opened, uploadDir })
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const fields = (description: string, category: string, amountCents: number, extra: Partial<LineFields> = {}): LineFields =>
  ({ description, category, amountCents, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null, ...extra })

async function receipt(w: World, file: string, extra: Partial<NewAssessment> = {}): Promise<AssessmentRecord> {
  fs.writeFileSync(path.join(w.uploadDir, file), `%PDF ${file}`)
  return w.opened.write((db) => saveAssessment(db, {
    file, propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: periodKey('2026-07'), vendor: 'Gemeinde', invoiceDate: '2026-02-15',
    serviceFrom: '2026-01-01', serviceTo: '2026-12-31',
    totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
    lines: [{ description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: 36500, labor35aCents: null }],
    ...extra,
  }, { id: `a-${file}`, now: '2026-12-18T00:00:00Z' }))
}

const RULES_JULY: PeriodRules = { startMonth: 7, changes: [] }
let seq = 0
const newId = (): string => `neu-${++seq}`
async function book(w: World, r: AssessmentRecord, decisions: LineDecision[]) {
  const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, decisions, w.uploadDir))
  const outcome = await w.opened.write((db) => bookAssessment(db, r.assessment.id, decisions, preview.token, { uploadDir: w.uploadDir, newId }))
  return { preview, outcome }
}
async function fromReceipt(w: World, file: string): Promise<CostItem[]> {
  const all: readonly CostItem[] = (await w.opened.read(readStock)).costItems
  return all.filter((c) => c.invoiceFile === file).sort((x, y) => (x.period < y.period ? -1 : 1))
}

test('Jahresrechnung 01.01.-31.12.2026 im Objekt Juli bis Juni: zwei Teile nach Tagen in 2025/2026 und 2026/2027 (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'grundsteuer.pdf')
    const decisions: LineDecision[] = [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }]
    const { preview, outcome } = await book(w, r, decisions)
    assert.deepEqual([preview.errors, preview.confirm], [[], []])
    assert.deepEqual(preview.items.map((i) => [i.periodLabel, i.afterCents]), [['2025/2026', 18100], ['2026/2027', 18400]], 'die Vorschau nennt beide Teile')
    assert.equal(outcome.kind, 'done')
    const parts = await fromReceipt(w, 'grundsteuer.pdf')
    // 181 Tage (Januar bis Juni) und 184 Tage (Juli bis Dezember) von 365.
    assert.deepEqual(parts.map((c) => [c.period, c.amountCents]), [['2025-07', 18100], ['2026-07', 18400]])
    assert.equal(parts.reduce((s, c) => s + c.amountCents, 0), 36500, 'Summe exakt')
    const source = parts[0]?.sourceId ?? assert.fail('die Teile tragen keine Quelle')
    assert.ok(parts.every((c) => c.sourceId === source), 'eine Quelle für beide Teile')
    assert.equal((await w.opened.read((db) => db.select().from(costSources).where(eq(costSources.id, source)))).length, 1)
    assert.ok(parts.every((c) => c.serviceFrom === '2026-01-01' && c.serviceTo === '2026-12-31'), 'jeder Teil trägt den ganzen Leistungszeitraum wie im Formular')
    assert.deepEqual(parts.map((c) => c.description), ['Grundsteuer 2026 (anteilig 01.01.–30.06.2026)', 'Grundsteuer 2026 (anteilig 01.07.–31.12.2026)'])
    // Die Zeile ist gebucht, an dem Teil des Zielzeitraums (hier der gewählte, 2026/2027).
    const v = await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))
    assert.equal(v.lines[0]?.state, 'created')
    assert.equal(v.lines[0]?.amountCents, 36500, 'die Zeile behält den Betrag der Rechnung')
    assert.equal(parts.find((c) => c.id === v.lines[0]?.costItemId)?.period, '2026-07')
    // Ein zweites Buchen ist ohne Änderung (Doppelklick).
    const again = await book(w, r, decisions)
    assert.deepEqual(again.outcome, { kind: 'done', changed: false, preview: again.outcome.kind === 'done' ? again.outcome.preview : assert.fail() })
    assert.equal((await fromReceipt(w, 'grundsteuer.pdf')).length, 2)
  })
})

test('Kalenderobjekt: Rechnung Dezember bis November in zwei Teilen (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'reinigung.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2026, requestedPeriod: periodKey('2026-01'), invoiceDate: '2026-12-05', serviceFrom: '2025-12-01', serviceTo: '2026-11-30',
      lines: [{ description: 'Treppenhausreinigung', category: 'Gebäudereinigung', categoryGuessed: false, amountCents: 120000, labor35aCents: 100000 }],
    })
    const { outcome } = await book(w, r, [{ idx: 0, action: 'create', fields: fields('Treppenhausreinigung', 'Gebäudereinigung', 120000, { labor35aCents: 100000 }) }])
    assert.equal(outcome.kind, 'done')
    const parts = await fromReceipt(w, 'reinigung.pdf')
    // Dezember 2025: 31 von 365 Tagen.
    assert.deepEqual(parts.map((c) => [c.period, c.amountCents, c.labor35aCents]), [['2025-01', 10192, 8493], ['2026-01', 109808, 91507]])
  }, 1)
})

test('Formular und Eingang ergeben dieselben Teile (#1027)', async () => {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => { await db.insert(periodChangesTable).values([{ propertyId: 'objekt-1', fromMonth: '2027-01' }]) })
    const r = await receipt(w, 'wasser.pdf', {
      serviceFrom: '2026-03-17', serviceTo: '2027-05-09', invoiceDate: '2027-05-20', year: 2026, detectedYear: 2026,
      lines: [{ description: 'Wasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 123457, labor35aCents: 4321 }],
    })
    const form = await w.opened.read((db) => previewCostItemSplit(db, 'objekt-1', {
      category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 123457, labor35aCents: 4321, key: 'area', serviceFrom: '2026-03-17', serviceTo: '2027-05-09', taxYear: 2027,
    }, null))
    assert.equal(form.length, 3, 'Juli bis Juni, Rumpf ab Juli 2026 bis Dezember, dann Kalenderjahr')
    const { outcome } = await book(w, r, [{ idx: 0, action: 'create', fields: fields('Wasser', 'Wasser/Abwasser', 123457, { labor35aCents: 4321 }) }])
    assert.equal(outcome.kind, 'done')
    const parts = await fromReceipt(w, 'wasser.pdf')
    assert.deepEqual(parts.map((c) => [c.period, c.amountCents, c.labor35aCents ?? null, c.description]), form.map((p) => [p.period, p.amountCents, p.labor35aCents, p.description]))
  })
})

test('Verknüpfen einer geteilten Zeile wird abgelehnt, Heizkosten werden nie geteilt (#1027)', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2025-07', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 30000, key: 'area', taxYear: 2026 }))
    const r = await receipt(w, 'g.pdf')
    const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 0, action: 'link', costItemId: 'schaetzung' }], w.uploadDir))
    assert.equal(preview.errors.length, 1)
    assert.match(preview.errors[0]?.message ?? '', /nach Tagen geteilt/)
    const heizung = await receipt(w, 'h.pdf', { lines: [{ description: 'Wartung Heizung', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 50000, labor35aCents: null }] })
    const { outcome } = await book(w, heizung, [{ idx: 0, action: 'create', fields: fields('Wartung Heizung', 'Heizung und Warmwasser', 50000) }])
    assert.equal(outcome.kind, 'done')
    assert.equal((await fromReceipt(w, 'h.pdf')).length, 1, 'Heizkosten nie nach Tagen (VIII ZR 156/11)')
  })
})

// Eine Rechnung mit mehreren Zeilen derselben Kostenart (etwa eine E-Rechnung) wird zu einer Position gebucht: Die erste
// Zeile legt die Teile an, die übrigen verknüpfen mit ihnen. Die Summe wird neu nach Tagen geteilt und ergibt centgenau,
// was ein einziges Anlegen mit der Summe ergäbe; gelöst wird wieder neu geteilt.
test('Weitere Zeilen desselben Belegs verknüpfen mit den Teilen: Summe neu nach Tagen geteilt (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'abgaben.pdf', {
      lines: [
        { description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: 36500, labor35aCents: null },
        { description: 'Grundsteuer Nachtrag', category: 'Grundsteuer', categoryGuessed: false, amountCents: 1001, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const created = await fromReceipt(w, 'abgaben.pdf')
    const home = (await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines
    const line1 = home[1] ?? assert.fail('keine zweite Zeile')
    const homeId = home[0]?.costItemId ?? assert.fail('die erste Zeile ist nicht gebucht')
    assert.deepEqual(line1.suggestion?.sameReceipt?.map((c) => c.id), [homeId], 'der Teil des Zielzeitraums steht zum Addieren bereit')
    // Gewählt werden darf auch der andere Teil; die Zeile hängt dann am Teil des Zielzeitraums.
    const other = created.find((c) => c.id !== homeId) ?? assert.fail('kein zweiter Teil')
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: other.id }])
    assert.deepEqual(preview.errors, [])
    assert.equal(outcome.kind, 'done')
    const parts = await fromReceipt(w, 'abgaben.pdf')
    const whole = splitByService(RULES_JULY, { id: SPLIT_TIE, description: 'x', amountCents: 37501, serviceFrom: '2026-01-01', serviceTo: '2026-12-31' })
    assert.deepEqual(parts.map((c) => [c.period, c.amountCents]), whole.map((p) => [p.period.key, p.amountCents]))
    assert.equal(parts.reduce((t, c) => t + c.amountCents, 0), 37501)
    const v = await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))
    assert.deepEqual([v.lines[1]?.state, v.lines[1]?.costItemId], ['linked', homeId])
    // Gelöst: wieder nur der Betrag der ersten Zeile, nach Tagen geteilt.
    await book(w, r, [{ idx: 1, action: 'release' }])
    assert.deepEqual((await fromReceipt(w, 'abgaben.pdf')).map((c) => c.amountCents), [18100, 18400])
  })
})

test('Ampel einer geteilten Zeile: gelb, nicht vorab angehakt, mit den Teilen im Satz (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'g.pdf')
    const s = (await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.equal(s.level, 'gelb')
    assert.equal(s.preselected, false)
    assert.ok(s.reasons.some((x) => /nach Tagen geteilt: 2025\/2026: 181,00\s€, 2026\/2027: 184,00\s€$/.test(x)), s.reasons.join(' | '))
  })
})

test('Ein Teil im abgeschlossenen Zeitraum: gebucht wird, die Vorschau sagt es (#1027)', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => closeSettlement(db, { id: 's', propertyId: 'objekt-1', period: periodKey('2025-07'), closedAt: '2026-08-01T00:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }))
    const r = await receipt(w, 'g.pdf')
    const { preview, outcome } = await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    assert.ok(preview.notices.some((n) => n.includes('2025/2026') && n.includes('abgeschlossen')), preview.notices.join(' | '))
    assert.equal(outcome.kind, 'done')
  })
})

test('Wird der Teil gelöscht, an dem die Zeile hängt, wandert sie zu einem übrigen Teil (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'g.pdf')
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const first = (await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    await w.opened.write((db) => removeEntity(db, 'costItems', first))
    const v = await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))
    assert.equal(v.lines[0]?.state, 'created', 'der Beleg bleibt gebucht, solange ein Teil der Rechnung steht')
    const rest = await fromReceipt(w, 'g.pdf')
    assert.deepEqual(rest.map((c) => c.id), [v.lines[0]?.costItemId])
    await w.opened.write((db) => removeEntity(db, 'costItems', rest[0]?.id ?? assert.fail()))
    assert.equal((await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines[0]?.state, 'open', 'mit dem letzten Teil ist die Zeile wieder offen')
  })
})

// Zufällige Rhythmen mit Rumpf, fester Startwert. Die Erwartung kommt aus einem eigenen Orakel: Tage je Zeitraum aus den
// Grenzen der Zeiträume, je Teil der Betrag abgerundet oder aufgerundet vom genauen Anteil (genau, wo er ganz ist), die
// Summe exakt. Dazu dieselben Teile wie das Formular (`previewCostItemSplit` rechnet mit `splitByService`), hier über
// den Planer ohne Datenbank.
const MS_DAY = 86400000
const daysOf = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY) + 1
const pad = (n: number): string => String(n).padStart(2, '0')

function assessmentOf(a: Pick<StoredAssessment, 'year' | 'serviceFrom' | 'serviceTo' | 'invoiceDate' | 'requestedPeriod' | 'requestedYear'>): StoredAssessment {
  return {
    id: 'a', file: 'f.pdf', propertyId: 'objekt-1', detectedYear: a.year, vendor: 'Muster', totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
    source: 'ki', invoiceNumber: null, eInvoiceNotes: [], nextIdx: 1, createdAt: '2026-12-18T00:00:00Z', ...a,
  }
}
const lineOf = (amountCents: number, labor35aCents: number | null): StoredAssessmentLine => ({
  assessmentId: 'a', idx: 0, description: 'Reinigung', category: 'Gebäudereinigung', categoryGuessed: false, amountCents, labor35aCents,
  booking: null, costItemId: null, dismissed: false, reassessed: false, laborGuessed: false,
})

test('Invariante (#1027): zufällige Rhythmen mit Rumpf, Teile nach Tagen aus einem unabhängigen Orakel', () => {
  const rng = rngOf(1027)
  const int = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1))
  let splitRuns = 0
  for (let run = 0; run < 400; run++) {
    const changes = [...new Set(Array.from({ length: int(0, 2) }, () => `${int(2023, 2028)}-${pad(int(1, 12))}`))].sort()
    const rules: PeriodRules = rng() < 0.15 ? CALENDAR_RULES : { startMonth: int(1, 12), changes }
    const year = int(2024, 2027)
    const serviceFrom = `${year}-${pad(int(1, 12))}-${pad(int(1, 28))}`
    const length = int(1, 900)
    const serviceTo = new Date(Date.parse(`${serviceFrom}T00:00:00Z`) + (length - 1) * MS_DAY).toISOString().slice(0, 10)
    const amount = int(1, 5_000_000)
    const labor = rng() < 0.4 ? int(0, amount) : null
    // Orakel: die Zeiträume aus den Regeln je Monat, ohne `periodsBetween` für die Tage.
    const all: BillingPeriod[] = periodsBetween(rules, '2020-01-01', '2033-12-31')
    const overlapping = all.flatMap((p) => {
      const from = p.from > serviceFrom ? p.from : serviceFrom
      const to = p.to < serviceTo ? p.to : serviceTo
      return from <= to ? [{ key: p.key, days: daysOf(from, to) }] : []
    })
    const total = daysOf(serviceFrom, serviceTo)
    const where = `Lauf ${run}: ${JSON.stringify(rules)}, Leistung ${serviceFrom}-${serviceTo}, ${amount} ct`
    const a = assessmentOf({ year, serviceFrom, serviceTo, invoiceDate: serviceTo, requestedPeriod: overlapping[0]?.key ?? null, requestedYear: year })
    let n = 0
    const planned = planBooking({
      assessment: a, lines: [lineOf(amount, labor)], items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules,
    }, [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields('Reinigung', 'Gebäudereinigung', amount, { labor35aCents: labor }) }], () => `p-${++n}`)
    assert.deepEqual(planned.preview.errors, [], where)
    const creates = planned.writes.flatMap((x) => (x.kind === 'createItem' ? [x.body] : []))
    if (overlapping.length < 2) {
      assert.equal(creates.length, 1, where)
      assert.equal(creates[0]?.amountCents, amount, where)
      continue
    }
    splitRuns += 1
    assert.deepEqual(creates.map((c) => c.period), overlapping.map((o) => o.key), where)
    assert.equal(creates.reduce((s, c) => s + c.amountCents, 0), amount, `${where}: Summe`)
    for (const [i, o] of overlapping.entries()) {
      const exact = (amount * o.days) / total
      const got = creates[i]?.amountCents ?? assert.fail(where)
      assert.ok(got === Math.floor(exact) || got === Math.ceil(exact), `${where}: Teil ${o.key} ${got} statt ${exact}`)
      if (labor !== null && labor > 0) {
        const exactLabor = (labor * o.days) / total
        const gotLabor = creates[i]?.labor35aCents ?? assert.fail(`${where}: Lohnanteil fehlt`)
        assert.ok(gotLabor === Math.floor(exactLabor) || gotLabor === Math.ceil(exactLabor), `${where}: Lohn ${o.key}`)
      }
    }
    if (labor !== null && labor > 0) assert.equal(creates.reduce((s, c) => s + (c.labor35aCents ?? 0), 0), labor, `${where}: Lohnsumme`)
    // Eine Quelle für alle Teile, und die Zeile hängt an einem davon.
    const sources = planned.writes.flatMap((x) => (x.kind === 'createSource' ? [x.id] : []))
    assert.equal(sources.length, 1, where)
    const lineWrite = planned.writes.find((x) => x.kind === 'line')
    assert.ok(lineWrite?.kind === 'line' && planned.writes.some((x) => x.kind === 'createItem' && x.id === lineWrite.change.costItemId && x.sourceId === sources[0]), where)
  }
  assert.ok(splitRuns > 100, `zu wenige geteilte Läufe: ${splitRuns}`)
})
