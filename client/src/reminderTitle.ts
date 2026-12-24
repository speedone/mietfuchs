// Nennt der Titel einer Meldung einen Namen (#1224)? Der Titel des Termins steht im Kalender, und der nennt den Mieter nie.
// Verglichen wird ohne Akzente und Schreibweise (Müller, Mueller, Muller; Strauß, Strauss). Im Zweifel zählt ein Wort als
// Name: Ein unnötig ersetzter Titel ist harmlos, ein Name im Kalender nicht.

const SPECIAL: Readonly<Record<string, string>> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }
const UMLAUT: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue' }
const plain = (text: string): string => text.replace(/[ßæœøłđðþı]/g, (c) => SPECIAL[c] ?? c).normalize('NFD').replace(/\p{M}/gu, '')
// Beide Schreibweisen eines Worts: „mueller“ und „muller“
const forms = (word: string): string[] => {
  const w = word.normalize('NFC').toLocaleLowerCase('de')
  return [...new Set([plain(w.replace(/[äöü]/g, (c) => UMLAUT[c] ?? c)), plain(w)])]
}
// Einzelne Buchstaben (Initialen) zählen nicht
const wordsOf = (text: string): string[] => text.normalize('NFC').split(/[^\p{L}\p{M}]+/u).filter((w) => w.length >= 2)
const setOf = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).flatMap(forms))

const SALUTATION = setOf('Herr Herrn Frau Familie Fam Eheleute')
const PARTICLES = setOf('und von vom zu zum zur der die das den dem de')
// In einem Mietverhältnis nie der Name selbst
const NO_NAME = new Set([...SALUTATION, ...PARTICLES, ...setOf('Dr Prof Dipl Ing Firma GmbH mbH UG AG KG OHG GbR')])
// „Gemeldet von“ ist freier Text: Diese Wörter sagen, wer oder wo, und sind kein Name.
const GENERIC = new Set([...NO_NAME, ...setOf(`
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

const upper = (word: string): boolean => /^\p{Lu}/u.test(word)

function reporterNames(text: string, unitNames: readonly string[]): string[] {
  const places = new Set(unitNames.flatMap(wordsOf).flatMap(forms))
  let titled = false
  return wordsOf(text).filter((w) => {
    const has = (set: ReadonlySet<string>) => forms(w).some((f) => set.has(f))
    if (has(SALUTATION)) { titled = true; return false }
    if (titled && has(PARTICLES)) return false
    // „Herr Keller“ heißt so, „Frau aus dem Keller“ nicht
    const isName = titled && upper(w) && !has(NO_NAME)
    titled = false
    return isName || (!has(GENERIC) && !has(places))
  })
}

const hit = (word: string, name: string): boolean =>
  word === name || (name.length >= 3 && word === `${name}s`) || (name.length >= 4 && word.startsWith(name))

export function mentionsName(title: string, tenantNames: readonly string[], reportedBy: string | null, unitNames: readonly string[]): boolean {
  const tenants = tenantNames.flatMap(wordsOf).filter((w) => !forms(w).some((f) => NO_NAME.has(f)))
  const names = new Set([...tenants, ...reporterNames(reportedBy ?? '', unitNames)].flatMap(forms))
  return wordsOf(title).flatMap(forms).some((w) => [...names].some((n) => hit(w, n)))
}
