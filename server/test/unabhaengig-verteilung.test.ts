// Gegenprobe zum Rechenkern (#1338): Der unabhängige Rechner (server/testing/dayByDay.ts) rechnet jede Position Tag für
// Tag aus dem rohen Bestand nach, und `computeSettlement` muss dasselbe ergeben: die genauen Anteile (`onAllocation`)
// bis auf Gleitkommarauschen, die Cent nach der einen Rundungsregel, die Summe je Position genau, dazu die
// Monatsanteile der Vorauszahlung. Über zufällige Bestände mit festem Startwert; mehr Startwerte mit INV_TO.
//
// Der Test zählt, wie oft jeder Schlüssel mit jeder Besonderheit wirklich vorkommt (der Empfänger trägt etwas) und wie
// oft jedes Ereignis an jedem Rand des Zeitraums liegt, und scheitert, wenn etwas davon fehlt: Ein Erzeuger, der eine
// Lage nie baut, prüft sie auch nicht (#1340).
//
// **Benannte Ausnahmen**: die Aussparungen für bekannte Fehler des Kerns (`OPEN`, je Issue eine Zeile) und überschneidende
// Mietverhältnisse, an der Position begründet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { computeSettlement, type AllocationTrace } from '../src/calc.ts'
import type { Snapshot, SnapshotCostItem, SnapshotTenancy } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { distributionStock, roomStock, PLANT_TIME, type DistributionStock } from '../testing/distributionStocks.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { randomRentStock } from '../testing/rentStock.ts'
import { dayByDay, isLandlord, nextDay, prepaymentDayByDay, roundDayByDay, roundLaborDayByDay, supports } from '../testing/dayByDay.ts'

const SEEDS = Number(process.env.INV_TO ?? 200)
const FIRST = Number(process.env.INV_FROM ?? 1)

// ---------- Wächter ----------

test('Der unabhängige Rechner teilt mit dem Kern keine Zeile: kein Laufzeitimport aus server/src oder shared', () => {
  const source = fs.readFileSync(new URL('../testing/dayByDay.ts', import.meta.url), 'utf8')
  // Jede Zeile, die etwas aus einer anderen Datei holt: `import …` und `export … from`.
  const imports = source.split('\n').map((l) => l.trim()).filter((l) => /^import\b/.test(l) || /^export\b.*\bfrom\s*['"]/.test(l))
  assert.ok(imports.length > 0, 'der Wächter findet die Importzeile nicht mehr')
  for (const line of imports) assert.match(line, /^import type /, `nur reine Typimporte sind erlaubt: ${line}`)
  assert.doesNotMatch(source, /\bimport\s*\(|\brequire\s*\(/, 'kein nachgeladener Import')
})

// ---------- Bestände ----------

// **Aussparungen für bekannte Fehler des Kerns, je Issue eine Zeile.** Ist die Korrektur in main, fällt die Zeile, und der
// Test prüft die Lage voll. Vorab ausprobieren, ohne die Zeile zu löschen: INV_FIXED=1362,1367.
const OPEN: ReadonlySet<string> = new Set([
  '1351', // Rest des Hauptzählers als Eigenanteil neben Leerstand: ein Cent neben der Rundungsregel
].filter((issue) => !(process.env.INV_FIXED ?? '').split(',').includes(issue)))
const STEPS_BEFORE_MOVE_IN = !OPEN.has('1362')


type Stock = DistributionStock
const AVOID: ReadonlySet<string> = new Set(['1362', '1367'].filter((issue) => OPEN.has(issue)))
const randomStock = (seed: number): Stock => distributionStock(seed, { avoid: AVOID })
const randomRoomStock = roomStock
const HEATING = 'Heizung und Warmwasser'

// ---------- Abdeckung ----------

const VARIANTS = ['Fläche', 'Einheiten', 'Personen', 'Verbrauch', 'Verbrauch mit Ablesung im Zeitraum', 'Verbrauch mit Zählerwechsel', 'Verbrauch mit zwei Tarifen',
  'Verbrauch mit Rest des Hauptzählers', 'Verbrauch mit verteiltem Rest', 'Anteile', 'Direkt', 'Geräte', 'Miteigentum', 'Gradtage', 'Gradtage bei Personen', 'Aufteilung nach Zeit',
  'Nicht vereinbart', 'Hauswarttätigkeit', 'Leistungszeitraum', 'Lohnanteil', 'Zimmer', 'Zimmer mit Zähler der Wohnung', 'Zimmer mit eigenen Zählern'] as const
const FEATURES = ['Mieterwechsel', 'Leerstand', 'Eigennutzung', 'Nutzungswechsel', 'Einzug mitten im Monat'] as const
type Variant = typeof VARIANTS[number]
type Feature = typeof FEATURES[number]
// Was jeder Lauf mindestens einmal enthalten muss, neben Schlüssel mal Besonderheit: jedes Ereignis an jedem Rand.
const EVENTS = ['Einzug', 'Auszug', 'Nutzungswechsel', 'Personenstufe', 'Ablesung', 'Zählerwechsel']
const REQUIRED_MARKS = [
  ...EVENTS.flatMap((e) => ['am ersten Tag', 'am zweiten Tag', 'am vorletzten Tag', 'am letzten Tag', 'am 29.02.'].map((d) => `${e} ${d}`)),
  'Zählerwechsel als letzte Ablesung', 'keine Ablesung am Anfang', 'keine Ablesung am Ende', 'erste Ablesung vor dem Zeitraum', 'letzte Ablesung nach dem Zeitraum',
  'Rumpfzeitraum', 'Zeitraum über den Jahreswechsel', '29.02. im Zeitraum', 'Überschneidung', 'Hauptzähler als Basis', 'Jahreskorrektur der Vorauszahlung',
  'Einheit ohne Fläche, leer', 'Einheit ohne Fläche, vermietet ohne Bewohner', 'Einheit ohne Fläche, bewohnt bis zum Auszug',
  'Wohnung mit Zimmern ohne eigene Fläche', 'Zimmer ohne Flächen', 'Verbrauch mit verteiltem Rest',
  ...(STEPS_BEFORE_MOVE_IN ? ['Personenstufen vor dem Einzug'] : []),
]

function variantsOf(stock: Stock, item: SnapshotCostItem): Variant[] {
  const { snapshot } = stock
  if (snapshot.rooms) return [item.key !== 'meter' ? 'Zimmer' : stock.marks.includes('Zimmer mit Zähler der Wohnung') ? 'Zimmer mit Zähler der Wohnung' : 'Zimmer mit eigenen Zählern']
  const found: Variant[] = []
  if (item.category === HEATING) found.push(item.heatingPlantId === PLANT_TIME ? 'Aufteilung nach Zeit' : item.key === 'persons' ? 'Gradtage bei Personen' : 'Gradtage')
  else if (item.key === 'area') found.push('Fläche')
  else if (item.key === 'units') found.push('Einheiten')
  else if (item.key === 'persons') found.push('Personen')
  else if (item.key === 'custom') found.push('Anteile')
  else if (item.key === 'direct') found.push('Direkt')
  else if (item.key === 'devices') found.push('Geräte')
  else if (item.key === 'external') found.push('Miteigentum')
  else if (item.key === 'meter') {
    const inside = snapshot.readings.filter((r) => r.meterId !== 'z-haupt' && r.date >= snapshot.period.from && r.date < snapshot.period.to)
    found.push(item.meterRest ? 'Verbrauch mit verteiltem Rest' : 'Verbrauch')
    if (inside.some((r) => !r.replacement)) found.push('Verbrauch mit Ablesung im Zeitraum')
    if (inside.some((r) => r.replacement)) found.push('Verbrauch mit Zählerwechsel')
    if (snapshot.meters.some((m) => m.twoTariffs)) found.push('Verbrauch mit zwei Tarifen')
    if (stock.marks.includes('Hauptzähler als Basis')) found.push('Verbrauch mit Rest des Hauptzählers')
  }
  if ((item.notAgreedTenancyIds ?? []).length > 0) found.push('Nicht vereinbart')
  if (item.doneByCaretaker) found.push('Hauswarttätigkeit')
  if (item.serviceFrom !== undefined) found.push('Leistungszeitraum')
  if ((item.labor35aCents ?? 0) > 0) found.push('Lohnanteil')
  return found
}

// Welche Besonderheiten an dieser Position wirklich Geld bewegen: gemessen an den Empfängern, die etwas tragen.
function featuresOf(snapshot: Snapshot, item: SnapshotCostItem, exact: ReadonlyMap<string, number>): Feature[] {
  const { period } = snapshot
  const carries = (recipient: string): boolean => Math.abs(exact.get(recipient) ?? 0) > 1e-9
  const relevant = snapshot.units.filter((u) => (item.key === 'direct' ? u.id === item.directUnitId
    : item.key === 'custom' ? (item.customShares?.[u.id] ?? 0) > 0
      : !item.participantUnitIds || item.participantUnitIds.includes(u.id)))
  const paying = snapshot.tenancies.filter((t) => carries(t.id) && relevant.some((u) => u.id === t.unitId))
  const found: Feature[] = []
  if (relevant.some((u) => paying.filter((t) => t.unitId === u.id).length > 1)) found.push('Mieterwechsel')
  if (carries('vacancy')) found.push('Leerstand')
  if (carries('selfUse')) found.push('Eigennutzung')
  if (relevant.some((u) => (u.usageChanges ?? []).some((c) => c.from > period.from && c.from <= period.to)) && (carries('selfUse') || carries('outsideUnit') || item.key !== 'direct')) found.push('Nutzungswechsel')
  if (paying.some((t) => t.start > period.from && t.start <= period.to && t.start.slice(8) !== '01')) found.push('Einzug mitten im Monat')
  return found
}

// ---------- Vergleich ----------

// Gleitkommarauschen: Kern und Rechner zählen dieselbe Summe in verschiedener Reihenfolge zusammen (der Rechner über
// bis zu 366 Tage). Bei Beträgen bis 4.000 € bleibt das weit unter einem Millionstel Cent; die Schranke wächst mit dem Betrag.
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)

type Counts = { items: number, lines: number, roundedExactly: number, skipped: number, known1351: number, known1351Cent: number, knownFlatVacancy: number, overlapping: number, labor: number, laborExactly: number, amounts: number, notAgreed: number, coverage: Map<string, number>, marks: Map<string, number> }
const newCounts = (): Counts => ({ items: 0, lines: 0, roundedExactly: 0, skipped: 0, known1351: 0, known1351Cent: 0, knownFlatVacancy: 0, overlapping: 0, labor: 0, laborExactly: 0, amounts: 0, notAgreed: 0, coverage: new Map(), marks: new Map() })

function compare(stock: Stock, seed: number, counts: Counts): void {
  const { snapshot } = stock
  const traces: AllocationTrace[] = []
  const settlement = computeSettlement(snapshot, { onAllocation: (a) => traces.push(a) })
  for (const m of new Set(stock.marks)) counts.marks.set(m, (counts.marks.get(m) ?? 0) + 1)
  const check = (item: SnapshotCostItem): void => {
    const where = `Startwert ${seed}, Position ${item.id} (${item.amountCents} ct, ${snapshot.period.from} bis ${snapshot.period.to})`
    if (!supports(snapshot, item)) { counts.skipped++; return }
    const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail(`${where}: ohne Verteilung`)
    const own = dayByDay(snapshot, item)
    if (own.kind === 'noBasis') {
      assert.ok(trace.forced, `${where}: Der Rechner findet keine Verteilbasis, der Kern verteilt trotzdem: ${JSON.stringify(trace.lines)}`)
      counts.skipped++
      return
    }
    assert.ok(!trace.forced, `${where}: Der Kern verteilt nicht, der Rechner schon: ${JSON.stringify([...own.exact])}`)
    counts.items++
    if (item.key === 'amounts') counts.amounts++
    // Summe je Position: genau der Betrag.
    assert.equal(trace.lines.reduce((a, l) => a + l.cents, 0), item.amountCents, `${where}: Die Cent ergeben nicht den Betrag`)
    // **#1351**: Ist der Hauptzähler die Basis und sein Rest (auch) Eigenanteil, zählt die Spur
    // diesen Rest ein zweites Mal als Rest des Hauptzählers und nimmt ihn vom Leerstand; der Kern schiebt die Cent erst
    // nach dem Runden zurück. Gerundet wird dann über eine Zeile mehr, und ein Mieter kann einen Cent neben der Regel
    // liegen (kleinster Fall: 100 ct, Mieter 413, leere Wohnung 971, Hauptzähler 2.000 m³, selbstgenutzte Wohnung ohne
    // Zähler: genau 20,65 ct, nach der Regel 21, im Kern 20). Nur dort gilt für die Spur der beiden Zeilen nichts und für
    // die Cent ein Cent Spielraum; die genauen Anteile aller übrigen Empfänger und die Gründe der Abrechnung gelten voll.
    const known1351 = OPEN.has('1351') && item.key === 'meter' && Math.abs(own.selfRest) > noise(item.amountCents) && Math.abs(own.exact.get('vacancy') ?? 0) > noise(item.amountCents)
    if (known1351) counts.known1351++
    // **Überschneidende Mietverhältnisse** (nur an Positionen, an denen zwei Mietverhältnisse an einem Tag dieselbe Einheit
    // tragen, nicht im ganzen Bestand) sind ein Fehler im Bestand, den der Kern meldet und „wie erfasst“ rechnet: Jeder
    // Mieter trägt seinen Anteil, als wäre er allein. Was die Mieter zusammen zu viel tragen, fehlt beim Vermieter; bei
    // welchem seiner Gründe, sagt keine Regel (der Kern kürzt den ersten, der etwas hat). Dort werden die Reste des
    // Vermieters deshalb zusammen verglichen, Mieter, Eigenanteil, Pauschale, Inklusivmiete und „nicht vereinbart“ einzeln.
    const overlapping = own.overlap
    if (overlapping) counts.overlapping++
    const RESTS = overlapping ? ['outsideUnit', 'customRest', 'mainMeterRest', 'noDevices', 'vacancy'] : []
    const fold = <T>(lines: Map<string, T>, sum: (a: T | undefined, b: T) => T): Map<string, T> => {
      if (RESTS.length === 0) return lines
      const out = new Map<string, T>()
      for (const [recipient, value] of lines) { const key = RESTS.includes(recipient) ? 'Reste des Vermieters' : recipient; out.set(key, sum(out.get(key), value)) }
      return out
    }
    // **#1368: Leere Tage eines Zimmers am Zähler der Wohnung** stehen im Kern unter „außerhalb“ statt
    // unter Leerstand. Beide trägt der Vermieter, nur der Grund ist der falsche. Erwartet wird dort, was der Kern ausweist:
    // Der Leerstand der Zimmer wandert in der Erwartung zu „außerhalb“, alles Übrige gilt voll.
    const expectedExact = new Map(own.exact)
    if (OPEN.has('1368') && Math.abs(own.flatVacancy) > 0) {
      counts.knownFlatVacancy++
      expectedExact.set('vacancy', (expectedExact.get('vacancy') ?? 0) - own.flatVacancy)
      expectedExact.set('outsideUnit', (expectedExact.get('outsideUnit') ?? 0) + own.flatVacancy)
    }
    type Line = { landlord: boolean, exact: number, cents: number, laborExact: number, laborCents: number }
    const kernel = fold<Line>(new Map(trace.lines.map((l) => [l.recipient, l])), (a, b) => (a ? { landlord: true, exact: a.exact + b.exact, cents: a.cents + b.cents, laborExact: a.laborExact + b.laborExact, laborCents: a.laborCents + b.laborCents } : b))
    const expectedOf = fold<number>(expectedExact, (a, b) => (a ?? 0) + b)
    const rounded = roundDayByDay(item.amountCents, expectedOf)
    // Unter „nicht vereinbart“ stehen gerundete Anteile mehrerer Mieter, bei Pauschale und Inklusivmiete der Teil einer gerundeten Zeile.
    const listed = (item.notAgreedTenancyIds ?? []).length
    const slackOf = (recipient: string): number => (listed === 0 || isTenant(recipient) ? 1 : recipient === 'notAgreed' ? listed + 2 : ['flatRate', 'inclusive'].includes(recipient) ? 2 : 1)
    // „Nicht vereinbart“ (verteilung.md, #1547): Jeder übrige Mieter und jeder andere Grund des Vermieters bekommt den Cent, den er ohne den Eintrag
    // bekäme; der Rest steht unter „nicht vereinbart“. Pauschale und Inklusivmiete geben ihren Teil des Eingetragenen ab, dort gilt nur ein Cent Spielraum.
    const loose = new Set<string>()
    if (listed > 0 && !overlapping) {
      const plain = dayByDay(snapshot, { ...item, notAgreedTenancyIds: null })
      if (plain.kind !== 'shares') assert.fail(`${where}: ohne den Eintrag keine Verteilbasis`)
      const without = roundDayByDay(item.amountCents, plain.exact)
      const models = ['flatRate', 'inclusive'].filter((k) => Math.abs((plain.exact.get(k) ?? 0) - (expectedOf.get(k) ?? 0)) > 1e-7)
      rounded.ambiguous = without.ambiguous
      if (models.length > 0) for (const recipient of [...models, 'notAgreed']) loose.add(recipient)
      for (const recipient of expectedOf.keys()) if (recipient !== 'notAgreed') rounded.cents.set(recipient, without.cents.get(recipient) ?? 0)
      if (expectedOf.has('notAgreed')) rounded.cents.set('notAgreed', item.amountCents - [...rounded.cents].reduce((a, [k, c]) => (k === 'notAgreed' ? a : a + c), 0))
      counts.notAgreed++
    }
    if (RESTS.length > 0) rounded.ambiguous = true
    const isTenant = (recipient: string): boolean => snapshot.tenancies.some((t) => t.id === recipient)
    for (const recipient of new Set([...expectedOf.keys(), ...kernel.keys()])) {
      const line = kernel.get(recipient)
      const expected = expectedOf.get(recipient) ?? 0
      const cents = line?.cents ?? 0
      if (line) assert.equal(line.landlord, !isTenant(recipient), `${where}: ${recipient} steht auf der falschen Seite`)
      counts.lines++
      if (known1351 && (recipient === 'mainMeterRest' || recipient === 'vacancy')) continue
      // Rohwerte: derselbe genaue Anteil.
      // Ein negativer Rest unter einem halben Cent ist im Kern 0 (nur bei Überschneidung möglich).
      const tinyNegative = recipient === 'Reste des Vermieters' && Math.abs(expected) < 0.5 ? 0.5 : 0
      assert.ok(Math.abs((line?.exact ?? 0) - expected) <= noise(item.amountCents) + tinyNegative, `${where}: ${recipient} trägt im Kern ${line?.exact ?? 0} ct, Tag für Tag gerechnet ${expected} ct`)
      // Cent: nach der einen Rundungsregel derselbe Cent. Liegen zwei Reste gleichauf, entscheidet Rauschen, wer den
      // Restcent bekommt; dann gilt nur, dass die Zeile ihr genauer Wert ab- oder aufgerundet ist.
      if (known1351) {
        assert.ok(Math.abs(cents - (rounded.cents.get(recipient) ?? 0)) <= 1, `${where}: ${recipient} bekommt ${cents} ct, nach der Regel ${rounded.cents.get(recipient) ?? 0} ct (#1351 erklärt nur einen Cent)`)
        if (!rounded.ambiguous && cents !== (rounded.cents.get(recipient) ?? 0)) counts.known1351Cent++
      } else if (rounded.ambiguous || loose.has(recipient)) assert.ok(Math.abs(cents - expected) < (recipient === 'Reste des Vermieters' ? RESTS.length : slackOf(recipient)) + noise(item.amountCents), `${where}: ${recipient} bekommt ${cents} ct bei genau ${expected} ct`)
      else { assert.equal(cents, rounded.cents.get(recipient) ?? 0, `${where}: ${recipient} bekommt den falschen Cent`); counts.roundedExactly++ }
      // Die Abrechnung des Mieters weist genau diese Zeile aus.
      const row = settlement.statements.find((s) => s.tenancyId === recipient)?.rows.find((r) => r.costItemId === item.id)
      if (isTenant(recipient)) assert.equal(row?.shareCents ?? 0, cents, `${where}: Die Abrechnung von ${recipient} nennt einen anderen Betrag`)
      // Lohnanteil nach § 35a (verteilung.md, „§35a-Lohn wird innerhalb der Kostenanteile verteilt“): genau Lohn × Anteil ÷
      // Betrag, je Zeile nie über dem Kostenanteil, ab- oder aufgerundet, solange der Kostenanteil es zulässt.
      const labor = item.labor35aCents ?? 0
      if (labor > 0 && line) {
        const laborExact = (labor * expected) / item.amountCents
        assert.ok(Math.abs(line.laborExact - laborExact) <= noise(item.amountCents), `${where}: Lohn von ${recipient} im Kern genau ${line.laborExact} ct, gerechnet ${laborExact} ct`)
        assert.ok(line.laborCents >= 0 && line.laborCents <= Math.max(0, cents), `${where}: Lohn von ${recipient} ${line.laborCents} ct liegt über dem Kostenanteil ${cents} ct`)
        assert.ok(Math.abs(line.laborCents - laborExact) < 1 + noise(item.amountCents) || line.laborCents === Math.max(0, cents), `${where}: Lohn von ${recipient} ${line.laborCents} ct bei genau ${laborExact} ct`)
        if (isTenant(recipient)) assert.equal(row?.labor35aCents ?? 0, line.laborCents, `${where}: Die Abrechnung von ${recipient} nennt einen anderen Lohnanteil`)
      }
    }
    const labor = item.labor35aCents ?? 0
    if (labor > 0) {
      // Bei einer Überschneidung tragen die Mieter mehr als den Betrag und damit auch mehr als den Lohn.
      if (!overlapping) assert.equal(trace.lines.reduce((a, l) => a + l.laborCents, 0), labor, `${where}: Die Lohnanteile ergeben nicht den Lohn der Rechnung`)
      // Der einzelne Cent des Lohns nach derselben Regel, wo keine Zeile an ihren Kostenanteil stößt und kein Gleichstand ist.
      const own35a = roundLaborDayByDay(labor, item.amountCents, expectedExact, new Map(trace.lines.map((l) => [l.recipient, l.cents])))
      counts.labor++
      if (!own35a.ambiguous && !known1351 && RESTS.length === 0) {
        for (const l of trace.lines) assert.equal(l.laborCents, own35a.cents.get(l.recipient) ?? 0, `${where}: ${l.recipient} bekommt den falschen Cent des Lohns`)
        counts.laborExactly++
      }
    }
    // Was die Abrechnung beim Vermieter je Grund ausweist: der gerundete Wert des Grundes, zusammen der Rest des Betrags.
    const parts = settlement.landlord.rows.find((r) => r.costItemId === item.id)?.landlordParts ?? []
    for (const reason of new Set([...parts.map((x) => x.reason), ...[...expectedExact.keys()].filter(isLandlord)])) {
      const got = parts.filter((x) => x.reason === reason).reduce((a, x) => a + x.cents, 0)
      // Bei einer Überschneidung verrechnet der Kern den negativen Rest mit den übrigen Gründen; es gilt nur die Summe unten.
      if (overlapping) continue
      if (known1351) assert.ok(Math.abs(got - (expectedExact.get(reason) ?? 0)) < 2, `${where}: Grund ${reason} steht mit ${got} ct in der Abrechnung, Tag für Tag gerechnet ${expectedExact.get(reason) ?? 0} ct`)
      else assert.equal(got, kernel.get(reason)?.cents ?? 0, `${where}: Grund ${reason} steht mit ${got} ct in der Abrechnung, in der Verteilung mit ${kernel.get(reason)?.cents ?? 0} ct`)
    }
    assert.equal(parts.reduce((a, x) => a + x.cents, 0), item.amountCents - trace.lines.filter((l) => !l.landlord).reduce((a, l) => a + l.cents, 0), `${where}: Gründe des Vermieters und Mieter ergeben nicht den Betrag`)
    const features = featuresOf(snapshot, item, own.exact)
    for (const v of variantsOf(stock, item)) for (const f of features) counts.coverage.set(`${v} × ${f}`, (counts.coverage.get(`${v} × ${f}`) ?? 0) + 1)
  }
  for (const item of snapshot.costItems) {
    try {
      check(item)
    } catch (error) {
      // Der Bestand erst im Fehlerfall: Ihn bei jeder Prüfung in die Meldung zu schreiben, kostete das Dreifache der Rechnung.
      if (!(error instanceof assert.AssertionError)) throw error
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id)
      assert.fail(`${error.message}\n  Rechner: ${JSON.stringify(own.kind === 'shares' ? [...own.exact] : own.kind)}\n  Kern:    ${JSON.stringify(trace?.lines.map((l) => [l.recipient, l.exact, l.cents, l.laborCents]))}\n  Bestand: ${JSON.stringify(snapshot)}`)
    }
  }
  // Monatsanteile der Vorauszahlung je Abrechnung, mit Jahreskorrektur.
  for (const statement of settlement.statements) {
    const t = snapshot.tenancies.find((x) => x.id === statement.tenancyId) ?? assert.fail(`Startwert ${seed}: Abrechnung ohne Mietverhältnis`)
    assert.equal(statement.prepaymentCents, prepaymentDayByDay(t, snapshot.period.from, snapshot.period.to, snapshot.period.key).cents, `Startwert ${seed}: Vorauszahlung von ${t.id} (${t.start} bis ${t.end ?? 'offen'}, ${JSON.stringify(t.prepayments)}, ${JSON.stringify(t.prepaymentOverrides)})`)
  }
}

test('Gegenprobe: Jede Position ergibt im Kern, was Tag für Tag aus dem Bestand herauskommt, für jeden Schlüssel mit jeder Besonderheit und an jedem Rand', () => {
  const counts = newCounts()
  // INV_ALL=1 hält beim ersten Fehler nicht an, sondern zählt je Position und nennt je Position den ersten (zum Suchen).
  const failures = new Map<string, { count: number, first: string }>()
  for (let seed = FIRST; seed <= SEEDS; seed++) {
    // Auf jeden Bestand ohne Zimmer kommt einer mit Zimmern (er ist klein und rechnet schnell).
    const run = (): void => { compare(randomStock(seed), seed, counts); compare(randomRoomStock(seed), seed, counts) }
    if (!process.env.INV_ALL) { run(); continue }
    try { run() } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const key = `${/Position ([\w-]+)/.exec(message)?.[1] ?? 'Vorauszahlung'}${message.includes('"rooms"') ? ' (Zimmer)' : ''}`
      failures.set(key, { count: (failures.get(key)?.count ?? 0) + 1, first: failures.get(key)?.first ?? message })
    }
  }
  if (failures.size > 0) assert.fail([...failures].map(([key, f]) => `${f.count}-mal ${key}: ${f.first.slice(0, Number(process.env.INV_ALL) > 1 ? 20000 : 700)}`).join('\n\n'))
  const table = VARIANTS.map((v) => `${v}: ${FEATURES.map((f) => `${f} ${counts.coverage.get(`${v} × ${f}`) ?? 0}`).join(', ')}`).join('\n')
  const marks = REQUIRED_MARKS.map((m) => `${m} ${counts.marks.get(m) ?? 0}`).join('; ')
  if (process.env.INV_SHOW) console.log(`${counts.items} Positionen, ${counts.lines} Zeilen, davon ${counts.roundedExactly} auf den Cent bestimmt, ${counts.skipped} ausgelassen, #1351: ${counts.known1351} Positionen, ${counts.known1351Cent} Zeilen einen Cent daneben; leere Zimmertage unter „außerhalb“: ${counts.knownFlatVacancy}; Positionen mit Überschneidung ${counts.overlapping}; Lohn ${counts.labor}, davon ${counts.laborExactly} auf den Cent; Einzelbeträge ${counts.amounts}\n${table}\n${marks}`)
  // Jede Kombination kommt wirklich vor; sonst prüfte der Test sie nur dem Namen nach.
  const missing = [...VARIANTS.flatMap((v) => FEATURES.map((f) => `${v} × ${f}`)).filter((k) => (counts.coverage.get(k) ?? 0) === 0), ...REQUIRED_MARKS.filter((m) => (counts.marks.get(m) ?? 0) === 0)]
  assert.deepEqual(missing, [], `Das kommt in ${SEEDS} Beständen nie vor:\n${table}\n${marks}`)
  assert.equal(counts.skipped, 0, 'Der Erzeuger baut nur Positionen, die der Rechner rechnet und die eine Verteilbasis haben')
  assert.ok(counts.roundedExactly >= counts.lines * 0.97, `Der Cent ist nur bei ${counts.roundedExactly} von ${counts.lines} Zeilen bestimmt`)
  assert.ok(counts.amounts > 0 && counts.notAgreed > 0 && counts.laborExactly >= counts.labor * 0.9 && counts.overlapping > 0, `Einzelbeträge ${counts.amounts}, Lohn auf den Cent ${counts.laborExactly} von ${counts.labor}`)
})

// ---------- Vorauszahlung ----------

test('Gegenprobe: Die Vorauszahlung der Abrechnung ist die Summe der Monatsanteile, Tag für Tag gezählt (Staffeln, angebrochene Monate, Heizstaffel)', () => {
  const rnd = makeRng(13380)
  let [checked, partial, steps, heating] = [0, 0, 0, 0]
  for (let i = 0; i < SEEDS; i++) {
    const { tenancy } = randomRentStock(rnd)
    const t: SnapshotTenancy = { ...tenancy, id: 't', unitId: 'w' }
    for (let year = 2019; year <= 2028; year++) {
      const period = calendarYearPeriod(year)
      if (t.start > period.to || (t.end !== null && t.end < period.from)) continue
      const snapshot: Snapshot = {
        period, previousPeriod: calendarYearPeriod(year - 1), year, propertyId: null,
        units: [{ id: 'w', name: 'Wohnung', areaM2: 60, participates: true }], tenancies: [t],
        costItems: [{ id: 'k', period: period.key, category: 'Gartenpflege', description: 'Garten', amountCents: 12000, key: 'area' }],
        meters: [], readings: [], payments: [], closedSettlement: null,
      }
      const statement = computeSettlement(snapshot).statements.find((s) => s.tenancyId === 't') ?? assert.fail(`Fall ${i}, ${year}: keine Abrechnung`)
      const own = prepaymentDayByDay(t, period.from, period.to)
      const where = `Fall ${i}, ${year}: ${JSON.stringify(t)}`
      assert.equal(statement.prepaymentCents, own.cents, where)
      assert.equal(statement.heatingPrepaymentCents ?? 0, own.heatingCents, `Heizstaffel, ${where}`)
      checked++
      if ((t.start > period.from && t.start.slice(8) !== '01') || (t.end !== null && t.end < period.to && nextDay(t.end).slice(8) !== '01')) partial++
      if ((t.prepayments ?? []).some((s) => s.from > period.from.slice(0, 7) && s.from <= period.to.slice(0, 7))) steps++
      if (own.heatingCents > 0) heating++
    }
  }
  assert.ok(checked > SEEDS && partial > 0 && steps > 0 && heating > 0, `geprüft ${checked}, angebrochener Monat ${partial}, Stufe im Jahr ${steps}, Heizstaffel ${heating}`)
})
