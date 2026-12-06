// @vitest-environment jsdom
import { expect, test } from 'vitest'

// Gelesen mit node:fs wie in printCss.test.ts (ein Import mit `?raw` ergäbe für CSS einen leeren Text); unter jsdom ist
// import.meta.url keine Datei, deshalb der Pfad ab dem Ordner des Clients, in dem vitest läuft.
const fsModule = 'node:fs'
const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: string, encoding: 'utf8') => string }
const css = fs.readFileSync('src/measure.css', 'utf8')

// measure.css begrenzt Fließtext in main auf 72ch. Welche Elemente die Regel trifft, prüft hier `matches` mit dem
// Selektor aus der Datei (jsdom rechnet keine Breiten). Durchsicht von fix/seitenbreite: Eine Zeile mit Text links und
// Betrag rechts (`p.flex`, Summenzeile der Steuer) und der Brief in der Vorschau (`.letter`, eigene Breite) gehören nicht dazu.
const selector = (/@media screen \{\s*([^{]+)\{\s*max-width: 72ch/.exec(css) ?? [])[1]?.trim() ?? ''

function hit(html: string): boolean {
  document.body.innerHTML = `<main>${html}</main>`
  const el = document.querySelector('[data-probe]') ?? document.body
  return el.matches(selector)
}

test('measure.css: Absatz ja, Zeile mit flex und Brief nein', () => {
  expect(selector).not.toBe('')
  expect(hit('<div class="card"><p data-probe>Text</p></div>')).toBe(true)
  expect(hit('<div class="card"><p data-probe class="flex justify-between">In 2026 abzuziehen <span>1,00 €</span></p></div>')).toBe(false)
  expect(hit('<div class="letter"><div class="letter-body"><p data-probe>Sehr geehrte …</p></div></div>')).toBe(false)
})
