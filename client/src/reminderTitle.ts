// Nennt der Titel einer Meldung einen Namen (#1224)? Der Titel des Termins steht im Kalender, und der soll den Mieter nicht nennen.
// Verglichen wird ohne Akzente, Schreibweise (Müller, Mueller, Muller; Strauß, Strauss) und Trennzeichen (O'Brien, OBrien).
// Das ist ein Vorschlag, kein vollständiger Schutz. Im Zweifel zählt ein Wort als Name: Ein unnötig ersetzter Titel ist
// harmlos, und das Feld sagt, warum.

const SPECIAL: Readonly<Record<string, string>> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }
const DIGRAPH: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ø: 'oe', å: 'aa' }
const plain = (text: string): string => text.replace(/[ßæœøłđðþı]/g, (c) => SPECIAL[c] ?? c).normalize('NFD').replace(/\p{M}/gu, '')
// Beide Schreibweisen eines Worts: „mueller“ und „muller“
const forms = (word: string): string[] => {
  const w = word.toLocaleLowerCase('de')
  return [...new Set([plain(w.replace(/[äöüøå]/g, (c) => DIGRAPH[c] ?? c)), plain(w)])]
}
// Ohne weiches Trennzeichen und Zeichen ohne Breite
const clean = (text: string): string => text.normalize('NFC').replace(/[\u00ad\u200b-\u200d\u2060]/g, '')
const wordsOf = (text: string): string[] => clean(text).split(/[^\p{L}\p{M}]+/u).filter((w) => w !== '')
// Zwei und drei benachbarte Wörter als eines: „O'Brien“, „Mc Donald“, „Klein-Schmidt“
const joined = (words: readonly string[]): string[] =>
  words.flatMap((_, i) => [2, 3].filter((n) => i + n <= words.length).map((n) => words.slice(i, i + n).join('')))
const setOf = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).flatMap(forms))
const has = (set: ReadonlySet<string>, word: string): boolean => forms(word).some((f) => set.has(f))

const SALUTATION = setOf('Herr Herrn Frau Familie Fam Eheleute Firma')
const ACADEMIC = setOf('Dr Prof Dipl')
const PARTICLES = setOf('und von vom zu zum zur der die das den dem de')
const LEGAL_FORMS: ReadonlySet<string> = new Set(['GmbH', 'mbH', 'UG', 'AG', 'KG', 'OHG', 'GbR'])
// „Gemeldet von“ ist freier Text: Diese Wörter sagen, wer oder wo, und sind für sich kein Name.
const GENERIC = new Set([...SALUTATION, ...ACADEMIC, ...PARTICLES, ...setOf(`
  Mieter Mieters Mietern Mieterin Mieterinnen Untermieter Untermieterin Vermieter Vermieterin Bewohner Bewohnerin Eigentümer Eigentümerin
  Nachbar Nachbarn Nachbarin Nachbarinnen Hausmeister Hausmeisterin Hauswart Hausverwaltung Hausverwalter Verwalter Verwalterin Verwaltung
  Handwerker Installateur Elektriker Schornsteinfeger Schornsteinfegerin Monteur Ableser Messdienst Beirat Gemeinschaft Feuerwehr Polizei Versicherung
  Sohn Tochter Mutter Vater Eltern Kind Kinder Ehefrau Ehemann Mann Partner Partnerin Bruder Schwester Freund Freundin Besuch Besucher
  Haus Hauses Wohnung Wohnungen Treppenhaus Treppe Flur Keller Dach Dachboden Speicher Garage Hof Garten Laden Büro Praxis Bad Küche Zimmer
  Vorderhaus Hinterhaus Seitenflügel Anbau Eingang Aufgang Etage Stock Stockwerk Geschoss Erdgeschoss Obergeschoss Dachgeschoss Untergeschoss
  Souterrain EG OG DG UG KG WE Whg links rechts mitte oben unten vorne hinten nebenan gegenüber erster erste ersten zweiter zweite zweiten
  dritter dritte dritten vierter vierte vierten
  Telefon telefonisch Anruf Mail Email Brief SMS Nachricht Zettel persönlich mündlich schriftlich selbst ich wir mir uns
  am an auf aus bei beim im in ins mit nach neben über um unter vor hinter durch für gegen ohne per seit ab bis als auch
  ein eine einer eines einem einen sein seine ihr ihre unser unsere mein meine alle beide mehrere andere anderer neue neuer alte alter
  oder sowie nicht unbekannt anonym heute gestern morgens abends`)])

// „Dr.-Ing.“, aber nicht der Name „Ing“
const withoutIng = (text: string): string => clean(text).replace(/\bIng\./g, '')
const upper = (word: string): boolean => /^\p{Lu}/u.test(word)
const isTitle = (word: string): boolean => has(SALUTATION, word) || has(ACADEMIC, word)

// Der Name eines Mietverhältnisses: Nur Anrede und akademischer Titel vor dem Namen, „und“, „von“ … und die Rechtsform
// fallen weg; „Ing“, „Keller“ oder „Peter Herr“ sind Namen.
function tenantNames(text: string): string[] {
  const words = wordsOf(withoutIng(text))
  return words.filter((w, i) => !(isTitle(w) && i < words.length - 1) && !(!upper(w) && has(PARTICLES, w)) && !LEGAL_FORMS.has(w))
}

function reporterNames(text: string, unitNames: readonly string[]): string[] {
  const places = new Set(unitNames.flatMap(wordsOf).flatMap(forms))
  const generic = (w: string) => has(GENERIC, w) || has(places, w)
  const all = wordsOf(withoutIng(text))
  // „Peter Keller“: Vorname und Nachname, sonst nichts
  if (all.length === 2 && !/\d/.test(text) && all.every(upper) && !isTitle(all[0]) && !all.every(generic)) return all
  // Nach Anrede oder akademischem Titel zählt jedes große Wort bis zum ersten Zeichen oder kleinen Wort danach: „Herr Dr.
  // Peter Keller“; „Frau aus dem Keller“ und „Herr Roth, Keller“ nennen mit „Keller“ den Ort.
  return withoutIng(text).split(/[,;:()/\d]+/).flatMap((part) => {
    let titled = false
    return wordsOf(part).filter((w) => {
      if (isTitle(w)) { titled = true; return false }
      if (titled && !upper(w) && has(PARTICLES, w)) return false
      titled = titled && upper(w)
      return titled || !generic(w)
    })
  })
}

// Genitiv ab zwei Buchstaben („Vus“), Zusammensetzung ab drei („Ottwohnung“); bei zweien nur mit einem Allgemeinwort
// („Vuwohnung“), sonst träfe „Li“ jedes „Licht“.
const hit = (word: string, name: string): boolean =>
  word === name || word === `${name}s` || (word.startsWith(name) && (name.length >= 3 || GENERIC.has(word.slice(name.length))))

export function mentionsName(title: string, tenants: readonly string[], reportedBy: string | null, unitNames: readonly string[]): boolean {
  const people = [...tenants.map(tenantNames), reporterNames(reportedBy ?? '', unitNames)]
  // Einzelne Buchstaben (Initialen) zählen nur zusammen mit dem Nachbarwort
  const names = [...new Set(people.flatMap((p) => [...p.filter((w) => w.length >= 2), ...joined(p).filter((w) => w.length >= 3)]).flatMap(forms))]
  const words = wordsOf(title)
  return words.flatMap(forms).some((w) => names.some((n) => hit(w, n)))
    || joined(words).flatMap(forms).some((w) => names.some((n) => w === n || w === `${n}s`))
}
