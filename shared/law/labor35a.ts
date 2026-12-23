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
// Mieters. Die Kostenart allein genügt nur, wo sie selbst ein Eintrag der Anlage 1 mit einer Antwort ist. Unter Heizung, Wasser,
// Strom und Antenne stehen auch nicht begünstigte Leistungen (Miete und Ablesung der Zähler, Abrechnung), und die
// Straßenreinigung ist nur auf dem Gehweg begünstigt; dort entscheidet erst die Beschreibung.
export const LABOR_35A_BY_CATEGORY: Readonly<Record<string, { kind: Labor35aKind; entry: string }>> = {
  Gebäudereinigung: { kind: 'dienstleistung', entry: 'Hausreinigung' },
  Gartenpflege: { kind: 'dienstleistung', entry: 'Gartenpflegearbeiten; Pflege der Außenanlagen' },
  Hauswart: { kind: 'dienstleistung', entry: 'Hausmeister, Hauswart' },
  Schornsteinfeger: { kind: 'handwerk', entry: 'Schornsteinfeger; Feuerstättenschau' },
  Aufzug: { kind: 'handwerk', entry: 'Fahrstuhlkosten (Wartung und Reparatur); Wartung: Aufzug; Technische Prüfdienste' },
}

// Wörter der Beschreibung (klein geschrieben), nach denselben Einträgen. `(?<!\p{L})` und `(?!\p{L})` sind Wortgrenzen, denn
// `\b` kennt keine Umlaute: „normaler“ ist kein Maler, „Urlaub“ kein Laub, „Scheck“ keine Hecke, „Erwartung“ keine Wartung.
export const LABOR_35A_WORDS = {
  // Nicht begünstigt oder „Abgrenzung im Einzelfall“: nie ein Vorschlag, gleich was sonst dasteht.
  none: /schädling|ungeziefer|tauben|gutacht|notruf|bereitschaft|ablese|ablesung|(heizkosten|verbrauchs)abrechnung|abrechnungsdienst|messdienst|miete(?!\p{L})|mietkosten|anmietung|leasing|verwalt(er|ung)|energie(ausweis|pass)|fahrbahn|abfuhr|(?<!\p{L})(ent)?leerung|fäkalien|erschließung|ausbaubeitrag|neubau|abriss|architekt|statik|wertermittlung|finanzierung|rücklage/u,
  // Eindeutige Handwerkerleistungen, auch gegen die Kostenart (die Dachrinne unter „Gebäudereinigung“).
  craft: /dachrinne|regenrinne|abfluss|rohrreinigung|dichtheitsprüfung|legionell|beprobung|feuerlösch|blitzschutz|graffiti|trockeneis|pflaster(?!\p{L})|pflasterarbeit|pflasterung|rückstau|schornstein|kaminkehrer|feuerstätte|hausschwamm|pilzbekämpfung|asbest|schadstoffsanierung|wärmedämm|tankreinigung|gartengestaltung|gartenumgestaltung|zaun|zäune|umzäunung|stützmauer|carport|(?<!\p{L})tüv(?!\p{L})/u,
  // Allgemeine Wörter einer Handwerkerleistung: In einer Dienstleistung nach der Kostenart ergeben sie keinen Vorschlag.
  craftGeneral: /(?<!er)wartung(?!shalle)|reparatur|instandsetz|instandhalt|überprüfung|(?<!rechnungs|beleg|kassen)prüfung|sanierung|montage|austausch|installation|renovier|modernisier|erneuer|anstrich|streichen|einbau|umbau|(?<!\p{L})maler(?!\p{L})|(?<!\p{L})maler(arbeit|betrieb|meister|firma)|dachdeck|elektriker|elektroanlage/u,
  service: /hausmeister|hauswart(?!ung)|gartenpflege|rasen ?(mäh|schnitt|pflege)|hecken? ?schn(itt|eiden)|(?<!\p{L})laub ?(entfernung|beseitigung|entfernen)|hausreinigung|gebäudereinigung|treppenreinigung|fenster ?(reinigung|putzen)|reinigung (des )?treppenhaus|gehweg|gehsteig|bürgersteig|pflege der außenanlage|außenanlagenpflege|wachdienst|minijob/u,
  // Die Kostenart sagt hier nichts mehr, ein eindeutiges Wort daneben schon: „Gärtner“ ist nach Anlage 1 im Einzelfall
  // abzugrenzen, die Fassade steht bei den Handwerkerleistungen und ihre Reinigung nirgends, Winterdienst ist nur auf dem
  // Gehweg begünstigt, eine Gebühr der Stadt meist gar nicht, Entsorgung nur als Nebenleistung; Baumfällung nennt sie nicht.
  open: /gärtner|fassade|gebühr|winterdienst|schnee|räumdienst|streudienst|straßenreinigung|entsorg|müll|abfall|baum|gehölz|bepflanz|neuanlage|anlegen/u,
} as const
