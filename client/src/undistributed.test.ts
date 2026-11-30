// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt (undistributed.ts). Was nicht verteilt ist,
// mit Betrag und den betroffenen Mietverhältnissen, sagt die Berechnung (`undistributed`, Durchsicht A6).
import { expect, test } from 'vitest'
import type { Notice, Settlement, UndistributedItem } from './types'
import { undistributedOf, undistributedSentence } from './undistributed'

const plain = (s: string) => s.replace(/[  ]/g, ' ')
const FEHLER: Notice = { code: 'heating.hca-factor-missing', level: 'error', title: 'Skala oder Bewertungsfaktor fehlt', text: 'Heizanlage, Heizperiode 2025: …', subject: { kind: 'heatingPlant', id: 'hp' } }
const ANDERER: Notice = { code: 'tenancy.overlap', level: 'error', title: 'Mietverhältnisse überschneiden sich', text: 'EG: zugleich.' }
const item = (costItemId: string, description: string, cents: number, tenancyIds = ['t-eg', 't-og'], codes = ['heating.hca-factor-missing']): UndistributedItem => ({ costItemId, description, cents, codes, tenancyIds })
// Der Stand aus dem Lauf: Heizöl, Wartung und Ablesung samt Vorrat nicht verteilt, weil der Bewertungsfaktor fehlt.
const blocked = (over: Partial<Pick<Settlement, 'undistributed' | 'notices' | 'closed'>> = {}): Pick<Settlement, 'undistributed' | 'notices' | 'warnings' | 'closed'> => ({
  undistributed: [
    item('oel', 'Heizöl', 300000), item('wartung', 'Wartung', 30000), item('ablesung', 'Ablesung', 12000),
    item('stock:hp:2025-01:in', 'Heizöl aus dem Vorrat', 180000), item('stock:hp:2025-01:out', 'Heizöl im Vorrat', -150000),
  ],
  notices: [FEHLER, ANDERER], warnings: [], closed: null, ...over,
})

test('Nicht verteilt: Summe der Positionen, die die Berechnung nennt, samt Vorrat; nur die Fehler dieser Positionen', () => {
  const u = undistributedOf(blocked()) ?? expect.fail('nichts erkannt')
  expect(u.cents).toBe(372000)
  expect(u.items).toEqual(['Heizöl', 'Wartung', 'Ablesung'])
  expect(u.errors).toEqual([FEHLER])
  expect(plain(undistributedSentence(u))).toBe('Wegen dieser Fehler sind Kosten von 3.720,00 € nicht auf die Mieter verteilt („Heizöl“, „Wartung“, „Ablesung“). Sie stehen beim Vermieter, und das Ergebnis der betroffenen Mieter ist um diesen Teil zu günstig.')
})

test('Nicht verteilt: ohne Angabe der Berechnung (keine solchen Fehler, älterer Stand) oder abgeschlossen nichts', () => {
  expect(undistributedOf(blocked({ undistributed: undefined }))).toBeNull()
  expect(undistributedOf(blocked({ closed: { closedAt: '2026-01-10T00:00:00Z', sentAt: null } }))).toBeNull()
})

// Durchsicht A6: Ein Fehler an einer Position, die nur das EG trägt, macht nur das EG vorläufig.
test('Nicht verteilt je Mieter: nur, wen die Position beteiligt hätte', () => {
  const nurEg = blocked({ undistributed: [item('eg', 'Nur EG', 50000, ['t-eg'], ['amounts.exceed'])] })
  expect(undistributedOf(nurEg, 't-eg')?.cents).toBe(50000)
  expect(undistributedOf(nurEg, 't-og')).toBeNull()
  expect(undistributedOf(nurEg)?.cents).toBe(50000)
})

test('Nicht verteilt: mehr als drei Positionen werden gezählt', () => {
  const many = blocked()
  many.undistributed = [...(many.undistributed ?? []), item('a', 'A', 100), item('b', 'B', 100)]
  expect(undistributedSentence(undistributedOf(many) ?? expect.fail('nichts erkannt'))).toContain('(„Heizöl“, „Wartung“, „Ablesung“ und 2 weitere)')
})

// Rechtliche Ergänzung (#762): Der vorläufige Stand nennt die Abrechnungsfrist mit Datum und was nach ihr gilt, belegt und
// nur so weit, wie die Fundstellen tragen (kein Wort dazu, ob fehlende eigene Angaben „zu vertreten“ sind).
test('Nicht verteilt: Satz zur Abrechnungsfrist mit dem Fristende, belegt', async () => {
  const { undistributedDeadlineSentence } = await import('./undistributed')
  const u = undistributedOf({ ...blocked(), deadline: '2026-12-31' }) ?? expect.fail('nichts erkannt')
  expect(u.deadline).toBe('2026-12-31')
  expect(plain(undistributedDeadlineSentence(u) ?? '')).toBe(
    'Die Abrechnung muss den Mietern bis zum 31.12.2026 zugehen (§ 556 Abs. 3 Satz 2 BGB). ' +
    'Was bis dahin nicht abgerechnet ist, können Sie danach in der Regel nicht mehr nachfordern, denn eine spätere Berichtigung darf das Ergebnis der rechtzeitig zugegangenen Abrechnung nicht übersteigen (BGH, Urteil vom 12.12.2007, VIII ZR 190/06, Rn. 13). ' +
    'Ausgenommen ist eine Verspätung, die Sie nicht zu vertreten haben (§ 556 Abs. 3 Satz 3 BGB); dann fordern Sie in der Regel binnen drei Monaten nach Wegfall des Hindernisses nach (BGH, Urteil vom 05.07.2006, VIII ZR 220/05, Rn. 19).')
  // Ohne Frist (älterer Stand, Testattrappe) kein Satz.
  expect(undistributedDeadlineSentence(undistributedOf(blocked()) ?? expect.fail('nichts erkannt'))).toBeNull()
})

// Rechtliche Ergänzung (#762): „Zu prüfen“ nennt beim vorläufigen Stand die Frist als eigenen Hinweis der Seite.
test('Nicht verteilt: Hinweis der Seite mit Betrag und Fristende', async () => {
  const { undistributedDeadlineNotice } = await import('./undistributed')
  const u = undistributedOf({ ...blocked(), deadline: '2026-12-31' }) ?? expect.fail('nichts erkannt')
  const n = undistributedDeadlineNotice(u) ?? expect.fail('kein Hinweis')
  expect([n.code, n.level, n.title]).toEqual(['page.undistributed-deadline', 'warning', 'Abrechnungsfrist und nicht verteilte Kosten'])
  expect(plain(n.text)).toMatch(/^Kosten von 3\.720,00 € \(„Heizöl“, „Wartung“, „Ablesung“\) sind noch nicht auf die Mieter verteilt\. Die Abrechnung muss den Mietern bis zum 31\.12\.2026 zugehen/)
  expect(undistributedDeadlineNotice(undistributedOf(blocked()) ?? expect.fail('nichts erkannt'))).toBeNull()
})
