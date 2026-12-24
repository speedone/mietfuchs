// Schreiben zu einer Forderung gegen den Mieter und Zahlungserinnerung dazu (#1071), ohne DOM.
import { expect, test } from 'vitest'
import { claimLetter, claimLetterChoices, claimLimitationNotice } from './claimLetter'
import type { TenantClaimView } from './types'

const flat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ")
const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: 'Tel. 0123 456789', iban: 'DE02120300000000202051' }
const PROPERTY = { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const TENANCY = { tenantName: 'Erika Mustermann', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', letterSalutation: 'Sehr geehrte Frau Mustermann' }
const claim = (over: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'forderung:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'damage', reason: 'Brandfleck',
  label: 'Schaden: Brandfleck vom 01.03.2026', date: '2026-03-01', amountCents: 25000, paidCents: 5000, openCents: 20000,
  payments: [{ paymentId: 'p1', date: '2026-04-01', cents: 5000 }], ...over,
})
const base = { tenancy: TENANCY, property: PROPERTY, landlord: LANDLORD, today: '2026-08-01', payBy: '2026-08-15', extra: '', qr: false }

test('Schreiben zur Forderung: Aufstellung mit Betrag, Gezahltem und Offenem, Bitte um Zahlung mit IBAN und Zweck', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim()] })
  expect(l.subject).toBe('Forderung: Schaden: Brandfleck vom 01.03.2026\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(l.salutation).toBe('Sehr geehrte Frau Mustermann,')
  expect(l.intro).toBe('aus dem Mietverhältnis für EG links, Lindenweg 12, 12345 Musterstadt ist mit Stand vom 01.08.2026 die folgende Forderung offen:')
  expect(l.rows.map((r) => [r.key, r.label, flat(r.open)])).toEqual([['forderung:c1', 'Schaden: Brandfleck vom 01.03.2026', '200,00 €']])
  expect(flat(l.rows[0]?.amount ?? '')).toBe('250,00 €')
  expect(flat(l.rows[0]?.paid ?? '')).toBe('50,00 € am 01.04.2026')
  expect(flat(l.total)).toBe('200,00 €')
  expect(flat(l.payment)).toBe('Bitte überweisen Sie den offenen Betrag von 200,00 € bis zum 15.08.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin). Geben Sie als Verwendungszweck bitte „Schaden: Brandfleck vom 01.03.2026, EG links“ an.')
  expect(l.qr).toBeNull()
})

test('Zahlungserinnerung: eigener Betreff, mehrere Forderungen, Summe, QR-Code mit derselben Summe und demselben Zweck', () => {
  const two = [claim(), claim({ designation: 'forderung:c2', claimId: 'c2', kind: 'key', label: 'Schlüssel: Haustür vom 02.03.2026', date: '2026-03-02', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [] })]
  const l = claimLetter({ ...base, mode: 'reminder', claims: two, qr: true })
  expect(l.subject).toBe('Zahlungserinnerung: Forderungen aus dem Mietverhältnis\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(l.intro).toMatch(/sind mit Stand vom 01\.08\.2026 die folgenden Forderungen noch offen:$/)
  expect(flat(l.total)).toBe('290,00 €')
  expect(l.rows[1]?.paid).toBeNull()
  expect(l.qr?.amountCents).toBe(29000)
  expect(l.qr?.purpose).toBe('Schaden vom 01.03.2026, Schlüssel vom 02.03.2026, EG links')
  expect(l.closing).toMatch(/schon gezahlt, ist dieses Schreiben damit erledigt/)
})

test('ohne IBAN nur die Bitte um Zahlung; zusätzlicher Absatz in Absätzen', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim()], landlord: { ...LANDLORD, iban: '' }, extra: 'Erster.\n\nZweiter.' })
  expect(flat(l.payment)).toBe('Bitte zahlen Sie den offenen Betrag von 200,00 € bis zum 15.08.2026. Geben Sie dabei bitte „Schaden: Brandfleck vom 01.03.2026, EG links“ an.')
  expect(l.extra).toEqual(['Erster.', 'Zweiter.'])
})

test('keine Rechtsfolgen und kein „ich“ oder „wir“ im Brief', () => {
  for (const mode of ['statement', 'reminder'] as const) {
    const l = claimLetter({ ...base, mode, claims: [claim()] })
    const text = [l.subject, l.intro, l.payment, l.closing, ...l.rows.map((r) => r.label)].join(' ')
    expect(text).not.toMatch(/Verzug|Zinse|Kündig|Mahn|Gebühr|Gericht|§/)
    expect(text).not.toMatch(/\b(ich|wir|mir|uns|mein|unser)\b/i)
  }
})

test('Auswahl: nur offene, nicht abgelöste Forderungen dieses Mietverhältnisses, die gewählte zuerst', () => {
  const all = [
    claim({ designation: 'a', openCents: 0 }),
    claim({ designation: 'b' }),
    claim({ designation: 'c', superseded: true }),
    claim({ designation: 'd', tenancyId: 't2' }),
    claim({ designation: 'e', kind: 'other' }),
  ]
  expect(claimLetterChoices(all, 't1', 'e').map((c) => c.designation)).toEqual(['e', 'b'])
})

test('Hinweis zur Verjährung im Fenster: nur mit Ende nach § 548 BGB, nennt § 204 BGB', () => {
  expect(claimLimitationNotice([claim()])).toBeNull()
  const c = claim({ limitation: { rule: 'return', returnFrom: '2026-06-30', returnBasis: 'end', returnUntil: '2026-12-30', regularUntil: null } })
  expect(claimLimitationNotice([c])).toBe('Die Verjährung nach § 548 Abs. 1 BGB endet für „Schaden: Brandfleck vom 01.03.2026“ mit Ablauf des 30.12.2026. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).')
})

// Bedienprüfung: Bei zwei angekreuzten Forderungen nannte der Hinweis nur die erste, auch wenn beide am selben Tag
// verjähren; wer den Schlüssel dazunimmt, soll dessen Ende ebenso sehen.
test('Hinweis zur Verjährung im Fenster: nennt jede gewählte Forderung, gleiche Tage zusammen', () => {
  const lim = (until: string) => ({ rule: 'return' as const, returnFrom: '2026-06-30', returnBasis: 'returned' as const, returnUntil: until, regularUntil: null })
  const a = claim({ limitation: lim('2026-12-30') })
  const b = claim({ designation: 'forderung:c2', claimId: 'c2', label: 'Schlüssel: Haustür vom 01.03.2026', kind: 'key', limitation: lim('2026-12-30') })
  const c = claim({ designation: 'forderung:c3', claimId: 'c3', label: 'Schaden: Tür vom 01.05.2026', limitation: lim('2027-01-15') })
  const d = claim({ designation: 'forderung:c4', claimId: 'c4', label: 'Sonstiges: Reinigung vom 01.05.2026', kind: 'other', limitation: { ...lim('2026-12-30'), rule: 'either', regularUntil: '2029-12-31' } })
  expect(claimLimitationNotice([c, a, b])).toBe('Die Verjährung nach § 548 Abs. 1 BGB endet für „Schaden: Brandfleck vom 01.03.2026“ und „Schlüssel: Haustür vom 01.03.2026“ mit Ablauf des 30.12.2026, für „Schaden: Tür vom 01.05.2026“ mit Ablauf des 15.01.2027. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).')
  expect(claimLimitationNotice([d])).toBe('Die Verjährung nach § 548 Abs. 1 BGB endet für „Sonstiges: Reinigung vom 01.05.2026“ mit Ablauf des 30.12.2026, wenn die Forderung den Zustand der Wohnung betrifft. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).')
  expect(claimLimitationNotice([a, d])).toBe('Die Verjährung nach § 548 Abs. 1 BGB endet für „Schaden: Brandfleck vom 01.03.2026“ mit Ablauf des 30.12.2026, für „Sonstiges: Reinigung vom 01.05.2026“ mit Ablauf des 30.12.2026, wenn die Forderung den Zustand der Wohnung betrifft. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).')
})

test('#1036: Forderung in Raten: gefordert wird nur die überfällige Rate; ohne überfällige Rate steht sie nicht zur Wahl', () => {
  const inRates = claim({ installmentPlanId: 'ip1', installmentOverdueCents: 7500 })
  const l = claimLetter({ ...base, mode: 'reminder', claims: [inRates] })
  expect(flat(l.rows[0]?.open ?? '')).toBe('75,00 €')
  expect(l.rows[0]?.label).toMatch(/in Raten vereinbart/)
  expect(flat(l.total)).toBe('75,00 €')
  // Spalte, Summe und Bitte heißen „fällig“; ohne Raten wie bisher „offen“
  expect(l.dueOnly).toBe(true)
  expect(flat(JSON.stringify(l))).toMatch(/den fälligen Betrag/)
  const plain = claimLetter({ ...base, mode: 'reminder', claims: [claim()] })
  expect(plain.dueOnly).toBe(false)
  expect(flat(JSON.stringify(plain))).toMatch(/den offenen Betrag/)
  const limited = { limitation: { rule: 'return' as const, returnFrom: '2026-06-30', returnBasis: 'returned' as const, returnUntil: '2026-12-30', regularUntil: null } }
  expect(claimLimitationNotice([claim({ ...inRates, ...limited })])).toMatch(/früheste Tag.*§§ 205, 212 BGB/)
  const notDue = claim({ designation: 'forderung:c2', installmentPlanId: 'ip2', installmentOverdueCents: 0 })
  expect(claimLetterChoices([notDue, inRates], 't1', 'forderung:c2').map((c) => c.designation)).toEqual(['forderung:c1'])
})

// #1220: Der Zweck nennt die Forderung, damit Mieter und Vermieter sehen, wofür gezahlt wird.
const purposeIn = (l: { payment: string }): string => /„(.*)“/.exec(l.payment)?.[1] ?? ''
const withQr = { ...base, mode: 'statement' as const, qr: true }

test('#1220: zwei Schreiben zu verschiedenen Forderungen tragen verschiedene Zwecke, Text und QR-Code denselben', () => {
  const key = claim({ designation: 'forderung:c2', kind: 'key', label: 'Schlüssel: Haustürschlüssel verloren vom 03.11.2026', date: '2026-11-03' })
  for (const mode of ['statement', 'reminder'] as const) {
    const [a, b] = [claimLetter({ ...withQr, mode, claims: [claim()] }), claimLetter({ ...withQr, mode, claims: [key] })]
    expect(purposeIn(a)).toBe('Schaden: Brandfleck vom 01.03.2026, EG links')
    expect(purposeIn(b)).toBe('Schlüssel: Haustürschlüssel verloren vom 03.11.2026, EG links')
    expect([a.qr?.purpose, b.qr?.purpose]).toEqual([purposeIn(a), purposeIn(b)])
  }
})

test('#1220: ein Grund mit 200 Zeichen wird gekürzt, Art, Tag und Wohnung bleiben, Text und QR-Code sind gleich', () => {
  for (const [name, reason] of [['Petra Vermieterin', 'Brandfleck im Parkett '.repeat(10).slice(0, 200)], ['Ä'.repeat(70), 'ü'.repeat(200)], ['Petra Vermieterin', 'é'.repeat(200)]] as const) {
    const l = claimLetter({ ...withQr, landlord: { ...LANDLORD, landlordName: name }, claims: [claim({ label: `Schaden: ${reason} vom 01.03.2026` })] })
    const purpose = purposeIn(l)
    expect(purpose).toMatch(/^Schaden: \S.*\S\.\.\. vom 01\.03\.2026, EG links$/)
    expect(purpose.length).toBeLessThanOrEqual(140)
    expect(l.qr?.purpose).toBe(purpose)
  }
})

test('#1220: Zeichen, die der QR-Code nicht kennt, stehen auch im Text nicht', () => {
  const l = claimLetter({ ...withQr, claims: [claim({ label: 'Schaden: Tür „Bad“ – Kratzer; 2 × vom 01.03.2026' })] })
  expect(purposeIn(l)).toBe("Schaden: Tür 'Bad' - Kratzer 2 vom 01.03.2026, EG links")
  expect(l.qr?.purpose).toBe(purposeIn(l))
})

test('#1220: mehrere Forderungen mit Art und Tag; passt das nicht, der Tag des Schreibens', () => {
  const many = Array.from({ length: 8 }, (_, n) => claim({ designation: `forderung:m${n}`, date: `2026-03-0${n + 1}`, label: `Schaden: Fleck vom 0${n + 1}.03.2026` }))
  const l = claimLetter({ ...withQr, claims: many })
  expect(purposeIn(l)).toBe('Forderungen laut Schreiben vom 01.08.2026, EG links')
  expect(l.qr?.purpose).toBe(purposeIn(l))
})

test('#1220: ohne Namen der Wohnung ohne Wohnung; ein sehr langer Name bleibt innerhalb der Grenze', () => {
  expect(purposeIn(claimLetter({ ...withQr, claims: [claim({ unitName: '-' })] }))).toBe('Schaden: Brandfleck vom 01.03.2026')
  const l = claimLetter({ ...withQr, claims: [claim({ unitName: 'W'.repeat(150) })] })
  expect(purposeIn(l).length).toBeLessThanOrEqual(140)
  expect(l.qr?.purpose).toBe(purposeIn(l))
})

test('#1220: Mietrückstand kurz, kein Doppelpunkt ohne druckbaren Grund', () => {
  const arrears = claim({ kind: 'arrears', label: 'Mietrückstand aus einem anderen Programm: Miete Januar vom 01.03.2026' })
  expect(purposeIn(claimLetter({ ...withQr, claims: [arrears] }))).toBe('Mietrückstand: Miete Januar vom 01.03.2026, EG links')
  expect(purposeIn(claimLetter({ ...withQr, claims: [arrears, claim({ designation: 'forderung:c2' })] }))).toBe('Mietrückstand vom 01.03.2026, Schaden vom 01.03.2026, EG links')
  for (const reason of ['\u{1F511}\u{1F511}', '\u041F\u044F\u0442\u043D\u043E', ' ']) {
    const l = claimLetter({ ...withQr, claims: [claim({ label: `Schaden: ${reason} vom 01.03.2026` })] })
    expect(purposeIn(l)).toBe('Schaden vom 01.03.2026, EG links')
    expect(l.qr?.purpose).toBe(purposeIn(l))
  }
})

// #1250: die Nummer der Forderung
const NR = 'F-20261224-093012'
const second = claim({ designation: 'forderung:c2', claimId: 'c2', kind: 'key', label: 'Schlüssel: Haustür vom 02.03.2026', date: '2026-03-02', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [] })

test('#1250 mit Nummer: im Betreff, in der Zeile, vorn im Verwendungszweck und im QR-Code, in beiden Schreiben gleich', () => {
  for (const mode of ['statement', 'reminder'] as const) {
    const l = claimLetter({ ...base, mode, claims: [claim({ number: NR })], qr: true })
    expect(l.subject.split('\n').at(-1)).toBe(`Nummer: ${NR}`)
    expect(l.rows[0]?.number).toBe(NR)
    expect(l.payment).toContain(`„Nr. ${NR}, Schaden: Brandfleck vom 01.03.2026, EG links“`)
    expect(l.qr?.purpose).toBe(`Nr. ${NR}, Schaden: Brandfleck vom 01.03.2026, EG links`)
    expect(l.values.Nummer).toBe(NR)
  }
})

test('#1250 ohne Nummer Wort für Wort wie bisher', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim()], qr: true })
  expect(JSON.stringify(l)).not.toMatch(/Nr\. |Nummer: /)
  expect(l.rows[0]?.number).toBeNull()
  expect(l.values.Nummer).toBe('')
})

test('#1250 mehrere Forderungen: jede Nummer in ihrer Zeile; im Zweck nur, wenn genau eine eine Nummer hat', () => {
  const both = claimLetter({ ...base, mode: 'statement', claims: [claim({ number: NR }), { ...second, number: '12' }], qr: true })
  expect(both.rows.map((r) => r.number)).toEqual([NR, '12'])
  expect(both.subject).not.toContain('Nummer')
  expect(both.qr?.purpose).toBe('Schaden vom 01.03.2026, Schlüssel vom 02.03.2026, EG links')
  expect(both.values.Nummer).toBe(`${NR}, 12`)
  const one = claimLetter({ ...base, mode: 'statement', claims: [claim(), { ...second, number: '12' }], qr: true })
  expect(one.rows.map((r) => r.number)).toEqual([null, '12'])
  expect(one.qr?.purpose).toBe('Nr. 12, Schaden vom 01.03.2026, Schlüssel vom 02.03.2026, EG links')
})

test('#1250 der Zweck bleibt samt Nummer in der Länge einer Überweisung; gekürzt wird der Grund, nie die Nummer', () => {
  const long = claim({ number: 'N'.repeat(40), label: `Schaden: ${'Kratzer im Boden '.repeat(12).trim()} vom 01.03.2026` })
  for (const unitName of ['EG links', 'Wohnung im Dachgeschoss des Hinterhauses mit dem langen Namen und noch einem Zusatz dazu, links hinten']) {
    const l = claimLetter({ ...base, mode: 'statement', claims: [{ ...long, unitName }], qr: true })
    const purpose = l.qr?.purpose ?? ''
    expect([...purpose].length).toBeLessThanOrEqual(140)
    expect(purpose.startsWith(`Nr. ${'N'.repeat(40)}, Schaden`)).toBe(true)
    expect(l.payment).toContain(`„${purpose}“`)
    expect(purpose).toContain('vom 01.03.2026')
  }
})

test('#1250 eine Nummer, die eine Überweisung verändert oder die nach Miete klingt, steht im Brief, aber nicht im Zweck', () => {
  for (const number of ['A#7', 'Miete-7', 'Kaution 7']) {
    const l = claimLetter({ ...base, mode: 'statement', claims: [claim({ number })], qr: true })
    expect(l.rows[0]?.number).toBe(number)
    expect(l.qr?.purpose).toBe('Schaden: Brandfleck vom 01.03.2026, EG links')
  }
})

test('#1250 Platzhalter {Nummer}: im Text eingesetzt; steht er selbst im Verwendungszweck, setzt Mietfuchs sie nicht doppelt', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim({ number: NR })], qr: true, texts: { intro: 'zur Forderung {Nummer}:', purpose: '{Zweck} / {Nummer}' } })
  expect(l.lead).toBe(`zur Forderung ${NR}:`)
  expect(l.qr?.purpose).toBe(`Schaden: Brandfleck vom 01.03.2026, EG links / ${NR}`)
})

test('#1250 {Nummer} im eigenen Verwendungszweck folgt derselben Regel: nur eine einzige, übertragbare, ohne Miete und Kaution', () => {
  const purpose = (...numbers: string[]) => {
    const l = claimLetter({ ...base, mode: 'statement', claims: numbers.map((number, i) => claim({ designation: `forderung:${i}`, number })), qr: true, texts: { intro: 'zu {Nummer}:', purpose: '{Nummer}, EG' } })
    return { purpose: l.qr?.purpose ?? '', shown: l.purposeValues.Nummer, lead: l.lead }
  }
  expect(purpose(NR)).toEqual({ purpose: `${NR}, EG`, shown: NR, lead: `zu ${NR}:` })
  expect(purpose('Kaution 7').purpose).not.toMatch(/kaution/i)
  expect(purpose('A#7')).toEqual({ purpose: ', EG', shown: '', lead: 'zu A#7:' })
  expect(purpose(NR, '12')).toMatchObject({ purpose: ', EG', shown: '', lead: `zu ${NR}, 12:` })
})
