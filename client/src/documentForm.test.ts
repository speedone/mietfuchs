// Das Ablagefenster der Dokumente (#802, Entwurf 10.5): Auswahl, Prüfung, Rumpf, Sperre, Aufbewahrung und der Hinweis
// auf den Belegeingang. Ohne DOM; das Fenster rendert nur.
import { describe, expect, test } from 'vitest'
import type { StoredDocument } from '../../shared/types.ts'
import {
  DOCUMENT_KIND_OPTIONS, documentDeleteQuestion, documentKindFor, newDocumentKindOptions, documentEditBody, documentFormBody, editKindOptions, emptyDocumentForm, formFromDocument, formerTenancyIds, invoiceHint, lockText, sortedDocuments,
  equipmentSubjectOptions, subjectBody, subjectOf, subjectOptions, subjectsWith, taxReceiptsPath, withFile, withKind, withPermanent,
} from './documentForm'

const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: null, tenancyId: 't1', equipmentId: null, workId: null, damageId: null, subjectLabel: 'Mietverhältnis Wohnung EG, ab 01.03.2021', kind: 'mietvertrag',
  date: '2021-02-15', title: 'Mietvertrag', file: '0123456789abcdef-v.pdf', originalName: 'v.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x',
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: true, createdAt: '2025-01-01T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})

describe('Auswahl der Arten', () => {
  test('alle Arten in Worten, ohne die Rechnungen der Umsatzsteuer und ohne „Abrechnung“ (legt nur Mietfuchs an), Sonstiges zuletzt', () => {
    expect(DOCUMENT_KIND_OPTIONS.map((o) => o.label)).toEqual([
      'Mietvertrag', 'Nachtrag (auch Mieterhöhung)', 'Kündigung', 'Stellplatzvertrag', 'Übergabeprotokoll', 'Schreiben', 'Zustellnachweis',
      'Kautionsnachweis (Bankbescheinigung)', 'Prüfnachweis oder Protokoll', 'Angebot', 'Versicherung', 'Foto', 'Notiz',
      'Kaufvertrag', 'Grundbuchauszug', 'Teilungserklärung', 'Darlehensvertrag', 'Energieausweis', 'Bescheid', 'Sonstiges',
    ])
  })
})

describe('Formular', () => {
  test('eine Datei belegt den Titel aus ihrem Namen vor, solange keiner eingegeben ist', () => {
    const form = withFile(emptyDocumentForm('2026-06-15'), 'Mietvertrag_Müller.pdf')
    expect(form.title).toBe('Mietvertrag Müller')
    expect(withFile({ ...form, title: 'Eigener Titel', titleTouched: true }, 'b.pdf').title).toBe('Eigener Titel')
  })

  test('ohne Datei bei einer Art mit Datei, ohne Datum oder mit leerer Notiz: die Angaben, die fehlen', () => {
    const empty = emptyDocumentForm('2026-06-15')
    expect(documentFormBody({ ...empty, kind: 'mietvertrag' }, false)).toEqual({ problems: [{ field: 'file', short: 'Datei fehlt', text: 'Dokument: Wählen Sie die Datei über „Datei“ aus.' }] })
    expect(documentFormBody({ ...empty, kind: 'notiz', text: '  ', date: '' }, false)).toEqual({ problems: [
      { field: 'date', short: 'Datum fehlt', text: 'Dokument: Geben Sie das Datum des Dokuments ein.' },
      { field: 'text', short: 'Text fehlt', text: 'Notiz: Schreiben Sie den Text der Notiz.' },
    ] })
  })

  test('der Rumpf nennt Art, Datum, Titel, Bezug und den Haken fürs Steuer-ZIP', () => {
    const form = { ...emptyDocumentForm('2026-06-15'), kind: 'versicherung' as const, title: ' Police ', inTaxZip: true }
    expect(documentFormBody(form, true)).toEqual({ body: { kind: 'versicherung', date: '2026-06-15', title: 'Police', inTaxZip: 'true' } })
    const note = { ...emptyDocumentForm('2026-06-15', 'notiz'), text: ' Fenster zieht ' }
    expect(documentFormBody(note, false)).toEqual({ body: { kind: 'notiz', date: '2026-06-15', title: '', inTaxZip: 'false', text: 'Fenster zieht' } })
  })

  // Durchsicht S5: Die weiche Aufbewahrung lässt sich schon beim Ablegen setzen.
  test('„Aufbewahren bis“ kommt mit, wenn es gesetzt ist, und muss ein Datum sein', () => {
    const form = emptyDocumentForm('2026-06-15', 'versicherung')
    expect(form.retainUntil).toBe('')
    expect(documentFormBody({ ...form, retainUntil: '2030-12-31' }, true)).toEqual({ body: { kind: 'versicherung', date: '2026-06-15', title: '', inTaxZip: 'false', retainUntil: '2030-12-31' } })
    expect(documentFormBody({ ...form, retainUntil: '31.12.2030' }, true)).toEqual({ problems: [{ field: 'retainUntil', short: 'Datum ungültig', text: 'Dokument: „Aufbewahren bis“ ist kein Datum. Wählen Sie es im Kalender oder lassen Sie das Feld leer.' }] })
  })

  test('Haken „Ins Steuer-ZIP“ folgt der Art, bis man ihn selbst setzt', () => {
    const form = emptyDocumentForm('2026-06-15', 'mietvertrag')
    expect(form.kind).toBe('mietvertrag')
    expect(form.inTaxZip).toBe(true)
    expect(withKind(form, 'foto').inTaxZip).toBe(false)
    expect(withKind({ ...form, inTaxZip: true, inTaxZipTouched: true }, 'foto').inTaxZip).toBe(true)
  })
})

// Praxisprüfung zu #802: Vorbelegt war immer „Mietvertrag“ mit Haken fürs Steuer-ZIP, auch am Schaden und für ein Bild;
// ein Foto des Schadens landete im Steuer-ZIP unter „Verträge“.
describe('Vorbelegte Art', () => {
  const works = [{ id: 'w1', kind: 'inspection' as const }, { id: 'w2', kind: 'maintenance' as const }, { id: 'w3', kind: 'repair' as const }]
  test('nach dem Ort: Schaden Foto, Prüfung und Wartung Prüfnachweis, Mietverhältnis Mietvertrag nur ohne einen', () => {
    expect(documentKindFor('d:s1')).toBe('foto')
    expect(documentKindFor('w:w1', { works })).toBe('pruefnachweis')
    expect(documentKindFor('w:w2', { works })).toBe('pruefnachweis')
    expect(documentKindFor('w:w3', { works })).toBe('')
    expect(documentKindFor('e:th', { duty: true })).toBe('pruefnachweis')
    expect(documentKindFor('e:th')).toBe('')
    expect(documentKindFor('t:t1', { contractFiled: false })).toBe('mietvertrag')
    expect(documentKindFor('t:t1', { contractFiled: true })).toBe('')
    expect(documentKindFor('p')).toBe('')
    expect(documentKindFor('u:u1')).toBe('')
  })

  test('jede vorbelegte Art steht im Katalog der angebotenen Arten', () => {
    const offered = new Set(DOCUMENT_KIND_OPTIONS.map((o) => o.value))
    for (const kind of ['foto', 'pruefnachweis', 'mietvertrag'] as const) expect(offered.has(kind)).toBe(true)
  })

  test('ohne passende Vorbelegung bleibt die Art leer, ist Pflicht, und der Haken ist aus', () => {
    const form = emptyDocumentForm('2026-06-15')
    expect(form.kind).toBe('')
    expect(form.inTaxZip).toBe(false)
    expect(documentFormBody(form, true)).toEqual({ problems: [{ field: 'kind', short: 'Art fehlt', text: 'Dokument: Wählen Sie die Art des Dokuments.' }] })
    expect(newDocumentKindOptions('')[0]).toEqual({ value: '', label: 'Bitte wählen' })
    expect(newDocumentKindOptions('foto').some((o) => o.value === '')).toBe(false)
  })

  test('ein Bild wird Foto, solange die Art leer ist; eine vom Ort vorbelegte Art bleibt (Handyfoto des Vertrags)', () => {
    const contract = emptyDocumentForm('2026-06-15', 'mietvertrag')
    const photographed = withFile(contract, 'Vertrag.jpg', 'image/jpeg')
    expect(photographed.kind).toBe('mietvertrag')
    expect(photographed.inTaxZip).toBe(true)
    expect(withFile(emptyDocumentForm('2026-06-15', 'pruefnachweis'), 'Protokoll.jpg', 'image/jpeg').kind).toBe('pruefnachweis')
    const image = withFile(emptyDocumentForm('2026-06-15'), 'Balkon.JPG', 'image/jpeg')
    expect(image.kind).toBe('foto')
    expect(image.inTaxZip).toBe(false)
    expect(withFile(emptyDocumentForm('2026-06-15'), 'Keller.heic', '').kind).toBe('foto')
    expect(withFile(contract, 'Vertrag.pdf', 'application/pdf').kind).toBe('mietvertrag')
    const chosen = withKind(emptyDocumentForm('2026-06-15'), 'uebergabeprotokoll')
    expect(withFile(chosen, 'Zaehler.png', 'image/png').kind).toBe('uebergabeprotokoll')
  })
})

describe('Hinweis auf den Belegeingang (#765 Punkt 5)', () => {
  test('heißt die Datei wie eine Rechnung und ist „Sonstiges“ gewählt, steht der Satz', () => {
    expect(invoiceHint('sonstiges', 'Rechnung_Heizung_2025.pdf')).toBe('Rechnungen zu Kosten gehören in den Belegeingang; nur dort werden sie gebucht.')
    expect(invoiceHint('sonstiges', 'Foto Keller.jpg')).toBeNull()
    expect(invoiceHint('mietvertrag', 'Rechnung.pdf')).toBeNull()
  })
})

describe('Sperre und Aufbewahrung', () => {
  test('ein gesperrtes Dokument sagt, bis wann', () => {
    expect(lockText(doc({ lockedUntil: '2035-12-31' }), '2026-06-15')).toBe('Aufbewahren mindestens bis 31.12.2035 (§ 14b UStG)')
    expect(lockText(doc({ lockedUntil: '2025-12-31' }), '2026-06-15')).toBeNull()
    expect(lockText(doc({}), '2026-06-15')).toBeNull()
  })

  test('die Rückfrage vor dem Löschen nennt die Aufbewahrung und den Papierkorb', () => {
    expect(documentDeleteQuestion(doc({ retainUntil: '2030-01-01' }), '2026-06-15')).toBe(
      '„Mietvertrag“ wird gelöscht. Sie wollten es bis 01.01.2030 aufbewahren. Die Datei liegt danach zwölf Monate im Papierkorb; im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen.')
    expect(documentDeleteQuestion(doc({ file: null, kind: 'notiz', title: 'Absprache' }), '2026-06-15')).toBe(
      '„Absprache“ wird gelöscht. Im Verlauf (Einstellungen, Reiter „Verlauf“) lässt sich das Löschen zurücknehmen.')
  })
})

describe('Liste', () => {
  test('neueste zuerst; „Ehemalige Mieter“ sind die mit Mietende vor heute', () => {
    const a = doc({ id: 'a', date: '2020-01-01' })
    const b = doc({ id: 'b', date: '2025-01-01' })
    expect(sortedDocuments([a, b]).map((d) => d.id)).toEqual(['b', 'a'])
    expect([...formerTenancyIds([{ id: 't1', end: '2025-12-31' }, { id: 't2', end: null }, { id: 't3', end: '2026-06-15' }], '2026-06-15')]).toEqual(['t1'])
  })
})

describe('Bezug und Steuer-ZIP', () => {
  test('der Bezug: Objekt, Wohnungen, Mietverhältnisse mit Mietende, ohne Mieternamen in der Kennung', () => {
    const units = [{ id: 'u1', name: 'EG' }]
    const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Müller', start: '2021-03-01', end: '2025-12-31' }]
    expect(subjectOptions('Haus', units, tenancies)).toEqual([
      { value: 'p', label: 'Objekt Haus' },
      { value: 'u:u1', label: 'Wohnung EG' },
      { value: 't:t1', label: 'Müller (EG), 01.03.2021 bis 31.12.2025' },
    ])
  })

  test('„Verträge und Dokumente mitnehmen“ abgewählt hängt documents=0 an', () => {
    expect(taxReceiptsPath(2025, true)).toBe('/api/receipts/tax/2025')
    expect(taxReceiptsPath(2025, false)).toBe('/api/receipts/tax/2025?documents=0')
  })
})

// Durchsicht S5 (Entwurf 12.2): Bearbeiten eines abgelegten Dokuments.
describe('Bearbeiten', () => {
  test('das Formular zeigt den gespeicherten Stand, der Bezug die gespeicherte Wahl', () => {
    const d = doc({ title: 'Mietvertrag', retainUntil: '2031-12-31', inTaxZip: false })
    expect(formFromDocument(d)).toEqual({ kind: 'mietvertrag', kindTouched: true, date: '2021-02-15', title: 'Mietvertrag', titleTouched: true, text: '', inTaxZip: false, inTaxZipTouched: true, retainUntil: '2031-12-31', permanent: false, permanentTouched: true, validUntil: '' })
    expect(subjectOf(d)).toBe('t:t1')
    expect(subjectOf(doc({ tenancyId: null, unitId: 'u1' }))).toBe('u:u1')
    expect(subjectOf(doc({ tenancyId: null, unitId: null }))).toBe('p')
    expect(subjectOf(doc({ tenancyId: null, unitId: 'u1', equipmentId: 'e1' }))).toBe('e:e1')
    expect(subjectOf(doc({ tenancyId: null, unitId: 'u1', equipmentId: 'e1', workId: 'w1' }))).toBe('w:w1')
  })

  test('fehlt der gespeicherte Bezug in der Auswahl (ehemaliger Mieter, gelöschte Wohnung), steht er mit seinem Bezug in Worten darin', () => {
    const options = [{ value: 'p', label: 'Objekt Haus' }]
    expect(subjectsWith(options, doc({}))).toEqual([...options, { value: 't:t1', label: 'Mietverhältnis Wohnung EG, ab 01.03.2021' }])
    expect(subjectsWith(options, doc({ tenancyId: null }))).toBe(options)
  })

  test('der Bezug im Rumpf nennt beide Felder, damit „Objekt“ den bisherigen löst', () => {
    const none = { unitId: null, tenancyId: null, equipmentId: null, workId: null, damageId: null }
    expect(subjectBody('p')).toEqual(none)
    expect(subjectBody('u:u1')).toEqual({ ...none, unitId: 'u1' })
    expect(subjectBody('t:t1')).toEqual({ ...none, tenancyId: 't1' })
    // Gerät und Arbeit (#801, PR 5): Die Wohnung setzt der Server aus ihnen.
    expect(subjectBody('e:e1')).toEqual({ ...none, equipmentId: 'e1' })
    expect(subjectBody('w:w1')).toEqual({ ...none, workId: 'w1' })
    // Schaden (#801, PR 7)
    expect(subjectBody('d:s1')).toEqual({ ...none, damageId: 's1' })
  })

  test('der Rumpf beim Ändern: Haken als Wahrheitswert, leere Aufbewahrung als null, ein Titel ist Pflicht', () => {
    const form = formFromDocument(doc({}))
    expect(documentEditBody({ ...form, retainUntil: '' })).toEqual({ body: { kind: 'mietvertrag', date: '2021-02-15', title: 'Mietvertrag', inTaxZip: true, retainUntil: null, permanent: false, validUntil: null } })
    expect(documentEditBody({ ...form, title: ' ' })).toEqual({ problems: [{ field: 'title', short: 'Titel fehlt', text: 'Dokument: Geben Sie dem Dokument einen Titel.' }] })
    const note = formFromDocument(doc({ kind: 'notiz', file: null, text: 'Fenster zieht', title: 'Notiz' }))
    expect(documentEditBody(note)).toEqual({ body: { kind: 'notiz', date: '2021-02-15', title: 'Notiz', inTaxZip: true, retainUntil: null, permanent: false, validUntil: null, text: 'Fenster zieht' } })
  })

  test('eine Datei wird keine Notiz und eine Notiz keine Datei: die Auswahl beim Ändern', () => {
    expect(editKindOptions('mietvertrag').some((o) => o.value === 'notiz')).toBe(false)
    expect(editKindOptions('mietvertrag').some((o) => o.value === 'mietvertrag')).toBe(true)
    expect(editKindOptions('notiz')).toEqual([{ value: 'notiz', label: 'Notiz' }])
  })
})

describe('Bezug Gerät (#801, PR 5)', () => {
  test('eingebaute Geräte mit Ort; ein ausgebautes nur, wenn gewählt', () => {
    const units = [{ id: 'u1', name: 'EG' }]
    const eqs = [{ id: 'e1', label: 'Therme', unitId: 'u1', removedOn: null }, { id: 'e2', label: 'Aufzug', unitId: null, removedOn: '2024-01-01' }]
    expect(equipmentSubjectOptions(units, eqs)).toEqual([{ value: 'e:e1', label: 'Therme (Wohnung EG)' }])
    expect(equipmentSubjectOptions(units, eqs, 'e:e2').map((o) => o.label)).toEqual(['Therme (Wohnung EG)', 'Aufzug (Ganzes Haus)'])
  })
})

// Unterlagen PR 2 (Entwurf 6): „Gilt dauerhaft“ folgt der Art, bis er selbst gesetzt ist; „Gilt bis“ nur dauerhaft.
describe('Gilt dauerhaft', () => {
  test('folgt der Art, ein selbst gesetzter Haken bleibt, ohne ihn kein Ende', () => {
    const form = withKind(emptyDocumentForm('2026-06-15'), 'mietvertrag')
    expect(form.permanent).toBe(true)
    expect(withKind(form, 'foto').permanent).toBe(false)
    const chosen = withPermanent({ ...form, validUntil: '2030-01-01' }, false)
    expect([chosen.permanent, chosen.validUntil]).toEqual([false, ''])
    expect(withKind(chosen, 'versicherung').permanent).toBe(false)
  })
  test('der Rumpf nennt den Haken nur, wenn er selbst gesetzt ist, das Ende nur dauerhaft', () => {
    const form = withKind(emptyDocumentForm('2026-06-15'), 'energieausweis')
    expect(documentFormBody(form, true)).toEqual({ body: { kind: 'energieausweis', date: '2026-06-15', title: '', inTaxZip: 'false' } })
    expect(documentFormBody({ ...withPermanent(form, true), validUntil: '2036-06-15' }, true)).toEqual({ body: { kind: 'energieausweis', date: '2026-06-15', title: '', inTaxZip: 'false', permanent: 'true', validUntil: '2036-06-15' } })
  })
  test('„Gilt bis“ vor dem Datum, ohne „dauerhaft“ oder kein Datum ist ein Fehler am Feld', () => {
    const form = withKind(emptyDocumentForm('2026-06-15'), 'energieausweis')
    const fields = (f: typeof form) => ('problems' in documentFormBody(f, true) ? (documentFormBody(f, true) as { problems: { field: string; short: string }[] }).problems.map((p) => p.short) : [])
    expect(fields({ ...form, validUntil: '2020-01-01' })).toEqual(['Vor dem Datum'])
    expect(fields({ ...form, permanent: false, validUntil: '2030-01-01' })).toEqual(['Nur dauerhaft'])
    expect(fields({ ...form, validUntil: '1.1.2030' })).toEqual(['Datum ungültig'])
  })
})

describe('Einträge „von Mietfuchs“ (#802, Entwurf 14.2)', () => {
  test('„Druckansicht“ führt zur Abrechnung bzw. zum Fenster der Mieterhöhung; eine eigene Datei oder ein Dokument nicht', async () => {
    const { generatedTarget } = await import('./documentForm')
    const base = { generatedRef: 'abrechnung:c1:t1:2026-03-10T10:00:00.000Z', file: null, tenancyId: 't1', propertyId: 'p1', kind: 'abrechnung' } as const
    // ohne Zeitraum im Bezug (vor der Durchsicht angelegt): wie bisher der Zeitraum der Seitenleiste
    expect(generatedTarget(base)).toEqual({ tab: 'abrechnung', propertyId: 'p1', period: null, focus: null })
    expect(generatedTarget({ ...base, kind: 'schreiben', generatedRef: 'schreiben:r1:2026-03-10T10:00:00.000Z' }))
      .toEqual({ tab: 'stammdaten', propertyId: 'p1', period: null, focus: { kind: 'rentIncrease', tenancyId: 't1' } })
    expect(generatedTarget({ ...base, file: 'abc.pdf' })).toBeNull()
    expect(generatedTarget({ ...base, generatedRef: null })).toBeNull()
  })
  test('der Eintrag führt in seinen eigenen Zeitraum, Weg d zur Heizkostenabrechnung der Anlage (Durchsicht)', async () => {
    const { generatedTarget } = await import('./documentForm')
    const base = { file: null, tenancyId: 't1', propertyId: 'p1', kind: 'abrechnung' } as const
    expect(generatedTarget({ ...base, generatedRef: 'abrechnung:c1:t1:2026-03-10T10:00:00.000Z#nk=2024-07' }))
      .toEqual({ tab: 'abrechnung', propertyId: 'p1', period: '2024-07', focus: null })
    expect(generatedTarget({ ...base, generatedRef: 'abrechnung:c2:t1:2026-03-10T10:00:00.000Z#heizung=a1|2024-10|2025-01' }))
      .toEqual({ tab: 'abrechnung', propertyId: 'p1', period: '2025-01', focus: { kind: 'heatingSettlement', id: 'a1|2024-10' } })
    // ein unbekannter Zusatz wie ohne
    expect(generatedTarget({ ...base, generatedRef: 'abrechnung:c1:t1:2026-03-10T10:00:00.000Z#xyz' }))
      .toEqual({ tab: 'abrechnung', propertyId: 'p1', period: null, focus: null })
  })
  test('#899: das Schreiben zur Freigabe der Kaution führt zum Fenster der Kaution des Mietverhältnisses', async () => {
    const { generatedTarget } = await import('./documentForm')
    expect(generatedTarget({ generatedRef: 'schreiben:r1:2026-03-10T10:00:00.000Z#kaution', file: null, tenancyId: 't1', propertyId: 'p1', kind: 'schreiben' }))
      .toEqual({ tab: 'stammdaten', propertyId: 'p1', period: null, focus: { kind: 'deposit', tenancyId: 't1' } })
  })
})
