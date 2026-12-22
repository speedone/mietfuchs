// Gespeicherte Ansichten der Berichte (#1147), für Server und Oberfläche: der Name. Er kommt immer vom Nutzer.
export const REPORT_VIEW_NAME_MAX = 80

// So wird er gespeichert: ohne Leerzeichen am Rand und ohne doppelte
export const reportViewName = (name: string): string => name.trim().replace(/\s+/g, ' ')
// Zwei Namen, die nur in Groß und Klein oder Leerzeichen abweichen, hält in der Liste niemand auseinander
const key = (name: string): string => reportViewName(name).normalize('NFC').toLowerCase()
// Die Ansicht, die schon so heißt, außer der eigenen
export const viewWithName = <V extends { id: string; name: string }>(views: readonly V[], name: string, ownId: string | null): V | undefined =>
  views.find((v) => v.id !== ownId && key(v.name) === key(name))
export const reportViewNameTaken = (taken: string): string => `Eine Ansicht „${taken}“ gibt es schon. Bitte wählen Sie einen anderen Namen.`
export const REPORT_VIEW_NAME_MISSING = 'Bitte geben Sie der Ansicht einen Namen.'
export const REPORT_VIEW_NAME_LONG = `Der Name ist zu lang (höchstens ${REPORT_VIEW_NAME_MAX} Zeichen).`
