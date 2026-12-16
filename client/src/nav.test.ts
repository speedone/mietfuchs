import { expect, test } from 'vitest'
import { NAV, guideStepLabel, guideStepTarget, navFor, pageLabel, splitTarget, viewLabel } from './nav'

test('Die Seite Heizkosten erscheint erst mit einer Heizanlage (Heizung PR 6, Entwurf 11.4)', () => {
  const ids = (hasPlant: boolean) => navFor(hasPlant).flatMap((g) => g.items.map((i) => i.id))
  expect(ids(false)).not.toContain('heizkosten')
  expect(ids(true)).toContain('heizkosten')
  expect(ids(false)).toEqual(NAV.flatMap((g) => g.items.map((i) => i.id)).filter((id) => id !== 'heizkosten'))
  expect(pageLabel('heizkosten')).toBe('Heizkosten')
})

// Unterlagen (#802, Entwurf 2026-12-05 Abschnitt 4): Die Seite „Dokumente“ heißt „Unterlagen“ und steht zwischen
// Stammdaten und Ausstattung & Wartung; ein alter Sprung `dokumente` landet dort.
test('Unterlagen statt Dokumente, ein alter Sprung leitet weiter', () => {
  const einrichten = NAV.find((g) => g.section === 'Einrichten')?.items.map((i) => i.id) ?? []
  expect(einrichten.slice(0, 3)).toEqual(['stammdaten', 'unterlagen', 'wartung'])
  expect(pageLabel('stammdaten')).toBe('Stammdaten')
  expect(splitTarget('dokumente')).toEqual({ tab: 'unterlagen', view: null })
  expect(splitTarget('unterlagen')).toEqual({ tab: 'unterlagen', view: null })
})

// #802, Task 6b: Der Ordner der Belege ist die Ansicht „Nach Kostenart“ der Unterlagen.
test('ein alter Sprung in den Ordner der Belege landet in den Unterlagen', () => {
  expect(splitTarget('belege:ordner')).toEqual({ tab: 'unterlagen', view: 'ordner' })
  expect(splitTarget('unterlagen:ordner')).toEqual({ tab: 'unterlagen', view: 'ordner' })
})

// #802, PR 3 (Entwurf Abschnitt 12, Schritt 3): Die Seite „Belege“ heißt „Eingang“; alte Sprünge leiten weiter.
test('Eingang statt Belege, alte Sprünge leiten weiter', () => {
  expect(pageLabel('eingang')).toBe('Eingang')
  expect(splitTarget('belege')).toEqual({ tab: 'eingang', view: null })
  expect(splitTarget('belege:eingang')).toEqual({ tab: 'eingang', view: null })
  expect(() => splitTarget('eingang:ordner')).toThrow()
  expect(() => splitTarget('kosten:ordner')).toThrow()
})

// #991: Ein Sprung nennt den Reiter einer Seite als `seite:reiter`; geprüft gegen die Reiter der Seite.
test('Sprung in einen Reiter: seite:reiter, Ansicht der Unterlagen bleibt, Ungültiges wirft', () => {
  expect(splitTarget('wartung:geraete')).toEqual({ tab: 'wartung', view: 'geraete' })
  expect(splitTarget('wartung')).toEqual({ tab: 'wartung', view: null })
  expect(splitTarget('unterlagen:ordner')).toEqual({ tab: 'unterlagen', view: 'ordner' })
  expect(() => splitTarget('wartung:foo')).toThrow()
  expect(() => splitTarget('kosten:ordner')).toThrow()
  expect(() => splitTarget('wartung:geraete:x')).toThrow()
  expect(viewLabel('wartung', 'erledigt')).toBe('Erledigt & Schäden')
  expect(() => viewLabel('wartung', 'foo')).toThrow()
})

// #991: Ein Schritt einer Anleitung kann den Reiter seiner Seite nennen; Knopf und Sprung nennen ihn mit.
test('Anleitung: Schritt mit Reiter', () => {
  expect(guideStepTarget({ page: 'wartung', view: 'geraete' })).toBe('wartung:geraete')
  expect(guideStepLabel({ page: 'wartung', view: 'geraete' })).toBe('Ausstattung & Wartung · Geräte')
  expect(guideStepTarget({ page: 'wartung' })).toBe('wartung')
  expect(guideStepLabel({ page: 'wartung' })).toBe('Ausstattung & Wartung')
  expect(guideStepTarget({})).toBeNull()
  expect(() => guideStepTarget({ page: 'wartung', view: 'x' })).toThrow()
})

// #991 Schritt 2: Der Verlauf ist ein Reiter der Einstellungen; ein altes Ziel `verlauf` leitet dorthin.
test('Verlauf ist ein Reiter der Einstellungen', () => {
  expect(splitTarget('verlauf')).toEqual({ tab: 'einstellungen', view: 'verlauf' })
  expect(splitTarget('einstellungen:ki')).toEqual({ tab: 'einstellungen', view: 'ki' })
  expect(NAV.flatMap((g) => g.items.map((i) => i.id))).not.toContain('verlauf')
  expect(viewLabel('einstellungen', 'daten')).toBe('Daten & Sicherung')
})
