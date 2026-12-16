// Sprung in einen Reiter (#991, Durchsicht): Ein Sprung ohne Reiter räumt einen offenen, den keine Seite angenommen hat
// (etwa bei geschlossener Datenbank); sonst öffnete die Seite später den alten Reiter statt des gemerkten.
import { expect, test } from 'vitest'
import { nextViewJump } from './viewJump'

test('Sprung ohne Reiter räumt einen offenen, mit Reiter zählt er weiter, die Unterlagen gehen eigens', () => {
  const open = { tab: 'wartung' as const, view: 'geraete', seq: 3 }
  expect(nextViewJump(open, 'wartung', null)).toBeNull()
  expect(nextViewJump(open, 'kosten', null)).toBeNull()
  expect(nextViewJump(null, 'wartung', 'erledigt')).toEqual({ tab: 'wartung', view: 'erledigt', seq: 1 })
  expect(nextViewJump(open, 'wartung', 'anstehend')).toEqual({ tab: 'wartung', view: 'anstehend', seq: 4 })
  expect(nextViewJump(open, 'unterlagen', 'ordner')).toBeNull()
})
