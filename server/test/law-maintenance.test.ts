// Register der Prüfpflichten (#801, Entwurf 2026-12-04-wartung-design.md, 3.1, 3.2, 3.7): jede Frist mit
// Fundstelle, Rang wie im Entwurf, die Bauordnungen aller 16 Länder mit ihrem Prüfstand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LAW_PARAMS } from '../../shared/law/params.ts'
import { onlyVersion } from '../../shared/law/register.ts'
import * as maintenance from '../../shared/law/maintenance.ts'
import { STATE_CODES } from '../../shared/states.ts'

// Die Parameter dieser Datei, wie LAW_PARAMS sie führt; fehlt einer dort, stimmt die Zahl unten nicht
// (law.test.ts prüft das zusätzlich über den Quelltext).
const exported = new Set<unknown>(Object.values(maintenance))
const params = LAW_PARAMS.filter((p) => exported.has(p))

test('Prüfpflichten: jeder Parameter steht in LAW_PARAMS, mit Zeitregel eventDate', () => {
  assert.equal(params.length, 39, 'Prüfpflichten (23) und Bauordnungen (16)')
  for (const p of params) assert.equal(p.timing, 'eventDate', p.id)
})

test('Prüfpflichten: Gesetz, Norm und Praxis haben den Rang aus dem Entwurf', () => {
  const rank = (id: string) => {
    const p = params.find((x) => x.id === id)
    if (!p) assert.fail(`${id} fehlt`)
    return onlyVersion(p).source.rank
  }
  for (const id of ['trinkwv.legionella', 'trinkwv.record-retention', 'betrsichv.elevator-main', 'betrsichv.elevator-interim', 'bimschv.measurement-oil-gas', 'bimschv.measurement-solid', 'bimschv.first-measurement', 'kuo.intervals', 'schfhwg.inspection', 'gmodg.heat-pump-check', 'gmodg.heating-check', 'gmodg.maintenance', 'gmodg.optimization-followup', 'gmodg.hydraulic-balance', 'awsv.tank-inspection', 'awsv.heating-oil-wgk']) assert.equal(rank(id), 'law', id)
  for (const id of ['din14676.inspection', 'din14676.replacement']) assert.equal(rank(id), 'technical', id)
  for (const id of ['practice.heating-service-months', 'practice.backflow-service', 'practice.playground-inspection', 'practice.extinguisher-service', 'practice.gas-pipe-check']) assert.equal(rank(id), 'practice', id)
})

test('Rauchwarnmelder: alle 16 Länder; Bremen amtlich gelesen, Rheinland-Pfalz geprüft, aber nicht vollständig amtlich', () => {
  for (const code of STATE_CODES) {
    const p = maintenance.SMOKE_ALARM_BY_STATE[code]
    assert.equal(p.id, `lbo.smoke-alarm.${code}`)
    assert.ok(LAW_PARAMS.includes(p), code)
    assert.equal(onlyVersion(p).source.rank, 'law', code)
  }
  const checked = (code: keyof typeof maintenance.SMOKE_ALARM_BY_STATE) => onlyVersion(maintenance.SMOKE_ALARM_BY_STATE[code]).source.checked
  assert.equal(checked('HB'), 'checked')
  assert.equal(checked('BE'), 'checked')
  assert.equal(checked('HH'), 'checked')
  // Sätze 1 und 2 von § 44 Abs. 7 LBauO stammen aus GVBl. 2003 S. 396, das online nicht vorliegt; gelesen im
  // Landesrecht-Portal und in der Synopse des Ministeriums, ausgeliefert ohne Hinweis (Entwurf 17, Frage 1).
  assert.equal(checked('RP'), 'adopted')
  const unchecked = params.filter((p) => p.versions.some((v) => v.source.checked === 'unchecked')).map((p) => p.id)
  assert.deepEqual(unchecked, [])
})

test('Rauchwarnmelder: Berlin und Brandenburg alle Aufenthaltsräume außer Küchen, der Satz ohne Land nennt das', () => {
  for (const code of ['BE', 'BB'] as const) assert.match(onlyVersion(maintenance.SMOKE_ALARM_BY_STATE[code]).value.rooms, /Aufenthaltsräume, ausgenommen Küchen/)
  for (const code of ['BY', 'HB', 'HH', 'NW', 'RP']) assert.match(onlyVersion(maintenance.SMOKE_ALARM_BY_STATE[code as 'BY']).value.rooms, /Schlafräume und Kinderzimmer/)
  assert.match(maintenance.SMOKE_ALARM_NATIONWIDE, /Berlin und Brandenburg alle Aufenthaltsräume außer der Küche/)
  assert.equal(onlyVersion(maintenance.SMOKE_ALARM_BY_STATE.HH).value.operation, null)
  assert.match(onlyVersion(maintenance.SMOKE_ALARM_BY_STATE.BE).value.operation ?? '', /Mieter oder sonstigen Nutzungsberechtigten/)
})

test('AwSV: Heizöl EL in WGK 2; die Stufen nach § 39 Abs. 1 für WGK 2', () => {
  assert.equal(onlyVersion(maintenance.awsvHeatingOilWgk).value, 2)
  const levels = onlyVersion(maintenance.awsvTankInspection).value.hazardLevels
  assert.deepEqual(levels.map((l) => l.levels[1]), ['A', 'A', 'B', 'C', 'D', 'D'])
})
