// Gleiche Hinweise je Mieter zu einem Kasten: mit echten Texten der Berechnung, und ohne dass ein Wort verloren geht.
import { expect, test } from 'vitest'
import type { Notice } from './types'
import { groupNotices, memberLine, mergePositions, noticePeople, type NoticeItem } from './noticeGroups'
import { sentences } from '../../shared/noticeText.ts'
import { addressNotice } from './landlord'
import samplesRaw from './testing/noticeSamples.json?raw'

const samples = JSON.parse(samplesRaw) as { code: string, text: string }[]
const sample = (code: string): string => samples.find((x) => x.code === code)?.text ?? expect.fail(`kein Beispiel für ${code}`)

const people = noticePeople([
  { tenancyId: 't1', tenantName: 'Laura Gerber', unitName: 'Whg. 1.01' },
  { tenancyId: 't2', tenantName: 'Lena Jansen', unitName: 'Whg. 1.02' },
  { tenancyId: 't3', tenantName: 'Lea Thalmann', unitName: 'Whg. 1.03' },
  { tenancyId: 't4', tenantName: 'Elias Thalmann', unitName: 'Whg. 1.04' },
])

// Der echte Text zu prepayment.arrears, je Mieter mit eigenem Namen und eigenen Beträgen.
const ARREARS = sample('prepayment.arrears')
// Seit #281 nennt der Text drei Beträge: offen, angerechnet laut Vertrag und den Betrag für „✎ anpassen“.
function arrears(id: string, open: string, prepaid: string, rest: string): Notice {
  const p = people.get(id) ?? expect.fail(`kein Mieter ${id}`)
  expect(ARREARS).toContain('u3 (W3)')
  expect(ARREARS).toContain('140,00 €')
  expect(ARREARS).toContain('800,00 €')
  expect(ARREARS).toContain('660,00 €')
  const text = ARREARS.replace('u3 (W3)', `${p.tenantName} (${p.unitName})`).replace('140,00 €', open).replace('800,00 €', prepaid).replace('660,00 €', rest)
  return { code: 'prepayment.arrears', level: 'warning', title: 'Rückstand im Mietkonto', text, subject: { kind: 'rentLedger', id }, terms: ['prepayment'] }
}

const FOUR = [
  arrears('t1', '374,80 €', '3.672,00 €', '3.297,20 €'),
  arrears('t2', '408,00 €', '2.892,00 €', '2.484,00 €'),
  arrears('t3', '180,00 €', '2.628,00 €', '2.448,00 €'),
  arrears('t4', '200,00 €', '3.000,00 €', '2.800,00 €'),
]

// Was ein Kasten zeigt, ergibt je Mieter wieder seinen ganzen Text: die gemeinsamen Sätze an ihrer Stelle, die eigenen
// an ihrer. Geprüft, indem die Sätze beider Teile im Original wiedergefunden werden und zusammen alle sind.
function expectLossless(items: NoticeItem[], input: readonly Notice[]) {
  const shown = items.flatMap((it) => it.kind === 'single' ? [it.notice] : it.members.map((m) => m.notice))
  expect(new Set(shown)).toEqual(new Set(input))
  for (const it of items) {
    if (it.kind !== 'group') continue
    for (const m of it.members) {
      const all = sentences(m.notice.text).map((s) => s.trim())
      const parts = [...sentences(it.common), ...sentences(m.own)].map((s) => s.trim()).filter(Boolean)
      expect([...parts].sort()).toEqual([...all].sort())
    }
  }
}

test('vier Mieter mit Rückstand: ein Kasten, gemeinsamer Text einmal, je Mieter Name und beide Beträge', () => {
  const items = groupNotices(FOUR, people)
  expect(items).toHaveLength(1)
  const g = items[0]
  if (g?.kind !== 'group') return expect.fail('kein Kasten')
  expect(g.notice.title).toBe('Rückstand im Mietkonto')
  expect(g.members.map((m) => m.name)).toEqual(['Laura Gerber (Whg. 1.01)', 'Lena Jansen (Whg. 1.02)', 'Lea Thalmann (Whg. 1.03)', 'Elias Thalmann (Whg. 1.04)'])
  expect(g.members[0]?.own).toContain('374,80 €')
  expect(g.members[0]?.own).toContain('3.672,00 €')
  expect(g.members[3]?.own).toContain('200,00 €')
  expect(g.members[3]?.own).toContain('3.000,00 €')
  // Kein Name und kein Betrag eines Mieters im gemeinsamen Text
  expect(g.common).not.toMatch(/€|Gerber|Jansen|Thalmann/)
  expect(g.common).toContain('tragen Sie die Zahlung im Mietkonto nach')
  expectLossless(items, FOUR)
})

test('Anschrift nach dem Auszug (Prüfung der Seite): drei Mieter in einem Kasten', () => {
  const list: Notice[] = ['t2', 't3', 't4'].map((id) => {
    const p = people.get(id) ?? expect.fail(id)
    const a = addressNotice('former', p.tenantName, p.unitName)
    return { code: 'page.address', level: 'warning', title: a.title, text: a.text, subject: { kind: 'tenancy', id } }
  })
  const items = groupNotices(list, people)
  expect(items.map((i) => i.kind)).toEqual(['group'])
  expectLossless(items, list)
})

test('der Kasten steht an der Stelle des ersten Hinweises, andere bleiben in ihrer Reihenfolge', () => {
  const other: Notice = { code: 'allocation.other-unanswered', level: 'warning', title: 'Sonstige Betriebskosten', text: sample('allocation.other-unanswered'), subject: { kind: 'costItem', id: 'c1' } }
  const [a, b, c, d] = FOUR
  if (!a || !b || !c || !d) return expect.fail('vier Hinweise')
  const items = groupNotices([other, a, b, other, c, d], people)
  expect(items.map((i) => i.kind)).toEqual(['single', 'group', 'single'])
  expect(items[1]?.kind === 'group' && items[1].members).toHaveLength(4)
})

test('was nicht sicher dasselbe sagt, bleibt einzeln', () => {
  const [a, b] = FOUR
  if (!a || !b) return expect.fail('zwei Hinweise')
  const single = (list: Notice[]) => groupNotices(list, people).map((i) => i.kind)
  // Ein Hinweis allein
  expect(single([a])).toEqual(['single'])
  // anderer Titel, andere Stufe, anderer Code
  expect(single([a, { ...b, title: 'Anders' }])).toEqual(['single', 'single'])
  expect(single([a, { ...b, level: 'hint' }])).toEqual(['single', 'single'])
  expect(single([a, { ...b, code: 'x' }])).toEqual(['single', 'single'])
  // Bezug kein Mietverhältnis, unbekanntes Mietverhältnis, ohne Bezug
  expect(single([{ ...a, subject: { kind: 'costItem', id: 't1' } }, { ...b, subject: { kind: 'costItem', id: 't2' } }])).toEqual(['single', 'single'])
  expect(single([a, { ...b, subject: { kind: 'rentLedger', id: 'fremd' } }])).toEqual(['single', 'single'])
  const { subject: _s, ...noSubject } = b
  expect(single([a, noSubject])).toEqual(['single', 'single'])
  // derselbe Mieter zweimal
  expect(single([a, { ...a }])).toEqual(['single', 'single'])
  // Der Text nennt den Mieter nicht
  expect(single([a, { ...b, text: b.text.replace('Lena Jansen', 'jemand') }])).toEqual(['single', 'single'])
  // Ein Wort außer Name und Zahl ist anders
  expect(single([a, { ...b, text: b.text.replace('nicht gezahlt', 'zu viel gezahlt') }])).toEqual(['single', 'single'])
  // Kein Satz ist bei allen gleich
  const one = (id: string, name: string): Notice => ({ code: 'c', level: 'warning', title: 'T', text: `${name} schuldet 5,00 €.`, subject: { kind: 'tenancy', id } })
  expect(single([one('t1', 'Laura Gerber'), one('t2', 'Lena Jansen')])).toEqual(['single', 'single'])
})

test('jeder echte Text eines Codes, je Mieter eingesetzt, verliert beim Zusammenfassen nichts', () => {
  // Alle Beispiele, die einen Mieter des Beispiels als „Mieter …“ nennen, für zwei Mieter: entweder einzeln oder verlustfrei.
  for (const s of samples) {
    const name = /Mieter ([\w-]+)/.exec(s.text)?.[1]
    if (!name) continue
    const list: Notice[] = ['t1', 't2'].map((id) => ({
      code: s.code, level: 'warning', title: s.code, text: s.text.split(name).join(people.get(id)?.tenantName ?? ''), subject: { kind: 'tenancy', id },
    }))
    expectLossless(groupNotices(list, people), list)
  }
})

// Durchsicht M1: Zahlen zwei Mieter dieselbe Vorauszahlung, lautet der Satz mit dem Betrag bei beiden gleich. Er gehört
// trotzdem zum Mieter, sonst stünde unter der Liste ein Betrag ohne Mieter.
test('ein Satz mit Betrag bleibt beim Mieter, auch wenn er bei allen gleich lautet', () => {
  const two = [arrears('t1', '374,80 €', '5,00 €', '0,00 €'), arrears('t2', '408,00 €', '5,00 €', '0,00 €')]
  const g = groupNotices(two, people)[0]
  if (g?.kind !== 'group') return expect.fail('kein Kasten')
  expect(g.common).not.toContain('€')
  for (const m of g.members) expect(m.own).toContain('(5,00 €)')
  expectLossless([g], two)
  // Ohne einen gemeinsamen Satz ohne Betrag gibt es keinen Kasten
  const bare = (id: string, name: string): Notice => ({ code: 'c', level: 'warning', title: 'T', text: `${name} schuldet etwas. Am 01.02.2025 fällig.`, subject: { kind: 'tenancy', id } })
  expect(groupNotices([bare('t1', 'Laura Gerber'), bare('t2', 'Lena Jansen')], people).map((i) => i.kind)).toEqual(['single', 'single'])
})

// Durchsicht K1: Texte wie prepayment.partial-month beginnen mit „Name (Wohnung):“; die Zeile nennt den Namen dann einmal.
test('beginnt der eigene Text mit dem Namen, steht er nicht doppelt da', () => {
  const text = sample('prepayment.partial-month')
  expect(text.startsWith('M0 (EG): ')).toBe(true)
  const two: Notice[] = (['t1', 't2'] as const).map((id) => {
    const p = people.get(id) ?? expect.fail(id)
    return { code: 'prepayment.partial-month', level: 'warning', title: 'Anteiliger Monat', text: text.replace('M0 (EG)', `${p.tenantName} (${p.unitName})`), subject: { kind: 'tenancy', id } }
  })
  const g = groupNotices(two, people)[0]
  if (g?.kind !== 'group') return expect.fail('kein Kasten')
  const m = g.members[0] ?? expect.fail('kein Mieter')
  const line = memberLine(m)
  expect(line.label).toBe('Laura Gerber (Whg. 1.01)')
  expect(line.rest.startsWith(': ')).toBe(true)
  expect(`${line.label}${line.rest}`).toBe(m.own)
  // Sonst Beschriftung, Doppelpunkt, eigener Text
  expect(memberLine({ name: 'A (EG)', label: 'A (EG)', own: 'Im Mietkonto von A (EG) fehlt etwas.' })).toEqual({ label: 'A (EG)', rest: ': Im Mietkonto von A (EG) fehlt etwas.' })
})

// Durchsicht K4: Zwei Mietverhältnisse mit gleichem Namen in derselben Wohnung (Auszug und Wiedereinzug) unterscheidet
// die Beschriftung am Zeitraum; sonst bleibt sie kurz.
test('gleicher Name und gleiche Wohnung: die Beschriftung nennt den Zeitraum, nur dann', () => {
  const twins = noticePeople([
    { tenancyId: 'a', tenantName: 'Laura Gerber', unitName: 'Whg. 1.01', periodStart: '2025-01-01', periodEnd: '2025-03-31' },
    { tenancyId: 'b', tenantName: 'Laura Gerber', unitName: 'Whg. 1.01', periodStart: '2025-07-01', periodEnd: '2025-12-31' },
    { tenancyId: 'c', tenantName: 'Lena Jansen', unitName: 'Whg. 1.02', periodStart: '2025-01-01', periodEnd: '2025-12-31' },
  ])
  const make = (id: string, open: string): Notice => ({ ...arrears('t1', open, '1,00 €', '0,00 €'), subject: { kind: 'rentLedger', id }, text: arrears('t1', open, '1,00 €', '0,00 €').text.replace('Laura Gerber (Whg. 1.01)', id === 'c' ? 'Lena Jansen (Whg. 1.02)' : 'Laura Gerber (Whg. 1.01)') })
  const g = groupNotices([make('a', '10,00 €'), make('b', '20,00 €'), make('c', '30,00 €')], twins)[0]
  if (g?.kind !== 'group') return expect.fail('kein Kasten')
  expect(g.members.map((m) => m.label)).toEqual([
    'Laura Gerber (Whg. 1.01, 01.01.2025 – 31.03.2025)',
    'Laura Gerber (Whg. 1.01, 01.07.2025 – 31.12.2025)',
    'Lena Jansen (Whg. 1.02)',
  ])
})

// #1560: Derselbe Zählerhinweis je Kostenposition
test('gleichlautende Zählerhinweise mehrerer Positionen stehen einmal da und nennen die Positionen; was abweicht, bleibt einzeln', () => {
  const rest = 'Der Zähler „Wasser 1. OG“ (1. OG) hat keine Ablesungen, die den Abrechnungszeitraum decken. Tragen Sie die fehlenden Stände nach.'
  const of = (position: string, over: Partial<Notice> = {}): Notice => ({ code: 'meter.unit-not-read', level: 'warning', title: 'Zähler im Zeitraum nicht abgelesen', text: `„${position}“: ${rest}`, finding: `„${position}“: Der Zähler „Wasser 1. OG“ (1. OG) hat keine Ablesungen, die den Abrechnungszeitraum decken.`, todo: 'Tragen Sie die fehlenden Stände nach.', subject: { kind: 'meter', id: 'm1' }, ...over })
  const merged = mergePositions([of('Frischwasser'), { code: 'x', level: 'hint', title: 'Anderes', text: 'Etwas anderes.' }, of('Abwasser'), of('Gutschrift')])
  expect(merged.map((n) => n.text)).toEqual([`„Frischwasser“, „Abwasser“ und „Gutschrift“: ${rest}`, 'Etwas anderes.'])
  expect(merged[0]?.finding).toBe('„Frischwasser“, „Abwasser“ und „Gutschrift“: Der Zähler „Wasser 1. OG“ (1. OG) hat keine Ablesungen, die den Abrechnungszeitraum decken.')
  expect(merged[0]?.todo).toBe('Tragen Sie die fehlenden Stände nach.')
  // Ein anderer Betrag, ein anderer Zähler, eine andere Stufe oder ein Hinweis ohne Position: nichts wird zusammengefasst
  const amount = (position: string, euro: string): Notice => of(position, { code: 'meter.unit-partial', text: `„${position}“: der Rest bleibt beim Vermieter (${euro}).`, finding: undefined, todo: undefined })
  for (const pair of [[amount('Frischwasser', '66,00 €'), amount('Gutschrift', '8,80 €')], [of('A'), of('B', { subject: { kind: 'meter', id: 'm2' } })], [of('A'), of('B', { level: 'error' })], [of('A'), of('B', { text: rest })], [of('A'), of('B', { todo: 'Etwas anderes.' })]]) {
    expect(mergePositions(pair)).toEqual(pair)
  }
  // Derselbe Betrag an zwei Positionen ist zweimal Geld: Zusammengefasst stünde er nur einmal da
  const same = [amount('Frischwasser', '12,00 €'), amount('Abwasser', '12,00 €')]
  expect(mergePositions(same)).toEqual(same)
  // Der Hinweis zum Rest des Hauptzählers hängt an der Position, behoben wird er nicht dort
  const gap = (position: string, id: string, code = 'meter.main-gap'): Notice => ({ code, level: 'hint', title: 'T', text: `„${position}“: die Wohnungszähler erfassen zusammen nur 60 m³ von 100 m³.`, subject: { kind: 'costItem', id } })
  expect(mergePositions([gap('Frischwasser', 'k1'), gap('Abwasser', 'k2')]).map((n) => n.text)).toEqual(['„Frischwasser“ und „Abwasser“: die Wohnungszähler erfassen zusammen nur 60 m³ von 100 m³.'])
  // Ist die Position selbst zu ändern, braucht jede ihren Knopf
  const own = [gap('Frischwasser', 'k1', 'meter.rest-mixed'), gap('Abwasser', 'k2', 'meter.rest-mixed')]
  expect(mergePositions(own)).toEqual(own)
  // Andere Hinweise fasst die Regel nicht an, auch wenn sie gleich beginnen
  const cost: Notice[] = [{ code: 'cost.x', level: 'hint', title: 'T', text: '„A“: gleich.' }, { code: 'cost.x', level: 'hint', title: 'T', text: '„B“: gleich.' }]
  expect(mergePositions(cost)).toEqual(cost)
  // Über `groupNotices` kommt derselbe Kasten heraus
  expect(groupNotices([of('Frischwasser'), of('Abwasser')], people).map((it) => it.notice.text)).toEqual([`„Frischwasser“ und „Abwasser“: ${rest}`])
})
