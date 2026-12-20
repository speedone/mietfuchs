// Was ein Hinweis der Berechnung offen zeigt und was unter „Mehr dazu“ steht (#1014). Seit #1014 liefert die Berechnung
// ihn gegliedert: Befund (`finding`), was zu tun ist (`todo`), Begründung mit Fundstellen (`reason`). Offen stehen Befund
// und „zu tun“, eingeklappt die Begründung; ein Fehler steht ganz offen (#236). Ein Hinweis ohne Teile (abgeschlossen vor
// #1014, oder aus einer Quelle, die noch nicht gliedert) wird wie bisher in Sätze zerlegt (`splitNoticeText`).
import type { Notice } from './types'
import { sentences, splitNoticeText } from '../../shared/noticeText.ts'
import { markedParts, noticePartsProblems } from '../../shared/noticeParts.ts'

// `open`: die Begründung eines Fehlers, offen nach „zu tun“; `more`: die eingeklappte Begründung.
export type NoticeView = { finding: string, todo: string, open: string, more: string }

const joined = (...parts: (string | undefined)[]): string => parts.map((p) => (p ?? '').trim()).filter((p) => p !== '').join(' ')

export function noticeView(n: Pick<Notice, 'text' | 'level' | 'finding' | 'todo' | 'reason'>): NoticeView {
  if (!n.finding) {
    const { visible, more } = splitNoticeText(n.text, n.level)
    return { finding: visible, todo: '', open: '', more }
  }
  const reason = joined(n.reason)
  const error = n.level === 'error'
  return { finding: joined(n.finding), todo: joined(n.todo), open: error ? reason : '', more: error ? '' : reason }
}

// Der gemeinsame Text gleicher Hinweise mehrerer Mieter (noticeGroups.ts): Unter „Mehr dazu“ kommt ein Satz, wenn er in
// der Begründung des Hinweises als ganzer Satz steht (nachgeschlagen, nicht geraten). Ohne Teile wie bisher.
export function commonView(common: string, n: Pick<Notice, 'level' | 'finding' | 'reason'>): { visible: string, more: string } {
  if (!n.finding) return splitNoticeText(common, n.level)
  if (n.level === 'error' || !n.reason) return { visible: common.trim(), more: '' }
  const reason = new Set(sentences(n.reason).map((s) => s.trim()))
  const all = sentences(common)
  const hidden = all.map((s) => s.trim() !== '' && reason.has(s.trim()))
  return {
    visible: all.filter((_, k) => !hidden[k]).join('').trim(),
    more: all.filter((_, k) => hidden[k]).join('').trim(),
  }
}

// Ein Hinweis, den die Oberfläche selbst baut (pageNotices.ts, undistributed.ts), aus seinem Text mit Marken. Unter vitest
// prüft der Wächter des Servers (`noticePartsProblems`) jeden und wirft; im Browser nie. Hier und nicht in
// pageNotices.ts, damit undistributed.ts ihn ohne Ring der Importe nimmt.
export const PAGE_NOTICE_STRICT = import.meta.env.MODE === 'test'

type NoticeHead = Omit<Notice, 'text' | 'finding' | 'todo' | 'reason'>

export function pageNotice(head: NoticeHead, marked: string): Notice {
  if (PAGE_NOTICE_STRICT) {
    const problems = noticePartsProblems(marked)
    if (problems.length > 0) throw new Error(`Hinweis ${head.code} ist nicht richtig gegliedert (#1014): ${problems.join('; ')}`)
  }
  const { text, finding, todo, reason } = markedParts(marked)
  return { ...head, text, finding, ...(todo ? { todo } : {}), ...(reason ? { reason } : {}) }
}
