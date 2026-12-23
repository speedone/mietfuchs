// Formularlogik der Kautionsbuchungen (#228): der Rumpf einer Buchung, der Satz zum Stand, der Betrag mit Vorzeichen.
import { describe, expect, test } from 'vitest'
import { depositState } from '../../shared/deposit.ts'
import type { DepositEntry } from './types'
import { receivedOverAgreed, arrearsBeyondRest, claimBeyondDue, DEPOSIT_PURPOSE_OPTIONS, depositKindOptions, handOverDepositForm, depositEntryBody, depositPurposeHint, depositStateText, depositStatusLabel, emptyDepositForm, holdBody, rentBeyondOpen, signedCents, withPurpose } from './depositForm'

// fmtEuro setzt ein geschütztes Leerzeichen vor das Eurozeichen; die Erwartungen stehen mit gewöhnlichem da.
const text = (...args: Parameters<typeof depositStateText>): string => depositStateText(...args).replace(/\u00a0/g, ' ')
let seq = 0
const entry = (kind: DepositEntry['kind'], amountCents: number): DepositEntry => ({
  id: `d${++seq}`, tenancyId: 't', date: '2025-03-01', kind, amountCents, ...(kind === 'applied' ? { purpose: 'damage' as const } : {}),
})

describe('Rumpf einer Buchung', () => {
  const form = { ...emptyDepositForm('2025-03-01'), amount: '2.400,00' }

  test('ein Eingang in deutscher und technischer Schreibweise', () => {
    expect(depositEntryBody(form, 't')).toEqual({ body: { tenancyId: 't', date: '2025-03-01', kind: 'received', amountCents: 240000, purpose: null, note: '', designatedClaim: null } })
    expect(depositEntryBody({ ...form, amount: '2400.5' }, 't')).toMatchObject({ body: { amountCents: 240050 } })
  })

  test('ohne Betrag, mit null oder negativ: Meldung am Feld Betrag', () => {
    for (const amount of ['', '0', '-5', 'viel']) {
      const result = depositEntryBody({ ...form, amount }, 't')
      if (!('problems' in result)) throw new Error(`„${amount}“ wurde angenommen`)
      expect(result.problems.map((p) => p.field)).toEqual(['amount'])
    }
    const empty = depositEntryBody({ ...form, amount: '' }, 't')
    expect('problems' in empty && empty.problems[0]?.short).toBe('Kein Betrag')
  })

  test('ohne Datum und ohne Betrag kommen beide Meldungen auf einmal', () => {
    const result = depositEntryBody({ ...form, date: '', amount: '' }, 't')
    expect('problems' in result && result.problems.map((p) => p.field)).toEqual(['date', 'amount'])
  })

  test('eine Verrechnung braucht den Zweck; bei anderer Art wird keiner gesendet', () => {
    const noPurpose = depositEntryBody({ ...form, kind: 'applied' }, 't')
    expect('problems' in noPurpose && noPurpose.problems.map((p) => p.field)).toEqual(['purpose'])
    expect(depositEntryBody({ ...form, kind: 'applied', purpose: 'damage', note: ' Tür ' }, 't')).toMatchObject({ body: { kind: 'applied', purpose: 'damage', note: 'Tür' } })
    expect(depositEntryBody({ ...form, kind: 'refunded', purpose: 'damage' }, 't')).toMatchObject({ body: { kind: 'refunded', purpose: null } })
  })

  test('die Optionen: vier Arten, vier Zwecke, Mietrückstand zuerst', () => {
    const labels = (mayHandOver: boolean, current: Parameters<typeof depositKindOptions>[1]) => depositKindOptions(mayHandOver, current).map((o) => o.label)
    expect(labels(false, 'received')).toEqual(['Eingang', 'Ertrag (Zinsen)', 'Verrechnung', 'Rückzahlung an den Mieter'])
    // #1169: nur bei verkauftem oder übertragenem Objekt, oder wenn die bearbeitete Buchung schon eine ist
    expect(labels(true, 'received').at(-1)).toBe('Übergabe an den Erwerber')
    expect(labels(false, 'handedOver').at(-1)).toBe('Übergabe an den Erwerber')
    expect(DEPOSIT_PURPOSE_OPTIONS.map((o) => o.value)).toEqual(['rent', 'settlement', 'damage', 'other'])
  })

  test('der Satz unter dem Zweck sagt, was eine Verrechnung mit Miete oder Abrechnung anlegt', () => {
    expect(depositPurposeHint('rent')).toBe('Mietfuchs legt dazu im Mietkonto eine Mietzahlung an diesem Tag an; sie wird wie jede Mietzahlung auf die offenen Monate verteilt. Den Monat können Sie im Mietkonto bestimmen.')
    expect(depositPurposeHint('settlement')).toBe('Mietfuchs legt dazu im Mietkonto eine Zahlung aus der Abrechnung an diesem Tag an.')
    expect(depositPurposeHint('damage')).toBe('Nach dem Bundesfinanzhof ist eine einbehaltene Kaution eine Einnahme aus Vermietung (Urteil vom 11.07.2000, IX R 48/96). Ohne gewählte Forderung zählt die Steuerübersicht sie nicht mit; tragen Sie sie selbst ein. Was Sie davon reparieren lassen, sind Werbungskosten.')
    expect(depositPurposeHint('')).toBeNull()
  })
})

describe('Satz zum Stand', () => {
  test('ohne Buchung gilt der Stand aus den Stammdaten', () => {
    expect(text(depositState({ depositCents: 240000, depositStatus: 'erhalten' }, []), { depositCents: 240000 }))
      .toBe('Noch keine Kautionsbuchung. Es gilt der Stand aus den Stammdaten: erhalten.')
  })

  test('teilweise eingegangen', () => {
    const t = { depositCents: 240000 }
    expect(text(depositState(t, [entry('received', 160000)]), t)).toBe('Vereinbart 2.400,00 €, eingegangen 1.600,00 €, bei Ihnen liegen 1.600,00 €.')
  })

  test('ohne vereinbarte Kaution und mit Ertrag', () => {
    expect(text(depositState({}, [entry('received', 100000), entry('interest', 1234)]), {})).toBe('Eingegangen 1.000,00 €, Erträge 12,34 €, bei Ihnen liegen 1.012,34 €.')
  })

  test('dem Erwerber übergeben: weder zurückgezahlt noch ausgezahlt (#1169)', () => {
    const t = { depositCents: 100000 }
    const all = depositState(t, [entry('received', 100000), entry('applied', 30000), entry('handedOver', 70000)])
    expect(depositStatusLabel(all)).toBe('an den Erwerber übergeben')
    expect(text(all, t)).toBe('Die Kaution ist an den Erwerber übergeben: eingegangen 1.000,00 €, verrechnet 300,00 €, dem Erwerber übergeben 700,00 €.')
    const part = depositState(t, [entry('received', 100000), entry('handedOver', 70000)])
    expect(depositStatusLabel(part)).toBe('erhalten')
    expect(text(part, t)).toBe('Vereinbart 1.000,00 €, eingegangen 1.000,00 €, dem Erwerber übergeben 700,00 €, bei Ihnen liegen 300,00 €.')
    expect(signedCents(entry('handedOver', 70000))).toBe(-70000)
    // Übergeben und zurückbekommen ist kein doppelter Eingang (Durchsicht S3)
    const back = depositState(t, [entry('received', 100000), entry('handedOver', 100000), entry('received', 100000)])
    expect(receivedOverAgreed(back, t)).toBe(false)
    expect(receivedOverAgreed(depositState(t, [entry('received', 100000), entry('received', 100000)]), t)).toBe(true)
    expect(handOverDepositForm(70000, '2026-07-01')).toMatchObject({ kind: 'handedOver', amount: '700,00', date: '2026-07-01', purpose: '' })
  })

  test('am Ende zurückgezahlt oder, mit Verrechnung, abgerechnet', () => {
    const t = { depositCents: 100000 }
    const refunded = depositState(t, [entry('received', 100000), entry('refunded', 100000)])
    expect(text(refunded, t)).toBe('Die Kaution ist zurückgezahlt: eingegangen 1.000,00 €, ausgezahlt 1.000,00 €.')
    expect(depositStatusLabel(refunded)).toBe('zurückgezahlt')
    const settled = depositState(t, [entry('received', 100000), entry('applied', 30000), entry('refunded', 70000)])
    expect(text(settled, t)).toBe('Die Kaution ist abgerechnet: eingegangen 1.000,00 €, verrechnet 300,00 €, ausgezahlt 700,00 €.')
    expect(depositStatusLabel(settled)).toBe('abgerechnet')
    expect(depositStatusLabel(depositState(t, [entry('received', 50000)]))).toBe('teilweise erhalten')
  })
})

test('Betrag mit Vorzeichen: Verrechnung und Rückzahlung mindern', () => {
  expect([entry('received', 100), entry('interest', 5), entry('applied', 30), entry('refunded', 70)].map(signedCents)).toEqual([100, 5, -30, -70])
})

test('Verrechnung vor dem Mietende: Hinweis nach BGH VIII ZR 234/13, nur für eine neue oder neu zur Verrechnung gewordene Buchung', async () => {
  const { appliedDuringTenancy } = await import('./depositForm')
  const body = { tenancyId: 't', date: '2026-03-01', kind: 'applied' as const, amountCents: 5000, purpose: 'damage' as const }
  expect(appliedDuringTenancy(body, null, null)).toBe(true)
  expect(appliedDuringTenancy(body, '2026-06-30', null)).toBe(true)
  expect(appliedDuringTenancy(body, '2026-02-28', null)).toBe(false)
  expect(appliedDuringTenancy({ kind: 'received', date: body.date }, null, null)).toBe(false)
  expect(appliedDuringTenancy(body, null, { kind: 'applied' })).toBe(false)
  expect(appliedDuringTenancy(body, null, { kind: 'received' })).toBe(true)
})

// ---------- Befunde des Praxistests vor 0.18.0 ----------

test('Praxistest 3: der Kopf nennt Verrechnetes und Ausgezahltes, damit er aufgeht', () => {
  const entries = [entry('received', 180000), entry('interest', 320), entry('applied', 20000)]
  const t = text(depositState({ depositCents: 168000 }, entries), { depositCents: 168000 })
  expect(t).toContain('verrechnet 200,00 €')
  expect(t).toContain('bei Ihnen liegen 1.603,20 €')
})

test('Praxistest 4: mehr eingegangen als vereinbart wird genannt', () => {
  expect(text(depositState({ depositCents: 168000 }, [entry('received', 180000)]), { depositCents: 168000 })).toContain('Eingegangen ist mehr als vereinbart')
  expect(text(depositState({ depositCents: 168000 }, [entry('received', 168000)]), { depositCents: 168000 })).not.toContain('mehr als vereinbart')
})

describe('Verrechnung mit einer Forderung (#900)', () => {
  const form = { ...emptyDepositForm('2026-05-01'), kind: 'applied' as const, amount: '400,00', claim: 'forderung:f1' }
  test('bei Schaden, Sonstigem und (#1119) Mietrückstand geht die Forderung mit', () => {
    expect(depositEntryBody({ ...form, purpose: 'damage' }, 't')).toMatchObject({ body: { purpose: 'damage', designatedClaim: 'forderung:f1' } })
    expect(depositEntryBody({ ...form, purpose: 'other' }, 't')).toMatchObject({ body: { designatedClaim: 'forderung:f1' } })
    expect(depositEntryBody({ ...form, purpose: 'settlement' }, 't')).toMatchObject({ body: { designatedClaim: null } })
    expect(depositEntryBody({ ...form, purpose: 'damage', claim: '' }, 't')).toMatchObject({ body: { designatedClaim: null } })
  })
  test('#1036: über den fälligen Teil einer Forderung in Raten hinaus fragt das Fenster nach', () => {
    const inRates = { designation: 'forderung:f1', openCents: 60000, installmentPlanId: 'p', installmentOverdueCents: 20000 }
    const body = { kind: 'applied' as const, amountCents: 40000, designatedClaim: 'forderung:f1' }
    expect(claimBeyondDue(body, [inRates])).toEqual({ dueCents: 20000 })
    expect(claimBeyondDue({ ...body, amountCents: 20000 }, [inRates])).toBeNull()
    expect(claimBeyondDue(body, [{ designation: 'forderung:f1', openCents: 60000 }])).toBeNull()
    expect(claimBeyondDue({ ...body, designatedClaim: null }, [inRates])).toBeNull()
    // Ändern: die bisherige Verrechnung derselben Forderung zählt mit
    const before = { kind: 'applied' as const, amountCents: 10000, designatedClaim: 'forderung:f1' }
    expect(claimBeyondDue(body, [inRates], before)).toEqual({ dueCents: 30000 })
    expect(claimBeyondDue({ ...body, amountCents: 30000 }, [inRates], before)).toBeNull()
  })
  test('der Satz unter dem Zweck sagt, dass die Verrechnung dann als Zahlung zählt', () => {
    expect(depositPurposeHint('damage', 'forderung:f1')).toMatch(/Zahlung der Art „Forderung“/)
    expect(depositPurposeHint('damage')).toMatch(/Ohne gewählte Forderung zählt die Steuerübersicht sie nicht mit/)
  })
})

// #1081: Der Grund des Einbehalts steht im Brief zur Kaution; das Beispiel sagt deshalb „Betriebskosten“.
test('#1081: Einbehalt ohne Grund: das Beispiel nennt die Betriebskosten', () => {
  const r = holdBody({ amount: '300', note: '' })
  expect('problems' in r ? r.problems.map((p) => p.text) : []).toEqual(['Einbehalt: Nennen Sie den Grund, etwa „Betriebskosten 2025“.'])
})

describe('Verrechnung mit einem Mietrückstand aus einem anderen Programm (#1119)', () => {
  const form = { ...emptyDepositForm('2026-12-01'), kind: 'applied' as const, purpose: 'rent' as const, amount: '900', claim: 'forderung:f1' }
  test('Die Forderung geht mit, und der Hinweis sagt, dass keine Mietzahlung entsteht', () => {
    expect(depositEntryBody(form, 't1')).toMatchObject({ body: { purpose: 'rent', designatedClaim: 'forderung:f1' } })
    expect(depositPurposeHint('rent', 'forderung:f1')).toMatch(/keine Mietzahlung/)
    expect(depositEntryBody({ ...form, purpose: 'settlement' }, 't1')).toMatchObject({ body: { designatedClaim: null } })
  })
  test('Wechselt der Zweck zwischen Mietrückstand und Schaden, fällt die Forderung weg; zwischen Schaden und Sonstigem bleibt sie', () => {
    expect(withPurpose(form, 'damage').claim).toBe('')
    expect(withPurpose({ ...form, purpose: 'damage' }, 'rent').claim).toBe('')
    expect(withPurpose({ ...form, purpose: 'damage' }, 'other').claim).toBe('forderung:f1')
  })
  test('Keine Rückfrage „mehr als der Mietrückstand“ mit Forderung; ihr bisheriger Betrag zählt nicht zum Offenen des Mietkontos', () => {
    const body = { kind: 'applied' as const, purpose: 'rent' as const, amountCents: 90000 }
    expect(rentBeyondOpen({ ...body, designatedClaim: 'forderung:f1' }, 0, null)).toBeNull()
    expect(rentBeyondOpen({ ...body, designatedClaim: null }, 10000, { ...body, designatedClaim: 'forderung:f1' })).toEqual({ openCents: 10000, beyondCents: 80000 })
    expect(rentBeyondOpen({ ...body, designatedClaim: null }, 10000, body)).toBeNull()
  })
  test('Durchsicht K1: über den Rest des gewählten Mietrückstands hinaus fragt das Fenster nach; bei anderen Forderungen wie bisher nicht', () => {
    const body = { kind: 'applied' as const, amountCents: 150000, designatedClaim: 'forderung:f1' }
    const claim = { designation: 'forderung:f1', kind: 'arrears' as const, openCents: 90000 }
    expect(arrearsBeyondRest(body, [claim])).toEqual({ restCents: 90000, beyondCents: 60000 })
    expect(arrearsBeyondRest({ ...body, amountCents: 90000 }, [claim])).toBeNull()
    expect(arrearsBeyondRest(body, [{ ...claim, kind: 'damage' }])).toBeNull()
    expect(arrearsBeyondRest({ ...body, designatedClaim: null }, [claim])).toBeNull()
    // Ändern: die bisherige Verrechnung derselben Forderung gehört zum Rest
    expect(arrearsBeyondRest(body, [claim], { kind: 'applied', amountCents: 60000, designatedClaim: 'forderung:f1' })).toBeNull()
  })
})
