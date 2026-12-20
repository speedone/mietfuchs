// @vitest-environment jsdom
// Gegliederte Hinweise der Berechnung (#1014): offen Befund und „zu tun“, unter „Mehr dazu“ die Begründung. Ein Hinweis
// ohne Teile (abgeschlossen vor #1014) zeigt genau wie vorher, was `splitNoticeText` aus seinem Text macht.
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { Notice } from './types'
import { commonView, noticeView } from './noticeParts'
import { splitNoticeText } from '../../shared/noticeText.ts'
import { CalcNotice, CalcNoticeGroup } from './components/Notice'
import { groupNotices, noticePeople } from './noticeGroups'
import { isQuietHint } from './settlementOverview'
import samplesRaw from './testing/noticeSamples.json?raw'

afterEach(cleanup)

const samples = JSON.parse(samplesRaw) as { code: string, text: string }[]

const FINDING = '„Kabel“: Die Gebühren sind seit dem 01.07.2024 nicht mehr umlagefähig.'
const TODO = 'Buchen Sie das TV-Signal bitte als „Nicht umlagefähig“.'
const REASON = 'Nach § 2 Nr. 15 BetrKV gilt das.'
const structured = (level: Notice['level'] = 'warning'): Notice => ({
  code: 'tv-signal.ended', level, title: 'Kabelfernsehen', text: `${FINDING} ${REASON} ${TODO}`, finding: FINDING, todo: TODO, reason: REASON,
})

describe('noticeView', () => {
  test('gegliedert: Befund und zu tun offen, Begründung eingeklappt', () => {
    expect(noticeView(structured())).toEqual({ finding: FINDING, todo: TODO, open: '', more: REASON })
  })
  test('ein Fehler steht ganz offen', () => {
    expect(noticeView(structured('error'))).toEqual({ finding: FINDING, todo: TODO, open: REASON, more: '' })
  })
  test('ohne Teile genau wie bisher, für jeden echten Text', () => {
    for (const s of samples) {
      for (const level of ['warning', 'error'] as const) {
        const old = splitNoticeText(s.text, level)
        expect(noticeView({ text: s.text, level }), s.code).toEqual({ finding: old.visible, todo: '', open: '', more: old.more })
      }
    }
  })
})

describe('CalcNotice', () => {
  test('gegliedert: Befund, zu tun, Begründung unter „Mehr dazu“', () => {
    render(<CalcNotice notice={structured()} />)
    expect(screen.getByText(FINDING)).toBeTruthy()
    expect(screen.getByText(TODO).getAttribute('data-part')).toBe('todo')
    expect(screen.getByText(REASON).hidden).toBe(true)
    expect(screen.getByRole('button', { name: 'Mehr dazu' })).toBeTruthy()
  })
  test('ohne Teile wie bisher: sichtbarer Teil und „Mehr dazu“ aus splitNoticeText', () => {
    const sample = samples.find((s) => splitNoticeText(s.text, 'warning').more !== '') ?? expect.fail('kein Beispiel mit eingeklapptem Teil')
    const old = splitNoticeText(sample.text, 'warning')
    const { container } = render(<CalcNotice notice={{ code: sample.code, level: 'warning', title: 'T', text: sample.text }} />)
    expect(container.textContent).toContain(old.visible)
    expect(screen.getByText(old.more).hidden).toBe(true)
    expect(container.querySelector('[data-part="todo"]')).toBeNull()
  })
})

describe('isQuietHint', () => {
  const hint = (over: Partial<Notice>): Notice => ({ code: 'x', level: 'hint', title: 'T', text: 'Eine Auskunft.', finding: 'Eine Auskunft.', ...over })
  test('gegliedert: still ohne zu tun, laut mit zu tun', () => {
    expect(isQuietHint(hint({}))).toBe(true)
    expect(isQuietHint(hint({ text: 'Eine Auskunft. Prüfen Sie das.', todo: 'Prüfen Sie das.' }))).toBe(false)
  })
  test('gegliedert: eine Zahl hält ihn offen', () => {
    expect(isQuietHint(hint({ text: 'Es fehlen 12,00 €.', finding: 'Es fehlen 12,00 €.' }))).toBe(false)
  })
  test('ohne Teile wie bisher', () => {
    expect(isQuietHint({ code: 'x', level: 'hint', title: 'T', text: 'Eine Auskunft. Prüfen Sie das.' })).toBe(false)
    expect(isQuietHint({ code: 'x', level: 'hint', title: 'T', text: 'Eine Auskunft.' })).toBe(true)
  })
})

describe('gleiche Hinweise mehrerer Mieter', () => {
  const people = noticePeople([{ tenancyId: 't1', tenantName: 'Anna', unitName: 'W1' }, { tenancyId: 't2', tenantName: 'Ben', unitName: 'W2' }])
  const reason = 'Nach § 556 Abs. 3 BGB gilt das.'
  const todo = 'Prüfen Sie das Mietkonto.'
  const one = (id: string, name: string, unit: string): Notice => {
    const finding = `${name} (${unit}): Im Mietkonto fehlt eine Zahlung.`
    return { code: 'prepayment.arrears', level: 'warning', title: 'Rückstand', text: `${finding} ${reason} ${todo}`, finding, todo, reason, subject: { kind: 'rentLedger', id } }
  }
  test('der gemeinsame Text: Begründung nach der Begründung des Hinweises eingeklappt', () => {
    const items = groupNotices([one('t1', 'Anna', 'W1'), one('t2', 'Ben', 'W2')], people)
    const group = items[0]
    if (group?.kind !== 'group') return expect.fail('keine Gruppe')
    expect(commonView(group.common, group.notice)).toEqual({ visible: todo, more: reason })
    render(<CalcNoticeGroup item={group} fixOf={() => null} />)
    expect(screen.getByText(reason).hidden).toBe(true)
    expect(screen.getByText(todo)).toBeTruthy()
  })
  test('ohne Teile wie bisher', () => {
    expect(commonView(`${reason} ${todo}`, { level: 'warning' })).toEqual(splitNoticeText(`${reason} ${todo}`, 'warning'))
  })  // Durchsicht: Eingeklappt wird nur ein ganzer Satz der Begründung, kein Satz, der zufällig in einem ihrer Sätze steckt.
  test('ein kurzer Satz, der in einem Satz der Begründung steckt, bleibt sichtbar', () => {
    expect(commonView('Es gilt.', { level: 'warning', finding: 'Es gilt.', reason: 'Nur so gilt es (BGH VIII ZR 1/20). Es gilt. Nicht.' }).more).toBe('Es gilt.')
    expect(commonView('Es gilt.', { level: 'warning', finding: 'Es gilt.', reason: 'Wie oft Es gilt. steht (BGH VIII ZR 1/20).' })).toEqual({ visible: 'Es gilt.', more: '' })
  })
})
