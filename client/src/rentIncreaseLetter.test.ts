// Das Schreiben einer Mieterhöhung (#191, PR 3): Pflichtangaben stehen fest im Text, alle Zahlen kommen aus der
// eingefrorenen Grundlage, ein qualifizierter Mietspiegel steht auch bei Vergleichswohnungen darin (§ 558a Abs. 3 BGB).
import { expect, test } from 'vitest'
import type { RentFeatureEffect, RentIncreaseBasis, RentIncreasePlan } from './types'
import { rentIncreaseLetterView } from './rentIncreaseLetter'
import { monthSoll } from '../../shared/monthRate.ts'
import { fmtEuro } from './api'

import { BASIS, PLAN, QUALIFIED } from './testing/rentIncreaseBasis'
const text = (b: RentIncreaseBasis): string => {
  const v = rentIncreaseLetterView(b)
  return [v.subject, v.salutation, ...v.paragraphs, v.greeting, v.signature].join('\n').replace(/\u00a0/g, ' ')
}
// Beträge tragen ein geschütztes Leerzeichen vor dem €.
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/\u00a0/g, ' '))

test('Vergleichsmiete: Pflichtangaben aus der Grundlage, Zustimmungsfrist mit dem verlängerten Ende, Klage sachlich', () => {
  const v = rentIncreaseLetterView(BASIS)
  const t = text(BASIS)
  expect(v.subject).toBe('Mieterhöhungsverlangen nach § 558 BGB, Bitte um Zustimmung')
  expect(v.head.recipient).toEqual(['Anna und Ben Becker', 'Lindenweg 12', '12345 Musterstadt'])
  expect(v.head.sender).toBe('Max Vermieter')
  expect(t).toMatch(/Ich bitte Sie, einer Erhöhung der monatlichen Nettokaltmiete für die Wohnung EG, Lindenweg 12, 12345 Musterstadt nach § 558 BGB/)
  expect(t).toMatch(/bisher 500,00 €, bei einer Wohnfläche von 60 m² also 8,33 € je m²/)
  expect(t).toMatch(/ab Februar 2027 580,00 € betragen, das sind 9,66 € je m² und 80,00 € mehr im Monat/)
  expect(t).toMatch(/Kappungsgrenze ist eingehalten.*höchstens 20 %.*Am 01\.02\.2024 betrug sie 500,00 €; zulässig sind danach höchstens 600,00 €/)
  expect(t).toMatch(/bei Zugang am 20\.11\.2026 also bis zum 01\.02\.2027/)
  expect(t).toMatch(/ab dem 01\.02\.2027 zu zahlen/)
  expect(t).toMatch(/sieht das Gesetz vor, dass der Vermieter innerhalb von 3 weiteren Monaten auf Zustimmung klagen kann \(§ 558b Abs\. 2 BGB\)/)
  expect(t).toMatch(/Vorauszahlungen auf die Betriebskosten von 150,00 € und auf die Heiz- und Warmwasserkosten von 60,00 € bleiben unverändert/)
  expect(t).toMatch(/Für Rückfragen bin ich gern erreichbar\./)
  // Schweigen gilt nirgends als Zustimmung.
  expect(t).not.toMatch(/gilt als (zugestimmt|Zustimmung)|stillschweigend/)
  expect(plain(v.consentForm?.lines.join(' '))).toMatch(/von 500,00 € auf 580,00 € ab Februar 2027/)
})

test('Vergleichswohnungen als Begründung: Tabelle mit Anschrift und Lage, und der qualifizierte Mietspiegel steht trotzdem darin', () => {
  const v = rentIncreaseLetterView(BASIS)
  expect(plain(v.comparables?.rows)).toEqual([
    { address: 'Ahornweg 3, 12345 Musterstadt', location: '1. OG links', area: '58 m²', perM2: '10,20 €' },
    { address: 'Ahornweg 5, 12345 Musterstadt', location: 'EG rechts', area: '62 m²', perM2: '10,10 €' },
    { address: 'Birkenstraße 8, 12345 Musterstadt', location: '2. OG Mitte', area: '60 m²', perM2: '10,50 €' },
  ])
  expect(v.paragraphs[v.comparables?.after ?? -1]).toMatch(/^Zur Begründung nenne ich drei vergleichbare Wohnungen/)
  const t = text(BASIS)
  expect(t).toMatch(/qualifizierten Mietspiegel „Qualifizierter Mietspiegel Musterstadt 2025“ \(Stand April 2025\)\. Darin ist die Wohnung einzuordnen in: Baujahr 1950 bis 1964, mittlere Lage\. Die Spanne dieses Feldes reicht von 8,50 € bis 11,00 € je m²\. Der Mietspiegel ist allgemein zugänglich: www\.musterstadt\.de\/mietspiegel\./)
  expect(t).toMatch(/Nach § 558a Abs\. 3 BGB teile ich Ihnen seine Angaben/)
})

test('Mietspiegel ohne Angabe, wo er zugänglich ist: Er liegt bei; mehrere Vermieter sprechen in der Mehrzahl', () => {
  const b: RentIncreaseBasis = { ...BASIS, sender: { ...BASIS.sender, name: 'Max und Erika Vermieter' }, letter: { ...BASIS.letter, severalLandlords: true, justification: 'survey', comparables: [], qualifiedSurvey: 'no', qualified: null, survey: { ...QUALIFIED, name: 'Mietspiegel Musterstadt', availableAt: '', rangeLowCentsPerM2: null, rangeHighCentsPerM2: null } } }
  const t = text(b)
  expect(t).toMatch(/^Wir bitten Sie/m)
  expect(t).toMatch(/ergibt sich aus dem Mietspiegel „Mietspiegel Musterstadt“ \(Stand April 2025\)\..*Der Mietspiegel liegt diesem Schreiben bei\./)
  expect(t).not.toMatch(/Spanne/)
  expect(t).not.toMatch(/§ 558a Abs\. 3/)
})

test('Inklusivmiete: Betriebskostenanteil und Vergleichsrechnung (VIII ZR 108/20)', () => {
  const plan: RentIncreasePlan = { ...PLAN, newCents: 66000, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: 8000, limitCents: 68000 } }
  const t = text({ ...BASIS, plan, inclusive: true, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 0 } })
  expect(t).toMatch(/In der Miete sind Betriebskosten enthalten; auf die Wohnung entfallen davon 80,00 € im Monat\. Ohne sie beträgt die bisherige Miete 420,00 €, die neue 580,00 €/)
  expect(t).toMatch(/Vergleichsmiete von 10,00 € je m² ergibt für 60 m² 600,00 €, zuzüglich der enthaltenen Betriebskosten von 80,00 € also 680,00 €/)
  expect(t).not.toMatch(/Vorauszahlungen/)
})

test('Inklusivmiete: Der Gesamtbetrag heißt nicht Nettokaltmiete, auch nicht in der Zustimmungserklärung (Durchsicht M2)', () => {
  const plan: RentIncreasePlan = { ...PLAN, newCents: 66000, comparison: { centsPerM2: 1000, areaM2: 60, rentCents: 60000, operatingCostsCents: 8000, limitCents: 68000 } }
  const b: RentIncreaseBasis = { ...BASIS, plan, inclusive: true, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 0 }, letter: { ...BASIS.letter, justification: 'expert', expert: { name: 'Dipl.-Ing. Muster', date: '2026-10-01' }, comparables: [], qualifiedSurvey: 'no', qualified: null } }
  const v = rentIncreaseLetterView(b)
  expect(plain(v.paragraphs[0])).toMatch(/einer Erhöhung der monatlichen Miete \(einschließlich Betriebskosten\) für die Wohnung EG/)
  expect(text(b)).not.toMatch(/Nettokaltmiete/)
  const form = plain(v.consentForm?.lines.join(' ') ?? '')
  expect(form).toMatch(/Der Erhöhung der monatlichen Miete einschließlich Betriebskosten \(darin 80,00 € Betriebskosten\) für die Wohnung EG, Lindenweg 12, 12345 Musterstadt von 500,00 € auf 660,00 € ab Februar 2027/)
  expect(form).not.toMatch(/Nettokaltmiete/)
  // Ohne Inklusivmiete bleibt es die Nettokaltmiete.
  expect(plain(rentIncreaseLetterView(BASIS).consentForm?.lines.join(' ') ?? '')).toMatch(/monatlichen Nettokaltmiete für die Wohnung/)
})

test('Mehrzahl nur nach der Angabe „mehrere Vermieter“, nicht nach dem Namen (Durchsicht S3)', () => {
  const sender = { ...BASIS.sender, name: 'Max und Erika Vermieter' }
  expect(text({ ...BASIS, sender })).toMatch(/^Ich bitte Sie/m)
  expect(text({ ...BASIS, sender })).toMatch(/nenne ich drei/)
  const we = { ...BASIS, sender: { ...BASIS.sender, name: 'Max Vermieter' }, letter: { ...BASIS.letter, severalLandlords: true } }
  expect(text(we)).toMatch(/^Wir bitten Sie/m)
  expect(text(we)).toMatch(/nennen wir drei/)
  expect(text(we)).toMatch(/Bitte teilen Sie uns/)
})

test('Nachdruck nach dem Versand: dasselbe Schreiben wie der Entwurf, auch bei anderem tatsächlichem Zugang (Durchsicht M1)', () => {
  const sentPlan: RentIncreasePlan = { ...PLAN, receivedOn: '2026-11-25', today: '2026-11-25' }
  expect(rentIncreaseLetterView({ ...BASIS, sentPlan })).toEqual(rentIncreaseLetterView(BASIS))
  expect(text({ ...BASIS, sentPlan })).toMatch(/bei Zugang am 20\.11\.2026 also bis zum 01\.02\.2027/)
})

test('Indexmiete: beide Indexwerte mit Monat und Basis, bisherige und neue Miete, Erhöhung in Euro, ab Monat; keine Zustimmungserklärung', () => {
  const plan: RentIncreasePlan = { ...PLAN, kind: 'index', consent: null, cap: null, comparison: null, currentCents: 77153, newCents: 79988, effectiveFrom: '2027-01', index: { from: { month: '2024-12', value: 106.1, base: 2020 }, to: { month: '2026-10', value: 110, base: 2020 } } }
  const b: RentIncreaseBasis = { ...BASIS, plan, rentCap: null, letter: { ...BASIS.letter, justification: null, comparables: [], qualifiedSurvey: null, qualified: null, extraParagraph: '' } }
  const v = rentIncreaseLetterView(b)
  const t = text(b)
  expect(v.subject).toBe('Anpassung der Miete nach § 557b BGB (Indexmiete)')
  expect(t).toMatch(/106,1 Punkte im Dezember 2024 \(Basis 2020 = 100\)\. Im Oktober 2026 betrug er 110,0 Punkte \(Basis 2020 = 100\)\./)
  expect(t).not.toMatch(/zuletzt veröffentlicht/)
  expect(t).toMatch(/bisherige Nettokaltmiete von 771,53 € ändert sich .* auf 799,88 €.*Erhöhung um 28,35 € im Monat/)
  expect(t).toMatch(/ab dem 01\.01\.2027 zu zahlen/)
  expect(v.consentForm).toBeNull()
  expect(v.comparables).toBeNull()
})

test('Merkmale (#831): Herleitung der Vergleichsmiete mit Zu- und Abschlägen, vom Mieter Geschaffenes außer Betracht, ohne ich/wir', () => {
  const lowered: RentFeatureEffect = { label: 'Einfachverglasung', kind: 'percent', amount: -500, byTenant: false, centsPerM2: -50 }
  const balcony: RentFeatureEffect = { label: 'Balkon', kind: 'perM2', amount: 20, byTenant: false, centsPerM2: 20 }
  const own: RentFeatureEffect = { label: 'Bad vom Mieter modernisiert', kind: 'percent', amount: 1000, byTenant: true, centsPerM2: null }
  const withFeatures = (features: RentFeatureEffect[], centsPerM2: number): RentIncreaseBasis =>
    ({ ...BASIS, plan: { ...PLAN, comparison: { centsPerM2, areaM2: 60, rentCents: centsPerM2 * 60, operatingCostsCents: null, limitCents: centsPerM2 * 60, baseCentsPerM2: 1000, features } } })
  const v = rentIncreaseLetterView(withFeatures([lowered, balcony, own], 970))
  const at = v.paragraphs.findIndex((p) => p.includes('mit Zu- und Abschlägen'))
  const derivation = (v.paragraphs[at] ?? '').replace(/ /g, ' ')
  expect(derivation).toBe('Die ortsübliche Vergleichsmiete von 9,70 € je m² ergibt sich aus dem Ausgangswert von 10,00 € je m² mit Zu- und Abschlägen für Merkmale der Wohnung (§ 558 Abs. 2 BGB): Abschlag für „Einfachverglasung“ 5 %, also − 0,50 € je m²; Zuschlag für „Balkon“ + 0,20 € je m². Zu- und Abschläge in Prozent sind zu Ihren Gunsten auf den Cent gerundet. Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: „Bad vom Mieter modernisiert“.')
  expect(derivation).not.toMatch(/\b(ich|wir|uns|mir)\b/i)
  // Die Tabelle der Vergleichswohnungen steht weiter hinter dem Absatz der Begründung, die Herleitung danach.
  expect(v.paragraphs[v.comparables?.after ?? -1]?.replace(/ /g, ' ')).toMatch(/drei vergleichbare Wohnungen.*Danach beträgt der Ausgangswert der ortsüblichen Vergleichsmiete 10,00 € je m²\./)
  const survey: RentIncreaseBasis = { ...withFeatures([lowered], 950), letter: { ...BASIS.letter, justification: 'survey', comparables: [], survey: QUALIFIED, qualifiedSurvey: 'yes', qualified: null } }
  expect(text(survey)).toMatch(/Der Ausgangswert der ortsüblichen Vergleichsmiete von 10,00 € je m² ergibt sich aus dem qualifizierten Mietspiegel/)
  expect(at).toBe((v.comparables?.after ?? 0) + 1)
  // Nur vom Mieter Geschaffenes: kein Zu- oder Abschlag, nur der Satz dazu.
  // Durchsicht S2: Der Satz behauptet nicht, der Wert gelte für die Wohnung ohne die Ausstattung; das prüft Mietfuchs nicht.
  expect(text(withFeatures([own], 1000))).toMatch(/Bei der ortsüblichen Vergleichsmiete von 10,00 € je m² bleibt außer Betracht, was Sie auf eigene Kosten geschaffen haben: „Bad vom Mieter modernisiert“\./)
  expect(text(withFeatures([own], 1000))).not.toMatch(/gilt für die Wohnung ohne/)
  // Nur Euro je m²: kein Satz zur Rundung (Durchsicht K1).
  expect(text(withFeatures([balcony], 1020))).not.toMatch(/gerundet/)
  // Gutachten und Mietdatenbank nennen die Vergleichsmiete der Wohnung selbst (Durchsicht S1): kein „ergibt sich aus“ für den Ausgangswert.
  const expert: RentIncreaseBasis = { ...withFeatures([balcony], 1020), letter: { ...BASIS.letter, justification: 'expert', comparables: [], expert: { name: 'Dr. Muster', date: '2026-10-01' } } }
  expect(text(expert)).toMatch(/Das Gutachten des öffentlich bestellten und vereidigten Sachverständigen Dr\. Muster vom 01\.10\.2026 nennt für die Wohnung eine ortsübliche Vergleichsmiete von 10,00 € je m²; davon gehen die Zu- und Abschläge unten aus\./)
  expect(text(expert)).not.toMatch(/Ausgangswert der ortsüblichen Vergleichsmiete von 10,00 € je m² ergibt sich aus dem Gutachten/)
  // Ohne Merkmale kein Absatz dazu.
  expect(text(BASIS)).not.toMatch(/Ausgangswert|eigene Kosten/)
})

test('#829 Stellplatz als eigener Posten: bleibt unverändert, das Schreiben nennt Wohnung und Stellplatz zusammen', () => {
  const t = text({ ...BASIS, prepayments: { ...BASIS.prepayments, parkingCents: 5000, parkingLabel: 'Garage 3' } })
  expect(t).toMatch(/Die Miete für den Stellplatz \(Garage 3\) von 50,00 € im Monat bleibt unverändert\./)
  expect(t).toMatch(/Nettokaltmiete und Stellplatz zusammen steigen von 550,00 € auf 630,00 € im Monat/)
  // Kein „ich/wir“ im neuen Satz, und ohne Stellplatz kein Wort davon.
  expect(t).not.toMatch(/Stellplatz[^.]*\b(ich|wir)\b/i)
  expect(text(BASIS)).not.toMatch(/Stellplatz/)
})

test('#793 Eigene Texte: Betreff, Anrede, Einleitung, Schluss und Gruß mit Platzhaltern; die festen Absätze bleiben', () => {
  const plainView = rentIncreaseLetterView(BASIS)
  const b: RentIncreaseBasis = {
    ...BASIS,
    texts: {
      subject: 'Mieterhöhung für {Wohnung} ab {AbMonat}',
      salutation: 'Liebe {Mieter},',
      intro: 'wie im Oktober besprochen, {Anrede} hier das Schreiben.',
      closing: 'Bei Fragen erreichen Sie {Vermieter} unter 0123 456. Stand {Datum}, bisher {BisherigeMiete}, neu {NeueMiete}, {Objekt}.',
      greeting: 'Viele Grüße',
    },
  }
  const v = plain(rentIncreaseLetterView(b))
  expect(v.subject).toBe('Mieterhöhung für EG ab Februar 2027')
  expect(v.salutation).toBe('Liebe Anna und Ben Becker,')
  expect(v.paragraphs[0]).toBe('wie im Oktober besprochen, Guten Tag Anna und Ben Becker, hier das Schreiben.')
  expect(v.paragraphs.at(-1)).toBe('Bei Fragen erreichen Sie Max Vermieter unter 0123 456. Stand 20.11.2026, bisher 500,00 €, neu 580,00 €, Lindenweg 12, 12345 Musterstadt.')
  expect(v.paragraphs.at(-2)).toBe('Für Rückfragen bin ich gern erreichbar.')
  expect(v.greeting).toBe('Viele Grüße')
  // Die festen Absätze stehen unverändert dazwischen, die Tabelle der Vergleichswohnungen rückt mit.
  expect(v.paragraphs.slice(1, -1)).toEqual(plain(plainView.paragraphs))
  expect(v.paragraphs[v.comparables?.after ?? -1]).toMatch(/^Zur Begründung nenne ich drei vergleichbare Wohnungen/)
})

test('#793 Eigene Texte: die Vorgaben ergeben das Schreiben Wort für Wort wie ohne Angabe, auch bei der Indexmiete', () => {
  const defaults = { subject: '{Art}', salutation: '{Anrede}', intro: '', closing: '', greeting: 'Mit freundlichen Grüßen' }
  expect(rentIncreaseLetterView({ ...BASIS, texts: defaults })).toEqual(rentIncreaseLetterView(BASIS))
  const plan: RentIncreasePlan = { ...PLAN, kind: 'index', consent: null, cap: null, comparison: null, effectiveFrom: '2027-01', index: { from: { month: '2024-12', value: 106.1, base: 2020 }, to: { month: '2026-10', value: 110, base: 2020 } } }
  const index: RentIncreaseBasis = { ...BASIS, plan, request: { kind: 'index' } }
  expect(rentIncreaseLetterView({ ...index, texts: defaults })).toEqual(rentIncreaseLetterView(index))
  expect(rentIncreaseLetterView({ ...index, texts: { ...defaults, subject: '{Art} zum {AbMonat}' } }).subject).toBe('Anpassung der Miete nach § 557b BGB (Indexmiete) zum Januar 2027')
})

test('#793 Eigene Texte: ergibt Betreff, Anrede oder Gruß eingesetzt nichts, steht die Vorgabe da', () => {
  const v = rentIncreaseLetterView({ ...BASIS, sender: { ...BASIS.sender, name: '' }, texts: { subject: '{Vermieter}', salutation: '{Vermieter}', intro: '', closing: '', greeting: '{Vermieter}' } })
  const plainView = rentIncreaseLetterView({ ...BASIS, sender: { ...BASIS.sender, name: '' } })
  expect([v.subject, v.salutation, v.greeting]).toEqual([plainView.subject, plainView.salutation, plainView.greeting])
})

// Praxistest 0.22: Das Schreiben sagte „Vorauszahlungen … von 220,00 € bleiben unverändert“, während das Anschreiben der
// Abrechnung an denselben Mieter 273,00 € ab Februar 2027 angekündigt hatte (noch nicht in der Staffel). Mit einer
// angekündigten Anpassung nennt das Schreiben sie statt des alten Betrags.
test('angekündigte Anpassung der Vorauszahlung: kein „bleiben unverändert“ mit altem Betrag', () => {
  const b: RentIncreaseBasis = { ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 0, announced: { cents: 27300, from: '2027-02' } } }
  const t = text(b)
  expect(t).not.toMatch(/bleiben unverändert/)
  expect(t).not.toMatch(/220,00 €/)
  expect(t).toMatch(/Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht\. Ihre Anpassung auf 273,00 € ab Februar 2027 haben wir Ihnen mit der Betriebskostenabrechnung mitgeteilt\./)
})

// Durchsicht S2: neutral ohne Betrag, wenn die Ankündigung erst nach dem Wirksamwerden übernommen ist; Weg d: mit
// getrennter Heizvorauszahlung nennt der Satz sie weiter.
test('angekündigte Anpassung: neutral ohne Betrag, mit Teil oder getrennter Heizvorauszahlung', () => {
  const neutral = text({ ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 0, announced: { neutral: true } } })
  expect(neutral).toMatch(/Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht\./)
  expect(neutral).not.toMatch(/220,00 €|bleiben unverändert/)
  const part = text({ ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 6000, announced: { cents: 27300, from: '2027-02', heatingCents: 7300 } } })
  expect(part).toMatch(/Ihre Anpassung auf 273,00 € ab Februar 2027, davon 73,00 € auf die Heiz- und Warmwasserkosten, haben wir Ihnen/)
  const wayD = text({ ...BASIS, prepayments: { ...BASIS.prepayments, operatingCents: 22000, heatingCents: 6000, announced: { cents: 27300, from: '2027-02' } } })
  expect(wayD).toMatch(/Die Vorauszahlung auf die Heiz- und Warmwasserkosten von 60,00 € bleibt unverändert\./)
})

// #1041: Die Ausstattung der Vergleichswohnungen ist keine Pflichtangabe (Register bgb.rent-comparables-equipment); wer sie
// einträgt, findet sie in einem Absatz nach der Tabelle, je Wohnung mit Anschrift und Lage. Ohne Angabe kein Wort davon.
test('#1041 Ausstattung der Vergleichswohnungen: ein Absatz nach der Tabelle, nur mit Angabe', () => {
  const [a, b, c] = BASIS.letter.comparables
  if (!a || !b || !c) return expect.unreachable()
  const withEquipment: RentIncreaseBasis = { ...BASIS, letter: { ...BASIS.letter, comparables: [{ ...a, equipment: 'Balkon, Einbauküche', unitId: 'u1' }, b, { ...c, equipment: 'Bad mit Fenster' }] } }
  const v = plain(rentIncreaseLetterView(withEquipment))
  const at = v.comparables?.after ?? -1
  expect(v.paragraphs[at + 1]).toBe('Zur Ausstattung der Vergleichswohnungen: in der Wohnung Ahornweg 3, 12345 Musterstadt (1. OG links) Balkon, Einbauküche; in der Wohnung Birkenstraße 8, 12345 Musterstadt (2. OG Mitte) Bad mit Fenster.')
  // Die Kennung der Wohnung des Bestands steht nirgends im Schreiben.
  expect(JSON.stringify(v)).not.toMatch(/u1/)
  expect(text(BASIS)).not.toMatch(/Ausstattung/)
})

// #1041: Aufschlüsselung zum Einschalten: Monatsbetrag ohne und mit der Erhöhung, mit Stellplatz, Vorauszahlungen und der
// Vergütung als Hauswart (mit der Miete verrechnet); ein Satz sagt, dass das Schreiben die Vorauszahlungen und die übrigen
// Vereinbarungen nicht ändert (VIII ZR 108/20 Rn. 18 f.: kein Angebot zur Änderung der Mietstruktur).
test('#1041 Aufschlüsselung: Monatsbetrag ohne und mit Erhöhung, nur eingeschaltet', () => {
  expect(rentIncreaseLetterView(BASIS).breakdown).toBeUndefined()
  const b: RentIncreaseBasis = { ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { ...BASIS.prepayments, parkingCents: 5000, parkingLabel: 'Garage 3', caretakerCents: 8000 } }
  const v = plain(rentIncreaseLetterView(b))
  const d = v.breakdown ?? expect.unreachable()
  expect(v.paragraphs[d.after]).toBe('Zur Übersicht, was Sie ab Februar 2027 im Monat zahlen, ohne und mit der Erhöhung. Die Übersicht dient nur Ihrer Information: Die Vorauszahlungen und die übrigen Vereinbarungen des Mietvertrags ändert dieses Schreiben nicht.')
  expect(d.head).toEqual(['', 'Ohne Erhöhung', 'Mit Erhöhung'])
  expect(d.rows).toEqual([
    { label: 'Nettokaltmiete', before: '500,00 €', after: '580,00 €' },
    { label: 'Stellplatz (Garage 3)', before: '50,00 €', after: '50,00 €' },
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
    { label: 'Summe im Monat', before: '760,00 €', after: '840,00 €', total: true },
    { label: 'Abzüglich Ihrer Vergütung als Hauswart', before: '− 80,00 €', after: '− 80,00 €' },
    { label: 'Zu zahlen im Monat', before: '680,00 €', after: '760,00 €', total: true },
  ])
  // Die Aufschlüsselung steht nach dem Satz zu den Vorauszahlungen, vor dem Zusatzabsatz.
  expect(v.paragraphs[d.after - 1]).toMatch(/Vorauszahlungen .* bleiben unverändert/)
  expect(v.paragraphs[d.after + 1]).toBe('Für Rückfragen bin ich gern erreichbar.')
})

test('#1041 Aufschlüsselung: angekündigte Vorauszahlung ab dem Monat, Pauschale, Indexmiete', () => {
  const announced = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 22000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 27300, from: '2027-02', heatingCents: 7300 } } }))
  // Durchsicht 6: die Staffeln, die Ankündigung nur im Satz über der Tabelle.
  expect(announced.breakdown?.rows.slice(1, 3)).toEqual([
    { label: 'Vorauszahlung auf die Betriebskosten', before: '220,00 €', after: '220,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
  ])
  expect(announced.paragraphs[announced.breakdown?.after ?? -1]).toMatch(/ Die mit der Betriebskostenabrechnung mitgeteilte Vorauszahlung von 273,00 € ab Februar 2027 ist in dieser Übersicht noch nicht berücksichtigt\.$/)
  const later = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 22000, heatingCents: 0, flatRateCents: 0, announced: { cents: 27300, from: '2027-05' } } }))
  expect(later.breakdown?.rows[1]).toEqual({ label: 'Vorauszahlung auf die Betriebskosten', before: '220,00 €', after: '220,00 €' })
  const flat = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 12000 } }))
  expect(flat.breakdown?.rows).toEqual([
    { label: 'Nettokaltmiete', before: '500,00 €', after: '580,00 €' },
    { label: 'Betriebskostenpauschale', before: '120,00 €', after: '120,00 €' },
    { label: 'Summe im Monat', before: '620,00 €', after: '700,00 €', total: true },
  ])
  const plan: RentIncreasePlan = { ...PLAN, kind: 'index', consent: null, cap: null, comparison: null, effectiveFrom: '2027-01', index: { from: { month: '2024-12', value: 106.1, base: 2020 }, to: { month: '2026-10', value: 110, base: 2020 } } }
  const index = plain(rentIncreaseLetterView({ ...BASIS, plan, request: { kind: 'index' }, letter: { ...BASIS.letter, breakdown: true, justification: null, comparables: [], qualifiedSurvey: null, qualified: null } }))
  expect(index.breakdown?.head).toEqual(['', 'Ohne Anpassung', 'Mit Anpassung'])
  expect(index.paragraphs[index.breakdown?.after ?? -1]).toMatch(/^Zur Übersicht, was Sie ab Januar 2027 im Monat zahlen, ohne und mit der Anpassung\./)
})

// Durchsicht #1041 M1: Bei gemischtem Modell (Pauschale für einen Teil, Vorauszahlung für den anderen) steht jede Rate
// mit ihrem Namen da, im Satz und in der Aufschlüsselung. Nur neue Grundlagen tragen `flatRateCovers`; ohne bleibt der
// Satz von vorher (rentIncreaseLetter.frozen.test.ts).
test('#1041 gemischtes Modell: jede Rate mit Namen, im Satz und in der Aufschlüsselung', () => {
  const cold = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 0, heatingCents: 6000, flatRateCents: 12000, flatRateCovers: 'operating' } }))
  expect(cold.paragraphs).toContain('Die Betriebskostenpauschale von 120,00 € und die monatliche Vorauszahlung auf die Heiz- und Warmwasserkosten von 60,00 € bleiben unverändert.')
  expect(cold.breakdown?.rows).toEqual([
    { label: 'Nettokaltmiete', before: '500,00 €', after: '580,00 €' },
    { label: 'Betriebskostenpauschale', before: '120,00 €', after: '120,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
    { label: 'Summe im Monat', before: '680,00 €', after: '760,00 €', total: true },
  ])
  const warm = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 15000, heatingCents: 0, flatRateCents: 7000, flatRateCovers: 'heating' } }))
  expect(warm.paragraphs).toContain('Die Pauschale für Heizung und Warmwasser von 70,00 € und die monatliche Vorauszahlung auf die Betriebskosten von 150,00 € bleiben unverändert.')
  expect(warm.breakdown?.rows.slice(1, 4)).toEqual([
    { label: 'Pauschale für Heizung und Warmwasser', before: '70,00 €', after: '70,00 €' },
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Summe im Monat', before: '720,00 €', after: '800,00 €', total: true },
  ])
  const both = plain(rentIncreaseLetterView({ ...BASIS, prepayments: { operatingCents: 0, heatingCents: 0, flatRateCents: 15000, flatRateCovers: 'both' } }))
  expect(both.paragraphs).toContain('Die Pauschale für die Betriebskosten einschließlich Heizung und Warmwasser von 150,00 € im Monat bleibt unverändert.')
  // Ohne Merkmal (vor der Durchsicht angelegt): der Satz von vorher.
  const old = plain(rentIncreaseLetterView({ ...BASIS, prepayments: { operatingCents: 0, heatingCents: 6000, flatRateCents: 12000 } }))
  expect(old.paragraphs).toContain('Die Betriebskostenpauschale von 120,00 € im Monat bleibt unverändert.')
})

// Durchsicht #1041 S1: Verrechnet wird höchstens, was im Monat zu zahlen wäre (wie `caretakerFeeInMonth` im Mietkonto);
// den Rest erhält der Mieter getrennt, das sagt ein Satz unter der Tabelle. „Zu zahlen“ ist nie negativ.
test('#1041 Aufschlüsselung: Vergütung als Hauswart höchstens bis zum Monatsbetrag, Rest getrennt', () => {
  const b: RentIncreaseBasis = { ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 15000, heatingCents: 0, flatRateCents: 0, caretakerCents: 70000 } }
  const d = plain(rentIncreaseLetterView(b)).breakdown ?? expect.unreachable()
  expect(d.rows.slice(-2)).toEqual([
    { label: 'Abzüglich Ihrer Vergütung als Hauswart', before: '− 650,00 €', after: '− 700,00 €' },
    { label: 'Zu zahlen im Monat', before: '0,00 €', after: '30,00 €', total: true },
  ])
  expect(d.note).toBe('Den Rest Ihrer Vergütung als Hauswart, ohne die Erhöhung 50,00 € im Monat, erhalten Sie getrennt.')
  const fits = plain(rentIncreaseLetterView({ ...b, prepayments: { ...b.prepayments, caretakerCents: 8000 } })).breakdown
  expect(fits?.note).toBeUndefined()
})

// Durchsicht #1041 K2: Der Satz, dass das Schreiben Vorauszahlungen und Vertrag nicht ändert, trägt die Aufschlüsselung
// (VIII ZR 108/20 Rn. 19); eigene Texte nehmen ihn nicht weg.
test('#1041 Aufschlüsselung: der Schutzsatz bleibt auch mit eigenen Texten', () => {
  const v = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, texts: { subject: 'Betreff', salutation: 'Hallo,', intro: '', closing: '', greeting: 'Gruß' } }))
  expect(v.paragraphs[v.breakdown?.after ?? -1]).toMatch(/ändert dieses Schreiben nicht\.$/)
})

// Durchsicht 2 zu #1041, M1: Eine Gesamtabrechnung kündigt einen Betrag für die ganze Vorauszahlung an. Der Satz sagt nicht,
// die Heizvorauszahlung bleibe. Durchsicht 6: Die Übersicht nennt die Staffeln (`monthSoll`), die Ankündigung ein Satz.
test('#1041 Aufschlüsselung: angekündigter Betrag für die ganze Vorauszahlung, ohne Teile', () => {
  const pre = { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 23000, from: '2027-01', coversHeating: true } }
  const v = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: pre }))
  expect(v.breakdown?.rows).toEqual([
    { label: 'Nettokaltmiete', before: '500,00 €', after: '580,00 €' },
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
    { label: 'Summe im Monat', before: '710,00 €', after: '790,00 €', total: true },
  ])
  const soll = monthSoll({ start: '2020-01-01', end: null, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], prepayments: [{ from: '2020-01', monthlyCents: 15000 }], heatingPrepayments: [{ from: '2020-01', monthlyCents: 6000 }] }, '2027-02')
  expect(fmtEuro(soll.baseRent + soll.prepayment + soll.heatingPrepayment).replace(/\u00a0/g, ' ')).toBe(v.breakdown?.rows[3]?.before)
  expect(v.paragraphs[v.breakdown?.after ?? -1]).toMatch(/Vorauszahlung von 230,00 € ab Januar 2027 ist in dieser Übersicht noch nicht berücksichtigt\.$/)
  const sentence = v.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen')) ?? ''
  expect(sentence).not.toMatch(/Heiz- und Warmwasserkosten von 60,00 € bleibt unverändert/)
  expect(sentence).toMatch(/gilt Ihren Vorauszahlungen insgesamt/)
  // Ein Vermieter: „ich“; mehrere: „wir“ (nur neue Grundlagen, die `coversHeating` tragen).
  expect(sentence).toMatch(/habe ich Ihnen mit der Betriebskostenabrechnung mitgeteilt/)
  const we = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, severalLandlords: true }, prepayments: pre }))
  expect(we.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toMatch(/haben wir Ihnen/)
  // Nur die übrige Vorauszahlung angekündigt: dieselben Zeilen, der Satz nennt die Ankündigung.
  const cold = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { ...pre, announced: { cents: 17000, from: '2027-01', coversHeating: false } } }))
  expect(cold.breakdown?.rows).toEqual(v.breakdown?.rows)
})

// Durchsicht 3 zu #1041, S und K2: Weg d. Die Betriebskostenabrechnung kündigt nur die übrigen Betriebskosten an, die
// Heizkostenabrechnung die Heizvorauszahlung. Der Satz nennt beides; die Aufschlüsselung die Staffeln (Durchsicht 6).
test('#1041 Aufschlüsselung: Weg d mit Ankündigung der Heizkostenabrechnung', () => {
  const pre = { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 17000, from: '2027-01', coversHeating: false }, announcedHeating: { cents: 7500, from: '2027-01' } }
  const v = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: pre }))
  expect(v.breakdown?.rows.slice(1)).toEqual([
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
    { label: 'Summe im Monat', before: '710,00 €', after: '790,00 €', total: true },
  ])
  const sentence = v.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen')) ?? ''
  expect(sentence).toBe('Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht. Ihre neue Vorauszahlung auf die übrigen Betriebskosten von 170,00 € ab Januar 2027 habe ich Ihnen mit der Betriebskostenabrechnung mitgeteilt. Ihre neue Vorauszahlung auf die Heiz- und Warmwasserkosten von 75,00 € ab Januar 2027 habe ich Ihnen mit der Heizkostenabrechnung mitgeteilt.')
  // Nur die Heizkostenabrechnung kündigt an.
  const only = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announcedHeating: { cents: 7500, from: '2027-01' } } }))
  expect(only.breakdown?.rows.at(-1)).toEqual({ label: 'Summe im Monat', before: '710,00 €', after: '790,00 €', total: true })
  expect(only.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toBe('Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht. Die Vorauszahlung auf die Betriebskosten von 150,00 € bleibt unverändert. Ihre neue Vorauszahlung auf die Heiz- und Warmwasserkosten von 75,00 € ab Januar 2027 habe ich Ihnen mit der Heizkostenabrechnung mitgeteilt.')
  // Weg d ohne Ankündigung der Heizung: Die Heizvorauszahlung bleibt.
  const cold = plain(rentIncreaseLetterView({ ...BASIS, prepayments: { ...pre, announcedHeating: undefined } }))
  expect(cold.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toMatch(/übrigen Betriebskosten von 170,00 € ab Januar 2027 habe ich Ihnen mit der Betriebskostenabrechnung mitgeteilt\. Die Vorauszahlung auf die Heiz- und Warmwasserkosten von 60,00 € bleibt unverändert\.$/)
})

// Durchsicht 6 zu #1041: Die Aufschlüsselung nimmt nur die Beträge der Staffeln im Monat des Wirksamwerdens, auch wenn eine
// Ankündigung samt Heizteil vorliegt; der Satz über der Tabelle nennt die Ankündigung, die die Staffel noch nicht trägt.
test('#1041 Aufschlüsselung nach den Staffeln, Ankündigung nur im Satz', () => {
  const pre = { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 23000, from: '2027-05', heatingCents: 6000, coversHeating: true }, announcedHeating: { cents: 8000, from: '2028-05' } }
  const v = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: pre }))
  expect(v.breakdown?.rows.slice(1)).toEqual([
    { label: 'Vorauszahlung auf die Betriebskosten', before: '150,00 €', after: '150,00 €' },
    { label: 'Vorauszahlung auf die Heiz- und Warmwasserkosten', before: '60,00 €', after: '60,00 €' },
    { label: 'Summe im Monat', before: '710,00 €', after: '790,00 €', total: true },
  ])
  // Die Heizankündigung gilt erst nach dem Wirksamwerden (BASIS: Februar 2027), keine schon im Monat davor.
  expect(v.paragraphs.find((x) => x.startsWith('Zur Übersicht'))).not.toMatch(/berücksichtigt/)
  const later = plain(rentIncreaseLetterView({ ...BASIS, plan: { ...BASIS.plan, effectiveFrom: '2028-08' }, letter: { ...BASIS.letter, breakdown: true }, prepayments: pre }))
  expect(later.paragraphs.find((x) => x.startsWith('Zur Übersicht'))).toMatch(/ Die mit der Betriebskostenabrechnung mitgeteilte Vorauszahlung von 230,00 € ab Mai 2027 und die mit der Heizkostenabrechnung mitgeteilte Vorauszahlung auf die Heiz- und Warmwasserkosten von 80,00 € ab Mai 2028 sind in dieser Übersicht noch nicht berücksichtigt\.$/)
  // Ohne Aufschlüsselung kein Satz dazu.
  expect(plain(rentIncreaseLetterView({ ...BASIS, plan: { ...BASIS.plan, effectiveFrom: '2028-08' }, prepayments: pre })).paragraphs.join(' ')).not.toMatch(/berücksichtigt/)
})

// Durchsicht 4 zu #1041, K2: Übernimmt die Heizstaffel die Ankündigung erst nach dem Wirksamwerden, nennt der Satz auch
// die Heizvorauszahlung von jetzt.
test('#1041 neutrale Heizankündigung ohne Ankündigung der Betriebskosten', () => {
  const v = plain(rentIncreaseLetterView({ ...BASIS, prepayments: { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announcedHeating: { neutral: true } } }))
  expect(v.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toBe('Die monatlichen Vorauszahlungen auf die Betriebskosten von 150,00 € und auf die Heiz- und Warmwasserkosten von 60,00 € ändert dieses Schreiben nicht.')
  // Ohne Betriebskostenvorauszahlung bleibt es beim Satz zur Heizvorauszahlung.
  const only = plain(rentIncreaseLetterView({ ...BASIS, prepayments: { operatingCents: 0, heatingCents: 6000, flatRateCents: 0, announcedHeating: { neutral: true } } }))
  expect(only.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toBe('Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht. Die Vorauszahlung auf die Heiz- und Warmwasserkosten von 60,00 € ändert dieses Schreiben nicht.')
})

// Durchsicht 4 zu #1041, K1: Gilt der Teil auch Wasser/Abwasser (#712), heißen Satz und Zeile so.
test('#1041 angekündigter Teil auch für Wasser', () => {
  const pre = { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0, announced: { cents: 23000, from: '2027-01', heatingCents: 6500, coversWater: true as const, coversHeating: true } }
  const v = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: pre }))
  expect(v.paragraphs.find((x) => x.startsWith('Die monatlichen Vorauszahlungen'))).toMatch(/, davon 65,00 € auf Heizung, Warmwasser und Wasser\/Abwasser, habe ich/)
  expect(v.breakdown?.rows.map((r) => r.label)).toContain('Vorauszahlung für Heizung, Warmwasser und Wasser/Abwasser')
  // Durchsicht 5, K-c: auch wenn die Ankündigung erst nach dem Wirksamwerden gilt (Zeile mit dem Betrag von jetzt)
  const later = plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, breakdown: true }, prepayments: { ...pre, announced: { ...pre.announced, from: '2027-06' } } }))
  expect(later.breakdown?.rows).toContainEqual({ label: 'Vorauszahlung für Heizung, Warmwasser und Wasser/Abwasser', before: '60,00 €', after: '60,00 €' })
})

// Durchsicht 7 zu #1041, K3: Führt eine Staffel zwischen heute und dem Wirksamwerden eine Stufe (`stepsUntilEffective`),
// ist der Betrag im Satz der des Monats der Erhöhung, nicht der von heute: dann nicht „bleibt unverändert“, sondern
// „ab … ändert dieses Schreiben nicht“. Ältere Grundlagen ohne die Angabe bleiben wortgleich.
test('#1041 Stufe bis zum Wirksamwerden: Satz mit dem Monat statt „unverändert“', () => {
  const text = (pre: RentIncreaseBasis['prepayments']): string => plain(rentIncreaseLetterView({ ...BASIS, prepayments: pre })).paragraphs.filter((x) => /vorauszahlung|pauschale|stellplatz/i.test(x)).join(' | ')
  const plainPre = { operatingCents: 15000, heatingCents: 6000, flatRateCents: 0 }
  expect(text({ ...plainPre, stepsUntilEffective: true })).toBe('Die monatlichen Vorauszahlungen auf die Betriebskosten von 150,00 € und auf die Heiz- und Warmwasserkosten von 60,00 € ab Februar 2027 ändert dieses Schreiben nicht.')
  expect(text(plainPre)).toBe('Die monatlichen Vorauszahlungen auf die Betriebskosten von 150,00 € und auf die Heiz- und Warmwasserkosten von 60,00 € bleiben unverändert.')
  expect(text({ operatingCents: 0, heatingCents: 0, flatRateCents: 4000, stepsUntilEffective: true })).toBe('Die Betriebskostenpauschale von 40,00 € im Monat ab Februar 2027 ändert dieses Schreiben nicht.')
  expect(text({ operatingCents: 15000, heatingCents: 0, flatRateCents: 4000, flatRateCovers: 'operating', stepsUntilEffective: true })).toBe('Die Betriebskostenpauschale von 40,00 € und die monatliche Vorauszahlung auf die Betriebskosten von 150,00 € ab Februar 2027 ändert dieses Schreiben nicht.')
  expect(text({ ...plainPre, announced: { cents: 30000, from: '2027-06', coversHeating: false }, stepsUntilEffective: true })).not.toMatch(/unverändert/)
  expect(text({ ...plainPre, parkingCents: 3000, stepsUntilEffective: true })).toMatch(/^Die Miete für den Stellplatz von 30,00 € im Monat ab Februar 2027 ändert dieses Schreiben nicht\. /)
})

test('#1052 Ausstattung der Wohnung: ein Absatz vor der Herleitung, Geräte nur zur Übersicht, vom Mieter Eingebautes außer Betracht', () => {
  const ENERGY = 'Energieausweis (Verbrauchsausweis): Endenergieverbrauch 120 kWh/(m²·a), Energieeffizienzklasse D'
  const b: RentIncreaseBasis = {
    ...BASIS,
    plan: { ...PLAN, comparison: { centsPerM2: 1020, areaM2: 60, rentCents: 61200, operatingCostsCents: null, limitCents: 61200, baseCentsPerM2: 1000, features: [
      { label: 'Einbauküche', kind: 'percent', amount: 200, byTenant: false, centsPerM2: 20 },
      { label: 'Markise', kind: 'percent', amount: 0, byTenant: true, centsPerM2: null },
    ] } },
    letter: { ...BASIS.letter, equipment: [
      { group: 'fittings', label: 'Einbauküche', text: 'Einbauküche' },
      { group: 'fittings', label: 'Markise', text: 'Markise', byTenant: true },
      { group: 'fittings', label: 'Duschwand', text: 'Duschwand', byTenant: true },
      { group: 'fittings', label: 'Energieausweis', text: ENERGY, atHouse: true },
      { group: 'devices', label: 'Rauchwarnmelder', text: 'Rauchwarnmelder (3)' },
    ] },
  }
  const v = plain(rentIncreaseLetterView(b))
  const at = v.paragraphs.findIndex((p) => p.startsWith('Zur Ausstattung'))
  expect(v.paragraphs[at]).toBe(`Zur Ausstattung und Beschaffenheit der Wohnung und des Gebäudes gehören: Einbauküche; ${ENERGY}. Außerdem vorhanden, ohne Einfluss auf die Vergleichsmiete: Rauchwarnmelder (3).`)
  // nach der Tabelle der Vergleichswohnungen, vor der Herleitung mit den Beträgen
  expect(at).toBeGreaterThan(v.comparables?.after ?? Infinity)
  expect(v.paragraphs[at + 1]).toMatch(/^Die ortsübliche Vergleichsmiete von 10,20 € je m² ergibt sich aus dem Ausgangswert/)
  // Durchsicht S3: ein Satz „außer Betracht“ mit einem Wortlaut, in der Herleitung
  expect(v.paragraphs[at + 1]).toMatch(/Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: „Markise“, „Duschwand“\.$/)
  expect(v.paragraphs.filter((p) => p.includes('Außer Betracht'))).toHaveLength(1)
})

test('#1052 Ausstattung: nur Geräte, nur vom Mieter Eingebautes; ohne Wahl kein Absatz, bei der Indexmiete nie', () => {
  const only = (equipment: NonNullable<RentIncreaseBasis['letter']['equipment']>) => plain(rentIncreaseLetterView({ ...BASIS, letter: { ...BASIS.letter, equipment } })).paragraphs.filter((p) => p.includes('Außerdem vorhanden') || p.includes('Ausstattung') || p.includes('eigene Kosten'))
  expect(only([{ group: 'devices', label: 'Rauchwarnmelder', text: 'Rauchwarnmelder' }])).toEqual(['Außerdem vorhanden, ohne Einfluss auf die Vergleichsmiete: Rauchwarnmelder.'])
  expect(only([{ group: 'fittings', label: 'Markise', text: 'Markise', byTenant: true }])).toEqual(['Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: „Markise“.'])
  expect(only([{ group: 'fittings', label: 'Bad', text: 'Bad mit Dusche' }])).toEqual(['Zur Ausstattung und Beschaffenheit der Wohnung gehören: Bad mit Dusche.'])
  expect(only([])).toEqual([])
  expect(text({ ...BASIS, letter: { ...BASIS.letter } })).not.toMatch(/Ausstattung und Beschaffenheit/)
  const index: RentIncreaseBasis = { ...BASIS, plan: { ...PLAN, kind: 'index', consent: null, cap: null, comparison: null, index: { from: { month: '2024-12', value: 106.1, base: 2020 }, to: { month: '2026-10', value: 110, base: 2020 } } }, request: { kind: 'index' }, letter: { ...BASIS.letter, justification: null, comparables: [], qualifiedSurvey: null, qualified: null, equipment: [{ group: 'fittings', label: 'Bad', text: 'Bad' }] } }
  expect(text(index)).not.toMatch(/Bad/)
})
