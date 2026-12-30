// Archivieren (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, Abschnitt 15; Rechtsgrundlagen
// 2026-12-05): Regeln ohne Server in shared/archive.ts. Der Schalter wirkt nur auf Erinnerungen nach dem Übergang und auf
// Auswahllisten; die Hinweise der Rückfrage nennen nur, was die Rechtsgrundlagen belegen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { archiveOpenItems, archiveQuestion, endsWithTransfer, privateSaleHint, spreadEndYears } from '../../shared/archive.ts'
import { spreadEndFor } from '../../shared/spread.ts'
import { upcomingDeadlines } from '../src/upcomingDeadlines.ts'
import type { UpcomingInput } from '../src/upcomingDeadlines.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder } from '../../shared/types.ts'

test('endsWithTransfer: nur was nach dem Übergang fällig ist, endet', () => {
  assert.equal(endsWithTransfer('2027-03-01', '2026-06-30'), true)
  assert.equal(endsWithTransfer('2026-06-30', '2026-06-30'), false)
  assert.equal(endsWithTransfer('2026-05-01', '2026-06-30'), false)
  assert.equal(endsWithTransfer('2027-03-01', null), false)
})

test('privateSaleHint: Kaufverträge maßgeblich, ohne Verkaufsvertrag mit Spielraum, nur bei „verkauft“', () => {
  const p = { purchaseContractOn: '2018-03-01', ownershipTransferOn: '2018-06-01' }
  const hint = privateSaleHint({ ...p, archiveReason: 'verkauft', archivedOn: '2028-04-30', saleContractOn: '2028-02-15' })
  assert.ok(hint)
  assert.deepEqual([hint.acquiredOn, hint.soldOn, hint.soldOnIsContract], ['2018-03-01', '2028-02-15', true])
  assert.match(hint.text, /§ 23 EStG/)
  assert.match(hint.text, /Steuerberat/)
  assert.match(hint.text, /selbst bewohnt/)
  assert.equal(privateSaleHint({ ...p, archiveReason: 'verkauft', archivedOn: '2028-04-30', saleContractOn: '2028-03-02' }), null)
  // Ohne Tag des Verkaufsvertrags misst der Übergang, mit zwölf Monaten Spielraum, und der Satz nennt die Verträge
  const without = privateSaleHint({ ...p, archiveReason: 'verkauft', archivedOn: '2029-01-31', saleContractOn: null })
  assert.ok(without)
  assert.equal(without.soldOnIsContract, false)
  assert.match(without.text, /Tage der beiden Kaufverträge/)
  assert.equal(privateSaleHint({ ...p, archiveReason: 'verkauft', archivedOn: '2029-03-02', saleContractOn: null }), null)
  // Ohne Kaufvertrag beim Erwerb zählt der Übergang damals (später, also eher zu oft als zu selten)
  assert.equal(privateSaleHint({ purchaseContractOn: null, ownershipTransferOn: '2018-06-01', archiveReason: 'verkauft', archivedOn: '2028-04-30', saleContractOn: '2028-05-15' })?.acquiredOn, '2018-06-01')
  assert.equal(privateSaleHint({ ...p, archiveReason: 'selbstgenutzt', archivedOn: '2020-01-01', saleContractOn: null }), null)
  assert.equal(privateSaleHint({ purchaseContractOn: null, ownershipTransferOn: null, archiveReason: 'verkauft', archivedOn: '2020-01-01', saleContractOn: null }), null)
})

test('privateSaleHint: Ausnahme genau nach § 23 Abs. 1 Satz 1 Nr. 1 Satz 3 EStG; nur der Übergang heißt nicht Kaufvertrag (Durchsicht)', () => {
  const hint = privateSaleHint({ purchaseContractOn: '2018-03-01', archiveReason: 'verkauft', archivedOn: '2026-06-30', saleContractOn: '2026-04-01' })
  assert.ok(hint)
  assert.match(hint.text, /zwischen Anschaffung und Verkauf ausschließlich/)
  assert.match(hint.text, /im Jahr des Verkaufs und in den beiden Jahren davor/)
  assert.match(hint.norm, /Satz 3/)
  const transferOnly = privateSaleHint({ ownershipTransferOn: '2018-03-01', archiveReason: 'verkauft', archivedOn: '2026-06-30', saleContractOn: '2026-04-01' })
  assert.ok(transferOnly)
  assert.doesNotMatch(transferOnly.text, /Kaufvertrag beim Erwerb 01\.03\.2018/)
  assert.match(transferOnly.text, /Übergang beim Erwerb 01\.03\.2018/)
  assert.match(transferOnly.text, /maßgeblich sind die Tage der beiden Kaufverträge/)
})

test('archiveOpenItems: offene Abrechnungen mit Frist, Kaution je laufendem Mietverhältnis, Belege, offene Posten', () => {
  const items = archiveOpenItems({
    openSettlements: [{ label: '2025', deadline: '2026-12-31' }],
    deposits: [{ tenancyId: 't1', tenantName: 'Schulz', balanceCents: 150000 }],
    inboxCount: 2,
    openClaims: [{ tenancyId: 't1', tenantName: 'Schulz', cents: 12000, label: 'Abrechnung 2025' }],
  })
  assert.deepEqual(items.map((i) => i.kind), ['settlement', 'deposit', 'inbox', 'claim'])
  assert.match(items[0]?.text ?? '', /Abrechnung 2025.*31\.12\.2026/)
  assert.match(items[1]?.text ?? '', /Schulz.*1\.500,00\s€/)
  assert.match(items[1]?.norm ?? '', /§ 566a BGB/)
  assert.match(items[2]?.text ?? '', /2 Belege/)
  assert.match(items[3]?.text ?? '', /^Offener Posten Schulz: 120,00\s€ Nachzahlung aus der Abrechnung 2025\.$/)
  assert.deepEqual(archiveOpenItems({ openSettlements: [], deposits: [], inboxCount: 0, openClaims: [] }), [])
})

test('archiveQuestion: kein Text nennt den Übergang als Wechsel des Vermieters; die Abrechnung abgelaufener Zeiträume mit Fundstelle', () => {
  const q = archiveQuestion({ archivedOn: '2026-06-30', archiveReason: 'verkauft', spreadOpen: true })
  const all = [...q.ends, ...q.ledger, ...q.tax, ...q.settlement].join(' ')
  assert.doesNotMatch(all, /neuer Vermieter ab|Vermieter ab dem|ab dem Übergang Vermieter/)
  assert.match(all, /Bis der Erwerber im Grundbuch steht, bleiben Sie Vermieter/)
  assert.match(all, /§ 566 Abs\. 1, § 873 Abs\. 1 BGB/)
  assert.match(q.settlement.join(' '), /VIII ZR 168\/03/)
  assert.match(q.settlement.join(' '), /Kaufvertrag/)
  assert.match(q.tax.join(' '), /§ 82b Abs\. 2 Satz 1 EStDV/)
  assert.match(q.tax.join(' '), /2026/)
  assert.doesNotMatch(archiveQuestion({ archivedOn: '2026-06-30', archiveReason: 'verkauft', spreadOpen: false }).tax.join(' '), /§ 82b/)
  // #1521: Beim Verkauf rechnet Mietfuchs den Rest von selbst, sonst nur ein Vorschlag; ein eingetragenes Jahr bleibt.
  // Ein Jahr nach dem Verkauf wirkt nicht (#1521)
  const later = archiveQuestion({ archivedOn: '2026-06-30', archiveReason: 'verkauft', spreadOpen: true, spreadRestYear: 2030 }).tax.join(' ')
  assert.match(later, /setzt den noch nicht abgesetzten Rest 2026 auf einmal ab.*Beim Objekt ist 2030 eingetragen; nach dem Verkauf wirkt dieses Jahr nicht\./)
  assert.doesNotMatch(later, /dabei bleibt es/)
  const spread = (archiveReason: 'verkauft' | 'uebertragen' | 'selbstgenutzt', spreadRestYear: number | null = null) => archiveQuestion({ archivedOn: '2026-06-30', archiveReason, spreadOpen: true, spreadRestYear }).tax.join(' ')
  assert.match(spread('verkauft'), /Mietfuchs setzt den noch nicht abgesetzten Rest 2026 auf einmal ab/)
  assert.match(spread('uebertragen'), /Schenkung.*Auslegung.*Den Rest zieht Mietfuchs nicht von selbst ab\. Vorschlag: 2026/)
  assert.match(spread('selbstgenutzt'), /in dem die Vermietung endet.*Vorschlag: 2026/)
  assert.match(spread('uebertragen', 2028), /dafür 2028 eingetragen, und dabei bleibt es/)
  assert.match(spread('verkauft', 2026), /dafür 2026 eingetragen, und dabei bleibt es/)
  // Ein älteres Jahr verdeckt den Verkauf nicht und wird nicht zum Überschreiben empfohlen.
  assert.match(spread('verkauft', 2024), /Rest 2026 auf einmal ab.*2024 eingetragen; das gilt weiter für alles, was bis dahin bezahlt war/)
  assert.match(spread('uebertragen', 2024), /Ersetzen Sie es nur, wenn damit keine Verteilung geendet hat/)
  assert.doesNotMatch(spread('uebertragen', 2024), /Vorschlag/)
  // Erst nach dem Übergang Bezahltes verteilt Mietfuchs nicht mehr, bei „verkauft“ und „übertragen“ von selbst
  const paid = (archiveReason: 'verkauft' | 'uebertragen' | 'selbstgenutzt', spreadOpen = false) => archiveQuestion({ archivedOn: '2025-06-30', archiveReason, spreadOpen, spreadPaidAfter: true }).tax.join(' ')
  for (const reason of ['verkauft', 'uebertragen'] as const) {
    assert.match(paid(reason), /Was erst nach 2025 bezahlt ist, verteilt Mietfuchs danach nicht mehr; es zählt ganz im Jahr der Zahlung\. Klären Sie mit Ihrem Steuerberater, ob es noch nachträgliche Werbungskosten sind/)
    assert.doesNotMatch(paid(reason), /nicht von selbst|§ 82b Abs\. 2/)
  }
  assert.match(paid('uebertragen', true), /Den Rest zieht Mietfuchs nicht von selbst ab\. Vorschlag: 2025.*Was erst nach 2025 bezahlt ist/)
  assert.doesNotMatch(paid('selbstgenutzt'), /Was erst nach/)
  // Wer die Vermietung vor dem Verkauf aufgab (Satz 2); Erbfall und überholte Richtlinie bei „übertragen“.
  assert.match(spread('verkauft'), /schon vor dem Verkauf nicht mehr vermieten, gilt das Jahr, in dem Sie die Vermietung aufgegeben haben/)
  assert.match(spread('uebertragen'), /IX R 31\/19.*Schenkung.*R 21\.1 Abs\. 6.*überholt/)
})

// #1161: Die Rückfrage sagt, was sich im Mietkonto ändert, mit denselben Monaten wie die Rechnung.
test('archiveQuestion: Mietkonto je Grund und Tag des Übergangs', () => {
  const ledger = (archivedOn: string, archiveReason: 'verkauft' | 'uebertragen' | 'selbstgenutzt' | 'sonstiges' = 'verkauft') => archiveQuestion({ archivedOn, archiveReason, spreadOpen: false }).ledger.join(' ')
  assert.match(ledger('2026-06-30'), /letzte Miete im Mietkonto ist die für Juni 2026\. Ab Juli 2026 steht nichts mehr offen/)
  assert.match(ledger('2026-06-30'), /Einen Auszug tragen Sie nicht ein/)
  assert.match(ledger('2026-06-30'), /bleiben Sie Vermieter.*Zahlt ein Mieter in dieser Zeit nicht, zeigt Mietfuchs das nicht mehr; klären Sie mit dem Erwerber, wer einfordert/)
  assert.doesNotMatch(ledger('2026-06-30'), /nach Tagen|Nießbrauch/)
  assert.match(ledger('2026-07-01'), /für Juni 2026\. Ab Juli 2026/)
  assert.match(ledger('2026-07-02'), /Die Miete für Juli 2026 zählt schon zum Erwerber/)
  assert.match(ledger('2026-07-15'), /für Juli 2026\. Ab August 2026.*nach Tagen \(§ 101 Nr\. 2 BGB\)/)
  assert.match(ledger('2025-12-31'), /für Dezember 2025\. Ab Januar 2026/)
  assert.match(ledger('2026-06-30', 'uebertragen'), /Nießbrauch.*§ 1030 Abs\. 1 BGB.*nicht/)
  assert.doesNotMatch(ledger('2026-07-15', 'uebertragen'), /§ 446|§ 101/)
  for (const reason of ['selbstgenutzt', 'sonstiges'] as const) assert.match(ledger('2026-06-30', reason), /^Am Mietkonto ändert sich nichts/)
  // K1: weitergegebene Miete in der Steuer, nur wenn ein anderer eintritt
  const tax = (archiveReason: 'verkauft' | 'selbstgenutzt') => archiveQuestion({ archivedOn: '2026-06-30', archiveReason, spreadOpen: false }).tax.join(' ')
  assert.match(tax('verkauft'), /zählt dort als Einnahme\. Geben Sie sie an den Erwerber weiter, klären Sie mit Ihrem Steuerberater/)
  assert.doesNotMatch(tax('selbstgenutzt'), /Erwerber/)
})

// Durchsicht #802, Befunde 2, 7 und 8: Auch die Punkte der Rückfrage nennen den Übergang nie als Wechsel des Vermieters
// (der ist die Eintragung im Grundbuch); Rückstand und laufende Mietverhältnisse nur mit belegter Fundstelle je Grund.
test('archiveOpenItems: kein Punkt nennt den Übergang als Wechsel; Sätze je Grund', () => {
  const facts = (reason: 'verkauft' | 'uebertragen' | 'selbstgenutzt' | 'sonstiges') => archiveOpenItems({
    openSettlements: [{ label: '2025', deadline: '2026-12-31' }],
    deposits: [{ tenancyId: 't1', tenantName: 'Schulz', balanceCents: 150000 }],
    inboxCount: 1,
    openClaims: [{ tenancyId: 't1', tenantName: 'Schulz', cents: 12000, label: 'Abrechnung 2025' }],
    transferOn: '2026-06-30',
    cut: '2026-06-30',
    reason,
    following: reason === 'verkauft' || reason === 'uebertragen' ? [{ tenancyId: 't2', tenantName: 'Neumann', unitName: 'OG', start: '2026-08-01' }] : [],
    installments: reason === 'verkauft' || reason === 'uebertragen' ? [{ tenancyId: 't1', tenantName: 'Schulz', from: '2026-07' }] : [],
    rentArrears: [{ tenancyId: 't1', tenantName: 'Schulz', cents: 65000, months: ['2026-05'] }],
  })
  for (const reason of ['verkauft', 'uebertragen', 'selbstgenutzt', 'sonstiges'] as const) {
    const items = facts(reason)
    for (const i of items) assert.doesNotMatch(i.text, /(?<!Eigentums)Wechsel/, `${reason}: ${i.text}`)
    assert.ok(items.some((i) => i.kind === 'rent'), reason)
  }
  const sold = facts('verkauft')
  const rent = sold.find((i) => i.kind === 'rent')
  assert.match(rent?.text ?? '', /^Schulz: 650,00\s€ \(Mai 2026\)$/)
  assert.match(rent?.lead?.norm ?? '', /VIII ZR 168\/03/)
  assert.match(rent?.lead?.text ?? '', /Was vor der Eintragung des Erwerbers im Grundbuch fällig war, fordern Sie selbst ein, soweit nicht abgetreten\./)
  const [gap] = archiveOpenItems({ openSettlements: [], deposits: [], inboxCount: 0, openClaims: [], reason: 'verkauft', rentArrears: [{ tenancyId: 't1', tenantName: 'Schulz', cents: 1, months: ['2025-10', '2025-12', '2026-01', '2026-02'] }] })
  assert.match(gap?.text ?? '', /\(Oktober 2025, Dezember 2025 bis Februar 2026\)$/)
  const plan = sold.find((i) => i.kind === 'installment')
  assert.match(plan?.text ?? '', /Ratenvereinbarung Schulz.*Juli 2026.*Löschen Sie sie/)
  const following = sold.find((i) => i.kind === 'tenancy' && i.tenancyId === 't2')
  assert.match(following?.text ?? '', /sofern der Kaufvertrag nichts anderes regelt/)
  assert.match(following?.norm ?? '', /§ 101 Nr\. 2/)
  const gift = facts('uebertragen')
  for (const i of gift) assert.doesNotMatch(i.text, /§ 446|§ 101|laut Ihrem Vertrag/, i.text)
  assert.doesNotMatch(gift.find((i) => i.kind === 'rent')?.lead?.norm ?? '', /§ 446|§ 101/)
  // K1: Nutzungen „in der Regel“ beim Erwerber
  assert.match(gift.find((i) => i.kind === 'tenancy' && i.tenancyId === 't2')?.text ?? '', /gebührt in der Regel dem Erwerber \(nach dem, was/)
  const giftRent = gift.find((i) => i.kind === 'rent')
  assert.doesNotMatch(giftRent?.lead?.text ?? '', /Kaufvertrag/)
  assert.match(giftRent?.lead?.text ?? '', /Was vor der Eintragung des Erwerbers im Grundbuch fällig war, fordern Sie selbst ein, soweit nicht abgetreten/)
  // Selbst genutzt und sonstiges: niemand tritt ein, ein neutraler Satz ohne Fundstelle
  for (const reason of ['selbstgenutzt', 'sonstiges'] as const) {
    const r = facts(reason).find((i) => i.kind === 'rent')
    assert.equal(r?.lead?.norm, null, reason)
    assert.doesNotMatch(r?.lead?.text ?? '', /Erwerber|Grundbuch|BGH/, reason)
    assert.match(r?.text ?? '', /650,00\s€/)
  }
  // Stichtag vor dem Übergang: gerechnet bis zum Stichtag, der Übergang dazu genannt
  const early = archiveOpenItems({ openSettlements: [], deposits: [], inboxCount: 0, openClaims: [], transferOn: '2026-12-31', cut: '2026-09-15', reason: 'verkauft', rentArrears: [{ tenancyId: 't1', tenantName: 'Schulz', cents: 65000, months: ['2025-12'] }] })
  assert.match(early[0]?.lead?.text ?? '', /bis zum 15\.09\.2026/)
  assert.match(early[0]?.text ?? '', /Dezember 2025/)
  assert.match(early[0]?.lead?.text ?? '', /31\.12\.2026/)
})

// Erinnerungen: Was nach dem Übergang fällig ist, entfällt; was davor fällig war und offen ist, bleibt. Fristen der
// Abrechnung richten sich nach den Daten, nie nach dem Schalter.
test('Demnächst fällig: Prüfpflicht nach dem Übergang entfällt, überfällige bleibt; Abrechnungsfrist bleibt', () => {
  const duty = (id: string, due: string) => ({
    id, equipmentId: 'e1', unitId: null, unitName: null, equipmentLabel: 'Heizung', kind: 'heating', dutyKey: 'heating.maintenance', title: 'Wartung', nextDue: due, latestDue: due, rank: 'due', responsible: 'landlord',
    applies: 'yes', lastDoneMissing: false,
  }) as unknown as DutyListItem
  const input: UpcomingInput = {
    rules: { startMonth: 1, changes: [] },
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [] }] as unknown as UpcomingInput['tenancies'],
    costPeriods: new Set(['2025-01']) as unknown as UpcomingInput['costPeriods'],
    costItems: [], booksFuel: () => false,
    closed: [],
    meters: [],
    readings: [],
    deposits: [],
    units: [{ id: 'u1', name: 'EG', areaM2: 60 }] as unknown as UpcomingInput['units'],
    state: null,
    rentIncreases: [],
    duties: [duty('alt', '2026-05-01'), duty('neu', '2026-09-01')],
    reminders: [{ id: 'r1', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dach', dueOn: '2026-09-15', repeatMonths: null, doneOn: null, note: null } as unknown as CustomReminder],
  }
  const today = '2026-07-15'
  const open = upcomingDeadlines(input, today)
  assert.ok(open.items.some((i) => i.kind === 'duty' && i.date === '2026-09-01'), JSON.stringify(open.items.map((i) => [i.kind, i.date])))
  const archived = upcomingDeadlines({ ...input, archivedOn: '2026-06-30' }, today)
  const kinds = archived.items.map((i) => `${i.kind}:${i.date}`)
  assert.ok(kinds.includes('duty:2026-05-01'), kinds.join(', '))
  assert.ok(!kinds.includes('duty:2026-09-01'), kinds.join(', '))
  assert.ok(!kinds.some((k) => k.startsWith('custom:')), kinds.join(', '))
  assert.deepEqual(archived.items.filter((i) => i.kind === 'settlement'), open.items.filter((i) => i.kind === 'settlement'))
})

test('spreadEndYears: eingetragenes Jahr und Verkauf, dazu das Jahr, ab dem das Objekt weg ist; je Position gilt das früheste ab ihrer Zahlung (#1521)', () => {
  const sold = { archivedOn: '2026-06-30', archiveReason: 'verkauft' as const }
  assert.deepEqual(spreadEndYears(sold), { years: [2026], gone: 2026 })
  assert.deepEqual(spreadEndYears({ ...sold, spreadRestYear: 2028 }), { years: [2028, 2026], gone: 2026 })
  assert.deepEqual([2024, 2026, 2027].map((y) => spreadEndFor(spreadEndYears({ ...sold, spreadRestYear: 2028 }), y)), [2026, 2026, 2027])
  assert.deepEqual([2024, 2025, 2026].map((y) => spreadEndFor(spreadEndYears({ ...sold, spreadRestYear: 2024 }), y)), [2024, 2026, 2026])
  assert.deepEqual(spreadEndYears({ ...sold, archiveReason: 'uebertragen' }), { years: [], gone: 2026 })
  const none = { years: [], gone: null }
  for (const archiveReason of ['selbstgenutzt', 'sonstiges', null] as const) assert.deepEqual(spreadEndYears({ archivedOn: '2026-06-30', archiveReason }), none)
  assert.deepEqual(spreadEndYears({ archiveReason: 'verkauft' }), none)
  assert.deepEqual(spreadEndYears({ archivedOn: 'gestern', archiveReason: 'verkauft' }), none)
  assert.deepEqual(spreadEndYears({}), none)
})
