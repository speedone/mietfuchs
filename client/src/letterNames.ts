// Namen von Mietern im Text eines freien Briefs (#1226), ohne DOM: Wer einen Brief oder eine Vorlage wiederverwendet, soll nicht
// übersehen, dass darin noch der Name eines anderen steht. Nur ein Hinweis, keine Sperre: Ein Name kann auch gewollt sein.
const escaped = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Als ganzes Wort, auch im Genitiv („Beckers“)
const word = (x: string): string => `${escaped(x)}s?(?![\\p{L}\\p{N}])`
const START = '(?<![\\p{L}\\p{N}])'
const TITLE = '(?:Frau|Herrn?|Familie|Eheleuten?)\\s+(?:(?:Dr|Prof)\\.\\s+)*'
const GREETING = '(?:Liebe[rs]?|Hallo|Hi|Guten (?:Tag|Morgen|Abend))\\s+'
const spaced = (x: string): string => x.normalize('NFC').trim().replace(/\s+/g, ' ')

// Was von einem Namen im Text steht: der ganze Name, „Frau <Nachname>“ oder „Liebe <Vorname>“. Ein Nachname allein nur, wenn
// der Mieter so heißt: „der Koch“ und „im Sommer“ sind keine Mieter.
function partIn(text: string, tenantName: string): string | null {
  const full = spaced(tenantName)
  if (full.length < 3) return null
  if (new RegExp(`${START}${word(full)}`, 'u').test(text)) return full
  for (const person of full.split(/\s*[,;&+/]\s*|\s+(?:und|u\.)\s+/).filter((p) => p.length >= 2)) {
    const parts = person.split(' ')
    const [first = '', last = ''] = [parts[0], parts.at(-1)]
    if (parts.length > 1 && new RegExp(`${START}${word(person)}`, 'u').test(text)) return person
    if (new RegExp(`${START}${TITLE}${word(last)}`, 'u').test(text)) return last
    if (new RegExp(`${START}${GREETING}${word(first)}`, 'u').test(text)) return first
  }
  return null
}

// Die Namen aus dem Bestand, die im Text stehen und die nicht jeder Empfänger trägt. Platzhalter zählen nicht.
export function tenantNamesIn(text: string, tenantNames: readonly string[], recipients: readonly string[] = []): string[] {
  const plain = spaced(text.replace(/\{[^{}]*\}/g, ' '))
  if (plain === '') return []
  const found = tenantNames.flatMap((n) => { const p = partIn(plain, n); return p === null ? [] : [p] })
  const own = (part: string): boolean => recipients.length > 0 && recipients.every((r) => new RegExp(`${START}${word(part)}`, 'u').test(spaced(r)))
  return [...new Set(found)].filter((p) => !own(p))
}

// Ob der Name einer Wohnung einen Mieter nennt, der nicht der Empfänger ist („EG Becker“). Dort steht der Nachname meist allein;
// Teile einer Straße („Robert-Koch-Straße“) zählen nicht.
export function nameInPlace(place: string, tenantNames: readonly string[], recipient: string): boolean {
  const [text, own] = [spaced(place), spaced(recipient)]
  const has = (where: string, part: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}-])${escaped(part)}s?(?![\\p{L}\\p{N}-])`, 'u').test(where)
  return tenantNames.some((n) => spaced(n).split(/\s*[,;&+/]\s*|\s+(?:und|u\.)\s+/).some((person) => {
    const last = person.split(' ').at(-1) ?? ''
    return /\p{L}{3}/u.test(last) && !/^(?:GmbH|mbH|GbR|OHG)$/.test(last) && has(text, last) && !has(own, last)
  }))
}

export const quotedNames = (names: readonly string[]): string => names.map((n) => `„${n}“`).join(', ')
