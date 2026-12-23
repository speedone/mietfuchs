// Haushaltsnahe Beschäftigung, haushaltsnahe Dienstleistung oder Handwerkerleistung (§ 35a EStG, #698): welcher Art das
// BMF-Schreiben die Leistungen hinter den Betriebskostenarten zuordnet. Kein `LawParam`: Es ist kein Wert, mit dem eine
// Abrechnung rechnet, sondern nur der Vorschlag im Formular (shared/labor35a.ts), den der Vermieter ändern kann.
//
// Gelesen am 23.12.2026: BMF-Schreiben vom 09.11.2016, IV C 8 - S 2296-b/07/10003 :008, DOK 2016/1021450
// (Volltext samt Anlagen 1 und 2 unter `url`, nicht amtliche Wiedergabe; das Muster der Anlage 2 zusätzlich amtlich bei der
// hessischen Finanzverwaltung, https://finanzen.hessen.de/sites/finanzen.hessen.de/files/2021-08/anlage_2_haushaltsnahe.pdf). Tragend:
// - Rdnr. 26: Beschäftigungsverhältnisse, Dienstleistungen und Handwerkerleistungen sind „jeweils gesondert
//   aufgeführt“; Rdnr. 27 gibt das dem Mieter mit derselben Bescheinigung (Muster Anlage 2, Abschnitte A, B und C).
// - Rdnr. 7 und 11: Vermieter nehmen nicht am Haushaltsscheckverfahren teil. Ihre Minijobs sind deshalb nicht nach § 35a
//   Abs. 1 begünstigt und gehören „zu den haushaltsnahen Dienstleistungen“. Eine eigene Art „Minijob“ gibt es an dieser
//   Stelle nicht, auch das Muster kennt keine.
// - Rdnr. 20: Auch die Prüfung der ordnungsgemäßen Funktion einer Anlage ist eine Handwerkerleistung.
// - Anlage 1 (zu Rdnrn. 1, 2, 11, 19 bis 22): beispielhafte Aufzählung, je Eintrag eine der beiden Spalten.
import type { Labor35aKind } from '../types.ts'
import type { Source } from './register.ts'

export const LABOR_35A_SOURCE: Source = {
  rank: 'interpretation',
  cite: 'BMF-Schreiben vom 09.11.2016, IV C 8 - S 2296-b/07/10003 :008, Rdnr. 7, 11, 20, 26 und 27, Anlage 1 und Anlage 2',
  url: 'https://www.steuerschroeder.de/Haushaltsnahe-Dienstleistungen.pdf',
  retrieved: '2026-12-23',
  checked: 'checked',
}

// Je Kostenart der Eintrag in Anlage 1, auf den sich der Vorschlag stützt. Wo der Arbeitslohn einer Kostenart nicht
// regelmäßig in eine der Spalten fällt (Müllabfuhr ist gar nicht begünstigt, „Sonstige“ kann alles sein), steht nichts.
export const LABOR_35A_BY_CATEGORY: Readonly<Record<string, { kind: Labor35aKind; entry: string }>> = {
  Straßenreinigung: { kind: 'dienstleistung', entry: 'Straßenreinigung; Winterdienst' },
  Gebäudereinigung: { kind: 'dienstleistung', entry: 'Hausreinigung' },
  Gartenpflege: { kind: 'dienstleistung', entry: 'Gartenpflegearbeiten; Pflege der Außenanlagen' },
  Hauswart: { kind: 'dienstleistung', entry: 'Hausmeister, Hauswart' },
  Schornsteinfeger: { kind: 'handwerk', entry: 'Schornsteinfeger; Feuerstättenschau' },
  Aufzug: { kind: 'handwerk', entry: 'Fahrstuhlkosten; Wartung: Aufzug; Technische Prüfdienste' },
  'Heizung und Warmwasser': { kind: 'handwerk', entry: 'Heizkosten: Heizungswartung und Reparatur; Legionellenprüfung' },
  'Beleuchtung/Allgemeinstrom': { kind: 'handwerk', entry: 'Elektroanlagen' },
  'Wasser/Abwasser': { kind: 'handwerk', entry: 'Wasserversorgung; Abwasserentsorgung; Beprobung des Trinkwassers' },
  Niederschlagswasser: { kind: 'handwerk', entry: 'Abwasserentsorgung' },
  'Kabel/Antenne': { kind: 'handwerk', entry: 'Datenverbindungen, s. Hausanschlüsse' },
}

// Wörter der Bezeichnung, nach denselben Einträgen. `NONE`: „Abgrenzung im Einzelfall“ (Schädlingsbekämpfung,
// Taubenabwehr, Gutachten) oder gar nicht begünstigt (Ablesedienst, Aufzugnotruf, Miete von Zählern, Verwaltergebühr).
export const LABOR_35A_WORDS = {
  none: /schädling|ungeziefer|tauben|gutacht|notruf|ables(e|ung)|gerätemiete|zählermiete|verwalt(er|ung)|energieausweis|energiepass/,
  // Eindeutige Einträge: Sie gelten auch gegen die Kostenart (die Dachrinne unter „Gebäudereinigung“).
  craft: /dachrinne|regenrinne|abfluss|rohrreinigung|kanalreinigung|legionell|trinkwasser(prüf|unter|beprob)|feuerlösch|rauch(warn)?melder|blitzschutz|dichtheit|graffiti|pflaster|rückstau|hebeanlage|schornstein|kaminkehrer|feuerstätte/,
  // Allgemeine Wörter einer Handwerkerleistung: nur, wo die Kostenart nichts sagt.
  craftGeneral: /wartung|reparatur|instandsetz|instandhalt|überprüf|prüfung|sanierung|montage|austausch|installation|maler|dachdeck|elektr/,
  service: /hausmeister|hauswart|gartenpflege|gartenarbeit|rasen|hecke|winterdienst|schnee|streudienst|laub|treppenhaus|hausreinigung|gebäudereinigung|treppenreinigung|fensterreinigung|gehweg|außenanlage|wachdienst|minijob/,
} as const
