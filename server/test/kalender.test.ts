// Kalenderdatei (#801, PR 8, Entwurf 2026-12-04-wartung-design.md, 9.3): „Demnächst fällig“ als iCalendar nach
// RFC 5545, ohne Bibliothek. Geprüft an der reinen Funktion: Zeilenende, Faltung nach 75 Oktetten ohne geteiltes
// UTF-8-Zeichen, Maskierung, ganztägige Ereignisse, UID nach E13 mit Objekt, und dass ohne Namen kein Mieter, kein
// Betrag und keine Notiz in der Datei steht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CALENDAR_HORIZON_DAYS, calendarText, escapeText, foldLine, type CalendarEntry } from '../src/calendar.ts'
import { propertyDuties, type DutyListInput } from '../src/duties.ts'
import { calendarUid, upcomingDeadlines, type UpcomingInput } from '../src/upcomingDeadlines.ts'
import { CALENDAR_RULES, periodKey } from '../../shared/period.ts'
import type { Equipment, EquipmentDutySetting, UpcomingDeadline } from '../../shared/types.ts'

const STAMP = new Date('2026-12-05T09:08:07.123Z')
const entry = (item: UpcomingDeadline, propertyId = 'p1', propertyName = 'Lindenstraße 5'): CalendarEntry => ({ item, propertyId, propertyName })
const linesOf = (text: string): string[] => text.split('\r\n').join('\n').replace(/\n /g, '').split('\n').filter((l) => l !== '')
const eventsOf = (text: string): string[][] => {
  const events: string[][] = []
  let current: string[] | null = null
  for (const line of linesOf(text)) {
    if (line === 'BEGIN:VEVENT') current = []
    else if (line === 'END:VEVENT' && current) {
      events.push(current)
      current = null
    } else current?.push(line)
  }
  return events
}
const field = (event: readonly string[], name: string): string | undefined => event.find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`))

const rentStep: UpcomingDeadline = { kind: 'rentStep', id: 'rentStep:t1:2027-01', date: '2027-01-01', tenancyId: 't1', unitName: 'OG', tenantName: 'Max Muster', fromCents: 52000, cents: 54000, last: true, comparisonFrom: null }
const custom: UpcomingDeadline = { kind: 'custom', id: 'custom:r1', date: '2027-03-31', reminderId: 'r1', title: 'Dachrinne reinigen', unitName: null, repeatMonths: 12, allProperties: false, note: 'Herr Krause hat den Schlüssel' }
const settlement: UpcomingDeadline = { kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: periodKey('2025-01'), label: '2025', closed: false }

test('Kalenderdatei: Rahmen nach RFC 5545, Zeilenende CRLF, ganztägig mit DTSTAMP in UTC', () => {
  const text = calendarText([entry(settlement)], { stamp: STAMP, names: false })
  assert.ok(text.endsWith('\r\n'))
  assert.equal(text.replace(/\r\n/g, '').includes('\n'), false, 'jede Zeile endet mit CRLF, kein loses LF')
  const lines = linesOf(text)
  assert.equal(lines[0], 'BEGIN:VCALENDAR')
  assert.equal(lines.at(-1), 'END:VCALENDAR')
  assert.ok(lines.includes('VERSION:2.0'))
  assert.ok(lines.some((l) => l.startsWith('PRODID:')))
  const [event] = eventsOf(text)
  if (!event) return assert.fail('kein Ereignis')
  assert.equal(field(event, 'DTSTART'), 'DTSTART;VALUE=DATE:20261231')
  // Das Ende eines ganztägigen Ereignisses ist ausschließend: der Folgetag, auch über den Jahreswechsel
  assert.equal(field(event, 'DTEND'), 'DTEND;VALUE=DATE:20270101')
  assert.equal(field(event, 'DTSTAMP'), 'DTSTAMP:20261205T090807Z')
  assert.equal(field(event, 'UID'), 'UID:p1:settlement:2025-01:2026-12-31@mietfuchs')
  assert.equal(field(event, 'SUMMARY'), 'SUMMARY:Lindenstraße 5: Abrechnung 2025 versenden (Frist)')
})

test('Kalenderdatei: UID aus Objekt, Art, Bezug und Tag (E13); gleiche Kennung in zwei Objekten ergibt zwei UIDs', () => {
  assert.notEqual(calendarUid(settlement, 'p1'), calendarUid(settlement, 'p2'))
  assert.equal(calendarUid(settlement, 'p1'), 'p1:settlement:2025-01:2026-12-31@mietfuchs')
  // Ein weitergerückter Termin ist ein neues Ereignis
  assert.notEqual(calendarUid({ ...custom, date: '2028-03-31' }, 'p1'), calendarUid(custom, 'p1'))
  // Ein Termin für alle Objekte hat eine UID ohne Objekt und steht nur einmal in der Datei
  const all: UpcomingDeadline = { ...custom, id: 'custom:r9', reminderId: 'r9', allProperties: true }
  assert.equal(calendarUid(all, 'p1'), 'all:custom:r9:2027-03-31@mietfuchs')
  assert.equal(calendarUid(all, 'p2'), calendarUid(all, 'p1'))
  const text = calendarText([entry(settlement, 'p1'), entry(settlement, 'p2', 'Gartenweg 3'), entry(all, 'p1'), entry(all, 'p2', 'Gartenweg 3')], { stamp: STAMP, names: false })
  const uids = eventsOf(text).map((e) => field(e, 'UID'))
  assert.equal(uids.length, 3)
  assert.equal(new Set(uids).size, 3)
  const allEvent = eventsOf(text).find((e) => field(e, 'UID')?.startsWith('UID:all:')) ?? assert.fail('Termin für alle fehlt')
  assert.equal(field(allEvent, 'SUMMARY'), 'SUMMARY:Alle Objekte: Dachrinne reinigen')
})

test('Kalenderdatei: ohne Namen kein Mieter, kein Betrag und keine Notiz; mit Namen der Mieter in DESCRIPTION', () => {
  const deposit: UpcomingDeadline = { kind: 'deposit', id: 'deposit:t1', date: '2026-08-31', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 160000 }
  const consent: UpcomingDeadline = { kind: 'rentConsent', id: 'rentConsent:x1', date: '2027-01-31', tenancyId: 't2', unitName: 'EG', tenantName: 'Erika Mustermann', increaseId: 'x1', stage: 'running', receivedOn: '2026-11-25', consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitEnd: '2027-04-30' }
  const items = [entry(rentStep), entry(custom), entry(deposit), entry(consent)]
  const without = calendarText(items, { stamp: STAMP, names: false })
  const flat = linesOf(without).join('\n')
  for (const word of ['Max Muster', 'Erika Mustermann', 'Krause', '540', '520', '1600', '€']) assert.equal(flat.includes(word), false, word)
  // Die Kaution nach Auszug hat keine gesetzliche Frist und bleibt draußen (Entwurf 9.3)
  assert.equal(eventsOf(without).length, 3)
  assert.ok(flat.includes('SUMMARY:Lindenstraße 5: Neue Stufe der Staffelmiete\\, OG'))

  const named = calendarText(items, { stamp: STAMP, names: true })
  const step = eventsOf(named).find((e) => field(e, 'UID')?.includes('rentStep')) ?? assert.fail('Staffel fehlt')
  assert.equal(field(step, 'SUMMARY')?.includes('Max Muster'), false, 'der Name steht nie im Titel')
  assert.ok(field(step, 'DESCRIPTION')?.includes('Max Muster'))
  const own = eventsOf(named).find((e) => field(e, 'UID')?.includes('custom')) ?? assert.fail('Termin fehlt')
  assert.ok(field(own, 'DESCRIPTION')?.includes('Herr Krause hat den Schlüssel'))
  // Beträge auch mit Namen nicht
  assert.equal(linesOf(named).join('\n').includes('€'), false)
})

test('Kalenderdatei: Klagefrist nach Ablehnung oder teilweiser Zustimmung (#1178) am letzten Tag, ohne Betrag und Namen', () => {
  const base = { kind: 'rentConsent' as const, id: 'rentConsent:x1', date: '2027-04-30', tenancyId: 't2', unitName: 'EG', tenantName: 'Erika Mustermann', increaseId: 'x1', stage: 'running' as const, receivedOn: '2026-11-25', consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitEnd: '2027-04-30' }
  for (const [answer, word] of [[{ status: 'refused' as const, agreedCents: null, toCents: 70000, suitFrom: '2027-02-02' }, 'abgelehnt'], [{ status: 'partial' as const, agreedCents: 65000, toCents: 70000, suitFrom: '2027-02-02' }, 'teilweise zugestimmt']] as const) {
    const [event] = eventsOf(calendarText([entry({ ...base, answer })], { stamp: STAMP, names: false }))
    if (!event) return assert.fail('kein Ereignis')
    assert.equal(field(event, 'SUMMARY'), 'SUMMARY:Lindenstraße 5: Klagefrist zur Mieterhöhung endet\\, EG')
    assert.equal(field(event, 'DTSTART'), 'DTSTART;VALUE=DATE:20270430')
    const text = field(event, 'DESCRIPTION') ?? ''
    assert.ok(text.includes(word), text)
    assert.ok(text.includes('02.02.2027'), text)
    assert.ok(text.includes('Zugang am 25.11.2026'), text)
    for (const no of ['Mustermann', '650', '700', '€']) assert.equal(text.includes(no), false, no)
  }
})

test('Kalenderdatei: Ende der Zinsbindung (#1148) einmal für alle beteiligten Objekte, ohne Betrag und Kündigungsrecht', () => {
  const item: UpcomingDeadline = { kind: 'loanFixedRate', id: 'loanFixedRate:l1', date: '2027-10-31', loanId: 'l1', label: 'Kauf 2019', propertyIds: ['p1', 'p2'] }
  const events = eventsOf(calendarText([entry(item, 'p1'), entry(item, 'p2', 'Gartenweg 3')], { stamp: STAMP, names: true }))
  assert.equal(events.length, 1)
  const event = events[0] ?? []
  assert.equal(field(event, 'SUMMARY'), 'SUMMARY:Lindenstraße 5 und Gartenweg 3: Zinsbindung endet\\, Kauf 2019')
  assert.equal(field(event, 'DTSTART'), 'DTSTART;VALUE=DATE:20271031')
  assert.doesNotMatch(event.join('\n'), /€|künd/i)
  // Die Datei nur eines Objekts trägt dieselbe Kennung: Beide Dateien ergeben im Kalender einen Termin
  const single = eventsOf(calendarText([entry(item, 'p2', 'Gartenweg 3')], { stamp: STAMP, names: false }))[0] ?? []
  assert.equal(field(single, 'UID'), field(event, 'UID'))
  assert.equal(field(single, 'SUMMARY'), 'SUMMARY:Gartenweg 3: Zinsbindung endet\\, Kauf 2019')
})

test('Kalenderdatei: Maskierung von Backslash, Semikolon, Komma und Zeilenumbruch', () => {
  assert.equal(escapeText('a\\b;c,d\ne\r\nf'), 'a\\\\b\\;c\\,d\\ne\\nf')
  // Steuerzeichen haben in TEXT keinen Platz (RFC 5545, 3.3.11)
  assert.equal(escapeText('x\u0007y\u0000z\tw'), 'xyz\tw')
  const tricky: UpcomingDeadline = { ...custom, title: 'Zähler; ablesen, dann\nEND:VCALENDAR' }
  const text = calendarText([entry(tricky)], { stamp: STAMP, names: false })
  assert.equal(linesOf(text).filter((l) => l === 'END:VCALENDAR').length, 1, 'ein Zeilenumbruch im Titel beendet nichts')
  assert.ok(linesOf(text).includes('SUMMARY:Lindenstraße 5: Zähler\\; ablesen\\, dann\\nEND:VCALENDAR'))
})

test('Kalenderdatei: Faltung nach 75 Oktetten, Fortsetzung mit Leerzeichen, nie mitten in einem UTF-8-Zeichen', () => {
  const ascii = `SUMMARY:${'a'.repeat(200)}`
  const folded = foldLine(ascii)
  for (const part of folded.split('\r\n')) assert.ok(Buffer.byteLength(part, 'utf8') <= 75, part)
  assert.equal(folded.split('\r\n').slice(1).every((p) => p.startsWith(' ')), true)
  assert.equal(folded.replace(/\r\n /g, ''), ascii)
  // Umlaute (2 Oktette) und ein Zeichen mit 4 Oktetten an jeder möglichen Grenze
  for (let pad = 0; pad < 6; pad++) {
    const line = `SUMMARY:${'x'.repeat(pad)}${'Ä'.repeat(40)}🔥${'ü'.repeat(40)}`
    const out = foldLine(line)
    for (const part of out.split('\r\n')) {
      assert.ok(Buffer.byteLength(part, 'utf8') <= 75, `${pad}: ${part}`)
      assert.equal(Buffer.from(part, 'utf8').toString('utf8'), part)
      assert.equal(part.includes('�'), false)
    }
    assert.equal(out.replace(/\r\n /g, ''), line)
  }
  assert.equal(foldLine('SUMMARY:kurz'), 'SUMMARY:kurz')
  // In der Datei: keine Zeile über 75 Oktette
  const long: UpcomingDeadline = { ...custom, title: 'Heizungsanlage im Keller prüfen lassen, Wartungsvertrag mit der Firma Wärme & Söhne überprüfen' }
  for (const raw of calendarText([entry(long)], { stamp: STAMP, names: true }).split('\r\n')) assert.ok(Buffer.byteLength(raw, 'utf8') <= 75, raw)
})

// Durchsicht K1: Streng nach RFC 5545 (3.6) braucht ein Kalender mindestens eine Komponente; ohne Termin steht bewusst
// nur der Rahmen da, statt eines erfundenen Platzhalters im Kalender des Nutzers.
test('Kalenderdatei: ohne Einträge nur der Rahmen, ohne Platzhalter-Termin', () => {
  const lines = linesOf(calendarText([], { stamp: STAMP, names: false }))
  assert.equal(lines[0], 'BEGIN:VCALENDAR')
  assert.equal(lines.at(-1), 'END:VCALENDAR')
  assert.equal(lines.includes('BEGIN:VEVENT'), false)
})

// Durchsicht K2: Ein Kalender übernimmt eine geänderte Fassung derselben UID nur mit höherer SEQUENCE. Sie wächst mit dem
// Zeitpunkt der Datei (Minuten seit 2026), nie mit dem Inhalt: ein Hash wäre nicht monoton.
test('Kalenderdatei: SEQUENCE wächst mit dem Zeitpunkt der Datei, gleich bei gleichem Zeitpunkt', () => {
  const sequence = (stamp: Date): number => Number(field(eventsOf(calendarText([entry(custom)], { stamp, names: false }))[0] ?? [], 'SEQUENCE')?.slice('SEQUENCE:'.length))
  const first = sequence(STAMP)
  assert.ok(Number.isInteger(first) && first > 0, String(first))
  assert.equal(sequence(new Date(STAMP.getTime() + 30_000)), first, 'in derselben Minute gleich')
  assert.ok(sequence(new Date(STAMP.getTime() + 60 * 60_000)) > first)
  assert.ok(sequence(new Date('2100-01-01T00:00:00Z')) < 2 ** 31, 'passt in eine 32-Bit-Zahl')
  assert.equal(sequence(new Date('2020-01-01T00:00:00Z')), 0, 'eine falsche Uhr gibt keine negative Zahl')
})

// Durchsicht K3: UID ist TEXT (RFC 5545, 3.8.4.7) und wird maskiert wie jeder Text.
test('Kalenderdatei: UID maskiert Komma, Semikolon und Backslash', () => {
  const odd: UpcomingDeadline = { ...custom, id: 'custom:a,b;c\\d', reminderId: 'a,b;c\\d' }
  const [event] = eventsOf(calendarText([entry(odd)], { stamp: STAMP, names: false }))
  assert.equal(field(event ?? [], 'UID'), 'UID:p1:custom:a\\,b\\;c\\\\d:2027-03-31@mietfuchs')
})

// Prüfungen im Kalender (Praxisrunde A, Durchsicht S1): die Sammelzeile ohne Datum ist kein Ereignis, gleiche Prüfungen
// mehrerer Geräte sind eines (wie die Zeile in „Demnächst fällig“) mit einer UID, die neue Geräte nicht ändern.
const TODAY = '2026-12-05'
const device = (over: Partial<Equipment> = {}): Equipment => ({ id: 'e1', propertyId: 'p1', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, installedOn: '2020-03-01', ...over })
const dutyInput = (over: Partial<DutyListInput> = {}): DutyListInput => ({
  property: { kind: 'mfh', state: null },
  units: [{ id: 'u1', name: 'EG links', parentUnitId: null }, { id: 'u2', name: 'OG', parentUnitId: null }, { id: 'u3', name: 'DG', parentUnitId: null }],
  equipment: [], settings: [], meters: [], ...over,
})
const upcomingInput = (duties: UpcomingInput['duties']): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [], costPeriods: new Set(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [], state: null, rentIncreases: [], duties,
})
const calendarItems = (input: DutyListInput): UpcomingDeadline[] => upcomingDeadlines(upcomingInput(propertyDuties(input)), TODAY, CALENDAR_HORIZON_DAYS).items
const lastDone = (equipmentId: string, lastDoneOn: string): EquipmentDutySetting => ({ equipmentId, dutyKey: 'smokeAlarm.inspection', lastDoneOn })
const eventsFor = (items: readonly UpcomingDeadline[], propertyId = 'p1', propertyName = 'Lindenstraße 5'): string[][] =>
  eventsOf(calendarText(items.map((i) => entry(i, propertyId, propertyName)), { stamp: STAMP, names: false }))

test('Kalender: Sammelzeile „ohne Datum der letzten Prüfung“ ist kein Ereignis', () => {
  const lift = device({ id: 'l1', kind: 'elevator', unitId: null, label: 'Aufzug', installedOn: '2010' })
  const items = calendarItems(dutyInput({ equipment: [lift] }))
  assert.equal(items.some((i) => i.kind === 'dutiesMissingDate'), false, 'die Kalenderdatei bekommt keine Sammelzeile')
  assert.equal(items.some((i) => i.kind === 'duty' && i.dutyId.startsWith('l1:')), false, 'und keine Mahnung je Gerät')
  // Auch wenn eine Sammelzeile hineingereicht würde, entsteht kein Ereignis.
  const summary: UpcomingDeadline = { kind: 'dutiesMissingDate', id: 'dutiesMissingDate', date: TODAY, count: 2 }
  assert.equal(eventsFor([summary]).length, 0)
})

test('Kalender: ohne letzte Prüfung mit Termin ab heute steht das Ereignis da (wie im Cockpit)', () => {
  // Neu eingebaut: Der erste Termin folgt aus dem Einbau, und es gibt noch keine Prüfung, die fehlen könnte.
  const lift = device({ id: 'l3', kind: 'elevator', unitId: null, label: 'Aufzug', installedOn: '2026-10-01' })
  const duties = calendarItems(dutyInput({ equipment: [lift] })).filter((i) => i.kind === 'duty' && i.dutyId.startsWith('l3:'))
  assert.ok(duties.length > 0, 'Termine nach dem Einbau im Fenster')
  assert.equal(eventsFor(duties).length, duties.length)
})

test('Kalender: gleiche Prüfung mehrerer Geräte ist ein Ereignis, die UID bleibt mit einem weiteren Gerät', () => {
  const a = device({ id: 's1', unitId: 'u1' })
  const b = device({ id: 's2', unitId: 'u2' })
  const c = device({ id: 's3', unitId: 'u3' })
  const settings = [lastDone('s1', '2026-03-10'), lastDone('s2', '2026-03-10'), lastDone('s3', '2026-03-10')]
  const two = calendarItems(dutyInput({ equipment: [a, b], settings: settings.slice(0, 2) })).filter((i) => i.kind === 'duty')
  assert.equal(two.length, 2, 'der Server nennt jedes Gerät')
  const [event, ...rest] = eventsFor(two)
  if (!event) return assert.fail('kein Ereignis')
  assert.equal(rest.length, 0, 'ein Ereignis wie eine Zeile in „Demnächst fällig“')
  assert.match(field(event, 'SUMMARY') ?? '', /Rauchwarnmelder: 2 Wohnungen$/)
  assert.match(field(event, 'DESCRIPTION') ?? '', /Wohnungen: EG links\\, OG/)
  const three = eventsFor(calendarItems(dutyInput({ equipment: [a, b, c], settings })).filter((i) => i.kind === 'duty'))
  assert.equal(three.length, 1)
  assert.equal(field(three[0] ?? [], 'UID'), field(event, 'UID'), 'ein weiteres Gerät ändert die UID nicht')
  assert.match(field(three[0] ?? [], 'SUMMARY') ?? '', /: 3 Wohnungen$/)
  // Ein einzelnes Gerät hat schon die UID der Gruppe, in die später weitere kommen.
  const one = eventsFor(calendarItems(dutyInput({ equipment: [a], settings: settings.slice(0, 1) })).filter((i) => i.kind === 'duty'))
  assert.equal(field(one[0] ?? [], 'UID'), field(event, 'UID'))
  // Ein anderer Termin ist ein eigenes Ereignis, dieselbe Gruppe in einem anderen Objekt auch.
  const apart = calendarItems(dutyInput({ equipment: [a, b], settings: [lastDone('s1', '2026-03-10'), lastDone('s2', '2026-04-10')] })).filter((i) => i.kind === 'duty')
  assert.equal(eventsFor(apart).length, 2)
  const both = calendarText([...two.map((i) => entry(i)), ...two.map((i) => entry(i, 'p2', 'Birkenweg 1'))], { stamp: STAMP, names: false })
  assert.equal(eventsOf(both).length, 2)
})

test('Kalender: Abrechnung nur für Gewerbe (#316, E19) heißt Anhalt, nennt das Urteil und nicht § 556', () => {
  const item: UpcomingDeadline = { kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: periodKey('2025-01'), label: '2025', closed: false, nonResidential: true }
  const [event] = eventsOf(calendarText([entry(item)], { stamp: STAMP, names: false }))
  if (!event) return assert.fail('kein Ereignis')
  assert.equal(field(event, 'SUMMARY'), 'SUMMARY:Lindenstraße 5: Abrechnung 2025 versenden (Anhalt)')
  const description = field(event, 'DESCRIPTION') ?? ''
  assert.match(description, /XII ZR 22\/07/)
  assert.doesNotMatch(description, /556/)
})

test('Kalender: Einwendungen bei Gewerbe (#316, Durchsicht S2) ohne § 556', () => {
  const item: UpcomingDeadline = { kind: 'objection', id: 'objection:2025-01', date: '2027-01-31', period: periodKey('2025-01'), label: '2025', sentAt: '2026-01-15', nonResidential: true }
  const [event] = eventsOf(calendarText([entry(item)], { stamp: STAMP, names: false }))
  if (!event) return assert.fail('kein Ereignis')
  assert.doesNotMatch(field(event, 'DESCRIPTION') ?? '', /556/)
  assert.match(field(event, 'SUMMARY') ?? '', /Anhalt/)
})
