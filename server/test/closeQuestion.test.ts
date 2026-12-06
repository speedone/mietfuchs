// Die Rückfrage beim Abschließen (#319), ohne Server: Lücke und Fehler, Prüfmarke über die bestätigten
// Fehler, und ein Fehler, der erst mit der Schätzung entsteht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closeWithQuestions, errorToken, prepaymentToken, type CloseSteps, type PrepaymentAnswer } from '../src/closeQuestion.ts'
import { periodKey } from '../../shared/period.ts'
import type { FuelGapQuestion, Notice, PrepaymentArrear } from '../../shared/types.ts'

type Stand = { gaps: FuelGapQuestion[]; notices: Notice[] }
const luecke: FuelGapQuestion = { plantId: 'hp', plantName: 'Gas', period: periodKey('2025-01'), from: '2025-07-01', to: '2025-12-31', amountCents: 1000, deadline: '2026-12-31' }
const overlap: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Mietverhältnisse überschneiden sich', text: 'x', subject: { kind: 'tenancy', id: 't1' } }
const stale: Notice = { code: 'heating.estimate-stale', level: 'error', title: 'Schätzung passt nicht', text: 'y', subject: { kind: 'heatingPlant', id: 'hp' } }
const warnung: Notice = { code: 'basis.unit-no-area', level: 'warning', title: 'Wohnfläche fehlt', text: 'z' }

// Ein Bestand im Speicher; „Transaktion“ ohne Rückrollen, die Reihenfolge der Schritte zählt.
function bestand(vorher: Stand, nachSchaetzung: Stand) {
  const log: string[] = []
  let geschaetzt = false
  const steps: CloseSteps<null, Stand> = {
    compute: async () => (geschaetzt ? nachSchaetzung : vorher),
    gapsOf: (s) => s.gaps,
    noticesOf: (s) => s.notices,
    estimate: async () => { geschaetzt = true; log.push('schätzen') },
    close: async () => { log.push('abschließen') },
  }
  const transaction = async <T>(fn: (tx: null) => Promise<T>): Promise<T> => {
    try {
      return await fn(null)
    } catch (e) {
      geschaetzt = false
      log.push('zurück')
      throw e
    }
  }
  return { log, run: (answer: 'estimate' | 'none' | null, confirmed: string | null) => closeWithQuestions(transaction, answer, confirmed, steps) }
}

test('Prüfmarke: Code und Eintrag, Reihenfolge egal, Warnungen zählen nicht mit', () => {
  assert.equal(errorToken([overlap, stale]), errorToken([stale, overlap]))
  assert.notEqual(errorToken([overlap]), errorToken([overlap, stale]))
  assert.notEqual(errorToken([overlap]), errorToken([{ ...overlap, subject: { kind: 'tenancy', id: 't2' } }]))
  assert.equal(errorToken([{ ...overlap, text: 'anderer Text' }]), errorToken([overlap]))
})

test('ohne Fehler und Lücke: abschließen; nur Warnungen fragen nicht', async () => {
  const b = bestand({ gaps: [], notices: [warnung] }, { gaps: [], notices: [] })
  assert.equal(await b.run(null, null), null)
  assert.deepEqual(b.log, ['abschließen'])
})

test('Fehler: Rückfrage mit Marke; die passende Marke schließt ab, eine veraltete fragt neu', async () => {
  const b = bestand({ gaps: [], notices: [overlap, warnung] }, { gaps: [], notices: [] })
  const q = await b.run(null, null)
  assert.deepEqual(q, { errorNotices: [overlap], errorToken: errorToken([overlap]) })
  assert.deepEqual(b.log, ['zurück'])
  const veraltet = await b.run(null, errorToken([stale]))
  assert.deepEqual(veraltet?.errorNotices, [overlap])
  assert.equal(await b.run(null, errorToken([overlap])), null)
  assert.deepEqual(b.log.at(-1), 'abschließen')
})

test('Lücke und Fehler in einer Rückfrage; mit „ohne Schätzung“ und Marke abgeschlossen', async () => {
  const b = bestand({ gaps: [luecke], notices: [overlap] }, { gaps: [], notices: [overlap] })
  assert.deepEqual(await b.run(null, null), { fuelGaps: [luecke], errorNotices: [overlap], errorToken: errorToken([overlap]) })
  assert.equal(await b.run('none', errorToken([overlap])), null)
  assert.ok(!b.log.includes('schätzen'))
})

test('S2: Ein Fehler, der erst mit der Schätzung entsteht, wird vorgelegt, die Schätzung fällt zurück, und mit seiner Marke gelingt der Abschluss', async () => {
  const b = bestand({ gaps: [luecke], notices: [] }, { gaps: [], notices: [stale] })
  assert.deepEqual(await b.run(null, null), { fuelGaps: [luecke] })
  const q = await b.run('estimate', null)
  assert.deepEqual(q, { errorNotices: [stale], errorToken: errorToken([stale]) })
  assert.deepEqual(b.log, ['zurück', 'schätzen', 'zurück'])
  assert.equal(await b.run('estimate', errorToken([stale])), null)
  assert.deepEqual(b.log.slice(-2), ['schätzen', 'abschließen'])
})

test('Marke vor der Schätzung: Gilt nach der Schätzung ein anderer Satz Fehler, fragt der Server neu', async () => {
  const b = bestand({ gaps: [luecke], notices: [overlap] }, { gaps: [], notices: [overlap, stale] })
  const erste = await b.run(null, null)
  const zweite = await b.run('estimate', erste?.errorToken ?? assert.fail('keine Marke'))
  assert.deepEqual(zweite, { errorNotices: [overlap, stale], errorToken: errorToken([overlap, stale]) })
  assert.equal(await b.run('estimate', errorToken([stale, overlap])), null)
})

// ---------- #790: Wahl bei Rückstand der Vorauszahlung (Durchsicht S4) ----------

type ArrearsStand = { arrears: PrepaymentArrear[]; notices: Notice[] }
const anna: PrepaymentArrear = { tenancyId: 'ta', tenantName: 'Anna', unitName: 'EG', agreedCents: 120000, paidCents: 110000, openCents: 10000 }
const bert: PrepaymentArrear = { tenancyId: 'tb', tenantName: 'Bert', unitName: 'OG', agreedCents: 60000, paidCents: 50000, openCents: 10000 }

// Ein Bestand im Speicher mit Rückstand. `setPaid` trägt die Korrektur ein (dann ist der Rückstand des Mieters weg);
// `nachGezahlt` sind die Hinweise danach. Die Transaktion rollt auch die Korrekturen zurück.
function rueckstand(arrears: PrepaymentArrear[], vorher: Notice[], nachGezahlt: Notice[]) {
  const log: string[] = []
  let gesetzt: string[] = []
  const stand = (): ArrearsStand => ({
    arrears: arrears.filter((a) => !gesetzt.includes(a.tenancyId)),
    notices: gesetzt.length > 0 ? nachGezahlt : vorher,
  })
  const steps: CloseSteps<null, ArrearsStand> = {
    compute: async () => stand(),
    gapsOf: () => [],
    noticesOf: (s) => s.notices,
    estimate: async () => {},
    close: async () => { log.push('abschließen') },
    arrearsOf: (s) => s.arrears,
    setPaid: async (_tx, paid) => { gesetzt = [...gesetzt, ...paid.map((a) => a.tenancyId)]; log.push(`gezahlt ${paid.map((a) => a.tenantName).join(',')}`) },
  }
  const transaction = async <T>(fn: (tx: null) => Promise<T>): Promise<T> => {
    const vorherGesetzt = gesetzt
    try {
      return await fn(null)
    } catch (e) {
      gesetzt = vorherGesetzt
      log.push('zurück')
      throw e
    }
  }
  return {
    log,
    gesetzt: () => gesetzt,
    run: (prepayment: PrepaymentAnswer | null, confirmed: string | null = null) => closeWithQuestions(transaction, null, confirmed, steps, prepayment),
  }
}

test('#790: Rückstand ohne Wahl fragt mit Liste und Marke; eine fremde Marke oder eine fehlende Wahl fragt neu', async () => {
  const b = rueckstand([anna, bert], [], [])
  const q = await b.run(null)
  assert.deepEqual(q, { prepaymentArrears: [anna, bert], prepaymentToken: prepaymentToken([anna, bert]) })
  assert.deepEqual(await b.run({ token: 'fremd', choices: { ta: 'paid', tb: 'paid' } }), q)
  assert.deepEqual(await b.run({ token: prepaymentToken([anna, bert]), choices: { ta: 'paid' } }), q, 'Bert fehlt')
  assert.deepEqual(b.gesetzt(), [])
  assert.ok(!b.log.includes('abschließen'))
})

test('#790: gemischte Wahl setzt nur die gezahlten, rechnet neu und schließt ab; „vereinbarte“ ruft setPaid nicht', async () => {
  const b = rueckstand([anna, bert], [], [])
  assert.equal(await b.run({ token: prepaymentToken([anna, bert]), choices: { ta: 'paid', tb: 'agreed' } }), null)
  assert.deepEqual(b.log, ['gezahlt Anna', 'abschließen'])
  const c = rueckstand([anna], [], [])
  assert.equal(await c.run({ token: prepaymentToken([anna]), choices: { ta: 'agreed' } }), null)
  assert.deepEqual(c.log, ['abschließen'])
  assert.deepEqual(c.gesetzt(), [])
})

test('#790: ein Fehler erst nach „Gezahlte ansetzen“ wird vorgelegt, die Korrektur rollt zurück; mit seiner Marke gelingt der Abschluss', async () => {
  const b = rueckstand([anna], [], [overlap])
  const antwort = { token: prepaymentToken([anna]), choices: { ta: 'paid' as const } }
  assert.deepEqual(await b.run(antwort), { errorNotices: [overlap], errorToken: errorToken([overlap]) })
  assert.deepEqual(b.gesetzt(), [], 'nichts bleibt stehen')
  assert.deepEqual(b.log, ['gezahlt Anna', 'zurück'])
  assert.equal(await b.run(antwort, errorToken([overlap])), null)
  assert.deepEqual(b.gesetzt(), ['ta'])
  assert.equal(b.log.at(-1), 'abschließen')
})

test('#790: Rückstand und Fehler in einer Rückfrage', async () => {
  const b = rueckstand([anna], [overlap], [overlap])
  assert.deepEqual(await b.run(null), {
    errorNotices: [overlap], errorToken: errorToken([overlap]), prepaymentArrears: [anna], prepaymentToken: prepaymentToken([anna]),
  })
})

// #316 (S1-6a.3, Spezifikation 6.3 Nr. 1): Was die Zahlen eines Mieters mit Umsatzsteuer falsch einfröre, sperrt den
// Abschluss ohne „trotzdem“. Weder eine Marke noch eine Antwort zur Lücke hebt das auf; nichts wird angelegt oder geschlossen.
const ohneAngabe: Notice = { code: 'vat.input-unknown', level: 'error', title: 'Enthaltene Umsatzsteuer nicht angegeben', text: 'Strom', subject: { kind: 'costItem', id: 'c1' } }
const ohneStatus: Notice = { code: 'vat.status-missing', level: 'warning', title: 'Status zur Umsatzsteuer fehlt', text: 'Laden', subject: { kind: 'tenancy', id: 't1' } }

test('Steuersperre: vat.input-unknown sperrt auch mit passender Marke, die Antwort nennt sie ohne Marke', async () => {
  const b = bestand({ gaps: [], notices: [ohneAngabe, overlap] }, { gaps: [], notices: [] })
  const q = await b.run(null, errorToken([ohneAngabe, overlap]))
  assert.deepEqual(q, { vatBlocked: [ohneAngabe] })
  assert.equal(b.log.includes('abschließen'), false)
  assert.equal(await b.run(null, errorToken([overlap])).then((x) => x?.vatBlocked?.length), 1)
})

test('Steuersperre: vat.status-missing (Stufe warning) sperrt ebenso; eine Schätzung fällt zurück', async () => {
  const b = bestand({ gaps: [luecke], notices: [ohneStatus] }, { gaps: [], notices: [ohneStatus] })
  const q = await b.run('estimate', null)
  assert.deepEqual(q, { vatBlocked: [ohneStatus] })
  assert.equal(b.log.includes('abschließen'), false)
  assert.equal(b.log.at(-1), 'zurück')
})
