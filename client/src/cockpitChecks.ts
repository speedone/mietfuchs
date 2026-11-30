// Prüfungen des Cockpits, ohne DOM prüfbar (cockpitChecks.test.ts).
import type { CostItem, MeterType, Notice, PropertyKind, Unit } from './types'
import { selfUsedWithin } from '../../shared/unitUsage.ts'
import { isNotAllocable } from './types'
import { fmtDate, fmtEuro } from './api'
import { andList, countOf } from '../../shared/wording.ts'
import { inheritedText, type Inherited } from '../../shared/landlord.ts'

// Nicht umlagefähige Positionen werden nie verteilt (calc.ts, `isNotAllocable`), ihr gespeicherter
// Schlüssel bedeutet also nichts (#142). Zählten sie mit, verlangte das Cockpit Ablesungen für eine
// Verwaltungsrechnung oder prüfte die Verteilbasis wegen der Erhaltungsrücklage.
const allocable = (items: CostItem[]) => items.filter((c) => !isNotAllocable(c.category))

// Die Zählertypen, nach denen im Jahr verbrauchsabhängig umgelegt wird.
export function meterTypesInUse(items: CostItem[]): Set<MeterType | null | undefined> {
  return new Set(allocable(items).filter((c) => c.key === 'meter').map((c) => c.meterType))
}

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
export function cockpitSubtitle({ loaded, fresh, open, sentAt = null, closed = false, deadline = null, start = null }: {
  loaded: boolean
  fresh: boolean
  open: readonly string[]
  sentAt?: string | null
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
export function selfPersonsCheck(unitNames: readonly string[], closed: boolean): { cta: string; detail: string } {
  const names = andList([...unitNames])
  const many = unitNames.length > 1
  const flats = many ? 'Wohnungen' : 'Wohnung'
  return closed
    ? { cta: `${flats} ansehen`, detail: `In der abgeschlossenen Abrechnung fehlte für ${names} die Personenzahl des eigenen Haushalts; die Mieter haben bei Kosten nach Personenzahl den Anteil Ihrer eigenen ${flats} mitgetragen. Die Abrechnung bleibt, wie sie ist; mit „Wieder öffnen“ auf der Seite Abrechnung lässt sie sich ändern.` }
    : { cta: 'Personenzahl eintragen', detail: `Für ${names} fehlt die Personenzahl des eigenen Haushalts. Die Mieter tragen sonst bei Kosten nach Personenzahl den Anteil Ihrer eigenen ${flats} mit.` }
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
// `steps`: der Plan von „In die Staffel übernehmen“ (je Mieter `pending`, `taken`, `blocked`), `open`: Nachzahlung (positiv)
// und Guthaben (negativ) je Mietverhältnis, die noch nicht als Zahlung „Abrechnung“ gebucht sind (`/open-balances`); `null`
// heißt nicht geladen, dann keine Zeile. Vor dem Versand nichts: Übernommen wird erst, wenn das Schreiben hinaus ist, und
// gezahlt wird auf das Schreiben hin.
export type AfterCloseCheck = { title: string; level: 'gruen' | 'gelb'; detail: string; tab?: 'abrechnung' | 'mietkonto'; cta?: string; followUp?: true }
export function afterCloseChecks(i: {
  sentAt: string | null
  steps: readonly { tenancyId: string; tenantName: string; state: 'pending' | 'taken' | 'blocked' }[] | null
  open: readonly { tenancyId: string; openCents: number }[] | null
  names: Readonly<Record<string, string>>
}): AfterCloseCheck[] {
  if (!i.sentAt) return []
  const out: AfterCloseCheck[] = []
  if (i.steps && i.steps.length > 0) {
    const pending = i.steps.filter((x) => x.state === 'pending')
    const blocked = i.steps.filter((x) => x.state === 'blocked')
    if (pending.length > 0) {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gelb', tab: 'abrechnung', cta: 'Vorauszahlung übernehmen', followUp: true,
        detail: `Der Brief kündigt für ${andList(pending.map((x) => x.tenantName))} eine neue Vorauszahlung an, die noch nicht in der Staffel steht. Bis dahin fordert das Mietkonto den bisherigen Betrag.` })
    } else if (blocked.length > 0) {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gelb', tab: 'abrechnung', cta: 'Grund ansehen', followUp: true,
        detail: `Für ${andList(blocked.map((x) => x.tenantName))} lässt sich die angekündigte Vorauszahlung nicht von selbst übernehmen; die Seite Abrechnung nennt den Grund und den Weg über die Stammdaten.` })
    } else {
      out.push({ title: 'Vorauszahlung in die Staffel übernehmen', level: 'gruen', detail: 'Die angekündigte Vorauszahlung steht in der Staffel.' })
    }
  }
  if (i.open && i.open.length > 0) {
    const due = i.open.filter((o) => o.openCents !== 0)
    if (due.length > 0) {
      const lines = due.map((o) => `${i.names[o.tenancyId] ?? 'Mieter'}: ${o.openCents > 0 ? `Nachzahlung ${fmtEuro(o.openCents)} noch nicht gebucht` : `Guthaben ${fmtEuro(-o.openCents)} noch nicht ausgezahlt`}`)
      out.push({ title: 'Zahlungen aus der Abrechnung', level: 'gelb', tab: 'mietkonto', cta: 'Zum Mietkonto', followUp: true,
        detail: `${lines.join('; ')}. Erfassen Sie sie im Mietkonto als Zahlung der Art „Abrechnung“, sobald sie fließen.` })
    } else {
      out.push({ title: 'Zahlungen aus der Abrechnung', level: 'gruen', detail: 'Alle Nachzahlungen und Guthaben dieser Abrechnung sind gebucht.' })
    }
  }
  return out
}
