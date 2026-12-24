// Vermieter, Bankverbindung und Zahlungsfrist auf dem Ausdruck (#92): Das Objekt geht vor, und
// `null` heißt „die Vorgabe aus den Einstellungen gilt“. Eine leere Angabe am Objekt ist dagegen
// eine Angabe, etwa für ein Haus, dessen Miete bar gezahlt wird.
import { expect, test } from 'vitest'
import { inheritedForOther, otherLandlord, sheetLandlord } from '../../shared/landlord.ts'
import { effectiveLandlord, letterhead, addressCheck, addressCheckDetail, addressFieldWarning, addressFindings, ADDRESS_LINE_MAX, formerRecipientLines, recipientLines } from './landlord'
import type { Property } from './types'

const vorgabe = { landlordName: 'Erika Muster', iban: 'DE01', paymentDeadlineDays: 30 }
const objekt = (abweichend: Partial<Property>): Property => ({
  id: 'o', name: 'X', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...abweichend,
})

test('ohne Abweichung gilt die Vorgabe', () => {
  // Anschrift und Kontakt (#415, Teil 2) fehlen in der Vorgabe und sind dann leer.
  expect(effectiveLandlord(objekt({}), vorgabe)).toEqual({ ...vorgabe, landlordAddress: '', landlordContact: '' })
  expect(effectiveLandlord(null, vorgabe)).toEqual({ ...vorgabe, landlordAddress: '', landlordContact: '' })
})

test('was am Objekt steht, geht vor, auch eine leere Angabe', () => {
  expect(effectiveLandlord(objekt({ landlordName: 'Erbengemeinschaft Muster', iban: '', paymentDeadlineDays: 14 }), vorgabe))
    .toEqual({ landlordName: 'Erbengemeinschaft Muster', iban: '', paymentDeadlineDays: 14, landlordAddress: '', landlordContact: '' })
  expect(effectiveLandlord(objekt({ landlordAddress: 'Am Hang 3, 01067 Dresden' }), { ...vorgabe, landlordAddress: 'Hauptstr. 1', landlordContact: 'Tel. 1' }))
    .toMatchObject({ landlordAddress: 'Am Hang 3, 01067 Dresden', landlordContact: 'Tel. 1' })
})

// #761: Ein anderer Vermieter am Objekt erbt Anschrift, Kontakt und IBAN wie bisher (der Druck bestehender Bestände bleibt);
// sichtbar gemacht wird es über `inheritedForOther`. Ein anders geschriebener gleicher Name ist kein anderer Vermieter.
test('#761: anderer Vermieter erbt wie bisher; was er erbt, sagt inheritedForOther; Schreibweise zählt nicht', () => {
  const einstellungen = { ...vorgabe, iban: 'DE02120300000000202051', landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1' }
  const eltern = objekt({ landlordName: 'Erika und Max Muster' })
  expect(effectiveLandlord(eltern, einstellungen)).toMatchObject({ landlordName: 'Erika und Max Muster', landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1', iban: 'DE02120300000000202051' })
  expect(inheritedForOther(eltern, einstellungen)).toEqual([
    { field: 'landlordAddress', label: 'Anschrift', value: 'Hauptstr. 1, 12345 Ort' },
    { field: 'landlordContact', label: 'Kontakt', value: 'Tel. 1' },
    { field: 'iban', label: 'IBAN', value: 'DE02 1203 0000 0000 2020 51' },
  ])
  // Eigene Angaben am Objekt werden nicht genannt; ohne anderen Namen nichts.
  expect(inheritedForOther({ ...eltern, landlordAddress: 'Am Hang 3', iban: 'DE89' }, einstellungen).map((x) => x.field)).toEqual(['landlordContact'])
  expect(inheritedForOther(objekt({}), einstellungen)).toEqual([])
  for (const name of ['erika  muster', ' ERIKA MUSTER ', 'Erika\tMuster']) {
    expect(otherLandlord({ landlordName: name }, einstellungen)).toBe(false)
    expect(inheritedForOther(objekt({ landlordName: name }), einstellungen)).toEqual([])
  }
  expect(otherLandlord({ landlordName: 'Erika Musterfrau' }, einstellungen)).toBe(true)
})

test('Kopfzeile (#142): Trenner nur zwischen vorhandenen Angaben', () => {
  expect(letterhead('', { name: 'Haus Birke', address: '' })).toBe('Haus Birke')
  expect(letterhead('Erika Muster', { name: 'Haus Birke', address: '  ' })).toBe('Erika Muster · Haus Birke')
  expect(letterhead('Erika Muster', { name: 'Haus Birke', address: 'Birkenweg 1, 12345 Ort' })).toBe('Erika Muster · Haus Birke · Birkenweg 1, 12345 Ort')
  expect(letterhead(null, null)).toBe('')
})

test('Kopfzeile (N5, #341): ein Objektname, der schon in der Adresse steht, steht nicht doppelt da', () => {
  expect(letterhead('Erika Muster', { name: 'Lindenweg 12', address: 'Lindenweg 12, 12345 Musterstadt' })).toBe('Erika Muster · Lindenweg 12, 12345 Musterstadt')
  expect(letterhead('', { name: 'lindenweg 12', address: 'Lindenweg 12, 12345 Musterstadt' })).toBe('Lindenweg 12, 12345 Musterstadt')
  // Nur der Anfang zählt: ein anderer Name bleibt stehen.
  expect(letterhead('', { name: 'Musterstadt', address: 'Lindenweg 12, 12345 Musterstadt' })).toBe('Musterstadt · Lindenweg 12, 12345 Musterstadt')
})

// Druck (#415): Die Lage der Wohnung („EG links“) gehört nicht in die postalische Anschrift, sondern in Betreff und Kopf der
// Abrechnung. Der bisherige Aufbau bleibt für den Druck einer vor #415 abgeschlossenen Abrechnung (`formerRecipientLines`).
test('Anschrift des Mieters (N5): abweichende Anschrift vor der Adresse des Objekts, ohne Lage der Wohnung', () => {
  expect(recipientLines('Anna Beispiel', {}, { address: 'Lindenweg 12, 12345 Musterstadt' }))
    .toEqual(['Anna Beispiel', 'Lindenweg 12', '12345 Musterstadt'])
  expect(recipientLines('Anna Beispiel', { correspondenceAddress: 'Birkenweg 3, 54321 Anderswo' }, { address: 'Lindenweg 12, 12345 Musterstadt' }))
    .toEqual(['Anna Beispiel', 'Birkenweg 3', '54321 Anderswo'])
  expect(recipientLines('Anna Beispiel', null, { address: '' })).toEqual(['Anna Beispiel'])
  expect(formerRecipientLines('Anna Beispiel', 'EG links', {}, { address: 'Lindenweg 12, 12345 Musterstadt' }))
    .toEqual(['Anna Beispiel', 'EG links', 'Lindenweg 12', '12345 Musterstadt'])
  expect(formerRecipientLines('Anna Beispiel', 'EG links', { correspondenceAddress: 'Birkenweg 3, 54321 Anderswo' }, null))
    .toEqual(['Anna Beispiel', 'Birkenweg 3', '54321 Anderswo'])
})

// #229: Jedes Komma der eigenen Anschrift ist eine Zeile im Anschriftfeld (DIN 5008), etwa „c/o“ oder ein Zusatz.
test('Anschrift für den Schriftverkehr: jede Angabe eine Zeile', () => {
  expect(recipientLines('Anna Beispiel', { correspondenceAddress: 'c/o Weber, Birkenweg 3,  Hinterhaus , 54321 Anderswo' }, { address: 'Lindenweg 12, 12345 Musterstadt' }))
    .toEqual(['Anna Beispiel', 'c/o Weber', 'Birkenweg 3', 'Hinterhaus', '54321 Anderswo'])
})

// #229, Durchsicht S3: Nach dem Auszug ohne eigene Anschrift ginge die Abrechnung an die alte Wohnung.
const st = { tenantName: 'Anna', unitName: 'EG' }
const haus = { address: 'Lindenweg 12, 12345 Musterstadt' }
const neu = 'Birkenweg 3, 54321 Anderswo'
test('ausgezogen ohne Anschrift für den Schriftverkehr: Mietfuchs weist darauf hin', () => {
  const check = (tenancy: { end: string | null, correspondenceAddress?: string }, printed?: string[] | null, sentAt: string | null = null) =>
    addressCheck(st, tenancy, printed, haus, '2026-03-01', sentAt)
  expect(check({ end: '2025-06-30' })).toBe('former')
  expect(check({ end: '2025-06-30', correspondenceAddress: neu })).toBeNull()
  expect(check({ end: null })).toBeNull()
  expect(check({ end: '2026-12-31' })).toBeNull()
  // Abgeschlossen: Gedruckt wird die eingefrorene Anschrift. Fehlte sie damals, hilft eine heute eingetragene nur nach
  // dem Wiederöffnen; das sagt der Hinweis.
  const frozenOld = recipientLines('Anna', null, haus)
  expect(check({ end: '2025-06-30' }, frozenOld)).toBe('former')
  expect(check({ end: '2025-06-30', correspondenceAddress: neu }, frozenOld)).toBe('outdated')
  expect(check({ end: '2025-06-30', correspondenceAddress: neu }, recipientLines('Anna', { correspondenceAddress: neu }, haus))).toBeNull()
  // Versendet: nichts mehr zu tun.
  expect(check({ end: '2025-06-30' }, frozenOld, '2026-02-01')).toBeNull()
})

// Durchsicht M2: Verglichen wird der Inhalt, nicht die Zeilen. Vor #229 trennte Mietfuchs die eigene Anschrift nur vor
// der Postleitzahl; ein so eingefrorener Stand ist keine geänderte Anschrift, ebenso wenig doppelter Leerraum.
test('eingefroren mit der früheren Trennung oder anderem Leerraum ist nicht „geändert“', () => {
  const address = 'Birkenweg 3, Hinterhaus, 54321 Anderswo'
  const frozenBefore229 = ['Anna', 'Birkenweg 3, Hinterhaus', '54321 Anderswo']
  expect(addressCheck(st, { end: '2025-06-30', correspondenceAddress: address }, frozenBefore229, haus, '2026-03-01', null)).toBeNull()
  expect(addressCheck(st, { end: '2025-06-30', correspondenceAddress: 'Birkenweg  3,  54321 Anderswo' }, ['Anna', 'Birkenweg 3', '54321 Anderswo'], haus, '2026-03-01', null)).toBeNull()
  // Der eingefrorene Stand ohne eigene Anschrift ist weiter „former“, wenn die heutige auch keine hat.
  expect(addressCheck(st, { end: '2025-06-30' }, ['Anna', 'EG', 'Lindenweg 12', '12345 Musterstadt'], haus, '2026-03-01', null)).toBe('former')
})

// Druck (#415): Bis zu dieser Änderung stand die Lage der Wohnung als eigene Zeile in der Anschrift, und so ist sie in
// abgeschlossenen Abrechnungen eingefroren. Das ist keine geänderte Anschrift.
test('eingefroren mit der Lage der Wohnung in der Anschrift ist nicht „geändert“', () => {
  const frozen = ['Anna', 'EG', 'Lindenweg 12', '12345 Musterstadt']
  expect(addressCheck(st, { end: null }, frozen, haus, '2026-03-01', null)).toBeNull()
  expect(addressCheck(st, { end: '2025-06-30' }, frozen, haus, '2026-03-01', null)).toBe('former')
  // Eine heute eingetragene Anschrift für den Schriftverkehr ist dagegen eine andere.
  expect(addressCheck(st, { end: '2025-06-30', correspondenceAddress: neu }, frozen, haus, '2026-03-01', null)).toBe('outdated')
})

// Durchsicht S1: Das Anschriftfeld fasst sechs Zeilen; eine längere Zeile bricht um und wird abgeschnitten.
test('Anschriftfeld: zu viele oder zu lange Zeilen werden vor dem Druck genannt', () => {
  expect(addressFieldWarning(['Anna', 'Birkenweg 3', '54321 Anderswo'])).toBeNull()
  expect(addressFieldWarning(['Anna', 'a', 'b', 'c', 'd', 'e', 'f'])).toMatch(/7 Zeilen.*6/)
  expect(addressFieldWarning(['Anna', `Birkenweg ${'3'.repeat(ADDRESS_LINE_MAX)}`])).toBeNull()
  expect(addressFieldWarning(['Anna', 'a', 'b', 'c', 'd', `Birkenweg ${'3'.repeat(ADDRESS_LINE_MAX)}`])).toMatch(/Zeile „Birkenweg/)
})

test('Cockpit: alle betroffenen Mieter einer Abrechnung, beim Namen', () => {
  const statements = [
    { tenancyId: 'a', tenantName: 'Anna', unitName: 'EG' }, { tenancyId: 'b', tenantName: 'Bernd', unitName: 'OG' },
    { tenancyId: 'c', tenantName: 'Carla', unitName: 'DG' }, { tenancyId: 'd', tenantName: 'Dora', unitName: 'DG' },
  ]
  const tenancies = [
    { id: 'a', end: '2025-06-30' }, { id: 'b', end: '2025-03-31' }, { id: 'c', end: null }, { id: 'd', end: '2025-12-31', correspondenceAddress: neu },
  ]
  const found = addressFindings({ statements }, tenancies, haus, '2026-03-01')
  expect(found).toEqual([{ tenancyId: 'a', tenantName: 'Anna', check: 'former' }, { tenancyId: 'b', tenantName: 'Bernd', check: 'former' }])
  expect(addressCheckDetail(found)).toMatch(/^Anna und Bernd sind ausgezogen, ohne dass eine neue Anschrift eingetragen ist; .*§ 556 Abs\. 3 BGB/)
  // Abgeschlossen mit der Wohnung im Anschriftfeld, danach für Dora eine andere eingetragen; versendet schweigt alles.
  const letters = { d: { recipient: recipientLines('Dora', null, haus) } }
  const closed = addressFindings({ statements, letters, closed: { sentAt: null } }, tenancies, haus, '2026-03-01')
  expect(closed.find((f) => f.tenancyId === 'd')?.check).toBe('outdated')
  expect(addressCheckDetail(closed)).toContain('Die Anschrift von Dora lautet heute anders als beim Abschluss')
  expect(addressFindings({ statements, letters, closed: { sentAt: '2026-02-01' } }, tenancies, haus, '2026-03-01')).toEqual([])
})

// #964: Ohne eigene Anschrift geht der Brief an die Anschrift der Wohnung. Ein Stand, der noch die des Objekts trägt, ist
// dann „geändert“; eingefroren vor #415 (Wohnung als Zeile) und nach dem Auszug bleibt „former“.
test('Anschrift der Wohnung: geprüft wird gegen sie, nicht gegen die des Objekts', () => {
  const unit = { id: 'u', address: 'Lindenweg 12a' }
  const atUnit = recipientLines('Anna', null, { address: 'Lindenweg 12a, 12345 Musterstadt' })
  expect(addressCheck(st, { end: null }, atUnit, haus, '2026-03-01', null, unit)).toBeNull()
  expect(addressCheck(st, { end: null }, recipientLines('Anna', null, haus), haus, '2026-03-01', null, unit)).toBe('outdated')
  expect(addressCheck(st, { end: '2025-06-30' }, null, haus, '2026-03-01', null, unit)).toBe('former')
  expect(addressCheck(st, { end: '2025-06-30' }, ['Anna', 'EG', 'Lindenweg 12', '12345 Musterstadt'], haus, '2026-03-01', null, unit)).toBe('former')
  const found = addressFindings({ statements: [{ tenancyId: 't', tenantName: 'Anna', unitName: 'EG' }], letters: { t: { recipient: recipientLines('Anna', null, haus) } } },
    [{ id: 't', unitId: 'u', end: null }], haus, '2026-03-01', [unit])
  expect(found.map((f) => f.check)).toEqual(['outdated'])
})

test('Durchsicht M1: die Prüfung der Anschrift nimmt für ein Zimmer die Anschrift seiner Wohnung', () => {
  const haus = { address: 'Lindenweg 10, 12345 Musterstadt' }
  const units = [{ id: 'f', address: 'Lindenweg 12a' }, { id: 'r', parentUnitId: 'f' }]
  const statements = [{ tenancyId: 't', tenantName: 'Erika', unitName: 'Zimmer 1' }]
  const tenancies = [{ id: 't', unitId: 'r', end: null }]
  const letters = { t: { recipient: ['Erika', 'Lindenweg 12a', '12345 Musterstadt'] } }
  expect(addressFindings({ statements, letters, closed: { sentAt: null } }, tenancies, haus, '2026-03-01', units)).toEqual([])
})

test('#699: Wer seine Abrechnung noch nicht hat, dessen Anschrift bleibt zu prüfen', () => {
  const statements = [{ tenancyId: 'b', tenantName: 'Berger', unitName: 'OG' }]
  const closed = { sentAt: '2026-02-01', dispatches: [{ tenancyId: 'b', ownDate: true, sentAt: null, delivery: null }] }
  const moved = [{ id: 'b', end: '2025-12-31' }]
  expect(addressFindings({ statements, closed: { sentAt: '2026-02-01' } }, moved, { address: 'Weg 1' }, '2026-03-01')).toEqual([])
  expect(addressFindings({ statements, closed }, moved, { address: 'Weg 1' }, '2026-03-01').map((f) => f.check)).toEqual(['former'])
})

// #1223: Der Vermieter im Kopf gedruckter Berichte und Listen
const an = { ...vorgabe, landlordAddress: 'Hauptstr. 1, 10115 Berlin', printLandlord: true }
const blatt = (...objekte: Partial<Property>[]) => sheetLandlord(objekte.map((o) => objekt(o)), an)

test('Vermieter auf dem Blatt: ohne den Schalter keiner, sonst Name und Anschrift einmal', () => {
  expect(sheetLandlord([objekt({})], { ...an, printLandlord: false })).toBeNull()
  expect(sheetLandlord([objekt({})], vorgabe)).toBeNull()
  expect(sheetLandlord([objekt({})], null)).toBeNull()
  expect(blatt()).toBeNull()
  expect(blatt({}, {})).toBe('Erika Muster · Hauptstr. 1, 10115 Berlin')
  // Andere Schreibweise ist kein zweiter Vermieter
  expect(blatt({}, { landlordName: ' erika  Muster' })).toBe('Erika Muster · Hauptstr. 1, 10115 Berlin')
})

test('Vermieter auf dem Blatt: verschiedene stehen alle da, die Anschrift nur, wenn sie für alle gilt', () => {
  expect(blatt({ landlordName: 'Max Beispiel', landlordAddress: 'Weg 2, 50667 Köln' })).toBe('Max Beispiel · Weg 2, 50667 Köln')
  expect(blatt({}, { landlordName: 'Max Beispiel', landlordAddress: 'Weg 2, 50667 Köln' })).toBe('Erika Muster und Max Beispiel')
  expect(blatt({}, { landlordName: 'Max Beispiel', landlordAddress: '' })).toBe('Erika Muster und Max Beispiel')
  expect(blatt({}, { landlordName: 'Max Beispiel', landlordAddress: 'Hauptstr. 1, 10115 Berlin' })).toBe('Erika Muster und Max Beispiel · Hauptstr. 1, 10115 Berlin')
})

// Anders als der Brief, der die Anschrift erbt und danach fragt (#761): Auf dem Blatt stünde sie unbemerkt neben dem falschen Namen
test('Vermieter auf dem Blatt: Ein anderer Vermieter ohne eigene Anschrift bekommt nicht die aus den Einstellungen', () => {
  const max = { landlordName: 'Max Beispiel', landlordAddress: null }
  expect(blatt(max)).toBe('Max Beispiel')
  expect(blatt({}, max)).toBe('Erika Muster und Max Beispiel')
  expect(blatt({ landlordName: 'ERIKA Muster', landlordAddress: null })).toBe('ERIKA Muster · Hauptstr. 1, 10115 Berlin')
  expect(effectiveLandlord(objekt(max), an).landlordAddress).toBe('Hauptstr. 1, 10115 Berlin')
})

test('Vermieter auf dem Blatt: Ein Objekt ohne Namen wird genannt, statt dem anderen zuzufallen', () => {
  expect(blatt({}, { name: 'Lindenweg', landlordName: '' })).toBe('Erika Muster (nicht eingetragen für Lindenweg)')
  expect(blatt({ landlordName: '' })).toBeNull()
})
