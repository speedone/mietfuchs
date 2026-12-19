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
import type { CostItem, LineDecision, LineFields, PeriodRules, StoredAssessment, StoredAssessmentLine } from '../../shared/types.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import { commercialDeductionCents } from '../../shared/commercialShare.ts'
import { rngOf } from '../testing/revertFlows.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, previewCostItemSplit, removeEntity, updateEntity } from '../src/db/repository.ts'
import { costSources, periodChanges as periodChangesTable, properties } from '../src/db/schema.ts'
import { readStock } from '../src/db/read.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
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
    // Jahr der Zahlung je Teil: nur bei einem Zeitraum über zwei Kalenderjahre, das Jahr des Rechnungsdatums, geklemmt auf
    // Beginn bis ein Jahr nach dem Ende des Zeitraums.
    const span = new Map(all.map((p) => [p.key, p]))
    assert.deepEqual(creates.map((c) => c.taxYear ?? null), overlapping.map((o) => {
      const p = span.get(o.key) ?? assert.fail(o.key)
      const first = Number(p.from.slice(0, 4))
      const last = Number(p.to.slice(0, 4))
      return first === last ? null : Math.min(last + 1, Math.max(first, Number(invoiceDate.slice(0, 4))))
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
const SWITCH_TO_HEATING = 'Die Kostenart der Zeile (Wasser/Abwasser) wird zu Heizung und Warmwasser; sie wird dann mit den Heizkosten nach der Heizkostenverordnung verteilt.'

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
    assert.ok(asked.confirm.some((c) => c.message.includes(SWITCH_TO_HEATING)), JSON.stringify(asked))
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
    assert.ok(s.reasons.some((x) => x.includes('Wer nach Zahlung abrechnet, ändert das Jahr der Buchung; dann wird nicht geteilt')), s.reasons.join(' | '))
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

test('Durchsicht S6 (#1027): drei Zeiträume, Jahr der Zahlung geklemmt und genannt', () => {
  const a = assessmentOf({ year: 2026, serviceFrom: '2026-01-01', serviceTo: '2027-12-31', invoiceDate: '2029-03-01', requestedPeriod: periodKey('2026-07'), requestedYear: 2026 })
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
