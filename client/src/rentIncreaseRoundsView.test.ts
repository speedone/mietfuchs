// Die Ansicht einer Runde (#1154): Stand, Beträge und Summen aus den Schreiben, Druck und Datei mit denselben Zahlen.
import { expect, test } from 'vitest'
import type { RentIncreaseRoundLetter } from '../../shared/types.ts'
import { listCsv, listPlan } from './listExport'
import { assignable, roundOptions, roundRows, roundSpec, roundSummary } from './rentIncreaseRoundsView'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'

const TODAY = '2027-05-10'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const letter = (id: string, over: Partial<RentIncreaseRoundLetter> = {}): RentIncreaseRoundLetter => ({
  id, tenancyId: `t${id}`, kind: 'comparison', createdOn: '2026-12-20', receivedOn: '2026-12-22', effectiveFrom: '2027-03', fromCents: 50000, toCents: 56000, status: 'sent', agreedCents: null, decidedOn: null,
  roundId: 'r', tenantName: `Mieter ${id}`, unitName: `Whg ${id}`, propertyId: 'A', propertyName: 'Haus A', tenancyEnd: null, archivedOn: null, consent: null, ...over,
})
const CONSENT = { consentEnd: '2027-02-28', consentEndOnWorkday: '2027-03-01', suitFrom: '2027-03-02', suitEnd: '2027-05-31' }
const LETTERS = [
  letter('1', { status: 'agreed', decidedOn: '2027-01-10' }),
  letter('2', { status: 'partial', agreedCents: 52000, tenancyEnd: '2027-04-30' }),
  letter('3', { consent: CONSENT }),
  letter('4', { status: 'draft', receivedOn: null }),
  letter('5', { status: 'refused' }),
  letter('6', { status: 'withdrawn' }),
  letter('7', { kind: 'index', toCents: 51500, propertyId: 'B', propertyName: 'Haus B', archivedOn: '2027-04-01' }),
  letter('8', { roundId: null }),
]

test('Zeilen: vereinbart ist nur, was zugestimmt ist; eine Ablehnung hat keine neue Miete; Fristen und Auszug als Hinweis', () => {
  const rows = plain(roundRows(LETTERS, 'r', TODAY))
  expect(rows.map((r) => [r.id, r.statusLabel, r.agreedRentCents, r.moreCents, r.from])).toEqual([
    ['1', 'Zugestimmt', 56000, 6000, '2027-03'],
    ['2', 'Teilweise zugestimmt', 52000, 2000, '2027-03'],
    ['3', 'Versandt', null, null, '2027-03'],
    ['4', 'Entwurf', null, null, '2027-03'],
    ['5', 'Abgelehnt', null, null, null],
    ['6', 'Zurückgezogen', null, null, null],
    ['7', 'Versandt', null, null, '2027-03'],
  ])
  expect(rows[1]?.notes).toEqual(['Ausgezogen zum 30.04.2027'])
  expect(rows[2]?.notes).toEqual(['Zustimmungsfrist abgelaufen, Klage ab 02.03.2027 bis 31.05.2027'])
  expect(rows[6]?.notes).toEqual(['Indexmiete: wirkt ohne Zustimmung, 15,00 € mehr im Monat', 'Objekt archiviert zum 01.04.2027'])
  const at = (today: string) => roundRows(LETTERS, 'r', today)[2]?.notes
  expect(at('2027-03-01')).toEqual(['Zustimmungsfrist bis 01.03.2027'])
  expect(at('2027-03-02')).toEqual(['Zustimmungsfrist abgelaufen, Klage ab 02.03.2027 bis 31.05.2027'])
  expect(at('2027-05-31')).toEqual(['Zustimmungsfrist abgelaufen, Klage ab 02.03.2027 bis 31.05.2027'])
  expect(at('2027-06-01')).toEqual(['Klagefrist am 31.05.2027 abgelaufen'])
})

test('Klagefrist (#1178): auch nach Ablehnung und Teilzustimmung, in Zeile, Blatt und Datei gleich; ganz zugestimmt keine', () => {
  const list = [letter('1', { status: 'refused', consent: CONSENT }), letter('2', { status: 'partial', agreedCents: 52000, consent: CONSENT }), letter('3', { status: 'agreed', consent: null })]
  const notes = (today: string) => roundRows(list, 'r', today).map((r) => r.notes)
  expect(notes('2027-03-01')).toEqual([['Zustimmungsfrist bis 01.03.2027, Klage ab 02.03.2027 bis 31.05.2027'], ['Zustimmungsfrist bis 01.03.2027, Klage ab 02.03.2027 bis 31.05.2027'], []])
  expect(notes(TODAY)).toEqual([['Klage ab 02.03.2027 bis 31.05.2027'], ['Klage ab 02.03.2027 bis 31.05.2027'], []])
  expect(notes('2027-06-01')[0]).toEqual(['Klagefrist am 31.05.2027 abgelaufen'])
  const rows = roundRows(list, 'r', TODAY)
  const spec = roundSpec(rows)
  const view = { spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) }
  expect(listCsv(view).split('Klage ab 02.03.2027 bis 31.05.2027')).toHaveLength(3)
  expect(JSON.stringify(listPlan(view)).split('Klage ab 02.03.2027 bis 31.05.2027')).toHaveLength(3)
})

test('Beendet ist ein Mietverhältnis erst nach seinem letzten Tag, ein archiviertes Objekt zählt dazu', () => {
  const over = (o: Partial<RentIncreaseRoundLetter>) => roundRows([letter('1', { status: 'agreed', ...o })], 'r', TODAY)[0]
  expect(over({ tenancyEnd: TODAY })).toMatchObject({ over: false, notes: ['Auszug zum 10.05.2027'] })
  expect(over({ tenancyEnd: '2027-05-09' })).toMatchObject({ over: true, notes: ['Ausgezogen zum 09.05.2027'] })
  expect(over({ archivedOn: '2027-04-01' })?.over).toBe(true)
  expect(over({})?.over).toBe(false)
})

test('Zusammenfassung: zugestimmt, offen, vereinbarter Mehrbetrag; Indexmiete getrennt, Beendetes genannt', () => {
  expect(plain(roundSummary(roundRows(LETTERS, 'r', TODAY)))).toEqual([
    '7 Schreiben: 2 zugestimmt (davon 1 teilweise), 2 offen (davon 1 noch als Entwurf), 1 abgelehnt, 1 zurückgezogen, 1 Indexmiete ohne Zustimmung wirksam.',
    'Vereinbarter Mehrbetrag: 80,00 € im Monat, davon 20,00 € aus beendeten Mietverhältnissen oder archivierten Objekten.',
    'Dazu aus der Indexmiete: 15,00 € im Monat.',
  ])
  expect(plain(roundSummary(roundRows([letter('4', { status: 'draft' })], 'r', TODAY)))).toEqual(['1 Schreiben: 0 zugestimmt, 1 offen (noch als Entwurf).', 'Vereinbart ist noch nichts.'])
})

test('Blatt, Datei und Zusammenfassung nennen denselben Mehrbetrag; Objekt nur bei mehreren', () => {
  const rows = roundRows(LETTERS, 'r', TODAY)
  const spec = roundSpec(rows)
  const view = { spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) }
  const plan = plain(listPlan(view))
  expect(plan.total).toBe('Vereinbarter Mehrbetrag 80,00 €')
  expect(plan.columns.map((c) => c.label)).toEqual(['Mieter', 'Objekt', 'Wohnung', 'Stand', 'Bisherige Miete', 'Verlangte Miete', 'Vereinbarte Miete', 'Mehrbetrag', 'Zugang', 'Neue Miete ab', 'Hinweis'])
  const csv = plain(listCsv(view)).split('\r\n')
  expect(csv).toHaveLength(9)
  expect(csv[2]).toContain('Teilweise zugestimmt;500,00;560,00;520,00;20,00;22.12.2026;März 2027')
  expect(roundSpec(rows.slice(0, 2)).columns.some((c) => c.id === 'property')).toBe(false)
  const shown = (id: string) => { const r = applyTable(rows, spec, { ...EMPTY_TABLE_STATE, filters: [id] }); return [...r.shown].sort() }
  expect([shown('agreed'), shown('open'), shown('not'), shown('index')]).toEqual([['1', '2'], ['3', '4'], ['5', '6'], ['7']])
})

test('Zuordnen: was schon hier steht, fehlt; die jüngsten zuerst, mit der bisherigen Runde', () => {
  const rounds = [{ id: 'r', name: 'Dezember', createdOn: '2026-12-20' }, { id: 'q', name: 'Alt', createdOn: '2023-01-01' }]
  const all = [letter('a'), letter('b', { roundId: null, createdOn: '2022-05-01' }), letter('c', { roundId: 'q', createdOn: '2023-01-01' })]
  expect(plain(assignable(all, rounds, 'r')).map((o) => [o.id, o.label, o.note])).toEqual([
    ['c', 'Mieter c, Haus A, Whg c', 'Versandt, ab März 2027, 500,00 € auf 560,00 €, bisher in „Alt“'],
    ['b', 'Mieter b, Haus A, Whg b', 'Versandt, ab März 2027, 500,00 € auf 560,00 €'],
  ])
  expect(assignable(all, rounds, null).map((o) => o.id)).toEqual(['a', 'c', 'b'])
  expect(roundOptions(rounds, all)).toEqual([{ id: 'r', label: 'Dezember (1 Schreiben)' }, { id: 'q', label: 'Alt (1 Schreiben)' }])
})
