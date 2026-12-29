// Karte und Schreiben der Nachberechnung (#1021), ohne DOM
import { expect, test } from 'vitest'
import { DEFAULT_LETTER_TEXTS, buildLetter } from '../../shared/letter.ts'
import { supplementLetterOf } from '../../shared/supplement.ts'
import { backdatedText, excuseText, keyChanges, lateEarlierText, lateShippingText, lateText, reservationText, supplementLetterView, unchangedCategories, unchangedQuestion } from './supplementView'
import type { StatementLetter, SupplementStand, SupplementStatement } from './types'

const letter = (over: Partial<StatementLetter> = {}): StatementLetter => ({
  ...buildLetter({
    texts: DEFAULT_LETTER_TEXTS, adjustment: { mode: 'none', cents: null }, suggestedCents: 0, from: '2027-01',
    facts: {
      tenantName: 'Erika {Datum}', unitName: 'EG', propertyName: 'Lindenweg 12', title: 'Betriebskostenabrechnung 2025', periodStart: '2025-01-01', periodEnd: '2025-12-31',
      totalShareCents: 0, prepaymentCents: 0, balanceCents: 0, paymentDeadlineDays: 30, iban: 'DE02120300000000202051', landlordName: 'Max Vermieter',
      prepaymentKind: '', prepaymentBeforeCents: 0, basis: '',
    },
  }), ...over,
})
const statement = (over: Partial<SupplementStatement> = {}): SupplementStatement => ({
  tenancyId: 't1', unitId: 'u1', tenantName: 'Erika {Datum}', unitName: 'EG', balanceCents: -5000,
  rows: [{ costItemId: 'c1', category: 'Grundsteuer', description: 'Bescheid', keyLabel: 'Wohnfläche', basisText: '50 von 100 m²', totalCents: 30000, beforeCents: 10000, nowCents: 15000, differenceCents: 5000 }],
  ...over,
})
const standOf = (st: SupplementStatement, l: StatementLetter, ctx: { receivedOn?: string; today?: string } = {}): SupplementStand => ({
  title: 'Betriebskostenabrechnung 2025', categories: ['Grundsteuer'], receivedOn: ctx.receivedOn ?? null, limit: '2026-12-31', statements: [st],
  letters: { t1: supplementLetterOf(l, st, { title: 'Betriebskostenabrechnung 2025', period: '2025', categories: ['Grundsteuer'], settledOn: '2026-03-01', receivedOn: ctx.receivedOn ?? null, deadline: '2026-12-31', today: ctx.today ?? '2026-06-01' }) },
})
const view = (st: SupplementStatement, l = letter(), ctx = {}) => supplementLetterView(standOf(st, l, ctx), 't1', '2026-06-01') ?? expect.unreachable()

test('Nachzahlung: Bezug, Aufstellung, Zahlungsaufforderung und Code mit demselben Betrag', () => {
  const v = view(statement())
  expect(v.subject).toBe('Nachberechnung zur Betriebskostenabrechnung 2025, Wohnung EG')
  expect(v.salutation).toContain('Erika {Datum}') // ein Name ist nie ein Platzhalter
  expect(v.intro).toContain('versandt am 01.03.2026, blieb die Abrechnung der Kostenart „Grundsteuer“ vorbehalten')
  expect(v.result).toMatch(/Nachzahlung von 50,00.€\. Bitte überweisen Sie den Betrag innerhalb von 30 Tagen nach Zugang dieses Schreibens auf das Konto DE02/)
  expect(v.qr?.amountCents).toBe(5000)
  expect(v.qr?.purpose).toContain('Nachberechnung 2025')
  expect(v.rows[0]).toMatchObject({ label: 'Grundsteuer: Bescheid', detail: 'Wohnfläche, 50 von 100 m²', differenceCents: 5000 })
  expect([v.totalLabel, v.totalCents]).toEqual(['Nachzahlung', 5000])
})

test('Guthaben, ausgeglichen, Lastschrift und Auszug haben ihren eigenen Satz und keinen Code', () => {
  expect(view(statement({ balanceCents: 5000 })).result).toMatch(/Guthaben von 50,00.€\. Der Betrag wird Ihnen erstattet/)
  expect(view(statement({ balanceCents: 5000 }), letter({ ended: true })).result).toContain('Mietverhältnis beendet')
  expect(view(statement({ balanceCents: 0 })).result).toContain('weder eine Nachzahlung noch ein Guthaben')
  const debit = view(statement(), letter({ debit: true }))
  expect(debit.result).toMatch(/am \d\d\.\d\d\.2026 per Lastschrift eingezogen/)
  for (const v of [debit, view(statement({ balanceCents: 5000 }))]) expect(v.qr).toBeNull()
})

test('Nach der Frist: Grund im Schreiben nur bei einer Nachzahlung, nie bei Gewerbe; Verzicht und § 35a als eigener Satz', () => {
  const ctx = { receivedOn: '2027-01-15', today: '2027-02-01' }
  expect(view(statement(), letter(), ctx).intro).toContain('§ 556 Abs. 3 Satz 3 BGB')
  expect(view(statement(), letter(), { ...ctx, receivedOn: '2026-12-31' }).intro).not.toContain('§ 556')
  expect(view(statement({ balanceCents: 5000 }), letter(), ctx).intro).not.toContain('§ 556')
  expect(view(statement({ unitKind: 'gewerbe' }), letter(), ctx).intro).not.toContain('§ 556')
  expect(view(statement({ rows: [], balanceCents: 0, withheld: { categories: ['Grundsteuer'], cents: 5000 } })).after[0]).toBe('Für die Kostenart „Grundsteuer“ wird nichts nachgefordert.')
  const labor = statement({ rows: statement().rows.map((r) => ({ ...r, labor35aCents: 3000, laborDifferenceCents: 1000, labor35aKind: 'handwerk' as const })) })
  expect(view(labor).after[0]).toMatch(/Handwerkerleistungen \(§ 35a Abs\. 3 EStG\): 10,00/)
})

test('Karte und Fristtext', () => {
  const a = { reservations: ['Grundsteuer', 'Müllabfuhr'], open: ['Müllabfuhr'], deadline: '2026-12-31', deadlinePassed: false }
  expect(reservationText(a)).toMatch(/„Müllabfuhr“ vorbehalten.*Bis zum 31\.12\.2026/)
  expect(reservationText({ ...a, deadlinePassed: true })).toContain('am 31.12.2026 abgelaufen')
  expect(reservationText({ ...a, open: [] })).toContain('gibt es eine Nachberechnung')
  const stand = standOf(statement(), letter())
  expect(lateText({ lateCents: 0, stand }, '2026-12-31')).toBeNull()
  expect(lateText({ lateCents: 5000, stand }, '2026-12-31')).toMatch(/bis zum 31\.12\.2026 zugehen müssen.*50,00/)
  expect(lateText({ lateCents: 5000, stand }, '2026-12-31')).not.toContain('Einzelfall')
  expect(lateText({ lateCents: 5000, stand: { ...stand, receivedOn: '2026-12-28' } }, '2026-12-31')).toContain('Einzelfall')
  expect(excuseText({ lateCents: 0, stand }, true)).toContain('ohne Ihr Verschulden')
  expect(excuseText({ lateCents: 0, stand }, false)).toBeNull()
  expect(excuseText({ lateCents: 0, stand: { ...stand, statements: [statement({ balanceCents: 5000 })] } }, true)).toBeNull()
})

test('Gewechselter Umlageschlüssel: beide Schlüssel in Vorschau und Aufstellung, der Satz vom selben Schlüssel entfällt', () => {
  expect(view(statement()).intro).toContain('nach demselben Umlageschlüssel')
  const changed = statement({ rows: statement().rows.map((r) => ({ ...r, keyLabel: 'Wohnungen', basisText: '1 von 2', beforeKeyLabel: 'Wohnfläche' })) })
  const v = view(changed)
  expect(v.intro).not.toContain('demselben')
  expect(v.rows[0]?.detail).toBe('Wohnungen, 1 von 2, bisher Wohnfläche')
  expect(keyChanges(standOf(changed, letter()))).toEqual(['Grundsteuer: Bescheid: abgerechnet nach Wohnfläche, jetzt nach Wohnungen.'])
  expect(keyChanges(standOf(statement(), letter()))).toEqual([])
  // Ohne Aufstellung verspricht das Schreiben keine
  expect(view(statement({ rows: [], balanceCents: 0 })).intro).not.toContain('Aufstellung')
})

test('Versand nach der Frist: Warnung mit dem Zugang beim Mieter, auch ohne eingetragenes Datum, sobald die Frist vorbei ist', () => {
  const s = (over: object = {}, st: Partial<SupplementStatement> = {}) => ({ createdAt: '2026-12-01T10:00:00.000Z', sentAt: null, stand: standOf(statement(st), letter()), ...over })
  const late = lateShippingText(s(), '2027-01-04', '2027-01-04')
  expect(late).toMatch(/^Als versendet ist der 04\.01\.2027 angegeben, die Nachzahlung \(Erika \{Datum\} 50,00.€\) musste dem Mieter aber bis zum 31\.12\.2026 zugehen/)
  expect(late).toContain('Maßgeblich ist der Zugang beim Mieter, nicht der Versand')
  expect(lateShippingText(s(), '', '2027-01-01')).toMatch(/^Diese Nachberechnung ist nicht als versendet eingetragen/)
  expect(lateShippingText(s(), '', '2026-12-31')).toBeNull()
  expect(lateShippingText(s(), '2026-12-20', '2027-02-01')).toBeNull()
  // Am letzten Tag oder kurz davor versendet: Der Zugang entscheidet
  expect(lateShippingText(s(), '2026-12-30', '2027-02-01')).toMatch(/^Zwischen dem Versand am 30\.12\.2026 und dem 31\.12\.2026/)
  // Guthaben und Gewerbe haben diese Frist nicht; erst nach der Frist angelegt, war die Frage schon beim Anlegen da
  expect(lateShippingText(s({}, { balanceCents: 5000 }), '2027-01-04', '2027-01-04')).toBeNull()
  expect(lateShippingText(s({}, { unitKind: 'gewerbe' }), '2027-01-04', '2027-01-04')).toBeNull()
  expect(lateShippingText(s({ createdAt: '2027-01-02T10:00:00.000Z' }), '2027-01-04', '2027-01-04')).toBeNull()
})

test('Zweite Nachberechnung: nennt je Mieter, was „trotzdem fordern“ von der früheren nachholt', () => {
  expect(lateEarlierText({})).toBeNull()
  expect(lateEarlierText({ lateEarlier: [{ tenantName: 'Adler', cents: 7508 }, { tenantName: 'Berger', cents: 100 }] })).toMatch(/^Darin stecken Erhöhungen, die schon bei einer früheren Nachberechnung nicht gefordert wurden: Adler 75,08.€ und Berger 1,00.€\. Mit „trotzdem fordern“ holt diese Nachberechnung auch sie nach\.$/)
})

test('Versanddatum vor dem Anlegen: Hinweis, wann das stimmt und was mit Zahlungen von vorher ist', () => {
  const s = { createdAt: '2027-06-01T10:00:00.000Z' }
  expect(backdatedText(s, '2027-02-01')).toBe('Das Versanddatum 01.02.2027 liegt vor dem Anlegen am 01.06.2027. Das stimmt nur, wenn Sie diese Nachberechnung schon außerhalb von Mietfuchs verschickt hatten. Zahlungen, die vor dem Anlegen dafür eingingen, ordnen Sie ihr im Mietkonto selbst zu.')
  expect(backdatedText(s, '2027-06-01')).toBeNull()
  expect(backdatedText(s, '')).toBeNull()
})

// Eine Zeile je Kostenart: [Kostenart, Unterschied, Gesamtkosten, Kennung]
const drafted = (rows: [string, number, number?, string?][], over: Partial<SupplementStatement> = {}, categories = ['Grundsteuer', 'Aufzug']) => ({
  stand: {
    ...standOf(statement(), letter()), categories,
    statements: ['t1', 't2'].map((tenancyId) => statement({
      tenancyId, balanceCents: 0 - rows.reduce((a, [, d]) => a + d, 0),
      rows: rows.map(([category, differenceCents, totalCents = 120000, costItemId = category]) => ({ costItemId, category, description: '', keyLabel: 'Wohnfläche', totalCents, beforeCents: 10000, nowCents: 10000 + differenceCents, differenceCents })), ...over,
    })),
  },
})
const asked = (...args: Parameters<typeof unchangedQuestion>) => { const q = unchangedQuestion(...args); return q && `${q.title} ${q.parts.join(' ')}` }

test('#1525: Gefragt wird je Kostenart ohne Änderung, mit dem abgerechneten Betrag und dem Weg', () => {
  const p = drafted([['Grundsteuer', 500], ['Aufzug', 0]])
  expect(unchangedCategories(p)).toEqual(['Aufzug'])
  const text = asked(p, ['Grundsteuer', 'Aufzug'])
  expect(text).toMatch(/^„Aufzug“ ohne Änderung mit anlegen\? Bei „Aufzug“ \(abgerechnet: 1\.200,00.€\) hat sich seit dem Abschluss nichts geändert\. .* nehmen Sie dort den Haken weg\./)
  expect(text).toMatch(/Vorbehalt dazu als erledigt.*im Schreiben steht, dass sie vorliegt/)
  expect(text).toMatch(/nur, bis Sie ein Versanddatum eintragen.*nicht wieder öffnen/)
  expect(text).not.toMatch(/„Grundsteuer“/)
  expect(asked(drafted([['Grundsteuer', 500], ['Aufzug', 300]]), ['Grundsteuer', 'Aufzug'])).toBeNull()
  // Ändert sich gar nichts, hilft kein Haken, sondern nur die Rechnung
  expect(asked(drafted([['Grundsteuer', 0], ['Aufzug', 0]]), ['Grundsteuer', 'Aufzug'])).toMatch(/^Nachberechnung ohne Änderung anlegen\? .*sobald sie da ist, auf der Seite Kosten/)
  // Ohne Zeile sagt die Frage das; mit einem Abzug darin nennt sie keinen Betrag
  expect(asked(drafted([['Grundsteuer', 500]]), ['Grundsteuer', 'Aufzug'])).toMatch(/Bei „Aufzug“ \(bisher nichts abgerechnet\) hat sich.+wenn sie da ist und Sie daraus nichts umlegen\./)
  expect(text).toMatch(/wenn sie da ist und genau so hoch ist wie abgerechnet\./)
  expect(asked(drafted([['Aufzug', 0], ['Aufzug', 0, -5000, 'abzug']], {}, ['Aufzug']), ['Aufzug'])).toMatch(/Bei „Aufzug“ hat sich/)
})

test('#1525: Heben sich zwei Positionen auf oder bleibt eine Erhöhung nach der Frist zurück, ist die Rechnung da: keine Frage', () => {
  expect(asked(drafted([['Aufzug', 700, 50000, 'neu'], ['Aufzug', -700, 0, 'alt']], {}, ['Aufzug']), ['Aufzug'])).toBeNull()
  expect(asked(drafted([], { withheld: { categories: ['Aufzug'], cents: 5000 } }, ['Aufzug']), ['Aufzug'])).toBeNull()
  // Zurückgehalten ist nur die Grundsteuer; nach dem Aufzug wird weiter gefragt
  expect(asked(drafted([], { withheld: { categories: ['Grundsteuer'], cents: 5000 } }), ['Grundsteuer', 'Aufzug'])).toMatch(/^„Aufzug“ ohne/)
})

test('#1525: Schon nachberechnet: kein Wort vom Vorbehalt; gesondertes Guthaben: nicht „nichts geändert“', () => {
  const done = asked(drafted([['Aufzug', 0]], {}, ['Aufzug']), [])
  expect(done).toMatch(/Zu „Aufzug“ gibt es schon eine Nachberechnung, seitdem hat sich nichts geändert\./)
  expect(done).not.toMatch(/Vorbehalt|erinnert/)
  const separate = { categories: ['Heizung'], cents: 40000 }
  const text = asked({ ...drafted([], {}, ['Heizung']), separate }, ['Heizung'])
  expect(text).toMatch(/Guthaben aus „Heizung“ \(berechnet waren 400,00.€, vor .*\) steht nicht in dieser Nachberechnung/)
  expect(text).not.toMatch(/nichts geändert/)
  expect(asked({ ...drafted([['Grundsteuer', 500]], {}, ['Grundsteuer', 'Heizung']), separate }, ['Grundsteuer', 'Heizung'])).toBeNull()
})
