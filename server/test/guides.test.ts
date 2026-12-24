// Anleitungen je Vermietungsart (#164). Wie beim Lexikon gilt: Jeder Begriff steht im Lexikon,
// jede Rechtsaussage nennt ihre Norm, und jedes Zahlenbeispiel ist nachgerechnet. Nachgerechnet
// wird hier nicht von Hand, sondern mit der Berechnung selbst: Jede Anleitung hat einen Fall, der
// ihr Beispiel durch `computeSettlement` oder `taxReport` schickt, und die Beträge müssen wörtlich
// im Beispieltext stehen. Ändert sich die Berechnung, wird der Text rot statt still falsch.
//
// Dazu ein Wächter über die Bedienangaben: Jeder Text in „…“ in den Schritten und in „Was
// Mietfuchs daraus macht“ muss so in der Oberfläche stehen. Eine umbenannte Schaltfläche fällt
// damit hier auf und nicht erst beim Leser.
//
// **Seine Grenze**: Er sucht im Quelltext (client/src und shared/, ohne Tests), nicht in der
// gerenderten Seite. Ein Zitat besteht, sobald der Wortlaut irgendwo im Quelltext steht, auch in
// einem Kommentar oder an einer anderen Stelle als der gemeinten; ob die Beschriftung auf der
// genannten Seite sitzt, prüft er nicht. Umgekehrt findet er keinen Text, den JSX zerlegt (ein
// <Term> mitten im Satz, ein `{year}` im Knopf); solche Stellen zitiert die Anleitung nicht. HTML-
// Entitäten im JSX-Text werden vor dem Vergleich aufgelöst (`&amp;` ist `&`).

import { loanYearShares } from '../../shared/loanShares.ts'
import { calendarPeriod, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { dutiesOf } from '../../shared/maintenance/duties.ts'
import { din14676Inspection, din14676Replacement } from '../../shared/law/maintenance.ts'
import { germanDate, onlyVersion } from '../../shared/law/register.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readCsv } from '../src/tableImport/csv.ts'
import { NO_DECISIONS, planReadingImport, READING_COLUMNS } from '../src/tableImport/readingImport.ts'
import { NO_TENANCY_DECISIONS, planTenancyImport, TENANCY_COLUMNS } from '../src/tableImport/tenancyImport.ts'
import { GLOSSARY } from '../../shared/glossary.ts'
import { GUIDES, GUIDE_PAGES, type GuideId } from '../../shared/guides.ts'
import { computeSettlement, taxReport } from '../src/calc.ts'
import { snapshotFor, snapshotOf, type SnapshotCostItem, type SnapshotHeatingPlant, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import type { ComputedSettlement } from '../src/calc.ts'
import type { Co2Statement } from '../../shared/types.ts'
import { splitByService } from '../src/serviceSplit.ts'
import os from 'node:os'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { readStock } from '../src/db/read.ts'
import { createEntity } from '../src/db/repository.ts'
import { createHeatingPlant } from '../src/db/heating.ts'
import { setUpSelf } from '../src/db/heatingSelf.ts'
import { CALENDAR_RULES } from '../../shared/period.ts'
import { CODE_LENGTH, MAX_DEVICES, MIN_PASSWORD, PAIRING_MINUTES, createSessions, formatCode, newSetupCode } from '../src/access.ts'
import { DEFAULT_PORTS } from '../src/instanceGuard.ts'
import { backupReminder, BACKUP_REMINDER_DAYS } from '../src/backupMark.ts'
import { PRIOR_KEEP, PRIOR_MAX_AGE_DAYS } from '../src/db/priorVersions.ts'
import { JOURNAL_KEEP_MONTHS } from '../src/db/journal.ts'
import { depositLimit, depositProblem, depositState } from '../../shared/deposit.ts'
import type { DepositEntry } from '../../shared/types.ts'
import { planRentIncrease } from '../src/rentIncrease.ts'
import { rentSenderWarning } from '../../shared/rentIncreaseLetter.ts'
import { fingerprintOf, type BankEntry } from '../src/bank/statement.ts'
import { planBankImport } from '../src/bank/importPlan.ts'
import { SAME_PAYMENT_DAYS, suggest, type MatchContext } from '../src/bank/match.ts'
import { exampled, visible } from '../testing/glossaryText.ts'
import { formatSerial } from '../../shared/documents.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'
import { equalRates } from '../../shared/installments.ts'
import { planStatus } from '../src/installments.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ids = Object.keys(GUIDES) as GuideId[]
// Anleitungen ohne bekannte Lücke (Systemprüfung): Die einzige Lücke von „CO₂-Kosten der Heizung aufteilen“ war das
// Blatt für den Messdienst, und das gibt es. Ausnahmen werden nur weniger; eine neue Anleitung nennt ihre Lücken.
const WITHOUT_GAPS: readonly GuideId[] = ['co2Costs']
// Geschlossene Issues, die einmal als „geplant in #N“ an einer Lücke standen. Kein Abruf bei GitHub: Die Liste wächst
// von Hand, wenn ein Issue einer Lücke geschlossen wird (beim Release, siehe CLAUDE.md „Geschlossen wird beim Release“).
const CLOSED_ISSUES: readonly number[] = [97, 99, 210, 218]

// ---------- Aufbau ----------

test('Anleitungen: die Vermietungsarten aus #164 und der Abrechnungszeitraum (#208), jede mit allen fünf Abschnitten', () => {
  assert.deepEqual(ids, ['firstSettlement', 'granny', 'multiFamily', 'condo', 'properties', 'garage', 'mixedUseHouse', 'vatShop', 'flatRate', 'meteringService', 'co2Costs', 'heatingSelf', 'tenantChange', 'periodMayApril', 'deposit', 'installments', 'rentIncrease', 'bankStatement', 'readingImport', 'tenancyImport', 'supplierInvoice', 'stockFuel', 'heatingRenewed', 'network', 'pairing', 'backup', 'smokeAlarms', 'tenantRequests', 'loans', 'archive'])
  const titles = ids.map((id) => GUIDES[id].title)
  assert.equal(new Set(titles).size, titles.length, 'doppelter Titel')
  for (const id of ids) {
    const g = GUIDES[id]
    assert.ok(g.title.trim() && g.applies.trim() && g.example.trim(), id)
    assert.ok(g.steps.length >= 3, `${id}: zu wenige Schritte`)
    assert.ok(g.result.length >= 2, `${id}: „Was Mietfuchs daraus macht“ zu knapp`)
    assert.ok(g.caveats.length >= 1, `${id}: „Worauf Sie achten müssen“ fehlt`)
    // Eine Anleitung ohne bekannte Lücke steht ausdrücklich in WITHOUT_GAPS; die Hilfe sagt es dann.
    assert.equal(g.gaps.length === 0, WITHOUT_GAPS.includes(id), `${id}: „Was Mietfuchs (noch) nicht kann“ fehlt, oder die Ausnahme ist überholt`)
    for (const x of g.gaps) assert.ok(x.text.trim(), `${id}: leere Lücke`)
    assert.match(g.example, /\d/, `${id}: Beispiel ohne Zahl`)
    for (const s of g.steps) assert.ok(s.text.trim(), `${id}: leerer Schritt`)
  }
})

test('Anleitungen: jeder genannte Begriff steht im Lexikon', () => {
  for (const id of ids) {
    const g = GUIDES[id]
    assert.ok(g.terms.length > 0, `${id} ohne Begriff`)
    for (const t of g.terms) assert.ok(Object.hasOwn(GLOSSARY, t), `${id}: unbekannter Begriff ${t}`)
  }
})

test('Anleitungen: jeder Sprung zeigt auf eine Seite der Navigation, und jede Anleitung springt', () => {
  // Die Kennungen sind dieselben wie die der Navigation (client/src/nav.ts prüft das beim
  // Übersetzen); hier nur, dass keine Anleitung ohne Sprung auskommt.
  for (const id of ids) {
    const pages = GUIDES[id].steps.flatMap((s) => (s.page ? [s.page] : []))
    assert.ok(pages.length >= 2, `${id}: zu wenige Sprünge`)
    for (const p of pages) assert.ok(GUIDE_PAGES.includes(p), `${id}: unbekannte Seite ${p}`)
  }
})

test('Anleitungen: Rechtliches nur mit Norm, und jede Norm nennt Paragraf, Artikel oder Aktenzeichen', () => {
  let withNorm = 0
  for (const id of ids) {
    for (const c of GUIDES[id].caveats) {
      if (c.norm === undefined) continue
      withNorm++
      // Verordnungen der EU zählen nach Artikeln (Art. 17 DSGVO), nicht nach Paragrafen.
      assert.match(c.norm, /§|Art\. \d+ |IX R \d+\/\d+|VIII ZR \d+\/\d+|VII ZR \d+\/\d+/, `${id}: Norm ohne Paragraf oder Artikel: ${c.norm}`)
    }
    // Kein Paragraf im Fließtext ohne Normangabe daneben: Wer ein Gesetz zitiert, nennt es.
    for (const c of GUIDES[id].caveats) {
      if (/§/.test(c.text)) assert.ok(c.norm, `${id}: Paragraf im Text, aber keine Norm: ${c.text}`)
    }
  }
  assert.ok(withNorm >= 8, `nur ${withNorm} belegte Rechtsaussagen`)
})

test('Anleitungen: offene Lücken verweisen auf ihr offenes Issue, darunter die Vorverteilung; geschlossene Issues nennt keine', () => {
  const issues = new Set(ids.flatMap((id) => GUIDES[id].gaps.flatMap((g) => (g.issue ? [g.issue] : []))))
  for (const n of [95]) assert.ok(issues.has(n), `#${n} fehlt`)
  // Systemprüfung: Die Hilfe zeigt „geplant in #N“. Diese Issues sind geschlossen (Stand 20.11.2026), geplant ist dort
  // nichts mehr: #218 (Vorerfassung: nur der Hinweis kam, die Lücke bleibt ohne Nummer), #210 (Blatt für den Messdienst,
  // ausgeliefert), #97 (CO₂ und Abgrenzung nach Gradtagen ausgeliefert, die Reste bleiben ohne Nummer), #99 (eigene
  // Heizkostenabrechnung, der Heizwert aus der Belegauswertung bleibt ohne Nummer). Wird ein weiteres Issue einer
  // Lücke geschlossen, kommt seine Nummer hier dazu; GitHub fragt dieser Test nicht.
  for (const n of CLOSED_ISSUES) assert.ok(!issues.has(n), `#${n} ist geschlossen und steht noch als „geplant in“ an einer Lücke`)
  // Was es gibt, ist keine Lücke: das Blatt „CO₂-Angaben für den Messdienst“ (Seite Heizkosten) und die Abgrenzung
  // einer Gas- oder Fernwärmerechnung nach Gradtagen (Anleitung supplierInvoice).
  for (const id of ids) {
    assert.doesNotMatch(JSON.stringify(GUIDES[id].gaps), /CO₂-Angaben für den Messdienst ausdrucken/, id)
    assert.doesNotMatch(JSON.stringify(GUIDES[id].gaps), /nach Gradtagen auf die Heizperiode abgrenzen; bis dahin weist Mietfuchs nur darauf hin/, id)
  }
  // Was offen bleibt, steht weiter da, nur ohne Nummer
  assert.ok(GUIDES.heatingSelf.gaps.some((x) => /Vorerfassung nach Gruppen/.test(x.text) && x.issue === undefined))
  assert.ok(GUIDES.supplierInvoice.gaps.some((x) => /gemeinsamer Gaszähler/.test(x.text) && x.issue === undefined))
  assert.ok(GUIDES.stockFuel.gaps.some((x) => /Heizwert laut Rechnung/.test(x.text) && x.issue === undefined))
  // Der Belegordner (#170) und das Übernehmen aus dem Vorjahr (#141) sind ausgeliefert und keine
  // Lücke mehr; das alte Wort „Belegarchiv“ kennt die Oberfläche nicht mehr.
  for (const n of [141, 170]) assert.ok(!issues.has(n), `#${n} ist keine Lücke mehr`)
  for (const id of ids) assert.doesNotMatch(JSON.stringify(GUIDES[id]), /Belegarchiv/, `${id} nennt das Belegarchiv`)
})

// #802: Den Ordner der Seite Belege gibt es nicht mehr, er ist die Ansicht „Nach Kostenart“ der Unterlagen.
test('Anleitungen und Lexikon nennen keinen Ordner der Seite Belege mehr', () => {
  const old = /Ordner (?:auf|der) (?:der )?Seite Belege|Seite Belege(?:,)? (?:im|Ansicht) „?Ordner/
  assert.doesNotMatch('Die Seite „Unterlagen“, Ansicht „Nach Kostenart“', old)
  assert.match('der Ordner auf der Seite Belege', old)
  for (const id of ids) assert.doesNotMatch(JSON.stringify(GUIDES[id]), old, id)
  for (const [id, term] of Object.entries(GLOSSARY)) assert.doesNotMatch(JSON.stringify(term), old, id)
})

// #802, PR 3: Die Seite „Belege“ heißt „Eingang“ (Entwurf Abschnitt 12, Schritt 3).
test('Anleitungen und Lexikon nennen die Seite Belege nicht mehr', () => {
  const old = /Seite „?Belege\b|unter „Belege“/
  assert.match('auf der Seite Belege', old)
  assert.doesNotMatch('auf der Seite „Eingang“, Belege für die Steuer', old)
  for (const id of ids) assert.doesNotMatch(JSON.stringify(GUIDES[id]), old, id)
  for (const [id, term] of Object.entries(GLOSSARY)) assert.doesNotMatch(JSON.stringify(term), old, id)
})

test('Anleitungen: Belege, Vorjahr und Steuer-ZIP stehen dort, wo man sie braucht', () => {
  const text = (id: GuideId) => JSON.stringify(GUIDES[id])
  // Mehrere Objekte: Der Ordner der Belege (#490, seit #802 Unterlagen „Nach Kostenart“) zeigt das gewählte Objekt.
  assert.match(text('properties'), /Seite „Unterlagen“ zeigt in der Ansicht „Nach Kostenart“/)
  assert.match(text('properties'), /„Belege aller Objekte zeigen“/)
  // Die Seiten Schnellerfassung und Belegordner gibt es seit #490 nicht mehr.
  for (const id of ids) assert.doesNotMatch(text(id), /Schnellerfassung|Belegordner|Posteingang/, `${id} nennt eine alte Seite`)
  // Wer jedes Jahr dieselben Positionen hat, übernimmt sie aus dem Vorjahr.
  for (const id of ['multiFamily', 'condo'] as const) assert.match(text(id), /Vorjahr/, `${id} ohne Übernahme aus dem Vorjahr`)
  // Belege kommen über den Eingang; die Steuer bekommt ihr ZIP aus dem Ordner. Der Sprung öffnet die richtige Ansicht.
  assert.ok(GUIDES.multiFamily.steps.some((s) => s.page === 'eingang' && s.text.includes('„Ohne Position“')), 'Eingang fehlt')
  assert.ok(GUIDES.granny.steps.some((s) => s.page === 'unterlagen' && s.text.includes('„🧾 Belege für die Steuer (ZIP)“')), 'Steuer-ZIP fehlt')
})

// ---------- Bedienangaben wörtlich ----------

function uiSources(): string {
  const files = (dir: string) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => fs.readFileSync(path.join(ROOT, dir, f), 'utf8'))
  return [...files('client/src'), ...files('shared').filter((s) => !s.includes('export const GUIDES'))].join('\n')
    .replaceAll('&amp;', '&')
}

test('Anleitungen: jede zitierte Beschriftung steht so in der Oberfläche', () => {
  const ui = uiSources()
  const missing: string[] = []
  for (const id of ids) {
    const g = GUIDES[id]
    for (const text of [...g.steps.map((s) => s.text), ...g.result]) {
      for (const m of text.matchAll(/„([^“]+)“/g)) {
        const quoted = m[1] ?? ''
        if (!ui.includes(quoted)) missing.push(`${id}: „${quoted}“`)
      }
    }
  }
  assert.deepEqual(missing, [])
})

// Ein Knopf, den ein Schritt nennt („Klicken Sie auf „…““, „mit „…““), muss als ganzer Text eines Bedienelements dastehen
// (#765, Nacharbeit). Der Test oben sucht nur eine Teilzeichenkette im ganzen Quelltext, Kommentare und Fenstertitel
// eingeschlossen: „Offene Monate als bezahlt erfassen“ stand im Kommentar und als Titel des Seitenfensters, der Knopf hieß
// „Monate als bezahlt erfassen …“, und niemand merkte es. Hier zählen nur ganze Zeichenketten und ganze Texte aus JSX
// außerhalb von Kommentaren, ohne die Werte von `title` (Überschrift eines Fensters, Tooltip); ein „…“ am Knopf darf fehlen.
function uiTexts(): Set<string> {
  const strip = (s: string) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
  const files = (dir: string) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => fs.readFileSync(path.join(ROOT, dir, f), 'utf8'))
  const src = [...files('client/src'), ...files('shared').filter((s) => !s.includes('export const GUIDES'))].map(strip).join('\n').replaceAll('&amp;', '&')
  const texts = new Set<string>()
  for (const m of src.matchAll(/(title(?:=|:\s*)\{?)?(['"`])((?:(?!\2)[^\\\n]|\\.)*)\2/g)) {
    if (!m[1]) for (const part of (m[3] ?? '').split(/\$\{[^}]*\}/)) texts.add(part.trim())
  }
  for (const m of src.matchAll(/>([^<>]*)</g)) {
    for (const part of (m[1] ?? '').replace(/\{' '\}/g, ' ').split(/\{[^{}]*\}/)) texts.add(part.replace(/\s+/g, ' ').replace(/^[}\s]+/, '').trim())
  }
  return texts
}

test('Anleitungen: ein genannter Knopf steht als ganzer Text eines Bedienelements da, nicht nur im Kommentar oder Fenstertitel', () => {
  const texts = uiTexts()
  // Die Prüfung selbst: Titel und Kommentare zählen nicht, ganze Texte schon
  assert.ok(texts.has('Monate als bezahlt erfassen …'))
  const missing: string[] = []
  for (const id of ids) {
    for (const s of GUIDES[id].steps) {
      for (const m of s.text.matchAll(/(?:auf|mit) „([^“]+)“/g)) {
        const q = m[1] ?? ''
        if (!texts.has(q) && !texts.has(`${q} …`)) missing.push(`${id}: ${m[0]}`)
      }
    }
  }
  assert.deepEqual(missing, [])
})

// ---------- Zahlenbeispiele, mit der Berechnung nachgerechnet ----------

const eur = (cents: number): string =>
  `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })} €`

const tenancy = (id: string, unitId: string, start = '2020-01-01', end: string | null = null, persons = 1, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const rented = (id: string, areaM2: number, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2, participates: true, ...over })
const own = (id: string, areaM2: number, selfPersons = 2): SnapshotUnit => ({ id, name: id, areaM2, participates: false, selfUsed: true, selfPersons })
const item = (id: string, over: Partial<SnapshotCostItem>): SnapshotCostItem => ({
  id, period: calendarPeriod(2025), category: 'Grundsteuer', description: id, amountCents: 100000, key: 'area', ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const settle = (s: SnapshotSource): ComputedSettlement => computeSettlement(snapshotOf(s, 2025))
const share = (r: ComputedSettlement, tenancyId: string, itemId: string): number => {
  const row = r.statements.find((st) => st.tenancyId === tenancyId)?.rows.find((x) => x.costItemId === itemId)
  if (!row) return assert.fail(`keine Zeile ${itemId} bei ${tenancyId}`)
  return row.shareCents
}
const landlordParts = (r: ComputedSettlement, itemId: string) =>
  r.landlord.rows.find((x) => x.costItemId === itemId)?.landlordParts ?? []
// Die Beträge stehen in dieser Reihenfolge im Beispiel.
const inOrder = (text: string, amounts: string[], id: string) => {
  let from = 0
  for (const a of amounts) {
    const at = text.indexOf(a, from)
    assert.ok(at >= 0, `${id}: „${a}“ fehlt im Beispiel (ab Stelle ${from}): ${text}`)
    from = at + a.length
  }
}

// Eine Gasheizung beim Messdienst und ihre CO₂-Angaben (Heizung PR 6).
const HP: SnapshotHeatingPlant = { id: 'hp', name: '', energy: 'gas', method: 'service', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null }
const co2Statement = (over: Partial<Co2Statement>): Co2Statement => ({
  heatingPeriodId: 'h', plantId: 'hp', period: calendarPeriod(2025), method: 'serviceDeducted', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null,
  serviceKgPerM2: null, serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null,
  serviceUsersTotalApprox: false, serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null,
  serviceFuelNetCents: null, reliefs: [], ...over,
})

const checks: Record<GuideId, () => void | Promise<void>> = {
  firstSettlement: () => {
    const pre = [{ from: '2025-01', monthlyCents: 6000 }]
    const r = settle(source({
      units: [rented('a', 60), rented('b', 80), rented('c', 100)],
      tenancies: [tenancy('ta', 'a', '2020-01-01', null, 1, { prepayments: pre }), tenancy('tb', 'b', '2020-01-01', null, 1, { prepayments: pre }), tenancy('tc', 'c', '2020-01-01', null, 1, { prepayments: pre })],
      costItems: [item('gs', { amountCents: 120000 }), item('vers', { category: 'Sach- und Haftpflichtversicherung', amountCents: 96000 })],
    }))
    const st = (id: string) => r.statements.find((s) => s.tenancyId === id) ?? assert.fail(`keine Abrechnung für ${id}`)
    assert.equal(st('ta').prepaymentCents, 72000)
    assert.equal(st('tb').balanceCents, 0)
    // Guthaben ist positiv, Nachzahlung negativ
    assert.ok(st('ta').balanceCents > 0 && st('tc').balanceCents < 0)
    inOrder(GUIDES.firstSettlement.example, [
      '60', '80', '100 m²', '240 m²', eur(120000), eur(share(r, 'ta', 'gs')), eur(share(r, 'tb', 'gs')), eur(share(r, 'tc', 'gs')),
      eur(96000), eur(share(r, 'ta', 'vers')), eur(share(r, 'tb', 'vers')), eur(share(r, 'tc', 'vers')),
      eur(6000), eur(st('ta').prepaymentCents), eur(st('ta').totalShareCents), eur(st('ta').balanceCents),
      eur(st('tb').totalShareCents), eur(st('tc').totalShareCents), eur(-st('tc').balanceCents),
    ], 'firstSettlement')
  },
  granny: () => {
    const src = source({
      units: [own('eigen', 120), rented('elw', 60)],
      tenancies: [tenancy('t', 'elw')],
      meters: [{ id: 'haus', unitId: null, type: 'kaltwasser' }, { id: 'zw', unitId: 'elw', type: 'kaltwasser' }],
      readings: [
        { meterId: 'haus', date: '2024-12-31', value: 1000 }, { meterId: 'haus', date: '2025-12-31', value: 1150 },
        { meterId: 'zw', date: '2024-12-31', value: 200 }, { meterId: 'zw', date: '2025-12-31', value: 250 },
      ],
      costItems: [
        item('gs', { amountCents: 90000 }),
        item('wasser', { category: 'Wasser/Abwasser', amountCents: 60000, key: 'meter', meterType: 'kaltwasser' }),
        item('dach', { category: 'Nicht umlagefähig', amountCents: 180000 }),
      ],
    })
    const r = settle(src)
    const tax = taxReport(snapshotOf(src, 2025)).expenses.items.find((x) => x.costItemId === 'dach')
    if (!tax) return assert.fail('Dachreparatur fehlt in der Steuerübersicht')
    assert.equal(1150 - 1000, 150)
    assert.equal(250 - 200, 50)
    inOrder(GUIDES.granny.example, [
      '120 m²', '60 m²', '180 m²', eur(90000), eur(share(r, 't', 'gs')), eur(90000 - share(r, 't', 'gs')),
      eur(60000), '150 m³', '50 m³', eur(share(r, 't', 'wasser')), eur(60000 - share(r, 't', 'wasser')),
      eur(180000), eur(tax.deductibleCents), eur(tax.privateCents),
    ], 'granny')
    assert.equal(r.selfUsedShareCents, 90000 - share(r, 't', 'gs') + 60000 - share(r, 't', 'wasser'))
  },
  multiFamily: () => {
    const r = settle(source({
      units: [rented('a', 50), rented('b', 70), own('c', 80)],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b')],
      costItems: [item('gs', { amountCents: 200000 })],
    }))
    inOrder(GUIDES.multiFamily.example, ['50', '70', '80 m²', eur(200000), eur(share(r, 'ta', 'gs')), eur(share(r, 'tb', 'gs')), eur(r.selfUsedShareCents)], 'multiFamily')
    // Ganz vermietet trägt der dritte Mieter, was sonst Eigenanteil wäre.
    const full = settle(source({
      units: [rented('a', 50), rented('b', 70), rented('c', 80)],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b'), tenancy('tc', 'c')],
      costItems: [item('gs', { amountCents: 200000 })],
    }))
    assert.equal(share(full, 'tc', 'gs'), r.selfUsedShareCents)
  },
  condo: () => {
    const r = settle(source({
      units: [rented('w', 72, { mea: 124 })],
      tenancies: [tenancy('tw', 'w')],
      costItems: [item('strom', { category: 'Beleuchtung/Allgemeinstrom', amountCents: 2976, key: 'external', externalBasis: { measure: 'mea', total: 10000, totalCents: 240000 } })],
    }))
    assert.equal(Math.round((240000 * 124) / 10000), 2976)
    assert.deepEqual(r.notices.map((n) => n.code), [], 'Betrag passt zu den Angaben der Gemeinschaft')
    inOrder(GUIDES.condo.example, [eur(240000), '124', '10.000 MEA', eur(2976), eur(share(r, 'tw', 'strom'))], 'condo')
    // Hausgeld: 300 € im Monat, davon 900 € im Jahr Rücklage (wie im Lexikon).
    inOrder(GUIDES.condo.example, [eur(30000), eur(360000), eur(90000), eur(270000)], 'condo')
    assert.equal(300 * 12 - 900, 2700)
  },
  properties: () => {
    // Vorverteilung von Hand, bis es #95 gibt: 1.500 € nach 300 und 200 m².
    assert.equal(150000 * 300 / 500, 90000)
    assert.equal(150000 * 200 / 500, 60000)
    inOrder(GUIDES.properties.example, [eur(150000), '300', '200 m²', eur(90000), eur(60000)], 'properties')
  },
  garage: () => {
    const r = settle(source({
      units: [rented('a', 70), rented('b', 50), rented('g', 0)],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b'), tenancy('tg', 'g', '2020-01-01', null, 0)],
      costItems: [
        item('gs', { amountCents: 120000 }),
        item('muell', { category: 'Müllabfuhr', amountCents: 60000, key: 'units' }),
        item('muell2', { category: 'Müllabfuhr', amountCents: 60000, key: 'units', participantUnitIds: ['a', 'b'] }),
      ],
    }))
    assert.equal(share(r, 'tg', 'gs'), 0)
    assert.equal(share(r, 'tg', 'muell'), share(r, 'ta', 'muell'), 'nach Wohneinheiten zählt die Garage mit')
    assert.ok(r.notices.some((n) => n.code === 'basis.unit-zero'), 'die Garage ergibt einen Hinweis')
    inOrder(GUIDES.garage.example, [
      '70', '50 m²', '0 m²', eur(120000), eur(share(r, 'ta', 'gs')), eur(share(r, 'tb', 'gs')),
      eur(60000), eur(share(r, 'tg', 'muell')), eur(share(r, 'ta', 'muell2')),
    ], 'garage')
  },
  // #697 Punkt 4: Laden als Einheit mit Fläche und 0 Personen, nach Personen nur die Wohnungen, eigene Position nur für den Laden
  mixedUseHouse: () => {
    const r = settle(source({
      units: [rented('a', 80), rented('b', 70), rented('laden', 50)],
      tenancies: [tenancy('ta', 'a', '2020-01-01', null, 2), tenancy('tb', 'b', '2020-01-01', null, 1), tenancy('tl', 'laden', '2020-01-01', null, 0)],
      costItems: [
        item('gs', { amountCents: 200000 }),
        item('muell', { category: 'Müllabfuhr', amountCents: 60000, key: 'persons', participantUnitIds: ['a', 'b'] }),
        item('behaelter', { category: 'Müllabfuhr', amountCents: 24000, key: 'area', participantUnitIds: ['laden'] }),
      ],
    }))
    const rowsOf = (res: ComputedSettlement, id: string) => res.statements.find((st) => st.tenancyId === id)?.rows ?? []
    assert.ok(!rowsOf(r, 'tl').some((x) => x.costItemId === 'muell' && x.shareCents !== 0), 'der Laden trägt von den Personenpositionen nichts')
    assert.ok(!rowsOf(r, 'ta').some((x) => x.costItemId === 'behaelter' && x.shareCents !== 0), 'die Wohnungen tragen den Behälter des Ladens nicht')
    assert.equal(share(r, 'tl', 'behaelter'), 24000)
    assert.ok(!r.notices.some((n) => n.code === 'basis.tenancy-no-persons'), 'ohne den Laden an den Personenpositionen keine Warnung zur Personenzahl')
    // Ist der Laden (Art Gewerbe, wie im ersten Schritt) mit 0 Personen beteiligt, trägt er nichts, und die Abrechnung
    // sagt das als Auskunft, nicht als Warnung (#880; so steht es im Schritt)
    const all = settle(source({
      units: [rented('a', 80), rented('laden', 50, { kind: 'gewerbe' })],
      tenancies: [tenancy('ta', 'a', '2020-01-01', null, 2), tenancy('tl', 'laden', '2020-01-01', null, 0)],
      costItems: [item('muell', { category: 'Müllabfuhr', amountCents: 60000, key: 'persons' })],
    }))
    assert.ok(all.notices.some((n) => n.code === 'basis.tenancy-nonresidential-no-persons' && n.level === 'hint'))
    assert.ok(!all.notices.some((n) => n.code === 'basis.tenancy-no-persons'))
    assert.ok(!rowsOf(all, 'tl').some((x) => x.costItemId === 'muell' && x.shareCents !== 0))
    inOrder(GUIDES.mixedUseHouse.example, [
      '80', '70 m²', '50 m²', '200 m²', eur(200000), eur(share(r, 'ta', 'gs')), eur(share(r, 'tb', 'gs')), eur(share(r, 'tl', 'gs')),
      eur(60000), '2', '1', eur(share(r, 'ta', 'muell')), eur(share(r, 'tb', 'muell')), eur(share(r, 'tl', 'behaelter')),
    ], 'mixedUseHouse')
  },
  // #316 (S1-9): Fall C1 der Goldens (Spezifikation 3): Laden mit Option neben zwei Wohnungen, Rechnung über die
  // Vorauszahlungen besteht, alle Vorauszahlungen gezahlt.
  vatShop: () => {
    const r = computeSettlement(snapshotOf(caseCOption(), VAT_CASE_YEAR))
    const st = r.statements.find((x) => x.tenancyId === 't-laden') ?? assert.fail('Laden fehlt')
    const c = st.charge ?? assert.fail('Laden ohne Rechnung')
    assert.equal(c.prepayment.invoiced, true)
    inOrder(GUIDES.vatShop.example, [
      '100 m²', '80', '70 m²', eur(st.totalShareCents), eur(c.assignedInputVatCents), eur(c.netCents), eur(c.outputVatCents), eur(c.costsCents),
      eur(c.prepayment.netCents), eur(c.prepayment.vatCents), eur(c.balance.grossCents), eur(c.balance.vatCents),
    ], 'vatShop')
  },
  flatRate: () => {
    const r = settle(source({
      units: [rented('a', 60), rented('b', 60)],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b', '2020-01-01', null, 1, { costModel: 'flatRate', flatRates: [{ from: '2020-01', monthlyCents: 5000 }] })],
      costItems: [item('gs', { amountCents: 120000 })],
    }))
    assert.deepEqual(r.statements.map((s) => s.tenancyId), ['ta'], 'mit Pauschale keine Abrechnung')
    assert.deepEqual(r.notSettled?.map((n) => n.tenancyId), ['tb'])
    const parts = landlordParts(r, 'gs')
    assert.deepEqual(parts.map((p) => p.reason), ['flatRate'])
    inOrder(GUIDES.flatRate.example, [eur(120000), eur(share(r, 'ta', 'gs')), eur(5000), eur(5000 * 12), eur(parts[0]?.cents ?? -1)], 'flatRate')
  },
  meteringService: () => {
    // Vorwegabzug (#209) mit der Karte „CO₂-Kosten“ (Heizung PR 6): Der Betrag ist, was bezahlt
    // wurde; Einzel- und Eigenbeträge stehen wie in der Abrechnung; den CO₂-Anteil des Vermieters
    // zerlegt Mietfuchs aus den CO₂-Angaben.
    const net = { ta: 120000, tb: 110000, c: 60000 }
    const co2 = 10000
    const sumNet = net.ta + net.tb + net.c
    const gross = sumNet + co2
    const src = source({
      units: [rented('a', 70), rented('b', 60), own('c', 90)],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b')],
      costItems: [item('heiz', {
        category: 'Heizung und Warmwasser', amountCents: gross, key: 'amounts', tenancyAmounts: { ta: net.ta, tb: net.tb }, selfAmounts: { c: net.c }, heatingPlantId: 'hp',
      })],
    })
    const snap = { ...snapshotOf(src, 2025), heatingPlants: [HP], co2Statements: [co2Statement({ serviceUsersTotalCents: sumNet, serviceLandlordCents: co2, serviceUnitsCount: 3 })] }
    const r = computeSettlement(snap)
    const tax = taxReport(snap).expenses.items.find((x) => x.costItemId === 'heiz')
    if (!tax) return assert.fail('Heizposition fehlt in der Steuerübersicht')
    assert.equal(share(r, 'ta', 'heiz'), net.ta)
    assert.equal(share(r, 'tb', 'heiz'), net.tb)
    assert.ok(!r.notices.some((n) => n.code === 'co2.sum-check'), 'die Probe geht auf')
    const ownCo2 = Math.round((co2 * net.c) / sumNet)
    assert.equal(r.selfUsedShareCents, net.c + ownCo2)
    assert.equal(tax.privateCents, net.c + ownCo2)
    const parts = landlordParts(r, 'heiz')
    assert.deepEqual(parts.map((p) => p.reason), ['selfUse', 'co2Share'])
    const co2Share = parts.find((p) => p.reason === 'co2Share')?.cents ?? -1
    assert.equal(co2Share, co2 - ownCo2)
    // Wer den Anteil seiner Wohnung zusätzlich in den Eigenbetrag schreibt (die frühere Anleitung)
    // oder nur die Summe der Nutzerbeträge als Betrag (#209), dem meldet es die Probe.
    const mit = (over: Partial<SnapshotCostItem>) => computeSettlement({ ...snap, costItems: snap.costItems.map((c) => ({ ...c, ...over })) })
    assert.ok(mit({ selfAmounts: { c: net.c + ownCo2 } }).notices.some((n) => n.code === 'co2.sum-check'), 'doppelt privat')
    assert.ok(mit({ amountCents: sumNet }).notices.some((n) => n.code === 'co2.sum-check'), 'netto statt bezahlt')
    inOrder(GUIDES.meteringService.example, [
      eur(net.ta), eur(net.tb), eur(net.c), eur(sumNet), eur(co2), eur(gross),
      eur(share(r, 'ta', 'heiz')), eur(share(r, 'tb', 'heiz')), eur(net.c), eur(sumNet), eur(co2), eur(gross),
      eur(ownCo2), eur(r.selfUsedShareCents), eur(co2Share),
    ], 'meteringService')
  },
  heatingSelf: async () => {
    // Zwei Wohnungen à 50 m², Fernwärme ohne zentrales Warmwasser, 70 % nach Verbrauch (Heizung PR 10).
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-guide-heating-'))
    const opened = await openFreshDatabase(dataDir)
    try {
      let n = 0
      await opened.write(async (db) => {
        for (const u of ['a', 'b']) {
          await createEntity(db, 'units', u, { propertyId: 'objekt-1', name: u.toUpperCase(), areaM2: 50, participates: true })
          await createEntity(db, 'tenancies', `t${u}`, { unitId: u, tenantName: `Mieter ${u.toUpperCase()}`, persons: 1, start: '2020-01-01' })
        }
        await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'districtHeating', method: 'manual' })
        await setUpSelf(db, 'hp', { period: '2025-01', heatConsumptionPct: 70, insulationRule: 'unknown', hotWater: 'none', capture: 'heatMeter' }, '2026-02-01', () => `gm-${++n}`)
      })
      const meters = (await opened.read(readStock)).meters
      await opened.write(async (db) => {
        for (const [u, kwh] of [['a', 4000], ['b', 6000]] as const) {
          const m = meters.find((x) => x.unitId === u && x.type === 'waerme') ?? assert.fail(`kein Wärmezähler ${u}`)
          await createEntity(db, 'readings', `${u}0`, { meterId: m.id, date: '2024-12-31', value: 0 })
          await createEntity(db, 'readings', `${u}1`, { meterId: m.id, date: '2025-12-31', value: kwh })
        }
        await createEntity(db, 'costItems', 'fw', {
          propertyId: 'objekt-1', period: '2025-01', category: 'Heizung und Warmwasser', description: 'Fernwärme', amountCents: 300000,
          key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'fuel', heatingTarget: 'heating',
        })
      })
      const p = periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail('kein Zeitraum')
      const r = computeSettlement(snapshotFor(await opened.read(readStock), 'objekt-1', p))
      assert.ok(!r.notices.some((x) => x.level === 'error'), r.notices.map((x) => x.code).join(', '))
      assert.deepEqual([share(r, 'ta', 'fw'), share(r, 'tb', 'fw')], [129000, 171000])
      inOrder(GUIDES.heatingSelf.example, [eur(300000), eur(90000), eur(45000), eur(210000), '4.000 kWh', eur(84000), eur(129000), '6.000 kWh', eur(171000)], 'heatingSelf')
    } finally {
      opened.close()
      fs.rmSync(dataDir, { recursive: true, force: true })
    }
  },
  co2Costs: () => {
    // Beispiel A (Techem-Muster, Entwurf 7.4).
    const betraege = { ta: 110327, tb: 95864, tc: 101485, td: 76875 }
    const S = 384551
    const L = 8750
    const src = source({
      units: ['a', 'b', 'c', 'd'].map((u) => rented(u, 50)),
      tenancies: ['a', 'b', 'c', 'd'].map((u) => tenancy(`t${u}`, u)),
      costItems: [item('heiz', { category: 'Heizung und Warmwasser', amountCents: S + L, key: 'amounts', tenancyAmounts: betraege, heatingPlantId: 'hp' })],
    })
    const snap = { ...snapshotOf(src, 2025), heatingPlants: [HP], co2Statements: [co2Statement({ serviceUsersTotalCents: S, serviceLandlordCents: L, serviceUnitsCount: 4 })] }
    const r = computeSettlement(snap)
    for (const [t, c] of Object.entries(betraege)) assert.equal(share(r, t, 'heiz'), c)
    assert.deepEqual(landlordParts(r, 'heiz'), [{ reason: 'co2Share', cents: L }])
    const tax = taxReport(snap).expenses.items.find((x) => x.costItemId === 'heiz')
    if (!tax) return assert.fail('Heizposition fehlt in der Steuerübersicht')
    assert.equal(tax.deductibleCents, S + L)
    inOrder(GUIDES.co2Costs.example, ['3.540,00 €', eur(L), eur(S), eur(S), eur(L), eur(S), eur(L), eur(S + L), eur(L), eur(S + L)], 'co2Costs')
    // Der zweite Weg der Anleitung (Durchsicht C1): ohne Abzugszeile ist der Betrag S, die Beträge
    // der Mieter stehen wie in der Abrechnung, und Mietfuchs zieht den Anteil mit eigener Zeile ab.
    const brutto = { ta: 112837, tb: 98045, tc: 103794, td: 78625 }
    const S2 = 393301
    const shown = { ...snapshotOf(source({ ...src, costItems: [item('heiz', { category: 'Heizung und Warmwasser', amountCents: S2, key: 'amounts', tenancyAmounts: brutto, heatingPlantId: 'hp' })] }), 2025),
      heatingPlants: [HP], co2Statements: [co2Statement({ method: 'serviceShown', serviceUsersTotalCents: S2, serviceLandlordCents: L, serviceUnitsCount: 4 })] }
    const r2 = computeSettlement(shown)
    assert.ok(!r2.notices.some((n) => n.code === 'co2.sum-check'), 'ohne Abzugszeile geht die Probe mit Betrag S auf')
    const abzug = r2.statements.flatMap((st) => st.rows.filter((row) => row.kind === 'co2Relief')).reduce((a, row) => a - row.shareCents, 0)
    assert.equal(abzug, L)
    const schritte = GUIDES.co2Costs.steps.map((x) => x.text)
    const frage = schritte.findIndex((t) => /Abzüglich CO₂-Kosten Vermieter/.test(t))
    const betrag = schritte.findIndex((t) => /Ohne diese Zeile ist der Betrag die Summe der Kosten aller Nutzer/.test(t))
    assert.ok(frage >= 0 && betrag > frage, 'erst die Frage nach der Abzugszeile, dann der Betrag je nach Antwort')
  },
  tenantChange: () => {
    const r = settle(source({
      units: [rented('a', 60), rented('b', 120)],
      tenancies: [tenancy('alt', 'a', '2020-01-01', '2025-03-31'), tenancy('neu', 'a', '2025-06-01'), tenancy('tb', 'b')],
      costItems: [item('gs', { amountCents: 180000 })],
    }))
    const vacancy = landlordParts(r, 'gs')
    assert.deepEqual(vacancy.map((p) => p.reason), ['vacancy'])
    // 01.01.–31.03. sind 90 Tage, April und Mai 61, 01.06.–31.12. 214; zusammen 365.
    assert.equal(90 + 61 + 214, 365)
    assert.equal(share(r, 'alt', 'gs') + (vacancy[0]?.cents ?? 0) + share(r, 'neu', 'gs'), 60000)
    inOrder(GUIDES.tenantChange.example, [
      '60', '180 m²', eur(180000), eur(60000), '90 Tage', eur(share(r, 'alt', 'gs')), '61 Tage', eur(vacancy[0]?.cents ?? -1),
      '214 Tage', eur(share(r, 'neu', 'gs')),
    ], 'tenantChange')
  },
  // Heizung PR 7 (Durchsicht von #233): die Gasrechnung über die Heizperiode hinaus als Lieferung.
  supplierInvoice: () => {
    const mai = { startMonth: 5, changes: [] }
    const quelle = {
      properties: [{ id: 'o', kind: 'mfh' as const, cableBuiltBeforeDec2021: null, periodRules: mai }],
      units: [{ ...rented('a', 60), propertyId: 'o' }, { ...rented('b', 40), propertyId: 'o' }],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b')],
      costItems: [{ ...item('gas', { category: HEATING_CATEGORY, amountCents: 650000, heatingPlantId: 'hp', fuelDeliveryId: 'd', period: periodKey('2025-05') }), propertyId: 'o' }],
      meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: [{ ...HP, method: 'manual' as const, propertyId: 'o' }],
      fuelDeliveries: [{
        id: 'd', plantId: 'hp', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-03-15', invoiceTo: '2026-03-14', unitId: null, amountCents: null,
        quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null, emissionsKg: null, co2CostCents: null, emissionFactor: null,
        gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null,
      }],
    }
    const at = (key: string) => computeSettlement(snapshotFor(quelle, 'o', periodOfKey(mai, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)))
    const h = at('2025-05')
    const h1 = at('2024-05')
    const mieter = (r: ComputedSettlement, id: string) => r.statements.find((st) => st.tenancyId === id)?.totalShareCents ?? 0
    assert.equal(mieter(h, 'ta') + mieter(h, 'tb') + mieter(h1, 'ta') + mieter(h1, 'tb'), 650000)
    inOrder(GUIDES.supplierInvoice.example, [
      '15.03.2025', '14.03.2026', eur(650000), '60', '40 m²', '848,71 ‰', eur(mieter(h, 'ta') + mieter(h, 'tb')), eur(mieter(h, 'ta')), eur(mieter(h, 'tb')),
      eur(mieter(h1, 'ta') + mieter(h1, 'tb')), eur(mieter(h1, 'ta')), eur(mieter(h1, 'tb')),
    ], 'supplierInvoice')
  },
  // Heizung PR 8 (Durchsicht von #237, I2): Heizöl mit Vorrat, zwei Lieferungen, nach Wohnfläche.
  stockFuel: () => {
    const lieferung = (id: string, deliveredAt: string, quantity: number, emissionsKg: number, co2CostCents: number) => ({
      id, plantId: 'hp', label: '', invoiceDate: deliveredAt, deliveredAt, invoiceFrom: null, invoiceTo: null, unitId: null, amountCents: null,
      quantity, quantityUnit: 'l' as const, energyKwh: null, gasBasis: null, heatingValue: null, emissionsKg, co2CostCents, emissionFactor: null,
      gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null,
    })
    const quelle = {
      properties: [{ id: 'o', kind: 'mfh' as const, cableBuiltBeforeDec2021: null }],
      units: [{ ...rented('a', 60), propertyId: 'o' }, { ...rented('b', 40), propertyId: 'o' }],
      tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b')],
      costItems: [
        { ...item('r1', { category: HEATING_CATEGORY, amountCents: 315000, heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: 'd1' }), propertyId: 'o' },
        { ...item('r2', { category: HEATING_CATEGORY, amountCents: 250000, heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: 'd2' }), propertyId: 'o' },
      ],
      meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: [{ ...HP, energy: 'oil' as const, method: 'manual' as const, propertyId: 'o' }],
      heatingPeriodRows: [{
        plantId: 'hp', period: calendarPeriod(2025), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l' as const, openingQuantity: 2000, openingCostCents: 190000,
        openingEmissionsKg: 5352.6, openingCo2Cents: 0, openingInvoicedBefore2023: true, openingAlreadySettled: false, closingQuantity: 1800, closingMeasuredOn: '2025-12-31',
      }],
      fuelDeliveries: [lieferung('d1', '2025-03-15', 3000, 8028.9, 52549), lieferung('d2', '2025-10-10', 2500, 6690.75, 43791)],
    }
    const r = computeSettlement(snapshotFor(quelle, 'o', periodOfKey({ startMonth: 1, changes: [] }, calendarPeriod(2025)) ?? assert.fail('kein Zeitraum')))
    const s = r.heating?.[0]?.stock ?? assert.fail('keine Bestandsrechnung')
    const heat = (id: string) => r.statements.find((st) => st.tenancyId === id)?.rows.filter((x) => x.category === HEATING_CATEGORY && x.kind !== 'co2Relief').reduce((a, x) => a + x.shareCents, 0) ?? -1
    inOrder(GUIDES.stockFuel.example, [
      '2.000 l', eur(s.opening.costCents ?? -1), '3.000 l', eur(315000), '2.500 l', eur(250000), '1.800 l', eur(s.closing.costCents ?? -1),
      eur(s.consumed.costCents ?? -1), eur(s.paidCents ?? -1), '60', '40 m²', eur(heat('ta')), eur(heat('tb')),
    ], 'stockFuel')
  },
  // Heizung PR 9 (Durchsicht von #238, Recht I6): Öl → Gas mit Restöl, dieselben Zahlen wie calc-kesseltausch.test.ts.
  heatingRenewed: () => {
    const units = ['a', 'b', 'c']
    const anlage = (over: Record<string, unknown>) => ({ ...HP, method: 'manual' as const, units: units.map((unitId) => ({ unitId, heatedAreaM2: null })), propertyId: 'o', ...over })
    const lieferung = (over: Record<string, unknown> & { id: string; plantId: string }) => ({
      label: '', invoiceDate: null, deliveredAt: null, invoiceFrom: null, invoiceTo: null, unitId: null, amountCents: null, quantity: null, quantityUnit: null,
      energyKwh: null, gasBasis: null, heatingValue: null, emissionsKg: null, co2CostCents: null, emissionFactor: null, gridFeeCents: null, bioCostCents: null,
      sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null, ...over,
    })
    const quelle = {
      properties: [{ id: 'o', kind: 'mfh' as const, cableBuiltBeforeDec2021: null }],
      units: units.map((u) => ({ ...rented(u, 100), propertyId: 'o' })),
      tenancies: units.map((u) => tenancy(`t${u}`, u)),
      costItems: [
        { ...item('oel', { category: HEATING_CATEGORY, amountCents: 315000, heatingPlantId: 'alt', heatingPart: 'fuel', fuelDeliveryId: 'd1' }), propertyId: 'o' },
        { ...item('gas', { category: HEATING_CATEGORY, amountCents: 150000, heatingPlantId: 'neu', heatingPart: 'fuel', fuelDeliveryId: 'd2' }), propertyId: 'o' },
      ],
      meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: [anlage({ id: 'alt', energy: 'oil', endsOn: '2025-06-30' }), anlage({ id: 'neu', energy: 'gas', replacesPlantId: 'alt' })],
      heatingPeriodRows: [{
        plantId: 'alt', period: calendarPeriod(2025), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l' as const, openingQuantity: 2000, openingCostCents: 190000,
        openingEmissionsKg: 5352.6, openingCo2Cents: 0, openingInvoicedBefore2023: true, openingAlreadySettled: false, closingQuantity: 500, closingMeasuredOn: '2025-06-30',
      }],
      fuelDeliveries: [
        lieferung({ id: 'd1', plantId: 'alt', deliveredAt: '2025-03-15', invoiceDate: '2025-03-15', quantity: 3000, quantityUnit: 'l', emissionsKg: 8028.9, co2CostCents: 52549 }),
        lieferung({ id: 'd2', plantId: 'neu', invoiceFrom: '2025-07-01', invoiceTo: '2025-12-31', emissionsKg: 3000, co2CostCents: 16500 }),
      ],
    }
    const r = computeSettlement(snapshotFor(quelle, 'o', periodOfKey({ startMonth: 1, changes: [] }, calendarPeriod(2025)) ?? assert.fail('kein Zeitraum')))
    const alt = r.heating?.find((h) => h.plantId === 'alt') ?? assert.fail('keine alte Anlage')
    const oel = r.statements.reduce((a, st) => a + st.rows.filter((x) => x.costItemId === 'oel' || x.costItemId.startsWith('stock:alt')).reduce((b, x) => b + x.shareCents, 0), 0)
    const kg = (alt.co2?.emissionsKg ?? -1).toLocaleString('de-DE', { maximumFractionDigits: 2 })
    inOrder(GUIDES.heatingRenewed.example, [
      '30.06.2025', '01.07.2025', '100 m²', '2.000 l', eur(alt.stock?.opening.costCents ?? -1), '3.000 l', eur(315000), '500 l', eur(alt.stock?.closing.costCents ?? -1),
      eur(oel), eur(150000), `${kg} kg`, `${(alt.co2?.kgPerM2 ?? -1).toLocaleString('de-DE')} kg je m²`, `${alt.co2?.stage?.landlordPercent ?? -1} %`,
    ], 'heatingRenewed')
  },
  // #208: die Aufteilung der Grundsteuer nach Tagen, mit derselben Funktion wie beim Speichern.
  periodMayApril: () => {
    const parts = splitByService({ startMonth: 1, changes: ['2025-05'] }, { id: 'g', description: 'Grundsteuer 2025', amountCents: 48000, serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })
    assert.deepEqual(parts.map((p) => p.amountCents), [15781, 32219])
    inOrder(GUIDES.periodMayApril.example, ['01.01.', '30.04.2025', '30.04.2026', eur(48000), eur(15781), eur(32219)], 'periodMayApril')
  },
  // #228: Höchstgrenze, Stand nach Raten, Zinsen und Verrechnung mit den Funktionen von Server und Oberfläche
  // (shared/deposit.ts); auszuzahlen bleibt der Stand minus Einbehalt, wie in client/src/depositSettlement.ts.
  deposit: () => {
    const limit = depositLimit({ start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 80000 }], costModel: 'settlement', heatingModel: 'settlement' })
    if (limit === null) return assert.fail('keine Höchstgrenze')
    const t = { depositCents: limit }
    const e = (id: string, date: string, kind: DepositEntry['kind'], amountCents: number, purpose?: DepositEntry['purpose']): DepositEntry =>
      ({ id, tenancyId: 't', date, kind, amountCents, ...(purpose ? { purpose } : {}) })
    const two = [e('r1', '2025-01-01', 'received', 80000), e('r2', '2025-02-01', 'received', 80000)]
    const afterTwo = depositState(t, two)
    assert.equal(afterTwo.status, 'teilweise')
    const all = [...two, e('r3', '2025-03-01', 'received', 80000), e('z', '2025-12-31', 'interest', 1820)]
    const full = depositState(t, all)
    assert.equal(full.status, 'erhalten')
    const settled = [...all, e('v', '2026-07-15', 'applied', 45000, 'rent')]
    const after = depositState(t, settled)
    assert.equal(depositProblem(settled), null)
    const hold = 30000
    const payout = Math.max(0, after.balanceCents) - Math.min(hold, Math.max(0, after.balanceCents))
    inOrder(GUIDES.deposit.example, [eur(80000), eur(limit), eur(80000), eur(afterTwo.balanceCents), eur(1820), eur(full.balanceCents), eur(45000), eur(after.balanceCents), eur(hold), eur(payout)], 'deposit')
    assert.equal(payout, 166820)
  },
  // #191: Höchstbetrag, Kappungsgrenze und Fristen mit der Rechnung des Servers (rentIncrease.ts), der Zugang an einem
  // Tag, dessen Zustimmungsfrist an einem Werktag endet (sonst nennte die Rechnung zwei Enden, § 193 BGB).
  // #988: der Vorschlag gleicher Raten (Rest-Cent auf der letzten) und der Stand nach der ersten Rate, mit den Funktionen von
  // Oberfläche (shared/installments.ts) und Server (installments.ts).
  installments: () => {
    const rates = equalRates(35000, 3, '2027-02-01')
    assert.deepEqual(rates.map((r) => r.dueOn), ['2027-02-01', '2027-03-01', '2027-04-01'])
    const first = rates[0] ?? assert.fail('keine Rate')
    const status = planStatus({ rates, totalCents: 35000, acceleration: false }, first.cents, '2027-03-10')
    inOrder(GUIDES.installments.example, [eur(35000), ...rates.map((r) => eur(r.cents)), eur(status.overdueCents), eur(status.openCents)], 'installments')
    assert.equal(status.overdueCents, 11666)
  },
  rentIncrease: () => {
    const plan = planRentIncrease({
      today: '2026-10-15',
      tenancy: { id: 't', start: '2020-01-01', end: null, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], rentKind: 'free', rentIncreaseExcluded: false },
      unit: { areaM2: 60 },
      property: { rentCapReduced: false, state: 'BY' },
      request: { kind: 'comparison', receivedOn: '2026-10-15', allStepsEntered: true, residential: true, noThirdPartyFunds: true, comparisonCentsPerM2: 1100 },
    })
    assert.equal(plan.state, 'possible', plan.reasons.join(' '))
    if (!plan.cap || !plan.comparison || !plan.consent || plan.newCents === null || plan.effectiveFrom === null) return assert.fail('Rechnung unvollständig')
    assert.equal(plan.consent.consentEnd, plan.consent.consentEndOnWorkday, 'das Beispiel soll ohne § 193 BGB auskommen')
    assert.equal(plan.newCents, Math.min(plan.cap.limitCents, plan.comparison.rentCents))
    assert.equal(plan.effectiveFrom, '2027-01')
    inOrder(GUIDES.rentIncrease.example, [
      eur(50000), '60 m²', eur(1100), eur(plan.comparison.rentCents), `${plan.cap.percent} %`, eur(plan.cap.baseCents), eur(plan.cap.limitCents),
      '15.10.2026', plan.consent.consentEnd.split('-').reverse().join('.'), 'Januar 2027', eur(plan.newCents),
    ], 'rentIncrease')
    const all = JSON.stringify(GUIDES.rentIncrease)
    // Was die Anleitung zum Absender sagt, ist die Warnung der Oberfläche: kein Verbot, und beide Auswege.
    assert.ok(rentSenderWarning('', false), 'ohne Namen eine Warnung')
    assert.equal(rentSenderWarning('', true), null, 'mit Briefpapier nicht')
    const sender = [...GUIDES.rentIncrease.steps.map((x) => x.text), ...GUIDES.rentIncrease.caveats.map((x) => x.text)].filter((x) => /Name des Vermieters|Namen des Vermieters/.test(x)).join(' ')
    assert.match(sender, /warnt/)
    assert.match(sender, /von Hand/)
    assert.doesNotMatch(all, /legt Mietfuchs (ohne Namen des Vermieters )?kein Schreiben an|Ohne ihn legt Mietfuchs kein Schreiben an/)
    assert.match(GUIDES.rentIncrease.example, /für Ihre Gemeinde/)
    assert.doesNotMatch(all, /Verordnung der Gemeinde/, 'die Verordnung erlässt die Landesregierung (§ 558 Abs. 3 Satz 3 BGB)')
    assert.match(all, /Schweigen ist keine Zustimmung/)
    assert.doesNotMatch(all, /sollten Sie klagen|klagen Sie|empfehlen/i, 'kein Rat zur Klage')
    assert.match(GUIDES.rentIncrease.caveats.map((c) => c.text).join(' '), /Auslegung/)
  },
  // #188: derselbe Tag auf einem Mischkonto durch den Plan des Imports (Tagessumme, gespeicherte Umsätze) und die
  // Vorschläge durch match.ts (grün über IBAN und Soll, kein Vorschlag bei zwei laufenden Mietverhältnissen).
  bankStatement: () => {
    const OWN = 'DE89370400440532013000'
    const A = 'DE02120300000000202051'
    const B = 'DE44500105175407324931'
    const SHOP = 'DE75512108001245126199'
    const entry = (amountCents: number, iban: string, name: string): BankEntry => {
      const base = {
        bookingDate: '2025-06-02', valueDate: '2025-06-02', amountCents, counterpartyName: name, counterpartyIban: iban, ultimatePartyName: null,
        purpose: name, bankReference: null, endToEndId: null, reversal: false, bookingDateEstimated: false, batch: null,
      }
      return { ...base, fingerprint: fingerprintOf(base) }
    }
    const entries = [entry(83000, A, 'Mieter A'), entry(100000, B, 'Mieter B'), entry(-4999, SHOP, 'Buchhandlung')]
    const sum = entries.reduce((a, x) => a + x.amountCents, 0)
    let n = 0
    const plan = planBankImport(
      { statements: [{ format: 'camt.053', statementId: null, accountIban: OWN, accountOtherId: null, createdAt: null, fromWholeDay: true, fromDate: '2025-06-02', toDate: '2025-06-02', openingBalanceCents: 100000, closingBalanceCents: 100000 + sum, entries }], problems: [], pendingSkipped: 0 },
      {
        accounts: [{ id: 'konto', iban: OWN, otherId: null, label: 'Girokonto', kind: 'mixed', rentalConfirmedAt: null }], imports: [], days: [], transactions: [], links: [], payers: [],
        tenancyIbans: [{ tenancyId: 'a', iban: A }, { tenancyId: 'wohnung', iban: B }, { tenancyId: 'stellplatz', iban: B }], ownIbans: [],
      },
      [], { sha256: 'sha', name: 'auszug.xml' }, () => `id-${++n}`, '2025-07-01T08:00:00Z',
    )
    const [day] = plan.writes.days
    if (!day) return assert.fail('kein Tag')
    assert.equal(plan.writes.transactions.length, 2)
    assert.ok(plan.writes.transactions.every((x) => x.amountCents > 0), 'der Einkauf steht einzeln da')
    const ctx: MatchContext = {
      tenancies: [{ id: 'a', iban: A, start: '2025-01-01', end: null }, { id: 'wohnung', iban: B, start: '2025-01-01', end: null }, { id: 'stellplatz', iban: B, start: '2025-01-01', end: null }],
      payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(),
      monthlySollCents: (id) => (id === 'a' ? 65000 + 18000 : null),
    }
    const txA = plan.writes.transactions.find((x) => x.counterpartyIban === A) ?? assert.fail('Eingang A fehlt')
    const txB = plan.writes.transactions.find((x) => x.counterpartyIban === B) ?? assert.fail('Eingang B fehlt')
    assert.equal(suggest(txA, ctx)?.light, 'green')
    assert.equal(suggest(txB, ctx), null)
    assert.equal(SAME_PAYMENT_DAYS, 7)
    assert.match(GUIDES.bankStatement.result.join(' '), /höchstens sieben Tage/)
    inOrder(GUIDES.bankStatement.example, [eur(65000), eur(18000), eur(83000), '02.06.2025', eur(83000), eur(txB.amountCents), eur(4999),
      `${day.entryCount} Umsätze`, eur(day.creditCents), eur(day.debitCents), eur(txA.amountCents), eur(txB.amountCents), eur(90000), eur(10000)], 'bankStatement')
    assert.equal(90000 + 10000, txB.amountCents)
  },
  // #528: Mindestlänge, Länge des Codes und die Dauer einer Sitzung aus dem Kern der Anmeldung (server/src/access.ts)
  network: () => {
    const example = 'tisch-garten-wolke-ofen'
    assert.ok([...example].length >= MIN_PASSWORD)
    const code = formatCode(newSetupCode())
    assert.equal(code.replaceAll('-', '').length, CODE_LENGTH)
    assert.equal(code.split('-').length, 3)
    // 30 Minuten ohne Aktivität: kurz davor gilt sie noch, danach nicht mehr
    let at = 0
    const sessions = createSessions({ now: () => at })
    const idle = sessions.create()
    at = 30 * 60_000 - 1
    assert.equal(sessions.check(idle), true)
    at += 30 * 60_000
    assert.equal(sessions.check(idle), false)
    // höchstens 8 Stunden, auch bei Aktivität
    at = 0
    const busy = sessions.create()
    for (at = 20 * 60_000; at < 8 * 60 * 60_000; at += 20 * 60_000) assert.equal(sessions.check(busy), true, `nach ${at / 60_000} Minuten`)
    at = 8 * 60 * 60_000
    assert.equal(sessions.check(busy), false)
    inOrder(GUIDES.network.example, [`${[...example].length} Zeichen`, String(MIN_PASSWORD), `${CODE_LENGTH} Zeichen`, '30 Minuten', '8 Stunden'], 'network')
    inOrder(GLOSSARY.signIn.example, [String(MIN_PASSWORD), `${[...example].length} Zeichen`, '30 Minuten', '8 Stunden'], 'signIn')
    inOrder(GLOSSARY.setupCode.example, [`${CODE_LENGTH} Zeichen`], 'setupCode')
  },
  // #528, Schritt 2: Code, Gültigkeit, Port ohne Angabe und die Zahl der Fenster aus dem Kern (server/src/access.ts)
  pairing: () => {
    const code = formatCode(newSetupCode())
    assert.equal(code.split('-').length, 3)
    inOrder(GUIDES.pairing.example, [`${CODE_LENGTH} Zeichen`, `${PAIRING_MINUTES} Minuten`, String(DEFAULT_PORTS[0]), `${MAX_DEVICES} Programmfenster`], 'pairing')
    inOrder(GLOSSARY.pairingCode.example, [`${PAIRING_MINUTES} Minuten`, String(DEFAULT_PORTS[0])], 'pairingCode')
  },
  // #695: das Beispiel mit dem Plan des Einlesens nachgerechnet: eine Zeile neu, eine doppelt, eine Rückfrage, eine Wahl.
  readingImport: async () => {
    const read = readCsv(Buffer.from('Zählernummer;Zähler;Wohnung;Datum;Stand\n4711;;;31.12.2025;142,5\n4711;;;31.12.2025;142,5\n4711;;;30.06.2025;90\n;Wasseruhr Keller;;31.12.2025;12\n'))
    if ('problem' in read) assert.fail(read.problem)
    const plan = await planReadingImport(read.table, {
      units: [{ id: 'u', name: 'EG' }],
      meters: [{ id: 'm', name: 'Kaltwasser', unitId: 'u', type: 'kaltwasser', unit: 'm³', meterNumber: '4711' }],
      readings: [{ meterId: 'm', date: '2024-12-31', value: 100 }],
    }, NO_DECISIONS, { today: '2026-01-15', closedAt: () => null, heatingClosedAt: () => null, refusal: async () => null })
    assert.deepEqual(plan.rows.map((r) => r.status), ['new', 'duplicate', 'question', 'choose'])
    assert.match(plan.rows[2]?.message ?? '', /Der Stand 90 m³ liegt unter dem vorigen Stand 100 m³/)
    const s = plan.summary
    inOrder(GUIDES.readingImport.example, ['4711', '100 m³', `${s.total} Zeilen`, '142,5', '90', `${s.write} Zeile wird eingelesen`, `${s.duplicates} Zeile ist schon`, `${s.unconfirmed} Zeile hat eine Rückfrage`, '90 m³', '100 m³', `${s.open} Zeile wählen Sie den Zähler`], 'readingImport')
    inOrder(GLOSSARY.readingImport.example, [`${s.total} Zeilen`, '100 m³', '142,5', '90'], 'readingImport (Lexikon)')
    assert.match(GUIDES.readingImport.steps.map((x) => x.text).join(' '), new RegExp(READING_COLUMNS.join(', ').replace(', Stand', ' und Stand')))
  },
  // #695, zweite Stufe: das Beispiel mit dem Plan nachgerechnet: zwei Zeilen ein Mietverhältnis mit Staffel, eine
  // unbekannte Wohnung, ein Auszug vor dem Einzug.
  tenancyImport: async () => {
    const read = readCsv(Buffer.from('Wohnung;Mieter;Einzug;Auszug;Personen;Kaltmiete;Vorauszahlung;Gilt ab\n' +
      'EG links;Familie Müller;01.03.2024;;2;650,00;180,00;\nEG links;Familie Müller;01.03.2024;;;;200,00;01.01.2025\n' +
      'Dachgeschoss;Herr Lang;01.05.2024;;1;;;\nEG links;Frau Kurz;01.03.2024;31.12.2023;1;;;\n'))
    if ('problem' in read) assert.fail(read.problem)
    const plan = await planTenancyImport(read.table, { units: [{ id: 'u', name: 'EG links' }], tenancies: [] }, NO_TENANCY_DECISIONS, { closedAt: () => null, heatingClosedAt: () => null, separateHeatingAt: () => null, refusal: async () => null })
    assert.deepEqual(plan.entries.map((e) => e.status), ['new', 'choose', 'rejected'])
    assert.match(plan.entries[2]?.message ?? '', /Auszug \(31\.12\.2023\) liegt vor dem Einzug/)
    assert.deepEqual(plan.writes[0]?.prepayments, [{ from: '2024-03', monthlyCents: 18000 }, { from: '2025-01', monthlyCents: 20000 }])
    const s = plan.summary
    inOrder(GUIDES.tenancyImport.example, [`${plan.rows} Zeilen`, '01.03.2024', '2 Personen', '650,00 €', '180,00 €', '200,00 €', '01.01.2025', '31.12.2023', '01.03.2024',
      `${s.total} Mietverhältnisse`, `${s.write} wird angelegt`, '180,00 €', '01.2025', '200,00 €', `für ${s.open} wählen Sie die Wohnung`, `${s.rejected} wird abgelehnt`], 'tenancyImport')
    inOrder(GLOSSARY.tenancyImport.example, ['01.03.2024', '180,00 €', '200,00 €', '01.01.2025', '1 Mietverhältnis', '180,00 € ab 03.2024', '200,00 € ab 01.2025'], 'tenancyImport (Lexikon)')
    assert.match(GUIDES.tenancyImport.steps.map((x) => x.text).join(' '), new RegExp(TENANCY_COLUMNS.join(', ').replace(', Gilt ab', ' und Gilt ab')))
  },
  // Datensicherung: Spanne der Erinnerung (backupMark.ts), Takt und Zahl der Vorversionen (priorVersions.ts) und die
  // Aufbewahrung des Verlaufs (journal.ts); dazu, dass genau an der Grenze noch nicht erinnert wird.
  backup: () => {
    const now = new Date('2026-11-20T12:00:00Z')
    const ago = (days: number): string => new Date(now.getTime() - days * 86_400_000).toISOString()
    assert.equal(backupReminder({ hasStock: true, lastAt: ago(BACKUP_REMINDER_DAYS), latestClosedAt: null, now }), null)
    assert.equal(backupReminder({ hasStock: true, lastAt: ago(BACKUP_REMINDER_DAYS + 1), latestClosedAt: null, now }), 'old')
    assert.equal(backupReminder({ hasStock: true, lastAt: ago(1), latestClosedAt: ago(0), now }), 'closed')
    inOrder(GUIDES.backup.example, [`${BACKUP_REMINDER_DAYS} Tage`, `${PRIOR_MAX_AGE_DAYS} Tage`, `${PRIOR_KEEP} jüngsten`, `${JOURNAL_KEEP_MONTHS} Monate`], 'backup')
    inOrder(exampled(GLOSSARY.backup), [`${BACKUP_REMINDER_DAYS} Tage`], 'backup (Lexikon)')
    // Was nicht im Backup steht, nennen Anleitung und Begriff gleich
    for (const text of [GUIDES.backup.caveats.map((c) => c.text).join(' '), visible(GLOSSARY.backup)]) {
      for (const part of ['API-Schlüssel', 'Passwort der Anmeldung', 'Zertifikat', 'automatischen Sicherungen']) assert.ok(text.includes(part), `${part} fehlt`)
    }
  },
  // Rauchwarnmelder (#801, Praxisrunde A): Termine aus `dutiesOf` mit dem Abstand aus dem Register, Austausch aus dem
  // Register, der Anteil je Wohnung aus der Berechnung mit dem Schlüssel nach Anzahl der Geräte.
  smokeAlarms: () => {
    const units = ['a', 'b', 'c', 'd', 'e', 'f']
    const eq = { id: 'e1', propertyId: 'p', unitId: 'a', kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity: 2, installedOn: '2020' }
    const d = dutiesOf(eq, { property: { kind: 'mfh', state: null }, unitCount: 6, done: { 'smokeAlarm.inspection': { on: '2026-01-15' } }, settings: {} })
      .find((x) => x.dutyKey === 'smokeAlarm.inspection') ?? assert.fail('keine Wartung')
    const insp = onlyVersion(din14676Inspection).value
    const repl = onlyVersion(din14676Replacement).value
    const src = {
      properties: [{ id: 'p', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
      units: units.map((u) => ({ id: u, propertyId: 'p', name: u, areaM2: 50, participates: true })),
      tenancies: units.map((u) => tenancy(`t${u}`, u)),
      costItems: [{ id: 'w', propertyId: 'p', period: calendarPeriod(2025), category: 'Sonstige Betriebskosten', description: 'Wartung', amountCents: 7500, key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: units.map((u) => `t${u}`), namedTenancyIds: units.map((u) => `t${u}`) }],
      meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [],
      equipment: units.map((u, i) => ({ ...eq, id: `e${i}`, unitId: u, removedOn: null, ownership: null, responsible: null, installedOn: '2018' })),
    } as Parameters<typeof snapshotFor>[0]
    const r = computeSettlement(snapshotFor(src, 'p', calendarYearPeriod(2025)))
    inOrder(GUIDES.smokeAlarms.example, ['2 Meldern', '15.01.2026', `${insp.months} Monaten`, germanDate(d.nextDue ?? ''), `${insp.months + insp.graceMonths} Monaten`,
      germanDate(d.latestDue ?? ''), '75,00 €', '2 von 12', eur(share(r, 'ta', 'w')), `${repl.years} Jahren`], 'smokeAlarms')
    assert.deepEqual(units.map((u) => share(r, `t${u}`, 'w')), Array(6).fill(1250))
  },
  // Meldungen (#893): erledigt über die Arbeit mit dem Tag der Arbeit (server/test/api-meldungen.test.ts), offen 3 Tage.
  tenantRequests: () => {
    const days = (Date.UTC(2026, 10, 5) - Date.UTC(2026, 10, 2)) / 86_400_000
    inOrder(GUIDES.tenantRequests.example, ['02.11.2026', '05.11.2026', 'Meldung damit erledigt', '05.11.2026', `${days} Tagen`], 'tenantRequests')
  },
  // Unterlagen (#802): die Belegnummer wird vierstellig geschrieben, die Suche findet sie mit und ohne Nullen
  // (client/src/unterlagenView.test.ts); Betrag deutsch geschrieben.
  loans: () => {
    const p = (propertyId: string, unitId: string | null, amountCents: number) => ({ propertyId, unitId, amountCents })
    const r = loanYearShares({
      amountCents: 30_000_000, paidOutOn: null, endsOn: null, years: [{ year: 2025, interestCents: 600_000, principalCents: null, balanceCents: null }],
      splits: [{ validFrom: null, parts: [p('A', null, 16_000_000), p('B', 'b1', 7_000_000), p('B', 'b2', 5_000_000)] }],
    }, 2025)
    const cents = (unitId: string | null, propertyId: string | null) => r?.parts.find((x) => x.propertyId === propertyId && x.unitId === unitId)?.interestCents
    assert.deepEqual([cents(null, 'A'), cents('b1', 'B'), cents('b2', 'B'), cents(null, null)], [320_000, 140_000, 100_000, 40_000])
    inOrder(GUIDES.loans.example, ['300.000 €', '160.000 €', '70.000 €', '50.000 €', '20.000 €', '6.000 €', '3.200 €', '1.400 €', '1.000 €', '400 €'], 'loans')
  },
  archive: () => {
    inOrder(GUIDES.archive.example, ['412,30 €', `Belegnummer ${formatSerial(142)}`, 'nach 142', '412,30', '15.02.2021', 'ab 2021'], 'archive')
  },
}

for (const id of ids) {
  test(`Anleitung „${GUIDES[id].title}“: das Zahlenbeispiel ist mit der Berechnung nachgerechnet`, async () => checks[id]())
}

test('Leerstand beim Personenschlüssel: Die leere Wohnung zählt je Leerstandstag mit einer Person, den Anteil trägt der Vermieter (so steht es in der Anleitung, seit #177)', () => {
  const r = settle(source({
    units: [rented('a', 60), rented('b', 120)],
    tenancies: [tenancy('alt', 'a', '2020-01-01', '2025-03-31'), tenancy('neu', 'a', '2025-06-01'), tenancy('tb', 'b')],
    costItems: [item('muell', { category: 'Müllabfuhr', amountCents: 36500, key: 'persons' })],
  }))
  // 2025: alt 90, Leerstand 61, neu 214 und tb 365 Personentage, zusammen 730; 50 Cent je Tag.
  const landlordRow = r.landlord.rows.find((x) => x.costItemId === 'muell') ?? assert.fail('beim Vermieter fehlt der Leerstand')
  assert.deepEqual(landlordRow.landlordParts, [{ reason: 'vacancy', cents: 3050 }])
  assert.deepEqual([share(r, 'alt', 'muell'), share(r, 'neu', 'muell'), share(r, 'tb', 'muell')], [4500, 10700, 18250])
  const result = GUIDES.tenantChange.result.join(' ')
  assert.match(result, /Beim Personenschlüssel zählt eine leerstehende Wohnung je Leerstandstag mit einer Person, und auch diesen Anteil trägt der Vermieter/)
  assert.match(result, /Auslegung von Mietfuchs/)
  assert.doesNotMatch(result, /#177/)
  // Kein Rat zum Schlüsselwechsel: Einseitig geht das nur nach § 556a Abs. 2 BGB (Durchsicht).
  assert.doesNotMatch(JSON.stringify(GUIDES.tenantChange), /verteilen Sie diese Position nach Fläche/)
  assert.ok(!GUIDES.tenantChange.gaps.some((g) => g.issue === 177), 'die Lücke ist mit 0.9.0 geschlossen')
  // Das Lexikon sagt dasselbe: eine Person je Leerstandstag, als Auslegung.
  const v = GLOSSARY.vacancy
  assert.match(v.example + v.needed, /Personenschlüssel/)
  assert.match(v.needed, /Auslegung von Mietfuchs/)
})

// ---------- Befunde der Durchsicht (#164) ----------

test('Durchsicht: Zählerstände zu Jahresbeginn und Jahresende, Speichern beim Objekt der Eigentumswohnung', () => {
  for (const id of ['granny', 'multiFamily'] as const) {
    const zaehler = GUIDES[id].steps.filter((s) => s.page === 'zaehler').map((s) => s.text).join(' ')
    assert.match(zaehler, /31\.12\. des Vorjahres/, id)
    assert.match(zaehler, /Jahresende/, id)
  }
  assert.match(GUIDES.condo.steps[0]?.text ?? '', /klicken Sie auf „Speichern“/)
})

test('Durchsicht: CO₂-Kosten mit belegter Norm beim Mehrfamilienhaus und beim Messdienst', () => {
  for (const id of ['multiFamily', 'meteringService'] as const) {
    const c = GUIDES[id].caveats.find((x) => /CO₂/.test(x.text))
    if (!c) return assert.fail(`${id}: kein Satz zur CO₂-Aufteilung`)
    assert.match(c.norm ?? '', /§ 7 Abs\. 3 und 4 CO2KostAufG/)
    assert.match(c.text, /3 Prozent/)
  }
  // Beim Mehrfamilienhaus ohne Messdienst rechnet Mietfuchs die Aufteilung noch nicht selbst (#97);
  // beim Messdienst übernimmt die Karte „CO₂-Kosten“ dessen Angaben. Die eigene Aufteilung bleibt eine
  // Lücke mit Issue.
  // Seit Heizung PR 7 teilt Mietfuchs mit den Lieferungen selbst auf (Durchsicht von #233, Recht I3);
  // Lücke bleibt nur die Bestandsrechnung für Vorräte.
  assert.match(GUIDES.multiFamily.caveats.find((x) => /CO₂/.test(x.text))?.text ?? '', /als Lieferungen ein/)
  for (const id of ids) assert.doesNotMatch(JSON.stringify(GUIDES[id]), /rechnet Mietfuchs die Aufteilung noch nicht|selbst aus der Brennstoffrechnung aufteilen/, id)
  // Seit Heizung PR 8 (Durchsicht von #237, I2) ist die Bestandsrechnung keine Lücke mehr.
  assert.ok(!ids.some((id) => GUIDES[id].gaps.some((g) => /Bestandsrechnung|mit Vorrat \(|bei Heizöl, Flüssiggas und Pellets/.test(g.text))), 'veraltete Lücke zum Vorrat')
})

test('Messdienst mit Vorwegabzug (#209): Der Betrag ist, was bezahlt wurde, der CO₂-Anteil des Vermieters wird dazugerechnet', () => {
  const g = GUIDES.meteringService
  const [amount, perTenancy, own] = g.steps.map((s) => s.text)
  // Schritt 1: brutto, also vor dem Abzug, mit der Formel aus dem Entwurf (Abschnitt 5.4).
  assert.match(amount ?? '', /bezahlt/)
  assert.match(amount ?? '', /vor dem Abzug/)
  assert.match(amount ?? '', /Summe aller Nutzerbeträge für Heizung und Warmwasser \(einschließlich Leerstand\) \+ CO₂-Anteil des Vermieters/)
  assert.doesNotMatch(amount ?? '', /Gesamtbetrag der Abrechnung/, 'der Gesamtbetrag ist beim Vorwegabzug netto')
  // Schritt 2: der Betrag, den die Abrechnung für den Mieter nennt, ohne selbst abzuziehen; sonst
  // entlastete Mietfuchs ihn bei „nur ausgewiesen“ ein zweites Mal (Durchsicht C1).
  assert.match(perTenancy ?? '', /Tragen Sie die Kosten ein, die die Abrechnung für den Mieter nennt; ziehen Sie selbst nichts ab, außer einer Nutzerwechselgebühr oder den Kosten einer Zwischenablesung.*sonst tragen Sie sie \(BGH VIII ZR 19\/07\)\. Der Betrag der Position bleibt dabei/)
  // Messdienst mit Vorauszahlungen: die Kosten, nicht der Saldo (sonst wäre die Vorauszahlung doppelt angerechnet).
  assert.match(perTenancy ?? '', /Einzutragen sind die Kosten, nicht dieser Saldo, denn die Vorauszahlungen rechnet Mietfuchs aus dem Mietverhältnis selbst an\./)
  assert.doesNotMatch(perTenancy ?? '', /nach Abzug des CO₂-Anteils/)
  assert.match(perTenancy ?? '', /Kaltwasser/)
  assert.match(perTenancy ?? '', /eigene Positionen/)
  // Schritt 3: Eigenbetrag wie in der Abrechnung; der CO₂-Teil der eigenen Wohnung in die Karte.
  assert.match(own ?? '', /ohne etwas dazuzurechnen/)
  assert.match(own ?? '', /„davon für Ihre selbst bewohnte Wohnung“/)
  assert.match(own ?? '', /Steht auf der Einzelabrechnung Ihrer Wohnung ein vom Vermieter übernommener CO₂-Betrag, nehmen Sie diesen\./)
  assert.match(own ?? '', /tragen Sie 0 ein; dann gehört nichts davon ins Private\./)
  assert.match(own ?? '', /Nur wenn sie gar keine Beträge je Wohnung nennt, lassen Sie das Feld leer, und Mietfuchs rechnet näherungsweise: CO₂-Anteil × Betrag Ihrer Wohnung ÷ Summe aller Nutzerbeträge für Heizung und Warmwasser\./)
  assert.doesNotMatch(own ?? '', /Nur wenn er fehlt/, 'die Näherung gilt nicht schon, wenn nur bei der eigenen Wohnung ein Betrag fehlt')
  const order = ['Einzelabrechnung', 'ins Private', 'näherungsweise'].map((w) => own?.indexOf(w) ?? -1)
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'erst die Angabe des Messdienstes, dann „nichts privat“, zuletzt die Näherung')
  assert.ok(!order.includes(-1))
  // Was Mietfuchs daraus macht: der Rest ist Werbungskosten.
  assert.match(g.result.join(' '), /CO₂-Anteil des Vermieters[^.]*Werbungskosten/)
})

test('Messdienst (#209): selbstgenutzte Wohnung ohne CO₂-Anteil, Abrechnung ohne Aufteilung, keine Pauschalaussage über Messdienste', () => {
  const g = GUIDES.meteringService
  const all = JSON.stringify(g)
  // Nicht jeder Messdienst setzt für die eigene Wohnung einen Anteil an; dann bleibt nichts privat.
  // Die Regel selbst steht in Schritt 3; der Hinweis wiederholt sie nicht.
  const self = g.caveats.find((c) => /selbstgenutzte Wohnung/.test(c.text) && /CO₂/.test(c.text))
  if (!self) return assert.fail('Hinweis zur selbstgenutzten Wohnung ohne CO₂-Anteil fehlt')
  assert.match(self.text, /Nicht jeder Messdienst/)
  assert.doesNotMatch(self.text, /ins Private|näherungsweise|Näherung/, 'steht schon in Schritt 3')
  assert.doesNotMatch(self.text, /§/, 'keine Rechtsaussage')
  // Weist die Abrechnung keinen Anteil aus: nachfragen, Mietfuchs rechnet es noch nicht, 3 % Kürzung.
  const missing = g.caveats.find((c) => /keinen CO₂-Anteil des Vermieters aus/.test(c.text))
  if (!missing) return assert.fail('Hinweis für eine Abrechnung ohne CO₂-Aufteilung fehlt')
  assert.equal(missing.text, 'Weist die Abrechnung keinen CO₂-Anteil des Vermieters aus, fragen Sie beim Messdienst nach, bevor Sie abrechnen. Oder beantworten Sie die Frage nach der Abzugszeile mit „gar nicht aufgeteilt“ und tragen die Rechnung des Versorgers auf der Seite Heizkosten als Lieferung ein, „vom Messdienst angesetzt“; dann teilt Mietfuchs selbst auf.')
  // Das Kürzungsrecht von 3 Prozent steht genau einmal, im Hinweis zur CO₂-Aufteilung mit seiner Norm.
  const threePercent = [...g.steps.map((x) => x.text), ...g.caveats.map((c) => c.text)].filter((t) => /3 (%|Prozent)/.test(t))
  assert.equal(threePercent.length, 1, `3 % steht ${threePercent.length}-mal`)
  // Über Messdienste nur, was für die großen belegt ist.
  assert.match(all, /Die großen Messdienste teilen auf, wenn/)
  assert.doesNotMatch(all, /Der Messdienst teilt auf/)
  // Zitate aus der Messdienst-Abrechnung in deutschen Anführungszeichen, wie im übrigen Text.
  assert.doesNotMatch(all, /‚|‘/)
  assert.match(g.example, /„abzüglich CO₂-Kosten Vermieter“/)
})

test('Durchsicht: Garagenhof nach Wohneinheiten, denn nach Fläche gibt es bei 0 m² keine Verteilbasis', () => {
  const step = GUIDES.garage.steps.find((s) => /Garagenhof/.test(s.text))?.text ?? ''
  assert.match(step, /nach Wohneinheiten/)
  assert.match(step, /ändert an der Berechnung nichts/)
  const r = settle(source({
    units: [rented('g1', 0), rented('g2', 0)],
    tenancies: [tenancy('t1', 'g1', '2020-01-01', null, 0), tenancy('t2', 'g2', '2020-01-01', null, 0)],
    costItems: [item('gs', { amountCents: 40000 }), item('gs2', { amountCents: 40000, key: 'units' })],
  }))
  assert.deepEqual(landlordParts(r, 'gs').map((p) => p.reason), ['noBasis'], 'nach Fläche bleibt alles beim Vermieter')
  assert.equal(share(r, 't1', 'gs2'), 20000)
})

test('Durchsicht: Normen genauer (§ 535, § 556a Abs. 1 Satz 2, § 16 Abs. 2 WEG, Frist mit Ausnahme, Anleitung zur Anlage V)', () => {
  const garage = GUIDES.garage.caveats.find((c) => /Garage/.test(c.text))
  assert.equal(garage?.norm, '§ 535 Abs. 1 Satz 3, § 556 Abs. 1 BGB')
  assert.ok(ids.some((id) => GUIDES[id].caveats.some((c) => /§ 556a Abs\. 1 Satz (1 und )?2 BGB/.test(c.norm ?? ''))))
  assert.match(GUIDES.condo.caveats.find((c) => c.norm === '§ 16 Abs. 2 WEG')?.text ?? '', /beschlossen oder vereinbart/)
  const frist = GUIDES.condo.caveats.find((c) => /Hausgeldabrechnung noch fehlt/.test(c.text))
  assert.match(frist?.text ?? '', /nicht zu vertreten/)
  assert.doesNotMatch(frist?.text ?? '', /VIII ZR|V ZR/)
  const aufstellung = GUIDES.granny.caveats.find((c) => /gesonderte/.test(c.text))
  assert.match(aufstellung?.text ?? '', /Anleitung zur Anlage V/)
  assert.equal(aufstellung?.norm, undefined, 'eine Anleitung des Vordrucks ist kein Gesetz')
})

// § 556a Abs. 1 BGB hat zwei Sätze: Wohnfläche nur „vorbehaltlich anderweitiger Vorschriften“ (Satz 1), und bei erfasstem
// Verbrauch oder erfasster Verursachung ein Maßstab, der dem Rechnung trägt (Satz 2). Die Anleitung zur Einliegerwohnung
// nannte nur Satz 1 und widersprach damit ihrem eigenen Schritt zum Wasser nach Zählern.
test('Einliegerwohnung: der Hinweis zum Umlageschlüssel nennt § 556a Abs. 1 BGB mit beiden Sätzen', () => {
  const key = GUIDES.granny.caveats.find((c) => /§ 556a/.test(c.norm ?? ''))
  if (!key) return assert.fail('kein Hinweis zum Umlageschlüssel')
  assert.equal(key.norm, '§ 556a Abs. 1 Satz 1 und 2 BGB')
  assert.match(key.text, /nichts anderes vereinbart/)
  assert.match(key.text, /vorbehaltlich anderweitiger Vorschriften nach dem Anteil der Wohnfläche/)
  assert.match(key.text, /erfassten Verbrauch oder einer erfassten Verursachung durch die Mieter/)
  assert.match(key.text, /Maßstab umzulegen, der dem unterschiedlichen Verbrauch oder der unterschiedlichen Verursachung Rechnung trägt/)
})

test('Durchsicht: Wortlaute „Vermieter & Zahlung“, Inklusivmiete und die neue Anschrift', () => {
  assert.match(GUIDES.properties.steps.map((s) => s.text).join(' '), /„Vermieter & Zahlung“/)
  assert.match(GUIDES.flatRate.steps.map((s) => s.text).join(' '), /Ist alles inklusive, /)
  const address = GUIDES.tenantChange.steps.find((s) => /Anschrift/.test(s.text))?.text ?? ''
  assert.match(address, /✎/)
  assert.match(address, /„Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung \(optional\)“/)
  assert.match(address, /zur Hand/)
  assert.match(address, /auf den Ausdruck kommt sie nicht/)
})

test('CO₂-Kosten aufteilen (Heizung PR 6): Ort von S je Messdienst, Muster nur bei Techem, keine Annahme je Messdienst (Entwurf 7.2, 7.3)', () => {
  const g = GUIDES.co2Costs
  const hinweise = g.caveats.map((c) => c.text).join(' ')
  assert.match(hinweise, /Bei Techem heißt die Zeile „Summe der Nutzerkosten Heizungsanlage“/)
  // Seit dem 27.11.2026 ist die öffentliche Musterabrechnung 2025 von ista gelesen: Zeile der Summe und Abzugszeile.
  assert.match(hinweise, /Bei ista steht sie im Abschnitt „Aufteilung der Gesamtkosten“ als Gesamtbetrag der Zeile „Heiz- und Warmwasserkosten“; die Abzugszeile heißt dort „Abzug CO2-Kosten Anteil Vermieter“/)
  assert.match(hinweise, /Für Brunata, Minol und KALO liegt Mietfuchs keine Musterabrechnung vor/)
  assert.ok(g.steps.some((s) => s.page === 'heizkosten' && s.text.includes('„Ich finde diese Zeile nicht“')))
  assert.ok(g.caveats.some((c) => /3 Prozent/.test(c.text) && c.norm === '§ 7 Abs. 3 und 4 CO2KostAufG'))
  assert.match(g.applies, /01\.01\.2023/)
})

test('meteringService nennt das Auslesen mit der KI als Vorschlag, den der Vermieter prüft; #103 ist keine Lücke mehr (Heizung PR 20)', () => {
  const text = JSON.stringify(GUIDES.meteringService)
  assert.match(text, /Messdienstabrechnung auslesen/)
  assert.match(text, /prüfen jede Zahl am Beleg/)
  for (const g of Object.values(GUIDES)) assert.ok(!g.gaps.some((x) => x.issue === 103), g.title)
  assert.match(JSON.stringify(GUIDES.supplierInvoice), /Rechnung mit KI auslesen/)
})

test('Heizkosten selbst abrechnen (Heizung PR 10): Pflichten mit Norm, Lücken mit Issue, und die übrigen Anleitungen sagen nicht mehr „noch nicht“', () => {
  const g = GUIDES.heatingSelf
  const hinweise = g.caveats.map((c) => `${c.text} ${c.norm ?? ''}`).join(' ')
  for (const norm of [/§ 6 Abs\. 4/, /§ 7 Abs\. 1/, /§ 9b/, /§ 12 Abs\. 1/, /§ 6 Abs\. 1/]) assert.match(hinweise, norm)
  assert.match(hinweise, /VIII ZR 19\/07/)
  assert.ok(g.steps.some((s) => s.page === 'heizkosten' && s.text.includes('„Ableseergebnis drucken“') && /jede Wohnung/.test(s.text)))
  // Heizung PR 12: Heizkostenverteiler rechnet Mietfuchs; offen ist die Vorerfassung bei gemischten Geräten (#218).
  assert.ok(g.gaps.some((x) => /Vorerfassung/.test(x.text) && /Heizkostenverteiler/.test(x.text)))
  for (const id of ids.filter((x) => x !== 'heatingSelf')) {
    assert.doesNotMatch(JSON.stringify(GUIDES[id].gaps), /eigene Heizkostenabrechnung (nach Grund- und Verbrauchskosten rechnet Mietfuchs noch nicht|mit Wärmemengenzählern)/, id)
  }
})

test('Durchsicht #240, M7: „Heizkosten selbst abrechnen“ nennt die Karte Warmwasser, Brennwert/Heizwert, die Formel nur bei unzumutbarem Aufwand und die Wärmepumpe vor dem Stichtag', () => {
  const g = GUIDES.heatingSelf
  assert.ok(g.steps.some((s) => /Karte „Warmwasser“.*„Kilowattstunden der Rechnung berechnet nach“/.test(s.text)))
  assert.ok(g.caveats.some((c) => /unzumutbar aufwendig/.test(c.text) && c.norm === '§ 9 Abs. 2, § 12 Abs. 1 Satz 1 HeizkostenV; BGH, Urteil vom 12.01.2022, VIII ZR 151/20'))
  assert.ok(g.caveats.some((c) => /vor dem 01\.10\.2024 beginnen.*mehr als die Hälfte/.test(c.text)))
})

test('Heizung PR 12: „Heizkosten selbst abrechnen“ nennt Heizkostenverteiler mit Skala und Faktor, den Stichtagswert und die Werte des Ablesedienstes; keine Anleitung sagt mehr, Heizkostenverteiler rechne Mietfuchs nicht', () => {
  const g = GUIDES.heatingSelf
  assert.ok(g.steps.some((s) => s.page === 'zaehler' && /„Heizkostenverteiler“.*Skala.*Bewertungsfaktor.*„Speichern“/s.test(s.text)))
  assert.ok(g.steps.some((s) => s.page === 'heizkosten' && /„Werte des Ablesedienstes“.*„Speichern“/.test(s.text)))
  assert.ok(g.gaps.every((x) => !/Heizkostenverteiler an den Heizkörpern und die Werte eines Ablesedienstes/.test(x.text)))
  for (const id of ids) assert.doesNotMatch(JSON.stringify(GUIDES[id].gaps), /mit Heizkostenverteilern (an den Heizkörpern rechnet Mietfuchs noch nicht|selbst abrechnen)|Eine eigene Heizkostenabrechnung mit Heizkostenverteilern;/, id)
})

test('Anleitungen: Betriebsstrom steht bei Mehrfamilienhaus und Messdienst, mit Norm (Heizung PR 15)', () => {
  for (const id of ['multiFamily', 'meteringService'] as const) {
    const c = GUIDES[id].caveats.find((x) => x.text.includes('Betriebsstrom'))
    if (!c) return assert.fail(`${id}: kein Satz zum Betriebsstrom`)
    // P-K3: Der Betriebsstrom geht auch in das Warmwasser (§ 8 Abs. 2 HeizkostenV).
    assert.match(c.norm ?? '', /§ 7 Abs\. 2, § 8 Abs\. 2 HeizkostenV; BGH, Urteil vom 03\.06\.2016, V ZR 166\/15/)
    // P-K5: selbst tragen ist zulässig; nur im Allgemeinstrom darf er nicht stehen. R2-K5: mit „Sie“,
    // wo der Satz es braucht.
    assert.match(c.text, id === 'multiFamily' ? /verteilen Sie .* oder tragen ihn selbst/ : /oder tragen Sie ihn selbst/)
    // P-W2, R2-K5: der Weg „Betrag selbst geschätzt“ steht in beiden.
    assert.match(c.text, /selbst geschätzten Betrag/)
    assert.ok(GUIDES[id].terms.includes('operatingPower'), `${id}: Begriff fehlt`)
  }
})

// #266: Beim Mehrfamilienhaus die Angabe an der Anlage, und ein Zwischenzähler wird abgelesen statt geschätzt (K-5).
test('Anleitungen: Mehrfamilienhaus nennt die Angabe zum Betriebsstrom und den Zwischenzähler (#266)', () => {
  const c = GUIDES.multiFamily.caveats.find((x) => x.text.includes('Betriebsstrom')) ?? assert.fail('kein Satz zum Betriebsstrom')
  assert.match(c.text, /Läuft er über den Stromzähler des Hauses, schätzen Sie ihn oder lesen Sie den Zwischenzähler ab und ziehen ihn beim Allgemeinstrom ab;/)
  assert.ok(c.text.endsWith('Geben Sie auf der Seite Heizkosten an, wie der Betriebsstrom erfasst ist; dann weist Mietfuchs gezielt darauf hin, wenn der Abzug fehlt.'), c.text)
})

test('Integrationsdurchsicht S3: „Heizkosten selbst abrechnen“ nennt die monatliche Verbrauchsinformation nicht mehr als Lücke, sondern die Karte, die sie erstellt', () => {
  const g = GUIDES.heatingSelf
  assert.ok(g.gaps.every((x) => !/Verbrauchsinformation/.test(x.text) || /Heizkostenverteiler/.test(x.text)), 'überholte Lücke zur Verbrauchsinformation')
  assert.ok(g.steps.some((s) => s.page === 'heizkosten' && s.text.includes('„Monatliche Verbrauchsinformation“')))
})

// Erste Schritte (#447): Ein Prüfer ohne Vorwissen fand die Angaben des Vermieters in keinem Schritt und keine Anleitung,
// die von der leeren Installation bis zum Versand führt.
// #765, Punkt 7: Kaltmiete und Mietkonto stehen dort, wo sie gebraucht werden, mit dem Grund, und der Grund stimmt mit der
// Berechnung: Die Abrechnung rechnet die Vorauszahlung laut Vertrag an (calc.ts, `prepayment.arrears` nennt einen Rückstand
// nur, wenn das Mietkonto geführt wird), die Steuer nimmt als Einnahmen das Ist aus den Zahlungen (`taxReport`) und teilt es
// mit dem Soll aus Kaltmiete und Vorauszahlung auf die Zeilen auf (rentAllocation.ts).
test('#765: die erste Abrechnung nennt Kaltmiete und Mietkonto mit dem Grund, ohne der Abrechnung die Kaltmiete zuzuschreiben', () => {
  const steps = GUIDES.firstSettlement.steps
  const tenancy = steps.find((s) => s.text.includes('„+ Mietverhältnis anlegen“')) ?? assert.fail('kein Schritt zum Mietverhältnis')
  assert.match(tenancy.text, /„Kaltmiete je Monat“/)
  assert.match(tenancy.text, /Abrechnung rechnet die Vorauszahlung laut Vertrag an; die Kaltmiete braucht sie nicht/)
  assert.match(tenancy.text, /Steuerübersicht/)
  const ledger = steps.findIndex((s) => s.page === 'mietkonto')
  assert.ok(ledger > steps.findIndex((s) => s.page === 'kosten') && ledger < steps.findIndex((s) => s.page === 'abrechnung'), 'Mietkonto zwischen Kosten und Abrechnung')
  const text = steps[ledger]?.text ?? ''
  for (const label of ['„+ Zahlung anlegen“', '„Monate als bezahlt erfassen …“', '„Zu prüfen“']) assert.ok(text.includes(label), `${label} fehlt`)
  assert.match(text, /Steuerübersicht zählt als Einnahmen nur, was im Mietkonto als gezahlt steht/)
  assert.match(text, /Abrechnung bleibt bei der Vorauszahlung laut Vertrag/)
  // Wie der Schritt zu den Zählern: wer nur abrechnet, darf ihn überspringen, und wofür er nötig ist
  assert.match(text, /Brauchen Sie nur die Abrechnung, überspringen Sie diesen Schritt; nötig ist er für die Steuerübersicht/)
})

test('#447: „Die erste Abrechnung von Anfang bis Ende“ führt in der Reihenfolge der Arbeit von den Einstellungen bis zum Backup', () => {
  const g = GUIDES.firstSettlement
  assert.equal(g.group, 'start')
  assert.equal(g.title, 'Die erste Abrechnung von Anfang bis Ende')
  const pages = g.steps.flatMap((s) => (s.page ? [s.page] : []))
  // Erst der Vermieter, dann Objekt, Wohnungen, Mietverhältnisse; Zähler vor den Kosten; das Mietkonto vor der Abrechnung
  // (#765, Punkt 7); am Ende das Backup.
  assert.deepEqual([...new Set(pages)], ['einstellungen', 'stammdaten', 'zaehler', 'kosten', 'mietkonto', 'abrechnung'])
  assert.equal(pages.at(-1), 'einstellungen')
  const all = g.steps.map((s) => s.text).join('\n')
  for (const label of ['„Vermieter & Zahlung“', '„Name des Vermieters“', '„IBAN für Nachzahlungen“', '„+ Wohnung anlegen“', '„+ Mietverhältnis anlegen“', '„+ Zähler anlegen“', '„+ Ablesung anlegen“',
    '„+ Kostenposition anlegen“', '„Zu prüfen“', '„🖨 Drucken / PDF“', '„Als versendet markieren“', '„Daten & Sicherung“']) assert.ok(all.includes(label), `${label} fehlt`)
  assert.match(all, /Vorauszahlung/)
  // Wer nur Papier hat: Kosten lassen sich ohne Beleg von Hand erfassen.
  assert.match(all, /ohne (eine )?Datei|von Hand/)
  // Durchsicht: § 556a Abs. 1 BGB vollständig. Satz 1 (Wohnfläche, vorbehaltlich anderweitiger Vorschriften) mit der
  // Ausnahme des Satzes 2 (erfasster Verbrauch) und der Heizkostenverordnung; sonst widerspräche Schritt 5 dem Hinweis.
  const key = g.caveats.find((c) => /Wohnfläche/.test(c.text))
  if (!key) return assert.fail('kein Hinweis zum Umlageschlüssel')
  assert.match(key.norm ?? '', /§ 556a Abs\. 1 Satz 1 und 2 BGB/)
  assert.match(key.norm ?? '', /§ 1 Abs\. 1 HeizkostenV/)
  assert.match(key.text, /vorbehaltlich anderweitiger Vorschriften/)
  assert.match(key.text, /erfassten Verbrauch oder einer erfassten Verursachung/)
  assert.match(key.text, /Heizkostenverordnung/)
  // Die Kostenart heißt im Beispiel wie in der Oberfläche
  assert.match(g.example, /Sach- und Haftpflichtversicherung 960 €/)
  assert.doesNotMatch(g.example, /Gebäudeversicherung/)
  // Die Frist steht mit Norm da.
  assert.ok(g.caveats.some((c) => /zwölf Monate|zwölften Monats/.test(c.text) && /§ 556 Abs\. 3/.test(c.norm ?? '')))
})

test('#447: Die Anleitung, die bis zum Versand führt, nennt die Angaben des Vermieters vor der Abrechnung', () => {
  const steps = GUIDES.multiFamily.steps
  const landlord = steps.findIndex((s) => s.page === 'einstellungen' && s.text.includes('„Vermieter & Zahlung“') && s.text.includes('„Name des Vermieters“'))
  const sent = steps.findIndex((s) => s.text.includes('„Als versendet markieren“'))
  assert.ok(landlord >= 0, 'kein Schritt zu den Einstellungen')
  assert.ok(sent > landlord, 'der Vermieter steht nicht vor dem Versand')
})

test('#323: Anleitung Garage nennt die Umsatzsteuer mit Norm, die Nebenleistung als Auffassung der Verwaltung und den Begriff', () => {
  const g = GUIDES.garage
  const c = g.caveats.find((x) => /Umsatzsteuer/.test(x.text))
  if (!c) return assert.fail('kein Hinweis zur Umsatzsteuer in der Anleitung Garage')
  assert.match(c.norm ?? '', /§ 4 Nr\. 12 Satz 2, § 19 Abs\. 1 und 2 UStG; Abschnitt 4\.12\.2 Abs\. 3 UStAE/)
  assert.match(c.text, /Nach Auffassung der Finanzverwaltung/)
  assert.match(c.text, /Angehöriger aus demselben Haushalt/)
  assert.match(c.text, /Steuerberater/)
  assert.ok((g.terms as readonly string[]).includes('garageVat'))
  // #890: Mietfuchs rechnet die Umsatzsteuer eines Stellplatzes; offen ist nur noch die Rechnung (Frage 4, Unternehmer).
  const step = g.steps.find((x) => /Vermieten Sie den Stellplatz mit Umsatzsteuer\?/.test(x.text))
  if (!step) return assert.fail('kein Schritt zur Umsatzsteuer des Stellplatzes')
  assert.match(step.text, /„Stellplatz oder Garage“/)
  assert.match(step.text, /„Ja, ab Monat …“/)
  assert.match(step.text, /Kleinunternehmer oder regelbesteuert/)
  assert.doesNotMatch(g.gaps.map((x) => x.text).join(' '), /nur für Gewerbe mit Option/)
  assert.ok(g.gaps.some((x) => x.issue === 316 && /Rechnung/.test(x.text) && /Unternehmer/.test(x.text)))
  assert.doesNotMatch(GUIDES.vatShop.gaps.map((x) => x.text).join(' '), /Stellplatz rechnen/)
})

// Aus der Musterabrechnung eines Messdienstes (27.11.2026): Mit den Warmwasserkosten kann das erwärmte Wasser abgerechnet
// sein (§ 8 Abs. 2 HeizkostenV: Kosten der Wasserversorgung, soweit nicht gesondert abgerechnet).
test('Messdienst: der Kaltwasseranteil für Warmwasser gehört zu Heizung und Warmwasser, nicht noch einmal zu Wasser/Abwasser', () => {
  const caveat = GUIDES.meteringService.caveats?.find((c) => c.text.includes('Kaltwasseranteil für Warmwasser')) ?? assert.fail('Hinweis fehlt')
  assert.match(caveat.text, /gehört dieser Betrag zu „Heizung und Warmwasser“\. Erfassen Sie ihn nicht noch einmal unter „Wasser\/Abwasser“\./)
  assert.equal(caveat.norm, '§ 8 Abs. 2 HeizkostenV')
})

// #765 (Nacharbeit B1): Die Frage nach den Betriebskosten steht über der Kaltmiete, die Art der Miete unter „Weitere
// Angaben“, die Hinweise der Abrechnung in der Karte „Hinweise“. Die Anleitungen nennen den Ort, wo er jetzt ist.
test('#765: Anleitungen nennen Frage nach den Betriebskosten, Art der Miete und Karte „Hinweise“ am neuen Ort', () => {
  const all = ids.flatMap((id) => GUIDES[id].steps.map((s) => s.text)).join('\n')
  assert.doesNotMatch(all, /unter „Weitere Angaben“ bei den Nebenkosten/)
  assert.doesNotMatch(all, /bei der Kaltmiete die „Art der Miete“/)
  assert.doesNotMatch(all, /unter „Zu prüfen“ die Hinweise/)
  assert.match(all, /„Wie zahlt der Mieter die Betriebskosten\?“ mit „in der Miete enthalten/)
  assert.match(all, /unter „Weitere Angaben“ die „Art der Miete“/)
  assert.match(all, /„Hinweise“/)
})

test('#697, #316: Anleitung „Haus mit Laden, Praxis oder Büro“ nennt § 578 BGB, den Vorwegabzug mit den im Original gelesenen Urteilen, die Umsatzsteuer mit Norm und die Lücken', () => {
  const g = GUIDES.mixedUseHouse
  const norms = g.caveats.map((c) => c.norm ?? '').join(' | ')
  assert.match(norms, /§ 578 Abs\. 1 und 2 BGB; BGH XII ZR 22\/07/)
  assert.match(norms, /VIII ZR 45\/10.*VIII ZR 93\/15.*VIII ZR 79\/16/)
  assert.match(norms, /§ 27 Abs\. 38 Nr\. 1 UStG/)
  // nicht im Original gelesen (Spezifikation 17.3): nie als Quelle
  for (const unread of ['VIII ZR 78/05', 'VIII ZR 251/05', 'C-332/14']) assert.ok(!JSON.stringify(g).includes(unread), unread)
  const vat = g.caveats.find((c) => /Umsatzsteuer/.test(c.text)) ?? assert.fail('kein Hinweis zur Umsatzsteuer')
  // S1-7: Mietfuchs stellt die Rechnung beim Abschluss aus; der frühere Satz, es stelle keine aus, ist falsch geworden
  assert.match(vat.text, /Mietfuchs stellt die Rechnung mit Umsatzsteuer beim Abschluss der Abrechnung aus/)
  assert.doesNotMatch(JSON.stringify(g), /stellt keine Rechnung mit Umsatzsteuer|rechnet noch keine Umsatzsteuer|weist keine Umsatzsteuer aus/)
  assert.match(vat.text, /Mietfuchs erklärt hier nur die Rechtslage und ersetzt keine Steuerberatung\./)
  assert.match(vat.text, /wird die Abrechnung 2026 ab 01\.01\.2027 ausgestellt, muss sie eine E-Rechnung sein/)
  // Durchsicht S5: die Voraussetzung der Option mit Norm
  assert.match(vat.text, /ausschließlich für Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen \(§ 9 Abs\. 2 UStG\)/)
  // Durchsicht S2: Frist beim Gewerbe nach XII ZR 22/07 mit Folge
  const commercial = g.caveats.find((c) => /§ 578 BGB/.test(c.text)) ?? assert.fail('kein Hinweis zu § 578 BGB')
  assert.match(commercial.text, /in der Regel bis zwölf Monate nach Ende des Abrechnungszeitraums, sofern Ihr Vertrag nichts anderes sagt; danach muss der Mieter keine weiteren Vorauszahlungen leisten, eine spätere Nachforderung bleibt aber möglich/)
  assert.equal(commercial.norm, '§ 578 Abs. 1 und 2 BGB; BGH XII ZR 22/07 vom 27.01.2010, Leitsätze 1 und 2, Rn. 38, 39')
  // S1-7: mit Option ist die Abrechnung die Rechnung (vorher, Durchsicht S6: der Druck sei keine)
  assert.ok(g.result.some((r) => r.includes('ist seine Abrechnung eine Rechnung mit Umsatzsteuer')))
  // S1-1: die Art der Einheit gibt es; #1015: den Vorwegabzug auch; offen bleibt die Steuerübersicht
  assert.deepEqual(g.gaps.map((x) => x.issue), [316])
  assert.doesNotMatch(JSON.stringify(g), /keine eigene Art der Einheit|nennen den Laden „Wohnung“/)
  assert.ok(g.steps.some((s) => s.text.includes('„Gewerbe (Laden, Praxis, Büro)“')))
})

// #945, Durchsicht: Der Hinweis zur Lastschrift nennt den Bezugspunkt des Einzugstags.
test('#945: Anleitung „erste Abrechnung“ nennt den Bezugspunkt des Einzugstags bei Lastschrift', () => {
  const caveat = GUIDES.firstSettlement.caveats.find((c) => c.text.includes('Lastschrift')) ?? assert.fail('kein Hinweis zur Lastschrift')
  assert.match(caveat.text, /Der Tag des Einzugs rechnet ab dem Datum des Briefs\. Verschicken Sie den Brief an diesem Tag, oder tragen Sie das Versanddatum ein\./)
})
