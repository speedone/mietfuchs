// Der Wechsel des Rhythmus nach Quelle (#455, Entwurf „Wechsel des Rhythmus“, Invarianten 2 bis 4): Die Familie sagt
// `sourceId`, stehende Teile bleiben, die bewegten werden als eine Rechnung neu geteilt, und ein Ergebnis kommt zum
// stehenden Teil seines Zeitraums, statt eine zweite Zeile anzulegen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
import { createEntity, listCollection, removeEntity, saveCostItemSplit, TaxYearQuestion, updateEntity } from '../src/db/repository.ts'
import { costItems, costSources } from '../src/db/schema.ts'
import { storedOutflowYear } from '../src/outflow.ts'
import { baseDescription } from '../src/serviceSplit.ts'
import { periodKey, periodOfKey } from '../../shared/period.ts'
import { taxReportFor } from '../src/calc.ts'
import { readStock } from '../src/db/read.ts'
import { FLOW_COUNT, runFlows, type Flow, type FlowStep } from '../testing/periodChangeFlows.ts'
import type { CostItem, PeriodChangePreview, PeriodKey, PeriodRules } from '../../shared/types.ts'

const GOLDEN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'period', 'quellrechnung-vorher.json')
const TODAY = '2026-10-05'
const P = 'objekt-1'
const MAI_AB_2025: PeriodRules = { startMonth: 1, changes: ['2025-05'] }
const KALENDER: PeriodRules = { startMonth: 1, changes: [] }
let n = 0
const ids = () => `neu-${String(++n).padStart(4, '0')}`

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-wechsel-quelle-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => createEntity(db, 'units', 'u1', { propertyId: P, name: 'EG', areaM2: 60, participates: true }))
    await opened.write(async (db) => createEntity(db, 'units', 'u2', { propertyId: P, name: 'OG', areaM2: 40, participates: true }))
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const items = async (opened: OpenedDatabase): Promise<CostItem[]> =>
  (await opened.read((db) => listCollection(db, 'costItems'))).filter((e): e is CostItem => 'amountCents' in e && 'category' in e)
const rows = async (opened: OpenedDatabase) => (await items(opened)).map((c) => [c.period, c.amountCents]).sort()
const sourceCount = async (opened: OpenedDatabase): Promise<number> => (await opened.read((db) => db.select().from(costSources))).length
const preview = async (opened: OpenedDatabase, rules: PeriodRules): Promise<PeriodChangePreview> =>
  (await opened.read((db) => previewPeriodChange(db, P, rules, TODAY))) ?? assert.fail('kein Objekt')

// Wechselt mit den Vorschlägen der Vorschau; `taxYears` und `groups` ergänzen oder ersetzen sie.
async function change(opened: OpenedDatabase, rules: PeriodRules, given: { groups?: Record<string, string>; taxYears?: Record<string, number> } = {}): Promise<PeriodChangePreview> {
  const v = await preview(opened, rules)
  const groups = { ...Object.fromEntries(v.groups.map((g) => [g.id, g.suggested || g.options[0]?.key || ''])), ...given.groups }
  const r = await opened.write((db) => applyPeriodChange(db, P, rules, { understood: true, groups, overrides: {}, taxYears: given.taxYears ?? {}, token: v.token }, ids, TODAY))
  if (r === null || 'error' in r) return assert.fail(r === null ? 'kein Objekt' : r.error)
  return v
}

const grundsteuer = { propertyId: P, period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 36500, key: 'area', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }

// Die einzigen Abweichungen vom Golden-Stand, je Ablauf, Wechsel, Rechnung und Zeitraum in Cent (Befund 4 zu #455): Kommt
// ein Anteil zu einem stehenden Teil eines wachsenden Zeitraums, teilt der Wechsel eine unveränderte Teilung nach Tagen aus
// ihrer Summe neu (`withStandingShare`). Der Code von vorher ließ den stehenden Teil mit seiner Rundung stehen und rundete
// den Anteil ein zweites Mal; hin und zurück wanderte so ein Cent. Hier sind die neuen Zahlen die Teilung der ganzen
// Rechnung nach Tagen (46.442 und 113.766 statt 46.441 und 113.767); Lohnanteil, Summe über die Zeiträume und je Jahr der
// Zahlung bleiben gleich. Eine hier genannte Abweichung muss genau so und überhaupt eintreten. Exakt verglichen werden nur
// Abläufe, die durchgehend als Ganzes geteilt wurden (`wholeThroughout`, wie Ablauf 87): Dort lässt jede andere Abweichung
// den Test scheitern. Die übrigen Abläufe behalten ihre Toleranz (unten), eine Abweichung darin fiele nur über sie auf.
//
// Seit #478 steht hier nichts mehr: Ablauf 87 hält ab Wechsel 1 die Jahre 2024 und 2027 getrennt (der stehende Teil wird
// nicht mehr mit einem bewegten anderen Jahres als eine Rechnung neu geteilt) und fällt unter die Regel für gehaltene
// Jahre (unten). Befund 4 prüft weiter sein eigener Test („Befund 3 und 4 zu #455“).
const GOLDEN_DEVIATIONS: Readonly<Record<string, number>> = {}

// Die Datei entstand mit dem Code vor dem Umbau (8ac85ec0, NKA_WRITE_GOLDEN=1) und wird nie neu geschrieben, um grün
// zu werden. Behandelte der Code von früher in jedem Schritt jede Rechnung als Ganzes (`wholeThroughout`), ist je
// Zeitraum centgenau dasselbe zu erwarten, auch je Jahr der Zahlung; nur die Zahl der Zeilen sinkt, wo zusammengefasst
// wird. Sonst teilte er Teile einzeln oder hielt zwei Rechnungen für eine: Dann ergibt jede Rechnung über alle
// Zeiträume dieselbe Summe, und je Zeitraum weicht sie höchstens um so viele Cent ab, wie er dort Zeilen hatte (je
// Zeile eine eigene Rundung).
//
// #478: Die Datei hält auch den Fehler aus #478 fest. Ein Teil mit angegebenem Jahr der Zahlung, der in einen Zeitraum
// innerhalb eines Kalenderjahres kam, bekam dort still dessen Jahr; seither behält er sein Jahr (§ 11 Abs. 2 Satz 1 EStG),
// und Teile verschiedener Jahre werden nicht mehr zu einer Zeile zusammengefasst. In einen Zeitraum über zwei Jahre
// fragte die Vorschau das Jahr neu (der Ablauf antwortet nach einem Hash, oft anders); seither fragt sie nicht. Wo das
// geschieht, ist ablesbar: Der Wechsel bewegt einen Teil ohne Datum, der ein Jahr trägt (sein Zeitraum ändert sich).
// Von diesem Wechsel an (danach laufen die Bestände auseinander) gilt für diese Rechnung:
// Die Summe über alle Zeiträume und über alle Jahre bleibt exakt; je Zeitraum darf es mehr Zeilen geben, und eine
// Berichtigung trifft dann einen anderen Teil (gewählt wird die erste Zeile des Zeitraums), also weicht der Betrag je
// Zeitraum höchstens um die Berichtigungen dieser Rechnung bis hierher und je Zeile einen Cent Rundung ab; je Jahr darf sich die Summe
// verteilen, wie die gehaltenen Jahre es verlangen. Jede andere Rechnung bleibt so streng wie vorher.
test('Golden: je Zeitraum dieselben Summen wie vor dem Umbau', { timeout: 600000 }, async () => {
  const checks: string[] = []
  // `${Ablauf}|${Basisbeschreibung}` → erster Wechsel, der einen Teil mit angegebenem Jahr bewegt. Vor dem ersten Wechsel
  // trägt kein Teil ein Jahr (alle stehen im Kalenderjahr und werden ohne Jahr angelegt).
  const keptSince = new Map<string, number>()
  let previous: { index: number; rules: PeriodRules; items: readonly CostItem[] } = { index: -1, rules: KALENDER, items: [] }
  const flows = await runFlows(FLOW_COUNT, (all, at) => {
    const before = previous.index === at.index ? previous : { index: at.index, rules: KALENDER, items: [] }
    const bounds = (rules: PeriodRules, key: PeriodKey): string => {
      const p = periodOfKey(rules, key)
      return p === null ? '' : `${p.from}|${p.to}`
    }
    for (const c of before.items) {
      if (c.taxYear === undefined || c.paidOn !== undefined || bounds(before.rules, c.period) === bounds(at.rules, c.period)) continue
      const key = `${at.index}|${baseDescription(c.description)}`
      if (!keptSince.has(key)) keptSince.set(key, at.step)
    }
    previous = { index: at.index, rules: at.rules, items: all }
    const bySource = new Map<string, CostItem[]>()
    for (const c of all) if (c.sourceId !== undefined) bySource.set(c.sourceId, [...(bySource.get(c.sourceId) ?? []), c])
    for (const [sourceId, parts] of bySource) {
      const where = `Ablauf ${at.index}, Wechsel ${at.step}, Quelle ${sourceId}`
      // Invariante 3: Eine Quelle mit einem einzigen Teil gibt es nach einem Wechsel nicht.
      if (parts.length < 2) checks.push(`${where}: nur ein Teil`)
      // Invariante 1: dasselbe Objekt, dieselbe Kostenart, derselbe Leistungszeitraum.
      if (new Set(parts.map((c) => [c.propertyId, c.category, c.serviceFrom, c.serviceTo].join('|'))).size > 1) checks.push(`${where}: Teile verschieden`)
      // Invariante 1: dasselbe Zahlungsdatum (oder keines) in jedem Teil.
      if (new Set(parts.map((c) => c.paidOn ?? '')).size > 1) checks.push(`${where}: verschiedene Zahlungsdaten`)
      // Invariante 2: kein zweiter Teil im selben Zeitraum mit demselben Jahr der Zahlung und Zahlungsdatum.
      const keys = parts.map((c) => `${c.period}|${c.paidOn ?? ''}|${storedOutflowYear(c)}`)
      if (new Set(keys).size < keys.length) checks.push(`${where}: zwei Teile im selben Zeitraum und Jahr`)
    }
  })
  if (process.env.NKA_WRITE_GOLDEN === '1') {
    fs.writeFileSync(GOLDEN, `${JSON.stringify(flows)}\n`)
    return
  }
  assert.deepEqual(checks, [])
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Flow[]
  assert.equal(flows.length, golden.length)
  const totals = (step: FlowStep) => {
    const t: Record<string, { amountCents: number; labor35aCents: number }> = {}
    for (const byBase of Object.values(step.periods)) {
      for (const [base, s] of Object.entries(byBase)) {
        const x = (t[base] ??= { amountCents: 0, labor35aCents: 0 })
        x.amountCents += s.amountCents
        x.labor35aCents += s.labor35aCents
      }
    }
    return t
  }
  let whole = 0
  const seen = new Set<string>()
  const keptChecked = new Set<string>()
  for (const [i, flow] of flows.entries()) {
    const was = golden[i] ?? assert.fail(`Ablauf ${i} fehlt in der Datei`)
    // `wholeThroughout` gilt aus der Datei: Der Generator fragt es am Bestand, und der hat nach dem Umbau weniger Zeilen.
    assert.equal(flow.steps.length, was.steps.length, `Ablauf ${i}`)
    if (was.wholeThroughout) whole++
    for (const [k, step] of flow.steps.entries()) {
      const before = was.steps[k] ?? assert.fail(`Ablauf ${i}, Wechsel ${k} fehlt`)
      const where = `Ablauf ${i}, Wechsel ${k}`
      assert.deepEqual([step.rules, step.error], [before.rules, before.error], where)
      assert.equal(before.correctedCents, undefined, 'die Datei von vor dem Umbau kennt keine Berichtigung')
      assert.deepEqual(Object.keys(step.periods).sort(), Object.keys(before.periods).sort(), `${where}: dieselben Zeiträume`)
      assert.deepEqual(totals(step), totals(before), `${where}: je Rechnung über alle Zeiträume dieselbe Summe`)
      const kept = (base: string): boolean => (keptSince.get(`${i}|${base}`) ?? Infinity) <= k
      for (const [period, byBase] of Object.entries(before.periods)) {
        for (const [base, s] of Object.entries(byBase)) {
          const now = step.periods[period]?.[base] ?? assert.fail(`${where}: ${base} fehlt in ${period}`)
          const key = `${i}|${k}|${base}|${period}`
          const expected = s.amountCents + (GOLDEN_DEVIATIONS[key] ?? 0)
          if (key in GOLDEN_DEVIATIONS) {
            seen.add(key)
            assert.equal(now.amountCents, expected, `${where}: ${base} in ${period}, erwartete Abweichung`)
          }
          if (kept(base)) {
            keptChecked.add(`${i}|${base}`)
            const tolerance = Math.max(now.rows, s.rows) + (step.correctedByBase?.[base] ?? 0)
            assert.ok(Math.abs(now.amountCents - expected) <= tolerance, `${where}: ${base} in ${period} (Jahr gehalten): ${now.amountCents} statt ${expected}`)
            assert.ok(Math.abs(now.labor35aCents - s.labor35aCents) <= tolerance, `${where}: Lohnanteil ${base} in ${period} (Jahr gehalten): ${now.labor35aCents} statt ${s.labor35aCents}`)
            continue
          }
          assert.ok(now.rows <= s.rows, `${where}: ${base} in ${period} hat mehr Zeilen als vorher (${now.rows} statt ${s.rows})`)
          // Nach einer Berichtigung legte der Weg je Teil sie in dessen Spanne, das Teilen als Ganzes verteilt sie über
          // alle bewegten Tage (wie `wholeInvoice` vorher bei einer erkannten Familie); je Zeitraum wandert dann
          // höchstens, was bis hierher berichtigt wurde, dazu je Zeile ein Cent Rundung.
          const tolerance = was.wholeThroughout ? 0 : s.rows + (step.correctedCents ?? 0)
          assert.ok(Math.abs(now.amountCents - expected) <= tolerance, `${where}: ${base} in ${period}: ${now.amountCents} statt ${expected}`)
          assert.ok(Math.abs(now.labor35aCents - s.labor35aCents) <= tolerance, `${where}: Lohnanteil ${base} in ${period}: ${now.labor35aCents} statt ${s.labor35aCents}`)
        }
      }
      // Sonst kann eine Rechnung das Jahr anders auf ihre Teile legen, über alle Jahre bleibt ihre Summe.
      const overYears = (t: FlowStep['taxYears']) => Object.fromEntries(Object.entries(t).map(([base, y]) => [base, Object.values(y).reduce((a, b) => a + b, 0)]))
      assert.deepEqual(overYears(step.taxYears), overYears(before.taxYears), `${where}: je Rechnung über alle Jahre der Zahlung dieselbe Summe`)
      if (was.wholeThroughout) {
        const strict = (t: FlowStep['taxYears']) => Object.fromEntries(Object.entries(t).filter(([base]) => !kept(base)))
        assert.deepEqual(strict(step.taxYears), strict(before.taxYears), `${where}: je Jahr der Zahlung`)
      }
    }
  }
  // Jede erwartete Abweichung muss auch eintreten; sonst veraltet die Liste unbemerkt.
  assert.deepEqual([...seen].sort(), Object.keys(GOLDEN_DEVIATIONS).sort(), 'erwartete Abweichungen, die nicht eingetreten sind')
  assert.ok(whole >= 80, `genug Abläufe, die vorher als Ganzes geteilt wurden (${whole})`)
  // Die Lockerung gilt nur, wo #478 greift; so viele Rechnungen sind es mit diesem Startwert.
  assert.ok(keptChecked.size >= 20 && keptChecked.size <= keptSince.size, `Rechnungen mit gehaltenem Jahr (${keptChecked.size})`)
})

test('Fall aus #455: hin, zurück, wieder hin und zwei Wechsel ergeben je Zeitraum eine Zeile derselben Quelle', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, MAI_AB_2025)
    assert.deepEqual(await rows(opened), [['2025-01', 12000], ['2025-05', 24500]])
    const erste = new Set((await items(opened)).map((c) => c.sourceId))
    assert.equal(erste.size, 1)
    assert.ok(![...erste].includes(undefined), 'beide Teile tragen eine Quelle')

    // Wechsel entfernt: Der Teil aus 2025/2026 kommt zum stehenden Teil, eine Zeile, und die Quelle entfällt.
    const zurueck = await change(opened, KALENDER)
    assert.deepEqual(zurueck.moves.map((m) => m.parts.map((p) => [p.period, p.amountCents, p.mergedInto])), [[['2025-01', 24500, 'Grundsteuer 2025 (anteilig 01.01.–30.04.2025)']]])
    assert.deepEqual(await rows(opened), [['2025-01', 36500]])
    const [ganz] = await items(opened)
    assert.equal(ganz?.sourceId, undefined)
    assert.equal(await sourceCount(opened), 0)
    // #471: Die Zeile trägt die ganze Rechnung; der Zusatz „(anteilig …)“ entfällt, und die Vorschau nennt es.
    assert.equal(ganz?.description, 'Grundsteuer 2025')
    assert.deepEqual(zurueck.moves.map((m) => m.renamedTo), ['Grundsteuer 2025'])

    await change(opened, MAI_AB_2025)
    assert.deepEqual(await rows(opened), [['2025-01', 12000], ['2025-05', 24500]])

    await change(opened, { startMonth: 1, changes: ['2025-03', '2025-05'] })
    assert.deepEqual(await rows(opened), [['2025-01', 5900], ['2025-03', 6100], ['2025-05', 24500]])
    const quellen = new Set((await items(opened)).map((c) => c.sourceId))
    assert.equal(quellen.size, 1, 'jede Zeile trägt dieselbe Quelle')
    assert.ok(![...quellen].includes(undefined))
    assert.equal(await sourceCount(opened), 1)
  })
})

test('Bestand mit zwei Teilen im selben Zeitraum (nach dem Datenschritt): Der nächste Wechsel fasst sie zusammen', async () => {
  await withDatabase(async (opened) => {
    // Der Stand nach Schritt 2 des Issues: zwei Zeilen derselben Rechnung im Kalenderjahr, mit Quelle aus Schritt 0077.
    await opened.write(async (db) => {
      await createEntity(db, 'costItems', 'a', { ...grundsteuer, description: 'Grundsteuer 2025 (anteilig 01.01.–30.04.2025)', amountCents: 12000 })
      await createEntity(db, 'costItems', 'b', { ...grundsteuer, description: 'Grundsteuer 2025 (anteilig 01.05.–31.12.2025)', amountCents: 24500 })
      await db.insert(costSources).values({ id: 'a', propertyId: P, rule: 'days' })
      await db.update(costItems).set({ sourceId: 'a' })
    })
    await change(opened, MAI_AB_2025)
    // Vorher teilte jeder Teil sich einzeln: vier Zeilen, je zwei im Zeitraum.
    assert.deepEqual(await rows(opened), [['2025-01', 12000], ['2025-05', 24500]])
    assert.deepEqual((await items(opened)).map((c) => c.sourceId), ['a', 'a'])
  })
})

// Erst „Mai ab 2025, Januar ab 2026“: 2025-05 ist Mai bis Dezember 2025, 2026-01 das Jahr 2026. Die Rechnung über
// 05/2025–04/2026 steht mit 24.500 (245 Tage) und 12.000 (120 Tage) darin. Dann nur noch „Mai ab 2025“: 2025-05 wächst
// auf 05/2025–04/2026 und bleibt stehen, der Teil aus 2026-01 kommt hinein. Vorbelegt sind die bisherigen Jahre, 2025
// und 2026; verschieden, also zwei Zeilen. Mit 2025 für beide eine.
async function zweiJahre(opened: OpenedDatabase): Promise<{ stehend: CostItem; bewegt: CostItem }> {
  await change(opened, { startMonth: 1, changes: ['2025-05', '2026-01'] })
  const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, period: '2025-05', serviceFrom: '2025-05-01', serviceTo: '2026-04-30' }, null, ids))
  const stehend = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
  const bewegt = teile.find((c) => c.period === '2026-01') ?? assert.fail('kein Teil 2026-01')
  assert.deepEqual([stehend.amountCents, bewegt.amountCents], [24500, 12000])
  return { stehend, bewegt }
}

test('Zusammenfassen nur bei gleichem Jahr der Zahlung', async () => {
  await withDatabase(async (opened) => {
    const { stehend, bewegt } = await zweiJahre(opened)
    const v = await change(opened, MAI_AB_2025, { taxYears: { [`${stehend.id}|2025-05`]: 2025, [`${bewegt.id}|2025-05`]: 2026 } })
    assert.deepEqual(v.taxYears.map((t) => [t.costItemId, t.suggested]).sort(), [[bewegt.id, 2026], [stehend.id, 2025]].sort())
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedInto)), [undefined], 'die Vorschau kündigt kein Zusammenfassen an')
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, storedOutflowYear(c)]).sort(), [['2025-05', 12000, 2026], ['2025-05', 24500, 2025]])
    assert.equal(new Set(nachher.map((c) => c.sourceId)).size, 1, 'beide bleiben Teile derselben Quelle')
  })
  await withDatabase(async (opened) => {
    const { stehend, bewegt } = await zweiJahre(opened)
    await change(opened, MAI_AB_2025, { taxYears: { [`${stehend.id}|2025-05`]: 2025, [`${bewegt.id}|2025-05`]: 2025 } })
    const nachher = await items(opened)
    // #471: Die Zeile trägt die ganze Rechnung, ohne den Zusatz „(anteilig …)“.
    assert.notEqual(stehend.description, 'Grundsteuer 2025', 'Vorbedingung: der stehende Teil trägt den Zusatz')
    assert.deepEqual(nachher.map((c) => [c.id, c.period, c.amountCents, c.taxYear, c.description]), [[stehend.id, '2025-05', 36500, 2025, 'Grundsteuer 2025']])
    assert.equal(nachher[0]?.sourceId, undefined)
    assert.equal(await sourceCount(opened), 0)
  })
})

test('Verschiedene Teilnehmer im selben Zeitraum werden nie zusammengefasst (zwei Quellen)', async () => {
  await withDatabase(async (opened) => {
    // Gleicher `splitFamilyKey`, aber zwei Rechnungen: eine für alle, eine nur für das OG.
    await opened.write(async (db) => {
      await createEntity(db, 'costItems', 'alle', grundsteuer)
      await createEntity(db, 'costItems', 'og', { ...grundsteuer, amountCents: 7300, participantUnitIds: ['u2'] })
    })
    await change(opened, MAI_AB_2025)
    const geteilt = await items(opened)
    assert.deepEqual(geteilt.map((c) => [c.period, c.amountCents]).sort(), [['2025-01', 12000], ['2025-01', 2400], ['2025-05', 24500], ['2025-05', 4900]])
    const quelleVon = (c: CostItem) => `${(c.participantUnitIds ?? []).join()}→${c.sourceId}`
    assert.equal(new Set(geteilt.map((c) => c.sourceId)).size, 2)
    assert.equal(new Set(geteilt.map(quelleVon)).size, 2, 'je Rechnung eine Quelle')
    await change(opened, KALENDER)
    const zurueck = await items(opened)
    assert.deepEqual(zurueck.map((c) => [c.period, c.amountCents, (c.participantUnitIds ?? []).join()]).sort(), [['2025-01', 36500, ''], ['2025-01', 7300, 'u2']])
    assert.equal(await sourceCount(opened), 0)
  })
})

test('Liegt der Leistungszeitraum nach dem Wechsel in einem Zeitraum, entfällt die Quelle', async () => {
  await withDatabase(async (opened) => {
    await change(opened, MAI_AB_2025)
    // Februar bis Juni 2025, 150 Tage: 89 im Rumpf, 61 danach.
    await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, description: 'Wasser', category: 'Wasser/Abwasser', amountCents: 15000, serviceFrom: '2025-02-01', serviceTo: '2025-06-30', taxYear: 2025 }, null, ids))
    assert.equal((await items(opened)).length, 2)
    // Beginn im Februar: beide bisherigen Zeiträume fallen weg, die Rechnung liegt ganz in 02/2025–01/2026.
    await change(opened, { startMonth: 2, changes: [] })
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, c.description, c.sourceId]), [['2025-02', 15000, 'Wasser', undefined]])
    assert.equal(await sourceCount(opened), 0)
  })
})

test('Laienprobe B2: eine Jahresrechnung ohne Leistungszeitraum, beim Wechsel nach Tagen geteilt, bekommt eine Quelle', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'mu', { propertyId: P, period: '2025-01', category: 'Müllabfuhr', description: 'Müll 2025', amountCents: 36500, key: 'area' }))
    await change(opened, MAI_AB_2025, { groups: { '2025-01': 'split' } })
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, c.serviceFrom, c.serviceTo]).sort(), [['2025-01', 12000, '2025-01-01', '2025-12-31'], ['2025-05', 24500, '2025-01-01', '2025-12-31']])
    assert.equal(new Set(nachher.map((c) => c.sourceId)).size, 1)
    assert.notEqual(nachher[0]?.sourceId, undefined)
    assert.equal(await sourceCount(opened), 1)
  })
})

test('Teil ohne Quelle: der bisherige Weg, danach eine Quelle', async () => {
  await withDatabase(async (opened) => {
    await change(opened, MAI_AB_2025)
    await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
    // Ein alter Bestand, dessen Teile der Datenschritt keiner Quelle zuordnen konnte.
    await opened.write(async (db) => {
      await db.update(costItems).set({ sourceId: null })
      await db.delete(costSources)
    })
    await change(opened, { startMonth: 1, changes: ['2025-03', '2025-05'] })
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents]).sort(), [['2025-01', 5900], ['2025-03', 6100], ['2025-05', 24500]])
    const neu = nachher.filter((c) => c.period !== '2025-05')
    assert.equal(new Set(neu.map((c) => c.sourceId)).size, 1)
    assert.notEqual(neu[0]?.sourceId, undefined, 'die beiden neuen Teile sind eine Rechnung mit Quelle')
    assert.equal(nachher.find((c) => c.period === '2025-05')?.sourceId, undefined, 'der stehende Teil bleibt ohne')
    assert.equal(await sourceCount(opened), 1)
  })
})

test('Ein Teil mit Beleg, der ganz zum stehenden Teil kommt, gibt den Beleg an ihn weiter', async () => {
  await withDatabase(async (opened) => {
    await change(opened, MAI_AB_2025)
    const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
    const zweiter = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
    const erster = teile.find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025-01')
    await opened.write(async (db) => {
      await db.update(costItems).set({ invoiceFile: 'gs.pdf' }).where(eq(costItems.id, zweiter.id))
    })
    await change(opened, KALENDER)
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.id, c.amountCents, c.invoiceFile]), [[erster.id, 36500, 'gs.pdf']])
  })
})

// Notiz an der Kostenposition (#703): Sie verteilt nichts und verhindert das Zusammenfassen nicht. Kommt ein Teil ganz
// zum stehenden, geht seine Notiz nicht verloren: Hat der stehende keine, bekommt er sie; haben beide verschiedene, stehen
// beide da, die des stehenden zuerst.
for (const [was, stehendeNotiz, bewegteNotiz, erwartet] of [
  ['nur am bewegten Teil', undefined, 'Bescheid Haus B', 'Bescheid Haus B'],
  ['nur am stehenden Teil', 'Bescheid Haus A', undefined, 'Bescheid Haus A'],
  ['an beiden gleich', 'Bescheid', 'Bescheid', 'Bescheid'],
  ['an beiden verschieden', 'Bescheid Haus A', 'Bescheid Haus B', 'Bescheid Haus A\n\nBescheid Haus B'],
] as const) {
  test(`#703: Notiz ${was}: zusammengefasst, keine geht verloren`, async () => {
    await withDatabase(async (opened) => {
      await change(opened, MAI_AB_2025)
      const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
      const stehend = teile.find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025-01')
      const bewegt = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
      await opened.write(async (db) => {
        await db.update(costItems).set({ note: stehendeNotiz ?? null }).where(eq(costItems.id, stehend.id))
        await db.update(costItems).set({ note: bewegteNotiz ?? null }).where(eq(costItems.id, bewegt.id))
      })
      await change(opened, KALENDER)
      assert.deepEqual((await items(opened)).map((c) => [c.id, c.amountCents, c.note]), [[stehend.id, 36500, erwartet]])
    })
  })
}

// Art der Arbeitskosten (#698): Sie verteilt nichts und verhindert das Zusammenfassen nicht. Fehlt sie am stehenden Teil,
// kommt die des bewegten; widersprechen sie sich, gilt sie als nicht angegeben.
for (const [was, stehende, bewegte, erwartet] of [
  ['nur am bewegten Teil', null, 'handwerk', 'handwerk'],
  ['nur am stehenden Teil', 'handwerk', null, 'handwerk'],
  ['an beiden verschieden', 'handwerk', 'dienstleistung', undefined],
] as const) {
  test(`#698: Art der Arbeitskosten ${was}`, async () => {
    await withDatabase(async (opened) => {
      await change(opened, MAI_AB_2025)
      const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
      const stehend = teile.find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025-01')
      const bewegt = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
      await opened.write(async (db) => {
        await db.update(costItems).set({ labor35aKind: stehende }).where(eq(costItems.id, stehend.id))
        await db.update(costItems).set({ labor35aKind: bewegte }).where(eq(costItems.id, bewegt.id))
      })
      await change(opened, KALENDER)
      assert.deepEqual((await items(opened)).map((c) => [c.id, c.amountCents, c.labor35aKind]), [[stehend.id, 36500, erwartet]])
    })
  })
}

// Durchsicht #703, H3: Schon angehängt ist eine Notiz, die genau so schon dasteht, nicht ein Absatz einer anderen. Drei
// Teile kommen zum stehenden; eine Notiz, die zufällig einem Absatz der stehenden gleicht, ist eine eigene und bleibt.
const ZWEI_WECHSEL_2025: PeriodRules = { startMonth: 1, changes: ['2025-05', '2025-09'] }
for (const [was, notizen, erwartet] of [
  ['A, B, A', ['A', 'B', 'A'], 'A\n\nB'],
  ['Absatz gleicht einer anderen Notiz', ['Bescheid Haus A\n\nZahlung per Lastschrift', 'Zahlung per Lastschrift', 'Bescheid Haus A\n\nZahlung per Lastschrift'],
    'Bescheid Haus A\n\nZahlung per Lastschrift\n\nZahlung per Lastschrift'],
] as const) {
  test(`Durchsicht #703, H3: drei Teile mit Notizen (${was}), jede verschiedene genau einmal`, async () => {
    await withDatabase(async (opened) => {
      await change(opened, ZWEI_WECHSEL_2025)
      const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
      const reihe = ['2025-01', '2025-05', '2025-09'].map((k) => teile.find((c) => c.period === k) ?? assert.fail(`kein Teil ${k}`))
      await opened.write(async (db) => {
        for (const [i, teil] of reihe.entries()) await db.update(costItems).set({ note: notizen[i] ?? null }).where(eq(costItems.id, teil.id))
      })
      await change(opened, KALENDER)
      assert.deepEqual((await items(opened)).map((c) => [c.id, c.amountCents, c.note]), [[reihe[0]?.id, 36500, erwartet]])
    })
  })
}

// Durchsicht #703, S1: Zusammengefasst darf die Notiz über der Grenze liegen (gekürzt wird nie). Ein Speichern, das sie
// unverändert mitschickt, etwa nur mit neuem Betrag, gelingt; erst eine geänderte Notiz wird gegen die Grenze geprüft.
test('Durchsicht #703, S1: zusammengefasste Notiz über der Grenze sperrt das Speichern nicht, solange sie unverändert bleibt', async () => {
  await withDatabase(async (opened) => {
    await change(opened, MAI_AB_2025)
    const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear: 2025 }, null, ids))
    const stehend = teile.find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025-01')
    const bewegt = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
    await opened.write(async (db) => {
      await db.update(costItems).set({ note: 'a'.repeat(1500) }).where(eq(costItems.id, stehend.id))
      await db.update(costItems).set({ note: 'b'.repeat(1500) }).where(eq(costItems.id, bewegt.id))
    })
    await change(opened, KALENDER)
    const [zusammen] = await items(opened)
    const notiz = zusammen?.note ?? assert.fail('keine Notiz')
    assert.equal(notiz.length, 3002)
    await opened.write((db) => updateEntity(db, 'costItems', stehend.id, { amountCents: 40000, note: notiz }))
    const [danach] = await items(opened)
    assert.deepEqual([danach?.amountCents, danach?.note], [40000, notiz])
    await assert.rejects(opened.write((db) => updateEntity(db, 'costItems', stehend.id, { note: `${notiz}!` })), /zu lang/)
  })
})

// Durchsicht von PR 2 zu #455, M1: Zusammengefasst wird nur, was danach gleich verteilt würde. Ist der stehende Teil
// einzeln berichtigt (anderer Schlüssel, andere Teilnehmer), verteilte er den hinzukommenden Anteil anders als die
// Rechnung, aus der er stammt; das verschöbe Geld zwischen Mietern, ohne dass jemand es gewählt hat (§ 556a BGB: die
// Verteilung folgt dem vereinbarten Schlüssel). Dann bleibt der Anteil eine eigene Zeile im selben Zeitraum.
for (const [was, korrektur] of [
  ['Schlüssel nach Personen', { key: 'persons' }],
  ['nur das EG beteiligt', { participantUnitIds: ['u1'] }],
] as const) {
  test(`M1: Stehender Teil einzeln berichtigt (${was}): kein Zusammenfassen, der Anteil bleibt nach Fläche`, async () => {
    await withDatabase(async (opened) => {
      await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
      await change(opened, MAI_AB_2025)
      const rumpf = (await items(opened)).find((c) => c.period === '2025-01') ?? assert.fail('kein Teil im Rumpf')
      await opened.write((db) => updateEntity(db, 'costItems', rumpf.id, korrektur))
      const v = await change(opened, KALENDER)
      assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedInto)), [undefined], 'die Vorschau kündigt kein Zusammenfassen an')
      const nachher = await items(opened)
      const stehend = nachher.find((c) => c.id === rumpf.id) ?? assert.fail('stehender Teil fehlt')
      assert.equal(stehend.amountCents, 12000)
      const bewegt = nachher.filter((c) => c.id !== rumpf.id)
      assert.deepEqual(bewegt.map((c) => [c.period, c.amountCents, c.key, c.participantUnitIds ?? null]), [['2025-01', 24500, 'area', null]])
      assert.equal(nachher.reduce((a, c) => a + c.amountCents, 0), 36500)
      assert.equal(new Set(nachher.map((c) => c.sourceId)).size, 1, 'beide Zeilen bleiben Teile derselben Quelle')
      assert.notEqual(stehend.sourceId, undefined)
    })
  })
}

test('M1: Ein berichtigter Rechnungssteller verhindert das Zusammenfassen nicht (verteilt wird gleich)', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, MAI_AB_2025)
    const rumpf = (await items(opened)).find((c) => c.period === '2025-01') ?? assert.fail('kein Teil im Rumpf')
    await opened.write((db) => updateEntity(db, 'costItems', rumpf.id, { vendor: 'Stadtkasse' }))
    await change(opened, KALENDER)
    assert.deepEqual(await rows(opened), [['2025-01', 36500]])
  })
})

// Integrationsdurchsicht zu #455, I1: Zwei Teile einer Quelle im selben Zeitraum mit verschiedenem Jahr der Zahlung (so
// lässt das Zusammenfassen sie stehen, und so kommen sie aus dem Datenschritt, der das Jahr nicht vergleicht). Zählten
// sie beim nächsten Wechsel zusammen, fragte die Vorschau nur das Jahr des ersten, und 120 € Werbungskosten wechselten
// von 2026 nach 2025, obwohl sich an der Zahlung nichts ändert. Je Jahr eine Rechnung mit eigener Frage.
const MAI: PeriodRules = { startMonth: 5, changes: [] }
const NOVEMBER_AB_2025: PeriodRules = { startMonth: 5, changes: ['2025-11'] }
const anteilig = { ...grundsteuer, period: '2025-05', description: 'Grundsteuer 2025/26 (anteilig 01.05.2025–30.04.2026)', serviceFrom: '2025-05-01', serviceTo: '2026-04-30' }
async function zweiJahreImZeitraum(opened: OpenedDatabase, jahrB = 2026): Promise<void> {
  await change(opened, MAI)
  await opened.write(async (db) => {
    await createEntity(db, 'costItems', 'gA', { ...anteilig, amountCents: 24500, taxYear: 2025 })
    await createEntity(db, 'costItems', 'gB', { ...anteilig, amountCents: 12000, taxYear: jahrB })
    await db.insert(costSources).values({ id: 'gA', propertyId: P, rule: 'days' })
    await db.update(costItems).set({ sourceId: 'gA' })
  })
}
const steuer = async (opened: OpenedDatabase): Promise<number[]> => {
  const stock = await opened.read((db) => readStock(db))
  return [2025, 2026].map((year) => taxReportFor(stock, P, year).expenses.items.filter((i) => i.category === 'Grundsteuer').reduce((a, i) => a + i.amountCents, 0))
}

// Seit #478 behalten beide ihr angegebenes Jahr: keine Frage mehr (vorher je Jahr eine, vorbelegt 2025 und 2026), je Jahr
// eine Rechnung in jedem Zeitraum, und die Werbungskosten bleiben je Jahr centgenau (vorher wanderten 6049 € nach 2025).
test('I1/#478: Teile eines Zeitraums mit verschiedenem Jahr der Zahlung werden je Jahr geteilt und behalten ihr Jahr', async () => {
  await withDatabase(async (opened) => {
    await zweiJahreImZeitraum(opened)
    assert.deepEqual(await steuer(opened), [24500, 12000])
    const v = await change(opened, NOVEMBER_AB_2025)
    assert.deepEqual(v.taxYears, [])
    assert.deepEqual(v.keptTaxYears.map((k) => [k.costItemId, k.period, k.taxYear]).sort(byText), [['gB', '2025-05', 2026]])
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, storedOutflowYear(c)]).sort(byText), [['2025-05', 12351, 2025], ['2025-05', 6049, 2026], ['2025-11', 12149, 2025], ['2025-11', 5951, 2026]])
    assert.deepEqual(await steuer(opened), [24500, 12000])
    assert.equal(new Set(nachher.map((c) => c.sourceId)).size, 1, 'alle bleiben Teile derselben Quelle')
    assert.notEqual(nachher[0]?.sourceId, undefined)
  })
})

// Vorher: mit der Antwort 2025 für gB. Seit #478 fragt der Wechsel nicht mehr; dasselbe Jahr steht hier schon vorher an
// beiden Teilen.
test('I1: Mit demselben Jahr für beide kommen die Anteile in eine Zeile', async () => {
  await withDatabase(async (opened) => {
    await zweiJahreImZeitraum(opened, 2025)
    await change(opened, NOVEMBER_AB_2025)
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, storedOutflowYear(c)]).sort(), [['2025-05', 18400, 2025], ['2025-11', 18100, 2025]])
    assert.deepEqual(await steuer(opened), [36500, 0])
  })
})

test('M1: Hängt das Zusammenfassen an einer Frage nach dem Jahr der Zahlung, sagt die Vorschau es', async () => {
  await withDatabase(async (opened) => {
    const { stehend, bewegt } = await zweiJahre(opened)
    // Der bewegte Teil mit 2025 (von Hand, wie aus einem früheren Stand): vorbelegt sind dann beide mit 2025.
    await opened.write(async (db) => {
      await db.update(costItems).set({ taxYear: 2025 }).where(eq(costItems.id, bewegt.id))
    })
    const v = await preview(opened, MAI_AB_2025)
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => [p.mergedInto, p.mergeDependsOnYear])), [[stehend.description, true]])
  })
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, MAI_AB_2025)
    const v = await preview(opened, KALENDER)
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => [p.mergedInto !== undefined, p.mergeDependsOnYear])), [[true, undefined]], 'ohne Frage gilt die Ankündigung ohne Bedingung')
  })
})

// #471: Bleibt einer Quelle ein Teil, der nicht die ganze Rechnung trägt (ein Teil wurde früher gelöscht), behält er den
// Zusatz „(anteilig …)“; sein Betrag ist weiter nur der Anteil.
test('#471: Der Zusatz „(anteilig …)“ entfällt nur, wenn die verbleibende Zeile die ganze Rechnung trägt', async () => {
  await withDatabase(async (opened) => {
    const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, period: '2024-01', serviceFrom: '2024-07-01', serviceTo: '2025-06-30' }, null, ids))
    const frueh = teile.find((c) => c.period === '2024-01') ?? assert.fail('kein Teil 2024')
    const spaet = teile.find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025')
    await opened.write((db) => removeEntity(db, 'costItems', frueh.id))
    const v = await change(opened, { startMonth: 1, changes: ['2025-07'] })
    assert.deepEqual(v.moves.map((m) => m.renamedTo), [undefined])
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => [c.period, c.amountCents, c.description]), [['2025-01', spaet.amountCents, spaet.description]])
  })
})

// #471: Die Vorschau rechnet mit den vorbelegten Jahren. Entsteht ein Zusammenfassen erst mit einem anderen Jahr, sagt
// sie auch das; vorher kündigte sie zwei Zeilen an, und geschrieben wurde eine.
test('#471: Entsteht das Zusammenfassen erst mit einem anderen als dem vorbelegten Jahr, sagt die Vorschau es', async () => {
  await withDatabase(async (opened) => {
    const { stehend } = await zweiJahre(opened)
    const v = await preview(opened, MAI_AB_2025)
    // Durchsicht, M2: Mit dem Jahr trüge die Zeile danach die ganze Rechnung; die Vorschau nennt auch den neuen Namen.
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => [p.mergedInto, p.mergeWithYear])), [[undefined, { into: stehend.description, year: 2025, renamedTo: 'Grundsteuer 2025' }]])
  })
  await withDatabase(async (opened) => {
    // Ohne Frage nach dem Jahr gibt es keinen solchen Satz.
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, MAI_AB_2025)
    const v = await preview(opened, KALENDER)
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergeWithYear)), [undefined])
  })
})

// Durchsicht zu #471, I1: Ob die verbleibende Zeile die ganze Rechnung trägt, entscheidet die ganze Familie (stehende und
// bewegte Teile), nicht nur ihr Leistungszeitraum. Fehlt ein Teil, bleibt der Zusatz, und die Vorschau kündigt nichts an.
test('I1 zu #471: Fehlt ein Teil, behält die verbleibende Zeile den Zusatz, auch wenn sie danach allein steht', async () => {
  // A: Mai ab 2025, der Teil 2025-01 gelöscht, dann zurück zum Kalenderjahr.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, MAI_AB_2025)
    const frueh = (await items(opened)).find((c) => c.period === '2025-01') ?? assert.fail('kein Teil 2025-01')
    await opened.write((db) => removeEntity(db, 'costItems', frueh.id))
    const v = await change(opened, KALENDER)
    assert.deepEqual(v.moves.map((m) => m.renamedTo), [undefined])
    const nachher = await items(opened)
    assert.deepEqual(nachher.map((c) => c.amountCents), [24500])
    assert.match(nachher[0]?.description ?? '', /\(anteilig /)
  })
  // B: Mai und September ab 2025, der Teil 2025-09 gelöscht, dann zurück zum Kalenderjahr.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, { startMonth: 1, changes: ['2025-05', '2025-09'] })
    const spaet = (await items(opened)).find((c) => c.period === '2025-09') ?? assert.fail('kein Teil 2025-09')
    await opened.write((db) => removeEntity(db, 'costItems', spaet.id))
    const v = await change(opened, KALENDER)
    assert.deepEqual(v.moves.map((m) => m.renamedTo), [undefined])
    const nachher = await items(opened)
    assert.equal(nachher.length, 1)
    // Die Zeile trägt danach 01.01.–31.08.2025, den gelöschten Teil nicht (Befund 3 unten).
    assert.equal(nachher[0]?.description, 'Grundsteuer 2025 (anteilig 01.01.–31.08.2025)')
  })
})

// Befunde 3 und 4 aus dem Upgrade-Szenario zu #455: hin und zurück. Erst „Juli ab 2025“ (2025-07 ist 07/2025–06/2026), die
// Rechnungen über 10/2025–09/2026 stehen mit 273 und 92 Tagen darin. Dann zusätzlich „Januar ab 2026“: 2025-07 schrumpft
// auf 07–12/2025, 2026-07 entfällt. Dann wieder nur „Juli ab 2025“: 2025-07 wächst und bleibt stehen, der Teil aus 2026-01
// kommt dazu. Vorher hieß die zusammengefasste Zeile weiter „(anteilig 01.10.–31.12.2025)“, obwohl sie 10/2025–06/2026
// trägt (die Vorschau versprach denselben Namen), und die Gutschrift stand mit −92,34/−31,11 statt −92,33/−31,12 da: Der
// stehende Teil behielt seine Rundung, der bewegte rundete ein zweites Mal. Beide mit Zahlungsdatum, damit das Jahr der
// Zahlung in jedem Zeitraum gleich bleibt und zusammengefasst wird (ohne bekäme der Teil 10–12/2025 im Kalenderjahr 2025
// das Jahr 2025 und bliebe danach eine eigene Zeile, Entwurf 3.10).
const JULI_AB_2025: PeriodRules = { startMonth: 1, changes: ['2025-07'] }
const JULI_UND_JANUAR: PeriodRules = { startMonth: 1, changes: ['2025-07', '2026-01'] }
const versicherung = { propertyId: P, period: '2025-07', category: 'Sach- und Haftpflichtversicherung', key: 'area', serviceFrom: '2025-10-01', serviceTo: '2026-09-30', taxYear: 2026 }
const byText = (a: unknown, b: unknown): number => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)
const teile = async (opened: OpenedDatabase) => (await items(opened)).map((c) => [c.period, c.amountCents, c.description]).sort(byText)

async function hinUndZurueck(opened: OpenedDatabase): Promise<(string | number)[][]> {
  await change(opened, JULI_AB_2025)
  await opened.write((db) => saveCostItemSplit(db, P, { ...versicherung, description: 'Gebäudeversicherung', amountCents: 145531, paidOn: '2025-10-02', confirmPaidOn: true }, null, ids))
  await opened.write((db) => saveCostItemSplit(db, P, { ...versicherung, description: 'Beitragsrückerstattung', amountCents: -12345, paidOn: '2025-11-14', confirmPaidOn: true }, null, ids))
  return teile(opened)
}

test('Befund 3 und 4 zu #455: Hin und zurück ergibt dieselben Zeilen, Beträge und Beschreibungen', async () => {
  await withDatabase(async (opened) => {
    const vorher = await hinUndZurueck(opened)
    assert.deepEqual(vorher, [
      ['2025-07', -9233, 'Beitragsrückerstattung (anteilig 01.10.2025–30.06.2026)'],
      ['2025-07', 108849, 'Gebäudeversicherung (anteilig 01.10.2025–30.06.2026)'],
      ['2026-07', -3112, 'Beitragsrückerstattung (anteilig 01.07.–30.09.2026)'],
      ['2026-07', 36682, 'Gebäudeversicherung (anteilig 01.07.–30.09.2026)'],
    ])
    for (let runde = 1; runde <= 2; runde++) {
      await change(opened, JULI_UND_JANUAR)
      const v = await preview(opened, JULI_AB_2025)
      // Die Vorschau nennt den Namen, den die zusammengefasste Zeile danach trägt.
      const gv = v.moves.find((m) => m.description === 'Gebäudeversicherung') ?? assert.fail('keine Gebäudeversicherung in der Vorschau')
      const zu = gv.parts.find((p) => p.period === '2025-07') ?? assert.fail('kein Anteil für 2025-07')
      assert.equal(zu.mergedInto, 'Gebäudeversicherung (anteilig 01.10.–31.12.2025)')
      assert.equal(zu.mergedAs, 'Gebäudeversicherung (anteilig 01.10.2025–30.06.2026)')
      await change(opened, JULI_AB_2025)
      assert.deepEqual(await teile(opened), vorher, `Runde ${runde}`)
    }
  })
})

// Ein einzeln berichtigter Betrag bleibt an seinem Teil (server/src/CLAUDE.md, Abrechnungszeitraum): Nur eine unveränderte
// Teilung nach Tagen wird aus der Summe neu geteilt; sonst kommt wie bisher der Anteil der bewegten Teile dazu.
test('Befund 4 zu #455: Ein berichtigter stehender Teil behält seine Berichtigung', async () => {
  await withDatabase(async (opened) => {
    await hinUndZurueck(opened)
    await change(opened, JULI_UND_JANUAR)
    const rumpf = (await items(opened)).find((c) => c.period === '2025-07' && c.description.startsWith('Gebäudeversicherung')) ?? assert.fail('kein Teil 2025-07')
    const bewegt = (await items(opened)).find((c) => c.period === '2026-01' && c.description.startsWith('Gebäudeversicherung')) ?? assert.fail('kein Teil 2026-01')
    await opened.write((db) => updateEntity(db, 'costItems', rumpf.id, { amountCents: rumpf.amountCents + 1000 }))
    const v = await change(opened, JULI_AB_2025)
    const gv = v.moves.find((m) => m.description === 'Gebäudeversicherung') ?? assert.fail('keine Gebäudeversicherung in der Vorschau')
    const anteil = gv.parts.find((p) => p.period === '2025-07')?.amountCents ?? assert.fail('kein Anteil für 2025-07')
    const nachher = (await items(opened)).filter((c) => c.description.startsWith('Gebäudeversicherung'))
    assert.equal(nachher.find((c) => c.id === rumpf.id)?.amountCents, rumpf.amountCents + 1000 + anteil)
    assert.equal(nachher.reduce((a, c) => a + c.amountCents, 0), rumpf.amountCents + 1000 + bewegt.amountCents)
  })
})

// Befund 3 zu #455, auch für `mergeWithYear`: Entsteht das Zusammenfassen erst mit einem anderen Jahr der Zahlung und trägt
// die Zeile danach nicht die ganze Rechnung, nennt die Vorschau den neuen Zusatz, und genau so heißt die Zeile mit diesem
// Jahr. Die Rechnung über 05/2025–08/2026 steht in „Mai ab 2025, Januar ab 2026“ mit 05–12/2025 (Jahr 2025) und 01–08/2026
// (Jahr 2026); zurück bei „Mai ab 2025“ kommt 01–04/2026 nach 2025-05, 05–08/2026 bleibt eine eigene Zeile in 2026-05.
test('Befund 3 zu #455: Zusammenfassen erst mit anderem Jahr nennt den neuen Zusatz', async () => {
  await withDatabase(async (opened) => {
    await change(opened, { startMonth: 1, changes: ['2025-05', '2026-01'] })
    const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, period: '2025-05', serviceFrom: '2025-05-01', serviceTo: '2026-08-31' }, null, ids))
    const stehend = teile.find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
    const bewegt = teile.find((c) => c.period === '2026-01') ?? assert.fail('kein Teil 2026-01')
    const v = await preview(opened, MAI_AB_2025)
    const zu = v.moves.flatMap((m) => m.parts).find((p) => p.period === '2025-05') ?? assert.fail('kein Anteil für 2025-05')
    assert.deepEqual(zu.mergeWithYear, { into: stehend.description, year: 2025, mergedAs: 'Grundsteuer 2025 (anteilig 01.05.2025–30.04.2026)' })
    await change(opened, MAI_AB_2025, { taxYears: { [`${stehend.id}|2025-05`]: 2025, [`${bewegt.id}|2025-05`]: 2025 } })
    const nachher = (await items(opened)).find((c) => c.id === stehend.id) ?? assert.fail('stehender Teil fehlt')
    assert.equal(nachher.description, zu.mergeWithYear?.mergedAs)
  })
})

// Durchsicht, M1: Fehlt zwischen dem stehenden Teil und dem Anteil ein gelöschter Teil, nennt der Zusatz beide Spannen und
// nicht die Lücke dazwischen. Grundsteuer 2025 in „Mai und September ab 2025“: 120/123/122 Tage, der Teil 05–08/2025
// gelöscht, dann zurück zum Kalenderjahr.
test('M1 zu Befund 3: Mit Lücke nennt der Zusatz beide Spannen', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'costItems', 'gs', grundsteuer))
    await change(opened, { startMonth: 1, changes: ['2025-05', '2025-09'] })
    const mitte = (await items(opened)).find((c) => c.period === '2025-05') ?? assert.fail('kein Teil 2025-05')
    await opened.write((db) => removeEntity(db, 'costItems', mitte.id))
    const v = await preview(opened, KALENDER)
    const name = 'Grundsteuer 2025 (anteilig 01.01.–30.04. und 01.09.–31.12.2025)'
    assert.equal(baseDescription(name), 'Grundsteuer 2025', 'der Zusatz bleibt als solcher erkennbar')
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedAs)), [name])
    await change(opened, KALENDER)
    assert.deepEqual((await items(opened)).map((c) => [c.period, c.amountCents, c.description]), [['2025-01', 24200, name]])
  })
})

// Durchsicht, M2: Kommt der Anteil einer späteren Rechnung derselben Quelle (anderes bisheriges Jahr, `poolOf`) zu einer
// Zeile, die eine frühere in diesem Wechsel erst angelegt hat, gilt deren eigene Spanne, nicht ihr bisheriger Zeitraum
// (den es für sie nicht gibt). Mit 2025 für beide liegen gA und gB in 05–10/2025 in einer Zeile.
test('M2 zu Befund 3: Zusammengefasst in eine eben angelegte Zeile gilt deren Spanne', async () => {
  await withDatabase(async (opened) => {
    // Seit #478 steht dasselbe Jahr schon vorher an beiden Teilen (vorher: Antwort 2025 für gB am Ziel 2025-11).
    await zweiJahreImZeitraum(opened, 2025)
    const v = await preview(opened, NOVEMBER_AB_2025)
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedAs)).filter((x) => x !== undefined), [], 'der Name ändert sich nicht')
    await change(opened, NOVEMBER_AB_2025)
    assert.deepEqual((await items(opened)).map((c) => [c.period, c.amountCents, c.description]).sort(byText), [
      ['2025-05', 18400, 'Grundsteuer 2025/26 (anteilig 01.05.–31.10.2025)'],
      ['2025-11', 18100, 'Grundsteuer 2025/26 (anteilig 01.11.2025–30.04.2026)'],
    ])
  })
})

// #478: Grundsteuer 2025 im Rhythmus „Juli ab 2025“, aufgeteilt in 01–06/2025 (Kalenderzeitraum, ohne Jahr) und
// 07/2025–06/2026 (Jahr der Zahlung angegeben). Zurück zum Kalenderjahr wächst 2025-01 und bleibt stehen, der Teil aus
// 2025-07 kommt hinein.
async function juliTeile(opened: OpenedDatabase, taxYear: number): Promise<void> {
  await change(opened, JULI_AB_2025)
  const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...grundsteuer, taxYear }, null, ids))
  assert.deepEqual(teile.map((c) => [c.period, c.amountCents, c.taxYear ?? null]), [['2025-01', 18100, null], ['2025-07', 18400, taxYear]])
}

test('#478: Der bewegte Teil einer Quelle behält sein Jahr der Zahlung und kommt nicht zu einem Teil anderen Jahres', async () => {
  await withDatabase(async (opened) => {
    await juliTeile(opened, 2026)
    const v = await change(opened, KALENDER)
    assert.deepEqual(v.taxYears, [])
    assert.deepEqual(v.keptTaxYears.map((k) => [k.period, k.taxYear]), [['2025-01', 2026]])
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedInto)), [undefined], 'kein Zusammenfassen: verschiedene Jahre')
    // Vorher bekam der Teil im Kalenderzeitraum 2025 kein Jahr, kam zum stehenden Teil, und 184 € zählten zu 2025.
    assert.deepEqual((await items(opened)).map((c) => [c.period, c.amountCents, storedOutflowYear(c)]).sort(byText), [['2025-01', 18100, 2025], ['2025-01', 18400, 2026]])
    assert.equal(new Set((await items(opened)).map((c) => c.sourceId)).size, 1, 'beide bleiben Teile derselben Quelle')
  })
})

test('#478: Leer und gespeichert gleich dem Startjahr des Kalenderzeitraums gelten beim Zusammenfassen als dasselbe Jahr', async () => {
  await withDatabase(async (opened) => {
    await juliTeile(opened, 2025)
    const v = await change(opened, KALENDER)
    assert.deepEqual(v.keptTaxYears, [], 'das gehaltene Jahr liegt im Kalenderjahr des Ziels')
    assert.deepEqual(v.moves.flatMap((m) => m.parts.map((p) => p.mergedInto)), ['Grundsteuer 2025 (anteilig 01.01.–30.06.2025)'])
    assert.deepEqual((await items(opened)).map((c) => [c.period, c.amountCents, storedOutflowYear(c)]), [['2025-01', 36500, 2025]])
    assert.equal(await sourceCount(opened), 0)
  })
})

// #478, gefunden vom Golden (Ablauf 29): Ein Teil mit gehaltenem Jahr 2026 steht in einem Kalenderzeitraum neben einem
// Teil ohne Angabe. Wächst der Zeitraum auf zwei Kalenderjahre, wird der Teil ohne Angabe gefragt; mit der Antwort 2026
// stünden zwei Zeilen derselben Quelle mit demselben Jahr im Zeitraum (Invariante 2). Sie werden eine.
test('#478: Bekommt ein stehender Teil das Jahr eines anderen Teils im selben Zeitraum, werden beide eine Zeile', async () => {
  await withDatabase(async (opened) => {
    await change(opened, { startMonth: 2, changes: ['2025-10'] })
    const schornstein = { propertyId: P, category: 'Schornsteinfeger', key: 'area' as const, serviceFrom: '2025-03-10', serviceTo: '2026-08-12', sourceId: 'q' }
    // Roh eingefügt: so steht es nach einem Wechsel; der Weg zum Anlegen verlangte das Aufteilen.
    await opened.write(async (db) => {
      await db.insert(costSources).values({ id: 'q', propertyId: P, rule: 'days' })
      await db.insert(costItems).values({ id: 'a', ...schornstein, period: periodKey('2025-02'), description: 'Schornsteinfeger (anteilig 10.03.–31.03.2025)', amountCents: 3704, taxYear: 2026 })
      await db.insert(costItems).values({ id: 'b', ...schornstein, period: periodKey('2025-02'), description: 'Schornsteinfeger (anteilig 01.04.–30.09.2025)', amountCents: 34947 })
      await db.insert(costItems).values({ id: 'c', ...schornstein, period: periodKey('2025-10'), description: 'Schornsteinfeger (anteilig 01.10.2025–12.08.2026)', amountCents: 53204, taxYear: 2025 })
    })
    const v = await change(opened, { startMonth: 2, changes: ['2026-05'] }, { taxYears: { 'b|2025-02': 2026 } })
    assert.deepEqual(v.taxYears.map((t) => t.key), ['b|2025-02'])
    const nachher = (await items(opened)).filter((c) => c.period === '2025-02')
    assert.deepEqual(nachher.map((c) => [c.amountCents, storedOutflowYear(c), c.description]).sort(byText), [
      [20709, 2025, 'Schornsteinfeger (anteilig 01.10.2025–31.01.2026)'],
      [38651, 2026, 'Schornsteinfeger (anteilig 10.03.–30.09.2025)'],
    ])
    assert.equal((await items(opened)).reduce((a, c) => a + c.amountCents, 0), 3704 + 34947 + 53204)
  })
})

// #478, gefunden vom Golden (Ablauf 0): Zwei Teile einer Quelle mit verschiedenem Jahr der Zahlung stehen im selben
// Zeitraum; jeder trägt dort dieselbe Spanne (Leistungszeitraum im Zeitraum), welcher Tag mit welchem Jahr bezahlt wurde,
// weiß der Bestand nicht. Je Jahr nach dieser Spanne geteilt, zählten die Tage doppelt: Der Teil von 2026 (März bis Juni
// 2026) legte einen Teil seines Betrags in den Zeitraum 2025, und je Zeitraum stimmte die Teilung nach Tagen nicht mehr.
// Erwartet: je Zeitraum die Teilung der ganzen Rechnung nach Tagen, je Jahr der Zahlung dieselbe Summe wie vorher.
test('#478: Teile verschiedener Jahre im selben Zeitraum: je Zeitraum nach Tagen, je Jahr dieselbe Summe', async () => {
  await withDatabase(async (opened) => {
    const strasse = { ...grundsteuer, period: '2025-01', category: 'Straßenreinigung', description: 'Straßenreinigung', amountCents: 160461, serviceFrom: '2025-08-27', serviceTo: '2026-06-01' }
    const teile = await opened.write((db) => saveCostItemSplit(db, P, strasse, null, ids))
    assert.deepEqual(teile.map((c) => [c.period, c.amountCents]).sort(byText), [['2025-01', 73041], ['2026-01', 87420]])
    for (const c of teile) await opened.write((db) => updateEntity(db, 'costItems', c.id, { taxYear: Number(c.period.slice(0, 4)) }))
    await change(opened, { startMonth: 1, changes: ['2024-11'] })
    assert.equal((await items(opened)).filter((c) => c.period === '2025-11').length, 2, 'zwei Teile verschiedener Jahre im Zeitraum ab November 2025')
    await change(opened, KALENDER)
    const byPeriod: Record<string, number> = {}
    const byYear: Record<string, number> = {}
    for (const c of await items(opened)) {
      byPeriod[c.period] = (byPeriod[c.period] ?? 0) + c.amountCents
      byYear[storedOutflowYear(c)] = (byYear[storedOutflowYear(c)] ?? 0) + c.amountCents
    }
    assert.deepEqual(byPeriod, { '2025-01': 73041, '2026-01': 87420 })
    assert.deepEqual(byYear, { 2025: 73041, 2026: 87420 })
  })
})

// Durchsicht #478, Befund 2: Beim Aufteilen fragt der Wächter der Teile nicht (`splitPart`); gefragt wird vorher für
// die ganze Rechnung, wie beim Zahlungsdatum. Vorher lehnte die Schreibprüfung ein Jahr außerhalb ab; ohne diese Frage
// würde es still gespeichert.
test('#478: Aufteilen mit einem Jahr der Zahlung außerhalb der Spanne fragt nach, bestätigt wird gespeichert', async () => {
  await withDatabase(async (opened) => {
    await change(opened, MAI_AB_2025)
    const body = { ...grundsteuer, period: '2025-05', description: 'Versicherung', category: 'Sach- und Haftpflichtversicherung', serviceFrom: '2025-05-01', serviceTo: '2026-08-31', taxYear: 2040 }
    await assert.rejects(opened.write((db) => saveCostItemSplit(db, P, body, null, ids)), (e: unknown) => e instanceof TaxYearQuestion && /2040/.test(e.message))
    assert.deepEqual(await items(opened), [])
    const teile = await opened.write((db) => saveCostItemSplit(db, P, { ...body, confirmTaxYear: true }, null, ids))
    assert.deepEqual(teile.map((c) => [c.period, c.taxYear]), [['2025-05', 2040], ['2026-05', 2040]])
  })
})
