// Hinweise in Teilen (#1014): Befund, was zu tun ist, Begründung. Die Stellen, die einen Hinweis bauen (calc.ts und
// seine Helfer, invoice.ts, die Seite Abrechnung), schreiben ihren Text wie bisher und setzen an den Satzanfang, ab dem
// ein anderer Teil beginnt, eine Marke (`${TODO}`, `${REASON}`, `${FINDING}`). Der Anfang gehört zum Befund.
// `markedParts` nimmt die Marken heraus: `text` ist der bisherige Text, Wort für Wort und in seiner Reihenfolge; die
// Teile sind dieselben Sätze, nur aufgeteilt. In shared/, weil Server (calc.ts, invoice.ts) und Oberfläche (Hinweise der
// Seite Abrechnung) gleich zerlegen und gleich prüfen.
//
// Die Marken sind Zeichen aus dem privaten Bereich von Unicode; kein Text enthält sie sonst. Über den Bau des Hinweises
// hinaus darf keine Marke wandern (hinweise-gegliedert.test.ts prüft die Ergebnisse darauf).
import { isAction, isCitationSentence, REFERS_BACK, REFERS_BACK_INSIDE, sentences, type TextMarks } from './noticeText.ts'

export const FINDING = '\uE000'
export const TODO = '\uE001'
export const REASON = '\uE002'
// Für die geteilten Texte (shared/), die auch die Oberfläche zeigt: dort ohne Marken (`NO_MARKS`).
export const NOTICE_MARKS: TextMarks = { finding: FINDING, todo: TODO, reason: REASON }
const MARKS = /[\uE000-\uE002]/
const PART_OF: Record<string, NoticePart> = { [FINDING]: 'finding', [TODO]: 'todo', [REASON]: 'reason' }

export type NoticePart = 'finding' | 'todo' | 'reason'
export type NoticeParts = { text: string; finding: string; todo?: string; reason?: string }
// Die Abschnitte zwischen den Marken in der Reihenfolge des Texts.
export type NoticeChunk = { part: NoticePart; text: string }

// Eine Aufforderung mitten im Satz („…; tragen Sie dann …“) oder eine Bitte, wie in `isCitationSentence`.
const INLINE_ACTION = /\b(?:bitte|Bitte)\b|[,;:]\s+[a-zäöü]+(?:en|ern|eln) Sie\b/

// Weiter als `INLINE_ACTION` (Durchsicht #1014): eine Aufforderung nach Satzzeichen auch hinter bis zu drei kleinen
// Wörtern („; diesen Teil erfassen Sie …“) oder groß nach Doppelpunkt oder Strichpunkt („…: Erfassen Sie …“). Ein
// Relativsatz oder eine Frage mit Modalverb („, den Sie …“, „, wollen Sie …“) zählt nicht.
const NOT_IMPERATIVE = '(?!(?:den|denen|wen|ihnen|wollen|können|müssen|dürfen|sollen|möchten|haben|werden)\\b)'
const WIDE_ACTION = new RegExp(`[,;:]\\s+(?:\\S+\\s+){0,3}${NOT_IMPERATIVE}[a-zäöü]+(?:en|ern|eln) Sie\\b|[:;]\\s+${NOT_IMPERATIVE}[A-ZÄÖÜ][a-zäöüß]+(?:en|ern|eln) Sie\\b`, 'u')

// Eine Empfehlung oder „nichts zu tun“ gehört zum Schritt, auch ohne Anrede (Durchsicht #1014).
const RECOMMENDS = /\b(?:empfohlen|empfiehlt|nichts zu tun)\b/
// Ein Weg für den Fall, dass der Vermieter etwas will („Soll Ihr Wortlaut auch hier stehen: Text … anpassen“, Seite
// Abrechnung): ein Schritt, auch ohne „Sie“ (#1014).
const IF_WANTED = /^(?:Soll|Sollen|Wollen|Möchten)\b[^:.]*:\s/
// Die Anrede mit „Ihr“ mitten im Satz („Mietfuchs rechnet mit Ihren Angaben …“) richtet sich an den Vermieter (#1014).
const ADDRESSES = /\s(?:Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)\b/

export const hasMarks = (s: string): boolean => MARKS.test(s)
export const stripMarks = (s: string): string => s.replace(/[\uE000-\uE002]/g, '')

export function noticeChunks(marked: string): NoticeChunk[] {
  const out: NoticeChunk[] = []
  let part: NoticePart = 'finding'
  let start = 0
  for (let i = 0; i < marked.length; i++) {
    const next = PART_OF[marked[i] ?? '']
    if (!next) continue
    if (i > start) out.push({ part, text: marked.slice(start, i) })
    part = next
    start = i + 1
  }
  if (start < marked.length) out.push({ part, text: marked.slice(start) })
  return out
}

const joinPart = (chunks: readonly NoticeChunk[], part: NoticePart): string =>
  chunks.filter((c) => c.part === part).map((c) => c.text.trim()).filter((t) => t !== '').join(' ')

export function markedParts(marked: string): NoticeParts {
  const chunks = noticeChunks(marked)
  const todo = joinPart(chunks, 'todo')
  const reason = joinPart(chunks, 'reason')
  return { text: chunks.map((c) => c.text).join(''), finding: joinPart(chunks, 'finding'), ...(todo ? { todo } : {}), ...(reason ? { reason } : {}) }
}

// Was an der Gliederung eines Hinweises nicht stimmt, als Sätze für die Meldung des Tests; leer: nichts.
// 1. Der Befund ist leer.
// 2. Eine Marke steht nicht an einem Satzanfang (zerteilt einen Satz).
// 3. Im Befund oder in „zu tun“ steht ein Satz, den die frühere Regel als reine Begründung eingeklappt hätte
//    (`isCitationSentence`): Fundstellen gehören in die Begründung. Ausnahme wie in `splitNoticeText`: Der nächste
//    Satz desselben Abschnitts verweist auf ihn zurück („… teilt deshalb …“) und wäre ohne ihn nicht zu verstehen.
// 4. Im Befund steht eine Aufforderung (`isAction`): Sie gehört zu „zu tun“.
// 5. In der Begründung steht ein Satz, den die frühere Regel offen gezeigt hätte (nicht `isCitationSentence`): eine
//    Aufforderung, ein Betrag, eine Prozentzahl, ein Datum, eine Kürzung, eine Folge für Geld oder Pflichten. Eingeklappt
//    wird so nichts, was vor #1014 sichtbar war.
// 6. Ein Abschnitt in Befund oder „zu tun“ beginnt mit einem Rückverweis („Deshalb …“, „Das …“) auf eine Begründung
//    direkt davor; ohne sie ist er nicht zu verstehen.
// 7. In „zu tun“ steht ein Satz, der sich weder an den Vermieter richtet („Sie“, eine Aufforderung) noch an den Satz davor
//    anschließt („Dann …“) noch etwas empfiehlt noch einen Weg nennt, falls er etwas will („Soll …: …“): Er gehört in den
//    Befund.
export function noticePartsProblems(marked: string): string[] {
  const chunks = noticeChunks(marked)
  const parts = markedParts(marked)
  const problems: string[] = []
  if (parts.finding === '') problems.push('der Befund ist leer')
  // Satzanfänge des ganzen Texts (Versatz des ersten Zeichens nach dem Leerraum).
  const starts = new Set<number>()
  let at = 0
  for (const s of sentences(parts.text)) {
    starts.add(at)
    at += s.length
  }
  starts.add(parts.text.length)
  let offset = 0
  chunks.forEach((c, k) => {
    const lead = c.text.length - c.text.trimStart().length
    if (k > 0 && !starts.has(offset) && !starts.has(offset + lead)) {
      problems.push(`Marke mitten im Satz vor „${c.text.trim().slice(0, 40)}“`)
    }
    offset += c.text.length
  })
  for (const c of chunks) {
    const list = sentences(c.text.trim()).map((s) => s.trim()).filter((t) => t !== '')
    list.forEach((t, k) => {
      // Wie in `splitNoticeText`: Verweist der nächste Satz desselben Abschnitts auf ihn zurück, bleibt er bei ihm.
      const next = list[k + 1] ?? ''
      const needed = REFERS_BACK.test(next) || REFERS_BACK_INSIDE.test(next)
      // Eine Fundstelle in einem Satz mit Aufforderung bleibt beim Schritt.
      if (c.part !== 'reason' && !needed && isCitationSentence(t) && !WIDE_ACTION.test(t)) problems.push(`Begründung im Teil ${c.part}: „${t}“`)
      if (c.part === 'finding' && (isAction(t) || /[:;]\s+[A-ZÄÖÜ][a-zäöüß]+(?:en|ern|eln) Sie\b/.test(t))) problems.push(`Aufforderung im Befund: „${t}“`)
      if (c.part === 'todo' && !(isAction(t) || INLINE_ACTION.test(t) || /\bSie\b/.test(t) || REFERS_BACK.test(t) || REFERS_BACK_INSIDE.test(t) || RECOMMENDS.test(t) || IF_WANTED.test(t) || ADDRESSES.test(t))) problems.push(`in „zu tun“, was sich nicht an den Vermieter richtet: „${t}“`)
      if (c.part === 'reason' && (isAction(t) || INLINE_ACTION.test(t) || WIDE_ACTION.test(t) || !isCitationSentence(t))) problems.push(`in der Begründung, was sichtbar bleiben muss: „${t}“`)
    })
  }
  chunks.forEach((c, k) => {
    const before = chunks[k - 1]
    if (c.part === 'reason' || !before || before.part !== 'reason') return
    const first = (sentences(c.text.trim())[0] ?? '').trim()
    if (REFERS_BACK.test(first) || REFERS_BACK_INSIDE.test(first)) problems.push(`Rückverweis auf die Begründung davor: „${first}“`)
  })
  return problems
}
