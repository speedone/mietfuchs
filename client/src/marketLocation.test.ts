// Marktlokation (#1263): Aufbau und Prüfziffer nach „Identifikatoren in der Marktkommunikation“ (BDEW, Version 1.2, Kapitel 3.2 und 8.1).
import { expect, test } from 'vitest'
import { marketLocationProblem, normalizeMarketLocation } from '../../shared/marketLocation.ts'

test('das Beispiel der Quelle stimmt, jede andere letzte Ziffer nicht', () => {
  expect(marketLocationProblem('41373559241')).toBeNull()
  for (const last of '023456789') expect(marketLocationProblem(`4137355924${last}`)).toMatch(/passt nicht zu den übrigen/)
})

test('ergibt die Rechnung zehn, ist die Prüfziffer null', () => {
  // Stellen 1 und 3 je 5, sonst 0: Summe 10, bis zum nächsten Vielfachen von 10 fehlt nichts
  expect(marketLocationProblem('50500000000')).toBeNull()
})

test('Länge, andere Zeichen und die erste Ziffer', () => {
  expect(marketLocationProblem('')).toBeNull()
  expect(marketLocationProblem('4137355924')).toMatch(/elf Ziffern, hier sind es 10/)
  expect(marketLocationProblem('DE0001234567890')).toMatch(/nur aus Ziffern/)
  expect(marketLocationProblem('01373559241')).toMatch(/nicht mit 0/)
})

test('Leerzeichen und Bindestriche aus einem kopierten Text fallen weg, sonst bleibt die Eingabe, wie sie ist', () => {
  expect(normalizeMarketLocation(' 41 373-559\u00a0241 ')).toBe('41373559241')
  expect(marketLocationProblem('41 373 559 241')).toBeNull()
  expect(normalizeMarketLocation(' DE 000-12 ')).toBe('DE 000-12')
})
