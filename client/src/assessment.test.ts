// Die Entscheidungen der Komponente „Auswertung prüfen“ (Belegbuchung, #170), ohne DOM.
import { afterEach, assert, describe, expect, it, vi } from 'vitest'
import type { AssessmentLine, AssessmentView, BookingPreview, LineCandidate, LineSuggestion, Unit } from './types'
import { confirmTitle, editedGreenLines, bookDecisions, openBadgeClass, categoryOptions, decisionsOf, greenDecisions, initialRow, initialRows, isAssessment, isGreen, isPreview, linkChoices, fromSameReceipt, ampelNote, combinableLines, combineSkip, combineStart, combineSummary, combineTitle, combineDecision, offeredLines, combineLabor, openCredits, sameReceiptTargets, linkAllRows, type CombineDraft, noteGroups, reasonChips, yearOptions, previewLines, bookingTarget, shownRow, withConfirmed, lineVatNote, taxUnitChoices, taxUnitPatch, fieldsOf, rowLaborKind, shownLaborKind, combineMixedLabor, type RowDraft } from './assessment'
import { sameDraft } from './draft'
import { taxUnitOptions } from './costForm'
import { CATEGORIES } from './types'
import { fmtEuro } from './api'
import { calendarPeriod, periodKey } from '../../shared/period.ts'

const suggestion = (patch: Partial<LineSuggestion> = {}): LineSuggestion => ({
  fields: { description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 70000, labor35aCents: null, key: 'persons', allocation: null, externalTotalCents: null },
  candidates: [], level: 'gruen', reasons: [], preselected: true, ...patch,
})
const line = (idx: number, patch: Partial<AssessmentLine> = {}): AssessmentLine => ({
  idx, description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 70000, labor35aCents: null,
  booking: null, costItemId: null, dismissed: false, reassessed: false, laborGuessed: false, state: 'open', itemDescription: null, suggestion: suggestion(), ...patch,
})
const view = (lines: AssessmentLine[]): AssessmentView => ({
  id: 'a1', file: 'w.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: calendarPeriod(2025), serviceFrom: null, serviceTo: null, serviceStart: null, vendor: 'Stadtwerke', invoiceDate: null,
  totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, source: 'ki', invoiceNumber: null, eInvoiceNotes: [], nextIdx: lines.length, createdAt: '2026-10-02T00:00:00.000Z',
  originalName: 'w.pdf', lines, open: true, sumWarning: null,
})
const KANDIDAT: LineCandidate = { id: 'wa', description: 'Wasser 2025', amountCents: 150000, invoiceFile: null, key: 'area', formOnly: false }
const PREVIEW: BookingPreview = { items: [], notices: [], errors: [], confirm: [], token: 't' }

it('Kostenart zur Wahl: leer ist kein Eintrag, die Auswahl fragt (#1207)', () => {
  expect(categoryOptions('')).toEqual(categoryOptions('Grundsteuer'))
})

describe('Begründungen, Notizen und Jahre der Karte (Systemprüfung)', () => {
  const PREPAID = 'Abschläge über 1.030,00\u00a0€ sind bereits bezahlt; als Kosten zählt der Gesamtbetrag von 804,86\u00a0€.'
  const placed = (p: Partial<AssessmentView>): AssessmentView => ({ ...view([]), ...p })
  const ZWEIFEL = 'Diese Rechnung korrigiert eine frühere Rechnung. Diese darf nicht zusätzlich gebucht sein.'

  it('gleichlautende Begründungen stehen einmal, in der schlechtesten Farbe; grüne und gebuchte Zeilen nennen nichts', () => {
    const v = view([
      line(0, { description: 'Zeile 0', suggestion: suggestion({ level: 'gelb', reasons: ['Kategorie unklar', 'nur hier'] }) }),
      line(1, { description: 'Zeile 1', suggestion: suggestion({ level: 'rot', reasons: ['Kategorie unklar', 'Betrag fehlt'] }) }),
      line(2, { description: 'Zeile 2', suggestion: suggestion({ level: 'gruen', reasons: ['grün begründet'] }) }),
      line(3, { description: 'Zeile 3', state: 'dismissed', dismissed: true, suggestion: suggestion({ level: 'rot', reasons: ['verworfen'] }) }),
    ])
    expect(reasonChips(v)).toEqual([
      { text: '„Zeile 0“, „Zeile 1“: Kategorie unklar', level: 'rot' },
      { text: '„Zeile 0“: nur hier', level: 'gelb' },
      { text: '„Zeile 1“: Betrag fehlt', level: 'rot' },
    ])
    // Mit mehr als drei Zeilen gekürzt, mit der geänderten Beschreibung, und ohne Namen, wenn es jede offene Zeile betrifft
    const many = view(Array.from({ length: 6 }, (_, i) => line(i, { description: `Zeile ${i}`, suggestion: suggestion(i < 5 ? { level: 'gelb', reasons: ['Zeitraum'] } : { level: 'gruen', reasons: [] }) })))
    expect(reasonChips(many)).toEqual([{ text: '„Zeile 0“, „Zeile 1“, „Zeile 2“ und 2 weitere: Zeitraum', level: 'gelb' }])
    expect(reasonChips(view([line(0, { description: 'Zeile 0', suggestion: suggestion({ level: 'gelb', reasons: ['Zeitraum'] }) })]))).toEqual([{ text: 'Zeitraum', level: 'gelb' }])
  })

  it('eine Notiz der E-Rechnung steht im Kasten der Auswertung und nicht noch einmal je Zeile', () => {
    const v = { ...view(Array.from({ length: 14 }, (_, i) => line(i, { suggestion: suggestion({ level: 'rot', reasons: [ZWEIFEL, 'Kategorie unklar'] }) }))), eInvoiceNotes: [PREPAID, ZWEIFEL] }
    expect(reasonChips(v)).toEqual([{ text: 'Kategorie unklar', level: 'rot' }])
    expect(noteGroups(v)).toEqual({ doubts: [ZWEIFEL], info: [PREPAID] })
  })

  it('Jahr der Buchung: das gewählte und das gespeicherte Jahr stehen immer zur Wahl, aufsteigend und ohne Doppel', () => {
    expect(yearOptions(view([]))).toEqual([2023, 2024, 2025, 2026])
    // Die KI las 2023, abgelegt war der Beleg für 2025: Der Hinweis rät, das Jahr zu ändern, also muss 2025 wählbar sein.
    expect(yearOptions(placed({ year: 2023, requestedYear: 2025 }))).toEqual([2021, 2022, 2023, 2024, 2025])
    expect(yearOptions(placed({ year: 2025, requestedYear: 2019 }))).toEqual([2019, 2023, 2024, 2025, 2026])
    expect(yearOptions(placed({ requestedYear: null, requestedPeriod: null }))).toEqual([2023, 2024, 2025, 2026])
  })

  // Durchsicht: Oktober bis September, gewählt 2026 heißt Zeitraum 2025-10. Das Beginnjahr 2025 anzubieten führte in
  // den Vorzeitraum (2024-10); zur Wahl steht deshalb nur das gewählte Jahr selbst.
  it('Jahr der Buchung bei abweichendem Zeitraum: nur das gewählte Jahr, nicht das Jahr, in dem sein Zeitraum beginnt', () => {
    expect(yearOptions(placed({ year: 2023, requestedYear: 2026, requestedPeriod: periodKey('2025-10') }))).toEqual([2021, 2022, 2023, 2024, 2026])
    expect(yearOptions(placed({ year: 2022, requestedYear: null, requestedPeriod: periodKey('2025-10') }))).toEqual([2020, 2021, 2022, 2023])
  })

  it('eine Zeile, deren Grund nur im Kasten der Rechnung steht, sagt das Vorlesern an der Ampel', () => {
    const v = { ...view([
      line(0, { suggestion: suggestion({ level: 'rot', reasons: [ZWEIFEL] }) }),
      line(1, { suggestion: suggestion({ level: 'gelb', reasons: [PREPAID] }) }),
      line(2, { suggestion: suggestion({ level: 'gelb', reasons: ['Kategorie unklar'] }) }),
      line(3),
      // Der Grund der Farbe steht in den Begründungen unter der Tabelle (Gutschrift, erratene Kostenart): kein Verweis.
      line(4, { suggestion: suggestion({ level: 'rot', reasons: ['Gutschrift - bitte prüfen', PREPAID] }) }),
      line(5, { suggestion: suggestion({ level: 'gelb', reasons: [PREPAID, 'Kategorie unklar'] }) }),
      line(6, { suggestion: suggestion({ level: 'rot', reasons: ['Kategorie unklar', ZWEIFEL] }) }),
    ]), eInvoiceNotes: [PREPAID, ZWEIFEL] }
    expect(v.lines.map((l) => ampelNote(v, l))).toEqual([
      'Rot: siehe Hinweis zur Rechnung über der Tabelle', 'Gelb: siehe Hinweis zur Rechnung über der Tabelle', null, null, null, null,
      'Rot: siehe Hinweis zur Rechnung über der Tabelle',
    ])
  })
})

// Durchsicht der Systemprüfung: Der Weg „eine Rechnung, eine Position“ ist eine eigene Aktion der Karte.
describe('Alle Zeilen als eine Position', () => {
  const fields = (amountCents: number | null, category = 'Wasser/Abwasser', labor35aCents: number | null = null) => ({ ...suggestion().fields, amountCents, category, labor35aCents })
  const l = (idx: number, amountCents: number | null, patch: Partial<AssessmentLine> = {}, category = 'Wasser/Abwasser') =>
    line(idx, { amountCents, category, suggestion: suggestion({ fields: fields(amountCents, category, patch.labor35aCents ?? null) }), ...patch })
  const v = { ...view([l(0, 20000), l(1, 10387), l(2, -5000), l(3, null), l(4, 5000, { state: 'created', costItemId: 'x', suggestion: null }), l(5, 7000, { state: 'dismissed', dismissed: true })]), invoiceNumber: 'R-17' }
  const draft = (patch: Partial<CombineDraft> = {}): CombineDraft => ({ category: 'Wasser/Abwasser', description: 'Stadtwerke', labor: false, ...patch })

  it('zusammen gehen nur offene Zeilen mit Betrag über 0: keine Gutschrift, keine ungelesene, gebuchte oder verworfene', () => {
    expect(combinableLines(v).map((x) => x.idx)).toEqual([0, 1])
    expect(combinableLines(view([l(0, 20000)]))).toEqual([])
    expect(combinableLines({ ...v, propertyId: null })).toEqual([])
  })

  it('mit eigenem Leistungszeitraum je Zeile gehen nur die zusammen, die an dieselbe Stelle kommen; die übrigen bleiben genannt offen (#1033)', () => {
    const at = (idx: number, place: string) => ({ ...l(idx, 10000), place })
    const mixed = view([at(0, '2024-01'), at(1, '2025-01'), at(2, '2025-01')])
    expect(combinableLines(mixed).map((x) => x.idx)).toEqual([1, 2])
    expect(combineSummary(mixed, draft())).toContain(`Offen bleibt wegen eines anderen Abrechnungszeitraums: „${mixed.lines[0]?.description}“ (100,00\u00a0€).`)
    const more = view([at(0, '2024-01'), at(1, '2025-01'), at(2, '2025-01'), at(3, '2023-01')])
    expect(combineSummary(more, draft())).toContain(`Offen bleiben wegen eines anderen Abrechnungszeitraums: „${more.lines[0]?.description}“ (100,00\u00a0€), „${more.lines[3]?.description}“ (100,00\u00a0€).`)
    expect(combinableLines(view([at(0, '2024-01'), at(1, '2025-01')]))).toEqual([])
    expect([combineTitle(mixed), combineTitle(view([at(1, '2025-01'), at(2, '2025-01')]))]).toEqual(['Zeilen mit gleichem Abrechnungszeitraum als eine Position anlegen', 'Alle Zeilen als eine Position anlegen'])
  })

  it('vorbelegt: die gemeinsame Kostenart, sonst keine; Beschreibung aus Rechnungssteller und Rechnungsnummer', () => {
    expect(combineStart(v)).toEqual({ category: 'Wasser/Abwasser', description: 'Stadtwerke, Rechnung R-17', labor: false })
    const mixed = view([l(0, 20000), l(1, 10387, {}, 'Müllabfuhr')])
    expect(combineStart(mixed)).toEqual({ category: '', description: 'Stadtwerke', labor: false })
    expect(combineStart({ ...mixed, vendor: null })).toEqual({ category: '', description: 'w.pdf', labor: false })
  })

  // Durchsicht 2, Punkt 1: Wer die Gutschrift liegen lässt, legt ihren Betrag zu viel um; das Fenster sagt es mit Zahlen.
  it('die Zusammenfassung nennt Position und Summe, die offene Gutschrift mit Betrag und den Rechnungsbetrag', () => {
    const invoice = { ...view([l(0, 53500), l(1, 42800), l(2, 6420), l(3, -5350)]), totalGrossCents: 97370 }
    expect(combineSummary(invoice, draft())).toEqual([
      'Es entsteht eine Position „Stadtwerke“ (Wasser/Abwasser) über 1.027,20\u00a0€ aus 3 Zeilen.',
      'Die Gutschrift über 53,50\u00a0€ bleibt offen, denn Gutschriften werden nie verrechnet. Legen Sie sie danach als eigene Position an, sonst legen Sie 53,50\u00a0€ zu viel um.',
      'Rechnungsbetrag laut Beleg: 973,70\u00a0€.',
    ])
    expect(combineSummary(v, draft())).toEqual([
      'Es entsteht eine Position „Stadtwerke“ (Wasser/Abwasser) über 303,87\u00a0€ aus 2 Zeilen.',
      'Die Gutschrift über 50,00\u00a0€ bleibt offen, denn Gutschriften werden nie verrechnet. Legen Sie sie danach als eigene Position an, sonst legen Sie 50,00\u00a0€ zu viel um.',
      '1 Zeile ohne Betrag bleibt offen.',
    ])
    expect(combineSummary(view([l(0, 20000), l(1, 10387), l(2, -5000), l(3, -1000)]), draft({ category: '' }))).toEqual([
      'Es entsteht eine Position „Stadtwerke“ über 303,87\u00a0€ aus 2 Zeilen.',
      '2 Gutschriften über zusammen 60,00\u00a0€ bleiben offen, denn Gutschriften werden nie verrechnet. Legen Sie sie danach als eigene Positionen an, sonst legen Sie 60,00\u00a0€ zu viel um.',
    ])
  })

  it('nach dem Buchen: eine offene Gutschrift neben gebuchten Zeilen nennt die Karte', () => {
    expect(openCredits(v)).toEqual({ count: 1, cents: 5000 })
    expect(openCredits(view([l(0, 20000), l(1, -5000)]))).toBeNull()
    expect(openCredits(view([l(0, 20000, { state: 'linked', costItemId: 'x', suggestion: null })]))).toBeNull()
  })

  // Durchsicht 2, Punkt 2: Ein nur vorgeschlagener Lohnanteil (`laborGuessed`) kommt nie ungesehen mit.
  it('§35a-Lohn: gelesen ist er vorausgewählt, nur vorgeschlagen nicht; ohne Zustimmung entsteht die Position ohne Lohnanteil', () => {
    const read = view([l(0, 119000, { labor35aCents: 30000 }), l(1, 23800, { labor35aCents: 0 }), l(2, 10000)])
    const guessed = view([l(0, 119000, { labor35aCents: 119000, laborGuessed: true }), l(1, 23800)])
    expect(combineLabor(read)).toEqual({ cents: 30000, guessed: false })
    expect(combineLabor(guessed)).toEqual({ cents: 119000, guessed: true })
    expect(combineLabor(v)).toBeNull()
    expect(combineStart(read).labor).toBe(true)
    expect(combineStart(guessed).labor).toBe(false)
    expect(combineSummary(read, draft({ labor: true }))[0]).toBe('Es entsteht eine Position „Stadtwerke“ (Wasser/Abwasser) über 1.528,00\u00a0€ aus 3 Zeilen, davon §35a-Lohn 300,00\u00a0€.')
    expect(combineSummary(guessed, draft())[0]).toBe('Es entsteht eine Position „Stadtwerke“ (Wasser/Abwasser) über 1.428,00\u00a0€ aus 2 Zeilen, ohne §35a-Lohnanteil.')
    // Mit Zustimmung gehen die Angaben der Zeilen an den Planer (Summenregel: Summe der gelesenen).
    expect(combineDecision(guessed, draft({ labor: true }), { key: 'area', allocation: null })[0]).toMatchObject({ joined: [1], fields: { labor35aCents: 119000 } })
    expect(combineDecision(read, draft({ labor: true }), { key: 'area', allocation: null })[0]).toMatchObject({ joined: [1, 2], fields: { labor35aCents: 30000 } })
    expect(combineDecision(guessed, draft(), { key: 'area', allocation: null })[0]).toMatchObject({ fields: { labor35aCents: null } })
  })

  it('gebucht wird mit einer Entscheidung über alle Zeilen, Betrag ist die Summe', () => {
    const one = combineDecision(v, draft({ category: 'Müllabfuhr' }), { key: 'units', allocation: null })
    expect(one).toEqual([{ idx: 0, action: 'create', joined: [1], fields: { ...fields(30387), category: 'Müllabfuhr', description: 'Stadtwerke', key: 'units', allocation: null, externalTotalCents: null } }])
  })

  it('abgewählte Zeilen bleiben offen und genannt, die übrigen wechseln dadurch nicht die Gruppe (#1315)', () => {
    const at = (idx: number, place: string) => ({ ...l(idx, 10000), place })
    const all = view([at(0, 'a'), at(1, 'a'), at(2, 'a'), at(3, 'b'), at(4, 'b')])
    const v2 = { ...all, skip: [0, 1] }
    expect([combinableLines(v2).map((x) => x.idx), offeredLines(v2).map((x) => x.idx)]).toEqual([[2], [0, 1, 2]])
    expect(combineDecision(v2, draft(), { key: 'area', allocation: null })).toEqual([])
    const one = { ...all, skip: [0] }
    expect(combineDecision(one, draft(), { key: 'area', allocation: null })[0]).toMatchObject({ idx: 1, joined: [2], fields: { amountCents: 20000 } })
    expect(combineSummary(one, draft())).toContain(`Abgewählt und weiter offen: „${all.lines[0]?.description}“ (100,00\u00a0€).`)
  })

  it('bei Heizkosten sind kalte Zeilen nicht vorausgewählt, die eigene Wahl geht vor (#1315)', () => {
    const named = (idx: number, description: string, category: string) => l(idx, 10000, { description }, category)
    const heating = 'Heizung und Warmwasser'
    const mixed = view([named(0, 'Gas', heating), named(1, 'Allgemeinstrom', 'Beleuchtung/Allgemeinstrom'), named(2, 'Grundpreis', ''), named(3, 'Strom Treppenhaus', ''), named(4, 'Abwasser', 'Wasser/Abwasser')])
    expect(combineSkip(mixed, heating, {})).toEqual([1, 3, 4])
    expect(combineSkip(mixed, '', {})).toEqual([])
    expect(combineSkip(mixed, 'Wasser/Abwasser', { 0: false })).toEqual([0])
    expect(combineSkip(mixed, heating, { 0: false, 1: true })).toEqual([0, 3, 4])
    // Die ganze Rechnung falsch gelesen: nur der Strom bleibt abgewählt
    expect(combineSkip(view([named(0, 'Gas', 'Wasser/Abwasser'), named(1, 'Grundpreis', 'Wasser/Abwasser'), named(2, 'Allgemeinstrom', 'Beleuchtung/Allgemeinstrom')]), heating, {})).toEqual([2])
  })

  // Durchsicht 2, Punkt 4: Ist aus dieser Auswertung schon eine Position gebucht, legt die Karte keine zweite an.
  it('gibt es schon eine Position aus diesem Beleg, werden alle offenen Zeilen mit ihr verknüpft; Gutschriften nicht', () => {
    const own: LineCandidate = { ...KANDIDAT, id: 'neu', description: 'Stadtwerke', invoiceFile: 'w.pdf' }
    const other: LineCandidate = { ...own, id: 'zwei', description: 'Zweite' }
    const withOwn = (idx: number, amountCents: number | null, sameReceipt: LineCandidate[]) => line(idx, { amountCents, suggestion: suggestion({ fields: fields(amountCents), sameReceipt, preselected: false }) })
    const partial = view([l(0, 20000, { state: 'created', costItemId: 'neu', suggestion: null }), withOwn(1, 10387, [own, other]), withOwn(2, 5000, [own]), withOwn(3, -5000, [])])
    expect(sameReceiptTargets(partial).map((c) => c.id)).toEqual(['neu', 'zwei'])
    expect(sameReceiptTargets(v)).toEqual([])
    const rows = linkAllRows(partial, initialRows(partial), 'neu')
    expect([1, 2, 3].map((i) => rows[i]?.action)).toEqual(['link:neu', 'link:neu', ''])
    expect(decisionsOf(partial, rows)).toEqual([
      { idx: 1, action: 'link', costItemId: 'neu', amountCents: 10387, labor35aCents: null },
      { idx: 2, action: 'link', costItemId: 'neu', amountCents: 5000, labor35aCents: null },
    ])
    expect([1, 2].map((i) => linkAllRows(partial, initialRows(partial), 'zwei')[i]?.action)).toEqual(['link:zwei', ''])
  })

  // #1027: Bei einer geteilten Rechnung bietet der Server jeder offenen Zeile alle Teile an; der Knopf verknüpft alle offenen
  // Zeilen mit dem ersten Teil, der Planer verteilt die Summe dann über die Quelle. Eine Zeile, der der Server keinen Teil
  // anbietet (Heizung, N1), bleibt offen.
  it('#1027: in einer geteilten Rechnung verknüpft „Alle offenen Zeilen“ jede angebotene Zeile mit demselben Teil', () => {
    const part2025: LineCandidate = { ...KANDIDAT, id: 'teil-2025', description: 'Grundsteuer (anteilig 01.07.-31.12.2025)', invoiceFile: 'g.pdf' }
    const part2026: LineCandidate = { ...KANDIDAT, id: 'teil-2026', description: 'Grundsteuer (anteilig 01.01.-30.06.2026)', invoiceFile: 'g.pdf' }
    const open = (idx: number, amountCents: number, sameReceipt: LineCandidate[]) =>
      line(idx, { amountCents, suggestion: suggestion({ fields: fields(amountCents), sameReceipt, level: 'gelb', preselected: false }) })
    const split = view([
      line(0, { state: 'created', costItemId: 'teil-2025', suggestion: null, itemParts: [{ id: 'teil-2025', description: 'Grundsteuer', periodLabel: '2025', amountCents: 36500 }, { id: 'teil-2026', description: 'Grundsteuer', periodLabel: '2026', amountCents: 36500 }] }),
      open(1, 1000, [part2025, part2026]), open(2, 2000, [part2025, part2026]), open(3, 3000, []),
    ])
    expect(sameReceiptTargets(split).map((c) => c.id)).toEqual(['teil-2025', 'teil-2026'])
    const rows = linkAllRows(split, initialRows(split), 'teil-2025')
    expect([1, 2, 3].map((i) => rows[i]?.action)).toEqual(['link:teil-2025', 'link:teil-2025', ''])
    expect(decisionsOf(split, rows).map((d) => [d.idx, d.action, d.action === 'link' ? d.costItemId : null])).toEqual([[1, 'link', 'teil-2025'], [2, 'link', 'teil-2025']])
  })
})

describe('Zeilenentwurf', () => {
  it('ein vorab angehakter Vorschlag wird angelegt, sonst bleibt die Zeile offen; Beträge in deutscher Schreibweise', () => {
    expect(initialRow(line(0))).toMatchObject({ action: 'create', amount: '700,00', labor35a: '', key: 'persons' })
    expect(initialRow(line(0, { suggestion: suggestion({ preselected: false }) })).action).toBe('')
    // 0 ist eine Angabe der Rechnung und steht deshalb da, „nicht gelesen“ bleibt leer.
    expect(initialRow(line(0, { suggestion: suggestion({ fields: { ...suggestion().fields, labor35aCents: 0 } }) })).labor35a).toBe('0,00')
  })

  it('Entscheidungen: anlegen mit Cent, verknüpfen mit berichtigtem Betrag, verwerfen; lösen nur verknüpfte Zeilen', () => {
    const v = view([line(0), line(1), line(2), line(3, { state: 'linked', costItemId: 'wa', booking: 'linked', suggestion: null }), line(4, { state: 'created', costItemId: 'x', booking: 'created', suggestion: null })])
    const rows = initialRows(v)
    rows[1] = { ...rows[1], action: 'link:wa', amount: '712,40' }
    rows[2] = { ...rows[2], action: 'dismiss' }
    rows[3] = { ...rows[3], action: 'release' }
    rows[4] = { ...rows[4], action: 'release' }
    expect(decisionsOf(v, rows)).toEqual([
      { idx: 0, action: 'create', fields: { description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 70000, labor35aCents: null, key: 'persons', allocation: null, externalTotalCents: null } },
      { idx: 1, action: 'link', costItemId: 'wa', amountCents: 71240, labor35aCents: null },
      { idx: 2, action: 'dismiss' },
      { idx: 3, action: 'release' },
    ])
  })

  it('verknüpfen nur mit Positionen, deren Betrag nicht an weiteren Angaben hängt, und nie eine Gutschrift', () => {
    const l = line(0, { suggestion: suggestion({ candidates: [KANDIDAT, { ...KANDIDAT, id: 'hg', key: 'external', formOnly: true }] }) })
    expect(linkChoices(l, initialRow(l)).map((c) => c.id)).toEqual(['wa'])
    expect(linkChoices(l, { ...initialRow(l), amount: '-50,00' })).toEqual([])
  })

  // Systemprüfung: eine Rechnung mit vielen Zeilen als eine Position
  it('verknüpfen auch mit einer Position, die aus diesem Beleg schon gebucht ist; nie eine Gutschrift', () => {
    const eigen: LineCandidate = { ...KANDIDAT, id: 'neu', description: 'Arbeitspreis', invoiceFile: 'w.pdf' }
    const l = line(0, { suggestion: suggestion({ candidates: [KANDIDAT], sameReceipt: [eigen] }) })
    expect(linkChoices(l, initialRow(l)).map((c) => c.id)).toEqual(['wa', 'neu'])
    expect(fromSameReceipt(l, 'neu')).toBe(true)
    expect(fromSameReceipt(l, 'wa')).toBe(false)
    expect(linkChoices(l, { ...initialRow(l), amount: '-50,00' })).toEqual([])
    expect(shownRow(l, { ...initialRow(l), action: 'link:neu' }).action).toBe('link:neu')
    // Ein älterer Server nennt das Feld nicht.
    expect(linkChoices(line(0), initialRow(line(0)))).toEqual([])
  })

  it('ein Ziel, das nicht mehr angeboten wird, steht als „offen lassen“ da und wird nicht gebucht', () => {
    const l = line(0, { suggestion: suggestion({ candidates: [KANDIDAT] }) })
    const row: RowDraft = { ...initialRow(l), action: 'link:wa' }
    expect(shownRow(l, row).action).toBe('link:wa')
    expect(shownRow(l, { ...row, amount: '-50,00' }).action).toBe('')
    expect(shownRow(line(0), row).action).toBe('')
  })

  it('eine verworfene Zeile steht als verworfen da; unverändert geht nichts an den Server, neu anlegen schon', () => {
    const dismissed = line(0, { dismissed: true, state: 'dismissed' })
    expect(initialRow(dismissed).action).toBe('dismiss')
    const v = view([dismissed, line(1, { dismissed: true, state: 'dismissed' })])
    const rows = initialRows(v)
    rows[1] = { ...rows[1], action: 'create' }
    expect(decisionsOf(v, rows).map((d) => [d.idx, d.action])).toEqual([[1, 'create']])
  })

  it('grün heißt für Zählung und Übernahme dasselbe: offen, grün und vorab angehakt', () => {
    const v = view([line(0), line(1, { suggestion: suggestion({ preselected: false }) }), line(2, { suggestion: suggestion({ level: 'gelb' }) })])
    expect(v.lines.filter(isGreen).map((l) => l.idx)).toEqual([0])
    expect(greenDecisions(v).map((d) => d.idx)).toEqual(v.lines.filter(isGreen).map((l) => l.idx))
  })

  it('Kostenart: eine Kostenart, die es in der Liste nicht gibt, steht trotzdem zur Wahl', () => {
    // #316: „nur Gewerbe laut Vertrag“ nur, wenn gespeichert
    const listed = CATEGORIES.filter((c) => c !== 'Sonstige, nur Gewerbe laut Vertrag')
    expect(categoryOptions('Grundsteuer')).toEqual(listed)
    expect(categoryOptions('Hauswart (alt)')).toEqual([...listed, 'Hauswart (alt)'])
    expect(categoryOptions('Sonstige, nur Gewerbe laut Vertrag')).toEqual(CATEGORIES)
  })

  it('bestätigte Rückfrage und „Alle grünen“', () => {
    const v = view([line(0), line(1, { suggestion: suggestion({ level: 'gelb' }) }), line(2, { suggestion: suggestion({ preselected: false }) })])
    expect(greenDecisions(v).map((d) => d.idx)).toEqual([0])
    expect(withConfirmed(decisionsOf(v, initialRows(v)), [1])).toEqual([
      expect.objectContaining({ idx: 0, action: 'create' }),
      expect.objectContaining({ idx: 1, action: 'create', despiteCandidates: true }),
    ])
  })
})

it('Vorschau in Sätzen: neu, geändert, unverändert, mit Lohnanteil', () => {
  const p: BookingPreview = {
    items: [
      { costItemId: null, lines: [0], description: 'Restmüll', category: 'Müllabfuhr', year: 2025, beforeCents: null, afterCents: 70000, beforeLabor35aCents: null, afterLabor35aCents: null },
      { costItemId: 'gp', lines: [1], description: 'Gartenpflege 2025', category: 'Gartenpflege', year: 2025, beforeCents: 150000, afterCents: 145000, beforeLabor35aCents: 100000, afterLabor35aCents: null },
      { costItemId: 'wa', lines: [2], description: 'Wasser 2025', category: 'Wasser/Abwasser', year: 2025, beforeCents: 150000, afterCents: 150000, beforeLabor35aCents: null, afterLabor35aCents: null },
    ],
    notices: [], errors: [], confirm: [], token: 't',
  }
  const lines = previewLines(p)
  // Das Jahr der neuen Position steht dabei: Es kann vom gewählten abweichen (Schlussdurchsicht, I1).
  expect(lines[0]).toMatch(/^Neu für 2025: „Restmüll“ \(Müllabfuhr\) 700,00\s€$/)
  expect(lines[1]).toMatch(/^„Gartenpflege 2025“: 1\.500,00\s€ → 1\.450,00\s€; §35a-Lohn 1\.000,00\s€ → keiner$/)
  expect(lines[2]).toMatch(/^„Wasser 2025“ bleibt bei 1\.500,00\s€$/)
})

// Gegenprüfung von PR #1025 (#985): Bei abweichendem Rhythmus nennt die Vorschau je Position den Zeitraum, und zieht eine
// Verknüpfung den Beleg in den gewählten Zeitraum, gelten Zeitraum und Umsatzsteuer der Vorschau, nicht die der Ansicht.
it('Vorschau mit Zeitraum (#985, Gegenprüfung): Positionen nennen den Zeitraum, das Ziel der Vorschau geht der Ansicht vor', () => {
  const p: BookingPreview = {
    items: [
      { costItemId: null, lines: [1], description: 'Straßenreinigung', category: 'Straßenreinigung', year: 2025, periodLabel: '01.01.–30.06.2025', beforeCents: null, afterCents: 9000, beforeLabor35aCents: null, afterLabor35aCents: null },
      { costItemId: 'rw', lines: [0], description: 'Wasser', category: 'Wasser/Abwasser', year: 2025, periodLabel: '01.01.–30.06.2025', beforeCents: 30000, afterCents: 32000, beforeLabor35aCents: null, afterLabor35aCents: null },
    ],
    notices: [], errors: [], confirm: [], token: 't', targetPeriod: periodKey('2025-01'), targetLabel: '01.01.–30.06.2025', inputVatApplies: true,
  }
  const lines = previewLines(p)
  expect(lines[0]).toMatch(/^Neu für 01\.01\.–30\.06\.2025: „Straßenreinigung“/)
  expect(lines[1]).toMatch(/^„Wasser“ \(01\.01\.–30\.06\.2025\): 300,00\s€ → 320,00\s€$/)
  const view = { targetPeriod: periodKey('2025-07'), targetLabel: '2025/2026', inputVatApplies: undefined }
  expect(bookingTarget(view, p)).toEqual({ targetPeriod: '2025-01', targetLabel: '01.01.–30.06.2025', inputVatApplies: true })
  expect(bookingTarget(view, { ...p, targetPeriod: undefined, targetLabel: undefined, inputVatApplies: undefined })).toEqual(view)
  expect(bookingTarget(view, null)).toEqual(view)
})

// #1315: Die Position steht auf der Seite Kosten in dem Zeitraum, in dem ihre Heizperiode endet, nicht im Jahr ihres Beginns.
it('eine neue Heizposition nennt ihre Heizperiode und wo sie steht', () => {
  const item = { costItemId: null, lines: [0], description: 'Gas', category: 'Heizung und Warmwasser', year: 2025, heatingPeriodLabel: '2024/2025', beforeCents: null, afterCents: 90000, beforeLabor35aCents: null, afterLabor35aCents: null }
  const lines = (patch: { periodLabel?: string }) => previewLines({ items: [{ ...item, ...patch }], notices: [], errors: [], confirm: [], token: 't' })
  expect(lines({})).toEqual(['Neu für die Heizperiode 2024/2025 (auf der Seite Kosten unter 2025): „Gas“ (Heizung und Warmwasser) 900,00\u00a0€'])
  expect(lines({ periodLabel: '2025/2026' })[0]).toMatch(/^Neu für die Heizperiode 2024\/2025 \(auf der Seite Kosten unter 2025\/2026\): /)
})

describe('Antwort der Buchung lesen, ohne sie zu behaupten', () => {
  afterEach(() => vi.unstubAllGlobals())
  const reply = (status: number, data: unknown) =>
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } }))

  it('Gestaltprüfungen: Vorschau und Auswertung werden an ihren Feldern erkannt', () => {
    expect(isPreview(PREVIEW)).toBe(true)
    expect(isPreview({ ...PREVIEW, token: 1 })).toBe(false)
    expect(isPreview({ items: [] })).toBe(false)
    expect(isPreview(null)).toBe(false)
    expect(isAssessment(view([line(0)]))).toBe(true)
    expect(isAssessment({ id: 'a1', lines: 'keine' })).toBe(false)
    expect(isAssessment(PREVIEW)).toBe(false)
  })

  it('409 mit Auswertung ist ein Widerspruch, 409 mit Vorschau veraltet, 400 mit Vorschau abgelehnt', async () => {
    reply(409, { error: 'Anders gebucht.', assessment: view([line(0)]) })
    expect(await bookDecisions('a1', [], 't')).toMatchObject({ kind: 'conflict', message: 'Anders gebucht.' })
    reply(409, { error: 'Veraltet.', preview: PREVIEW })
    expect(await bookDecisions('a1', [], 't')).toMatchObject({ kind: 'stale', message: 'Veraltet.', preview: PREVIEW })
    reply(400, { error: 'Fehlt.', preview: PREVIEW })
    expect(await bookDecisions('a1', [], 't')).toMatchObject({ kind: 'refused', message: 'Fehlt.' })
  })

  it('eine Ablehnung, deren Rumpf nicht die erwartete Gestalt hat, wird als Fehler weitergegeben', async () => {
    reply(409, { error: 'Etwas anderes.', preview: { items: 'kaputt' }, assessment: { id: 'a1' } })
    await expect(bookDecisions('a1', [], 't')).rejects.toThrow('Etwas anderes.')
    reply(200, { changed: true, assessment: { id: 'a1' }, preview: PREVIEW })
    await expect(bookDecisions('a1', [], 't')).rejects.toThrow(/unlesbar/)
  })
})

// #490: „N offen“ trägt im Eingang wie auf der Seite Kosten die Farbe der schlechtesten offenen Ampel.
it('openBadgeClass: rot vor gelb vor grün, nur offene Zeilen zählen', () => {
  const line = (state: 'open' | 'created', level: 'gruen' | 'gelb' | 'rot') => ({ state, suggestion: { level } }) as never
  expect(openBadgeClass({ lines: [line('open', 'gruen'), line('open', 'gelb')] })).toBe('badge amber')
  expect(openBadgeClass({ lines: [line('open', 'gelb'), line('open', 'rot')] })).toBe('badge red')
  expect(openBadgeClass({ lines: [line('created', 'rot'), line('open', 'gruen')] })).toBe('badge green')
})

// Durchsicht zu #795, S2: „Alle grünen übernehmen“ bucht den Vorschlag des Servers. Wer eine grüne Zeile geändert hat
// (Schlüssel „nach Verbrauch“, Betrag, verworfen), dessen Eingabe gölte dort nicht; die Auswertung wird zurückgehalten.
describe('grüne Zeilen mit Änderung in der Tabelle (#795)', () => {
  it('unverändert zählt nichts, geänderter Schlüssel, Betrag oder Aktion zählt', () => {
    const v = view([line(0), line(1, { suggestion: suggestion({ level: 'gelb' }) })])
    const rows = initialRows(v)
    expect(editedGreenLines(v, rows)).toEqual([])
    const row = rows[0] ?? assert.fail('keine Zeile')
    expect(editedGreenLines(v, { ...rows, 0: { ...row, key: 'meter', allocation: { key: 'meter', meterType: 'kaltwasser', directUnitId: null, customShares: null, participantUnitIds: null, externalBasis: null } } })).toEqual([0])
    expect(editedGreenLines(v, { ...rows, 0: { ...row, amount: '650,00' } })).toEqual([0])
    expect(editedGreenLines(v, { ...rows, 0: { ...row, action: 'dismiss' } })).toEqual([0])
    // Eine gelbe Zeile bucht „Alle grünen“ ohnehin nicht.
    const yellow = rows[1] ?? assert.fail('keine Zeile')
    expect(editedGreenLines(v, { ...rows, 1: { ...yellow, key: 'area' } })).toEqual([])
  })
})

// Enthaltene Umsatzsteuer aus der E-Rechnung in der kompakten Maske (#316, Spezifikation Stellen 14, 15): nur im Objekt
// mit Mieter mit Umsatzsteuer, und nur zum gelesenen Betrag.
describe('lineVatNote', () => {
  const vatLine = line(0, {
    amountCents: 238000, inputVatCents: 38000, inputVatByRate: [{ rate: 19, included: false, netCents: 200000, vatCents: 38000 }],
    suggestion: suggestion({ fields: { ...suggestion().fields, amountCents: 238000 } }),
  })
  it('nennt die Steuer der E-Rechnung zum gelesenen Betrag', () => {
    const v = { ...view([vatLine]), inputVatApplies: true }
    expect(lineVatNote(v, vatLine, initialRow(vatLine))).toBe(`darin ${fmtEuro(38000)} Umsatzsteuer (E-Rechnung)`)
  })
  it('sagt, dass ein berichtigter Betrag ohne Steuer gebucht wird', () => {
    const v = { ...view([vatLine]), inputVatApplies: true }
    expect(lineVatNote(v, vatLine, { ...initialRow(vatLine), amount: '2.400,00' })).toBe(`Umsatzsteuer der E-Rechnung gilt nur für ${fmtEuro(238000)}; tragen Sie sie im Formular der Position ein.`)
  })
  it('kommt die Zeile in einen anderen Zeitraum als der Beleg, zählt ihr eigener (#1033)', () => {
    const own = { ...vatLine, inputVatApplies: false }
    expect(lineVatNote({ ...view([own]), inputVatApplies: true }, own, initialRow(own))).toBeNull()
    expect(lineVatNote({ ...view([own]), inputVatApplies: false }, { ...own, inputVatApplies: true }, initialRow(own))).not.toBeNull()
  })
  it('ohne Mieter mit Umsatzsteuer oder ohne Angabe: nichts', () => {
    expect(lineVatNote(view([vatLine]), vatLine, initialRow(vatLine))).toBeNull()
    const plain = line(1, { amountCents: 238000 })
    expect(lineVatNote({ ...view([plain]), inputVatApplies: true }, plain, initialRow(plain))).toBeNull()
  })
})

// #932: Nicht umlagefähige Kosten schon beim Buchen einer Wohnung zuordnen („Betrifft (für die Steuer)“, #163).
describe('Wohnung beim Buchen (#932)', () => {
  const unit = (id: string, name: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'objekt-1', name, areaM2: 50, participates: true, ...extra })
  const UNITS = [unit('w1', 'Wohnung 1'), unit('z2', 'Zimmer 2', { parentUnitId: 'w1' }), unit('w2', 'Wohnung 2'), unit('z1', 'Zimmer 1', { parentUnitId: 'w1' }), unit('f', 'Fremd', { propertyId: 'objekt-2' })]

  it('zur Wahl: ganzes Gebäude, die Einheiten des Objekts der Auswertung, Zimmer unter ihrer Wohnung, und immer die gespeicherte', () => {
    expect(taxUnitChoices(UNITS, 'objekt-1', '')).toEqual([
      { value: '', label: 'das ganze Gebäude (nach Fläche)' },
      { value: 'w1', label: 'Wohnung 1' },
      { value: 'z2', label: 'Zimmer 2 (Zimmer in Wohnung 1)' },
      { value: 'z1', label: 'Zimmer 1 (Zimmer in Wohnung 1)' },
      { value: 'w2', label: 'Wohnung 2' },
    ])
    // Ohne Einheiten im Objekt gibt es nichts zu wählen: kein Feld.
    expect(taxUnitChoices(UNITS, 'objekt-3', '')).toEqual([])
    expect(taxUnitChoices(UNITS, null, '')).toEqual([])
    // Gewählt und dann gelöscht oder aus einem anderen Objekt: steht da, damit Anzeige und Gesendetes gleich sind.
    expect(taxUnitChoices(UNITS, 'objekt-1', 'f').at(-1)).toEqual({ value: 'f', label: 'Einheit nicht im Objekt' })
  })

  // Durchsicht K1: Auch ohne Einheiten im Objekt steht eine gewählte da, sonst ginge ein unsichtbarer Wert hinaus.
  it('ohne Einheiten im Objekt, aber mit Wahl: Feld mit Vorgabe und der gewählten Einheit', () => {
    expect(taxUnitChoices(UNITS, 'objekt-3', 'w1')).toEqual([
      { value: '', label: 'das ganze Gebäude (nach Fläche)' },
      { value: 'w1', label: 'Einheit nicht im Objekt' },
    ])
  })

  // Durchsicht K2, K3: dieselben Einträge wie „Betrifft (für die Steuer)“ im Kostenformular, aus einer Funktion.
  it('Wortlaut wie im Kostenformular: Vorgabe „das ganze Gebäude (nach Fläche)“, selbstgenutzte Einheiten benannt', () => {
    const units = [unit('eg', 'EG', { selfUsed: true, participates: false }), unit('og', 'OG')]
    expect(taxUnitChoices(units, 'objekt-1', '').map((o) => o.label)).toEqual(['das ganze Gebäude (nach Fläche)', 'EG (selbstgenutzt)', 'OG'])
    expect(taxUnitOptions(units, { some: true }).map((o) => o.label)).toEqual(['das ganze Gebäude (nach Fläche)', 'bestimmte Einheiten (nach Fläche)', 'EG (selbstgenutzt)', 'OG'])
    expect(taxUnitChoices(units, 'objekt-1', '')).toEqual(taxUnitOptions(units, { some: false }))
  })

  // Durchsicht K5: Zurück auf die Vorgabe gilt nicht als Änderung (sameDraft vergleicht mit dem Stand beim Öffnen).
  it('zurück auf „das ganze Gebäude“ ist derselbe Entwurf wie ohne Wahl', () => {
    const row = initialRow(line(0))
    const chosen = { ...row, ...taxUnitPatch('w1') }
    expect(sameDraft(chosen, row)).toBe(false)
    expect(sameDraft({ ...chosen, ...taxUnitPatch('') }, row)).toBe(true)
  })

  // Durchsicht K9: „Alle grünen übernehmen“ bucht den Vorschlag; eine gewählte Wohnung hält die Auswertung zurück.
  it('eine gewählte Wohnung an einer grünen Zeile gilt als geändert (editedGreenLines)', () => {
    const green = line(0, { category: 'Nicht umlagefähig', suggestion: suggestion({ fields: { ...suggestion().fields, category: 'Nicht umlagefähig' } }) })
    const v = view([green])
    const row = initialRow(green)
    expect(editedGreenLines(v, { 0: row })).toEqual([])
    expect(editedGreenLines(v, { 0: { ...row, ...taxUnitPatch('w1') } })).toEqual([0])
    expect(editedGreenLines(v, { 0: { ...row, ...taxUnitPatch('') } })).toEqual([])
  })

  it('#698 Art der Arbeitskosten: nur mit Lohnanteil, Vorschlag nach Kostenart, bei geratener Kostenart offen', () => {
    const l = line(0, { category: 'Hauswart' })
    const row: RowDraft = { ...initialRow(l), category: 'Hauswart', description: 'Hausmeister', labor35a: '' }
    expect(rowLaborKind(row, l)).toBeNull()
    expect(fieldsOf(row, l)).not.toHaveProperty('labor35aKind')
    const withLabor = { ...row, labor35a: '100,00' }
    expect(rowLaborKind(withLabor, l)).toEqual({ kind: 'dienstleistung', suggested: null })
    expect(fieldsOf(withLabor, l).labor35aKind).toBe('dienstleistung')
    // geraten: offen mit genanntem Vorschlag, nach eigener Wahl der Kostenart folgt die Art ihr
    const guessed = { ...l, categoryGuessed: true }
    expect(rowLaborKind(withLabor, guessed)).toEqual({ kind: '', suggested: 'dienstleistung' })
    expect(fieldsOf(withLabor, guessed)).not.toHaveProperty('labor35aKind')
    expect(rowLaborKind({ ...withLabor, category: 'Aufzug', description: 'Wartung' }, guessed)?.kind).toBe('handwerk')
    // die eigene Wahl gilt, auch „nicht angegeben“
    expect(rowLaborKind({ ...withLabor, labor35aKind: 'beschaeftigung' }, guessed)?.kind).toBe('beschaeftigung')
    expect(fieldsOf({ ...withLabor, labor35aKind: '' }, l)).not.toHaveProperty('labor35aKind')
  })

  it('#698 Verknüpfen: die Art zeigt und sendet die Zeile nur für eine Position, die noch keine nennt', () => {
    const c = { id: 'k', description: 'Hauswart', amountCents: 100, invoiceFile: null, key: 'area' as const, formOnly: false }
    const at = (laborKindOpen?: true) => line(0, { category: 'Hauswart', suggestion: suggestion({ candidates: [{ ...c, ...(laborKindOpen ? { laborKindOpen } : {}) }] }) })
    const row = (l: AssessmentLine): RowDraft => ({ ...initialRow(l), action: 'link:k', category: 'Hauswart', description: 'Hausmeister', labor35a: '100,00' })
    expect(shownLaborKind(row(at(true)), at(true))).toEqual({ kind: 'dienstleistung', suggested: null })
    expect(decisionsOf(view([at(true)]), { 0: row(at(true)) })[0]).toMatchObject({ action: 'link', labor35aKind: 'dienstleistung' })
    expect(shownLaborKind(row(at()), at())).toBeNull()
    expect(decisionsOf(view([at()]), { 0: row(at()) })[0]).not.toHaveProperty('labor35aKind')
    expect(shownLaborKind({ ...row(at(true)), action: 'dismiss' }, at(true))).toBeNull()
  })

  it('#698 Dienstleistung und Handwerk in einer Rechnung: gemischt nur, wenn beide einen Lohnanteil haben', () => {
    const l = (idx: number, description: string, cents: number | null) => line(idx, { suggestion: suggestion({ fields: { ...suggestion().fields, category: 'Sonstige Betriebskosten', description, labor35aCents: cents } }) })
    expect(combineMixedLabor(view([l(0, 'Hausmeister', 100), l(1, 'Dachrinnenreinigung', 100)]))).toBe(true)
    expect(combineMixedLabor(view([l(0, 'Hausmeister', 100), l(1, 'Dachrinnenreinigung', null)]))).toBe(false)
    expect(combineMixedLabor(view([l(0, 'Hausmeister', 100), l(1, 'Diverses', 100)]))).toBe(false)
  })

  it('#698 eine Position aus vielen Zeilen: die gemeinsame Art, bei verschiedenen offen, ohne Lohnanteil keine', () => {
    const labor = (idx: number, cents: number | null, kind?: 'handwerk' | 'dienstleistung') =>
      line(idx, { labor35aCents: cents, suggestion: suggestion({ fields: { ...suggestion().fields, labor35aCents: cents, ...(kind ? { labor35aKind: kind } : {}) } }) })
    const draft: CombineDraft = { category: 'Hauswart', description: 'X', labor: true }
    const key = { key: 'area' as const, allocation: null }
    const fields = (v: AssessmentView, d: CombineDraft) => { const [f] = combineDecision(v, d, key); return f?.action === 'create' ? f.fields : assert.fail() }
    // Der Lohn steht erst an der zweiten Zeile: Die Art geht trotzdem mit der ersten an die neue Position.
    expect(fields(view([labor(0, null), labor(1, 5000, 'handwerk')]), draft).labor35aKind).toBe('handwerk')
    const mixed = view([labor(0, 100, 'dienstleistung'), labor(1, 5000, 'handwerk')])
    expect(fields(mixed, draft)).not.toHaveProperty('labor35aKind')
    expect(fields(mixed, { ...draft, labor35aKind: 'handwerk' }).labor35aKind).toBe('handwerk')
    expect(fields(mixed, { ...draft, labor35aKind: 'handwerk', labor: false })).not.toHaveProperty('labor35aKind')
  })

  it('gesendet wird die Wohnung nur bei „Nicht umlagefähig“ und der Entnahme aus der Rücklage; ohne Wahl wie bisher', () => {
    const row = initialRow(line(0))
    expect(fieldsOf(row, line(0))).not.toHaveProperty('taxUnitId')
    expect(fieldsOf({ ...row, category: 'Nicht umlagefähig', taxUnitId: 'w1' }, line(0)).taxUnitId).toBe('w1')
    expect(fieldsOf({ ...row, category: 'Entnahme Erhaltungsrücklage', taxUnitId: 'w1' }, line(0)).taxUnitId).toBe('w1')
    expect(fieldsOf({ ...row, category: 'Nicht umlagefähig', taxUnitId: '' }, line(0))).not.toHaveProperty('taxUnitId')
    expect(fieldsOf({ ...row, category: 'Wasser/Abwasser', taxUnitId: 'w1' }, line(0))).not.toHaveProperty('taxUnitId')
    expect(fieldsOf({ ...row, category: 'Zuführung Erhaltungsrücklage', taxUnitId: 'w1' }, line(0))).not.toHaveProperty('taxUnitId')
  })

  it('„Alle Zeilen als eine Position“: die gewählte Wohnung geht mit der ersten Zeile, ohne Wahl nicht', () => {
    const v = view([line(0, { amountCents: 20000 }), line(1, { amountCents: 10000 })])
    const draft: CombineDraft = { category: 'Nicht umlagefähig', description: 'Bad', labor: false }
    expect(combineDecision(v, { ...draft, taxUnitId: 'w1' }, { key: 'area', allocation: null })[0]).toMatchObject({ fields: { taxUnitId: 'w1' } })
    expect(combineDecision(v, draft, { key: 'area', allocation: null })[0]).not.toHaveProperty('fields.taxUnitId')
    expect(combineDecision(v, { ...draft, category: 'Wasser/Abwasser', taxUnitId: 'w1' }, { key: 'area', allocation: null })[0]).not.toHaveProperty('fields.taxUnitId')
  })
})

it('die Rückfrage vor dem Buchen heißt nach dem, was gefragt wird (#1033)', () => {
  const q = (...topics: ('duplicate' | 'taxYear' | 'replace' | undefined)[]) => confirmTitle(topics.map((topic) => ({ idx: 0, message: 'x', ...(topic ? { topic } : {}) })))
  expect(q('duplicate', 'duplicate')).toBe('Schon erfasst?')
  expect(confirmTitle([{ idx: 0, message: 'x', topic: 'replace', besides: 'g' }])).toBe('Betrag ersetzen oder zusätzlich anlegen?')
  // Beim Lösen und in einer abgeschlossenen Heizkostenabrechnung gibt es kein „zusätzlich“
  expect(q('replace')).toBe('Betrag ersetzen?')
  expect(withConfirmed([{ idx: 0, action: 'release' }, { idx: 1, action: 'release' }], [0])).toEqual([{ idx: 0, action: 'release', despiteCandidates: true }, { idx: 1, action: 'release' }])
  expect(q('taxYear')).toBe('In einem anderen Steuerjahr?')
  expect(q('duplicate', 'taxYear')).toBe('So buchen?')
  expect(q(undefined)).toBe('So buchen?')
})
