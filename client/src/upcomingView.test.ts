// „Demnächst fällig“ im Cockpit (#190): Texte, Stufe und Sprungziel je Eintrag, ohne DOM.
import { expect, test } from 'vitest'
import type { UpcomingDeadline, UpcomingDeadlines } from './types'
import { dueText, upcomingIntro, upcomingRows } from './upcomingView'
import { calendarPeriod } from '../../shared/period.ts'

const TODAY = '2026-11-20'
const list = (...items: UpcomingDeadline[]): UpcomingDeadlines => ({ today: TODAY, until: '2027-02-18', items })
const plain = (s: string) => s.replace(/ /g, ' ')

test('Tage bis zum Tag: heute, morgen, in N Tagen, seit N Tagen', () => {
  expect(dueText('2026-11-20', TODAY)).toBe('heute')
  expect(dueText('2026-11-21', TODAY)).toBe('morgen')
  expect(dueText('2026-12-31', TODAY)).toBe('in 41 Tagen')
  expect(dueText('2026-11-19', TODAY)).toBe('seit 1 Tag')
  expect(dueText('2026-11-10', TODAY)).toBe('seit 10 Tagen')
  // Über den Wechsel zur Sommerzeit und das Jahresende gerechnet in UTC.
  expect(dueText('2027-03-29', '2027-03-27')).toBe('in 2 Tagen')
})

test('Abrechnungsfrist offen: Frist mit Tagen, Sprung in den Zeitraum zur Abrechnung', () => {
  const [row] = upcomingRows(list({ kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', closed: false }))
  expect(row).toEqual({
    id: 'settlement:2025-01',
    level: 'open',
    levelText: 'offen',
    title: 'Abrechnung 2025 versenden',
    when: 'Frist bis 31.12.2026 (in 41 Tagen)',
    detail: 'Noch nicht abgeschlossen. Die Abrechnung muss den Mietern bis zum 31.12.2026 zugehen (§ 556 Abs. 3 Satz 2 BGB); es zählt der Zugang, nicht das Absenden.',
    action: { label: 'Zur Abrechnung', tab: 'abrechnung', period: calendarPeriod(2025) },
  })
})

test('Abrechnungsfrist: abgeschlossen ohne Versanddatum springt zum Versanddatum, abgelaufen nennt die Folge', () => {
  const [row] = upcomingRows(list({ kind: 'settlement', id: 'settlement:2024-01', date: '2025-12-31', period: calendarPeriod(2024), label: '2024', closed: true }))
  expect(row?.level).toBe('overdue')
  expect(row?.levelText).toBe('abgelaufen')
  expect(row?.when).toBe('Frist am 31.12.2025 abgelaufen')
  expect(row?.detail).toBe('Abgeschlossen, aber nicht als versendet markiert. Ist sie verschickt, tragen Sie das Versanddatum ein. Nach Ablauf der Frist können Sie eine Nachzahlung nur verlangen, wenn Sie die Verspätung nicht zu vertreten haben (§ 556 Abs. 3 Satz 3 BGB); ein Guthaben der Mieter bleibt fällig.')
  expect(row?.action).toEqual({ label: 'Als versendet markieren', tab: 'abrechnung', focus: { kind: 'section', section: 'sentAt' }, period: calendarPeriod(2024) })
})

test('Einwendungsfrist: nur zur Information, als genähert gekennzeichnet', () => {
  const [row] = upcomingRows(list({ kind: 'objection', id: 'objection:2025-01', date: '2027-01-31', period: calendarPeriod(2025), label: '2025', sentAt: '2026-01-20' }))
  expect(row?.level).toBe('info')
  expect(row?.levelText).toBe('zur Information')
  expect(row?.title).toBe('Einwendungsfrist der Mieter, Abrechnung 2025')
  expect(row?.when).toBe('bis etwa 31.01.2027 (in 72 Tagen)')
  expect(row?.detail).toBe('Versendet am 20.01.2026. Einwendungen gegen die Abrechnung müssen die Mieter bis zum Ablauf des zwölften Monats nach Zugang mitteilen; danach sind sie ausgeschlossen, wenn die Mieter die Verspätung zu vertreten haben (§ 556 Abs. 3 Satz 5 und 6 BGB). Den Zugang kennt Mietfuchs nicht: Gerechnet ist ab dem Versanddatum bis zum Monatsende. Geht die Abrechnung später zu oder fällt das Ende auf einen Sonnabend, Sonntag oder Feiertag, endet die Frist später.')
  expect(row?.action).toEqual({ label: 'Zur Abrechnung', tab: 'abrechnung', period: calendarPeriod(2025) })
})

test('Kaution nach Auszug: ohne behauptete Frist, Sprung ins Seitenfenster der Kaution', () => {
  const [row] = upcomingRows(list({ kind: 'deposit', id: 'deposit:t1', date: '2026-08-31', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 160000 }))
  expect(row?.level).toBe('open')
  expect(row?.title).toBe('Kaution abrechnen')
  expect(row?.when).toBe('ausgezogen am 31.08.2026')
  expect(plain(row?.detail ?? '')).toBe('Bei Ihnen liegen noch 1.600,00 € von Erika Mustermann. Eine feste Frist nennt das Gesetz nicht; nach dem Bundesgerichtshof haben Sie nach dem Ende des Mietverhältnisses eine angemessene Frist, um abzurechnen, und wie lang sie ist, hängt vom Einzelfall ab (Urteil vom 18.01.2006, VIII ZR 71/05).')
  expect(row?.action).toEqual({ label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: 't1' } })
  expect(row?.detail).not.toMatch(/sechs Monate|6 Monate/)
})

// Rechtliche Nachprüfung #802 (M1): Mietende am oder nach dem Übergang eines verkauften oder übertragenen Objekts. Ob der
// Mieter vor der Eintragung des Erwerbers auszog, kennt Mietfuchs nicht; der Eintrag nennt beide Wege.
test('Kaution nach Übergang an einen Erwerber: abrechnen oder übergeben, mit Fundstelle', () => {
  const [row] = upcomingRows(list({ kind: 'deposit', id: 'deposit:t1', date: '2026-06-30', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 160000, acquirer: true }))
  expect(row?.level).toBe('open')
  expect(row?.title).toBe('Kaution abrechnen oder dem Erwerber übergeben')
  expect(row?.when).toBe('Mietende am 30.06.2026')
  expect(plain(row?.detail ?? '')).toBe('Bei Ihnen liegen noch 1.600,00 € von Erika Mustermann. Ist der Mieter tatsächlich ausgezogen, bevor der Erwerber im Grundbuch eingetragen wurde, rechnen Sie die Kaution selbst ab. Wohnt er weiter, übergeben Sie sie dem Erwerber und belegen Sie die Übergabe; erhält der Mieter sie von ihm nicht, haften Sie weiter (§ 566a BGB; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz a).')
  expect(row?.action).toEqual({ label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: 't1' } })
})

test('Eichfrist: kommend und abgelaufen, Sprung zum Zähler', () => {
  const [soon, past] = upcomingRows(list(
    { kind: 'calibration', id: 'calibration:m1', date: '2026-12-31', meterId: 'm1', meterName: 'Kaltwasser EG' },
    { kind: 'calibration', id: 'calibration:m2', date: '2025-12-31', meterId: 'm2', meterName: 'Warmwasser OG' },
  ))
  expect(soon?.title).toBe('Eichfrist Kaltwasser EG')
  expect(soon?.when).toBe('endet am 31.12.2026 (in 41 Tagen)')
  expect(soon?.level).toBe('open')
  expect(soon?.action).toEqual({ label: 'Zähler öffnen', tab: 'zaehler', focus: { kind: 'meter', id: 'm1' } })
  expect(past?.level).toBe('overdue')
  expect(past?.when).toBe('am 31.12.2025 abgelaufen')
  expect(soon?.detail).toBe('Danach darf der Zähler nicht ungeeicht verwendet werden (§ 37 Abs. 1 MessEG). Lassen Sie ihn rechtzeitig tauschen oder eichen. Hat der Messdienst die Frist im Stichprobenverfahren verlängern lassen (§ 35 MessEV), tragen Sie das verlängerte Jahr am Zähler ein.')
})

test('Kein Name einer Person im Titel; Reihenfolge des Servers bleibt', () => {
  const rows = upcomingRows(list(
    { kind: 'deposit', id: 'deposit:t1', date: '2026-08-31', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 1 },
    { kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', closed: false },
  ))
  expect(rows.map((r) => r.id)).toEqual(['deposit:t1', 'settlement:2025-01'])
  for (const r of rows) expect(r.title).not.toContain('Mustermann')
})

// ---------- Mieterhöhung (#191, PR 4) ----------

const who = { tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann' }
const RENT_JUMP = { kind: 'rentIncrease', tenancyId: 't1' }

test('Staffelstufe: zur Information, letzte Stufe mit frühestem Verlangen danach, Sprung ins Fenster „Mieterhöhung“', () => {
  const [last, middle] = upcomingRows(list(
    { kind: 'rentStep', id: 'rentStep:t1:2027-01', date: '2027-01-01', ...who, fromCents: 54000, cents: 56000, last: true, comparisonFrom: '2028-01-02' },
    { kind: 'rentStep', id: 'rentStep:t2:2027-02', date: '2027-02-01', ...who, tenancyId: 't2', fromCents: 54000, cents: 56000, last: false, comparisonFrom: null },
  ))
  expect(last?.level).toBe('info')
  expect(last?.title).toBe('Neue Stufe der Staffelmiete, EG links')
  expect(last?.when).toBe('ab 01.01.2027 (in 42 Tagen)')
  expect(plain(last?.detail ?? '')).toBe('Erika Mustermann zahlt ab dann 560,00 € Kaltmiete statt 540,00 €. Die Stufe ist vereinbart und gilt ohne Erklärung (§ 557a BGB). Es ist die letzte eingetragene Stufe. Danach ist eine Erhöhung bis zur ortsüblichen Vergleichsmiete möglich (§ 557a Abs. 2 Satz 2, § 558 BGB); ein Verlangen kann frühestens am 02.01.2028 zugehen.')
  expect(last?.action).toEqual({ label: 'Mieterhöhung öffnen', tab: 'stammdaten', focus: RENT_JUMP })
  expect(plain(middle?.detail ?? '')).toBe('Erika Mustermann zahlt ab dann 560,00 € Kaltmiete statt 540,00 €. Die Stufe ist vereinbart und gilt ohne Erklärung (§ 557a BGB).')
})

test('Erhöhung möglich: schon erreicht oder kommend, Vergleichsmiete und Index, offene Frage zum Ausschluss', () => {
  const [reached, soon] = upcomingRows(list(
    { kind: 'rentIncrease', id: 'rentIncrease:t1', date: '2021-01-02', ...who, increaseKind: 'comparison', effectiveFrom: '2027-02', exclusionOpen: false, staggered: false },
    { kind: 'rentIncrease', id: 'rentIncrease:t2', date: '2027-02-18', ...who, increaseKind: 'index', effectiveFrom: '2027-04', exclusionOpen: true, staggered: false },
  ))
  expect(reached?.level).toBe('info')
  expect(reached?.title).toBe('Mieterhöhung möglich, EG links')
  expect(reached?.when).toBe('Zugang möglich seit 02.01.2021')
  expect(reached?.detail).toBe('Ein Verlangen an Erika Mustermann, der Erhöhung bis zur ortsüblichen Vergleichsmiete zuzustimmen (§ 558 BGB), kann schon jetzt zugehen; die erhöhte Miete wäre dann ab dem 01.02.2027 geschuldet. Wie viel möglich ist, rechnet das Fenster „Mieterhöhung“ aus Vergleichsmiete und Kappungsgrenze.')
  expect(reached?.action).toEqual({ label: 'Mieterhöhung öffnen', tab: 'stammdaten', focus: RENT_JUMP })
  expect(soon?.title).toBe('Indexanpassung möglich, EG links')
  expect(soon?.when).toBe('Zugang ab 18.02.2027 (in 90 Tagen)')
  expect(soon?.detail).toBe('Eine Erklärung an Erika Mustermann, die Miete an den Verbraucherpreisindex anzupassen (§ 557b BGB), kann frühestens am 18.02.2027 zugehen; die geänderte Miete wäre dann ab dem 01.04.2027 zu zahlen. Den neuen Indexwert geben Sie im Fenster „Mieterhöhung“ ein. Vorher ist am Mietverhältnis noch anzugeben, ob der Vertrag Mieterhöhungen ausschließt (§ 557 Abs. 3 BGB).')
})

test('Zustimmungsfrist: läuft (offen), abgelaufen mit Klagefrist, danach nur zur Information; Schweigen ist keine Zustimmung', () => {
  const consent = { kind: 'rentConsent' as const, ...who, increaseId: 'r1', receivedOn: '2026-11-10', consentEnd: '2027-01-31', consentEndOnWorkday: '2027-01-31', suitEnd: '2027-04-30' }
  const [running, suit, lapsed] = upcomingRows(list(
    { ...consent, id: 'rentConsent:r1', date: '2027-01-31', stage: 'running' },
    { ...consent, id: 'rentConsent:r2', date: '2027-04-30', stage: 'suit' },
    { ...consent, id: 'rentConsent:r3', date: '2027-04-30', stage: 'lapsed' },
  ))
  expect(running?.level).toBe('open')
  expect(running?.title).toBe('Zustimmungsfrist zur Mieterhöhung, EG links')
  expect(running?.when).toBe('bis 31.01.2027 (in 72 Tagen)')
  expect(running?.detail).toBe('Das Verlangen ist Erika Mustermann am 10.11.2026 zugegangen. Zustimmen kann der Mieter bis zum Ablauf des zweiten Kalendermonats nach dem Zugang (§ 558b Abs. 1 BGB). Tragen Sie die Antwort ein, sobald sie vorliegt; mit der Zustimmung trägt Mietfuchs die neue Miete in die Kaltmiete-Staffel ein.')
  expect(running?.action).toEqual({ label: 'Antwort eintragen', tab: 'stammdaten', focus: { ...RENT_JUMP, increaseId: 'r1' } })
  expect(suit?.level).toBe('overdue')
  expect(suit?.title).toBe('Zustimmung zur Mieterhöhung fehlt, EG links')
  expect(suit?.when).toBe('Zustimmungsfrist am 31.01.2027 abgelaufen, Klagefrist bis 30.04.2027')
  expect(suit?.detail).toBe('Zum Verlangen, das Erika Mustermann am 10.11.2026 zugegangen ist, ist keine Antwort eingetragen. Schweigen ist keine Zustimmung. Stimmt der Mieter nicht zu, kann auf Zustimmung geklagt werden, bis zum 30.04.2027 (§ 558b Abs. 2 BGB). Ob eine Klage sinnvoll ist, prüft Mietfuchs nicht. Liegt eine Antwort vor, tragen Sie sie ein.')
  expect(lapsed?.level).toBe('info')
  expect(lapsed?.title).toBe('Klagefrist zur Mieterhöhung verstrichen, EG links')
  expect(lapsed?.when).toBe('am 30.04.2027 abgelaufen')
  expect(lapsed?.detail).toBe('Zum Verlangen, das Erika Mustermann am 10.11.2026 zugegangen ist, ist keine Antwort eingetragen, und die Frist für eine Klage auf Zustimmung (§ 558b Abs. 2 BGB) ist verstrichen. Schweigen ist keine Zustimmung; ohne sie gilt die erhöhte Miete nicht. Tragen Sie die Antwort ein oder nehmen Sie das Verlangen zurück, dann verschwindet der Eintrag.')
  for (const r of [running, suit, lapsed]) expect(r?.title).not.toContain('Mustermann')
})

test('Klagefrist nach Ablehnung oder teilweiser Zustimmung (#1178): zur Information, mit Stand, Beginn und Ende, ohne Rat', () => {
  const consent = { kind: 'rentConsent' as const, ...who, increaseId: 'r1', date: '2027-04-30', receivedOn: '2026-11-10', consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitEnd: '2027-04-30' }
  const refused = { status: 'refused' as const, agreedCents: null, toCents: 70000, suitFrom: '2027-02-02' }
  const partial = { status: 'partial' as const, agreedCents: 65000, toCents: 70000, suitFrom: '2027-02-02' }
  const [early, late, some] = upcomingRows(list(
    { ...consent, id: 'rentConsent:r1', stage: 'running', answer: refused },
    { ...consent, id: 'rentConsent:r2', stage: 'suit', answer: refused },
    { ...consent, id: 'rentConsent:r3', stage: 'suit', answer: partial },
  ))
  for (const r of [early, late, some]) {
    expect(r?.level).toBe('info')
    expect(r?.title).toBe('Klagefrist zur Mieterhöhung, EG links')
    expect(r?.action).toEqual({ label: 'Mieterhöhung öffnen', tab: 'stammdaten', focus: { ...RENT_JUMP, increaseId: 'r1' } })
    expect(r?.detail).toMatch(/Ob eine Klage sinnvoll ist, prüft Mietfuchs nicht\. Wollen Sie nicht klagen, ist nichts zu tun/)
  }
  expect(early?.when).toBe('Klage ab 02.02.2027 bis 30.04.2027')
  expect(early?.detail).toMatch(/^Erika Mustermann hat das Verlangen über 700,00\s€ \(Zugang am 10\.11\.2026\) abgelehnt\. Die Zustimmungsfrist läuft noch bis 01\.02\.2027\. Sicher ist, erst danach zu klagen, bis zum 30\.04\.2027 \(§ 558b Abs\. 2 BGB\)\. Ob/)
  expect(early?.detail).toMatch(/früher, wenn Sie das Verlangen zurückziehen/)
  expect(late?.when).toMatch(/^bis 30\.04\.2027 \(in \d+ Tagen\)$/)
  for (const r of [early, late]) expect(r?.detail).not.toMatch(/VIII ZR|unbegründet/)
  expect(some?.detail).toMatch(/hat nur bis 650,00\s€ zugestimmt, verlangt waren 700,00\s€/)
  // Zurückziehen nähme die zugestimmte Stufe aus der Staffel
  expect(some?.detail).toMatch(/Ziehen Sie das Verlangen dafür nicht zurück/)
  expect(some?.detail).not.toMatch(/früher, wenn/)
})

test('Zustimmungsfrist: am Wochenende verschobenes Ende, bis zu diesem Werktag offen (Durchsicht S4)', () => {
  const item: UpcomingDeadline = {
    kind: 'rentConsent', id: 'rentConsent:r1', date: '2027-02-01', ...who, increaseId: 'r1', stage: 'running',
    receivedOn: '2026-11-10', consentEnd: '2027-01-31', consentEndOnWorkday: '2027-02-01', suitEnd: '2027-04-30',
  }
  const [row] = upcomingRows({ today: '2027-02-01', until: '2027-05-02', items: [item] })
  expect(row?.when).toBe('bis 01.02.2027 (heute)')
  expect(row?.detail).toMatch(/Das Monatsende, der 31\.01\.2027, fällt auf einen Sonnabend, Sonntag oder Feiertag; ob sich die Frist deshalb nach § 193 BGB bis zum 01\.02\.2027 verlängert, ist nicht geklärt\. Mietfuchs zählt sie bis dahin als laufend und rechnet eine Klage erst danach\./)
})

test('Erhöhung möglich bei Staffelmiete: Hinweis auf § 557a Abs. 2 und die eingetragenen Stufen (Durchsicht K5)', () => {
  const [row] = upcomingRows(list(
    { kind: 'rentIncrease', id: 'rentIncrease:t1', date: '2028-01-02', ...who, increaseKind: 'comparison', effectiveFrom: '2028-04', exclusionOpen: false, staggered: true },
  ))
  expect(row?.detail).toMatch(/Bei einer Staffelmiete ist das erst nach der letzten vereinbarten Stufe möglich \(§ 557a Abs\. 2 BGB\); Mietfuchs rechnet mit den eingetragenen Stufen, deshalb müssen alle vereinbarten Stufen eingetragen sein\.$/)
})

// Prüfungen und eigene Termine (#801, PR 4): Stufe nach der Art der Pflicht, Sprung in „Ausstattung & Wartung“.
const duty = (over: Partial<Extract<UpcomingDeadline, { kind: 'duty' }>> = {}): UpcomingDeadline => ({
  kind: 'duty', id: 'duty:e1:smokeAlarm.inspection', date: '2026-12-10', dutyId: 'e1:smokeAlarm.inspection', equipmentId: 'e1',
  equipmentLabel: 'Rauchwarnmelder', unitName: 'EG', title: 'Inspektion und Wartung der Rauchwarnmelder', rank: 'due', latest: null,
  byCommunity: false, norm: '§ 47 Abs. 4 LBO', ...over,
})

test('Prüfpflicht: offen oder abgelaufen, mit Fundstelle und Sprung zur Prüfung', () => {
  const [open] = upcomingRows(list(duty()))
  expect(open).toEqual({
    id: 'duty:e1:smokeAlarm.inspection',
    level: 'open',
    levelText: 'offen',
    title: 'Inspektion und Wartung der Rauchwarnmelder, Rauchwarnmelder (EG)',
    when: 'fällig am 10.12.2026 (in 20 Tagen)',
    detail: 'Gesetzlich vorgeschrieben (§ 47 Abs. 4 LBO). Ist sie erledigt, tragen Sie es mit „Erledigt eintragen“ ein; der nächste Termin rechnet sich daraus.',
    action: { label: 'Prüfung öffnen', tab: 'wartung', focus: { kind: 'duty', id: 'e1:smokeAlarm.inspection' } },
    done: { label: 'Erledigt eintragen', tab: 'wartung', focus: { kind: 'dutyDone', ids: ['e1:smokeAlarm.inspection'] } },
  })
  const [late] = upcomingRows(list(duty({ date: '2026-11-01' })))
  expect(late?.level).toBe('overdue')
  expect(late?.when).toBe('seit 01.11.2026 fällig')
})

test('Empfehlung: zur Information, ausdrücklich keine Pflicht; nach dem spätesten Tag offen', () => {
  const [row] = upcomingRows(list(duty({ rank: 'recommended', latest: '2027-03-10', norm: 'DIN 14676-1' })))
  expect(row?.level).toBe('info')
  expect(row?.detail).toMatch(/^Empfohlen \(DIN 14676-1\), keine gesetzliche Pflicht\. Spätestens bis 10\.03\.2027\./)
  const [late] = upcomingRows(list(duty({ rank: 'recommended', date: '2026-08-01', latest: '2026-11-01', norm: 'DIN 14676-1' })))
  expect(late?.level).toBe('open')
})

// Durchsicht S5: Der Server nennt sie erst drei Monate nach dem Termin; zur Information, mit dem Satz dazu.
test('Pflicht der Gemeinschaft: Nachweis anfordern statt selbst beauftragen, zur Information', () => {
  const [row] = upcomingRows(list(duty({ byCommunity: true, date: '2026-11-01' })))
  expect(row?.level).toBe('info')
  expect(row?.detail).toMatch(/Gemeinschaft der Eigentümer/)
  expect(row?.detail).toMatch(/Mietfuchs erinnert drei Monate nach dem Termin an den Nachweis der Gemeinschaft\./)
  expect(row?.when).toBe('Nachweis seit 01.11.2026 offen')
})

test('Eigener Termin: offen oder abgelaufen, mit Wiederholung und Notiz, Sprung zum Termin', () => {
  const item: UpcomingDeadline = { kind: 'custom', id: 'custom:r1', date: '2026-12-01', reminderId: 'r1', title: 'Dachrinne reinigen', unitName: null, repeatMonths: 12, allProperties: false, note: 'Firma Laub' }
  const [row] = upcomingRows(list(item))
  expect(row).toEqual({
    id: 'custom:r1',
    level: 'open',
    levelText: 'offen',
    title: 'Dachrinne reinigen',
    when: 'am 01.12.2026 (in 11 Tagen)',
    detail: 'Eigener Termin, wiederholt sich alle 12 Monate. Firma Laub',
    action: { label: 'Termin öffnen', tab: 'wartung', focus: { kind: 'reminder', id: 'r1' } },
  })
  const [late] = upcomingRows(list({ ...item, date: '2026-11-01', repeatMonths: null, note: null, unitName: 'EG', allProperties: true }))
  expect(late?.level).toBe('overdue')
  expect(late?.title).toBe('Dachrinne reinigen (EG)')
  expect(late?.detail).toBe('Eigener Termin für alle Objekte.')
})

// Durchsicht M3: Pflicht ohne festen Abstand (Wartung der Heizung, § 60 Abs. 1 GModG): Termin aus der Empfehlung, nie rot.
test('Pflicht ohne festen Abstand: eigener Satz, zur Information, nach dem Termin offen', () => {
  const [row] = upcomingRows(list(duty({ rank: 'dutyNoInterval', norm: '§ 60 Abs. 1 GModG' })))
  expect(row?.level).toBe('info')
  expect(row?.when).toBe('empfohlen am 10.12.2026 (in 20 Tagen)')
  expect(row?.detail).toMatch(/^Wartung gesetzlich verlangt \(§ 60 Abs\. 1 GModG\), ohne festen Abstand; der Termin folgt einer Empfehlung, keine gesetzliche Frist\./)
  const [late] = upcomingRows(list(duty({ rank: 'dutyNoInterval', norm: '§ 60 Abs. 1 GModG', date: '2026-11-01' })))
  expect(late?.level).toBe('open')
  expect(late?.when).toBe('seit 01.11.2026 empfohlen')
})

// Durchsicht K3: Wer keine Ausstattung und keinen eigenen Termin hat, liest nichts von Prüfungen.
test('Satz der Karte: Prüfungen und eigene Termine nur, wenn welche dastehen', () => {
  const plain = 'Abgelaufenes und was bis zum 18.02.2027 endet, Eichfristen ein Jahr vorher.'
  expect(upcomingIntro([{ id: 'calibration:m1' }], '2027-02-18')).toBe(plain)
  expect(upcomingIntro([{ id: 'duty:e1:smokeAlarm.inspection' }], '2027-02-18')).toBe('Abgelaufenes und was bis zum 18.02.2027 endet, Eichfristen ein Jahr vorher, dazu Prüfungen und eigene Termine.')
  expect(upcomingIntro([{ id: 'custom:r1' }], '2027-02-18')).toMatch(/dazu Prüfungen und eigene Termine\.$/)
})

// Praxisrunde A: Bei 6 Wohnungen stand dieselbe Prüfung sechsmal im Cockpit. Gleiche Pflicht, gleicher Tag, gleiche Stufe:
// eine Zeile mit der Zahl der Wohnungen, Sprung in den Reiter und „Erledigt eintragen“ für alle.
test('Prüfpflichten gleicher Art und gleichen Tages: eine Zeile mit der Zahl der Wohnungen', () => {
  const six = ['EG links', 'EG rechts', '1. OG links', '1. OG rechts', '2. OG links', '2. OG rechts'].map((unitName, i) =>
    duty({ id: `duty:a${i}:smokeAlarm.inspection`, dutyId: `a${i}:smokeAlarm.inspection`, equipmentId: `a${i}`, unitName }))
  const other = duty({ id: 'duty:h:heating.maintenance', dutyId: 'h:heating.maintenance', equipmentId: 'h', equipmentLabel: 'Heizung', unitName: null, title: 'Wartung der Heizung' })
  const rows = upcomingRows(list(...six, other))
  expect(rows.length).toBe(2)
  expect(rows[0]?.title).toBe('Inspektion und Wartung der Rauchwarnmelder, Rauchwarnmelder: 6 Wohnungen')
  expect(rows[0]?.when).toBe('fällig am 10.12.2026 (in 20 Tagen)')
  expect(rows[0]?.action).toEqual({ label: 'Prüfungen öffnen', tab: 'wartung', focus: { kind: 'duties' } })
  expect(rows[0]?.done).toEqual({ label: 'Erledigt eintragen', tab: 'wartung', focus: { kind: 'dutyDone', ids: six.map((d) => (d.kind === 'duty' ? d.dutyId : '')) } })
  expect(rows[1]?.done?.focus).toEqual({ kind: 'dutyDone', ids: ['h:heating.maintenance'] })
  // Anderer Tag: eigene Zeile.
  expect(upcomingRows(list(six[0] as UpcomingDeadline, duty({ id: 'duty:x:smokeAlarm.inspection', dutyId: 'x:smokeAlarm.inspection', date: '2027-01-10' }))).length).toBe(2)
  // Gemeinschaft: kein „Erledigt eintragen“, die Prüfung beauftragt sie.
  expect(upcomingRows(list(duty({ byCommunity: true, date: '2026-11-01' })))[0]?.done).toBeUndefined()
})

// Praxisrunde A, Browserprüfung: Den Austausch erledigt „Erneuern“ am Gerät, keine Prüfung. „Erledigt eintragen“ hätte eine
// Prüfung angelegt, die den Austausch verschwinden lässt, ohne dass die Melder erneuert sind.
test('Austausch der Rauchwarnmelder: kein „Erledigt eintragen“', () => {
  const repl = duty({ id: 'duty:e1:smokeAlarm.replacement', dutyId: 'e1:smokeAlarm.replacement', title: 'Austausch der Rauchwarnmelder', rank: 'recommended' })
  const [row] = upcomingRows(list(repl))
  expect(row?.done).toBeUndefined()
  expect(row?.detail).toMatch(/„Erneuern“/)
  expect(row?.detail).not.toMatch(/Erledigt eintragen/)
  const two = [repl, duty({ id: 'duty:e2:smokeAlarm.replacement', dutyId: 'e2:smokeAlarm.replacement', equipmentId: 'e2', unitName: 'OG', title: 'Austausch der Rauchwarnmelder', rank: 'recommended' })]
  expect(upcomingRows(list(...two))[0]?.done).toBeUndefined()
})

// Durchsicht S1: Gesetzliche Prüfungen ohne Datum der letzten Prüfung stehen als eine Zeile da, zur Information, mit
// Sprung in die Gruppe „Datum der letzten Prüfung fehlt“; kein „Erledigt eintragen“, keine behauptete Frist.
test('Prüfungen ohne Datum: eine Sammelzeile zur Information, Sprung in die Gruppe', () => {
  const [one] = upcomingRows(list({ kind: 'dutiesMissingDate', id: 'dutiesMissingDate', date: TODAY, count: 1 }))
  expect(one?.title).toBe('1 gesetzliche Prüfung ohne Datum der letzten Prüfung')
  const [row] = upcomingRows(list({ kind: 'dutiesMissingDate', id: 'dutiesMissingDate', date: TODAY, count: 3 }))
  expect(row).toMatchObject({ level: 'info', title: '3 gesetzliche Prüfungen ohne Datum der letzten Prüfung' })
  expect(row?.action).toEqual({ label: 'Prüfungen öffnen', tab: 'wartung', focus: { kind: 'duties', group: 'missingDate' } })
  expect(row?.done).toBeUndefined()
  expect(row?.when).not.toMatch(/\d{2}\.\d{2}\.\d{4}/)
})

// #893 (E9): offene Meldungen als Sammelzeile zur Information, ohne behauptete Frist, Sprung in den Reiter „Anstehend“.
test('Offene Meldungen: Sammelzeile mit Zahl und ältester Meldung, Sprung zu den Meldungen', () => {
  const [one] = upcomingRows(list({ kind: 'requestsOpen', id: 'requestsOpen', date: TODAY, count: 1, oldest: '2026-10-15' }))
  expect(one).toMatchObject({ level: 'info', title: '1 offene Meldung von Mietern' })
  expect(one?.when).toBe('gemeldet am 15.10.2026')
  const [row] = upcomingRows(list({ kind: 'requestsOpen', id: 'requestsOpen', date: TODAY, count: 3, oldest: '2026-10-15' }))
  expect(row?.title).toBe('3 offene Meldungen von Mietern')
  expect(row?.when).toBe('älteste vom 15.10.2026')
  expect(row?.detail).not.toMatch(/Frist/)
  expect(row?.action).toEqual({ label: 'Meldungen öffnen', tab: 'wartung', focus: { kind: 'requests' } })
  expect(row?.done).toBeUndefined()
})

test('Abrechnungsfrist Gewerbe (#316, E19): angemessene Frist mit Urteil, nie abgelaufen, ohne § 556', () => {
  const item = { kind: 'settlement', id: 'settlement:2024-01', date: '2025-12-31', period: calendarPeriod(2024), label: '2024', closed: false, nonResidential: true } as const
  const [row] = upcomingRows(list(item))
  expect(row?.level).toBe('info')
  expect(row?.when).toBe('Anhalt: 31.12.2025 (seit 324 Tagen)')
  expect(row?.detail).toBe('Noch nicht abgeschlossen. Abrechnung in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt; danach kann der Mieter die Vorauszahlungen einbehalten, Nachforderungen bleiben möglich (BGH XII ZR 22/07).')
  expect(row?.detail).not.toMatch(/556|Ausschlussfrist/)
  const [open] = upcomingRows(list({ ...item, date: '2026-12-31' }))
  expect(open?.level).toBe('open')
})

test('Einwendungsfrist Gewerbe (#316, Durchsicht S2): ohne § 556 und ohne „ausgeschlossen“', () => {
  const [row] = upcomingRows(list({ kind: 'objection', id: 'objection:2025-01', date: '2027-01-31', period: calendarPeriod(2025), label: '2025', sentAt: '2026-01-15', nonResidential: true }))
  expect(row?.level).toBe('info')
  expect(row?.detail).toMatch(/§ 578 BGB/)
  expect(row?.detail).toMatch(/Vertrag/)
  expect(row?.detail).not.toMatch(/556|ausgeschlossen/)
})

test('Frist der Rechnung (#316): bis 30.06.2027, ab 31.05.2027 offen, danach abgelaufen; Text nennt § 26a Abs. 2 Nr. 1 UStG', () => {
  const item = (warning: boolean): UpcomingDeadline => ({ kind: 'invoiceDue', id: 'vat.invoice-due:2026-01:t1', date: '2027-06-30', period: calendarPeriod(2026), label: '2026', tenancyId: 't1', tenantName: 'Bäckerei Korn', warning })
  const at = (today: string, warning: boolean) => upcomingRows({ today, until: '2027-12-31', items: [item(warning)] })[0]
  const early = at('2027-04-15', false)
  expect(early.level).toBe('info')
  expect(early.title).toBe('Rechnung 2026 ausstellen')
  expect(plain(early.detail)).toContain('§ 26a Abs. 2 Nr. 1 UStG')
  expect(plain(early.detail)).toContain('§ 14 Abs. 2 Satz 2 UStG')
  expect(early.action).toEqual({ label: 'Zur Abrechnung', tab: 'abrechnung', period: calendarPeriod(2026) })
  expect(at('2027-05-31', true).level).toBe('open')
  expect(at('2027-07-01', true).level).toBe('overdue')
})

test('Frist der Rechnung H (#316, R4): Titel nennt Heizkosten und Anlage, Sprung ohne Abrechnungszeitraum', () => {
  const item: UpcomingDeadline = { kind: 'invoiceDue', id: 'vat.invoice-due:heating:p1:2025-07:laden', date: '2026-12-31', period: calendarPeriod(2025), label: '2025/2026', tenancyId: 'laden', tenantName: 'Bäckerei Korn', plantId: 'p1', plantName: 'Gaskessel', warning: true }
  const row = upcomingRows({ today: '2026-12-10', until: '2027-03-31', items: [item] })[0]
  expect(row.title).toBe('Rechnung Heizkosten 2025/2026 ausstellen (Gaskessel)')
  expect(plain(row.detail)).toContain('getrennte Heizkostenabrechnung')
  expect(plain(row.detail)).toContain('§ 26a Abs. 2 Nr. 1 UStG')
  expect(row.action).toEqual({ label: 'Zur Abrechnung', tab: 'abrechnung' })
})

// Durchsicht #893 (Kann): Nur Meldungen offen, dann nennt der Satz Meldungen, keine Prüfungen.
test('Einleitung: offene Meldungen heißen Meldungen', () => {
  expect(upcomingIntro([{ id: 'requestsOpen' }], '2027-03-05')).toBe('Abgelaufenes und was bis zum 05.03.2027 endet, Eichfristen ein Jahr vorher, dazu offene Meldungen.')
  expect(upcomingIntro([{ id: 'requestsOpen' }, { id: 'dutiesMissingDate' }], '2027-03-05')).toBe('Abgelaufenes und was bis zum 05.03.2027 endet, Eichfristen ein Jahr vorher, dazu Prüfungen und eigene Termine und offene Meldungen.')
  expect(upcomingIntro([{ id: 'dutiesMissingDate' }], '2027-03-05')).toBe('Abgelaufenes und was bis zum 05.03.2027 endet, Eichfristen ein Jahr vorher, dazu Prüfungen und eigene Termine.')
})

// #1071: Verjährung einer Forderung nach § 548 BGB
test('Verjährung einer Forderung: offen davor, abgelaufen danach, Titel mit Wohnung ohne Mieter, Sprung zur Karte im Mietkonto', () => {
  const item: UpcomingDeadline = {
    kind: 'claimLimitation', id: 'claimLimitation:t1|forderung:c1', date: '2026-09-30', tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann',
    label: 'Schaden: Brandfleck vom 01.03.2026', designation: 'forderung:c1', openCents: 25000, rule: 'return', returnBasis: 'end',
  }
  const data = (today: string): UpcomingDeadlines => ({ today, until: '2026-12-31', items: [item] })
  const [open] = upcomingRows(data('2026-08-01'))
  expect(open?.level).toBe('open')
  expect(open?.title).toBe('Forderung verjährt, EG links')
  expect(open?.title).not.toMatch(/Mustermann/)
  expect(open?.when).toBe('Ende am 30.09.2026 (in 60 Tagen)')
  expect(open?.detail).toMatch(/Erika Mustermann/)
  expect(open?.detail).toMatch(/250,00/)
  expect(open?.detail).toMatch(/§ 548 Abs\. 1 BGB/)
  expect(open?.detail).toMatch(/ab dem Mietende/)
  expect(open?.detail).toMatch(/hemmt die Verjährung nicht \(§ 204 BGB\)/)
  expect(open?.action).toEqual({ label: 'Forderung öffnen', tab: 'mietkonto', focus: { kind: 'section', section: 'tenantClaims' } })
  const [late] = upcomingRows(data('2026-10-05'))
  expect(late?.level).toBe('overdue')
  expect(late?.when).toBe('am 30.09.2026 abgelaufen')
  const [either] = upcomingRows({ today: '2026-08-01', until: '2026-12-31', items: [{ ...item, rule: 'either', returnBasis: 'returned' }] })
  expect(either?.detail).toMatch(/Betrifft die Forderung den Zustand der Wohnung/)
  expect(either?.detail).toMatch(/§§ 195, 199 BGB/)
  expect(either?.detail).toMatch(/Tag der Rückgabe/)
})

// #1036: Raten einer Ratenvereinbarung
test('Rate: Titel mit Rate und Wohnung, offen oder überfällig, Sprung ins Fenster der Ratenvereinbarung', () => {
  const item: UpcomingDeadline = {
    kind: 'installment', id: 'installment:plan1:1', date: '2026-04-15', tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann',
    planId: 'plan1', label: 'Nachzahlung aus der Abrechnung 2025', rate: 1, count: 3, openCents: 30000,
  }
  const data = (today: string): UpcomingDeadlines => ({ today, until: '2026-12-31', items: [item] })
  const [open] = upcomingRows(data('2026-04-05'))
  expect(open?.level).toBe('open')
  expect(open?.title).toBe('Rate 2 von 3, EG links')
  expect(open?.when).toBe('fällig am 15.04.2026 (in 10 Tagen)')
  expect(open?.detail).toMatch(/Nachzahlung aus der Abrechnung 2025/)
  expect(open?.detail).toMatch(/Erika Mustermann/)
  expect(open?.detail).toMatch(/300,00/)
  expect(open?.action).toEqual({ label: 'Ratenvereinbarung öffnen', tab: 'stammdaten', focus: { kind: 'installments', tenancyId: 't1' } })
  const [late] = upcomingRows(data('2026-04-20'))
  expect(late?.level).toBe('overdue')
  expect(late?.when).toBe('seit 15.04.2026 überfällig')
  expect(late?.detail).toMatch(/§ 286 Abs\. 2 Nr\. 1/)
})

test('Rate (Durchsicht S1/S3): nach der Verfallklausel kein „gestundet“, sondern der ganze Rest; zu prüfende Vereinbarung genannt', () => {
  const base: UpcomingDeadline = {
    kind: 'installment', id: 'installment:plan1:1', date: '2026-04-15', tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann',
    planId: 'plan1', label: 'Nachzahlung aus der Abrechnung 2025', rate: 1, count: 3, openCents: 30000,
  }
  const rowOf = (item: UpcomingDeadline) => upcomingRows({ today: '2026-04-05', until: '2026-12-31', items: [item] })[0]
  const lapsed = rowOf({ ...base, lapsedOn: '2026-03-15' })
  expect(lapsed?.detail).not.toMatch(/gestundet/)
  expect(lapsed?.detail).toMatch(/Verfallklausel/)
  expect(lapsed?.detail).toMatch(/15\.03\.2026/)
  expect(rowOf(base)?.detail).toMatch(/gestundet/)
  expect(rowOf({ ...base, capped: true })?.detail).toMatch(/prüfen Sie die Vereinbarung/)
})

// #1036: Rate der Kaution; überfällig erst nach dem erwarteten Eingang
test('Rate der Kaution: fällig, unterwegs, überfällig mit Hinweis zur Kündigung; Sprung ins Fenster der Kaution', () => {
  const item: UpcomingDeadline = {
    kind: 'depositRate', id: 'depositRate:t1:1', date: '2026-04-07', tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann',
    rate: 1, count: 3, openCents: 80000, expectedBy: '2026-04-13', termination: true,
  }
  const rowAt = (today: string) => upcomingRows({ today, until: '2026-12-31', items: [item] })[0] ?? expect.unreachable()
  expect(rowAt('2026-04-01').title).toBe('Kaution, Rate 2 von 3, EG links')
  expect(rowAt('2026-04-01').when).toBe('fällig am 07.04.2026 (in 6 Tagen)')
  expect(rowAt('2026-04-01').detail).toMatch(/800,00/)
  expect(rowAt('2026-04-10').level).toBe('open')
  expect(rowAt('2026-04-10').when).toBe('war fällig am 07.04.2026')
  expect(rowAt('2026-04-10').detail).not.toMatch(/§ 569/)
  expect(rowAt('2026-04-14').level).toBe('overdue')
  expect(rowAt('2026-04-14').detail).toMatch(/§ 569 Abs\. 2a/)
  expect(rowAt('2026-04-14').action).toEqual({ label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: 't1' } })
})

test('Rate an einem Sonntag: am Montag noch pünktlich, kein Verzug (§ 193 BGB)', () => {
  const item: UpcomingDeadline = {
    kind: 'installment', id: 'installment:plan1:0', date: '2027-08-01', lastDay: '2027-08-02', tenancyId: 't1', unitName: 'EG links', tenantName: 'Erika Mustermann',
    planId: 'plan1', label: 'Nachzahlung', rate: 0, count: 3, openCents: 30000,
  }
  const rowAt = (today: string) => upcomingRows({ today, until: '2027-12-31', items: [item] })[0] ?? expect.unreachable()
  expect(rowAt('2027-08-02').level).toBe('open')
  expect(rowAt('2027-08-02').detail).toMatch(/§ 193 BGB/)
  expect(rowAt('2027-08-02').detail).not.toMatch(/Verzug/)
  expect(rowAt('2027-08-03').level).toBe('overdue')
})

test('Raten der Kaution: je Mieter eine Zeile für alles Überfällige mit Summe und eine für die nächste Rate', () => {
  const rate = (k: number, date: string, tenancyId = 't1'): UpcomingDeadline => ({
    kind: 'depositRate', id: `depositRate:${tenancyId}:${k}`, date, tenancyId, unitName: 'EG links', tenantName: 'Erika Mustermann', rate: k, count: 3, openCents: 80000, expectedBy: date,
  })
  const items = [rate(0, '2026-03-02'), rate(1, '2026-04-01'), rate(0, '2026-04-02', 't2'), rate(2, '2026-05-04'), rate(1, '2026-05-05', 't2'), rate(2, '2026-06-01', 't2')]
  const rows = upcomingRows({ today: '2026-04-20', until: '2026-12-31', items })
  expect(rows.map((r) => [r.id, r.level, r.title])).toEqual([
    ['depositRate:t1:0', 'overdue', 'Kaution, 2 Raten, EG links'],
    ['depositRate:t2:0', 'overdue', 'Kaution, Rate 1 von 3, EG links'],
    ['depositRate:t1:2', 'open', 'Kaution, Rate 3 von 3, EG links'],
    ['depositRate:t2:1', 'open', 'Kaution, Rate 2 von 3, EG links'],
  ])
  expect(rows[0]?.detail).toMatch(/1\.600,00/)
  expect(rows[0]?.levelText).toBe('überfällig')
})

test('#699: Fehlt die Abrechnung nur einzelnen Mietern, nennt die Zeile sie und springt zum Versand je Mieter', () => {
  const [row] = upcomingRows(list({ kind: 'settlement', id: 'settlement:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', closed: true, missing: ['Berger', 'Cramer'] }))
  expect(row?.title).toBe('Abrechnung 2025 an Berger und Cramer versenden')
  expect(row?.detail).toContain('Noch nicht versendet an Berger und Cramer.')
  expect(row?.action).toEqual({ label: 'Versand eintragen', tab: 'abrechnung', focus: { kind: 'section', section: 'dispatch' }, period: calendarPeriod(2025) })
})

test('#699: Einwendungsfristen je Versanddatum nennen ihre Mieter', () => {
  const [row] = upcomingRows(list({ kind: 'objection', id: 'objection:2025-01:2026-02-10', date: '2027-02-28', period: calendarPeriod(2025), label: '2025', sentAt: '2026-02-10', tenants: ['Berger'] }))
  expect(row?.title).toBe('Einwendungsfrist von Berger, Abrechnung 2025')
  expect(row?.detail).toMatch(/^Versendet am 10\.02\.2026 an Berger\. /)
})

test('#1234: Einwendungsfrist der getrennten Heizkostenabrechnung nennt sie und springt in sie', () => {
  const item = { kind: 'objection', id: 'objection:heating:h1:2025-05', date: '2027-06-30', period: calendarPeriod(2026), label: '2025/2026', sentAt: '2026-06-10', heating: 'h1|2025-05' } as const
  const [row] = upcomingRows(list(item))
  expect(row).toMatchObject({ level: 'info', title: 'Einwendungsfrist der Mieter, Heizkostenabrechnung 2025/2026', action: { label: 'Zur Abrechnung', tab: 'abrechnung', period: '2026-01', focus: { kind: 'heatingSettlement', id: 'h1|2025-05' } } })
  const [commercial] = upcomingRows(list({ ...item, nonResidential: true }))
  expect(commercial?.title).toBe('Einwendungen der Mieter, Heizkostenabrechnung 2025/2026')
  expect(commercial?.action.focus).toEqual({ kind: 'heatingSettlement', id: 'h1|2025-05' })
})

test('#1016: offene Einwendung, verspätet mit Satz 6, ohne „abgelaufen“', () => {
  const o = { kind: 'openObjection' as const, id: 'openObjection:1', date: '2026-03-01', period: calendarPeriod(2025), label: '2025', tenancyId: 'a', tenantName: 'Adler', late: false }
  const [row] = upcomingRows(list(o))
  expect(row).toMatchObject({ level: 'open', title: 'Einwendung von Adler', when: 'eingegangen am 01.03.2026', action: { tab: 'abrechnung', period: calendarPeriod(2025), focus: { kind: 'section', section: 'objections' } } })
  expect(row?.detail).not.toContain('Satz 6')
  const [late] = upcomingRows(list({ ...o, late: true, heating: 'h1|2025-05' }))
  expect(late?.detail).toMatch(/^Gegen die Heizkostenabrechnung 2025.*[Vv]ermutlich.*§ 193 BGB.*nicht zu vertreten.*Satz 6/)
  expect(late?.action.focus).toEqual({ kind: 'heatingObjections', id: 'h1|2025-05' })
})

test('#1021: offener Vorbehalt, unversandte Nachberechnung und deren Einwendungsfrist', () => {
  const o = { kind: 'reservation' as const, id: 'reservation:2025-01', date: '2026-12-31', period: calendarPeriod(2025), label: '2025', categories: ['Grundsteuer'] }
  const row = (item: UpcomingDeadline, today: string) => upcomingRows({ today, until: '2027-12-31', items: [item] })[0]
  const focus = { kind: 'section', section: 'supplement' }
  expect(row(o, '2026-12-01')).toMatchObject({ level: 'open', title: 'Nachberechnung zur Abrechnung 2025 offen', when: 'Frist bis 31.12.2026 (in 30 Tagen)', action: { period: calendarPeriod(2025), focus } })
  // Nach der Frist nie „versäumt“: Es zählt, wann die Rechnung einging
  expect(row(o, '2027-01-10')).toMatchObject({ level: 'open', when: 'Frist am 31.12.2026 abgelaufen', detail: expect.stringMatching(/nicht zu vertreten.*drei Monaten/) })
  expect(row({ ...o, unsent: true }, '2027-01-10')).toMatchObject({ level: 'overdue', title: 'Nachberechnung zur Abrechnung 2025 versenden' })
  expect(row({ kind: 'objection', id: 'x', date: '2027-10-31', period: calendarPeriod(2025), label: '2025', sentAt: '2026-10-15', supplement: true }, '2027-01-10')).toMatchObject({ level: 'info', title: 'Einwendungsfrist der Mieter, Nachberechnung 2025', action: { focus } })
})

test('#1233: Frist der getrennten Heizkostenabrechnung, mit Sprung in ihre Abrechnung', () => {
  const item = { kind: 'settlement', id: 'settlement:heating:h1:2025-05', date: '2027-04-30', period: calendarPeriod(2026), label: '2025/2026', closed: false, heating: 'h1|2025-05' } as const
  const row = (over: object) => upcomingRows({ today: '2027-03-15', until: '2027-06-13', items: [{ ...item, ...over }] })[0]
  expect(row({})).toMatchObject({ level: 'open', title: 'Heizkostenabrechnung 2025/2026 versenden', when: 'Frist bis 30.04.2027 (in 46 Tagen)', action: { label: 'Zur Abrechnung', tab: 'abrechnung', period: '2026-01', focus: { kind: 'heatingSettlement', id: 'h1|2025-05' } } })
  expect(row({ closed: true })?.action).toMatchObject({ label: 'Als versendet markieren', focus: { kind: 'heatingDispatch', id: 'h1|2025-05', section: 'sentAt' } })
  const missing = row({ closed: true, missing: ['Berger'] })
  expect(missing?.title).toBe('Heizkostenabrechnung 2025/2026 an Berger versenden')
  expect(missing?.action).toMatchObject({ label: 'Versand eintragen', focus: { kind: 'heatingDispatch', id: 'h1|2025-05', section: 'dispatch' } })
  expect(row({ nonResidential: true })?.title).toBe('Heizkostenabrechnung 2025/2026 versenden')
})
