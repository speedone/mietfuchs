// Hinweis (#346, Schritt 10; Spezifikation Abschnitt 6, UI-Durchsicht M8): fetter Titel, der Text,
// „Hier beheben →“, und nur die Begründungen aus Fundstellen (Normketten, Urteile, Drucksachen) unter
// „Mehr dazu“. Folgen, Kürzungen, Beträge, Daten und Aufforderungen bleiben immer sichtbar (Durchsicht
// M1, M2), ein Fehler ganz (#236). Die Stufe steht nicht nur in der Farbe, sondern auch als Zeichen und
// als Wort; das Wort liest ein Vorleser mit („Warnung: …“).
//
// `NoticeBox` setzt die Teile zusammen, `CalcNotice` macht das aus einem Hinweis der Berechnung
// (`Notice` aus shared/types.ts): Seit #1014 liefert die Berechnung Befund, „zu tun“ und Begründung selbst
// (noticeParts.ts); ein Hinweis ohne Teile wird wie bisher nur in Sätze zerlegt (shared/noticeText.ts), der Wortlaut
// bleibt. „Mehr dazu“ ist eingeklappt, wird aber immer mitgedruckt, denn was am Bildschirm aufklappbar
// ist, muss auf dem Papier vollständig stehen.
import { Fragment, useId, useState, type ReactNode } from 'react'
import type { Notice, NoticeLevel } from '../types'
import { NOTICE_LEVEL_LABELS, noticeClass } from '../notices'
import { splitNoticeText } from '../../../shared/noticeText.ts'
import { commonView, noticeView } from '../noticeParts'
import { memberLine, type NoticeItem } from '../noticeGroups'
import Term from './Term'
import DisclosureButton from './DisclosureButton'

// Zeichen je Stufe, mit U+FE0E als Text und nicht als buntes Emoji.
export const NOTICE_SYMBOLS: Record<NoticeLevel, string> = {
  error: '✖︎',
  warning: '⚠︎',
  hint: 'ℹ︎',
  info: 'ℹ︎',
}

type Fix = { label: string, onClick: () => void, disabled?: boolean }

export function NoticeBox({ level, title, context, action, children, more, fix, className }: {
  level: NoticeLevel
  title?: ReactNode
  // Wovon die Rede ist, vor dem Satz („Heizanlage „Gas“, Heizperiode 2025:“)
  context?: ReactNode
  // Der eine Satz, was zu tun ist
  action?: ReactNode
  // Was sichtbar dazugehört, etwa eine Liste der betroffenen Positionen
  children?: ReactNode
  more?: ReactNode
  fix?: Fix | null
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const moreId = useId()
  const titleId = useId()
  return (
    <div className={`${noticeClass(level)} notice-item${className ? ` ${className}` : ''}`}>
      <div className="notice-head flex items-baseline gap-2">
        <span aria-hidden="true">{NOTICE_SYMBOLS[level]}</span>
        <span className="notice-level">{NOTICE_LEVEL_LABELS[level]}<span className="sr-only">:</span></span>
        {title && <strong id={titleId}>{title}</strong>}
      </div>
      {action && <div className="wrap-anywhere">{context && <span className="text-muted">{context}: </span>}{action}</div>}
      {children}
      {more && (
        <div className="print:block" id={moreId} hidden={!open}>{more}</div>
      )}
      {(fix || more) && (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {fix && (
            <button type="button" className="btn secondary notice-action" aria-describedby={title ? titleId : undefined} disabled={fix.disabled} onClick={fix.onClick}>{fix.label}</button>
          )}
          {more && (
            <DisclosureButton open={open} onToggle={() => setOpen((o) => !o)} closedLabel="Mehr dazu" openLabel="Weniger" controls={moreId} describedBy={title ? titleId : undefined} className="btn ghost notice-action" />
          )}
        </div>
      )}
    </div>
  )
}

// Ein fertiger Text einer Seite (etwa aus taxView.ts), zerlegt wie ein Hinweis der Berechnung.
export function TextNotice({ level, title, text, className }: { level: NoticeLevel, title?: ReactNode, text: string, className?: string }) {
  const { visible, more } = splitNoticeText(text, level)
  return <NoticeBox level={level} title={title} action={visible} more={more || null} className={className} />
}

// Ein Hinweis der Berechnung. Ohne Titel (abgeschlossen vor #112) trägt die Stufe allein den Kopf. Die
// Begriffe stehen offen darunter.
// Seit #1014 gegliedert: offen Befund und „zu tun“ (je ein Absatz), unter „Mehr dazu“ die Begründung (noticeParts.ts).
export function CalcNotice({ notice, fix, className }: { notice: Notice, fix?: Fix | null, className?: string }) {
  const { finding, todo, open, more } = noticeView(notice)
  const terms = notice.terms ?? []
  return (
    <NoticeBox level={notice.level} title={notice.title || undefined} action={finding} more={more || null} fix={fix} className={className}>
      {todo && <div data-part="todo">{todo}</div>}
      {open && <div>{open}</div>}
      {terms.length > 0 && (
        <div className="notice-terms">Begriffe: {terms.map((t, k) => <Fragment key={t}>{k > 0 && ', '}<Term id={t} /></Fragment>)}</div>
      )}
    </NoticeBox>
  )
}

// Ein Hinweis ganz offen, wo nichts eingeklappt wird (Rückfrage beim Abschließen, Rechnung noch nicht ausgestellt). Seit
// #1014 gegliedert: Befund, „zu tun“ und Begründung je ein Absatz in dieser Folge, wie `CalcNotice` sie zeigt; ohne Teile
// der Text wie bisher.
export function OpenNotice({ notice }: { notice: Pick<Notice, 'text' | 'finding' | 'todo' | 'reason'> }) {
  if (!notice.finding) return <div>{notice.text}</div>
  return (
    <>
      <div data-part="finding">{notice.finding}</div>
      {notice.todo && <div data-part="todo">{notice.todo}</div>}
      {notice.reason && <div data-part="reason">{notice.reason}</div>}
    </>
  )
}

// Mehrere Hinweise einer Stufe zusammengefasst in einer aufklappbaren Zeile („3 Hinweise (…)“), darin die Hinweise.
export function NoticeGroup({ level, summary, children }: { level: NoticeLevel, summary: ReactNode, children: ReactNode }) {
  return (
    <details className={`${noticeClass(level)} notice-item`}>
      <summary><span aria-hidden="true">{NOTICE_SYMBOLS[level]}</span> {summary}</summary>
      <div className="notice-list">{children}</div>
    </details>
  )
}

// Gleiche Hinweise mehrerer Mieter in einem Kasten (noticeGroups.ts): Titel, die Betroffenen mit ihren eigenen Sätzen
// (Name, Betrag) und je einem „Hier beheben →“, darunter der gemeinsame Text, zerlegt wie bei `CalcNotice`. Ein Fehler
// steht auch hier ganz offen.
export function CalcNoticeGroup({ item, fixOf }: { item: Extract<NoticeItem, { kind: 'group' }>, fixOf: (n: Notice) => Fix | null }) {
  const { notice, common, members } = item
  const { visible, more } = commonView(common, notice)
  const terms = notice.terms ?? []
  const titleId = useId()
  return (
    <NoticeBox level={notice.level} title={notice.title ? <span id={titleId}>{notice.title}</span> : undefined} more={more || null}>
      <div>{`Betrifft ${members.length} Mietverhältnisse:`}</div>
      <ul className="my-1 grid gap-1 pl-5">
        {members.map((m, k) => {
          const fix = fixOf(m.notice)
          // Steht der Name schon am Anfang der eigenen Sätze, nur einmal (Durchsicht K1).
          const line = memberLine(m)
          return (
            <li key={m.notice.subject?.id ?? k}>
              <strong>{line.label}</strong>{line.rest}
              {fix && (
                <>
                  {' '}
                  {/* Gleich lautende Knöpfe unterscheidet der Name im Knopf (für Vorleser), der Titel beschreibt sie wie bei
                      `NoticeBox` (Durchsicht K2). */}
                  <button type="button" className="btn secondary small notice-action print:hidden" aria-describedby={notice.title ? titleId : undefined} disabled={fix.disabled} onClick={fix.onClick}>
                    {fix.label}{' '}<span className="sr-only">{line.label}</span>
                  </button>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {visible && <div>{visible}</div>}
      {terms.length > 0 && (
        <div className="notice-terms">Begriffe: {terms.map((t, k) => <Fragment key={t}>{k > 0 && ', '}<Term id={t} /></Fragment>)}</div>
      )}
    </NoticeBox>
  )
}
