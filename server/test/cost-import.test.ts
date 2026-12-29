// Kosten aus einer Tabelle einlesen (#1024): Lesen, Rückfragen und Plan ohne Datenbank. Die Prüfungen beim Speichern spielt `check` nach.
import test from 'node:test'
import assert from 'node:assert/strict'
import { amountStyle, amountStyleOf, dateOrderOf, readAmount, readDay, readPeriod } from '../src/tableImport/cellValues.ts'
import { COST_TABLE, COST_TEMPLATE, costDecisionsOf, costImportToken, planCostImport, type CostImportStock, type CostWrite } from '../src/tableImport/costImport.ts'
import { csvTemplate, readCsv } from '../src/tableImport/csv.ts'
import type { CostImportDecisions } from '../../shared/costImport.ts'
import { periodKey, periodLabel, periodOfKey, periodsBetween } from '../../shared/period.ts'
import { splitByService, SPLIT_TIE } from '../src/serviceSplit.ts'
import type { CostItem, PeriodRules } from '../../shared/types.ts'

const CALENDAR: PeriodRules = { startMonth: 1, changes: [] }
const stockOf = (more: Partial<CostImportStock> = {}): CostImportStock => ({
  property: { id: 'p1', name: 'Gartenweg 3', kind: null }, properties: [{ id: 'p1', name: 'Gartenweg 3' }], units: [], items: [], rules: CALENDAR,
  closed: new Set(), vatIn: null, today: '2026-02-01', ...more,
})
const itemOf = (body: object, id = 'x'): CostItem => ({ id, directUnitId: null, meterType: null, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null)) }) as unknown as CostItem
const checkWith = (stock: CostImportStock) => async (w: CostWrite) => {
  const item = itemOf(w.body)
  const parts = w.split ? splitByService(stock.rules, { id: SPLIT_TIE, description: item.description, amountCents: item.amountCents, serviceFrom: item.serviceFrom!, serviceTo: item.serviceTo! }).map((p) => ({ ...item, period: p.period.key, amountCents: p.amountCents, description: p.description })) : [item]
  const closed = parts.find((p) => stock.closed.has(p.period))
  return { items: parts, closed: closed ? periodLabel(periodOfKey(stock.rules, closed.period)!) : null, questions: [] }
}
const NONE: CostImportDecisions = { values: {}, answers: {} }
const plan = (csv: string, decisions: Partial<CostImportDecisions> = {}, more: Partial<CostImportStock> = {}) => {
  const read = readCsv(Buffer.from(csv), COST_TABLE)
  assert.ok('table' in read, JSON.stringify(read))
  const stock = stockOf(more)
  return planCostImport(read.table, stock, { ...NONE, ...decisions }, checkWith(stock))
}

test('#1024 Beträge: deutsch, technisch, Vorzeichen in jeder Schreibweise; Uneindeutiges wird nicht gelesen', () => {
  const cents = (raw: string, style: 'german' | 'technical' | null = null) => { const r = readAmount(raw, style); return 'cents' in r ? r.cents : null }
  for (const [raw, want] of [['1.234,56', 123456], ['1234.56', 123456], ['1,234.56', 123456], ['54', 5400], ['54,5 €', 5450], ['EUR 54,00', 5400], ['-54,00', -5400], ['−54,00', -5400], ['54,00-', -5400], ['(54,00)', -5400],
    ['+ 54,00', 5400], ['1.200', 120000], ['1 234,56', 123456], ['0,00', 0], ['zwölf', null], ['54,123', null], ['1.2.3', null], ['19%', null], ['100 CHF', null], ['', null], ['12.34567', null], ['1,200', null]] as const) assert.equal(cents(raw), want, raw)
  assert.equal(cents('1,200', 'technical'), 120000)
  assert.equal(cents('1.200', 'technical'), null)
  assert.equal(amountStyle(['1,200', '-98.50', '']), 'technical')
  assert.equal(amountStyle(['98.50', '98,50']), null)
})

test('#1024 Tage: übliche Schreibweisen; Tag und Monat mit Schrägstrich entscheiden die übrigen Daten oder der Vermieter', () => {
  const day = (raw: string, order: 'dayFirst' | 'monthFirst' | null = null) => { const r = readDay(raw, order); return 'day' in r ? r.day : 'ambiguous' in r ? '?' : null }
  for (const [raw, want] of [['31.12.2025', '2025-12-31'], ['1.3.25', '2025-03-01'], ['2025-12-31 00:00:00', '2025-12-31'], ['2025/12/31', '2025-12-31'], ['31/12/2025', '2025-12-31'], ['12/31/2025', '2025-12-31'],
    ['03/04/2025', '?'], ['03-04-2025', '?'], ['04/04/2025', '2025-04-04'], ['31.02.2025', null], ['45657', null]] as const) assert.equal(day(raw), want, raw)
  assert.deepEqual([day('03/04/2025', 'dayFirst'), day('03/04/2025', 'monthFirst')], ['2025-04-03', '2025-03-04'])
  assert.deepEqual(dateOrderOf(['03/04/2025', '31/12/2025']), { order: 'dayFirst', asks: false, sample: '03/04/2025' })
  assert.deepEqual(dateOrderOf(['03/04/2025', '1.1.2025']), { order: null, asks: true, sample: '03/04/2025' })
})

test('#1024 Zeiträume: Jahr, von bis, Monat; Unbekanntes bleibt offen', () => {
  for (const [raw, want] of [['2025', { year: 2025 }], ['01.01.2025 - 31.12.2025', { from: '2025-01-01', to: '2025-12-31' }], ['1.7.–31.12.2025', { from: '2025-07-01', to: '2025-12-31' }], ['01.07. bis 30.06.2025', { from: '2024-07-01', to: '2025-06-30' }],
    ['2025-01-01 - 2025-06-30', { from: '2025-01-01', to: '2025-06-30' }], ['01/2025 - 02/2025', { from: '2025-01-01', to: '2025-02-28' }], ['02.2024', { from: '2024-02-01', to: '2024-02-29' }], ['2024/2025', null], ['Q1', null], ['31.12.2025 - 01.01.2025', null]] as const) assert.deepEqual(readPeriod(raw), want, raw)
})

test('#1024 die eigene Vorlage geht glatt durch; Zeitraum und Rechnungsdatum bleiben getrennt', async () => {
  const p = await plan(csvTemplate(COST_TEMPLATE))
  assert.deepEqual([p.notices, p.problem, p.questions, p.ready], [[], null, [], true])
  assert.ok(p.columns.every((c) => c.target !== null || c.name === 'Enthaltene Umsatzsteuer'))
  assert.deepEqual(p.rows.map((r) => r.kind), p.rows.map(() => 'new'))
  const late = await plan('Rechnungsdatum;Jahr;Kostenart;Beschreibung;Betrag\n15.01.2026;2025;Grundsteuer;Bescheid;600\n')
  assert.deepEqual([late.writes[0]?.body.period, late.writes[0]?.body.invoiceDate], ['2025-01', '2026-01-15'])
})

test('#1024 eine unbekannte Kostenart ist eine Rückfrage je Angabe, mit Vorschlag, aber nie von selbst', async () => {
  const csv = 'Jahr;Kostenart;Beschreibung;Betrag\n2025;Müllgebühr;Tonne;100\n2025;müllgebühr;Bio;50\n2025;wasser/abwasser;Wasser;70\n2025;Xyz;Etwas;10\n'
  const p = await plan(csv)
  assert.deepEqual(p.questions.map((q) => [q.field, q.text, q.rows, q.firstLine, q.suggestion, q.answer]), [['category', 'Müllgebühr', 2, 2, 'Müllabfuhr', null], ['category', 'Xyz', 1, 5, null, null]])
  assert.deepEqual([p.rows.map((r) => r.kind), p.ready, p.summary.undecided], [['open', 'open', 'new', 'open'], false, 3])
  const q = await plan(csv, { values: { [p.questions[0]!.id]: 'Müllabfuhr', [p.questions[1]!.id]: 'skip' } })
  assert.deepEqual([q.rows.map((r) => r.kind), q.ready, q.writes.map((w) => w.body.category)], [['new', 'new', 'new', 'left'], true, ['Müllabfuhr', 'Müllabfuhr', 'Wasser/Abwasser']])
  assert.equal((await plan(csv, { values: { [p.questions[0]!.id]: 'Unsinn' } })).rows[0]?.kind, 'open', 'eine unbekannte Antwort gilt nicht')
})

test('#1024 ohne Zeitraum wird gefragt, nie still das Rechnungsdatum genommen', async () => {
  const csv = 'Datum;Kostenart;Beschreibung;Betrag\n15.01.2026;Grundsteuer;Bescheid;600\n03.03.2025;Aufzug;Wartung;90\n'
  const p = await plan(csv)
  assert.deepEqual([p.questions.length, p.questions[0]?.field, p.rows.map((r) => r.kind), p.writes.length], [1, 'period', ['open', 'open'], 0])
  const byDate = await plan(csv, { values: { [p.questions[0]!.id]: 'invoiceDate' } })
  assert.deepEqual(byDate.writes.map((w) => w.body.period), ['2026-01', '2025-01'])
  const fixed = await plan(csv, { values: { [p.questions[0]!.id]: '2025-01' } })
  assert.deepEqual(fixed.writes.map((w) => w.body.period), ['2025-01', '2025-01'])
})

test('#1024 ein Leistungszeitraum über zwei Abrechnungszeiträume wird geteilt, Heizkosten fragen; Jahr bei eigenem Rhythmus fragt', async () => {
  const csv = 'von;bis;Kostenart;Beschreibung;Betrag\n01.07.2024;30.06.2025;Sach- und Haftpflichtversicherung;Gebäude;365\n01.07.2024;30.06.2025;Heizung und Warmwasser;Gas;900\n'
  const p = await plan(csv)
  assert.deepEqual([p.rows[0]?.kind, p.writes[0]?.split, p.rows[0]?.periods.map((x) => x.label)], ['new', true, ['2024', '2025']])
  assert.equal(p.rows[0]!.periods.reduce((a, x) => a + x.amountCents, 0), 36500)
  assert.deepEqual([p.rows[1]?.kind, p.questions.map((q) => q.options.map((o) => o.label))], ['open', [['2024', '2025', 'Nicht einlesen']]])
  const may: PeriodRules = { startMonth: 5, changes: [] }
  const own = await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;Wartung;90\n', {}, { rules: may })
  assert.deepEqual([own.rows[0]?.kind, own.questions[0]?.options.filter((o) => o.value !== 'skip').length], ['open', 2])
})

test('#1024 Gutschriften: Minus bleibt Minus; ein Text mit „Gutschrift“ und Plus fragt; eine Tabelle voller Minus fragt einmal', async () => {
  const p = await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;Wartung;90\n2025;Aufzug;Erstattung Wartung;-20,00\n2025;Müllabfuhr;Gutschrift Tonne;30\n')
  assert.deepEqual([p.rows.map((r) => r.kind), p.rows[2]?.credit, p.writes.map((w) => w.body.amountCents)], [['new', 'new', 'doubt'], true, [9000, -2000]])
  const credited = await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Müllabfuhr;Gutschrift Tonne;30\n', { answers: { 2: 'credit' } })
  assert.equal(credited.writes[0]?.body.amountCents, -3000)
  const bank = 'Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;Wartung;-90\n2025;Grundsteuer;Bescheid;-600\n2025;Müllabfuhr;Tonne;30\n'
  const asked = await plan(bank)
  assert.deepEqual([asked.questions.map((q) => q.field), asked.writes.length], [['sign'], 0])
  const cost = await plan(bank, { values: { sign: 'cost' } })
  assert.deepEqual([cost.writes.map((w) => w.body.amountCents), cost.rows[2]?.kind], [[9000, 60000], 'doubt'], 'ein Eingang wird nicht still zu Kosten')
  assert.deepEqual((await plan(bank, { values: { sign: 'credit' } })).writes.map((w) => w.body.amountCents), [-9000, -60000, 3000])
})

test('#1024 abgeschlossene Abrechnungen sperren, auch ein Teil einer geteilten Rechnung', async () => {
  const csv = 'Zeitraum;Kostenart;Beschreibung;Betrag\n2024;Aufzug;Wartung;90\n2025;Aufzug;Wartung;95\n01.07.2024-30.06.2025;Grundsteuer;Bescheid;100\n'
  const p = await plan(csv, {}, { closed: new Set([periodKey('2024-01')]) })
  assert.deepEqual(p.rows.map((r) => r.kind), ['rejected', 'new', 'rejected'])
  assert.match(p.rows[0]?.notes[0] ?? '', /Abrechnung 2024 ist abgeschlossen/)
})

test('#1024 Dubletten: genau Gleiches ist schon erfasst, Ähnliches fragt, in der Datei zählt jede Rechnung einmal', async () => {
  const csv = 'Jahr;Rechnungsdatum;Kostenart;Beschreibung;Rechnungssteller;Betrag\n2025;01.02.2025;Müllabfuhr;Tonne;Stadt;50\n2025;01.05.2025;Müllabfuhr;Tonne;Stadt;50\n2025;01.05.2025;Müllabfuhr;Tonne;Stadt;50\n'
  const first = await plan(csv)
  assert.deepEqual(first.rows.map((r) => r.kind), ['new', 'new', 'repeated'])
  const items = first.writes.map((w, i) => itemOf(w.body, `i${i}`))
  const again = await plan(csv, {}, { items })
  assert.deepEqual([again.rows.map((r) => r.kind), again.writes.length], [['known', 'known', 'similar'], 0])
  assert.equal((await plan(csv, { answers: { 2: 'create' } }, { items })).writes.length, 0, 'eine frühere Wahl legt Erfasstes nicht doppelt an')
  const guess = await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Grundsteuer;Bescheid 2025;610\n', {}, { items: [itemOf({ propertyId: 'p1', period: periodKey('2025-01'), category: 'Grundsteuer', description: 'Schätzung', amountCents: 60000, key: 'area' }, 'g')] })
  assert.equal(guess.rows[0]?.kind, 'similar')
  assert.match(guess.rows[0]?.notes[0] ?? '', /„Schätzung“.*600,00/)
})

test('#1024 mehrere Objekte: Zeilen eines anderen Objekts bleiben aus, Unbekanntes fragt', async () => {
  const csv = 'Objekt;Jahr;Kostenart;Beschreibung;Betrag\nGartenweg 3;2025;Aufzug;A;1\nHauptstr. 1;2025;Aufzug;B;2\nGarten;2025;Aufzug;C;3\n'
  const two = { properties: [{ id: 'p1', name: 'Gartenweg 3' }, { id: 'p2', name: 'Hauptstr. 1' }] }
  const p = await plan(csv, {}, two)
  assert.deepEqual([p.rows.map((r) => r.kind), p.questions.map((q) => [q.field, q.text])], [['new', 'other', 'open'], [['property', 'Garten']]])
  assert.match((await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;A;1\n', {}, two)).notices[0]?.text ?? '', /„Gartenweg 3“/)
})

test('#1024 Umsatzsteuer nur, wo sie eingerichtet ist; Lohnanteil § 35a wie im Formular geprüft', async () => {
  const csv = 'Jahr;Kostenart;Beschreibung;Betrag;davon MwSt;Lohnanteil § 35a\n2025;Gartenpflege;Rasen;119;12,50;80\n2025;Gartenpflege;Hecke;50;;60\n'
  const without = await plan(csv)
  assert.deepEqual([without.columns[4]?.target, without.writes[0]?.body.inputVatCents, without.writes[0]?.body.labor35aCents], [null, undefined, 8000])
  assert.match(without.notices.map((n) => n.text).join(' '), /davon MwSt/)
  assert.equal(without.rows[1]?.kind, 'rejected')
  const active = await plan(csv, {}, { vatIn: () => true })
  assert.deepEqual([active.columns[4]?.target, active.writes[0]?.body.inputVatCents], ['inputVat', 1250])
  assert.equal((await plan(csv, {}, { vatIn: (from) => from < '2000' })).writes[0]?.body.inputVatCents, undefined)
  const rate = await plan('Jahr;Kostenart;Beschreibung;Betrag;MwSt\n2025;Gartenpflege;Rasen;119;19\n', {}, { vatIn: () => true })
  assert.equal(rate.columns[4]?.target, null, 'ein Satz ist kein Betrag')
})

test('#1024 nichts geht still verloren: unlesbare Zellen lehnen die Zeile ab, Summen und leere Beträge werden genannt', async () => {
  const p = await plan('Jahr;Rechnungsdatum;Kostenart;Beschreibung;Betrag;Zähler\n2025;32.01.2025;Aufzug;A;1;7\n2025;;Aufzug;B;;\n2025;;Aufzug;C;0;\n;;;Summe;1;\n2025;;Aufzug;D;1;2;3\n')
  assert.deepEqual(p.rows.map((r) => r.kind), ['rejected', 'rejected', 'rejected', 'heading', 'rejected'])
  assert.match(p.notices[0]?.text ?? '', /Noch ohne Ziel: „Zähler“/)
  assert.match((await plan('Kostenart;Beschreibung\nAufzug;A\n')).problem ?? '', /Betrag/)
  assert.match((await plan('Jahr;Kostenart;Nettobetrag;Bruttobetrag\n2025;Aufzug;100;119\n')).columns.map((c) => c.target).join(), /period,category,,amount/)
})

test('#1024 ohne Spaltennamen schlägt der Inhalt Datum und Betrag vor', async () => {
  const p = await plan('03.02.2025;Aufzug;Wartung;1.234,50\n04.02.2025;Grundsteuer;Bescheid;600,00\n')
  assert.deepEqual([p.header, p.columns.map((c) => c.target)], [false, ['invoiceDate', 'category', 'description', 'amount']])
})

test('#1024 Antworten nur in bekannter Gestalt; die Marke hängt an Antworten und Ergebnis', async () => {
  assert.equal(costDecisionsOf('{"values":{"a":1},"answers":{}}'), null)
  assert.equal(costDecisionsOf('{"values":{},"answers":{"2":"x"}}'), null)
  assert.equal(costDecisionsOf('[]'), null)
  assert.deepEqual(costDecisionsOf(''), NONE)
  const csv = 'Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;A;1\n2025;Aufzug;B;2\n'
  assert.equal(costImportToken(await plan(csv)), costImportToken(await plan(csv)))
  assert.notEqual(costImportToken(await plan(csv)), costImportToken(await plan(csv, { answers: { 2: 'skip' } })))
})

// Jede Zeile der Tabelle steht genau einmal im Ergebnis, angelegt wird genau, was die Zeilen sagen, und ein zweites Einlesen ergibt nichts Neues
test('#1024 Invariante: keine Zeile verschwindet, die Summe stimmt, und zweimal Einlesen legt nichts doppelt an', async () => {
  let seed = 1024
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
  const pick = <T,>(list: readonly T[]): T => list[next(list.length)]!
  for (let run = 0; run < 60; run++) {
    const lines = Array.from({ length: 1 + next(12) }, () => [
      pick(['2024', '2025', '', '01.07.2024 - 30.06.2025', 'Q1', '03.2025']), pick(['', '01.02.2025', '03/04/2025', '15/12/2025', 'kaputt']), pick(['Aufzug', 'Müllabfuhr', 'Müll', '', 'Heizung und Warmwasser']),
      pick(['Wartung', 'Gutschrift', 'Tonne', '']), pick(['10,00', '-10,00', '1.234,56', '99.5', '', '1,200', '20,01']), pick(['', '5,00', '-1'])].join(';'))
    const csv = `Zeitraum;Rechnungsdatum;Kostenart;Beschreibung;Betrag;Lohnanteil\n${lines.join('\n')}\n`
    const open = await plan(csv)
    const values = Object.fromEntries(open.questions.map((q) => [q.id, pick(q.options).value]))
    const decisions = { values, answers: Object.fromEntries(lines.map((_, i) => [i + 2, pick(['create', 'skip', 'create'] as const)])) }
    const p = await plan(csv, decisions)
    const filled = lines.map((l, i) => ({ l, line: i + 2 })).filter((x) => /[^;]/.test(x.l)).map((x) => x.line)
    assert.deepEqual(p.rows.map((r) => r.line), filled)
    assert.equal(p.writes.length, p.rows.filter((r) => r.action === 'create').length)
    assert.equal(p.summary.amountCents, p.writes.reduce((a, w) => a + w.body.amountCents, 0))
    for (const r of p.rows) {
      if (r.action === 'create') assert.equal(r.periods.reduce((a, x) => a + x.amountCents, 0), r.amountCents)
      else if (r.kind === 'rejected') assert.ok(r.notes.length > 0)
    }
    const stock = stockOf()
    const items = (await Promise.all(p.writes.map(checkWith(stock)))).flatMap((c) => c.items).map((x, i) => ({ ...x, id: `i${i}` }))
    const skipped = Object.fromEntries(Object.entries(decisions.answers).filter(([, a]) => a === 'skip'))
    assert.deepEqual((await plan(csv, { values, answers: skipped }, { items })).writes, [], csv)
  }
  assert.equal(periodsBetween(CALENDAR, '2024-07-01', '2025-06-30').length, 2)
})

test('#1024 Lexikon „Kosten einlesen“: das Beispiel stimmt', async () => {
  const { GLOSSARY } = await import('../../shared/glossary.ts')
  const example = GLOSSARY.costImport.example ?? ''
  const p = await plan('Zeitraum;Kostenart;Beschreibung;Betrag\n01.07.2024 - 30.06.2025;Sach- und Haftpflichtversicherung;Gebäude;365,00\n2025;Müllgebühr;Tonne;50\n')
  assert.deepEqual(p.rows[0]?.periods, [{ label: '2024', amountCents: 18400 }, { label: '2025', amountCents: 18100 }])
  assert.deepEqual([p.questions[0]?.text, p.questions[0]?.suggestion], ['Müllgebühr', 'Müllabfuhr'])
  for (const part of ['184,00 €', '181,00 €', '„Müllgebühr“', '„Müllabfuhr“']) assert.ok(example.includes(part), part)
})

test('#1024 B1: Minus ohne Gutschriftwort wird immer gefragt, auch wenn es die Minderheit ist', async () => {
  const csv = 'Jahr;Kostenart;Beschreibung;Betrag\n2025;Sonstige Betriebskosten;Miete Muster;700,00\n2025;Sonstige Betriebskosten;Miete Beispiel;700,00\n2025;Sonstige Betriebskosten;Miete Test;700,00\n2025;Niederschlagswasser;;-150,00\n2025;Kabel/Antenne;;-210,00\n'
  const open = await plan(csv)
  assert.deepEqual([open.questions.map((q) => q.field), open.ready, open.writes], [['sign'], false, []])
  const p = await plan(csv, { values: { sign: 'cost' } })
  assert.deepEqual([p.rows.map((r) => r.kind), p.writes.map((w) => w.body.amountCents)], [['doubt', 'doubt', 'doubt', 'new', 'new'], [15000, 21000]])
  const credit = await plan('Jahr;Kostenart;Beschreibung;Betrag;Lohnanteil\n2025;Aufzug;Wartung;90;10\n2025;Aufzug;Korrektur;-90;\n', { values: { sign: 'credit' } })
  assert.deepEqual(credit.writes.map((w) => [w.body.amountCents, w.body.labor35aCents]), [[9000, 1000], [-9000, null]])
  assert.deepEqual((await plan('Jahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;Wartung;90\n2025;Müllabfuhr;Gutschrift Tonne;-9\n')).questions, [])
})

test('#1024 B2: eine Zeile mit einem Objektnamen beginnt einen Abschnitt; Kosten anderer Häuser bleiben draußen', async () => {
  const more = { properties: [{ id: 'p1', name: 'Haus A' }, { id: 'p2', name: 'Haus B' }], property: { id: 'p1', name: 'Haus A', kind: null } }
  const p = await plan('Jahr;Kostenart;Beschreibung;Betrag\nHaus A;;;\n2025;Aufzug;Wartung;90\nHaus B;;;\n2025;Aufzug;Wartung;80\nHaus C;;;\n2025;Aufzug;Prüfung;70\n', {}, more)
  assert.deepEqual(p.rows.map((r) => r.kind), ['heading', 'new', 'heading', 'other', 'heading', 'open'])
  assert.deepEqual([p.questions.map((q) => [q.field, q.text]), p.rows[3]?.notes[0]], [[['property', 'Haus C']], 'Gehört zum Objekt „Haus B“. Wechseln Sie dorthin und lesen Sie die Tabelle noch einmal ein.'])
  const above = await plan('Kosten Haus B 2025;;;\nJahr;Kostenart;Beschreibung;Betrag\n2025;Aufzug;Wartung;80\nVersicherungen;;;\n2025;Grundsteuer;Bescheid;8\n', {}, more)
  assert.deepEqual(above.rows.map((r) => r.kind), ['other', 'rejected', 'other'])
})

test('#1024 B3: weicht eine schon erfasste Rechnung in einer Angabe ab, wird sie genannt', async () => {
  const head = 'Jahr;Rechnungsdatum;Kostenart;Beschreibung;Betrag;Lohnanteil;Bezahlt am;Notiz\n'
  const [item] = (await plan(`${head}2025;01.02.2025;Aufzug;Wartung;90;40;03.02.2025;alt\n`)).writes.map((w) => itemOf(w.body))
  const again = async (row: string) => (await plan(`${head}${row}\n`, {}, { items: [item!] })).rows[0]!
  assert.equal((await again('2025;01.02.2025;Aufzug;Wartung;90;40;03.02.2025;alt')).kind, 'known')
  assert.equal((await again('2025;01.02.2025;Aufzug;Wartung;90;;;')).kind, 'known', 'was die Tabelle nicht nennt, weicht nicht ab')
  const other = await again('2025;01.02.2025;Aufzug;Wartung;90;50;05.02.2025;neu')
  assert.deepEqual([other.kind, other.action], ['similar', null])
  assert.match(other.notes[0]!.replace(/\u00a0/g, ' '), /^Schon erfasst, anders als dort: Lohnanteil § 35a 50,00 € \(dort 40,00 €\), Bezahlt am 05\.02\.2025 \(dort 03\.02\.2025\) und Notiz „neu“ \(dort „alt“\)\./)
})

test('#1024 Jahresspalten, Jahr und Währung im Spaltennamen, „54,-“; abgelehnte Zeilen fragen nichts', async () => {
  const cross = await plan('Kostenart;2023;2024;2025\nAufzug;10;20;30\n')
  assert.deepEqual([cross.header, cross.columns.map((c) => c.target)], [true, ['category', null, null, null]])
  assert.match(cross.notices.map((n) => n.text).join(' '), /je Jahr eine Spalte/)
  const one = await plan('Kostenart;2023;2024;2025\nAufzug;10;20;30\n', { columns: ['category', null, 'amount', null] })
  assert.deepEqual([one.questions[0]?.field, one.questions[0]?.suggestion, one.rows[0]?.amountCents], ['period', '2024-01', 2000])
  for (const name of ['Kosten 2025', 'Betrag in €', 'Betrag in EUR']) assert.deepEqual((await plan(`Kostenart;Beschreibung;${name}\nAufzug;A;10\n`)).columns.map((c) => c.target), ['category', 'description', 'amount'], name)
  for (const [raw, want] of [['54,-', 5400], ['1.200,--', 120000], ['-54,-', -5400]] as const) assert.deepEqual(readAmount(raw, null), { cents: want })
  const bad = await plan('Rechnungsdatum;Kostenart;Beschreibung;Betrag\n03/04/2025;Unbekanntes;A;kaputt\n')
  assert.deepEqual([bad.rows[0]?.kind, bad.questions], ['rejected', []])
})

test('#1024 nach dem Rechnungsdatum: Rechnungen vom Jahresanfang werden benannt, ein anderes Jahr im Text bestätigt', async () => {
  const p = await plan('Rechnungsdatum;Kostenart;Beschreibung;Betrag\n12.01.2026;Aufzug;Abwasser 2025;90\n12.01.2026;Aufzug;Wartung;80\n12.06.2025;Aufzug;Prüfung;70\n', { values: { 'period:': 'invoiceDate' } })
  assert.deepEqual(p.rows.map((r) => r.kind), ['doubt', 'new', 'new'])
  assert.match(p.rows[0]!.notes[0]!, /2025/)
  assert.match(p.rows[1]!.notes[0]!, /vom Anfang des Zeitraums/)
  assert.deepEqual(p.rows[2]?.notes, [])
})

test('#1018 jeder Betrag mit drei Stellen: gefragt, ob Tausender oder Cent, mit beiden Lesarten am Beispiel', async () => {
  const csv = 'Kostenart;Beschreibung;Zeitraum;Betrag\nGrundsteuer;Bescheid;2025;850.000\nWasserversorgung;Wasser;2025;120.500\n'
  const open = await plan(csv)
  const q = open.questions.filter((x) => x.field === 'amountStyle')
  assert.deepEqual(q.map((x) => [x.text, x.options.map((o) => o.label)]), [['850.000', ['850.000,00 €', '850,00 €']]])
  assert.deepEqual([open.ready, open.rows.map((r) => [r.kind, r.amountCents])], [false, [['open', null], ['open', null]]])
  assert.deepEqual((await plan(csv, { values: { amountStyle: 'cents' } })).rows.map((r) => r.amountCents), [85000, 12050])
  assert.deepEqual((await plan(csv, { values: { amountStyle: 'thousands' } })).rows.map((r) => r.amountCents), [85000000, 12050000])
  // Steht daneben ein Betrag ohne Nachkommastellen, sind es Tausender: Drei feste Stellen hätte auch er
  const whole = await plan(csv.replace('120.500', '850'))
  assert.deepEqual([whole.questions.filter((x) => x.field === 'amountStyle').length, whole.rows.map((r) => r.amountCents)], [0, [85000000, 85000]])
})

test('#1018 Schreibweise der Beträge: drei feste Stellen sind bewiesen, gefragt oder ausgeschlossen', () => {
  assert.deepEqual(amountStyleOf(['850.000', '-120.500', '']), { style: null, asks: true, sample: '850.000' })
  assert.deepEqual(amountStyleOf(['850,000', '1200,000']), { style: 'cents', asks: false, sample: null })
  assert.deepEqual(amountStyleOf(['1.850,000', '12,500']), { style: 'cents', asks: false, sample: null })
  assert.deepEqual(amountStyleOf(['0.500', '850.000']), { style: 'cents', asks: false, sample: null })
  assert.deepEqual(amountStyleOf(['1.234', '1.350']), { style: null, asks: false, sample: null })
  assert.deepEqual(amountStyleOf(['1.200', '850,00']), { style: 'german', asks: false, sample: null })
  assert.deepEqual([readAmount('1.850,000', 'cents'), readAmount('-120.500', 'cents'), readAmount('1,850.000', 'cents'), readAmount('850', 'cents')], [{ cents: 185000 }, { cents: -12050 }, { cents: 185000 }, { cents: 85000 }])
  assert.ok('problem' in readAmount('1.234', 'cents'))
})

test('#1525: Die Wahl „Nach dem Rechnungsdatum“ sagt, dass Zeilen ohne Datum ausbleiben; ein Satz ist keine Tabelle', async () => {
  const p = await plan('Datum;Kostenart;Beschreibung;Betrag\n15.01.2026;Grundsteuer;Bescheid;600\n;Aufzug;Wartung;90\n')
  assert.equal(p.questions[0]?.options.find((o) => o.value === 'invoiceDate')?.label, 'Nach dem Rechnungsdatum (Zeilen ohne Datum bleiben aus)')
  assert.match((await plan('Hallo, das ist keine Tabelle\n')).problem ?? '', /^In der Datei steht nur eine Zeile und kein Betrag\./)
  assert.equal((await plan('15.01.2025;Grundsteuer;Bescheid;600,00\n')).problem, null, 'eine einzelne Rechnung ohne Überschrift bleibt lesbar')
})
