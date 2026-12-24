// Integrationstests gegen den echten Server: das Anschreiben zur Abrechnung (#415). Die Ebenen
// (Vorgabe, Installation, Objekt, Mieter), die Prüfung der Platzhalter, das Einfrieren mit dem
// Abschluss und die Abrechnungen, die vor #415 abgeschlossen wurden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import type { HeatingPlant, LetterTemplates, Property, Settings, Settlement, StatementLetter, TenancyLetter, Tenancy, Unit } from '../../shared/types.ts'
import { DEFAULT_LETTER_TEXTS, resolveTemplate, unmaskLetterText, withLaterFields } from '../../shared/letter.ts'
import { closedHeatingSettlements, closedSettlements, tenancyLetterAdjustments, tenancyLetterTakenSteps, tenancyLetterTexts } from '../src/db/schema.ts'
import type { SettlementOverview } from '../../shared/tenantOverview.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type Server, inDatabase, jsonOf, restore, startServer, startServerIn } from '../testing/api.ts'

const plain = (s: string | undefined): string => (s ?? '').replace(/ /g, ' ')
const send = (s: Server, url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const letterOf = (st: Settlement, tenancyId: string): StatementLetter => st.letters?.[tenancyId] ?? assert.fail(`kein Anschreiben für ${tenancyId}`)

// Ein Haus mit einem Mieter, dessen Vorauszahlungen die Kosten nicht decken: 600 € Grundsteuer, 12 × 40 €.
async function house(s: Server) {
  await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: 'DE02120300000000202051', paymentDeadlineDays: 14 }) })
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
  const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }] }) })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
  return { unit, tenancy }
}

test('Anschreiben (#415): Vorgaben mit eingesetzten Werten, Ebenen und je Mieter', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const live = await s.api<Settlement>('/api/settlement/2025')
    const l = letterOf(live, tenancy.id)
    assert.equal(plain(l.texts.backPayment), 'Es ergibt sich eine Nachzahlung von 120,00 €. Bitte überweisen Sie den Betrag innerhalb von 14 Tagen nach Zugang dieser Abrechnung auf das Konto DE02 1203 0000 0000 2020 51 (Max Vermieter).')
    assert.equal(l.texts.salutation, 'Guten Tag Erika Mustermann,')
    assert.equal(l.texts.subject, 'Betriebskostenabrechnung 2025, Wohnung EG')
    assert.equal(plain(l.values.VorauszahlungBisher), '40,00 €')
    // Vorgabe der Einstellungen wie der frühere Schalter: Vorschlag ankündigen.
    assert.equal(l.adjustment.mode, 'suggestion')
    assert.equal(l.adjustment.newCents, 5000)
    assert.match(plain(l.texts.adjustSuggestion), /auf 50,00 € angepasst/)

    const templates = await s.api<LetterTemplates>(`/api/letter-texts?property=${(await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? ''}`)
    assert.deepEqual(templates.defaults, DEFAULT_LETTER_TEXTS)
    assert.deepEqual(templates.installation, {})
    assert.deepEqual(templates.property, {})
    assert.equal(templates.adjustDefault, 'suggestion')

    // Ein unbekannter Platzhalter ist auf jeder Ebene eine 400, und nichts wird gespeichert.
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    for (const [url, method] of [['/api/letter-texts', 'PUT'], [`/api/properties/${propertyId}/letter-texts`, 'PUT'], [`/api/settlement/2025/letters/${tenancy.id}`, 'PUT']] as const) {
      const res = await send(s, url, method, { texts: { greeting: 'Gruß {Nam}' } })
      assert.equal(res.status, 400, url)
      assert.match((await jsonOf<{ error: string }>(res)).error, /Gruß.*\{Nam\}/, url)
    }
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.greeting, 'Mit freundlichen Grüßen')

    // Installation, darüber das Objekt, darüber der Mieter.
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Viele Grüße', closing: 'Danke, {Name}.' } })).status, 200)
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: { greeting: 'Herzliche Grüße' } })).status, 200)
    let now = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(now.texts.greeting, 'Herzliche Grüße')
    assert.equal(now.texts.closing, 'Danke, Erika Mustermann.')
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Bis bald' }, adjustment: { mode: 'custom', cents: 6000 } })).status, 200)
    now = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(now.texts.greeting, 'Bis bald')
    assert.deepEqual({ mode: now.adjustment.mode, newCents: now.adjustment.newCents }, { mode: 'custom', newCents: 6000 })
    assert.match(plain(now.texts.adjustCustom), /auf 60,00 € angepasst\.$/)
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>('/api/settlement/2025/letters'), { [tenancy.id]: { texts: { greeting: 'Bis bald' }, adjustment: { mode: 'custom', cents: 6000, from: null } } })
    // `null` nimmt die eigene Angabe weg; die Ebene darüber gilt wieder.
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { greeting: null }, adjustment: null })).status, 200)
    now = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(now.texts.greeting, 'Herzliche Grüße')
    assert.equal(now.adjustment.mode, 'suggestion')

    // Die Vorgabe der Anpassung steht in den Einstellungen (früher `printAdjustSuggestion`).
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustDefault: 'none' })).status, 200)
    assert.equal((await s.api<{ printAdjustSuggestion?: boolean }>('/api/settings')).printAdjustSuggestion, false)
    assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).adjustment, { mode: 'none', newCents: null, from: null })
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustDefault: 'immer' })).status, 400)

    // Ein Mietverhältnis eines anderen Objekts nimmt die Route nicht an.
    assert.equal((await send(s, '/api/settlement/2025/letters/gibt-es-nicht', 'PUT', { texts: {} })).status, 404)
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): friert mit dem Abschluss ein; spätere Vorlagen ändern es nicht', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Viele Grüße' } })
    await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: {}, adjustment: { mode: 'custom', cents: 5500 } })
    const before = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)

    await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Ganz anders', intro: 'Neu' } })
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ iban: '' }) })
    const closed = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(letterOf(closed, tenancy.id), before, 'der eingefrorene Text bleibt')
    // Je Mieter lässt sich nach dem Abschluss nichts mehr ändern.
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'X' } })).status, 409)

    // Wieder geöffnet gilt die laufende Vorlage, die eigene Wahl des Mieters bleibt.
    assert.equal((await send(s, '/api/settlement/2025/close', 'DELETE')).status, 200)
    const open = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(open.texts.greeting, 'Ganz anders')
    assert.equal(open.adjustment.newCents, 5500)
  } finally {
    s.stop()
  }
})

// Druck (#415), Durchsicht K1: Die Route gibt `lettersOf` Wohnungen und Kostenpositionen mit; Wohnfläche, Kontakt und je
// Position mit Lohnanteil nach § 35a EStG Rechnungsbetrag und Lohnanteil stehen im Anschreiben und frieren mit ihm ein.
test('Anschreiben (#415): Wohnfläche, Kontakt und Lohnanteil der Rechnung frieren mit dem Abschluss ein', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await house(s)
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordContact: 'Tel. 0123 456789' }) })
    const hauswart = await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Hauswart', description: 'Hausmeisterdienst', amountCents: 180000, labor35aCents: 150000, key: 'area' }) })
    const live = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.deepEqual(live.labor35a, { [hauswart.id]: { amountCents: 180000, laborCents: 150000 } })
    assert.equal(live.premises?.areaM2, 60)
    assert.equal(live.sender?.contact, 'Tel. 0123 456789')

    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    // Danach geänderte Stammdaten ändern das eingefrorene Anschreiben nicht.
    await s.api(`/api/units/${unit.id}`, { method: 'PUT', body: JSON.stringify({ ...unit, areaM2: 75 }) })
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordContact: 'Tel. 0999 1' }) })
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.deepEqual(closed.labor35a, { [hauswart.id]: { amountCents: 180000, laborCents: 150000 } })
    assert.equal(closed.premises?.areaM2, 60)
    assert.equal(closed.sender?.contact, 'Tel. 0123 456789')
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): eine vor #415 abgeschlossene Abrechnung bekommt kein Anschreiben, sie druckt wie bisher (Durchsicht S1)', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    // So sieht ein Stand aus, den eine ältere Version eingefroren hat: ohne Anschreiben.
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      const stand: unknown = row.settlement
      if (stand === null || typeof stand !== 'object') return assert.fail('kein eingefrorener Stand')
      assert.ok('letters' in stand, 'Vorbedingung: der Abschluss hat das Anschreiben eingefroren')
      await db.update(closedSettlements).set({ settlement: { ...stand, letters: undefined } }).where(eq(closedSettlements.id, row.id))
    })
    await send(s, '/api/letter-texts', 'PUT', { texts: { backPayment: 'Zahlen Sie {Betrag}.' } })
    const closed = await s.api<Settlement>('/api/settlement/2025')
    assert.notEqual(closed.closed, null)
    // Was zugestellt wurde, ändert eine Programmänderung nicht rückwirkend: kein Anschreiben, die Seite druckt den alten Aufbau.
    assert.equal(closed.letters, undefined)
    assert.equal(closed.statements[0]?.tenancyId, tenancy.id)
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): Backup und Wiederherstellen bringen alle Ebenen mit', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Viele Grüße' }, adjustDefault: 'none' })
    await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: { closing: 'Danke.' } })
    await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { salutation: 'Hallo {Name},' }, adjustment: { mode: 'custom', cents: 7000 } })
    const before = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const fresh = await startServer()
    try {
      // Vorher die Vorgaben: Eine frische Einrichtung hat keine eigenen Texte.
      assert.deepEqual((await fresh.api<LetterTemplates>('/api/letter-texts')).installation, {})
      const r = await restore(fresh, zip)
      assert.equal(r.status, 200, JSON.stringify(r.body))
      assert.deepEqual(letterOf(await fresh.api<Settlement>('/api/settlement/2025'), tenancy.id), before)
      assert.equal((await fresh.api<LetterTemplates>('/api/letter-texts')).adjustDefault, 'none')
    } finally {
      fresh.stop()
    }
  } finally {
    s.stop()
  }
})

// Durchsicht S5: Die getrennte Heizkostenabrechnung (Weg d) hat ihr eigenes Anschreiben, eigene Anpassungen je
// Mieter (`doc` mit Anlage und Heizperiode), friert es mit ihrem Abschluss ein und sperrt danach.
test('Anschreiben (#415): getrennte Heizkostenabrechnung mit eigenem Anschreiben, Einfrieren und Sperre', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send(s, '/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(s, url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
    assert.equal((await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 }) })
    const url = `/api/heating-settlement/${plant.id}/2025-05`

    assert.match(letterOf(await s.api<Settlement>(url), tenancy.id).texts.subject, /^Heizkostenabrechnung/)
    assert.equal((await send(s, `${url}/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Warme Grüße' } })).status, 200)
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>(`${url}/letters`), { [tenancy.id]: { texts: { greeting: 'Warme Grüße' }, adjustment: null } })
    // Eigener Schlüssel: Die Betriebskostenabrechnung desselben Mieters bleibt bei der Vorlage.
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>('/api/settlement/2025/letters'), {})
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.greeting, 'Mit freundlichen Grüßen')

    let closing = await send(s, `${url}/close`, 'POST', {})
    if (closing.status === 409) closing = await send(s, `${url}/close`, 'POST', { despiteErrors: (await jsonOf<{ errorToken?: string }>(closing)).errorToken })
    assert.equal(closing.status, 201)
    await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Später geändert' } })
    assert.equal(letterOf(await s.api<Settlement>(url), tenancy.id).texts.greeting, 'Warme Grüße', 'eingefroren')
    assert.equal((await send(s, `${url}/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'X' } })).status, 409)

    // Ein Stand von vor #415 hat kein Anschreiben und bekommt keines.
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedHeatingSettlements)
      if (!row) return assert.fail('kein Abschluss')
      const stand: unknown = row.settlement
      if (stand === null || typeof stand !== 'object') return assert.fail('kein eingefrorener Stand')
      await db.update(closedHeatingSettlements).set({ settlement: { ...stand, letters: undefined } }).where(eq(closedHeatingSettlements.id, row.id))
    })
    assert.equal((await s.api<Settlement>(url)).letters, undefined)
  } finally {
    s.stop()
  }
})

// Integrationsdurchsicht zu #415: Der Schlüssel der Anschreiben je Mieter nennt das Objekt; ein Wechsel des
// Zeitraums und das Umhängen in ein anderes Objekt nehmen die offenen Anschreiben mit.
type PeriodPreview = { token: string, letters?: string[], groups: { id: string, suggested: string }[], overrides: { tenancyId: string, ask: { period: string }[] }[] }
const answersOf = (p: PeriodPreview) => ({
  understood: true,
  token: p.token,
  groups: Object.fromEntries(p.groups.map((g) => [g.id, g.suggested || 'split'])),
  overrides: Object.fromEntries(p.overrides.map((o) => [o.tenancyId, Object.fromEntries(o.ask.map((a) => [a.period, null]))])),
})

test('Anschreiben (#415): ein Wechsel des Abrechnungszeitraums entfernt die Anschreiben betroffener Zeiträume und sagt es vorher', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Bis bald' }, adjustment: { mode: 'custom', cents: 12300 } })).status, 200)
    // Ein unberührter Zeitraum behält sein Anschreiben.
    assert.equal((await send(s, `/api/settlement/2024/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Alter Gruß' } })).status, 200)
    const rules = { startMonth: 1, changes: ['2025-05'] }
    const preview = await jsonOf<PeriodPreview>(await send(s, `/api/properties/${propertyId}/period/preview`, 'POST', { rules }))
    assert.deepEqual(preview.letters, ['Das eigene Anschreiben von Erika Mustermann für 2025 entfällt, weil sich der Zeitraum ändert; danach gilt die Vorlage.'])
    const changed = await send(s, `/api/properties/${propertyId}/period`, 'PUT', { rules, answers: answersOf(preview) })
    assert.equal(changed.status, 200, JSON.stringify(await changed.clone().json()))
    const rump = letterOf(await s.api<Settlement>('/api/settlement/2025-01'), tenancy.id)
    assert.equal(rump.texts.greeting, 'Mit freundlichen Grüßen')
    assert.equal(rump.adjustment.mode, 'suggestion')
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>('/api/settlement/2025-01/letters'), {})
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2024-01'), tenancy.id).texts.greeting, 'Alter Gruß')
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): ein Wechsel der Heizperiode entfernt die Anschreiben der getrennten Heizkostenabrechnung und sagt es vorher', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send(s, '/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(s, url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
    assert.equal((await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
    const url = `/api/heating-settlement/${plant.id}/2025-05`
    assert.equal((await send(s, `${url}/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Warme Grüße' } })).status, 200)

    const next = { startMonth: 5, changes: ['2025-11'] }
    type HeatPreview = { token: string, letters?: string[], blocked: string[], groups: { from: string, suggested: string }[], overrides: { tenancyId: string, ask: { kind: string, period: string }[] }[] }
    const preview = await jsonOf<HeatPreview>(await send(s, `/api/heating-plants/${plant.id}/period/preview`, 'POST', { rules: next }))
    assert.deepEqual(preview.blocked, [])
    assert.equal(preview.letters?.length, 1)
    assert.match(preview.letters?.[0] ?? '', /^Das eigene Anschreiben von Erika Mustermann für die Heizkosten .* entfällt, weil sich der Zeitraum ändert; danach gilt die Vorlage\.$/)
    const asks = (kind: string) => Object.fromEntries(preview.overrides.map((o) => [o.tenancyId, Object.fromEntries(o.ask.filter((a) => a.kind === kind).map((a) => [a.period, null]))]))
    const answers = { understood: true, token: preview.token, groups: Object.fromEntries(preview.groups.map((g) => [g.from, g.suggested])), overrides: asks('heating'), totals: asks('total') }
    const changed = await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: next, answers })
    assert.equal(changed.status, 200, JSON.stringify(await changed.clone().json()))
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>(`${url}/letters`), {})
    await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterTexts), []))
  } finally {
    s.stop()
  }
})

// Durchsicht zu PR #427, K4: keine verwaisten Anschreiben, die später wieder auftauchen.
test('Anschreiben (#415): Ausschalten der getrennten Heizkostenabrechnung entfernt ihre offenen Anschreiben', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send(s, '/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(s, url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
    assert.equal((await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
    assert.equal((await send(s, `/api/heating-settlement/${plant.id}/2025-05/letters/${tenancy.id}`, 'PUT', { texts: { greeting: 'Warme Grüße' } })).status, 200)
    const aus = await jsonOf<{ token: string }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', { separate: false }))
    const res = await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { separate: false, answers: { merge: false, token: aus.token, understood: true } })
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()))
    await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterTexts), []))
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): eine Wohnung, die das Objekt wechselt, nimmt die offenen Anschreiben ihrer Mieter nicht mit', async () => {
  const s = await startServer()
  try {
    const { unit, tenancy } = await house(s)
    const first = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}?property=${first}`, 'PUT', { texts: { greeting: 'Bis bald' } })).status, 200)
    const other = await jsonOf<{ id: string }>(await send(s, '/api/properties', 'POST', { name: 'Haus am Hang', address: 'Am Hang 3, 01067 Dresden' }))
    const moved = await send(s, `/api/units/${unit.id}`, 'PUT', { propertyId: other.id })
    assert.equal(moved.status, 200, JSON.stringify(await moved.clone().json()))
    await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterTexts), []))
  } finally {
    s.stop()
  }
})

test('Anschreiben (#415): ein Mietverhältnis, das in ein anderes Objekt wechselt, nimmt seine offenen Anschreiben nicht mit', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const first = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}?property=${first}`, 'PUT', { texts: { greeting: 'Bis bald' }, adjustment: { mode: 'custom', cents: 12300 } })).status, 200)
    const other = await jsonOf<{ id: string }>(await send(s, '/api/properties', 'POST', { name: 'Haus am Hang', address: 'Am Hang 3, 01067 Dresden' }))
    const unit = await jsonOf<Unit>(await send(s, '/api/units', 'POST', { name: 'OG', areaM2: 50, participates: true, propertyId: other.id }))
    await send(s, '/api/costItems', 'POST', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 30000, key: 'area', propertyId: other.id })
    assert.equal((await send(s, `/api/tenancies/${tenancy.id}`, 'PUT', { unitId: unit.id })).status, 200)
    const moved = letterOf(await s.api<Settlement>(`/api/settlement/2025?property=${other.id}`), tenancy.id)
    assert.equal(moved.texts.greeting, 'Mit freundlichen Grüßen')
    assert.equal(moved.adjustment.mode, 'suggestion')
    assert.deepEqual(await s.api<Record<string, TenancyLetter>>(`/api/settlement/2025/letters?property=${other.id}`), {})
    await inDatabase(s, async (db) => {
      assert.deepEqual(await db.select().from(tenancyLetterTexts), [])
      assert.deepEqual(await db.select().from(tenancyLetterAdjustments), [])
    })
  } finally {
    s.stop()
  }
})

// #761 (Durchsicht): Bestand wie bei Nutzern von main, am Objekt ein anderer Vermieter nur mit Namen, Anschrift und Kontakt
// leer. Absender, Rücksendeangabe und Fußzeile bleiben, wie sie waren (aus den Einstellungen); ein Zwischenstand ließ sie
// still weg, und die Rücksendeangabe nannte die Adresse des Objekts.
test('#761: anderer Vermieter am Objekt ohne eigene Anschrift: Anschreiben wie bisher mit Anschrift und Kontakt der Einstellungen', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, '/api/settings', 'PUT', { landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 0123 456789', printFooter: true })).status, 200)
    assert.equal((await send(s, `/api/properties/${propertyId}`, 'PUT', { landlordName: 'Erika und Max Muster' })).status, 200)
    const l = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(l.sender?.returnLine, 'Erika und Max Muster · Hauptstr. 1, 12345 Ort')
    assert.equal(l.sender?.footer, 'Erika und Max Muster · Hauptstr. 1, 12345 Ort · Tel. 0123 456789 · IBAN DE02 1203 0000 0000 2020 51')
  } finally {
    s.stop()
  }
})

// Teil 2 von #415: Anschrift und Kontakt des Vermieters, Anrede je Mietverhältnis, Anschreiben mitdrucken.
test('Anschreiben (#415, Teil 2): Anschrift des Vermieters, Anrede und „mitdrucken“, auf jeder Ebene und eingefroren', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, '/api/settings', 'PUT', { landlordAddress: ' Hauptstr. 1, 10115 Berlin ', landlordContact: 'Tel. 030 123456', printFooter: true })).status, 200)
    const settings = await s.api<Settings>('/api/settings')
    assert.equal(settings.landlordAddress, 'Hauptstr. 1, 10115 Berlin')
    assert.equal(settings.landlordContact, 'Tel. 030 123456')
    assert.equal(settings.printFooter, true)
    // Was keine Angabe der richtigen Art ist, wird abgelehnt und nicht still gespeichert.
    assert.equal((await send(s, '/api/settings', 'PUT', { printLetter: 'ja' })).status, 400)
    assert.equal((await send(s, '/api/settings', 'PUT', { landlordAddress: 5 })).status, 400)

    let l = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(l.sender?.returnLine, 'Max Vermieter · Hauptstr. 1, 10115 Berlin')
    assert.equal(l.sender?.footer, 'Max Vermieter · Hauptstr. 1, 10115 Berlin · Tel. 030 123456 · IBAN DE02 1203 0000 0000 2020 51')

    // Am Objekt abweichend; `null` heißt wieder „die Vorgabe gilt“.
    assert.equal((await send(s, `/api/properties/${propertyId}`, 'PUT', { landlordAddress: 'Am Hang 3, 01067 Dresden' })).status, 200)
    l = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(l.sender?.returnLine, 'Max Vermieter · Am Hang 3, 01067 Dresden')
    assert.equal((await s.api<Property[]>('/api/properties'))[0]?.landlordAddress, 'Am Hang 3, 01067 Dresden')

    // Die Anrede beim Mietverhältnis.
    assert.equal((await send(s, `/api/tenancies/${tenancy.id}`, 'PUT', { letterSalutation: 'Sehr geehrte Frau Mustermann' })).status, 200)
    l = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(l.texts.salutation, 'Sehr geehrte Frau Mustermann,')

    // Anschreiben mitdrucken: Vorgabe der Installation und am Objekt, über die Routen des Anschreibens.
    let templates = await s.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)
    assert.equal(templates.printLetter, true)
    assert.equal(templates.propertyPrintLetter, null)
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, printLetter: false })).status, 200)
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, printLetter: true })).status, 200)
    templates = await s.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)
    assert.equal(templates.printLetter, false)
    assert.equal(templates.propertyPrintLetter, true)
    assert.equal((await s.api<Settings>('/api/settings')).printLetter, false)
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, printLetter: null })).status, 200)
    assert.equal((await s.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)).propertyPrintLetter, null)
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, printLetter: 'ja' })).status, 400)
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, printLetter: null })).status, 400)

    // Mit dem Abschluss friert alles ein, auch Anschrift und Anrede.
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, `/api/properties/${propertyId}`, 'PUT', { landlordAddress: null })
    await send(s, `/api/tenancies/${tenancy.id}`, 'PUT', { letterSalutation: '' })
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(closed.sender?.returnLine, 'Max Vermieter · Am Hang 3, 01067 Dresden')
    assert.equal(closed.texts.salutation, 'Sehr geehrte Frau Mustermann,')
  } finally {
    s.stop()
  }
})

test('Zahlungs-QR (#624): Verwendungszweck je Ebene speicherbar, eingefroren; Schalter ja oder nein', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.paymentPurpose, 'Erika Mustermann, EG, Betriebskostenabrechnung 2025')
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { paymentPurpose: 'NK {Wohnung}' } })).status, 200)
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.paymentPurpose, 'NK EG')
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: { paymentPurpose: 'Haus {Name}' } })).status, 200)
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { paymentPurpose: 'Kd 4711 {Name}' } })).status, 200)
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.paymentPurpose, 'Kd 4711 Erika Mustermann')
    const bad = await send(s, '/api/letter-texts', 'PUT', { texts: { paymentPurpose: '{Unbekannt}' } })
    assert.equal(bad.status, 400)
    assert.match((await jsonOf<{ error: string }>(bad)).error, /Verwendungszweck \(QR-Code\)/)
    // Mit dem Abschluss eingefroren
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, '/api/letter-texts', 'PUT', { texts: { paymentPurpose: 'Später' } })
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.paymentPurpose, 'Kd 4711 Erika Mustermann')

    // Schalter: ab Werk ohne Angabe, nur ja oder nein
    assert.equal((await s.api<Settings>('/api/settings')).printPaymentQr, undefined)
    const wrong = await send(s, '/api/settings', 'PUT', { printPaymentQr: 'ja' })
    assert.equal(wrong.status, 400)
    assert.equal((await jsonOf<{ error: string }>(wrong)).error, '„QR-Code zum Bezahlen bei Nachzahlung“ ist ja oder nein.')
    assert.equal((await send(s, '/api/settings', 'PUT', { printPaymentQr: true })).status, 200)
    assert.equal((await s.api<Settings>('/api/settings')).printPaymentQr, true)
  } finally {
    s.stop()
  }
})

// #691: Der Baustein für ein Guthaben nach dem Auszug lässt sich auf jeder Ebene speichern (die Datenbank kennt ihn), und
// die Abrechnung eines ausgezogenen Mieters wählt ihn; mit dem Abschluss friert die Angabe ein.
test('#691: Guthaben nach dem Auszug: eigener Baustein, je Ebene speicherbar, eingefroren', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 14 }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    const live = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(live.ended, true)
    assert.match(plain(live.texts.creditMovedOut), /^Es ergibt sich ein Guthaben von \d+,\d\d €\. Da Ihr Mietverhältnis beendet ist, .*Bankverbindung/)
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { creditMovedOut: 'Guthaben {Betrag}, bitte Konto nennen.' } })).status, 200)
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: { creditMovedOut: 'Haus: Guthaben {Betrag}.' } })).status, 200)
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { creditMovedOut: 'Frau {Name}: {Betrag} zurück.' } })).status, 200)
    assert.match(plain(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.creditMovedOut), /^Frau Erika Mustermann: \d+,\d\d € zurück\.$/)
    const bad = await send(s, '/api/letter-texts', 'PUT', { texts: { creditMovedOut: '{VorauszahlungNeu}' } })
    assert.equal(bad.status, 400)
    assert.match((await jsonOf<{ error: string }>(bad)).error, /Guthaben nach dem Auszug/)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(closed.ended, true)
    assert.match(plain(closed.texts.creditMovedOut), /^Frau Erika Mustermann/)
  } finally {
    s.stop()
  }
})

// #903, #897: Der Server reicht IBAN des Mieters und Kautionsbuchungen an das Anschreiben weiter; mit dem Abschluss friert
// der Satz ein, eine spätere Rückzahlung der Kaution ändert das zugestellte Anschreiben nicht.
test('#903, #897: Endung der IBAN des Mieters und Satz zur Kaution nach dem Auszug, eingefroren', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 14 }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 10000 }], iban: 'DE02 1203 0000 0000 2020 51' }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    const before = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.match(plain(before.texts.creditMovedOut), /überwiesen; als Ihre Bankverbindung ist das Konto mit der IBAN-Endung 2051 hinterlegt\. Bitte teilen Sie mit, falls der Betrag auf ein anderes Konto gehen soll\.$/)
    await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2024-01-01', kind: 'received', amountCents: 150000 }) })
    const live = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.match(plain(live.texts.creditMovedOut), /anderes Konto gehen soll\. Über Ihre Kaution wird gesondert abgerechnet\.$/)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-01-15', kind: 'refunded', amountCents: 150000 }) })
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(closed.texts.creditMovedOut, live.texts.creditMovedOut)
  } finally {
    s.stop()
  }
})

// Durchsicht K4: Eine nach dem Abschluss geänderte IBAN des Mieters ändert das zugestellte Anschreiben nicht.
test('#903, Durchsicht K4: eine später geänderte IBAN ändert das eingefrorene Anschreiben nicht', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 14 }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 10000 }], iban: 'DE02 1203 0000 0000 2020 51' }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.match(plain(closed.texts.creditMovedOut), /IBAN-Endung 2051/)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ ...tenancy, iban: 'DE89 3704 0044 0532 0130 00' }) })
    assert.equal((await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === tenancy.id)?.iban?.replace(/\s/g, ''), 'DE89370400440532013000', 'Vorbedingung: IBAN geändert')
    const after = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.deepEqual([after.texts, after.values], [closed.texts, closed.values])
  } finally {
    s.stop()
  }
})

// Durchsicht K4: Ein Stand von vor #903/#897 (Werte ohne die neuen Schlüssel, Text mit der Bitte um die Bankverbindung) bei
// einem Mieter mit IBAN und offener Kaution: Die Abrechnung liefert die Texte wortgleich, und die Vorschau der Vorgabe mit
// seinen Werten zeigt denselben Satz, nie einen nackten Platzhalter.
test('#903, #897, Durchsicht K4: Stand von vorher mit IBAN und offener Kaution druckt wortgleich', async () => {
  const s = await startServer()
  try {
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 14 }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 10000 }], iban: 'DE02 1203 0000 0000 2020 51' }) })
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }) })
    await s.api('/api/deposit-entries', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2024-01-01', kind: 'received', amountCents: 150000 }) })
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    let oldText = ''
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row) return assert.fail('kein Abschluss')
      const stand = row.settlement as unknown as { letters: Record<string, StatementLetter> }
      const letter = stand.letters[tenancy.id] ?? assert.fail('kein Anschreiben im Stand')
      const { BankverbindungMieter: _a, Kaution: _b, ...values } = letter.values
      assert.ok(_a !== undefined && _b !== undefined, 'Vorbedingung: der heutige Abschluss trägt beide Werte')
      oldText = resolveTemplate('Es ergibt sich ein Guthaben von {Betrag}. Da Ihr Mietverhältnis beendet ist, wird es Ihnen überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit.', values)
      const old = { ...letter, values, texts: { ...letter.texts, creditMovedOut: oldText } }
      await db.update(closedSettlements).set({ settlement: { ...stand, letters: { ...stand.letters, [tenancy.id]: old } } as typeof row.settlement }).where(eq(closedSettlements.id, row.id))
    })
    const got = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(got.texts.creditMovedOut, oldText)
    assert.equal(got.values.BankverbindungMieter, undefined)
    assert.equal(unmaskLetterText(resolveTemplate(DEFAULT_LETTER_TEXTS.creditMovedOut, withLaterFields(got.values))), unmaskLetterText(oldText))
  } finally {
    s.stop()
  }
})

// #762: Brief und Übersicht „Ergebnis je Mieter“ nennen als „bisher“ dieselbe Zahl, die Rate im Monat vor der neuen
// Vorauszahlung; ein Mietverhältnis, das vorher endet, bekommt keine Anpassung angekündigt, auch keinen eigenen Betrag.
// Der Nachmieter derselben Wohnung bekommt seine.
test('#762: „bisher“ im Monat vor der neuen Vorauszahlung, keine Anpassung für ein Mietverhältnis, das vorher endet', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const post = <T>(url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 60, participates: true })
    const dg = await post<Unit>('/api/units', { name: 'DG', areaM2: 60, participates: true })
    // EG: Vormieterin bis 30.06.2025 mit eigenem Betrag, Nachmieter ab 01.07.2025.
    const before = await post<Tenancy>('/api/tenancies', { unitId: eg.id, tenantName: 'Vormieterin', persons: 1, start: '2024-01-01', end: '2025-06-30', prepayments: [{ from: '2024-01', monthlyCents: 4000 }] })
    const next = await post<Tenancy>('/api/tenancies', { unitId: eg.id, tenantName: 'Nachmieter', persons: 1, start: '2025-07-01', end: null, prepayments: [{ from: '2025-07', monthlyCents: 4000 }] })
    // OG: endet am 30.04.2026, vor Mai 2026 (Vorgabe des Monats bei einem Brief vom 10.03.2026).
    const leaving = await post<Tenancy>('/api/tenancies', { unitId: og.id, tenantName: 'Auszug April', persons: 1, start: '2024-01-01', end: '2026-04-30', prepayments: [{ from: '2024-01', monthlyCents: 4000 }] })
    // DG: im Zeitraum 40 €, seit Februar 2026 45 €.
    const raised = await post<Tenancy>('/api/tenancies', { unitId: dg.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 4000 }, { from: '2026-02', monthlyCents: 4500 }] })
    await post('/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 180000, key: 'area' })
    assert.equal((await send(s, `/api/settlement/2025/letters/${before.id}`, 'PUT', { adjustment: { mode: 'custom', cents: 6000 } })).status, 200)
    assert.equal((await send(s, `/api/settlement/2025/letters/${raised.id}`, 'PUT', { texts: { adjustSuggestion: 'Bisher {VorauszahlungBisher}, ab {AnpassungAb} {VorauszahlungNeu}.' } })).status, 200)

    const check = async () => {
      const live = await s.api<Settlement>('/api/settlement/2025')
      const dgLetter = letterOf(live, raised.id)
      assert.equal(plain(dgLetter.values.VorauszahlungBisher), '45,00 €')
      assert.equal(plain(dgLetter.texts.adjustSuggestion), 'Bisher 45,00 €, ab Mai 2026 50,00 €.')
      assert.equal(dgLetter.adjustment.beforeCents, 4500)
      for (const id of [before.id, leaving.id]) {
        const l = letterOf(live, id)
        assert.deepEqual([l.adjustment.newCents, l.adjustment.from], [null, null], id)
      }
      assert.equal(letterOf(live, next.id).adjustment.newCents, 5000)
      const rows = (await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2025')).parts[0]?.rows ?? []
      const row = (id: string) => { const r = rows.find((x) => x.tenancyId === id); return r?.settled ? r : assert.fail(`keine Zeile für ${id}`) }
      assert.deepEqual([row(raised.id).adjustment, row(raised.id).beforeMonthlyCents], ['announced', 4500])
      assert.deepEqual([row(before.id).adjustment, row(before.id).ended], ['none', true])
      assert.equal(row(leaving.id).adjustment, 'none')
      assert.equal(row(next.id).adjustment, 'announced')
    }
    await check()
    // Abgeschlossen dasselbe, eingefroren; die Übernahme in die Staffel kennt die beiden nicht.
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', { sentAt: '2026-03-11' })).status, 201)
    await check()
    const plan = await s.api<{ items: { tenancyId: string }[] }>('/api/settlement/2025/prepayment-steps/plan', { method: 'POST', body: '{}' })
    assert.deepEqual(plan.items.map((i) => i.tenancyId).sort(), [next.id, raised.id].sort())
  } finally {
    s.stop()
  }
})

// #762, Nachprüfung (Muss): Die übernommene Stufe (`tenancy_letter_taken_steps`) gehört zu den Zeilen je Schlüssel. Ein Wechsel
// des Rhythmus nennt und entfernt sie wie ein eigenes Anschreiben; sonst erbte der neue Rumpfzeitraum mit demselben Schlüssel
// die Zeile, und eine Übernahme ohne Zeile in `tenancy_letter_adjustments` stünde in keiner Vorschau.
test('#762: Wechsel des Rhythmus nach Übernahme und Wiederöffnen nennt und entfernt die übernommene Stufe', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', { sentAt: '2026-01-10' })).status, 201)
    const plan = await jsonOf<{ token: string }>(await send(s, '/api/settlement/2025/prepayment-steps/plan', 'POST', {}))
    assert.equal((await send(s, '/api/settlement/2025/prepayment-steps', 'POST', { tenancyIds: [tenancy.id], token: plan.token })).status, 200)
    assert.equal((await send(s, '/api/settlement/2025/close', 'DELETE')).status, 200)
    await inDatabase(s, async (db) => assert.equal((await db.select().from(tenancyLetterTakenSteps)).length, 1))
    await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterAdjustments), []))
    const rules = { startMonth: 1, changes: ['2025-07'] }
    const preview = await jsonOf<PeriodPreview>(await send(s, `/api/properties/${propertyId}/period/preview`, 'POST', { rules }))
    assert.equal(preview.letters?.length, 1)
    assert.match(preview.letters?.[0] ?? '', /Erika Mustermann/)
    const changed = await send(s, `/api/properties/${propertyId}/period`, 'PUT', { rules, answers: answersOf(preview) })
    assert.equal(changed.status, 200, JSON.stringify(await changed.clone().json()))
    await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterTakenSteps), []))
  } finally {
    s.stop()
  }
})

test('#762: Heizperiode wechseln, getrennte Abrechnung ausschalten und Anlage entfernen lassen keine übernommene Stufe zurück', async () => {
  for (const way of ['period', 'separateOff', 'delete'] as const) {
    const s = await startServer()
    try {
      const { tenancy } = await house(s)
      const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send(s, '/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
      const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(s, url, 'POST', body))).token
      const regeln = { startMonth: 5, changes: [] }
      await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
      // Entfernen geht nur bei einer Anlage ohne getrennte Abrechnung und ohne eigene Heizvorauszahlung; die Zeile kann dort
      // noch stehen (etwa nach einem Rücksprung über das Ausschalten).
      if (way !== 'delete') {
        const getrennt = { separate: true, month: '2025-05' }
        const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
        const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
        assert.equal((await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
      }
      // Eine Übernahme ohne eigene Anpassung, wie sie nach dem Wiederöffnen einer getrennten Heizkostenabrechnung steht
      await inDatabase(s, async (db) => { await db.insert(tenancyLetterTakenSteps).values({ tenancyId: tenancy.id, doc: `heating:${plant.id}:2025-05`, fromMonth: '2026-07', cents: 2500, heatingCents: null }) })
      if (way === 'period') {
        const next = { startMonth: 5, changes: ['2025-11'] }
        type HeatPreview = { token: string, letters?: string[], groups: { from: string, suggested: string }[], overrides: { tenancyId: string, ask: { kind: string, period: string }[] }[] }
        const preview = await jsonOf<HeatPreview>(await send(s, `/api/heating-plants/${plant.id}/period/preview`, 'POST', { rules: next }))
        assert.equal(preview.letters?.length, 1, 'Vorschau nennt die übernommene Stufe')
        const asks = (kind: string) => Object.fromEntries(preview.overrides.map((o) => [o.tenancyId, Object.fromEntries(o.ask.filter((a) => a.kind === kind).map((a) => [a.period, null]))]))
        const answers = { understood: true, token: preview.token, groups: Object.fromEntries(preview.groups.map((g) => [g.from, g.suggested])), overrides: asks('heating'), totals: asks('total') }
        assert.equal((await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules: next, answers })).status, 200)
      } else if (way === 'separateOff') {
        const aus = await jsonOf<{ token: string }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', { separate: false }))
        assert.equal((await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { separate: false, answers: { merge: false, token: aus.token, understood: true } })).status, 200)
      } else {
        const res = await send(s, `/api/heating-plants/${plant.id}`, 'DELETE')
        assert.equal(res.status, 200, JSON.stringify(await res.clone().json()))
      }
      await inDatabase(s, async (db) => assert.deepEqual(await db.select().from(tenancyLetterTakenSteps), [], way))
    } finally {
      s.stop()
    }
  }
})

// #945: Bei Lastschrift kündigt das Anschreiben den Einzug an (Baustein `backPaymentDebit`, eigener Text je Ebene speicherbar);
// abgeschlossen friert die Angabe ein, ein späterer Wechsel des Zahlungswegs ändert das zugestellte Anschreiben nicht.
test('#945: Nachzahlung bei Lastschrift: Einzug statt Überweisung, je Ebene speicherbar, eingefroren', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ paymentMethod: 'lastschrift', iban: 'DE89 3704 0044 0532 0130 00' }) })
    const live = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(live.debit, true)
    assert.equal(plain(live.texts.backPaymentDebit), 'Es ergibt sich eine Nachzahlung von 120,00 €. Sie wird am {Einzugstag} per Lastschrift von Ihrem Konto mit der IBAN-Endung 3000 eingezogen. Bitte melden Sie vorher eine geänderte Bankverbindung.')
    // Eigener Text auf jeder Ebene, ein falscher Platzhalter ist eine 400
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { backPaymentDebit: 'Wir ziehen {Betrag} am {Einzugstag} ein.' } })).status, 200)
    assert.equal(plain(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.backPaymentDebit), 'Wir ziehen 120,00 € am {Einzugstag} ein.')
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { backPayment: 'Am {Einzugstag}.' } })).status, 400)
    assert.equal((await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: { backPaymentDebit: 'Einzug {Einzugskonto}.' } })).status, 200)
    const own = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(own.texts.backPaymentDebit, 'Einzug von Ihrem Konto mit der IBAN-Endung 3000.')
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ paymentMethod: 'ueberweisung' }) })
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.deepEqual([closed.debit, closed.texts, closed.values], [own.debit, own.texts, own.values], 'eingefroren')
    // Wiedergeöffnet gilt wieder der Zahlungsweg von heute
    assert.equal((await send(s, '/api/settlement/2025/close', 'DELETE')).status, 200)
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).debit, undefined)
  } finally {
    s.stop()
  }
})

// #947: Vorgaben der Vorlage für die Anpassung (Schwellen, Richtung, Rundung), für alle Objekte und je Objekt, geerbt je
// Angabe; eine Wahl am Mieter geht vor, ein abgeschlossenes Anschreiben ändert sich nicht, und Backup bringt sie mit.
test('#947: Schwellen, Richtung und Rundung der Anpassung je Ebene, eingefroren und im Backup', async () => {
  const s = await startServer()
  try {
    // 40 € bisher, Vorschlag 50 €: eine Erhöhung um 10 €
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    const rules = async () => (await s.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)).adjustRules ?? assert.fail('keine Vorgaben')
    const adjustment = async () => letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).adjustment
    assert.deepEqual(await rules(), { installation: {}, property: {}, effective: { raise: true, lower: true, raiseMinCents: 0, lowerMinCents: 0, stepCents: 100 } })
    assert.equal((await adjustment()).newCents, 5000)

    // Alle Objekte: Erhöhung erst ab 25 €, also keine Anpassung
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustRules: { raiseMinCents: 2500 } })).status, 200)
    assert.deepEqual([(await adjustment()).mode, (await adjustment()).newCents], ['none', null])
    // Das Objekt weicht ab: ab 5 €, gerundet auf 20 €
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, adjustRules: { raiseMinCents: 500, stepCents: 2000 } })).status, 200)
    assert.equal((await adjustment()).newCents, 6000)
    assert.deepEqual((await rules()).effective, { raise: true, lower: true, raiseMinCents: 500, lowerMinCents: 0, stepCents: 2000 })
    assert.deepEqual((await rules()).installation, { raiseMinCents: 2500 })
    // Ungültiges wird auf beiden Ebenen mit 400 abgelehnt und nichts gespeichert
    for (const url of ['/api/letter-texts', `/api/properties/${propertyId}/letter-texts`]) {
      const res = await send(s, url, 'PUT', { texts: { greeting: 'Neu' }, adjustRules: { stepCents: 300 } })
      assert.equal(res.status, 400, url)
      assert.match((await jsonOf<{ error: string }>(res)).error, /rundet/)
    }
    assert.equal(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id).texts.greeting, 'Mit freundlichen Grüßen')
    // Erhöhungen am Objekt abgeschaltet; die Wahl am Mieter geht vor
    await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, adjustRules: { raise: false } })
    assert.equal((await adjustment()).newCents, null)
    await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: {}, adjustment: { mode: 'suggestion', cents: null } })
    assert.equal((await adjustment()).newCents, 6000)
    // `null` am Objekt: es gilt wieder die Vorlage aller Objekte
    await send(s, `/api/settlement/2025/letters/${tenancy.id}`, 'PUT', { texts: {}, adjustment: null })
    await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, adjustRules: { raise: null, raiseMinCents: null } })
    assert.deepEqual((await rules()).property, { stepCents: 2000 })
    assert.equal((await adjustment()).newCents, null)
    await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustRules: { raiseMinCents: null } })
    const announced = await adjustment()
    assert.equal(announced.newCents, 6000)

    // Abgeschlossen: neue Vorgaben ändern das Anschreiben nicht
    const before = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustRules: { raise: false, stepCents: 500 } })
    await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, adjustRules: { stepCents: 100, raiseMinCents: 5000 } })
    assert.deepEqual(letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id), before, 'der eingefrorene Brief bleibt')

    // Backup bringt beide Ebenen mit
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const fresh = await startServer()
    try {
      const r = await restore(fresh, zip)
      assert.equal(r.status, 200, JSON.stringify(r.body))
      const back = await fresh.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)
      assert.deepEqual([back.adjustRules?.installation, back.adjustRules?.property], [{ raise: false, stepCents: 500 }, { stepCents: 100, raiseMinCents: 5000 }])
    } finally {
      fresh.stop()
    }
  } finally {
    s.stop()
  }
})

// #947, Durchsicht K4: Nur Vorgaben geändert heißt im Verlauf „Vorgaben zur Anpassung der Vorauszahlung geändert“; mit
// Texten bleibt der Satz der Texte.
test('#947, K4: Verlauf nennt eine Änderung nur der Vorgaben so', async () => {
  const s = await startServer()
  try {
    await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    const latest = async () => (await jsonOf<{ description: string }[]>(await fetch(`${s.base}/api/journal`)))[0]?.description
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustRules: { raise: false } })).status, 200)
    assert.equal(await latest(), 'Vorgaben zur Anpassung der Vorauszahlung geändert')
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, adjustRules: { stepCents: 500 } })).status, 200)
    assert.equal(await latest(), 'Vorgaben zur Anpassung der Vorauszahlung für das Objekt geändert')
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { greeting: 'Gruß' }, adjustRules: { raise: true } })).status, 200)
    assert.equal(await latest(), 'Texte des Anschreibens geändert')
  } finally {
    s.stop()
  }
})

// #947, Nachprüfung S-b: Der Grund, aus dem die Vorgabe zurückhielt, steht auch im eingefrorenen Stand und in der Übersicht
// der abgeschlossenen Abrechnung.
test('#947, S-b: abgeschlossen nennt „Ergebnis je Mieter“ den Grund aus dem eingefrorenen Brief', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, adjustRules: { raise: false } })).status, 200)
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(closed.adjustment.withheld?.reason, 'raiseOff')
    const row = (await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2025')).parts[0]?.rows[0]
    assert.deepEqual(row?.settled ? [row.state.kind, row.withheld] : assert.fail('keine Zeile'), ['closed', 'raiseOff'])
  } finally {
    s.stop()
  }
})

// #1038: Termine der Vorlage (Erstattung, Einzug, Monat der neuen Vorauszahlung) für alle Objekte und je Objekt, geerbt je
// Angabe; ohne Angabe wie vorher, eingefroren mit dem Abschluss, im Backup und im Verlauf.
test('#1038: Termine der Vorlage je Ebene, eingefroren, im Verlauf und im Backup', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const { tenancy } = await house(s)
    const propertyId = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    const dates = async () => (await s.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)).letterDates ?? assert.fail('keine Termine')
    const letter = async () => letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.deepEqual(await dates(), { installation: {}, property: {}, effective: { creditDays: null, debitDays: null, adjustFromMonths: 2 } })
    assert.equal((await letter()).adjustment.from, '2026-05')
    assert.equal((await letter()).dates, undefined)

    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: {}, letterDates: { creditDays: 10, adjustFromMonths: 4 } })).status, 200)
    assert.equal((await letter()).adjustment.from, '2026-07')
    assert.deepEqual((await letter()).dates, { creditDays: 10, adjustFromMonths: 4 }, 'Durchsicht: eine abweichende Vorgabe des Monats friert mit ein')
    const latest = async () => (await jsonOf<{ description: string }[]>(await fetch(`${s.base}/api/journal`)))[0]?.description
    assert.equal(await latest(), 'Termine des Anschreibens geändert')
    assert.equal((await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, letterDates: { adjustFromMonths: 1, debitDays: 21 } })).status, 200)
    assert.equal(await latest(), 'Termine des Anschreibens für das Objekt geändert')
    assert.deepEqual((await dates()).effective, { creditDays: 10, debitDays: 21, adjustFromMonths: 1 })
    assert.equal((await letter()).adjustment.from, '2026-04')
    assert.deepEqual((await letter()).dates, { creditDays: 10, debitDays: 21, adjustFromMonths: 1 })

    // Ungültiges: 400 und nichts gespeichert, auch die Texte nicht
    for (const url of ['/api/letter-texts', `/api/properties/${propertyId}/letter-texts`]) {
      const res = await send(s, url, 'PUT', { texts: { greeting: 'Neu' }, letterDates: { debitDays: 7 } })
      assert.equal(res.status, 400, url)
      assert.match((await jsonOf<{ error: string }>(res)).error, /14 Kalendertage/)
    }
    assert.equal((await letter()).texts.greeting, 'Mit freundlichen Grüßen')

    // Abgeschlossen: neue Termine ändern das Anschreiben nicht
    const before = await letter()
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, `/api/properties/${propertyId}/letter-texts`, 'PUT', { texts: {}, letterDates: { adjustFromMonths: null, debitDays: null } })
    assert.deepEqual(await letter(), before, 'der eingefrorene Brief bleibt')
    assert.deepEqual((await dates()).property, {})

    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const fresh = await startServer()
    try {
      const r = await restore(fresh, zip)
      assert.equal(r.status, 200, JSON.stringify(r.body))
      const back = await fresh.api<LetterTemplates>(`/api/letter-texts?property=${propertyId}`)
      assert.deepEqual(back.letterDates?.installation, { creditDays: 10, adjustFromMonths: 4 })
    } finally {
      fresh.stop()
    }
  } finally {
    s.stop()
  }
})

// #1011: {Mieternummer} im Verwendungszweck ordnet die Zahlung zu; mit dem Abschluss friert die Nummer ein. Der Schalter
// „Mieternummer“ für Brief und Aufstellung ist ab Werk aus und nur ja oder nein.
test('#1011: Mieternummer im Anschreiben eingefroren, Schalter „Mieternummer“ ja oder nein', async () => {
  const s = await startServer()
  try {
    const { tenancy } = await house(s)
    assert.equal((await send(s, `/api/tenancies/${tenancy.id}`, 'PUT', { tenantNumber: 'M-4711' })).status, 200)
    assert.equal((await send(s, '/api/letter-texts', 'PUT', { texts: { paymentPurpose: 'NK 2025 {Mieternummer}' } })).status, 200)
    const open = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(open.texts.paymentPurpose, 'NK 2025 M-4711')
    assert.equal(open.values.Mieternummer, 'M-4711')
    assert.equal((await send(s, '/api/settlement/2025/close', 'POST', {})).status, 201)
    await send(s, `/api/tenancies/${tenancy.id}`, 'PUT', { tenantNumber: 'M-9999' })
    const closed = letterOf(await s.api<Settlement>('/api/settlement/2025'), tenancy.id)
    assert.equal(closed.texts.paymentPurpose, 'NK 2025 M-4711')
    assert.equal(closed.values.Mieternummer, 'M-4711')

    assert.equal((await s.api<Settings>('/api/settings')).printTenantNumber, undefined)
    const wrong = await send(s, '/api/settings', 'PUT', { printTenantNumber: 'ja' })
    assert.equal(wrong.status, 400)
    assert.equal((await jsonOf<{ error: string }>(wrong)).error, '„Mieternummer“ ist ja oder nein.')
    assert.equal((await send(s, '/api/settings', 'PUT', { printTenantNumber: true })).status, 200)
    assert.equal((await s.api<Settings>('/api/settings')).printTenantNumber, true)
    // #1223: Vermieter auf Berichten und Listen, ohne Angabe aus
    assert.equal((await s.api<Settings>('/api/settings')).printLandlord, undefined)
    assert.equal((await send(s, '/api/settings', 'PUT', { printLandlord: 'ja' })).status, 400)
    assert.equal((await send(s, '/api/settings', 'PUT', { printLandlord: true })).status, 200)
    assert.equal((await s.api<Settings>('/api/settings')).printLandlord, true)
  } finally {
    s.stop()
  }
})
