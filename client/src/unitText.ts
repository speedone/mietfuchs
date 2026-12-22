// Eine Wohnung im Satz oder in einer Auswahl neben Haus und Gerät: „Wohnung EG links“, aber nicht „Wohnung Wohnung 5“.
const SAYS_SO = /^\S*wohnung\b/i
export const unitText = (name: string): string => (SAYS_SO.test(name.trim()) ? name.trim() : `Wohnung ${name}`)
