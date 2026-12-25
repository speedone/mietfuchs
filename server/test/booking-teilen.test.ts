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
import type { AssessmentLine, CostItem, LineDecision, LineFields, PeriodRules, StoredAssessment, StoredAssessmentLine } from '../../shared/types.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import type { BookingPlant } from '../../shared/heatingPeriod.ts'
import { commercialDeductionCents } from '../../shared/commercialShare.ts'
import { rngOf } from '../testing/revertFlows.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, insertCostItemIn, previewCostItemSplit, removeEntity, updateEntity } from '../src/db/repository.ts'
import { createHeatingPlant, replaceHeatingPlant } from '../src/db/heating.ts'
import { closedHeatingSettlements, costSources, heatingPeriodChanges, heatingPlants, periodChanges as periodChangesTable, properties } from '../src/db/schema.ts'
import { readStock } from '../src/db/read.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
import { periodAfterPlacing, placeAssessment, saveAssessment, type AssessmentRecord, type NewAssessment } from '../src/db/assessments.ts'
import { bookAssessment, previewBooking, viewAssessment } from '../src/db/booking.ts'
import { removeMissing } from '../src/db/missingFiles.ts'
import { planBooking } from '../src/bookingPlan.ts'
import { storedOutflowYear } from '../src/outflow.ts'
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
    // Durchsicht S4: Die Ansicht nennt an der angelegten Zeile alle Teile mit Zeitraum und Betrag.
    assert.deepEqual(v.lines[0]?.itemParts?.map((p) => [p.periodLabel, p.amountCents]), [['2025/2026', 18100], ['2026/2027', 18400]])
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
    assert.ok(s.reasons.some((x) => /nach Tagen geteilt: 2025\/2026: 181,00\s€, 2026\/2027: 184,00\s€\. Wer nach Zahlung/.test(x)), s.reasons.join(' | '))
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
    // Durchsicht (KANN): Die Ansicht nennt den übrigen Teil und dass die übrigen gelöscht sind, nicht den Betrag der Zeile.
    assert.deepEqual([v.lines[0]?.itemParts?.map((p) => [p.periodLabel, p.amountCents]), v.lines[0]?.partsDeleted], [[['2025/2026', 18100]], true])
    await w.opened.write((db) => removeEntity(db, 'costItems', rest[0]?.id ?? assert.fail()))
    assert.equal((await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines[0]?.state, 'open', 'mit dem letzten Teil ist die Zeile wieder offen')
  })
})

// Zweite Gegenprüfung (#1027, KANN): „übrige Teile gelöscht“ nur nach einem gelöschten Teil. Ein Wechsel des Rhythmus,
// auch mit abgeschlossenem Zeitraum, löscht keinen; danach darf die Zeile es nicht sagen, wie viele Zeiträume der
// Leistungszeitraum jetzt auch berührt.
test('Gegenprüfung (#1027): nach einem Wechsel des Rhythmus ohne gelöschten Teil heißt es nie „übrige Teile gelöscht“', async () => {
  const rng = rngOf(10272)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)] ?? assert.fail('leer')
  let runs = 0
  for (let run = 0; run < 40; run++) {
    const from = pick(['2025-08-01', '2025-11-15', '2026-01-01', '2026-03-01'])
    const to = pick(['2026-09-30', '2026-12-31', '2027-02-28'])
    const change = pick([['2026-01'], ['2026-04'], ['2026-10'], ['2027-01'], ['2027-04'], ['2025-10'], ['2026-02', '2026-09'], ['2026-04', '2027-01']])
    const closed = pick(['', '2025-07', '2026-07'])
    await withWorld(async (w) => {
      const r = await receipt(w, 'r.pdf', { serviceFrom: from, serviceTo: to, invoiceDate: '2026-02-15' })
      await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
      if (closed !== '') await w.opened.write((db) => closeSettlement(db, { id: 's', propertyId: 'objekt-1', period: periodKey(closed), closedAt: '2026-08-01T00:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }))
      const rules: PeriodRules = { startMonth: 7, changes: change }
      const v = await w.opened.read((db) => previewPeriodChange(db, 'objekt-1', rules, '2026-12-18'))
      if (v === null || v.blocked.length > 0) return
      const groups = Object.fromEntries(v.groups.map((g) => [g.id, g.suggested || g.options[0]?.key || '']))
      const done = await w.opened.write((db) => applyPeriodChange(db, 'objekt-1', rules, { understood: true, groups, overrides: {}, taxYears: {}, token: v.token }, newId, '2026-12-18'))
      if (done === null || 'error' in done) return
      runs++
      const parts = (await fromReceipt(w, 'r.pdf')).map((c) => [c.period, c.amountCents])
      const line = (await w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))).lines[0]
      const label = `${from}..${to}, Wechsel ${change.join(', ')}${closed !== '' ? `, ${closed} abgeschlossen` : ''}: ${JSON.stringify(parts)}`
      assert.equal(line?.state, 'created', label)
      assert.equal(line?.partsDeleted, undefined, label)
    })
  }
  assert.ok(runs > 10, `nur ${runs} Wechsel liefen`)
})

// Zusammenspiel mit #1015 (Vorwegabzug, `commercialShare` in SPLIT_FIELDS 'whole'): Eine aus dem Eingang geteilte Position
// mit festem Vorwegabzug trägt ihn an jedem Teil; jeder Teil zieht seinen Tagesanteil ab, zusammen genau den Betrag, auch
// nachdem eine weitere Zeile des Belegs über die Quelle hinzukommt.
test('Zusammenspiel #1015: Vorwegabzug an einer aus dem Eingang geteilten Position, je Teil der Tagesanteil (#1027)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'vorweg.pdf', {
      lines: [
        { description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: 36500, labor35aCents: null },
        { description: 'Grundsteuer Nachtrag', category: 'Grundsteuer', categoryGuessed: false, amountCents: 7300, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const before = await fromReceipt(w, 'vorweg.pdf')
    assert.equal(before.length, 2)
    const share = { mode: 'amount', amountCents: 10000 } as const
    for (const part of before) await w.opened.write((db) => updateEntity(db, 'costItems', part.id, { commercialShare: share }))
    const first = before[0] ?? assert.fail('kein Teil')
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: first.id }])
    assert.deepEqual(preview.errors, [])
    assert.equal(outcome.kind, 'done')
    const after = await fromReceipt(w, 'vorweg.pdf')
    assert.deepEqual(after.map((c) => [c.period, c.amountCents, c.commercialShare]), [['2025-07', 21720, share], ['2026-07', 22080, share]])
    const deductions = after.map((c) => {
      const period = periodOfKey(RULES_JULY, c.period) ?? assert.fail(`kein Zeitraum ${c.period}`)
      return commercialDeductionCents(c, share, period)
    })
    assert.deepEqual(deductions, [4959, 5041], 'Tagesanteil 181 und 184 von 365 Tagen')
  })
})

// Zusammenspiel mit #982 (Kleinreparatur): `guardSmallRepair` nimmt nur eine ganze Rechnung. Eine Zeile „Nicht
// umlagefähig“ wird beim Buchen aus dem Eingang deshalb nicht geteilt, auch nicht über zwei Zeiträume; die Abrechnung
// verteilt sie ohnehin nicht (wie die Rückfrage zum Leistungszeitraum beim Speichern).
test('Zusammenspiel #982: eine Zeile „Nicht umlagefähig“ wird nicht geteilt, die Kleinreparatur lässt sich zuordnen (#1027)', async () => {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => {
      await createEntity(db, 'tenancies', 't1', {
        unitId: 'u1', tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
      })
      await updateEntity(db, 'tenancies', 't1', { smallRepair: { perRepairCents: 10000, yearPercentTenths: 10 } })
    })
    const r = await receipt(w, 'hahn.pdf', {
      lines: [{ description: 'Wasserhahn', category: 'Nicht umlagefähig', categoryGuessed: false, amountCents: 8000, labor35aCents: null }],
    })
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.ok(!s.reasons.some((x) => x.includes('nach Tagen geteilt')), s.reasons.join(' | '))
    const { preview, outcome } = await book(w, r, [{ idx: 0, action: 'create', fields: fields('Wasserhahn', 'Nicht umlagefähig', 8000) }])
    assert.deepEqual(preview.errors, [])
    assert.equal(outcome.kind, 'done')
    const items = await fromReceipt(w, 'hahn.pdf')
    assert.deepEqual(items.map((c) => [c.amountCents, c.sourceId]), [[8000, undefined]])
    const item = items[0] ?? assert.fail('nicht gebucht')
    const done = await w.opened.write((db) => updateEntity(db, 'costItems', item.id, { smallRepair: { tenancyId: 't1', repairedOn: '2026-03-01' } }))
    assert.deepEqual((done as CostItem | null)?.smallRepair, { tenancyId: 't1', repairedOn: '2026-03-01' })
  })
})

// Durchsicht S2b: Wird der Teil gelöscht, an dem die Zeilen hängen, gehen sie an den Teil im selben Zeitraum mit dem
// größten Betrag, sonst an den zeitlich nächsten (bei Gleichstand den früheren), nicht an den frühesten. Der gelbe Satz
// der offenen Zeilen nennt den Teil, an dem sie dann hängen.
test('Durchsicht S2b (#1027): nach dem Löschen hängen die Zeilen am zeitlich nächsten Teil, der gelbe Satz nennt ihn', async () => {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => { await db.insert(periodChangesTable).values([{ propertyId: 'objekt-1', fromMonth: '2027-01' }]) })
    const r = await receipt(w, 'abgaben.pdf', {
      serviceTo: '2027-12-31',
      lines: [
        { description: 'Grundsteuer', category: 'Grundsteuer', categoryGuessed: false, amountCents: 73000, labor35aCents: null },
        { description: 'Grundsteuer Nachtrag', category: 'Grundsteuer', categoryGuessed: false, amountCents: 1000, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer', 'Grundsteuer', 73000) }])
    const parts = await fromReceipt(w, 'abgaben.pdf')
    assert.deepEqual(parts.map((c) => c.period), ['2025-07', '2026-07', '2027-01'])
    const home = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    assert.equal(parts.find((c) => c.id === home)?.period, '2026-07')
    await w.opened.write((db) => removeEntity(db, 'costItems', home))
    const v = await view(w, r)
    assert.equal(parts.find((c) => c.id === v.lines[0]?.costItemId)?.period, '2027-01', 'der zeitlich nächste Teil, nicht der früheste')
    const reasons = v.lines[1]?.suggestion?.reasons ?? assert.fail('kein Vorschlag')
    assert.ok(reasons.some((x) => /hängen am Teil in 2027/.test(x)), reasons.join(' | '))
  })
})

// Zufällige Rhythmen mit Rumpf, fester Startwert. Die Erwartung kommt aus einem eigenen Orakel: Tage je Zeitraum aus den
// Grenzen der Zeiträume, je Teil der Betrag abgerundet oder aufgerundet vom genauen Anteil (genau, wo er ganz ist), die
// Summe exakt. Dazu dieselben Teile wie das Formular (`previewCostItemSplit` rechnet mit `splitByService`), hier über
// den Planer ohne Datenbank.
const MS_DAY = 86400000
const daysOf = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY) + 1
const pad = (n: number): string => String(n).padStart(2, '0')

// Die Zeiträume 2020 bis 2034 aus den Regeln: Ein Zeitraum beginnt in jedem Monat, dessen Monat der Beginnmonat seines
// Abschnitts ist (vor dem ersten Wechsel `startMonth`, ab einem Wechsel dessen Monat); er endet vor dem nächsten Beginn.
function periodsOracle(rules: PeriodRules): { key: string; from: string; to: string }[] {
  const months: string[] = []
  for (let y = 2020; y <= 2034; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${pad(m)}`)
  const anchor = (month: string): number => {
    const last = [...rules.changes].sort().filter((c) => c <= month).pop()
    return last === undefined ? rules.startMonth : Number(last.slice(5, 7))
  }
  const starts = months.filter((m) => Number(m.slice(5, 7)) === anchor(m))
  return starts.slice(0, -1).map((m, i) => {
    const next = starts[i + 1] ?? assert.fail('kein nächster Beginn')
    const end = new Date(Date.parse(`${next}-01T00:00:00Z`) - MS_DAY).toISOString().slice(0, 10)
    return { key: m, from: `${m}-01`, to: end }
  })
}

// Teilung nach Tagen in ganzen Zahlen: abgerundet, der Rest nach dem größten Bruchteil, bei Gleichstand nach dem Schlüssel.
function byDaysOracle(total: number, parts: readonly { key: string; days: number }[], days: number): number[] {
  const floors = parts.map((p) => Math.floor((total * p.days) / days))
  const order = parts.map((p, i) => ({ i, rest: (total * p.days) % days, key: `vorschau|${p.key}` }))
    .sort((x, y) => y.rest - x.rest || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
  let rest = total - floors.reduce((s, f) => s + f, 0)
  for (let k = 0; rest > 0; k++, rest--) floors[order[k % order.length]?.i ?? 0] += 1
  return floors
}

function assessmentOf(a: Pick<StoredAssessment, 'year' | 'serviceFrom' | 'serviceTo' | 'invoiceDate' | 'requestedPeriod' | 'requestedYear'>): StoredAssessment {
  return {
    id: 'a', file: 'f.pdf', propertyId: 'objekt-1', detectedYear: a.year, serviceStart: null, vendor: 'Muster', totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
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
  let handRuns = 0
  let vatRuns = 0
  for (let run = 0; run < 400; run++) {
    const changes = [...new Set(Array.from({ length: int(0, 2) }, () => `${int(2023, 2028)}-${pad(int(1, 12))}`))].sort()
    const rules: PeriodRules = rng() < 0.15 ? CALENDAR_RULES : { startMonth: int(1, 12), changes }
    const year = int(2024, 2027)
    const serviceFrom = `${year}-${pad(int(1, 12))}-${pad(int(1, 28))}`
    const length = int(1, 900)
    const serviceTo = new Date(Date.parse(`${serviceFrom}T00:00:00Z`) + (length - 1) * MS_DAY).toISOString().slice(0, 10)
    const amount = int(1, 5_000_000)
    const labor = rng() < 0.4 ? int(0, amount) : null
    // Orakel: die Zeiträume selbst aus den Regeln, ohne `periodsBetween` (Durchsicht).
    const all = periodsOracle(rules)
    const overlapping = all.flatMap((p) => {
      const from = p.from > serviceFrom ? p.from : serviceFrom
      const to = p.to < serviceTo ? p.to : serviceTo
      return from <= to ? [{ key: p.key, days: daysOf(from, to) }] : []
    })
    const total = daysOf(serviceFrom, serviceTo)
    const where = `Lauf ${run}: ${JSON.stringify(rules)}, Leistung ${serviceFrom}-${serviceTo}, ${amount} ct`
    // Rechnungsdatum bis über ein Jahr nach dem Ende (Jahr der Zahlung je Teil, geklemmt), Umsatzsteuer nur in manchen
    // Zeiträumen, und in manchen Läufen ein von Hand geändertes Jahr (Durchsicht S5: dann wird nicht geteilt).
    const invoiceDate = new Date(Date.parse(`${serviceTo}T00:00:00Z`) + int(0, 500) * MS_DAY).toISOString().slice(0, 10)
    const vat = rng() < 0.5 ? Math.floor((amount * 19) / 119) : null
    const parity = int(0, 1)
    const vatIn = (from: string): boolean => (Number(from.slice(0, 4)) + Number(from.slice(5, 7))) % 2 === parity
    const handYear = rng() < 0.15
    const bookYear = handYear ? year + 1 : year
    const a = assessmentOf({ year: bookYear, serviceFrom, serviceTo, invoiceDate, requestedPeriod: overlapping[0] ? periodKey(overlapping[0].key) : null, requestedYear: bookYear })
    const line: StoredAssessmentLine = { ...lineOf(amount, labor), ...(vat !== null ? { inputVatCents: vat, inputVatByRate: [{ rate: 19, included: true, netCents: amount - vat, vatCents: vat }] } : {}) }
    let n = 0
    const planned = planBooking({
      assessment: a, lines: [line], items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules, vatTenancyIn: (from) => vatIn(from),
    }, [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields('Reinigung', 'Gebäudereinigung', amount, { labor35aCents: labor }) }], () => `p-${++n}`)
    assert.deepEqual(planned.preview.errors, [], where)
    const creates = planned.writes.flatMap((x) => (x.kind === 'createItem' ? [x.body] : []))
    if (overlapping.length < 2 || handYear) {
      assert.equal(creates.length, 1, where)
      assert.equal(creates[0]?.amountCents, amount, where)
      if (handYear && overlapping.length >= 2) {
        handRuns += 1
        assert.ok(planned.preview.notices.some((x) => /nicht nach Tagen geteilt/.test(x)), `${where}: Satz zum geänderten Jahr`)
      }
      continue
    }
    splitRuns += 1
    assert.deepEqual(creates.map((c) => c.period), overlapping.map((o) => o.key), where)
    assert.equal(creates.reduce((s, c) => s + c.amountCents, 0), amount, `${where}: Summe`)
    // Der Restcent geht an den größten Rest, bei Gleichstand an den kleineren Schlüssel `vorschau|<Zeitraum>`, wie im Formular.
    assert.deepEqual(creates.map((c) => c.amountCents), byDaysOracle(amount, overlapping, total), `${where}: Teile und Restcent`)
    if (labor !== null && labor > 0) assert.deepEqual(creates.map((c) => c.labor35aCents), byDaysOracle(labor, overlapping, total), `${where}: Lohn und Restcent`)
    if (labor !== null && labor > 0) assert.equal(creates.reduce((s, c) => s + (c.labor35aCents ?? 0), 0), labor, `${where}: Lohnsumme`)
    // Eine Quelle für alle Teile, und die Zeile hängt an einem davon.
    const sources = planned.writes.flatMap((x) => (x.kind === 'createSource' ? [x.id] : []))
    assert.equal(sources.length, 1, where)
    const lineWrite = planned.writes.find((x) => x.kind === 'line')
    assert.ok(lineWrite?.kind === 'line' && planned.writes.some((x) => x.kind === 'createItem' && x.id === lineWrite.change.costItemId && x.sourceId === sources[0]), where)
    // Jahr der Zahlung je Teil (zweite Geldprüfung #1033): das Jahr des Rechnungsdatums; keine Angabe nötig, wenn der Teil in genau
    // diesem Kalenderjahr liegt.
    const span = new Map(all.map((p) => [p.key, p]))
    assert.deepEqual(creates.map((c) => c.taxYear ?? null), overlapping.map((o) => {
      const p = span.get(o.key) ?? assert.fail(o.key)
      const first = Number(p.from.slice(0, 4))
      const paid = Number(invoiceDate.slice(0, 4))
      return first === Number(p.to.slice(0, 4)) && first === paid ? null : paid
    }), `${where}: Jahr der Zahlung je Teil`)
    // Umsatzsteuer je Teil: nach dem Betrag des Teils (abgerundet oder aufgerundet vom genauen Anteil), nur in Zeiträumen
    // mit Umsatzsteuer; je Satz dieselbe Steuer.
    if (vat !== null) {
      let shared = 0
      creates.forEach((c, k) => {
        const o = overlapping[k] ?? assert.fail('kein Zeitraum')
        if (!vatIn(span.get(o.key)?.from ?? '')) { assert.equal(c.inputVatCents ?? null, null, `${where}: keine Steuer in ${o.key}`); return }
        const exact = (vat * c.amountCents) / amount
        const got = c.inputVatCents ?? assert.fail(`${where}: Steuer fehlt in ${o.key}`)
        assert.ok(got === Math.floor(exact) || got === Math.ceil(exact), `${where}: Steuer ${got} statt ${exact} in ${o.key}`)
        assert.equal(c.inputVatByRate?.reduce((t, r) => t + r.vatCents, 0), got, `${where}: Steuer je Satz in ${o.key}`)
        shared += got
      })
      if (creates.every((c, k) => vatIn(span.get(overlapping[k]?.key ?? '')?.from ?? ''))) assert.equal(shared, vat, `${where}: Steuersumme`)
      vatRuns += 1
    }
  }
  assert.ok(splitRuns > 100, `zu wenige geteilte Läufe: ${splitRuns}`)
  assert.ok(handRuns > 10, `zu wenige Läufe mit geändertem Jahr: ${handRuns}`)
  assert.ok(vatRuns > 50, `zu wenige Läufe mit Umsatzsteuer: ${vatRuns}`)
})

// ---------- Durchsicht vor dem PR ----------

const view = (w: World, r: AssessmentRecord) => w.opened.read((db) => viewAssessment(db, r.assessment.id, w.uploadDir))
const CAL: PeriodRules = { startMonth: 1, changes: [] }

test('Durchsicht M1 (#1027): eine weitere Zeile desselben Bescheids gilt nicht als Doppelung des anderen Teils', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'bescheid.pdf', {
      lines: [
        { description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: 36500, labor35aCents: null },
        { description: 'Müllgebühr 2026', category: 'Müllabfuhr', categoryGuessed: false, amountCents: 24000, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const s = (await view(w, r)).lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.notEqual(s.level, 'rot', s.reasons.join(' | '))
    assert.ok(!s.reasons.some((x) => /hängt schon an|schon gebucht/.test(x)), s.reasons.join(' | '))
    const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'create', fields: fields('Müllgebühr 2026', 'Müllabfuhr', 24000) }], w.uploadDir))
    assert.deepEqual([preview.errors, preview.confirm], [[], []])
  })
})

const SWITCH_TO_COLD = 'Die Kostenart der Zeile (Heizung und Warmwasser) wird zu Wasser/Abwasser; sie wird dann nicht nach Verbrauch verteilt.'
const SWITCH_TO_HEATING = 'Die Kostenart der Zeile (Wasser/Abwasser) wird zu Heizung und Warmwasser; ihre '

test('Durchsicht M2a, N2 (#1027): eine Heizkostenzeile in den Teil einer geteilten kalten Rechnung nur nach Rückfrage; die Ansicht stuft nicht ab', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'wasser.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2026-05-15', serviceFrom: '2025-05-01', serviceTo: '2026-04-30',
      lines: [
        { description: 'Wasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 120000, labor35aCents: null },
        { description: 'Zählermiete Wärme', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 6000, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Wasser', 'Wasser/Abwasser', 120000) }])
    const home = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const s = (await view(w, r)).lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.deepEqual(s.sameReceipt?.map((c) => c.id), [home])
    // Zweite Gegenprüfung: Die Ansicht schlägt das Anlegen vor, nicht das Verknüpfen; das Ziel stuft nicht ab.
    assert.ok(!s.reasons.some((x) => x.includes(SWITCH_TO_COLD)), s.reasons.join(' | '))
    const asked = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'link', costItemId: home }], w.uploadDir))
    assert.deepEqual(asked.errors, [])
    assert.equal(asked.confirm.length, 1, JSON.stringify(asked))
    assert.ok(asked.confirm[0]?.message.includes(SWITCH_TO_COLD), asked.confirm[0]?.message)
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: home, despiteCandidates: true }])
    assert.deepEqual([preview.errors, preview.confirm], [[], []])
    assert.equal(outcome.kind, 'done')
    const whole = splitByService(CAL, { id: SPLIT_TIE, description: 'x', amountCents: 126000, serviceFrom: '2025-05-01', serviceTo: '2026-04-30' })
    assert.deepEqual((await fromReceipt(w, 'wasser.pdf')).map((c) => [c.period, c.amountCents]), whole.map((p) => [p.period.key, p.amountCents]))
  }, 1)
})

test('Durchsicht N2 (#1027): umgekehrt eine kalte Zeile in eine Heizposition desselben Belegs ebenso nur nach Rückfrage', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'gas.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2026-01-15', serviceFrom: '2025-01-01', serviceTo: '2025-12-31',
      lines: [
        { description: 'Gas', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 200000, labor35aCents: null },
        { description: 'Wasserzähler', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 3000, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Gas', 'Heizung und Warmwasser', 200000) }])
    const gas = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const s = (await view(w, r)).lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.deepEqual(s.sameReceipt?.map((c) => c.id), [gas])
    assert.deepEqual([s.level, s.preselected], ['gruen', true], s.reasons.join(' | '))
    const asked = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'link', costItemId: gas }], w.uploadDir))
    assert.ok(asked.confirm.some((c) => c.message.includes(`${SWITCH_TO_HEATING}30,00\u00a0€ werden dann mit den Heizkosten nach der Heizkostenverordnung verteilt.`)), JSON.stringify(asked))
    const { outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: gas, despiteCandidates: true }])
    assert.equal(outcome.kind, 'done')
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]), [['2025-01', 203000]])
  }, 1)
})

const N1_SENTENCE = 'Diese Zeile wird nach Tagen auf mehrere Abrechnungszeiträume geteilt; die gewählte Position ist nicht geteilt. Legen Sie sie als neue Position an.'

// Zweite Gegenprüfung (#1027): Die Ansicht schlägt nie das Verknüpfen vor (vorgewählt heißt anlegen). Ein Ziel der
// anderen Art unter den Positionen dieses Belegs stuft deshalb weder Ampel noch Vorwahl ab; gefragt wird erst in der
// Vorschau, wenn wirklich verknüpft wird.
test('Gegenprüfung (#1027): Stadtwerke ohne Leistungszeitraum, Gas angelegt: Wasser und Abwasser bleiben grün und vorgewählt', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'stadtwerke.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-12-15', serviceFrom: null, serviceTo: null,
      lines: [
        { description: 'Gas', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 200000, labor35aCents: null },
        { description: 'Wasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 40000, labor35aCents: null },
        { description: 'Abwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 30000, labor35aCents: null },
      ],
    })
    const before = (await view(w, r)).lines.slice(1).map((l) => [l.suggestion?.level, l.suggestion?.preselected])
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Gas', 'Heizung und Warmwasser', 200000) }])
    const gas = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const after = (await view(w, r)).lines.slice(1)
    assert.deepEqual(after.map((l) => [l.suggestion?.level, l.suggestion?.preselected]), before)
    assert.deepEqual(after.map((l) => l.suggestion?.level), ['gruen', 'gruen'])
    assert.ok(after.every((l) => !(l.suggestion?.reasons ?? []).some((x) => x.includes(SWITCH_TO_HEATING))))
    // Wer doch verknüpft, wird in der Vorschau gefragt.
    const asked = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'link', costItemId: gas }], w.uploadDir))
    assert.ok(asked.confirm.some((c) => c.message.includes(SWITCH_TO_HEATING)), JSON.stringify(asked))
  }, 1)
})

test('Durchsicht M2b, N1 (#1027): eine Zeile, die geteilt würde, kommt nicht in eine ungeteilte Position desselben Belegs', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'waerme.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2026-05-15', serviceFrom: '2025-05-01', serviceTo: '2026-04-30',
      lines: [
        { description: 'Zählermiete Wärme', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 6000, labor35aCents: null },
        { description: 'Wasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 120000, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Zählermiete Wärme', 'Heizung und Warmwasser', 6000) }])
    const heat = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const s = (await view(w, r)).lines[1]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.deepEqual(s.sameReceipt ?? [], [], 'die ungeteilte Heizposition steht nicht zum Addieren bereit')
    const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'link', costItemId: heat, despiteCandidates: true }], w.uploadDir))
    assert.deepEqual(preview.errors.map((e) => e.message.includes(N1_SENTENCE)), [true], JSON.stringify(preview.errors))
    assert.deepEqual((await fromReceipt(w, 'waerme.pdf')).map((c) => [c.period, c.amountCents]), [['2025-01', 6000]])
  }, 1)
})

test('Durchsicht S2 (#1027): Lösen geht auch, wenn der Teil mit den Zeilen gelöscht ist', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'abgaben.pdf', {
      lines: [
        { description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: 36500, labor35aCents: null },
        { description: 'Grundsteuer Nachtrag', category: 'Grundsteuer', categoryGuessed: false, amountCents: 1001, labor35aCents: null },
      ],
    })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const home = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    await book(w, r, [{ idx: 1, action: 'link', costItemId: home }])
    await w.opened.write((db) => removeEntity(db, 'costItems', home))
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'release' }])
    assert.deepEqual(preview.errors, [])
    assert.equal(outcome.kind, 'done')
    assert.deepEqual((await fromReceipt(w, 'abgaben.pdf')).map((c) => [c.period, c.amountCents]), [['2025-07', 18100]], 'der übrige Teil trägt seinen Anteil an der verbleibenden Zeile')
  })
})

test('Durchsicht S3 (#1027): vorhandene Positionen in beiden Zeiträumen werden alle genannt, ohne Rat zum Verknüpfen', async () => {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => {
      await createEntity(db, 'costItems', 'alt-a', { propertyId: 'objekt-1', period: '2025-07', category: 'Grundsteuer', description: 'Grundsteuer Schätzung A', amountCents: 18000, key: 'area', taxYear: 2026 })
      await createEntity(db, 'costItems', 'alt-b', { propertyId: 'objekt-1', period: '2026-07', category: 'Grundsteuer', description: 'Grundsteuer Schätzung B', amountCents: 18000, key: 'area', taxYear: 2026 })
    })
    const r = await receipt(w, 'g.pdf')
    const preview = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }], w.uploadDir))
    assert.equal(preview.confirm.length, 1)
    const asked = preview.confirm[0]?.message ?? ''
    assert.ok(asked.includes('Schätzung A') && asked.includes('Schätzung B'), asked)
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    const all = s.reasons.join(' | ')
    assert.ok(all.includes('Schätzung A') && all.includes('Schätzung B'), all)
    assert.ok(!/verknüpfen oder/.test(all), all)
    assert.deepEqual(s.candidates.map((c) => c.id).sort(), ['alt-a', 'alt-b'])
  })
})

test('Durchsicht S5 (#1027): ein von Hand geändertes Jahr teilt nicht, Ampel und Vorschau sagen es', async () => {
  await withWorld(async (w) => {
    const split = await receipt(w, 'g.pdf')
    const s = (await view(w, split)).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.ok(s.reasons.some((x) => x.includes('Wer nach Zahlung abrechnet, wählt oben „nach Zahlung“; dann wird nicht geteilt')), s.reasons.join(' | '))
    const r = await receipt(w, 'h.pdf', { year: 2027, requestedYear: 2027, requestedPeriod: periodKey('2027-07') })
    const { preview, outcome } = await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    assert.ok(preview.notices.some((n) => /nicht nach Tagen geteilt/.test(n) && n.includes('Jahr')), preview.notices.join(' | '))
    assert.equal(outcome.kind, 'done')
    assert.equal((await fromReceipt(w, 'h.pdf')).length, 1)
  })
})

// Invariante der Summenregel über die Quelle (`sumOverSource`): k Zeilen anlegen bzw. verknüpfen, einige wieder lösen; die
// Teile sind dann, was ein einziges Anlegen mit der Summe der gebuchten Zeilen ergäbe. Mit einem gelöschten Teil bekommt
// der übrige seinen Anteil an dieser Summe, der gelöschte Zeitraum fällt weg.
test('Invariante (#1027): Verknüpfen und Lösen über die Quelle gleicht einem Anlegen mit der Summe, auch mit gelöschtem Teil', async () => {
  const rng = rngOf(10271)
  const int = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1))
  await withWorld(async (w) => {
    for (let run = 0; run < 8; run++) {
      const amounts = Array.from({ length: int(2, 4) }, () => int(1, 500_000))
      const file = `lauf-${run}.pdf`
      const r = await receipt(w, file, { lines: amounts.map((amountCents, i) => ({ description: `Grundsteuer ${i}`, category: 'Grundsteuer', categoryGuessed: false, amountCents, labor35aCents: null })) })
      await book(w, r, [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields('Grundsteuer 0', 'Grundsteuer', amounts[0] ?? 0) }])
      const home = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
      const deleted = run % 2 === 1
      let gonePeriod: string | null = null
      if (deleted) {
        const other = (await fromReceipt(w, file)).find((c) => c.id !== home) ?? assert.fail('kein zweiter Teil')
        gonePeriod = other.period
        await w.opened.write((db) => removeEntity(db, 'costItems', other.id))
      }
      const where = `Lauf ${run}: ${amounts.join(', ')}${deleted ? ', ein Teil gelöscht' : ''}`
      const expect = async (booked: readonly number[]) => {
        const sum = booked.reduce((t, i) => t + (amounts[i] ?? 0), 0)
        const whole = splitByService(RULES_JULY, { id: SPLIT_TIE, description: 'x', amountCents: sum, serviceFrom: '2026-01-01', serviceTo: '2026-12-31' })
          .filter((p) => p.period.key !== gonePeriod)
        assert.deepEqual((await fromReceipt(w, file)).map((c) => [c.period, c.amountCents]), whole.map((p) => [p.period.key, p.amountCents]), `${where}: gebucht ${booked.join(', ')}`)
      }
      const parts = await fromReceipt(w, file)
      const linked: number[] = []
      for (let i = 1; i < amounts.length; i++) {
        const target = parts[int(0, parts.length - 1)] ?? assert.fail('kein Teil')
        const { preview } = await book(w, r, [{ idx: i, action: 'link', costItemId: target.id }])
        assert.deepEqual(preview.errors, [], where)
        linked.push(i)
      }
      await expect([0, ...linked])
      const released = linked.filter(() => rng() < 0.5)
      if (released.length > 0) {
        const { preview } = await book(w, r, released.map((idx) => ({ idx, action: 'release' as const })))
        assert.deepEqual(preview.errors, [], where)
      }
      await expect([0, ...linked.filter((i) => !released.includes(i))])
    }
  })
})

// Über den Planer ohne Datenbank: Umsatzsteuer je Teil, Gutschrift, drei Zeiträume mit geklemmtem Jahr der Zahlung.
const JULY: PeriodRules = { startMonth: 7, changes: [] }
const planOf = (a: StoredAssessment, line: StoredAssessmentLine, extra: { vatTenancyIn?: (from: string, to: string) => boolean } = {}) => {
  let n = 0
  return planBooking({ assessment: a, lines: [line], items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules: JULY, ...extra },
    [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields(line.description, line.category, line.amountCents ?? 0) }], () => `p-${++n}`)
}
const lineWith = (amountCents: number, extra: Partial<StoredAssessmentLine> = {}): StoredAssessmentLine =>
  ({ ...lineOf(amountCents, null), description: 'Hausmeister', category: 'Hauswart', ...extra })

test('Durchsicht S6 (#1027): Umsatzsteuer nur am Teil im Zeitraum mit Option, nach Beträgen', () => {
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-01-01', serviceTo: '2026-12-31', invoiceDate: '2026-02-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
  const planned = planOf(a, lineWith(119000, { inputVatCents: 19000, inputVatByRate: [{ rate: 19, included: true, netCents: 100000, vatCents: 19000 }] }), { vatTenancyIn: (from) => from >= '2026-07-01' })
  const creates = planned.writes.flatMap((x) => (x.kind === 'createItem' ? [x.body] : []))
  assert.deepEqual(creates.map((c) => [c.period, c.amountCents, c.inputVatCents ?? null]), [['2025-07', 59011, null], ['2026-07', 59989, 9578]])
})

test('Durchsicht S6 (#1027): eine Gutschrift wird mit Vorzeichen geteilt', () => {
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-01-01', serviceTo: '2026-12-31', invoiceDate: '2026-02-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
  const creates = planOf(a, lineWith(-36500)).writes.flatMap((x) => (x.kind === 'createItem' ? [x.body] : []))
  assert.deepEqual(creates.map((c) => [c.period, c.amountCents]), [['2025-07', -18100], ['2026-07', -18400]])
})

test('Durchsicht S6 (#1027): drei Zeiträume, ein vertipptes Jahr der Zahlung geklemmt und genannt', () => {
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-01-01', serviceTo: '2027-12-31', invoiceDate: '2092-03-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
  const planned = planOf(a, lineWith(100000))
  const creates = planned.writes.flatMap((x) => (x.kind === 'createItem' ? [x.body] : []))
  assert.deepEqual(creates.map((c) => [c.period, c.amountCents]), [['2025-07', 24795], ['2026-07', 50000], ['2027-07', 25205]])
  assert.ok(planned.preview.notices.some((n) => n.includes('liegt außerhalb der Jahre')), planned.preview.notices.join(' | '))
})

test('Durchsicht (#1027): liegt der Zielzeitraum unter keinem Teil, fragt die Vorschau statt still an den ersten Teil zu hängen', () => {
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-01-01', serviceTo: '2026-12-31', invoiceDate: '2026-02-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
  const old: CostItem = { id: 'alt', propertyId: 'objekt-1', period: periodKey('2024-07'), category: 'Hauswart', description: 'Hausmeister alt', amountCents: 5000, key: 'area', invoiceFile: 'f.pdf' }
  const booked: StoredAssessmentLine = { ...lineWith(5000), idx: 0, booking: 'created', costItemId: 'alt' }
  const open: StoredAssessmentLine = { ...lineWith(36500), idx: 1, description: 'Hausmeister 2026' }
  let n = 0
  const planned = planBooking({ assessment: a, lines: [booked, open], items: [old], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules: JULY },
    [{ idx: 1, action: 'create', fields: fields('Hausmeister 2026', 'Hauswart', 36500) }], () => `p-${++n}`)
  assert.equal(planned.preview.confirm.length, 1, JSON.stringify(planned.preview))
  assert.match(planned.preview.confirm[0]?.message ?? '', /stehen aber in 2024\/2025/)
})

test('Durchsicht (#1027): ohne gelesenen Betrag nennt der gelbe Satz nur die Zeiträume, ein abgeschlossener steht dabei', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => closeSettlement(db, { id: 's', propertyId: 'objekt-1', period: periodKey('2025-07'), closedAt: '2026-08-01T00:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }))
    const r = await receipt(w, 'g.pdf', { lines: [{ description: 'Grundsteuer 2026', category: 'Grundsteuer', categoryGuessed: false, amountCents: null, labor35aCents: null }] })
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    const reason = s.reasons.find((x) => x.includes('nach Tagen geteilt')) ?? assert.fail(s.reasons.join(' | '))
    assert.ok(!reason.includes('€'), reason)
    assert.match(reason, /geteilt: 2025\/2026, 2026\/2027\. Abgeschlossen ist 2025\/2026/)
  })
})

test('Durchsicht (#1027): die Abweichung zum Vorjahr rechnet mit dem Teil im Zielzeitraum, nicht mit der ganzen Rechnung', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'vorjahr', { propertyId: 'objekt-1', period: '2025-07', category: 'Grundsteuer', description: 'Grundsteuer Vorjahr', amountCents: 18000, key: 'area', taxYear: 2026, invoiceFile: 'alt.pdf' }))
    const r = await receipt(w, 'g.pdf')
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.ok(!s.reasons.some((x) => /gegenüber Vorjahr/.test(x)), s.reasons.join(' | '))
  })
})

// ---------- Leistungszeitraum je Zeile einer E-Rechnung (#1033) ----------

const newLine = (description: string, amountCents: number, serviceFrom: string | null = null, serviceTo: string | null = null, category = 'Hauswart') =>
  ({ description, category, categoryGuessed: false, amountCents, labor35aCents: null, serviceFrom, serviceTo })
const createAll = (r: AssessmentRecord): LineDecision[] =>
  r.lines.map((l) => ({ idx: l.idx, action: 'create', fields: fields(l.description, l.category, l.amountCents ?? 0), despiteCandidates: true }))

test('Leistungszeitraum je Zeile: geteilt wird nur, was selbst über mehrere Zeiträume reicht (#1033)', async () => {
  await withWorld(async (w) => {
    // Die Rechnung geht über 2026, abgerechnet wird Juli bis Juni
    const r = await receipt(w, 'zeilen.pdf', { lines: [
      newLine('erstes Halbjahr', 10001, '2026-01-01', '2026-06-30'),
      newLine('zweites Halbjahr', 20001, '2026-07-01', '2026-12-31'),
      newLine('April bis September', 18300, '2026-04-01', '2026-09-30'),
      newLine('ohne Angabe', 36500),
      newLine('Nachberechnung', 5000, '2025-04-01', '2025-06-30'),
    ] })
    const before = await view(w, r)
    const s = before.lines.map((l) => l.suggestion ?? assert.fail('kein Vorschlag'))
    assert.match(s[0]?.reasons.join() ?? '', /nennt für diese Zeile den Leistungszeitraum 01\.01\.–30\.06\.2026; sie kommt deshalb ganz nach 2025\/2026 und wird nicht nach Tagen geteilt/)
    assert.deepEqual([s[0]?.level, s[0]?.preselected], ['gelb', false], 'nicht im gewählten Zeitraum')
    assert.match(s[1]?.reasons.join() ?? '', /ganz nach 2026\/2027/)
    assert.deepEqual([s[1]?.level, s[1]?.preselected], ['gruen', true], 'im gewählten Zeitraum')
    assert.match(s[2]?.reasons.join() ?? '', /Leistungszeitraum dieser Zeile 01\.04\.–30\.09\.2026 reicht über 2 Abrechnungszeiträume/)
    assert.match(s[3]?.reasons.join() ?? '', /^Leistungszeitraum 01\.01\.–31\.12\.2026 reicht über 2|Leistungszeitraum 01\.01\.–31\.12\.2026/)
    assert.match(s[4]?.reasons.join() ?? '', /ganz nach 2024\/2025/)
    assert.deepEqual(before.lines.map((l) => l.place), ['2025-07', '2026-07', '2026-04-01/2026-09-30', '2026-01-01/2026-12-31', '2024-07'])

    const { preview, outcome } = await book(w, r, createAll(r))
    assert.deepEqual(preview.errors, [])
    assert.equal(outcome.kind, 'done')
    assert.ok(preview.notices.some((n) => /„Nachberechnung“: Die Rechnung nennt für diese Zeile/.test(n)), preview.notices.join(' | '))
    const items = await fromReceipt(w, 'zeilen.pdf')
    const of = (name: string) => items.filter((c) => c.description.startsWith(name)).map((c) => [c.period, c.amountCents])
    assert.deepEqual(of('erstes'), [['2025-07', 10001]])
    assert.deepEqual(of('zweites'), [['2026-07', 20001]])
    assert.deepEqual(of('April'), [['2025-07', 9100], ['2026-07', 9200]])
    assert.deepEqual(of('ohne'), [['2025-07', 18100], ['2026-07', 18400]])
    assert.deepEqual(of('Nach'), [['2024-07', 5000]])
    assert.equal(items.reduce((t, c) => t + c.amountCents, 0), 89802)
    assert.deepEqual((await book(w, r, createAll(r))).outcome.kind, 'done', 'ein zweites Buchen ändert nichts')
    assert.equal((await fromReceipt(w, 'zeilen.pdf')).length, items.length)
  })
})

test('Leistungszeitraum je Zeile: eine gebuchte Nachberechnung zieht die übrigen Zeilen nicht in ihren Zeitraum (#1033)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'nach.pdf', { serviceFrom: '2026-07-01', serviceTo: '2027-06-30', lines: [newLine('Nachberechnung', 5000, '2025-07-01', '2026-06-30'), newLine('laufend', 6000)] })
    const [first, second] = createAll(r)
    if (!first || !second) assert.fail()
    await book(w, r, [first])
    await book(w, r, [second])
    assert.deepEqual((await fromReceipt(w, 'nach.pdf')).map((c) => [c.period, c.amountCents]), [['2025-07', 5000], ['2026-07', 6000]])
  })
})

test('Leistungszeitraum je Zeile: ein von Hand geändertes Jahr gilt für alle Zeilen, Heizkosten werden nie geteilt (#1033)', () => {
  const own = { serviceFrom: '2025-10-01', serviceTo: '2026-12-31' }
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-07-01', serviceTo: '2027-06-30', invoiceDate: '2026-08-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
  const creates = (assessment: StoredAssessment, line: StoredAssessmentLine) => planOf(assessment, line).writes.flatMap((x) => (x.kind === 'createItem' ? [[x.body.period, x.body.amountCents]] : []))
  assert.equal(creates(a, lineWith(10000, own)).length, 2)
  assert.deepEqual(creates({ ...a, detectedYear: 2025 }, lineWith(10000, own)), [['2026-07', 10000]])
  assert.deepEqual(creates(a, lineWith(10000, { ...own, category: 'Heizung und Warmwasser' })), [['2026-07', 10000]])
})

test('Leistungszeitraum je Zeile: verknüpft wird nur mit einer Position desselben Zeitraums und derselben Teilung (#1033)', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'v.pdf', { lines: [
      newLine('A', 18300, '2026-04-01', '2026-09-30'), newLine('B', 18300, '2026-04-01', '2026-09-30'), newLine('C', 1000, '2026-05-01', '2026-08-31'),
      newLine('D', 1000, '2026-01-01', '2026-03-31'), newLine('E', 500, '2026-02-01', '2026-03-31'), newLine('F', 700, '2026-08-01', '2026-08-31'),
    ] })
    const decisions = createAll(r)
    const [a, , , d] = decisions
    if (!a || !d) assert.fail()
    await book(w, r, [a, d])
    const v = await view(w, r)
    const itemOf = (i: number) => v.lines[i]?.costItemId ?? assert.fail()
    const offered = (i: number, target: number) => v.lines[i]?.suggestion?.sameReceipt?.some((c) => c.id === itemOf(target))
    const link = (idx: number, costItemId: string) => w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx, action: 'link', costItemId }], w.uploadDir))
    assert.deepEqual([offered(1, 0), offered(2, 0), offered(4, 3), offered(5, 3)], [true, false, true, false])
    assert.equal((await link(2, itemOf(0))).errors.length, 1)
    assert.match((await link(5, itemOf(3))).errors[0]?.message ?? '', /nennt für diese Zeile.*neue Position/)
    assert.equal((await book(w, r, [{ idx: 1, action: 'link', costItemId: itemOf(0) }, { idx: 4, action: 'link', costItemId: itemOf(3) }])).outcome.kind, 'done')
    assert.deepEqual((await fromReceipt(w, 'v.pdf')).map((c) => [c.period, c.amountCents]).sort((x, y) => Number(x[1]) - Number(y[1])), [['2025-07', 1500], ['2025-07', 18200], ['2026-07', 18400]])
  })
})

test('Leistungszeitraum je Zeile: beim erneuten Auswerten gilt eine gebuchte Zeile nur für dieselbe Zeit als dieselbe (#1033)', async () => {
  await withWorld(async (w) => {
    const lines = [newLine('Wartung', 10000, '2026-01-01', '2026-06-30'), newLine('Wartung', 10000, '2026-07-01', '2026-12-31')]
    const r = await receipt(w, 'e.pdf', { lines })
    const second = createAll(r)[1] ?? assert.fail()
    await book(w, r, [second])
    const again = await receipt(w, 'e.pdf', { lines })
    assert.deepEqual(again.lines.map((l) => [l.serviceFrom, l.costItemId !== null]), [['2026-07-01', true], ['2026-01-01', false]])
  })
})

test('Invariante (#1033): je Zeile ergeben die Positionen genau ihren Betrag, und jede liegt in einem Zeitraum ihrer Leistung', () => {
  const rng = rngOf(1033)
  const int = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1))
  const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10)
  let whole = 0
  let split = 0
  let seasons = 0
  let unsplit = 0
  for (let run = 0; run < 600; run++) {
    // Mit Rumpfzeiträumen, und je Lauf nach Leistung, mit von Hand geändertem Jahr oder nach Zahlung (Durchsicht)
    const changes = [...new Set(Array.from({ length: int(0, 2) }, () => `${int(2023, 2028)}-${pad(int(1, 12))}`))].sort()
    const rules: PeriodRules = { startMonth: int(1, 12), changes }
    const mode = (['service', 'service', 'hand', 'payment'] as const)[int(0, 3)] ?? 'service'
    const heatingRules: PeriodRules = { startMonth: int(1, 12), changes: [] }
    const year = int(2024, 2027)
    const from = `${year}-${pad(int(1, 12))}-01`
    const to = plus(from, int(30, 500))
    const lines = Array.from({ length: int(1, 5) }, (_, idx): StoredAssessmentLine => {
      const start = plus(from, int(-400, 300))
      return { ...lineWith(int(0, 9) === 0 ? -int(1, 9999) : int(1, 999999)), idx, description: `Z${idx}`, ...(rng() < 0.7 ? { serviceFrom: start, serviceTo: plus(start, int(0, 500)) } : {}), ...(rng() < 0.2 ? { category: 'Heizung und Warmwasser' } : {}) }
    })
    const bookYear = year + int(1, 2)
    const paidDay = mode === 'payment' ? `${bookYear}-${pad(int(1, 12))}-15` : null
    // Der Tag der Zahlung ist das Rechnungsdatum oder ein eigenes Zahlungsdatum, die Rechnung dann bis zu 300 Tage älter
    const paidOn = paidDay !== null && rng() < 0.5 ? paidDay : null
    const invoiceDate = paidOn === null ? paidDay : plus(paidOn, -int(1, 300))
    let n = 0
    const planned = planBooking({
      assessment: { ...assessmentOf({ year, serviceFrom: from, serviceTo: to, requestedPeriod: null, invoiceDate, requestedYear: year }), ...(mode === 'service' ? {} : { year: bookYear, byPayment: mode === 'payment', paidOn }) }, lines, items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules, plants: [{ id: 'h1', periodStartMonth: heatingRules.startMonth, periodChanges: [] }],
    }, lines.map((l) => ({ idx: l.idx, action: 'create', despiteCandidates: true, fields: fields(l.description, l.category, l.amountCents ?? 0) })), () => `p-${++n}`)
    const where = `Lauf ${run}, ${mode}`
    assert.deepEqual(planned.preview.errors, [], where)
    const periods = periodsOracle(rules)
    for (const l of lines) {
      const own = planned.writes.flatMap((x) => (x.kind === 'createItem' && (x.body.description === l.description || x.body.description.startsWith(`${l.description} (`)) ? [x.body] : []))
      assert.equal(own.reduce((t, c) => t + c.amountCents, 0), l.amountCents, where)
      const [a, b] = [l.serviceFrom ?? from, l.serviceTo ?? to]
      const heating = l.category === 'Heizung und Warmwasser'
      if (heating) {
        // Eine Position; liegt die Leistung in einer Heizperiode, steht sie in dem Zeitraum, in dem diese endet
        assert.equal(own.length, 1, where)
        // über mehrere Heizperioden in der mit den meisten Tagen, bei Gleichstand in der späteren
        if (mode === 'hand') continue
        const shares = periodsOracle(heatingRules).flatMap((p) => { const x = p.from > a ? p.from : a; const y = p.to < b ? p.to : b; return x <= y ? [{ p, days: daysOf(x, y) }] : [] })
        const most = Math.max(...shares.map((x) => x.days))
        const season = shares.filter((x) => x.days === most).at(-1)?.p ?? assert.fail(where)
        assert.equal(own[0]?.period, periods.find((p) => p.from <= season.to && season.to <= p.to)?.key, where)
        seasons++
        continue
      }
      if (mode !== 'service') {
        // Ungeteilt in einem Zeitraum des Jahres der Buchung; nach Zahlung in dem mit dem Rechnungsdatum
        assert.equal(own.length, 1, where)
        const at = periods.find((p) => p.key === own[0]?.period) ?? assert.fail(where)
        assert.ok(at.from <= `${bookYear}-12-31` && at.to >= `${bookYear}-01-01`, where)
        if (paidDay !== null) assert.ok(at.from <= paidDay && paidDay <= at.to, where)
        unsplit++
        continue
      }
      const days = periods.flatMap((p) => { const x = p.from > a ? p.from : a; const y = p.to < b ? p.to : b; return x <= y ? [{ key: p.key, days: daysOf(x, y) }] : [] })
      assert.deepEqual(own.map((c) => [c.period, Math.abs(c.amountCents)]), byDaysOracle(Math.abs(l.amountCents ?? 0), days, daysOf(a, b)).map((cents, i) => [days[i]?.key, cents]), where)
      if (l.serviceFrom) own.length > 1 ? split++ : whole++
    }
  }
  assert.ok(whole > 100 && split > 100 && seasons > 50 && unsplit > 100, `${whole}/${split}/${seasons}/${unsplit}`)
})

// ---------- Durchsicht #1033 ----------

const HEATING = 'Heizung und Warmwasser'
const OCTOBER: BookingPlant[] = [{ id: 'h1', periodStartMonth: 10, periodChanges: [] }]
const planAll = (a: StoredAssessment, lines: StoredAssessmentLine[], extra: { rules?: PeriodRules; plants?: BookingPlant[] } = {}) => {
  let n = 0
  return planBooking({ assessment: a, lines, items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules: CAL, ...extra },
    lines.map((l) => ({ idx: l.idx, action: 'create', despiteCandidates: true, fields: fields(l.description, l.category, l.amountCents ?? 0) })), () => `p-${++n}`)
}
const placed = (p: ReturnType<typeof planAll>) => p.writes.flatMap((x) => (x.kind === 'createItem' ? [[x.body.period, x.body.amountCents]] : []))

test('Durchsicht #1033, 1: Heizzeilen gehen über die Heizperiode, in der ihre Leistung liegt', () => {
  const gas = (idx: number, cents: number, own: Partial<StoredAssessmentLine> = {}): StoredAssessmentLine => ({ ...lineWith(cents, own), idx, category: HEATING, description: `Gas ${idx}` })
  const lines = [gas(0, 35700, { serviceFrom: '2024-10-01', serviceTo: '2024-12-31' }), gas(1, 71400, { serviceFrom: '2025-01-01', serviceTo: '2025-09-30' })]
  const a = assessmentOf({ year: 2025, serviceFrom: null, serviceTo: null, invoiceDate: '2025-10-15', requestedPeriod: periodKey('2025-01'), requestedYear: 2025 })
  // Die Heizperiode 2024/2025 endet im Objektzeitraum 2025
  assert.deepEqual(placed(planAll(a, lines, { plants: OCTOBER })), [['2025-01', 35700], ['2025-01', 71400]])
  // Mit Rechnungszeitraum Oktober bis September (Jahr der Auswertung 2024), mit und ohne Angabe an der Zeile
  const whole: StoredAssessment = { ...a, year: 2024, detectedYear: 2024, serviceFrom: '2024-10-01', serviceTo: '2025-09-30' }
  assert.deepEqual(placed(planAll(whole, [...lines, gas(2, 100)], { plants: OCTOBER })), [['2025-01', 35700], ['2025-01', 71400], ['2025-01', 100]])
  // Ohne eigene Heizperiode wie das Objekt
  assert.deepEqual(placed(planAll(a, lines)), [['2024-01', 35700], ['2025-01', 71400]])
  // Von Hand geändertes Jahr gewinnt wie bisher
  assert.deepEqual(placed(planAll({ ...whole, year: 2026 }, lines, { plants: OCTOBER })), [['2026-01', 35700], ['2026-01', 71400]])
})

test('Durchsicht #1033, 2: „nach Zahlung“ bucht alle Zeilen außer den Heizkosten in das Jahr der Rechnung, auch wenn es schon eingestellt ist', () => {
  const a = { ...assessmentOf({ year: 2025, serviceFrom: '2025-01-01', serviceTo: '2025-12-31', invoiceDate: '2025-08-01', requestedPeriod: periodKey('2025-01'), requestedYear: 2025 }) }
  const lines = [
    { ...lineWith(36500, { serviceFrom: '2024-07-01', serviceTo: '2025-06-30' }), idx: 0, description: 'Wartung' },
    { ...lineWith(5000, { serviceFrom: '2024-01-01', serviceTo: '2024-12-31' }), idx: 1, description: 'Nachbelastung' },
    { ...lineWith(7000, { serviceFrom: '2024-01-01', serviceTo: '2024-12-31' }), idx: 2, description: 'Gas', category: HEATING },
  ]
  assert.deepEqual(placed(planAll(a, lines)), [['2024-01', 18400], ['2025-01', 18100], ['2024-01', 5000], ['2024-01', 7000]])
  const paid = planAll({ ...a, byPayment: true }, lines)
  assert.deepEqual(placed(paid), [['2025-01', 36500], ['2025-01', 5000], ['2024-01', 7000]])
  assert.ok(paid.preview.notices.some((n) => /„Wartung“: nach Zahlung ganz in 2025 gebucht/.test(n)), paid.preview.notices.join(' | '))
})

test('Durchsicht #1033, 2: die Karte bietet die Wahl an, sie bucht alles in das Jahr der Rechnung und lässt sich zurücknehmen', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'z.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-08-01', serviceFrom: '2025-01-01', serviceTo: '2025-12-31',
      lines: [newLine('Wartung', 36500, '2024-07-01', '2025-06-30'), newLine('Nachbelastung', 5000, '2024-01-01', '2024-12-31')],
    })
    const place = (byPayment: boolean) => w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment }))
    const before = await view(w, r)
    assert.deepEqual(before.paymentChoice, { active: false, label: '2025', heating: false })
    for (const l of before.lines) assert.match(l.suggestion?.reasons.join() ?? '', /oben „nach Zahlung“/)
    assert.equal(await place(true), 'ok')
    const paid = await view(w, r)
    assert.deepEqual([paid.paymentChoice, paid.year, paid.targetPeriod], [{ active: true, label: '2025', heating: false }, 2025, '2025-01'])
    assert.deepEqual(paid.lines.map((l) => l.suggestion?.level), ['gruen', 'gruen'], JSON.stringify(paid.lines.map((l) => l.suggestion?.reasons)))
    assert.equal(await place(false), 'ok')
    assert.deepEqual((await view(w, r)).lines.map((l) => l.suggestion?.reasons), before.lines.map((l) => l.suggestion?.reasons))
    await place(true)
    assert.equal((await book(w, r, createAll(r))).outcome.kind, 'done')
    assert.deepEqual((await fromReceipt(w, 'z.pdf')).map((c) => [c.period, c.amountCents]).sort((x, y) => Number(x[1]) - Number(y[1])), [['2025-01', 5000], ['2025-01', 36500]])
    assert.equal(await place(false), 'booked')
    assert.equal((await view(w, r)).paymentChoice, undefined)
  }, 1)
})

test('Durchsicht #1033, 2: Rechnung aus dem Folgejahr geht nach Zahlung in das Jahr des Rechnungsdatums; ohne Teilen und nur für Heizkosten keine Wahl', async () => {
  await withWorld(async (w) => {
    const base = { year: 2025, detectedYear: 2025, requestedYear: 2026, requestedPeriod: periodKey('2026-01'), invoiceDate: '2026-02-01', serviceFrom: '2025-12-01', serviceTo: '2026-01-31' }
    const r = await receipt(w, 'f.pdf', { ...base, lines: [newLine('Reinigung', 6200)] })
    assert.equal((await view(w, r)).paymentChoice?.label, '2026')
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    const v = await view(w, r)
    assert.deepEqual([v.year, v.targetPeriod], [2026, '2026-01'])
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: false }))
    assert.equal((await view(w, r)).year, 2025, 'zurück auf das Jahr aus dem Beleg')
    const gas = await receipt(w, 'gas.pdf', { ...base, lines: [newLine('Gas', 6200, '2025-12-01', '2025-12-31', HEATING)] })
    assert.equal((await view(w, gas)).paymentChoice, undefined)
    const plain = await receipt(w, 'p.pdf', { ...base, serviceFrom: '2026-01-01', serviceTo: '2026-01-31', year: 2026, detectedYear: 2026, lines: [newLine('Reinigung', 6200)] })
    assert.equal((await view(w, plain)).paymentChoice, undefined)
  }, 1)
})

test('Durchsicht #1033, 1: mit der Anlage aus der Datenbank stehen beide Gaszeilen in der Heizperiode 2024/2025', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createHeatingPlant(db, 'h1', 'objekt-1', { energy: 'gas', method: 'service' }))
    await w.opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 10 }).where(eq(heatingPlants.id, 'h1')))
    const r = await receipt(w, 'gas.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-10-15', serviceFrom: null, serviceTo: null,
      lines: [newLine('Gas Herbst', 35700, '2024-10-01', '2024-12-31', HEATING), newLine('Gas Rest', 71400, '2025-01-01', '2025-09-30', HEATING)],
    })
    const v = await view(w, r)
    assert.match(v.lines[0]?.suggestion?.reasons.join() ?? '', /^$|Heizperiode/)
    const { preview, outcome } = await book(w, r, createAll(r))
    assert.deepEqual([preview.errors, outcome.kind], [[], 'done'])
    const items = await fromReceipt(w, 'gas.pdf')
    assert.deepEqual(items.map((c) => [c.period, c.amountCents]).sort((x, y) => Number(x[1]) - Number(y[1])), [['2024-10', 35700], ['2024-10', 71400]])
  }, 1)
})

test('Durchsicht #1033: abgeschlossener Zeitraum einer Zeile und unvollständiger Leistungszeitraum stehen schon im Vorschlag', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => closeSettlement(db, { id: 's', propertyId: 'objekt-1', period: periodKey('2024-01'), closedAt: '2025-08-01T00:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }))
    const r = await receipt(w, 'c.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-08-01', serviceFrom: '2025-01-01', serviceTo: '2025-12-31',
      lines: [newLine('Nachbelastung', 5000, '2024-01-01', '2024-12-31'), newLine('nur Beginn', 6000, '2024-03-01', null), newLine('nur Ende', 7000, null, '2026-03-31'), newLine('verdreht', 8000, '2025-06-01', '2025-05-01'), newLine('ohne', 9000)],
    })
    const s = (await view(w, r)).lines.map((l) => l.suggestion ?? assert.fail())
    const text = s.map((x) => x.reasons.join(' | '))
    assert.match(text[0] ?? '', /Die Abrechnung 2024 ist abgeschlossen/)
    assert.match(text[1] ?? '', /nur den Beginn der Leistung \(01\.03\.2024\)/)
    assert.match(text[2] ?? '', /nur das Ende der Leistung \(31\.03\.2026\)/)
    assert.match(text[3] ?? '', /vor seinem Beginn endet/)
    assert.deepEqual(s.map((x) => [x.level, x.preselected]), [['gelb', false], ['gelb', false], ['gelb', false], ['gelb', false], ['gruen', true]])
    // Gebucht wird die unvollständige wie der Beleg
    await book(w, r, createAll(r).slice(1))
    assert.deepEqual((await fromReceipt(w, 'c.pdf')).map((c) => c.period), ['2025-01', '2025-01', '2025-01', '2025-01'])
  }, 1)
})

test('Durchsicht #1033, 2: eine Heizkostenzeile ohne eigene Angabe bleibt nach Zahlung beim Leistungszeitraum, der Satz sagt warum', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'm.pdf', {
      year: 2024, detectedYear: 2024, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-02-01', serviceFrom: '2024-01-01', serviceTo: '2025-01-31',
      lines: [newLine('Wartung', 6200), newLine('Gas', 7000, null, null, HEATING), newLine('Gas Rest', 800, '2023-10-01', null, HEATING)],
    })
    const heatingAt = async () => { const p = await w.opened.read((db) => previewBooking(db, r.assessment.id, createAll(r).slice(1, 2), w.uploadDir)); return p.items[0]?.periodLabel }
    const before = await heatingAt()
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    assert.equal(await heatingAt(), before)
    const reasons = (await view(w, r)).lines[1]?.suggestion?.reasons.join(' | ') ?? ''
    assert.ok(!/NaN|undefined|Zeitraum  /.test(reasons), reasons)
    assert.match((await view(w, r)).lines[2]?.suggestion?.reasons.join(' | ') ?? '', /nur den Beginn der Leistung \(01\.10\.2023\)/)
    assert.match(reasons, /Heizkosten bleiben beim Zeitraum der Leistung; die Zeile kommt deshalb nach 2024/)
  }, 1)
})

// ---------- Nachprüfung #1033: „nach Zahlung“ bei abweichendem Abrechnungsjahr ----------

const PAID_CASES: { name: string; change: string | null; invoice: string; service: [string, string]; paid: string; period: string; label: string }[] = [
  { name: 'Dezemberrechnung, im Februar bezahlt', change: null, invoice: '2025-12-15', service: ['2025-01-01', '2025-12-31'], paid: '2026-02-10', period: '2025-05', label: '2025/2026' },
  { name: 'Aprilrechnung, im Mai bezahlt', change: null, invoice: '2026-04-20', service: ['2026-01-01', '2026-12-31'], paid: '2026-05-10', period: '2026-05', label: '2026/2027' },
  { name: 'mit Rumpf Mai und Juni 2025, dann ab Juli', change: '2025-07', invoice: '2025-12-15', service: ['2025-01-01', '2025-12-31'], paid: '2026-02-10', period: '2025-07', label: '2025/2026' },
  { name: 'im Rumpf bezahlt', change: '2025-07', invoice: '2025-04-20', service: ['2025-01-01', '2025-12-31'], paid: '2025-06-30', period: '2025-05', label: '01.05.–30.06.2025' },
]
for (const c of PAID_CASES) test(`Nachprüfung #1033, nach Zahlung bei Mai bis April: ${c.name}`, async () => {
  await withWorld(async (w) => {
    if (c.change !== null) await w.opened.write((db) => db.insert(periodChangesTable).values({ propertyId: 'objekt-1', fromMonth: c.change ?? '' }))
    const year = Number(c.invoice.slice(0, 4))
    const r = await receipt(w, 'z.pdf', {
      year, detectedYear: year, requestedYear: year, requestedPeriod: null, invoiceDate: c.invoice, serviceFrom: c.service[0], serviceTo: c.service[1], lines: [newLine('Wartung', 36500)],
    })
    // Vor der Wahl nennt die Karte den Tag, von dem „nach Zahlung“ ausgeht
    assert.equal((await view(w, r)).paymentChoice?.paidOn, c.invoice)
    assert.equal(await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true, paidOn: c.paid })), 'ok')
    const v = await view(w, r)
    assert.deepEqual([v.targetPeriod, v.year, v.paidOn, v.paymentChoice], [c.period, Number(c.paid.slice(0, 4)), c.paid, { active: true, label: c.label, heating: false, paidOn: c.paid }])
    assert.deepEqual(v.lines.map((l) => [l.suggestion?.level, l.suggestion?.reasons]), [['gruen', []]])
    // Eine erneute Auswertung behält das Zahlungsdatum
    await receipt(w, 'z.pdf', { year, detectedYear: year, requestedYear: year, requestedPeriod: null, invoiceDate: c.invoice, serviceFrom: c.service[0], serviceTo: c.service[1], lines: [newLine('Wartung', 36500)] })
    assert.deepEqual([(await view(w, r)).targetPeriod, (await view(w, r)).paidOn], [c.period, c.paid])
    const again = await view(w, r)
    const { outcome } = await book(w, r, again.lines.map((l) => ({ idx: l.idx, action: 'create', fields: fields(l.description, 'Gebäudereinigung', l.amountCents ?? 0) })))
    assert.equal(outcome.kind, 'done')
    const items = await fromReceipt(w, 'z.pdf')
    assert.deepEqual(items.map((i) => [i.period, i.amountCents]), [[c.period, 36500]])
    // Das Jahr der Zahlung (nur bei einem Zeitraum über zwei Kalenderjahre) ist das des Zahlungsdatums, nicht das der Rechnung
    if (!c.label.startsWith('01.')) assert.equal(items[0]?.taxYear, Number(c.paid.slice(0, 4)))
  }, 5)
})

test('Nachprüfung #1033: ohne Zahlungsdatum gilt das Rechnungsdatum, und der Satz nennt den Weg über das Zahlungsdatum, nicht über das Jahr', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'z.pdf', { year: 2025, detectedYear: 2025, requestedYear: 2024, requestedPeriod: periodKey('2024-05'), invoiceDate: '2025-12-15', serviceFrom: '2025-01-01', serviceTo: '2025-12-31', lines: [newLine('Wartung', 36500)] })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    const reasons = (await view(w, r)).lines[0]?.suggestion?.reasons.join(' | ') ?? ''
    assert.match(reasons, /Rechnungsdatum 15\.12\.2025 liegt in 2025\/2026.*tragen Sie oben das Zahlungsdatum ein/)
    assert.doesNotMatch(reasons, /Jahr der Buchung/)
    // Zurück nach Leistungszeitraum: Das Zahlungsdatum ist weg, das Jahr wieder das des Belegs
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true, paidOn: '2026-02-10' }))
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: false }))
    const back = await view(w, r)
    assert.deepEqual([back.byPayment, back.paidOn, back.year], [false, null, 2025])
  }, 5)
})

test('Nachprüfung #1033, Kalenderjahr: kein Zahlungsdatum an der Karte, das von Hand gesetzte Jahr der Zahlung übersteht eine erneute Auswertung', async () => {
  await withWorld(async (w) => {
    const head = { year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-12-15', serviceFrom: '2025-07-01', serviceTo: '2026-06-30' }
    const r = await receipt(w, 'z.pdf', { ...head, lines: [newLine('Wartung', 36500)] })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    assert.deepEqual((await view(w, r)).paymentChoice, { active: true, label: '2025', heating: false })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { year: 2026 }))
    assert.equal((await view(w, r)).targetPeriod, '2026-01')
    await receipt(w, 'z.pdf', { ...head, lines: [newLine('Wartung', 36500)] })
    assert.deepEqual([(await view(w, r)).year, (await view(w, r)).targetPeriod], [2026, '2026-01'])
    // Ohne eigene Angabe folgt das Jahr weiter dem Rechnungsdatum
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: false }))
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    await receipt(w, 'z.pdf', { ...head, invoiceDate: '2026-01-05', lines: [newLine('Wartung', 36500)] })
    assert.equal((await view(w, r)).year, 2026)
  }, 1)
})

test('Nachprüfung #1033: zieht ein Beleg nach Zahlung in ein Objekt mit abweichendem Abrechnungsjahr, gilt wieder der Tag und nicht das Jahr', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => db.insert(properties).values({ id: 'objekt-2', name: 'Zweites Haus', kind: 'mfh', address: '', periodStartMonth: 5 }))
    const r = await receipt(w, 'z.pdf', { year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-12-15', serviceFrom: '2025-07-01', serviceTo: '2026-06-30', lines: [newLine('Wartung', 36500)] })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { year: 2026 }))
    const predicted = await w.opened.read((db) => periodAfterPlacing(db, 'z.pdf', { propertyId: 'objekt-2' }))
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { propertyId: 'objekt-2' }))
    const v = await view(w, r)
    assert.deepEqual([v.year, v.targetPeriod, predicted], [2025, '2025-05', '2025-05'])
  }, 1)
})

test('Nachprüfung #1033: Heizleistung über zwei Heizperioden kommt am Beleg und an der Zeile in dieselbe, mit beiden Heizperioden im gelben Satz', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createHeatingPlant(db, 'h1', 'objekt-1', { energy: 'gas', method: 'service' }))
    await w.opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 10 }).where(eq(heatingPlants.id, 'h1')))
    const head = { year: 2024, detectedYear: 2024, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-07-15' }
    const atReceipt = await receipt(w, 'beleg.pdf', { ...head, serviceFrom: '2024-07-01', serviceTo: '2025-06-30', lines: [newLine('Gas', 90000, null, null, HEATING)] })
    const atLine = await receipt(w, 'zeile.pdf', { ...head, year: 2025, detectedYear: 2025, serviceFrom: null, serviceTo: null, lines: [newLine('Gas', 90000, '2024-07-01', '2025-06-30', HEATING)] })
    const both = [[atReceipt, 'beleg.pdf'], [atLine, 'zeile.pdf']] as const
    for (const [r, file] of both) {
      const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
      assert.deepEqual([s.level, s.preselected], ['gelb', false], file)
      const text = s.reasons.join(' | ')
      assert.match(text, /01\.07\.2024–30\.06\.2025 reicht über die Heizperioden 2023\/2024 und 2024\/2025/, file)
      assert.match(text, /ganz in die Heizperiode 2024\/2025/, file)
    }
    for (const [r, file] of both) {
      assert.equal((await book(w, r, createAll(r))).outcome.kind, 'done')
      assert.deepEqual((await fromReceipt(w, file)).map((c) => [c.period, c.amountCents]), [['2024-10', 90000]], file)
    }
  }, 1)
})

test('Nachprüfung #1033: die Heizposition eines Belegs nach Zahlung bekommt das Jahr des Zahlungsdatums, wie die Vorschau es nennt', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createHeatingPlant(db, 'h1', 'objekt-1', { energy: 'gas', method: 'service' }))
    await w.opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 10 }).where(eq(heatingPlants.id, 'h1')))
    const r = await receipt(w, 'gas.pdf', {
      year: 2024, detectedYear: 2024, requestedYear: 2025, requestedPeriod: periodKey('2025-05'), invoiceDate: '2025-12-15', serviceFrom: '2024-10-01', serviceTo: '2025-09-30',
      lines: [newLine('Gas', 90000, null, null, HEATING), newLine('Wartung', 6200)],
    })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true, paidOn: '2026-02-10' }))
    const { preview } = await book(w, r, createAll(r).slice(0, 1))
    assert.ok(preview.notices.some((n) => /„Gas“: Jahr der Zahlung 2026 nach dem Zahlungsdatum 10\.02\.2026/.test(n)), preview.notices.join(' | '))
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.taxYear]), [['2024-10', 2026]])
  }, 5)
})

// ---------- Heizposition mit eigener Heizperiode verknüpfen (#1315) ----------

// Kalenderobjekt, Heizperiode Oktober bis September; zwei Gaszeilen, mit oder ohne eigenen Leistungszeitraum
async function gasWorld(work: (w: World, r: AssessmentRecord) => Promise<void>, lines: NewAssessment['lines'], extra: Partial<NewAssessment> = {}): Promise<void> {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => {
      await createHeatingPlant(db, 'h1', 'objekt-1', { energy: 'gas', method: 'service' })
      await db.update(heatingPlants).set({ periodStartMonth: 10 }).where(eq(heatingPlants.id, 'h1'))
    })
    await work(w, await receipt(w, 'gas.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-10-15', serviceFrom: null, serviceTo: null, lines, ...extra,
    }))
  }, 1)
}

for (const own of [false, true]) {
  test(`#1315: die zweite Heizzeile hängt an der Heizposition desselben Belegs, ${own ? 'mit' : 'ohne'} Leistungszeitraum je Zeile`, async () => {
    const [a, b] = own ? [['2024-10-01', '2024-12-31'], ['2025-01-01', '2025-09-30']] : [[null, null], [null, null]]
    await gasWorld(async (w, r) => {
      await book(w, r, createAll(r).slice(0, 1))
      const v = await view(w, r)
      const target = v.lines[0]?.costItemId ?? assert.fail('nicht gebucht')
      assert.deepEqual(v.lines[1]?.suggestion?.sameReceipt?.map((c) => c.id), [target], 'die Karte bietet sie an')
      const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: target }])
      assert.deepEqual([preview.errors, preview.confirm, outcome.kind], [[], [], 'done'])
      assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.heatingPlantId, c.amountCents]), [['2024-10', 'h1', 107100]])
    }, [newLine('Gas Herbst', 35700, a?.[0], a?.[1], HEATING), newLine('Gas Rest', 71400, b?.[0], b?.[1], HEATING)])
  })
}

// Zeile für Zeile: erst anlegen, dann die übrigen verknüpfen
test('#1315: drei Heizzeilen lassen sich anlegen und verknüpfen', async () => {
  await gasWorld(async (w, r) => {
    const first = await book(w, r, createAll(r).slice(0, 1))
    assert.equal(first.outcome.kind, 'done')
    const target = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const rest = await book(w, r, [1, 2].map((idx) => ({ idx, action: 'link', costItemId: target, labor35aCents: null })))
    assert.deepEqual([rest.preview.errors, rest.preview.confirm, rest.outcome.kind], [[], [], 'done'])
    assert.equal((await view(w, r)).open, false)
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]), [['2024-10', 60000]])
  }, [newLine('Arbeitspreis', 40000, null, null, HEATING), newLine('Grundpreis', 15000, null, null, HEATING), newLine('CO2', 5000, null, null, HEATING)])
})

test('#1315: eine Heizposition einer anderen Heizperiode wird weiter abgelehnt und beim Namen genannt', async () => {
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r).slice(0, 1))
    const v = await view(w, r)
    const target = v.lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    assert.deepEqual(v.lines[1]?.suggestion?.sameReceipt ?? [], [])
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: target }])
    assert.equal(outcome.kind, 'refused')
    assert.match(preview.errors[0]?.message ?? '', /„Gas alt“ gehört zur Heizperiode 2023\/2024/)
  }, [newLine('Gas alt', 35700, '2023-10-01', '2024-09-30', HEATING), newLine('Gas neu', 71400, '2024-10-01', '2025-09-30', HEATING)])
})

test('#1315: eine geschätzte Heizposition derselben Heizperiode wird vorgeschlagen und lässt sich verknüpfen', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
    assert.deepEqual((await view(w, r)).lines[0]?.suggestion?.candidates.map((c) => c.id), ['schaetzung'])
    assert.equal((await book(w, r, [{ idx: 0, action: 'link', costItemId: 'schaetzung' }])).outcome.kind, 'done')
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.id, c.period, c.amountCents]), [['schaetzung', '2024-10', 107100]])
  }, [newLine('Gas', 107100, null, null, HEATING)])
})

test('#1315: der Kopf einer reinen Heizrechnung nennt Heizperiode und Zeitraum, in die gebucht wird', async () => {
  const season = { year: 2024, detectedYear: 2024, serviceFrom: '2024-10-01', serviceTo: '2025-09-30' }
  await gasWorld(async (w, r) => {
    const v = await view(w, r)
    assert.deepEqual([v.targetPeriod, v.targetLabel, v.heatingPeriodLabel], ['2025-01', '2025', '2024/2025'])
  }, [newLine('Gas', 107100, null, null, HEATING)], season)
  await gasWorld(async (w, r) => {
    const v = await view(w, r)
    assert.deepEqual([v.targetPeriod, v.heatingPeriodLabel], ['2024-01', undefined], 'mit anderen Kosten gilt der Beleg')
  }, [newLine('Gas', 107100, null, null, HEATING), newLine('Hauswart', 5000)], season)
  await gasWorld(async (w, r) => {
    assert.equal((await view(w, r)).heatingPeriodLabel, undefined, 'zwei Heizperioden')
  }, [newLine('Gas alt', 35700, '2023-10-01', '2024-09-30', HEATING), newLine('Gas neu', 71400, '2024-10-01', '2025-09-30', HEATING)])
})

// Nach einem Wechsel der Heizperiode zum Kalenderjahr enden 2025 zwei: Oktober 2024 bis September 2025 und der Rumpf danach
test('Nachprüfung #1033: enden zwei Heizperioden im selben Zeitraum, hängt eine Zeile nur an der Position ihrer Heizperiode', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => db.insert(heatingPeriodChanges).values({ plantId: 'h1', fromMonth: '2026-01' }))
    await book(w, r, createAll(r).slice(0, 2))
    const items = async () => (await fromReceipt(w, 'gas.pdf')).map((c) => [c.description, c.period, c.heatingPlantId, c.amountCents])
    assert.deepEqual(await items(), [['Gas alt', '2024-10', 'h1', 35700], ['Gas Rumpf', '2025-10', 'h1', 71400]])
    const v = await view(w, r)
    const [old, short] = [v.lines[0]?.costItemId ?? assert.fail(), v.lines[1]?.costItemId ?? assert.fail()]
    assert.deepEqual(v.lines[2]?.suggestion?.sameReceipt?.map((c) => c.id), [short], 'die Karte bietet nur die passende an')
    const wrong = await book(w, r, [{ idx: 2, action: 'link', costItemId: old }])
    assert.equal(wrong.outcome.kind, 'refused')
    assert.equal((await book(w, r, [{ idx: 2, action: 'link', costItemId: short }])).outcome.kind, 'done')
    assert.deepEqual(await items(), [['Gas alt', '2024-10', 'h1', 35700], ['Gas Rumpf', '2025-10', 'h1', 81400]])
  }, [newLine('Gas alt', 35700, '2025-01-01', '2025-09-30', HEATING), newLine('Gas Rumpf', 71400, '2025-10-01', '2025-11-30', HEATING), newLine('Gas Dezember', 10000, '2025-12-01', '2025-12-31', HEATING)])
})

// Nachprüfung #1315: Eine E-Rechnung nennt „Gas Arbeitspreis“ ohne erkannte Kostenart („Kategorie unklar“). Beim Verknüpfen mit einer
// Heizposition nimmt die Zeile deren Kostenart an, also zählt auch ihre Heizperiode.
const SEASON = { year: 2024, detectedYear: 2024, serviceFrom: '2024-10-01', serviceTo: '2025-09-30' }
test('Nachprüfung #1315: als Heizung angelegt, nimmt die Position auch die übrigen nicht erkannten Zeilen auf', async () => {
  await gasWorld(async (w, r) => {
    const v = await view(w, r)
    const fields = v.lines[0]?.suggestion?.fields ?? assert.fail()
    assert.equal((await book(w, r, [{ idx: 0, action: 'create', fields: { ...fields, category: HEATING, key: 'area' } }])).outcome.kind, 'done')
    const after = await view(w, r)
    const target = after.lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    assert.deepEqual(after.lines[1]?.suggestion?.sameReceipt?.map((c) => c.id), [target], 'die Karte bietet sie nach dem ersten Schritt an')
    // Der Wechsel zur Heizung ist bestätigt
    const rest = await book(w, r, [1, 2].map((idx) => ({ idx, action: 'link', costItemId: target, labor35aCents: null, despiteCandidates: true })))
    assert.deepEqual([rest.preview.errors, rest.preview.confirm, rest.outcome.kind], [[], [], 'done'])
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.category, c.amountCents]), [['2024-10', HEATING, 60000]])
  }, [newLine('Gas Arbeitspreis', 40000, null, null, ''), newLine('Gas Grundpreis', 15000, null, null, ''), newLine('CO2-Kosten', 5000, null, null, '')], SEASON)
})

test('Nachprüfung #1315: eine nicht erkannte Zeile aus der nächsten Heizperiode wird mit der Heizposition weder angeboten noch verknüpft', async () => {
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r).slice(0, 1))
    const target = (await view(w, r)).lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    assert.deepEqual((await view(w, r)).lines[1]?.suggestion?.sameReceipt ?? [], [])
    const { preview, outcome } = await book(w, r, [{ idx: 1, action: 'link', costItemId: target, despiteCandidates: true }])
    assert.equal(outcome.kind, 'refused')
    assert.match(preview.errors[0]?.message ?? '', /gehört zur Heizperiode 2024\/2025, die Leistung dieser Zeile liegt in der Heizperiode 2025\/2026/)
    // Auch aus einem anderen Beleg nicht
    const other = await receipt(w, 'dezember.pdf', { ...SEASON, year: 2025, detectedYear: 2025, invoiceDate: '2025-12-31', serviceFrom: '2025-12-01', serviceTo: '2025-12-31', lines: [newLine('Gas Jahr', 35700, null, null, '')] })
    assert.deepEqual((await view(w, other)).lines[0]?.suggestion?.candidates.map((c) => c.id), [])
    // Und auch dann nicht, wenn sie als etwas anderes erkannt ist
    assert.equal((await book(w, r, [{ idx: 2, action: 'link', costItemId: target, despiteCandidates: true }])).outcome.kind, 'refused')
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => c.amountCents), [35700])
  }, [newLine('Gas Jahr', 35700, '2024-10-01', '2025-09-30', HEATING), newLine('Gas Dezember', 11900, '2025-12-01', '2025-12-31', ''), newLine('Messung Dezember', 1190, '2025-12-01', '2025-12-31', 'Allgemeinstrom')])
})

test('Nachprüfung #1315: Verknüpfen in eine abgeschlossene Heizkostenabrechnung sagt es in der Vorschau', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
    const notices = async (d: LineDecision) => (await w.opened.read((db) => previewBooking(db, r.assessment.id, [d], w.uploadDir))).notices.filter((n) => /Heizkostenabrechnung 2024\/2025 ist abgeschlossen/.test(n)).length
    const link: LineDecision = { idx: 0, action: 'link', costItemId: 'schaetzung' }
    assert.equal(await notices(link), 0)
    await w.opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'hs', plantId: 'h1', period: periodKey('2024-10'), closedAt: '2025-11-01T00:00:00Z', settlement: {} }))
    assert.equal(await notices(link), 1)
  }, [newLine('Gas', 107100, null, null, HEATING)], SEASON)
})

test('Nachprüfung #1315: eine nicht erkannte, als Heizung gebuchte Zeile zieht die übrigen nicht in den Zeitraum der Heizperiode', async () => {
  await gasWorld(async (w, r) => {
    const fields = (await view(w, r)).lines[0]?.suggestion?.fields ?? assert.fail()
    await book(w, r, [{ idx: 0, action: 'create', fields: { ...fields, category: HEATING, key: 'area' } }])
    assert.equal((await view(w, r)).targetPeriod, '2024-01')
  }, [newLine('Gas', 40000, null, null, ''), newLine('Hauswart', 15000)], SEASON)
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
    assert.equal((await book(w, r, [{ idx: 0, action: 'link', costItemId: 'schaetzung', despiteCandidates: true }])).outcome.kind, 'done')
    assert.equal((await view(w, r)).targetPeriod, '2024-01', 'auch verknüpft nicht')
  }, [newLine('Gas', 40000, null, null, ''), newLine('Hauswart', 15000)], SEASON)
})

// Nachprüfung 2 #1315: „Als eine Position anlegen“ bucht alle gewählten Zeilen oder keine. Was das Fenster anbietet und schickt
// (`combinableLines`, `combineDecision` in client/src/assessment.ts; der Client lässt sich hier nicht einbinden), hier nachgebaut.
type Combine = { lines: AssessmentLine[]; skip?: readonly number[] }
function combinableLines(v: Combine): AssessmentLine[] {
  const byPlace = new Map<string | undefined, AssessmentLine[]>()
  for (const l of v.lines) if (l.state === 'open' && (l.amountCents ?? 0) > 0) byPlace.set(l.place, [...(byPlace.get(l.place) ?? []), l])
  return [...byPlace.values()].reduce<AssessmentLine[]>((best, g) => (g.length > best.length ? g : best), []).filter((l) => !(v.skip ?? []).includes(l.idx))
}
function combineDecision(v: Combine, category: string): LineDecision[] {
  const lines = combinableLines(v)
  const [first, ...rest] = lines
  const labor = lines.flatMap((l) => l.labor35aCents ?? [])
  return [{ idx: first?.idx ?? assert.fail(), action: 'create', joined: rest.map((l) => l.idx), fields: fields('Stadtwerke', category, lines.reduce((s, l) => s + (l.amountCents ?? 0), 0), { labor35aCents: labor.length > 0 ? labor.reduce((s, c) => s + c, 0) : null }) }]
}
async function combine(w: World, r: AssessmentRecord, category: string, skip: readonly number[] = []) {
  const v = { ...await view(w, r), skip }
  const decision = combineDecision(v, category)
  const promised = combinableLines(v).reduce((s, l) => s + (l.amountCents ?? 0), 0)
  const first = await w.opened.read((db) => previewBooking(db, r.assessment.id, decision, w.uploadDir))
  const confirmed = first.errors.length === 0 && first.confirm.length > 0 ? decision.map((d) => ({ ...d, despiteCandidates: true })) : decision
  return { promised, asked: first.confirm.map((c) => c.message), ...await book(w, r, confirmed) }
}
const openCount = async (w: World, r: AssessmentRecord) => (await view(w, r)).lines.filter((l) => l.state === 'open').length

for (const order of [[0, 1, 2], [1, 0, 2], [2, 1, 0]]) {
  test(`Nachprüfung 2 #1315: Gas, Allgemeinstrom, Gas als eine Heizposition: nach Rückfrage alle drei, Reihenfolge ${order.join('')}`, async () => {
    const lines = [newLine('Gas Arbeitspreis', 35700, null, null, ''), newLine('Betriebsstrom', 9520, null, null, 'Beleuchtung/Allgemeinstrom'), newLine('Gas Grundpreis', 11900, null, null, '')]
    await gasWorld(async (w, r) => {
      const { promised, asked, outcome } = await combine(w, r, HEATING)
      assert.equal(promised, 57120)
      assert.equal(asked.length, 1)
      assert.match(asked[0] ?? '', /„Betriebsstrom“.*Allgemeinstrom.*wird zu Heizung/)
      assert.equal(outcome.kind, 'done')
      assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.category, c.amountCents]), [['2024-10', HEATING, 57120]])
      assert.equal(await openCount(w, r), 0)
    }, order.map((i) => lines[i] ?? assert.fail()), SEASON)
  })
}

for (const swap of [false, true]) {
  test(`Nachprüfung 2 #1315: Gas Jahr und Gas Dezember gehören in zwei Heizperioden: nichts gebucht, die Meldung nennt Zeile und Ausweg${swap ? ', umgekehrte Reihenfolge' : ''}`, async () => {
    const year = newLine('Gas Jahr', 35700, '2024-10-01', '2025-09-30', HEATING)
    const december = newLine('Gas Dezember', 11900, '2025-12-01', '2025-12-31', '')
    await gasWorld(async (w, r) => {
      const { promised, preview, outcome } = await combine(w, r, HEATING)
      assert.equal(promised, 47600)
      assert.equal(outcome.kind, 'refused')
      assert.equal(preview.errors.length, 1)
      const text = preview.errors[0]?.message ?? ''
      assert.match(text, /„Gas Dezember“ gehört in die Heizperiode 2025\/2026, die andere gewählte Zeile in die Heizperiode 2024\/2025/)
      assert.match(text, /Legen Sie die Zeilen einzeln an/)
      assert.deepEqual([(await fromReceipt(w, 'gas.pdf')).length, await openCount(w, r)], [0, 2])
    }, swap ? [december, year] : [year, december])
  })
}

test('Nachprüfung 2 #1315: passt eine von mehreren Zeilen nicht, geht es ohne sie', async () => {
  await gasWorld(async (w, r) => {
    const all = await combine(w, r, HEATING)
    assert.equal(all.outcome.kind, 'refused')
    assert.match(all.preview.errors[0]?.message ?? '', /„Gas Dezember“.*die übrigen gewählten Zeilen.*Wählen Sie diese Zeile ab und legen Sie sie danach einzeln an/)
    const odd = (await view(w, r)).lines.find((l) => l.description === 'Gas Dezember')?.idx ?? assert.fail()
    const { promised, outcome } = await combine(w, r, HEATING, [odd])
    assert.deepEqual([promised, outcome.kind], [40000, 'done'])
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => c.amountCents), [40000])
    assert.equal(await openCount(w, r), 1)
  }, [newLine('Gas Dezember', 11900, '2025-12-01', '2025-12-31', ''), newLine('Gas Arbeitspreis', 30000, '2024-10-01', '2025-09-30', HEATING), newLine('Gas Grundpreis', 10000, '2024-10-01', '2025-09-30', HEATING)])
})

test('Nachprüfung 2 #1315: dieselbe Buchung noch einmal geschickt ändert nichts', async () => {
  await gasWorld(async (w, r) => {
    const decision = combineDecision(await view(w, r), HEATING)
    assert.equal((await book(w, r, decision)).outcome.kind, 'done')
    const again = (await book(w, r, decision)).outcome
    assert.deepEqual([again.kind, again.kind === 'done' && again.changed], ['done', false])
  }, [newLine('Gas A', 100, null, null, ''), newLine('Gas B', 200, null, null, '')], SEASON)
})

test('Invariante #1315: „Als eine Position anlegen“ bucht zufällige Zeilenmischungen ganz mit der versprochenen Summe oder gar nicht', async () => {
  const rng = rngOf(1315)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)] ?? assert.fail()
  const services: readonly (readonly [string | null, string | null])[] = [[null, null], ['2024-10-01', '2025-09-30'], ['2024-10-01', '2025-09-30'], ['2025-12-01', '2025-12-31'], ['2025-12-01', '2025-12-31'], ['2025-01-01', '2025-12-31'], ['2024-01-01', '2024-06-30']]
  const seen = { done: 0, refused: 0 }
  for (let run = 0; run < 40; run++) {
    const few = [pick(services), pick(services)]
    const lines = Array.from({ length: 2 + Math.floor(rng() * 4) }, (_, i) => {
      const [from, to] = pick(few)
      const labor = [null, null, 0, 500][Math.floor(rng() * 4)] ?? null
      return { ...newLine(`Zeile ${i}`, 1000 + Math.floor(rng() * 50000), from, to, pick(['', '', HEATING, HEATING, 'Beleuchtung/Allgemeinstrom', 'Wasser/Abwasser'])), labor35aCents: labor }
    })
    const category = pick([HEATING, HEATING, HEATING, 'Beleuchtung/Allgemeinstrom', 'Wasser/Abwasser'])
    const label = `Lauf ${run}: ${category} ${JSON.stringify(lines)}`
    await gasWorld(async (w, r) => {
      const v = await view(w, r)
      if (combinableLines(v).length < 2) return
      const before = v.lines.filter((l) => l.state === 'open').length
      const chosen = combinableLines(v)
      const { promised, outcome } = await combine(w, r, category)
      const items = await fromReceipt(w, 'gas.pdf')
      const after = await view(w, r)
      if (outcome.kind === 'done') {
        seen.done++
        assert.equal(items.reduce((s, c) => s + c.amountCents, 0), promised, label)
        assert.equal(items.reduce((s, c) => s + (c.labor35aCents ?? 0), 0), chosen.reduce((s, l) => s + (l.labor35aCents ?? 0), 0), label)
        assert.ok(chosen.every((l) => (after.lines.find((x) => x.idx === l.idx)?.costItemId ?? null) !== null), label)
        assert.ok(items.every((c) => c.category === category) && new Set(items.map((c) => c.sourceId ?? c.id)).size === 1, label)
      } else {
        seen.refused++
        assert.equal(outcome.kind, 'refused', label)
        assert.deepEqual([items.length, after.lines.filter((l) => l.state === 'open').length], [0, before], label)
      }
    }, lines, pick([SEASON, {}]))
  }
  assert.ok(seen.done > 5 && seen.refused > 5, JSON.stringify(seen))
})

test('#1315: die Vorschau nennt bei einer neuen Heizposition ihre Heizperiode und das Jahr, in dem sie abgerechnet wird', async () => {
  await gasWorld(async (w, r) => {
    const { preview } = await book(w, r, createAll(r))
    assert.deepEqual(preview.items.map((i) => [i.description, i.year, i.heatingPeriodLabel]), [['Gas', 2025, '2024/2025'], ['Hauswart', 2025, undefined]])
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => c.period).sort(), ['2024-10', '2025-01'])
  }, [newLine('Gas', 90000, '2024-10-01', '2025-09-30', HEATING), newLine('Hauswart', 6000)])
})

// ---------- Geldprüfung #1033, #1315 ----------

// Kesseltausch im Kalenderobjekt: die alte Anlage läuft bis 30.06.2024 im Rhythmus des Objekts, die neue mit Heizperiode Oktober
// bis September. `own`: Hat auch die alte eine eigene Heizperiode?
async function swapWorld(work: (w: World, r: AssessmentRecord) => Promise<void>, lines: NewAssessment['lines'], extra: Partial<NewAssessment> = {}): Promise<void> {
  await withWorld(async (w) => {
    await w.opened.write((db) => createHeatingPlant(db, 'alt', 'objekt-1', { name: 'Ölkessel', energy: 'oil', method: 'service' }))
    await w.opened.write((db) => replaceHeatingPlant(db, 'alt', 'neu', { date: '2024-07-01', energy: 'gas', name: 'Gastherme' }))
    await w.opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 10 }).where(eq(heatingPlants.id, 'neu')))
    await work(w, await receipt(w, 'gas.pdf', {
      year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), invoiceDate: '2025-10-15', serviceFrom: null, serviceTo: null, lines, ...extra,
    }))
  }, 1)
}
const atPlant = async (w: World) => (await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.heatingPlantId, c.amountCents, c.taxYear])

test('Geldprüfung 1 (#1033): nach einem Kesseltausch gilt die Heizperiode der Anlage, die zur Zeit der Leistung läuft', async () => {
  await swapWorld(async (w, r) => {
    const v = await view(w, r)
    assert.deepEqual([v.lines[0]?.suggestion?.level, v.lines[0]?.suggestion?.preselected, v.targetPeriod], ['gelb', false, '2026-01'], 'sie kommt nicht in das gewählte Jahr')
    const { preview } = await book(w, r, createAll(r))
    // Oktober bis Dezember 2025 liegt in der Heizperiode, die am 30.09.2026 endet
    assert.deepEqual(preview.items.map((i) => [i.year, i.heatingPeriodLabel]), [[2026, '2025/2026']])
    assert.deepEqual(await atPlant(w), [['2025-10', 'neu', 30000, 2025]])
  }, [newLine('Gas Q4', 30000, '2025-10-01', '2025-12-31', HEATING)])
})

test('Geldprüfung 2 (#1315): eine Rechnung nach dem Kesseltausch kommt an die neue Anlage, nie an die stillgelegte', async () => {
  const cases: { service: [string, string]; at: [string, string]; why: string }[] = [
    { service: ['2024-10-01', '2025-09-30'], at: ['2024-10', 'neu'], why: 'ganze Heizperiode der neuen' },
    { service: ['2024-07-01', '2024-09-30'], at: ['2023-10', 'neu'], why: 'die ersten Monate der neuen, abgerechnet im Jahr des Tauschs' },
    { service: ['2024-01-01', '2024-06-30'], at: ['2024-01', 'alt'], why: 'vor dem Tausch die alte' },
  ]
  for (const { service: [serviceFrom, serviceTo], at, why } of cases) {
    await swapWorld(async (w, r) => {
      const { preview, outcome } = await book(w, r, createAll(r))
      assert.deepEqual([preview.errors, outcome.kind], [[], 'done'], why)
      assert.deepEqual((await atPlant(w)).map((x) => x.slice(0, 3)), [[...at, 107100]], why)
      assert.equal(preview.items[0]?.heatingPeriodLabel, at[1] === 'neu' ? (at[0] === '2024-10' ? '2024/2025' : '2023/2024') : undefined, why)
    }, [newLine('Gas', 107100, null, null, HEATING)], { year: 2024, detectedYear: 2024, serviceFrom, serviceTo })
  }
})

test('Geldprüfung 2 (#1315): reicht die Leistung über den Kesseltausch, sagen Karte und Vorschau, an welche Anlage sie ganz kommt', async () => {
  await swapWorld(async (w, r) => {
    // April bis Juni 91 Tage alt, Juli bis September 92 Tage neu
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
    assert.deepEqual([s.level, s.preselected], ['gelb', false])
    assert.match(s.reasons.join(' | '), /Tausch der Heizanlage.*„Gastherme“/)
    const { preview } = await book(w, r, createAll(r))
    assert.match(preview.notices.join(' | '), /Tausch der Heizanlage.*„Gastherme“/)
    assert.deepEqual((await atPlant(w)).map((x) => x.slice(0, 2)), [['2023-10', 'neu']])
  }, [newLine('Energie', 50000, null, null, HEATING)], { year: 2024, detectedYear: 2024, serviceFrom: '2024-04-01', serviceTo: '2024-09-30' })
})

test('Geldprüfung 3 (#1033): eine Zeile für das Vorjahr zählt bei der Abrechnung im Vorjahr, für die Steuer im Jahr der Zahlung', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'wasser.pdf', {
      year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: periodKey('2026-01'), invoiceDate: '2026-02-15', serviceFrom: null, serviceTo: null,
      lines: [newLine('Nachberechnung Wasser 2025', 12000, '2025-01-01', '2025-12-31', 'Wasser/Abwasser'), newLine('Versicherung', 36500, '2025-07-01', '2026-06-30', 'Versicherungen'), newLine('Hauswart', 5000)],
    })
    const { preview } = await book(w, r, createAll(r))
    assert.match(preview.notices.join(' | '), /„Nachberechnung Wasser 2025“, „Versicherung \(anteilig [^“]*“: Jahr der Zahlung 2026/)
    const items = await fromReceipt(w, 'wasser.pdf')
    // Abgeflossen ist alles 2026 (§ 11 Abs. 2 Satz 1 EStG), auch der Teil der Versicherung für 2025
    assert.deepEqual(items.map((c) => [c.period, storedOutflowYear(c)]), items.map((c) => [c.period, 2026]))
    assert.deepEqual(items.filter((c) => c.period === '2025-01').map((c) => c.amountCents).sort(), [12000, 18400])
    // Ein ganzer Beleg für das Vorjahr ebenso (zweite Geldprüfung, docs/entwicklung/steuer.md)
    const whole = await receipt(w, 'ganz.pdf', { year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })
    await book(w, whole, createAll(whole))
    assert.deepEqual((await fromReceipt(w, 'ganz.pdf')).map((c) => [c.period, storedOutflowYear(c)]), [['2025-01', 2026]])
  }, 1)
})

test('Geldprüfung 3 (#1033): auch eine Heizzeile und eine sehr späte Nachberechnung zählen für die Steuer im Jahr der Zahlung', async () => {
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r))
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, storedOutflowYear(c)]), [['2020-01', 2026], ['2021-10', 2026]])
  }, [newLine('Gas', 90000, '2021-10-01', '2022-09-30', HEATING), newLine('Grundsteuer 2020', 5000, '2020-01-01', '2020-12-31', 'Grundsteuer')], { year: 2026, detectedYear: 2026, invoiceDate: '2026-02-15' })
})

test('Geldprüfung 4 (#1315): ein Abschlag nach dem Ende der Heizperiode gehört in die laufende und ersetzt nichts in der alten', async () => {
  const late = { year: 2025, detectedYear: 2025, invoiceDate: '2025-11-15' }
  const estimate = (w: World) => w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
  await gasWorld(async (w, r) => {
    await estimate(w)
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
    assert.deepEqual([s.level, s.preselected, s.candidates.map((c) => c.id)], ['gelb', false, []])
    assert.match(s.reasons.join(' | '), /Abschlag vom 15\.11\.2025.*Heizperiode 2025\/2026/)
    assert.equal((await book(w, r, [{ idx: 0, action: 'link', costItemId: 'schaetzung', despiteCandidates: true }])).outcome.kind, 'refused')
    await book(w, r, createAll(r))
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents, c.taxYear]), [['2025-10', 15000, 2025]])
  }, [newLine('Abschlag November', 15000, null, null, HEATING)], late)
  // Ohne das Wort lässt sich nicht erkennen, ob es die Jahresrechnung ist: gelb und nicht angehakt
  await gasWorld(async (w, r) => {
    await estimate(w)
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
    assert.deepEqual([s.level, s.preselected], ['gelb', false])
    assert.match(s.reasons.join(' | '), /keinen Leistungszeitraum.*15\.11\.2025.*Heizperiode 2024\/2025/)
  }, [newLine('Gas November', 15000, null, null, HEATING)], late)
})

test('Geldprüfung 5 (#1033): beim Anlegen und beim Verknüpfen nennt die Vorschau den Betrag, der über zwei Heizperioden reicht', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
    for (const d of [{ idx: 0, action: 'link', costItemId: 'schaetzung' }, { ...createAll(r)[0] ?? assert.fail(), despiteCandidates: true }] as LineDecision[]) {
      const { notices, errors } = await w.opened.read((db) => previewBooking(db, r.assessment.id, [d], w.uploadDir))
      assert.deepEqual(errors, [])
      // 273 und 92 von 365 Tagen
      assert.match(notices.join(' | '), /reicht über die Heizperioden 2024\/2025 und 2025\/2026.*1\.200,00\s€.*897,53\s€.*302,47\s€/, d.action)
    }
  }, [newLine('Gas', 120000, '2025-01-01', '2025-12-31', HEATING)])
})

test('Geldprüfung 6 (#1315): Allgemeinstrom wird der Gasposition nicht angeboten; verknüpft wird nur nach Rückfrage mit Betrag und Ausweg', async () => {
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r).slice(0, 1))
    const v = await view(w, r)
    const target = v.lines[0]?.costItemId ?? assert.fail('nicht gebucht')
    const offered = v.lines.slice(1).map((l) => [l.description, (l.suggestion?.sameReceipt ?? []).map((c) => c.id).includes(target)])
    assert.deepEqual(offered, [['Allgemeinstrom', false], ['Strom Treppenhaus', false], ['Betriebsstrom Heizung', true], ['Strom Umwälzpumpe', true], ['Heizungsstrom', true], ['Grundpreis', true]])
    const { confirm } = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 1, action: 'link', costItemId: target }], w.uploadDir))
    assert.match(confirm[0]?.message ?? '', /240,00\s€.*nach dem Heizverbrauch.*Flur.*§ 7 Abs\. 2 HeizkostenV.*Karte „Betriebsstrom“/)
  }, [
    newLine('Gas', 107100, null, null, HEATING), newLine('Allgemeinstrom', 24000, null, null, 'Beleuchtung/Allgemeinstrom'), newLine('Strom Treppenhaus', 9000, null, null, ''),
    newLine('Betriebsstrom Heizung', 9000, null, null, 'Beleuchtung/Allgemeinstrom'), newLine('Strom Umwälzpumpe', 9000, null, null, ''), newLine('Heizungsstrom', 9000, null, null, ''), newLine('Grundpreis', 9000, null, null, ''),
  ])
})

test('Geldprüfung 7 (#1315): eine neue Heizposition in einer abgeschlossenen Heizkostenabrechnung wird abgelehnt statt im Objektzeitraum verteilt', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'hs', plantId: 'h1', period: periodKey('2024-10'), closedAt: '2025-11-01T00:00:00Z', settlement: {} }))
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
    assert.deepEqual([s.level, s.preselected], ['rot', false], 'nicht mit „Alle grünen übernehmen“')
    const { preview, outcome } = await book(w, r, createAll(r))
    assert.equal(outcome.kind, 'refused')
    assert.match(preview.errors[0]?.message ?? '', /Heizkostenabrechnung 2024\/2025 ist abgeschlossen.*Öffnen Sie sie/)
    assert.deepEqual(await fromReceipt(w, 'gas.pdf'), [])
  }, [newLine('Gas', 107100, null, null, HEATING)], SEASON)
})

test('Geldprüfung 7 (#1315): ohne Anlage stünde die Position offen im Objektzeitraum; das Speichern lehnt auch ohne den Planer ab', async () => {
  await gasWorld(async (w) => {
    await w.opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'hs', plantId: 'h1', period: periodKey('2024-10'), closedAt: '2025-11-01T00:00:00Z', settlement: {} }))
    const body = { propertyId: 'objekt-1', period: '2025-01', category: HEATING, description: 'Gas', amountCents: 107100, key: 'area' }
    await assert.rejects(w.opened.write((db) => insertCostItemIn(db, 'neu', body, { invoiceDate: '2025-10-15', heating: {} })), /Heizkostenabrechnung 2024\/2025 ist abgeschlossen/)
  }, [newLine('Gas', 107100, null, null, HEATING)], SEASON)
})

test('Geldprüfung 2 (#1315): Zeilen vor und nach dem Kesseltausch werden nicht zu einer Position', async () => {
  await swapWorld(async (w, r) => {
    const v = await view(w, r)
    const f = v.lines[0]?.suggestion?.fields ?? assert.fail()
    const { errors } = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 0, action: 'create', joined: [1], fields: { ...f, amountCents: 30000 } }], w.uploadDir))
    assert.match(errors[0]?.message ?? '', /„Ölkessel“.*„Gastherme“|„Gastherme“.*„Ölkessel“/)
  }, [newLine('Heizöl', 10000, '2024-01-01', '2024-06-30', HEATING), newLine('Gas', 20000, '2024-07-01', '2024-09-30', HEATING)], { year: 2024, detectedYear: 2024 })
})

test('Invariante (Geldprüfung 1 und 2): zufällige Kesseltausche und Heizperioden, jede Heizzeile an der Anlage und in der Heizperiode mit den meisten Tagen', () => {
  const rng = rngOf(1315)
  const int = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1))
  const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10)
  const cut = (p: { from: string; to: string }, from: string, to: string): number => { const a = p.from > from ? p.from : from; const b = p.to < to ? p.to : to; return a <= b ? daysOf(a, b) : 0 }
  let across = 0
  let after = 0
  for (let run = 0; run < 1500; run++) {
    const rules: PeriodRules = { startMonth: int(1, 12), changes: [] }
    const endsOn = plus('2024-01-01', int(0, 700))
    const months: [number | null, number | null] = [rng() < 0.5 ? null : int(1, 12), rng() < 0.3 ? null : int(1, 12)]
    const plants: BookingPlant[] = [
      { id: 'neu', name: 'neu', periodStartMonth: months[1], periodChanges: [], replacesPlantId: 'alt', endsOn: null },
      { id: 'alt', name: 'alt', periodStartMonth: months[0], periodChanges: [], endsOn },
    ]
    const from = plus('2024-01-01', int(-100, 800))
    const to = plus(from, int(0, 400))
    const cents = int(1, 999999)
    const line = { ...lineWith(cents), category: HEATING, serviceFrom: from, serviceTo: to }
    const planned = planAll(assessmentOf({ year: 2025, serviceFrom: null, serviceTo: null, requestedPeriod: null, invoiceDate: '2026-02-15', requestedYear: 2025 }), [line], { rules, plants })
    const where = `Lauf ${run}: ${from} bis ${to}, Tausch ${endsOn}, ${JSON.stringify([rules.startMonth, months])}`
    assert.deepEqual(planned.preview.errors, [], where)
    const items = planned.writes.flatMap((x) => (x.kind === 'createItem' ? [x] : []))
    assert.deepEqual(items.map((x) => x.body.amountCents), [cents], where)
    const [old, fresh] = [cut({ from: '1900-01-01', to: endsOn }, from, to), cut({ from: plus(endsOn, 1), to: '2999-12-31' }, from, to)]
    const plant = fresh >= old ? 'neu' : 'alt'
    if (old > 0 && fresh > 0) across++
    if (old === 0) after++
    assert.equal(items[0]?.heating?.plantId, plant, where)
    assert.equal(planned.preview.notices.some((n) => n.includes('Tausch der Heizanlage')), old > 0 && fresh > 0, where)
    const month = plant === 'neu' ? months[1] : months[0]
    if (month === null) continue
    const alive = plant === 'neu' ? { from: plus(endsOn, 1), to: '2999-12-31' } : { from: '1900-01-01', to: endsOn }
    const seasons = periodsOracle({ startMonth: month, changes: [] }).filter((p) => cut(p, alive.from, alive.to) > 0).map((p) => ({ p, days: cut(p, from, to) }))
    const most = Math.max(...seasons.map((x) => x.days))
    const season = seasons.filter((x) => x.days === most).at(-1)?.p ?? assert.fail(where)
    assert.equal(items[0]?.heating?.period, season.key, where)
    assert.equal(items[0]?.body.period, periodsOracle(rules).find((p) => p.from <= season.to && season.to <= p.to)?.key, where)
    assert.equal(storedOutflowYear({ id: 'x', amountCents: cents, taxYear: items[0]?.heating?.taxYear ?? undefined, period: periodKey(season.key) }), 2026, where)
  }
  assert.ok(across > 100 && after > 100, `${across}/${after}`)
})

// ---------- Zweite Geldprüfung (#1315, #1033) ----------

const wholeYear = (year: number) => ({ requestedYear: year, requestedPeriod: periodKey(`${year}-01`) })
const outflow = async (w: World, file: string) => (await fromReceipt(w, file)).map((c) => [c.period, c.amountCents, storedOutflowYear(c)])

test('Zweite Geldprüfung 1 (#1315): Abzüge einer Schlussrechnung kommen dorthin, wohin die Rechnung gehört', async () => {
  // Verbrauch 1.500 € und Abzug 1.200 € in derselben Heizperiode, 300 € bleiben
  for (const text of ['abzgl. Abschlagszahlungen', 'Abschlag', 'bereits geleistete Abschläge', 'Vorauszahlungen', 'Geleistete Vorauszahlung', 'Gutschrift Teilbetrag']) {
    await gasWorld(async (w, r) => {
      await book(w, r, createAll(r))
      assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]).sort(), [['2024-10', -120000], ['2024-10', 150000]], text)
    }, [newLine('Gasverbrauch', 150000, null, null, HEATING), newLine(text, -120000, null, null, HEATING)], { invoiceDate: '2025-11-15' })
  }
  // Ohne Vorzeichen gelesen: der Wortlaut genügt
  for (const text of ['abzüglich Abschlagszahlung', 'bereits gezahlter Abschlag', 'Vorauszahlungen', 'Abschlagszahlungen']) {
    await gasWorld(async (w, r) => {
      assert.doesNotMatch((await view(w, r)).lines[0]?.suggestion?.reasons.join(' | ') ?? '', /Der Abschlag vom/, text)
      await book(w, r, createAll(r))
      assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => c.period), ['2024-10'], text)
    }, [newLine(text, 120000, null, null, HEATING)], { invoiceDate: '2025-11-15' })
  }
})

test('Zweite Geldprüfung 1 (#1033): steht der Leistungszeitraum nur an der Verbrauchszeile, folgt ihr der Abzug ohne eigene Angabe', async () => {
  const late = { year: 2026, detectedYear: 2026, ...wholeYear(2026), invoiceDate: '2026-01-15' }
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r))
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]).sort(), [
      ['2024-10', -120000], ['2024-10', 100000], ['2024-10', 50000], ['2025-01', -30000], ['2025-01', 40000],
    ])
  }, [
    newLine('Gas Herbst', 50000, '2024-10-01', '2024-12-31', HEATING), newLine('Gas Rest', 100000, '2025-01-01', '2025-09-30', HEATING), newLine('abzgl. Abschläge', -120000, null, null, HEATING),
    newLine('Wasser', 40000, '2025-01-01', '2025-12-31', 'Wasser/Abwasser'), newLine('abzgl. Abschläge Wasser', -30000, null, null, 'Wasser/Abwasser'),
  ], late)
  // Verschiedene Jahre mit Lücke: Wohin der Abzug gehört, sagt die Rechnung nicht, dann bleibt er bei ihr
  await gasWorld(async (w, r) => {
    await book(w, r, createAll(r))
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]).sort(), [['2022-01', 10000], ['2025-01', 40000], ['2026-01', -30000]])
  }, [newLine('Wasser 2022', 10000, '2022-01-01', '2022-12-31', 'Wasser/Abwasser'), newLine('Wasser', 40000, '2025-01-01', '2025-12-31', 'Wasser/Abwasser'), newLine('abzgl. Abschläge', -30000, null, null, 'Wasser/Abwasser')], late)
})

test('Zweite Geldprüfung 2 (#1033): eine Rechnung vom Februar 2026 für 2025 zählt für die Steuer 2026, gleich wo der Zeitraum steht', async () => {
  await withWorld(async (w) => {
    const service = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
    const cases: [string, Partial<NewAssessment>][] = [
      ['zeile.pdf', { year: 2026, detectedYear: 2026, ...wholeYear(2026), serviceFrom: null, serviceTo: null, lines: [newLine('Wasser', 12000, '2025-01-01', '2025-12-31', 'Wasser/Abwasser')] }],
      ['beleg.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, lines: [newLine('Wasser', 12000, null, null, 'Wasser/Abwasser')] }],
    ]
    for (const [file, extra] of cases) {
      const r = await receipt(w, file, extra)
      const { preview } = await book(w, r, createAll(r).map((d) => ({ ...d, despiteCandidates: true }) as LineDecision))
      assert.match(preview.notices.join(' | '), /„Wasser“: Jahr der Zahlung 2026 nach dem Rechnungsdatum 15\.02\.2026/, file)
      assert.doesNotMatch(preview.notices.join(' | '), /Satz 2/, 'Mitte Februar ist kein Jahreswechsel')
      assert.deepEqual(await outflow(w, file), [['2025-01', 12000, 2026]], file)
    }
    // Im Jahr der Rechnung ändert sich nichts, ohne Datum gilt das Abrechnungsjahr
    for (const [file, invoiceDate] of [['jahr.pdf', '2025-11-20'], ['ohne.pdf', null]] as const) {
      const r = await receipt(w, file, { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, invoiceDate, lines: [newLine('Müll', 5000, null, null, 'Müllabfuhr')] })
      await book(w, r, createAll(r).map((d) => ({ ...d, despiteCandidates: true }) as LineDecision))
      assert.deepEqual((await fromReceipt(w, file)).map((c) => [c.taxYear, storedOutflowYear(c)]), [[undefined, 2025]], file)
    }
  }, 1)
})

test('Zweite Geldprüfung 2 (#1033): Rechnung von Anfang Januar oder Ende Dezember, die Vorschau weist auf die Zehn-Tage-Regel hin', () => {
  const noticesFor = (invoiceDate: string, category = 'Versicherungen') => planAll(
    assessmentOf({ year: 2025, serviceFrom: '2025-01-01', serviceTo: '2025-12-31', requestedPeriod: periodKey('2025-01'), invoiceDate, requestedYear: 2025 }), [{ ...lineWith(12000), category }]).preview.notices.join(' | ')
  assert.match(noticesFor('2026-01-05'), /regelmäßig wiederkehrende.*§ 11 Abs\. 2 Satz 2/)
  assert.doesNotMatch(noticesFor('2026-01-11'), /Satz 2/)
  assert.doesNotMatch(noticesFor('2026-01-05', 'Grundsteuer'), /Satz 2/, 'die Grundsteuer ist nie in dieser Zeit fällig')
})

test('Zweite Geldprüfung 2 (#1033): nach Zahlung gilt das angegebene Jahr, bei der Gemeinschaftsabrechnung weiter das Abrechnungsjahr', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'zahlung.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), serviceFrom: '2025-07-01', serviceTo: '2026-06-30', invoiceDate: '2026-01-20', lines: [newLine('Police', 5000, null, null, 'Versicherungen')] })
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { byPayment: true }))
    await w.opened.write((db) => placeAssessment(db, r.assessment.id, { year: 2025 }))
    await book(w, r, createAll(r))
    assert.deepEqual(await outflow(w, 'zahlung.pdf'), [['2025-01', 5000, 2025]], 'von Hand gewählt: 2025 gezahlt')
    // Hausgeld fließt mit den monatlichen Zahlungen ab, nicht mit der Abrechnung (shared/paidOn.ts, `allowsPaidOn`)
    const weg = await receipt(w, 'weg.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), serviceFrom: '2025-01-01', serviceTo: '2025-12-31', invoiceDate: '2026-04-20', lines: [newLine('Verwaltung', 5000)] })
    const { outcome } = await book(w, weg, [{ idx: 0, action: 'create', fields: fields('Hauswart laut Abrechnung', 'Hauswart', 5000, {
      key: 'external', externalTotalCents: 50000, allocation: { key: 'external', meterType: null, directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: { measure: 'mea', total: 1000 } },
    }) }])
    assert.equal(outcome.kind, 'done')
    assert.deepEqual(await outflow(w, 'weg.pdf'), [['2025-01', 5000, 2025]])
  }, 1)
})

test('Zweite Geldprüfung 3 (#1315): Verknüpfen über Jahre fragt nach, mit Betrag, beiden Jahren und dem Rat „Neu anlegen“', async () => {
  await withWorld(async (w) => {
    const service = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
    const first = await receipt(w, 'eins.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, invoiceDate: '2025-12-01', lines: [newLine('Wasser', 60000, null, null, 'Wasser/Abwasser')] })
    await book(w, first, createAll(first))
    const target = (await fromReceipt(w, 'eins.pdf'))[0]?.id ?? assert.fail()
    const second = await receipt(w, 'zwei.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, lines: [newLine('Nachberechnung', 7000, null, null, 'Wasser/Abwasser'), newLine('Zählermiete', 5000, null, null, 'Wasser/Abwasser')] })
    const link: LineDecision[] = [0, 1].map((idx) => ({ idx, action: 'link', costItemId: target }))
    const asked = await book(w, second, link)
    assert.equal(asked.outcome.kind, 'refused')
    assert.equal(asked.preview.confirm.length, 1, 'eine Rückfrage für alle Zeilen an dieser Position')
    assert.match(asked.preview.confirm[0]?.message ?? '', /120,00\s€.*2026.*600,00\s€.*2025.*720,00\s€.*„Neu anlegen“/)
    // Bestätigt wird wie heute an der Zeile, die gefragt hat
    const done = await book(w, second, link.map((d) => (d.idx === asked.preview.confirm[0]?.idx ? { ...d, despiteCandidates: true } as LineDecision : d)))
    assert.equal(done.outcome.kind, 'done')
    const items = (await w.opened.read(readStock)).costItems.filter((c) => c.id === target)
    assert.deepEqual(items.map((c) => [c.amountCents, storedOutflowYear(c)]), [[72000, 2025]])
  }, 1)
})

test('Zweite Geldprüfung 3 (#1315): neu angelegt steht jeder Betrag in seinem Jahr; dasselbe Jahr und derselbe Beleg fragen nicht', async () => {
  await withWorld(async (w) => {
    const service = { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
    const both = [newLine('Wasser', 60000, null, null, 'Wasser/Abwasser'), newLine('Abwasser', 12000, null, null, 'Wasser/Abwasser')]
    const first = await receipt(w, 'eins.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, lines: both })
    await book(w, first, createAll(first).slice(0, 1))
    const target = (await fromReceipt(w, 'eins.pdf'))[0]?.id ?? assert.fail()
    // Das Jahr der Zahlung von Hand geändert: Die zweite Zeile derselben Rechnung ist mit ihr bezahlt
    await w.opened.write((db) => updateEntity(db, 'costItems', target, { taxYear: 2025, confirmTaxYear: true }))
    const own = await book(w, first, [{ idx: 1, action: 'link', costItemId: target }])
    assert.deepEqual([own.preview.confirm, own.outcome.kind], [[], 'done'])
    const second = await receipt(w, 'zwei.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, lines: [newLine('Nachberechnung', 9000, null, null, 'Wasser/Abwasser')] })
    await book(w, second, createAll(second).map((d) => ({ ...d, despiteCandidates: true }) as LineDecision))
    assert.deepEqual([...await outflow(w, 'eins.pdf'), ...await outflow(w, 'zwei.pdf')], [['2025-01', 72000, 2025], ['2025-01', 9000, 2026]])
    const later = (await fromReceipt(w, 'zwei.pdf'))[0]?.id ?? assert.fail()
    const third = await receipt(w, 'drei.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), ...service, invoiceDate: '2026-03-01', lines: [newLine('Rest', 1000, null, null, 'Wasser/Abwasser')] })
    assert.deepEqual((await book(w, third, [{ idx: 0, action: 'link', costItemId: later }])).preview.confirm, [], 'beide 2026')
  }, 1)
})

test('Zweite Geldprüfung 3 (#1315): ersetzt die Schlussrechnung eine Schätzung ganz, gilt ihr Jahr, ohne Rückfrage', async () => {
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: 'Gas geschätzt', amountCents: 100000, key: 'area', heatingPlantId: 'h1', taxYear: 2025 }))
    const { preview, outcome } = await book(w, r, [{ idx: 0, action: 'link', costItemId: 'schaetzung' }])
    assert.deepEqual([preview.confirm, outcome.kind], [[], 'done'])
    assert.match(preview.notices.join(' | '), /„Gas geschätzt“: Jahr der Zahlung 2026.*bisher 2025/)
    assert.deepEqual(await outflow(w, 'gas.pdf'), [['2024-10', 107100, 2026]])
  }, [newLine('Gas', 107100, null, null, HEATING)], { ...SEASON, invoiceDate: '2026-01-15' })
  await withWorld(async (w) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'verteilt', { propertyId: 'objekt-1', period: '2025-01', category: 'Nicht umlagefähig', description: 'Dach geschätzt', amountCents: 300000, key: 'area', spreadYears: 3 }))
    await w.opened.write((db) => createEntity(db, 'costItems', 'bezahlt', { propertyId: 'objekt-1', period: '2025-01', category: 'Hauswart', description: 'Hauswart', amountCents: 30000, key: 'area', paidOn: '2025-12-10', confirmPaidOn: true }))
    const r = await receipt(w, 'x.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), serviceFrom: '2025-01-01', serviceTo: '2025-12-31', lines: [newLine('Dach', 330000, null, null, 'Nicht umlagefähig'), newLine('Hauswart', 31000)] })
    const { preview, outcome } = await book(w, r, [{ idx: 0, action: 'link', costItemId: 'verteilt' }, { idx: 1, action: 'link', costItemId: 'bezahlt' }])
    assert.deepEqual([preview.errors, preview.confirm, outcome.kind], [[], [], 'done'])
    // Ein eingetragenes Zahlungsdatum ist genauer als das Rechnungsdatum und bleibt; die Vorschau sagt es
    assert.deepEqual((await fromReceipt(w, 'x.pdf')).map((c) => [c.id, c.amountCents, storedOutflowYear(c)]).sort(), [['bezahlt', 31000, 2025], ['verteilt', 330000, 2026]])
    assert.match(preview.notices.join(' | '), /„Hauswart“.*Zahlungsdatum 10\.12\.2025 bleibt/)
    assert.match(preview.notices.join(' | '), /„Dach geschätzt“.*Verteilung.*2026/)
  }, 1)
})

const october = (id: string, endsOn: string | null, replaces?: string): BookingPlant => ({ id, name: `Kessel ${id}`, periodStartMonth: 10, periodChanges: [], endsOn, ...(replaces ? { replacesPlantId: replaces } : {}) })

test('Zweite Geldprüfung 4 (#1315): ohne Leistungszeitraum gilt die Anlage, die in der Heizperiode zuletzt lief', () => {
  const planned = (plants: BookingPlant[], year = 2025) => {
    const p = planAll(assessmentOf({ year, serviceFrom: null, serviceTo: null, requestedPeriod: periodKey(`${year}-01`), invoiceDate: `${year}-10-15`, requestedYear: year }), [{ ...lineWith(107100), category: HEATING }], { plants })
    const [item] = p.writes.flatMap((x) => (x.kind === 'createItem' ? [x] : []))
    return { plant: item?.heating?.plantId, season: item?.heating?.period, notices: p.preview.notices.join(' | ') }
  }
  const twice = [october('a', '2025-03-31'), october('b', '2025-07-31', 'a'), october('c', null, 'b')]
  const at = planned(twice)
  assert.deepEqual([at.plant, at.season], ['c', '2024-10'])
  assert.match(at.notices, /„Kessel c“, die in der Heizperiode 2024\/2025 zuletzt lief/)
  // Der letzte Tausch liegt nach dem Ende der Heizperiode: c lief in ihr nie
  assert.deepEqual(planned([october('a', '2025-03-31'), october('b', '2025-10-31', 'a'), october('c', null, 'b')]).plant, 'b')
  // Kein Tausch in der Heizperiode: kein Satz
  const calm = planned(twice, 2026)
  assert.deepEqual([calm.plant, calm.season, /zuletzt lief/.test(calm.notices)], ['c', '2025-10', false])
  // Im Rhythmus des Objekts ist der Abrechnungszeitraum die Heizperiode
  const calendar = twice.map((p) => ({ ...p, periodStartMonth: null }))
  assert.deepEqual([planned(calendar).plant, /„Kessel c“, die in 2025 zuletzt lief/.test(planned(calendar).notices)], ['c', true])
})

test('Zweite Geldprüfung 4 (#1315): die Karte nennt die Anlage und ist gelb, gebucht wird genau dorthin', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createHeatingPlant(db, 'a', 'objekt-1', { name: 'Ölkessel', energy: 'oil', method: 'service' }))
    await w.opened.write((db) => replaceHeatingPlant(db, 'a', 'b', { date: '2025-04-01', energy: 'lpg', name: 'Mietkessel' }))
    await w.opened.write((db) => replaceHeatingPlant(db, 'b', 'c', { date: '2025-08-01', energy: 'gas', name: 'Gastherme' }))
    await w.opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 10 }))
    const r = await receipt(w, 'gas.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), invoiceDate: '2025-09-20', serviceFrom: null, serviceTo: null, lines: [newLine('Gas', 107100, null, null, HEATING)] })
    const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
    assert.deepEqual([s.level, s.preselected], ['gelb', false])
    assert.match(s.reasons.join(' | '), /„Gastherme“, die in der Heizperiode 2024\/2025 zuletzt lief/)
    await book(w, r, createAll(r))
    assert.deepEqual(await atPlant(w), [['2024-10', 'c', 107100, 2025]])
  }, 1)
})

test('Zweite Geldprüfung 5 (#1315): eine Wartung vom Dezember findet über das Jahr der Buchung in die laufende Heizperiode', async () => {
  const december = { invoiceDate: '2025-12-10' }
  for (const closed of [false, true]) {
    await gasWorld(async (w, r) => {
      if (closed) await w.opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'hs', plantId: 'h1', period: periodKey('2024-10'), closedAt: '2025-11-01T00:00:00Z', settlement: {} }))
      const s = (await view(w, r)).lines[0]?.suggestion ?? assert.fail()
      assert.deepEqual([s.level, s.preselected], [closed ? 'rot' : 'gelb', false])
      assert.match(s.reasons.join(' | '), /laufende Heizperiode 2025\/2026.*„Jahr der Buchung“ auf 2026/)
      if (closed) {
        const { preview, outcome } = await book(w, r, createAll(r))
        assert.equal(outcome.kind, 'refused')
        assert.match(preview.errors[0]?.message ?? '', /laufende Heizperiode 2025\/2026.*„Jahr der Buchung“ auf 2026.*sonst öffnen Sie/i)
      }
      // Der genannte Weg führt wirklich dorthin; für die Steuer bleibt das Jahr der Rechnung
      await w.opened.write((db) => placeAssessment(db, r.assessment.id, { year: 2026 }))
      const { outcome } = await book(w, r, createAll(r))
      assert.equal(outcome.kind, 'done')
      assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, storedOutflowYear(c)]), [['2025-10', 2025]])
    }, [newLine('Wartung Heizung', 25000, null, null, HEATING)], december)
  }
  // Ist die Leistung bekannt, gehört die Rechnung in die abgeschlossene: dann nur wieder öffnen
  await gasWorld(async (w, r) => {
    await w.opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'hs', plantId: 'h1', period: periodKey('2024-10'), closedAt: '2025-11-01T00:00:00Z', settlement: {} }))
    const { preview } = await book(w, r, createAll(r))
    assert.match(preview.errors[0]?.message ?? '', /Öffnen Sie sie/)
    assert.doesNotMatch(preview.errors[0]?.message ?? '', /Jahr der Buchung/)
  }, [newLine('Gas', 107100, null, null, HEATING)], { ...SEASON, ...december })
})

test('Zweite Geldprüfung 6 (#1315): ein gemischter Beleg sagt, wohin die Heizkosten kommen', async () => {
  const lines = [newLine('Gas', 107100, null, null, HEATING), newLine('Allgemeinstrom', 24000, '2024-10-01', '2024-12-31', 'Beleuchtung/Allgemeinstrom')]
  await gasWorld(async (w, r) => {
    const v = await view(w, r)
    assert.deepEqual([v.year, v.heatingPeriodLabel, v.heatingElsewhere], [2024, undefined, { heatingPeriodLabel: '2024/2025', targetLabel: '2025' }])
  }, lines, { ...SEASON, ...wholeYear(2024) })
})

test('Zweite Geldprüfung 7 (#1315): zwei Anlagen nebeneinander', async () => {
  await withWorld(async (w) => {
    await w.opened.write(async (db) => {
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'Hinterhaus', areaM2: 60, participates: true })
      await createHeatingPlant(db, 'vorn', 'objekt-1', { name: 'Vorderhaus', energy: 'gas', method: 'service', units: [{ unitId: 'u1', heatedAreaM2: null }] })
      await createHeatingPlant(db, 'hinten', 'objekt-1', { name: 'Hinterhaus', energy: 'gas', method: 'service', buildingWith: 'own', units: [{ unitId: 'u2', heatedAreaM2: null }] })
      await db.update(heatingPlants).set({ periodStartMonth: 10 })
      for (const [id, plant] of [['sv', 'vorn'], ['sh', 'hinten']] as const) {
        await createEntity(db, 'costItems', id, { propertyId: 'objekt-1', period: '2024-10', category: HEATING, description: `Gas geschätzt ${plant}`, amountCents: 50000, key: 'area', heatingPlantId: plant, taxYear: 2025 })
      }
    })
    const r = await receipt(w, 'gas.pdf', { ...SEASON, ...wholeYear(2024), invoiceDate: '2025-10-15', lines: [newLine('Gas', 60000, null, null, HEATING)] })
    const v = await view(w, r)
    const s = v.lines[0]?.suggestion ?? assert.fail()
    // Beide Anlagen haben dieselbe Heizperiode, also steht sie fest; welche Anlage, sagt der Beleg nicht
    assert.deepEqual([v.targetLabel, v.heatingPeriodLabel, s.level, s.preselected], ['2025', '2024/2025', 'gelb', false])
    assert.match(s.reasons.join(' | '), /„Vorderhaus“, „Hinterhaus“|„Hinterhaus“, „Vorderhaus“/)
    assert.deepEqual(s.candidates.map((c) => c.id).sort(), ['sh', 'sv'], 'zur Wahl stehen die Positionen beider Anlagen')
    const p = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 0, action: 'link', costItemId: 'sh' }], w.uploadDir))
    assert.deepEqual([p.errors, p.confirm, p.items.map((i) => [i.costItemId, i.beforeCents, i.afterCents])], [[], [], [['sh', 50000, 60000]]])
    const { preview } = await book(w, r, createAll(r).map((d) => ({ ...d, despiteCandidates: true }) as LineDecision))
    // Neu angelegt im Jahr, in dem die Heizperiode abgerechnet wird, ohne Anlage; vorher stand sie grün in 2024
    assert.match(preview.notices.join(' | '), /„Gas“: An diesem Objekt heizen mehrere Heizanlagen.*wird in 2025 auf alle Mieter verteilt/)
    assert.deepEqual((await atPlant(w)).map((x) => [x[0], x[1] ?? null, x[2]]), [['2025-01', null, 60000]])
  }, 1)
})

test('Zweite Geldprüfung 7 (#1315): zwei Anlagen mit verschiedener Heizperiode und ein Tausch an nur einer von beiden', () => {
  const a = assessmentOf({ year: 2024, serviceFrom: '2024-10-01', serviceTo: '2025-09-30', requestedPeriod: periodKey('2024-01'), invoiceDate: '2025-10-15', requestedYear: 2024 })
  const line = { ...lineWith(60000), category: HEATING }
  const at = (plants: BookingPlant[], closed?: string[]) => {
    const p = planBooking({ assessment: a, lines: [line], items: [], booked: [], units: [], twinFiles: [], fileNames: new Map(), closed: [], rules: CAL, plants,
      ...(closed ? { closedHeating: closed.map((plantId) => ({ plantId, period: periodKey('2024-10') })) } : {}) },
    [{ idx: 0, action: 'create', despiteCandidates: true, fields: fields('Gas', HEATING, 60000) }], () => 'p')
    return { period: p.writes.flatMap((x) => (x.kind === 'createItem' ? [[x.body.period, x.heating?.plantId ?? null]] : [])), notices: p.preview.notices.join(' | '), errors: p.preview.errors.length }
  }
  // Oktober und Mai: Die Heizperiode steht nicht fest, der Beleg bucht wie ohne Heizperiode, die Vorschau nennt beide
  const mixed = at([october('x', null), { ...october('y', null), periodStartMonth: 5 }])
  assert.deepEqual(mixed.period, [['2024-01', null]])
  assert.match(mixed.notices, /„Kessel x“, „Kessel y“/)
  // Vorn getauscht, hinten nicht: weiter zwei Linien, die stillgelegte steht nicht zur Wahl
  const swapped = at([october('x', '2024-12-31'), october('x2', null, 'x'), october('y', null)])
  assert.deepEqual(swapped.period, [['2025-01', null]])
  assert.match(swapped.notices, /„Kessel x2“, „Kessel y“/)
  // An einer abgeschlossen: Die andere kann noch gemeint sein; an beiden: nichts gebucht
  const both = [october('x', null), october('y', null)]
  assert.deepEqual([at(both, ['x']).errors, at(both, ['x', 'y']).errors], [0, 1])
})

test('Letzte Punkte 2 (#1033): Rechnung aus den letzten zwei Wochen des Jahres ohne Zahlungsdatum, die Vorschau sagt, dass die Zahlung entscheidet', () => {
  const noticesFor = (invoiceDate: string, extra: Partial<StoredAssessment> = {}, category = 'Gartenpflege') => planAll(
    assessmentOf({ year: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), serviceFrom: '2025-01-01', serviceTo: '2025-12-31', invoiceDate, ...extra }),
    [{ ...lineWith(70000), category, description: 'Rechnung' }]).preview.notices.filter((n) => /ohne Zahlungsdatum/.test(n))
  const [text, ...more] = noticesFor('2025-12-28')
  assert.equal(more.length, 0)
  assert.match(text ?? '', /„Rechnung“.*28\.12\.2025 ohne Zahlungsdatum.*2025.*Tag der Zahlung.*§ 11 Abs\. 2 Satz 1 EStG.*2026.*„Bezahlt am \(für die Steuer\)“/)
  assert.deepEqual([noticesFor('2025-12-18').length, noticesFor('2025-12-31').length], [1, 1], 'die letzten vierzehn Tage')
  assert.deepEqual([noticesFor('2025-12-17').length, noticesFor('2026-01-02').length], [0, 0])
  // Nach Zahlung gebucht hat der Vermieter das Jahr schon gesagt
  assert.deepEqual(noticesFor('2025-12-28', { byPayment: true }), [])
  // Auch an einem Zeitraum über zwei Jahre, wo das Jahr an der Position steht
  const two = planAll(assessmentOf({ year: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-07'), serviceFrom: '2025-07-01', serviceTo: '2026-06-30', invoiceDate: '2025-12-28' }),
    [{ ...lineWith(70000), category: 'Gartenpflege', description: 'Rechnung' }], { rules: { startMonth: 7, changes: [] } })
  assert.equal(two.preview.notices.filter((n) => /ohne Zahlungsdatum/.test(n)).length, 1)
})

test('Letzte Punkte 2 (#1033): auch wenn eine Rechnung vom 28.12. eine Schätzung ersetzt', async () => {
  await withWorld(async (w) => {
    await w.opened.write((db) => createEntity(db, 'costItems', 'schaetzung', { propertyId: 'objekt-1', period: '2025-01', category: 'Gartenpflege', description: 'Garten geschätzt', amountCents: 50000, key: 'area' }))
    const r = await receipt(w, 'garten.pdf', { year: 2025, detectedYear: 2025, ...wholeYear(2025), serviceFrom: '2025-01-01', serviceTo: '2025-12-31', invoiceDate: '2025-12-28', lines: [newLine('Garten', 60000, null, null, 'Gartenpflege')] })
    const p = await w.opened.read((db) => previewBooking(db, r.assessment.id, [{ idx: 0, action: 'link', costItemId: 'schaetzung' }], w.uploadDir))
    assert.equal(p.notices.filter((n) => /„Garten geschätzt“.*ohne Zahlungsdatum/.test(n)).length, 1, p.notices.join(' | '))
  }, 1)
})

test('Letzte Punkte 3 (#1315): ein Abzug zu Zeilen in zwei Heizperioden sagt, wohin er kommt und wie er geteilt wird', async () => {
  const late = { year: 2026, detectedYear: 2026, ...wholeYear(2026), invoiceDate: '2026-11-15' }
  await gasWorld(async (w, r) => {
    const reasons = (await view(w, r)).lines[2]?.suggestion?.reasons.join(' | ') ?? ''
    const { preview } = await book(w, r, createAll(r))
    for (const text of [reasons, preview.notices.filter((n) => n.startsWith('„abzgl. Abschläge“')).join(' | ')]) {
      assert.doesNotMatch(text, /kommt mit ihnen/)
      assert.match(text, /Der Abzug gehört zu Zeilen in den Heizperioden 2024\/2025 und 2025\/2026.*kommt ganz in die Heizperiode 2025\/2026.*nach 2026.*je Heizperiode/)
    }
    // Der Betrag steht einmal im Text, geteilt nach Tagen nur als Auskunft; gebucht wird er ganz
    assert.deepEqual((await fromReceipt(w, 'gas.pdf')).map((c) => [c.period, c.amountCents]).sort(), [['2024-10', 100000], ['2025-10', -120000], ['2025-10', 110000]])
  }, [newLine('Gas alt', 100000, '2024-10-01', '2025-09-30', HEATING), newLine('Gas neu', 110000, '2025-10-01', '2026-09-30', HEATING), newLine('abzgl. Abschläge', -120000, null, null, HEATING)], late)
})

test('Letzte Punkte 4 (#1033): die Vorschau sagt je Rückfrage, worum es geht', async () => {
  await withWorld(async (w) => {
    const base = { year: 2025, detectedYear: 2025, ...wholeYear(2025), serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
    const a = await receipt(w, 'a.pdf', { ...base, invoiceDate: '2025-06-15', lines: [newLine('Müll', 5000, null, null, 'Müllabfuhr')] })
    await book(w, a, createAll(a))
    const [item] = await fromReceipt(w, 'a.pdf')
    const b = await receipt(w, 'b.pdf', { ...base, invoiceDate: '2026-02-15', lines: [newLine('Müll Rest', 3000, null, null, 'Müllabfuhr')] })
    const plan = (d: LineDecision) => w.opened.read((db) => previewBooking(db, b.assessment.id, [d], w.uploadDir))
    assert.deepEqual((await plan({ idx: 0, action: 'link', costItemId: item?.id ?? assert.fail() })).confirm.map((c) => c.topic), ['taxYear'])
    assert.deepEqual((await plan({ idx: 0, action: 'create', fields: fields('Müll Rest', 'Müllabfuhr', 3000) })).confirm.map((c) => c.topic), ['duplicate'])
  }, 1)
})

test('Letzte Punkte 5 (#1033): der jährliche Versicherungsbeitrag ist als Auslegung von Mietfuchs gekennzeichnet', () => {
  const [text] = planAll(assessmentOf({ year: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), serviceFrom: '2025-01-01', serviceTo: '2025-12-31', invoiceDate: '2026-01-05' }),
    [{ ...lineWith(70000), category: 'Versicherungen', description: 'Police' }]).preview.notices.filter((n) => /Satz 2/.test(n))
  assert.match(text ?? '', /etwa ein Abschlag oder, nach Auslegung von Mietfuchs, auch ein jährlicher Versicherungsbeitrag/)
  assert.doesNotMatch(text ?? '', /herrschend/)
})

// ---------- Verknüpfen ersetzt den Betrag in einer abgeschlossenen Abrechnung (#1360) ----------

const TAX = 'Grundsteuer'
const settledTax = (extra: Partial<CostItem> = {}): CostItem => ({
  id: 'g', propertyId: 'objekt-1', period: periodKey('2025-01'), category: TAX, description: 'Grundsteuer', amountCents: 200000, key: 'area', taxYear: 2025, ...extra,
} as CostItem)
const linkPlan = (lines: Partial<StoredAssessmentLine>[], opts: { item?: Partial<CostItem>; closed?: boolean; closedHeating?: boolean; plants?: BookingPlant[]; booked?: StoredAssessmentLine[]; decisions?: LineDecision[]; invoiceDate?: string } = {}) => {
  const item = settledTax(opts.item)
  const own = lines.map((l, idx) => ({ ...lineWith(30000), idx, category: item.category, description: 'Grundsteuer Nachveranlagung', ...l }))
  return planBooking({
    assessment: assessmentOf({ year: 2025, serviceFrom: null, serviceTo: null, invoiceDate: opts.invoiceDate ?? '2025-11-20', requestedPeriod: periodKey('2025-01'), requestedYear: 2025 }),
    lines: own, items: [item], booked: [...(opts.booked ?? []).map((l) => ({ ...l, assessmentId: 'anders', file: 'anders.pdf' })), ...own.filter((l) => l.costItemId).map((l) => ({ ...l, assessmentId: 'a', file: 'f.pdf' }))], units: [], twinFiles: [], fileNames: new Map(),
    closed: opts.closed === false ? [] : [{ propertyId: 'objekt-1', period: periodKey('2025-01') }],
    ...(opts.closedHeating ? { closedHeating: [{ plantId: 'h1', period: periodKey('2024-10') }] } : {}), ...(opts.plants ? { plants: opts.plants } : {}), rules: CAL,
  }, opts.decisions ?? own.map((l) => ({ idx: l.idx, action: 'link', costItemId: 'g' })), () => 'neu')
}
const asked = (p: ReturnType<typeof linkPlan>) => p.preview.confirm.map((c) => [c.idx, c.topic, c.besides])

test('#1360: Ersetzt eine Zeile den Betrag einer abgerechneten Position, fragt die Vorschau mit altem und neuem Betrag', () => {
  const p = linkPlan([{}])
  assert.deepEqual(p.preview.errors, [])
  assert.deepEqual(asked(p), [[0, 'replace', 'g']])
  const text = p.preview.confirm[0]?.message ?? ''
  for (const part of [/2\.000,00\s€/, /300,00\s€/, /2\.300,00\s€/, /zusätzlich/, /abgeschlossen/]) assert.match(text, part)
  // Bestätigt wird ersetzt
  const yes = linkPlan([{}], { decisions: [{ idx: 0, action: 'link', costItemId: 'g', despiteCandidates: true }] })
  assert.deepEqual([yes.preview.confirm, yes.preview.items.map((i) => [i.beforeCents, i.afterCents])], [[], [[200000, 30000]]])
  // Ohne abgeschlossene Abrechnung keine neue Frage
  assert.deepEqual(asked(linkPlan([{}], { closed: false })), [])
  // Mehrere Zeilen an dieselbe Position: eine Frage mit der Summe
  const two = linkPlan([{ amountCents: 20000 }, { amountCents: 10000 }])
  assert.deepEqual(asked(two), [[0, 'replace', 'g']])
  assert.match(two.preview.confirm[0]?.message ?? '', /2\.300,00\s€/)
})

test('#1360: In einer abgeschlossenen Abrechnung fragt jede Änderung des Betrags, auch eine kleine; ein gleicher Betrag nicht', () => {
  assert.deepEqual(asked(linkPlan([{ description: 'Grundsteuer B 2025', amountCents: 206000 }])), [[0, 'replace', 'g']])
  assert.deepEqual(asked(linkPlan([{ description: 'Grundsteuer 2025', amountCents: 200001 }])), [[0, 'replace', 'g']])
  assert.deepEqual(asked(linkPlan([{ description: 'Grundsteuer A', amountCents: 100000 }, { description: 'Grundsteuer B', amountCents: 99000 }])), [[0, 'replace', 'g']])
  assert.deepEqual(asked(linkPlan([{}], { item: { amountCents: 0 } })), [[0, 'replace', 'g']])
  // Gleicher Betrag, auch aus zwei Zeilen
  assert.deepEqual(asked(linkPlan([{ description: 'Bescheid Nr. 12', amountCents: 200000 }])), [])
  assert.deepEqual(asked(linkPlan([{ amountCents: 120000 }, { amountCents: 80000 }])), [])
})

test('#1360: Kommt die Zeile zu verknüpften Zeilen, sagt die Frage, dass sie hinzukommt; ein von Hand geänderter Betrag wird ersetzt, eine Frage samt Steuerjahr', () => {
  const first = { ...lineWith(200000), idx: 0, category: TAX, description: 'Grundsteuer', booking: 'created' as const, costItemId: 'g' }
  const added = linkPlan([{}], { booked: [first] })
  assert.deepEqual(asked(added), [[0, 'replace', 'g']])
  assert.match(added.preview.confirm[0]?.message ?? '', /2\.000,00\s€.*2\.300,00\s€.*300,00\s€ kommt hinzu/)
  assert.doesNotMatch(added.preview.confirm[0]?.message ?? '', /geschätzt|zusammen/)
  assert.deepEqual(asked(linkPlan([{}], { booked: [first], closed: false })), [])
  // Von Hand auf 2.500 € geändert: Die Buchung setzte ihn auf 2.300 €. Die Zeile zählt für die Steuer 2026
  const p = linkPlan([{}], { booked: [first], item: { amountCents: 250000 }, invoiceDate: '2026-04-20' })
  assert.deepEqual(asked(p), [[0, 'replace', 'g']], 'eine Frage statt zwei')
  const text = p.preview.confirm[0]?.message ?? ''
  for (const part of [/2\.500,00\s€/, /2\.300,00\s€/, /2\.800,00\s€/, /Steuer/, /2026/]) assert.match(text, part)
  // Ersetzt die Zeile alles, wechselt das Steuerjahr der Position mit; auch das steht in der Frage
  assert.match(linkPlan([{}], { invoiceDate: '2026-04-20' }).preview.confirm[0]?.message ?? '', /Für die Steuer.*2026/)
})

test('#1360: „Zusätzlich anlegen“ fragt nicht noch einmal nach derselben Position, nach einer anderen schon', () => {
  const create = (besides?: string): LineDecision => ({ idx: 0, action: 'create', fields: fields('Grundsteuer Nachveranlagung', TAX, 30000), ...(besides ? { besides } : {}) })
  assert.deepEqual(asked(linkPlan([{}], { decisions: [create()] })), [[0, 'duplicate', undefined]])
  const p = linkPlan([{}], { decisions: [create('g')] })
  assert.deepEqual([asked(p), p.preview.errors, p.preview.items.map((i) => [i.costItemId, i.afterCents])], [[], [], [[null, 30000]]])
  assert.deepEqual(asked(linkPlan([{}], { decisions: [create('andere')] })), [[0, 'duplicate', undefined]])
})

test('#1360: In einer abgeschlossenen Heizkostenabrechnung geht nichts zusätzlich; die Frage nennt den Weg über den Betrag', () => {
  const p = linkPlan([{ description: 'Gas Nachberechnung', category: HEATING }], {
    item: { category: HEATING, description: 'Gas', period: periodKey('2025-01'), heatingPlantId: 'h1', heatingPeriod: periodKey('2024-10') } as Partial<CostItem>, closed: false, closedHeating: true, plants: OCTOBER,
  })
  assert.deepEqual([p.preview.errors, asked(p)], [[], [[0, 'replace', undefined]]])
  assert.match(p.preview.confirm[0]?.message ?? '', /Heizkostenabrechnung.*2\.300,00\s€/)
  assert.doesNotMatch(p.preview.confirm[0]?.message ?? '', /zusätzlich an/)
})

test('#1360: Lösen fragt ebenso, wenn es den Betrag einer abgerechneten Position ändert', () => {
  const linked = { booking: 'linked' as const, costItemId: 'g' }
  const first = { ...lineWith(150000), idx: 0, category: TAX, description: 'Grundsteuer', booking: 'created' as const, costItemId: 'g' }
  const release = (amountCents: number, opts: Parameters<typeof linkPlan>[1] = {}, despite = false) => linkPlan([{ amountCents: 20000, ...linked }], {
    booked: [first], item: { amountCents }, decisions: [{ idx: 0, action: 'release', ...(despite ? { despiteCandidates: true } : {}) }], ...opts,
  })
  // 1.500 € + 200 €, von Hand auf 2.000 € gesetzt: Übrig blieben 1.500 €
  const hand = release(200000)
  assert.deepEqual([hand.preview.errors, asked(hand)], [[], [[0, 'replace', undefined]]])
  assert.match(hand.preview.confirm[0]?.message ?? '', /2\.000,00\s€.*abgeschlossen.*1\.500,00\s€.*von Hand/)
  const yes = release(200000, {}, true)
  assert.deepEqual([yes.preview.confirm, yes.preview.items.map((i) => [i.beforeCents, i.afterCents]), yes.preview.notices], [[], [[200000, 150000]], hand.preview.notices])
  // Ohne Handbetrag ändert sich der abgerechnete Betrag ebenso, nur geht nichts Eigenes verloren
  assert.match(release(170000).preview.confirm[0]?.message ?? '', /1\.700,00\s€.*1\.500,00\s€/)
  assert.doesNotMatch(release(170000).preview.confirm[0]?.message ?? '', /von Hand/)
  // Nicht abgeschlossen, gleicher Betrag, letzte Zeile gelöst (der Betrag bleibt): keine Frage
  assert.deepEqual([asked(release(200000, { closed: false })), asked(release(150000)), asked(release(200000, { booked: [] }))], [[], [], []])
})

test('#1360: Teile einer nach Tagen geteilten Rechnung fragen ebenso, wenn sich der Betrag im abgeschlossenen Zeitraum ändert', async () => {
  await withWorld(async (w) => {
    const r = await receipt(w, 'abgaben.pdf', { lines: [newLine('Grundsteuer 2026', 36500, null, null, 'Grundsteuer'), newLine('Grundsteuer Nachtrag', 1001, null, null, 'Grundsteuer'), newLine('Grundsteuer Rest', 3650, null, null, 'Grundsteuer')] })
    await book(w, r, [{ idx: 0, action: 'create', fields: fields('Grundsteuer 2026', 'Grundsteuer', 36500) }])
    const parts = await fromReceipt(w, 'abgaben.pdf')
    const settled = parts.find((c) => c.period === '2025-07') ?? assert.fail('kein Teil 2025/2026')
    const open = parts.find((c) => c.id !== settled.id) ?? assert.fail('kein Teil 2026/2027')
    const plan = (d: LineDecision) => w.opened.read((db) => previewBooking(db, r.assessment.id, [d], w.uploadDir))
    const link = (id: string): LineDecision => ({ idx: 2, action: 'link', costItemId: id })
    assert.deepEqual((await plan(link(open.id))).confirm, [], 'nichts abgeschlossen')
    await w.opened.write((db) => closeSettlement(db, { id: 's', propertyId: 'objekt-1', period: periodKey('2025-07'), closedAt: '2026-08-01T00:00:00.000Z', sentAt: null, settlement: formatZeroStand({}) }))
    // 181 von 365 Tagen: aus 181,00 € werden (365,00 € + 36,50 €) · 181 / 365 = 199,10 €
    const p = await plan(link(open.id))
    assert.deepEqual(p.confirm.map((c) => [c.idx, c.topic, c.besides]), [[2, 'replace', open.id]])
    assert.match(p.confirm[0]?.message ?? '', /2025\/2026: 199,10\s€ statt 181,00\s€/)
    assert.doesNotMatch(p.confirm[0]?.message ?? '', /von Hand|2026\/2027/)
    // Von Hand geändert: Die Frage sagt, dass die Änderung verloren geht. Bestätigt wird neu geteilt
    await w.opened.write((db) => updateEntity(db, 'costItems', settled.id, { amountCents: 25000 }))
    const hand = await plan(link(settled.id))
    assert.match(hand.confirm[0]?.message ?? '', /199,10\s€ statt 250,00\s€.*von Hand/)
    assert.equal(hand.confirm.length, 1)
    const yes = await plan({ idx: 2, action: 'link', costItemId: settled.id, despiteCandidates: true })
    assert.deepEqual([yes.confirm, yes.notices, yes.items.find((i) => i.costItemId === settled.id)?.afterCents], [[], hand.notices, 19910])
    // Von Hand schon auf dem neuen Betrag: Es ändert sich nichts, also keine Frage
    await w.opened.write((db) => updateEntity(db, 'costItems', settled.id, { amountCents: 19910 }))
    assert.deepEqual((await plan(link(settled.id))).confirm, [])
    // „Zusätzlich anlegen“ legt neue Teile an und lässt die vorhandenen stehen
    const extra = await plan({ idx: 2, action: 'create', fields: fields('Grundsteuer Rest', 'Grundsteuer', 3650), besides: settled.id })
    assert.deepEqual([extra.confirm, extra.errors, extra.items.map((i) => [i.costItemId, i.afterCents])], [[], [], [[null, 1810], [null, 1840]]])
    // Verknüpft und wieder gelöst: Auch das teilt neu, 181,00 € statt des Handbetrags
    await book(w, r, [{ idx: 2, action: 'link', costItemId: settled.id, despiteCandidates: true }])
    await w.opened.write((db) => updateEntity(db, 'costItems', settled.id, { amountCents: 25000 }))
    const back = await plan({ idx: 2, action: 'release' })
    assert.deepEqual(back.confirm.map((c) => [c.idx, c.topic, c.besides]), [[2, 'replace', undefined]])
    assert.match(back.confirm[0]?.message ?? '', /181,00\s€ statt 250,00\s€.*von Hand/)
    // Den Beleg zu löschen lässt die Beträge stehen
    await w.opened.write((db) => removeMissing(db, 'uploads', 'abgaben.pdf', '2026-12-18', true))
    const kept = (await w.opened.read(readStock)).costItems.filter((c) => c.id === settled.id || c.id === open.id)
    assert.deepEqual(kept.map((c) => [c.id === settled.id, c.amountCents]).sort(), [[false, 20240], [true, 25000]].sort())
  })
})
