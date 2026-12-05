// Prüf- und Wartungspflichten der Ausstattung (#801, Entwurf 2026-12-04-wartung-design.md, 3.1, 3.2, 3.7).
// Die Rechnung steht in shared/maintenance/duties.ts und nimmt jede Frist von hier; im Code dort steht keine
// Zahl (law-literals.test.ts).
//
// Rang: `law` nur, wo Gesetz oder Verordnung Pflicht und Abstand nennen; nur diese Pflichten können „fällig“
// sein. Normen (DIN), Herstellerangaben und Praxis sind Empfehlungen mit dem Satz „keine gesetzliche Frist“.
// Gelesen sind die Gesetze am 04.12.2026 (gesetze-im-internet.de, Kopien in mietfuchs-recherche/wartung/norm/)
// bzw. am 05.12.2026 (§ 44 TrinkwV, § 14 1. BImSchV, § 46 AwSV, Anl. 6 AwSV, die Bremer und die
// rheinland-pfälzischen Gesetzblätter und die Quellen der Empfehlungen). `checked` bei einer Empfehlung bezieht
// sich auf die genannte Quelle, nicht auf den Normtext: DIN 14676-1, DIN EN 1176-7, DIN 14406-4 und DVGW-TRGI
// sind nur kostenpflichtig erhältlich und bleiben ungelesen.
//
// Zeitregel aller Werte: `eventDate`, maßgeblich ist der Tag der Fälligkeit bzw. des Einbaus.
import type { FederalState } from '../types.ts'
import { germanDate, type LawParam } from './register.ts'

const READ = '2026-12-04'
const REREAD = '2026-12-05'
const months = (n: number): string => (n % 12 === 0 ? (n === 12 ? 'jährlich' : `alle ${n / 12} Jahre`) : `alle ${n} Monate`)
const nth = (n: number): string => (n === 1 ? 'jedes' : n === 2 ? 'jedes zweite' : n === 3 ? 'jedes dritte' : n === 5 ? 'jedes fünfte' : `jedes ${n}.`)

// ---------- Trinkwasser ----------

// § 31 Abs. 1 TrinkwV: untersuchungspflichtig bei einem Speicher- oder zentralen Durchfluss-Trinkwassererwärmer
// mit mehr als 400 Litern oder mehr als 3 Litern in mindestens einer Leitung zwischen Erwärmer und Entnahmestelle
// (ohne Zirkulation), mit Duschen oder anderer Vernebelung, nicht in einem Ein- oder Zweifamilienhaus. Abs. 2
// Nr. 2 a: bei gewerblicher, nicht öffentlicher Abgabe mindestens alle drei Jahre. Abs. 4: bei neu in Betrieb
// genommener Anlage die erste Untersuchung binnen drei bis zwölf Monaten nach der Inbetriebnahme.
export type Legionella = { readonly storageLitres: number; readonly pipeLitres: number; readonly maxUnitsExempt: number; readonly intervalMonths: number; readonly firstFromMonths: number; readonly firstToMonths: number }
export const trinkwvLegionella: LawParam<Legionella, 'eventDate'> = {
  id: 'trinkwv.legionella',
  title: 'Untersuchung auf Legionellen',
  norm: '§ 31 Abs. 1, Abs. 2 Nr. 2 Buchst. a, Abs. 4 TrinkwV',
  timing: 'eventDate',
  versions: [{
    value: { storageLitres: 400, pipeLitres: 3, maxUnitsExempt: 2, intervalMonths: 36, firstFromMonths: 3, firstToMonths: 12 },
    source: { rank: 'law', cite: '§ 31 Abs. 1, Abs. 2 Nr. 2 Buchst. a, Abs. 4 TrinkwV', url: 'https://www.gesetze-im-internet.de/trinkwv_2023/__31.html', retrieved: READ, checked: 'checked' },
    enacted: 'TrinkwV vom 20.06.2023 (BGBl. 2023 I Nr. 159)',
  }],
  describe: (v) => `mindestens ${months(v.intervalMonths)}; die erste Untersuchung ${v.firstFromMonths} bis ${v.firstToMonths} Monate nach der Inbetriebnahme; bei einem Speicher über ${v.storageLitres} Litern oder über ${v.pipeLitres} Litern in einer Leitung, mit Duschen, nicht im Ein- oder Zweifamilienhaus`,
}

// § 44 Abs. 3 Satz 1 TrinkwV: das Original der Niederschrift mindestens zehn Jahre aufbewahren.
export const trinkwvRecordRetention: LawParam<{ readonly years: number }, 'eventDate'> = {
  id: 'trinkwv.record-retention',
  title: 'Niederschrift der Untersuchung aufbewahren',
  norm: '§ 44 Abs. 3 TrinkwV',
  timing: 'eventDate',
  versions: [{
    value: { years: 10 },
    source: { rank: 'law', cite: '§ 44 Abs. 3 Satz 1 TrinkwV', url: 'https://www.gesetze-im-internet.de/trinkwv_2023/__44.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'TrinkwV vom 20.06.2023 (BGBl. 2023 I Nr. 159)',
  }],
  describe: (v) => `mindestens ${v.years} Jahre vom Tag der Untersuchung an`,
}

// ---------- Aufzug ----------

// BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1: wiederkehrende Hauptprüfung durch eine zugelassene Überwachungsstelle;
// die Frist legt der Arbeitgeber fest, sie „darf zwei Jahre nicht überschreiten“; § 16 Abs. 2 gilt entsprechend, und
// § 16 Abs. 3 verweist auf § 14 Abs. 5. Nr. 4.3: „in der Mitte des Prüfzeitraums zwischen zwei Prüfungen nach
// Nummer 4.1“ eine Zwischenprüfung, „§ 14 Absatz 5 gilt entsprechend“. § 14 Abs. 5 BetrSichV: Der Fälligkeitstermin
// wird mit Monat und Jahr angegeben; die Frist für die nächste Prüfung beginnt mit dem Fälligkeitstermin der letzten,
// bei einer Prüfung vor dem Fälligkeitstermin mit Monat und Jahr der Durchführung (Satz 4 nur bei Prüffristen über
// zwei Jahren, bei Aufzügen also nie); fristgerecht ist eine Prüfung „spätestens zwei Monate nach dem
// Fälligkeitstermin“. Die Mitte einer ungeraden Frist rundet Mietfuchs auf den früheren Monat ab (Auslegung).
export type ElevatorMain = { readonly maxMonths: number; readonly graceMonths: number }
export const betrsichvElevatorMain: LawParam<ElevatorMain, 'eventDate'> = {
  id: 'betrsichv.elevator-main',
  title: 'Hauptprüfung des Aufzugs',
  norm: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1, § 16 Abs. 3, § 14 Abs. 5',
  timing: 'eventDate',
  versions: [{
    value: { maxMonths: 24, graceMonths: 2 },
    source: { rank: 'law', cite: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1 Satz 3 und 4; § 16 Abs. 3 Satz 1, § 14 Abs. 5 Satz 1 bis 3 und 6', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/__14.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'BetrSichV vom 03.02.2015 (BGBl. I S. 49)',
  }],
  describe: (v) => `Frist legt der Betreiber fest, höchstens ${v.maxMonths} Monate ab dem Fälligkeitsmonat der letzten Prüfung; fristgerecht bis ${v.graceMonths} Monate danach`,
}
export const betrsichvElevatorInterim: LawParam<{ readonly fractionOfMain: number }, 'eventDate'> = {
  id: 'betrsichv.elevator-interim',
  title: 'Zwischenprüfung des Aufzugs',
  norm: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.3',
  timing: 'eventDate',
  versions: [{
    value: { fractionOfMain: 0.5 },
    source: { rank: 'law', cite: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.3 Satz 1 und 2', url: 'https://www.gesetze-im-internet.de/betrsichv_2015/anhang_2.html', retrieved: READ, checked: 'checked' },
    enacted: 'BetrSichV vom 03.02.2015 (BGBl. I S. 49)',
  }],
  describe: () => 'in der Mitte zwischen zwei Hauptprüfungen, nach Monat und Jahr wie die Hauptprüfung',
}

// ---------- Feuerungsanlagen ----------

// § 15 Abs. 3 1. BImSchV: Öl- oder Gasfeuerung ab 4 kW einmal in jedem dritten Kalenderjahr, wenn Inbetriebnahme
// oder wesentliche Änderung zwölf Jahre und weniger zurückliegt, sonst in jedem zweiten; mit selbstkalibrierender
// kontinuierlicher Regelung in jedem fünften. Ausnahme (`condensingGasExempt`): § 15 Abs. 4 Nr. 1 nimmt Anlagen nach
// § 14 Abs. 3 aus, und § 14 Abs. 3 Nr. 4 nennt Brennwertgeräte „hinsichtlich der Anforderungen des § 10“. Für Gas ist
// § 10 die einzige Anforderung (§ 9 Abs. 2; § 9 Abs. 1 gilt nur im Betrieb mit Heizöl EL), ein Gas-Brennwertgerät
// wird also nicht wiederkehrend gemessen. Für Öl bleiben §§ 7 und 8 (Rußzahl, Ölderivate), Öl-Brennwert wird gemessen.
// Am 05.12.2026 gelesen: §§ 7 bis 10, 14, 15 1. BImSchV.
export type MeasurementOilGas = { readonly minKw: number; readonly youngYears: number; readonly youngEvery: number; readonly oldEvery: number; readonly selfCalibratingEvery: number; readonly condensingGasExempt: boolean }
export const bimschvMeasurementOilGas: LawParam<MeasurementOilGas, 'eventDate'> = {
  id: 'bimschv.measurement-oil-gas',
  title: 'Abgasmessung der Öl- oder Gasfeuerung',
  norm: '§ 15 Abs. 3 und 4 1. BImSchV',
  timing: 'eventDate',
  versions: [{
    value: { minKw: 4, youngYears: 12, youngEvery: 3, oldEvery: 2, selfCalibratingEvery: 5, condensingGasExempt: true },
    source: { rank: 'law', cite: '§ 15 Abs. 3, Abs. 4 Nr. 1 mit § 14 Abs. 3 Nr. 4, § 9 Abs. 2, § 10 Abs. 1 1. BImSchV', url: 'https://www.gesetze-im-internet.de/bimschv_1_2010/__15.html', retrieved: REREAD, checked: 'checked' },
    enacted: '1. BImSchV vom 26.01.2010 (BGBl. I S. 38)',
  }],
  describe: (v) => `ab ${v.minKw} kW ${nth(v.youngEvery)} Kalenderjahr, wenn die Inbetriebnahme höchstens ${v.youngYears} Jahre zurückliegt, sonst ${nth(v.oldEvery)}; mit selbstkalibrierender Regelung ${nth(v.selfCalibratingEvery)}${v.condensingGasExempt ? '; Gas-Brennwertgeräte nicht' : ''}`,
}
// § 15 Abs. 1 1. BImSchV: Feuerung für feste Brennstoffe ab 4 kW, ausgenommen Einzelraumfeuerungsanlagen, einmal in
// jedem zweiten Kalenderjahr.
export const bimschvMeasurementSolid: LawParam<{ readonly minKw: number; readonly every: number }, 'eventDate'> = {
  id: 'bimschv.measurement-solid',
  title: 'Messung der Feuerung für feste Brennstoffe',
  norm: '§ 15 Abs. 1 1. BImSchV',
  timing: 'eventDate',
  versions: [{
    value: { minKw: 4, every: 2 },
    source: { rank: 'law', cite: '§ 15 Abs. 1 Satz 1 1. BImSchV', url: 'https://www.gesetze-im-internet.de/bimschv_1_2010/__15.html', retrieved: READ, checked: 'checked' },
    enacted: '1. BImSchV vom 26.01.2010 (BGBl. I S. 38)',
  }],
  describe: (v) => `ab ${v.minKw} kW, keine Einzelraumfeuerung: ${nth(v.every)} Kalenderjahr`,
}
// § 14 Abs. 2 1. BImSchV: Feuerungsanlage, ab dem 22.03.2010 errichtet oder wesentlich geändert, für die in § 3
// Abs. 3, § 4 Abs. 1, 3 bis 7, § 5, § 6 Abs. 1 oder 2 oder §§ 7 bis 10 Anforderungen festgelegt sind, binnen vier
// Wochen nach der Inbetriebnahme feststellen lassen. Eine Leistungsgrenze gibt es dafür nicht: § 6 Abs. 1 (Öl- und
// Gasfeuerung mit Wasser als Wärmeträger unter 1 MW, NOx-Bescheinigung) und § 4 Abs. 1 (feste Brennstoffe) gelten ohne
// Untergrenze. § 14 Abs. 3 Nr. 4 nimmt Brennwertgeräte nur „hinsichtlich der Anforderungen des § 10“ aus, die
// Feststellung zu § 6 bleibt also. Ausgenommen sind nach Abs. 3 Nr. 1 und 2 Einzelraumfeuerungen für flüssige
// Brennstoffe und reine Warmwasserbereiter bis 11 kW; die Heizungen des Katalogs sind keines von beiden.
// Am 05.12.2026 gelesen: §§ 3 bis 6, 14 1. BImSchV.
export const bimschvFirstMeasurement: LawParam<{ readonly builtFrom: string; readonly weeks: number }, 'eventDate'> = {
  id: 'bimschv.first-measurement',
  title: 'Erstmessung der neuen Feuerungsanlage',
  norm: '§ 14 Abs. 2 1. BImSchV',
  timing: 'eventDate',
  versions: [{
    value: { builtFrom: '2010-03-22', weeks: 4 },
    source: { rank: 'law', cite: '§ 14 Abs. 2 und 3 mit § 4 Abs. 1, § 6 Abs. 1 1. BImSchV', url: 'https://www.gesetze-im-internet.de/bimschv_1_2010/__14.html', retrieved: REREAD, checked: 'checked' },
    enacted: '1. BImSchV vom 26.01.2010 (BGBl. I S. 38)',
  }],
  describe: (v) => `binnen ${v.weeks} Wochen nach der Inbetriebnahme, bei Anlagen ab dem ${germanDate(v.builtFrom)}, auch Brennwertgeräte`,
}

// KÜO Anlage 1: Überprüfungen je Kalenderjahr. Gas (Nr. 3): raumluftabhängig einmal im Kalenderjahr (3.1),
// raumluftunabhängig oder Brennwert an Überdruck-Abgasanlage in jedem zweiten (3.2, 3.3), mit selbstkalibrierender
// Regelung in jedem dritten (3.5). Öl (Nr. 2): nach § 15 1. BImSchV überwacht einmal im Kalenderjahr (2.6); mit
// schwefelarmem Heizöl als Brennwert an Überdruck-Abgasanlage oder raumluftunabhängig in jedem zweiten (2.8),
// dazu selbstkalibrierend in jedem dritten (2.10). Maßgeblich ist der Feuerstättenbescheid (§ 14a SchfHwG); der
// Wert hier ist nur der Vorschlag.
export type ChimneyIntervals = { readonly gas: number; readonly gasSealed: number; readonly gasSelfCalibrating: number; readonly oil: number; readonly oilSealed: number; readonly oilSelfCalibrating: number }
export const kuoIntervals: LawParam<ChimneyIntervals, 'eventDate'> = {
  id: 'kuo.intervals',
  title: 'Kehren und Überprüfen durch den Schornsteinfeger',
  norm: 'KÜO Anlage 1 Nr. 2 und 3; Frist laut Feuerstättenbescheid (§ 14a SchfHwG)',
  timing: 'eventDate',
  versions: [{
    value: { gas: 1, gasSealed: 2, gasSelfCalibrating: 3, oil: 1, oilSealed: 2, oilSelfCalibrating: 3 },
    source: { rank: 'law', cite: 'KÜO Anlage 1 Nr. 2.6, 2.8, 2.10, 3.1 bis 3.3 und 3.5', url: 'https://www.gesetze-im-internet.de/k_o/anlage_1.html', retrieved: READ, checked: 'checked' },
    enacted: 'KÜO vom 16.06.2009 (BGBl. I S. 1292)',
  }],
  describe: (v) => `Gas raumluftabhängig ${nth(v.gas)} Kalenderjahr, raumluftunabhängig oder Brennwert an Überdruck ${nth(v.gasSealed)}, selbstkalibrierend ${nth(v.gasSelfCalibrating)}; Öl ${nth(v.oil)}, mit schwefelarmem Heizöl als Brennwert an Überdruck oder raumluftunabhängig ${nth(v.oilSealed)}, selbstkalibrierend ${nth(v.oilSelfCalibrating)}; maßgeblich ist der Feuerstättenbescheid`,
}
// § 14 Abs. 1 Satz 3 SchfHwG: Feuerstättenschau frühestens drei und spätestens fünf Jahre nach der letzten; sie
// führt der bevollmächtigte Bezirksschornsteinfeger durch (Information, keine Erinnerung an den Vermieter).
export const schfhwgInspection: LawParam<{ readonly minYears: number; readonly maxYears: number }, 'eventDate'> = {
  id: 'schfhwg.inspection',
  title: 'Feuerstättenschau',
  norm: '§ 14 Abs. 1 SchfHwG',
  timing: 'eventDate',
  versions: [{
    value: { minYears: 3, maxYears: 5 },
    source: { rank: 'law', cite: '§ 14 Abs. 1 Satz 3 SchfHwG', url: 'https://www.gesetze-im-internet.de/schfhwg/__14.html', retrieved: READ, checked: 'checked' },
    enacted: 'SchfHwG vom 26.11.2008 (BGBl. I S. 2242)',
  }],
  describe: (v) => `frühestens ${v.minYears}, spätestens ${v.maxYears} Jahre nach der letzten; durch den Bezirksschornsteinfeger`,
}

// ---------- Gebäudemodernisierungsgesetz (§§ 60 bis 60c, vormals GEG) ----------

// § 60a Abs. 1: Wärmepumpe als Heizungsanlage in einem Gebäude mit mindestens sechs Wohnungen oder sonstigen
// selbständigen Nutzungseinheiten, eingebaut oder aufgestellt nach Ablauf des 31.12.2023: Betriebsprüfung nach einer
// vollständigen Heizperiode, spätestens zwei Jahre nach Inbetriebnahme; ohne Fernkontrolle spätestens alle fünf
// Jahre wiederholen. Nicht für Warmwasser- und Luft-Luft-Wärmepumpen.
export type HeatPumpCheck = { readonly installedAfter: string; readonly minUnits: number; readonly firstMonths: number; readonly repeatMonths: number }
export const gmodgHeatPumpCheck: LawParam<HeatPumpCheck, 'eventDate'> = {
  id: 'gmodg.heat-pump-check',
  title: 'Betriebsprüfung der Wärmepumpe',
  norm: '§ 60a Abs. 1 GModG',
  timing: 'eventDate',
  versions: [{
    value: { installedAfter: '2023-12-31', minUnits: 6, firstMonths: 24, repeatMonths: 60 },
    source: { rank: 'law', cite: '§ 60a Abs. 1 GModG', url: 'https://www.gesetze-im-internet.de/geg/__60a.html', retrieved: READ, checked: 'checked' },
    enacted: 'GEG, seit G v. 23.07.2026 (BGBl. 2026 I Nr. 226) Gebäudemodernisierungsgesetz',
  }],
  describe: (v) => `Wärmepumpe, eingebaut nach dem ${germanDate(v.installedAfter)}, Gebäude ab ${v.minUnits} Wohnungen: nach einer Heizperiode, spätestens ${v.firstMonths} Monate nach Inbetriebnahme; ohne Fernkontrolle ${months(v.repeatMonths)} wieder`,
}
// § 60b Abs. 1: Heizungsanlage mit Wasser als Wärmeträger, keine Wärmepumpe, in einem Gebäude mit mindestens sechs
// Wohnungen oder sonstigen selbständigen Nutzungseinheiten. Eingebaut nach Ablauf des 30.09.2009: innerhalb eines
// Jahres nach Ablauf von 15 Jahren nach Einbau; vor dem 01.10.2009: bis zum Ablauf des 30.09.2027. Ausnahmen Abs. 7.
export type HeatingCheck = { readonly cutoff: string; readonly minUnits: number; readonly afterYears: number; readonly withinYears: number; readonly oldDeadline: string }
export const gmodgHeatingCheck: LawParam<HeatingCheck, 'eventDate'> = {
  id: 'gmodg.heating-check',
  title: 'Heizungsprüfung und Heizungsoptimierung',
  norm: '§ 60b Abs. 1 GModG',
  timing: 'eventDate',
  versions: [{
    value: { cutoff: '2009-09-30', minUnits: 6, afterYears: 15, withinYears: 1, oldDeadline: '2027-09-30' },
    source: { rank: 'law', cite: '§ 60b Abs. 1 Satz 1 und 2 GModG', url: 'https://www.gesetze-im-internet.de/geg/__60b.html', retrieved: READ, checked: 'checked' },
    enacted: 'GEG, seit G v. 23.07.2026 (BGBl. 2026 I Nr. 226) Gebäudemodernisierungsgesetz',
  }],
  describe: (v) => `einmalig, Gebäude ab ${v.minUnits} Wohnungen: eingebaut nach dem ${germanDate(v.cutoff)} binnen ${v.withinYears === 1 ? 'eines Jahres' : `${v.withinYears} Jahren`} nach ${v.afterYears} Jahren, sonst bis zum ${germanDate(v.oldDeadline)}`,
}
// § 60 Abs. 1: Komponenten mit wesentlichem Einfluss auf den Wirkungsgrad „regelmäßig zu warten und instand zu
// halten“, ohne Abstand. Der Abstand kommt aus `practice.heating-service-months`.
export const gmodgMaintenance: LawParam<{ readonly regular: boolean }, 'eventDate'> = {
  id: 'gmodg.maintenance',
  title: 'Wartung der Heizung',
  norm: '§ 60 Abs. 1 GModG',
  timing: 'eventDate',
  versions: [{
    value: { regular: true },
    source: { rank: 'law', cite: '§ 60 Abs. 1 GModG', url: 'https://www.gesetze-im-internet.de/geg/__60.html', retrieved: READ, checked: 'checked' },
    enacted: 'GEG, seit G v. 23.07.2026 (BGBl. 2026 I Nr. 226) Gebäudemodernisierungsgesetz',
  }],
  describe: () => 'regelmäßig zu warten, ohne gesetzlich festen Abstand',
}
// § 60a Abs. 5 Satz 2, § 60b Abs. 5 Satz 2: erforderliche Optimierungen innerhalb von einem Jahr nach der Prüfung.
export const gmodgOptimizationFollowup: LawParam<{ readonly months: number }, 'eventDate'> = {
  id: 'gmodg.optimization-followup',
  title: 'Optimierung nach der Prüfung',
  norm: '§ 60a Abs. 5 Satz 2, § 60b Abs. 5 Satz 2 GModG',
  timing: 'eventDate',
  versions: [{
    value: { months: 12 },
    source: { rank: 'law', cite: '§ 60a Abs. 5 Satz 2, § 60b Abs. 5 Satz 2 GModG', url: 'https://www.gesetze-im-internet.de/geg/__60b.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'GEG, seit G v. 23.07.2026 (BGBl. 2026 I Nr. 226) Gebäudemodernisierungsgesetz',
  }],
  describe: (v) => `binnen ${v.months === 12 ? 'eines Jahres' : `${v.months} Monaten`} nach der Prüfung, wenn sie Optimierungsbedarf zeigt`,
}
// § 60c Abs. 1: nach Einbau oder Aufstellung einer Heizungsanlage in Gebäuden mit mindestens sechs Wohnungen oder
// sonstigen selbständigen Nutzungseinheiten hydraulisch abgleichen. Ohne Frist; Information.
export const gmodgHydraulicBalance: LawParam<{ readonly minUnits: number }, 'eventDate'> = {
  id: 'gmodg.hydraulic-balance',
  title: 'Hydraulischer Abgleich',
  norm: '§ 60c Abs. 1 GModG',
  timing: 'eventDate',
  versions: [{
    value: { minUnits: 6 },
    source: { rank: 'law', cite: '§ 60c Abs. 1 GModG', url: 'https://www.gesetze-im-internet.de/geg/__60c.html', retrieved: READ, checked: 'checked' },
    enacted: 'GEG, seit G v. 23.07.2026 (BGBl. 2026 I Nr. 226) Gebäudemodernisierungsgesetz',
  }],
  describe: (v) => `einmalig nach dem Einbau der Heizung, Gebäude ab ${v.minUnits} Wohnungen`,
}

// ---------- Heizöltank (AwSV) ----------

// § 39 Abs. 1 AwSV: Gefährdungsstufe aus Volumen und Wassergefährdungsklasse (Spalten WGK 1, 2, 3; `upToLitres`
// einschließlich, null: darüber). § 46 Abs. 2 und 3 mit Anlage 5 (außerhalb) und 6 (in Schutz- und
// Überschwemmungsgebieten): wiederkehrende Prüfung; außerhalb oberirdisch Stufe C und D, unterirdisch A bis D alle
// fünf Jahre; in Schutzgebieten oberirdisch B bis D alle fünf Jahre, unterirdisch A bis D alle 30 Monate. Fn. 4:
// die Fristen beginnen mit der Prüfung vor Inbetriebnahme; Fn. 5: es genügt, bis zum Ende des Fälligkeitsmonats
// zu prüfen.
export type HazardLevel = 'A' | 'B' | 'C' | 'D'
export type TankRule = { readonly levels: readonly HazardLevel[]; readonly months: number }
export type TankInspection = {
  readonly hazardLevels: readonly { readonly upToLitres: number | null; readonly levels: readonly HazardLevel[] }[]
  readonly outside: { readonly aboveGround: TankRule; readonly underground: TankRule }
  readonly protectedArea: { readonly aboveGround: TankRule; readonly underground: TankRule }
  readonly endOfMonth: boolean
}
export const awsvTankInspection: LawParam<TankInspection, 'eventDate'> = {
  id: 'awsv.tank-inspection',
  title: 'Prüfung der Heizölverbraucheranlage',
  norm: '§ 39 Abs. 1, § 46 Abs. 2 und 3 AwSV mit Anlage 5 und 6',
  timing: 'eventDate',
  versions: [{
    value: {
      hazardLevels: [
        { upToLitres: 220, levels: ['A', 'A', 'A'] },
        { upToLitres: 1000, levels: ['A', 'A', 'B'] },
        { upToLitres: 10000, levels: ['A', 'B', 'C'] },
        { upToLitres: 100000, levels: ['A', 'C', 'D'] },
        { upToLitres: 1000000, levels: ['B', 'D', 'D'] },
        { upToLitres: null, levels: ['C', 'D', 'D'] },
      ],
      outside: { aboveGround: { levels: ['C', 'D'], months: 60 }, underground: { levels: ['A', 'B', 'C', 'D'], months: 60 } },
      protectedArea: { aboveGround: { levels: ['B', 'C', 'D'], months: 60 }, underground: { levels: ['A', 'B', 'C', 'D'], months: 30 } },
      endOfMonth: true,
    },
    source: { rank: 'law', cite: '§ 39 Abs. 1, § 46 Abs. 2 und 3 AwSV, Anlage 5 und 6 jeweils Zeile 2 und 3 mit Fn. 4 und 5', url: 'https://www.gesetze-im-internet.de/awsv/anlage_6.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'AwSV vom 18.04.2017 (BGBl. I S. 905)',
  }],
  describe: (v) => `außerhalb von Schutzgebieten oberirdisch Stufe ${v.outside.aboveGround.levels.join(', ')} ${months(v.outside.aboveGround.months)}, unterirdisch ${months(v.outside.underground.months)}; in Schutzgebieten oberirdisch Stufe ${v.protectedArea.aboveGround.levels.join(', ')} ${months(v.protectedArea.aboveGround.months)}, unterirdisch ${months(v.protectedArea.underground.months)}; bis zum Ende des Fälligkeitsmonats`,
}
// Heizöl EL: WGK 2, amtliche Einstufung des Umweltbundesamts (§ 6 Abs. 4, § 66 AwSV), Rigoletto Kenn-Nr. 119,
// veröffentlicht am 10.08.2017.
export const awsvHeatingOilWgk: LawParam<number, 'eventDate'> = {
  id: 'awsv.heating-oil-wgk',
  title: 'Wassergefährdungsklasse von Heizöl EL',
  norm: '§ 66 AwSV, Einstufung des Umweltbundesamts',
  timing: 'eventDate',
  versions: [{
    value: 2,
    source: { rank: 'law', cite: 'Umweltbundesamt, Rigoletto, Kenn-Nr. 119 „Heizöl EL“, WGK 2, Stand 10.08.2017', url: 'https://webrigoletto.uba.de/Rigoletto/Home/SearchDetail/119', retrieved: REREAD, checked: 'checked' },
    enacted: 'Einstufung vom 10.08.2017 (§ 66 AwSV)',
  }],
  describe: (v) => `WGK ${v}`,
}

// ---------- Empfehlungen (keine gesetzliche Frist) ----------

// Rauchwarnmelder nach DIN 14676-1 (Normtext nicht eingesehen; der Vermerk steht hier und in `enacted`, nicht in der
// angezeigten Fundstelle). DIN-Presseinformation vom 16.11.2018: Wartung
// mit der „Vorgabe von zwölf Monaten“, Bauweisen A (ohne Ferninspektion), B (Teil-), C (komplette
// Ferninspektion). Fachbeitrag eines Herstellers zur DIN 14676-1:2018-12 (BundesBauBlatt 7-8/2020): Bauweise A
// „alle 12 (+3) Monate vor Ort“; B Raucheintritt und Warnsignal „mindestens alle 30 Monate“ vor Ort; Austausch
// „spätestens 10 Jahre + 6 Monate nach dem Datum der Inbetriebnahme“.
export type SmokeAlarmInspection = { readonly months: number; readonly graceMonths: number; readonly remoteOnSiteMonths: number }
export const din14676Inspection: LawParam<SmokeAlarmInspection, 'eventDate'> = {
  id: 'din14676.inspection',
  title: 'Inspektion und Wartung der Rauchwarnmelder',
  norm: 'DIN 14676-1 (Empfehlung, keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: { months: 12, graceMonths: 3, remoteOnSiteMonths: 30 },
    source: { rank: 'technical', cite: 'DIN, Presseinformation vom 16.11.2018; BundesBauBlatt 7-8/2020, Aus der Ferne prüfen (zur DIN 14676-1:2018-12)', url: 'https://www.bundesbaublatt.de/artikel/bbb_Aus_der_Ferne_pruefen-3553002.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'DIN 14676-1:2018-12 laut den genannten Quellen; die Fassung 2025-05 ist nicht eingesehen',
  }],
  describe: (v) => `vor Ort alle ${v.months} Monate, spätestens nach ${v.months + v.graceMonths}; mit Teil-Ferninspektion ebenso aus der Ferne und vor Ort getrennt spätestens nach ${v.remoteOnSiteMonths} Monaten; mit vollständiger Ferninspektion keine Prüfung vor Ort`,
}
export const din14676Replacement: LawParam<{ readonly years: number; readonly graceMonths: number }, 'eventDate'> = {
  id: 'din14676.replacement',
  title: 'Austausch der Rauchwarnmelder',
  norm: 'DIN 14676-1 (Empfehlung, keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: { years: 10, graceMonths: 6 },
    source: { rank: 'technical', cite: 'BundesBauBlatt 7-8/2020, Aus der Ferne prüfen, mit Zitat aus DIN 14676-1:2018-12', url: 'https://www.bundesbaublatt.de/artikel/bbb_Aus_der_Ferne_pruefen-3553002.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'DIN 14676-1:2018-12 laut der genannten Quelle; die Fassung 2025-05 ist nicht eingesehen',
  }],
  describe: (v) => `nach ${v.years} Jahren, spätestens ${v.years} Jahre und ${v.graceMonths} Monate nach der Inbetriebnahme`,
}
// Heizung: Herstellerangabe „einmal jährlich inspiziert“ (FAQ eines Heizungsherstellers). Abstand zu § 60 GModG.
export const practiceHeatingServiceMonths: LawParam<number, 'eventDate'> = {
  id: 'practice.heating-service-months',
  title: 'Empfohlener Abstand der Heizungswartung',
  norm: 'Herstellerangabe (keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: 12,
    source: { rank: 'practice', cite: 'Heizungshersteller, FAQ: Brenner, Heizkessel und Regelung „einmal jährlich inspiziert“', url: 'https://www.viessmann.de/de/services/faq.ext.html', retrieved: REREAD, checked: 'checked' },
    enacted: 'Herstellerangabe; die Angabe am Gerät geht vor, wo sie kürzer ist',
  }],
  describe: (v) => months(v),
}
// Rückstauverschluss (DIN EN 13564, DIN 1986): Kundeninformation eines Abwasserbetriebs, Stand Januar 2024:
// monatlich in Augenschein nehmen und den Notverschluss betätigen; Kontrolle und Prüfung vor Ort „zweimal im Jahr“
// durch sachkundiges Personal. Ein anderer Betrieb (Frankenthal, analog DIN 1986-3) nennt jährlich; Mietfuchs nimmt
// den kürzeren Abstand.
export const practiceBackflowService: LawParam<{ readonly months: number; readonly operateMonths: number }, 'eventDate'> = {
  id: 'practice.backflow-service',
  title: 'Wartung der Rückstausicherung',
  norm: 'DIN EN 13564, DIN 1986 (keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: { months: 6, operateMonths: 1 },
    source: { rank: 'practice', cite: 'Dahme-Nuthe Wasser-, Abwasserbetriebsgesellschaft, Kundeninformation Rückstauverschlüsse, Stand Januar 2024', url: 'https://www.dnwab.de/wp-content/uploads/2023/05/2024-01_Kundeninfo_Rueckstauverschluesse.pdf', retrieved: REREAD, checked: 'checked' },
    enacted: 'Kundeninformation Stand Januar 2024',
  }],
  describe: (v) => `Wartung ${months(v.months)} durch Sachkundige, der Betreiber betätigt den Notverschluss ${v.operateMonths === 1 ? 'monatlich' : months(v.operateMonths)}`,
}
// Spielplatz (DIN EN 1176-7, Normtext nicht eingesehen, über eine Sekundärquelle): „jährliche Hauptinspektion“ (Fachbuch
// Facility Management, Abschnitt 7.7.1.3).
export const practicePlaygroundInspection: LawParam<number, 'eventDate'> = {
  id: 'practice.playground-inspection',
  title: 'Hauptinspektion des Spielplatzes',
  norm: 'DIN EN 1176-7 (keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: 12,
    source: { rank: 'practice', cite: 'FORUM Media, Technisches und infrastrukturelles Facility Management, 7.7.1.3 Jährliche Hauptinspektion (EN 1176-7)', url: 'https://www.forum-media.at/facilitymanagement/inhalt/Jaehrliche-Hauptinspektion/2061695', retrieved: REREAD, checked: 'checked' },
    enacted: 'DIN EN 1176-7 laut der genannten Quelle',
  }],
  describe: (v) => months(v),
}
// Tragbare Feuerlöscher (DIN 14406-4, ASR A2.2 Nr. 7.4.2; Normtext nicht eingesehen, über eine Sekundärquelle): „alle zwei Jahre durch einen Fachkundigen zu warten“.
export const practiceExtinguisherService: LawParam<number, 'eventDate'> = {
  id: 'practice.extinguisher-service',
  title: 'Prüfung der Feuerlöscher',
  norm: 'DIN 14406-4 (keine gesetzliche Frist im Wohngebäude)',
  timing: 'eventDate',
  versions: [{
    value: 24,
    source: { rank: 'practice', cite: 'Industrie Fachwissen, Feuerlöscher-Prüfung nach DIN 14406-4, 24.07.2026', url: 'https://industrie-fachwissen.de/werkstatt/feuerloescher-pruefung-instandhaltung-din-14406-4-fristen-kosten-sachkundiger-betrieb', retrieved: REREAD, checked: 'checked' },
    enacted: 'DIN 14406-4:2009-09 laut der genannten Quelle',
  }],
  describe: (v) => months(v),
}
// Gasleitung im Haus (DVGW-TRGI 2018): „Jährliche Sichtprüfung“ und „Gebrauchsfähigkeitsprüfung alle 12 Jahre“
// (Merkblatt eines Netzbetreibers).
export const practiceGasPipeCheck: LawParam<{ readonly visualMonths: number; readonly usabilityYears: number }, 'eventDate'> = {
  id: 'practice.gas-pipe-check',
  title: 'Prüfung der Gasleitung',
  norm: 'DVGW-TRGI 2018 (keine gesetzliche Frist)',
  timing: 'eventDate',
  versions: [{
    value: { visualMonths: 12, usabilityYears: 12 },
    source: { rank: 'practice', cite: 'Stadtwerke Bamberg, Jährliche Sichtprüfung Ihrer Gasinstallation (TRGI 2018)', url: 'https://www.stadtwerke-bamberg.de/fileadmin/user_upload/Dokumente/Energie/Gas/20200209_STWB_Gas_Sichtpruefung_A4_screenpdf.pdf', retrieved: REREAD, checked: 'checked' },
    enacted: 'DVGW-TRGI 2018 laut der genannten Quelle',
  }],
  describe: (v) => `Sichtprüfung ${months(v.visualMonths)}, Gebrauchsfähigkeit alle ${v.usabilityYears} Jahre`,
}

// ---------- Rauchwarnmelder je Land (3.2) ----------

// Information, keine Frist: Kein Landesgesetz nennt einen Prüfabstand, alle Nachrüstfristen sind abgelaufen.
// `rooms`: welche Räume, `operation`: wem das Gesetz die Betriebsbereitschaft zuweist (null: keine Regelung).
// Über die Umlage entscheidet das nicht (BGH VIII ZR 117/21 Rn. 49). Wortlaute in
// mietfuchs-recherche/wartung/rauchmelder-laender.md und rauchmelder-be-hb-hh-rp-amtlich.md.
export type SmokeAlarmLaw = { readonly norm: string; readonly rooms: string; readonly operation: string | null }
const smokeAlarm = (code: FederalState, value: SmokeAlarmLaw, cite: string, url: string, checked: 'checked' | 'adopted', enacted: string, retrieved = READ): LawParam<SmokeAlarmLaw, 'eventDate'> => ({
  id: `lbo.smoke-alarm.${code}`,
  title: 'Rauchwarnmelder nach der Landesbauordnung',
  norm: value.norm,
  timing: 'eventDate',
  versions: [{ value, source: { rank: 'law', cite, url, retrieved, checked }, enacted }],
  describe: (v) => `${v.norm}: ${v.rooms}; Betriebsbereitschaft: ${v.operation ?? 'im Gesetz nicht geregelt'}`,
})
const STANDARD_ROOMS = 'Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen'
const STANDARD_ROOMS_LEADING = 'Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen'
const OCCUPANT_UNLESS_OWNER = 'die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie'

export const lboSmokeAlarmBW: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('BW', { norm: '§ 15 Abs. 9 LBO', rooms: 'Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Rettungswege von dort in derselben Nutzungseinheit', operation: 'die unmittelbaren Besitzer' }, '§ 15 Abs. 9 LBO i. d. F. vom 16.03.2026 (GBl. 2026 Nr. 44)', 'https://www.landesrecht-bw.de/bsbw/document/jlr-NNLBW00007BCCNN00000000019', 'checked', 'LBO i. d. F. der Bekanntmachung vom 16.03.2026 (GBl. 2026 Nr. 44)')
export const lboSmokeAlarmBY: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('BY', { norm: 'Art. 46 Abs. 4 BayBO', rooms: STANDARD_ROOMS_LEADING, operation: OCCUPANT_UNLESS_OWNER }, 'Art. 46 Abs. 4 BayBO', 'https://www.gesetze-bayern.de/Content/Document/BayBO-46', 'checked', 'BayBO, zuletzt geändert durch § 2 G v. 23.04.2026 (GVBl. S. 190)')
export const lboSmokeAlarmBE: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('BE', { norm: '§ 48 Abs. 4 BauO Bln', rooms: 'Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen', operation: 'die Mieter oder sonstigen Nutzungsberechtigten, es sei denn, der Eigentümer übernimmt sie' }, '§ 48 Abs. 4 BauO Bln (GVBl. 2016 S. 361, 366; letzte Änderung GVBl. 2026 S. 692 lässt Abs. 4 unberührt)', 'https://gesetze.berlin.de/bsbe/document/jlr-NNLBE00004835NN00000000334', 'checked', 'BauO Bln vom 29.09.2005 (GVBl. S. 495), Abs. 4 i. d. F. GVBl. 2016 S. 361')
export const lboSmokeAlarmBB: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('BB', { norm: '§ 48 Abs. 4 BbgBO', rooms: 'Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen', operation: null }, '§ 48 Abs. 4 BbgBO', 'https://bravors.brandenburg.de/gesetze/bbgbo_2016', 'checked', 'BbgBO i. d. F. vom 15.11.2018, zuletzt geändert durch Art. 2 G v. 29.06.2026 (GVBl. I Nr. 20)')
// Bremen: am 05.12.2026 am amtlichen, signierten PDF des Gesetzblatts gelesen (Brem.GBl. 2024 Nr. 60 vom
// 25.06.2024, § 48 Abs. 4 auf S. 427), über die Kopie im Web-Archiv, weil gesetzblatt.bremen.de automatisierte
// Abrufe mit 403 beantwortet. In Kraft seit 01.07.2024 (Art. 5); Art. 2 desselben Gesetzes ändert § 48 nicht. Die
// Änderung ab 01.01.2027 (Brem.GBl. 2026 Nr. 93) ist nicht amtlich gelesen; laut Senatsvorlage Drs. 21/1943
// (Begründung) bleiben Abs. 1, 3 und 4 unverändert. Durchsicht #110: Nr. 93 amtlich lesen.
export const lboSmokeAlarmHB: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('HB', { norm: '§ 48 Abs. 4 BremLBO', rooms: STANDARD_ROOMS, operation: OCCUPANT_UNLESS_OWNER }, '§ 48 Abs. 4 BremLBO vom 29.05.2024 (Brem.GBl. 2024 Nr. 60, S. 427; amtliches PDF über das Web-Archiv)', 'https://web.archive.org/web/20261107215058/https://www.gesetzblatt.bremen.de/fastmedia/218/2024_06_25_GBl_Nr_0060_signed.pdf', 'checked', 'BremLBO vom 29.05.2024 (Brem.GBl. 2024 Nr. 60), in Kraft seit 01.07.2024; Änderung ab 01.01.2027 (Brem.GBl. 2026 Nr. 93) nicht amtlich gelesen', REREAD)
export const lboSmokeAlarmHH: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('HH', { norm: '§ 48 Abs. 5 HBauO', rooms: STANDARD_ROOMS_LEADING, operation: null }, '§ 48 Abs. 5 HBauO vom 06.01.2025 (HmbGVBl. 2025 Nr. 2 S. 93), in Kraft seit 01.01.2026', 'https://www.landesrecht-hamburg.de/bsha/document/jlr-NNLHH000064FCNN00000000064', 'checked', 'HBauO vom 06.01.2025 (HmbGVBl. 2025 S. 93), zuletzt geändert am 09.09.2026 (HmbGVBl. S. 243)')
export const lboSmokeAlarmHE: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('HE', { norm: '§ 14 Abs. 2 HBO', rooms: STANDARD_ROOMS, operation: 'die unmittelbaren Besitzer, es sei denn, der Eigentümer hat sie übernommen' }, '§ 14 Abs. 2 HBO', 'https://www.rv.hessenrecht.hessen.de/bshe/document/jlr-NNLHE00005097NN00000000035', 'checked', 'HBO vom 28.05.2018, Fassung vom 03.06.2020')
export const lboSmokeAlarmMV: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('MV', { norm: '§ 48 Abs. 4 LBauO M-V', rooms: STANDARD_ROOMS_LEADING, operation: null }, '§ 48 Abs. 4 LBauO M-V', 'https://www.landesrecht-mv.de/bsmv/document/jlr-NNLMV000070AENN00000000119', 'checked', 'LBauO M-V i. d. F. vom 15.10.2015, Fassung vom 26.05.2026')
export const lboSmokeAlarmNI: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('NI', { norm: '§ 44 Abs. 5 NBauO', rooms: STANDARD_ROOMS, operation: 'die Mieter, Pächter, sonstigen Nutzungsberechtigten oder wer die tatsächliche Gewalt über die Wohnung ausübt, es sei denn, der Eigentümer übernimmt sie' }, '§ 44 Abs. 5 NBauO', 'https://voris.wolterskluwer-online.de/browse/document/1639f9fc-05c0-38ab-8452-d5abec1cbb5e', 'checked', 'NBauO vom 03.04.2012, zuletzt geändert durch Art. 1 G v. 25.06.2025 (Nds. GVBl. 2025 Nr. 52)')
export const lboSmokeAlarmNW: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('NW', { norm: '§ 47 Abs. 2 BauO NRW 2018', rooms: STANDARD_ROOMS, operation: 'die unmittelbare besitzhabende Person, es sei denn, der Eigentümer übernimmt sie' }, '§ 47 Abs. 2 BauO NRW 2018 (bis 31.12.2023 Abs. 3)', 'https://recht.nrw.de/lrgv/gesetz/01092026-landesbauordnung-2018-bauo-nrw-2018/', 'checked', 'BauO NRW 2018 vom 21.07.2018 (GV. NRW. S. 421), Fassung ab 01.09.2026')
// Rheinland-Pfalz: nicht vollständig amtlich. Amtlich gelesen (GVBl. RP, Archiv ab 2004): G v. 04.07.2007 (GVBl.
// S. 105) fügt Abs. 8 Satz 3 an; G v. 15.06.2015 (GVBl. S. 77, Art. 1 Nr. 31 Buchst. e) macht Abs. 8 zu Abs. 7 und
// streicht die Frist in Satz 3, in Kraft 01.08.2015; die übrigen Änderungsgesetze bis Nr. 42/2026 berühren Abs. 7
// nicht (GVBl. 2025 S. 549 fügt Abs. 8 bis 10 an). Satz 1 und 2 stammen aus dem Gesetz vom 22.12.2003 (GVBl. 2003
// S. 396), das online nicht vorliegt; ihr Wortlaut ist nur aus dem Landesrecht-Portal und der Synopse des
// Ministeriums gelesen. Deshalb `adopted`: geprüft, nur nicht am amtlichen Text; so ausgeliefert, ohne eigenen Hinweis
// (Entscheidung des Nutzers vom 05.12.2026, Entwurf 17, Frage 1).
export const lboSmokeAlarmRP: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('RP', { norm: '§ 44 Abs. 7 LBauO', rooms: STANDARD_ROOMS, operation: null }, '§ 44 Abs. 7 LBauO; Satz 3 amtlich (GVBl. 2007 S. 105, GVBl. 2015 S. 77), Satz 1 und 2 nur nichtamtlich (Landesrecht-Portal, Synopse des Ministeriums 2021)', 'https://landesrecht.rlp.de/bsrp/document/jlr-NNLRP00005B3ENN00000000143', 'adopted', 'LBauO vom 24.11.1998, Abs. 7 i. d. F. G v. 15.06.2015 (GVBl. S. 77), in Kraft 01.08.2015', REREAD)
export const lboSmokeAlarmSL: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('SL', { norm: '§ 46 Abs. 4 LBO', rooms: STANDARD_ROOMS, operation: OCCUPANT_UNLESS_OWNER }, '§ 46 Abs. 4 LBO', 'https://recht.saarland.de/bssl/document/jlr-NNLSL00009DF9NN00000000171', 'checked', 'LBO vom 18.02.2004, Fassung vom 19.02.2025')
export const lboSmokeAlarmSN: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('SN', { norm: '§ 47 Abs. 4 SächsBO', rooms: 'Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Flure, die zu diesen Räumen führen', operation: OCCUPANT_UNLESS_OWNER }, '§ 47 Abs. 4 SächsBO', 'https://revosax.sachsen.de/vorschrift/16260-SaechsBO', 'checked', 'SächsBO i. d. F. vom 11.05.2016, zuletzt geändert durch Art. 1 G v. 01.03.2024 (SächsGVBl. S. 169)')
export const lboSmokeAlarmST: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('ST', { norm: '§ 47 Abs. 4 BauO LSA', rooms: 'Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege aus Aufenthaltsräumen führen; auf Verlangen mit optischen Signalen für gehörlose Menschen', operation: null }, '§ 47 Abs. 4 BauO LSA', 'https://www.landesrecht.sachsen-anhalt.de/bsst/document/jlr-NNLST000040E3NN00000000100', 'checked', 'BauO LSA i. d. F. vom 10.09.2013, Fassung vom 14.01.2026')
export const lboSmokeAlarmSH: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('SH', { norm: '§ 48 Abs. 4 LBO', rooms: STANDARD_ROOMS, operation: null }, '§ 48 Abs. 4 LBO i. d. F. vom 05.07.2024', 'https://www.gesetze-rechtsprechung.sh.juris.de/bssh/document/jlr-NNLSH00002D48NN00000000076', 'checked', 'LBO i. d. F. der Bekanntmachung vom 05.07.2024')
export const lboSmokeAlarmTH: LawParam<SmokeAlarmLaw, 'eventDate'> = smokeAlarm('TH', { norm: '§ 51 Abs. 4 ThürBO', rooms: STANDARD_ROOMS_LEADING, operation: null }, '§ 51 Abs. 4 ThürBO', 'https://landesrecht.thueringen.de/bsth/document/jlr-NNLTH00003894NN00000000135', 'checked', 'ThürBO vom 02.07.2024 (GVBl. 2024 S. 298), Fassung vom 06.07.2026')

export const SMOKE_ALARM_BY_STATE: Readonly<Record<FederalState, LawParam<SmokeAlarmLaw, 'eventDate'>>> = {
  BW: lboSmokeAlarmBW, BY: lboSmokeAlarmBY, BE: lboSmokeAlarmBE, BB: lboSmokeAlarmBB, HB: lboSmokeAlarmHB, HH: lboSmokeAlarmHH,
  HE: lboSmokeAlarmHE, MV: lboSmokeAlarmMV, NI: lboSmokeAlarmNI, NW: lboSmokeAlarmNW, RP: lboSmokeAlarmRP, SL: lboSmokeAlarmSL,
  SN: lboSmokeAlarmSN, ST: lboSmokeAlarmST, SH: lboSmokeAlarmSH, TH: lboSmokeAlarmTH,
}
// Ohne Land am Objekt der Satz, der in allen Ländern gilt (Entwurf 3.2); law-maintenance.test.ts hält ihn neben
// den Einträgen für Berlin und Brandenburg.
export const SMOKE_ALARM_NATIONWIDE = 'Rauchwarnmelder in jeder Wohnung: Schlafräume, Kinderzimmer und Flure; in Berlin und Brandenburg alle Aufenthaltsräume außer der Küche. Einen Prüfabstand nennt kein Landesgesetz.'
