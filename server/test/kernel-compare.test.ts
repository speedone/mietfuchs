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
  ALLOWED_DIFFERENCES, compareOutputs, compareStock, COMPARE_TODAY, currentOutputs, CURRENT_KERNEL, differencesOf, fileOutputsOf, frozenReadersOf, judge, outputsOf, reportOf, shrinkStock,
  type CompareOptions, type Kernel, type Outputs,
} from '../testing/kernelCompare.ts'
import { baseCompareStock, EMPTY_STOCK, hangs029, orderedOf, sameDayBackCase, sameDaySwapCase, straightOf, withYearlySteps, type CompareStock } from '../testing/kernelStocks.ts'
import { compareVatStock, KERNEL_NAMES, KERNELS, outputsInChild, readCovered, unfinished } from '../testing/kernelRun.ts'
import { loadFixtures } from '../testing/fixtures.ts'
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
    if (a.id !== 'krumme-daten') assert.ok((total.get(a.id) ?? 0) > 0, `${a.id}: deckt in keinem Teil der CI und an keinem Aufruf etwas`)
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
  // Ein Wechsel am ersten Tag des Zeitraums ist keiner: Dort weicht nichts ab, und der Eintrag bindet nichts.
  const first = against029(meterStock({ x: { participates: false, usageChanges: [{ from: '2026-01-01', usage: 'vermietet' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2026-03-31', '2026-12-31'] }), { year: 2026 })
  assert.deepEqual([first.differences.length, first.used.size], [0, 0])
})

test('Hauptzähler (#1408): Jede Lage deckt nur ihre Richtung, ein fremder Fehler in die andere bleibt unerklärt', () => {
  // Ein Kern, der eine Lücke übergeht: Was heute als Rest des Hauptzählers beim Vermieter bleibt, macht er zum Eigenanteil.
  const ignoresGap: Kernel = brokenKernel((r) => {
    const rest = r.landlord.rows.find((x) => x.costItemId === 'w')?.landlordParts?.find((p) => p.reason === 'mainMeterRest')
    if (rest) { rest.reason = 'selfUse'; r.selfUsedShareCents += rest.cents }
  })
  // Wohnung x ab 01.04. außerhalb, ihr Zähler lückenlos; daneben eine zweite selbstgenutzte Wohnung, deren eigener Zähler nur bis
  // 31.05. abgelesen ist. 0.29.0 und der Kern von heute lassen den Rest deshalb beim Vermieter. Der fehlerhafte Kern erhöht den
  // Eigenanteil. Ein Nutzungswechsel deckt nur „Eigenanteil gesunken“: Das bleibt unerklärt.
  const gap = meterStock({ x: { usageChanges: [{ from: '2026-04-01', usage: 'ausgenommen' }] }, tenancies: [['t', '2024-01-01', null]], read: ['2025-12-31', '2026-12-31'] })
  const second = { ...gap, units: [...gap.units, { id: 'e2', propertyId: 'h', name: 'e2', areaM2: 50, participates: false, selfUsed: true, selfPersons: 1, localRents: [] }],
    meters: [...gap.meters, { id: 'ze', propertyId: 'h', unitId: 'e2', type: 'kaltwasser', name: 'e2', unit: 'm³' }],
    readings: [...gap.readings, { id: 'r5', meterId: 'ze', date: '2025-12-31', value: 0 }, { id: 'r6', meterId: 'ze', date: '2026-05-31', value: 20 }] } as unknown as CompareStock
  assert.deepEqual(against029(second, { year: 2026 }).differences.length, 0, 'ohne Fehler weicht hier nichts ab')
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
  assert.deepEqual(differencesOf([1, 2], [1, 2, 3]).map((d) => d.path), ['.length'])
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
  assert.deepEqual(differencesOf({ notices: [{ code: 'b' }, { code: 'c' }] }, { notices: [{ code: 'a' }, { code: 'b' }, { code: 'c' }] }).map((d) => d.path), ['.notices.length', '.notices[0].code', '.notices[1].code'])
  assert.deepEqual(differencesOf({ info: { missing: ['1b', '4'] } }, { info: { missing: ['1b'] } }, { numbersOnly: true }).map((d) => d.path), ['.info.missing.length'])
  assert.deepEqual(differencesOf({ reason: 'vacancy' }, { reason: 'Ein Satz als Grund' }, { numbersOnly: true }).map((d) => d.path), ['.reason'])
  assert.deepEqual(differencesOf({ reason: 'Wegen des Auszugs' }, { reason: 'Wegen des Auszugs im Mai' }, { numbersOnly: true }), [])
  // Eine Liste von Sätzen darf gegen kern029 länger oder kürzer sein (neuere Hinweise); eine Liste mit Zahlen nicht.
  assert.deepEqual(differencesOf({ warnings: ['Ein Hinweis.'] }, { warnings: ['Ein Hinweis.', 'Noch ein Hinweis.'] }, { numbersOnly: true }), [])
  assert.deepEqual(differencesOf({ lines: [{ cents: 1 }] }, { lines: [{ cents: 1 }, { cents: 2 }] }, { numbersOnly: true }).map((d) => d.path), ['.lines.length'])
  assert.deepEqual(differencesOf({ id: 'a' }, { id: 'b' }, { numbersOnly: true }).map((d) => d.path), ['.id'])
  // Eine Ausgabe, die nur eine Seite hat, ist eine Abweichung und keine Lücke.
  assert.equal(compareOutputs({ 'steuer/x/2025': 1 }, {}).differences.length, 1)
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
