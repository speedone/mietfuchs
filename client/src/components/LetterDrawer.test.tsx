// @vitest-environment jsdom
// Der Verwendungszweck des Zahlungs-QR-Codes im Editor des Anschreibens (#624): kein Absatz des Briefs, erscheint bei
// einer Nachzahlung, und ein Hinweis, wenn er im Code gekürzt würde.
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_LETTER_TEXTS, SAMPLE_LETTER_VALUES } from '../../../shared/letter.ts'
import type { LetterBlock } from '../types'
import { UIProvider } from './feedback'
import LetterDrawer from './LetterDrawer'

afterEach(cleanup)

const TENANCY_SHOWN: LetterBlock[] = ['subject', 'salutation', 'intro', 'backPayment', 'receipts', 'closing', 'greeting', 'signature']

function show(over: { own?: Partial<Record<LetterBlock, string>>, shown?: LetterBlock[], level?: 'installation' | 'tenancy' } = {}) {
  render(
    <UIProvider>
      <LetterDrawer
        open
        level={over.level ?? 'installation'}
        title="Anschreiben"
        intro=""
        base={DEFAULT_LETTER_TEXTS}
        own={over.own ?? {}}
        values={SAMPLE_LETTER_VALUES}
        {...(over.shown ? { shown: over.shown } : {})}
        onClose={() => {}}
        onSave={async () => {}}
      />
    </UIProvider>,
  )
}

const purposeHint = () => screen.getByLabelText('Verwendungszweck (QR-Code)').closest('.letter-edit')?.textContent ?? ''

test('#624: der Verwendungszweck zählt nicht zur Länge des Briefs', () => {
  show({ own: { paymentPurpose: 'Wort '.repeat(500) } })
  expect(screen.queryAllByText(/länger als eine Seite/)).toHaveLength(0)
})

test('#624: auf Mieterebene mit Nachzahlung erscheint der Verwendungszweck', () => {
  show({ level: 'tenancy', shown: TENANCY_SHOWN })
  expect(purposeHint()).not.toContain('(in diesem Anschreiben nicht)')
  cleanup()
  show({ level: 'tenancy', shown: TENANCY_SHOWN.map((b) => (b === 'backPayment' ? 'credit' : b)) })
  expect(purposeHint()).toContain('(in diesem Anschreiben nicht)')
})

test('#624: Hinweis, wenn der Verwendungszweck im Code gekürzt würde', () => {
  show({ own: { paymentPurpose: 'x'.repeat(150) } })
  expect(purposeHint()).toContain('Wird im QR-Code auf 140 Zeichen gekürzt.')
  cleanup()
  show()
  expect(purposeHint()).not.toContain('gekürzt')
})

// #704 Teil 2: Führt das Mietverhältnis zwei Staffeln, fragt das Fenster beim eigenen Betrag den Teil für Heizung und
// Warmwasser, zeigt den Satz in der Vorschau und schickt den Teil mit.
function showSplit(mode: 'suggestion' | 'custom', saved: { cents: number | null, heatingCents: number | null }, onSave: (s: unknown) => void, split = true) {
  render(
    <UIProvider>
      <LetterDrawer
        open
        level="tenancy"
        title="Anschreiben an Erika"
        intro=""
        base={DEFAULT_LETTER_TEXTS}
        own={{}}
        values={SAMPLE_LETTER_VALUES}
        shown={[...TENANCY_SHOWN, mode === 'custom' ? 'adjustCustom' : 'adjustSuggestion']}
        adjust={{
          mode, cents: saved.cents, suggestedCents: 29200, own: true, defaultMode: 'suggestion', from: null, defaultFrom: '2027-01',
          ...(split ? { split: { suggestedHeatingCents: 12500, heatingCents: saved.heatingCents, at: () => ({ beforeCents: 12000, unchangedCents: 12000, totalBeforeCents: 30000 }) } } : {}),
        }}
        onClose={() => {}}
        onSave={async (s) => { onSave(s) }}
      />
    </UIProvider>,
  )
}
const text = () => (document.body.textContent ?? '').replace(/[  ]/g, ' ')

test('#704: Vorschlag bei zwei Staffeln: das Fenster nennt beide Teile, und die Vorschau des Satzes auch', () => {
  showSplit('suggestion', { cents: null, heatingCents: null }, () => {})
  expect(text()).toContain('Vom Vorschlag entfallen 125,00 € auf Heizung und Warmwasser und 167,00 € auf die übrigen Betriebskosten')
  expect(text()).toContain('Davon entfallen 125,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 167,00 € auf die übrigen Betriebskosten (bisher 180,00 €).')
  expect(screen.queryByLabelText(/Davon für Heizung und Warmwasser/)).toBeNull()
})

test('#704: eigener Betrag bei zwei Staffeln: der Teil für die Heizung ist Pflicht, steht in der Vorschau und wird gespeichert', async () => {
  const saves: unknown[] = []
  showSplit('custom', { cents: 31000, heatingCents: null }, (s) => saves.push(s))
  const field = screen.getByLabelText(/Davon für Heizung und Warmwasser/) as HTMLInputElement
  expect(field.value).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findAllByText(/Davon für Heizung und Warmwasser: Geben Sie einen Betrag in Euro ein/)).not.toHaveLength(0)
  expect(saves).toEqual([])
  fireEvent.change(field, { target: { value: '140,00' } })
  expect(text()).toContain('Davon entfallen 140,00 € auf Heizung und Warmwasser (bisher 120,00 €) und 170,00 € auf die übrigen Betriebskosten (bisher 180,00 €).')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saves).toHaveLength(1))
  expect(saves[0]).toMatchObject({ adjust: { mode: 'custom', cents: 31000, heatingCents: 14000 } })
})

test('#704: ohne zwei Staffeln fragt das Fenster nichts dazu und schickt keinen Teil', async () => {
  const saves: unknown[] = []
  showSplit('custom', { cents: 31000, heatingCents: null }, (s) => saves.push(s), false)
  expect(screen.queryByLabelText(/Davon für Heizung und Warmwasser/)).toBeNull()
  fireEvent.change(screen.getByLabelText(/Neue monatliche Vorauszahlung/), { target: { value: '320,00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saves).toHaveLength(1))
  expect(saves[0]).toEqual({ texts: {}, adjust: { mode: 'custom', cents: 32000, from: null } })
})

// Durchsicht von Teil 2, M2: Eine vor #704 abgeschlossene Abrechnung trägt Werte ohne „Aufteilung“; die Vorschau der
// Objektvorlage zeigte dann den nackten Platzhalter.
test('#704: Vorschau mit Werten ohne „Aufteilung“ (eingefroren von vorher) zeigt keinen nackten Platzhalter', () => {
  const { Aufteilung: _ohne, ...frozen } = SAMPLE_LETTER_VALUES
  render(
    <UIProvider>
      <LetterDrawer open level="property" title="Vorlage" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={frozen as typeof SAMPLE_LETTER_VALUES} onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  const previews = [...document.querySelectorAll('.letter-preview')].map((p) => p.textContent ?? '').join('\n')
  expect(previews).toContain('angepasst')
  expect(previews).not.toContain('{Aufteilung}')
})

// #903, #897: Werte eines vorher eingefrorenen Anschreibens (und eines ohne IBAN und offene Kaution) tragen die beiden neuen
// Platzhalter nicht; die Vorschau zeigt dann den Satz wie gedruckt, nie den nackten Platzhalter. Beim Mieter ebenso.
test('#903, #897: Vorschau mit Werten ohne {BankverbindungMieter} und {Kaution} zeigt keinen nackten Platzhalter', () => {
  const { BankverbindungMieter: _a, Kaution: _b, ...frozen } = SAMPLE_LETTER_VALUES
  for (const level of ['property', 'tenancy'] as const) {
    const view = render(
      <UIProvider>
        <LetterDrawer open level={level} title="Vorlage" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={frozen} ended onClose={() => {}} onSave={async () => {}} />
      </UIProvider>,
    )
    const previews = [...document.querySelectorAll('.letter-preview')].map((p) => p.textContent ?? '').join('\n')
    expect(previews).toContain('überwiesen; bitte teilen Sie dafür Ihre Bankverbindung mit.')
    expect(previews).not.toContain('{BankverbindungMieter}')
    expect(previews).not.toContain('{Kaution}')
    view.unmount()
  }
})

// Durchsicht von Teil 2, K1: Gleiche Summe, andere Teile ist eine Anpassung; das Fenster darf dann nicht sagen, der Brief
// kündige nichts an.
test('#704: gleiche Summe mit anderen Teilen: kein Hinweis „kündigt keine Anpassung an“; mit gleichen Teilen schon', () => {
  const show = (heatingCents: number) => render(
    <UIProvider>
      <LetterDrawer
        open level="tenancy" title="Anschreiben an Erika" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES} shown={[...TENANCY_SHOWN, 'adjustCustom']}
        adjust={{ mode: 'custom', cents: 30000, suggestedCents: 29200, own: true, from: null, defaultFrom: '2027-01', currentAt: () => 30000,
          split: { suggestedHeatingCents: 12500, heatingCents, at: () => ({ beforeCents: 12000, unchangedCents: 12000, totalBeforeCents: 30000 }) } }}
        onClose={() => {}} onSave={async () => {}}
      />
    </UIProvider>,
  )
  show(14000)
  expect(text()).not.toMatch(/kündigt deshalb keine Anpassung an/)
  cleanup()
  show(12000)
  expect(text()).toMatch(/kündigt deshalb keine Anpassung an/)
})

// #712: Deckt die zweite Vorauszahlung laut Aufstellung auch Wasser/Abwasser, heißen Feld, Satz und Vorschau so.
test('#712: zweite Vorauszahlung auch für Wasser/Abwasser: Feld, Satz zum Vorschlag und Vorschau nennen sie so', () => {
  const show = (mode: 'suggestion' | 'custom') => render(
    <UIProvider>
      <LetterDrawer
        open level="tenancy" title="Anschreiben an Erika" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        shown={[...TENANCY_SHOWN, mode === 'custom' ? 'adjustCustom' : 'adjustSuggestion']}
        adjust={{
          mode, cents: mode === 'custom' ? 31000 : null, suggestedCents: 29200, own: true, defaultMode: 'suggestion', from: null, defaultFrom: '2027-01',
          split: { suggestedHeatingCents: 17500, heatingCents: mode === 'custom' ? 19000 : null, coversWater: true, at: () => ({ beforeCents: 17000, unchangedCents: 17000, totalBeforeCents: 30000 }) },
        }}
        onClose={() => {}} onSave={async () => {}}
      />
    </UIProvider>,
  )
  show('suggestion')
  expect(text()).toContain('Vom Vorschlag entfallen 175,00 € auf Heizung, Warmwasser und Wasser/Abwasser und 117,00 € auf die übrigen Betriebskosten')
  expect(text()).toContain('Davon entfallen 175,00 € auf Heizung, Warmwasser und Wasser/Abwasser (bisher 170,00 €) und 117,00 € auf die übrigen Betriebskosten (bisher 130,00 €).')
  cleanup()
  show('custom')
  const field = screen.getByLabelText(/Davon für Heizung, Warmwasser und Wasser\/Abwasser/)
  expect((field as HTMLInputElement).value).toBe('190,00')
  expect(text()).toContain('Bisher 170,00 € für Heizung, Warmwasser und Wasser/Abwasser.')
  expect(text()).toContain('Davon entfallen 190,00 € auf Heizung, Warmwasser und Wasser/Abwasser (bisher 170,00 €) und 120,00 € auf die übrigen Betriebskosten (bisher 130,00 €).')
})

// #691, Durchsicht: Ein eigener Text zum Guthaben in der Vorlage gilt nicht für ausgezogene Mieter; das Fenster sagt es am
// Baustein „Guthaben nach dem Auszug“, bis dort ein eigener Text steht.
test('#691: eigener Text zum Guthaben in der Vorlage: Satz am Baustein „Guthaben nach dem Auszug“', () => {
  show({ own: { credit: 'Eigener Satz {Betrag}.' } })
  const at = () => screen.getByLabelText('Guthaben nach dem Auszug').closest('.letter-edit')?.textContent ?? ''
  expect(at()).toMatch(/Text für „Guthaben nach dem Auszug“ anpassen/)
  fireEvent.change(screen.getByLabelText('Guthaben nach dem Auszug'), { target: { value: 'Auch nach dem Auszug {Betrag}.' } })
  expect(at()).not.toMatch(/Text für „Guthaben nach dem Auszug“ anpassen/)
})

// #762: Endet das Mietverhältnis vor dem Monat der Anpassung, kündigt der Brief nichts an, auch keinen eigenen Betrag. Das
// Fenster sagt es an der Wahl, statt sie still zu übergehen; die Vorschau nennt als „bisher“ die Rate im Monat davor.
test('#762: Mietverhältnis endet vor dem Monat der Anpassung: Hinweis an der Wahl, „bisher“ in der Vorschau zum Monat', () => {
  const show = (end: string | null) => render(
    <UIProvider>
      <LetterDrawer
        open level="tenancy" title="Anschreiben an Erika" intro="" base={DEFAULT_LETTER_TEXTS}
        own={{ adjustCustom: 'Bisher {VorauszahlungBisher}, neu {VorauszahlungNeu}.' }} values={SAMPLE_LETTER_VALUES} shown={TENANCY_SHOWN}
        adjust={{ mode: 'custom', cents: 6000, suggestedCents: 5000, own: true, from: null, defaultFrom: '2026-05', currentAt: () => null, periodTo: '2025-12-31', beforeAt: (m) => (m === '2026-05' ? { cents: 4500, heatingCents: 0, differs: true } : null), end }}
        onClose={() => {}} onSave={async () => {}}
      />
    </UIProvider>,
  )
  show('2026-04-30')
  expect(text()).toMatch(/Das Mietverhältnis endet am 30\.04\.2026, vor Mai 2026\. Das Anschreiben kündigt deshalb keine Anpassung an\./)
  const box = [...document.querySelectorAll('.notice-item')].find((n) => /endet am 30\.04\.2026/.test(n.textContent ?? ''))
  expect(box?.querySelector('.notice-level')?.textContent ?? '').toMatch(/Warnung/i)
  expect(text()).toMatch(/wählen Sie unter „Ab Monat“ einen Monat, in dem/)
  cleanup()
  // K1: im Zeitraum beendet: kein Rat, einen früheren Monat zu wählen (der läge im Zeitraum, der Server lehnt ihn ab)
  show('2025-06-30')
  expect(text()).toMatch(/endete am 30\.06\.2025, im abgerechneten Zeitraum\. Das Anschreiben kündigt deshalb keine Anpassung an\./)
  expect(text()).not.toMatch(/wählen Sie unter „Ab Monat“ einen Monat, in dem/)
  cleanup()
  show('2026-05-01')
  expect(text()).not.toMatch(/endet am/)
  expect(text().replace(/ /g, ' ')).toContain('Bisher 45,00 €, neu 60,00 €.')
})

// #947: Vorgaben der Anpassung in der Vorlage. Der angezeigte Wert jedes Auswahlfelds ist der gespeicherte; am Objekt
// heißt keine Angabe „wie in der Vorlage“ mit dem geerbten Wert. Gespeichert wird nur, was sich geändert hat.
function showRules(level: 'installation' | 'property', own: object, onSave: (s: unknown) => void) {
  render(
    <UIProvider>
      <LetterDrawer
        open
        level={level}
        title="Anschreiben"
        intro=""
        base={DEFAULT_LETTER_TEXTS}
        own={{}}
        values={SAMPLE_LETTER_VALUES}
        {...(level === 'installation' ? { adjust: { mode: 'suggestion' as const, cents: null } } : {})}
        rules={{ own, inherited: { raise: true, lower: false, raiseMinCents: 300, lowerMinCents: 0, stepCents: 500 } }}
        onClose={() => {}}
        onSave={async (s) => { onSave(s) }}
      />
    </UIProvider>,
  )
}
const selectOf = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name })
const shown = (s: HTMLSelectElement) => (s.selectedOptions[0]?.textContent ?? '').replace(/ /g, ' ')

test('#947: alle Objekte: gespeicherte Vorgaben stehen in den Feldern, geänderte werden gespeichert', async () => {
  const saved: unknown[] = []
  showRules('installation', { lower: false, stepCents: 1000, raiseMinCents: 500 }, (s) => saved.push(s))
  expect([selectOf('Erhöhungen vorschlagen').value, shown(selectOf('Erhöhungen vorschlagen'))]).toEqual(['yes', 'Ja'])
  expect([selectOf('Senkungen vorschlagen').value, shown(selectOf('Senkungen vorschlagen'))]).toEqual(['no', 'Nein'])
  expect([selectOf('Vorschlag runden auf').value, shown(selectOf('Vorschlag runden auf'))]).toEqual(['1000', '10,00 €'])
  expect(screen.getByLabelText<HTMLInputElement>(/Erhöhung erst ab/).value).toBe('5,00')
  expect(screen.getByText(/§ 560 Abs\. 4 BGB.*„kann“/)).toBeTruthy()
  fireEvent.change(selectOf('Senkungen vorschlagen'), { target: { value: 'yes' } })
  expect(shown(selectOf('Senkungen vorschlagen'))).toBe('Ja')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]).toMatchObject({ rules: { raise: true, lower: true, raiseMinCents: 500, lowerMinCents: null, stepCents: 1000 } })
})

test('#947: Objekt: ohne Angabe „wie in der Vorlage“ mit dem geerbten Wert; unverändert wird nichts zu den Vorgaben geschickt', async () => {
  const saved: unknown[] = []
  showRules('property', {}, (s) => saved.push(s))
  expect([selectOf('Erhöhungen vorschlagen').value, shown(selectOf('Erhöhungen vorschlagen'))]).toEqual(['inherit', 'Wie in der Vorlage (ja)'])
  expect(shown(selectOf('Senkungen vorschlagen'))).toBe('Wie in der Vorlage (nein)')
  expect([selectOf('Vorschlag runden auf').value, shown(selectOf('Vorschlag runden auf'))]).toEqual(['inherit', 'Wie in der Vorlage (5,00 €)'])
  expect(screen.getByLabelText<HTMLInputElement>(/Erhöhung erst ab/).placeholder.replace(/ /g, ' ')).toBe('wie in der Vorlage: 3,00 €')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]).not.toHaveProperty('rules')
})

test('#947: ungültige Schwelle wird gemeldet und nichts gespeichert', async () => {
  const saved: unknown[] = []
  showRules('installation', {}, (s) => saved.push(s))
  fireEvent.change(screen.getByLabelText(/Senkung erst ab/), { target: { value: 'viel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect((await screen.findAllByText(/Senkung erst ab: Geben Sie einen Betrag/)).length).toBeGreaterThan(0)
  expect(saved).toHaveLength(0)
})

test('#947: Mieter: hält die Vorlage den Vorschlag zurück, sagt das Fenster warum', () => {
  render(
    <UIProvider>
      <LetterDrawer
        open
        level="tenancy"
        title="Anschreiben"
        intro=""
        base={DEFAULT_LETTER_TEXTS}
        own={{}}
        values={SAMPLE_LETTER_VALUES}
        adjust={{ mode: 'none', cents: null, suggestedCents: 10500, own: false, defaultMode: 'none', withheld: 'Die Vorlage schlägt keine Senkungen vor; Test.' }}
        onClose={() => {}}
        onSave={async () => {}}
      />
    </UIProvider>,
  )
  expect(screen.getByText('Die Vorlage schlägt keine Senkungen vor; Test.')).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: /Vorschlag von Mietfuchs/ }))
  expect(screen.queryByText('Die Vorlage schlägt keine Senkungen vor; Test.')).toBeNull()
})

// #947, Durchsicht K6: der Satz zur Rundung für Laien
test('#947, K6: Hinweis zur Rundung nennt, was für die Schwelle maßgeblich ist', () => {
  showRules('installation', {}, () => {})
  expect(screen.getByText(/Maßgeblich für die Schwelle ist der gerundete Vorschlag\./)).toBeTruthy()
})

// #1013: Die Aufrechnung des Guthabens gegen offene Grundmiete ist nie vorgewählt. Beim Mieter mit Guthaben steht ein
// Kästchen; gewählt erscheint der Baustein „Guthaben mit Aufrechnung“ statt „Guthaben“, und gespeichert wird `offset`.
function showOffset(offset: { chosen: boolean, active: boolean, stale?: string } | undefined, onSave: (s: unknown) => void, values = SAMPLE_LETTER_VALUES) {
  render(
    <UIProvider>
      <LetterDrawer
        open
        level="tenancy"
        title="Anschreiben"
        intro=""
        base={DEFAULT_LETTER_TEXTS}
        own={{}}
        values={values}
        shown={TENANCY_SHOWN.map((b) => (b === 'backPayment' ? (offset?.active ? 'creditOffset' : 'credit') : b))}
        {...(offset ? { offset } : {})}
        onClose={() => {}}
        onSave={async (s) => { onSave(s) }}
      />
    </UIProvider>,
  )
}
const offsetBox = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('checkbox', { name: /Guthaben mit offener Grundmiete aufrechnen/ })
const benefitsBox = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('checkbox', { name: /kein Bürgergeld und keine Sozialhilfe/ })
const blockHint = (label: string) => screen.getByLabelText(label).closest('.letter-edit')?.textContent ?? ''

test('#1013: ohne Angabe kein Kästchen zur Aufrechnung', () => {
  showOffset(undefined, () => {})
  expect(screen.queryByRole('checkbox', { name: /aufrechnen/ })).toBeNull()
})

test('#1013: nicht vorgewählt; gewählt erscheint der Baustein der Aufrechnung und `offset: true` wird gespeichert', async () => {
  const saved: unknown[] = []
  showOffset({ chosen: false, active: false }, (s) => saved.push(s))
  expect(offsetBox().checked).toBe(false)
  expect(blockHint('Guthaben mit Aufrechnung')).toContain('(in diesem Anschreiben nicht)')
  expect(blockHint('Guthaben')).not.toContain('(in diesem Anschreiben nicht)')
  // Durchsicht S4a: erst mit der Bestätigung zu Bürgergeld und Sozialhilfe wählbar (§ 394 BGB, BGH IX ZR 310/12)
  expect(benefitsBox().checked).toBe(false)
  expect(offsetBox().disabled).toBe(true)
  expect(document.body.textContent).toContain('IX ZR 310/12')
  fireEvent.click(benefitsBox())
  expect(offsetBox().disabled).toBe(false)
  fireEvent.click(offsetBox())
  expect(blockHint('Guthaben mit Aufrechnung')).not.toContain('(in diesem Anschreiben nicht)')
  expect(blockHint('Guthaben')).toContain('(in diesem Anschreiben nicht)')
  // Rechtlicher Hinweis: unpfändbare Leistungen (§ 394 BGB), Einwendungen (§ 390 BGB) und die Kündigung
  expect(document.body.textContent).toContain('§ 394 Satz 1 BGB')
  expect(document.body.textContent).toContain('§ 390 BGB')
  // Vor dem Speichern steht in der Vorschau ein Platzhalter (KANN)
  expect(blockHint('Guthaben mit Aufrechnung')).toMatch(/nach dem Speichern/)
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]).toMatchObject({ offset: true })
})

test('#1013: abwählen schickt `offset: false`, unverändert nichts', async () => {
  const saved: unknown[] = []
  showOffset({ chosen: true, active: true }, (s) => saved.push(s))
  expect(offsetBox().checked).toBe(true)
  expect(benefitsBox().checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(saved[0]).not.toHaveProperty('offset')
  cleanup()
  showOffset({ chosen: true, active: true }, (s) => saved.push(s))
  fireEvent.click(offsetBox())
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(saved).toHaveLength(2))
  expect(saved[1]).toMatchObject({ offset: false })
})

test('#1013 D-S3: gespeicherte Wahl bei einer Nachzahlung nennt den Grund', () => {
  showOffset({ chosen: true, active: false, stale: 'Die Abrechnung ergibt jetzt kein Guthaben.' }, () => {})
  expect(document.body.textContent).toContain('Die Abrechnung ergibt jetzt kein Guthaben.')
})

test('#1013: gewählt, aber keine Grundmiete offen: Hinweis, der Brief nennt das Guthaben wie bisher', () => {
  showOffset({ chosen: true, active: false }, () => {})
  expect(document.body.textContent).toContain('Zurzeit ist keine Grundmiete offen')
})

// #1038, Durchsicht: Die Vorschau rechnet die Tage mit den eingegebenen Terminen (auch am Objekt), Hinweise zu Tagen ohne
// Platzhalter, zur kurzen Zahlungsfrist und zum nächsten Monat; beim Mieter nennt „Ab Monat“ die geltende Vorgabe.
test('#1038: Vorschau mit Beispieltagen, Hinweise zu Terminen', () => {
  render(
    <UIProvider>
      <LetterDrawer open level="property" title="Vorlage" intro="" base={DEFAULT_LETTER_TEXTS}
        own={{ credit: 'Erstattet am {Erstattungstag}.', backPayment: 'Bitte zahlen Sie bis zum {Zahlungstag}.' }}
        values={{ ...SAMPLE_LETTER_VALUES, Zahlungsfrist: '7' }}
        dates={{ own: { creditDays: 10 }, inherited: { creditDays: null, debitDays: null, adjustFromMonths: 1 } }}
        onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  const text = document.body.textContent ?? ''
  expect(text).not.toMatch(/Vorschau: Erstattet am \{Erstattungstag\}/)
  expect(text).toMatch(/Vorschau: Erstattet am \d{2}\.\d{2}\.\d{4}\./)
  expect(text).toMatch(/Vorschau: Bitte zahlen Sie bis zum \d{2}\.\d{2}\.\d{4}\./)
  expect(text).toMatch(/Ihre Zahlungsfrist beträgt 7 Tage/)
  expect(text).toMatch(/vor der nächsten fälligen Miete zugeht/)
  // Leere Tage zeigen den geerbten Wert
  fireEvent.change(screen.getByLabelText(/Erstattung nach Tagen/), { target: { value: '' } })
  expect(screen.getByLabelText(/Einzug per Lastschrift nach Tagen/).getAttribute('placeholder')).toBe('nach der Zahlungsfrist')
})

test('#1038: Tage ohne Platzhalter im Text', () => {
  render(
    <UIProvider>
      <LetterDrawer open level="installation" title="Vorlage" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        dates={{ own: { creditDays: 10 }, inherited: { creditDays: null, debitDays: null, adjustFromMonths: 2 } }}
        onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  expect(document.body.textContent).toMatch(/nennt den Tag der Erstattung nicht/)
})

test('#1038: „Ab Monat“ nennt die Vorgabe der Vorlage', () => {
  render(
    <UIProvider>
      <LetterDrawer open level="tenancy" title="Anschreiben" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        adjust={{ mode: 'suggestion', cents: null, suggestedCents: 5000, defaultFrom: '2027-03', fromRule: { months: 3, source: 'installation' } }}
        onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  expect(document.body.textContent).toMatch(/Vorgabe der Vorlage: der 3\. Monat nach dem Monat des Briefs/)
})

// #1038, Durchsicht K3: am Objekt zeigt der Select „wie in der Vorlage“ oder den eigenen gespeicherten Monat.
test('#1038: „Neue Vorauszahlung ab“ am Objekt: geerbt und eigener Wert', () => {
  const view = (own: { adjustFromMonths?: number }) => render(
    <UIProvider>
      <LetterDrawer open level="property" title="Vorlage" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        dates={{ own, inherited: { creditDays: null, debitDays: null, adjustFromMonths: 4 } }} onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  view({})
  let month = screen.getByRole('combobox', { name: /Neue Vorauszahlung ab/ }) as HTMLSelectElement
  expect(month.value).toBe('inherit')
  expect(month.selectedOptions[0]?.textContent).toBe('Wie in der Vorlage (4. Monat nach dem Monat des Briefs)')
  cleanup()
  view({ adjustFromMonths: 1 })
  month = screen.getByRole('combobox', { name: /Neue Vorauszahlung ab/ }) as HTMLSelectElement
  expect(month.value).toBe('1')
  expect(month.selectedOptions[0]?.textContent).toBe('Nächster Monat nach dem Monat des Briefs')
})

// #1050: Liegt „Ab Monat“ hinter dem Ende des folgenden Abrechnungszeitraums, ein Hinweis (keine Sperre).
test('#1050: Hinweis, wenn „Ab Monat“ nach dem folgenden Zeitraum liegt', () => {
  const view = (from: string, nextPeriodTo?: string) => render(
    <UIProvider>
      <LetterDrawer open level="tenancy" title="Anschreiben" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        adjust={{ mode: 'suggestion', cents: null, suggestedCents: 5000, from, defaultFrom: '2027-02', periodTo: '2025-12-31', ...(nextPeriodTo ? { nextPeriodTo } : {}) }}
        onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  view('2027-12', '2026-12-31')
  expect(document.body.textContent).toMatch(/Dezember 2027 liegt nach dem Ende des folgenden Abrechnungszeitraums am 31\.12\.2026/)
  cleanup()
  view('2026-12', '2026-12-31')
  expect(document.body.textContent).not.toMatch(/folgenden Abrechnungszeitraums/)
  cleanup()
  view('2027-12')
  expect(document.body.textContent).not.toMatch(/folgenden Abrechnungszeitraums/)
})

// Durchsicht #1050, Befund 4: Kündigt der Brief nichts an (Mietverhältnis endet vorher, kein Vorschlag), kein Hinweis zum
// folgenden Zeitraum. Befund 1: bis zum zweiten Monat nach dem Ende des folgenden Zeitraums keiner.
test('#1050 Durchsicht: kein Hinweis ohne Ankündigung und bis zum zweiten Monat danach', () => {
  const view = (over: { from: string, end?: string, suggestedCents?: number }) => render(
    <UIProvider>
      <LetterDrawer open level="tenancy" title="Anschreiben" intro="" base={DEFAULT_LETTER_TEXTS} own={{}} values={SAMPLE_LETTER_VALUES}
        adjust={{ mode: 'suggestion', cents: null, suggestedCents: over.suggestedCents ?? 5000, from: over.from, defaultFrom: '2027-02', periodTo: '2025-12-31', nextPeriodTo: '2026-12-31', end: over.end ?? null }}
        onClose={() => {}} onSave={async () => {}} />
    </UIProvider>,
  )
  view({ from: '2027-12', end: '2027-06-30' })
  expect(document.body.textContent).not.toMatch(/folgenden Abrechnungszeitraums/)
  cleanup()
  view({ from: '2027-12', suggestedCents: 0 })
  expect(document.body.textContent).not.toMatch(/folgenden Abrechnungszeitraums/)
  cleanup()
  view({ from: '2027-02' })
  expect(document.body.textContent).not.toMatch(/folgenden Abrechnungszeitraums/)
})
