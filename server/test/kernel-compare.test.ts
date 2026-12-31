// Vergleichslauf alt gegen neu (#1339): feste Bestände durch die beiden festgehaltenen Stände des Rechenkerns und durch
// den Quelltext von heute, die Liste gewollter Abweichungen, und die Proben, dass der Vergleich Fehler findet.
//   - Gegen `kernBasis` (Kern unmittelbar vor dem Umbau) muss alles gleich sein, jede Zahl bitgleich und jeder Text.
//   - Gegen `kern029` (v0.29.0) zählen Zahlen, Wahrheitswerte, Kennungen und Daten; abweichen darf nur, was in
//     ALLOWED_DIFFERENCES steht (server/testing/kernelDifferences.ts).
// Die Zufallsbestände laufen in kernel-compare-teil1 bis -teil8.test.ts (server/testing/kernelRun.ts). Was verglichen
// wird, steht in server/testing/kernelCompare.ts.
import { test } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import assert from 'node:assert/strict'
import {
  ALLOWED_DIFFERENCES, callOutputs, compareCall, compareOutputs, compareStock, COMPARE_TODAY, currentOutputs, CURRENT_KERNEL, differencesOf, fileOutputsOf, frozenReadersOf, judge, outputsOf, reportOf, shrinkStock,
  type CompareOptions, type Kernel, type Outputs,
} from '../testing/kernelCompare.ts'
import { baseCompareStock, branchCase, bareRoomStock, halfEuroStock, compareCases, distributionCase, EMPTY_STOCK, hangs029, orderedOf, sameDayBackCase, sameDaySwapCase, straightOf, withYearlySteps, agreedAreaCase, estimatedChangeCase, otherPotMissingCase, overThresholdCase, meterGapHouse, overlappingRoomStock, separateSwapStock, creditOnlyStock, flatWithoutCo2Stock, separateEndedStock, smallLinkedStock, smallMarkedStock, halfSeparateSwapStock, shortUnmarkedStock, withoutGmodg, looseStock, withCheapRent, type CompareStock, smallLinkedOilStock, namedReturnStock, NAMED_RETURNS, vacantBeforeStock, partlyMarkedStock, unmarkedOilStock, calendarSwapStock, linkedCreditStock, shortTankStock, twoLinesStock, twoLinesTankStock, halfLastYearStock, halfLastYearApartStock, halfLastYearOwnStock, twoSwapsOwnStock, linkedShortStock, looseSwapStock, rebuiltAfterPurchaseStock, gridExceedsStock, halfSplitWholePotStock, operatingOnlyStock, serviceCreditStock, zeroCostStock, servicePartsStock, mixedKeysStock, serviceAmountsStock, OWN_PART_CASES, ownPartStock, type OwnPartCase } from '../testing/kernelStocks.ts'
import { compareVatStock, KERNEL_NAMES, KERNELS, outputsInChild, readCovered, unfinished } from '../testing/kernelRun.ts'
import { loadFixtures } from '../testing/fixtures.ts'
import { selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import type { ComputedSettlement } from '../src/calc.ts'
import type { Snapshot } from '../src/snapshot.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { withoutFunctions } from '../testing/kernelChild.ts'
import { frozenStandsOf, releaseFixtures } from '../testing/frozenFixtures.ts'

type Loose = Record<string, unknown>
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const allowed = (id: string) => ALLOWED_DIFFERENCES.find((a) => a.id === id) ?? assert.fail(`kein Eintrag ${id}`)

test('Der Vergleich liest die Module, die die Stände tragen', () => {
  assert.deepEqual(Object.keys(KERNELS.kernBasis).filter((k) => k !== 'KERNEL_STAND').sort(), Object.keys(CURRENT_KERNEL).sort(), 'KERNEL_MODULES in scripts/kernel-bundle.mjs und CURRENT_KERNEL in kernelCompare.ts gehören zusammen')
  // kern029 fehlen die Nachberechnung (#1021) und das Lesen krummer Tage (#1363): beides gab es in 0.29.0 nicht.
  assert.deepEqual(Object.keys(CURRENT_KERNEL).filter((k) => !(k in KERNELS.kern029)), ['supplement', 'readableDays'])
})

test('Laden mit Option zur Umsatzsteuer: Abrechnung, Rechnung, Steuer und Export wie in beiden Ständen', () => {
  for (const name of KERNEL_NAMES) compareVatStock(name)
})

test('Prüfkatalog: jede Fixture durch beide Stände, Abrechnung mit Rohwerten, Verbrauch und Mietkonto', () => {
  const fixtures = loadFixtures()
  assert.ok(fixtures.length >= 11)
  for (const f of fixtures) {
    const now = fileOutputsOf(CURRENT_KERNEL, f.db(), f.year, COMPARE_TODAY, { strict: true })
    for (const name of KERNEL_NAMES) {
      const c = judge(name, EMPTY_STOCK, fileOutputsOf(KERNELS[name], f.db(), f.year, COMPARE_TODAY), now)
      assert.deepEqual(c.unexplained.slice(0, 5), [], `${f.name}, ${name}`)
      assert.deepEqual(c.notComparable, [], `${f.name}, ${name}`)
    }
  }
})

test('Leser eingefrorener Abschlüsse: jeder Stand aus den Fixtures veröffentlichter Versionen wird von beiden Ständen gelesen wie heute', () => {
  let stands = 0
  let values = 0
  for (const fixture of releaseFixtures()) {
    for (const stand of frozenStandsOf(fixture)) {
      stands++
      const where = `${fixture}/${stand.table}/${stand.owner}/${stand.period}`
      const now = frozenReadersOf(CURRENT_KERNEL, stand.settlement, { strict: true })
      values += Object.keys(now).length
      for (const name of KERNEL_NAMES) {
        const c = judge(name, EMPTY_STOCK, Object.fromEntries(Object.entries(frozenReadersOf(KERNELS[name], stand.settlement)).map(([k, v]) => [`abschluss-leser/${k}`, v])), Object.fromEntries(Object.entries(now).map(([k, v]) => [`abschluss-leser/${k}`, v])))
        assert.deepEqual(c.unexplained.slice(0, 5), [], `${where}, ${name}`)
        assert.deepEqual(c.notComparable, name === 'kern029' ? ['abschluss-leser/vorbehalte'] : [], `${where}, ${name}`)
        assert.deepEqual(c.refused, [], `${where}, ${name}: ein Leser lehnt den Stand ab`)
      }
    }
  }
  assert.ok(stands >= 30 && values >= stands * 13, `${stands} Stände, ${values} Auszüge`)
})

test('Nachberechnung: an Abschlüssen mit Vorbehalt rechnet sie etwas, und kernBasis rechnet dasselbe', () => {
  let filled = 0
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 16]) {
    const c = compareStock(KERNELS.kernBasis, 'kernBasis', baseCompareStock(seed))
    assert.deepEqual(c.unexplained.slice(0, 3), [], `Startwert ${seed}`)
    filled += c.filled.filter((key) => key.startsWith('nachberechnung/')).length
  }
  assert.ok(filled >= 3, `nur ${filled} Nachberechnungen mit geänderter Zeile`)
})

// ---------- Die Liste gewollter Abweichungen ----------

test('Die Liste gewollter Abweichungen ist für kernBasis leer', () => {
  assert.deepEqual(ALLOWED_DIFFERENCES.filter((a) => a.kernel === 'kernBasis').map((a) => a.id), [], 'Der Umbau ändert keine Zahl. Ein Eintrag hier braucht ein Issue, das die alte Rechnung als falsch belegt, und einen Bestand, der es zeigt.')
})

test('Jeder Eintrag der Liste hat Issue, Bedingung, Satz und einen Bestand, an dem er greift; ohne ihn wäre die Abweichung unerklärt', () => {
  // Die festgeschriebenen Zahlen (gedeckt.json) nennen nur Einträge, die es gibt.
  const pinned = readCovered()
  const total = new Map<string, number>()
  for (const parts of Object.values(pinned)) for (const counts of Object.values(parts)) for (const [id, n] of Object.entries(counts)) total.set(id, (total.get(id) ?? 0) + n)
  assert.deepEqual([...total.keys()].filter((id) => !ALLOWED_DIFFERENCES.some((a) => a.id === id)), [], 'gedeckt.json nennt einen Eintrag, den es nicht mehr gibt')
  assert.equal(new Set(ALLOWED_DIFFERENCES.map((a) => a.id)).size, ALLOWED_DIFFERENCES.length, 'jede Kennung einmal')
  for (const a of ALLOWED_DIFFERENCES) {
    assert.ok(Number.isInteger(a.issue) && a.issue > 0, `${a.id}: Issue`)
    assert.ok(a.sentence.includes(`#${a.issue}`) && a.sentence.length > 60, `${a.id}: Der Satz für den Vermieter nennt das Issue`)
    assert.ok(a.kinds.length > 0 && a.path.source.startsWith('^') && a.path.source.endsWith('$'), `${a.id}: Der Pfad ist an beiden Enden verankert`)
    assert.ok(a.path.source.startsWith(`^${a.kinds.length === 1 ? a.kinds[0] : '('}`), `${a.id}: Der Pfad beginnt mit der Art der Ausgabe`)
    // Über alle Teile der CI deckt jeder Eintrag etwas; sonst sähe niemand, wenn seine Bedingung nie mehr zutrifft.
    // Die krumm geschriebenen Bestände haben keine festen Zahlen (kernel-compare-krumm.test.ts); dass der Eintrag greift, steht unten am Beispiel.
    // Eine eigene Einheit ohne Fläche und ohne Verteilung und ein eigenes Zimmer, das an einer Position nicht teilnimmt, kommen erst im langen Lauf vor,
    // ebenso eine Vermieterzeile über 0 €, die kein genauerer Eintrag erklärt; ihre Beispiele stehen in kernel-compare-funde.test.ts.
    // Ein Wechsel der Nutzung nahe einer eigenen Heizperiode ohne anderen Betrag (#1603) kommt dort nicht vor; Gegenprobe ebenfalls in kernel-compare-funde.test.ts.
    // Netzentgelte ohne gekennzeichnete Brennstoffrechnung kommen in den Zufallsbeständen nicht vor; Beispiel und Gegenprobe stehen unten („Näherung nach § 5a“).
    // Ebenso verschieden verteilte Heizpositionen ohne Angabe (#1626), ein Messdienst mit Einzelbeträgen im Rumpf (#1630), einer ohne Einzelbeträge (#1626) und einer, bei dem nur eine Gutschrift gekennzeichnet ist (#1630); auch dafür stehen unten Gegenproben.
    if (!['krumme-daten', 'eigene-einheit-ohne-flaeche', 'einheit-nimmt-nicht-teil', 'vermieterzeile-ueber-null', 'netzentgelte-naeherung', 'vergleich-nach-flaeche-heizperiode', 'co2-moeglicher-brennstoff', 'vorschlag-rumpf-messdienst', 'messdienst-brennstoff-gekennzeichnet', 'vorschlag-rumpf-messdienst-gutschrift'].includes(a.id)) assert.ok((total.get(a.id) ?? 0) > 0, `${a.id}: deckt in keinem Teil der CI und an keinem Aufruf etwas`)
    // Ein Eintrag, der nur an mitgeschriebenen Aufrufen greift, hat keinen erzeugten Bestand (kernel-compare-aufrufe.test.ts).
    if (a.exampleCall !== undefined) continue
    const c = compareStock(KERNELS[a.kernel], a.kernel, a.example(), a.exampleOptions?.() ?? {})
    assert.ok((c.used.get(a.id) ?? 0) > 0, `${a.id}: Der Eintrag deckt an seinem Bestand nichts mehr. Ist die Abweichung weg, gehört er gestrichen.`)
    assert.deepEqual(c.unexplained.slice(0, 5), [], `${a.id}: An seinem Bestand bleibt etwas unerklärt`)
    // Der Pfad allein reicht nicht: An einem leeren Bestand deckt die Bedingung dieselbe Abweichung nicht.
    const first = c.differences.find((d) => a.path.test(d.path)) ?? assert.fail(`${a.id}: keine Abweichung auf seinem Pfad`)
    assert.equal(a.when(first, EMPTY_STOCK, { at: first.at ?? '', inner: first.path.slice((first.at ?? '').length), old: undefined, now: undefined, all: { old: {}, now: {} }, asOf: COMPARE_TODAY }), false, `${a.id}: Die Bedingung gilt auch an einem leeren Bestand; sie prüft nichts.`)
  }
})

// Ein falscher Wert unter einem Pfad, den ein Eintrag der Liste deckt: Der Eintrag darf ihn nicht decken. `change` ändert
// die Ausgaben von heute an einer Stelle und sagt, was es getan hat; `null`, wenn der Bestand die Stelle nicht hat.
function mustNotCover(id: string, stock: CompareStock, change: (now: Outputs, old: Outputs) => string | null, options: CompareOptions = allowed(id).exampleOptions?.() ?? {}): void {
  const asOf = options.asOf ?? COMPARE_TODAY
  const old = outputsOf(KERNELS.kern029, stock, asOf, options)
  const now = currentOutputs(stock, options)
  const straight = straightOf(stock) ?? orderedOf(stock)
  const reference = straight === undefined ? undefined : currentOutputs(straight, options)
  assert.deepEqual(judge('kern029', stock, old, now, asOf, null, reference).unexplained.slice(0, 3), [], `${id}: Der Bestand ist ohne den eingebauten Fehler erklärt`)
  const broken = structuredClone(now)
  const what = change(broken, old) ?? assert.fail(`${id}: Der Bestand hat die Stelle nicht, an der der Fehler eingebaut wird`)
  assert.ok(judge('kern029', stock, old, broken, asOf, null, reference).unexplained.length > 0, `${id} deckt einen falschen Wert: ${what}`)
}
// Die erste Ausgabe einer Art, an der `pick` etwas findet.
function firstOf<T>(outputs: Outputs, kind: string, pick: (value: Loose, key: string) => T | undefined): T | undefined {
  for (const key of Object.keys(outputs).sort()) {
    const value = outputs[key]
    if (!key.startsWith(`${kind}/`) || !isRecord(value)) continue
    const found = pick(value, key)
    if (found !== undefined) return found
  }
  return undefined
}
const numberOf = (o: Loose, key: string): number => (typeof o[key] === 'number' ? o[key] : assert.fail(`${key} ist keine Zahl`))

test('Anlage V: 100 Cent von abziehbar nach gekürzt, eine Quote von 99 % und Umlagen um die Hälfte höher sind nicht gedeckt', () => {
  const a = allowed('anlage-v-besitzzeit')
  // Das Jahr, in dem der Eintrag am Bestand greift (Kauf im Jahr).
  const year = compareStock(KERNELS.kern029, 'kern029', a.example()).differences.find((d) => a.path.test(d.path))?.at ?? assert.fail('kein Jahr mit Abweichung')
  const sheet = (now: Outputs): Loose => (isRecord(now[year]) ? now[year] : assert.fail(year))
  const tenancy = (now: Outputs): Loose => records(records(isRecord(sheet(now).cheapRent) ? (sheet(now).cheapRent as Loose).units : []).find((u) => records(u.tenancies).length > 0)?.tenancies)[0] ?? assert.fail('keine Quote')
  mustNotCover(a.id, a.example(), (now) => {
    const item = records((sheet(now).expenses as Loose).items).find((i) => numberOf(i, 'deductibleCents') >= 100)
    if (!item) return null
    item.deductibleCents = numberOf(item, 'deductibleCents') - 100
    item.gratuitousCents = numberOf(item, 'gratuitousCents') + 100
    return `${year}: 100 Cent einer Position von abziehbar nach gekürzt`
  })
  mustNotCover(a.id, a.example(), (now) => {
    tenancy(now).quotePercent = 99
    return `${year}: Quote 99 %`
  })
  mustNotCover(a.id, a.example(), (now) => {
    const t = tenancy(now)
    const more = Math.round(numberOf(t, 'chargesCents') / 2)
    t.chargesCents = numberOf(t, 'chargesCents') + more
    t.entgeltCents = numberOf(t, 'entgeltCents') + more
    t.quotePercent = Math.floor((numberOf(t, 'entgeltCents') / numberOf(t, 'comparisonCents')) * 10000) / 100
    return `${year}: Umlagen der Quote um die Hälfte höher, Entgelt und Quote passend dazu`
  })
  // Derselbe Fehler in einem Jahr ohne Kauf und Verkauf: Dort deckt der Eintrag gar nichts.
  mustNotCover(a.id, a.example(), (now) => firstOf(now, 'steuer', (value, key) => {
    if (key === year || !isRecord(value.cheapRent)) return undefined
    const t = records(records(value.cheapRent.units).find((u) => records(u.tenancies).length > 0)?.tenancies)[0]
    if (!t) return undefined
    t.chargesCents = numberOf(t, 'chargesCents') + 1
    t.entgeltCents = numberOf(t, 'entgeltCents') + 1
    return `${key}: ein Cent mehr Umlagen in einem Jahr ohne Kauf`
  }) ?? null)
})

test('Anlage V (#1439, #1441, #1367): Umlagen neben den gebuchten Tagen, 100 Cent von abziehbar nach gekürzt und ein Cent mehr Eigenanteil sind nicht gedeckt', () => {
  for (const id of ['umlagen-der-gebuchten-tage', 'kuerzung-nach-flaeche-und-tagen', 'rest-nach-den-zaehlern']) {
    const a = allowed(id)
    const options = id === 'rest-nach-den-zaehlern' ? branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 103).options : a.exampleOptions?.() ?? {}
    const stock = id === 'rest-nach-den-zaehlern' ? branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 103).stock : a.example()
    // Das Jahr, in dem der Eintrag in der Anlage V greift.
    const year = compareStock(KERNELS.kern029, 'kern029', stock, options).differences.find((d) => d.path.startsWith('steuer/') && a.path.test(d.path))?.at ?? assert.fail(`${id}: kein Jahr mit Abweichung`)
    const expenses = (now: Outputs): Loose => (isRecord(now[year]) && isRecord(now[year].expenses) ? now[year].expenses : assert.fail(year))
    mustNotCover(id, stock, (now) => {
      const item = records(expenses(now).items).find((i) => numberOf(i, 'deductibleCents') >= 100)
      if (!item) return null
      item.deductibleCents = numberOf(item, 'deductibleCents') - 100
      item.gratuitousCents = Number(item.gratuitousCents ?? 0) + 100
      return `${year}: 100 Cent einer Position von abziehbar nach gekürzt`
    }, options)
    mustNotCover(id, stock, (now) => {
      const item = records(expenses(now).items).find((i) => numberOf(i, 'deductibleCents') >= 100)
      if (!item) return null
      item.deductibleCents = numberOf(item, 'deductibleCents') - 1
      item.privateCents = Number(item.privateCents ?? 0) + 1
      return `${year}: ein Cent einer Position von abziehbar nach privat`
    }, options)
  }
  // Die Umlagen wie in 0.29.0 über das ganze Mietverhältnis gezählt und noch einmal so viel dazu: in sich stimmig, aber nicht der Teil der gebuchten Tage.
  const a = allowed('umlagen-der-gebuchten-tage')
  mustNotCover(a.id, a.example(), (now, old) => firstOf(now, 'steuer', (value, key) => {
    const before = old[key]
    if (!isRecord(value.cheapRent) || !isRecord(before) || !isRecord(before.cheapRent)) return undefined
    for (const [i, u] of records(value.cheapRent.units).entries()) for (const [k, t] of records(u.tenancies).entries()) {
      const was = records(records(before.cheapRent.units)[i]?.tenancies)[k]
      if (!was || numberOf(t, 'chargesCents') === numberOf(was, 'chargesCents')) continue
      const more = 5 * numberOf(was, 'chargesCents') + 100000
      t.chargesCents = numberOf(t, 'chargesCents') + more
      t.entgeltCents = numberOf(t, 'entgeltCents') + more
      return `${key}: Umlagen um ${more} Cent zu hoch`
    }
    return undefined
  }) ?? null)
})

test('Eigene Wohnung ohne Einzelbetrag (#1493) und Vorwegabzug ohne Gerät (#1494): 10 % weniger, 10 % mehr und gar kein privater Teil sind nicht gedeckt', () => {
  for (const id of ['privater-teil-ohne-einzelbetrag', 'privater-teil-vorwegabzug-ohne-menge']) for (const factor of [0.9, 1.1, 0]) {
    mustNotCover(id, allowed(id).example(), (now) => firstOf(now, 'steuer', (value, key) => {
      const expenses = isRecord(value.expenses) ? value.expenses : {}
      const item = records(expenses.items).find((i) => (id.endsWith('einzelbetrag') || i.costItemId === 'geraete') && Number(i.privateCents) > 0)
      const group = records(expenses.groups).find((g) => numberOf(g, 'privateCents') > 0)
      const category = records(group?.categories).find((x) => numberOf(x, 'privateCents') > 0)
      if (!item || !group || !category) return undefined
      // Alle Summen passen zueinander, nur der Betrag stimmt nicht.
      const less = Math.round(numberOf(item, 'privateCents') * (1 - factor))
      for (const o of [item, group, category, expenses]) { o.privateCents = numberOf(o, 'privateCents') - less; o.deductibleCents = numberOf(o, 'deductibleCents') + less }
      return `${key}: privater Teil × ${factor}`
    }) ?? null)
  }
})

test('Kosten, die niemand trägt, Vorwegabzug neben einer Einheit außerhalb und Überschneidung (#1442, #1502, #1508, #1509, #1514, #1529): jede Lage ist erklärt, 10 % daneben beim privaten Teil oder bei der Kürzung nicht', () => {
  for (const kind of ['Anteile', 'Beträge', 'Zimmer', 'Hauptzähler', 'ohne Fläche', 'ohne Personen', 'Überschneidung', 'Vorwegabzug', 'Einheit außerhalb', 'Einheit außerhalb, Geräte'] as const) for (const cheap of [false, true]) {
    const stock = cheap ? withCheapRent(looseStock(kind)) : looseStock(kind)
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY, {}), currentOutputs(stock, {})]
    const open = (x: Outputs) => judge('kern029', stock, old, x, COMPARE_TODAY, null).unexplained
    assert.deepEqual(open(now).slice(0, 3), [], `${kind}, ${cheap ? 'verbilligt' : 'normal vermietet'}: erklärt`)
    // Der falsche Betrag steht überall gleich, die Summen gehen also auf.
    for (const field of ['privateCents', 'gratuitousCents'] as const) for (const factor of [0.9, 1.1]) {
      const broken = structuredClone(now)
      const expenses = (broken['steuer/h/2025'] as Loose).expenses as Loose
      const all = [expenses, ...records(expenses.items), ...records(expenses.groups), ...records(expenses.groups).flatMap((g) => records(g.categories))]
      if (typeof expenses[field] !== 'number' || expenses[field] === 0) continue
      for (const x of all) { const cents = numberOf(x, field); const wrong = Math.round(cents * factor); x[field] = wrong; x.deductibleCents = numberOf(x, 'deductibleCents') + cents - wrong }
      assert.ok(open(broken).length > 0, `${kind}, ${cheap ? 'verbilligt' : 'normal vermietet'}: ${field} mal ${factor} ist gedeckt`)
    }
  }
})

test('Privater Teil im Verhältnis der Abrechnung (#1588, #1590, #1592, #1593, #1609): Sollwert von Hand, jede Lage erklärt; 1 € daneben und der Betrag von 0.29.0 nicht', () => {
  for (const [kind, { cents, issue }] of Object.entries(OWN_PART_CASES)) for (const cheap of [false, true]) {
    const made = ownPartStock(kind as OwnPartCase)
    const stock = cheap ? withCheapRent(made) : made
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY, {}), currentOutputs(stock, {})]
    const open = (x: Outputs) => judge('kern029', stock, old, x, COMPARE_TODAY, null).unexplained
    const label = `#${issue}, ${kind}, ${cheap ? 'verbilligt' : 'normal vermietet'}`
    const expensesOf = (x: Outputs): Loose => (x['steuer/h/2025'] as Loose).expenses as Loose
    assert.equal(numberOf(expensesOf(now), 'privateCents'), cents, label)
    assert.deepEqual(open(now).slice(0, 3), [], `${label}: erklärt`)
    for (const shift of [100, -100, numberOf(expensesOf(old), 'privateCents') - cents]) {
      const broken = structuredClone(now)
      const expenses = expensesOf(broken)
      for (const x of [expenses, ...records(expenses.items), ...records(expenses.groups), ...records(expenses.groups).flatMap((g) => records(g.categories))]) { x.privateCents = numberOf(x, 'privateCents') + shift; x.deductibleCents = numberOf(x, 'deductibleCents') - shift }
      const sheet = broken['steuer/h/2025'] as Loose
      for (const key of ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents']) if (typeof sheet[key] === 'number') sheet[key] = numberOf(sheet, key) + shift
      assert.ok(open(broken).length > 0, `${label}: ${shift} Cent daneben ist gedeckt`)
    }
  }
})

test('Vorwegabzug mit Umbau nach dem Kauf, ein Laden schon vor dem Kauf außerhalb: Der richtige Betrag ist erklärt (#1528)', () => {
  const stock = rebuiltAfterPurchaseStock()
  const now = currentOutputs(stock, {})
  assert.equal(numberOf((now['steuer/h/2025'] as Loose).expenses as Loose, 'privateCents'), 34159)
  assert.deepEqual(judge('kern029', stock, outputsOf(KERNELS.kern029, stock, COMPARE_TODAY, {}), now, COMPARE_TODAY, null).unexplained, [])
})

test('Quote ohne Umlagen außerhalb (#1423) und Restcent am halben Cent (#1432): eine Kürzung trotz Untergrenze, eine Zeit neben dem Bestand und ein Cent beim Anteil sind nicht gedeckt', () => {
  const a = allowed('quote-ohne-umlagen-ausserhalb')
  const lower = (now: Outputs): { sheet: Loose; t: Loose; key: string } => firstOf(now, 'steuer', (value, key) => {
    const t = records(isRecord(value.cheapRent) ? value.cheapRent.units : []).flatMap((u) => records(u.tenancies)).find((x) => records(x.unbilled).length > 0)
    return t ? { sheet: value, t, key } : undefined
  }) ?? assert.fail('keine Untergrenze')
  mustNotCover(a.id, a.example(), (now) => {
    const { sheet, key } = lower(now)
    const item = records((sheet.expenses as Loose).items).find((i) => numberOf(i, 'deductibleCents') >= 100)
    if (!item) return null
    item.deductibleCents = numberOf(item, 'deductibleCents') - 100
    item.gratuitousCents = 100
    return `${key}: 100 Cent gekürzt, obwohl die Quote eine Untergrenze ist`
  })
  mustNotCover(a.id, a.example(), (now) => {
    const { t, key } = lower(now)
    const span = records(t.unbilled)[0] ?? assert.fail('keine Zeit')
    span.from = `${String(span.from).slice(0, 4)}-01-01`
    return `${key}: Zeit außerhalb ab Januar, obwohl die Wohnung da zur Abrechnung gehörte`
  })
  mustNotCover(a.id, a.example(), (now) => {
    const { t, key } = lower(now)
    t.verdict = 'paid'
    return `${key}: entgeltlich statt Untergrenze`
  })
  // Umgekehrt: Erst ab dem 24.12. außerhalb, die höchsten denkbaren Umlagen ändern nichts. Eine Untergrenze ohne Kürzung wäre falsch.
  const late = branchCase('Verbilligte Wohnung zeitweise außerhalb der Abrechnung', 24)
  mustNotCover(a.id, late.stock, (now) => {
    const { t, key } = lower(now)
    if (t.verdict !== 'split') return null
    t.verdict = 'lowerBound'
    return `${key}: Untergrenze, obwohl die fehlenden Umlagen die Grenze nicht erreichen`
  }, late.options)
  const half = allowed('restcent-genau-halber-cent')
  mustNotCover(half.id, half.example(), (now, old) => firstOf(now, 'abrechnung', (value, key) => {
    const before = old[key]
    for (const [i, st] of records(value.statements).entries()) for (const [k, row] of records(st.rows).entries()) {
      const was = records(records(isRecord(before) ? before.statements : [])[i]?.rows)[k]
      if (!records(was?.steps).some((x, n) => x.term === 'largestRemainder' && records(row.steps)[n]?.term === undefined)) continue
      row.shareCents = numberOf(row, 'shareCents') - 1
      return `${key}: ein Cent weniger an der Zeile, deren Kennzeichen wegfällt`
    }
    return undefined
  }) ?? null)
})

test('Offene Posten: ein Cent zwischen zwei Posten und eine um 500 Cent höher angerechnete Zahlung sind nicht gedeckt', () => {
  const a = allowed('abrechnung-bleibt-bezahlt')
  const claimsOf = (now: Outputs): Loose[] => firstOf(now, 'offene-posten', (value) => (records(value.claims).length > 1 ? records(value.claims) : undefined)) ?? assert.fail('keine Posten')
  mustNotCover(a.id, a.example(), (now) => {
    const claims = claimsOf(now)
    const one = claims.find((c) => claims.some((d) => d !== c && d.tenancyId === c.tenancyId))
    const other = claims.find((d) => d !== one && d.tenancyId === one?.tenancyId)
    if (!one || !other) return null
    one.openCents = numberOf(one, 'openCents') + 1
    other.openCents = numberOf(other, 'openCents') - 1
    return 'ein Cent von einem Posten zum anderen desselben Mieters, Summe gleich'
  })
  mustNotCover(a.id, a.example(), (now) => {
    const claim = claimsOf(now).find((c) => records(c.payments).length > 0)
    const part = records(claim?.payments)[0]
    if (!claim || !part) return null
    part.cents = numberOf(part, 'cents') + 500
    claim.openCents = numberOf(claim, 'openCents') - 500
    return 'eine Zahlung um 500 Cent höher angerechnet, offen entsprechend weniger'
  })
})

test('Mietkonto: ein Guthaben, ein Kennzeichen und ein „etwa mehr offen“, die nicht zu ihrer Definition passen, sind nicht gedeckt', () => {
  const credit = allowed('guthaben-nach-auszug')
  mustNotCover(credit.id, credit.example(), (now) => firstOf(now, 'mietkonto', (value, key) => {
    const entry = records(value.creditOnly)[0]
    if (!entry) return undefined
    entry.creditCents = numberOf(entry, 'creditCents') + 1
    return `${key}: Guthaben einen Cent höher als der Endsaldo, den 0.29.0 im Auszug nannte`
  }) ?? null)
  const gap = allowed('rueckstand-evtl-mehr')
  mustNotCover(gap.id, gap.example(), (now) => firstOf(now, 'auszug', (value, key) => {
    if (!isRecord(value.rentGap)) return undefined
    value.rentGap.possiblyMoreCents = 1_000_000_000
    return `${key}: mehr „etwa mehr offen“, als der Mieter je gezahlt hat`
  }) ?? null)
  mustNotCover(gap.id, gap.example(), (now) => firstOf(now, 'auszug', (value, key) => {
    if (!isRecord(value.rentGap)) return undefined
    value.rentGap.to = '2028-12'
    return `${key}: Zeitraum ohne Kaltmiete bis nach der ersten hinterlegten Kaltmiete`
  }) ?? null)
  // Ein Kennzeichen „Kaltmiete fehlt“ an einem Mietverhältnis, dessen Kaltmiete von Anfang an hinterlegt ist.
  const unknown = allowed('kaltmiete-fehlt')
  mustNotCover(unknown.id, baseCompareStock(2), (now) => firstOf(now, 'mietkonto', (value, key) => {
    const row = records(value.rows)[0]
    if (!row) return undefined
    row.rentUnknown = true
    return `${key}: „Kaltmiete fehlt“ ohne Lücke in der Kaltmiete`
  }) ?? null, {})
  // Und an seinem eigenen Bestand an einer Zeile, deren Konto 0.29.0 nicht im Guthaben sah.
  mustNotCover(unknown.id, unknown.example(), (now, old) => firstOf(now, 'mietkonto', (value, key) => {
    const before = records(isRecord(old[key]) ? old[key].rows : [])
    const at = records(value.rows).findIndex((row, i) => row.rentUnknown !== true && numberOf(before[i] ?? {}, 'openingBalanceCents') <= 0 && numberOf(before[i] ?? {}, 'closingBalanceCents') <= 0)
    const row = records(value.rows)[at]
    if (!row) return undefined
    row.rentUnknown = true
    return `${key}: „Kaltmiete fehlt“ an einem Konto ohne Guthaben`
  }) ?? null)
})

test('Verteilung (#1362, #1367, #1368): ein Betrag neben dem unabhängigen Rechner, eine Zeile neben den Rohwerten und zwei Cent beim Mieter sind nicht gedeckt', () => {
  // Die erste geänderte Position des Eintrags an seinem Bestand: Spur, Zeile des ersten Mieters darin, Abrechnung.
  const changedLine = (id: string, now: Outputs, old: Outputs): { trace: Loose; line: Loose; row: Loose; statement: Loose; key: string } | null => {
    for (const key of Object.keys(now).filter((k) => k.startsWith('rohwerte/')).sort()) {
      const before = records(old[key])
      for (const trace of records(now[key])) {
        if (JSON.stringify(before.find((t) => t.costItemId === trace.costItemId)) === JSON.stringify(trace)) continue
        const settlement = now[key.replace('rohwerte/', 'abrechnung/')]
        for (const statement of records(isRecord(settlement) ? settlement.statements : [])) {
          const row = records(statement.rows).find((r) => r.costItemId === trace.costItemId)
          const line = records(trace.lines).find((l) => l.recipient === statement.tenancyId)
          if (row && line && allowed(id).path.test(`${key}[0].lines[0].cents`)) return { trace, line, row, statement, key }
        }
      }
    }
    return null
  }
  for (const id of ['personentage-vor-einzug', 'rest-nach-den-zaehlern', 'leeres-zimmer-leerstand']) {
    const a = allowed(id)
    // Der Mieter bekommt in Rohwerten, Zeile und Summe gleichmäßig 100 Cent mehr: in sich stimmig, aber nicht, was der
    // Rechner Tag für Tag ergibt.
    mustNotCover(id, a.example(), (now, old) => {
      const x = changedLine(id, now, old)
      if (!x) return null
      for (const [o, key] of [[x.line, 'cents'], [x.line, 'exact'], [x.row, 'shareCents'], [x.statement, 'totalShareCents']] as const) o[key] = numberOf(o, key) + 100
      x.statement.balanceCents = numberOf(x.statement, 'balanceCents') - 100
      return `${x.key}: 100 Cent mehr für einen Mieter an einer geänderten Position, überall gleich`
    })
    // Nur die Zeile der Abrechnung weicht von den Rohwerten ab.
    mustNotCover(id, a.example(), (now, old) => {
      const x = changedLine(id, now, old)
      if (!x) return null
      x.row.shareCents = numberOf(x.row, 'shareCents') + 1
      x.statement.totalShareCents = numberOf(x.statement, 'totalShareCents') + 1
      return `${x.key}: Zeile der Abrechnung einen Cent neben den Rohwerten`
    })
  }
  // #1368 erklärt beim Mieter höchstens einen Cent: Zwei Cent in den Rohwerten sind zu viel, auch gerundet wie der Rechner.
  mustNotCover('leeres-zimmer-leerstand', allowed('leeres-zimmer-leerstand').example(), (now, old) => {
    const x = changedLine('leeres-zimmer-leerstand', now, old)
    const before = records(records(old[x?.key ?? '']).find((t) => t.costItemId === x?.trace.costItemId)?.lines).find((l) => l.recipient === x?.line.recipient)
    if (!x || !before) return null
    x.line.cents = numberOf(before, 'cents') + 2
    x.row.shareCents = numberOf(before, 'cents') + 2
    return `${x.key}: zwei Cent Unterschied zu 0.29.0 bei einem Mieter`
  })
})

test('Vermieteranteil, Heizinformation, zwei Tarife: Werte neben der Definition sind nicht gedeckt', () => {
  // Leerstand und Eigenanteil getauscht, Cent gleich (für die Steuer erheblich): an der Position, deren Gründe sich
  // gegenüber 0.29.0 geändert haben (#1331), und an einer Position, deren Verteilung sich geändert hat (#1368).
  const swapReasons = (now: Outputs, wanted: (row: Loose, key: string) => boolean): string | null => firstOf(now, 'abrechnung', (value, key) => {
    const row = records(isRecord(value.landlord) ? value.landlord.rows : []).find((r) => wanted(r, key) && records(r.landlordParts).some((p) => p.reason === 'vacancy'))
    const vacancy = records(row?.landlordParts).find((p) => p.reason === 'vacancy')
    const self = records(row?.landlordParts).find((p) => p.reason === 'selfUse')
    if (!vacancy) return undefined
    vacancy.reason = 'selfUse'
    if (self) self.reason = 'vacancy'
    return `${key}: Leerstand und Eigenanteil an einer Vermieterzeile getauscht, Cent gleich`
  }) ?? null
  mustNotCover('leerstand-statt-rest-des-hauptzaehlers', allowed('leerstand-statt-rest-des-hauptzaehlers').example(), (now, old) => swapReasons(now, (row, key) => {
    const before = records(isRecord(old[key]) && isRecord(old[key].landlord) ? old[key].landlord.rows : []).find((r) => r.costItemId === row.costItemId)
    return JSON.stringify(before?.landlordParts) !== JSON.stringify(row.landlordParts)
  }))
  mustNotCover('leeres-zimmer-leerstand', allowed('leeres-zimmer-leerstand').example(), (now, old) => swapReasons(now, (row, key) => {
    const traces = (side: Outputs): string => JSON.stringify(records(side[key.replace('abrechnung/', 'rohwerte/')]).find((t) => t.costItemId === row.costItemId))
    return traces(old) !== traces(now)
  }))
  mustNotCover('leerstand-statt-rest-des-hauptzaehlers', allowed('leerstand-statt-rest-des-hauptzaehlers').example(), (now, old) => firstOf(now, 'abrechnung', (value, key) => {
    const before = records(isRecord(old[key]) && isRecord(old[key].landlord) ? old[key].landlord.rows : [])
    const row = records(isRecord(value.landlord) ? value.landlord.rows : []).find((r, i) => JSON.stringify(r.landlordParts) !== JSON.stringify(before[i]?.landlordParts))
    const [vacancy, other] = [records(row?.landlordParts).find((p) => p.reason === 'vacancy'), records(row?.landlordParts).find((p) => p.reason !== 'vacancy' && p.reason !== 'mainMeterRest')]
    if (!vacancy || !other) return undefined
    vacancy.cents = numberOf(vacancy, 'cents') - 1
    other.cents = numberOf(other, 'cents') + 1
    return `${key}: ein Cent vom Leerstand zu einem anderen Grund`
  }) ?? null)
  mustNotCover('heizinfo-nur-abgerechnete', allowed('heizinfo-nur-abgerechnete').example(), (now, old) => firstOf(now, 'abrechnung', (value, key) => {
    const before = records(isRecord(old[key]) ? old[key].heating : [])
    const at = records(value.heating).findIndex((h, i) => isRecord(h.info) && isRecord(before[i]?.info) && records(h.info.users).length < records((before[i]?.info as Loose).users).length)
    const user = records((records(value.heating)[at]?.info as Loose | undefined)?.users)[0]
    if (!user || !isRecord(user.heating)) return undefined
    user.heating.now = numberOf(user.heating, 'now') + 1
    return `${key}: Verbrauch eines verbliebenen Nutzers um eins anders`
  }) ?? null)
  mustNotCover('zwei-tarife-verbrauch', allowed('zwei-tarife-verbrauch').example(), (now) => {
    for (const key of Object.keys(now).filter((k) => k.startsWith('verbrauch/')).sort()) {
      const row = records(now[key]).find((r) => isRecord(r.tariffs))
      if (!row || !isRecord(row.tariffs)) continue
      row.tariffs.high = numberOf(row.tariffs, 'high') + 1
      return `${key}: HT um eins höher, HT und NT sind nicht mehr der Verbrauch`
    }
    return null
  })
})

test('Zwei Zählerwechsel am selben Tag: gedeckt ist nur, was heute herauskommt wie mit den Wechseln in der wirklichen Reihenfolge', () => {
  const a = allowed('zaehlerwechsel-selber-tag')
  const made = sameDaySwapCase(3)
  const c = compareStock(KERNELS.kern029, 'kern029', made.stock, made.options)
  assert.ok((c.used.get(a.id) ?? 0) > 20 && c.unexplained.length === 0, `${c.used.get(a.id) ?? 0} gedeckt, ${c.unexplained.length} unerklärt`)
  // Gegen den Kern vor dem Umbau, der die Korrektur schon trägt, weicht nichts ab.
  assert.equal(compareStock(KERNELS.kernBasis, 'kernBasis', made.stock, made.options).differences.length, 0)
  // Ein Verbrauch neben dem an der wirklichen Reihenfolge ist nicht gedeckt, auch wenn 0.29.0 dort ohnehin abweicht.
  mustNotCover(a.id, made.stock, (now) => {
    for (const key of Object.keys(now).filter((k) => k.startsWith('verbrauch/')).sort()) {
      const row = records(now[key]).find((r) => typeof r.consumption === 'number' && r.consumption !== 0)
      if (!row) continue
      row.consumption = numberOf(row, 'consumption') + 1
      return `${key}: Verbrauch eines Zählers um eins anders`
    }
    return null
  }, made.options)
  // Derselbe Bestand mit den Wechseln in der wirklichen Reihenfolge braucht den Eintrag nicht: Dort bindet er nichts, und
  // gegen 0.29.0 weicht nichts Unerklärtes ab. Ein Fehler an jedem Tag mit zwei Wechseln fiele also hier auf, obwohl er
  // am umgekehrten Bestand gedeckt wäre (dort misst der Eintrag nur an diesem Bestand).
  const ordered = orderedOf(made.stock) ?? assert.fail('kein geordneter Bestand')
  const right = compareStock(KERNELS.kern029, 'kern029', ordered, made.options)
  assert.deepEqual([right.used.get(a.id) ?? 0, right.unexplained.map((d) => d.path)], [0, []])
  const swaps = (ordered.readings as unknown as { date: string; replacement?: boolean }[]).filter((r) => r.date === '2026-03-15' && r.replacement === true).length
  assert.ok(swaps >= 4, `${swaps} Wechsel am selben Tag`)
})

test('Altes Gerät am selben Tag wieder eingebaut, richtig eingetragen: gegen 0.29.0 weicht nichts ab, der Eintrag bindet nichts', () => {
  const a = allowed('zaehlerwechsel-selber-tag')
  for (const seed of [1, 3]) {
    const made = sameDayBackCase(seed)
    const c = compareStock(KERNELS.kern029, 'kern029', made.stock, made.options)
    assert.deepEqual([c.used.get(a.id) ?? 0, c.unexplained.map((d) => d.path)], [0, []], `Startwert ${seed}`)
    const swaps = (made.stock.readings as unknown as { date: string; replacement?: boolean }[]).filter((r) => r.date === '2026-03-15' && r.replacement === true).length
    assert.ok(swaps >= 4, `${swaps} Wechsel am selben Tag`)
  }
})

test('Krumm geschriebene Tage und Monate: gedeckt ist nur, was der Kern von heute am richtig geschriebenen Bestand genauso ausgibt', () => {
  const a = allowed('krumme-daten')
  // Am krummen Bestand weicht 0.29.0 ab oder lehnt ab; erklärt ist es, weil heute dasselbe herauskommt wie richtig geschrieben.
  const c = compareStock(KERNELS.kern029, 'kern029', a.example(), a.exampleOptions?.() ?? {})
  assert.ok((c.used.get(a.id) ?? 0) > 20 && c.unexplained.length === 0, `${c.used.get(a.id) ?? 0} gedeckt, ${c.unexplained.length} unerklärt`)
  // Ein Cent neben dem richtig geschriebenen Bestand ist nicht gedeckt, auch wenn 0.29.0 dort ohnehin abweicht.
  mustNotCover(a.id, a.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const st = records(value.statements)[0]
    if (!st) return undefined
    st.balanceCents = numberOf(st, 'balanceCents') + 1
    return `${key}: ein Cent neben dem Ergebnis am richtig geschriebenen Bestand`
  }) ?? null)
  // Ein um einen Monat zu spät gelesener Monat ist nicht gedeckt: Der krumme Bestand trägt in jedem verglichenen Jahr eine
  // krumm geschriebene Stufe von Vorauszahlung, Kaltmiete und Personenzahl. Hier rechnet „der Kern von heute“ so, als läse
  // er jede dieser Stufen einen Monat später (derselbe Bestand, richtig geschrieben, Stufen um einen Monat verschoben).
  {
    const crooked = a.example()
    const options = a.exampleOptions?.() ?? {}
    const straight = straightOf(crooked) ?? assert.fail('ohne richtig geschriebenen Bestand')
    const steps = (stock: CompareStock): string => JSON.stringify((stock.tenancies[0]?.prepayments ?? []).map((x) => x.from))
    assert.match(steps(crooked), /"20(2[4-8])-\d"|"\d\d\.20(2[4-8])"|"20(2[4-8])-\d\d-01"/, `keine krumme Stufe im verglichenen Jahr: ${steps(crooked)}`)
    const base = baseCompareStock(2)
    const late = withYearlySteps(base, 1)
    assert.notEqual(steps(late), steps(withYearlySteps(base)))
    const reference = currentOutputs(straight, options)
    const lateOutputs = currentOutputs(late, options)
    const read = judge('kern029', crooked, unfinished(lateOutputs), lateOutputs, COMPARE_TODAY, null, reference)
    // Was an keiner Stufe hängt (Verbrauch je Zähler etwa), gleicht weiter dem richtig gelesenen Bestand und bleibt gedeckt;
    // jede Art von Ergebnis, die Vorauszahlung, Miete oder Personen trägt, ist rot.
    const red = new Set(read.unexplained.map((d) => (d.at ?? d.path).split('/')[0]))
    for (const kind of ['abrechnung', 'mietkonto', 'steuer']) assert.ok(red.has(kind), `${kind} bleibt gedeckt, obwohl jede Stufe einen Monat zu spät gilt: rot sind nur ${[...red].join(', ')}`)
    // Zur Gegenprobe derselbe Weg mit dem Kern, wie er ist: alles erklärt.
    const right = currentOutputs(crooked, options)
    assert.equal(judge('kern029', crooked, unfinished(right), right, COMPARE_TODAY, null, reference).unexplained.length, 0)
  }
  // Ohne den richtig geschriebenen Bestand als Maß deckt der Eintrag nichts: Derselbe krumme Bestand, unbekannter Herkunft.
  const orphan = structuredClone(a.example())
  assert.ok(compareStock(KERNELS.kern029, 'kern029', orphan, a.exampleOptions?.() ?? {}).unexplained.length > 0)
})

test('Woran 0.29.0 nicht fertig wird (Einzug „2023-7-1“ mit Zahlungstag „01.07.2023“): Der Kern von heute und kernBasis enden dort und rechnen wie richtig geschrieben', () => {
  const straight = baseCompareStock(7)
  const loose = (day: string): string => `${day.slice(0, 4)}-${Number(day.slice(5, 7))}-${Number(day.slice(8))}`
  const german = (day: string): string => `${day.slice(8)}.${day.slice(5, 7)}.${day.slice(0, 4)}`
  const crooked = { ...straight, tenancies: straight.tenancies.map((t) => ({ ...t, start: loose(t.start) })), payments: straight.payments.map((p) => ({ ...p, date: german(p.date) })) }
  assert.ok(hangs029(crooked) && !hangs029(straight))
  const options = { rotate: 7 }
  const [now, reference] = [currentOutputs(crooked, options), currentOutputs(straight, options)]
  const beside = compareOutputs(reference, now, { numbersOnly: true }).differences.filter((d) => !/\.notices\{\+stock\.day-read[^}]*\}$/.test(d.path))
  assert.deepEqual(beside.slice(0, 3), [], 'Der Kern von heute rechnet am krummen Bestand anders als am richtig geschriebenen')
  assert.deepEqual(compareStock(KERNELS.kernBasis, 'kernBasis', crooked, { ...options, nowOutputs: now }).unexplained.slice(0, 3), [])
  // Und 0.29.0 wird daran wirklich nicht fertig: in einem eigenen Prozess, mit kurzer Frist.
  assert.equal(outputsInChild('kern029', crooked, COMPARE_TODAY, options, 6000), null, '0.29.0 wird an diesem Bestand fertig: `hangs029` in kernelStocks.ts stimmt nicht mehr')
})

test('Personenschlüssel (#1421, #1416): ein Cent mehr beim Mieter, ein Hinweis an einer anderen Position und an einer Wohnung sind nicht gedeckt', () => {
  const gap = allowed('personen-tage-ohne-einheit')
  // Ein Mieter trägt an einer Position nach Personen einen Cent mehr, als die Rohwerte sagen.
  mustNotCover(gap.id, gap.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const row = records(value.statements).flatMap((st) => records(st.rows)).find((r) => r.key === 'persons' && numberOf(r, 'shareCents') > 0)
    if (!row) return undefined
    row.shareCents = numberOf(row, 'shareCents') + 1
    return `${key}: ein Cent mehr in der Zeile eines Mieters`
  }) ?? null)
  // Der Hinweis „Zeit ohne Personen“ an einer Position nach Fläche, deren Verteilung sich nicht geändert hat.
  mustNotCover(gap.id, gap.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const said = records(value.notices).find((n) => n.code === 'persons.gap' && isRecord(n.subject))
    if (!said || !isRecord(said.subject)) return undefined;
    (value.notices as Loose[]).push({ ...said, subject: { ...said.subject, id: 'garten' } })
    return `${key}: derselbe Hinweis an der Position nach Fläche`
  }) ?? null)
  // Anlage V: An einer Position „laut Abrechnung“ ist der private Teil 100 Cent höher als der Eigenanteil der Abrechnung, der
  // abziehbare entsprechend niedriger (die Summe stimmt weiter).
  mustNotCover(gap.id, gap.example(), (now) => firstOf(now, 'steuer', (value, key) => {
    const items = records(isRecord(value.expenses) ? value.expenses.items : [])
    const row = items.find((x) => x.allocation === 'settlement' && numberOf(x, 'deductibleCents') >= 100)
    if (!row || !isRecord(value.expenses)) return undefined
    row.privateCents = numberOf(row, 'privateCents') + 100
    row.deductibleCents = numberOf(row, 'deductibleCents') - 100
    value.expenses.privateCents = numberOf(value.expenses, 'privateCents') + 100
    value.expenses.deductibleCents = numberOf(value.expenses, 'deductibleCents') - 100
    return `${key}: 100 Cent von abziehbar nach privat an ${String(row.costItemId)}`
  }) ?? null)
  // Die fehlende Personenzahl an einer Wohnung, die kein Zimmer ist: Das deckt nur der Hinweis am Zimmer.
  const room = allowed('hinweis-zimmer-ohne-personenzahl')
  mustNotCover(room.id, room.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const said = records(value.notices).find((n) => n.code === 'basis.self-no-persons' && isRecord(n.subject))
    if (!said || !isRecord(said.subject)) return undefined;
    (value.notices as Loose[]).push({ ...said, subject: { ...said.subject, id: 'geht' } })
    return `${key}: derselbe Hinweis an der Wohnung „geht“`
  }) ?? null)
})

// ---------- Verteilung nach Personen, Vorwegabzug und früherer Nutzungswechsel (#1428, #1422, #1424, #1429) ----------

// Ein Mieter trägt an der ersten Position, die `pick` nimmt, `cents` mehr.
const moreForTenant = (cents: number, pick: (row: Loose) => boolean) => (now: Outputs): string | null => firstOf(now, 'abrechnung', (value, key) => {
  const row = records(value.statements).flatMap((st) => records(st.rows)).find((r) => pick(r) && numberOf(r, 'shareCents') > 0)
  if (!row) return undefined
  row.shareCents = numberOf(row, 'shareCents') + cents
  return `${key}: ${cents} Cent mehr in der Zeile eines Mieters`
}) ?? null
// Beim Vermieter wandern `cents` von einem Grund zum anderen, die Summe seiner Zeile stimmt weiter.
const moveReason = (cents: number, from: string, to: string) => (now: Outputs): string | null => firstOf(now, 'abrechnung', (value, key) => {
  const landlord = isRecord(value.landlord) ? records(value.landlord.rows) : []
  for (const row of landlord) {
    const [source, target] = [from, to].map((reason) => records(row.landlordParts).find((p) => p.reason === reason))
    if (!source || numberOf(source, 'cents') < cents) continue
    source.cents = numberOf(source, 'cents') - cents
    if (target) target.cents = numberOf(target, 'cents') + cents
    else (row.landlordParts as Loose[]).push({ reason: to, cents })
    return `${key}: ${cents} Cent von ${from} nach ${to} an ${String(row.costItemId)}`
  }
  return undefined
}) ?? null

// `cents` mehr Eigenanteil statt Leerstand oder Rest an der ersten geänderten Position, stimmig in Abrechnung, Rohwerten und Anlage V.
const moreSelfUse = (cents: number) => (now: Outputs, old: Outputs): string | null => {
  const rowsOf = (value: unknown): Loose[] => (isRecord(value) && isRecord(value.landlord) ? records(value.landlord.rows) : [])
  const bump = (x: unknown, key: string, by: number): void => { if (isRecord(x) && typeof x[key] === 'number') x[key] += by }
  const others = ['mainMeterRest', 'vacancy', 'outsideUnit']
  const hit = firstOf(now, 'abrechnung', (value, key) => {
    const row = rowsOf(value).find((r) => records(r.landlordParts).some((p) => p.reason === 'selfUse')
      && JSON.stringify(rowsOf(old[key]).find((o) => o.costItemId === r.costItemId)?.landlordParts) !== JSON.stringify(r.landlordParts))
    if (!row) return undefined
    const parts = records(row.landlordParts)
    const other = parts.find((p) => others.includes(String(p.reason)))
    bump(parts.find((p) => p.reason === 'selfUse'), 'cents', cents)
    if (other) bump(other, 'cents', -cents)
    else (row.landlordParts as Loose[]).push({ reason: 'vacancy', cents: -cents })
    bump(value, 'selfUsedShareCents', cents)
    return { key, id: row.costItemId, category: row.category, other: other?.reason ?? 'vacancy' }
  })
  if (!hit) return null
  for (const trace of records(now[hit.key.replace('abrechnung/', 'rohwerte/')]).filter((t) => t.costItemId === hit.id)) for (const line of records(trace.lines)) {
    const by = line.recipient === 'selfUse' ? cents : line.recipient === hit.other ? -cents : 0
    bump(line, 'cents', by)
    bump(line, 'exact', by)
  }
  for (const [key, value] of Object.entries(now)) {
    if (!key.startsWith('steuer/') || !isRecord(value) || !isRecord(value.expenses)) continue
    const entry = records(value.expenses.items).find((x) => x.costItemId === hit.id)
    if (!entry) continue
    const groups = records(value.expenses.groups)
    for (const x of [entry, value.expenses, ...groups.filter((g) => g.group === entry.group), ...groups.flatMap((g) => records(g.categories)).filter((g) => g.category === entry.category)]) {
      bump(x, 'privateCents', cents)
      bump(x, 'deductibleCents', -cents)
    }
    for (const field of ['selfUsedShareCents', 'surplusPaidCents', 'surplusReceivedCents', 'surplusSollCents']) bump(value, field, cents)
    entry.deductiblePercent = Math.round((numberOf(entry, 'deductibleCents') / numberOf(entry, 'amountCents')) * 10000) / 100
  }
  return `${hit.key}: ${cents} Cent mehr Eigenanteil an ${String(hit.id)}, überall gleich`
}

test('Hausverbrauch nach einem Hauptzählertausch (#1545): Ein falscher Verbrauch und ein falscher Tag sind nicht gedeckt', () => {
  const entry = allowed('hausverbrauch-nach-hauptzaehlertausch')
  for (const [field, by] of [['value', 1], ['coveredDays', -1]] as const) mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'verbrauch-wohnung', (value, key) => {
    const row = (Array.isArray(value.rows) ? value.rows as unknown[] : []).filter(isRecord).find((r) => r.place === 'house')
    const current = row?.current
    if (!isRecord(current) || !key.endsWith('2025-01')) return undefined
    current[field] = numberOf(current, field) + by
    return `${key}: ${field} um ${by} verändert`
  }) ?? null)
})

test('Hauptzähler und Personen (#1424, #1429, #1448, #1450, #1469 bis #1475, #1483, #1495, #1539, #1545, #1580): Ein falscher Eigenanteil ist nicht gedeckt, auch wenn alles zusammenpasst, ebenso ein Cent beim Mieter', () => {
  const issues = [1424, 1429, 1448, 1450, 1469, 1471, 1473, 1474, 1475, 1483, 1495, 1539, 1545, 1580]
  // Der weitere Zähler ohne Messwert ändert keinen Betrag; er hat einen eigenen Test.
  const entries = ALLOWED_DIFFERENCES.filter((x) => issues.includes(x.issue) && !['weiterer-zaehler-misst-noch-nicht', 'verbrauch-vergessener-zaehler', 'hausverbrauch-nach-hauptzaehlertausch', 'teilnehmer-ohne-messwert-hinter-dem-hauptzaehler'].includes(x.id))
  assert.deepEqual([...new Set(entries.map((x) => x.issue))].sort((a, b) => a - b), issues)
  for (const entry of entries) {
    // Ohne eigenen Anteil an der Position (Boiler oder Lücke beim Mieter) gibt es nichts zu verfälschen.
    if (![1473, 1539].includes(entry.issue)) for (const cents of [1000, -1000]) mustNotCover(entry.id, entry.example(), moreSelfUse(cents))
    // Bei #1424 wandert nur der Grund beim Vermieter; die Mieter prüft der nächste Test. Im Bestand zu #1448 wohnt kein Mieter.
    if (![1424, 1448].includes(entry.issue)) mustNotCover(entry.id, entry.example(), moreForTenant(1, () => true))
  }
})

test('Getauschter Zwischenzähler und „nicht vereinbart“ (#1554, #1547): Ein Cent beim Mieter ist nicht gedeckt, auch nicht vom Vermieter genommen', () => {
  for (const id of ['zwischenzaehler-ohne-luecke-getauscht', 'nicht-vereinbart-ohne-restcent']) {
    for (const cents of [1, -1]) mustNotCover(id, allowed(id).example(), moreForTenant(cents, () => true))
    // Stimmig in Rohwerten und Abrechnung: ein Cent vom Mieter zum Vermieter oder zurück.
    for (const cents of [1, -1]) mustNotCover(id, allowed(id).example(), (now) => {
      const key = Object.keys(now).find((k) => k.startsWith('rohwerte/') && k.endsWith('/2025-01')) ?? assert.fail('keine Rohwerte')
      const lines = records(records(now[key])[0]?.lines)
      const [tenant, landlord] = [lines.find((l) => !l.landlord), lines.find((l) => l.landlord)]
      if (!tenant || !landlord) return null
      tenant.cents = numberOf(tenant, 'cents') + cents
      landlord.cents = numberOf(landlord, 'cents') - cents
      return `${cents} Cent zwischen Mieter und Vermieter`
    })
  }
})

test('Weiterer Zähler ohne Messwert (#1471): Der Hinweis an einem abgelesenen Zähler ist nicht gedeckt, geänderte Tage im Bericht auch nicht', () => {
  const entry = allowed('weiterer-zaehler-misst-noch-nicht')
  if (!entry) return assert.fail('Eintrag fehlt')
  mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const hint = (value.notices as Loose[]).find((n) => n.code === 'meter.unit-not-read')
    if (!hint) return undefined
    hint.subject = { kind: 'meter', id: 'ze' }
    return `${key}: Der Hinweis hängt am abgelesenen Zähler`
  }) ?? null)
  mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'verbrauch-wohnung', (value, key) => {
    const row = records(value.rows).find((r) => r.unitId === 'e')
    if (!row || !isRecord(row.current)) return undefined
    row.current.coveredDays = 200
    return `${key}: 200 statt 365 Tage`
  }) ?? null)
})

test('Vergessener Zähler im Bericht (#1471): Eine andere Zahl als kein Tag ist nicht gedeckt, ebenso kein Tag an einem abgelesenen Zähler', () => {
  const entry = allowed('verbrauch-vergessener-zaehler')
  if (!entry) return assert.fail('Eintrag fehlt')
  for (const [unitId, days] of [['e', 200], ['m', 0]] as const) mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'verbrauch-wohnung', (value, key) => {
    const row = records(value.rows).find((r) => r.unitId === unitId)
    if (!row || !isRecord(row.current)) return undefined
    row.current.coveredDays = days
    return `${key}: ${days} Tage an ${unitId}`
  }) ?? null)
})

test('Zählertausch in der Übersicht (#1496): Eine verschwiegene, eine verschobene und eine erfundene Lücke sind nicht gedeckt', () => {
  const entry = allowed('zaehlertausch-in-der-uebersicht')
  if (!entry) return assert.fail('Eintrag fehlt')
  const overview = (meterId: string, gap: Loose | null) => (now: Record<string, unknown>): string | null => {
    const key = Object.keys(now).filter((k) => k.startsWith('verbrauch/') && k.endsWith('/2025-01')).sort()[0]
    const row = key === undefined ? undefined : records(now[key]).find((r) => r.meterId === meterId)
    if (!row) return null
    Object.assign(row, { periodCovered: gap === null, periodGap: gap })
    return `${key}: Lücke ${JSON.stringify(gap)} an ${meterId}`
  }
  mustNotCover(entry.id, entry.example(), overview('zn', { from: '2025-01-01', to: '2025-06-30' }))
  mustNotCover(entry.id, entry.example(), overview('zm', { from: '2025-01-01', to: '2025-01-31' }))
  // Mit Tagen zwischen den beiden Zählern: Sie nicht zu nennen, ist nicht gedeckt.
  const stock = entry.example()
  const apart = { ...stock, readings: stock.readings.flatMap((r) => (r.meterId === 'zn' && r.date === '2024-12-31' ? [r, { ...r, id: 'mitte', date: '2025-02-28', value: 35 }] : r.meterId === 'ze' && r.date < '2025-01-01' ? (r.date === '2024-12-20' ? [{ ...r, date: '2025-04-30' }] : []) : [r])) }
  mustNotCover(entry.id, apart, overview('zn', null))
  mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'verbrauch-wohnung', (value, key) => {
    const row = records(value.rows).find((r) => r.unitId === 'e')
    if (!row || !isRecord(row.current)) return undefined
    row.current.gaps = [{ meter: 'zn', from: '2025-01-01', to: '2025-03-31' }]
    return `${key}: erfundene Lücke`
  }) ?? null)
})

test('Tausch mit Abstand (#1496): Die Frage nach dem alten Zähler ist nur an ihm gedeckt, und nur mit Abstand', () => {
  const entry = allowed('zaehlertausch-in-der-uebersicht')
  const said = (stock: CompareStock, prefix: string, meterId: string) => mustNotCover(entry.id, stock, (now) => {
    const key = Object.keys(now).find((k) => k.startsWith(prefix) && k.endsWith('/2025-01'))
    const value = key === undefined ? undefined : now[key]
    const row = prefix === 'verbrauch/' ? records(value).find((r) => r.meterId === meterId) : value
    if (!isRecord(row)) return null
    row.notices = [...records(row.notices), { code: 'meter.replaced-late', level: 'warning', title: 'Ausgetauscht oder vergessen?', text: 'erfunden', subject: { kind: 'meter', id: meterId } }]
    return `${key}: erfunden an ${meterId}`
  })
  for (const prefix of ['verbrauch/', 'abrechnung/']) {
    said(meterGapHouse('late'), prefix, 'ze')
    said(meterGapHouse('swapped'), prefix, 'zn')
  }
})

test('Hinweise zu Zählerständen (#1510): gedeckt nur am richtigen Zähler und nur in der richtigen Lage', () => {
  const invent = (stock: CompareStock, code: string, subject: Loose) => mustNotCover('hinweise-zu-zaehlerstaenden', stock, (now) => firstOf(now, 'abrechnung', (value, key) => {
    if (!Array.isArray(value.notices) || !key.endsWith('/2025-01')) return undefined
    value.notices = [...value.notices, { code, level: 'warning', title: 'x', text: 'erfunden', subject }]
    return `${key}: erfunden an ${String(subject.id)}`
  }) ?? null)
  const meter = (id: string): Loose => ({ kind: 'meter', id })
  // Der Stand fällt nur bei „zm“; abgelesen sind alle; die Zahl der Personen spielt hier keine Rolle.
  invent(meterGapHouse('dent'), 'meter.negative', meter('ze'))
  invent(meterGapHouse('dent'), 'meter.unit-not-read', meter('ze'))
  invent(meterGapHouse('dent'), 'basis.self-no-persons', { kind: 'unit', id: 'e' })
  // Ohne Ablesung an der eigenen Wohnung ist der Hinweis gedeckt, an der vermieteten nicht.
  const dent = meterGapHouse('dent')
  const without = (meterId: string): CompareStock => ({ ...dent, readings: dent.readings.filter((r) => r.meterId !== meterId && r.date !== '2025-06-30') })
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', without('ze')).unexplained, [])
  invent(without('zm'), 'meter.unit-not-read', meter('zm'))
  // Nach Personen verteilter Allgemeinverbrauch: gedeckt ohne Personenzahl, sonst nicht.
  const byPersons = (selfPersons: number | null): CompareStock => ({
    ...dent, readings: dent.readings.filter((r) => r.date !== '2025-06-30'),
    units: dent.units.map((u) => (u.id === 'e' ? { ...u, participates: true, selfPersons } : u)),
    costItems: dent.costItems.map((x) => ({ ...x, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } })),
  }) as CompareStock
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', byPersons(null)).unexplained, [])
  invent(byPersons(2), 'basis.self-no-persons', { kind: 'unit', id: 'e' })
})

test('Überschnittene Ablesungen (#1510): Die Frage in der Übersicht ist nur am abgelösten Zähler gedeckt', () => {
  const late = meterGapHouse('late')
  const stock = {
    ...late, readings: late.readings.flatMap((r) => (r.meterId === 'zn' && r.date === '2024-06-30' ? [r, { ...r, id: 'halb', date: '2025-06-30', value: 60 }] : r.meterId === 'ze' ? (r.date === '2025-12-31' ? [r, { ...r, id: 'neu', date: '2025-06-20', value: 0 }] : []) : [r])),
  } as CompareStock
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock).unexplained, [])
  mustNotCover('zaehlertausch-in-der-uebersicht', stock, (now) => {
    const key = Object.keys(now).find((k) => k.startsWith('verbrauch/') && k.endsWith('/2025-01'))
    const row = key === undefined ? undefined : records(now[key]).find((r) => r.meterId === 'ze')
    if (!row) return null
    row.notices = [...records(row.notices), { code: 'meter.replaced-late', level: 'warning', title: 'x', text: 'erfunden', subject: { kind: 'meter', id: 'ze' } }]
    return `${key}: erfunden an ze`
  })
})

test('Neuer Hauptzähler wenige Tage vor dem Ende (#1496): Dass ihm die Zeit davor nicht fehlt, ist gedeckt, eine verschwiegene Lücke an einem Wohnungszähler nicht', () => {
  const stock = (unitId: string | null): CompareStock => {
    const base = meterGapHouse('dent')
    return {
      ...base, meters: [...base.meters, { ...base.meters[0], id: 'zneu', unitId, name: 'zneu' }],
      readings: [...base.readings.filter((r) => r.date !== '2025-06-30'), { id: 'n0', meterId: 'zneu', date: '2025-12-28', value: 0 }, { id: 'n1', meterId: 'zneu', date: '2026-12-31', value: 50 }],
    } as CompareStock
  }
  assert.deepEqual(compareStock(KERNELS.kern029, 'kern029', stock(null)).unexplained.filter((d) => d.path.startsWith('verbrauch')), [])
  mustNotCover('zaehlertausch-in-der-uebersicht', stock('m'), (now) => {
    const key = Object.keys(now).find((k) => k.startsWith('verbrauch/') && k.endsWith('/2025-01'))
    const row = key === undefined ? undefined : records(now[key]).find((r) => r.meterId === 'zneu')
    if (!row) return null
    Object.assign(row, { periodCovered: true, periodGap: null })
    return `${key}: Lücke an zneu verschwiegen`
  })
})

test('Überschneidung im Zimmer (#1495): Ein erfundener Hinweis auf fehlende Messwerte ist nicht gedeckt', () => {
  mustNotCover('ueberschneidung-im-zimmer-am-allgemeinverbrauch', overlappingRoomStock(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    if (!Array.isArray(value.notices)) return undefined
    value.notices = [...value.notices, { code: 'meter.unit-partial', level: 'warning', title: 'x', text: 'erfunden', subject: { kind: 'unit', id: 'a' } }]
    return `${key}: erfundene Lücke an a`
  }) ?? null, {})
})

test('Nur der Hauptzähler ist abgelesen (#1483): Ein Cent beim Mieter und ein verfälschtes Kennzeichen sind nicht gedeckt', () => {
  const entry = allowed('teilnehmer-ohne-messwert-hinter-dem-hauptzaehler')
  if (!entry) return assert.fail('Eintrag fehlt')
  mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const row = records(value.statements).flatMap((x) => records(x.rows)).find((r) => r.costItemId === 'wasser')
    if (!row) return undefined
    row.shareCents = 1
    return `${key}: 1 Cent beim Mieter`
  }) ?? null)
  mustNotCover(entry.id, entry.example(), (now) => {
    const key = Object.keys(now).find((k) => k.startsWith('rohwerte/') && records(now[k]).some((t) => t.costItemId === 'wasser' && t.forced === false))
    const trace = key === undefined ? undefined : records(now[key]).find((t) => t.costItemId === 'wasser')
    if (!trace) return null
    trace.forced = 'x'
    return `${key}: Kennzeichen verfälscht`
  })
})

test('Einträge zu #1428, #1422, #1447, #1424, #1429, #1448 und #1450: falsche Cent beim Mieter, ein falscher Grund beim Vermieter und ein Hinweis in die falsche Richtung sind nicht gedeckt', () => {
  const [lived, shop, own, earlier] = ['leerstand-ohne-flaeche-mit-wechsel', 'vorwegabzug-umbau-und-laden', 'leerstand-ist-eigenanteil-ohne-personenzahl', 'zaehler-nach-frueherem-nutzungswechsel'].map(allowed)
  if (!lived || !shop || !own || !earlier) return assert.fail('Eintrag fehlt')
  const persons = (row: Loose): boolean => row.key === 'persons'
  mustNotCover(lived.id, lived.example(), moreForTenant(1, persons))
  mustNotCover(lived.id, lived.example(), moveReason(100, 'vacancy', 'selfUse'))
  mustNotCover(shop.id, shop.example(), moreForTenant(1, () => true))
  // Der Hinweis zu fehlenden Personen entfällt an einem Mietverhältnis, dessen Einheit kein Laden für das ganze Jahr ist.
  mustNotCover(shop.id, shop.example(), (now, old) => firstOf(old, 'abrechnung', (value, key) => {
    (value.notices as Loose[]).push({ code: 'basis.tenancy-nonresidential-no-persons', level: 'warning', title: 'x', text: 'x', finding: 'x', subject: { kind: 'tenancy', id: 'ta' } })
    return now[key] === undefined ? undefined : `${key}: Der Hinweis fehlt an der Wohnung`
  }) ?? null)
  const nobody = allowed('vorwegabzug-umbau-niemand-traegt')
  if (!nobody) return assert.fail('Eintrag fehlt')
  mustNotCover(nobody.id, nobody.example(), moreForTenant(1, () => true))
  mustNotCover(nobody.id, nobody.example(), moveReason(100, 'selfUse', 'vacancy'))
  // Eine Seite ganz außerhalb (#1591): kein Cent mehr für einen Mieter, und der Hinweis „nicht verteilt“ entfällt nicht neben einer Position, die heute niemand trägt.
  const outside = allowed('vorwegabzug-seite-ganz-ausserhalb')
  if (!outside) return assert.fail('Eintrag fehlt')
  mustNotCover(outside.id, outside.example(), moreForTenant(1, () => true))
  mustNotCover(outside.id, outside.example(), moveReason(1, 'vacancy', 'selfUse'))
  mustNotCover(outside.id, outside.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const st = (value.statements as Loose[])[0]
    if (!st) return undefined
    st.rows = []
    return `${key}: Dem ersten Mieter fehlen seine Zeilen`
  }) ?? null)
  // Eine ganze neue Zeile: weder ein anderer Gesamtbetrag noch eine Menge, die nicht zum Anteil passt.
  for (const [field, value] of [['totalCents', 36501], ['basisText', '1 von 2 Flächentagen']] as const) mustNotCover(outside.id, outside.example(), (now) => firstOf(now, 'abrechnung', (sheet, key) => {
    const row = records(records(sheet.statements)[0]?.rows)[0]
    if (!row) return undefined
    row[field] = value
    return `${key}: ${field} der neuen Zeile verfälscht`
  }) ?? null)
  // Bei fehlender Personenzahl wandert genau der Leerstand der eigenen Tage, kein Euro mehr oder weniger, und kein Mieterbetrag.
  mustNotCover(own.id, own.example(), moveReason(100, 'selfUse', 'vacancy'))
  mustNotCover(own.id, own.example(), moreForTenant(1, persons))
  // Früher selbst genutzt, längst vermietet: Der Eigenanteil steigt, der Hinweis entfällt. Das Gegenteil ist nicht gedeckt.
  mustNotCover(earlier.id, earlier.example(), moreForTenant(2, () => true))
  // Leeres Zimmer neben dem eigenen (#1450): kein Rückfluss in den Leerstand, kein Mieterbetrag.
  const ownRoom = allowed('leeres-zimmer-ist-eigenanteil-ohne-personenzahl')
  if (!ownRoom) return assert.fail('Eintrag fehlt')
  mustNotCover(ownRoom.id, ownRoom.example(), moreForTenant(1, () => true))
  mustNotCover(ownRoom.id, ownRoom.example(), moveReason(100, 'selfUse', 'noDevices'))
  // Lücke im Zähler der eigenen Wohnung (#1448): Der Eigenanteil steigt, kein Euro fließt zurück, kein Mieter zahlt mehr.
  const ownGap = allowed('zaehler-luecke-eigene-wohnung')
  if (!ownGap) return assert.fail('Eintrag fehlt')
  mustNotCover(ownGap.id, ownGap.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    value.selfUsedShareCents = 0
    return `${key}: kein Eigenanteil`
  }) ?? null)
  // „Wohnung ohne Zähler“ entfällt nur, wo eine früher vermietete Wohnung jetzt selbst genutzt ist.
  mustNotCover(earlier.id, earlier.example(), (now, old) => firstOf(old, 'abrechnung', (value, key) => {
    (value.notices as Loose[]).push({ code: 'meter.unit-without-meter', level: 'warning', title: 'x', text: 'x', finding: 'x', subject: { kind: 'unit', id: 'x' } })
    return now[key] === undefined ? undefined : `${key}: Der Hinweis auf eine Wohnung ohne Zähler fehlt`
  }) ?? null)
})

// ---------- Der Vergleich findet Fehler ----------

// Ein Kern, der sich in genau einer Funktion vom Kern von heute unterscheidet.
const brokenKernel = (change: (result: ReturnType<Kernel['calc']['computeSettlement']>) => void): Kernel => ({
  ...CURRENT_KERNEL,
  calc: {
    ...CURRENT_KERNEL.calc,
    computeSettlement: (snapshot, options) => {
      const result = CURRENT_KERNEL.calc.computeSettlement(snapshot, options)
      change(result)
      return result
    },
  },
})

// ---------- Hauptzähler: bewohnte Tage bei Überschneidung und Nutzungswechsel (#1408) ----------

// Wasser 1.000 € nach Verbrauch, Hauptzähler 300 m³, eine selbstgenutzte Wohnung ohne Zähler und die Wohnung x mit Zähler (60 m³).
const meterStock = (o: { x?: Loose, tenancies: [string, string, string | null][], read: [string, string], may?: boolean }): CompareStock => {
  const [period, from, to] = o.may ? ['2025-05', '2025-04-30', '2026-04-30'] : ['2026-01', '2025-12-31', '2026-12-31']
  const unit = (id: string, over: Loose) => ({ id, propertyId: 'h', name: id, areaM2: 50, participates: true, localRents: [], ...over })
  return {
    properties: [{ id: 'h', name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, ...(o.may ? { periodRules: { startMonth: 5, changes: [] } } : {}) }],
    units: [unit('eigen', { participates: false, selfUsed: true, selfPersons: 2 }), unit('x', o.x ?? {})],
    tenancies: o.tenancies.map(([id, start, end]) => ({ id, unitId: 'x', tenantName: id, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }] })),
    costItems: [{ id: 'w', propertyId: 'h', period, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }],
    meters: [{ id: 'hz', propertyId: 'h', unitId: null, type: 'kaltwasser', name: 'Haupt', unit: 'm³' }, { id: 'zx', propertyId: 'h', unitId: 'x', type: 'kaltwasser', name: 'x', unit: 'm³' }],
    readings: [{ id: 'r1', meterId: 'hz', date: from, value: 0 }, { id: 'r2', meterId: 'hz', date: to, value: 300 }, { id: 'r3', meterId: 'zx', date: o.read[0], value: 0 }, { id: 'r4', meterId: 'zx', date: o.read[1], value: 60 }],
    payments: [], closedSettlements: [],
  } as unknown as CompareStock
}
const METER_ENTRY = 'zaehler-lueckenlos-bei-ueberschneidung'
const against029 = (stock: CompareStock, options: CompareOptions = {}) => compareStock(KERNELS.kern029, 'kern029', stock, { asOf: '2028-06-30', ...options })

test('Eigene Heizkostenabrechnung (#1425): gedeckt ist nur, was 0.29.0 mit berichtigtem Auszug ausgibt; ein Cent daneben und eine Überschneidung sind es nicht', () => {
  const units = [selfUnit('a', 70, { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }), selfUnit('b', 70)]
  const stock = (tenancies: Tenancy[], unitA: Partial<Unit> = {}): Snapshot => selfSnapshot({
    units: units.map((u) => (u.id === 'a' ? { ...u, ...unitA } : u)), tenancies: [...tenancies, selfTenancy('B', 'b', '2020-01-01', null)],
  })
  const judged = (snapshot: Snapshot, change: (now: Outputs) => void = () => {}): number => {
    const fresh = () => ({ mod: 'calc.ts', fn: 'computeSettlement', args: [structuredClone(snapshot)] })
    const nowOutputs = structuredClone(callOutputs(CURRENT_KERNEL, fresh, 'fall', COMPARE_TODAY, { strict: true }))
    change(nowOutputs)
    const c = compareCall(KERNELS.kern029, 'kern029', fresh, 'fall', { nowOutputs })
    assert.ok(c.differences.length > 0, 'keine Abweichung gegen 0.29.0')
    return c.unexplained.length
  }
  const running = stock([selfTenancy('A', 'a', '2020-01-01', null)])
  assert.equal(judged(running), 0)
  const row = (now: Outputs, tenancy: string, field: string, by: number): void => {
    const [, settlement] = Object.entries(now).find(([key]) => key.startsWith('abrechnung/')) ?? assert.fail('keine Abrechnung')
    const st = (settlement as ComputedSettlement).statements.find((x) => x.tenancyId === tenancy) ?? assert.fail(tenancy)
    const target = (field === 'shareCents' ? st.rows[0] : st) as unknown as Record<string, number>
    target[field] = (target[field] ?? 0) + by
  }
  for (const [tenancy, field, by] of [['A', 'shareCents', 1], ['A', 'balanceCents', 1], ['A', 'suggestedMonthlyCents', 100], ['B', 'totalShareCents', -1]] as const) {
    assert.ok(judged(running, (now) => row(now, tenancy, field, by)) > 0, `${tenancy} ${field}`)
  }
  // Eine Überschneidung ohne Tag außerhalb der Vermietung ist nicht diese Lage: Sie deckt der Eintrag zu #1426, ein Cent daneben nicht.
  const overlap = stock([selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-31', null)], { usageChanges: [] })
  assert.equal(judged(overlap), 0)
  for (const [tenancy, field] of [['A1', 'shareCents'], ['A2', 'balanceCents'], ['B', 'totalShareCents']] as const) {
    assert.ok(judged(overlap, (now) => row(now, tenancy, field, 1)) > 0, `Überschneidung, ${tenancy} ${field}`)
  }
})

test('Überschneidung in der eigenen Heizkostenabrechnung (#1426) und Zeile über 0 € (#1436): falsche Werte in Rohwerten, Abrechnung, Export, Probelauf und Anlage V sind nicht gedeckt', () => {
  const overlap = allowed('heizung-ueberschneidung')
  // Zwei Mieter tauschen 100 Cent: Die Summe der Position stimmt, der Anteil nicht.
  mustNotCover(overlap.id, overlap.example(), (now) => {
    for (const [key, list] of Object.entries(now)) {
      if (!key.startsWith('rohwerte/')) continue
      const lines = records(list).filter((t) => t.costItemId === 'gas-hp').flatMap((t) => records(t.lines)).filter((l) => l.landlord === false)
      const [a, b] = lines
      if (!a || !b) continue
      for (const field of ['exact', 'cents']) { a[field] = numberOf(a, field) + 100; b[field] = numberOf(b, field) - 100 }
      return `${key}: 100 Cent von einem Mieter zum anderen`
    }
    return null
  })
  for (const kind of ['abrechnung', 'export'] as const) {
    mustNotCover(overlap.id, overlap.example(), (now) => firstOf(now, kind, (value, key) => {
      const inside = kind === 'export' ? value.json : value
      const st = records(isRecord(inside) ? inside.statements : [])[0]
      if (!st) return undefined
      st.balanceCents = numberOf(st, 'balanceCents') + 1
      return `${key}: ein Cent im Saldo`
    }) ?? null)
  }
  // Der Verbrauch eines Mieters im Block der Heizung.
  mustNotCover(overlap.id, overlap.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const self = records(value.heating).map((h) => h.self).find(isRecord)
    const user = records(self?.units).flatMap((u) => records(u.users)).find((u) => u.role === 'tenancy')
    if (!user) return undefined
    user.heatingConsumption = numberOf(user, 'heatingConsumption') + 1
    return `${key}: eine Einheit mehr Verbrauch`
  }) ?? null)
  mustNotCover(overlap.id, overlap.example(), (now) => firstOf(now, 'probelauf', (value, key) => {
    const tenant = records(value.tenants)[0]
    if (!tenant) return undefined
    tenant.balanceCents = numberOf(tenant, 'balanceCents') + 1
    return `${key}: ein Cent im Probelauf`
  }) ?? null)
  // Zwei gleichzeitige Mietverhältnisse, die sich mit dem Eigenanteil genau aufheben
  const zero = { id: 'vermieterzeile-ueber-null', example: () => branchCase('eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung', 40).stock, options: branchCase('eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung', 40).options }
  // Anlage V: 100 Cent mehr privat, 100 weniger abziehbar an einer Position, die Summe stimmt.
  for (const entry of [{ id: overlap.id, example: overlap.example, options: overlap.exampleOptions?.() ?? {} }, zero]) mustNotCover(entry.id, entry.example(), (now) => firstOf(now, 'steuer', (value, key) => {
    const row = records(isRecord(value.expenses) ? value.expenses.items : []).find((x) => x.allocation === 'settlement' && numberOf(x, 'deductibleCents') >= 100)
    if (!row || !isRecord(value.expenses)) return undefined
    for (const o of [row, value.expenses]) { o.privateCents = numberOf(o, 'privateCents') + 100; o.deductibleCents = numberOf(o, 'deductibleCents') - 100 }
    return `${key}: 100 Cent von abziehbar nach privat an ${String(row.costItemId)}`
  }) ?? null, entry.options)
  // Die Zeile über 0 € mit einem Cent darin.
  mustNotCover(zero.id, zero.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const row = records(isRecord(value.landlord) ? value.landlord.rows : []).find((r) => r.shareCents === 0 && records(r.landlordParts).length > 1)
    if (!row) return undefined
    row.shareCents = 1
    return `${key}: ein Cent in der Zeile über 0 €`
  }) ?? null, zero.options)
})

test('Ferne Ablesung in einer geschätzten Wohnung (#1444): entsperrt und neu gefragt ist gedeckt, ein Cent daneben nicht', () => {
  // Der falsche Wert steht an einer Stelle, die ohnehin abweicht: einmal im Anteil eines Nutzers, einmal in der Summe des Vermieters.
  for (const [endRead, three, locked] of [[true, false, false], [false, true, true]] as const) {
    const { stock, options } = estimatedChangeCase(1, endRead, three)
    const asOf = options.asOf ?? COMPARE_TODAY
    const old = outputsOf(KERNELS.kern029, stock, asOf, options)
    const now = currentOutputs(stock, options)
    const heatOk = (side: Record<string, unknown>): unknown => ((side['abrechnung/objekt-1/2024-01'] as { heating: { self: { ok: boolean } }[] }).heating[0]?.self.ok)
    assert.deepEqual([heatOk(old), heatOk(now)], [locked, !locked])
    assert.deepEqual(judge('kern029', stock, old, now, asOf).unexplained.map((d) => d.path), [])
    const broken = structuredClone(now)
    const { heating, landlord } = broken['abrechnung/objekt-1/2024-01'] as { heating: { self: { units: { users: { heatingCents: number }[] }[] } }[]; landlord: { totalCents: number } }
    if (locked) landlord.totalCents += 1
    else (heating[0]?.self.units[0]?.users[0] ?? assert.fail()).heatingCents += 1
    const field = locked ? 'landlord.totalCents' : 'heating[0].self.units[0].users[0].heatingCents'
    assert.equal(judge('kern029', stock, old, broken, asOf).unexplained[0]?.path, `abrechnung/objekt-1/2024-01.${field}`)
  }
})

test('Ferne Ablesung neben einem fehlenden Stand (#1479): gefragt oder nach § 9b Abs. 3 geteilt ist gedeckt, ein Cent daneben nicht', () => {
  for (const status of [null, 'missed', 'impossible', 'imprecise', 'useReading']) {
    const { stock, options } = otherPotMissingCase(1, status)
    const asOf = options.asOf ?? COMPARE_TODAY
    const old = outputsOf(KERNELS.kern029, stock, asOf, options)
    const now = currentOutputs(stock, options)
    const heatOk = (side: Record<string, unknown>): unknown => ((side['abrechnung/objekt-1/2024-01'] as { heating: { self: { ok: boolean } }[] }).heating[0]?.self.ok)
    assert.deepEqual([heatOk(old), heatOk(now)], [true, status !== null], String(status))
    assert.deepEqual(judge('kern029', stock, old, now, asOf).unexplained.map((d) => d.path), [], String(status))
    const broken = structuredClone(now)
    const { landlord } = broken['abrechnung/objekt-1/2024-01'] as { landlord: { totalCents: number } }
    landlord.totalCents += 1
    assert.equal(judge('kern029', stock, old, broken, asOf).unexplained[0]?.path, 'abrechnung/objekt-1/2024-01.landlord.totalCents', String(status))
  }
})

test('Nur nach Fläche verteilt nach § 9a Abs. 2 (#1484): Die Frage entfällt, die Beträge sind die von 0.29.0 nach einer Antwort, ein Cent daneben nicht', () => {
  for (const status of [null, 'imprecise', 'useReading']) {
    const { stock, options } = overThresholdCase(1, status)
    const asOf = options.asOf ?? COMPARE_TODAY
    const old = outputsOf(KERNELS.kern029, stock, asOf, options)
    const now = currentOutputs(stock, options)
    const heatOk = (side: Record<string, unknown>): unknown => ((side['abrechnung/objekt-1/2024-01'] as { heating: { self: { ok: boolean } }[] }).heating[0]?.self.ok)
    assert.deepEqual([heatOk(old), heatOk(now)], [status !== null, true], String(status))
    assert.deepEqual(judge('kern029', stock, old, now, asOf).unexplained.map((d) => d.path), [], String(status))
    const broken = structuredClone(now)
    const { landlord } = broken['abrechnung/objekt-1/2024-01'] as { landlord: { totalCents: number } }
    landlord.totalCents += 1
    assert.equal(judge('kern029', stock, old, broken, asOf).unexplained[0]?.path, 'abrechnung/objekt-1/2024-01.landlord.totalCents', String(status))
  }
})

test('Verteilung nach Wohnfläche vereinbart (#1444): Nur die Frage und ihr Hinweis entfallen, kein Betrag ändert sich', () => {
  const { stock, options } = agreedAreaCase(1)
  const c = compareStock(KERNELS.kern029, 'kern029', stock, options)
  assert.deepEqual(c.unexplained.map((d) => d.path), [])
  assert.ok((c.used.get('ablesungsfrage-flaeche') ?? 0) >= 2, JSON.stringify([...c.used]))
})

test('Hauptzähler (#1408): gedeckt im Abrechnungszeitraum des Falls, auch wenn er nicht das Kalenderjahr ist', () => {
  const covered = (name: string, stock: CompareStock, options: CompareOptions = {}): void => {
    const c = against029(stock, options)
    assert.ok((c.used.get(METER_ENTRY) ?? 0) > 5, `${name}: der Eintrag deckt ${c.used.get(METER_ENTRY) ?? 0} Abweichungen`)
    assert.deepEqual(c.unexplained.map((d) => d.path), [], name)
  }
  // Kalenderjahr: Wohnung ab 01.04. außerhalb, der Mieter bleibt, Zähler bis 30.06.
  covered('Nutzungswechsel im Kalenderjahr', meterStock({ x: { usageChanges: [{ from: '2026-04-01', usage: 'ausgenommen' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2025-12-31', '2026-06-30'] }), { year: 2026 })
  // Mai bis April: Der Wechsel am 01.02.2026 und die Überschneidung im Februar 2026 liegen im Zeitraum 2025/26, nicht im Jahr 2025.
  covered('Nutzungswechsel, Mai bis April', meterStock({ may: true, x: { usageChanges: [{ from: '2026-02-01', usage: 'ausgenommen' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2025-04-30', '2026-01-31'] }))
  covered('Überschneidung, Mai bis April', meterStock({ may: true, tenancies: [['t1', '2024-01-01', '2026-02-28'], ['t2', '2026-02-01', '2026-03-31']], read: ['2025-04-30', '2026-03-31'] }))
  // Ein Wechsel am ersten Tag des Zeitraums ist keiner: Dort bindet der Eintrag nichts. Was abweicht, ist die Aufteilung nach Tagen ohne
  // Messwert (#1469), denn der Zähler ist erst ab 31.03. abgelesen; ganz abgelesen weicht nichts ab.
  const first = against029(meterStock({ x: { participates: false, usageChanges: [{ from: '2026-01-01', usage: 'vermietet' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2026-03-31', '2026-12-31'] }), { year: 2026 })
  assert.deepEqual([first.unexplained.length, first.used.has(METER_ENTRY), first.used.has('rest-nach-flaeche-und-tagen')], [0, false, true])
  const whole = against029(meterStock({ x: { participates: false, usageChanges: [{ from: '2026-01-01', usage: 'vermietet' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2025-12-31', '2026-12-31'] }), { year: 2026 })
  assert.deepEqual([whole.differences.length, whole.used.size], [0, 0])
})

test('Hauptzähler (#1408): Jede Lage deckt nur ihre Richtung, ein fremder Fehler in die andere bleibt unerklärt', () => {
  // Ein Kern, der eine Lücke übergeht: Was heute als Rest des Hauptzählers beim Vermieter bleibt, macht er zum Eigenanteil.
  const ignoresGap: Kernel = brokenKernel((r) => {
    const rest = r.landlord.rows.find((x) => x.costItemId === 'w')?.landlordParts?.find((p) => p.reason === 'mainMeterRest')
    if (rest) { rest.reason = 'selfUse'; r.selfUsedShareCents += rest.cents }
  })
  // Wohnung x ab 01.04. außerhalb, ihr Zähler lückenlos; daneben eine vermietete Wohnung e2, deren Zähler nur bis 31.05.
  // abgelesen ist. 0.29.0 lässt den Rest beim Vermieter, der Kern von heute teilt ihn nach Tagen ohne Messwert (#1469). Der
  // fehlerhafte Kern macht ihn ganz zum Eigenanteil. Das deckt weder der Nutzungswechsel („Eigenanteil gesunken“) noch #1469.
  const gap = meterStock({ x: { usageChanges: [{ from: '2026-04-01', usage: 'ausgenommen' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2025-12-31', '2026-12-31'] })
  const second = { ...gap, units: [...gap.units, { id: 'e2', propertyId: 'h', name: 'e2', areaM2: 50, participates: true, localRents: [] }], tenancies: [...gap.tenancies, { ...gap.tenancies[0], id: 't2', unitId: 'e2', tenantName: 't2' }],
    meters: [...gap.meters, { id: 'ze', propertyId: 'h', unitId: 'e2', type: 'kaltwasser', name: 'e2', unit: 'm³' }],
    readings: [...gap.readings, { id: 'r5', meterId: 'ze', date: '2025-12-31', value: 0 }, { id: 'r6', meterId: 'ze', date: '2026-05-31', value: 20 }] } as unknown as CompareStock
  assert.deepEqual(against029(second, { year: 2026 }).unexplained, [], 'ohne Fehler ist alles erklärt')
  const up = against029(second, { year: 2026, now: ignoresGap }).unexplained.map((d) => d.path)
  assert.ok(up.some((p) => p.endsWith('.selfUsedShareCents')), `Nutzungswechsel mit gestiegenem Eigenanteil bleibt unerklärt: ${JSON.stringify(up)}`)
})

test('Ein Cent an einem Mieter fällt auf: mit Pfad, beiden Werten und einem verkleinerten Bestand', () => {
  const stock = baseCompareStock(3)
  const oneCent = brokenKernel((r) => { const st = r.statements[0]; if (st) st.balanceCents += 1 })
  const c = compareStock(KERNELS.kernBasis, 'kernBasis', stock, { now: oneCent })
  assert.ok(c.unexplained.some((d) => /^abrechnung\/objekt-1\/[^.]+\.statements\[0\]\.balanceCents$/.test(d.path) && typeof d.old === 'number' && d.now === d.old + 1), JSON.stringify(c.unexplained.slice(0, 3)))
  const report = reportOf(KERNELS.kernBasis, 'kernBasis', stock, c, 'Probe', { now: oneCent })
  assert.match(report, /statements\[0\]\.balanceCents\n\s+kernBasis: -?\d+\n\s+heute: +-?\d+/)
  assert.match(report, /Bestand zum Nachstellen: .*mietfuchs-kernvergleich-kernBasis-Probe\.json/)
  const sizes = /Verkleinert auf: (.*)\./.exec(report)?.[1] ?? assert.fail(report)
  const items = Number(/costItems (\d+)/.exec(sizes)?.[1] ?? 0)
  assert.ok(items < stock.costItems.length / 2, `verkleinert auf ${sizes}, vorher ${stock.costItems.length} Kostenpositionen`)
})

test('Rohwerte zählen bitgleich: Eine Abweichung in der letzten Stelle, ein anderes Vorzeichen der Null und ein fehlendes Feld fallen auf', () => {
  assert.deepEqual(differencesOf({ exact: 0.1 + 0.2 }, { exact: 0.3 }).map((d) => d.path), ['.exact'])
  assert.deepEqual(differencesOf({ exact: 0 }, { exact: -0 }).map((d) => d.path), ['.exact'])
  assert.deepEqual(differencesOf({ exact: Number.NaN }, { exact: Number.NaN }), [])
  assert.deepEqual(differencesOf({ a: 1 }, { a: 1, b: 2 }), [{ path: '.b', old: undefined, now: 2 }])
  assert.deepEqual(differencesOf([1, 2], [1, 2, 3]).map((d) => d.path), ['.length', '[2]'])
  assert.deepEqual(differencesOf(new Map([['a', 1]]), new Map([['a', 2]])).map((d) => d.path), ['[0][1]'])
  // Gegen kern029 keine Sätze, aber jede Zahl, auch unter einem Feld, das sonst Sätze trägt (Durchsicht: `lines` stand
  // unter den Satzfeldern, und damit fielen die Rohwerte und die Zeilen der Rechnung ganz aus dem Vergleich).
  assert.deepEqual(differencesOf({ warnings: ['Ein alter Hinweis.'], cents: 1, name: 'Ein Satz von früher' }, { warnings: ['Ein neuer Hinweis.'], cents: 2, name: 'Ein Satz von heute' }, { numbersOnly: true }).map((d) => d.path), ['.cents'])
  assert.deepEqual(differencesOf({ lines: [{ recipient: 't1', exact: 1.5, cents: 2 }] }, { lines: [{ recipient: 't1', exact: 1.5000000000000002, cents: 2 }] }, { numbersOnly: true }).map((d) => d.path), ['.lines[0].exact'])
  assert.deepEqual(differencesOf({ legalBasis: { rate: 30, text: 'höchstens 30 Tage' }, info: { cents: 1 } }, { legalBasis: { rate: 40, text: 'höchstens 40 Tage' }, info: { cents: 2 } }, { numbersOnly: true }).map((d) => d.path), ['.info.cents', '.legalBasis.rate'])
  assert.deepEqual(differencesOf({ notices: [{ code: 'a', text: 'Ein alter Satz.', cents: 5 }] }, { notices: [{ code: 'a', text: 'Ein neuer Satz.', cents: 6 }] }, { numbersOnly: true }).map((d) => d.path), ['.notices{a}.cents'])
  // Eine Kennung ist kein Satz, auch unter einem Feld, das sonst Sätze trägt (Durchsicht: Der Grund einer Vermieterzeile,
  // Leerstand gegen Eigenanteil getauscht bei gleichen Cent, blieb gegen kern029 still; für die Steuer ist er erheblich).
  assert.deepEqual(differencesOf({ landlordParts: [{ reason: 'vacancy', cents: 5 }] }, { landlordParts: [{ reason: 'selfUse', cents: 5 }] }, { numbersOnly: true }).map((d) => d.path), ['.landlordParts[0].reason'])
  assert.deepEqual(differencesOf({ notices: [{ code: 'a.b', text: 'Ein Satz.' }] }, { notices: [{ code: 'a.c', text: 'Ein anderer Satz.' }] }, { numbersOnly: true }).map((d) => d.path), ['.notices{+a.c}', '.notices{-a.b}'])
  // Hinweise und Rechtswerte zählen nach ihrer Kennung, nicht nach ihrer Stelle: Ein neuer Hinweis vor den übrigen ist
  // eine Abweichung, nicht so viele, wie Hinweise folgen.
  assert.deepEqual(differencesOf({ notices: [{ code: 'b', cents: 1 }, { code: 'c', cents: 2 }] }, { notices: [{ code: 'a', cents: 9 }, { code: 'b', cents: 1 }, { code: 'c', cents: 3 }] }, { numbersOnly: true }).map((d) => d.path), ['.notices{+a}', '.notices{c}.cents'])
  assert.deepEqual(differencesOf({ notices: [{ code: 'b' }, { code: 'c' }] }, { notices: [{ code: 'a' }, { code: 'b' }, { code: 'c' }] }).map((d) => d.path), ['.notices.length', '.notices[0].code', '.notices[1].code', '.notices[2]'])
  assert.deepEqual(differencesOf({ info: { missing: ['1b', '4'] } }, { info: { missing: ['1b'] } }, { numbersOnly: true }).map((d) => d.path), ['.info.missing.length', '.info.missing[1]'])
  assert.deepEqual(differencesOf({ reason: 'vacancy' }, { reason: 'Ein Satz als Grund' }, { numbersOnly: true }).map((d) => d.path), ['.reason'])
  assert.deepEqual(differencesOf({ reason: 'Wegen des Auszugs' }, { reason: 'Wegen des Auszugs im Mai' }, { numbersOnly: true }), [])
  // Eine Liste von Sätzen darf gegen kern029 länger oder kürzer sein (neuere Hinweise); eine Liste mit Zahlen nicht.
  assert.deepEqual(differencesOf({ warnings: ['Ein Hinweis.'] }, { warnings: ['Ein Hinweis.', 'Noch ein Hinweis.'] }, { numbersOnly: true }), [])
  assert.deepEqual(differencesOf({ lines: [{ cents: 1 }] }, { lines: [{ cents: 1 }, { cents: 2 }] }, { numbersOnly: true }).map((d) => d.path), ['.lines.length', '.lines[1]'])
  assert.deepEqual(differencesOf({ id: 'a' }, { id: 'b' }, { numbersOnly: true }).map((d) => d.path), ['.id'])
  // Eine Ausgabe, die nur eine Seite hat, ist eine Abweichung und keine Lücke.
  assert.equal(compareOutputs({ 'steuer/x/2025': 1 }, {}).differences.length, 1)
})

test('Tausend Abweichungen in einer Ausgabe: jede wird gegen die Liste geprüft, auch die letzte', () => {
  const many = (last: number): Outputs => ({ 'verbrauch/x/2025': { ...Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`a${String(i).padStart(4, '0')}`, last === 0 ? 0 : 1])), statements: [{ suggestedMonthlyCents: last }] } })
  const { differences } = compareOutputs(many(0), many(100000))
  assert.equal(differences.length, 1001)
  assert.equal(differences.at(-1)?.path, 'verbrauch/x/2025.statements[0].suggestedMonthlyCents')
})

test('Zwei verschiedene Meldungen sind eine Abweichung, dieselbe Meldung zählt als abgelehnt', () => {
  const failed = (text: string): Outputs => ({ 'steuer/x/2025': { $fehler: text } })
  assert.deepEqual(compareOutputs(failed('Zeitraum ungültig'), failed('Zeitraum ungültig'), { numbersOnly: true }), { differences: [], notComparable: [], refused: ['steuer/x/2025'] })
  const c = compareOutputs(failed('Zeitraum ungültig'), failed("Cannot read properties of undefined (reading 'id')"), { numbersOnly: true })
  assert.deepEqual([c.refused, c.differences.map((d) => d.path)], [[], ['steuer/x/2025.$fehler']])
})

test('Ein Rohwert, der sich nur vor der Rundung ändert, fällt auf, auch wenn jeder Cent gleich bleibt', () => {
  const stock = baseCompareStock(3)
  const before = outputsOf(CURRENT_KERNEL, stock, COMPARE_TODAY, { rotate: 1 })
  const after = structuredClone(before)
  const key = Object.keys(after).find((k) => k.startsWith('rohwerte/') && Array.isArray(after[k]) && (after[k] as unknown[]).length > 0) ?? assert.fail('keine Rohwerte')
  const line = (after[key] as { lines: { exact: number }[] }[])[0]?.lines[0] ?? assert.fail('keine Zeile')
  line.exact = line.exact * (1 + Number.EPSILON)
  const c = judge('kernBasis', stock, before, after)
  assert.deepEqual(c.unexplained.map((d) => d.path), [`${key}[0].lines[0].exact`])
})

test('Ausgaben aus einem eigenen Prozess: nichts geht auf dem Weg verloren, und „im Stand nicht vorhanden“ bleibt erkennbar', () => {
  const sent = { zahl: 0.1 + 0.2, null: -0, keine: Number.NaN, fehlt: undefined, liste: [1, undefined, 3], karte: new Map([['a', 1]]), menge: new Set(['x']), tag: new Date('2025-01-02T00:00:00Z'), fn: () => 1, tief: { fn: () => 2, fehler: { $fehler: 'Meldung „mit Namen“' } } }
  const back = deserialize(serialize(withoutFunctions(sent))) as Record<string, unknown>
  assert.deepEqual(differencesOf(back, { ...sent, fn: undefined, tief: { fehler: sent.tief.fehler } }), [])
  assert.ok(Object.is(back.null, -0) && Number.isNaN(back.keine) && 'fehlt' in back && back.karte instanceof Map && back.menge instanceof Set && back.tag instanceof Date)
  // Die Marke eines Stands, der eine Ausgabe nicht kennt, kommt als Kopie an und zählt weiter als „nicht vergleichbar“
  // (Durchsicht: Vorher stand jede solche Ausgabe gegen 0.29.0 als Abweichung ohne Grund im Bericht).
  const old = frozenReadersOf({ ...KERNELS.kern029 }, {})
  assert.ok('$nichtVergleichbar' in (old.vorbehalte as object), 'kern029 kennt die Vorbehalte nicht')
  const copied = deserialize(serialize(old)) as Outputs
  const compared = compareOutputs(copied, frozenReadersOf(CURRENT_KERNEL, {}, { strict: true }), { numbersOnly: true })
  assert.deepEqual([compared.notComparable, compared.differences.map((d) => d.path)], [['vorbehalte'], []])
})

test('Verkleinern lässt nur stehen, woran die Abweichung hängt', () => {
  const stock = baseCompareStock(4)
  const target = stock.costItems[Math.floor(stock.costItems.length / 2)] ?? assert.fail('leer')
  const small = shrinkStock(stock, (s) => s.costItems.some((c) => c.id === target.id), 400)
  assert.deepEqual(small.costItems.map((c) => c.id), [target.id])
  assert.equal(small.payments.length, 0)
})

test('Fehlt im Kern von heute eine Funktion, die der Vergleich liest, scheitert der Lauf, statt beide Seiten „nicht vergleichbar“ zu nennen', () => {
  const renamed = { ...CURRENT_KERNEL, calc: { ...CURRENT_KERNEL.calc, taxReportFor: undefined } } as unknown as Kernel
  assert.throws(() => outputsOf(renamed, baseCompareStock(1), COMPARE_TODAY, { strict: true, rotate: 1 }), /calc\.taxReportFor gibt es im Kern von heute nicht mehr/)
  // Einem Stand darf sie fehlen; die Ausgabe heißt dann „nicht vergleichbar“ und zählt nicht als gleich.
  const c = compareStock(renamed, 'kern029', baseCompareStock(1), { rotate: 1 })
  assert.ok(c.notComparable.some((k) => k.startsWith('steuer/')))
})

test('Liste: Bestände, an denen zwei Lagen, eine eigene Heizperiode oder eine gerundete Quote zusammentreffen, sind erklärt', () => {
  // 1005 und 1081: Position aus der Heizkostenabrechnung mit eigenem Zeitraum. 1012: #1428 neben #1368. 1080: Die Quote der
  // verbilligten Vermietung entsteht aus ungerundeten Umlagen. 1034: Die Kürzung um 15 % (§ 12 HeizkostenV) fällt unter einen Cent.
  const edge = 'Kauf und Verkauf mit Zimmern hinter dem Hauptzähler und Zeit ohne Basis'
  for (const [name, seed] of [[edge, 1005], [edge, 1012], [edge, 1080], [edge, 1081], ['Verteilung', 1034]] as const) {
    const { stock, options } = name === 'Verteilung' ? distributionCase(seed, name) : branchCase(name, seed)
    const c = compareStock(KERNELS.kern029, 'kern029', stock, options)
    assert.ok(c.differences.length > 0, `${name} ${seed}: nichts weicht ab`)
    assert.deepEqual(c.unexplained.map((d) => d.path), [], `${name} ${seed}`)
  }
})

test('Wohnung mit Zimmern (#1453) und CO₂-Ausweis der Etagenheizung (#1432, #1455): ein Cent mehr privat und eine Summe über der Rechnung sind nicht gedeckt', () => {
  const rooms = allowed('zimmer-nicht-ausserhalb')
  mustNotCover(rooms.id, rooms.example(), (now) => firstOf(now, 'steuer', (value, key) => {
    const item = records(isRecord(value.expenses) ? value.expenses.items : []).find((i) => i.allocation === 'settlement' && typeof i.areaPrivateCents === 'number' && numberOf(i, 'deductibleCents') > 0)
    if (!item) return undefined
    item.deductibleCents = numberOf(item, 'deductibleCents') - 1
    item.privateCents = numberOf(item, 'privateCents') + 1
    return `${key}: ein Cent von abziehbar nach privat`
  }) ?? null, rooms.exampleOptions?.())
  const co2 = allowed('etagenheizung-co2-summe')
  mustNotCover(co2.id, co2.example(), (now) => firstOf(now, 'abrechnung', (value, key) => {
    const t = records(value.heating).flatMap((h) => records(isRecord(h.co2) ? h.co2.tenants : [])).at(-1)
    if (!t) return undefined
    t.tenantCents = numberOf(t, 'tenantCents') + 1
    return `${key}: ein Cent mehr beim Mieter, als die Rechnung hergibt`
  }) ?? null, co2.exampleOptions?.())
})

// Verschiebt Cent stimmig von abziehbar nach gekürzt: Position, Kostenart, Gruppe, Summe, Überschuss und Wohnung.
function shiftCut(sheet: Loose, item: Loose, cents: number, own?: Loose): boolean {
  const expenses = isRecord(sheet.expenses) ? sheet.expenses : assert.fail('keine Werbungskosten')
  const group = records(expenses.groups).find((g) => g.group === item.group)
  const category = records(group?.categories).find((x) => x.category === item.category)
  const unit = own ?? records(isRecord(sheet.cheapRent) ? sheet.cheapRent.units : []).find((u) => records(u.tenancies).some((t) => t.verdict === 'split'))
  if (!group || !category || !unit || cents === 0) return false
  for (const x of [item, group, category, expenses]) { x.deductibleCents = numberOf(x, 'deductibleCents') - cents; x.gratuitousCents = (typeof x.gratuitousCents === 'number' ? x.gratuitousCents : 0) + cents }
  for (const key of ['surplusPaidCents', 'surplusReceivedCents', 'surplusSollCents']) if (typeof sheet[key] === 'number') sheet[key] += cents
  unit.gratuitousCents = numberOf(unit, 'gratuitousCents') + cents
  return true
}

test('Rechenweg der Kürzung: ein fehlender Schritt, ein halber oder anderthalbfacher Anteil, die Fläche für alle Tage und Umlagen um 3 % sind nicht gedeckt', () => {
  // Jeder Fehler ist bis in alle Summen des Blatts stimmig; nur die Tagesrechnung (testing/taxByDay.ts) weiß es besser.
  const euro = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const cents = (text: string | undefined): number => Math.round(Number((text ?? '').replaceAll('.', '').replace(',', '.')) * 100)
  const RESULT = /= (-?[\d.]+,\d\d) € unentgeltlich/
  const units = (sheet: Loose): Loose[] => records(isRecord(sheet.cheapRent) ? sheet.cheapRent.units : [])
  const items = (sheet: Loose): Loose[] => records(isRecord(sheet.expenses) ? sheet.expenses.items : [])
  const cutSteps = (item: Loose): Loose[] => records(item.steps).filter((x) => x.label === 'Verbilligte Vermietung')
  // Ein Schritt, dessen Ergebnis `next` neu bestimmt (`null`: passt nicht; 0: der Schritt fällt weg); alle Summen ziehen mit.
  const inStep = (next: (value: string, result: number, tenancy: Loose, item: Loose) => { value: string; result: number } | null) => (sheet: Loose): boolean => items(sheet).some((item) => cutSteps(item).some((step) => {
    const value = String(step.value)
    const result = cents(RESULT.exec(value)?.[1])
    const unit = units(sheet).find((u) => value.includes(`(${String(u.unitName)})`) || records(u.tenancies).some((t) => value.includes(`Anteil ${String(t.tenantName)} laut`) || value.includes(`Anteil ${String(t.tenantName)}, den`) || value.includes(`Zeit von ${String(t.tenantName)} ×`)))
    const tenancy = records(unit?.tenancies).find((t) => t.verdict === 'split')
    if (!unit || !tenancy || result < 400 || numberOf(item, 'deductibleCents') < 5000) return false
    const changed = next(value, result, tenancy, item)
    if (changed === null || numberOf(item, 'deductibleCents') < changed.result - result || !shiftCut(sheet, item, changed.result - result, unit)) return false
    if (changed.result === 0) item.steps = records(item.steps).filter((x) => x !== step)
    else step.value = changed.value.replace(RESULT, `= ${euro(changed.result)} € unentgeltlich`)
    return true
  }))
  const dropped = (kind: RegExp) => inStep((value, _, __, item) => (kind.test(value) && cutSteps(item).length > 1 ? { value, result: 0 } : null))
  const scaled = (kind: RegExp, by: number) => inStep((value, result) => { const m = kind.exec(value); return m ? { value: value.replace(String(m[1]), euro(Math.round(cents(m[1]) * by))), result: Math.round(result * by) } : null })
  const wrong: [string, (sheet: Loose) => boolean, number][] = [
    ['Schritt nach Fläche fehlt', dropped(/ m² \(/), 5], ['Schritt „Anteil laut Abrechnung“ fehlt', dropped(/^[^×]* Anteil .* laut Abrechnung ×/), 5],
    ['Schritt für Kosten beim Vermieter oder die übrige Zeit fehlt', dropped(/den laut Abrechnung Sie tragen|übrige Zeit von/), 3],
    ['„X statt Y“: X halbiert', scaled(/^(-?[\d.]+,\d\d) € statt/, 0.5), 3], ['gemessener Verbrauch mal 1,5', scaled(/^(-?[\d.]+,\d\d) € gemessener/, 1.5), 2],
    ['Fläche für alle Tage', inStep((value, _, tenancy) => {
      const m = /^(-?[\d.]+,\d\d) € × ([\d.,]+)\/([\d.,]+) m² \(.*\) × ([\d.,]+) % =/.exec(value)
      const rate = 1 - numberOf(tenancy, 'entgeltCents') / numberOf(tenancy, 'comparisonCents')
      if (!m || numberOf(tenancy, 'days') < 300 || rate * 100 < (cents(m[4]) / 100) * 1.2) return null
      return { value: value.replace(`× ${m[4]} % =`, `× ${(rate * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} % =`), result: Math.round((cents(m[1]) * cents(m[2]) * rate) / cents(m[3])) }
    }), 3],
    ['Umlagen 3 % höher', (sheet) => units(sheet).flatMap((u) => records(u.tenancies)).some((t) => {
      const more = Math.round(numberOf(t, 'chargesCents') * 0.03)
      if (t.verdict === 'split' || t.verdict === 'incomplete' || more < 600) return false
      Object.assign(t, { chargesCents: numberOf(t, 'chargesCents') + more, entgeltCents: numberOf(t, 'entgeltCents') + more })
      t.quotePercent = Math.floor((numberOf(t, 'entgeltCents') / numberOf(t, 'comparisonCents')) * 10000) / 100
      return true
    }), 5],
    ['privater Anteil des Blatts 5 € höher', (sheet) => { sheet.selfUsedShareCents = numberOf(sheet, 'selfUsedShareCents') + 500; return true }, 5],
    ['abziehbar einen Prozentpunkt weniger', (sheet) => { const item = items(sheet).find((x) => typeof x.deductiblePercent === 'number' && x.deductiblePercent > 5); if (item) item.deductiblePercent = numberOf(item, 'deductiblePercent') - 1; return item !== undefined }, 5],
  ]
  const count = new Map<string, number>()
  const covered: string[] = []
  for (const name of ['Verbilligte Wohnung zeitweise außerhalb der Abrechnung', 'Verbilligte Wohnung mit nicht vereinbarten Kosten', 'Arbeit selbst erledigt und Wohnung zeitweise außerhalb der Abrechnung', 'Kauf und Verkauf mit verteiltem Rest des Hauptzählers']) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, ...(name.includes('zeitweise') ? [14, 21, 22] : [])]) {
    const { stock, options } = branchCase(name, seed)
    const asOf = options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
    const straight = straightOf(stock) ?? orderedOf(stock)
    const reference = straight === undefined ? undefined : currentOutputs(straight, options)
    const base = judge('kern029', stock, old, now, asOf, null, reference)
    assert.deepEqual(base.unexplained.slice(0, 1), [], `${name} ${seed}`)
    const purchase = name.startsWith('Kauf')
    for (const [what, change] of wrong) {
      // Im Kauf- oder Verkaufsjahr bleibt offen, was am Eintrag steht: der Rest des Hauptzählers neben einer Zeit außerhalb.
      if (purchase && !/privater|Prozentpunkt/.test(what) && !(seed <= 5 && what.startsWith('Schritt „Anteil'))) continue
      for (const key of new Set(base.differences.flatMap((d) => d.at ?? []))) {
        if (!key.startsWith('steuer/') || !isRecord(now[key]) || !isRecord(now[key].cheapRent)) continue
        const broken = structuredClone(now)
        if (!change(broken[key] as Loose)) continue
        count.set(what, (count.get(what) ?? 0) + 1)
        if (judge('kern029', stock, old, broken, asOf, null, reference).unexplained.length === 0) covered.push(`${what}: ${name} ${seed}, ${key}`)
        break
      }
    }
  }
  assert.deepEqual(covered, [])
  for (const [what, , least] of wrong) assert.ok((count.get(what) ?? 0) >= least, `${what}: nur ${count.get(what) ?? 0} mal eingebaut`)
})

test('Kürzung je Position, wo die Tagesrechnung nicht rechnet: ganz weggelassen oder zehn Prozent daneben ist nicht gedeckt', () => {
  // Fehlende Ablesung, Lücke am Zähler, verteilter Rest des Hauptzählers, Tage außerhalb im Kaufjahr und nicht verteilte Kosten. Alle Summen des Blatts ziehen mit.
  for (const [name, seed, id] of [
    ['Fehlende Angaben bei der eigenen Wohnung', 2, 'wasser'], ['Fehlende Angaben bei der eigenen Wohnung', 4, 'wasser'], ['Lücke am Warmwasserzähler und Wohnung ohne Personen', 2, 'wasser'],
    ['Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 6, 'rest-area'], ['Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 4, 'garten'],
    ['Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 4, 'muell-nur-geht'],
    ['Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb', 6, 'personen'],
  ] as const) {
    const { stock: plain, options } = branchCase(name, seed)
    const stock = withCheapRent(plain)
    const asOf = options.asOf ?? COMPARE_TODAY
    const [old, now] = [outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options)]
    assert.deepEqual(judge('kern029', stock, old, now, asOf, null).unexplained.slice(0, 1), [], `${name} ${seed}`)
    const key = Object.keys(now).find((k) => k.startsWith('steuer/') && isRecord(now[k]) && records((now[k].expenses as Loose).items).some((x) => x.costItemId === id && numberOf(x, 'gratuitousCents') !== 0))
    assert.ok(key, `${name} ${seed}: ${id} ist nicht gekürzt`)
    for (const by of [-1, -0.1, 0.1]) {
      const broken = structuredClone(now)
      const sheet = broken[key] as Loose
      const item = records((sheet.expenses as Loose).items).find((x) => x.costItemId === id)
      const unit = records((sheet.cheapRent as Loose).units).find((u) => numberOf(u, 'gratuitousCents') !== 0)
      if (!item || !unit) assert.fail(`${name} ${seed}: Position oder Wohnung fehlt`)
      const cut = numberOf(item, 'gratuitousCents')
      assert.ok(shiftCut(sheet, item, Math.round(cut * by), unit), `${name} ${seed}: nicht einzubauen`)
      if (by === -1) item.steps = records(item.steps).filter((x) => x.label !== 'Verbilligte Vermietung')
      else {
        const step = records(item.steps).filter((x) => x.label === 'Verbilligte Vermietung').at(-1)
        const euro = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        if (step) step.value = String(step.value).replace(/= (-?[\d.]+,\d\d) € unentgeltlich/, (_, x: string) => `= ${euro(Math.round(Number(x.replaceAll('.', '').replace(',', '.')) * 100) + Math.round(cut * by))} € unentgeltlich`)
      }
      assert.ok(judge('kern029', stock, old, broken, asOf, null).unexplained.length > 0, `${name} ${seed}, ${id}: Kürzung mal ${1 + by} ist gedeckt`)
    }
  }
})

test('Hinweise zum Vorschlag: Fehlt der Grund, passt er nicht oder nennt er jemanden, den es nicht gibt, ist er nicht gedeckt', () => {
  type Note = { code: string; text: string }
  type Shown = { notices: Note[]; statements: { suggestedMonthlyCents: number }[] }
  const [none, without] = ['prepayment.no-suggestion', 'prepayment.without-heating']
  const forged = (id: string, code: string, change: (side: Shown, note: Note) => void): number => {
    const stock = allowed(id).example()
    const options = allowed(id).exampleOptions?.() ?? {}
    const asOf = options.asOf ?? COMPARE_TODAY
    const old = outputsOf(KERNELS.kern029, stock, asOf, options)
    const now = currentOutputs(stock, options)
    assert.deepEqual(judge('kern029', stock, old, now, asOf).unexplained, [], id)
    const broken = structuredClone(now)
    const side = Object.entries(broken).filter(([key]) => key.startsWith('abrechnung/')).map(([, x]) => x as Shown).find((x) => code === '' || x.notices.some((n) => n.code === code)) ?? assert.fail(id)
    change(side, side.notices.find((n) => n.code === code) ?? { code, text: '' })
    return judge('kern029', stock, old, broken, asOf).unexplained.length
  }
  for (const id of ['vorschlag-ohne-heizung', 'vorschlag-nicht-verteilt', 'vorschlag-tausch-getrennt', 'vorschlag-anlage-endet', 'vorschlag-heizkosten-unvollstaendig']) {
    assert.ok(forged(id, none, (side) => { side.notices = side.notices.filter((n) => n.code !== none) }) > 0, `${id}: Hinweis fehlt`)
    assert.ok(forged(id, none, (_side, note) => { note.text = note.text.replace(/vor: .*/, 'vor: Die Heizungsanlage ist blau.') }) > 0, `${id}: falscher Grund`)
    assert.ok(forged(id, none, (_side, note) => { note.text = note.text.replace(/^Für (.+?) schlägt/, 'Für $1 und Niemand schlägt') }) > 0, `${id}: ein Name zu viel`)
  }
  for (const [name, from, to] of [['falscher Name', /von (.+?) enthält/, 'von Niemand enthält'], ['ein Name zu viel', /von (.+?) enthält/, 'von $1 und Niemand enthält'], ['anderer Text', /enthält keine Heizkosten.*/, 'enthält keine Heizkosten, zahlen Sie 100 €.']] as const) {
    assert.ok(forged('vorschlag-keine-heizkosten-erfasst', without, (_side, note) => { note.text = note.text.replace(from, to) }) > 0, name)
  }
  // Der Rumpf mit Vorrat stimmt auf den Euro.
  for (const cents of [100, -100]) assert.ok(forged('vorschlag-rumpf-vorrat', '', (side) => { for (const st of side.statements) if (st.suggestedMonthlyCents > 0) st.suggestedMonthlyCents += cents }) > 0, `${cents} Cent`)
})

// Wohnung a mit einem Zähler, Wohnung b mit zwei, die am 30.06. einander ablösen; ihr Mieter ist am 01.04. eingezogen.
const swapStock = (type: string, spans: { old: [string, number][]; next: [string, number][] }): CompareStock => {
  const stock = allowed('vorschlag-heizkosten-unvollstaendig').example()
  const meter = stock.meters?.find((m) => m.unitId === 'a') ?? assert.fail('Zähler')
  const [first, reading] = [stock.tenancies?.find((t) => t.unitId === 'b') ?? assert.fail('Mieter'), stock.readings?.[0] ?? assert.fail('Stand')]
  const read = (meterId: string, rows: [string, number][]) => rows.map(([date, value]) => ({ ...reading, id: `${meterId}${date}`, meterId, date, value }))
  return { ...stock,
    meters: [{ ...meter, type }, { ...meter, id: 'alt', unitId: 'b', type }, { ...meter, id: 'neu', unitId: 'b', type }],
    readings: [...read(meter.id, [['2024-12-31', 0], ['2025-12-31', 5000]]), ...read('alt', spans.old), ...read('neu', spans.next)],
    costItems: stock.costItems?.map((c) => (c.key === 'meter' ? { ...c, meterType: type } : c)),
    tenancies: [...(stock.tenancies ?? []).filter((t) => t !== first), { ...first, id: 'V', tenantName: 'V', end: '2025-03-31' }, { ...first, start: '2025-04-01', personHistory: [{ from: '2025-04-01', persons: 1 }] }],
  } as unknown as CompareStock
}
const first1491 = (stock: CompareStock): string => stock.tenancies?.find((t) => t.unitId === 'b' && t.start === '2025-04-01')?.id ?? assert.fail('Mieter')
test('Zählertausch als weiterer Zähler: Der Vorschlag ist erklärt, auch wo er entfällt, und ein verfälschter Betrag fällt auf (#1491)', () => {
  type Shown = { statements: { tenancyId: string; suggestedMonthlyCents: number }[] }
  const heat: [string, number][] = [['2025-06-30', 0], ['2025-12-31', 2085]]
  for (const [name, stock, given] of [
    ['Tausch am 30.06.', swapStock('waerme', { old: [['2024-12-31', 0], ['2025-06-30', 2915]], next: heat }), true],
    ['Überlappung', swapStock('waerme', { old: [['2024-12-31', 0], ['2025-07-05', 2915]], next: heat }), true],
    ['Überlappung vor dem Einzug', swapStock('waerme', { old: [['2024-12-31', 0], ['2025-03-25', 2125]], next: [['2025-03-16', 0], ['2025-12-31', 2875]] }), true],
    ['beide ab demselben Tag', swapStock('waerme', { old: [['2024-12-31', 0], ['2025-01-06', 165]], next: [['2024-12-31', 0], ['2025-12-31', 4835]] }), false],
    ['Warmwasser mit Überlappung', swapStock('warmwasser', { old: [['2024-12-31', 0], ['2025-03-25', 1151]], next: [['2025-03-16', 0], ['2025-12-31', 3849]] }), true],
  ] as const) {
    const old = outputsOf(KERNELS.kern029, stock, COMPARE_TODAY)
    const now = currentOutputs(stock)
    assert.deepEqual(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.map((d) => `${d.path}: ${d.old} -> ${d.now}`), [], name)
    const shown = Object.entries(now).filter(([key]) => /^abrechnung\/[^/]+\/2025-01$/.test(key)).flatMap(([key, x]) => (x as Shown).statements.map((st, i) => ({ key, i, st }))).filter(({ st }) => st.tenancyId === first1491(stock))
    assert.ok(shown.length > 0 && shown.every(({ st }) => st.suggestedMonthlyCents > 0 === given), `${name}: ${shown.map(({ key, st }) => `${key} ${st.suggestedMonthlyCents}`)}`)
    if (!given) continue
    // Wo sich zwei überlappen, deckt die Liste beides, die gemeinsamen Tage einmal und zweimal gezählt.
    for (const cents of name === 'Tausch am 30.06.' ? [-1000, -500, 500, 1000, 5000] : [-1500, 1500, 5000]) {
      const broken = structuredClone(now)
      for (const { key, i } of shown) { const st = (broken[key] as Shown).statements[i] ?? assert.fail(name); st.suggestedMonthlyCents += cents }
      assert.ok(judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length > 0, `${name}: um ${cents} Cent verfälscht und trotzdem gedeckt`)
    }
  }
})

test('Kürzung je Position: ganz gekürzt, gar nicht gekürzt, zehn Prozent mehr, eine andere Quote oder ein anderer Anteil im Rechenweg sind nicht gedeckt', () => {
  const euro = (cents: number): string => (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const cutOf = (item: Loose): number => (typeof item.gratuitousCents === 'number' ? item.gratuitousCents : 0)
  const share = /^(-?[\d.]+,\d\d) € Anteil (.*) laut Abrechnung × ([\d.,]+) % = (-?[\d.]+,\d\d) € unentgeltlich/
  const cents = (text: string | undefined): number => Math.round(Number((text ?? '').replaceAll('.', '').replace(',', '.')) * 100)
  for (const id of ['anlage-v-besitzzeit', 'quote-ohne-umlagen-ausserhalb', 'umlagen-der-gebuchten-tage', 'kuerzung-nach-flaeche-und-tagen', 'nicht-vereinbart-trotzdem-gekuerzt', 'rest-nach-den-zaehlern']) {
    const a = allowed(id)
    // Ein Schritt „Anteil laut Abrechnung“, stimmig zu allen Summen verändert: mit halber Kürzung, oder mit 10 € mehr Anteil.
    const step = (sheet: Loose, item: Loose, change: 'rate' | 'share'): number => {
      for (const x of records(item.steps)) {
        const m = share.exec(String(x.value))
        if (!m || cents(m[4]) < 200) continue
        const [base, before] = [cents(m[1]), cents(m[4])]
        const now = change === 'rate' ? Math.round(before / 2) : Math.round(((base + 1000) * before) / base)
        x.value = String(x.value).replace(share, `${euro(change === 'rate' ? base : base + 1000)} € Anteil ${m[2]} laut Abrechnung × ${change === 'rate' ? (cents(m[3]) / 200).toLocaleString('de-DE') : m[3]} % = ${euro(now)} € unentgeltlich`)
        return now - before
      }
      return 0
    }
    const wrong: [string, (sheet: Loose, item: Loose) => number][] = [
      ['ganz gekürzt', (_, item) => numberOf(item, 'deductibleCents')], ['gar nicht gekürzt', (_, item) => -cutOf(item)],
      ['zehn Prozent mehr', (_, item) => Math.min(numberOf(item, 'deductibleCents'), Math.round(numberOf(item, 'amountCents') / 10))],
      ['halbe Kürzung im Rechenweg', (sheet, item) => step(sheet, item, 'rate')],
      // Im Jahr eines Kaufs oder Verkaufs steht der Anteil der Besitzzeit in keiner Abrechnung („Offen“ am Eintrag).
      ...(['anlage-v-besitzzeit', 'umlagen-der-gebuchten-tage'].includes(id) ? [] : [['10 € mehr Anteil im Rechenweg', (sheet, item) => step(sheet, item, 'share')] as [string, (sheet: Loose, item: Loose) => number]]),
    ]
    // Der Bestand des Eintrags #1367 hat keine verbilligte Wohnung.
    const { stock, options = {} } = id === 'rest-nach-den-zaehlern' ? branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', 103) : { stock: a.example(), options: a.exampleOptions?.() }
    const changed = new Set(compareStock(KERNELS.kern029, 'kern029', stock, options).differences.map((d) => d.at))
    for (const [what, amount] of wrong) {
      mustNotCover(id, stock, (now) => firstOf(now, 'steuer', (sheet, key) => {
        if (!changed.has(key)) return undefined
        const item = records(isRecord(sheet.expenses) ? sheet.expenses.items : []).find((x) => cutOf(x) > 0 && numberOf(x, 'deductibleCents') > 400 && records(x.steps).some((s) => share.test(String(s.value))))
        return item && shiftCut(sheet, item, amount(sheet, item)) ? `${key}: ${String(item.costItemId)} ${what}` : undefined
      }) ?? null, options)
    }
  }
})

test('CO₂-Abzug am halben Cent: ein Cent bei einem anderen Mieter und ein zweiter Cent beim selben sind nicht gedeckt', () => {
  const a = allowed('co2-abzug-halber-cent')
  const options = a.exampleOptions?.() ?? {}
  // Der Mieter, dessen Abzug sich geändert hat, und einer daneben
  const statementsOf = (now: Outputs, old: Outputs): { key: string; hit: Loose; other: Loose } => {
    for (const key of Object.keys(now).filter((k) => k.startsWith('abrechnung/')).sort()) {
      const [after, before] = [now[key], old[key]].map((x) => (isRecord(x) ? records(x.statements) : []))
      const i = (after ?? []).findIndex((s, k) => numberOf(s, 'totalShareCents') !== numberOf(before?.[k] ?? s, 'totalShareCents'))
      const [hit, other] = [after?.[i], after?.find((_, k) => k !== i)]
      if (i >= 0 && hit && other) return { key, hit, other }
    }
    return assert.fail('kein Mieter mit geändertem Abzug')
  }
  mustNotCover(a.id, a.example(), (now, old) => { const { key, other } = statementsOf(now, old); other.totalShareCents = numberOf(other, 'totalShareCents') - 1; return `${key}: ein Cent bei einem anderen Mieter` }, options)
  mustNotCover(a.id, a.example(), (now, old) => { const { key, hit } = statementsOf(now, old); hit.totalShareCents = numberOf(hit, 'totalShareCents') - 1; return `${key}: zwei Cent beim selben Mieter` }, options)
  mustNotCover(a.id, a.example(), (now, old) => {
    // Der Cent wandert ganz zu einem anderen Mieter: Zeile, Summe und Saldo dort, beim ersten wie in 0.29.0.
    const { key, hit, other } = statementsOf(now, old)
    const relief = (s: Loose): Loose => records(s.rows).find((r) => r.kind === 'co2Relief') ?? assert.fail('kein Abzug')
    for (const [s, by] of [[hit, 1], [other, -1]] as const) { const r = relief(s); r.shareCents = numberOf(r, 'shareCents') + 2 * by; s.totalShareCents = numberOf(s, 'totalShareCents') + 2 * by; s.balanceCents = numberOf(s, 'balanceCents') - 2 * by }
    return `${key}: zwei Cent zu einem anderen Mieter`
  }, options)
})

test('Heizkosten anders verteilt und daneben Leerstand ohne Personenzahl der eigenen Wohnung: beides erklärt, ein falscher Eigenanteil nicht (#1424, #1425)', () => {
  const { stock, options } = compareCases(174).find((x) => x.label.startsWith('eigene Heizkostenabrechnung mit Mietverhältnissen')) ?? assert.fail('Bestand')
  const [old, now] = [outputsOf(KERNELS.kern029, stock, options.asOf, options), currentOutputs(stock, options)]
  const found = judge('kern029', stock, old, now, options.asOf)
  assert.deepEqual(found.unexplained.map((d) => d.path), [])
  assert.ok(found.used.has('leerstand-ist-eigenanteil-ohne-personenzahl') && found.used.has('heizung-nur-vermietete-zeit'))
  // Ein anderer Teil des Leerstands als Eigenanteil, die Summe der Zeile bleibt.
  for (const cents of [-500, 500]) {
    const broken = structuredClone(now)
    const rows = (broken['abrechnung/objekt-1/2028-01'] as { landlord: { rows: { costItemId: string; landlordParts: { reason: string; cents: number }[] }[] } }).landlord.rows
    const parts = rows.find((r) => r.costItemId === 'muell')?.landlordParts ?? assert.fail('Müll')
    for (const part of parts) part.cents += part.reason === 'selfUse' ? cents : -cents
    assert.ok(judge('kern029', stock, old, broken, options.asOf).unexplained.length > 0, `um ${cents} Cent`)
  }
})

test('Eigene Heizkostenabrechnung: Kein Zahlenfeld der Einträge zu #1425, #1426, #1436, #1456 und #1464 bis #1466, #1477, #1478, #1480, #1481, #1484, #1485, #1491, #1492, #1500, #1504 bis #1506 geht ungeprüft durch', () => {
  // Jedes abweichende Zahlenfeld einmal je Form des Pfads um 5 € (Prozent: 5) verfälscht, alles andere bleibt richtig.
  for (const id of ['heizung-ueberschneidung', 'vermieterzeile-ueber-null', 'vorschlag-eigene-heizperiode', 'vorschlag-gradtage', 'vorschlag-zwei-heizperioden', 'vorschlag-ohne-heizung', 'vorschlag-brennstoffvorrat', 'vorschlag-rumpf-vorrat', 'vorschlag-kesseltausch', 'vorschlag-tausch-getrennt', 'vorschlag-tausch-neue-getrennt', 'vorschlag-rumpf-ohne-kennzeichen', 'co2-nur-gutschrift-gekennzeichnet', 'co2-etage-ohne-angaben', 'vorschlag-anlage-endet', 'vorschlag-nicht-verteilt', 'ablesungsfrage-anderer-topf', 'ablesungsfrage-nur-flaeche', 'fehlende-staende-nur-flaeche']) {
    const stock = allowed(id).example()
    const options = allowed(id).exampleOptions?.() ?? {}
    const asOf = options.asOf ?? COMPARE_TODAY
    const old = outputsOf(KERNELS.kern029, stock, asOf, options)
    const now = currentOutputs(stock, options)
    const base = judge('kern029', stock, old, now, asOf)
    assert.deepEqual(base.unexplained.slice(0, 3), [], id)
    const seen = new Set<string>()
    const missed: string[] = []
    for (const d of base.differences) {
      const shape = d.path.replace(/^([^/]+)\/[^.]*/, '$1').replace(/\[\d+\]/g, '[]')
      if (typeof d.now !== 'number' || d.at === undefined || d.path.includes('{') || d.path.endsWith('.length') || seen.has(shape)) continue
      seen.add(shape)
      const steps = [...d.path.slice(d.at.length).matchAll(/\.([^.[]+)|\[(\d+)\]/g)].map((m) => m[1] ?? Number(m[2]))
      const last = steps.pop() ?? assert.fail(d.path)
      const broken = structuredClone(now)
      const holder = steps.reduce<unknown>((o, k) => (isRecord(o) || Array.isArray(o) ? (o as Loose)[k] : undefined), broken[d.at])
      if (!isRecord(holder) && !Array.isArray(holder)) assert.fail(`${d.path}: Stelle nicht gefunden`)
      ;(holder as Loose)[last] = d.now + (shape.endsWith('Percent') ? 5 : 500)
      if (judge('kern029', stock, old, broken, asOf).unexplained.length === 0) missed.push(d.path)
    }
    assert.ok(seen.size > 1, `${id}: ${seen.size} Felder verfälscht`)
    assert.deepEqual(missed, [], `${id}: verfälscht und trotzdem gedeckt`)
  }
})

test('Getrennte Heizkostenabrechnung nach einem Tausch: auch die Schlussrechnung der alten Anlage und eine offene Verteilung sind erklärt (#1500)', () => {
  const swap = separateSwapStock()
  const heating = swap.costItems.find((c) => c.id === 'heizung') ?? assert.fail()
  const open = { ...swap, costItems: [...swap.costItems, { ...heating, id: 'mess', description: 'Messdienst', amountCents: 5000, key: 'amounts', tenancyAmounts: {} }] } as unknown as CompareStock
  for (const [name, stock, told] of [
    ['Ende vor der Heizperiode', separateSwapStock('2025-04-30'), 'Sie heizte in dieser Heizperiode nicht.'], ['Betrag fehlt', open, 'die Anlage heizte darin nicht durchgehend'],
  ] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    assert.ok(JSON.stringify(now).includes(told), name)
    assert.deepEqual(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.map((d) => `${d.path}: ${d.old} -> ${d.now}`), [], name)
  }
})

test('Nur eine Gutschrift gekennzeichnet: Ein falscher Vorschlag, eine falsche Bezeichnung und ein fehlender oder falscher Hinweis fallen auf (#1505)', () => {
  for (const stock of [creditOnlyStock(), smallMarkedStock()]) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes('co2.share-approximated')) ?? assert.fail()
    const caught = (change: (x: Loose, notices: Loose[]) => void): number => {
      const broken = structuredClone(now)
      const side = broken[key] as Loose
      change(side, side.notices as Loose[])
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    const first = (x: Loose): Loose => (x.statements as Loose[])[0] ?? assert.fail()
    const hint = (list: Loose[]): Loose => list.find((n) => n.code === 'co2.share-approximated') ?? assert.fail()
    assert.equal(caught(() => undefined), 0)
    assert.ok(caught((x) => { first(x).suggestedMonthlyCents = Number(first(x).suggestedMonthlyCents) + 1 }) > 0, 'Vorschlag')
    assert.ok(caught((x) => { const row = ((x.landlord as Loose).rows as Loose[])[0] ?? assert.fail(); row.shareCents = Number(row.shareCents) + 100 }) > 0, 'Vermieterzeile')
    assert.ok(caught((x) => { x.suggestionWithoutHeating = x.suggestionWithoutHeating !== true }) > 0, 'ohne Heizung')
    assert.ok(caught((x) => { x.suggestionIncludesHeating = true }) > 0, 'mit Heizung')
    assert.ok(caught((_, list) => { list.splice(list.indexOf(hint(list)), 1) }) > 0, 'Hinweis fehlt')
    assert.ok(caught((_, list) => { hint(list).text = 'Unsinn' }) > 0, 'Hinweis falsch')
  }
})

test('Nur eine Gutschrift gekennzeichnet und keine Rechnung, die Brennstoff sein kann: Ein Abzug nach allen Heizkosten ist nicht gedeckt (#1622)', () => {
  // Der Stand vor #1622: derselbe Abzug wie ganz ohne Kennzeichen, mit dem Hinweis auf die Gutschrift.
  for (const [name, change] of [
    ['alles Betrieb', (c: Loose) => ({ ...c, heatingPart: 'operating' })], ['nur 10 € ohne Angabe', (c: Loose) => [{ ...c, heatingPart: 'operating' }, { ...c, id: 'klein', description: 'Klein', amountCents: 1000 }]],
  ] as const) {
    const credit = creditOnlyStock()
    const items = (credit.costItems as unknown as Loose[]).flatMap((c) => (c.heatingPlantId != null && c.heatingPart == null ? change(c) : [c]))
    const stock = { ...credit, costItems: items } as unknown as CompareStock
    const open = { ...credit, costItems: items.map((c) => (c.description === 'Gutschrift' ? { ...c, heatingPart: undefined } : c)) } as unknown as CompareStock
    const old = outputsOf(KERNELS.kern029, stock, COMPARE_TODAY)
    assert.deepEqual(judge('kern029', stock, old, currentOutputs(stock), COMPARE_TODAY).unexplained.map((d) => d.path), [], name)
    // Falsch ist der Abzug, den 0.29.0 ohne jedes Kennzeichen machte; heute zieht auch dort nichts mehr ab (#1623).
    const wrong = JSON.parse(JSON.stringify(outputsOf(KERNELS.kern029, open, COMPARE_TODAY)).replaceAll('Keine Position der Heizanlage ist als Brennstoff gekennzeichnet oder mit einer Lieferung verknüpft.',
      `Die Positionen der Heizanlage, die als Brennstoff gekennzeichnet oder mit einer Lieferung verknüpft sind, ergeben zusammen keine Kosten${name === 'alles Betrieb' ? '' : '; an „Klein“ fehlt die Angabe, ob es Brennstoff ist'}.`)) as ReturnType<typeof currentOutputs>
    assert.ok(JSON.stringify(wrong).includes('ergeben zusammen keine Kosten'), name)
    const missed = judge('kern029', stock, old, wrong, COMPARE_TODAY)
    assert.ok(missed.unexplained.some((d) => /shareCents|totalCents/.test(d.path)) && !missed.used.has('co2-nur-gutschrift-gekennzeichnet'), `${name}: Abzug gedeckt`)
  }
})

test('Nichts als Brennstoff gekennzeichnet: Der entfallene Abzug ist erklärt, ein anderer Betrag, ein fehlender Fehler und ein Wegfall ohne Grund nicht (#1623)', () => {
  const used = (r: ReturnType<typeof judge>) => r.used.has('co2-ohne-brennstoff')
  for (const [name, stock] of [['alles Betrieb', operatingOnlyStock()], ['10 € ohne Angabe', operatingOnlyStock(1000)], ['Etagenheizung', operatingOnlyStock(null, 'perUnit')]] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual([right.unexplained.map((d) => d.path), used(right)], [[], true], name)
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes('co2.exceeds-heating')) ?? assert.fail()
    const caught = (change: (x: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    assert.ok(caught((x) => { const st = (x.statements as Loose[])[0] ?? assert.fail(); st.balanceCents = Number(st.balanceCents) + 1 }) > 0, `${name}: Saldo`)
    assert.ok(caught((x) => { const l = x.landlord as Loose; l.totalCents = Number(l.totalCents) + 100 }) > 0, `${name}: Vermieter`)
    assert.ok(caught((x) => { x.notices = (x.notices as Loose[]).filter((n) => n.code !== 'co2.exceeds-heating') }) > 0, `${name}: Fehler fehlt`)
    // Der Stand vor #1623 rechnete wie 0.29.0: Dann gibt es nichts zu erklären.
    assert.ok(!used(judge('kern029', stock, old, old, COMPARE_TODAY)), name)
  }
  // Trägt eine Position ohne Angabe die CO₂-Kosten, bleibt der Abzug; fiele er weg, wäre es nicht gedeckt.
  const stock = operatingOnlyStock(600000)
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  assert.deepEqual(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.map((d) => d.path), [])
  const gone = JSON.parse(JSON.stringify(now, (_, v: unknown) => (Array.isArray(v) ? v.filter((x) => (x as Loose | null)?.kind !== 'co2Relief') : v)).replaceAll('co2.share-approximated', 'co2.exceeds-heating')) as ReturnType<typeof currentOutputs>
  const missed = judge('kern029', stock, old, gone, COMPARE_TODAY)
  assert.ok(missed.unexplained.length > 0 && !used(missed))
})

test('Abzug nur nach dem, was Brennstoff sein kann: Der andere Betrag ist erklärt, ein falscher Betrag, ein fehlender und ein falscher Hinweis nicht (#1626)', () => {
  const used = (r: ReturnType<typeof judge>) => r.used.has('co2-moeglicher-brennstoff')
  for (const [name, stock, code] of [
    ['Strom als Betrieb', mixedKeysStock(), 'co2.share-approximated'], ['beides ohne Angabe', mixedKeysStock('open'), 'co2.fuel-unclear'],
    ['nur die Gutschrift gekennzeichnet', mixedKeysStock('operating', true), 'co2.share-approximated'], ['ohne CO₂-Angaben', mixedKeysStock('open', true, false), 'co2.fuel-unclear'],
  ] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual([right.unexplained.map((d) => d.path), used(right)], [[], true], name)
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes(code)) ?? assert.fail(name)
    const caught = (change: (x: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    const st = (x: Loose): Loose => (x.statements as Loose[])[0] ?? assert.fail()
    const hint = (x: Loose): Loose => (x.notices as Loose[]).find((n) => n.code === code) ?? assert.fail()
    assert.ok(caught((x) => { st(x).balanceCents = Number(st(x).balanceCents) + 1 }) > 0, `${name}: Saldo`)
    assert.ok(caught((x) => { const row = (st(x).rows as Loose[]).find((r) => r.kind === 'co2Relief' || r.kind === 'gmodgRelief') ?? assert.fail(); row.shareCents = Number(row.shareCents) - 100 }) > 0, `${name}: Abzug`)
    assert.ok(caught((x) => { const l = x.landlord as Loose; l.totalCents = Number(l.totalCents) + 100 }) > 0, `${name}: Vermieter`)
    if (code === 'co2.fuel-unclear') assert.ok(caught((x) => { hint(x).text = String(hint(x).text).replace(/abgezogen \d/, 'abgezogen 9') }) > 0, `${name}: Betrag im Hinweis`)
    assert.ok(caught((x) => { x.notices = (x.notices as Loose[]).filter((n) => n !== hint(x)) }) > 0, `${name}: Hinweis fehlt`)
    // Der Stand vor #1626 rechnete wie 0.29.0: Dann gibt es nichts zu erklären.
    assert.ok(!used(judge('kern029', stock, old, old, COMPARE_TODAY)), name)
  }
})

test('Vorschlag im Rumpf nach einem Messdienst, bei dem nur eine Gutschrift gekennzeichnet ist: Der neue Betrag ist erklärt, auch getrennt abgerechnet, ein anderer nicht (#1630)', () => {
  const stock = serviceCreditStock()
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  const right = judge('kern029', stock, old, now, COMPARE_TODAY)
  assert.deepEqual([right.unexplained.map((d) => d.path), right.used.get('vorschlag-rumpf-messdienst-gutschrift')], [[], 8])
  const suggested = (all: Outputs, key: string): unknown => ((all[key] as Loose).statements as Loose[]).map((x) => x.suggestedMonthlyCents)
  // Getrennt: gas 1.650 € × Jahresfaktor, Gutschrift −25 €, Abzug 78 € mit dem Durchschnitt beider: (3.302,35 − 78 × 3.302,35 ÷ 1.625) ÷ 12 = 261,99 €.
  for (const [key, before, after] of [['abrechnung/objekt-1/anlage:hp/2025-01', 26900, 26200], ['abrechnung/objekt-1/2025-01', 28400, 27700]] as const) {
    assert.deepEqual([suggested(old, key), suggested(now, key)], [[before, before], [after, after]])
    for (const by of [-100, 100, 300]) {
      const broken = structuredClone(now)
      const st = ((broken[key] as Loose).statements as Loose[])[0] ?? assert.fail()
      st.suggestedMonthlyCents = after + by
      assert.ok(judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length > 0, `${key} ${by}`)
    }
  }
})

test('Vorschlag im Rumpf nach einem Messdienst, die gekennzeichnete Position beträgt genau 0 €: Betrag und Rechenweg sind erklärt, andere nicht (#1630)', () => {
  const base = serviceCreditStock()
  const stock = { ...base, costItems: base.costItems.map((x) => (x.id === 'abschlag' ? { ...x, amountCents: 0 } : x)) }
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  const right = judge('kern029', stock, old, now, COMPARE_TODAY)
  assert.deepEqual([right.unexplained.map((d) => d.path), right.used.get('vorschlag-rumpf-messdienst-gutschrift')], [[], 10])
  const first = (all: Outputs, key: string): Loose => ((all[key] as Loose).statements as Loose[])[0] ?? assert.fail()
  // Getrennt: 0.29.0 ließ den Abzug weg, 1.650 € × 365 ÷ 181 ÷ 12 = 277 €. Richtig sind (1.650 − 78) × 365 ÷ 181 ÷ 12 = 264,17 €.
  // Eingebaut kommen 182,50 € Grundsteuer für das ganze Jahr dazu.
  for (const [key, before, after, scaling] of [['abrechnung/objekt-1/anlage:hp/2025-01', 27700, 26400, 'days'], ['abrechnung/objekt-1/2025-01', 29200, 27900, 'mixed']] as const) {
    assert.deepEqual([first(old, key).suggestedMonthlyCents, first(now, key).suggestedMonthlyCents, first(now, key).suggestionScaling], [before, after, scaling])
    for (const wrong of [{ suggestedMonthlyCents: after - 100 }, { suggestedMonthlyCents: after + 100 }, { suggestedMonthlyCents: after + 500 }, { suggestionScaling: 'degreeDays' }, { suggestionScaling: undefined }]) {
      const broken = structuredClone(now)
      Object.assign(first(broken, key), wrong)
      assert.ok(judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length > 0, `${key} ${JSON.stringify(wrong)}`)
    }
  }
})

test('Messdienst ohne Einzelbeträge und CO₂-Kosten von 0 €: Die neuen Beträge und Hinweise sind erklärt, ein falscher Betrag, eine falsche Spanne und ein Wegfall ohne Grund nicht (#1626)', () => {
  for (const [name, stock, id] of [['Brennstoff gekennzeichnet', servicePartsStock(true), 'messdienst-brennstoff-gekennzeichnet'], ['Angabe fehlt', servicePartsStock(), 'co2-moeglicher-brennstoff'],
    ['CO₂-Kosten 0 €', zeroCostStock(), 'co2-naeherung-ohne-kosten']] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual([right.unexplained.map((d) => d.path), right.used.has(id)], [[], true], name)
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes('"co2')) ?? assert.fail(name)
    const caught = (change: (x: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    const st = (x: Loose): Loose => (x.statements as Loose[])[0] ?? assert.fail()
    assert.ok(caught((x) => { st(x).balanceCents = Number(st(x).balanceCents) + 1 }) > 0, `${name}: Saldo`)
    assert.ok(caught((x) => { const l = x.landlord as Loose; l.totalCents = Number(l.totalCents) + 100 }) > 0, `${name}: Vermieter`)
    if (id === 'co2-moeglicher-brennstoff') assert.ok(caught((x) => { const n = (x.notices as Loose[]).find((y) => y.code === 'co2.fuel-unclear') ?? assert.fail(); n.text = String(n.text).replace(/abgezogen \d/, '$&1') }) > 0, `${name}: Betrag im Hinweis`)
  }
  // Der Hinweis auf die Näherung darf nur ohne CO₂-Kosten entfallen.
  const stock = mixedKeysStock('open')
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), structuredClone(currentOutputs(stock))]
  for (const x of Object.values(now) as Loose[]) if (Array.isArray(x.notices)) x.notices = (x.notices as Loose[]).filter((n) => n.code !== 'co2.fuel-unclear')
  assert.ok(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.length > 0)
})

test('Vorschlag im Rumpf nach einem Messdienst mit Einzelbeträgen: Der neue Betrag ist erklärt, ein anderer nicht (#1630)', () => {
  const stock = serviceAmountsStock()
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  const right = judge('kern029', stock, old, now, COMPARE_TODAY)
  assert.deepEqual([right.unexplained.map((d) => d.path), right.used.has('vorschlag-rumpf-messdienst')], [[], true])
  for (const key of Object.keys(now).filter((k) => k.startsWith('abrechnung/') && k.endsWith('/2025-01'))) for (const [field, by] of [['suggestedMonthlyCents', 300], ['suggestedMonthlyCents', -100], ['balanceCents', 1]] as const) {
    const broken = structuredClone(now)
    const st = ((broken[key] as Loose).statements as Loose[])[0] ?? assert.fail()
    st[field] = Number(st[field]) + by
    assert.ok(judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length > 0, `${key}: ${field} ${by}`)
  }
})

test('Netzentgelte über den Brennstoffkosten: Der entfallene Abzug ist erklärt, ein anderer Betrag, ein fehlender Fehler und ein Wegfall ohne Grund nicht (#1624)', () => {
  const used = (r: ReturnType<typeof judge>) => r.used.has('netzentgelte-ueber-brennstoff')
  for (const supply of ['central', 'perUnit'] as const) {
    const stock = gridExceedsStock(supply)
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual([right.unexplained.map((d) => d.path), used(right)], [[], true], supply)
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes('co2.half-split-exceeds')) ?? assert.fail()
    const caught = (change: (x: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    assert.ok(caught((x) => { const st = (x.statements as Loose[])[0] ?? assert.fail(); st.balanceCents = Number(st.balanceCents) + 1 }) > 0, `${supply}: Saldo`)
    assert.ok(caught((x) => { const l = x.landlord as Loose; l.totalCents = Number(l.totalCents) + 100 }) > 0, `${supply}: Vermieter`)
    assert.ok(caught((x) => { x.notices = (x.notices as Loose[]).filter((n) => n.code !== 'co2.half-split-exceeds') }) > 0, `${supply}: Fehler fehlt`)
    assert.ok(caught((x) => { (((x.heating as Loose[])[0] as Loose).co2 as { halfSplit: Loose }).halfSplit.landlordGridFeeCents = 9900000 }) > 0, `${supply}: Ausweis`)
    // Der Stand vor #1624 rechnete wie 0.29.0: Dann gibt es nichts zu erklären.
    assert.ok(!used(judge('kern029', stock, old, old, COMPARE_TODAY)), supply)
  }
  // Tragen die Brennstoffkosten sie, bleibt der Abzug; fiele er weg, wäre es nicht gedeckt.
  const stock = gridExceedsStock('central', 100)
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  assert.deepEqual(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.map((d) => d.path), [])
  const gone = JSON.parse(JSON.stringify(now, (_, v: unknown) => (Array.isArray(v) ? v.filter((x) => (x as Loose | null)?.kind !== 'gmodgRelief') : v)).replaceAll('"co2.half-split"', '"co2.half-split-exceeds"')) as ReturnType<typeof currentOutputs>
  const missed = judge('kern029', stock, old, gone, COMPARE_TODAY)
  assert.ok(missed.unexplained.length > 0 && !used(missed))
})

test('Näherung nach § 5a: Hinweis und Cent sind erklärt, ein anderer Betrag, ein fehlender und ein falscher Hinweis nicht (#1624)', () => {
  const stock = halfSplitWholePotStock()
  // Nichts gekennzeichnet und keine CO₂-Angaben: Die Beträge sind die von 0.29.0, neu ist nur der Hinweis.
  const bare = { ...stock, costItems: stock.costItems.map((c) => ({ ...c, heatingPart: undefined, fuelDeliveryId: null })), fuelDeliveries: (stock as unknown as { fuelDeliveries: Loose[] }).fuelDeliveries.map((d) => ({ ...d, emissionsKg: null, co2CostCents: null })) } as unknown as CompareStock
  for (const [name, x] of [['nur 1.500 € gekennzeichnet', stock], ['nichts gekennzeichnet', bare]] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, x, COMPARE_TODAY), currentOutputs(x)]
    const right = judge('kern029', x, old, now, COMPARE_TODAY)
    assert.deepEqual([right.unexplained.map((d) => d.path), right.used.has('netzentgelte-naeherung')], [[], true], name)
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes('co2.half-split-approximated')) ?? assert.fail(name)
    const caught = (change: (side: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', x, old, broken, COMPARE_TODAY).unexplained.length
    }
    const st = (side: Loose): Loose => (side.statements as Loose[])[1] ?? assert.fail()
    const hint = (side: Loose): Loose => (side.notices as Loose[]).find((n) => n.code === 'co2.half-split-approximated') ?? assert.fail()
    assert.ok(caught((side) => { st(side).balanceCents = Number(st(side).balanceCents) + 1 }) > 0, `${name}: Saldo`)
    assert.ok(caught((side) => { const row = (st(side).rows as Loose[]).find((r) => r.kind === 'gmodgRelief') ?? assert.fail(); row.shareCents = Number(row.shareCents) + 1 }) > 0, `${name}: Abzug`)
    assert.ok(caught((side) => { hint(side).text = String(hint(side).text).replace(/ergeben zusammen nur|Keine Position/, 'Irgendwas') }) > 0, `${name}: Text`)
  }
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  const silent = JSON.parse(JSON.stringify(now, (_, v: unknown) => (Array.isArray(v) ? v.filter((x) => (x as Loose | null)?.code !== 'co2.half-split-approximated') : v))) as ReturnType<typeof currentOutputs>
  const missed = judge('kern029', stock, old, silent, COMPARE_TODAY)
  assert.ok(missed.unexplained.length > 0 && !missed.used.has('netzentgelte-naeherung'))
})

test('Vorschlag nach einem Tausch und im Rumpf aus dem Tank: Ein anderer Betrag und ein fehlender Hinweis sind nicht gedeckt (#1478, #1485, #1500, #1571, #1572, #1575 bis #1577)', () => {
  for (const [name, stock, at] of [['Kalenderjahr', calendarSwapStock('year'), /^abrechnung\/[^/]+\/2025-01$/], ['Rumpf', calendarSwapStock('short'), /^abrechnung\/.+\/anlage:hp2\/2025-01$/], ['Tank', shortTankStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Zwei Heizungen', twoLinesStock(true), /^abrechnung\/[^/]+\/2025-01$/], ['Halbes Vorjahr', halfLastYearStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Halbes Vorjahr, getrennt', halfLastYearApartStock(), /^abrechnung\/.+\/anlage:hp2\/2025-05$/], ['Tausch ohne Nachfolger', looseSwapStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Zwei Tausche, eigene Heizperiode', twoSwapsOwnStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Lieferung verknüpft', linkedShortStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Zwei Heizungen, eine gemessen', twoLinesTankStock(), /^abrechnung\/[^/]+\/2025-01$/], ['Zwei ohne Vorjahr', twoLinesStock(false), /^abrechnung\/[^/]+\/2025-01$/]] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const key = Object.keys(now).find((k) => at.test(k)) ?? assert.fail(name)
    const caught = (change: (x: Loose) => void): number => {
      const broken = structuredClone(now)
      change(broken[key] as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    const first = (x: Loose): Loose => (x.statements as Loose[])[0] ?? assert.fail()
    assert.equal(caught(() => undefined), 0, name)
    assert.ok(caught((x) => { first(x).suggestedMonthlyCents = Number(first(x).suggestedMonthlyCents) + 200 }) > 0, `${name}: Vorschlag`)
    assert.ok(caught((x) => { first(x).balanceCents = Number(first(x).balanceCents) + 1 }) > 0, `${name}: Saldo`)
    if (!['Tank', 'Zwei Heizungen', 'Zwei Heizungen, eine gemessen', 'Tausch ohne Nachfolger', 'Zwei Tausche, eigene Heizperiode', 'Lieferung verknüpft'].includes(name)) assert.ok(caught((x) => { x.notices = (x.notices as Loose[]).filter((n) => n.code !== 'prepayment.no-suggestion') }) > 0, `${name}: Hinweis`)
  }
})
test('Vorschlag genau auf dem halben Euro (#1614): 132 € statt 131 €, 1 € daneben ist nicht gedeckt', () => {
  // 741,66 € in 470 von 1.000 Gradtagen: 741,66 × 1000 / 470 / 12 = 131,50 € → 132 €; 0.29.0 schlug 131 € vor.
  const stock = halfEuroStock()
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
  const of = (side: Outputs, key: string): Loose => ((side[key] as Loose).statements as Loose[])[0] ?? assert.fail(key)
  for (const key of ['abrechnung/objekt-1/2025-05', 'abrechnung/objekt-1/anlage:hp/2025-05']) {
    assert.deepEqual([of(old, key).suggestedMonthlyCents, of(now, key).suggestedMonthlyCents], [13100, 13200], key)
    for (const cents of [100, -200]) mustNotCover('vorschlag-genau-halber-euro', stock, (broken) => { of(broken, key).suggestedMonthlyCents = 13200 + cents; return `${key}: ${cents} Cent` })
  }
})
test('Zimmer ohne Fläche am Zähler der Wohnung (#1615): 1 € daneben und ein Hinweis an einem anderen Zimmer sind nicht gedeckt', () => {
  const [entry, stock, key] = ['zimmer-ohne-flaeche-am-zaehler-der-wohnung', bareRoomStock(14), 'abrechnung/h/2025-01']
  const rowOf = (side: Outputs, tenancyId: string): Loose => (((side[key] as Loose).statements as Loose[]).find((x) => x.tenancyId === tenancyId)?.rows as Loose[])[0] ?? assert.fail(key)
  // Zähler der Wohnung; dann der Rest nach Fläche, nach Einheiten und beim Vermieter, der Zwischenzähler, ohne Zähler und neben einem unbeteiligten Raum
  for (const stock of [14, 7, 8, 9, 10, 11, 12, 13].map(bareRoomStock)) for (const cents of [100, -100]) {
    // 1 € in der Abrechnung vom letzten Mieter zum ersten; das ist beim ersten Bestand der des Zimmers ohne Fläche.
    const tenants = (stock.tenancies ?? []).map((t) => String(t.id))
    mustNotCover(entry, stock, (broken) => {
      const [from, to] = [rowOf(broken, tenants.at(-1) ?? ''), rowOf(broken, tenants[0] ?? '')]
      from.shareCents = Number(from.shareCents) - cents
      to.shareCents = Number(to.shareCents) + cents
      return `Mieter ${cents} Cent`
    })
    mustNotCover(entry, stock, (broken) => {
      const sheet = Object.keys(broken).find((k) => k.startsWith('steuer/h/2025')) ?? assert.fail('kein Blatt')
      const item = ((broken[sheet] as Loose).expenses as Loose).items as Loose[]
      const row = item[0] ?? assert.fail('keine Position')
      row.privateCents = Number(row.privateCents) + cents
      row.deductibleCents = Number(row.deductibleCents) - cents
      return `Anlage V ${cents} Cent`
    })
  }
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), structuredClone(currentOutputs(stock))]
  const notice = ((now[key] as Loose).notices as Loose[]).find((n) => n.code === 'rooms.zero-area') ?? assert.fail('kein Hinweis')
  notice.subject = { kind: 'unit', id: 'z1' }
  assert.ok(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.some((d) => d.path.includes('+rooms.zero-area@unit:z1')))
  // Mit Mietverhältnis, aber nicht beteiligt: Der Hinweis zum Teil beim Vermieter nennt genau diesen Betrag, 1 € daneben ist nicht gedeckt.
  mustNotCover(entry, bareRoomStock(5), (broken) => {
    const outside = ((broken[key] as Loose).notices as Loose[]).find((n) => n.code === 'rooms.outside-basis') ?? assert.fail('kein Hinweis')
    outside.text = String(outside.text).replace(/Zimmers von (\d+),/, (_, euro: string) => `Zimmers von ${Number(euro) + 1},`)
    return 'Betrag im Hinweis'
  })
})
test('Fehlt am Brennstoff der Leistungszeitraum und nennt ihn weder Vorrat noch Rechnung, ist ein verschwundener Hinweis „kein Vorschlag“ nicht gedeckt (#1478)', () => {
  const stock = twoLinesStock(false)
  const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), structuredClone(currentOutputs(stock))]
  const side = now['abrechnung/objekt-1/anlage:hp/2025-01'] as Loose
  const notices = side.notices as Loose[]
  side.notices = notices.filter((n) => n.code !== 'prepayment.no-suggestion')
  assert.equal((side.notices as Loose[]).length, notices.length - 1)
  assert.ok(judge('kern029', stock, old, now, COMPARE_TODAY).unexplained.some((d) => d.path.includes('-prepayment.no-suggestion@costItem:oel')))
})
test('Position ohne Angabe neben dem Vorrat: Gedeckt sind nur die Hinweise und der Entwurf, kein Betrag und kein falscher Hinweis (#1557)', () => {
  for (const [kind, code] of [['open', 'fuel.stock-unmarked'], ['previous', 'fuel.stock-unlinked'], ['empty', 'fuel.stock-unlinked']] as const) {
    const stock = unmarkedOilStock(kind)
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const key = Object.keys(now).find((k) => k.startsWith('abrechnung/') && JSON.stringify(now[k]).includes(code)) ?? assert.fail(kind)
    const caught = (change: (x: Loose, notices: Loose[], sheet: Loose) => void): number => {
      const broken = structuredClone(now)
      const side = broken[key] as Loose
      change(side, side.notices as Loose[], (broken[key.replace('abrechnung/', 'export/')] as Loose).json as Loose)
      return judge('kern029', stock, old, broken, COMPARE_TODAY).unexplained.length
    }
    const first = (x: Loose): Loose => (x.statements as Loose[])[0] ?? assert.fail()
    const hint = (list: Loose[]): Loose => list.find((n) => n.code === code) ?? assert.fail()
    assert.equal(caught(() => undefined), 0, kind)
    assert.ok(caught((x) => { const row = (first(x).rows as Loose[])[0] ?? assert.fail(); row.shareCents = Number(row.shareCents) + 1 }) > 0, `${kind}: Anteil`)
    assert.ok(caught((x) => { first(x).balanceCents = Number(first(x).balanceCents) + 1 }) > 0, `${kind}: Saldo`)
    assert.ok(caught((x) => { first(x).suggestedMonthlyCents = Number(first(x).suggestedMonthlyCents) + 1 }) > 0, `${kind}: Vorschlag`)
    assert.ok(caught((_, list) => { hint(list).text = String(hint(list).text).replace('Heizöl 15.03.2025', 'grundsteuer') }) > 0, `${kind}: andere Position`)
    assert.ok(caught((_, list) => { hint(list).subject = { kind: 'heatingCosts', id: 'andere' } }) > 0, `${kind}: andere Anlage`)
    assert.ok(caught((_, list) => { hint(list).level = 'hint' }) > 0, `${kind}: Stufe`)
    if (kind === 'open') {
      assert.ok(caught((_, list) => { list.splice(list.indexOf(hint(list)), 1) }) > 0, 'Warnung weg, kein Fehler dafür')
      assert.ok(caught((_, __, sheet) => { sheet.draft = false; (sheet.errors as unknown[]).push({ code: 'x' }) }) > 0, 'Zahl der Fehler')
    }
  }
})

test('Etagenheizungen, von denen nur die erste Rechnung gekennzeichnet ist: Jede Abweichung im Vorschlag ist erklärt (#1499)', () => {
  let changed = 0
  for (let seed = 1; seed <= 12; seed++) {
    const { stock: made, options } = branchCase('Etagenheizungen auf Vertrag des Vermieters', seed)
    const [first] = made.costItems.filter((c) => c.key === 'direct')
    const stock = { ...made, heatingPlants: made.heatingPlants?.map((p) => ({ ...p, changeSplit: 'degreeDays' })),
      costItems: made.costItems.map((c) => (c.key === 'direct' ? { ...c, heatingTarget: 'heating', ...(c === first ? {} : { fuelDeliveryId: null, heatingPart: undefined }) } : c)) } as unknown as CompareStock
    const asOf = options.asOf ?? COMPARE_TODAY
    const result = judge('kern029', stock, outputsOf(KERNELS.kern029, stock, asOf, options), currentOutputs(stock, options), asOf)
    assert.deepEqual(result.unexplained.map((d) => `${d.path}: ${d.old} -> ${d.now}`), [], `Startwert ${seed}`)
    changed += result.differences.filter((d) => d.path.includes('.suggested')).length
  }
  assert.ok(changed > 0)
})

test('Verkauf mit verteiltem Erhaltungsaufwand (#1521): ein Cent mehr abziehbar und ein Hinweis trotz Vermietung sind nicht gedeckt', () => {
  const sold = 'verkauf-verteilter-erhaltungsaufwand'
  mustNotCover(sold, allowed(sold).example(), (now, old) => {
    for (const key of Object.keys(now).filter((k) => k.startsWith('steuer/'))) {
      const [n, o] = [now[key] as { expenses: { deductibleCents: number } }, old[key] as { expenses: { deductibleCents: number } }]
      if (n.expenses.deductibleCents === o.expenses.deductibleCents) continue
      n.expenses.deductibleCents++
      return `${key}: ein Cent mehr`
    }
    return null
  })
  mustNotCover(sold, allowed(sold).example(), (now) => {
    const key = Object.keys(now).find((k) => k.startsWith('steuer/'))
    if (key === undefined) return null
    Object.assign(now[key] as object, { spreadWithoutRental: true })
    return `${key}: Hinweis trotz vermieteter Wohnung`
  })
})

test('Verkauf, Verteilung, verbilligte Vermietung und Grundsteuer zusammen: Jede Abweichung ist erklärt, ein Cent daneben nicht (#1521)', () => {
  const name = 'Verkauf mit verteiltem Erhaltungsaufwand'
  let combined = 0
  for (let seed = 1; seed <= 60; seed++) {
    const made = branchCase(name, seed)
    const { stock } = made
    const options: CompareOptions = made.options ?? {}
    const tax = { ...stock.costItems[0], id: 'grundsteuer', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000 + seed * 137, key: 'area', directUnitId: undefined, spreadYears: undefined, period: `${options.year}-01` }
    const both = withCheapRent({ ...stock, costItems: [...stock.costItems, tax] } as unknown as CompareStock)
    const [old, now] = [outputsOf(KERNELS.kern029, both, options.asOf ?? COMPARE_TODAY, options), currentOutputs(both, options)]
    const right = judge('kern029', both, old, now, options.asOf ?? COMPARE_TODAY)
    assert.deepEqual(right.unexplained.map((d) => d.path), [], `Startwert ${seed}`)
    const key = Object.keys(now).find((k) => k.startsWith('steuer/') && right.differences.some((d) => d.path === `${k}.expenses.deductibleCents`))
    if (key === undefined || !right.used.has('verkauf-verteilter-erhaltungsaufwand')) continue
    combined++
    const wrong = structuredClone(now)
    const expenses = (wrong[key] as { expenses: { deductibleCents: number } }).expenses
    expenses.deductibleCents++
    assert.ok(judge('kern029', both, old, wrong, options.asOf ?? COMPARE_TODAY).unexplained.length > 0, `Startwert ${seed}: ein Cent mehr gedeckt`)
  }
  assert.ok(combined > 20, `nur ${combined} mit anderem Abzug`)
})

test('Leerstand, Vormieter und geänderte Personenzahl beim Personenschlüssel: Nur der nachgerechnete Vorschlag ist gedeckt, auch im Rumpf (#1511)', () => {
  const plain = vacantBeforeStock()
  const short = { ...plain, properties: plain.properties?.map((p) => ({ ...p, periodRules: { startMonth: 1, changes: ['2025-10'] } })) } as unknown as CompareStock
  // Zwei von drei Personen an 600 €: 33 € statt 40 €; im Rumpf bis September, 600 € als Jahresbetrag, 33 € statt 43 €
  // Vormieter mit fünf Personen, danach zwei: ebenso 33 €, vorher 22 €. Aus zwei Personen wird im Oktober eine: 300 € im Jahr, 25 €
  const [first] = plain.tenancies.filter((t) => t.unitId === 'b')
  const before = { ...plain, tenancies: [...plain.tenancies, { ...first, id: 'V', tenantName: 'V', persons: 5, start: '2020-01-01', end: '2025-06-30', personHistory: [{ from: '2020-01-01', persons: 5 }] }] } as unknown as CompareStock
  const fewer = { ...plain, tenancies: plain.tenancies.map((t) => (t.unitId === 'b' ? { ...t, persons: 1, personHistory: [{ from: '2025-07-01', persons: 2 }, { from: '2025-10-01', persons: 1 }] } : t)) } as unknown as CompareStock
  // Vorwegabzug von 30 % an einen Laden: Zwei von drei Personen an 420 €, 23 € statt 28 €; im Rumpf dasselbe
  const shop = (stock: CompareStock) => ({ ...stock, units: [...stock.units, { ...selfUnit('l', 40), kind: 'gewerbe' }], tenancies: [...stock.tenancies, { ...stock.tenancies[0], id: 'L', unitId: 'l', tenantName: 'L' }],
    costItems: stock.costItems.map((x) => ({ ...x, commercialShare: { mode: 'percent', basisPoints: 3000 } })) }) as unknown as CompareStock
  // Im Rumpf daneben 480 € nach Fläche, die Hälfte davon seine: 20 € mehr
  const both = { ...short, costItems: [...short.costItems, { ...short.costItems[0], id: 'steuer', category: 'Grundsteuer', description: 'steuer', amountCents: 48000, key: 'area' }] } as unknown as CompareStock
  for (const [name, stock, cents] of [['volles Jahr', plain, 3300], ['Rumpf', short, 3300], ['Vormieter', before, 3300], ['weniger Personen', fewer, 2500],
    ['Vorwegabzug', shop(plain), 2300], ['Vorwegabzug im Rumpf', shop(short), 2300], ['Rumpf mit Grundsteuer', both, 5300]] as const) {
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const wrong = (value: number) => {
      const copy = structuredClone(now)
      const st = (copy['abrechnung/objekt-1/2025-01'] as unknown as { statements: { tenancyId: string, suggestedMonthlyCents: number }[] }).statements.find((x) => x.tenancyId === 'M') ?? assert.fail(name)
      assert.equal(st.suggestedMonthlyCents, cents, name)
      st.suggestedMonthlyCents = value
      return judge('kern029', stock, old, copy, COMPARE_TODAY).unexplained.map((d) => d.path)
    }
    assert.deepEqual(wrong(cents), [], name)
    for (const off of [-100, 100]) assert.ok(wrong(cents + off).length > 0, `${name}: ${cents + off} gedeckt`)
  }
})

test('Rückgabe mit Monat (#1532): Gedeckt ist nur, was 0.29.0 ohne die zurückgegebene Miete ausgibt, nie ein Saldo oder die Summe des Gezahlten', () => {
  for (const which of NAMED_RETURNS) {
    const stock = namedReturnStock(which)
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual(right.unexplained.map((d) => `${d.path}: ${JSON.stringify(d.old)?.slice(0, 80)} -> ${JSON.stringify(d.now)?.slice(0, 80)}`), [], which)
    assert.ok((right.used.get('rueckgabe-mit-monat') ?? 0) > 20, which)
    // Jede Zahl in Mietkonto, Auszug und Einnahmen, einzeln um einen Cent verfälscht, bleibt unerklärt
    let tried = 0
    for (const key of Object.keys(now).filter((k) => /^(mietkonto|auszug|steuer)\/objekt-1\/202[56]/.test(k))) {
      const fields = /^steuer/.test(key) ? ['rentCents', 'allocationsCents', 'formerYearsCents', 'totalCents'] : ['paidCents', 'openCents', 'openRentCents', 'openPrepaymentCents', 'arrearsCents', 'closingBalanceCents', 'openingBalanceCents', 'cents']
      const places: ((root: unknown) => Record<string, unknown>)[] = []
      const walk = (x: unknown, get: (root: unknown) => Record<string, unknown>): void => {
        if (x === null || typeof x !== 'object') return
        places.push(get)
        for (const [name, value] of Object.entries(x)) walk(value, (root) => get(root)[name] as Record<string, unknown>)
      }
      const root = key.startsWith('steuer/') ? (now[key] as { income: { received: unknown } }).income.received : now[key]
      walk(root, (x) => x as Record<string, unknown>)
      for (const get of places) for (const field of fields) {
        if (typeof get(root)[field] !== 'number') continue
        const changed = structuredClone(now[key])
        const target = get(key.startsWith('steuer/') ? (changed as unknown as { income: { received: unknown } }).income.received : changed)
        target[field] = Number(target[field]) + 1
        tried++
        assert.ok(judge('kern029', stock, old, { ...now, [key]: changed } as Outputs, COMPARE_TODAY).unexplained.length > 0, `${which}, ${key}: ${field} verfälscht und gedeckt (${JSON.stringify(target).slice(0, 200)})`)
      }
    }
    assert.ok(tried > 100, `${which}: nur ${tried} Proben`)
  }
})

test('Heizöl mit Bestandsrechnung, verknüpft nur eine kleine Lieferung: Gedeckt ist genau der Abzug, den 0.29.0 mit lauter Brennstoffpositionen macht (#1550)', () => {
  for (const [name, row] of [['ohne Vorrat', {}], ['Anfang und Rest', { openingQuantity: 300, openingCostCents: 9000, openingEmissionsKg: 800, openingCo2Cents: 1500, closingQuantity: 320 }], ['Rest', { closingQuantity: 500 }]] as const) {
    const stock = smallLinkedOilStock(row)
    const [old, now] = [outputsOf(KERNELS.kern029, stock, COMPARE_TODAY), currentOutputs(stock)]
    const right = judge('kern029', stock, old, now, COMPARE_TODAY)
    assert.deepEqual(right.unexplained.map((d) => d.path), [], name)
    assert.ok(right.used.has('co2-nur-gutschrift-gekennzeichnet'), name)
    const wrong = structuredClone(now)
    const relief = Object.entries(wrong).filter(([key]) => key.startsWith('abrechnung/')).flatMap(([, x]) => (x as unknown as { statements?: { rows: { kind?: string, shareCents: number }[] }[] }).statements ?? []).flatMap((x) => x.rows).find((r) => r.kind === 'co2Relief') ?? assert.fail(name)
    relief.shareCents += 1
    assert.ok(judge('kern029', stock, old, wrong, COMPARE_TODAY).unexplained.length > 0, `${name}: falscher Abzug gedeckt`)
  }
})

test('Teils gekennzeichnete Heizkosten und ein Tausch, nach dem nur eine Anlage getrennt abrechnet: Jede Abweichung ist erklärt (#1504, #1505, #1506, #1540)', () => {
  for (const [name, stock, ids] of [
    ['nur die neue getrennt', halfSeparateSwapStock('new'), ['vorschlag-tausch-neue-getrennt']], ['nur die alte getrennt', halfSeparateSwapStock('old'), ['vorschlag-tausch-alte-getrennt']],
    ['Trennung beendet', separateEndedStock(false), ['vorschlag-tausch-alte-getrennt']], ['Trennung beendet und getauscht', separateEndedStock(true), ['vorschlag-tausch-alte-getrennt']],
    ['Rumpf', shortUnmarkedStock(), ['vorschlag-rumpf-ohne-kennzeichen']], ['Rumpf, teils gekennzeichnet', partlyMarkedStock(), ['vorschlag-rumpf-teils-gekennzeichnet']], ['Rumpf, Position ohne Zeitraum', partlyMarkedStock('open'), ['vorschlag-rumpf-teils-gekennzeichnet']],
    ['Rumpf, Wartung ohne Zeitraum', partlyMarkedStock('operating'), ['vorschlag-rumpf-teils-gekennzeichnet']], ['nur die Gutschrift', creditOnlyStock(), ['co2-nur-gutschrift-gekennzeichnet']],
    ['Vorrat, Rechnung ohne Angabe', unmarkedOilStock('open'), ['vorrat-position-ohne-angabe']], ['Vorrat, Schlüssel aus dem Vorjahr', unmarkedOilStock('previous'), ['vorrat-schluessel-aus-vorjahr']], ['Vorrat, nur Wartung', unmarkedOilStock('operating'), ['co2-ohne-brennstoff']], ['Vorrat leer', unmarkedOilStock('empty'), ['vorrat-schluessel-aus-vorjahr']],
    ['kleine Rechnung', smallMarkedStock(), ['co2-nur-gutschrift-gekennzeichnet']],
    ['nur die Gutschrift, ohne § 43', withoutGmodg(creditOnlyStock()), ['co2-nur-gutschrift-gekennzeichnet']],
    ['kleine Rechnung, ohne § 43', withoutGmodg(smallMarkedStock()), ['co2-nur-gutschrift-gekennzeichnet']],
    ['Gutschrift mit der Lieferung verknüpft', linkedCreditStock(), ['co2-nur-gutschrift-gekennzeichnet']], ['Tausch im Kalenderjahr, die neue erst 2026', calendarSwapStock('year'), ['vorschlag-anlage-endet']],
    ['zwei Tausche im Vorjahr, eigene Heizperiode', twoSwapsOwnStock(), ['vorschlag-rumpf-vorjahr-eigene-heizperiode']], ['Tausch im Rumpf', calendarSwapStock('short'), ['vorschlag-tausch-getrennt']], ['Rumpf, zwei Heizungen', twoLinesStock(true), ['vorschlag-rumpf-zwei-heizungen']], ['Rumpf, zwei Heizungen, eine gemessen', twoLinesTankStock(), ['vorschlag-rumpf-zwei-heizungen']], ['Rumpf, zwei Heizungen, Öl ohne Vorjahr', twoLinesStock(false), ['vorschlag-rumpf-zwei-heizungen']], ['Rumpf, halbes Vorjahr nach dem Tausch', halfLastYearStock(), ['vorschlag-rumpf-vorjahr-nach-tausch']], ['Rumpf, halbes Vorjahr, eigene Heizperiode', halfLastYearOwnStock(), ['vorschlag-rumpf-vorjahr-nach-tausch']], ['Rumpf, halbes Vorjahr, getrennt', halfLastYearApartStock(), ['vorschlag-rumpf-vorjahr-nach-tausch']], ['Rumpf, Tausch ohne Nachfolger', looseSwapStock(), ['vorschlag-rumpf-tausch-eigene-heizperiode']], ['Rumpf, Lieferung verknüpft', linkedShortStock(), ['vorschlag-rumpf-lieferung-verknuepft']], ['Rumpf, nur aus dem Tank', shortTankStock(), ['vorschlag-rumpf-vorrat', 'vorschlag-gradtage-grundlage']],
    ['kleine Rechnung verknüpft', smallLinkedStock(), []], ['kleine Rechnung verknüpft, ohne § 43', withoutGmodg(smallLinkedStock()), []],
    ['Etage ohne CO₂-Angaben 2', flatWithoutCo2Stock(2), ['co2-etage-ohne-angaben']], ['Etage ohne CO₂-Angaben 3', flatWithoutCo2Stock(3), ['co2-etage-ohne-angaben']],
  ] as const) {
    const asOf = name.startsWith('Etage') ? '2029-03-15' : COMPARE_TODAY
    const result = judge('kern029', stock, outputsOf(KERNELS.kern029, stock, asOf), currentOutputs(stock, { asOf }), asOf)
    assert.deepEqual(result.unexplained.map((d) => `${d.path}: ${JSON.stringify(d.old)?.slice(0, 80)} -> ${JSON.stringify(d.now)?.slice(0, 80)}`), [], name)
    for (const id of ids) assert.ok(result.used.has(id), `${name}: ${id}`)
  }
})
