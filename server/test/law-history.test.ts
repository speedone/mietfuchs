// Jede ausgelieferte Fassung des Rechtsregisters als Zahl (Heizung PR 1, Entwurf 4.4 und 4.7). Das
// ist die eigentliche Sicherung des Registers: Eine Fassung wird nie geändert, nur eine neue
// angelegt. Wer einen Wert berichtigt, legt eine neue Fassung an und **ergänzt** hier eine Zeile;
// eine bestehende Zeile ändert niemand. Einzige Ausnahme: Das offene Ende einer Fassung darf
// geschlossen werden, wenn eine neue anschließt (Durchsicht von #221, M2). Zweite Ausnahme (Heizung
// PR 17): Ein Wert `null`, den eine Behörde später veröffentlicht, darf durch den veröffentlichten ersetzt
// werden (Entwurf 4.5). Eine abgeschlossene Abrechnung bleibt dabei, wie sie ist,
// und `deviation` zeigt die Auswirkung (CHANGELOG-Satz nach 4.4).
//
// Format je Zeile: Kennung, Grenzen (leer = offen) und der Wert als JSON.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LAW_PARAMS } from '../../shared/law/params.ts'

const SHIPPED: readonly string[] = [
  // 0.11.0 (Heizung PR 1)
  'betrkv.tv-signal||2024-06-30|{"newSystemsFrom":"2021-12-01"}',
  'hkv.consumption-share|||{"min":50,"max":70}',
  'hkv.cut.not-by-consumption|||15',
  'hkv.cut.remote-reading|||3',
  'hkv.remote-reading.retrofit|2027-01-01||{"installedUpTo":"2021-12-01"}',
  'practice.vacancy-persons|||1',
  'ustg.standard-rate|2007-01-01|2020-06-30|19',
  'ustg.standard-rate|2020-07-01|2020-12-31|16',
  'ustg.standard-rate|2021-01-01||19',
  // 0.11.0 (Heizung PR 2, #208)
  'bgb.deadline-months|||12',
  'bgb.max-period-months|||12',
  // 0.11.0 (Heizung PR 3, #208). JSON.stringify stellt die Monate 10 bis 12 voran: Sie sind
  // ganzzahlige Schlüssel, „01“ bis „09“ wegen der führenden Null nicht.
  'hkv.degree-days|||{"months":{"10":80,"11":120,"12":160,"01":170,"02":150,"03":130,"04":80,"05":40,"09":30},"summer":40,"summerMonths":["06","07","08"]}',
  // 0.11.0 (Heizung PR 4)
  'hkv.remote-reading.new-devices||2021-12-01|{"required":false,"installedAfter":"2021-12-01"}',
  'hkv.remote-reading.new-devices|2021-12-02||{"required":true,"installedAfter":"2021-12-01"}',
  // 0.11.0 (Heizung PR 6)
  'co2.applicable-from||2022-12-31|false',
  'co2.applicable-from|2023-01-01||true',
  'co2.cut.missing|||3',
  'co2.rounding-decimals|||1',
  'co2.stage-table|||[{"from":0,"landlordPercent":0},{"from":12,"landlordPercent":10},{"from":17,"landlordPercent":20},{"from":22,"landlordPercent":30},{"from":27,"landlordPercent":40},{"from":32,"landlordPercent":50},{"from":37,"landlordPercent":60},{"from":42,"landlordPercent":70},{"from":47,"landlordPercent":80},{"from":52,"landlordPercent":95}]',
  // 0.11.0 (Heizung PR 7)
  'co2.district-ets-new|||{"connectedAfter":"2023-01-01"}',
  'co2.non-residential|||500',
  'co2.restriction|||{"factor":0.5,"bothSplit":false}',
  // 0.11.0 (Heizung PR 8)
  'co2.costs-before||2022-12-31|true',
  'co2.costs-before|2023-01-01||false',
  // 0.11.0 (Heizung PR 10, #99)
  'hkv.consumption-share-forced|||70',
  // Nachprüfung von #239, N2.
  'hkv.settlement-info||2021-11-30|false',
  'hkv.settlement-info|2021-12-01||true',
  'hkv.heat-pump.capture|||{"capturedBy":"2024-10-01","installBy":"2025-09-30"}',
  'practice.reading-off-warning|||{"months":1,"winterMonths":["10","11","12","01","02","03","04"]}',
  // 0.11.0 (Heizung PR 11, #211)
  'hkv.dhw.volume-formula|||{"effort":2.5,"coldWaterC":10}',
  'hkv.dhw.area-formula|||{"kwhPerM2":32}',
  'hkv.dhw.factors||2024-09-30|{"gasCalorific":1.11,"heatSupplyDivisor":1.15,"heatPump":null}',
  'hkv.dhw.factors|2024-10-01||{"gasCalorific":1.11,"heatSupplyDivisor":1.15,"heatPump":0.3}',
  'hkv.heating-values||2021-11-30|{"units":["l","m3","kg","srm"],"values":{"heatingOilEL":{"kwh":10,"per":"l"},"heavyFuelOil":{"kwh":10.9,"per":"l"},"naturalGasH":{"kwh":10,"per":"m3"},"naturalGasL":{"kwh":9,"per":"m3"},"lpg":{"kwh":13,"per":"kg"},"coke":{"kwh":8,"per":"kg"},"lignite":{"kwh":5.5,"per":"kg"},"hardCoal":{"kwh":8,"per":"kg"},"firewood":{"kwh":4.1,"per":"kg"},"woodPellets":{"kwh":5,"per":"kg"},"woodChips":{"kwh":650,"per":"srm"}}}',
  'hkv.heating-values|2021-12-01||{"units":["l","m3","kg"],"values":{"heatingOilEL":{"kwh":10,"per":"l"},"heavyFuelOil":{"kwh":10.9,"per":"l"},"naturalGasH":{"kwh":10,"per":"m3"},"naturalGasL":{"kwh":9,"per":"m3"},"lpg":{"kwh":13,"per":"kg"},"coke":{"kwh":8,"per":"kg"},"lignite":{"kwh":5.5,"per":"kg"},"hardCoal":{"kwh":8,"per":"kg"},"firewood":{"kwh":4.1,"per":"kg"},"woodPellets":{"kwh":5,"per":"kg"},"woodChips":{"kwh":4,"per":"kg"}}}',
  'hkv.exemption.renewable||2024-09-30|{"heatPump":true}',
  'hkv.exemption.renewable|2024-10-01||{"heatPump":false}',
  // 0.11.0 (Heizung PR 12, #99)
  'practice.evaporator-window|||{"min":400,"max":800}',
  // 0.11.0 (Heizung PR 13, #99)
  'hkv.estimate-threshold|||25',
  // 0.11.0 (Heizung PR 14, #99)
  'hkv.cut.information|||3',
  'hkv.info.district-emissions||2021-12-31|{"scope":"largeOnly","thresholdMw":20}',
  'hkv.info.district-emissions|2022-01-01||{"scope":"all","thresholdMw":20}',
  'hkv.monthly-info|2022-01-01||{"interval":"monthly"}',
  'hkv.exemptions|||{"lowDemandKwhPerM2Year":15,"readyBefore":"1981-07-01","paybackYears":10}',
  // 0.11.0 (Heizung PR 17, #97)
  'co2.ebev-factors|2023-01-01|2030-12-31|{"gas":{"tPerGj":0.0558,"hsGjPerMwh":3.2508},"oil":{"tPerGj":0.074,"tPerM3":0.845,"gjPerT":42.8},"lpg":{"tPerGj":0.0655,"gjPerT":46}}',
  'co2.price|2021-01-01|2021-12-31|25',
  'co2.price|2022-01-01|2022-12-31|30',
  'co2.price|2023-01-01|2023-12-31|30',
  'co2.price|2024-01-01|2024-12-31|45',
  'co2.price|2025-01-01|2025-12-31|55',
  'co2.price|2026-01-01|2026-12-31|60',
  'co2.price|2027-01-01|2027-12-31|65',
  'co2.price|2028-01-01||null',
  'co2.price-ets|2023-01-01|2023-12-31|80.4',
  'co2.price-ets|2024-01-01|2024-12-31|83.68',
  'co2.price-ets|2025-01-01|2025-12-31|65.01',
  'co2.price-ets|2026-01-01|2026-12-31|73.86',
  'co2.price-ets|2027-01-01|2027-12-31|80.63',
  'co2.price-ets|2028-01-01||null',
  'ustg.gas-heat-network-rate|2022-10-01|2024-03-31|7',
  // 0.11.0 (Folge-PR zu #252, #253)
  'betrkv.generation-power|2024-01-01||{"since":"2024-01-01"}',
  'hkv.generation-power|2024-10-01||{"since":"2024-10-01"}',
  // 0.11.0 (Heizung PR 16, #213)
  'bgb.heat-delivery-switch|2013-07-01||{"noticeMonths":3,"efficiencyPercent":80}',
  // 0.11.0 (Heizung PR 21, #98)
  'messev.calibration-years|2015-01-01|2021-11-02|{"kaltwasser":6,"warmwasser":5,"waerme":5}',
  'messev.calibration-years|2021-11-03||{"kaltwasser":6,"warmwasser":6,"waerme":6}',
  // 0.11.0 (Heizung PR 18, #215)
  'co2.half-split||2027-12-31|{"gridFeePermille":null,"co2Permille":null,"bioPermille":null,"bioCapPermille":null}',
  'co2.half-split|2028-01-01|2028-12-31|{"gridFeePermille":500,"co2Permille":500,"bioPermille":null,"bioCapPermille":null}',
  'co2.half-split|2029-01-01||{"gridFeePermille":500,"co2Permille":500,"bioPermille":500,"bioCapPermille":300}',
  'co2.half-split.emergency|||{"windowMonths":12,"before":"2028-01-01","installedFrom":"2028-01-01","installedTo":"2028-12-31","laterFrom":"2029-01-01"}',
  'co2.half-split.new-buildings|||{"firstUseUntil":"2029-12-31","applicationFrom":"2026-05-13"}',
  'co2.half-split.two-family|||{"maxDwellings":2}',
  // 0.11.0 (Heizung PR 19, #97)
  'co2.self-supply|2023-01-01||{"claimMonths":12,"refundMonths":12,"ownAppliancesCutPercent":5,"nonResidentialPermille":500}',
  'gmodg.heating-43|||{"installedAfter":"2026-07-29","energies":["gas","oil","lpg"],"mandatory":[{"from":"2029-01-01","permille":100},{"from":"2030-01-01","permille":150},{"from":"2035-01-01","permille":300},{"from":"2040-01-01","permille":600}]}',
  // Verbilligte Vermietung (#257)
  'estg.cheap-rent|2012-01-01|2020-12-31|{"split":66,"paid":66}',
  'estg.cheap-rent|2021-01-01||{"split":50,"paid":66}',
  // Anschaffungsnahe Herstellungskosten (#96 PR 2)
  'estg.acquisition-related|2004-01-01||{"percent":15,"years":3}',
  // Zehn-Tage-Regel (#312 PR 2)
  'estg.short-period-days|||10',
  // Garage und Umsatzsteuer (#323)
  'ustg.small-business|2025-01-01||{"previousYearEuro":25000,"currentYearEuro":100000}',
  // Fristen nach Werktagen und die Feiertage der Länder (#290)
  'bgb.rent-due-workday|||3',
  'bgb.rent-due-saturday|||false',
  // Fälligkeit vor und nach der Mietrechtsreform (#312 PR 2)
  'bgb.rent-due-at-start||2001-09-01|false',
  'bgb.rent-due-at-start|2001-09-02||true',
  'bgb.deadline-on-workday|||{"saturday":true,"sunday":true,"holiday":true}',
  'holiday.new-year|||{"day":"01-01","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.epiphany|||{"day":"01-06","states":["BW","BY","ST"],"local":{}}',
  'holiday.womens-day||2019-02-06|{"day":"03-08","states":[],"local":{}}',
  'holiday.womens-day|2019-02-07|2022-07-12|{"day":"03-08","states":["BE"],"local":{}}',
  'holiday.womens-day|2022-07-13||{"day":"03-08","states":["BE","MV"],"local":{}}',
  'holiday.good-friday|||{"day":"O-2","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.easter-sunday|||{"day":"O+0","states":["BB"],"local":{}}',
  'holiday.easter-monday|||{"day":"O+1","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.labour-day|||{"day":"05-01","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.liberation-day||2020-05-07|{"day":"05-08","states":[],"local":{}}',
  'holiday.liberation-day|2020-05-08|2020-05-08|{"day":"05-08","states":["BE"],"local":{}}',
  'holiday.liberation-day|2020-05-09|2025-05-07|{"day":"05-08","states":[],"local":{}}',
  'holiday.liberation-day|2025-05-08|2025-05-08|{"day":"05-08","states":["BE"],"local":{}}',
  'holiday.liberation-day|2025-05-09||{"day":"05-08","states":[],"local":{}}',
  'holiday.ascension|||{"day":"O+39","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.whit-sunday|||{"day":"O+49","states":["BB"],"local":{}}',
  'holiday.whit-monday|||{"day":"O+50","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.corpus-christi|||{"day":"O+60","states":["BW","BY","HE","NW","RP","SL"],"local":{"SN":"nur in einzelnen Gemeinden und Gemeindeteilen um Bautzen, Hoyerswerda und Kamenz","TH":"nur in Gemeinden, in denen er 1994 gesetzlicher Feiertag war, etwa im Eichsfeld"}}',
  'holiday.uprising-1953||2028-06-16|{"day":"06-17","states":[],"local":{}}',
  'holiday.uprising-1953|2028-06-17|2028-06-17|{"day":"06-17","states":["BE"],"local":{}}',
  'holiday.uprising-1953|2028-06-18||{"day":"06-17","states":[],"local":{}}',
  'holiday.augsburg-peace|||{"day":"08-08","states":[],"local":{"BY":"nur im Stadtgebiet Augsburg"}}',
  'holiday.assumption|||{"day":"08-15","states":["SL"],"local":{"BY":"nur in Gemeinden mit mehr katholischen als evangelischen Einwohnern, wie sie das Landesamt für Statistik feststellt"}}',
  'holiday.childrens-day||2018-12-31|{"day":"09-20","states":[],"local":{}}',
  'holiday.childrens-day|2019-01-01||{"day":"09-20","states":["TH"],"local":{}}',
  'holiday.unity-day|||{"day":"10-03","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.reformation||2017-10-30|{"day":"10-31","states":["BB","MV","SN","ST","TH"],"local":{}}',
  'holiday.reformation|2017-10-31|2017-10-31|{"day":"10-31","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.reformation|2017-11-01|2018-06-28|{"day":"10-31","states":["BB","MV","SN","ST","TH"],"local":{}}',
  'holiday.reformation|2018-06-29||{"day":"10-31","states":["BB","HB","HH","MV","NI","SN","ST","SH","TH"],"local":{}}',
  'holiday.all-saints|||{"day":"11-01","states":["BW","BY","NW","RP","SL"],"local":{}}',
  'holiday.repentance|||{"day":"repentance","states":["SN"],"local":{}}',
  'holiday.christmas|||{"day":"12-25","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  'holiday.boxing-day|||{"day":"12-26","states":["BW","BY","BE","BB","HB","HH","HE","MV","NI","NW","RP","SL","SN","ST","SH","TH"],"local":{}}',
  // Bezugszähler und verteilter Rest (#98)
  'practice.meter-rest-high|||20',
  // Fälligkeit am Mietverhältnis (#334)
  'bgb.transfer-execution-days|||{"afterCutoff":1,"execution":1,"paper":1}',
  'practice.credit-booking-days|||1',
  'practice.bank-closed-days|||["12-24","12-31"]',
  // Mietkaution (#228)
  'bgb.deposit-max-months|||3',
  // Kaution in Raten (#1036)
  'bgb.deposit-rates|||3',
  'bgb.deposit-termination-months|2013-05-01||2',
  // Fristen im Cockpit (#190)
  'bgb.objection-months|||12',
  'practice.objection-end-of-month|||true',
  // Kleinreparaturklausel (#982)
  'practice.small-repair-per-repair|||10000',
  'practice.small-repair-year-percent|||80',
  // Mieterhöhung (#191)
  'bgb.rent-increase-wait-months|||15',
  'bgb.rent-increase-lock-months|||12',
  'bgb.rent-cap|||{"years":3,"percent":20,"reducedPercent":15}',
  'bgb.rent-increase-consent|||{"consentMonths":2,"effectiveMonth":3,"suitMonths":3}',
  'bgb.index-rent|||{"minMonths":12,"effectiveMonthOffset":2}',
  'bgb.staggered-rent|||{"minMonths":12}',
  'practice.rent-increase-rounding|||"floor-cent"',
  'practice.vpi-series|||{"table":"61111-0002","base":2020}',
  'bgb.rent-survey-update-years|||2',
  'bgb.tenant-fixtures-excluded|||true',
  // Vergleichswohnungen (#1041)
  'bgb.rent-comparables-equipment|||{"equipmentRequired":false,"identifiable":true}',
  // Prüfpflichten der Ausstattung (#801)
  'trinkwv.legionella|||{"storageLitres":400,"pipeLitres":3,"maxUnitsExempt":2,"intervalMonths":36,"firstFromMonths":3,"firstToMonths":12}',
  'trinkwv.record-retention|||{"years":10}',
  'betrsichv.elevator-main|||{"maxMonths":24,"graceMonths":2}',
  'betrsichv.elevator-interim|||{"fractionOfMain":0.5}',
  'bimschv.measurement-oil-gas|||{"minKw":4,"youngYears":12,"youngEvery":3,"oldEvery":2,"selfCalibratingEvery":5,"condensingGasExempt":true}',
  'bimschv.measurement-solid|||{"minKw":4,"every":2}',
  'bimschv.first-measurement|||{"builtFrom":"2010-03-22","weeks":4}',
  'kuo.intervals|||{"gas":1,"gasSealed":2,"gasSelfCalibrating":3,"oil":1,"oilSealed":2,"oilSelfCalibrating":3}',
  'schfhwg.inspection|||{"minYears":3,"maxYears":5}',
  'gmodg.heat-pump-check|||{"installedAfter":"2023-12-31","minUnits":6,"firstMonths":24,"repeatMonths":60}',
  'gmodg.heating-check|||{"cutoff":"2009-09-30","minUnits":6,"afterYears":15,"withinYears":1,"oldDeadline":"2027-09-30"}',
  'gmodg.maintenance|||{"regular":true}',
  'gmodg.optimization-followup|||{"months":12}',
  'gmodg.hydraulic-balance|||{"minUnits":6}',
  'awsv.tank-inspection|||{"hazardLevels":[{"upToLitres":220,"levels":["A","A","A"]},{"upToLitres":1000,"levels":["A","A","B"]},{"upToLitres":10000,"levels":["A","B","C"]},{"upToLitres":100000,"levels":["A","C","D"]},{"upToLitres":1000000,"levels":["B","D","D"]},{"upToLitres":null,"levels":["C","D","D"]}],"outside":{"aboveGround":{"levels":["C","D"],"months":60},"underground":{"levels":["A","B","C","D"],"months":60}},"protectedArea":{"aboveGround":{"levels":["B","C","D"],"months":60},"underground":{"levels":["A","B","C","D"],"months":30}},"endOfMonth":true}',
  'awsv.heating-oil-wgk|||2',
  'din14676.inspection|||{"months":12,"graceMonths":3,"remoteOnSiteMonths":30}',
  'din14676.replacement|||{"years":10,"graceMonths":6}',
  'practice.heating-service-months|||12',
  'practice.backflow-service|||{"months":6,"operateMonths":1}',
  'practice.playground-inspection|||12',
  'practice.extinguisher-service|||24',
  'practice.gas-pipe-check|||{"visualMonths":12,"usabilityYears":12}',
  'lbo.smoke-alarm.BW|||{"norm":"§ 15 Abs. 9 LBO","rooms":"Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Rettungswege von dort in derselben Nutzungseinheit","operation":"die unmittelbaren Besitzer"}',
  'lbo.smoke-alarm.BY|||{"norm":"Art. 46 Abs. 4 BayBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen","operation":"die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.BE|||{"norm":"§ 48 Abs. 4 BauO Bln","rooms":"Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die Mieter oder sonstigen Nutzungsberechtigten, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.BB|||{"norm":"§ 48 Abs. 4 BbgBO","rooms":"Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":null}',
  'lbo.smoke-alarm.HB|||{"norm":"§ 48 Abs. 4 BremLBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.HH|||{"norm":"§ 48 Abs. 5 HBauO","rooms":"Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen","operation":null}',
  'lbo.smoke-alarm.HE|||{"norm":"§ 14 Abs. 2 HBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die unmittelbaren Besitzer, es sei denn, der Eigentümer hat sie übernommen"}',
  'lbo.smoke-alarm.MV|||{"norm":"§ 48 Abs. 4 LBauO M-V","rooms":"Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen","operation":null}',
  'lbo.smoke-alarm.NI|||{"norm":"§ 44 Abs. 5 NBauO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die Mieter, Pächter, sonstigen Nutzungsberechtigten oder wer die tatsächliche Gewalt über die Wohnung ausübt, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.NW|||{"norm":"§ 47 Abs. 2 BauO NRW 2018","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die unmittelbare besitzhabende Person, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.RP|||{"norm":"§ 44 Abs. 7 LBauO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":null}',
  'lbo.smoke-alarm.SL|||{"norm":"§ 46 Abs. 4 LBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":"die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.SN|||{"norm":"§ 47 Abs. 4 SächsBO","rooms":"Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Flure, die zu diesen Räumen führen","operation":"die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie"}',
  'lbo.smoke-alarm.ST|||{"norm":"§ 47 Abs. 4 BauO LSA","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege aus Aufenthaltsräumen führen; auf Verlangen mit optischen Signalen für gehörlose Menschen","operation":null}',
  'lbo.smoke-alarm.SH|||{"norm":"§ 48 Abs. 4 LBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen","operation":null}',
  'lbo.smoke-alarm.TH|||{"norm":"§ 51 Abs. 4 ThürBO","rooms":"Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen","operation":null}',
  // Löschsperre der Dokumente (#802)
  'ustg.invoice-retention-years||2013-12-31|10',
  'ustg.invoice-retention-years|2014-01-01||8',
  // Umsatzsteuer, Stufe 0 (#316): Texte zur E-Rechnung 2026
  'ustg.e-invoice-transition|||{"otherInvoiceUntil":"2026-12-31","smallFirmUntil":"2027-12-31","smallFirmTurnoverEuro":800000}',
  'ustg.e-invoice-tolerance|||"2027-06-30"',
  'ustg.invoice-due-months|||6',
  'ustg.advance-return-day|||10',
  // Objekte archivieren (#802): Hinweis zu § 23 EStG
  'estg.private-sale-years|||10',
  'practice.private-sale-margin-months|||12',
  // Sicht „Kann weg“ (#802)
  'bgb.regular-limitation-years|||3',
  'bgb.return-claims-months|||6',
  'ao.assessment-years|||4',
  'ao.assessment-start-latest-years|||3',
  // 0.22 (#316, Stufe 1): ermäßigter Satz und Grenze der Kleinbetragsrechnung
  'ustg.reduced-rate|2007-01-01|2020-06-30|7',
  'ustg.reduced-rate|2020-07-01|2020-12-31|5',
  'ustg.reduced-rate|2021-01-01||7',
  'ustdv.small-invoice-limit|2017-01-01||250',
  // Nachberechnung nach Ablauf der Abrechnungsfrist (#1021)
  'bgb.supplement-months|||3',
]

const current = (): string[] =>
  LAW_PARAMS.flatMap((p) => p.versions.map((v) => `${p.id}|${v.validFrom ?? ''}|${v.validTo ?? ''}|${JSON.stringify(v.value)}`))

// Die Abweichungen zwischen festgehaltenen und heutigen Fassungen. Eine festgehaltene Fassung mit
// offenem Ende (`id|ab||Wert`) darf heute geschlossen dastehen (`id|ab|bis|Wert`), sonst muss sie
// Zeichen für Zeichen da sein; jede heutige Fassung muss festgehalten sein, als sie selbst oder als
// geschlossene Form einer offenen.
function historyProblems(shipped: readonly string[], now: readonly string[]): string[] {
  const parts = (line: string) => line.split('|')
  const closes = (open: string, closed: string): boolean => {
    const [id, from, to, ...value] = parts(open)
    const [cid, cfrom, cto, ...cvalue] = parts(closed)
    return to === '' && cto !== '' && cid === id && cfrom === from && cvalue.join('|') === value.join('|')
  }
  // Heizung PR 17 (Abweichung 3): Ein ausgelieferter Wert `null` (noch nicht veröffentlicht) darf einen
  // Wert bekommen und dabei sein offenes Ende schließen.
  const fills = (open: string, filled: string): boolean => {
    const [id, from, to, ...value] = parts(open)
    const [fid, ffrom, fto, ...fvalue] = parts(filled)
    return fid === id && ffrom === from && value.join('|') === 'null' && fvalue.join('|') !== 'null' && (to === '' || fto === to)
  }
  return [
    ...shipped.filter((line) => !now.some((n) => n === line || closes(line, n) || fills(line, n))).map((line) => `ausgelieferte Fassung geändert oder entfernt: ${line}`),
    ...now.filter((line) => !shipped.some((x) => x === line || closes(x, line) || fills(x, line))).map((line) => `neue Fassung ohne Zeile in law-history.test.ts: ${line}`),
  ]
}

test('Register: jede ausgelieferte Fassung steht unverändert im Register, und jede Fassung ist hier festgehalten', () => {
  assert.deepEqual(historyProblems(SHIPPED, current()), [])
})

// Durchsicht von #221 (M2): Erlaubt ist genau eine Änderung an einer ausgelieferten Fassung, nämlich
// ihr offenes Ende zu schließen, wenn eine neue Fassung anschließt (die neue bekommt oben eine
// Zeile). Alles andere bleibt verboten.
test('Register-Geschichte: offenes Ende schließen ist erlaubt, jede andere Änderung nicht', () => {
  const shipped = ['a|2021-01-01||19', 'b||2024-06-30|1']
  assert.deepEqual(historyProblems([...shipped, 'a|2031-01-01||20'], ['a|2021-01-01|2030-12-31|19', 'a|2031-01-01||20', 'b||2024-06-30|1']), [])
  // Wert, Beginn oder ein schon gesetztes Ende geändert: die alte fehlt, die neue ist nicht festgehalten
  assert.equal(historyProblems(shipped, ['a|2021-01-01||18', 'b||2024-06-30|1']).length, 2)
  assert.equal(historyProblems(shipped, ['a|2020-01-01||19', 'b||2024-06-30|1']).length, 2)
  assert.equal(historyProblems(shipped, ['a|2021-01-01||19', 'b||2024-07-31|1']).length, 2)
  // Ein geschlossenes Ende wieder öffnen ist ebenso verboten.
  assert.equal(historyProblems(shipped, ['a|2021-01-01||19', 'b|||1']).length, 2)
  // Entfernt, oder neu ohne Zeile
  assert.equal(historyProblems(shipped, ['a|2021-01-01||19']).length, 1)
  assert.equal(historyProblems(shipped, ['a|2021-01-01||19', 'b||2024-06-30|1', 'c|||3']).length, 1)
  // Heizung PR 17 (Abweichung 3): Ein veröffentlichter Wert ersetzt null und darf das offene Ende schließen.
  const offen = ['p|2027-01-01||null']
  assert.deepEqual(historyProblems([...offen, 'p|2028-01-01||null'], ['p|2027-01-01|2027-12-31|64.2', 'p|2028-01-01||null']), [])
  assert.deepEqual(historyProblems(offen, ['p|2027-01-01||64.2']), [])
  // Ein Wert, der schon dastand, wird nicht still ersetzt, auch nicht durch null.
  assert.equal(historyProblems(['p|2026-01-01|2026-12-31|60'], ['p|2026-01-01|2026-12-31|null']).length, 2)
})
