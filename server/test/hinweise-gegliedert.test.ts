// Hinweise der Berechnung in Teilen (#1014): Befund, was zu tun ist, Begründung. calc.ts setzt Marken an Satzanfänge
// (server/src/noticeParts.ts); `text` bleibt der bisherige Text, Wort für Wort.
//
// **Wo der Wächter wirkt.** Unter `node --test` wirft `makeNotice` bei jedem Hinweis, dessen Gliederung nicht stimmt
// (`noticePartsProblems`). So prüft jeder Test des Servers jeden Hinweis, den er erzeugt, und nicht nur die Auswahl hier.
// Dieser Test sichert, dass der Wächter scharf ist, und prüft ihn an roten Beispielen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NOTICE_PARTS_STRICT } from '../src/calc.ts'
import { FINDING, hasMarks, markedParts, noticePartsProblems, REASON, stripMarks, TODO } from '../src/noticeParts.ts'
import { sentences } from '../../shared/noticeText.ts'
import { actualOf, loadFixtures } from '../testing/fixtures.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotFromDb, snapshotOf, type SnapshotCostItem, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { Notice } from '../../shared/types.ts'

test('Teile: ohne Marke ist alles Befund, der Text bleibt', () => {
  assert.deepEqual(markedParts('Ein Satz. Noch einer.'), { text: 'Ein Satz. Noch einer.', finding: 'Ein Satz. Noch einer.' })
})

test('Teile: die Marken teilen an Satzanfängen, der Text bleibt wortgleich und in seiner Reihenfolge', () => {
  const marked = `Befund eins. ${REASON}Nach § 2 BetrKV gilt das. ${FINDING}Befund zwei. ${TODO}Tragen Sie es ein.`
  const p = markedParts(marked)
  assert.equal(p.text, 'Befund eins. Nach § 2 BetrKV gilt das. Befund zwei. Tragen Sie es ein.')
  assert.equal(p.finding, 'Befund eins. Befund zwei.')
  assert.equal(p.todo, 'Tragen Sie es ein.')
  assert.equal(p.reason, 'Nach § 2 BetrKV gilt das.')
  assert.equal(stripMarks(marked), p.text)
})

test('Teile: ein leerer Teil fehlt', () => {
  const p = markedParts(`Befund. ${TODO}`)
  assert.equal(p.todo, undefined)
  assert.equal(p.reason, undefined)
  assert.ok(!('todo' in p))
})

test('Wächter: eine richtig gegliederte Meldung hat keine Probleme', () => {
  assert.deepEqual(noticePartsProblems(`„Kabel“: Die Gebühren sind seit dem 01.07.2024 nicht mehr umlagefähig. ${TODO}Buchen Sie das TV-Signal bitte als „Nicht umlagefähig“. ${REASON}So steht es in § 2 Nr. 15 BetrKV n. F. (BGH VIII ZR 1/20).`), [])
})

test('Wächter: leerer Befund, Marke mitten im Satz, Fundstellen im Befund, Aufforderung im Befund', () => {
  assert.match(noticePartsProblems(`${TODO}Tragen Sie es ein.`).join('\n'), /Befund ist leer/)
  assert.match(noticePartsProblems(`Die Position ist nicht umlagefähig ${REASON}(§ 2 BetrKV).`).join('\n'), /mitten im Satz/)
  assert.match(noticePartsProblems('Befund. So entschied es der BGH (BGH VIII ZR 156/11).').join('\n'), /Begründung im Teil finding/)
  assert.match(noticePartsProblems('Befund. Tragen Sie den Wert ein.').join('\n'), /Aufforderung im Befund/)
})

test('Wächter: in der Begründung keine Aufforderung, kein Betrag, kein Datum, keine Kürzung', () => {
  assert.match(noticePartsProblems(`Befund. ${REASON}Tragen Sie den Wert ein (§ 2 BetrKV).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems(`Befund. ${REASON}Der Mieter darf um 15 % kürzen (§ 12 HeizkostenV).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems(`Befund. ${REASON}Das gilt seit dem 01.07.2024 (§ 2 BetrKV).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems(`Befund. ${REASON}Das kostet 12,00 € (§ 2 BetrKV).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems(`Befund. ${REASON}Die Frist endet am 31.12.2026 (§ 556 Abs. 3 BGB).`).join('\n'), /sichtbar bleiben/)
  // Durchsicht: Eingeklappt wird nur, was auch die frühere Regel eingeklappt hätte (`isCitationSentence`), also auch
  // keine Folge für Geld oder Pflichten und kein Datum eines Urteils.
  assert.match(noticePartsProblems(`Befund. ${REASON}Ist die Abrechnungsfrist abgelaufen, darf die neue Abrechnung keine höhere Nachforderung enthalten (§ 556 Abs. 3 Satz 3 BGB; BGH VIII ZR 115/04).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems(`Befund. ${REASON}So entschied es der BGH (BGH, Urteil vom 15.07.2009, VIII ZR 340/08, Rn. 19).`).join('\n'), /sichtbar bleiben/)
  assert.deepEqual(noticePartsProblems(`Befund. ${REASON}So entschied es der BGH (BGH VIII ZR 340/08, Rn. 19).`), [])
})

// Durchsicht #1014: Eine Aufforderung nach Satzzeichen, auch hinter einem Objekt („; diesen Teil erfassen Sie …“) oder
// groß nach dem Doppelpunkt („…: Erfassen Sie …“), bleibt sichtbar und steht in „zu tun“, auch in einem Satz mit Fundstelle.
test('Wächter: Aufforderung mitten im Satz', () => {
  assert.match(noticePartsProblems(`Befund. ${REASON}Das ist umlagefähig (§ 2 Nr. 14 BetrKV), soweit es nicht Verwaltung ist; diesen Teil erfassen Sie gesondert (BGH VIII ZR 27/07).`).join('\n'), /sichtbar bleiben/)
  assert.match(noticePartsProblems('Befund. In diesem Zeitraum steht keine Position: Erfassen Sie die Vergütung als Kostenposition.').join('\n'), /Aufforderung im Befund/)
  assert.deepEqual(noticePartsProblems(`Befund. ${TODO}Das ist umlagefähig (§ 2 Nr. 14 BetrKV), soweit es nicht Verwaltung ist; diesen Teil erfassen Sie gesondert (BGH VIII ZR 27/07).`), [])
  // Ein Relativsatz ist keine Aufforderung.
  assert.deepEqual(noticePartsProblems('Befund. Das ist der Betrag, den Sie selbst tragen.'), [])
})

test('Wächter: in „zu tun“ nur, was sich an den Vermieter richtet oder an eine Aufforderung anschließt', () => {
  assert.match(noticePartsProblems(`Befund. ${TODO}Tragen Sie es ein. Bis das geklärt ist, bucht Mietfuchs nichts.`).join('\n'), /in „zu tun“/)
  assert.deepEqual(noticePartsProblems(`Befund. ${TODO}Tragen Sie es ein. Dann entfällt der Hinweis.`), [])
  // Durchsicht: Eine Empfehlung und „nichts zu tun“ gehören zum Schritt und bleiben bei ihm (sonst zerreißt die
  // Gliederung „Bitte prüfen Sie sie. Eine Gutschrift … wird empfohlen. Öffnen Sie …“).
  assert.deepEqual(noticePartsProblems(`Befund. ${TODO}Bitte prüfen Sie sie. Eine Gutschrift ist jederzeit zulässig und wird empfohlen. Öffnen Sie die Abrechnung.`), [])
  assert.deepEqual(noticePartsProblems(`Befund. ${TODO}Prüfen Sie es. Betrifft es anderes Wasser, ist nichts zu tun.`), [])
  // #1014, Seite Abrechnung: Ein Weg für den Fall, dass der Vermieter etwas will („Soll …: … anpassen“), ist ein Schritt,
  // auch ohne „Sie“; ein Bedingungssatz, der nur sagt, was gilt, nicht.
  assert.deepEqual(noticePartsProblems(`Befund. ${TODO}Soll Ihr Wortlaut auch hier stehen: Text für „Guthaben nach dem Auszug“ anpassen.`), [])
  assert.match(noticePartsProblems(`Befund. ${TODO}Soll es so bleiben, bucht Mietfuchs nichts.`).join('\n'), /in „zu tun“/)
})

test('Wächter: ein Befund, der auf die Begründung davor zurückverweist', () => {
  assert.match(noticePartsProblems(`Befund. ${REASON}So steht es in § 2 BetrKV (BGH VIII ZR 1/20). ${FINDING}Deshalb rechnet Mietfuchs ohne sie.`).join('\n'), /Rückverweis/)
  // Auf den Befund davor darf er verweisen.
  assert.deepEqual(noticePartsProblems(`Befund. Deshalb rechnet Mietfuchs ohne sie. ${REASON}So steht es in § 2 BetrKV (BGH VIII ZR 1/20).`), [])
})

// Durchsicht #1014 (zweiter Schritt): Ein Schritt darf mit einem Hinweis auf Ihre Angaben enden (Anrede mit „Ihr“ mitten
// im Satz); so bleibt der Satz zur Steuerberatung hinter dem Schritt, statt als Befund vor ihn zu rücken.
test('Wächter: Anrede mit „Ihr“ in „zu tun“', () => {
  assert.deepEqual(noticePartsProblems(`Befund zugestimmt hat. ${TODO}Dafür muss der Mieter zustimmen. Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.`), [])
  assert.match(noticePartsProblems(`Befund. ${TODO}Tragen Sie es ein. Mietfuchs rechnet mit den Angaben.`).join('\n'), /in „zu tun“/)
})

test('Wächter: ein Fundstellensatz im Befund, auf den der nächste Satz zurückverweist, bleibt erlaubt', () => {
  assert.deepEqual(noticePartsProblems('Befund. So entschied es der BGH (BGH VIII ZR 156/11). Mietfuchs rechnet deshalb ohne sie.'), [])
})

test('Wächter: unter node --test ist er in makeNotice scharf', () => {
  assert.equal(NOTICE_PARTS_STRICT, true)
})

// Ein Bestand, der viele verschiedene Meldungen auf einmal auslöst (wie in calc-notices.test.ts).
const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const item = (id: string, over: Partial<SnapshotCostItem>): SnapshotCostItem => ({
  id, period: calendarPeriod(2025), category: 'Grundsteuer', description: id, amountCents: 100000, key: 'area', ...over,
})
const broken = () => computeSettlement(snapshotOf({
  units: [unit('a'), unit('b', { areaM2: 0 }), unit('c', { participates: false, selfUsed: true, areaM2: 0 })],
  tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', { heatingModel: 'flatRate' })],
  costItems: [
    item('fläche', {}), item('prozent', { key: 'custom', customShares: { a: 80, b: 40 } }), item('einzeln', { key: 'amounts', tenancyAmounts: { 't-a': 200000 } }),
    item('zähler', { key: 'meter', meterType: 'kaltwasser' }), item('kabel', { category: 'Kabel/Antenne', key: 'units' }),
    item('heizung', { category: 'Heizung und Warmwasser' }), item('lohn', { labor35aCents: 999999 }),
  ],
  meters: [], readings: [], payments: [], closedSettlements: [],
}, 2025))

const own = (t: string | undefined) => (t ? sentences(t).map((x) => x.trim()) : [])
function assertParts(where: string, n: Notice): void {
  assert.ok(n.finding && n.finding.trim() !== '', `${where} ${n.code}: kein Befund`)
  assert.deepEqual([...own(n.finding), ...own(n.todo), ...own(n.reason)].sort(), own(n.text).sort(), `${where} ${n.code}: andere Sätze als im Text`)
}

// Über alle Bestände des Prüfkatalogs und einen kaputten Bestand: Jeder Hinweis hat einen Befund, seine Teile sind genau
// die Sätze seines Texts, und keine Marke wandert in das Ergebnis (Texte, Warnungen, Anschreiben, Rechenweg).
test('Prüfkatalog und kaputter Bestand: jeder Hinweis gegliedert, keine Marke im Ergebnis', () => {
  let count = 0
  for (const fx of loadFixtures()) {
    const s = computeSettlement(snapshotFromDb(fx.db(), fx.year))
    assert.equal(hasMarks(JSON.stringify(s)), false, `${fx.name}: Marke im Ergebnis`)
    assert.equal(hasMarks(JSON.stringify(actualOf(fx.db(), fx.year))), false, fx.name)
    for (const n of s.notices) { count++; assertParts(fx.name, n) }
  }
  const s = broken()
  assert.equal(hasMarks(JSON.stringify(s)), false, 'kaputter Bestand: Marke im Ergebnis')
  for (const n of s.notices) { count++; assertParts('kaputter Bestand', n) }
  assert.ok(s.notices.some((n) => n.todo), 'kein Hinweis mit „zu tun“')
  assert.ok(count > 8, `nur ${count} Hinweise`)
})
