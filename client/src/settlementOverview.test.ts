// Die Ordnung der Seite Abrechnung: „Zu prüfen“, die Tabelle je Mieter und das Blättern in der Vorschau, ohne DOM.
import { expect, test } from 'vitest'
import type { NotSettled, Notice, Statement } from './types'
import { withheldLetterNote, alreadyAppliesNote, announcedAdjustment, checkList, checkZones, endsBeforeNote, hintSummary, isQuietHint, neighbors, noticeHeadline, prepaymentBasisNote, resultText, tenantResult, tenantRows, carryNote, notePlain, type NotePart } from './settlementOverview'
import { DEFAULT_LETTER_TEXTS, buildLetter, type LetterFacts } from '../../shared/letter.ts'
import samplesRaw from './testing/noticeSamples.json?raw'

// Echte Texte der Berechnung je Code (noticeText.test.ts erzeugt und pflegt sie).
const samples = JSON.parse(samplesRaw) as { code: string, text: string }[]
const sample = (code: string): string => samples.find((x) => x.code === code)?.text ?? expect.fail(`kein Beispiel für ${code}`)

const n = (level: Notice['level'], title: string, text = `${title}.`): Notice => ({ code: `c.${title}`, level, title, text })

test('Zu prüfen: Fehler, Warnungen und Hinweise getrennt, Info zählt zu den Hinweisen, Reihenfolge bleibt', () => {
  const list = checkList([n('warning', 'W1'), n('error', 'F1'), n('hint', 'H1'), n('info', 'I1'), n('warning', 'W2'), n('error', 'F2')])
  expect(list.errors.map((x) => x.title)).toEqual(['F1', 'F2'])
  expect(list.warnings.map((x) => x.title)).toEqual(['W1', 'W2'])
  expect(list.hints).toEqual([])
  expect(list.quiet.map((x) => x.title)).toEqual(['H1', 'I1'])
  expect(checkList([])).toEqual({ errors: [], warnings: [], hints: [], quiet: [] })
})

// Durchsicht M1: In die zugeklappte Zeile kommen nur Hinweise ohne Betrag, Prozentzahl, Kürzung und Aufforderung,
// erkannt wie in noticeText.ts. co2.fuel-unknown (Stufe hint) nennt 3 % und die Beträge je Mieter: Er bleibt offen.
test('ein Hinweis mit Kürzung, Betrag oder Aufforderung bleibt offen, nur stille Hinweise werden zusammengefasst', () => {
  const loud: Notice = { code: 'co2.fuel-unknown', level: 'hint', title: 'Brennstoff unbekannt', text: sample('co2.fuel-unknown') }
  const quiet: Notice = { code: 'basis.vacancy-persons', level: 'hint', title: 'Leerstand', text: 'Die leere Wohnung zählt mit einer Person je Tag. Das ist eine Auslegung von Mietfuchs.' }
  expect(isQuietHint(loud)).toBe(false)
  expect(isQuietHint(quiet)).toBe(true)
  expect(isQuietHint({ ...quiet, text: 'Bitte prüfen Sie die Fläche.' })).toBe(false)
  expect(isQuietHint({ ...quiet, text: 'Der Anteil beträgt 12 %.' })).toBe(false)
  const list = checkList([loud, quiet])
  expect(list.hints).toEqual([loud])
  expect(list.quiet).toEqual([quiet])
})

test('Hinweise zusammengefasst: Zahl und Titel, gleiche Titel einmal, nach drei Titeln „…“', () => {
  expect(hintSummary([n('hint', 'Leerstand')])).toBe('1 Hinweis (Leerstand)')
  expect(hintSummary([n('hint', 'A'), n('hint', 'B'), n('hint', 'A')])).toBe('3 Hinweise (A, B)')
  expect(hintSummary([n('hint', 'A'), n('hint', 'B'), n('hint', 'C'), n('hint', 'D')])).toBe('4 Hinweise (A, B, C, …)')
  // Ohne Titel (abgeschlossen vor #112) steht der Anfang des Textes.
  expect(hintSummary([{ code: 'legacy', level: 'hint', title: '', text: 'Erster Satz. Zweiter Satz.' }])).toBe('1 Hinweis (Erster Satz.)')
})

test('Kopf eines Hinweises: der Titel, sonst der erste Satz, gekürzt', () => {
  expect(noticeHeadline(n('warning', 'Titel', 'Text.'))).toBe('Titel')
  expect(noticeHeadline({ code: 'legacy', level: 'warning', title: '', text: 'Kurz. Danach mehr.' })).toBe('Kurz.')
  const long = noticeHeadline({ code: 'legacy', level: 'warning', title: '', text: 'x'.repeat(200) })
  expect(long.length).toBeLessThanOrEqual(121)
  expect(long.endsWith('…')).toBe(true)
  // Abkürzungen beenden keinen Satz.
  expect(noticeHeadline({ code: 'legacy', level: 'warning', title: '', text: 'Nach § 556 Abs. 3 BGB gilt das. Weiter.' })).toBe('Nach § 556 Abs. 3 BGB gilt das.')
})

const st = (over: Partial<Statement>): Statement => ({
  tenancyId: 't', unitId: 'u', tenantName: 'Anna', unitName: 'EG', persons: 1, days: 365, personDays: 365,
  periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 100000, total35aCents: 0,
  prepaymentCents: 90000, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: -10000, ...over,
})

test('Ergebnis in Worten: Nachzahlung, Guthaben, ausgeglichen', () => {
  expect(resultText(-14054)).toMatch(/^Nachzahlung 140,54\s€$/)
  expect(resultText(2500)).toMatch(/^Guthaben 25,00\s€$/)
  expect(resultText(0)).toBe('ausgeglichen')
})

test('Tabelle je Mieter: erst die Abrechnungen, dann die ohne, mit Grund', () => {
  const notSettled: NotSettled[] = [
    { tenancyId: 'p', tenantName: 'Paul', unitName: 'Garage', costModel: 'flatRate', heatingModel: 'settlement' },
    { tenancyId: 'k', tenantName: 'Kai', unitName: 'DG', costModel: 'settlement', heatingModel: 'settlement', usageConflict: { prepaymentCents: 0 } },
  ]
  const rows = tenantRows({ statements: [st({ tenancyId: 'a' }), st({ tenancyId: 'b', tenantName: 'Ben', unitName: 'OG', balanceCents: 500, days: 184, periodStart: '2025-07-01' })], notSettled })
  expect(rows.map((r) => r.tenancyId)).toEqual(['a', 'b', 'p', 'k'])
  const [a, b, p, k] = rows
  expect(a).toMatchObject({ settled: true, tenantName: 'Anna', unitName: 'EG', period: '01.01.2025 – 31.12.2025', days: 365, costsCents: 100000, prepaymentCents: 90000, balanceCents: -10000 })
  expect(b).toMatchObject({ settled: true, period: '01.07.2025 – 31.12.2025', days: 184 })
  expect(p).toMatchObject({ settled: false, tenantName: 'Paul', unitName: 'Garage', reason: 'Betriebskosten als Pauschale' })
  expect(k?.settled).toBe(false)
  expect(k && !k.settled ? k.reason : '').toMatch(/nicht vermietet/)
  // Ohne Liste der Mietverhältnisse ohne Abrechnung (älterer Stand)
  expect(tenantRows({ statements: [] })).toEqual([])
})

test('Blättern in der Vorschau: voriger und nächster, an den Enden keiner', () => {
  const ids = ['a', 'b', 'c']
  expect(neighbors(ids, 'a')).toEqual({ prev: null, next: 'b', index: 0, count: 3 })
  expect(neighbors(ids, 'b')).toEqual({ prev: 'a', next: 'c', index: 1, count: 3 })
  expect(neighbors(ids, 'c')).toEqual({ prev: 'b', next: null, index: 2, count: 3 })
  expect(neighbors(ids, 'x')).toEqual({ prev: null, next: null, index: -1, count: 3 })
})

// Systemprüfung: Der Brief kündigt in der Voreinstellung eine neue Vorauszahlung an; die Übersicht sagte es vor dem Abschluss nicht.
const plainText = (t: string | null) => (t ?? '').replace(/[\u00a0\u202f]/g, ' ')
const letterFacts: LetterFacts = {
  tenantName: 'Erika', unitName: 'EG', propertyName: 'Haus', title: 'Nebenkostenabrechnung 2025', periodStart: '2025-01-01', periodEnd: '2025-12-31',
  totalShareCents: 130800, prepaymentCents: 144000, balanceCents: 13200, paymentDeadlineDays: 30, iban: '', landlordName: 'Max',
  prepaymentKind: 'monatliche Nebenkostenvorauszahlung', prepaymentBeforeCents: 12000, basis: 'ein Zwölftel Ihrer Jahreskosten, gerundet',
}
test('Übersicht: was der Brief an neuer Vorauszahlung ankündigt, mit Betrag und Monat', () => {
  const built = (mode: 'none' | 'suggestion' | 'custom', cents: number | null = null) =>
    buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: letterFacts, adjustment: { mode, cents }, suggestedCents: 10900, from: '2027-01' })
  expect(plainText(announcedAdjustment(built('suggestion'), 13200))).toBe('Brief kündigt an: Vorauszahlung 109,00 € ab Januar 2027')
  expect(plainText(announcedAdjustment(built('custom', 11500), 13200))).toBe('Brief kündigt an: Vorauszahlung 115,00 € ab Januar 2027')
  expect(announcedAdjustment(built('none'), 13200)).toBeNull()
  expect(announcedAdjustment(null, 13200)).toBeNull()
  // Ein leerer Baustein wird nicht gedruckt: Dann kündigt der Brief nichts an.
  expect(announcedAdjustment({ ...built('suggestion'), texts: { ...built('suggestion').texts, adjustSuggestion: '' } }, 13200)).toBeNull()
  // Vor #317 eingefroren: ohne Monat.
  expect(plainText(announcedAdjustment({ ...built('suggestion'), adjustment: { mode: 'suggestion', newCents: 10900 } }, 13200))).toBe('Brief kündigt an: Vorauszahlung 109,00 €')
})

// Systemprüfung: Ohne Mietkonto steht das Soll als „geleistet“ in der Abrechnung, und nur ein geführtes Mietkonto warnt.
test('Übersicht: ein Satz sagt, dass die Vorauszahlungen laut Vertrag angesetzt sind, solange niemand sie angepasst hat', () => {
  const s = (over: Partial<Statement>): Pick<Statement, 'prepaymentCents' | 'prepaymentOverridden'> => ({ prepaymentCents: 120000, prepaymentOverridden: false, ...over })
  expect(prepaymentBasisNote({ statements: [s({})], closed: null })).toMatch(/laut Vertrag.*„✎ anpassen“/)
  expect(prepaymentBasisNote({ statements: [s({ prepaymentOverridden: true }), s({})], closed: null })).not.toBeNull()
  // Alle angepasst, nichts vereinbart oder abgeschlossen: kein Satz.
  expect(prepaymentBasisNote({ statements: [s({ prepaymentOverridden: true })], closed: null })).toBeNull()
  expect(prepaymentBasisNote({ statements: [s({ prepaymentCents: 0 })], closed: null })).toBeNull()
  expect(prepaymentBasisNote({ statements: [s({})], closed: { closedAt: '2026-02-01T10:00:00Z', sentAt: null } })).toBeNull()
})

// Durchsicht (S1): Ein Betrag gleich der Staffel fällt aus dem Brief; die Übersicht sagt es, statt nichts zu zeigen.
test('Übersicht: der gewählte Betrag gilt schon, der Brief kündigt nichts an', () => {
  const none = { adjustment: { mode: 'custom' as const, newCents: null, from: null } }
  expect(plainText(alreadyAppliesNote(none, 12000, 12000))).toBe('Brief kündigt keine Anpassung an: 120,00 € gelten schon')
  expect(alreadyAppliesNote(none, 11500, 12000)).toBeNull()
  expect(alreadyAppliesNote(none, null, 12000)).toBeNull()
  expect(alreadyAppliesNote(none, 12000, null)).toBeNull()
  // Wird angekündigt oder ist „keine Anpassung“ gewählt, steht der Satz nicht.
  expect(alreadyAppliesNote({ adjustment: { mode: 'custom', newCents: 12000, from: '2027-01' } }, 12000, 12000)).toBeNull()
  expect(alreadyAppliesNote({ adjustment: { mode: 'none', newCents: null, from: null } }, 12000, 12000)).toBeNull()
  expect(alreadyAppliesNote(null, 12000, 12000)).toBeNull()
})

// #704 Teil 2: Bei aufgeteilter Vorauszahlung nennt die Übersicht auch den Teil für die Heizung.
test('#704: Übersicht nennt bei zwei Staffeln den Teil für die Heizung', () => {
  const split = buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: { ...letterFacts, heatingBeforeCents: 5000 }, adjustment: { mode: 'suggestion', cents: null }, suggestedCents: 10900, from: '2027-01', split: { suggestedHeatingCents: 4500, currentHeatingCents: 5000 } })
  expect(plainText(announcedAdjustment(split, 13200))).toBe('Brief kündigt an: Vorauszahlung 109,00 € ab Januar 2027, davon Heizung 45,00 €')
})

// #712: Der Teil heißt in der Übersicht, wie das Schreiben ihn nennt; die Angabe steht am Schreiben und bleibt nach dem Abschluss.
test('#712: Übersicht nennt den zweiten Teil mit Wasser/Abwasser, wenn das Schreiben ihn so führt', () => {
  const split = buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: { ...letterFacts, heatingBeforeCents: 5000, secondPrepaymentCoversWater: true }, adjustment: { mode: 'suggestion', cents: null }, suggestedCents: 10900, from: '2027-01', split: { suggestedHeatingCents: 6500, currentHeatingCents: 5000 } })
  expect(split.adjustment.coversWater).toBe(true)
  expect(plainText(announcedAdjustment(split, 13200))).toBe('Brief kündigt an: Vorauszahlung 109,00 € ab Januar 2027, davon Heizung, Warmwasser und Wasser/Abwasser 65,00 €')
})

// #765 Punkt 2: Fehler und Warnungen oben in „Zu prüfen“, die Hinweise unter der Übersicht. Der Sprung „Zu prüfen“ von
// außen (Cockpit, Heizkosten) landet oben, gibt es dort nichts, bei den Hinweisen.
test('checkZones: oben Fehler, Warnungen und Abweichung, unten die Hinweise; der Sprung dorthin, wo etwas steht', () => {
  const n = (level: Notice['level'], text = 'Ein Satz.'): Notice => ({ code: `c.${level}`, level, title: level, text })
  expect(checkZones(checkList([n('error'), n('hint')]), false)).toEqual({ top: true, bottom: true, jump: 'top' })
  expect(checkZones(checkList([n('hint'), n('info', 'Kürzung um 3 %.')]), false)).toEqual({ top: false, bottom: true, jump: 'bottom' })
  expect(checkZones(checkList([n('warning')]), false)).toEqual({ top: true, bottom: false, jump: 'top' })
  expect(checkZones(checkList([]), true)).toEqual({ top: true, bottom: false, jump: 'top' })
  expect(checkZones(checkList([]), false)).toEqual({ top: false, bottom: false, jump: null })
  // #1373: ein Cent aus dem Runden steht nur bei den Hinweisen
  expect(checkZones(checkList([]), false, true)).toEqual({ top: false, bottom: true, jump: 'bottom' })
})

// #762: Gewählt ist eine Anpassung, das Mietverhältnis endet aber vor ihrem Monat: Die Zeile sagt, warum der Brief nichts
// ankündigt.
test('#762: die Zeile nennt das Ende vor dem Monat der Anpassung', () => {
  const none = { adjustment: { mode: 'custom' as const, newCents: null, from: null } }
  expect(plainText(endsBeforeNote(none, 6000, '2026-04-30', '2026-05'))).toBe('Brief kündigt keine Anpassung an: Mietverhältnis endet am 30.04.2026, vor Mai 2026')
  expect(endsBeforeNote(none, 6000, '2026-05-01', '2026-05')).toBeNull()
  expect(endsBeforeNote(none, 6000, null, '2026-05')).toBeNull()
  // Ohne gewählten Betrag (kein Vorschlag nach dem Auszug) oder bei „keine Anpassung“ kein Satz.
  expect(endsBeforeNote(none, null, '2026-04-30', '2026-05')).toBeNull()
  expect(endsBeforeNote({ adjustment: { mode: 'none', newCents: null, from: null } }, 6000, '2026-04-30', '2026-05')).toBeNull()
})

// #760 Punkt 1: Mit nicht verteilten Kosten steht das Ergebnis der Tabelle je Mieter als unvollständig da.
test('Ergebnis in der Tabelle je Mieter: unvollständig mit dem Betrag, der nicht verteilt ist (#760)', () => {
  const u = { cents: 372000, items: ['Heizöl', 'Wartung'], errors: [] }
  const plain = (s: string | null) => (s ?? '').replace(/[  ]/g, ' ')
  const r = tenantResult(240000, u)
  expect(r.main).toBe('unvollständig')
  expect(plain(r.note)).toBe('3.720,00 € nicht verteilt („Heizöl“, „Wartung“); vorläufig Guthaben 2.400,00 €')
  expect(tenantResult(240000, null)).toEqual({ main: resultText(240000), note: null })
})

// #760 Punkt 2: Mit Übertrag aus Vorrat oder Abgrenzung nennt die Kachel „Gesamtkosten“ die Kosten des Zeitraums; darunter
// steht nach der Quelle, woraus sie aus den Rechnungen entstehen (Nachprüfung K-c), mit dem Begriff als eigenem Stück.
test('Kacheln mit Übertrag: Rechnungen und Übertrag nach der Quelle, Begriff verlinkt; ohne Übertrag kein Satz (#760)', () => {
  const plain = (n: NotePart[] | null) => (n ? notePlain(n).replace(/[\u00a0\u202f]/g, ' ') : n)
  const k = { totalCents: 0, tenantsCents: 0, landlordCents: 0, invoicesCents: 342000 }
  expect(plain(carryNote({ ...k, carryCents: 30000, stockCarryCents: 30000, otherCarryCents: 0 }))).toBe('Rechnungen 3.420,00 €, dazu 300,00 € aus dem Vorrat')
  expect(plain(carryNote({ ...k, carryCents: -60000, stockCarryCents: -60000, otherCarryCents: 0 }))).toBe('Rechnungen 3.420,00 €, davon 600,00 € in den Vorrat')
  expect(plain(carryNote({ ...k, invoicesCents: 120000, carryCents: -50035, stockCarryCents: 0, otherCarryCents: -50035 }))).toBe('Rechnungen 1.200,00 €, davon 500,35 € für andere Zeiträume')
  expect(plain(carryNote({ ...k, carryCents: 40000, stockCarryCents: 30000, otherCarryCents: 10000 }))).toBe('Rechnungen 3.420,00 €, dazu 300,00 € aus dem Vorrat und 100,00 € aus Rechnungen anderer Zeiträume')
  expect(plain(carryNote({ ...k, invoicesCents: 540000, carryCents: -70070, stockCarryCents: 30000, otherCarryCents: -100070 }))).toBe('Rechnungen 5.400,00 €, dazu 300,00 € aus dem Vorrat, abzüglich 1.000,70 € für andere Zeiträume')
  expect(plain(carryNote({ ...k, carryCents: 40000, stockCarryCents: -60000, otherCarryCents: 100000 }))).toBe('Rechnungen 3.420,00 €, davon 600,00 € in den Vorrat, dazu 1.000,00 € aus Rechnungen anderer Zeiträume')
  expect(plain(carryNote({ ...k, carryCents: -70000, stockCarryCents: -60000, otherCarryCents: -10000 }))).toBe('Rechnungen 3.420,00 €, davon 600,00 € in den Vorrat und 100,00 € für andere Zeiträume')
  expect(carryNote({ ...k, carryCents: 30000, stockCarryCents: 30000, otherCarryCents: 0 })?.filter((p) => typeof p !== 'string')).toEqual([{ term: 'fuelStock', text: 'Vorrat' }])
  expect(carryNote({ ...k, carryCents: 0, stockCarryCents: 0, otherCarryCents: 0 })).toBeNull()
})

// #760 (Durchsicht A3): Ist der Brief vorläufig, kündigt er keine Anpassung an; die Tabelle je Mieter sagt es auch nicht.
test('Tabelle je Mieter: kein „Brief kündigt an“, solange der Brief vorläufig ist (#760)', () => {
  const u = { cents: 372000, items: ['Heizöl'], errors: [] }
  const letter = buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: letterFacts, adjustment: { mode: 'suggestion', cents: null }, suggestedCents: 10900, from: '2027-01' })
  expect(announcedAdjustment(letter, 13200)).not.toBeNull()
  expect(announcedAdjustment(letter, 13200, u)).toBeNull()
  expect(alreadyAppliesNote({ adjustment: { mode: 'suggestion', newCents: null } }, 1000, 1000)).not.toBeNull()
  expect(alreadyAppliesNote({ adjustment: { mode: 'suggestion', newCents: null } }, 1000, 1000, u)).toBeNull()
})

// #760 mit #762: Ist der Brief vorläufig (nicht verteilte Kosten), kündigt er nichts an; die Zeile nennt dann weder den
// Auszug noch „gilt schon“ als Grund, sondern nur „unvollständig“ beim Ergebnis.
test('Vorläufiger Brief: kein Vermerk zum Auszug und kein „gilt schon“ (#760, #762)', () => {
  const u = { cents: 50000, items: ['Nur EG'], errors: [] }
  const none = { adjustment: { mode: 'custom' as const, newCents: null, from: null } }
  expect(endsBeforeNote(none, 6000, '2026-04-30', '2026-05')).not.toBeNull()
  expect(endsBeforeNote(none, 6000, '2026-04-30', '2026-05', u)).toBeNull()
  expect(alreadyAppliesNote({ adjustment: { mode: 'suggestion', newCents: null } }, 1000, 1000, u)).toBeNull()
})

// #316, S1-6b: Ein Mieter mit Umsatzsteuer trägt `charge.costsCents` (brutto samt Steuer); Kosten, Vorauszahlung und Ergebnis
// der Tabelle gehen so auf. Ohne Steuer unverändert `totalShareCents`.
test('USt: Tabelle je Mieter nennt beim Laden die Kosten samt Umsatzsteuer, bei der Wohnung wie bisher', () => {
  const charge = {
    costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
    prepayment: { grossCents: 285600, netCents: 240000, vatCents: 45600, invoiced: true, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: 11900, netCents: 10000, vatCents: 1900 },
  }
  const rows = tenantRows({ statements: [st({ tenancyId: 'l', totalShareCents: 250400, prepaymentCents: 285600, balanceCents: 11900, charge }), st({ tenancyId: 'w', totalShareCents: 120000 })] })
  expect(rows.map((r) => r.settled && r.costsCents)).toEqual([273700, 120000])
})

test('USt: Brief kündigt netto an: „192,00 € zuzüglich Umsatzsteuer“', () => {
  const l = buildLetter({ texts: DEFAULT_LETTER_TEXTS, facts: { ...letterFacts, netBasis: true }, adjustment: { mode: 'suggestion', cents: null }, suggestedCents: 19200, from: '2027-01' })
  const net = { ...l, adjustment: { ...l.adjustment, basis: 'net' as const } }
  expect(plainText(announcedAdjustment(net, 13200))).toBe('Brief kündigt an: Vorauszahlung 192,00 € zuzüglich Umsatzsteuer ab Januar 2027')
  expect(plainText(announcedAdjustment(l, 13200))).toBe('Brief kündigt an: Vorauszahlung 192,00 € ab Januar 2027')
})

// #947, Durchsicht S1: Hält die Vorgabe der Vorlage den Vorschlag zurück, sagt die Zeile der Seite Abrechnung warum.
test('#947, S1: withheldLetterNote nennt den Grund aus dem Brief, sonst nichts', () => {
  const letter = (withheld?: { reason: 'raiseBelow' | 'lowerOff', suggestedCents: number, beforeCents: number, minCents: number }) =>
    ({ adjustment: { mode: 'none' as const, newCents: null, ...(withheld ? { withheld } : {}) } })
  expect(withheldLetterNote(letter({ reason: 'raiseBelow', suggestedCents: 4300, beforeCents: 4000, minCents: 500 }))).toBe('Brief kündigt keine Anpassung an: unter der Schwelle der Vorlage')
  expect(withheldLetterNote(letter({ reason: 'lowerOff', suggestedCents: 3500, beforeCents: 4000, minCents: 0 }))).toBe('Brief kündigt keine Anpassung an: die Vorlage schlägt keine Senkungen vor')
  expect(withheldLetterNote(letter())).toBeNull()
  // #760: vorläufig kündigt der Brief ohnehin nichts an
  expect(withheldLetterNote(letter({ reason: 'lowerOff', suggestedCents: 3500, beforeCents: 4000, minCents: 0 }), { costItemIds: [], tenancyIds: [] } as never)).toBeNull()
})
