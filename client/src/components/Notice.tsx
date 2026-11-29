// Hinweis (#346, Schritt 10; Spezifikation Abschnitt 6, UI-Durchsicht M8): fetter Titel, der Text,
// „Hier beheben →“, und nur die Begründungen aus Fundstellen (Normketten, Urteile, Drucksachen) unter
// „Mehr dazu“. Folgen, Kürzungen, Beträge, Daten und Aufforderungen bleiben immer sichtbar (Durchsicht
// M1, M2), ein Fehler ganz (#236). Die Stufe steht nicht nur in der Farbe, sondern auch als Zeichen und
// als Wort; das Wort liest ein Vorleser mit („Warnung: …“).
//
// `NoticeBox` setzt die Teile zusammen, `CalcNotice` macht das aus einem Hinweis der Berechnung
// (`Notice` aus shared/types.ts): dessen Text wird nur in Sätze zerlegt (noticeText.ts), der Wortlaut
// bleibt. „Mehr dazu“ ist eingeklappt, wird aber immer mitgedruckt, denn was am Bildschirm aufklappbar
// ist, muss auf dem Papier vollständig stehen.
import { Fragment, useId, useState, type ReactNode } from 'react'
import type { Notice, NoticeLevel } from '../types'
import { NOTICE_LEVEL_LABELS, noticeClass } from '../notices'
import { splitHintText, splitNoticeText } from '../noticeText'
import { noticeHeadline } from '../settlementOverview'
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

type Fix = { label: string, onClick: () => void }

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
      {action && <div>{context && <span className="text-muted">{context}: </span>}{action}</div>}
      {children}
      {more && (
        <div className="print:block" id={moreId} hidden={!open}>{more}</div>
      )}
      {(fix || more) && (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {fix && (
            <button type="button" className="btn secondary notice-action" aria-describedby={title ? titleId : undefined} onClick={fix.onClick}>{fix.label}</button>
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
// Begriffe stehen offen darunter. `compact` (#765, Hinweise unter der Übersicht der Seite Abrechnung): offen nur, was
// Betrag, Kürzung oder Aufforderung trägt (`splitHintText`), Erklärung und Begriffe hinter „Mehr dazu“, im Druck offen.
export function CalcNotice({ notice, fix, className, compact = false }: { notice: Notice, fix?: Fix | null, className?: string, compact?: boolean }) {
  const { visible, more } = compact ? splitHintText(notice.text) : splitNoticeText(notice.text, notice.level)
  const terms = <NoticeTerms ids={notice.terms ?? []} />
  if (compact) {
    const hidden = more || (notice.terms ?? []).length > 0 ? <>{more && <div>{more}</div>}{terms}</> : null
    return <NoticeBox level={notice.level} title={notice.title || noticeHeadline(notice)} action={visible || undefined} more={hidden} fix={fix} className={className} />
  }
  return (
    <NoticeBox level={notice.level} title={notice.title || undefined} action={visible} more={more || null} fix={fix} className={className}>
      {terms}
    </NoticeBox>
  )
}

function NoticeTerms({ ids }: { ids: readonly NonNullable<Notice['terms']>[number][] }) {
  if (ids.length === 0) return null
  return <div className="notice-terms">Begriffe: {ids.map((t, k) => <Fragment key={t}>{k > 0 && ', '}<Term id={t} /></Fragment>)}</div>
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
export function CalcNoticeGroup({ item, fixOf, compact = false }: { item: Extract<NoticeItem, { kind: 'group' }>, fixOf: (n: Notice) => Fix | null, compact?: boolean }) {
  const { notice, common, members } = item
  // `compact` wie bei `CalcNotice`: Die Zeilen je Mieter (mit ihren Beträgen und Knöpfen) bleiben offen, vom gemeinsamen
  // Text nur, was Betrag, Kürzung oder Aufforderung trägt.
  const { visible, more } = compact ? splitHintText(common) : splitNoticeText(common, notice.level)
  const terms = notice.terms ?? []
  const titleId = useId()
  const hidden = compact ? (more || terms.length > 0 ? <>{more && <div>{more}</div>}<NoticeTerms ids={terms} /></> : null) : more || null
  return (
    <NoticeBox level={notice.level} title={notice.title ? <span id={titleId}>{notice.title}</span> : undefined} more={hidden}>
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
                  <button type="button" className="btn secondary small notice-action print:hidden" aria-describedby={notice.title ? titleId : undefined} onClick={fix.onClick}>
                    {fix.label}{' '}<span className="sr-only">{line.label}</span>
                  </button>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {visible && <div>{visible}</div>}
      {!compact && <NoticeTerms ids={terms} />}
    </NoticeBox>
  )
}
