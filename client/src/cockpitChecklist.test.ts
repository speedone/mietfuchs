// Die Bereitschafts-Checkliste des Cockpits (cockpitChecklist.ts), ohne DOM.
import { assert, expect, test } from 'vitest'
import type { CostItem, HeatingPlant, Notice, PeriodKey, PrepaymentStepItem, Property, Settings, Settlement, Statement, Tenancy, TenancyVatStep, Unit, UpcomingDeadline } from './types'
import { cockpitChecklist, deadlineBadge, type ChecklistInput } from './cockpitChecklist'
import { periodView } from './periodForm'
import { STAFFEL_CONVERT_CHECK } from './vatConvert'
import { periodKey, rulesOf, settlementDeadline, settlementPeriod, type PeriodContext } from '../../shared/period.ts'

const TODAY = '2026-11-21'
const property: Property = { id: 'haus', name: 'Lindenweg 12', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const unit: Unit = { id: 'u1', propertyId: 'haus', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }
const step: TenancyVatStep = { from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }
const shop: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Bäckerei Korn', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [], vat: [step],
}

function checklist(notices: Notice[], tenancies: Tenancy[] = [shop], closed = false, costs?: { changes: PeriodKey[]; year: number; items: (at: PeriodContext) => CostItem[]; plants?: HeatingPlant[] }, sent?: { closed: Settlement['closed']; names: string[]; steps?: ChecklistInput['steps']; commercial?: string; claims?: ChecklistInput['claims']; today?: string }, upcoming: ChecklistInput['upcoming'] = null, over: Partial<ChecklistInput> = {}) {
  const view = periodView(costs ? { startMonth: 1, changes: costs.changes } : rulesOf(property), { anchor: null, calendarYear: costs?.year ?? null }, TODAY)
  const statement: Statement = {
    tenancyId: 't1', unitId: 'u1', tenantName: shop.tenantName, unitName: 'Laden', persons: 1, days: 365, personDays: 365,
    periodStart: view.period.from, periodEnd: view.period.to, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
    prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0,
  }
  const settlement: Settlement = {
    year: view.year, daysInYear: 365, period: settlementPeriod(view.period), deadline: settlementDeadline(view.period), landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 10000, warnings: notices.map((n) => n.text), notices, closed: closed ? { closedAt: '2026-11-01T10:00:00.000Z', sentAt: null } : null, statements: [statement],
    ...(sent ? { closed: sent.closed, statements: sent.names.map((tenantName) => ({ ...statement, tenancyId: tenantName, tenantName, ...(tenantName === sent.commercial ? { unitKind: 'gewerbe' as const } : {}) })) } : {}),
  }
  return cockpitChecklist({
    settings: { landlordName: 'Erika Beispiel', landlordAddress: '', iban: '', paymentDeadlineDays: 30 } as Settings, property, view, settlement,
    units: [unit], tenancies, costItems: costs?.items(view.at) ?? [], meters: [], consumption: [], heatingList: [], plants: costs?.plants ?? [], uploadFiles: null, bookedFiles: new Map(),
    steps: sent?.steps ?? null, claims: sent?.claims ?? null, upcoming, today: sent?.today ?? TODAY, ...over,
  })
}

// Geldprüfung S1-6a, K3: `vat.staffel-convert` steht als Hinweis der Abrechnung und als eigene Zeile des Cockpits. Im Cockpit
// erscheint er einmal, in der Zeile mit dem Weg zum Umstieg („Beträge umstellen“); die Seite Abrechnung zeigt ihn beziffert.
test('K3: vat.staffel-convert erscheint im Cockpit einmal, in der Zeile „Beträge umstellen“', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const list = checklist([convert])
  const row = list.find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile zum Umstieg fehlt')
  expect(row.cta).toBe('Beträge umstellen')
  const texts = list.flatMap((c) => [c.title, c.detail, ...(c.lines ?? [])])
  expect(texts.filter((t) => t.includes(convert.title))).toEqual([])
  expect(list.find((c) => c.title === 'Hinweise der Berechnung')).toBeUndefined()
})

test('K3: andere Hinweise bleiben in „Hinweise der Berechnung“, auch neben vat.staffel-convert', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const other: Notice = { code: 'vat.on-top-unknown', level: 'hint', title: 'Umsatzsteuer: Zuschlag im Vertrag nicht geklärt', text: 'Bäckerei Korn: Zuschlag offen.', subject: { kind: 'tenancy', id: 't1' } }
  const row = checklist([convert, other]).find((c) => c.title === 'Hinweise der Berechnung') ?? assert.fail('Zeile fehlt')
  expect(row.lines).toEqual([other.title])
  expect(row.level).toBe('gelb')
})

// Ein Mietverhältnis in einer durchgehend selbstgenutzten Wohnung bekommt keine Abrechnung. Das Cockpit nennt es, ohne
// Vorauszahlung (Warnung) wie mit (Fehler); beheben lässt es sich über den Nutzungswechsel.
test('Mietverhältnis in einer selbstgenutzten Wohnung steht im Cockpit, mit und ohne Vorauszahlung', () => {
  for (const [code, level, title, color] of [
    ['usage.tenancy-self-use', 'warning', 'Mietverhältnis in einer selbstgenutzten Einheit', 'gelb'],
    ['usage.tenancy-conflict', 'error', 'Mietverhältnis in einer Zeit ohne Vermietung', 'rot'],
  ] as const) {
    const row = checklist([{ code, level, title, text: 'Bäckerei Korn (Laden): …', subject: { kind: 'tenancy', id: 't1' } }]).find((c) => c.title === 'Hinweise der Berechnung') ?? assert.fail('Zeile fehlt')
    expect([row.level, row.lines, row.tab]).toEqual([color, [title], 'abrechnung'])
  }
})

// Geldprüfung S1-6a, K3: Ausgeblendet wird nach Mietverhältnis, nicht nach Text. Ein beendetes und ein laufendes
// Mietverhältnis mit gleichem Namen und Betrag haben denselben Text; die Zeile zum Umstieg nennt nur das laufende, der
// Hinweis des beendeten bleibt unter „Hinweise der Berechnung“.
test('K3: gleicher Text bei beendetem und laufendem Mietverhältnis: der Hinweis des beendeten bleibt', () => {
  const ended: Tenancy = { ...shop, id: 't0', start: '2019-01-01', end: '2025-12-31' }
  const text = 'Bäckerei Korn: Laut Ihrer Angabe kommt die Umsatzsteuer hinzu … 12,00 € …'
  const convert = (id: string): Notice => ({ code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text, subject: { kind: 'tenancy', id } })
  const list = checklist([convert('t0'), convert('t1')], [ended, shop])
  const row = list.find((c) => c.title === 'Hinweise der Berechnung') ?? assert.fail('Hinweis des beendeten Mietverhältnisses fehlt')
  expect(row.lines).toEqual([convert('t0').title])
})

// Geldprüfung S1-6a, K3: Die Zeile „Beträge umstellen“ ist ein offener Punkt, keine Hilfe (#409): Der Vermieter kann ihn
// erledigen, und bis dahin trägt er die Steuer aus dem vereinbarten Betrag. Sie zählt zum Fortschritt und ändert offen eine
// Zahl der Abrechnung; nach dem Abschluss macht sie den Zeitraum nicht wieder unfertig (#762).
test('K3: Zeile zum Umstieg zählt offen zum Fortschritt, abgeschlossen nur als Hilfe', () => {
  const convert: Notice = { code: 'vat.staffel-convert', level: 'hint', title: 'Umsatzsteuer: Beträge noch nicht auf netto umgestellt', text: 'Bäckerei Korn: …', subject: { kind: 'tenancy', id: 't1' } }
  const open = checklist([convert]).find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile fehlt')
  expect(open.level).toBe('gelb')
  expect(open.hint).toBeUndefined()
  expect(open.changesNumbers).toBe(true)
  const closed = checklist([convert], [shop], true).find((c) => c.title === STAFFEL_CONVERT_CHECK) ?? assert.fail('Zeile fehlt')
  expect(closed.hint).toBe(true)
})

// #1173: Ein kurzer Zeitraum neben einem Jahr ergibt „-50 %“, ohne dass sich etwas geändert hat
test('Plausibilität zum Vorjahr: Zeiträume, die nicht zusammenpassen, vergleicht das Cockpit nicht', () => {
  const cost = (category: string, period: PeriodKey, amountCents: number): CostItem => ({ id: `${category}-${period}`, propertyId: 'haus', period, category, description: category, amountCents, key: 'area' })
  const row = (changes: PeriodKey[], missing = false) => {
    const list = checklist([], [shop], false, { changes, year: 2025, items: (at) => [cost('Grundsteuer', at.previous, 100000), cost('Grundsteuer', at.key, 50000), ...(missing ? [cost('Hausmeister', at.previous, 30000)] : [])] })
    return list.find((c) => c.title === 'Plausibilität zum Vorjahr') ?? assert.fail('Zeile fehlt')
  }
  expect(row([])).toMatchObject({ level: 'gelb', detail: expect.stringContaining('Grundsteuer (-50 %)') })
  const short = row([periodKey('2025-07')])
  expect(short.level).toBe('leer')
  expect(short.detail).toContain('verschieden lang')
  // Die Frage nach einer fehlenden Rechnung bleibt, als Hilfe
  const lacking = row([periodKey('2025-07')], true)
  expect(lacking).toMatchObject({ level: 'gelb', hint: true })
  expect(lacking.detail).toContain('Hausmeister')
  expect(lacking.detail).not.toContain('%')
})

// #1174: Haus im Kalenderjahr, Heizanlage seit Mai 2025 von Mai bis April; 2025 endet nur die kurze Heizperiode
test('Plausibilität zum Vorjahr: eine umgestellte Heizperiode vergleicht das Cockpit nicht, die übrigen Kosten schon', () => {
  const cost = (category: string, period: string, amountCents: number, heatingPlantId?: string): CostItem =>
    ({ id: `${category}-${period}`, propertyId: 'haus', period: periodKey(period), category, description: category, amountCents, key: 'area', ...(heatingPlantId ? { heatingPlantId } : {}) })
  const row = (periodChanges: PeriodKey[], tax: number | null) => {
    const plant = { id: 'h', name: '', periodStartMonth: periodChanges.length > 0 ? 1 : null, periodChanges, separateSpans: [], replacesPlantId: null, endsOn: null } as unknown as HeatingPlant
    const list = checklist([], [shop], false, { changes: [], year: 2025, plants: [plant], items: () => [
      cost('Heizung und Warmwasser', '2024-01', 300000, 'h'), cost('Heizung und Warmwasser', '2025-01', 100000, 'h'),
      ...(tax === null ? [] : [cost('Grundsteuer', '2024-01', 10000), cost('Grundsteuer', '2025-01', tax)])] })
    return list.find((c) => c.title === 'Plausibilität zum Vorjahr') ?? assert.fail('Zeile fehlt')
  }
  expect(row([], 10000)).toMatchObject({ level: 'gelb', detail: expect.stringContaining('Heizung und Warmwasser (-67 %)') })
  const changed = [periodKey('2025-05')]
  expect(row(changed, 10000)).toMatchObject({ level: 'gruen', detail: expect.stringContaining('Ohne Vergleich: Heizung und Warmwasser, weil die Heizperioden verschieden lang sind: Januar bis Dezember 2024 und Januar bis April 2025.') })
  const jump = row(changed, 20000)
  expect(jump).toMatchObject({ level: 'gelb', detail: expect.stringContaining('Grundsteuer (+100 %)') })
  expect(jump.detail).not.toContain('-67')
  // Nur Heizkosten erfasst: Es gibt nichts zu vergleichen, also kein Grün
  expect(row(changed, null)).toMatchObject({ level: 'leer', detail: expect.stringContaining('verschieden lang') })
})

test('#699: „Abgeschlossen & versendet“ ist erst grün, wenn jeder Mieter seine Abrechnung hat', () => {
  const row = (own?: string | null) => {
    const closed = { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10', ...(own === undefined ? {} : { dispatches: [{ tenancyId: 'Berger', ownDate: true, sentAt: own, delivery: null }] }) }
    const stepOf = (tenantName: string) => ({ tenancyId: tenantName, tenantName, state: 'pending' }) as unknown as PrepaymentStepItem
    const list = checklist([], [shop], true, undefined, { closed, names: ['Adler', 'Berger'], steps: [stepOf('Adler'), stepOf('Berger')] })
    return { sent: list.find((c) => c.title === 'Abgeschlossen & versendet') ?? assert.fail('Zeile fehlt'), step: list.find((c) => c.title === 'Vorauszahlung in die Staffel übernehmen')?.detail ?? '' }
  }
  expect(row().sent).toMatchObject({ level: 'gruen', detail: 'Rechtzeitig versendet am 10.02.2026; für die Frist nach § 556 BGB zählt der Zugang.' })
  const open = row(null)
  expect(open.sent).toMatchObject({ level: 'gelb', cta: 'Versand eintragen', focus: { kind: 'section', section: 'dispatch' } })
  expect(open.sent.detail).toContain('Noch nicht versendet an Berger; die Frist nach § 556 BGB läuft je Mieter.')
  // Was der Brief ankündigt, zählt nur bei dem, der ihn hat.
  expect(open.step).toContain('für Adler eine neue')
  expect(row('2026-02-20').sent).toMatchObject({ level: 'gruen', detail: 'Rechtzeitig versendet an Adler am 10.02.2026, Berger am 20.02.2026; für die Frist nach § 556 BGB zählt der Zugang.' })
  expect(row('2027-01-04').sent.level).not.toBe('gruen')
})

test('#1016: Eine offene Einwendung dieses Zeitraums ist zu tun, eine andere steht nur in „Demnächst fällig“', () => {
  const o = { kind: 'openObjection' as const, id: 'openObjection:1', date: '2026-03-01', period: periodKey('2025-01'), label: '2025', tenancyId: 'Adler', tenantName: 'Adler', late: false }
  const row = (items: UpcomingDeadline[]) => checklist([], [shop], true, undefined, { closed: { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10' }, names: ['Adler'] }, { today: TODAY, until: TODAY, items })
    .find((c) => c.title === 'Einwendungen der Mieter')
  expect(row([])).toBeUndefined()
  expect(row([{ ...o, period: periodKey('2024-01') }])).toBeUndefined()
  expect(row([o, { ...o, id: 'x', tenantName: 'Berger', late: true, heating: 'h1|2024-05' }])).toMatchObject({
    level: 'gelb', followUp: true, focus: { kind: 'section', section: 'objections' },
    detail: 'Noch offen: Adler, eingegangen am 01.03.2026 und Berger, eingegangen am 01.03.2026 (Heizkosten), vermutlich verspätet.',
  })
  expect(row([{ ...o, heating: 'h1|2024-05' }])?.focus).toEqual({ kind: 'heatingObjections', id: 'h1|2024-05' })
})

test('#1021: Ein offener Vorbehalt dieses Zeitraums ist nach dem Versand noch zu tun', () => {
  const o = { kind: 'reservation' as const, id: 'reservation:2025-01', date: '2026-12-31', period: periodKey('2025-01'), label: '2025', categories: ['Grundsteuer'] }
  const row = (items: UpcomingDeadline[]) => checklist([], [shop], true, undefined, { closed: { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10' }, names: ['Adler'] }, { today: TODAY, until: TODAY, items })
    .find((c) => c.title === 'Nachberechnung')
  expect(row([])).toBeUndefined()
  expect(row([{ ...o, period: periodKey('2024-01') }])).toBeUndefined()
  expect(row([o])).toMatchObject({ level: 'gelb', followUp: true, focus: { kind: 'section', section: 'supplement' }, detail: expect.stringContaining('Vorbehalten ist noch „Grundsteuer“') })
  expect(row([{ ...o, unsent: true }])?.detail).toContain('noch ohne Versanddatum')
})

test('#699: Fehlt der Versand nur dem Gewerbemieter, droht keine Frist des § 556, auch nach zwölf Monaten nicht', () => {
  const closed = { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10', dispatches: [{ tenancyId: 'Laden', ownDate: true, sentAt: null, delivery: null }] }
  const row = (commercial?: string) => checklist([], [shop], true, { changes: [], year: 2025, items: () => [] }, { closed, names: ['Adler', 'Laden'], today: '2027-02-10', ...(commercial ? { commercial } : {}) })
    .find((c) => c.title === 'Abgeschlossen & versendet') ?? assert.fail('Zeile fehlt')
  expect(row()).toMatchObject({ level: 'rot', detail: expect.stringContaining('abgelaufen') })
  expect(row('Laden')).toMatchObject({ level: 'gelb', detail: expect.stringMatching(/^Noch nicht versendet an Laden\. Anhalt: 31\.12\.2026.*XII ZR 22\/07/) })
  expect(row('Laden').detail).not.toMatch(/§ 556|abgelaufen/)
})

test('#699: „Zahlungen aus der Abrechnung“ nennt nur Mieter, denen sie versendet ist', () => {
  const claim = (tenancyId: string, sentAt: string | null) => ({
    key: tenancyId, designation: 'x', tenancyId, tenantName: tenancyId, unitName: 'EG', tenancyEnd: null, label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'haus', period: periodKey('2025-01') },
    periodTo: '2025-12-31', sentAt, closedOn: '2026-02-01', dueCents: 5000, openCents: 5000, payments: [],
  })
  const closed = { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10', dispatches: [{ tenancyId: 'Berger', ownDate: true, sentAt: null, delivery: null }] }
  const claims = { claims: [claim('Adler', '2026-02-10'), claim('Berger', null)], unassigned: [], staleDesignations: [] } as unknown as ChecklistInput['claims']
  const row = checklist([], [shop], true, undefined, { closed, names: ['Adler', 'Berger'], claims }).find((c) => c.title === 'Zahlungen aus der Abrechnung') ?? assert.fail('Zeile fehlt')
  expect(row.detail).toContain('Adler')
  expect(row.detail).not.toContain('Berger')
})

test('Ausgetauscht oder vergessen (#1496): eine gelbe Zeile mit dem Weg zum Zähler, die Zählerstände bleiben grün, und die Berechnung sagt es nicht noch einmal', () => {
  const late: Notice = { code: 'meter.replaced-late', level: 'warning', title: 'Ausgetauscht oder vergessen?', text: 'x', subject: { kind: 'meter', id: 'k1' } }
  const item = { id: 'w', propertyId: 'haus', category: 'Wasser', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser' } as unknown as CostItem
  const meters = [{ id: 'k1', propertyId: 'haus', unitId: 'u1', type: 'kaltwasser', name: 'Küche' }] as unknown as ChecklistInput['meters']
  const of = (closed: boolean, more: CostItem[]) => checklist([late], [shop], closed, undefined, undefined, undefined, { costItems: more, meters, consumption: [{ meterId: 'k1', consumption: 1, readingCount: 2, periodCovered: true, warnings: ['x'], notices: [late] }] })
  const view = periodView(rulesOf(property), { anchor: null, calendarYear: null }, TODAY)
  const list = of(false, [{ ...item, period: view.period.key } as CostItem])
  const row = list.find((c) => c.title === 'Ausgetauschter Zähler') ?? assert.fail('Zeile fehlt')
  expect([row.level, row.tab, row.focus]).toEqual(['gelb', 'zaehler', { kind: 'meter', id: 'k1' }])
  expect(list.find((c) => c.title === 'Zählerstände')?.level).toBe('gruen')
  expect(list.find((c) => c.title === 'Hinweise der Berechnung')).toBeUndefined()
  // Ohne Umlage nach Zähler fragt niemand.
  expect(of(false, []).some((c) => c.title === 'Ausgetauschter Zähler')).toBe(false)
})

test('Zählerfragen, die schon eine Zeile nennt, stehen nicht noch einmal unter „Hinweise der Berechnung“ (#1496, #1510)', () => {
  const at = periodView(rulesOf(property), { anchor: null, calendarYear: null }, TODAY).period.key
  const item = { id: 'w', propertyId: 'haus', category: 'Wasser', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser', period: at } as unknown as CostItem
  const meters = [{ id: 'k1', propertyId: 'haus', unitId: 'u1', type: 'kaltwasser', name: 'Küche' }] as unknown as ChecklistInput['meters']
  const notice = (code: string, level: Notice['level'], subject: Notice['subject']): Notice => ({ code, level, title: code, text: `${code} x`, subject })
  const calc = (notices: Notice[], row: Partial<ChecklistInput['consumption'][number]>) => {
    const list = checklist(notices, [shop], false, undefined, undefined, undefined, { costItems: [item], meters, consumption: [{ meterId: 'k1', consumption: 1, readingCount: 2, periodCovered: true, warnings: [], notices: [], ...row }] })
    return [list.find((c) => c.title === 'Zählerstände')?.level, list.find((c) => c.title === 'Hinweise der Berechnung')?.lines]
  }
  const k1 = { kind: 'meter', id: 'k1' } as const
  const swapped = { notices: [notice('meter.replaced-late', 'warning', k1)], warnings: ['x'] }
  expect(calc([notice('meter.replaced-assumed', 'hint', k1)], swapped)).toEqual(['gruen', undefined])
  // Ohne eigene Zeile bleibt die Frage der Berechnung.
  expect(calc([notice('meter.replaced-assumed', 'hint', k1)], {})).toEqual(['gruen', ['meter.replaced-assumed']])
  const gap = { periodCovered: false, periodGap: { from: '2025-07-01', to: '2025-12-31' } }
  const partial = notice('meter.unit-partial', 'warning', { kind: 'unit', id: 'u1' })
  expect(calc([partial], gap)).toEqual(['rot', undefined])
  expect(calc([partial], {})).toEqual(['gruen', ['meter.unit-partial']])
  // Die Lücke einer anderen Wohnung bleibt stehen.
  expect(calc([notice('meter.unit-partial', 'warning', { kind: 'unit', id: 'u2' })], gap)).toEqual(['rot', ['meter.unit-partial']])
})

// #1599: „noch 1 Tage“
test('am vorletzten Tag der Frist steht „1 Tag“', () => {
  const texts = checklist([], [shop], false, undefined, undefined, undefined, { today: '2026-12-30' }).map((c) => c.detail).join(' ')
  expect(texts).toMatch(/[Nn]och 1 Tag\b/)
  expect(texts).not.toMatch(/1 Tage/)
})

test('am letzten Tag der Frist steht „heute“ statt „0 Tage“, im Entwurf, abgeschlossen und bei Teilversand', () => {
  const over = { today: '2026-12-31' }
  const texts = (list: ReturnType<typeof checklist>) => list.map((c) => c.detail).join(' ')
  const draft = texts(checklist([], [shop], false, undefined, undefined, undefined, over))
  expect(draft).toContain('Heute ist der letzte Tag der Frist (31.12.2026).')
  const closed = texts(checklist([], [shop], true, undefined, undefined, undefined, over))
  expect(closed).toContain('Frist am 31.12.2026 (heute ist der letzte Tag).')
  const partly = texts(checklist([], [shop], true, undefined, { names: ['Adler', 'Berger'], today: '2026-12-31',
    closed: { closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-10', dispatches: [{ tenancyId: 'Berger', ownDate: true, sentAt: null, delivery: null }] } }))
  expect(partly).toContain('läuft je Mieter. Frist am 31.12.2026 (heute ist der letzte Tag).')
  for (const t of [draft, closed, partly]) expect(t).not.toMatch(/0 Tage/)
})

test('die Plakette zur Frist nennt Mehrzahl, Einzahl, den letzten Tag und den Ablauf', () => {
  expect([2, 1, 0, -1].map(deadlineBadge)).toEqual(['Frist in 2 Tagen', 'Frist in 1 Tag', 'Frist endet heute', 'Frist abgelaufen'])
})
