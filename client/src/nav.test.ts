import { expect, test } from 'vitest'
import { NAV, NAV_ICONS, PAGE_VIEWS, guideStepLabel, guideStepTarget, navFor, pageLabel, splitTarget, tabLabel, viewLabel } from './nav'
import { GUIDES } from '../../shared/guides.ts'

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
  const einrichten = NAV.find((g) => g.section === 'Haus & Verträge')?.items.map((i) => i.id) ?? []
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

// #991 Schritt 4: Kontoauszug und Kostenvergleich sind Reiter von Mietkonto und Kosten; alte Ziele leiten dorthin.
test('Kontoauszug und Kostenvergleich sind Reiter', () => {
  expect(splitTarget('kontoauszug')).toEqual({ tab: 'mietkonto', view: 'kontoauszug' })
  expect(splitTarget('uebersicht')).toEqual({ tab: 'kosten', view: 'vergleich' })
  expect(splitTarget('mietkonto:kautionen')).toEqual({ tab: 'mietkonto', view: 'kautionen' })
  expect(splitTarget('kosten:positionen')).toEqual({ tab: 'kosten', view: 'positionen' })
  const ids = NAV.flatMap((g) => g.items.map((i) => i.id))
  expect(ids).not.toContain('kontoauszug')
  expect(ids).not.toContain('uebersicht')
  expect(viewLabel('mietkonto', 'kontoauszug')).toBe('Kontoauszug')
  // #1010: Der Reiter zeigt mehr als den Vergleich (Stand, Ergebnis je Mieter); „Kosten je Wohnung“ ist seit #1128 ein
  // Bericht der Seite „Berichte“, der frühere Reiter leitet dorthin
  expect(viewLabel('kosten', 'vergleich')).toBe('Überblick & Vorjahr')
  expect(splitTarget('kosten:wohnungen')).toEqual({ tab: 'berichte', view: 'costsByUnit' })
  expect(guideStepLabel({ page: 'mietkonto', view: 'kontoauszug' })).toBe('Mietkonto · Kontoauszug')
})

// #991 Schritt 2: Ein Schritt einer Anleitung auf eine Seite mit Reitern nennt seinen Reiter, sonst führt der Knopf auf
// den zuletzt gewählten, und die Karte, die der Schritt nennt, steht womöglich nicht da. `unterlagen:ordner` ist eine
// Ansicht, kein Reiter.
test('Anleitungen: ein Schritt auf eine Seite mit Reitern nennt den Reiter', () => {
  const tabbed = new Set(Object.keys(PAGE_VIEWS).filter((p) => p !== 'unterlagen'))
  const missing = Object.entries(GUIDES).flatMap(([g, guide]) => guide.steps.map((s, i) => ({ g, i, s })))
    .filter(({ s }) => s.page !== undefined && tabbed.has(s.page) && s.view === undefined)
    .map(({ g, i }) => `${g} Schritt ${i + 1}`)
  expect(missing).toEqual([])
})

// #991, Schritt 5 (Konzept Abschnitt 1): Abschnitte nach dem, was man tut; Einstellungen und Hilfe abgesetzt am Fuß;
// Liniensymbole statt Emoji, die Kennung steht hier, die Grafik in components/NavIcon.tsx.
// #1128: „Berichte“ steht für sich nach „Haus & Verträge“, nicht im Jahresabschluss: Belegung und Müllmeldung braucht
// man das ganze Jahr.
test('Seitenleiste: Laufend, Jahresabschluss, Haus & Verträge, Berichte, Einstellungen und Hilfe am Fuß', () => {
  expect(NAV.map((g) => g.section ?? (g.foot ? 'Fuß' : ''))).toEqual(['', 'Laufend', 'Jahresabschluss', 'Haus & Verträge', '', 'Fuß'])
  expect(NAV.map((g) => g.items.map((i) => i.id))).toEqual([
    ['cockpit'],
    ['eingang', 'zaehler', 'kosten', 'mietkonto'],
    ['heizkosten', 'abrechnung', 'steuer'],
    ['stammdaten', 'unterlagen', 'wartung'],
    ['berichte'],
    ['einstellungen', 'hilfe'],
  ])
  expect(pageLabel('zaehler')).toBe('Zähler')
  // Dreizehn Einträge (seit #1099 mit „Berichte“, damals „Auswertungen“), mit Heizkosten vierzehn
  expect(navFor(false).flatMap((g) => g.items)).toHaveLength(13)
  for (const item of NAV.flatMap((g) => g.items)) expect(NAV_ICONS, item.id).toContain(item.icon)
  expect(new Set(NAV.flatMap((g) => g.items.map((i) => i.icon))).size).toBe(14)
})

// #1128: Die Seite „Auswertungen“ heißt „Berichte“; ein gemerkter Sprung auf die alte Kennung landet dort.
test('Berichte: Beschriftung und Weiterleitung der alten Kennung', () => {
  expect(tabLabel('berichte')).toBe('Berichte')
  expect(splitTarget('auswertungen')).toEqual({ tab: 'berichte', view: null })
})
