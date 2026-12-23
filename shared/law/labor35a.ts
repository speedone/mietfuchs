// Haushaltsnahe Beschäftigung, haushaltsnahe Dienstleistung oder Handwerkerleistung (§ 35a EStG, #698): welcher Art das
// BMF-Schreiben die Leistungen hinter den Betriebskostenarten zuordnet. Kein `LawParam`: Es ist kein Wert, mit dem eine
// Abrechnung rechnet, sondern nur der Vorschlag im Formular (shared/labor35a.ts), den der Vermieter ändern kann.
//
// Gelesen am 23.12.2026 in der amtlichen Fassung (Amtliches Einkommensteuer-Handbuch 2025, Anhang 27b II, `url`, samt
// Anlagen 1 und 2): BMF-Schreiben vom 09.11.2016 (BStBl I S. 1213), IV C 8 - S 2296-b/07/10003 :008, 2016/1021450, unter
// Berücksichtigung der Änderungen durch BMF vom 01.09.2021 (BStBl I S. 1494). Die Änderung betrifft Rdnr. 2, Rdnr. 22 und in
// Anlage 1 Straßenreinigung und Winterdienst. Tragend:
// - Rdnr. 26: Beschäftigungsverhältnisse, Dienstleistungen und Handwerkerleistungen sind „jeweils gesondert
//   aufgeführt“; Rdnr. 27 gibt das dem Mieter mit derselben Bescheinigung (Muster Anlage 2, Abschnitte A, B und C).
// - Rdnr. 7 und 11: Vermieter können nicht am Haushaltsscheckverfahren teilnehmen. Ihre Minijobs sind deshalb nicht nach § 35a
//   Abs. 1 begünstigt und fallen „unter die haushaltsnahen Dienstleistungen“. Eine eigene Art „Minijob“ gibt es an dieser
//   Stelle nicht, auch das Muster kennt keine.
// - Rdnr. 2 (2021): Leistungen der öffentlichen Hand, die allen beteiligten Haushalten zugutekommen, sind nicht begünstigt.
// - Rdnr. 20: Auch die Prüfung der ordnungsgemäßen Funktion einer Anlage ist eine Handwerkerleistung.
// - Rdnr. 39: Zu den Arbeitskosten gehören in Rechnung gestellte Maschinen- und Fahrtkosten; Material bleibt außer Ansatz.
// - Anlage 1 (zu Rdnrn. 1, 2, 11, 19 bis 22): beispielhafte Aufzählung, je Eintrag eine der beiden Spalten.
import type { Labor35aKind } from '../types.ts'
import type { Source } from './register.ts'

export const LABOR_35A_SOURCE: Source = {
  rank: 'interpretation',
  cite: 'BMF-Schreiben vom 09.11.2016 (BStBl I S. 1213), geändert durch BMF-Schreiben vom 01.09.2021 (BStBl I S. 1494), Rdnr. 2, 7, 11, 20, 26, 27 und 39, Anlage 1 und Anlage 2',
  url: 'https://esth.bundesfinanzministerium.de/esth/2025/B-Anhaenge/Anhang-27b/II/inhalt.html',
  retrieved: '2026-12-23',
  checked: 'checked',
}

// **Im Zweifel kein Vorschlag**: An einer neuen Position ist er vorausgewählt und steht am Ende in der Steuererklärung des
// Mieters. Die Kostenart allein genügt nur, wo sie selbst ein Eintrag der Anlage 1 mit einer Antwort ist, und nur, wenn die
// Beschreibung leer ist oder aus `same` und Füllwörtern besteht: Unter „Gartenpflege“ steht auch die neue Terrasse. Unter Heizung,
// Wasser, Strom und Antenne stehen auch nicht begünstigte Leistungen (Miete und Ablesung der Zähler, Abrechnung), und die
// Straßenreinigung ist nur auf dem Gehweg begünstigt; dort entscheidet immer die Beschreibung.
// `same` gilt je Wort: Es sagt dasselbe wie die Kostenart. Die Kehrgebühr gehört dazu („Gebühr für den Schornsteinfeger“,
// Eintrag „Überprüfung von Anlagen“).
export const LABOR_35A_BY_CATEGORY: Readonly<Record<string, { kind: Labor35aKind; entry: string; same: RegExp }>> = {
  Gebäudereinigung: {
    kind: 'dienstleistung', entry: 'Hausreinigung',
    same: /^(gebäude|haus|treppen|treppenhaus|flur|hausflur|unterhalts)?reinigung$|^(reinigungs|putz)dienst$|^putzen$|^treppenhaus$|^treppe$|^(haus)?flur$/u,
  },
  Gartenpflege: {
    kind: 'dienstleistung', entry: 'Gartenpflegearbeiten; Pflege der Außenanlagen',
    same: /^garten(pflege|pflegearbeiten)?$|^pflege$|^(grün|außenanlagen)pflege$|^außenanlagen?$|^grün(anlagen?|flächen?)$/u,
  },
  Hauswart: { kind: 'dienstleistung', entry: 'Hausmeister, Hauswart', same: /^(hausmeister|hauswart)(s|in|dienste?|service|tätigkeit(en)?|arbeiten|leistung(en)?|kosten|lohn|vertrag)?$/u },
  Schornsteinfeger: {
    kind: 'handwerk', entry: 'Schornsteinfeger; Feuerstättenschau; Überprüfung von Anlagen (Gebühr für den Schornsteinfeger)',
    same: /^(schornsteinfeger|kaminkehrer|kehr)(arbeiten|gebühr(en)?)?$|^kehren$|^feuerstättenschau$|^(abgas|emissions)?messung$|^abgaswegeüberprüfung$/u,
  },
  Aufzug: { kind: 'handwerk', entry: 'Fahrstuhlkosten (Wartung und Reparatur); Wartung: Aufzug; Technische Prüfdienste', same: /^(aufzugs?|fahrstuhl)(wartung|prüfung|reparatur)?$|^(voll|teil)?wartung$|^wartungsvertrag$|^reparatur$|^(haupt|zwischen)?prüfung$|^tüv$/u },
}

// Wörter ohne eigene Aussage: Zeitraum, Häufigkeit und Verbindungswörter.
export const LABOR_35A_FILLER = /^(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|jan|feb|mrz|apr|jun|jul|aug|sep|sept|okt|nov|dez|jahr|jahres|jahresrechnung|rechnung|saison|quartal|halbjahr|monate?|wochen?|(viertel|halb)?jährlich|monatlich|wöchentlich|laufend|regelmäßig|bis|und|von|vom|für|im|in|am|der|die|das|des|den|dem|zum|zur|inkl|inklusive|kosten|arbeitskosten|lohnkosten|lohnanteil|haus|objekt)$/u

// Wörter der Beschreibung (klein geschrieben), nach den Einträgen der Anlage 1. `(?<!\p{L})` und `(?!\p{L})` sind Wortgrenzen,
// denn `\b` kennt keine Umlaute: „normaler“ ist kein Maler, „Urlaub“ kein Laub, „Zaunkönig“ kein Zaun, „natürlich“ keine Tür.
export const LABOR_35A_WORDS = {
  // Nie ein Vorschlag, gleich was sonst dasteht: Verneinung („ohne Wartung“) und Firmenname („Zaunkönig GmbH“) …
  unclear: /(?<!\p{L})(ohne|keine?[rsnm]?|nicht|außer|exkl|exklusive|statt|gmbh|mbh|ug|ag|kg|ohg|gbr|e\. ?k|firma|fa|inh|inhaber|\p{L}*(betrieb|meisterbetrieb))(?!\p{L})/u,
  // … nicht begünstigt, „Abgrenzung im Einzelfall“, Leistung der öffentlichen Hand, Kauf …
  none: /schädling|ungeziefer|tauben|(?<!\p{L})ratten|wespen|gutacht|notruf|notdienst|bereitschaft|ablese|ablesung|(?<!jahres)abrechnung|messdienst|miete(?!\p{L})|mietkosten|anmietung|leasing|verwalt(er|ung)|energie(ausweis|pass)|beratung|steuerberat|buchhalt|(beleg|rechnungs|kassen|buch)prüfung|versicher|fahrbahn|abfuhr|(?<!\p{L})(ent)?leerung|fäkalien|gebühr|satzung|bescheid|(?<!\p{L})(stadt|gemeinde|kommune|kauf|ankauf|anschaffung)(?!\p{L})|erschließung|ausbaubeitrag|neubau|abriss|architekt|statik|wertermittlung|finanzierung|rücklage|wartungsfrei/u,
  // … und was ein Wort der Dienstleistung daneben unsicher macht (nicht das einer Handwerkerleistung).
  noService: /material|(reinigungs|putz|spül)mittel|streu(salz|gut|sand)|dünger|pflanz|müll(?!er)|tonne|(?<!\p{L})baum(?!ann)|bäume|gehölz|fassade|(?<!\p{L})neu|anlegen|(?<!\p{L})angelegt|verleg|aufbau|(?<!\p{L})bau(?!\p{L})/u,
  // Handwerkerleistung schon nach dem Wort allein, auch gegen die Kostenart (die Dachrinne unter „Gebäudereinigung“).
  craft: /(dach|regen)rinnenreinigung|reinigung (der )?(dach|regen)rinnen?|abfluss(rohr)?reinigung|rohrreinigung|dichtheitsprüfung|legionellen(über)?prüfung|beprobung|(prüfung|untersuchung) (auf )?legionellen|graffiti|trockeneisreinigung|pflaster(arbeit|ung)|(?<!\p{L})pflastern(?!\p{L})|schornsteinfeger|kaminkehrer|feuerstättenschau|hausschwamm|pilzbekämpfung|asbestsanierung|schadstoffsanierung|wärmedämm|tankreinigung|gartengestaltung|gartenumgestaltung|(?<!\p{L})(garten)?(zaun|zäune)(?!\p{L})|zaunbau|umzäunung|stützmauer|carport|terrassenüberdachung|(?<!\p{L})tüv(?!\p{L})|(?<!\p{L})maler(arbeiten)?(?!\p{L})|dachdecker/u,
  // Eine Tätigkeit des Handwerks zählt nur zusammen mit dem, woran gearbeitet wird; neben einer Dienstleistung macht sie die
  // Antwort in jedem Fall offen. Beim Aufzug und bei der Heizung nennt schon die Kostenart die Anlage, das genügt aber nur für
  // `upkeep`, nicht für „Prüfung“ (der Unterlagen) oder „Austausch“ (der Leuchtmittel).
  craftWork: /(?<!er)wartung(?!shalle)|reparatur|instandsetz|instandhalt|prüfung|sanierung|montage|austausch|installation|renovier|modernisier|erneuer|anstrich|streichen|einbau|umbau/u,
  upkeep: /(?<!er)wartung(?!shalle)|reparatur|instandsetz|instandhalt/u,
  craftObject: /heizung|therme(?!\p{L})|heizkessel|(?<!\p{L})(kessel|brenner|öltank|tank|gastank)|aufzug|fahrstuhl|feuerlösch|rauch(warn)?melder|blitzschutz|hebeanlage|rückstau|pumpe|satellitenanlage|antennenanlage|elektro(anlage|installation)|(wasser|gas|strom|wärme|warmwasser|kaltwasser)(zähler|leitung)|(?<!\p{L})dach(?!\p{L})|(dach|regen)rinne|(?<!\p{L})(fenster|türen|(haus|keller|wohnungs|eingangs)?tür)(?!\p{L})/u,
  service: /(?<!\p{L})(hausmeister|hauswart)(s|in|dienste?|service|tätigkeit(en)?|arbeiten|leistung(en)?|kosten|lohn|vertrag)?(?!\p{L})|gartenpflege|rasen ?(mähen|mahd|schnitt|pflege)|hecken? ?schn(itt|eiden)|(?<!\p{L})laub ?(entfernung|beseitigung|entfernen)|hausreinigung|gebäudereinigung|treppenreinigung|fenster ?(reinigung|putzen)|reinigung (des )?treppenhaus|(gehweg|gehsteig|bürgersteig)(reinigung|(e|es)? (reinigen|räumen|fegen|kehren))|reinigung (des )?(gehweg|gehsteig|bürgersteig)|(winterdienst|schnee(räumen|räumung)|räumdienst)[^.;]*(gehweg|gehsteig|bürgersteig)|(gehweg|gehsteig|bürgersteig)[^.;]*(winterdienst|schneeräum|räumdienst)|pflege der außenanlage|außenanlagenpflege|(?<!\p{L})(wachdienst|minijob)(?!\p{L})/u,
} as const
// Kostenarten, die die Anlage schon nennen (`upkeep`).
export const LABOR_35A_PLANT_CATEGORIES: readonly string[] = ['Aufzug', 'Heizung und Warmwasser']
