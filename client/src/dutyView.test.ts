// Reiter „Anstehend“ (#801, PR 4): Gruppen, Stufen und Texte der Pflichten und eigenen Termine. Keine gelbe Zeile ohne
// Grund; eine Empfehlung sagt, dass sie keine gesetzliche Pflicht ist.
import { expect, test } from 'vitest'
import { dutyGroups, dutyRow, reminderRows } from './dutyView'
import { upcomingRows } from './upcomingView'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder } from '../../shared/types.ts'

const today = '2026-12-05'
const item = (over: Partial<DutyListItem> = {}): DutyListItem => ({
  id: 'e1:smokeAlarm.law', equipmentId: 'e1', dutyKey: 'smokeAlarm.law', title: 'Betriebsbereitschaft der Rauchwarnmelder', rank: 'due',
  lawParam: 'x', applies: 'yes', intervalMonths: 12, calendarYears: false, lastDoneOn: '2026-01-10', nextDue: '2027-01-10', latestDue: null,
  responsible: 'landlord', costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Rauchwarnmelder', kindLabel: 'Rauchwarnmelder', unitId: 'u1',
  unitName: 'EG', meterId: null, norm: '§ 47 Abs. 4 LBO', setting: null, ...over,
})

test('gesetzliche Pflicht: offen im Fenster, abgelaufen danach, später neutral', () => {
  const soon = dutyRow(item(), today)
  expect(soon.group).toBe('soon')
  expect(soon.level).toBe('open')
  expect(soon.basis).toBe('Gesetzlich vorgeschrieben (§ 47 Abs. 4 LBO).')
  expect(soon.when).toBe('fällig am 10.01.2027, jährlich, zuletzt 10.01.2026')
  expect(soon.where).toBe('Rauchwarnmelder, EG')
  const late = dutyRow(item({ nextDue: '2026-11-01' }), today)
  expect([late.group, late.level, late.when.startsWith('seit 01.11.2026 fällig')]).toEqual(['overdue', 'overdue', true])
  const later = dutyRow(item({ nextDue: '2028-01-10', intervalMonths: 24 }), today)
  expect([later.group, later.level]).toEqual(['later', 'neutral'])
  expect(later.when).toContain('alle 2 Jahre')
})

test('Empfehlung: zur Information mit ausdrücklichem Satz, erst nach dem spätesten Tag offen, nie rot', () => {
  const rec = dutyRow(item({ rank: 'recommended', norm: 'DIN 14676-1', nextDue: '2026-12-20', latestDue: '2027-03-20' }), today)
  expect(rec.basis).toBe('Empfohlen (DIN 14676-1), keine gesetzliche Pflicht.')
  expect(rec.level).toBe('info')
  expect(rec.when).toContain('spätestens bis 20.03.2027')
  const over = dutyRow(item({ rank: 'recommended', nextDue: '2026-08-01', latestDue: '2026-11-01' }), today)
  expect([over.group, over.level]).toEqual(['overdue', 'open'])
  // vor dem spätesten Tag nicht überfällig
  const grace = dutyRow(item({ rank: 'recommended', nextDue: '2026-11-01', latestDue: '2027-02-01' }), today)
  expect(grace.group).toBe('advice')
})

test('Information, offene Frage, Gemeinschaft und ausgeschaltet stehen ohne Farbe in eigenen Gruppen', () => {
  const groups = dutyGroups([
    item({ id: 'a', rank: 'info', title: 'Info', norm: null }),
    item({ id: 'b', applies: 'unknown' }),
    item({ id: 'c', responsible: 'community' }),
    item({ id: 'd', applies: 'no', note: 'Kein Aufzug mehr', nextDue: null }),
    item({ id: 'e', nextDue: null, lastDoneOn: null }),
    item({ id: 'f' }),
  ], today)
  expect(groups.map((g) => g.key)).toEqual(['soon', 'noDate', 'unknown', 'community', 'info', 'off'])
  expect(groups.map((g) => g.title)).toEqual(['Jetzt oder in den nächsten 90 Tagen', 'Ohne Termin', 'Trifft das zu?', 'Durch die Gemeinschaft', 'Zur Information', 'Ausgeschaltet oder trifft nicht zu'])
  for (const g of groups.slice(1)) expect(g.rows.every((r) => r.level === 'neutral')).toBe(true)
  expect(groups.find((g) => g.key === 'community')?.rows[0]?.note).toMatch(/Nachweis bei der Verwaltung/)
  expect(groups.find((g) => g.key === 'noDate')?.rows[0]?.note).toMatch(/Tragen Sie die letzte Prüfung ein/)
  expect(groups.find((g) => g.key === 'off')?.rows[0]?.note).toBe('Kein Aufzug mehr')
})

test('Eichfrist eines Zählers: steht da, lässt sich aber nur am Zähler pflegen', () => {
  const row = dutyRow(item({ id: 'meter:m1:calibration', equipmentId: null, meterId: 'm1' }), today)
  expect(row.settable).toBe(false)
  expect(row.note).toMatch(/Seite Zähler/)
})

const reminder = (over: Partial<CustomReminder>): CustomReminder => ({
  id: 'r', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne', dueOn: '2026-12-20', anchorDay: 20, repeatMonths: 12, note: null, doneOn: null, damageId: null, ...over,
})

test('eigene Termine: offene nach Termin, erledigte danach, Ort und Wiederholung in Worten', () => {
  const places = { units: new Map([['u1', 'EG']]), equipment: new Map([['e1', 'Heizung']]) }
  const rows = reminderRows([
    reminder({ id: 'done', repeatMonths: null, doneOn: '2026-11-01', dueOn: '2026-10-30' }),
    reminder({ id: 'later', dueOn: '2027-06-01', repeatMonths: 1, unitId: 'u1' }),
    reminder({ id: 'late', dueOn: '2026-11-30', repeatMonths: null, equipmentId: 'e1', unitId: null }),
    reminder({ id: 'all', propertyId: null, dueOn: '2026-12-20' }),
  ], today, places)
  expect(rows.map((r) => r.id)).toEqual(['late', 'all', 'later', 'done'])
  expect(rows.map((r) => r.level)).toEqual(['overdue', 'open', 'neutral', 'neutral'])
  expect(rows[0]?.when).toBe('seit 30.11.2026 fällig')
  expect(rows[0]?.detail).toBe('einmalig, Heizung')
  expect(rows[1]?.detail).toBe('jährlich, für alle Objekte')
  expect(rows[2]?.detail).toBe('jeden Monat, EG')
  expect(rows[3]?.when).toBe('erledigt am 01.11.2026')
})

// Durchsicht M3: Die Wartung der Heizung verlangt das Gesetz ohne Abstand (§ 60 Abs. 1 GModG); der Termin kommt aus der
// Empfehlung. Kein „Gesetzlich vorgeschrieben … fällig am“, nie rot.
test('Pflicht ohne festen Abstand: eigener Satz, Termin als Empfehlung, höchstens offen', () => {
  const noInterval = { rank: 'dutyNoInterval' as const, norm: '§ 60 Abs. 1 GModG' }
  const soon = dutyRow(item({ ...noInterval, nextDue: '2026-12-20' }), today)
  expect(soon.basis).toBe('Wartung gesetzlich verlangt (§ 60 Abs. 1 GModG), ohne festen Abstand; der Termin folgt einer Empfehlung, keine gesetzliche Frist.')
  expect(soon.when.startsWith('empfohlen am 20.12.2026')).toBe(true)
  expect(soon.level).toBe('info')
  const late = dutyRow(item({ ...noInterval, nextDue: '2026-11-01' }), today)
  expect(late.level).toBe('open')
  expect(late.when.startsWith('seit 01.11.2026 empfohlen')).toBe(true)
})

// Durchsicht S6: Reiter und Cockpit färben nach derselben Regel. Je Pflicht dieselbe Stufe auf beiden Seiten (im Cockpit
// gibt es kein „neutral“, dort heißt es „zur Information“).
test('Reiter und „Demnächst fällig“ färben dieselbe Pflicht gleich', () => {
  const cases: Partial<DutyListItem>[] = [
    { rank: 'due', nextDue: '2026-11-01' },
    { rank: 'due', nextDue: '2026-12-20' },
    { rank: 'dutyNoInterval', nextDue: '2026-11-01' },
    { rank: 'dutyNoInterval', nextDue: '2026-12-20' },
    { rank: 'recommended', nextDue: '2026-08-01', latestDue: '2026-11-01' },
    { rank: 'recommended', nextDue: '2026-11-01', latestDue: '2027-02-01' },
    { rank: 'recommended', nextDue: '2026-11-01', latestDue: null },
    { rank: 'recommended', nextDue: '2026-12-20', latestDue: null },
  ]
  for (const c of cases) {
    const tab = dutyRow(item(c), today)
    const nextDue = c.nextDue ?? ''
    const [cockpit] = upcomingRows({ today, until: '2027-03-05', items: [{
      kind: 'duty', id: 'duty:x', date: nextDue, dutyId: 'x', equipmentId: 'e1', equipmentLabel: 'Gerät', unitName: null, title: 'Pflicht',
      rank: c.rank === 'dutyNoInterval' || c.rank === 'recommended' ? c.rank : 'due', latest: c.latestDue ?? null, byCommunity: false, norm: null,
    }] })
    const tabLevel = tab.level === 'neutral' ? 'info' : tab.level
    expect([JSON.stringify(c), tabLevel]).toEqual([JSON.stringify(c), cockpit?.level])
  }
})

test('Empfehlung ohne spätesten Tag: nie „Überfällig“ und nie offen', () => {
  const row = dutyRow(item({ rank: 'recommended', nextDue: '2026-11-01', latestDue: null }), today)
  expect(row.group).not.toBe('overdue')
  expect(row.level).toBe('info')
})

test('Pflicht beim Mieter: eigene Gruppe, nie rot', () => {
  const groups = dutyGroups([item({ id: 't', responsible: 'tenant', nextDue: '2026-11-01' })], today)
  expect(groups.map((g) => [g.key, g.title])).toEqual([['tenant', 'Durch den Mieter']])
  expect(groups[0]?.rows[0]?.level).toBe('neutral')
  expect(groups[0]?.rows[0]?.note).toMatch(/Zuständig: Mieter/)
})

// ---------- Praxisrunde A ----------

test('Datum der letzten Prüfung fehlt: ruhige eigene Gruppe statt „überfällig seit …“; mit Datum wie bisher', () => {
  const missing = dutyRow(item({ rank: 'recommended', lastDoneOn: null, lastDoneMissing: true, nextDue: '2018-01-01', latestDue: '2018-04-01' }), today)
  expect(missing.group).toBe('missingDate')
  expect(missing.level).toBe('neutral')
  expect(missing.when).not.toMatch(/seit/)
  expect(missing.when).toMatch(/Datum der letzten Prüfung fehlt/)
  expect(missing.note).toMatch(/Erledigt eintragen/)
  const groups = dutyGroups([item({ id: 'm', lastDoneOn: null, lastDoneMissing: true, nextDue: '2018-01-01' })], today)
  expect(groups.map((g) => g.title)).toEqual(['Datum der letzten Prüfung fehlt'])
  // Liegt der Termin vom Einbau noch vor uns, bleibt er ein Termin.
  expect(dutyRow(item({ lastDoneOn: null, lastDoneMissing: true, nextDue: '2027-01-10' }), today).group).toBe('soon')
})

test('Eigentumswohnung: Gemeinschaftseigentum unter „Durch die Gemeinschaft“, auch bei offener Frage', () => {
  const row = dutyRow(item({ applies: 'unknown', responsible: 'community', title: 'Abgasmessung' }), today)
  expect(row.group).toBe('community')
})

test('„zur Information“ steht nicht unter „Jetzt oder in den nächsten 90 Tagen“', () => {
  const groups = dutyGroups([
    item({ id: 'r', rank: 'recommended', nextDue: '2027-01-01', latestDue: '2027-07-01' }),
    item({ id: 'd', rank: 'due', nextDue: '2027-01-10' }),
  ], today)
  const soon = groups.find((g) => g.key === 'soon')
  expect(soon?.rows.map((r) => r.id)).toEqual(['d'])
  expect(soon?.rows.every((r) => r.level !== 'info')).toBe(true)
  expect(groups.find((g) => g.rows.some((r) => r.id === 'r'))?.title).toBe('Empfohlen in den nächsten 90 Tagen')
})

test('Zusammenfassung im Reiter: eine Zeile je Pflicht, Art und Termin, die Wohnungen darunter', () => {
  const six = ['EG links', 'EG rechts', '1. OG links', '1. OG rechts', '2. OG links', '2. OG rechts'].map((name, i) =>
    item({ id: `a${i}:smokeAlarm.law`, equipmentId: `a${i}`, unitId: `u${i}`, unitName: name }))
  const heating = item({ id: 'h:heating.maintenance', equipmentId: 'h', dutyKey: 'heating.maintenance', title: 'Wartung', kindLabel: 'Heizung', equipmentLabel: 'Heizung', unitId: null, unitName: null })
  const [group] = dutyGroups([...six, heating], today)
  expect(group?.rows.length).toBe(7)
  expect(group?.bundles.map((b) => [b.title, b.where, b.rows.length])).toEqual([
    ['Betriebsbereitschaft der Rauchwarnmelder', 'Rauchwarnmelder: 6 Wohnungen', 6],
    ['Wartung', 'Heizung', 1],
  ])
  expect(group?.bundles[0]?.when).toBe('fällig am 10.01.2027, jährlich, zuletzt 10.01.2026')
  // Anderer Termin, eigene Zeile.
  const split = dutyGroups([...six.slice(0, 2), item({ id: 'x', equipmentId: 'x', unitName: 'DG', nextDue: '2027-02-01' })], today)
  expect(split[0]?.bundles.map((b) => b.rows.length)).toEqual([2, 1])
})

// Durchsicht S3: In „Trifft das zu?“ fehlte der Termin im Schlüssel; zwei Gasthermen mit verschiedenen Terminen standen
// als eine Zeile mit dem Termin der ersten da. Der Termin trennt in jeder Gruppe, die ihn zeigt.
test('Zusammenfassung: verschiedene Termine bleiben getrennt, auch in „Trifft das zu?“', () => {
  const gas = (id: string, nextDue: string) => item({
    id: `${id}:heating.measurement`, equipmentId: id, dutyKey: 'heating.measurement', title: 'Abgasmessung', kindLabel: 'Gastherme', equipmentLabel: 'Gastherme',
    applies: 'unknown', lastDoneOn: null, nextDue, unitId: id, unitName: id,
  })
  const [group] = dutyGroups([gas('g1', '2027-03-01'), gas('g2', '2028-05-01')], today)
  expect(group?.key).toBe('unknown')
  expect(group?.bundles.map((b) => b.rows.length)).toEqual([1, 1])
  // Gleicher Termin: eine Zeile.
  expect(dutyGroups([gas('g1', '2027-03-01'), gas('g2', '2027-03-01')], today)[0]?.bundles.map((b) => b.rows.length)).toEqual([2])
})
