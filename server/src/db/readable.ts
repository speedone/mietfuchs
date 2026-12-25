// Einzelne Sammlungen für Auswertungen, mit lesbaren Tagen wie in `readStock` (#1374, readableDays.ts). Berichte und
// Übersichten lesen hier; wer ein Formular füllt oder einen Eintrag zurückschreibt, liest den gespeicherten Stand (read.ts,
// repository.ts), sonst ginge ein unlesbarer Tag beim Speichern verloren.
import { eq } from 'drizzle-orm'
import type { Property } from '../../../shared/types.ts'
import { readMonth, withReadableDays } from '../readableDays.ts'
import type { Executor } from './client.ts'
import { listEquipment as storedEquipment } from './equipment.ts'
import * as stored from './read.ts'
import { properties } from './schema.ts'

export const readProperties = async (db: Executor): ReturnType<typeof stored.readProperties> => withReadableDays({ properties: await stored.readProperties(db) }).source.properties
export const listProperties = readProperties
export const readUnits = async (db: Executor): ReturnType<typeof stored.readUnits> => withReadableDays({ units: await stored.readUnits(db) }).source.units
export const readTenancies = async (db: Executor): ReturnType<typeof stored.readTenancies> => withReadableDays({ tenancies: await stored.readTenancies(db) }).source.tenancies
export const readHeatingPlants = async (db: Executor): ReturnType<typeof stored.readHeatingPlants> => withReadableDays({ heatingPlants: await stored.readHeatingPlants(db) }).source.heatingPlants
export const readPayments = async (db: Executor): ReturnType<typeof stored.readPayments> => withReadableDays({ payments: await stored.readPayments(db) }).source.payments
export const readReadings = async (db: Executor): ReturnType<typeof stored.readReadings> => withReadableDays({ readings: await stored.readReadings(db) }).source.readings
export const readMeters = async (db: Executor): ReturnType<typeof stored.readMeters> => withReadableDays({ meters: await stored.readMeters(db) }).source.meters
export const readClosedSettlements = async (db: Executor): ReturnType<typeof stored.readClosedSettlements> => withReadableDays({ closedSettlements: await stored.readClosedSettlements(db) }).source.closedSettlements
export const readClosedHeatingSettlements = async (db: Executor): ReturnType<typeof stored.readClosedHeatingSettlements> => withReadableDays({ closedHeatingSettlements: await stored.readClosedHeatingSettlements(db) }).source.closedHeatingSettlements
export const listEquipment = async (db: Executor, propertyId: string): ReturnType<typeof storedEquipment> => withReadableDays({ equipment: await storedEquipment(db, propertyId) }).source.equipment

// Ab wann ein anderes Programm die Mieten führt (#1119). Den Monat gibt niemand ein, das Formular zeigt nur das Häkchen dazu;
// deshalb bekommt auch die Oberfläche den gelesenen (#1374). `null`: Mietfuchs führt sie.
export async function rentElsewhereFromOf(db: Executor, propertyId: string): Promise<string | null> {
  const [property] = await db.select({ from: properties.rentElsewhereFrom }).from(properties).where(eq(properties.id, propertyId))
  return readMonth(property?.from)
}
export function shownProperty(p: Property): Property {
  const { rentElsewhereFrom, ...rest } = p
  const from = readMonth(rentElsewhereFrom)
  return from === null ? rest : { ...rest, rentElsewhereFrom: from }
}
