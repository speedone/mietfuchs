// Einfügen in ein einzeiliges Feld (Praxistest 0.22): Der Browser streicht Zeilenumbrüche ersatzlos, aus „Lindenweg 2“ und
// „12345 Musterstadt“ wird „Lindenweg 212345 Musterstadt“. Enthält der eingefügte Text Umbrüche, werden sie Kommas
// (`pastedAsLine`), eingesetzt an der Stelle der Auswahl.
import type { ClipboardEvent } from 'react'
import { pastedAsLine } from '../../shared/invoiceAddress.ts'

export function pasteAsLine(set: (value: string) => void) {
  return (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text')
    if (!/[\r\n]/.test(text)) return
    e.preventDefault()
    const el = e.currentTarget
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? start
    set(el.value.slice(0, start) + pastedAsLine(text) + el.value.slice(end))
  }
}
