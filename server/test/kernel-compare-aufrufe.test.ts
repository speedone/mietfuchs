// Vergleichslauf alt gegen neu über die mitgeschriebenen Aufrufe der Tests (#1339, #1340): Jeder Aufruf aus
// server/test/fixtures/kern/aufrufe.jsonl.gz läuft auf beiden festgehaltenen Ständen des Rechenkerns und auf dem Kern von
// heute. Die Aufrufe tragen, was kein erzeugter Bestand trägt: die Sonderlagen, die einzelne Tests von Hand gebaut haben.
// Gegen kernBasis muss alles gleich sein; gegen kern029 darf nur abweichen, was in ALLOWED_DIFFERENCES steht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ALLOWED_DIFFERENCES, callOutputs, compareCall, CURRENT_KERNEL, COMPARE_TODAY, type Outputs } from '../testing/kernelCompare.ts'
import { decodeCall, MUTATIONS_FILE, readCalls } from '../testing/coverageDriver.ts'
import { CALLS_LABEL, checkCovered, compareCalls, KERNELS } from '../testing/kernelRun.ts'

// Funktionen, die es in 0.29.0 nicht gab, mit der Zahl der mitgeschriebenen Aufrufe an sie.
const MISSING_IN_029: Record<string, number> = { 'ownedWindow.distribute': 3, 'ownedWindow.sidesOf': 1 }

test('Mitgeschriebene Aufrufe: kernBasis rechnet jeden wie der Kern von heute, kern029 weicht nur ab, wo es in der Liste steht', () => {
  const result = compareCalls()
  if (process.env.KERNEL_COMPARE_SHOW === '1') console.log(JSON.stringify(result))
  assert.ok(result.calls >= 500, `nur ${result.calls} Aufrufe in server/test/fixtures/kern/aufrufe.jsonl.gz`)
  // Jeder Aufruf läuft wirklich auf kernBasis: Der Stand trägt jedes Modul, aus dem mitgeschrieben wird.
  assert.deepEqual(result.missing.kernBasis, {}, 'kernBasis kennt eine mitgeschriebene Funktion nicht: KERNEL_MODULES in scripts/kernel-bundle.mjs ergänzen und den Stand neu erzeugen')
  assert.equal(result.ran.kernBasis, result.calls)
  // Fast jeder trägt ein Ergebnis; wenige prüfen, dass der Kern einen krummen Bestand ablehnt.
  assert.ok(result.filled >= result.calls * 0.9 && result.refused <= result.calls / 20, `${result.filled} Aufrufe mit Inhalt, ${result.refused} von beiden Seiten abgelehnt`)
  // kern029 kennt nicht jede Funktion von heute. Welche fehlen und wie viele Aufrufe das trifft, steht fest: Ein Aufruf,
  // der dort nicht läuft, ist gegen 0.29.0 nicht verglichen.
  assert.deepEqual(result.missing.kern029, MISSING_IN_029)
  checkCovered('alle', [CALLS_LABEL], { [CALLS_LABEL]: result.covered })
  // Die Einträge, die nur an Aufrufen greifen (`exampleCall`), greifen dort auch.
  for (const a of ALLOWED_DIFFERENCES.filter((x) => x.exampleCall !== undefined)) assert.ok((result.covered[a.id] ?? 0) > 0, `${a.id} deckt an keinem Aufruf etwas (${a.exampleCall}). Ist die Abweichung weg, gehört der Eintrag gestrichen.`)
})

test('Die Kennung der zurückgegebenen Zahlung (#1552) ist nur an der Rückgabe und nur mit einer Zahlung von davor erklärt', () => {
  const entry = ALLOWED_DIFFERENCES.find((a) => a.id === 'rueckgabe-nennt-zahlung') ?? assert.fail('Eintrag fehlt')
  const slice = (paymentId: string, paidOn: string, cents: number, returns?: string[]) => ({ paymentId, paidOn, month: '2025-01', component: 'baseRent', cents, ...(returns ? { returns } : {}) })
  const old = [slice('a', '2025-01-03', 50000), slice('b', '2025-02-03', 40000), slice('z', '2025-01-20', -50000)]
  const covers = (at: number, returns: string[], change: (now: ReturnType<typeof slice>[]) => void = () => {}): boolean => {
    const now = old.map((x, i) => (i === at ? { ...x, returns } : { ...x }))
    change(now)
    const key = 'aufruf/x/rentAllocation.allocateRentPayments'
    const path = `${key}[${at}].returns`
    return entry.path.test(path) && entry.when({ path, at: key, old: undefined, now: returns }, { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] },
      { at: key, inner: `[${at}].returns`, old, now, all: { old: {}, now: {} }, asOf: '2025-12-31' })
  }
  assert.equal(covers(2, ['a']), true)
  assert.equal(covers(2, ['b']), false, 'eine spätere Zahlung')
  assert.equal(covers(2, ['x']), false, 'eine, die es nicht gibt')
  assert.equal(covers(2, []), false, 'keine')
  assert.equal(covers(0, ['a']), false, 'an der Zahlung selbst')
  assert.equal(covers(2, ['a'], (now) => { now[0] = slice('a', '2025-01-03', 49999) }), false, 'ein anderer Betrag an der Zahlung')
  // Ein Betrag liegt nie auf dem Pfad
  assert.equal(entry.path.test('aufruf/x/rentAllocation.allocateRentPayments[2].cents'), false)
})

// ---------- Abgewandelte Aufrufe der Anlage V gegen 0.29.0 ----------

// Die Abwandlungen (abwandlungen.jsonl.gz) laufen sonst nur gegen kernBasis: Viele sind fachlich sinnlos, und die Liste muss sie nicht erklären.
// Diese hier kamen mit #1554 und #1528 dazu oder zeigten eine Lücke der Liste; ihre Beträge sind nachgerechnet.
type Loose = Record<string, unknown>
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const listAt = (v: unknown, key: string): Loose[] => { const x = isRecord(v) ? v[key] : undefined; return Array.isArray(x) ? x.filter(isRecord) : [] }
const mutation = (id: string): string => readCalls(MUTATIONS_FILE).find((line) => createHash('sha1').update(line).digest('hex').startsWith(id)) ?? assert.fail(`Abwandlung ${id} fehlt in abwandlungen.jsonl.gz`)
const sheetOf = (outputs: Outputs): Loose => { const x = Object.entries(outputs).find(([key]) => key.startsWith('steuer/'))?.[1]; return isRecord(x) ? x : assert.fail('kein Blatt') }
const expensesOf = (outputs: Outputs): Loose => { const x = sheetOf(outputs).expenses; return isRecord(x) ? x : assert.fail('keine Kosten') }
const compare = (id: string, change: (now: Outputs) => void = () => {}): { open: string[]; used: string[] } => {
  const line = mutation(id)
  const fresh = (): ReturnType<typeof decodeCall> => decodeCall(line)
  const nowOutputs = structuredClone(callOutputs(CURRENT_KERNEL, fresh, id, COMPARE_TODAY, { strict: true }))
  change(nowOutputs)
  const c = compareCall(KERNELS.kern029, 'kern029', fresh, id, { nowOutputs })
  return { open: c.unexplained.map((d) => d.path), used: [...c.used.keys()] }
}
const centsAt = (x: Loose, key: string): number => (typeof x[key] === 'number' ? x[key] : 0)
// `cents` vom privaten zum abziehbaren Teil, auf jeder Ebene des Blatts gleich, samt den Überschüssen: Die Summen gehen weiter auf.
function shiftPrivate(outputs: Outputs, cents: number): void {
  const e = expensesOf(outputs)
  const item = listAt(e, 'items')[0] ?? assert.fail('keine Position')
  for (const level of [e, item, ...listAt(e, 'groups').filter((g) => g.key === item.group).flatMap((g) => [g, ...listAt(g, 'categories').filter((x) => x.category === item.category)])]) {
    level.privateCents = centsAt(level, 'privateCents') - cents
    level.deductibleCents = centsAt(level, 'deductibleCents') + cents
  }
  const sheet = sheetOf(outputs)
  for (const key of ['surplusSollCents', 'surplusPaidCents', 'surplusReceivedCents']) if (typeof sheet[key] === 'number') sheet[key] = sheet[key] - cents
}
const EXPLAINED: Record<string, string> = {
  '10d33de9': 'kuerzung-nach-flaeche-und-tagen', '18dadcbc': 'umlagen-der-gebuchten-tage', '408310e2': 'kuerzung-nach-flaeche-und-tagen', '4a3d9166': 'anlage-v-besitzzeit',
  '4e29e6c3': 'privater-teil-der-besitzzeit', '52668106': 'privater-teil-ohne-einzelbetrag', '65393238': 'privater-teil-der-besitzzeit', '81ea396b': 'kuerzung-nach-flaeche-und-tagen',
  a63951a1: 'kuerzung-nach-flaeche-und-tagen', ab99ed9a: 'kuerzung-nach-flaeche-und-tagen', bbc01d58: 'kuerzung-nach-flaeche-und-tagen', c056a211: 'anlage-v-besitzzeit',
  cc447716: 'kuerzung-nach-flaeche-und-tagen', cef4a753: 'einheit-nimmt-nicht-teil', d65796ba: 'einheit-nimmt-nicht-teil', f04d22cf: 'privater-teil-vorwegabzug-ohne-menge',
  '3538cc0c': 'rest-nach-flaeche-an-alle', aedf0bb5: 'zwischenzaehler-ohne-luecke-getauscht', f3a93ac3: 'privater-teil-der-besitzzeit',
}

test('Abgewandelte Aufrufe der Anlage V: gegen 0.29.0 erklärt, ein Betrag, der von privat zu abziehbar wandert, nicht', () => {
  for (const [id, entry] of Object.entries(EXPLAINED)) {
    const right = compare(id)
    assert.deepEqual(right.open, [], id)
    assert.ok(right.used.includes(entry), `${id}: ${entry} deckt nichts, sondern ${right.used.join(', ')}`)
    for (const cents of [500, -500]) assert.ok(compare(id, (now) => shiftPrivate(now, cents)).open.length > 0, `${id}: ${cents} Cent von privat zu abziehbar gedeckt`)
  }
})

// Bekannter offener Fall (#1588): 1.200 € nach Personen, der Mieter mit 0 Personen, daneben ist nur die eigene Wohnung bewohnt. Richtig ist alles
// privat (1.200,00 €). 0.29.0 rechnete 855,00 € privat, heute sind es ebenso 855,00 €, nur gilt der Rest als unentgeltlich statt als abziehbar.
// Kein Eintrag erklärt das. Ist #1588 behoben, schlägt dieser Test an: Dann gehört der Aufruf nach oben und 120000 hierher.
test('Anlage V nach Personen, wenn der Mieter keine Person hat (#1588): bekannter offener Fall, der Betrag ist falsch und bleibt unerklärt', () => {
  const line = mutation('d0ef0af6')
  const of = (kernel: typeof CURRENT_KERNEL): number[] => { const e = expensesOf(callOutputs(kernel, () => decodeCall(line), 'd0ef0af6', COMPARE_TODAY)); return ['privateCents', 'gratuitousCents', 'deductibleCents'].map((key) => centsAt(e, key)) }
  assert.deepEqual(of(KERNELS.kern029), [85500, 0, 34500])
  assert.deepEqual(of(CURRENT_KERNEL), [85500, 34500, 0])
  assert.ok(compare('d0ef0af6').open.some((path) => path.endsWith('.expenses.deductibleCents')), 'ein Eintrag der Liste erklärt den falschen Betrag')
})
