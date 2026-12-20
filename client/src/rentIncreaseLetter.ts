// Das Schreiben einer Mieterhöhung (#191, PR 3) als Text, ohne DOM (rentIncreaseLetter.test.ts). Gedruckt wird nur aus der
// eingefrorenen Grundlage (`RentIncrease.basis`), nie aus dem heutigen Bestand: Ein Nachdruck sagt dasselbe wie das
// verschickte Schreiben. Die Rechnung ist die des Entwurfs (`basis.plan`), auch nach dem Versand; die Rechnung zum
// tatsächlichen Zugang (`basis.sentPlan`) liest nur die Liste (Durchsicht M1). Gezeichnet wird es in
// components/RentIncreaseLetter.tsx mit dem Briefkopf des Anschreibens; Logo und Briefpapier lädt der Druck aktuell.
//
// Inhalt nach dem Entwurf („Schreiben“, R7, R8) und der Recherche (2.4 Pflichtinhalt, 5.6 Indexmiete, 8.1 Muster):
// - Vergleichsmiete (§ 558 BGB): Bitte um Zustimmung, bisherige und neue Nettokaltmiete als Betrag mit Fläche und Miete je
//   m², bei Inklusivmiete der enthaltene Betriebskostenanteil mit Vergleichsrechnung (VIII ZR 108/20 Rn. 16 f.); der
//   Gesamtbetrag heißt dann „Miete (einschließlich Betriebskosten)“, Nettokaltmiete nur in der Vergleichsrechnung,
//   Begründungsmittel mit seinen Angaben, ein qualifizierter Mietspiegel immer (§ 558a Abs. 3 BGB, M6), Kappungsgrenze,
//   Zustimmungsfrist als Datum (nach § 193 BGB verlängert, wenn sie auf einen Sonnabend, Sonntag oder Feiertag fiele),
//   sachlich die Möglichkeit der Klage (§ 558b Abs. 2 BGB) ohne Drohung, Vorauszahlungen unverändert. Schweigen gilt
//   nirgends als Zustimmung (S8). Dazu eine Zustimmungserklärung zum Zurücksenden.
// - Indexmiete (§ 557b BGB): beide Indexwerte mit Monat und Basis, bisherige und neue Miete, Änderung in Euro, ab Monat.
// - Frei sind Betreff, Anrede, Einleitung, Schluss und Gruß (#793, shared/rentLetterTexts.ts, eingefroren in `basis.texts`,
//   ohne die Angabe die Vorgaben) und der Zusatzabsatz (wörtlich); alle Pflichtangaben stehen fest.
import type { AnnouncedPrepayment, FlatRateCovers, RentComparisonDerivation, RentIncreaseBasis, RentSurveyInfo } from './types'
import { DEFAULT_RENT_LETTER_TEXTS, mergeRentLetterTexts, resolveRentTemplate, type RentLetterField } from '../../shared/rentLetterTexts.ts'
import type { LabeledRow } from './letterView'
import { infoRows } from './letterView'
import { fmtDate, fmtEuro } from './api'
import { monthLabel } from './monthText'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { valueAt } from '../../shared/law/register.ts'
import { bgbRentCap, bgbRentIncreaseConsent } from '../../shared/law/bgb-betrkv.ts'

export type RentLetterComparable = { address: string; location: string; area: string; perM2: string }
// #1041: die Aufschlüsselung des Monatsbetrags als Tabelle nach dem Absatz `after`; `total` ist eine Summenzeile.
export type RentLetterBreakdownRow = { label: string; before: string; after: string; total?: true }
// `note`: ein Satz unter der Tabelle, nur wenn die Vergütung als Hauswart den Monatsbetrag übersteigt (Durchsicht S1).
export type RentLetterBreakdown = { after: number; head: [string, string, string]; rows: RentLetterBreakdownRow[]; note?: string }
export type RentIncreaseLetterView = {
  head: { sender: string; senderAddress: string; returnLine: string; recipient: string[]; info: LabeledRow[] }
  subject: string
  salutation: string
  paragraphs: string[]
  comparables: { after: number; rows: RentLetterComparable[] } | null // Tabelle nach dem Absatz `after`
  // #1041: nur eingeschaltet (`letter.breakdown`); ohne fehlt das Feld, und die Ansicht ist die von vorher.
  breakdown?: RentLetterBreakdown
  greeting: string
  signature: string
  footer: string
  // Die Zustimmungserklärung zum Zurücksenden (nur Vergleichsmiete): Überschrift und Zeilen.
  consentForm: { title: string; lines: string[] } | null
}

const area = (m2: number): string => `${m2.toLocaleString('de-DE', { maximumFractionDigits: 2 })} m²`
const perM2 = (cents: number, m2: number): string => (m2 > 0 ? fmtEuro(Math.floor(cents / m2)) : '')
const firstOf = (month: string): string => fmtDate(`${month}-01`)
const points = (v: { value: number; base: number }): string =>
  `${v.value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Punkte (Basis ${v.base} = 100)`
const indexText = (v: { month: string; value: number; base: number }): string =>
  `${v.value.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Punkte im ${monthLabel(v.month)} (Basis ${v.base} = 100)`

function surveyLines(s: RentSurveyInfo, qualified: boolean): string {
  const range = s.rangeLowCentsPerM2 !== null && s.rangeHighCentsPerM2 !== null ? ` Die Spanne dieses Feldes reicht von ${fmtEuro(s.rangeLowCentsPerM2)} bis ${fmtEuro(s.rangeHighCentsPerM2)} je m².` : ''
  const where = s.availableAt !== '' ? ` Der Mietspiegel ist allgemein zugänglich: ${s.availableAt}.` : ' Der Mietspiegel liegt diesem Schreiben bei.'
  return `${qualified ? 'qualifizierten ' : ''}Mietspiegel „${s.name}“ (Stand ${monthLabel(s.asOf)}). Darin ist die Wohnung einzuordnen in: ${s.field}.${range}${where}`
}

const signedPerM2 = (cents: number): string => `${cents >= 0 ? '+' : '−'} ${fmtEuro(Math.abs(cents))} je m²`
const percentText = (hundredths: number): string => `${(Math.abs(hundredths) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`

// Der Absatz zur Herleitung der Vergleichsmiete aus Ausgangswert und Merkmalen (#831), `null` ohne Merkmale.
// `moreOwn` (#1052): gewählte Einbauten des Mieters aus der Ausstattung, im selben Satz genannt.
export function featureParagraph(cmp: RentComparisonDerivation, moreOwn: readonly string[] = []): string | null {
  const features = cmp.features ?? []
  if (features.length === 0 || cmp.baseCentsPerM2 === undefined) return null
  const counted = features.flatMap((f) => (f.centsPerM2 === null ? [] : [{ ...f, centsPerM2: f.centsPerM2 }]))
  const own = [...features.filter((f) => f.centsPerM2 === null).map((f) => f.label), ...moreOwn].map((l) => `„${l}“`).join(', ')
  const parts = counted.map((f) => `${f.amount > 0 ? 'Zuschlag' : 'Abschlag'} für „${f.label}“ ${f.kind === 'percent' ? `${percentText(f.amount)}, also ` : ''}${signedPerM2(f.centsPerM2)}`)
  // Durchsicht S2: nur, was Mietfuchs weiß; ob der Ausgangswert die Wohnung ohne diese Ausstattung trifft, prüft er nicht.
  if (parts.length === 0) return `Bei der ortsüblichen Vergleichsmiete von ${fmtEuro(cmp.centsPerM2)} je m² bleibt außer Betracht, was Sie auf eigene Kosten geschaffen haben: ${own}.`
  const ownText = own !== '' ? ` Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: ${own}.` : ''
  // Durchsicht K1: Prozente sind je Merkmal zugunsten des Mieters auf den Cent gerundet (practice.rent-increase-rounding).
  const roundingText = counted.some((f) => f.kind === 'percent') ? ' Zu- und Abschläge in Prozent sind zu Ihren Gunsten auf den Cent gerundet.' : ''
  return `Die ortsübliche Vergleichsmiete von ${fmtEuro(cmp.centsPerM2)} je m² ergibt sich aus dem Ausgangswert von ${fmtEuro(cmp.baseCentsPerM2)} je m² mit Zu- und Abschlägen für Merkmale der Wohnung (§ 558 Abs. 2 BGB): ${parts.join('; ')}.${roundingText}${ownText}`
}

// #1052: Der Absatz zur gewählten Ausstattung der Wohnung (`letter.equipment`), `null` ohne Wahl: die Ausstattung mit
// Wohnwert (§ 558 Abs. 2 BGB: Ausstattung und Beschaffenheit), dann Geräte und Anlagen ohne Einfluss auf die
// Vergleichsmiete. Getrennt mit „; “, denn die Texte tragen Kommas (Energieausweis). Was der Mieter selbst eingebaut hat,
// steht im einen Satz „außer Betracht“ (`ownByTenant`): in der Herleitung, wenn es eine gibt, sonst hier.
function hasDerivation(b: Pick<RentIncreaseBasis, 'plan'>): boolean {
  const cmp = b.plan.comparison
  return cmp !== null && (cmp.features ?? []).length > 0 && cmp.baseCentsPerM2 !== undefined
}
// Die Bezeichnungen der gewählten Einbauten des Mieters, die die Herleitung nicht schon als Merkmal nennt.
function tenantItems(b: Pick<RentIncreaseBasis, 'letter' | 'plan'>): string[] {
  const derived = (b.plan.comparison?.features ?? []).filter((f) => f.centsPerM2 === null).map((f) => f.label.trim().toLocaleLowerCase('de'))
  return (b.letter.equipment ?? []).filter((i) => i.byTenant === true && !derived.includes(i.label.trim().toLocaleLowerCase('de'))).map((i) => i.text)
}
const ownSentence = (labels: readonly string[]): string => `Außer Betracht bleibt, was Sie auf eigene Kosten geschaffen haben: ${labels.map((l) => `„${l}“`).join(', ')}.`
export function equipmentParagraph(b: Pick<RentIncreaseBasis, 'letter' | 'plan'>): string | null {
  const items = b.letter.equipment ?? []
  if (items.length === 0) return null
  const fittingItems = items.filter((i) => i.group === 'fittings' && i.byTenant !== true)
  const where = fittingItems.some((i) => i.atHouse === true) ? 'der Wohnung und des Gebäudes' : 'der Wohnung'
  const tenant = hasDerivation(b) ? [] : tenantItems(b)
  const devices = items.filter((i) => i.group === 'devices' && i.byTenant !== true).map((i) => i.text)
  const parts = [
    ...(fittingItems.length > 0 ? [`Zur Ausstattung und Beschaffenheit ${where} gehören: ${fittingItems.map((i) => i.text).join('; ')}.`] : []),
    ...(tenant.length > 0 ? [ownSentence(tenant)] : []),
    ...(devices.length > 0 ? [`Außerdem vorhanden, ohne Einfluss auf die Vergleichsmiete: ${devices.join('; ')}.`] : []),
  ]
  return parts.length > 0 ? parts.join(' ') : null
}

// Der Betreff von Mietfuchs je Art, eingesetzt für {Art}.
export const RENT_LETTER_KIND_SUBJECT = {
  comparison: 'Mieterhöhungsverlangen nach § 558 BGB, Bitte um Zustimmung',
  index: 'Anpassung der Miete nach § 557b BGB (Indexmiete)',
} as const

// Die Werte der Platzhalter (#793), alle aus der eingefrorenen Grundlage.
export function rentLetterValues(b: Pick<RentIncreaseBasis, 'plan' | 'letter' | 'salutation' | 'premises' | 'sender' | 'letterDate'>): Record<RentLetterField, string> {
  const p = b.plan
  return {
    Art: RENT_LETTER_KIND_SUBJECT[p.kind],
    Anrede: b.salutation,
    Mieter: b.letter.recipientName,
    Wohnung: b.premises.unitName,
    Objekt: b.premises.address !== '' ? b.premises.address : b.premises.propertyName,
    BisherigeMiete: p.currentCents === null ? '' : fmtEuro(p.currentCents),
    NeueMiete: p.newCents === null ? '' : fmtEuro(p.newCents),
    AbMonat: p.effectiveFrom ? monthLabel(p.effectiveFrom) : '',
    Vermieter: b.sender.name,
    Datum: fmtDate(b.letterDate),
  }
}

export function rentIncreaseLetterView(b: RentIncreaseBasis): RentIncreaseLetterView {
  // #793: die freien Texte; ohne `texts` (vor #793) die Vorgaben, die das Schreiben von vorher ergeben.
  const texts = mergeRentLetterTexts(b.texts)
  const values = rentLetterValues(b)
  const own = (block: keyof typeof texts): string => resolveRentTemplate(texts[block], values)
  // Betreff, Anrede und Gruß fehlen nie: Ergibt ein eigener Text eingesetzt nichts, gilt die Vorgabe.
  const required = (block: 'subject' | 'salutation' | 'greeting'): string => own(block) || resolveRentTemplate(DEFAULT_RENT_LETTER_TEXTS[block], values)
  const p = b.plan
  // Mehrere Vermieter (Eheleute, Erbengemeinschaft) erklären gemeinsam (Recherche 7.2); ob es mehrere sind, sagt die
  // Angabe im Formular (Durchsicht S3), nicht der Name.
  const we = b.letter.severalLandlords
  const I = we ? 'wir' : 'ich'
  const Cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
  const current = p.currentCents ?? 0
  const next = p.newCents ?? 0
  const effective = p.effectiveFrom ?? ''
  const where = [b.premises.unitName, b.premises.address].filter((x) => x !== '').join(', ')
  const paragraphs: string[] = []
  const intro = own('intro')
  if (intro !== '') paragraphs.push(intro)
  let comparables: RentIncreaseLetterView['comparables'] = null
  let consentForm: RentIncreaseLetterView['consentForm'] = null

  const pre = b.prepayments
  // Durchsicht #1041 M1: Nennt die Grundlage, wofür die Pauschale gilt (nur neue), steht jede Rate mit ihrem Namen da;
  // ohne die Angabe der Satz von vorher, damit ein Nachdruck wortgleich bleibt (rentIncreaseLetter.frozen.test.ts).
  const prepaymentText = pre.flatRateCovers !== undefined && pre.flatRateCents > 0
    ? mixedPrepaymentSentence(pre, b.letter.severalLandlords)
    : pre.flatRateCents > 0
    ? `Die Betriebskostenpauschale von ${fmtEuro(pre.flatRateCents)} im Monat bleibt unverändert.`
    : pre.announced !== undefined || pre.announcedHeating !== undefined
      ? announcedText(pre, b.letter.severalLandlords)
    : pre.operatingCents > 0 || pre.heatingCents > 0
      ? `Die monatlichen Vorauszahlungen ${[pre.operatingCents > 0 ? `auf die Betriebskosten von ${fmtEuro(pre.operatingCents)}` : '', pre.heatingCents > 0 ? `auf die Heiz- und Warmwasserkosten von ${fmtEuro(pre.heatingCents)}` : ''].filter((x) => x !== '').join(' und ')} bleiben unverändert.`
      : ''
  // Durchsicht 7 zu #1041, K3: Führt eine Staffel bis zum Wirksamwerden eine Stufe, nennt der Satz den Monat, für den der
  // Betrag gilt, statt „unverändert“ (der Betrag von heute ist ein anderer). Ältere Grundlagen ohne die Angabe wortgleich.
  const unchanged = (text: string): string => pre.stepsUntilEffective === true
    ? text.replace(/ (?:bleibt|bleiben) unverändert\./g, ` ab ${monthLabel(effective)} ändert dieses Schreiben nicht.`)
    : text

  if (p.kind === 'comparison') {
    const cmp = p.comparison
    const m2 = cmp?.areaM2 ?? b.premises.areaM2
    const operating = cmp?.operatingCostsCents ?? null
    // Inklusivmiete (Durchsicht M2): Der Gesamtbetrag ist keine Nettokaltmiete.
    const inclusive = b.inclusive || operating !== null
    const rentWord = inclusive ? 'Miete (einschließlich Betriebskosten)' : 'Nettokaltmiete'
    paragraphs.push(`${Cap(I)} ${we ? 'bitten' : 'bitte'} Sie, einer Erhöhung der monatlichen ${rentWord} für die Wohnung ${where} nach § 558 BGB auf die ortsübliche Vergleichsmiete zuzustimmen.`)
    if (operating === null) {
      paragraphs.push(`Die ${inclusive ? 'Miete' : 'Nettokaltmiete'} beträgt bisher ${fmtEuro(current)}, bei einer Wohnfläche von ${area(m2)} also ${perM2(current, m2)} je m². Sie soll ab ${monthLabel(effective)} ${fmtEuro(next)} betragen, das sind ${perM2(next, m2)} je m² und ${fmtEuro(next - current)} mehr im Monat.`)
    } else {
      // Teilinklusivmiete (R8, VIII ZR 108/20 Rn. 16 f.): Anteil nennen und vergleichbar machen.
      paragraphs.push(`Die Miete beträgt bisher ${fmtEuro(current)} und soll ab ${monthLabel(effective)} ${fmtEuro(next)} betragen, ${fmtEuro(next - current)} mehr im Monat. In der Miete sind Betriebskosten enthalten; auf die Wohnung entfallen davon ${fmtEuro(operating)} im Monat. Ohne sie beträgt die bisherige Miete ${fmtEuro(current - operating)}, die neue ${fmtEuro(next - operating)}, bei einer Wohnfläche von ${area(m2)} also ${perM2(next - operating, m2)} je m².`)
      if (cmp) paragraphs.push(`Zum Vergleich: Die ortsübliche Vergleichsmiete von ${fmtEuro(cmp.centsPerM2)} je m² ergibt für ${area(m2)} ${fmtEuro(cmp.rentCents)}, zuzüglich der enthaltenen Betriebskosten von ${fmtEuro(operating)} also ${fmtEuro(cmp.limitCents)}. Die verlangte Miete von ${fmtEuro(next)} liegt nicht darüber.`)
    }
    const l = b.letter
    // Mit Zu- oder Abschlägen (#831) belegt das Begründungsmittel den Ausgangswert, die Herleitung folgt danach.
    const based = cmp?.baseCentsPerM2 !== undefined && (cmp.features ?? []).some((f) => f.centsPerM2 !== null)
    const rate = cmp ? fmtEuro(based && cmp.baseCentsPerM2 !== undefined ? cmp.baseCentsPerM2 : cmp.centsPerM2) : ''
    const what = based ? 'Der Ausgangswert der ortsüblichen Vergleichsmiete' : 'Die ortsübliche Vergleichsmiete'
    if (l.justification === 'survey' && l.survey) {
      paragraphs.push(`${what} von ${rate} je m² ergibt sich aus dem ${surveyLines(l.survey, l.qualifiedSurvey === 'yes')}`)
    } else if (l.justification === 'expert' && l.expert) {
      // Gutachten und Mietdatenbank nennen die Vergleichsmiete der Wohnung selbst (Durchsicht S1): Mit Merkmalen sagt der
      // Brief nur, welchen Wert sie nennen und dass die Zu- und Abschläge davon ausgehen; den Hinweis gibt rentLetterWarnings.
      const source = `dem Gutachten des öffentlich bestellten und vereidigten Sachverständigen ${l.expert.name} vom ${fmtDate(l.expert.date)}`
      paragraphs.push(based
        ? `Das Gutachten des öffentlich bestellten und vereidigten Sachverständigen ${l.expert.name} vom ${fmtDate(l.expert.date)} nennt für die Wohnung eine ortsübliche Vergleichsmiete von ${rate} je m²; davon gehen die Zu- und Abschläge unten aus. Das Gutachten liegt diesem Schreiben bei.`
        : `${what} von ${rate} je m² ergibt sich aus ${source}. Das Gutachten liegt diesem Schreiben bei.`)
    } else if (l.justification === 'database' && l.database) {
      paragraphs.push(based
        ? `Die Auskunft der Mietdatenbank „${l.database.name}“ vom ${fmtDate(l.database.date)} nennt für die Wohnung eine ortsübliche Vergleichsmiete von ${rate} je m²; davon gehen die Zu- und Abschläge unten aus.`
        : `${what} von ${rate} je m² ergibt sich aus der Auskunft der Mietdatenbank „${l.database.name}“ vom ${fmtDate(l.database.date)}.`)
    } else if (l.justification === 'comparables') {
      paragraphs.push(`Zur Begründung ${we ? 'nennen wir' : 'nenne ich'} drei vergleichbare Wohnungen und die Nettokaltmiete, die dort je m² gezahlt wird. Danach beträgt ${based ? 'der Ausgangswert der ortsüblichen Vergleichsmiete' : 'die ortsübliche Vergleichsmiete'} ${rate} je m².`)
      comparables = { after: paragraphs.length - 1, rows: l.comparables.map((c) => ({ address: c.address, location: c.location, area: area(c.areaM2), perM2: fmtEuro(c.centsPerM2) })) }
      // #1041: die Ausstattung nur, wo der Vermieter sie eingetragen hat (keine Pflichtangabe), als Absatz nach der Tabelle.
      const equipped = l.comparables.filter((c) => (c.equipment ?? '') !== '')
      if (equipped.length > 0) paragraphs.push(`Zur Ausstattung der Vergleichswohnungen: ${equipped.map((c) => `in der Wohnung ${c.address} (${c.location}) ${c.equipment ?? ''}`).join('; ')}.`)
    }
    // Merkmale mit Zu- oder Abschlag (#831): die Herleitung der Vergleichsmiete aus dem Ausgangswert, nur wenn es Merkmale
    // gibt; was der Mieter selbst geschaffen hat, nennt der Brief als außer Betracht (VIII ZR 315/09). Ohne „ich/wir“.
    const equipment = equipmentParagraph(b)
    if (equipment) paragraphs.push(equipment)
    const derivation = cmp ? featureParagraph(cmp, tenantItems(b)) : null
    if (derivation) paragraphs.push(derivation)
    // § 558a Abs. 3 BGB (M6): Angaben des qualifizierten Mietspiegels auch bei anderer Begründung.
    if (l.qualifiedSurvey === 'yes' && l.justification !== 'survey' && l.qualified) {
      paragraphs.push(`Für die Gemeinde gibt es einen qualifizierten Mietspiegel. Nach § 558a Abs. 3 BGB ${we ? 'teilen wir' : 'teile ich'} Ihnen seine Angaben für die Wohnung mit: Es ist der ${surveyLines(l.qualified, true)}`)
    }
    if (p.cap) {
      const years = valueAt(bgbRentCap, `${effective}-01`).years
      paragraphs.push(`Die Kappungsgrenze ist eingehalten (§ 558 Abs. 3 BGB): Innerhalb von ${years} Jahren darf die Miete um höchstens ${p.cap.percent} % steigen. Am ${fmtDate(p.cap.baseDay)} betrug sie ${fmtEuro(p.cap.baseCents)}; zulässig sind danach höchstens ${fmtEuro(p.cap.limitCents)}${p.cap.modernizationCents > 0 ? `, einschließlich der Erhöhung wegen Modernisierung von ${fmtEuro(p.cap.modernizationCents)}` : ''}.`)
    }
    if (p.consent) {
      const v = valueAt(bgbRentIncreaseConsent, p.receivedOn)
      paragraphs.push(`Bitte teilen Sie ${we ? 'uns' : 'mir'} bis zum Ablauf des ${v.consentMonths === 2 ? 'zweiten' : `${v.consentMonths}.`} Kalendermonats nach dem Zugang dieses Schreibens mit, ob Sie der Erhöhung zustimmen, bei Zugang am ${fmtDate(p.receivedOn)} also bis zum ${fmtDate(p.consent.consentEndOnWorkday)}. Dafür können Sie die beigefügte Erklärung unterschrieben zurücksenden. Mit Ihrer Zustimmung ist die erhöhte Miete ab dem ${firstOf(effective)} zu zahlen.`)
      paragraphs.push(`Stimmen Sie bis dahin nicht zu, sieht das Gesetz vor, dass der Vermieter innerhalb von ${v.suitMonths} weiteren Monaten auf Zustimmung klagen kann (§ 558b Abs. 2 BGB).`)
    }
    consentForm = {
      title: 'Zustimmung zur Mieterhöhung',
      lines: [
        `An: ${[b.sender.name, b.sender.address].filter((x) => x !== '').join(', ')}`,
        `Der Erhöhung der monatlichen ${inclusive ? `Miete einschließlich Betriebskosten${operating !== null ? ` (darin ${fmtEuro(operating)} Betriebskosten)` : ''}` : 'Nettokaltmiete'} für die Wohnung ${where} von ${fmtEuro(current)} auf ${fmtEuro(next)} ab ${monthLabel(effective)} stimme ich zu bzw. stimmen wir zu.`,
        `Mieter: ${b.letter.recipientName}`,
        'Ort, Datum: ______________________________',
        'Unterschrift aller Mieter: ______________________________',
      ],
    }
  } else {
    const ix = p.index
    paragraphs.push(`Im Mietvertrag für die Wohnung ${where} ist eine Indexmiete vereinbart: Die Nettokaltmiete ändert sich im selben Verhältnis wie der vom Statistischen Bundesamt ermittelte Verbraucherpreisindex für Deutschland (§ 557b BGB). Hiermit ${we ? 'machen wir' : 'mache ich'} die Änderung geltend.`)
    if (ix) {
      paragraphs.push(`Der Index betrug bei der letzten Festsetzung der Miete ${indexText(ix.from)}. Im ${monthLabel(ix.to.month)} betrug er ${points(ix.to)}.`)
      const change = next - current
      const percent = (((ix.to.value / ix.from.value) - 1) * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      paragraphs.push(`Die bisherige Nettokaltmiete von ${fmtEuro(current)} ändert sich deshalb im Verhältnis ${ix.to.value.toLocaleString('de-DE', { minimumFractionDigits: 1 })} zu ${ix.from.value.toLocaleString('de-DE', { minimumFractionDigits: 1 })} (${percent} %) auf ${fmtEuro(next)}, auf den Cent abgerundet. Das ist eine ${change >= 0 ? 'Erhöhung' : 'Senkung'} um ${fmtEuro(Math.abs(change))} im Monat.`)
    }
    paragraphs.push(`Die neue Miete von ${fmtEuro(next)} ist ab dem ${firstOf(effective)} zu zahlen.`)
  }
  // Stellplatz als eigener Posten (#829): Er bleibt, wie er ist; genannt wird, was Wohnung und Stellplatz zusammen kosten.
  if (pre.parkingCents !== undefined) {
    const label = pre.parkingLabel ? ` (${pre.parkingLabel})` : ''
    paragraphs.push(unchanged(`Die Miete für den Stellplatz${label} von ${fmtEuro(pre.parkingCents)} im Monat bleibt unverändert.`) + ` ${b.inclusive ? 'Miete' : 'Nettokaltmiete'} und Stellplatz zusammen ${next < current ? 'sinken' : 'steigen'} von ${fmtEuro(current + pre.parkingCents)} auf ${fmtEuro(next + pre.parkingCents)} im Monat.`)
  }
  if (prepaymentText) paragraphs.push(unchanged(prepaymentText))
  // #1041: die Aufschlüsselung zum Einschalten, nach dem Satz zu den Vorauszahlungen.
  let breakdown: RentLetterBreakdown | undefined
  if (b.letter.breakdown === true) {
    const word = p.kind === 'comparison' ? 'Erhöhung' : 'Anpassung'
    // Durchsicht #1041 K2: Der zweite Satz ist tragend und deshalb kein Baustein der eigenen Texte. Ohne ihn könnte die
    // Tabelle als Angebot gelesen werden, Vorauszahlungen oder Mietstruktur zu ändern; ein Erhöhungsverlangen ist das nur,
    // wenn es das deutlich sagt (BGH, Urteil vom 16.12.2020, VIII ZR 108/20, Rn. 18 f.).
    const pending = notInBreakdown(b.prepayments, effective)
    paragraphs.push(`Zur Übersicht, was Sie ab ${monthLabel(effective)} im Monat zahlen, ohne und mit der ${word}. Die Übersicht dient nur Ihrer Information: Die Vorauszahlungen und die übrigen Vereinbarungen des Mietvertrags ändert dieses Schreiben nicht.${pending ? ` ${pending}` : ''}`)
    const { rows, note } = breakdownRows(b, current, next, effective, word)
    breakdown = { after: paragraphs.length - 1, head: ['', `Ohne ${word}`, `Mit ${word}`], rows, ...(note ? { note } : {}) }
  }
  if (b.letter.extraParagraph !== '') paragraphs.push(b.letter.extraParagraph)
  const closing = own('closing')
  if (closing !== '') paragraphs.push(closing)

  return {
    head: { sender: b.sender.name, senderAddress: b.sender.address, returnLine: b.sender.returnLine, recipient: b.recipient, info: infoRows({ name: b.sender.name, returnLine: b.sender.returnLine, address: b.sender.address, contact: b.sender.contact }, fmtDate(b.letterDate)) },
    subject: required('subject'),
    salutation: required('salutation'),
    paragraphs,
    comparables,
    ...(breakdown ? { breakdown } : {}),
    greeting: required('greeting'),
    signature: b.sender.name,
    footer: b.sender.footer,
    consentForm,
  }
}

// #1041: die Zeilen der Aufschlüsselung, alle Beträge aus der Grundlage. Neben der Miete bleibt alles gleich: Stellplatz,
// Pauschale und Vorauszahlungen im Monat des Wirksamwerdens. Eine mit der Abrechnung angekündigte Anpassung, die bis dahin
// beginnt, zählt mit ihrem Betrag (wie der Satz `announcedSentence`; mit dem Teil für die Heizung, wenn die Ankündigung
// ihn nannte, sonst bleibt eine getrennte Heizvorauszahlung). Die Vergütung als Hauswart (#830) ist mit der Miete
// verrechnet; abgezogen ergibt sie, was zu zahlen ist. Verrechnet wird höchstens der Monatsbetrag, wie im Mietkonto
// (`caretakerFeeInMonth`, server/src/caretaker.ts); den Rest erhält der Mieter getrennt, das sagt `note` (Durchsicht S1).
// Jede Rate über 0 hat ihre eigene Zeile, auch bei gemischtem Modell (Durchsicht M1).
function breakdownRows(b: RentIncreaseBasis, current: number, next: number, effective: string, word: string): { rows: RentLetterBreakdownRow[]; note?: string } {
  const pre = b.prepayments
  // Durchsicht 6 zu #1041: Die Beträge stehen allein in den Staffeln im Monat des Wirksamwerdens (eingefroren in
  // `prepayments`), in beiden Spalten dieselben; das ist das Soll, das das Mietkonto führt. Eine Ankündigung, die die
  // Staffel noch nicht trägt, ändert die Übersicht nicht, das sagt der Satz dazu (`notInBreakdown`).
  const heatingLabel = coversWaterOf(pre) ? secondPrepaymentLabel(true, 'prepayment') : 'Vorauszahlung auf die Heiz- und Warmwasserkosten'
  const fixed: [string, number][] = [
    ...(pre.parkingCents !== undefined ? [[`Stellplatz${pre.parkingLabel ? ` (${pre.parkingLabel})` : ''}`, pre.parkingCents] as [string, number]] : []),
    ...(pre.flatRateCents > 0 ? [[flatRateName(pre.flatRateCovers), pre.flatRateCents] as [string, number]] : []),
    ...(pre.operatingCents > 0 ? [['Vorauszahlung auf die Betriebskosten', pre.operatingCents] as [string, number]] : []),
    ...(pre.heatingCents > 0 ? [[heatingLabel, pre.heatingCents] as [string, number]] : []),
  ]
  const others = fixed.reduce((sum, [, cents]) => sum + cents, 0)
  const rows: RentLetterBreakdownRow[] = [
    { label: b.inclusive ? 'Miete (einschließlich Betriebskosten)' : 'Nettokaltmiete', before: fmtEuro(current), after: fmtEuro(next) },
    ...fixed.map(([label, cents]) => ({ label, before: fmtEuro(cents), after: fmtEuro(cents) })),
    { label: 'Summe im Monat', before: fmtEuro(current + others), after: fmtEuro(next + others), total: true },
  ]
  const caretaker = pre.caretakerCents ?? 0
  if (caretaker <= 0) return { rows }
  const totalBefore = current + others
  const totalAfter = next + others
  const offsetBefore = Math.min(caretaker, Math.max(0, totalBefore))
  const offsetAfter = Math.min(caretaker, Math.max(0, totalAfter))
  // Minuszeichen mit Leerzeichen, wie die Zu- und Abschläge des Schreibens (`signedPerM2`).
  rows.push({ label: 'Abzüglich Ihrer Vergütung als Hauswart', before: `− ${fmtEuro(offsetBefore)}`, after: `− ${fmtEuro(offsetAfter)}` })
  rows.push({ label: 'Zu zahlen im Monat', before: fmtEuro(totalBefore - offsetBefore), after: fmtEuro(totalAfter - offsetAfter), total: true })
  const rest = [
    caretaker > offsetBefore ? `ohne die ${word} ${fmtEuro(caretaker - offsetBefore)}` : '',
    caretaker > offsetAfter ? `mit der ${word} ${fmtEuro(caretaker - offsetAfter)}` : '',
  ].filter((x) => x !== '')
  if (rest.length === 0) return { rows }
  return { rows, note: `Den Rest Ihrer Vergütung als Hauswart, ${rest.join(', ')} im Monat, erhalten Sie getrennt.` }
}

// Durchsicht 6 zu #1041: Angekündigte Vorauszahlungen, die bis zum Wirksamwerden gelten sollen, aber nicht in der Staffel
// stehen (der Server nennt sie nur dann mit Betrag, `announcedPrepayment`), stehen nicht in der Übersicht; der Satz sagt es,
// damit Satz und Tabelle sich nicht widersprechen. Eine, die erst danach gilt, betrifft die Übersicht nicht.
function notInBreakdown(pre: RentIncreaseBasis['prepayments'], effective: string): string {
  const pending = (x: AnnouncedPrepayment | undefined): x is Extract<AnnouncedPrepayment, { cents: number }> => x !== undefined && !('neutral' in x) && x.from <= effective
  const parts = [
    pending(pre.announced) ? `die mit der Betriebskostenabrechnung mitgeteilte Vorauszahlung von ${fmtEuro(pre.announced.cents)} ab ${monthLabel(pre.announced.from)}` : '',
    pending(pre.announcedHeating) ? `die mit der Heizkostenabrechnung mitgeteilte Vorauszahlung auf ${heatingPartName(pre)} von ${fmtEuro(pre.announcedHeating.cents)} ab ${monthLabel(pre.announcedHeating.from)}` : '',
  ].filter((x) => x !== '')
  if (parts.length === 0) return ''
  const text = parts.join(' und ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${parts.length > 1 ? 'sind' : 'ist'} in dieser Übersicht noch nicht berücksichtigt.`
}

// Durchsicht #1041 M1: der Name der Pauschale nach dem, wofür sie gilt; ohne Angabe (ältere Grundlage) wie vorher.
function flatRateName(covers: FlatRateCovers | undefined): string {
  return covers === 'heating' ? 'Pauschale für Heizung und Warmwasser'
    : covers === 'both' ? 'Pauschale für die Betriebskosten einschließlich Heizung und Warmwasser'
    : 'Betriebskostenpauschale'
}
// Der Satz zu Pauschale und Vorauszahlungen bei einer Grundlage mit `flatRateCovers`: jede Rate über 0 mit Namen. Eine
// angekündigte Anpassung der Vorauszahlungen nennt ihr eigener Satz (`announcedSentence`).
function mixedPrepaymentSentence(pre: RentIncreaseBasis['prepayments'], we: boolean): string {
  const flat = `Die ${flatRateName(pre.flatRateCovers)} von ${fmtEuro(pre.flatRateCents)}`
  if (pre.announced !== undefined || pre.announcedHeating !== undefined) return `${flat} im Monat bleibt unverändert. ${announcedText(pre, we)}`
  const parts = [
    pre.operatingCents > 0 ? `auf die Betriebskosten von ${fmtEuro(pre.operatingCents)}` : '',
    pre.heatingCents > 0 ? `auf die Heiz- und Warmwasserkosten von ${fmtEuro(pre.heatingCents)}` : '',
  ].filter((x) => x !== '')
  if (parts.length === 0) return `${flat} im Monat bleibt unverändert.`
  return `${flat} und die monatliche${parts.length > 1 ? 'n Vorauszahlungen' : ' Vorauszahlung'} ${parts.join(' und ')} bleiben unverändert.`
}

// Hinweise zum Schreiben, die nichts sperren (Gegenprüfung S5, M7): ein Mietspiegel älter als der Abstand seiner Anpassung,
// eine verlangte Miete je m² über der niedrigsten Vergleichswohnung.
export { surveyStale } from '../../shared/rentIncreaseLetter.ts'

// Der Satz zu angekündigten Anpassungen. Neue Grundlagen (sie sagen, ob der Betrag die Heizung enthält, oder tragen die
// Ankündigung der Heizkostenabrechnung) bekommen `currentAnnouncedSentence`, ältere den Satz von vorher (wortgleich).
// Durchsicht 5 zu #1041 (K-c, K-a): ob der zweite Teil laut der Ankündigung der Betriebskostenabrechnung auch
// Wasser/Abwasser deckt (#712), und sein Name im Satz.
function coversWaterOf(pre: RentIncreaseBasis['prepayments']): boolean {
  const a = pre.announced
  return a !== undefined && !('neutral' in a) && a.coversWater === true
}
function heatingPartName(pre: RentIncreaseBasis['prepayments']): string {
  return coversWaterOf(pre) ? secondPrepaymentLabel(true) : 'die Heiz- und Warmwasserkosten'
}

function announcedText(pre: RentIncreaseBasis['prepayments'], we: boolean): string {
  const a = pre.announced
  const current = pre.announcedHeating !== undefined || (a !== undefined && !('neutral' in a) && (a.coversHeating !== undefined || a.coversWater === true))
  if (current || a === undefined) return currentAnnouncedSentence(pre, we)
  return announcedSentence(a, pre.heatingCents)
}

// Durchsicht 2 und 3 zu #1041: behauptet nur, was stimmt. Bei Weg d (`coversHeating: false`) nennt der Satz die übrigen
// Betriebskosten, die Heizvorauszahlung kündigt dann die Heizkostenabrechnung an oder sie bleibt; „ich“ oder „wir“ wie
// das übrige Schreiben.
function currentAnnouncedSentence(pre: RentIncreaseBasis['prepayments'], we: boolean): string {
  const told = we ? 'haben wir Ihnen' : 'habe ich Ihnen'
  const a = pre.announced
  const h = pre.announcedHeating
  const partName = heatingPartName(pre)
  const head = 'Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht.'
  // Durchsicht 5 zu #1041, K-b: keine Ankündigung der Betriebskostenabrechnung, die der Heizkostenabrechnung erst nach dem
  // Wirksamwerden übernommen: ein Satz für beide Vorauszahlungen.
  if (a === undefined && h !== undefined && 'neutral' in h && pre.operatingCents > 0 && pre.heatingCents > 0) {
    return `Die monatlichen Vorauszahlungen auf die Betriebskosten von ${fmtEuro(pre.operatingCents)} und auf ${partName} von ${fmtEuro(pre.heatingCents)} ändert dieses Schreiben nicht.`
  }
  const out = [head]
  if (a !== undefined && !('neutral' in a)) {
    const part = a.heatingCents !== undefined ? `, davon ${fmtEuro(a.heatingCents)} auf ${partName},` : ''
    // Durchsicht 4 zu #1041, K4: „Ihre neue Vorauszahlung … von“ statt „Ihre Anpassung der Vorauszahlung … auf“
    const what = a.coversHeating === false ? `Ihre neue Vorauszahlung auf die übrigen Betriebskosten von ${fmtEuro(a.cents)}` : `Ihre Anpassung auf ${fmtEuro(a.cents)}`
    out.push(`${what} ab ${monthLabel(a.from)}${part} ${told} mit der Betriebskostenabrechnung mitgeteilt.`)
    if (a.coversHeating !== false && a.heatingCents === undefined && pre.heatingCents > 0) out.push(`Der Betrag gilt Ihren Vorauszahlungen insgesamt, einschließlich der ${coversWaterOf(pre) ? secondPrepaymentLabel(true) : 'Heiz- und Warmwasserkosten'}.`)
  } else if (a === undefined && pre.operatingCents > 0) {
    out.push(`Die Vorauszahlung auf die Betriebskosten von ${fmtEuro(pre.operatingCents)} bleibt unverändert.`)
  }
  if (h !== undefined && !('neutral' in h)) {
    out.push(`Ihre neue Vorauszahlung auf ${partName} von ${fmtEuro(h.cents)} ab ${monthLabel(h.from)} ${told} mit der Heizkostenabrechnung mitgeteilt.`)
  } else if (h !== undefined && a === undefined && pre.heatingCents > 0) {
    // Durchsicht 4 zu #1041, K2: Die Heizvorauszahlung ändert sich erst nach dem Wirksamwerden, deshalb nicht „bleibt unverändert“.
    out.push(`Die Vorauszahlung auf ${partName} von ${fmtEuro(pre.heatingCents)} ändert dieses Schreiben nicht.`)
  } else if (h === undefined && a !== undefined && !('neutral' in a) && a.coversHeating === false && pre.heatingCents > 0) {
    out.push(`Die Vorauszahlung auf ${partName} von ${fmtEuro(pre.heatingCents)} bleibt unverändert.`)
  }
  return out.join(' ')
}

// Durchsicht S2: der Satz zur angekündigten Anpassung. Neutral ohne Betrag, wenn sie erst nach dem Wirksamwerden übernommen
// ist; mit dem Teil für die Heizung, wenn die Ankündigung ihn nannte; ist die Heizvorauszahlung getrennt und nicht Teil der
// Ankündigung (Weg d), nennt der Satz sie weiter als unverändert.
// Der Satz von vorher für Grundlagen ohne `coversHeating` und ohne `announcedHeating` (Nachdruck wortgleich).
function announcedSentence(a: AnnouncedPrepayment, heatingCents: number): string {
  const head = 'Die monatlichen Vorauszahlungen ändert dieses Schreiben nicht.'
  if ('neutral' in a) return head
  const part = a.heatingCents !== undefined ? `, davon ${fmtEuro(a.heatingCents)} auf die Heiz- und Warmwasserkosten,` : ''
  const heating = a.heatingCents === undefined && heatingCents > 0 ? ` Die Vorauszahlung auf die Heiz- und Warmwasserkosten von ${fmtEuro(heatingCents)} bleibt unverändert.` : ''
  return `${head} Ihre Anpassung auf ${fmtEuro(a.cents)} ab ${monthLabel(a.from)}${part} haben wir Ihnen mit der Betriebskostenabrechnung mitgeteilt.${heating}`
}
