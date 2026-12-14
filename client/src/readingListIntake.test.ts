// Eine Ableseliste vor dem Lesen per KI vorbereiten (#896): je Seite Text oder Bild, ein Foto als einziges Bild.
// pdf.js ersetzt ein Leser mit festen Antworten.
import { describe, expect, test, vi } from 'vitest'
import { buildListUpload, LIST_EDGE, LIST_MAX_PAGES, type ListPdf, type ListPdfReader } from './readingListIntake'

const pdf = () => new File(['%PDF-1.4'], 'liste.pdf', { type: 'application/pdf' })

function fakeReader(texts: string[]) {
  const doc: ListPdf = {
    pageCount: texts.length,
    text: vi.fn(async (n: number) => texts[n - 1] ?? ''),
    image: vi.fn(async (n: number) => new Blob([`Seite ${n}`], { type: 'image/jpeg' })),
    close: vi.fn(),
  }
  const reader: ListPdfReader = { open: vi.fn(async () => doc) }
  return { reader, doc }
}
const LONG = 'KW-100 EG links 31.12.2025 1.234,5 '.repeat(4)

describe('Ableseliste vorbereiten', () => {
  test('ein Foto ist die einzige Seite, pdf.js wird nicht bemüht', async () => {
    const { reader } = fakeReader([])
    const photo = new File(['JPEG'], 'liste.jpg', { type: 'image/jpeg' })
    const fd = await buildListUpload(photo, reader)
    expect(reader.open).not.toHaveBeenCalled()
    expect(fd.get('layout')).toBeNull()
    expect(fd.getAll('pages')).toHaveLength(1)
  })

  test('je Seite der Text, eine Seite ohne brauchbaren Text als Bild in der langen Kante der Liste', async () => {
    const { reader, doc } = fakeReader([LONG, 'Stempel', LONG])
    const fd = await buildListUpload(pdf(), reader)
    expect(JSON.parse(String(fd.get('layout')))).toEqual([LONG.trim(), null, LONG.trim()])
    expect(fd.getAll('pages')).toHaveLength(1)
    expect(doc.image).toHaveBeenCalledWith(2, LIST_EDGE)
    expect(doc.close).toHaveBeenCalled()
  })

  // Befund 9: Der Server nimmt je Seite höchstens 20000 Zeichen; mehr schickt der Browser gar nicht erst.
  test('der Text einer Seite wird wie beim Server auf 20000 Zeichen gekürzt', async () => {
    const { reader } = fakeReader([LONG.repeat(200)])
    const fd = await buildListUpload(pdf(), reader)
    const layout = JSON.parse(String(fd.get('layout'))) as string[]
    expect(layout[0]?.length).toBe(20000)
    // Nachprüfung E: Der Server erfährt, welche Seite gekürzt ist, und nennt es.
    expect(JSON.parse(String(fd.get('shortened')))).toEqual([1])
  })

  test('eine eingestellte Bildgröße gilt; mehr Seiten als erlaubt und andere Dateien sind ein Satz', async () => {
    const { reader, doc } = fakeReader([''])
    await buildListUpload(pdf(), reader, 1600)
    expect(doc.image).toHaveBeenCalledWith(1, 1600)
    await expect(buildListUpload(pdf(), fakeReader(Array.from({ length: LIST_MAX_PAGES + 1 }, () => LONG)).reader)).rejects.toThrow(`höchstens ${LIST_MAX_PAGES} Seiten`)
    await expect(buildListUpload(new File(['x'], 'liste.xlsx', { type: 'application/vnd.ms-excel' }), reader)).rejects.toThrow(/PDF oder ein Foto/)
  })

  test('ein geschütztes PDF nennt den Grund', async () => {
    const reader: ListPdfReader = { open: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'PasswordException' }) }) }
    await expect(buildListUpload(pdf(), reader)).rejects.toThrow(/Passwort/)
  })
})
