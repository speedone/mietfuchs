// Abrechnungen als PDF speichern im Programmfenster (#967): ob die Knöpfe erscheinen, wie die Dateien heißen, wie der
// Lauf je Mieter geht und was danach gesagt wird.
import { describe, expect, test, vi } from 'vitest'
import { listPdfName, LETTER_PDF, letterPdfName, PDF_NAME_MAX_BYTES, PdfRunError, pdfBridge, pdfDoneText, pdfFailedText, waitForPrintRender, pdfFileName, pdfPeriodPart, pdfProgressText, runPdfExport, safeFilePart, type PdfBridge } from './pdfExport'

const calendar = { from: '2025-01-01', to: '2025-12-31', label: '2025' }

describe('pdfBridge', () => {
  test('nur im Programmfenster, das die Brücke kennt; im Browser und in älteren Fenstern nicht', () => {
    const pdf: PdfBridge = { begin: async () => ({ cancelled: true }), write: async () => ({ saved: true }), end: async () => ({ ok: true }) }
    expect(pdfBridge(undefined)).toBeNull()
    expect(pdfBridge({})).toBeNull()
    expect(pdfBridge({ mietfuchsDesktop: { print: async () => {} } })).toBeNull()
    expect(pdfBridge({ mietfuchsDesktop: { print: async () => {}, pdf: { begin: pdf.begin } as never } })).toBeNull()
    expect(pdfBridge({ mietfuchsDesktop: { print: async () => {}, pdf } })).toBe(pdf)
  })
})

describe('Dateinamen', () => {
  test('Jahr bzw. Zeitraum', () => {
    expect(pdfPeriodPart(calendar)).toBe('2025')
    expect(pdfPeriodPart({ from: '2024-07-01', to: '2025-06-30', label: '2024/2025' })).toBe('2024-2025')
    expect(pdfPeriodPart({ from: '2025-03-01', to: '2025-12-31', label: '01.03.–31.12.2025' })).toBe('2025-03-01_bis_2025-12-31')
  })

  test('nach Muster, mit Einheit und Mieter', () => {
    expect(pdfFileName(calendar, 'WE01', 'Anna Müller')).toBe('2025_Betriebskosten_WE01_Anna Müller.pdf')
    expect(pdfFileName({ from: '2024-07-01', to: '2025-06-30', label: '2024/2025' }, 'EG links', 'Groß, Peter')).toBe('2024-2025_Betriebskosten_EG links_Groß, Peter.pdf')
  })

  test('unzulässige Zeichen für Windows, macOS und Linux werden ersetzt, Pfade entstehen nie', () => {
    expect(safeFilePart('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j')
    expect(safeFilePart('Meier\u0000\n Schulz')).toBe('Meier- Schulz')
    expect(safeFilePart('..')).toBe('_')
    expect(safeFilePart('a..b')).toBe('a.b')
    expect(safeFilePart(' .Wohnung. ')).toBe('Wohnung')
    expect(safeFilePart('   ')).toBe('_')
    expect(pdfFileName(calendar, '../../etc', 'x/y')).toBe('2025_Betriebskosten_-.-etc_x-y.pdf')
    const name = pdfFileName(calendar, 'C:\\Wohnung', 'A|B')
    expect(name).not.toMatch(/[\\/:*?"<>|]/)
    expect(name).not.toContain('..')
  })

  test('die Länge wird begrenzt, die Endung bleibt', () => {
    const long = pdfFileName(calendar, 'W'.repeat(100), 'M'.repeat(200))
    expect(long.length).toBeLessThanOrEqual(120)
    expect(long).toMatch(/^2025_Betriebskosten_W+_M+\.pdf$/)
    // Gekürzt endet kein Teil mit Leerzeichen oder Punkt
    expect(pdfFileName(calendar, 'WE 1', `${'a'.repeat(59)} b`)).not.toMatch(/ _|\s\.pdf$/)
    expect(safeFilePart(`${'a'.repeat(39)} b`, 40)).toBe('a'.repeat(39))
  })
})

// Durchsicht #967 (Kann): gekürzt wird nach Zeichen, nie mitten in einem Surrogatpaar, und der Name bleibt in UTF-8
// samt einer Nummer „ (12)“ unter der Grenze des Fensters (desktop/src/pdfExport.js: 250 Byte, 150 Zeichen)
describe('Länge in Byte', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).length
  const whole = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)
  test('CJK und Emoji', () => {
    expect(PDF_NAME_MAX_BYTES).toBe(250)
    for (const tenant of ['山田'.repeat(100), '😀'.repeat(100), `A${'😀'.repeat(100)}`, `${'a'.repeat(50)}${'😀'.repeat(60)}`]) {
      for (const unit of ['WE01', '東'.repeat(40), '🏠'.repeat(40)]) {
        const name = pdfFileName(calendar, unit, tenant)
        expect(whole(name), name).toBe(true)
        expect(bytes(name.replace(/\.pdf$/, ' (12).pdf'))).toBeLessThanOrEqual(PDF_NAME_MAX_BYTES)
        expect(name.replace(/\.pdf$/, ' (12).pdf').length).toBeLessThanOrEqual(150)
        expect(name).toMatch(/^2025_Betriebskosten_.+_.+\.pdf$/)
      }
    }
    expect(whole(safeFilePart(`a${'😀'.repeat(10)}`, 4))).toBe(true)
    expect(safeFilePart(`a${'😀'.repeat(10)}`, 4)).toBe('a😀')
  })
})

describe('waitForPrintRender', () => {
  // Durchsicht #967, Punkt 3: Bei verborgenem oder abgelegtem Fenster bleibt requestAnimationFrame aus
  test('ohne Bild des Browsers geht es nach je 250 ms weiter', async () => {
    vi.useFakeTimers()
    try {
      const win = { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, setTimeout, clearTimeout, document: {} } as unknown as Window
      const root = { querySelectorAll: () => [] } as unknown as ParentNode
      let done = false
      void waitForPrintRender(root, win).then(() => { done = true })
      await vi.advanceTimersByTimeAsync(260)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(260)
      expect(done).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('mit Bildern des Browsers ohne Wartezeit', async () => {
    const win = { requestAnimationFrame: (cb: () => void) => { queueMicrotask(cb); return 1 }, cancelAnimationFrame: () => {}, setTimeout, clearTimeout, document: {} } as unknown as Window
    const root = { querySelectorAll: () => [] } as unknown as ParentNode
    const started = Date.now()
    await waitForPrintRender(root, win)
    expect(Date.now() - started).toBeLessThan(200)
  })
})

describe('Texte', () => {
  test('Fortschritt und Ergebnis', () => {
    expect(pdfProgressText(3, 12)).toBe('3 von 12')
    expect(pdfDoneText({ saved: 12, skipped: 0, total: 12, cancelled: false })).toBe('12 Abrechnungen als PDF gespeichert.')
    expect(pdfDoneText({ saved: 1, skipped: 0, total: 1, cancelled: false })).toBe('Abrechnung als PDF gespeichert.')
    expect(pdfDoneText({ saved: 9, skipped: 3, total: 12, cancelled: false })).toBe('9 Abrechnungen als PDF gespeichert, 3 vorhandene Dateien übersprungen.')
    expect(pdfDoneText({ saved: 1, skipped: 1, total: 2, cancelled: false })).toBe('1 Abrechnung als PDF gespeichert, 1 vorhandene Datei übersprungen.')
    expect(pdfDoneText({ saved: 3, skipped: 0, total: 12, cancelled: true })).toBe('Abgebrochen: 3 von 12 Abrechnungen als PDF gespeichert.')
    expect(pdfDoneText({ saved: 0, skipped: 0, total: 12, cancelled: true })).toBe('Abgebrochen: keine Abrechnung als PDF gespeichert.')
    // Durchsicht #967 (Kann): alles übersprungen
    expect(pdfDoneText({ saved: 0, skipped: 4, total: 4, cancelled: false })).toBe('Keine Abrechnung neu gespeichert, 4 vorhandene Dateien übersprungen.')
    expect(pdfDoneText({ saved: 0, skipped: 1, total: 1, cancelled: false })).toBe('Keine Abrechnung neu gespeichert, 1 vorhandene Datei übersprungen.')
  })
})

// Das Blatt steht den ganzen Lauf
const standing = { isConnected: true, setAttribute: () => {}, removeAttribute: () => {} } as unknown as Element
const sheet = () => standing

// Eine nachgebaute Brücke: merkt sich, was die Seite schickt, und was gerade gezeigt war, als geschrieben wurde
function fakeBridge(answer: Awaited<ReturnType<PdfBridge['begin']>>, failAt?: number) {
  const calls: string[] = []
  let shown = ''
  const bridge: PdfBridge = {
    begin: async (request) => { calls.push(`begin ${request.mode} ${request.names.join('|')}`); return answer },
    write: async (run, index) => {
      if (index === failAt) throw new Error("Error invoking remote method 'mietfuchs:save-pdf': Error: Die Datei „b.pdf“ ließ sich nicht speichern.")
      calls.push(`write ${run} ${index} ${shown}`)
      return { saved: true }
    },
    end: async (run) => { calls.push(`end ${run}`); return { ok: true } },
  }
  return { bridge, calls, show: async (id: string | null) => { shown = id ?? '-'; calls.push(`show ${id ?? '-'}`) } }
}

describe('runPdfExport', () => {
  const items = [{ id: 't1', name: 'a.pdf' }, { id: 't2', name: 'b.pdf' }, { id: 't3', name: 'c.pdf' }]

  test('je Mieter: zeigen, dann schreiben; übersprungene nicht; am Ende aufräumen', async () => {
    const f = fakeBridge({ run: 'r', files: [{ name: 'a.pdf', skip: false }, { name: 'b.pdf', skip: true }, { name: 'c.pdf', skip: false }] })
    const progress: string[] = []
    const result = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet, show: f.show, onProgress: (done, total) => progress.push(pdfProgressText(done, total)), cancelled: () => false })
    expect(result).toEqual({ saved: 2, skipped: 1, total: 3, cancelled: false })
    expect(f.calls).toEqual(['begin folder a.pdf|b.pdf|c.pdf', 'show t1', 'write r 0 t1', 'show t3', 'write r 2 t3', 'show -', 'end r'])
    expect(progress).toEqual(['0 von 3', '1 von 3', '2 von 3', '3 von 3'])
  })

  test('Dialog abgebrochen: nichts gezeigt, nichts geschrieben', async () => {
    const f = fakeBridge({ cancelled: true })
    const result = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet, show: f.show, onProgress: () => {}, cancelled: () => false })
    expect(result).toBeNull()
    expect(f.calls).toEqual(['begin folder a.pdf|b.pdf|c.pdf'])
  })

  test('„Abbrechen“ wirkt vor der nächsten Datei', async () => {
    const f = fakeBridge({ run: 'r', files: items.map((i) => ({ name: i.name, skip: false })) })
    let stop = false
    const result = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet, show: f.show, onProgress: (done) => { if (done === 1) stop = true }, cancelled: () => stop })
    expect(result).toEqual({ saved: 1, skipped: 0, total: 3, cancelled: true })
    expect(f.calls).toEqual(['begin folder a.pdf|b.pdf|c.pdf', 'show t1', 'write r 0 t1', 'show -', 'end r'])
  })

  test('ein Fehler beim Schreiben beendet den Lauf, räumt auf und nennt den Satz ohne Vorspann samt Teilergebnis', async () => {
    const f = fakeBridge({ run: 'r', files: items.map((i) => ({ name: i.name, skip: false })) }, 1)
    const failed = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet, show: f.show, onProgress: () => {}, cancelled: () => false }).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(PdfRunError)
    expect((failed as PdfRunError).message).toBe('Die Datei „b.pdf“ ließ sich nicht speichern.')
    expect((failed as PdfRunError).result).toEqual({ saved: 1, skipped: 0, total: 3, cancelled: false })
    expect(pdfFailedText(failed)).toBe('Die Datei „b.pdf“ ließ sich nicht speichern. Bis dahin gespeichert: 1 von 3 Abrechnungen.')
    expect(f.calls.slice(-2)).toEqual(['show -', 'end r'])
  })

  test('Fehlertext: ohne Teilergebnis nur der Satz, sonst mit Zahl in Einzahl und Mehrzahl', () => {
    expect(pdfFailedText(new Error('Kaputt.'))).toBe('Kaputt.')
    expect(pdfFailedText(new PdfRunError('Kaputt.', { saved: 0, skipped: 0, total: 1, cancelled: false }))).toBe('Kaputt. Bis dahin keine Abrechnung gespeichert.')
    expect(pdfFailedText(new PdfRunError('Kaputt.', { saved: 0, skipped: 0, total: 4, cancelled: false }))).toBe('Kaputt. Bis dahin keine Abrechnung gespeichert.')
    expect(pdfFailedText(new PdfRunError('Kaputt.', { saved: 6, skipped: 0, total: 12, cancelled: false }))).toBe('Kaputt. Bis dahin gespeichert: 6 von 12 Abrechnungen.')
  })

  test('eine Datei: Speichern-Dialog mit dem vorgeschlagenen Namen', async () => {
    const f = fakeBridge({ run: 'r', files: [{ name: 'Meine.pdf', skip: false }] })
    const result = await runPdfExport({ bridge: f.bridge, mode: 'file', items: items.slice(1, 2), sheet, show: f.show, onProgress: () => {}, cancelled: () => false })
    expect(result).toEqual({ saved: 1, skipped: 0, total: 1, cancelled: false })
    expect(f.calls).toEqual(['begin file b.pdf', 'show t2', 'write r 0 t2', 'show -', 'end r'])
  })
})

// #1081: Die Abrechnung heißt „Betriebskosten“; eine Heizkostenabrechnung heißt weiter Heizkosten.
test('#1081: Dateiname mit „Betriebskosten“, bei einer Heizkostenabrechnung „Heizkosten“', () => {
  const period = { from: '2025-01-01', to: '2025-12-31', label: '2025' }
  expect(pdfFileName(period, 'WE01', 'Anna Müller')).toBe('2025_Betriebskosten_WE01_Anna Müller.pdf')
  expect(pdfFileName(period, 'WE01', 'Anna Müller', true)).toBe('2025_Heizkosten_WE01_Anna Müller.pdf')
})

// #1017: Mieterhöhung und Kaution heißen nach demselben Muster und werden „Schreiben“ genannt.
describe('Schreiben (#1017)', () => {
  test('Dateiname: Zeit, Art, Einheit, Mieter; ohne Einheit entfällt sie', () => {
    expect(letterPdfName({ when: '2027-02', what: 'Mieterhöhung', unit: 'WE01', tenant: 'Anna Müller' })).toBe('2027-02_Mieterhöhung_WE01_Anna Müller.pdf')
    expect(letterPdfName({ when: '2026-12-22', what: 'Kaution', unit: undefined, tenant: 'A/B' })).toBe('2026-12-22_Kaution_A-B.pdf')
    expect(letterPdfName({ when: '2026-12-22', what: 'Kaution', unit: ' ', tenant: 'Müller' })).toBe('2026-12-22_Kaution_Müller.pdf')
  })

  test('Dateiname: Länge begrenzt wie bei der Abrechnung', () => {
    const name = letterPdfName({ when: '2027-02', what: 'Mieterhöhung', unit: '🏠'.repeat(40), tenant: '😀'.repeat(100) })
    expect(name.length).toBeLessThanOrEqual(120)
    expect(new TextEncoder().encode(name.replace(/\.pdf$/, ' (12).pdf')).length).toBeLessThanOrEqual(PDF_NAME_MAX_BYTES)
  })

  test('Meldungen nennen Schreiben statt Abrechnungen', () => {
    expect(pdfDoneText({ saved: 1, skipped: 0, total: 1, cancelled: false }, LETTER_PDF)).toBe('Schreiben als PDF gespeichert.')
    expect(pdfDoneText({ saved: 3, skipped: 0, total: 3, cancelled: false }, LETTER_PDF)).toBe('3 Schreiben als PDF gespeichert.')
    expect(pdfDoneText({ saved: 0, skipped: 0, total: 3, cancelled: true }, LETTER_PDF)).toBe('Abgebrochen: kein Schreiben als PDF gespeichert.')
    expect(pdfDoneText({ saved: 0, skipped: 2, total: 2, cancelled: false }, LETTER_PDF)).toBe('Kein Schreiben neu gespeichert, 2 vorhandene Dateien übersprungen.')
    expect(pdfFailedText(new PdfRunError('Kaputt.', { saved: 0, skipped: 0, total: 1, cancelled: false }), LETTER_PDF)).toBe('Kaputt. Bis dahin kein Schreiben gespeichert.')
    expect(pdfFailedText(new PdfRunError('Kaputt.', { saved: 1, skipped: 0, total: 3, cancelled: false }), LETTER_PDF)).toBe('Kaputt. Bis dahin gespeichert: 1 von 3 Schreiben.')
  })

  test('abgebrochen, während gezeichnet wird (Fenster geschlossen): die Datei wird nicht mehr geschrieben', async () => {
    const f = fakeBridge({ run: 'r', files: [{ name: 'a.pdf', skip: false }] })
    let stop = false
    const result = await runPdfExport({ bridge: f.bridge, mode: 'file', items: [{ id: 't1', name: 'a.pdf' }], sheet, show: async (id) => { await f.show(id); stop = true }, onProgress: () => {}, cancelled: () => stop })
    expect(result).toEqual({ saved: 0, skipped: 0, total: 1, cancelled: true })
    expect(f.calls).toEqual(['begin file a.pdf', 'show t1', 'show -', 'end r'])
  })
})

// Durchsicht #1017, M1: Verschwindet das Blatt, während das Fenster schreibt, druckt `printToPDF` die Seite dahinter, mit den
// Daten der anderen Mieter. Die Schutzregel macht daraus ein leeres Blatt, und die Datei zählt nicht als gespeichert.
describe('Blatt weg, während geschrieben wird (M1)', () => {
  // Ein Blatt, das verschwinden kann; `marks`: was die Schutzregel daran setzt
  const vanishing = () => {
    const marks: string[] = []
    const el = { isConnected: true, setAttribute: (n: string) => { marks.push(`+${n}`) }, removeAttribute: (n: string) => { marks.push(`-${n}`) } }
    return { marks, el, sheet: () => (el.isConnected ? el as unknown as Element : null) }
  }
  const answer = { run: 'r', files: [{ name: 'a.pdf', skip: false }, { name: 'b.pdf', skip: false }] }
  const items = [{ id: 't1', name: 'a.pdf' }, { id: 't2', name: 'b.pdf' }]

  test('die Datei gilt als nicht gespeichert, der Lauf endet mit einer Meldung, die sie nennt', async () => {
    const v = vanishing()
    const f = fakeBridge(answer)
    const write = f.bridge.write
    f.bridge.write = async (run, index) => { if (index === 1) v.el.isConnected = false; return write(run, index) }
    const failed = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet: v.sheet, show: f.show, onProgress: () => {}, cancelled: () => false }).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(PdfRunError)
    expect(pdfFailedText(failed, LETTER_PDF)).toBe('Die Datei „b.pdf“ ist unvollständig: Das Blatt wurde beim Speichern geschlossen. Löschen Sie die Datei und speichern Sie noch einmal. Bis dahin gespeichert: 1 von 2 Schreiben.')
    expect(f.calls.slice(-2)).toEqual(['show -', 'end r'])
  })

  test('steht das Blatt schon vor dem Schreiben nicht mehr, wird nichts geschrieben', async () => {
    const f = fakeBridge(answer)
    const failed = await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet: () => null, show: f.show, onProgress: () => {}, cancelled: () => false }).catch((e: unknown) => e)
    expect(pdfFailedText(failed)).toBe('Die Datei „a.pdf“ wurde nicht gespeichert: Das Blatt ist nicht mehr geöffnet. Bis dahin keine Abrechnung gespeichert.')
    expect(f.calls.some((c) => c.startsWith('write'))).toBe(false)
  })

  test('das Blatt trägt die Marke der Schutzregel nur, solange geschrieben wird, auch nach einem Fehler', async () => {
    const v = vanishing()
    const f = fakeBridge(answer, 1)
    await runPdfExport({ bridge: f.bridge, mode: 'folder', items, sheet: v.sheet, show: f.show, onProgress: () => {}, cancelled: () => false }).catch(() => {})
    expect(v.marks).toEqual(['+data-pdf-sheet', '-data-pdf-sheet', '+data-pdf-sheet', '-data-pdf-sheet'])
  })
})

test('Dateinamen der Listen (#1150): Tag, Titel, Objekt; mehrere Objekte in Worten; nie über die Grenze des Fensters', () => {
  const name = (title: string, place: string) => listPdfName({ when: '2026-12-23', title, place })
  expect(name('Zahlungseingänge 2025', 'Lindenweg 12')).toBe('2026-12-23_Zahlungseingänge 2025_Lindenweg 12.pdf')
  expect(name('Unterlagen: alle/neu', '')).toBe('2026-12-23_Unterlagen- alle-neu.pdf')
  expect(name('Belegung', 'alle 6')).toBe('2026-12-23_Belegung_Alle Objekte.pdf')
  expect(name('Belegung', '6 von 8')).toBe('2026-12-23_Belegung_6 Objekte.pdf')
  const long = name('漢'.repeat(80), '漢'.repeat(200))
  expect(long.length).toBeLessThanOrEqual(120)
  expect(new TextEncoder().encode(long).length + ' (12)'.length).toBeLessThanOrEqual(PDF_NAME_MAX_BYTES)
})
