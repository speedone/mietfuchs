// #790: Wahl zwischen gezahlten und vereinbarten Vorauszahlungen beim Abschließen (prepaymentChoice.ts, fuelClose.ts).
import { expect, test } from 'vitest'
import { ApiError } from './api'
import { closeWithQuestions } from './fuelClose'
import { prepaymentChoiceQuestion } from './prepaymentChoice'
import type { PrepaymentArrear } from './types'

const ERIKA: PrepaymentArrear = { tenancyId: 't1', tenantName: 'Erika Muster', unitName: 'EG', agreedCents: 120000, paidCents: 110000, openCents: 10000 }
const plain = (s: string) => s.replace(/[  ]/g, ' ')

test('Die Rückfrage nennt beide Beträge, die Fundstellen und die Folge jeder Wahl', () => {
  const q = prepaymentChoiceQuestion(ERIKA, '2025')
  expect(q.title).toBe('Vorauszahlungen von Erika Muster nicht ganz gezahlt')
  const m = plain(q.message)
  expect(m).toContain('vereinbart 1.200,00 €, gezahlt 1.100,00 €, offen 100,00 €')
  expect(m).toContain('BGH, 18.05.2011, VIII ZR 240/10, Rn. 16')
  expect(m).toContain('BGH, 16.06.2010, VIII ZR 258/09, Rn. 22')
  expect(m).toContain('fehlen die 100,00 € in der Abrechnung')
  expect([q.confirmLabel, q.alternativeLabel ?? '', q.cancelLabel].map(plain)).toEqual(['Gezahlte ansetzen (1.100,00 €)', 'Bei vereinbarten bleiben (1.200,00 €)', 'Nicht abschließen'])
})

test('Mieter mit Rechnung: nur „Gezahlte ansetzen“, mit Begründung (Integrationsdurchsicht Geld S1-10, M2)', () => {
  const q = prepaymentChoiceQuestion({ ...ERIKA, vatInvoice: true }, '2025')
  expect(q.alternativeLabel).toBeUndefined()
  const m = plain(q.message)
  expect(m).toContain('vereinbart 1.200,00 €, gezahlt 1.100,00 €, offen 100,00 €')
  expect(m).toContain('Rechnung mit Umsatzsteuer')
  expect(m).toContain('§ 14 Abs. 5 Satz 2 UStG')
  expect(m).not.toContain('Bleiben Sie bei den vereinbarten')
  expect([q.confirmLabel, q.cancelLabel].map(plain)).toEqual(['Gezahlte ansetzen (1.100,00 €)', 'Nicht abschließen'])
})

const asked409 = (data: Record<string, unknown>) => new ApiError('Rückfrage', 409, data)

test('Fragt der Server nach den Vorauszahlungen, schickt der Abschluss die Wahl mit der Marke', async () => {
  const bodies: Record<string, unknown>[] = []
  const post = async (body: Record<string, unknown>) => {
    bodies.push(body)
    if (bodies.length === 1) throw asked409({ prepaymentArrears: [ERIKA], prepaymentToken: 'm1' })
    return { ok: true }
  }
  const closed = await closeWithQuestions(post, async () => 'despite', async (list) => Object.fromEntries(list.map((a) => [a.tenancyId, 'paid' as const])))
  expect(closed).toBe(true)
  expect(bodies[1]).toEqual({ prepaymentChoice: { token: 'm1', choices: { t1: 'paid' } } })
})

test('Ohne Wahl wird nicht abgeschlossen; ohne Rückruf geht die Ablehnung an den Aufrufer', async () => {
  let posts = 0
  const post = async () => { posts++; throw asked409({ prepaymentArrears: [ERIKA], prepaymentToken: 'm1' }) }
  expect(await closeWithQuestions(post, async () => 'despite', async () => null)).toBe(false)
  expect(posts).toBe(1)
  await expect(closeWithQuestions(post, async () => 'despite')).rejects.toBeInstanceOf(ApiError)
})

test('Wahl und Fehler in einer Antwort: erst die Wahl, dann die Rückfrage zu den Fehlern, beides im nächsten Rumpf', async () => {
  const bodies: Record<string, unknown>[] = []
  const error = { code: 'tenancy.overlap', level: 'error', title: 'Überschneidung', text: 'EG.' }
  const post = async (body: Record<string, unknown>) => {
    bodies.push(body)
    if (bodies.length === 1) throw asked409({ prepaymentArrears: [ERIKA], prepaymentToken: 'm1', errorNotices: [error], errorToken: 'e1' })
    return { ok: true }
  }
  expect(await closeWithQuestions(post, async () => 'despite', async () => ({ t1: 'agreed' }))).toBe(true)
  expect(bodies[1]).toEqual({ despiteErrors: 'e1', prepaymentChoice: { token: 'm1', choices: { t1: 'agreed' } } })
})

test('Rückfrage trennt erfasst und im anderen Programm angenommen (#1119, Gegenprüfung M4)', () => {
  const m = plain(prepaymentChoiceQuestion({ ...ERIKA, recordedCents: 50000, assumedCents: 60000, assumedFrom: '2025-07' }, '2025').message)
  expect(m).toContain('vereinbart 1.200,00 €, erfasst 500,00 €, dazu ab Juli 2025 im anderen Programm angenommen 600,00 €, offen 100,00 €')
  expect(m).toContain('Hat der Mieter im anderen Programm weniger gezahlt')
  expect(plain(prepaymentChoiceQuestion(ERIKA, '2025').message)).not.toContain('anderen Programm')
})
