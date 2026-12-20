// Katalog der Ausstattung (#801, Entwurf 2026-12-04-wartung-design.md, 4.2): je Art Beschriftung, Ort, Reihenfolge
// im Auswahlfeld (häufigste zuerst), Voreinstellung des Eigentums, die Prüfungen mit Register-Parameter und
// Voreinstellung der Kostenart (3.3) und die Fragen (4.3). Abstände und Stichtage stehen nicht hier, sondern im
// Register (shared/law/maintenance.ts); law-literals.test.ts verbietet Zahlen im Code dieses Ordners.
import type { EquipmentAnswers, EquipmentKind, EquipmentOwnership } from '../types.ts'

export type DutyKey =
  | 'smokeAlarm.inspection' | 'smokeAlarm.onSite' | 'smokeAlarm.replacement' | 'smokeAlarm.law'
  | 'heating.measurement' | 'heating.firstMeasurement' | 'heating.chimney' | 'heating.inspection' | 'heating.maintenance'
  | 'heating.check' | 'heating.optimization' | 'heating.hydraulicBalance'
  | 'heatPump.check' | 'heatPump.optimization' | 'heatPump.maintenance' | 'heatPump.hydraulicBalance'
  | 'stove.chimney' | 'stove.inspection'
  | 'hotWater.maintenance'
  | 'drinkingWater.legionella' | 'drinkingWater.records'
  | 'elevator.main' | 'elevator.interim'
  | 'oilTank.inspection'
  | 'backflow.service' | 'playground.inspection' | 'extinguisher.service' | 'gasPipe.visual' | 'gasPipe.usability'

export type DutySpec = {
  readonly title: string
  // Register-Parameter mit Fundstelle; null nur bei den Rauchwarnmeldern nach Landesrecht, deren Parameter vom
  // Land des Objekts abhängt (`lbo.smoke-alarm.<Land>`).
  readonly lawParam: string | null
  // Voreinstellung beim Buchen (Entwurf 3.3): Prüfung und Wartung sind Betriebskosten, Erneuerung nicht.
  readonly costCategory: string | null
}

const HEATING = 'Heizung und Warmwasser'
const OTHER = 'Sonstige Betriebskosten'
const NOT_ALLOCABLE = 'Nicht umlagefähig'

export const DUTY_SPECS: Readonly<Record<DutyKey, DutySpec>> = {
  'smokeAlarm.inspection': { title: 'Inspektion und Wartung der Rauchwarnmelder', lawParam: 'din14676.inspection', costCategory: OTHER },
  // Verfahren B: die Prüfung vor Ort getrennt von der Ferninspektion (Durchsicht S5).
  'smokeAlarm.onSite': { title: 'Prüfung der Rauchwarnmelder vor Ort', lawParam: 'din14676.inspection', costCategory: OTHER },
  // Erneuerung nach zehn Jahren ist keine Modernisierung und keine Betriebskosten (BGH VIII ZR 213/21; Entwurf E5).
  'smokeAlarm.replacement': { title: 'Austausch der Rauchwarnmelder', lawParam: 'din14676.replacement', costCategory: NOT_ALLOCABLE },
  'smokeAlarm.law': { title: 'Rauchwarnmelder nach der Landesbauordnung', lawParam: null, costCategory: null },
  // Zentrale Heizung: Nr. 4a BetrKV schließt Abgasanlage und Messung ein; Etagenheizung Nr. 4d.
  'heating.measurement': { title: 'Abgasmessung', lawParam: 'bimschv.measurement-oil-gas', costCategory: HEATING },
  'heating.firstMeasurement': { title: 'Erstmessung nach der Inbetriebnahme', lawParam: 'bimschv.first-measurement', costCategory: HEATING },
  'heating.chimney': { title: 'Kehren und Überprüfen', lawParam: 'kuo.intervals', costCategory: HEATING },
  'heating.inspection': { title: 'Feuerstättenschau', lawParam: 'schfhwg.inspection', costCategory: null },
  'heating.maintenance': { title: 'Wartung der Heizung', lawParam: 'gmodg.maintenance', costCategory: HEATING },
  // § 60b und Abgleich einmalig: Auslegung „Nicht umlagefähig“ (Entwurf 3.3, offen).
  'heating.check': { title: 'Heizungsprüfung und Heizungsoptimierung', lawParam: 'gmodg.heating-check', costCategory: NOT_ALLOCABLE },
  'heating.optimization': { title: 'Optimierung nach der Heizungsprüfung', lawParam: 'gmodg.optimization-followup', costCategory: NOT_ALLOCABLE },
  'heating.hydraulicBalance': { title: 'Hydraulischer Abgleich', lawParam: 'gmodg.hydraulic-balance', costCategory: NOT_ALLOCABLE },
  'heatPump.check': { title: 'Betriebsprüfung der Wärmepumpe', lawParam: 'gmodg.heat-pump-check', costCategory: HEATING },
  'heatPump.optimization': { title: 'Optimierung nach der Betriebsprüfung', lawParam: 'gmodg.optimization-followup', costCategory: NOT_ALLOCABLE },
  'heatPump.maintenance': { title: 'Wartung der Wärmepumpe', lawParam: 'gmodg.maintenance', costCategory: HEATING },
  'heatPump.hydraulicBalance': { title: 'Hydraulischer Abgleich', lawParam: 'gmodg.hydraulic-balance', costCategory: NOT_ALLOCABLE },
  'stove.chimney': { title: 'Kehren und Überprüfen', lawParam: 'kuo.intervals', costCategory: 'Schornsteinfeger' },
  'stove.inspection': { title: 'Feuerstättenschau', lawParam: 'schfhwg.inspection', costCategory: null },
  // Nr. 5c BetrKV (Warmwassergeräte); Mietfuchs führt dafür „Heizung und Warmwasser“.
  'hotWater.maintenance': { title: 'Wartung des Warmwasserbereiters', lawParam: 'gmodg.maintenance', costCategory: HEATING },
  // Zuordnung strittig (Nr. 2 oder Nr. 4a/5a, keine BGH-Entscheidung): sonstige Betriebskosten (Entwurf 3.3).
  'drinkingWater.legionella': { title: 'Untersuchung auf Legionellen', lawParam: 'trinkwv.legionella', costCategory: OTHER },
  'drinkingWater.records': { title: 'Niederschrift der Untersuchung aufbewahren', lawParam: 'trinkwv.record-retention', costCategory: null },
  'elevator.main': { title: 'Hauptprüfung des Aufzugs', lawParam: 'betrsichv.elevator-main', costCategory: 'Aufzug' },
  'elevator.interim': { title: 'Zwischenprüfung des Aufzugs', lawParam: 'betrsichv.elevator-interim', costCategory: 'Aufzug' },
  'oilTank.inspection': { title: 'Prüfung des Heizöltanks', lawParam: 'awsv.tank-inspection', costCategory: HEATING },
  'backflow.service': { title: 'Wartung der Rückstausicherung', lawParam: 'practice.backflow-service', costCategory: OTHER },
  // Nr. 10 BetrKV nennt die Pflege von Spielplätzen; ob die Inspektion dazu zählt, ist offen (Entwurf 3.3).
  'playground.inspection': { title: 'Hauptinspektion des Spielplatzes', lawParam: 'practice.playground-inspection', costCategory: 'Gartenpflege' },
  'extinguisher.service': { title: 'Prüfung der Feuerlöscher', lawParam: 'practice.extinguisher-service', costCategory: OTHER },
  'gasPipe.visual': { title: 'Sichtprüfung der Gasleitung', lawParam: 'practice.gas-pipe-check', costCategory: OTHER },
  'gasPipe.usability': { title: 'Gebrauchsfähigkeitsprüfung der Gasleitung', lawParam: 'practice.gas-pipe-check', costCategory: OTHER },
}

export type EquipmentPlace = 'unit' | 'property' | 'both'
export type KindSpec = {
  readonly kind: EquipmentKind
  readonly label: string
  readonly plural: string
  readonly place: EquipmentPlace
  readonly ownership: EquipmentOwnership
  readonly duties: readonly DutyKey[]
  readonly questions: readonly (keyof EquipmentAnswers)[]
}

const HEATING_QUESTIONS: readonly (keyof EquipmentAnswers)[] = ['fuel', 'nominalKw4Plus', 'condensing', 'selfCalibrating', 'condensingOverpressureOrSealed', 'buildingUnits6Plus', 'gmodgExempt']
const HEATING_DUTIES: readonly DutyKey[] = ['heating.measurement', 'heating.firstMeasurement', 'heating.chimney', 'heating.inspection', 'heating.maintenance', 'heating.check', 'heating.optimization', 'heating.hydraulicBalance']
const kind = (k: EquipmentKind, label: string, plural: string, place: EquipmentPlace, duties: readonly DutyKey[] = [], questions: readonly (keyof EquipmentAnswers)[] = []): KindSpec =>
  ({ kind: k, label, plural, place, ownership: 'owned', duties, questions })

// Reihenfolge im Auswahlfeld: häufigste zuerst.
export const EQUIPMENT_KINDS: readonly KindSpec[] = [
  kind('smokeAlarm', 'Rauchwarnmelder', 'Rauchwarnmelder', 'both', ['smokeAlarm.inspection', 'smokeAlarm.onSite', 'smokeAlarm.replacement', 'smokeAlarm.law'], ['inspectionMode']),
  kind('heating', 'Heizung', 'Heizungen', 'both', HEATING_DUTIES, HEATING_QUESTIONS),
  kind('gasHeater', 'Gastherme', 'Gasthermen', 'unit', HEATING_DUTIES, HEATING_QUESTIONS),
  kind('hotWater', 'Warmwasserbereiter', 'Warmwasserbereiter', 'both', ['hotWater.maintenance']),
  kind('bathroom', 'Bad/Sanitär', 'Bäder', 'unit'),
  kind('windows', 'Fenster', 'Fenster', 'both'),
  kind('doors', 'Türen', 'Türen', 'both'),
  kind('kitchen', 'Küche', 'Küchen', 'unit'),
  kind('flooring', 'Bodenbelag', 'Bodenbeläge', 'unit'),
  kind('heatPump', 'Wärmepumpe', 'Wärmepumpen', 'both', ['heatPump.check', 'heatPump.optimization', 'heatPump.maintenance', 'heatPump.hydraulicBalance'], ['buildingUnits6Plus', 'remoteMonitored', 'airToAir']),
  kind('stove', 'Feuerstätte/Ofen', 'Feuerstätten/Öfen', 'unit', ['stove.chimney', 'stove.inspection']),
  kind('drinkingWater', 'Trinkwasseranlage', 'Trinkwasseranlagen', 'property', ['drinkingWater.legionella', 'drinkingWater.records'], ['storageOver400l', 'pipeOver3l', 'showers', 'buildingUnits3Plus']),
  kind('elevator', 'Aufzug', 'Aufzüge', 'property', ['elevator.main', 'elevator.interim'], ['mainIntervalMonths']),
  kind('oilTank', 'Heizöltank', 'Heizöltanks', 'property', ['oilTank.inspection'], ['litres', 'underground', 'protectedArea']),
  kind('gasPipe', 'Gasleitung', 'Gasleitungen', 'property', ['gasPipe.visual', 'gasPipe.usability']),
  kind('backflow', 'Rückstausicherung', 'Rückstausicherungen', 'property', ['backflow.service']),
  kind('liftingStation', 'Hebeanlage', 'Hebeanlagen', 'property'),
  kind('extinguisher', 'Feuerlöscher', 'Feuerlöscher', 'both', ['extinguisher.service']),
  kind('playground', 'Spielplatz', 'Spielplätze', 'property', ['playground.inspection']),
  kind('electrical', 'Elektroanlage', 'Elektroanlagen', 'both'),
  kind('lightning', 'Blitzschutz', 'Blitzschutzanlagen', 'property'),
  kind('garageVentilation', 'Garagenlüftung', 'Garagenlüftungen', 'property'),
  kind('gutter', 'Dachrinne', 'Dachrinnen', 'property'),
  kind('tree', 'Baum', 'Bäume', 'property'),
  kind('roof', 'Dach', 'Dächer', 'property'),
  kind('facade', 'Fassade', 'Fassaden', 'property'),
  // #1052: die energetische Beschaffenheit (§ 558 Abs. 2 Satz 1 BGB) mit den Werten des Ausweises; ein Ausweis gilt für
  // ein Gebäude (§ 79 Abs. 2 Satz 1 GModG), deshalb nur am Haus. Keine Prüfung.
  kind('energyCertificate', 'Energieausweis', 'Energieausweise', 'property', [], ['energyBasis', 'energyKwh', 'energyClass', 'fuel']),
  kind('other', 'Sonstiges', 'Sonstiges', 'both'),
]

const OTHER_KIND = EQUIPMENT_KINDS.find((k) => k.kind === 'other') ?? kind('other', 'Sonstiges', 'Sonstiges', 'both')
// Eine unbekannte Art (Datenbank aus einer späteren Fassung) gilt als Sonstiges (Entwurf 4.2).
export const kindSpec = (k: string): KindSpec => EQUIPMENT_KINDS.find((s) => s.kind === k) ?? OTHER_KIND
