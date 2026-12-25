// Einzelne Sammlungen für Auswertungen, mit lesbaren Tagen wie in `readStock` (#1374, readableDays.ts). Berichte und
// Übersichten lesen hier; wer ein Formular füllt oder einen Eintrag zurückschreibt, liest den gespeicherten Stand (read.ts,
// repository.ts), sonst ginge ein unlesbarer Tag beim Speichern verloren.
import { withReadableDays } from '../readableDays.ts'
import type { Executor } from './client.ts'
import { listEquipment as storedEquipment } from './equipment.ts'
import * as stored from './read.ts'
import { listProperties as storedProperties } from './repository.ts'

export const listProperties = async (db: Executor): ReturnType<typeof storedProperties> => withReadableDays({ properties: await storedProperties(db) }).source.properties
export const readProperties = async (db: Executor): ReturnType<typeof stored.readProperties> => withReadableDays({ properties: await stored.readProperties(db) }).source.properties
export const readUnits = async (db: Executor): ReturnType<typeof stored.readUnits> => withReadableDays({ units: await stored.readUnits(db) }).source.units
export const readTenancies = async (db: Executor): ReturnType<typeof stored.readTenancies> => withReadableDays({ tenancies: await stored.readTenancies(db) }).source.tenancies
export const readHeatingPlants = async (db: Executor): ReturnType<typeof stored.readHeatingPlants> => withReadableDays({ heatingPlants: await stored.readHeatingPlants(db) }).source.heatingPlants
export const listEquipment = async (db: Executor, propertyId: string): ReturnType<typeof storedEquipment> => withReadableDays({ equipment: await storedEquipment(db, propertyId) }).source.equipment
