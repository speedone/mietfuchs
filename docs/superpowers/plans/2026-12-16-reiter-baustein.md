# Reiter-Baustein und Sprünge mit Reiter (Schritt 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ein Baustein `Tabs` für Reiter, auf den Ausstattung & Wartung umzieht, und Sprünge der Form `seite:reiter`
(auch aus Anleitungen), damit die Schritte 2 bis 7 Seiten in Reiter teilen können, ohne Sprünge zu verlieren.

**Architecture:** Reine Logik (Tastatur, gemerkte Wahl) in `client/src/tabs.ts`, Darstellung in
`client/src/components/Tabs.tsx` (`Tabs`, `TabPanel`, `useStoredTab`). Ein Sprung in einen Reiter läuft über einen
kleinen Kontext `ViewJump` (App.tsx setzt ihn in `navigate`, `useStoredTab` verbraucht ihn), wie heute `categoryJump`
für die Unterlagen. Die Reiter je Seite stehen als Liste in `nav.ts` (`PAGE_VIEWS`), `splitTarget` prüft dagegen.

**Tech Stack:** React 19, TypeScript (strict, `verbatimModuleSyntax`, `erasableSyntaxOnly`), vitest + jsdom, Tailwind.

**Spec:** docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md (Abschnitt 2 „Der Baustein Reiter“,
Abschnitt 5 „Wächter“, Abschnitt 7 Schritt 1). Issue #991.

## Global Constraints

- Bezeichner englisch, Kommentare, Oberflächentexte und Testnamen deutsch; Nutzertexte siezen; keine Geviertstriche (—).
- Client-Importe ohne Endung, Importe aus `shared/` mit `.ts`; reine Typimporte mit `import type`; kein `enum`.
- Keine Änderung an Server, Rechnung, Daten, API. Die Seitenleiste bleibt in diesem Schritt unverändert (16 Einträge).
- Vor jedem Commit: `npm run typecheck` und die betroffenen Tests grün (Exit-Status prüfen, nicht hinter `grep`).
- Commits enden mit `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; Issue als `Refs #991`.

## Review Focus

1. **Sprung in einen Reiter, während die Seite schon offen ist** (Nutzer steht auf Wartung „Geräte“, folgt einer
   Anleitung auf „Anstehend“): Der Reiter wechselt, ohne dass die Seite neu aufgebaut wird. Test in Task 3.
2. **Gemerkte Kennung, die es nicht mehr gibt** (sessionStorage `mietfuchs.wartung.reiter = 'kosten'` oder Müll):
   Wartung öffnet „Anstehend“, wirft nicht. Test in Task 2.
3. **Entwurf in einem Reiter überlebt den Wechsel** (Formular in „Geräte“ angefangen, nach „Erledigt“ und zurück): Der
   Entwurf steht noch da. Test in Task 1 (Panel bleibt eingehängt).
4. **Tastatur**: Pfeil rechts auf dem letzten Reiter springt zum ersten, Home/End, Fokus folgt; andere Tasten (Tab,
   Enter) bleiben unberührt. Test in Task 1.
5. **Ungültiges Ziel** (`wartung:foo`, `kosten:ordner`) wirft weiter laut, statt still auf die Seite zu fallen.
   Test in Task 3.

---

### Task 1: Baustein `Tabs` mit gemerkter Wahl

**Files:**
- Create: `client/src/tabs.ts`, `client/src/components/Tabs.tsx`
- Test: `client/src/tabs.test.ts`, `client/src/components/Tabs.test.tsx`

**Interfaces:**
- Produces (`tabs.ts`):
  - `nextTab<T extends string>(ids: readonly T[], current: T, key: string): T | null` (ArrowLeft/ArrowRight mit
    Umlauf, Home, End; sonst `null`)
  - `readStoredTab<T extends string>(raw: string | null, ids: readonly T[], fallback: T, migrate?: (raw: string) => T | null): T`
- Produces (`components/Tabs.tsx`):
  - `type TabDef<T extends string> = { id: T; label: string; count?: number; attention?: boolean }`
  - `useStoredTab<T extends string>(storageKey: string, ids: readonly T[], fallback: T, opts?: { page?: Tab; migrate?: (raw: string) => T | null }): [T, (t: T) => void]`
    (liest `sessionStorage` einmal, schreibt bei jeder Wahl, ohne Speicher still weiter; `page` wird in Task 3 genutzt)
  - `default function Tabs<T extends string>(p: { label: string; idPrefix: string; tabs: readonly TabDef<T>[]; value: T; onChange: (t: T) => void }): JSX.Element`
    (rendert nur die `tablist`; Klassen wie heute in Wartung.tsx Zeile 256-262; `overflow-x-auto` statt `flex-wrap`;
    nach Wechsel den gewählten mit `scrollIntoView?.({ block: 'nearest', inline: 'nearest' })` ins Bild)
  - `function TabPanel<T extends string>(p: { idPrefix: string; id: T; value: T; keepMounted?: boolean; children: ReactNode }): JSX.Element | null`
    (`role="tabpanel"`, `id={`${idPrefix}-${id}`}`, `aria-labelledby={`${idPrefix}-tab-${id}`}`, `tabIndex={0}`,
    `hidden` wenn nicht gewählt; ohne `keepMounted` erst beim ersten Öffnen eingehängt, danach eingehängt)
- Ids: Reiter `${idPrefix}-tab-${id}`, Panel `${idPrefix}-${id}` (wie heute `wartung-tab-…`, `wartung-…`).
- Zahl: `<span className="ml-1 text-s text-muted">{count}</span>`; Punkt: `<span aria-hidden>●</span>` plus
  `<span className="sr-only">, etwas offen</span>`.

- [ ] **Step 1: Failing tests für `tabs.ts`**

```ts
test('Pfeiltasten laufen um, Home und End springen an die Enden, andere Tasten nicht', () => {
  const ids = ['a', 'b', 'c'] as const
  expect(nextTab(ids, 'c', 'ArrowRight')).toBe('a')
  expect(nextTab(ids, 'a', 'ArrowLeft')).toBe('c')
  expect(nextTab(ids, 'b', 'Home')).toBe('a')
  expect(nextTab(ids, 'b', 'End')).toBe('c')
  expect(nextTab(ids, 'b', 'Tab')).toBeNull()
  expect(nextTab(ids, 'b', 'Enter')).toBeNull()
})
test('gemerkte Kennung: gültig, alt (weitergeleitet) oder unbekannt', () => {
  const ids = ['anstehend', 'geraete'] as const
  expect(readStoredTab('geraete', ids, 'anstehend')).toBe('geraete')
  expect(readStoredTab('quatsch', ids, 'anstehend')).toBe('anstehend')
  expect(readStoredTab(null, ids, 'anstehend')).toBe('anstehend')
  expect(readStoredTab('ausstattung', ids, 'anstehend', (r) => (r === 'ausstattung' ? 'geraete' : null))).toBe('geraete')
})
```

- [ ] **Step 2:** `npm --prefix client test -- tabs` → FAIL (Modul fehlt).
- [ ] **Step 3:** `tabs.ts` implementieren.
- [ ] **Step 4: Failing Komponententests** in `components/Tabs.test.tsx` (kleine Testseite mit drei Reitern „Eins“,
  „Zwei“ (count 5), „Drei“ (attention), Panel „Zwei“ enthält ein `<input aria-label="Entwurf">`):
  - `'Reiter: Klick wählt, aria-selected und wandernder tabIndex folgen'`: Klick auf „Zwei“ → `aria-selected="true"`,
    `tabIndex` 0 nur dort, Panel „Zwei“ sichtbar, „Eins“ `hidden`.
  - `'Reiter: Pfeil rechts wählt den nächsten und setzt den Fokus'`: Fokus auf „Drei“, ArrowRight → „Eins“ gewählt und
    `document.activeElement`.
  - `'Reiter: ein Entwurf im Panel überlebt den Wechsel'`: in „Zwei“ tippen „abc“, zu „Drei“ und zurück → Wert „abc“.
  - `'Reiter: ein Panel wird erst beim ersten Öffnen eingehängt, mit keepMounted sofort'`: Panel „Drei“ ohne
    `keepMounted` ist vor dem ersten Öffnen nicht im DOM, danach (auch nach Wechsel weg) im DOM.
  - `'Reiter: Zahl und Punkt, der Punkt mit Text für Vorleser'`: Reiter „Zwei“ hat Namen „Zwei 5“, „Drei“ „Drei, etwas offen“.
  - `'Reiter: die Wahl gilt je Sitzung'`: `useStoredTab('test.reiter', …)` wählt „Zwei“ → `sessionStorage['test.reiter'] === 'zwei'`; neu gerendert startet auf „Zwei“; mit werfendem `sessionStorage.getItem` startet auf dem Fallback.
- [ ] **Step 5:** `npm --prefix client test -- Tabs` → FAIL.
- [ ] **Step 6:** `components/Tabs.tsx` implementieren (Kopfkommentar: Zweck, Vorbild Wartung, Regel „erst beim
  ersten Öffnen einhängen, dann eingehängt“ mit Verweis auf das Konzept).
- [ ] **Step 7:** Tests und `npm run typecheck` grün.
- [ ] **Step 8:** Commit `Reiter: Baustein Tabs mit gemerkter Wahl (Refs #991)`.

### Task 2: Ausstattung & Wartung auf den Baustein

**Files:**
- Modify: `client/src/pages/Wartung.tsx` (Zeilen 46-66 `storedView`/`TAB_KEY`, 93-98 Zustand, 109-119 `onKey`/`tabs`,
  256-262 Reiterleiste, Panels ab 264)
- Test: `client/src/pages/Wartung.test.tsx` (vorhandene Tests bleiben unverändert grün)

**Interfaces:**
- Consumes: `useStoredTab`, `Tabs`, `TabPanel` aus Task 1; `maintenanceTabFor` (gibt `{ tab }` oder `{ page }`).
- `useStoredTab('mietfuchs.wartung.reiter', MAINTENANCE_TABS, 'anstehend', { page: 'wartung', migrate: (r) => { const t = maintenanceTabFor(r); return t && 'tab' in t ? t.tab : null } })`
- Panels mit `keepMounted` (heutiges Verhalten, die Seitentests rechnen damit); `idPrefix: 'wartung'`,
  `label: 'Ansicht von Ausstattung und Wartung'`.

- [ ] **Step 1: Failing test** in `Wartung.test.tsx`:
  `'Wartung: eine gemerkte frühere Kennung oder Müll öffnet einen gültigen Reiter'`: `sessionStorage` auf `'ausstattung'`
  → Reiter „Geräte“ gewählt; auf `'kosten'` und `'xyz'` → „Anstehend“. (Läuft heute schon für 'ausstattung' grün; der
  Test sichert den Umbau ab. Rot machen durch vorübergehendes Weglassen von `migrate` prüfen.)
- [ ] **Step 2:** Wartung umbauen: `storedView`, `TAB_KEY`-Schreiben, `onKey`, `tabs`-Ref und das eigene `tablist`
  entfallen; `setView` kommt aus `useStoredTab`. Der Kopfkommentar nennt den Baustein.
- [ ] **Step 3:** `npm --prefix client test -- Wartung wartung` und `npm run typecheck` grün.
- [ ] **Step 4:** Commit `Ausstattung & Wartung nutzt den Baustein Tabs (Refs #991)`.

### Task 3: Sprünge der Form `seite:reiter`

**Files:**
- Modify: `client/src/nav.ts` (`NavTarget`, `RENAMED`, `splitTarget`, neu `PAGE_VIEWS`, `viewLabel`)
- Create: `client/src/viewJump.tsx`
- Modify: `client/src/components/Tabs.tsx` (`useStoredTab` verbraucht den Sprung), `client/src/App.tsx` (`navigate`,
  Provider)
- Test: `client/src/nav.test.ts`, `client/src/components/Tabs.test.tsx`

**Interfaces:**
- `nav.ts`:
  - `export const PAGE_VIEWS = { wartung: MAINTENANCE_TAB_LABELS, unterlagen: { ordner: 'Nach Kostenart' } } as const satisfies Partial<Record<Tab, Readonly<Record<string, string>>>>`
  - `export type NavTarget = Tab | { [P in keyof typeof PAGE_VIEWS]: \`${P}:${keyof (typeof PAGE_VIEWS)[P] & string}\` }[keyof typeof PAGE_VIEWS]`
  - `splitTarget(target: NavTarget | string): { tab: Tab; view: string | null }` (prüft `view` gegen `PAGE_VIEWS[tab]`,
    wirft sonst wie heute); `BelegeView` bleibt als Typ für die Unterlagen.
  - `viewLabel(tab: Tab, view: string): string` (Beschriftung aus `PAGE_VIEWS`, wirft bei Unbekanntem)
- `viewJump.tsx`:
  - `type ViewJump = { tab: Tab; view: string; seq: number }`
  - `ViewJumpProvider({ value, onDone, children })`, `useViewJump(page: Tab | undefined): { view: string; done: () => void } | null`
- `useStoredTab(..., { page })`: Ist ein Sprung für `page` da und `view` in `ids`, wählt es ihn (und merkt ihn) und
  ruft `done()`; sonst nichts.
- App.tsx `navigate`: `unterlagen:ordner` bleibt bei `setCategoryJump`; jeder andere `view` setzt
  `setViewJump({ tab: t, view, seq: n + 1 })`. Der Provider umschließt die Seiten innerhalb des `Fragment`.

- [ ] **Step 1: Failing tests** in `nav.test.ts`:
```ts
test('Sprung in einen Reiter: seite:reiter, Ansicht der Unterlagen bleibt, Ungültiges wirft', () => {
  expect(splitTarget('wartung:geraete')).toEqual({ tab: 'wartung', view: 'geraete' })
  expect(splitTarget('wartung')).toEqual({ tab: 'wartung', view: null })
  expect(splitTarget('unterlagen:ordner')).toEqual({ tab: 'unterlagen', view: 'ordner' })
  expect(() => splitTarget('wartung:foo')).toThrow()
  expect(() => splitTarget('kosten:ordner')).toThrow()
  expect(() => splitTarget('wartung:geraete:x')).toThrow()
  expect(viewLabel('wartung', 'erledigt')).toBe('Erledigt & Schäden')
})
```
  und in `Tabs.test.tsx`: `'Reiter: ein Sprung wählt den Reiter, auch wenn die Seite schon offen ist'` (Testseite mit
  `page: 'wartung'` im `ViewJumpProvider`; erst ohne Sprung „anstehend“, dann `value={{ tab: 'wartung', view:
  'erledigt', seq: 1 }}` neu gerendert → „Erledigt“ gewählt, `onDone` einmal gerufen; ein Sprung für eine andere Seite
  ändert nichts).
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** `nav.ts`, `viewJump.tsx`, `useStoredTab`, App.tsx umsetzen.
- [ ] **Step 4:** `npm --prefix client test -- nav Tabs belegeWege Wartung` und `npm run typecheck` grün.
- [ ] **Step 5:** Commit `Sprünge nennen den Reiter: seite:reiter (Refs #991)`.

### Task 4: Anleitungen springen in den Reiter

**Files:**
- Modify: `shared/guides.ts` (`GuideStep`, Schritte der Rauchwarnmelder-Anleitung Zeilen 978-979)
- Modify: `client/src/nav.ts` (neu `guideStepTarget`), `client/src/App.tsx` (`followStep`), `client/src/pages/Hilfe.tsx`
  (Zeile 662, Beschriftung)
- Test: `client/src/nav.test.ts`, `client/src/pages/Hilfe.test.tsx`

**Interfaces:**
- `GuideStep` bekommt `view?: string` mit Kommentar „Reiter der Seite; geprüft im Client (uiRules S35)“. Kein
  Reiter-Typ in `shared/`: Die Reiter sind Sache des Clients.
- `nav.ts`: `guideStepTarget(s: { page?: GuidePage; view?: string }): NavTarget | null` (ohne `page` `null`; mit
  `view` `${page}:${view}`, durch `splitTarget` geprüft) und `guideStepLabel(s): string` („Ausstattung & Wartung ·
  Geräte“, ohne `view` nur die Seite).
- Schritte: Zeile 978 `view: 'geraete'`, Zeile 979 `view: 'anstehend'`.
- Hilfe: Knopf „Zu {guideStepLabel(s)} →“; App `followStep` navigiert zu `guideStepTarget(s)`.

- [ ] **Step 1: Failing tests:**
  - `nav.test.ts`: `'Anleitung: Schritt mit Reiter'` → `guideStepTarget({ page: 'wartung', view: 'geraete' })` ist
    `'wartung:geraete'`, `guideStepLabel(…)` ist `'Ausstattung & Wartung · Geräte'`, ohne `view` `'wartung'` bzw.
    `'Ausstattung & Wartung'`, `guideStepTarget({ page: 'wartung', view: 'x' })` wirft.
  - `Hilfe.test.tsx`: in der Anleitung zu den Rauchwarnmeldern steht der Knopf „Zu Ausstattung & Wartung · Geräte →“
    (Anleitung über die vorhandenen Hilfstests öffnen; Kennung der Anleitung in `shared/guides.ts` nachsehen).
- [ ] **Step 2:** Tests → FAIL. **Step 3:** umsetzen. **Step 4:** `npm test` (Server prüft `GUIDE_PAGES` weiter,
  `server/test/guides.test.ts`) und `npm run typecheck` grün.
- [ ] **Step 5:** Commit `Anleitungen springen in den Reiter (Refs #991)`.

### Task 5: Wächter S35 (Reiter) und S36 (Ziele), Doku

**Files:**
- Modify: `client/src/uiRules.test.ts` (nach S34), `client/CLAUDE.md` (Abschnitt „Navigation und Seitenkopf“, neuer
  Punkt „Reiter“), `CHANGELOG.md` (nur wenn sichtbar: Knopf der Anleitung nennt den Reiter)

**Interfaces:** Consumes `PAGE_VIEWS`, `splitTarget`, `guideStepTarget`, `RENAMED` (dafür `RENAMED` exportieren).

- [ ] **Step 1: Wächter schreiben** (jeder mit Probe, dass der Prüfer etwas findet, wie S22):
  - `'S35: Reiter nur über den Baustein'`: `role="tablist"` kommt in keiner Quelle außer `./components/Tabs.tsx` vor;
    Probe: in Tabs.tsx gefunden.
  - `'S36: Jedes Ziel ist gültig'`: jedes `GUIDES[*].steps[*]` mit `page` ergibt `guideStepTarget` ohne Wurf; jedes Ziel
    aus `RENAMED` besteht `splitTarget`; für jede Seite in `PAGE_VIEWS` und jeden Reiter `splitTarget(\`${p}:${v}\`)`.
- [ ] **Step 2:** Prüfen, dass S35 rot wird, wenn man in einer Testquelle vorübergehend ein `role="tablist"` ergänzt
  (danach entfernen).
- [ ] **Step 3:** client/CLAUDE.md: Reiter-Baustein (Dateien, Regeln: erst beim ersten Öffnen eingehängt außer
  `keepMounted`, je Sitzung gemerkt, Sprung `seite:reiter` über `PAGE_VIEWS`, Wächter S35/S36).
- [ ] **Step 4:** `npm run typecheck && npm test` grün (ganzer Lauf, Exit-Status 0).
- [ ] **Step 5:** Commit `Wächter für Reiter und Ziele, Doku (Refs #991)`.

### Abschluss

- [ ] Durchsicht mit frischem Kontext über `origin/main..HEAD` (CLAUDE.md „Durchsicht vor jedem PR“), Befunde mit vorher
  rotem Test beheben.
- [ ] PR auf `main` mit `Refs #991`, Befunde der Durchsicht in der Beschreibung.
