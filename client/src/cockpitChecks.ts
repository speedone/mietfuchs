// Prüfungen des Cockpits, ohne DOM prüfbar (cockpitChecks.test.ts).
import type { CostItem, Notice, PropertyKind, SettlementClaims, Tenancy, Unit } from './types'
export { meterTypesInUse } from '../../shared/meterState.ts'
import { selfUsedWithin } from './usageWithin'
import { isNotAllocable } from './types'
import { fmtDate, fmtEuro } from './api'
import { andList, countOf } from '../../shared/wording.ts'
import { inheritedText, type Inherited } from '../../shared/landlord.ts'

// Nicht umlagefähige Positionen werden nie verteilt (calc.ts, `isNotAllocable`), ihr gespeicherter
// Schlüssel bedeutet also nichts (#142). Zählten sie mit, verlangte das Cockpit Ablesungen für eine
// Verwaltungsrechnung oder prüfte die Verteilbasis wegen der Erhaltungsrücklage.
const allocable = (items: CostItem[]) => items.filter((c) => !isNotAllocable(c.category))

// Kommt ein Schlüssel vor, dessen Verteilbasis die Wohnungen bilden? Auch die Gemeinschaftsabrechnung
// (#105) verteilt über die Wohnungen der Einheit.
export function usesUnitBasis(items: CostItem[]): boolean {
  return allocable(items).some((c) => c.key === 'area' || c.key === 'units' || c.key === 'persons' || c.key === 'external')
}

// Die grünen Zeilen „Mietverhältnisse & Flächen“ und „Kosten erfasst“, mit Ein- und Mehrzahl statt
// „Mietverhältnis(se)“ oder „Position(en)“ (#180).
//
// Einheiten ohne Wohnfläche und ohne Bewohner (`zeroArea`, Garage-artig nach `isGarageLike` in calc.ts, #135)
// sind eine Angabe und kein Fehler, die Zeile bleibt grün. Sie sagt aber, warum (Befund N2 aus #341): Bei
// Fläche und Personen tragen sie nichts; beim Schlüssel nach Einheiten zählt jede als eine Einheit
// (`basisUnits` in calc.ts). Das nennt die Zeile nur für die Einheiten in `byUnits`, also die, die an einer
// Position nach Einheiten im Zeitraum teilnehmen (`countsByUnits`).
// Die beteiligten Wohnungen für die Zeile „Mietverhältnisse“: vermietet, ohne eine Wohnung mit Zimmern (#573), denn sie
// steht in keiner Verteilbasis, ihre Zimmer zählen (Gesamtdurchsicht D4).
export function participatingUnits<U extends { id: string; participates: boolean; parentUnitId?: string | null }>(units: readonly U[]): U[] {
  const ids = new Set(units.map((u) => u.id))
  const flats = new Set(units.flatMap((u) => (u.parentUnitId && ids.has(u.parentUnitId) ? [u.parentUnitId] : [])))
  return units.filter((u) => u.participates && !flats.has(u.id))
}

export function tenanciesDetail(tenancies: number, notSettled: number, participating: number, zeroArea: string[], byUnits: string[] = []): string {
  const one = zeroArea.length === 1
  const all = byUnits.length === zeroArea.length && zeroArea.every((n) => byUnits.includes(n))
  const units = byUnits.length === 0
    ? ''
    : all
      ? `, nach Einheiten ${one ? 'als' : 'je als'} eine Einheit`
      : `, nach Einheiten ${byUnits.length === 1 ? `zählt ${byUnits[0]} als` : `zählen ${andList(byUnits)} je als`} eine Einheit`
  const zero = `${andList(zeroArea)} ohne Wohnfläche und ohne Bewohner (etwa Garage oder Stellplatz): ` +
    `Bei Fläche und Personen ${one ? 'zählt sie' : 'zählen sie'} nicht mit${units}`
  return `${countOf(tenancies, 'Mietverhältnis', 'Mietverhältnisse')}${notSettled > 0 ? `, davon ${notSettled} ohne Abrechnung` : ''}` +
    ` · ${countOf(participating, 'beteiligte Wohnung', 'beteiligte Wohnungen')} · ` +
    (zeroArea.length > 0 ? zero : 'vollständig')
}

// Zählt die Einheit bei einer umlagefähigen Position nach Einheiten im Zeitraum mit? Ohne Teilnehmerliste
// nehmen alle Einheiten teil, mit Liste nur die genannten (#94).
export function countsByUnits(items: CostItem[], unitId: string): boolean {
  return allocable(items).some((c) => c.key === 'units' && (c.participantUnitIds == null || c.participantUnitIds.includes(unitId)))
}

// Umlagefähige Kostenarten des Vorjahres, die im Jahr fehlen (#409), in der Reihenfolge des Vorjahres. Der
// Vergleich der Beträge überspringt sie, denn ohne Betrag gibt es keine Abweichung in Prozent; eine Rechnung,
// die noch aussteht, fiele dort nie auf.
export function missingSincePrevious(items: CostItem[], previous: CostItem[]): string[] {
  const now = new Set(items.map((c) => c.category))
  return [...new Set(allocable(previous).map((c) => c.category))].filter((cat) => !now.has(cat))
}

// Eine Eigentumswohnung, bei der von den umlagefähigen Kosten nur die Grundsteuer erfasst ist (#409): Alle
// übrigen stehen in der Hausgeldabrechnung der Gemeinschaft (shared/assessment.ts), die oft erst Monate
// nach dem Jahr kommt. Ohne Kosten sagt schon „Kosten erfasst“, dass nichts da ist; ohne Grundsteuer stimmte
// der Text der Zeile nicht.
export function condoWithoutHousingMoney(kind: PropertyKind | undefined, items: CostItem[]): boolean {
  const allocated = allocable(items)
  return kind === 'etw' && allocated.length > 0 && allocated.every((c) => c.category === 'Grundsteuer')
}

export function itemsDetail(items: number, sumCents: number, files: number): string {
  return `${countOf(items, 'Position', 'Positionen')} · Summe ${fmtEuro(sumCents)}${files ? ` · ${countOf(files, 'Belegdatei', 'Belegdateien')}` : ''}`
}

// „Kosten erfasst“ ohne Kosten (#447): Der Knopf führt in den Eingang der Belege. Wer nur Papier hat, fand dort keinen
// Weg zu den Kosten; die Zeile nennt deshalb beide.
export function noCostsDetail(label: string): string {
  return `Für ${label} sind noch keine Kosten erfasst. Laden Sie Belege im Eingang hoch, oder erfassen Sie die Kosten von Hand auf der Seite Kosten mit „+ Kostenposition anlegen“.`
}

// „Vermieter und Bankverbindung“ (#447): Name, Anschrift und IBAN des Vermieters gehörten zu keinem Schritt; dass der
// Absender fehlt, sagte erst die Seite Abrechnung. Keine der Angaben ändert eine Zahl.
// **In jedem Zustand eine Hilfe (`hint`), nie ein offener Punkt** (Durchsicht): Die Seite Abrechnung meldet „Absender
// fehlt“ nicht, wenn Briefpapier oder eine eigene Unterschrift den Absender trägt (`senderMissing` in letterView.ts).
// Die Unterschrift kennt das Cockpit aus den Anschreiben der Abrechnung (`ownSignature`), das Briefpapier lädt es nicht;
// ein offener Punkt bliebe dort für immer stehen. Und zählte die Zeile nur in manchen Zuständen, spränge der Nenner
// des Fortschritts.
// - Ohne Namen und ohne eigene Unterschrift gelb, mit Sprung; der Text stimmt mit und ohne Briefpapier.
// - Sonst grün. Fehlende Anschrift und IBAN werden nur genannt: Die Rücksendeangabe nennt ohne Anschrift die Adresse
//   des Objekts, und ob die IBAN bei einer Nachzahlung fehlt, prüft die Seite Abrechnung.
// `own`: Das Objekt führt einen eigenen Vermieter; dann stehen die Angaben beim Objekt (`senderFix`).
export const LANDLORD_CHECK = 'Vermieter und Bankverbindung'
export function landlordCheck(
  landlord: { landlordName: string; landlordAddress: string; iban: string },
  own: boolean,
  ownSignature = false,
  // #761: Was ein anderer Vermieter am Objekt aus den Einstellungen erbt (`inheritedForOther`); dann fragt die Zeile, ob das
  // stimmt. Ein Hinweis, der nie als offen zählt; er entfällt mit eigenen Angaben am Objekt oder der Übernahme dort.
  inherited: readonly Inherited[] = [],
): { level: 'gruen' | 'gelb'; detail: string; cta?: string; hint: true } {
  const name = landlord.landlordName.trim()
  const address = landlord.landlordAddress.trim()
  if (name === '' && !ownSignature) {
    return { level: 'gelb', hint: true, cta: 'Vermieter eintragen',
      detail: `Der Name des Vermieters fehlt. Ohne ihn stehen im Anschreiben weder Absender noch Unterschrift; das genügt nur, wenn Ihr Briefpapier den Absender nennt. Tragen Sie Name, Anschrift und Bankverbindung ${own ? 'in den Stammdaten beim Objekt' : 'in den Einstellungen'} ein.` }
  }
  if (inherited.length > 0) {
    const what = andList(inherited.map((x) => (x.field === 'iban' ? 'Bankverbindung' : x.label)))
    return { level: 'gelb', hint: true, cta: 'Angaben prüfen',
      detail: `Am Objekt steht ein anderer Vermieter als in den Einstellungen; ${what} ${inherited.length === 1 ? 'kommt' : 'kommen'} aus den Einstellungen: ${inheritedText(inherited)}. Stimmt das?` }
  }
  const who = name === '' ? 'Kein Name eingetragen, das Anschreiben trägt Ihre eigene Unterschrift' : name
  const where = address === '' ? 'ohne eigene Anschrift, die Rücksendeangabe nennt die Adresse des Objekts' : address
  return { level: 'gruen', hint: true, detail: `${who} · ${where} · ${landlord.iban.trim() === '' ? 'keine IBAN eingetragen' : 'IBAN eingetragen'}` }
}

// Nur Pauschale oder Inklusivmiete (#93): Niemand bekommt eine Abrechnung, also gibt es auch keine Frist. Eine Stelle für
// die Zeile „Abgeschlossen & versendet“ und die Marken im Kopf (#761: oben stand „Frist in … Tagen“ und „Entwurf“, unten
// „Keine Abrechnung nötig“).
export const nothingToSettle = (s: { statements: readonly unknown[]; notSettled?: readonly { usageConflict?: unknown }[] }): boolean =>
  s.statements.length === 0 && (s.notSettled ?? []).length > 0 && (s.notSettled ?? []).every((n) => !n.usageConflict)

// Unterzeile unter der Überschrift des Cockpits. Beim Erststart (#180) steht dort keine
// Checkliste, sondern zwei Knöpfe zum Anfangen; eine Zahl offener Punkte, die nirgends
// aufgezählt sind, sagte einem Vermieter ohne Vorkenntnisse nichts. Die Zeile nennt deshalb den
// ersten Schritt, die Punkte kommen mit der Checkliste, sobald etwas erfasst ist.
//
// Vor dem Abschluss verspricht die Zeile weder „vollständig“ noch „versandfertig“ (#409): Ob alle Rechnungen
// des Jahres vorliegen, weiß nur der Vermieter, eine nie erfasste Rechnung sieht keine Prüfung. Gefragt wird
// beim Abschließen (`closeMessage` in despiteErrors.ts).
//
// Nach dem Abschluss ist „dann ist die Abrechnung versandfertig“ falsch (UI-Durchsicht M9, #341): Die
// Zeile sagt dann, was geschehen ist, und nennt die offenen Punkte beim Namen (`open`, die Titel der
// Zeilen der Checkliste), denn eine versendete Abrechnung wird nicht mehr fertig, nur noch nachgearbeitet.
// Die Zeile „Abgeschlossen & versendet“ zählt dabei nicht mit, der Satz sagt ihren Stand selbst (Durchsicht S2):
// abgeschlossen, aber nicht versendet, mit der Frist des § 556 Abs. 3 BGB, die weiterläuft; versendet nach
// Ablauf der Frist ausdrücklich so.
export const SENT_CHECK = 'Abgeschlossen & versendet'
export function cockpitSubtitle({ loaded, fresh, open, sentAt = null, missing = [], closed = false, deadline = null, start = null }: {
  loaded: boolean
  fresh: boolean
  open: readonly string[]
  // Der Tag, an dem der letzte Mieter seine Abrechnung bekam; null, solange sie einem fehlt (#699, `missing`: die Namen)
  sentAt?: string | null
  missing?: readonly string[]
  closed?: boolean
  // Frist nach § 556 Abs. 3 BGB (ISO)
  deadline?: string | null
  // Der erste Schritt im leeren Bestand (emptyStock.ts)
  start?: string | null
}): string {
  if (!loaded) return 'Lade Abrechnungsstand …'
  if (fresh) return start ?? 'Legen Sie zuerst Ihre Stammdaten an und erfassen Sie dann die Belege des Jahres.'
  const others = open.filter((t) => t !== SENT_CHECK)
  // #762: Nach dem Abschluss ist nichts mehr „offen“, als wäre die Abrechnung unfertig; was bleibt, ist zu tun.
  const rest = closed || sentAt
    ? others.length > 0 ? `noch zu tun: ${andList(others.map((t) => `„${t}“`))}.` : 'nichts mehr zu tun.'
    : others.length > 0 ? `noch offen: ${andList(others.map((t) => `„${t}“`))}.` : 'nichts mehr offen.'
  // Ohne weitere offene Punkte endet der Satz, wo der Stand selbst noch etwas verlangt oder rot ist.
  const tail = others.length > 0 ? `; ${rest}` : '.'
  if (sentAt) {
    if (deadline !== null && sentAt > deadline) return `Versendet am ${fmtDate(sentAt)}, nach Ablauf der Frist (${fmtDate(deadline)})${tail}`
    return `Versendet am ${fmtDate(sentAt)}; ${rest}`
  }
  if (closed && missing.length > 0) return `Noch nicht versendet an ${andList(missing)}${deadline ? ` (Frist am ${fmtDate(deadline)})` : ''}${tail}`
  if (closed) return `Abgeschlossen, Versanddatum fehlt${deadline ? ` (Frist am ${fmtDate(deadline)})` : ''}${tail}`
  if (open.length === 0) return 'Nichts mehr offen.'
  return `Noch ${countOf(open.length, 'Punkt', 'Punkte')} offen.`
}

// Kontoauszug (#188): die Zeile im Cockpit zu Umsätzen, die noch nicht zugeordnet sind; ohne solche keine.
export function bankOpenText(count: number): string | null {
  if (count <= 0) return null
  return count === 1 ? '1 Umsatz aus dem Kontoauszug ist noch nicht zugeordnet.' : `${count} Umsätze aus dem Kontoauszug sind noch nicht zugeordnet.`
}

// Die Wohnung, für die die Berechnung `basis.self-no-persons` meldet (#755): eine selbst genutzte Wohnung ohne Personenzahl
// bei einer Position nach Personenzahl, deren Anteil dann die Mieter mittragen. **Das Cockpit liest den Hinweis und baut
// die Bedingung nicht nach** (calc.ts entscheidet, mit Nutzungswechsel, Teilnehmern und leerer Basis); zweimal
// hingeschrieben sagten Cockpit und Abrechnung irgendwann Verschiedenes. Der Hinweis trägt die erste betroffene Wohnung
// als Gegenstand (`unitSubject`); bei mehreren erscheint die nächste, sobald diese eingetragen ist. Eine Abrechnung ohne
// Hinweise (vor #112 abgeschlossen) ergibt nichts.
export function selfWithoutPersonsId(settlement: { notices?: Notice[] }): string | null {
  const hit = (settlement.notices ?? []).find((n) => n.code === 'basis.self-no-persons' && n.subject?.kind === 'unit')
  return hit?.subject?.id ?? null
}

// Alle Wohnungen, die der Hinweis meint: der Hinweis der Berechnung ist der alleinige Auslöser, aber sein Gegenstand ist nur die
// erste Wohnung (`unitSubject`). Ist er da, nennt das Cockpit alle im Zeitraum selbst genutzten Wohnungen ohne Personenzahl
// (`selfUsedWithin`, wie die Berechnung). Steht die Wohnung des Gegenstands nicht darunter, gilt nur sie.
export function selfUnitsWithoutPersons(units: readonly Unit[], subjectId: string, from: string, to: string): Unit[] {
  const list = units.filter((u) => selfUsedWithin(u, from, to) && !(Number(u.selfPersons) > 0))
  if (list.some((u) => u.id === subjectId)) return list
  const only = units.find((u) => u.id === subjectId)
  return only ? [only] : []
}

// Die gelbe Zeile „Verteilbasis“ dazu: was fehlt, was daraus folgt, wohin es geht. Bei abgeschlossener Abrechnung zeigt die
// Seite den eingefrorenen Stand: Die Zeile sagt es in der Vergangenheit und nennt den vorhandenen Weg („Wieder öffnen“ auf der
// Seite Abrechnung); eine Eintragung allein ändert den Stand nicht.
// `rooms`: Alle genannten Einheiten sind Zimmer (#1416); dann heißt es „Zimmer“ statt „Wohnung“.
export function selfPersonsCheck(unitNames: readonly string[], closed: boolean, rooms = false): { cta: string; detail: string } {
  const names = andList([...unitNames])
  const many = unitNames.length > 1
  const flats = rooms ? 'Zimmer' : many ? 'Wohnungen' : 'Wohnung'
  const own = rooms ? (many ? 'Ihrer eigenen Zimmer' : 'Ihres eigenen Zimmers') : `Ihrer eigenen ${flats}`
  return closed
    ? { cta: `${flats} ansehen`, detail: `In der abgeschlossenen Abrechnung fehlte für ${names} die Personenzahl des eigenen Haushalts; die Mieter haben bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil ${own} mitgetragen. Die Abrechnung bleibt, wie sie ist; mit „Wieder öffnen“ auf der Seite Abrechnung lässt sie sich ändern.` }
    : { cta: 'Personenzahl eintragen', detail: `Für ${names} fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl (auch wo ein Zähler nach Personen auf Zimmer geteilt wird) den Anteil ${own} mit; was wegen Leerstand bei Ihnen bleibt, ist dann in der Anlage V nicht abziehbar.` }
}

// Der „Nächste Schritt“ der Checkliste: erst rote, dann gelbe offene Punkte, unter den gelben zuerst, was eine Zahl der
// Abrechnung ändert (`changesNumbers`), dann der Rest. Sonst führte die Zeile „Belege nachreichen“ vor eine fehlende Angabe,
// die den Anteil der Mieter verschiebt (#755).
// #762: Nach dem Abschluss kommen danach die Schritte, die der Abschluss nach sich zieht (`followUp`: Versand, Übernahme der
// Vorauszahlung, Zahlungen), vor den übrigen gelben (Belege für die Einsicht).
export function nextStep<C extends { level: string; tab?: unknown; changesNumbers?: true; followUp?: true }>(checks: readonly C[]): C | undefined {
  return checks.find((c) => c.level === 'rot' && c.tab)
    ?? checks.find((c) => c.level === 'gelb' && c.tab && c.changesNumbers)
    ?? checks.find((c) => c.level === 'gelb' && c.tab && c.followUp)
    ?? checks.find((c) => c.level === 'gelb' && c.tab)
}

// #762, Punkt 3: Was nach dem Versand zu tun ist, als Zeilen der Checkliste (eine Quelle mit `nextStep`, keine Liste daneben).
// `steps`: der Plan von „In die Staffel übernehmen“ (je Mieter `pending`, `taken`, `blocked`), `null` nicht geladen. Vor dem
// Versand nichts: Übernommen wird erst, wenn das Schreiben hinaus ist, und gezahlt wird auf das Schreiben hin.
// `claims`: die offenen Posten aus abgeschlossenen Abrechnungen je Mietverhältnis (`OpenClaim`, Betriebs- und Heizkosten);
// leer heißt keine Zeile. Die eine Stelle, die sie herleitet, ist #763 (`GET /api/settlement-claims`, `openClaimsOf` unten).
export type OpenClaim = {
  tenancyId: string
  tenantName: string
  // Betriebskosten oder getrennte Heizkostenabrechnung, mit ihrer Bezeichnung („Abrechnung 2025“, „Heizkosten 2024/2025“)
  kind: 'operating' | 'heating'
  label: string
  // Ergebnis laut Abschluss: positiv schuldet der Mieter (Nachzahlung), negativ ist ein Guthaben auszuzahlen
  dueCents: number
  // Was davon nach den gebuchten Zahlungen „Abrechnung“ offen ist, im selben Vorzeichen; ein anderes Vorzeichen heißt zu viel
  // (etwa eine zugeordnete Zahlung nach dem Wiederöffnen mit kleinerem Ergebnis: zu erstatten bzw. zurückzufordern),
  // außer mit nachgezahlten Vorauszahlungen (#790): Dann schuldet der Vermieter den Rest
  openCents: number
  // #790: gezahlte Vorauszahlungen, die die Abrechnung nicht anrechnet (`SettlementClaim.laterPrepaymentCents`)
  laterCents?: number
  // #790, vierte Durchsicht S3: Teil des Betrags zugunsten des Mieters, der sich mit dem Rückstand im Mietkonto ausgleicht
  // (`SettlementClaim.rentArrearsOffsetCents`); auszuzahlen ist nur der Rest
  offsetCents?: number
  // Zahlungen „Abrechnung“ des Mietverhältnisses, die keiner abgeschlossenen Abrechnung zugeordnet sind (Betrag ohne Vorzeichen)
  unassignedCents: number
}
export type AfterCloseCheck = { title: string; level: 'gruen' | 'gelb'; detail: string; tab?: 'abrechnung' | 'mietkonto'; focus?: { kind: 'section'; section: 'prepaymentSteps' | 'settlementClaims' }; cta?: string; followUp?: true }
export const CLAIMS_CHECK = 'Zahlungen aus der Abrechnung'
export function afterCloseChecks(i: {
  sentAt: string | null
  steps: readonly { tenancyId: string; tenantName: string; state: 'pending' | 'taken' | 'blocked' }[] | null
  claims: readonly OpenClaim[]
}): AfterCloseCheck[] {
  if (!i.sentAt) return []
  const out: AfterCloseCheck[] = []
  if (i.steps && i.steps.length > 0) {
    const pending = i.steps.filter((x) => x.state === 'pending')
    const blocked = i.steps.filter((x) => x.state === 'blocked')
    const jump = { tab: 'abrechnung' as const, focus: { kind: 'section' as const, section: 'prepaymentSteps' as const }, followUp: true as const }
    if (pending.length > 0) {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gelb', ...jump, cta: 'Vorauszahlung übernehmen',
        detail: `Der Brief kündigt für ${andList(pending.map((x) => x.tenantName))} eine neue Vorauszahlung an, die noch nicht in der Staffel steht. Bis dahin fordert das Mietkonto den bisherigen Betrag.` })
    } else if (blocked.length > 0) {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gelb', ...jump, cta: 'Grund ansehen',
        detail: `Für ${andList(blocked.map((x) => x.tenantName))} lässt sich die angekündigte Vorauszahlung nicht von selbst übernehmen; die Seite Abrechnung nennt den Grund und den Weg über die Stammdaten.` })
    } else {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gruen', detail: 'Die angekündigte Vorauszahlung steht in der Staffel.' })
    }
  }
  const claim = claimsCheck(i.claims)
  if (claim) out.push(claim)
  return out
}

// Die Zeile „Zahlungen aus der Abrechnung“: offen, zu viel gebucht und nicht zugeordnet je als eigener Satz. Grün nur, wenn
// nichts davon bleibt; „zu viel“ und „nicht zugeordnet“ sind nie „alle gebucht“.
function claimsCheck(claims: readonly OpenClaim[]): AfterCloseCheck | null {
  if (claims.length === 0) return null
  const who = (c: OpenClaim) => `${c.tenantName} (${c.label})`
  // Mit nachgezahlten Vorauszahlungen (#790) darf der Rest das Vorzeichen wechseln, ohne dass etwas zu viel ist; sonst heißt
  // ein Wechsel, dass eine zugeordnete Zahlung mehr deckt, als das Ergebnis heute beträgt.
  const flips = (c: OpenClaim) => (c.laterCents ?? 0) > 0
  const offsetOf = (c: OpenClaim) => (c.openCents < 0 ? c.offsetCents ?? 0 : 0)
  // Offen ist, was noch zu zahlen bzw. auszuzahlen ist; was sich mit dem Rückstand ausgleicht, steht für sich (S3).
  const rest = (c: OpenClaim) => c.openCents + offsetOf(c)
  const open = claims.filter((c) => rest(c) !== 0 && (flips(c) || Math.sign(c.openCents) === Math.sign(c.dueCents)))
  const offset = claims.filter((c) => offsetOf(c) > 0)
  const over = claims.filter((c) => c.openCents !== 0 && !flips(c) && Math.sign(c.openCents) !== Math.sign(c.dueCents))
  const owedText = (c: OpenClaim) => !flips(c) ? 'Guthaben' : c.dueCents < 0 ? 'Guthaben und nachgezahlte Vorauszahlungen' : 'nachgezahlte Vorauszahlungen'
  const unassigned = [...new Map(claims.filter((c) => c.unassignedCents > 0).map((c) => [c.tenancyId, c])).values()]
  const parts: string[] = []
  if (open.length > 0) {
    // Größer als das Ergebnis (ohne nachgezahlte Vorauszahlungen) ist der Rest nur mit einer zugeordneten Zahlung, die ganz
    // zählt (zweite Durchsicht, 6): Der Satz nennt dann beides.
    const larger = (c: OpenClaim) => !flips(c) && Math.abs(c.openCents) > Math.abs(c.dueCents)
    const openText = (c: OpenClaim) => c.openCents > 0
      ? larger(c) ? `Nachzahlung ${fmtEuro(c.dueCents)} und eine zugeordnete Auszahlung, zusammen ${fmtEuro(c.openCents)} noch nicht gebucht` : `Nachzahlung ${fmtEuro(c.openCents)} noch nicht gebucht`
      : larger(c) ? `Guthaben ${fmtEuro(-c.dueCents)} und eine zugeordnete Zahlung des Mieters, zusammen ${fmtEuro(-rest(c))} noch nicht ausgezahlt` : `${owedText(c)} ${fmtEuro(-rest(c))} noch nicht ausgezahlt`
    parts.push(`${open.map((c) => `${who(c)}: ${openText(c)}`).join('; ')}. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen.`)
  }
  if (offset.length > 0) {
    parts.push(`${offset.map((c) => `${who(c)}: ${owedText(c)} ${fmtEuro(offsetOf(c))}`).join('; ')} gleichen sich mit dem Rückstand im Mietkonto aus; nichts auszuzahlen, solange der Rückstand besteht.`)
  }
  if (over.length > 0) {
    // Eine zugeordnete Zahlung zählt ganz bei ihrem Posten, auch wenn das Ergebnis nach dem Wiederöffnen kleiner oder 0 ist
    // (settlementClaims.ts, Regel 2): Der Rest ist dann zu erstatten bzw. zurückzufordern.
    const overText = (c: OpenClaim) => {
      const cents = fmtEuro(Math.abs(c.openCents))
      const todo = c.openCents < 0 ? 'zu erstatten' : 'zurückzufordern'
      if (c.dueCents === 0) return `${cents} ${c.openCents < 0 ? 'gezahlt' : 'ausgezahlt'}, obwohl die Abrechnung jetzt ausgeglichen ist, ${todo}`
      return `${cents} mehr ${c.dueCents > 0 ? 'gezahlt, als die Nachzahlung beträgt' : 'ausgezahlt, als das Guthaben beträgt'}, ${todo}`
    }
    parts.push(`${over.map((c) => `${who(c)}: ${overText(c)}`).join('; ')}. Erfassen Sie den Ausgleich im Mietkonto als Zahlung der Art „Abrechnung“ oder prüfen Sie die Zahlungen dort.`)
  }
  if (unassigned.length > 0) {
    parts.push(`${unassigned.map((c) => `${c.tenantName}: Zahlungen „Abrechnung“ über ${fmtEuro(c.unassignedCents)}`).join('; ')} gehören zu keiner abgeschlossenen Abrechnung.`)
  }
  if (parts.length === 0) {
    return { title: CLAIMS_CHECK, level: 'gruen', detail: `Alle Nachzahlungen und Guthaben aus ${andList([...new Set(claims.map((c) => c.label))])} sind gebucht.` }
  }
  return { title: CLAIMS_CHECK, level: 'gelb', tab: 'mietkonto', focus: { kind: 'section', section: 'settlementClaims' }, cta: 'Zum Mietkonto', followUp: true, detail: parts.join(' ') }
}

// #762 nach #763: die offenen Posten des Cockpits aus der einen Stelle (`GET /api/settlement-claims`, schon im Abruf der Seite):
// die Abrechnung des Objekts in diesem Zeitraum und die getrennten Heizkostenabrechnungen des Objekts, deren Heizperiode in
// ihm endet; je Mietverhältnis dazu, was an Zahlungen „Abrechnung“ keiner Abrechnung zugeordnet ist. Ohne Antwort keine Posten.
export function openClaimsOf(
  claims: Pick<SettlementClaims, 'claims' | 'unassigned'> | null,
  propertyId: string | null | undefined,
  period: { key: string; from: string; to: string },
): OpenClaim[] {
  if (!claims || !propertyId) return []
  const here = claims.claims.filter((c) => c.source.propertyId === propertyId
    && (c.source.kind === 'property' ? c.source.period === period.key : c.periodTo >= period.from && c.periodTo <= period.to))
  const loose = new Map<string, number>()
  for (const u of claims.unassigned) loose.set(u.tenancyId, (loose.get(u.tenancyId) ?? 0) + Math.abs(u.cents))
  return here.map((c) => ({
    tenancyId: c.tenancyId, tenantName: c.tenantName, kind: c.source.kind === 'heating' ? 'heating' : 'operating', label: c.label,
    dueCents: c.dueCents, openCents: c.openCents, unassignedCents: loose.get(c.tenancyId) ?? 0,
    ...(c.laterPrepaymentCents ? { laterCents: c.laterPrepaymentCents } : {}),
    ...(c.rentArrearsOffsetCents ? { offsetCents: c.rentArrearsOffsetCents } : {}),
  }))
}

// Umsatzsteuer (#316, Plan S1-4.2, `vat.option-unconfirmed`): Eine Option gilt nur, solange der Mieter die Räume für
// Umsätze nutzt, die den Vorsteuerabzug nicht ausschließen (§ 9 Abs. 2 UStG). Fehlt für das laufende Jahr eine
// Antwort (Bestätigung oder „Nein oder weiß nicht“; dann rechnet Mietfuchs ohne Steuer), nennt das Cockpit die
// Mietverhältnisse; eine Hilfe, die nie zum Fortschritt zählt.
export const VAT_UNCONFIRMED_CHECK = 'Umsatzsteuer: Nutzung bestätigt'
export function vatOptionUnconfirmed(
  tenancies: readonly Pick<Tenancy, 'id' | 'tenantName' | 'end' | 'vat' | 'vatConfirmations'>[], today: string,
): { level: 'gelb'; hint: true; cta: string; detail: string; tenancyIds: string[] } | null {
  const month = today.slice(0, 7)
  const year = Number(today.slice(0, 4))
  const open = tenancies.filter((t) => {
    if (t.end != null && t.end < today) return false
    const current = [...(t.vat ?? [])].filter((s) => s.from <= month).sort((a, b) => (a.from < b.from ? 1 : -1))[0]
    if (current?.treatment !== 'opted') return false
    return !(t.vatConfirmations ?? []).some((c) => c.year === year && (c.answer === 'yes' || c.answer === 'no'))
  })
  if (open.length === 0) return null
  const names = andList(open.map((t) => `„${t.tenantName}“`))
  return {
    level: 'gelb', hint: true, cta: 'Nutzung bestätigen', tenancyIds: open.map((t) => t.id),
    detail: `Für ${year} fehlt die Bestätigung, dass ${open.length === 1 ? 'der Mieter' : 'die Mieter'} ${names} die Räume nur für Geschäfte mit Vorsteuerabzug ${open.length === 1 ? 'nutzt' : 'nutzen'} (§ 9 Abs. 2 UStG). Ohne sie bleibt die Umsatzsteuer stehen, wie vereinbart; tragen Sie die Bestätigung im Mietverhältnis ein.`,
  }
}
