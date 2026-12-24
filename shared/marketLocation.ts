// Marktlokation (#1263): die Nummer der Verbrauchsstelle beim Strom. Aufbau und Prüfziffer nach der BDEW-Anwendungshilfe
// „Identifikatoren in der Marktkommunikation“, Version 1.2: elf Ziffern, die erste nicht 0 (3.2); die letzte ist die Prüfziffer
// (8.1): Ziffern an ungerader Stelle plus zweimal die an gerader, ergänzt zum nächsten Vielfachen von 10.
//
// Die Nummer gehört dauerhaft zur Verbrauchsstelle, nicht zum Gerät (3.1): Beim Zählerwechsel bleibt sie. Einspeisung und Bezug
// haben je eine eigene, HT und NT dieselbe; deshalb gibt es keine Prüfung auf Eindeutigkeit. Eine unstimmige Nummer ist nur ein
// Hinweis, denn an ihr hängt keine Zahl.

// Leerraum, Striche und unsichtbare Zeichen aus einem kopierten Text fallen weg, wenn sonst nur Ziffern dastehen.
export function normalizeMarketLocation(input: string): string {
  const digits = input.replace(/[\s\-\u2010-\u2013\u200b-\u200d\ufeff]+/g, '')
  return /^\d*$/.test(digits) ? digits : input.trim()
}

// Was an der Nummer nicht stimmt, sonst null; auch null, wenn keine eingetragen ist.
export function marketLocationProblem(input: string): string | null {
  const text = normalizeMarketLocation(input)
  if (text === '') return null
  if (!/^\d+$/.test(text)) return 'Eine Marktlokation besteht nur aus Ziffern.'
  if (text.length !== 11) return `Eine Marktlokation hat elf Ziffern, hier sind es ${text.length}.`
  if (text.startsWith('0')) return 'Eine Marktlokation beginnt nicht mit 0.'
  const sum = [...text.slice(0, 10)].reduce((a, d, i) => a + Number(d) * (i % 2 === 0 ? 1 : 2), 0)
  return (10 - (sum % 10)) % 10 === Number(text[10]) ? null : 'Die letzte Ziffer (Prüfziffer) passt nicht zu den übrigen.'
}
