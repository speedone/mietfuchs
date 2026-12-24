// Namen von Mietern im Brieftext (#1226), ohne DOM.
import { expect, test } from 'vitest'
import { nameInPlace, tenantNamesIn } from './letterNames'

const ALL = ['Anna Becker', 'Bernd und Carla Dörr-Öztürk', 'Jan Koch', 'Sommer', 'Muster & Söhne GmbH']

test('#1226 ganzer Name, Frau und Herr mit Nachname, Anrede mit Vorname, Genitiv', () => {
  expect(tenantNamesIn('Der Zähler von Anna Becker', ALL)).toEqual(['Anna Becker'])
  expect(tenantNamesIn('Sehr geehrte Frau Dörr-Öztürk,', ALL)).toEqual(['Dörr-Öztürk'])
  expect(tenantNamesIn('Liebe Anna,', ALL)).toEqual(['Anna'])
  expect(tenantNamesIn('Frau Beckers Fahrrad', ALL)).toEqual(['Becker'])
  expect(tenantNamesIn('an die Muster & Söhne GmbH', ALL)).toEqual(['Muster & Söhne GmbH'])
})

test('#1226 kein Fehlalarm bei gewöhnlichen Wörtern, Teilwörtern und Platzhaltern', () => {
  expect(tenantNamesIn('Der Koch und der Bernd-Platz, im Beckerweg, sommerlich, {Name}', ALL)).toEqual([])
})

test('#1226 der Name des Empfängers zählt nicht, bei mehreren nur, wenn alle ihn tragen', () => {
  expect(tenantNamesIn('Liebe Frau Becker', ALL, ['Anna Becker'])).toEqual([])
  expect(tenantNamesIn('Liebe Frau Becker', ALL, ['Jan Koch'])).toEqual(['Becker'])
  expect(tenantNamesIn('Liebe Frau Becker', ALL, ['Anna Becker', 'Jan Koch'])).toEqual(['Becker'])
})

test('#1226 im Namen einer Wohnung zählt auch der Nachname allein, aber keine Straße', () => {
  expect(nameInPlace('EG Becker', ALL, 'Jan Koch')).toBe(true)
  expect(nameInPlace('EG Becker', ALL, 'Anna Becker')).toBe(false)
  expect(nameInPlace('EG links, Robert-Koch-Straße 3', ALL, 'Anna Becker')).toBe(false)
})
