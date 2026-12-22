// Gespeicherte Ansichten der Berichte (#1147), für Server und Oberfläche: der Name. Er kommt immer vom Nutzer.
export const REPORT_VIEW_NAME_MAX = 80

// „Büro 2“ vor „Büro 10“. Nur für diese Liste: `compareName` bleibt, wie es ist
const VIEW_COLLATOR = new Intl.Collator('de-DE', { numeric: true })
export const compareViewName = (a: string, b: string): number => VIEW_COLLATOR.compare(a, b)

// So wird er gespeichert: ohne Leerzeichen am Rand und ohne doppelte
export const reportViewName = (name: string): string => name.trim().replace(/\s+/g, ' ')
// Steuerzeichen und Zeichen ohne Bild (Nullbreite, Schreibrichtung, Füllzeichen): Zwei Namen sähen sonst gleich aus, oder einer leer.
// Der Verbinder in einem zusammengesetzten Emoji gehört zum Bild.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0\u2800]/u
export const hasInvisible = (name: string): boolean => INVISIBLE.test(name.replace(/(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic})/gu, ''))
// Zwei Namen, die nur in Groß und Klein oder Leerzeichen abweichen, hält in der Liste niemand auseinander
const key = (name: string): string => reportViewName(name).normalize('NFC').toLowerCase()
// Die Ansicht, die schon so heißt, außer der eigenen
export const viewWithName = <V extends { id: string; name: string }>(views: readonly V[], name: string, ownId: string | null): V | undefined =>
  views.find((v) => v.id !== ownId && key(v.name) === key(name))
export const reportViewNameTaken = (taken: string): string => `Eine Ansicht „${taken}“ gibt es schon. Bitte wählen Sie einen anderen Namen.`
export const REPORT_VIEW_NAME_MISSING = 'Bitte geben Sie der Ansicht einen Namen.'
export const REPORT_VIEW_NAME_INVISIBLE = 'Der Name enthält unsichtbare Zeichen, meist aus einer Kopie. Bitte tippen Sie ihn neu ein.'
export const REPORT_VIEW_NAME_LONG = `Der Name ist zu lang (höchstens ${REPORT_VIEW_NAME_MAX} Zeichen).`
