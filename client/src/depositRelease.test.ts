// Das Schreiben zur Freigabe der Kaution (#899) bei verpfändetem Sparbuch oder Bürgschaft: Briefkopf wie der Brief zur
// Kaution, Betreff je Form, vollständige Freigabe ohne Einbehalt, sonst nur über den Teil, der den Einbehalt übersteigt.
import { expect, test } from 'vitest'
import { DEPOSIT_RELEASE_HOLD_HINT, depositReleaseView } from './depositRelease'

const flat = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')
const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' }
const PROPERTY = { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const TENANCY = { tenantName: 'Erika Mustermann', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', letterSalutation: 'Sehr geehrte Frau Mustermann', end: '2025-12-31' }
const view = (over: { depositForm: 'pledged' | 'guarantee'; depositHoldCents?: number; depositHoldNote?: string }) =>
  depositReleaseView({ tenancy: { ...TENANCY, ...over }, form: over.depositForm, unitName: 'EG links', property: PROPERTY, landlord: LANDLORD, today: '2026-01-15' })
const text = (v: ReturnType<typeof view>) => flat(v.body.join('\n'))

test('Briefkopf und Betreff wie der Brief zur Kaution, Mietende im ersten Satz', () => {
  const v = view({ depositForm: 'pledged' })
  expect(v.head.recipient).toEqual(['Erika Mustermann', 'Neue Straße 5', '99999 Anderswo'])
  expect(v.head.info.at(-1)).toEqual({ label: null, value: 'Beispielstadt, 15.01.2026' })
  expect(v.subject).toBe('Kaution: Freigabe des verpfändeten Sparbuchs\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(v.salutation).toBe('Sehr geehrte Frau Mustermann,')
  expect(v.body[0]).toContain('endete am 31.12.2025')
  expect(v.signature).toBe('Petra Vermieterin')
})

test('Sparbuch ohne Einbehalt: das Pfandrecht wird aufgegeben, das Schreiben ist für die Bank', () => {
  const t = text(view({ depositForm: 'pledged' }))
  expect(t).toContain('Das Pfandrecht an dem Sparbuch, das Sie als Kaution verpfändet haben, wird hiermit aufgegeben; das Sparbuch ist freigegeben.')
  expect(t).toContain('Bank')
  expect(t).not.toContain('Zurückbehalten')
  expect(t).not.toMatch(/\bich\b|\bwir\b/i)
})

test('Sparbuch mit Einbehalt: Freigabe nur über den Betrag hinaus, Betrag und Grund im Brief', () => {
  const v = view({ depositForm: 'pledged', depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' })
  expect(v.subject).toMatch(/^Kaution: Teilfreigabe des verpfändeten Sparbuchs/)
  const t = text(v)
  // Durchsicht S1: der Betrag steht im Satz der Erklärung selbst, nicht nur in der Zeile darunter.
  expect(t).toContain('Das Pfandrecht an dem Sparbuch, das Sie als Kaution verpfändet haben, wird hiermit aufgegeben, soweit das Guthaben 300,00 € übersteigt; in Höhe von 300,00 € bleibt es bestehen.')
  expect(t).toContain('Zurückbehalten: 300,00 € (Nebenkosten 2025)')
  expect(t).not.toContain('das Sparbuch ist freigegeben')
})

test('Bürgschaft ohne Einbehalt: keine Ansprüche mehr, die Urkunde geht an den Bürgen zurück', () => {
  const v = view({ depositForm: 'guarantee' })
  expect(v.subject).toMatch(/^Kaution: Rückgabe der Bürgschaft/)
  const t = text(v)
  expect(t).toContain('Aus der Bürgschaft, die Sie als Kaution gestellt haben, werden keine Ansprüche mehr geltend gemacht.')
  expect(t).toContain('Die Bürgschaftsurkunde geht mit einer Abschrift dieses Schreibens an den Bürgen zurück.')
  expect(t).not.toMatch(/\bich\b|\bwir\b/i)
})

test('Bürgschaft mit Einbehalt: höchstens der Betrag, die Urkunde bleibt bis zur Erledigung', () => {
  const v = view({ depositForm: 'guarantee', depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' })
  expect(v.subject).toMatch(/^Kaution: Bürgschaft: Begrenzung und spätere Rückgabe/)
  const t = text(v)
  expect(t).toContain('Aus der Bürgschaft, die Sie als Kaution gestellt haben, werden höchstens noch 300,00 € geltend gemacht.')
  expect(t).toContain('Zurückbehalten: 300,00 € (Nebenkosten 2025)')
  expect(t).toContain('Die Bürgschaftsurkunde bleibt bis dahin beim Vermieter und geht danach an den Bürgen zurück')
  expect(t).not.toContain('keine Ansprüche mehr')
})

// Durchsicht S2: der Hinweis am Feld sagt, wofür der Bundesgerichtshof entschieden hat und was Mietfuchs annimmt.
test('Hinweis zum Einbehalt: entschieden für eine Kaution in Geld, für Sparbuch und Bürgschaft angenommen', () => {
  expect(DEPOSIT_RELEASE_HOLD_HINT).toContain('VIII ZR 71/05')
  expect(DEPOSIT_RELEASE_HOLD_HINT).toMatch(/für eine Kaution in Geld entschieden/)
  expect(DEPOSIT_RELEASE_HOLD_HINT).toMatch(/ebenso für Sparbuch und Bürgschaft gilt, nimmt Mietfuchs an/)
})

test('#964: Anschrift der Wohnung vor der des Objekts', () => {
  const v = depositReleaseView({ tenancy: { ...TENANCY, correspondenceAddress: undefined }, form: 'pledged', unitName: 'EG links', unit: { address: 'Lindenweg 12a' }, property: PROPERTY, landlord: LANDLORD, today: '2026-01-15' })
  expect(v.head.recipient).toEqual(['Erika Mustermann', 'Lindenweg 12a', '12345 Musterstadt'])
  expect(v.subject).toBe('Kaution: Freigabe des verpfändeten Sparbuchs\nEG links, Lindenweg 12a, 12345 Musterstadt')
})
