// Eine Ableseliste für das Lesen per KI vorbereiten (#896). Wie bei den Belegen liest der Browser das PDF
// selbst: je Seite die Textebene, wenn sie brauchbar ist, sonst die Seite als JPEG. Der Server bekommt
// `layout` (je Seite der Text oder `null` für das nächste Bild) und die Bilder im Feld `pages`. Ein Foto ist
// die einzige Seite, ohne `layout`. Gespeichert wird nichts.
import { openPdf, renderPage } from './pdf'
import { PDF_TEXT_MIN, pageText } from './pdfIntake'

// Höchstens so viele Seiten liest der Server auf einmal (READING_LIST_MAX_PAGES in server/src/extractReadingList.ts).
export const LIST_MAX_PAGES = 30
// So viel Text einer Seite nimmt der Server (PAGE_TEXT_MAX in server/src/extractReadingList.ts); mehr schickt der
// Browser gar nicht erst.
export const LIST_PAGE_TEXT_MAX = 20000
// Ableselisten sind dichte Tabellen mit kleinen Ziffern; die Kante der Belege (1200) reicht dafür oft nicht.
export const LIST_EDGE = 1800

export const LIST_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const LIST_ACCEPT = ['application/pdf', '.pdf', ...LIST_IMAGE_TYPES].join(',')

export type ListPdf = {
  pageCount: number
  text(n: number): Promise<string>
  image(n: number, edge: number): Promise<Blob>
  close(): void
}
export type ListPdfReader = { open(file: File): Promise<ListPdf> }

const readable = (message: string) => Object.assign(new Error(message), { name: 'ListeLesbar' })

export const listPdfReader: ListPdfReader = {
  async open(file) {
    const { doc, close } = await openPdf({ data: await file.arrayBuffer() })
    return {
      pageCount: doc.numPages,
      async text(n) {
        const page = await doc.getPage(n)
        const text = pageText((await page.getTextContent()).items)
        page.cleanup()
        return text
      },
      async image(n, edge) {
        const canvas = await renderPage(doc, n, { maxEdge: edge })
        return new Promise<Blob>((ok, fail) =>
          canvas.toBlob((b) => (b ? ok(b) : fail(readable('Eine Seite ließ sich nicht als Bild speichern.'))), 'image/jpeg', 0.85),
        )
      },
      close,
    }
  },
}

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
const isImage = (file: File) => LIST_IMAGE_TYPES.includes(file.type)

function pdfMessage(err: unknown): string {
  const { name, message } = err as Error
  if (name === 'PasswordException') return 'Das PDF ist mit einem Passwort geschützt. Bitte eine Fassung ohne Passwort wählen.'
  if (name === 'InvalidPDFException') return 'Die Datei ist kein gültiges PDF oder beschädigt.'
  if (name === 'ListeLesbar') return message
  return `Das PDF ließ sich nicht lesen (${message ?? String(err)}).`
}

// Ergibt den Rumpf für POST /api/import/readings/read. Wirft mit einem Satz für Menschen.
export async function buildListUpload(file: File, reader: ListPdfReader = listPdfReader, edge: number = LIST_EDGE): Promise<FormData> {
  const form = new FormData()
  if (isImage(file)) {
    form.append('pages', file, file.name)
    return form
  }
  if (!isPdf(file)) throw readable('Bitte wählen Sie ein PDF oder ein Foto (JPEG, PNG, WebP) der Ableseliste.')
  let doc: ListPdf
  try {
    doc = await reader.open(file)
  } catch (err) {
    throw readable(pdfMessage(err))
  }
  try {
    if (doc.pageCount > LIST_MAX_PAGES)
      throw readable(`Die Liste hat ${doc.pageCount} Seiten. Mietfuchs liest höchstens ${LIST_MAX_PAGES} Seiten auf einmal; teilen Sie das PDF bitte auf.`)
    const layout: (string | null)[] = []
    const shortened: number[] = []
    for (let n = 1; n <= doc.pageCount; n++) {
      const text = (await doc.text(n)).trim()
      if (text.length > LIST_PAGE_TEXT_MAX) shortened.push(n)
      if (text.length >= PDF_TEXT_MIN) layout.push(text.slice(0, LIST_PAGE_TEXT_MAX))
      else {
        layout.push(null)
        form.append('pages', await doc.image(n, edge), `seite-${n}.jpg`)
      }
    }
    form.append('layout', JSON.stringify(layout))
    if (shortened.length > 0) form.append('shortened', JSON.stringify(shortened))
    return form
  } catch (err) {
    throw readable(pdfMessage(err))
  } finally {
    doc.close()
  }
}
