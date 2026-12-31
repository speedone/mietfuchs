// Wohnungen aus einer Tabelle einlesen (#1019): Lesen, Rückfragen und Plan ohne Datenbank.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { UnitImportDecisions } from '../../shared/unitImport.ts'
import type { Unit } from '../../shared/types.ts'
import { quantityStyle, readQuantity } from '../src/tableImport/cellValues.ts'
import { csvTemplate, readCsv } from '../src/tableImport/csv.ts'
import { planUnitImport, UNIT_TABLE, UNIT_TEMPLATE, unitImportTitle, unitImportToken, type UnitBody, type UnitImportPlan, type UnitImportStock } from '../src/tableImport/unitImport.ts'
import { makeDice } from '../../shared/testing/random.ts'

const stockOf = (more: Partial<UnitImportStock> = {}): UnitImportStock => ({ property: { id: 'p1', name: 'Haus A', kind: null }, properties: [{ id: 'p1', name: 'Haus A' }], units: [], today: '2026-02-01', ...more })
const plan = (csv: string, decisions: Partial<UnitImportDecisions> = {}, more: Partial<UnitImportStock> = {}, refusal: string | null = null) => {
  const read = readCsv(Buffer.from(csv), UNIT_TABLE)
  assert.ok('table' in read, JSON.stringify(read))
  return planUnitImport(read.table, stockOf(more), { values: {}, answers: {}, ...decisions }, async () => refusal)
}
const unit = (more: Partial<Unit>): Unit => ({ id: 'u1', propertyId: 'p1', name: 'EG links', areaM2: 65.5, participates: true, selfUsed: false, ...more })
const stored = (list: readonly UnitBody[]): Unit[] => list.map((b, i) => unit({ ...b, id: `n${i}` }))
const HEAD = 'Wohnung;Etage;Fläche;Art;Nutzung\n'
const kinds = (p: UnitImportPlan) => p.rows.map((r) => r.kind)
const TWO = { properties: [{ id: 'p1', name: 'Haus A' }, { id: 'p2', name: 'Haus B' }] }

test('#1019 Flächen: deutsch und technisch, mit Einheit; Zweideutiges entscheiden die übrigen Zahlen', () => {
  const read = (raw: string, style: 'german' | 'technical' | null = null) => { const r = readQuantity(raw, style); return 'value' in r ? r.value : null }
  for (const [raw, want] of [['65,5 m²', 65.5], ['65.5', 65.5], ['65.50 qm', 65.5], ['ca. 70 m2', 70], ['1.234,5', 1234.5], ['1,234.5', 1234.5], ['0', 0], ['3 Zi.', 3],
    ['65.125', null], ['65,125', null], ['-5', null], ['250/1000', null], ['groß', null], ['65,5 + 4', null]] as const) assert.equal(read(raw), want, raw)
  assert.deepEqual([read('65,125', 'german'), read('1.200', 'german'), read('65.125', 'technical')], [65.125, 1200, 65.125])
  assert.deepEqual([quantityStyle(['65,5 m²', '70']), quantityStyle(['65.5', '70,5'])], ['german', null])
})

test('#1019 die eigene Vorlage geht glatt durch', async () => {
  const p = await plan(csvTemplate(UNIT_TEMPLATE))
  assert.deepEqual([p.problem, p.notices, p.questions, p.ready], [null, [], [], true])
  assert.deepEqual(p.creates, [
    { name: 'EG links', areaM2: 65.5, participates: true, selfUsed: false, kind: 'wohnung', floor: 'EG', rooms: 3 },
    { name: 'Dachgeschoss', areaM2: 48, participates: false, selfUsed: true, kind: 'wohnung', floor: 'DG', rooms: 2 },
    { name: 'Stellplatz 1', areaM2: 0, participates: true, selfUsed: false, kind: 'stellplatz' },
  ])
  assert.equal(unitImportTitle(p), '3 Wohnungen aus einer Tabelle eingelesen')
  assert.match(p.remark ?? '', /Zusammen sind es 113,5 m²/)
})

test('#1019 Spalten: „Lage“ benennt ohne Namensspalte, „Nutzung: Gewerbe“ ist die Art, ohne Kopfzeile rät der Inhalt', async () => {
  const p = await plan('Lage;m²;Nutzung;Mieter\nEG links;60;Wohnung;Muster\nLaden;80;Gewerbe;Korn\n')
  assert.deepEqual(p.columns.map((c) => c.target), ['name', 'area', 'kind', null])
  assert.deepEqual([p.creates.map((c) => c.kind), p.notices.some((n) => /Mietverhältnisse/.test(n.text)), p.notices.some((n) => /keine Nutzung/.test(n.text))], [['wohnung', 'gewerbe'], true, true])
  assert.deepEqual((await plan('EG links;60,5;vermietet\nOG;70;vermietet\n')).columns.map((c) => c.target), ['name', 'area', 'usage'])
  assert.match((await plan('Wohnung;Etage\nA;EG\n')).problem ?? '', /Fläche/)
})

test('#1019 Summen: mit Wort, ohne Wort und im Namen; ungewöhnlich Großes wird gefragt', async () => {
  const p = await plan(`${HEAD}A;;60;;vermietet\nB;;70,5;;vermietet\nSumme;;130,5;;\n;;130,5;;\nHaus;;130,5;;vermietet\n`)
  assert.deepEqual(kinds(p), ['new', 'new', 'heading', 'rejected', 'doubt'])
  assert.deepEqual(kinds(await plan(`${HEAD}A;;60;;vermietet\nB;;70,5;;vermietet\nHaus;;130,5;;vermietet\nHaus gesamt;;9;;vermietet\nC;;6550;;vermietet\n`)), ['new', 'new', 'doubt', 'doubt', 'doubt'])
})

test('#1019 Summenzeilen werden nie still zur Wohnung: ohne Stellplätze gerechnet, gerundet, andere Wörter', async () => {
  const flats = 'Whg;qm\nA;50\nB;60\nStellplatz;12\n'
  // Eindeutige Wörter sind eine Summe, der Rest eine Frage
  for (const word of ['Insgesamt', 'Gesamt', 'Wohnfläche ges.', 'Wohnfläche gesamt', 'Gesamtwohnfläche', 'Summe Wohnfläche']) assert.deepEqual(kinds(await plan(`${flats}${word};110\n`, { values: { parkingArea: 'zero' } })), ['new', 'new', 'new', 'heading'], word)
  for (const [name, area] of [['Haus', '110'], ['Haus', '122'], ['Haus', '110,5'], ['Haus', '109,6'], ['Haus gesamt', '300'], ['Wohnungen ges.', '300']] as const) {
    const p = await plan(`${flats}${name};${area}\n`, { values: { parkingArea: 'zero' } })
    assert.deepEqual([kinds(p), p.ready, p.creates.length], [['new', 'new', 'new', 'doubt'], false, 3], `${name} ${area}`)
    assert.equal((await plan(`${flats}${name};${area}\n`, { values: { parkingArea: 'zero' }, answers: { 5: 'create' } })).creates.length, 4)
  }
  // Zwischensummen und die Summe darunter
  assert.deepEqual(kinds(await plan('Whg;qm\nA;50\nB;60\nVorderhaus;110\nC;40\nD;45\nHinterhaus;85\nAnwesen;195\n')), ['new', 'new', 'doubt', 'new', 'new', 'doubt', 'doubt'])
  // Gleich große Wohnungen und ein einzelnes Haus sind keine Summe
  assert.deepEqual(kinds(await plan('Whg;qm\nA;50\nStellplatz;0\nB;50\nC;50\n')), ['new', 'new', 'new', 'new'])
  assert.deepEqual(kinds(await plan('Whg;qm\nHaus;140\n')), ['new'])
})

test('#1019 Eigentumswohnung: ab der zweiten Einheit ist jede Zeile eine Frage, ohne den Satz zum ganzen Haus', async () => {
  const etw = { property: { id: 'p1', name: 'Haus A', kind: 'etw' as const } }
  const csv = 'Whg;qm\nWE 1;60\nWE 2;70\nWE 3;80\nTG 1;0\n'
  const p = await plan(csv, {}, etw)
  assert.deepEqual([kinds(p), p.creates.length, p.ready], [['doubt', 'doubt', 'doubt', 'doubt'], 0, false])
  assert.match(p.rows[0]!.notes[0]!, /Eigentumswohnung.*Ihre/)
  const own = await plan(csv, { answers: { 2: 'skip', 3: 'create', 4: 'skip', 5: 'skip' } }, etw)
  assert.deepEqual([own.creates.map((c) => c.name), own.ready], [['WE 2'], true])
  assert.doesNotMatch(own.remark ?? '', /Fehlt eine Wohnung|ganzen Hauses/)
  // Mit der schon angelegten eigenen Wohnung ist auch eine einzige neue eine Frage, die eigene selbst nicht
  const units = [unit({ name: 'WE 2', areaM2: 70, kind: 'wohnung' })]
  assert.deepEqual(kinds(await plan(csv, {}, { ...etw, units })), ['doubt', 'known', 'doubt', 'doubt'])
  assert.deepEqual(kinds(await plan('Whg;qm\nWE 2;70\nWE 3;80\n', {}, { ...etw, units })), ['known', 'doubt'])
  // Eine Wohnung mit Stellplatz: gefragt wird nur nach dem Stellplatz
  assert.deepEqual(kinds(await plan('Whg;qm\nWE 2;70\nTG 1;0\n', {}, etw)), ['new', 'doubt'])
  assert.deepEqual(kinds(await plan(csv)), ['new', 'new', 'new', 'new'])
})

test('#1019 Stellplatz und Garage ohne Spalte „Art“: die Art kommt aus dem Namen', async () => {
  const csv = 'Whg;qm\nA;50\nStellplatz 3;12,5\nGarage;\nTG 12;\nKeller links;6\nWohnung über Garage;40\nKellerwohnung;45\n'
  const open = await plan(csv)
  assert.deepEqual([kinds(open), open.questions.map((q) => q.field)], [['new', 'open', 'new', 'new', 'open', 'new', 'new'], ['parkingArea']])
  const p = await plan(csv, { values: { parkingArea: 'zero' } })
  assert.deepEqual(p.creates.map((c) => [c.kind ?? null, c.areaM2]), [[null, 50], ['stellplatz', 0], ['stellplatz', 0], ['stellplatz', 0], ['lager', 0], [null, 40], [null, 45]])
  assert.match(p.rows[2]!.notes.join(' '), /aus dem Namen/)
  // Eine genannte Art geht vor, eine vorhandene Einheit weicht wegen ihres Namens nicht ab
  assert.equal((await plan(`${HEAD}Garage 1;;40;Gewerbe;vermietet\n`)).creates[0]?.kind, 'gewerbe')
  assert.deepEqual(kinds(await plan('Whg;qm\nGarage 1;40\n', {}, { units: [unit({ name: 'Garage 1', areaM2: 40, kind: 'gewerbe' })] })), ['known'])
})

test('#1019 Miteigentumsanteile ergänzen: die Zeile nennt die offenen Abrechnungen', async () => {
  const p = await plan('Whg;qm;MEA\nEG links;65,5;120\n', {}, { units: [unit({})] })
  assert.match(p.rows[0]!.notes.join(' '), /noch offene Abrechnung.*Miteigentumsanteilen/)
  assert.doesNotMatch((await plan('Whg;qm;Etage\nEG links;65,5;EG\n', {}, { units: [unit({})] })).rows[0]!.notes.join(' '), /Abrechnung/)
})

test('#1019 Rückfragen: unbekannte Art, Leerstand, Stellplatz mit Fläche; ohne Fläche nur beim Stellplatz', async () => {
  const csv = `${HEAD}A;;60;Mansarde;Leerstand\nP1;;12,5;Garage;vermietet\nP2;;;Garage;vermietet\nB;;;Wohnung;vermietet\n`
  const open = await plan(csv)
  assert.deepEqual([open.questions.map((q) => [q.field, q.suggestion]), kinds(open), open.ready], [[['kind', null], ['usage', 'vermietet'], ['parkingArea', 'zero']], ['open', 'open', 'new', 'rejected'], false])
  const p = await plan(csv, { values: { 'kind:mansarde': 'none', 'usage:leerstand': 'vermietet', parkingArea: 'zero' } })
  assert.deepEqual(p.creates.map((c) => [c.name, c.areaM2, c.kind, c.participates]), [['A', 60, undefined, true], ['P1', 0, 'stellplatz', true], ['P2', 0, 'stellplatz', true]])
  assert.deepEqual((await plan(csv, { values: { parkingArea: 'keep' } })).creates.map((c) => c.areaM2), [12.5, 0])
  // Der bewusst mit 0 m² angelegte Stellplatz weicht danach nicht ab
  assert.deepEqual((await plan(`${HEAD}P1;;12,5;Garage;vermietet\n`, {}, { units: [unit({ name: 'P1', areaM2: 0, kind: 'stellplatz' })] })).rows[0]?.notes, ['Genau so schon angelegt.'])
})

test('#1019 Vorhandenes: nie überschrieben, Leeres nur auf Wahl, Abweichungen genannt', async () => {
  const csv = `${HEAD}EG-Links;EG;68;Wohnung;vermietet\n`
  const units = [unit({})]
  const p = await plan(csv, {}, { units })
  assert.deepEqual([kinds(p), p.ready, p.creates, p.fills], [['existing'], false, [], []])
  assert.match(p.rows[0]!.notes[0]!, /Fläche 68 m² \(gespeichert 65,5 m²\).*verschiebt jede noch offene Abrechnung/)
  const filled = await plan(csv, { answers: { 2: 'fill' } }, { units })
  assert.deepEqual([filled.fills, filled.summary.fill, filled.ready], [[{ id: 'u1', body: { kind: 'wohnung', floor: 'EG' } }], 1, true])
  assert.equal(unitImportTitle(filled), 'Eine Wohnung aus einer Tabelle ergänzt')
  assert.equal((await plan(csv, { answers: { 2: 'create' } }, { units })).creates.length, 0, 'keine zweite Wohnung gleichen Namens aus einer alten Antwort')
  // Ein Zimmer hat die Art seiner Wohnung, ein Umbau eine Staffel
  for (const more of [{ parentUnitId: 'x' }, { kindChanges: [{ from: '2030-01-01', kind: 'gewerbe' as const }] }]) assert.deepEqual(kinds(await plan('Wohnung;Fläche;Art\nEG links;65,5;Wohnung\n', {}, { units: [unit(more)] })), ['known'])
  assert.match((await plan(csv, {}, { units }, 'Geht nicht.')).rows[0]!.notes.join(' '), /Ergänzen geht nicht: Geht nicht\./)
})

test('#1019 gleiche Namen: in der Datei gefragt, mit Objekt sicher getrennt', async () => {
  const rows = 'EG links;;60;;vermietet\nEG links;;61;;vermietet\n'
  const p = await plan(HEAD + rows, {}, TWO)
  assert.deepEqual([kinds(p), p.ready], [['new', 'repeated'], false])
  assert.match(p.notices[0]?.text ?? '', /in das Objekt „Haus A“/)
  const column = await plan('Haus;Wohnung;Fläche\nHaus A;EG links;60\nHaus B;EG links;61\nHaus C;EG links;62\n', {}, TWO)
  assert.deepEqual([kinds(column), column.questions.map((q) => q.text)], [['new', 'other', 'open'], ['Haus C']])
  assert.deepEqual(kinds(await plan(`${HEAD}Haus A;;;;\nEG links;;60;;vermietet\nHaus B;;;;\nEG links;;61;;vermietet\n`, {}, TWO)), ['heading', 'new', 'heading', 'other'])
})

test('#1019 Hinweis für das ganze Haus: vorhandene Fläche, abgeschlossene Abrechnungen, Eigentumswohnung', async () => {
  const p = await plan(`${HEAD}OG;;70;;vermietet\n`, { answers: { 2: 'create' } }, { units: [unit({})], property: { id: 'p1', name: 'Haus A', kind: 'etw' } })
  assert.match(p.remark ?? '', /schon eine Einheit mit 65,5 m², danach sind es 2 mit 135,5 m².*abgeschlossene ändern sich nicht.*nur die eigene/)
})

test('#1019 Invariante: jede Zeile genau einmal, die Fläche stimmt, zweimal ergibt nichts Neues', async () => {
  const next = makeDice(1019)
  const pick = <T,>(list: readonly T[]): T => list[next(list.length)]!
  for (let run = 0; run < 150; run++) {
    const lines = Array.from({ length: 1 + next(10) }, () => [pick(['A', 'B', 'EG links', 'Summe', '']), pick(['', 'EG', '1. OG']), pick(['60', '65,5 m²', '12.5', '', 'groß', '4000']), pick(['Wohnung', 'Garage', 'Mansarde', '']), pick(['vermietet', 'Eigennutzung', 'leer', ''])].join(';'))
    const csv = `${HEAD}${lines.join('\n')}\n`
    let values: Record<string, string> = {}
    for (let i = 0; i < 5; i++) values = { ...Object.fromEntries((await plan(csv, { values })).questions.map((q) => [q.id, pick(q.options).value])), ...values }
    const answers = Object.fromEntries(lines.map((_, i) => [i + 2, pick(['create', 'skip'] as const)]))
    const p = await plan(csv, { values, answers })
    assert.deepEqual(p.rows.map((r) => r.line), lines.flatMap((l, i) => (/[^;]/.test(l) ? [i + 2] : [])))
    assert.equal(p.creates.reduce((a, c) => a + (c.areaM2 ?? 0), 0), p.rows.reduce((a, r) => a + (r.action === 'create' ? r.areaM2 ?? 0 : 0), 0))
    assert.equal(kinds(p).includes('open'), false, csv)
    assert.equal(unitImportToken(p), unitImportToken(await plan(csv, { values, answers })))
    const again = await plan(csv, { values, answers: Object.fromEntries(Object.entries(answers).filter(([, a]) => a === 'skip')) }, { units: stored(p.creates) })
    const taken = new Set(p.rows.filter((r) => r.action === 'create').map((r) => r.line))
    for (const r of again.rows) if (taken.has(r.line)) assert.equal(r.action, null, `${csv}Zeile ${r.line}`)
  }
})

test('#1019 Lexikon „Wohnungen einlesen“: das Beispiel stimmt', async () => {
  const { GLOSSARY } = await import('../../shared/glossary.ts')
  const p = await plan(`${HEAD}EG links;;68;;vermietet\nOG;;70;;vermietet\n`, {}, { units: [unit({ kind: 'wohnung' })] })
  assert.deepEqual([kinds(p), p.creates.map((c) => c.name)], [['known', 'new'], ['OG']])
  for (const part of ['65,5 m²', '68 m²', 'OG']) assert.ok(GLOSSARY.unitImport.example?.includes(part), part)
})

test('#1615 Fläche 0 bei einer bewohnten Einheit ist eine Frage; Stellplatz, Lager und „nicht beteiligt“ bleiben erlaubt', async () => {
  const csv = `${HEAD}Zimmer 1;;0;;vermietet\nZimmer 2;;0;;selbstgenutzt\nKammer;;0;;nicht beteiligt\nPlatz 1;;0;Stellplatz;vermietet\nKeller 1;;0;Lager;vermietet\n`
  const p = await plan(csv)
  assert.deepEqual([kinds(p), p.ready, p.creates.length], [['doubt', 'doubt', 'new', 'new', 'new'], false, 3])
  // Ohne Art sagt die Zeile, wann 0 richtig ist und wie es weitergeht; mit einer Art, die eine Fläche braucht, nicht.
  assert.match(p.rows[0]!.notes.join(' '), /0 m².*Stellplatz, ein Lager.*richtig.*Art.*„Trotzdem einlesen“.*Fläche/)
  assert.deepEqual(p.rows.map((r) => r.noArea), [true, true, undefined, undefined, undefined])
  const flat = (await plan(`${HEAD}EG links;;0;Wohnung;vermietet\n`)).rows[0]!
  assert.match(flat.notes.join(' '), /0 m².*Fläche.*„Trotzdem einlesen“/)
  assert.doesNotMatch(flat.notes.join(' '), /Stellplatz/)
  // Bestätigt wird sie wie bisher mit 0 m² angelegt.
  assert.deepEqual((await plan(csv, { answers: { 2: 'create', 3: 'skip' } })).creates.map((c) => [c.name, c.areaM2]), [['Zimmer 1', 0], ['Kammer', 0], ['Platz 1', 0], ['Keller 1', 0]])
})
