// Lexikon zur Mieterhöhung (#191): sechs Begriffe, Rechtszahlen aus dem Register, Beispiele nachgerechnet.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GLOSSARY } from '../../shared/glossary.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { bgbIndexRent, bgbRentCap, bgbRentIncreaseConsent, bgbRentIncreaseLockMonths, bgbRentIncreaseWaitMonths, bgbStaggeredRent, bgbTenantFixturesExcluded } from '../../shared/law/bgb-betrkv.ts'
import { GUIDES } from '../../shared/guides.ts'
import { practiceVpiSeries } from '../../shared/law/practice.ts'
import { explained, exampled, visible } from '../testing/glossaryText.ts'

const euro = (text: string): number => Math.round(Number(text.replace(/\./g, '').replace(',', '.')) * 100)
const floorCents = (exact: number): number => Math.floor(exact * 100 + 1e-9)

test('Lexikon Mieterhöhung: sechs Begriffe, je mit Norm, gesiezt', () => {
  for (const id of ['comparisonRent', 'rentCap', 'indexRent', 'staggeredRent', 'rentIncreaseRequest', 'consentPeriod'] as const) {
    const t = GLOSSARY[id]
    assert.ok(t, id)
    assert.equal(t.topic, 'tenants', id)
    assert.ok('norm' in t && String(t.norm).trim(), `${id}: Norm fehlt`)
    for (const text of [explained(t), exampled(t), t.needed]) {
      assert.doesNotMatch(text, /\b(du|dein|deine|dir|dich)\b/i, `${id}: geduzt`)
      assert.doesNotMatch(text, /\u2014/, `${id}: Geviertstrich`)
    }
  }
})

test('Lexikon Vergleichsmiete: Beispiel nachgerechnet, Wartefrist und Sperrfrist aus dem Register', () => {
  const t = GLOSSARY.comparisonRent
  assert.match(t.norm, /§ 558 Abs\. 1, 2/)
  assert.match(t.norm, /VIII ZR 266\/14/)
  assert.match(explained(t), new RegExp(`seit ${valueAt(bgbRentIncreaseWaitMonths, LAW_AS_OF)} Monaten unverändert`))
  assert.match(explained(t), new RegExp(`frühestens ${valueAt(bgbRentIncreaseLockMonths, LAW_AS_OF)} Monate nach`))
  const m = /(\d+) m², Mietspiegel ([\d,]+) € je m²: Vergleichsmiete \1 × \2 € = ([\d.,]+) €/.exec(exampled(t)) ?? assert.fail(exampled(t))
  assert.equal(Number(m[1]) * euro(m[2] ?? ''), euro(m[3] ?? ''))
  const cap = /(\d+) € × ([\d,]+) = ([\d.,]+) €/.exec(exampled(t)) ?? assert.fail(exampled(t))
  assert.equal(Number(cap[2]?.replace(',', '.')), 1 + valueAt(bgbRentCap, LAW_AS_OF).percent / 100)
  assert.equal(floorCents(Number(cap[1]) * Number(cap[2]?.replace(',', '.'))), euro(cap[3] ?? ''))
})

test('Lexikon Kappungsgrenze: Prozente und Jahre aus dem Register, BGH-Beispiel nachgerechnet, Verordnungen der Länder ohne Gemeindeliste', () => {
  const t = GLOSSARY.rentCap
  const cap = valueAt(bgbRentCap, LAW_AS_OF)
  assert.match(explained(t), new RegExp(`${cap.years} Jahren um höchstens ${cap.percent} %`))
  assert.match(explained(t), new RegExp(`höchstens ${cap.reducedPercent} %`))
  assert.match(t.norm, /VIII ZR 177\/03/)
  const lines = [...t.example.matchAll(/([\d,]+) € × ([\d,]+) = ([\d,]+) €/g)]
  assert.equal(lines.length, 2)
  for (const [, from, factor, to] of lines) {
    assert.equal(floorCents((euro(from ?? '') / 100) * Number(factor?.replace(',', '.'))), euro(to ?? ''), `${from} × ${factor}`)
  }
  // 272,31 € × 1,2 = 326,772 €: die höchstzulässige Miete 326,77 € (BGH VIII ZR 177/03).
  assert.match(exampled(t), /326,77 €/)
  assert.match(t.needed, /weiß nicht/)
  assert.match(t.needed, /Landesrecht|Verordnungsblatt/)
  assert.doesNotMatch(t.needed, /München|Berlin|Hamburg|Köln|Frankfurt/, 'keine Gemeindeliste')
})

test('Lexikon Indexmiete: Verhältnis statt Punkte, abgerundet, Basis und Tabelle aus dem Register (BGH VIII ZR 291/16)', () => {
  const t = GLOSSARY.indexRent
  const vpi = valueAt(practiceVpiSeries, LAW_AS_OF)
  assert.match(t.needed, new RegExp(`Basis ${vpi.base} = 100`))
  assert.match(t.needed, new RegExp(vpi.table))
  assert.match(explained(t), new RegExp(`mindestens ${valueAt(bgbIndexRent, LAW_AS_OF).minMonths} Monate`))
  assert.match(explained(t), /übernächsten Monat/)
  assert.equal(valueAt(bgbIndexRent, LAW_AS_OF).effectiveMonthOffset, 2)
  const m = /([\d,]+) € × ([\d,]+) \/ ([\d,]+) = ([\d,]+) €/.exec(exampled(t)) ?? assert.fail(exampled(t))
  const exact = (euro(m[1] ?? '') / 100) * Number(m[2]?.replace(',', '.')) / Number(m[3]?.replace(',', '.'))
  assert.equal(floorCents(exact), euro(m[4] ?? ''))
  assert.equal(euro(m[4] ?? ''), 77153, 'Testwert des Entwurfs: 771,53 €')
  assert.match(exampled(t), /86,53 € mehr/)
})

test('Lexikon Staffelmiete: Mindestabstand aus dem Register, Beispiel mit Abstand darunter', () => {
  const t = GLOSSARY.staggeredRent
  const min = valueAt(bgbStaggeredRent, LAW_AS_OF).minMonths
  assert.match(explained(t), new RegExp(`mindestens ${min} Monate`))
  assert.match(exampled(t), new RegExp(`Abstand von ${min} Monaten`))
  assert.match(exampled(t), /nur 9 Monate/)
  assert.match(t.norm, /§ 557a/)
})

test('Lexikon Mieterhöhungsverlangen und Zustimmungsfrist: Fristbeispiel 20.11.2026 nach § 558b nachgerechnet', () => {
  const c = valueAt(bgbRentIncreaseConsent, LAW_AS_OF)
  assert.deepEqual(c, { consentMonths: 2, effectiveMonth: 3, suitMonths: 3 })
  const t = GLOSSARY.consentPeriod
  assert.match(exampled(t), /20\.11\.2026/)
  assert.match(exampled(t), /31\.01\.2027/)
  assert.match(exampled(t), /01\.02\.2027/)
  assert.match(exampled(t), /30\.04\.2027/)
  assert.equal(new Date('2027-01-31T00:00:00Z').getUTCDay(), 0, '31.01.2027 ist ein Sonntag')
  assert.match(explained(t), /zweiten Kalendermonats/)
  assert.match(explained(t), /dritten Kalendermonats/)
  assert.match(explained(t), /drei weiteren Monaten/)
  const r = GLOSSARY.rentIncreaseRequest
  assert.match(explained(r), /Textform/)
  assert.match(explained(r), /alle Mieter/)
  assert.match(visible(r), /Schweigt der Mieter, hat er nicht zugestimmt/)
  assert.match(exampled(r), /spätestens seit 01\.11\.2025/)
  assert.match(exampled(r), new RegExp(`seit ${valueAt(bgbRentIncreaseWaitMonths, LAW_AS_OF)} Monaten`))
})

test('Lexikon Mieterhöhung, Schreiben (PR 3): Begründungsmittel und qualifizierter Mietspiegel, Abstand aus dem Register', async () => {
  const { bgbRentSurveyUpdateYears } = await import('../../shared/law/bgb-betrkv.ts')
  for (const id of ['rentJustification', 'qualifiedRentSurvey'] as const) {
    const t = GLOSSARY[id]
    assert.equal(t.topic, 'tenants', id)
    assert.match(t.norm, /§ 558a/, id)
    for (const text of [explained(t), exampled(t), t.needed]) {
      assert.doesNotMatch(text, /\b(du|dein|deine|dir|dich)\b/i, `${id}: geduzt`)
      assert.doesNotMatch(text, /\u2014/, `${id}: Geviertstrich`)
    }
  }
  assert.equal(valueAt(bgbRentSurveyUpdateYears, LAW_AS_OF), 2)
  assert.match(explained(GLOSSARY.qualifiedRentSurvey), /im Abstand von zwei Jahren/)
  assert.match(explained(GLOSSARY.qualifiedRentSurvey), /auch wenn Sie es mit Vergleichswohnungen oder einem Gutachten begründen/)
  // Das Beispiel der Vergleichswohnungen: verlangt wird höchstens die niedrigste Miete je m².
  const rates = [...exampled(GLOSSARY.rentJustification).matchAll(/(\d+,\d{2}) € je m²/g)].map((m) => euro(m[1] ?? ''))
  assert.equal(rates.at(-1), Math.min(...rates.slice(0, 3)))
})

test('Lexikon Merkmale der Wohnung (#831): Beispiel nachgerechnet, vom Mieter Geschaffenes außer Betracht (VIII ZR 315/09)', () => {
  const t = GLOSSARY.rentFeatures
  assert.equal(t.topic, 'tenants')
  assert.match(t.norm, /§ 558 Abs\. 2 Satz 1 BGB/)
  assert.match(t.norm, /VIII ZR 315\/09/)
  assert.match(explained(t), /auf eigene Kosten/)
  assert.match(visible(t), /außer Betracht/)
  // VIII ZR 52/18 (Rn. 21 bis 23): Ausnahme nur die Erstattung; auch der Ausgangswert betrifft die Wohnung ohne sie (S2).
  assert.match(t.norm, /VIII ZR 52\/18/)
  const guide = JSON.stringify(GUIDES.rentIncrease)
  for (const text of [explained(t), t.needed, guide, JSON.stringify(bgbTenantFixturesExcluded.versions)]) assert.doesNotMatch(text, /anderes vereinbart|andere Vereinbarung|anderweitige/)
  assert.match(guide, /VIII ZR 52\/18/)
  for (const text of [explained(t), guide]) assert.match(text, /Ausgangswert[^.]*ohne/, 'Ausgangswert ohne die Ausstattung des Mieters')
  assert.match(bgbTenantFixturesExcluded.norm, /VIII ZR 52\/18/)
  assert.equal(bgbTenantFixturesExcluded.versions[0]?.source.checked, 'checked', 'amtlicher Volltext VIII ZR 52/18 gelesen')
  const m = /Ausgangswert ([\d,]+) € je m², Zuschlag (\d+) % für [^,]+, also ([\d,]+) €, Abschlag ([\d,]+) € für [^:]+: ([\d,]+) € je m², bei (\d+) m² also ([\d.,]+) €/.exec(exampled(t)) ?? assert.fail(exampled(t))
  const base = euro(m[1] ?? '')
  const up = Math.floor((base * Number(m[2])) / 100)
  assert.equal(up, euro(m[3] ?? ''))
  assert.equal(base + up - euro(m[4] ?? ''), euro(m[5] ?? ''))
  assert.equal(Number(m[6]) * euro(m[5] ?? ''), euro(m[7] ?? ''))
  for (const text of [explained(t), exampled(t), t.needed]) {
    assert.doesNotMatch(text, /\b(du|dein|deine|dir|dich)\b/i)
    assert.doesNotMatch(text, /\u2014/)
  }
})
