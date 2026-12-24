// Der Verwendungszweck nennt eine Forderung (#1220, Durchsicht zu PR #1229): nur in der Form, die Mietfuchs selbst schreibt
// (client/src/claimLetter.ts, client/src/installmentLetter.ts). Im Zweifel fällt ein Umsatz aus, als stünde nichts im Zweck.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggest, type MatchContext } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import type { Payment } from '../../shared/types.ts'

const TENANT = 'DE02120300000000202051'
const RENT = 80000
type Claim = { designation: string; label: string; openCents: number; number?: string }

const tx = (amountCents: number, purpose: string, bookingDate = '2026-12-05'): BankTransaction => ({
  id: 'x', accountId: 'a', importId: 'i', bookingDate, valueDate: bookingDate, amountCents, counterpartyName: 'Erika Beispiel',
  counterpartyIban: TENANT, ultimatePartyName: null, purpose, bankReference: null, endToEndId: null, reversal: false,
  fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
})
const ctx = (claims: readonly Claim[], payments: Payment[] = []): MatchContext => ({
  tenancies: [{ id: 't1', iban: TENANT, start: '2025-01-01', end: null, depositCents: 240000, depositStatus: 'erhalten' }], payers: [], payments, linkedPaymentIds: new Set(),
  depositEntries: [], linkedDepositEntryIds: new Set(), monthlySollCents: () => RENT, openTenantClaims: () => claims, monthChangesNothing: () => true,
})
const paid = (date: string, amountCents: number, designatedClaim?: string): Payment =>
  ({ id: 'p', tenancyId: 't1', date, amountCents, kind: designatedClaim ? 'tenantClaim' : 'rent', ...(designatedClaim ? { designatedClaim } : {}) })
const on = (designatedClaim: string) => ({ type: 'newPayment', kind: 'tenantClaim', designatedClaim })
const CHOOSE = { type: 'newPayment', kind: 'tenantClaim' }
const RENT_TARGET = { type: 'newPayment', kind: 'rent' }

const DAMAGE: Claim = { designation: 'd', label: 'Schaden: Wasserschaden Bad vom 20.11.2026', openCents: 25000 }
const KEY: Claim = { designation: 'k', label: 'Schlüssel: Haustürschlüssel verloren vom 03.11.2026', openCents: 4500 }
const REPAIR: Claim = { designation: 'r', label: 'Kleinreparatur: Wasserhahn vom 05.10.2026', openCents: 9000 }
const OTHER: Claim = { designation: 's', label: 'Sonstiges: Reinigung vom 01.12.2026', openCents: 6000 }
const HEATING: Claim = { designation: 'h', label: 'Schaden: Heizung vom 20.11.2026', openCents: 7000 }
const ALL = [DAMAGE, KEY, REPAIR, OTHER, HEATING]

// Mietzwecke mit den Wörtern der Forderungen, ihren Tagen, Familiennamen und Raten.
const RENT_PURPOSES = [
  'Miete', 'Miete Dezember 2026', 'Miete 12/2026', 'MIETE DEZ 26 EG LINKS', 'Dauerauftrag Miete', 'SVWZ+Miete Dezember 2026', 'Mi ete Dezember 2026 Schaden vom 20.11.2026',
  'Miete Schaden', 'Familie Schaden Miete Dezember', 'Miete Familie Schaden vom 01.12.2026', 'Miete Familie Schaden vom 20.11.2026', 'Schaden, Petra Miete vom 01.12.2026',
  'Petra Schaden vom 20.11.2026', 'Familie Schaden vom 20.11.2026', 'Schaden vom 20.11.2026', 'Eheleute Schaden, Miete 12/2026', 'Mietzahlung Schadendorf', 'Schadendorf vom 20.11.2026',
  'Miete Fam. Schlüssel', 'Schlüssel, Miete 12/2026', 'Peter Schlüssel vom 03.11.2026', 'Miete Schlüssel vom 03.11.2026', 'MIETE SCHLUESSEL VOM 03.11.2026', 'Miete Dez, Schlüssel vom 03.11.2026 zurückgegeben',
  'Miete Dezember / Danke für Schlüssel vom 03.11.2026', 'Hauptschlüssel: Miete vom 03.11.2026', 'Hauptschlüssel vom 03.11.2026', 'Schlüsseldienst vom 03.11.2026 Miete',
  'Miete 12/2026 unter Vorbehalt wegen Wasserschaden vom 03.11.2026', 'Miete Dezember trotz Wasserschaden vom 20.11.2026', 'Miete Dezember, Minderung Wasserschaden vom 20.11.2026',
  'Miete Dezember. Schaden Heizung vom 20.11.2026 bitte beheben', 'Dezember, Schaden Heizung vom 20.11.2026 bitte beheben', 'Schaden Heizung vom 20.11.2026 bitte beheben, Miete Dezember',
  'Miete unter Vorbehalt, Schaden Wasserschaden Bad vom 20.11.2026', 'Miete unter Vorbehalt, Schimmelschaden vom 12.10.2026 noch offen', 'Hochwasserschaden vom 20.11.2026 Miete',
  'Miete, Wasserschaden: Trocknung läuft vom 20.11.2026', 'Miete (Schaden am Fenster gemeldet) vom 01.12.2026', 'Miete Dezember Schadensmeldung vom 20.11.2026', 'Schadenersatz',
  'Rate Dezember', 'Miete Rate Dezember', '1. Rate Miete', 'Rate vom 01.12.2026', 'Miete Dezember 1. Rate vom 01.12.2026', 'Zweite Rate Schaden', 'Miete Rate Schaden vom 20.11.2026',
  'Sonstiges Miete', 'Sonstiges: Miete vom 01.12.2026', 'Sonstiges Miete Dezember vom 01.12.2026', 'Sonstiges vom 01.12.2026', 'Miete und Sonstiges vom 01.12.2026',
  'Kleinreparatur Wasserhahn Miete', 'Miete abzgl. Kleinreparatur vom 05.10.2026', 'Miete Dez. inkl. Kleinreparatur vom 05.10.2026', 'Miete abzgl. Kleinreparatur Wasserhahn vom 05.10.2026',
  'Miete vom 01.12.2026', 'Miete Mietvertrag vom 20.11.2026', 'Miete lt. Vertrag vom 01.12.2026', 'Miete laut Schreiben vom 01.12.2026', 'Mieterhöhung laut Schreiben vom 01.10.2026',
  'Miete neu gemäß Ihrem Schreiben vom 01.10.2026', 'Forderungen', 'Forderungen laut Schreiben', 'Forderung, EG links', 'Miete und Forderungen laut Schreiben vom 01.12.2026',
  'Mietrückstand vom 01.12.2026', 'Miete Dezember und Mietrückstand vom 01.12.2026', 'Kein Schaden vom 20.11.2026 bekannt', 'Miete ohne Schaden: Heizung vom 20.11.2026',
]

test('Wächter: gewöhnliche Mietzwecke mit Schaden, Schlüssel, Rate, Tag und Namen fallen aus, als stünde nichts im Zweck', () => {
  assert.ok(RENT_PURPOSES.length >= 60 && new Set(RENT_PURPOSES).size === RENT_PURPOSES.length)
  const settled = ALL.map((c) => ({ ...c, openCents: 0 }))
  for (const purpose of RENT_PURPOSES) {
    for (const [name, c] of [
      ['ohne Forderung', ctx([])], ['mit offenen Forderungen', ctx(ALL)], ['mit bezahlten Forderungen', ctx(settled)],
      ['Miete schon erfasst', ctx(ALL, [paid('2026-12-04', RENT)])], ['Miete vor zehn Tagen erfasst', ctx(ALL, [paid('2026-11-25', RENT)])],
    ] as const) {
      for (const cents of [RENT, 70000, 4500]) assert.deepEqual(suggest(tx(cents, purpose), c), suggest(tx(cents, 'Überweisung'), c), `${name}, ${cents}: ${purpose}`)
    }
  }
  assert.deepEqual([suggest(tx(RENT, 'Überweisung'), ctx(ALL))?.target, suggest(tx(RENT, 'Überweisung'), ctx(ALL))?.light], [RENT_TARGET, 'green'])
})

test('die Form von Mietfuchs trifft: am Anfang, nach dem Namen, als Rate, ohne Doppelpunkt, mit Strich, mit Umbruch', () => {
  for (const purpose of [
    'Schlüssel: Haustürschlüssel verloren vom 03.11.2026, EG links', 'SCHLUESSEL: HAUSTUERSCHLUESSEL VERLOREN VOM 03.11.2026, EG LINKS', 'Schlüssel Haustürschlüssel verloren vom 03.11.2026 EG links',
    'Schlüssel - Haustürschlüssel verloren vom 03.11.2026', 'Schlüssel: Haustürschl\nüssel verloren vom 03.11.\n2026, EG links', 'Erika Beispiel Schlüssel: Haustürschlüssel verloren vom 03.11.2026, EG links',
    'SVWZ+Schlüssel: Haustürschlüssel verloren vom 03.11.2026', 'Rate Schlüssel: Haustürschlüssel verloren vom 03.11.2026, EG links', 'Schlüssel: Haustür... vom 03.11.2026, Mietshaus EG',
  ]) {
    for (const cents of [4500, 2000]) {
      const s = suggest(tx(cents, purpose), ctx(ALL))
      assert.deepEqual([s?.target, s?.light, s?.parts], [on('k'), 'yellow', undefined], purpose)
    }
    // Schon bezahlt: keine Miete von selbst, auch in Höhe der Miete.
    const settled = suggest(tx(RENT, purpose), ctx([{ ...KEY, openCents: 0 }]))
    assert.deepEqual([settled?.target, settled?.light], [CHOOSE, 'yellow'], purpose)
  }
})

test('Forderung ohne druckbaren Grund: „Schaden vom <Tag>“ am Anfang; Mietrückstand kurz und lang', () => {
  assert.deepEqual(suggest(tx(2000, 'Schaden vom 20.11.2026, EG links'), ctx([{ ...DAMAGE, label: 'Schaden: ?? vom 20.11.2026' }]))?.target, on('d'))
  const arrears: Claim = { designation: 'm', label: 'Mietrückstand aus einem anderen Programm: Miete Januar vom 01.03.2026', openCents: 90000 }
  for (const kind of ['Mietrückstand', 'Mietrückstand aus einem anderen Programm']) {
    assert.deepEqual(suggest(tx(RENT, `${kind}: Miete Januar vom 01.03.2026, EG links`), ctx([arrears]))?.target, on('m'))
  }
})

for (const date of ['2026-12-03', '2026-11-25']) {
  test(`eine erfasste Zahlung auf eine andere Forderung schlägt den genannten Zweck nicht (${date})`, () => {
    const c = [{ ...DAMAGE, openCents: 4500 }, KEY]
    const purpose = 'Schaden: Wasserschaden Bad vom 20.11.2026, EG links'
    const s = suggest(tx(4500, purpose), ctx(c, [paid(date, 4500, 'k')]))
    assert.deepEqual([s?.target, s?.light], [on('d'), 'yellow'])
    // Auf dieselbe Forderung erfasst und damit beglichen: verknüpfen oder wählen, nie ein zweites Mal darauf.
    const same = suggest(tx(4500, purpose), ctx([{ ...DAMAGE, openCents: 0 }, KEY], [paid(date, 4500, 'd')]))
    assert.deepEqual(same?.target, date === '2026-12-03' ? { type: 'existingPayment', paymentId: 'p' } : CHOOSE)
  })
}

test('nie mehr auf eine Forderung, als offen ist: Miete und Forderung aufgeteilt, wenn es aufgeht, sonst nichts vorgewählt', () => {
  const split = [{ amountCents: RENT, target: RENT_TARGET }, { amountCents: 4500, target: on('k') }]
  for (const purpose of ['Miete Dezember und Schlüssel: Haustürschlüssel verloren vom 03.11.2026', 'Schlüssel: Haustürschlüssel verloren vom 03.11.2026, EG links', 'Schlüssel: Haustürschlüssel verloren vom 03.11.2026 + Miete Dezember']) {
    const s = suggest(tx(84500, purpose), ctx(ALL))
    assert.deepEqual([s?.parts, s?.light], [split, 'yellow'], purpose)
    for (const cents of [84400, 5000]) {
      const no = suggest(tx(cents, purpose), ctx(ALL))
      assert.equal(no?.parts, undefined)
      assert.ok(no?.target.type === 'newPayment' && no.target.designatedClaim === undefined, `${cents}: ${purpose}`)
    }
  }
  assert.deepEqual(suggest(tx(84500, 'Miete Dezember'), ctx(ALL))?.target, RENT_TARGET)
})

// #1250: Die Nummer der Forderung steht vor dem Zweck von Mietfuchs. Für sich erkennt der Kontoauszug nur die eigene Form.
const NR = 'F-20261224-093012'
const NUMBERED = { ...DAMAGE, number: NR }
const SMALL = { ...DAMAGE, number: '12' }

test('#1250 Nummer vor dem Zweck: die Forderung wird erkannt wie ohne sie, auch groß und mit Umbruch', () => {
  for (const [claim, purpose] of [
    [NUMBERED, `Nr. ${NR}, Schaden: Wasserschaden Bad vom 20.11.2026, EG links`],
    [NUMBERED, `NR. F-20261224-0930 12, SCHADEN: WASSERSCHADEN BAD VOM 20.11.2026, EG LINKS`],
    [NUMBERED, `SVWZ+Nr. ${NR}, Schaden: Wasser... vom 20.11.2026, EG links`],
    [SMALL, 'Nr. 12, Schaden: Wasserschaden Bad vom 20.11.2026, EG links'],
    [{ ...DAMAGE, number: '2026-12' }, 'Nr. 2026-12, Schaden: Wasserschaden Bad vom 20.11.2026, EG links'],
    [NUMBERED, NR], [NUMBERED, `Erika Beispiel ${NR}`], [NUMBERED, 'f20261224093012'],
  ] as const) {
    // Weniger als offen: Am Betrag allein wäre die Forderung nicht zu erkennen.
    const s = suggest(tx(20000, purpose), ctx([claim, KEY]))
    assert.deepEqual(s?.target, on('d'), purpose)
    assert.equal(s?.light, 'yellow', purpose)
  }
})

test('#1250 mehrere Forderungen: die Nummer im Zweck macht aus dem Schreiben keine einzelne', () => {
  const claims = [NUMBERED, KEY]
  const list = suggest(tx(29500, `Nr. ${NR}, Schaden vom 20.11.2026, Schlüssel vom 03.11.2026, EG links`), ctx(claims))
  assert.deepEqual(list?.parts?.map((p) => p.target), [on('d'), on('k')])
  const letter = suggest(tx(20000, `Nr. ${NR}, Forderungen laut Schreiben vom 24.12.2026, EG links`), ctx(claims))
  assert.deepEqual(letter?.target, CHOOSE)
})

test('#1250 die Nummer trifft nie eine Miete', () => {
  const claims = [NUMBERED, { ...KEY, number: '12' }, { ...REPAIR, number: '2026-12' }, { ...OTHER, number: '1' }]
  const plain = [DAMAGE, KEY, REPAIR, OTHER]
  for (const purpose of [
    ...RENT_PURPOSES, 'Miete 12', 'Miete Nr. 12', 'Nr. 12', '12', 'Wohnung 12', '2026-12', 'Miete 2026-12', 'Nr. 1', 'Whg Nr. 12 Dezember',
    `Miete ${NR}`, `${NR} Miete Dezember 2026`, `Dezember ${NR}`, `${NR}, Miete`, `Kaltmiete 12/2026, ${NR}`, `X${NR}`, `${NR}7`,
    'Nr. 12, Miete Dezember 2026', 'Nr. 12, Schaden: Wasserschaden Bad vom 20.11.2026, Miete',
  ]) {
    for (const cents of [RENT, 70000, 4500]) {
      const s = suggest(tx(cents, purpose), ctx(claims))
      assert.deepEqual(s, suggest(tx(cents, purpose), ctx(plain)), `${cents}: ${purpose}`)
      if (cents === RENT) assert.equal(s?.target.type === 'newPayment' ? s.target.kind : s?.target.type, 'rent', purpose)
    }
  }
})

test('#1250 zwei Forderungen mit derselben Nummer: der Verwendungszweck nennt eine genau, die Nummer zieht die andere nicht dazu', () => {
  const claims = [NUMBERED, { ...KEY, number: NR.toLowerCase() }]
  const s = suggest(tx(20000, `Nr. ${NR}, Schaden: Wasserschaden Bad vom 20.11.2026, EG links`), ctx(claims))
  assert.deepEqual(s?.target, on('d'))
  // Steht nur die Nummer da, sind beide gemeint
  assert.deepEqual(suggest(tx(20000, NR), ctx(claims))?.target, CHOOSE)
})
