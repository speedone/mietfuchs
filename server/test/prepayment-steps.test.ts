// #317: der Plan für „In die Staffel übernehmen“, ohne Datenbank. Monat aus dem Schreiben, Sätze zu Versand und Zugang,
// gesperrte Fälle und die neue Staffel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frozenStepLetters, heatingSeparateAtFor, planPrepaymentSteps, stepMonthProblem, stepToken, stepWrites, type StepInput } from '../src/prepaymentSteps.ts'
import { announcedHeatingPrepayment } from '../src/rentIncreaseSave.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { lettersOf } from '../../shared/letter.ts'
import { amountsBasisAt } from '../../shared/vatConvert.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'
import { vatTreatmentAt } from '../../shared/vat.ts'
import type { LandlordVatStatus, MonthVat } from '../../shared/types.ts'

const tenancy = { id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }] }
// Die Behandlung je Monat wie im Server (`stepInputOf`): hier eine Gewerbeeinheit mit Vermieter, der Umsatzsteuer abführt.
const vatAtFor = (tenancies: StepInput['tenancies'], status: LandlordVatStatus = 'regular') => (id: string, month: string): MonthVat | null => {
  const t = tenancies.find((x) => x.id === id)
  return t ? vatTreatmentAt(t, 'gewerbe', status, month) : null
}
const input = (over: Partial<StepInput> = {}): StepInput => ({
  scope: 'all', separate: false, periodTo: '2025-12-31', closedAt: '2026-03-02T10:00:00.000Z', sentAt: '2026-03-03', today: '2026-03-10',
  errors: [], letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from: '2026-05' }],
  tenancies: [tenancy], months: {}, vatAt: vatAtFor(over.tenancies ?? [tenancy]), ...over,
})
const one = (over: Partial<StepInput> = {}) => planPrepaymentSteps(input(over)).items[0] ?? assert.fail('kein Eintrag')

test('#317: der Monat aus dem Schreiben, Betrag in die Staffel der übrigen Nebenkosten', () => {
  const it = one()
  assert.equal(it.from, '2026-05')
  assert.equal(it.schedule, 'prepayments')
  assert.equal(it.currentCents, 4000)
  assert.equal(it.state, 'pending')
  assert.deepEqual(it.notes, [])
  assert.equal(it.overdue, false)
  // Ist der Monat erreicht, heißt es „angekündigt, aber nicht übernommen“.
  assert.equal(one({ today: '2026-05-01' }).overdue, true)
  // Steht der Betrag schon, ist nichts zu tun.
  const taken = one({ tenancies: [{ ...tenancy, prepayments: [...tenancy.prepayments, { from: '2026-05', monthlyCents: 5000 }] }] })
  assert.equal(taken.state, 'taken')
  assert.equal(taken.overdue, false)
})

test('#317: Heizkostenabrechnung nach Weg d schreibt die Heizstaffel', () => {
  const it = one({ scope: 'heating', tenancies: [{ ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }] }] })
  assert.equal(it.schedule, 'heatingPrepayments')
  assert.equal(it.currentCents, 6000)
})

test('#317: zwei Staffeln bei einer Gesamtabrechnung werden nicht geraten', () => {
  const two = { ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }] }
  const it = one({ tenancies: [two] })
  assert.equal(it.state, 'blocked')
  assert.match(it.blocked ?? '', /zwei Staffeln/)
  // Wird die Heizung getrennt abgerechnet, gilt der Vorschlag ohne sie.
  assert.equal(one({ tenancies: [two], separate: true }).state, 'pending')
  // Endet das Mietverhältnis vorher, gibt es keine Stufe.
  assert.match(one({ tenancies: [{ ...tenancy, end: '2026-04-30' }] }).blocked ?? '', /endet am 30\.04\.2026, vor Mai 2026/)
  assert.match(one({ tenancies: [] }).blocked ?? '', /gibt es nicht mehr/)
})

test('#317: Sätze zu Versand und Zugang', () => {
  assert.match(one({ sentAt: null }).notes.join(' '), /Versanddatum ist nicht eingetragen/)
  // Versand im März: Mai ist der übernächste Monat, kein Satz. Im April versandt: später als die Vorgabe.
  assert.match(one({ sentAt: '2026-04-02' }).notes.join(' '), /später als die Vorgabe.*Juni 2026/)
  // Im Mai versandt: der Monat hatte schon begonnen.
  assert.match(one({ sentAt: '2026-05-04' }).notes.join(' '), /schon begonnen.*VIII ZR 271\/10/)
  // Ein geänderter Monat nennt den des Schreibens.
  const moved = one({ months: { t1: '2026-07' } })
  assert.equal(moved.from, '2026-07')
  assert.match(moved.notes.join(' '), /Das Schreiben nennt Mai 2026, übernommen wird ab Juli 2026/)
  // Ein Schreiben von vor #317: übernächster Monat nach dem Versand.
  const old = one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from: null }] })
  assert.equal(old.from, '2026-05')
  assert.match(old.notes.join(' '), /nennt keinen Monat/)
})

test('#317: der Monat liegt nach dem abgerechneten Zeitraum', () => {
  assert.equal(stepMonthProblem('2026-01', '2025-12-31'), null)
  assert.match(stepMonthProblem('2025-12', '2025-12-31') ?? '', /im abgerechneten Zeitraum/)
  assert.match(stepMonthProblem('2026-13', '2025-12-31') ?? '', /ungültig/)
})

test('#317: die neue Staffel ersetzt eine Stufe desselben Monats, spätere bleiben; die Marke hängt am Plan', () => {
  const t = { ...tenancy, prepayments: [{ from: '2024-01', monthlyCents: 4000 }, { from: '2026-05', monthlyCents: 4500 }, { from: '2027-01', monthlyCents: 4800 }] }
  const plan = planPrepaymentSteps(input({ tenancies: [t] }))
  assert.deepEqual(plan.items[0]?.existing.map((e) => e.from), ['2026-05', '2027-01'])
  assert.deepEqual(stepWrites(plan, [t], ['t1']), [{ tenancyId: 't1', schedule: 'prepayments', entries: [{ from: '2024-01', monthlyCents: 4000 }, { from: '2026-05', monthlyCents: 5000 }, { from: '2027-01', monthlyCents: 4800 }] }])
  assert.deepEqual(stepWrites(plan, [t], []), [])
  assert.notEqual(stepToken(plan), stepToken(planPrepaymentSteps(input())))
})

// Durchsicht zu PR #435
test('M1 (3): ein Monat des Schreibens im abgerechneten Zeitraum wird nie geschrieben', () => {
  const june = [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from: '2025-06' }]
  const it = one({ letters: june })
  assert.equal(it.state, 'blocked')
  assert.equal(it.fixMonth, true)
  assert.match(it.blocked ?? '', /Juni 2025 liegt im abgerechneten Zeitraum.*„Ab Monat“/)
  assert.deepEqual(stepWrites(planPrepaymentSteps(input({ letters: june })), [tenancy], ['t1']), [])
  // Mit einem geänderten Monat geht es.
  assert.equal(one({ letters: june, months: { t1: '2026-05' } }).state, 'pending')
})

test('S2: Stufen zwischen Zeitraumende und Monat stehen im Plan', () => {
  const t = { ...tenancy, prepayments: [{ from: '2024-01', monthlyCents: 4000 }, { from: '2026-02', monthlyCents: 4400 }] }
  assert.deepEqual(one({ tenancies: [t] }).earlier, [{ from: '2026-02', monthlyCents: 4400 }])
  assert.deepEqual(one().earlier, [])
})

test('Integrationsdurchsicht 0.13.0, #435 K1: ein Monat, der schon begonnen hat, fordert das Mietkonto rückwirkend', () => {
  assert.doesNotMatch(one().notes.join(' '), /rückwirkend/)
  assert.match(one({ today: '2026-05-01' }).notes.join(' '), /Mai 2026 hat schon begonnen.*Mietkonto.*rückwirkend/)
  assert.match(one({ today: '2026-06-15' }).notes.join(' '), /Mai 2026 hat schon begonnen/)
  // Auch ohne Versanddatum.
  assert.match(one({ today: '2026-05-01', sentAt: null }).notes.join(' '), /Mai 2026 hat schon begonnen.*rückwirkend/)
})

// #1538: Heizungstausch zum 01.07.2025. Die alte Anlage trägt noch „getrennt abgerechnet“ ohne Ende (von Hand gebauter
// Bestand, die Oberfläche lehnt das ab), die neue rechnet mit dem Objekt ab. Zeitraum 2025, Heizperiode Juli bis Juni.
// Von Hand: Die Heizperiode 07/2024 bis 06/2025 der alten Anlage endet in 2025 und ist getrennt abgerechnet, der Vorschlag
// gilt deshalb „ohne Heizung“: 30,00 €. Bisher 40,00 € für alles. Ab Mai 2026 heizt nur die neue Anlage, deren Kosten die
// Abrechnung des Objekts trägt; eine Heizstaffel gibt es nicht. Übernommen, sänke die ganze Vorauszahlung von 40,00 € auf
// 30,00 €, und für die Heizung bliebe nichts. Richtig ist die Sperre von #435.
const rules = { startMonth: 1, changes: [] }
const way = { periodStartMonth: 7, periodChanges: [], separateSpans: [{ from: '2024-07', until: null }] }
const oldPlant = { ...way, id: 'alt', units: null, endsOn: '2025-06-30', replacesPlantId: null }
const newPlant = { id: 'neu', units: null, periodStartMonth: null, periodChanges: [], separateSpans: [], endsOn: null, replacesPlantId: 'alt' }
const stock = { units: [{ id: 'eg' }], tenancies: [{ id: 't1', unitId: 'eg' }] }
const swapLetters = [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 3000, from: '2026-05' }]

test('#1538: eine beendete Anlage zählt nach ihrem Ende nicht mehr als getrennt abgerechnet', () => {
  const at = heatingSeparateAtFor({ rules, plants: [oldPlant, newPlant], ...stock })
  // Solange sie heizt, auch im Monat ihres letzten Betriebstags.
  assert.equal(at('2025-05'), true)
  assert.equal(at('2025-06', 't1'), true)
  // Danach heizt die Nachfolgerin, und die rechnet mit dem Objekt ab.
  assert.equal(at('2025-07'), false)
  assert.equal(at('2026-05'), false)
  assert.equal(at('2026-05', 't1'), false)
  // Letzter Betriebstag mitten im Monat: Der Monat gehört noch ihr.
  const mid = heatingSeparateAtFor({ rules, plants: [{ ...oldPlant, endsOn: '2025-09-14' }, newPlant], ...stock })
  assert.equal(mid('2025-09'), true)
  assert.equal(mid('2025-10'), false)
  // Rechnet die Nachfolgerin selbst getrennt ab, bleibt es dabei.
  const both = heatingSeparateAtFor({ rules, plants: [oldPlant, { ...newPlant, ...way, separateSpans: [{ from: '2025-07', until: null }] }], ...stock })
  assert.equal(both('2026-05', 't1'), true)

  // Die Übernahme: 30,00 € ohne Heizung ersetzten bisher die ganze Vorauszahlung von 40,00 €.
  const plan = planPrepaymentSteps(input({ separate: true, letters: swapLetters, heatingSeparateAt: at }))
  const it = plan.items[0] ?? assert.fail('kein Eintrag')
  assert.equal(it.currentCents, 4000)
  assert.equal(it.state, 'blocked')
  assert.match(it.blocked ?? '', /nur den übrigen Betriebskosten.*Mai 2026.*nicht mehr getrennt.*entfiele die Vorauszahlung für die Heizung/)
  assert.deepEqual(stepWrites(plan, [tenancy], ['t1']), [])

  // Schreiben zur Mieterhöhung: Was die Heizkostenabrechnung der alten Anlage für Mai 2026 ankündigte (60,00 €), gilt nach dem
  // Tausch nicht mehr als Ankündigung für die Heizvorauszahlung; solange die Anlage läuft, schon.
  const heat = { ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 5000 }] }
  const sent = [{ sentAt: '2026-03-03', letters: [{ ...swapLetters[0] ?? assert.fail(), cents: 6000 }] }]
  assert.equal(announcedHeatingPrepayment(sent, heat, '2026-04', { separateAt: at }), null)
  const running = heatingSeparateAtFor({ rules, plants: [{ ...oldPlant, endsOn: null }], ...stock })
  assert.deepEqual(announcedHeatingPrepayment(sent, heat, '2026-04', { separateAt: running }), { cents: 6000, from: '2026-05' })
})

test('#1538, Umkehrfall: ohne Tausch und bei einer Anlage ohne Nachfolgerin bleibt die Antwort, wie sie war', () => {
  // Der gewöhnliche Fall: eine laufende Anlage, getrennt abgerechnet. Der Betrag ohne Heizung geht in die Staffel.
  const running = heatingSeparateAtFor({ rules, plants: [{ ...oldPlant, endsOn: null }], ...stock })
  assert.equal(running('2026-05', 't1'), true)
  const plan = planPrepaymentSteps(input({ separate: true, letters: swapLetters, heatingSeparateAt: running }))
  assert.equal(plan.items[0]?.state, 'pending')
  assert.deepEqual(stepWrites(plan, [tenancy], ['t1']).map((w) => w.entries.at(-1)), [{ from: '2026-05', monthlyCents: 3000 }])
  // Ein letzter Betriebstag ohne Nachfolgerin (im Archiv möglich): Danach heizt niemand, der Betrag ohne Heizung stimmt
  // also. Dieselbe Grenze wie beim Vorschlag der Abrechnung (`endedBefore` in calc.ts).
  assert.equal(heatingSeparateAtFor({ rules, plants: [oldPlant], ...stock })('2026-05', 't1'), true)
  // Keine Anlage, Anlage ohne getrennte Abrechnung, Wohnung ohne Anschluss.
  assert.equal(heatingSeparateAtFor({ rules, plants: [], ...stock })('2026-05'), false)
  assert.equal(heatingSeparateAtFor({ rules, plants: [{ ...newPlant, replacesPlantId: null }], ...stock })('2026-05', 't1'), false)
  const noHeat = heatingSeparateAtFor({ rules, plants: [{ ...oldPlant, endsOn: null }], units: [{ id: 'eg', noConnection: ['waerme' as const] }], tenancies: stock.tenancies })
  assert.equal(noHeat('2026-05'), true)
  assert.equal(noHeat('2026-05', 't1'), false)
})

test('K1: getrennte Heizung ohne Heizstaffel ab dem Monat bekommt einen Satz', () => {
  assert.match(one({ separate: true }).notes.join(' '), /keine Heizvorauszahlung/)
  assert.doesNotMatch(one({ separate: true, tenancies: [{ ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }] }] }).notes.join(' '), /keine Heizvorauszahlung/)
})

test('Integrationsdurchsicht 0.13.0 (#435): Vorschlag ohne Heizung, Weg d endet vor dem Monat, keine Heizstaffel: gesperrt', () => {
  const ended = one({ separate: true, heatingSeparateAt: () => false })
  assert.equal(ended.state, 'blocked')
  assert.match(ended.blocked ?? '', /nur den übrigen Betriebskosten.*Mai 2026.*nicht mehr getrennt.*entfiele die Vorauszahlung für die Heizung/)
  assert.deepEqual(stepWrites(planPrepaymentSteps(input({ separate: true, heatingSeparateAt: () => false })), [tenancy], ['t1']), [])
  // Mit Heizstaffel trägt sie die Heizung weiter; der Betrag gehört in die Staffel der übrigen Nebenkosten.
  const withHeat = { ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }] }
  assert.equal(one({ separate: true, heatingSeparateAt: () => false, tenancies: [withHeat] }).state, 'pending')
  // Läuft Weg d im Monat weiter, bleibt es beim Satz (K1).
  const still = one({ separate: true, heatingSeparateAt: () => true })
  assert.equal(still.state, 'pending')
  assert.match(still.notes.join(' '), /keine Heizvorauszahlung/)
})

// #704 Teil 2: Nennt das Schreiben bei zwei Staffeln die Teile, gehört jeder in seine Staffel; die Übernahme ist dann nicht
// mehr gesperrt. Ein Eintrag je Mieter: `cents` ist der Teil der übrigen Nebenkosten, `heating` der der Heizung.
test('#704: zwei Staffeln mit genannten Teilen: beide Stufen werden übernommen, die Summe ist der angekündigte Betrag', () => {
  const two = { ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }, { from: '2026-09', monthlyCents: 6500 }] }
  const letters = [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 11500, from: '2026-05', heatingCents: 7000 }]
  const plan = planPrepaymentSteps(input({ tenancies: [two], letters }))
  const it = plan.items[0] ?? assert.fail('kein Eintrag')
  assert.deepEqual([it.state, it.schedule, it.cents, it.currentCents], ['pending', 'prepayments', 4500, 4000])
  assert.deepEqual(it.heating, { cents: 7000, currentCents: 6000, existing: [{ from: '2026-09', monthlyCents: 6500 }], earlier: [] })
  assert.deepEqual(stepWrites(plan, [two], ['t1']), [
    { tenancyId: 't1', schedule: 'prepayments', entries: [{ from: '2024-01', monthlyCents: 4000 }, { from: '2026-05', monthlyCents: 4500 }] },
    { tenancyId: 't1', schedule: 'heatingPrepayments', entries: [{ from: '2025-01', monthlyCents: 6000 }, { from: '2026-05', monthlyCents: 7000 }, { from: '2026-09', monthlyCents: 6500 }] },
  ])
  // Übernommen ist erst, wenn beide Staffeln den Betrag tragen.
  const half = { ...two, prepayments: [...tenancy.prepayments, { from: '2026-05', monthlyCents: 4500 }] }
  assert.equal(planPrepaymentSteps(input({ tenancies: [half], letters })).items[0]?.state, 'pending')
  const both = { ...half, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }, { from: '2026-05', monthlyCents: 7000 }] }
  assert.equal(planPrepaymentSteps(input({ tenancies: [both], letters })).items[0]?.state, 'taken')
  // Nur die Staffel, die sich ändert, wird geschrieben.
  assert.deepEqual(stepWrites(planPrepaymentSteps(input({ tenancies: [half], letters })), [half], ['t1']).map((w) => w.schedule), ['heatingPrepayments'])
})

test('#704: Teile im Schreiben, aber nur eine Staffel (inzwischen zusammengeführt): der ganze Betrag in die eine; Teile fehlen bei zwei Staffeln: weiter gesperrt', () => {
  const letters = [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 11500, from: '2026-05', heatingCents: 7000 }]
  const merged = planPrepaymentSteps(input({ letters })).items[0] ?? assert.fail('kein Eintrag')
  assert.deepEqual([merged.state, merged.cents, merged.heating], ['pending', 11500, undefined])
  const two = { ...tenancy, heatingPrepayments: [{ from: '2025-01', monthlyCents: 6000 }] }
  assert.match(one({ tenancies: [two] }).blocked ?? '', /zwei Staffeln/)
  // Ein Heizanteil über dem Betrag ist kein Teil.
  assert.match(planPrepaymentSteps(input({ tenancies: [two], letters: [{ ...letters[0] ?? assert.fail('fehlt'), heatingCents: 12000 }] })).items[0]?.blocked ?? '', /zwei Staffeln/)
  // In der Heizkostenabrechnung und bei getrennt abgerechneter Heizung gibt es keine Teile.
  assert.equal(planPrepaymentSteps(input({ tenancies: [two], letters, separate: true })).items[0]?.heating, undefined)
  assert.equal(planPrepaymentSteps(input({ tenancies: [two], letters, scope: 'heating' })).items[0]?.heating, undefined)
})

// Integrationsdurchsicht Geld, M1: Zwei Heizanlagen im Objekt. Eine rechnet getrennt ab, deshalb gilt der Vorschlag der
// Abrechnung als „ohne Heizung“; die Wohnung hängt aber an der anderen Anlage, ihre Heizkosten stehen in dieser Abrechnung,
// und das Mietverhältnis führt eine Heizvorauszahlung. Der ganze Betrag in der Staffel der übrigen Nebenkosten neben der
// stehen gebliebenen Heizstaffel setzte die Heizung doppelt an (im Beleg 300 € statt 200 € im Monat).
test('#704: Vorschlag „ohne Heizung“ wegen einer anderen Anlage, die eigene Heizung steht aber in dieser Abrechnung: gesperrt statt doppelt', () => {
  const two = { ...tenancy, prepayments: [{ from: '2024-01', monthlyCents: 10000 }], heatingPrepayments: [{ from: '2025-01', monthlyCents: 10000 }] }
  const letters = [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'OG', cents: 20000, from: '2026-05' }]
  // Die Anlage dieser Wohnung rechnet nicht getrennt ab (die andere schon).
  const it = planPrepaymentSteps(input({ tenancies: [two], letters, separate: true, heatingSeparateAt: (_month, tenancyId) => tenancyId !== 't1' })).items[0] ?? assert.fail('kein Eintrag')
  assert.equal(it.state, 'blocked')
  assert.match(it.blocked ?? '', /andere Heizanlage des Objekts getrennt abrechnet.*nicht getrennt abgerechnet.*Heizvorauszahlung von 100,00 €.*doppelt.*Stammdaten/)
  assert.deepEqual(stepWrites(planPrepaymentSteps(input({ tenancies: [two], letters, separate: true, heatingSeparateAt: (_m, id) => id !== 't1' })), [two], ['t1']), [])
  // Rechnet die Anlage der Wohnung selbst getrennt ab, bleibt es wie bisher: der Betrag gilt den übrigen Nebenkosten.
  assert.equal(planPrepaymentSteps(input({ tenancies: [two], letters, separate: true, heatingSeparateAt: () => true })).items[0]?.state, 'pending')
})

// #712: Führt der abgeschlossene Stand die zweite Vorauszahlung auch für Wasser/Abwasser, trägt der Plan es am zweiten Teil,
// und die Sperre ohne genannte Teile nennt die Staffel so. Ohne die Angabe bleibt alles, wie es war.
test('#712: zweite Vorauszahlung auch für Wasser/Abwasser: der Plan trägt es, die Sperre nennt es', () => {
  const two = { ...tenancy, prepayments: [{ from: '2024-01', monthlyCents: 18000 }], heatingPrepayments: [{ from: '2024-01', monthlyCents: 17000 }] }
  const letter = { tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 34200, from: '2026-05' }
  const mit = one({ tenancies: [two], letters: [{ ...letter, heatingCents: 17500, coversWater: true }] })
  assert.deepEqual([mit.state, mit.cents, mit.heating?.cents, mit.heating?.coversWater], ['pending', 16700, 17500, true])
  const ohne = one({ tenancies: [two], letters: [{ ...letter, heatingCents: 17500 }] })
  assert.deepEqual([ohne.state, ohne.heating?.cents, Object.hasOwn(ohne.heating ?? {}, 'coversWater')], ['pending', 17500, false])
  assert.match(one({ tenancies: [two], letters: [{ ...letter, coversWater: true }] }).blocked ?? '', /^Die Vorauszahlung steht in zwei Staffeln \(übrige Betriebskosten und Heizung, Warmwasser und Wasser\/Abwasser, zusammen /)
  assert.match(one({ tenancies: [two], letters: [letter] }).blocked ?? '', /^Die Vorauszahlung steht in zwei Staffeln \(übrige Betriebskosten und Heizung, zusammen /)
})

// #762, Nachprüfung K2: Eine Wiederholung zählt nur, wenn schon das frühere Schreiben rechtzeitig ging (Monat nach dem
// Versandmonat). Ging es selbst zu spät („ab Mai“ am 15.06. versandt), bleibt die Warnung.
test('#762 K2: Wiederholung nur, wenn die frühere Ankündigung vor dem Monat versandt war', () => {
  const later = { sentAt: '2026-08-10', today: '2026-08-10' }
  const ok = one({ ...later, announced: { t1: [{ from: '2026-05', cents: 5000, heatingCents: null, sentAt: '2026-03-10' }] } })
  assert.match(ok.notes.join(' '), /wiederholt die schon mit dem Schreiben vom 10\.03\.2026/)
  const late = one({ ...later, announced: { t1: [{ from: '2026-05', cents: 5000, heatingCents: null, sentAt: '2026-06-15' }] } })
  assert.doesNotMatch(late.notes.join(' '), /wiederholt/)
  assert.match(late.notes.join(' '), /VIII ZR 271\/10/)
})

test('#316 Stelle 13: Laden C1 mit Umsatzsteuer: die Übernahme schreibt die netto-Stufe aus dem Anschreiben', () => {
  const src = caseCOption()
  const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const letters = lettersOf(s, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: null,
    tenancies: src.tenancies.map((t) => ({ id: t.id, end: t.end, prepayments: t.prepayments, correspondenceAddress: '' })),
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-01',
  })
  const shop = frozenStepLetters({ statements: s.statements, letters }).find((l) => l.tenancyId === 't-laden') ?? assert.fail('kein Schreiben')
  assert.deepEqual([shop.cents, shop.from], [19200, '2026-05'])
  const laden = src.tenancies.find((t) => t.id === 't-laden') ?? assert.fail('kein Laden')
  const tenancies = [{ id: laden.id, end: laden.end, prepayments: laden.prepayments, vat: laden.vat }]
  assert.equal(shop.basis, 'net')
  const plan = planPrepaymentSteps(input({ letters: [shop], tenancies }))
  assert.equal(plan.items[0]?.state, 'pending')
  assert.deepEqual(stepWrites(plan, tenancies, ['t-laden']), [{ tenancyId: 't-laden', schedule: 'prepayments', entries: [{ from: '2020-01', monthlyCents: 20000 }, { from: '2026-05', monthlyCents: 19200 }] }])
  assert.equal(amountsBasisAt(laden.vat, '2026-05'), 'net', 'die Staffel führt den Monat netto')
})

// Durchsicht Geld S1-5, M1: Die Übernahme prüft die Art des Betrags. Ein brutto angekündigter Betrag in einer ab dem Monat
// netto geführten Staffel bekäme die Steuer ein zweites Mal (209,00 € würden zu 248,71 €), ein netto angekündigter in einer
// brutto geführten verlöre sie.
const vatStep = (from: string, amountsBasis: 'gross' | 'net', onTop: 'yes' | 'no' = 'yes') =>
  ({ from, treatment: 'opted' as const, onTop, amountsBasis, optedAreaM2: null, endReason: null, consentOn: null })
const shopLetter = (basis?: 'net' | 'gross') => ({ tenancyId: 't1', tenantName: 'Laden', unitName: 'Laden', cents: basis === 'net' ? 19200 : 20900, from: '2026-05', ...(basis ? { basis } : {}) })

test('#316 M1: brutto angekündigt, Staffel ab dem Monat netto: gesperrt, nichts geschrieben', () => {
  for (const basis of [undefined, 'gross'] as const) {
    const tenancies = [{ ...tenancy, vat: [vatStep('2020-01', 'gross', 'no'), vatStep('2026-01', 'net')] }]
    const plan = planPrepaymentSteps(input({ letters: [shopLetter(basis)], tenancies }))
    const it = plan.items[0] ?? assert.fail('kein Eintrag')
    assert.equal(it.state, 'blocked', `basis ${String(basis)}`)
    assert.match(it.blocked ?? '', /einschließlich Umsatzsteuer/)
    assert.match(it.blocked ?? '', /ab Mai 2026 netto/)
    assert.match(it.blocked ?? '', /Tragen Sie die Stufe/)
    assert.deepEqual(stepWrites(plan, tenancies, ['t1']), [])
  }
})

test('#316 M1: netto angekündigt, Staffel ab dem Monat brutto: gesperrt, nichts geschrieben', () => {
  const tenancies = [{ ...tenancy, vat: [vatStep('2020-01', 'net'), vatStep('2026-04', 'gross', 'no')] }]
  const plan = planPrepaymentSteps(input({ letters: [shopLetter('net')], tenancies }))
  const it = plan.items[0] ?? assert.fail('kein Eintrag')
  assert.equal(it.state, 'blocked')
  assert.match(it.blocked ?? '', /ohne Umsatzsteuer/)
  assert.match(it.blocked ?? '', /ab Mai 2026 brutto/)
  assert.deepEqual(stepWrites(plan, tenancies, ['t1']), [])
})

test('#316 M1: gleiche Art übernimmt wie bisher; ohne Steuerstaffel zählt basis nicht', () => {
  const net = [{ ...tenancy, vat: [vatStep('2020-01', 'net')] }]
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('net')], tenancies: net })).items[0]?.state, 'pending')
  const gross = [{ ...tenancy, vat: [vatStep('2020-01', 'gross', 'no')] }]
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter()], tenancies: gross })).items[0]?.state, 'pending')
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies: gross })).items[0]?.state, 'pending')
  assert.equal(one().state, 'pending')
  // Am Ende der Option (Stufe steuerfrei, die netto geerbt hat) kommt keine Steuer hinzu: brutto 209,00 gilt, wie es steht.
  const ended = [{ ...tenancy, vat: [vatStep('2020-01', 'net'), { ...vatStep('2026-01', 'net', 'no'), treatment: 'exempt' as const }] }]
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies: ended })).items[0]?.state, 'pending')
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('net')], tenancies: ended })).items[0]?.state, 'blocked')
})

test('#316 M1: frozenStepLetters liest basis aus dem Anschreiben, ohne Angabe fehlt es', () => {
  const stand = (adjustment: Record<string, unknown>) => ({ statements: [{ tenancyId: 't1', tenantName: 'Laden', unitName: 'Laden' }], letters: { t1: { adjustment } } })
  assert.equal(frozenStepLetters(stand({ newCents: 19200, from: '2026-05', basis: 'net' }))[0]?.basis, 'net')
  assert.equal(frozenStepLetters(stand({ newCents: 20900, from: '2026-05', basis: 'gross' }))[0]?.basis, 'gross')
  const old = frozenStepLetters(stand({ newCents: 20900, from: '2026-05' }))[0] ?? assert.fail('kein Schreiben')
  assert.equal('basis' in old, false)
  assert.equal(frozenStepLetters(stand({ newCents: 20900, from: '2026-05', basis: 'x' }))[0]?.basis, undefined)
})

// Geldprüfung S1-6a, K1 und S4: Fällt der Monat zurück (Status fehlt, Kleinunternehmer, keine Gewerbeeinheit, Antwort
// „Nein“), ist er nur durch den Rückfall steuerfrei. Führt die Staffel die Beträge netto, sperrt die Übernahme in jeder Art:
// brutto 209,00 übernommen ergäbe nach dem Beheben des Rückfalls 209,00 + 19 % = 248,71, netto angekündigt fehlte bis dahin
// die Steuer im Betrag. Der Vorschlag der Abrechnung darf im Rückfall brutto sein; die Übernahme klärt erst die Angaben.
test('S4: Rückfall im Monat bei netto geführter Staffel: Übernahme gesperrt, brutto wie netto angekündigt', () => {
  const tenancies = [{ ...tenancy, vat: [vatStep('2020-01', 'net')] }]
  for (const status of ['none', 'smallBusiness'] as const) {
    for (const basis of ['gross', 'net'] as const) {
      const plan = planPrepaymentSteps(input({ letters: [shopLetter(basis)], tenancies, vatAt: vatAtFor(tenancies, status) }))
      const it = plan.items[0] ?? assert.fail('kein Eintrag')
      assert.equal(it.state, 'blocked', `${status} ${basis}`)
      assert.match(it.blocked ?? '', /fällt laut Ihren Angaben keine Umsatzsteuer an/)
      assert.match(it.blocked ?? '', /Klären Sie zuerst die Angaben zur Umsatzsteuer/)
      assert.deepEqual(stepWrites(plan, tenancies, ['t1']), [])
    }
  }
  // Keine Gewerbeeinheit: derselbe Rückfall (option-on-home)
  const home = (id: string, month: string): MonthVat | null => { const t = tenancies.find((x) => x.id === id); return t ? vatTreatmentAt(t, 'wohnung', 'regular', month) : null }
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies, vatAt: home })).items[0]?.state, 'blocked')
  // Ohne Rückfall wie bisher: netto übernommen, brutto gesperrt mit dem Satz zur doppelten Steuer
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('net')], tenancies })).items[0]?.state, 'pending')
  assert.match(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies })).items[0]?.blocked ?? '', /zweites Mal/)
})

test('S4: Rückfall bei brutto geführter Staffel sperrt nicht', () => {
  const tenancies = [{ ...tenancy, vat: [vatStep('2020-01', 'gross')] }]
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies, vatAt: vatAtFor(tenancies, 'none') })).items[0]?.state, 'pending')
})

// Kann-Befund S1-6a: Ein Kleinunternehmer vermietet einen Stellplatz mit Umsatzsteuer-Staffel. Das ist zulässig, die
// Auflösung kennt keinen Rückfall (`fallback` null), der Monat ist nur wegen des Status steuerfrei. Führt die Staffel die
// Beträge netto, übernähme die Übernahme brutto 209,00 in die netto geführte Staffel; wechselt der Status später auf
// `regular`, käme die Steuer darauf (248,71). Deshalb sperrt sie dort wie im Rückfall.
test('Kann S1-6a: Stellplatz beim Kleinunternehmer, Staffel netto: Übernahme gesperrt wie im Rückfall', () => {
  const parking = (from: string, amountsBasis: 'gross' | 'net') => ({ ...vatStep(from, amountsBasis), treatment: 'parking' as const })
  const tenancies = [{ ...tenancy, vat: [parking('2020-01', 'net')] }]
  const vatAt = (id: string, month: string): MonthVat | null => { const t = tenancies.find((x) => x.id === id); return t ? vatTreatmentAt(t, 'stellplatz', 'smallBusiness', month) : null }
  const month = vatAt('t1', '2026-05') ?? assert.fail('kein Monat')
  assert.equal(month.taxable, false)
  assert.equal(month.fallback, null, 'kein Rückfall: Stellplatz beim Kleinunternehmer ist zulässig')
  for (const basis of ['gross', 'net'] as const) {
    const plan = planPrepaymentSteps(input({ letters: [shopLetter(basis)], tenancies, vatAt }))
    const it = plan.items[0] ?? assert.fail('kein Eintrag')
    assert.equal(it.state, 'blocked', basis)
    assert.match(it.blocked ?? '', /fällt laut Ihren Angaben keine Umsatzsteuer an/)
    assert.match(it.blocked ?? '', /Klären Sie zuerst die Angaben zur Umsatzsteuer/)
    assert.deepEqual(stepWrites(plan, tenancies, ['t1']), [])
  }
  // Brutto geführt sperrt nichts, und am Ende der Option (Stufe steuerfrei) bleibt es wie bisher.
  const gross = [{ ...tenancy, vat: [parking('2020-01', 'gross')] }]
  const vatAtGross = (id: string, month: string): MonthVat | null => { const t = gross.find((x) => x.id === id); return t ? vatTreatmentAt(t, 'stellplatz', 'smallBusiness', month) : null }
  assert.equal(planPrepaymentSteps(input({ letters: [shopLetter('gross')], tenancies: gross, vatAt: vatAtGross })).items[0]?.state, 'pending')
})

// #1038, Durchsicht: Die Sätze zum Versand prüfen gegen die Vorgabe, mit der der Brief entstand (`adjustFromMonths`, aus dem
// eingefrorenen Anschreiben), nicht gegen den festen übernächsten Monat.
test('#1038: Versand gegen die Vorgabe der Vorlage, auch für einen Brief ohne Monat', () => {
  const next = (over: Partial<StepInput>, from: string | null = '2026-04') => one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from, adjustFromMonths: 1 }], ...over })
  assert.deepEqual(next({}).notes, [])
  assert.deepEqual(next({ sentAt: '2026-04-02' }, '2026-05').notes, [])
  const three = one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from: '2026-06', adjustFromMonths: 3 }], sentAt: '2026-04-02' })
  assert.match(three.notes.join(' '), /später als die Vorgabe der Vorlage vorsieht \(der 3\. Monat nach dem Versand wäre Juli 2026\)/)
  assert.doesNotMatch(three.notes.join(' '), /Mietfuchs/)
  // Eingefroren im Anschreiben
  const stand = { mietfuchsFormat: 2, statements: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG' }], letters: { t1: { adjustment: { mode: 'suggestion', newCents: 5000, from: '2026-04' }, dates: { adjustFromMonths: 1 } } } }
  assert.equal(frozenStepLetters(stand)[0]?.adjustFromMonths, 1)
})

// #1050: Liegt der Monat der neuen Vorauszahlung hinter dem Ende des folgenden Abrechnungszeitraums, kann die nächste
// Abrechnung schon eine eigene Anpassung ankündigen; die Stufen überholen sich dann. Ein Hinweis, keine Sperre.
test('#1050: Monat nach dem Ende des folgenden Zeitraums: Hinweis beim Übernehmen, sonst keiner', () => {
  const late = (from: string, over: Partial<StepInput> = {}) => one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from }], sentAt: '2026-12-01', today: '2026-12-05', nextPeriodTo: '2026-12-31', ...over })
  const note = late('2027-12').notes.join(' ')
  assert.match(note, /Dezember 2027 liegt nach dem Ende des folgenden Abrechnungszeitraums am 31\.12\.2026/)
  assert.match(note, /§ 560 Abs\. 4 BGB/)
  assert.match(note, /VIII ZR 294\/10/)
  assert.equal(late('2027-12').state, 'pending', 'nur ein Hinweis, keine Sperre')
  assert.deepEqual(late('2026-12').notes.filter((n) => n.includes('folgenden Abrechnungszeitraums')), [], 'im folgenden Zeitraum kein Hinweis')
  assert.deepEqual(late('2027-12', { nextPeriodTo: undefined }).notes.filter((n) => n.includes('folgenden Abrechnungszeitraums')), [], 'ohne Angabe kein Hinweis')
})

// Durchsicht #1050, Befund 1: Überholen kann die nächste Abrechnung frühestens mit einem Brief am Tag nach dem Ende des
// folgenden Zeitraums und dem nächsten Monat, also ab dem zweiten Monat danach. Bis dahin kein Hinweis, auch nicht bei der
// Vorgabe nach einem späten Brief (20.12.2026 zu 2025: Februar 2027). Befund 2: kein „Bis dahin“, das am Ende des Zeitraums
// hinge.
test('#1050 Durchsicht: Hinweis erst ab dem dritten Monat nach dem folgenden Zeitraum, Wortlaut', () => {
  const hintOf = (from: string | null, sentAt = '2026-12-20') => one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from }], sentAt, today: '2026-12-21', nextPeriodTo: '2026-12-31' }).notes.filter((n) => n.includes('folgenden Abrechnungszeitraums'))
  assert.deepEqual(hintOf(null), [], 'Vorgabe nach spätem Brief: Februar 2027')
  assert.deepEqual(hintOf('2027-01'), [])
  assert.deepEqual(hintOf('2027-02'), [])
  const [note] = hintOf('2027-03')
  assert.ok(note, 'März 2027: Hinweis')
  assert.doesNotMatch(note, /Bis dahin/)
  assert.match(note, /Vor März 2027 kann die Abrechnung des folgenden Zeitraums/)
  assert.match(note, /in der Staffel/)
})

test('#699: Der Satz zum Versand folgt dem Datum des Mieters, nicht dem gemeinsamen', () => {
  assert.match(one({ sentAtOf: () => null }).notes.join(' '), /Versanddatum ist nicht eingetragen/)
  assert.match(one({ sentAtOf: () => '2026-05-04' }).notes.join(' '), /ging am 04\.05\.2026 hinaus.*schon begonnen/)
  const old = one({ letters: [{ tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', cents: 5000, from: null }], sentAtOf: () => '2026-06-04' })
  assert.equal(old.from, '2026-08')
})
