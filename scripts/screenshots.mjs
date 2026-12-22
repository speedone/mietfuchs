// Die Bildschirmfotos für das README (docs/screenshots/), reproduzierbar und zu jedem Release neu
// auszuführen:
//
//   npx playwright install chromium   # einmalig, lädt den Browser für Playwright
//   npm run screenshots               # baut die Oberfläche, startet einen Server, fotografiert
//   npm run screenshots -- --skip-build   # ohne den Bau, wenn client/dist schon aktuell ist
//
// Server und Beispielbestand kommen aus demo-stock.mjs, denselben nimmt der Browserlauf
// (browser-check.mjs). Dort steht auch, welche Angaben der Server bekommt; **alle Daten sind erfunden**.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { YEAR, loadPlaywright, startDemo } from './demo-stock.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : fallback
}
const OUT = path.resolve(root, opt('out', 'docs/screenshots'))
const SKIP_BUILD = argv.includes('--skip-build')
// Feste Größe, damit die Bilder von Release zu Release vergleichbar bleiben
const VIEWPORT = { width: 1440, height: 900 }
const SCALE = Number(opt('scale', '1'))

// Die Mieten des laufenden Jahres bis heute. Der gemeinsame Beispielbestand lässt sie weg, weil Druckprüfung und
// Browserlauf offene Monate brauchen (Zahlungserinnerung, Ratenvereinbarung); auf den Bildern fragte das Mietkonto sonst,
// ob die Mieten in einem anderen Programm eingehen (#1119).
/** @type {Record<string, number>} */
const MONTHLY = { 'Anna Becker': 93000, 'Lea Schneider': 79000, 'Familie Yilmaz': 128000, 'Markus Klein': 6000, 'Sophie Wagner': 95000 }
/** @param {any} api @param {string[]} properties */
async function payCurrentYear(api, properties) {
  const now = new Date()
  const months = now.getDate() >= 3 ? now.getMonth() + 1 : now.getMonth()
  const paid = new Set()
  for (const property of properties) {
    for (const t of await api.get(`/api/tenancies?property=${property}`)) {
      const amountCents = MONTHLY[t.tenantName]
      if (amountCents === undefined || t.end) continue
      paid.add(t.tenantName)
      for (let m = 1; m <= months; m++) {
        await api.post(`/api/payments?property=${property}`, { tenancyId: t.id, date: `${YEAR + 1}-${String(m).padStart(2, '0')}-03`, amountCents })
      }
    }
  }
  const missing = Object.keys(MONTHLY).filter((name) => !paid.has(name))
  if (missing.length > 0) throw new Error(`Im Beispielbestand fehlen: ${missing.join(', ')}`)
}

// ---------- Fotografieren ----------
async function shoot(browser, base) {
  const context = await browser.newContext({
    viewport: VIEWPORT, deviceScaleFactor: SCALE, colorScheme: 'light', locale: 'de-DE', timezoneId: 'Europe/Berlin',
  })
  // Helles Design fest, das erste Objekt gewählt
  await context.addInitScript(() => {
    try {
      localStorage.setItem('nka-theme', 'light')
    } catch {
      // ohne Speicher gilt das System, und das ist hier hell
    }
  })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', (err) => problems.push(`Fehler in der Seite: ${err.message}`))
  page.on('console', (msg) => { if (msg.type() === 'error') problems.push(`Konsole: ${msg.text()}`) })
  await page.goto(base)
  await page.getByRole('button', { name: 'Cockpit' }).waitFor()

  const settle = async () => {
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(400)
  }
  const go = async (label, { discard = false } = {}) => {
    await page.setViewportSize(VIEWPORT)
    await page.locator('nav.sidebar').getByRole('button', { name: label, exact: false }).first().click()
    if (discard) await page.getByRole('button', { name: 'Verwerfen', exact: true }).click()
    await settle()
    // Der Klick rollt die Seitenleiste mit, wenn der Eintrag unten steht; das Logo gehört ins Bild
    await page.evaluate(() => {
      const win = /** @type {any} */ (globalThis)
      win.scrollTo(0, 0)
      win.document.querySelector('nav.sidebar')?.scrollTo(0, 0)
    })
  }
  // Ein Element oben ins Bild holen, mit etwas Luft darüber
  const scrollTo = async (locator, gap = 24) => {
    await locator.evaluate((el, g) => {
      const win = /** @type {any} */ (globalThis)
      win.scrollTo(0, el.getBoundingClientRect().top + win.scrollY - g)
    }, gap)
    await page.waitForTimeout(200)
  }
  // Höher als der Bildschirm, wo das Wesentliche einer Seite sonst unter dem Rand läge
  const tall = async (height) => {
    await page.setViewportSize({ width: VIEWPORT.width, height })
    await settle()
  }
  const save = async (name) => {
    // Nichts Rotes im Bild: eine Fehlermeldung der Oberfläche hält das Skript an
    const alert = page.locator('.error, [role="alert"].error')
    if (await alert.count()) throw new Error(`${name}: Fehlermeldung im Bild: ${await alert.first().innerText()}`)
    const file = path.join(OUT, `${name}.png`)
    await page.screenshot({ path: file })
    console.log(`  ✓ ${path.relative(root, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`)
  }

  await settle()
  await save('cockpit')

  // Das Suchfenster der globalen Suche (#1060) über dem Cockpit, mit Treffern zu „lindenweg“
  await page.locator('nav.sidebar').getByRole('button', { name: /^Suchen …/ }).click()
  await page.locator('dialog.search-dialog').getByRole('combobox', { name: 'Suchen' }).fill('lindenweg')
  await page.locator('dialog.search-dialog [role="option"]').first().waitFor()
  await settle()
  await save('suche')
  await page.keyboard.press('Escape')
  await page.locator('dialog.search-dialog').waitFor({ state: 'detached' })

  await go('Abrechnung')
  // Die Vorschau des ersten Mieters mit dem Rechenweg, oben die Aufstellung mit ihren ersten Zeilen
  await page.getByRole('button', { name: /^Ansehen/ }).first().click()
  await page.getByRole('checkbox', { name: 'Rechenweg zeigen' }).check()
  await scrollTo(page.locator('.card.statement:not(.statement-hidden) table').first(), 120)
  await save('abrechnung')

  await go('Mietkonto')
  await save('mietkonto')

  await go('Kosten')
  await save('kosten')

  // Seit #991 ein Reiter der Seite Kosten
  await page.getByRole('tab', { name: 'Überblick & Vorjahr' }).click()
  await save('kostenvergleich')

  // Mit Eigennutzung: Werbungskosten je Position aufgeteilt in privat und abziehbar
  await go('Steuer (Anlage V)')
  await tall(1700)
  await save('steuer')

  await go('Zähler')
  await save('zaehler')

  // Die Kacheln der Berichte, nach Fragen geordnet (#1128)
  await go('Berichte')
  await page.getByRole('heading', { name: 'Was kostet mein Haus?' }).waitFor()
  await save('berichte')

  await go('Stammdaten')
  await save('stammdaten')

  // Unterlagen, Ansicht „Nach Kostenart“ (#802, vorher Ordner der Seite Belege): Belegabdeckung, Mappen und die Register
  await go('Unterlagen')
  await page.locator('main').getByLabel('Ansicht').selectOption('category')
  await tall(1500)
  await page.waitForFunction(() => {
    // Im Browser ausgeführt; scripts/tsconfig.json kennt die Typen des DOM nicht
    // Seit #449 rendern nur Vorschauen, die ins Bild kommen; gewartet wird auf die sichtbaren
    const win = /** @type {any} */ (globalThis)
    const thumbs = [...win.document.querySelectorAll('.receipt-thumb')].filter((/** @type {any} */ t) => {
      const r = t.getBoundingClientRect()
      return r.bottom > 0 && r.top < win.innerHeight
    })
    return thumbs.length > 0 && thumbs.every((/** @type {any} */ t) => {
      const img = t.querySelector('img')
      return img ? img.complete && img.naturalWidth > 0 : t.textContent?.trim() !== '…'
    })
  }, undefined, { timeout: 30000 })
  await save('belegordner')

  // Die offene Auswertung im Eingang: Ampel je Zeile, Vorschlag zum Verknüpfen, der Beleg daneben
  await go('Eingang')
  const review = page.locator('[data-view="eingang"] .card', { hasText: 'bitte prüfen' }).first()
  await review.waitFor()
  // Die Rechnung gehört zur Position, die schon aus dem Vorjahr dasteht: verknüpfen statt doppelt
  // anlegen, dann zeigt die Vorschau, was mit der Position geschieht
  const action = review.locator('select').filter({ has: page.locator('option[value^="link:"]') }).first()
  const link = await action.locator('option[value^="link:"]').first().getAttribute('value')
  if (!link) throw new Error('Die Auswertung bietet kein Verknüpfen an.')
  await action.selectOption(link)
  // Die Tabelle passt bei 1440 px ohne seitliches Rollen (M10 aus #341)
  const fits = await review.locator('.assessment-table').evaluate((table) => {
    const wrap = table.parentElement
    return wrap ? wrap.scrollWidth <= wrap.clientWidth + 1 : true
  })
  if (!fits) throw new Error('Auswertung prüfen: Die Tabelle muss bei 1440 px seitlich rollen (M10 aus #341).')
  await review.getByRole('button', { name: 'Vorschau' }).click()
  await review.locator('[aria-label="Vorschau"]').waitFor()
  await tall(1000)
  await save('auswertung-pruefen')

  // Die Startansicht der Hilfe (#488): Suche, Anleitungen je Vermietungsart als Kacheln, Themen des Lexikons
  // Die gewählte Aktion der Auswertung ist ein offener Entwurf (#355): Der Seitenwechsel fragt seit #356
  // nach, und die Aufnahme verwirft ihn ausdrücklich, statt dass die Rückfrage das Skript ausbremst.
  await go('Hilfe & Begriffe', { discard: true })
  await page.getByRole('heading', { name: 'Ihr Objekt' }).waitFor()
  await settle()
  await save('hilfe')

  // Die Musterseite (#346 Schritt 12): alle Bausteine, hell und dunkel, als ganze Seite. Nicht über `save`, denn eine
  // Fehlermeldung gehört dort zum Muster. Das README verlinkt diese Bilder nicht; sie zeigen, was sich an einem
  // Baustein geändert hat.
  for (const [name, query] of [['muster-hell', ''], ['muster-dunkel', '=dunkel']]) {
    await page.goto(`${base}/?muster${query}`)
    await page.getByRole('heading', { name: 'Musterseite', level: 1 }).waitFor()
    await settle()
    const file = path.join(OUT, `${name}.png`)
    await page.screenshot({ path: file, fullPage: true })
    console.log(`  ✓ ${path.relative(root, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`)
  }

  await context.close()
  if (problems.length) throw new Error(`Die Oberfläche hat Fehler gemeldet:\n${problems.join('\n')}`)
}

async function main() {
  const { chromium } = await loadPlaywright()
  if (!SKIP_BUILD) {
    console.log('Oberfläche bauen …')
    execSync('npm run build', { cwd: root, stdio: 'inherit' })
  }
  if (!fs.existsSync(path.join(root, 'client', 'dist', 'index.html'))) {
    throw new Error('client/dist fehlt. Bitte ohne --skip-build ausführen.')
  }
  fs.mkdirSync(OUT, { recursive: true })
  /** @type {{ base: string, stop: () => Promise<unknown> } | null} */
  let demo = null
  /** @type {import('playwright').Browser | null} */
  let browser = null
  try {
    // Eingebaute Felder wie das Monatsfeld nehmen die Sprache des Browsers, nicht `locale` des
    // Kontexts; ohne die Angabe stand dort auf einem englischen System „October 2026“.
    browser = await chromium.launch({ args: ['--lang=de-DE'], env: { ...process.env, LANG: 'de_DE.UTF-8' } })
    // Die Belege druckt derselbe Browser, der danach fotografiert (Bestand in demo-stock.mjs)
    const printer = await browser.newPage()
    const pdf = async (html) => {
      await printer.setContent(html)
      return printer.pdf({ format: 'A4', printBackground: true })
    }
    console.log(`Beispielbestand anlegen (Abrechnungsjahr ${YEAR}) …`)
    const started = await startDemo({ pdf, prefix: 'mietfuchs-screenshots-' })
    demo = started
    await printer.close()
    console.log(`Fotografieren nach ${path.relative(root, OUT)}/ …`)
    await payCurrentYear(started.api, Object.values(started.ids))
    await shoot(browser, started.base)
  } finally {
    await browser?.close()
    await demo?.stop()
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : err}`)
  process.exitCode = 1
})
