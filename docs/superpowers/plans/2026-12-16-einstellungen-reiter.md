# Einstellungen in Reitern, Verlauf als Reiter: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Seite Einstellungen zeigt ihre Karten in sechs Reitern. Der Verlauf ist kein Eintrag der Seitenleiste mehr, sondern einer dieser Reiter.

**Architecture:** Grundlage ist der Baustein `Tabs` aus Schritt 1 (PR #993). Die Reiter stehen in `PAGE_VIEWS.einstellungen` (nav.ts). `verlauf` fällt aus `Tab` und `NAV` heraus und leitet über `RENAMED` auf `einstellungen:verlauf` weiter. Ein Sprung auf eine Karte (`section`) öffnet zuerst ihren Reiter.

**Tech Stack:** React 19, vitest/jsdom, Playwright-Skripte (browser-check, perf-check).

**Spec:** docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md (Abschnitte 2, 3 „Einstellungen“, 7 Schritt 2)

## Global Constraints

- Bezeichner englisch. Kommentare, Oberflächentexte und Testnamen deutsch. Nutzertexte siezen, Doku duzen. Keine Geviertstriche.
- Client-Importe ohne Endung, Importe aus `shared/` mit `.ts`. nav.ts importiert zur Laufzeit nichts aus dem Client (Node lädt es).
- Vor jedem Commit `npm run typecheck`. Commit nur bei grünem Exit-Status. `Refs #991`.
- Keine Änderung an Rechnung, Daten, API oder Migrationen.

## Review Focus

1. Ein Sprung auf eine Karte der Einstellungen (Cockpit „Vermieter und Bankverbindung“ → `landlord`, Backup-Erinnerung → `backup`, Update-Hinweis → `about`, KI-Fehler → `ai`, Anmeldung → `access`) landet im richtigen Reiter, und die Karte wird hervorgehoben.
2. Ein ungespeicherter Entwurf unter „Vermieter & Zahlung“ überlebt den Wechsel in einen anderen Reiter.
3. Ein gemerkter Sprung `verlauf` (alter Tab, alte Anleitung) führt auf Einstellungen › Verlauf.
4. Die Kontextzeile im Reiter „Verlauf“ nennt das Objekt (wie die bisherige Seite), in den übrigen Reitern nichts.
5. Nach einem Rücksprung im Verlauf lädt die App ihren Bestand neu (`onReverted`), wie bisher.

## Reiter

| Kennung | Beschriftung | Inhalt |
|---|---|---|
| `briefe` | Vermieter & Briefe | Vermieter & Zahlung, Anschreiben-Vorlage, zwei Vorlagen Mieterhöhung, Logo und Briefpapier, Umsatzsteuer |
| `ki` | KI-Belegauswertung | AiSettings |
| `daten` | Daten & Sicherung | Karte Daten & Sicherung, Rechtswerte (LawOverridesCard) |
| `verlauf` | Verlauf | `<Verlauf embedded>` |
| `zugang` | Zugang & Geräte | Kalender, Browser, Heimnetz, Mietfuchs im Heimnetz, Anmeldung |
| `ueber` | Über Mietfuchs | Karte Über Mietfuchs |

Karte → Reiter: `landlord`, `vat` → `briefe`; `ai` → `ki`; `backup` → `daten`; `access` → `zugang`; `about` → `ueber`.

---

### Task 1: Ziele und Seitenleiste

**Files:** client/src/nav.ts, nav.test.ts, App.tsx

- [ ] Failing test (nav.test.ts): `'Verlauf ist ein Reiter der Einstellungen'`. Er prüft `splitTarget('verlauf')` → `{ tab: 'einstellungen', view: 'verlauf' }` und `splitTarget('einstellungen:ki')` → `{ tab: 'einstellungen', view: 'ki' }`. Die Kennung `'verlauf'` steht nicht mehr in NAV, und `viewLabel('einstellungen','daten')` ist `'Daten & Sicherung'`.
- [ ] Umsetzen: `PAGE_VIEWS.einstellungen` mit den Beschriftungen der Tabelle, `'verlauf'` aus `Tab` und `NAV`, `RENAMED.verlauf = 'einstellungen:verlauf'`. In App.tsx entfällt die Zeile für `tab === 'verlauf'`.
- [ ] Typprüfung, Tests nav/belegeWege/uiRules. Commit mit Task 2 (übersetzt erst zusammen).

### Task 2: Seite Einstellungen mit Reitern

**Files:** client/src/pages/Einstellungen.tsx, Verlauf.tsx, App.tsx; neu client/src/settingsTabs.ts (Zuordnung Karte → Reiter, rein)

- [ ] Failing tests:
  - settingsTabs.test.ts: `tabOfSection` gibt für jede Karte den Reiter aus der Tabelle oben.
  - pages/Einstellungen.reiter.test.tsx:
    - `'Einstellungen: sechs Reiter, Vermieter & Briefe zuerst'`
    - `'Sprung auf die Karte Backup öffnet den Reiter Daten & Sicherung'` (focus `BACKUP_TARGET`)
    - `'Entwurf unter Vermieter & Zahlung überlebt den Reiterwechsel'`
    - `'Reiter Verlauf: Kontextzeile mit Objekt, ohne zweite Seitenüberschrift'`
    - `'Der Satz „im Verlauf“ wechselt in den Reiter'`
- [ ] Umsetzen. `useStoredTab('mietfuchs.einstellungen.reiter', SETTINGS_TABS, 'briefe', { page: 'einstellungen' })`. Die Panels hängen erst beim ersten Öffnen ein.
  - Ein `section`-Sprung setzt zuerst den Reiter. `useSectionJump` bekommt `ready` erst, wenn der Reiter stimmt.
  - Die Kontextzeile ist `property` im Reiter Verlauf, sonst `none`.
  - `Verlauf` bekommt `embedded` (ohne PageHeader, der bisherige Untertitel als erster Absatz) und `onReverted` aus App.tsx.
  - `onNavigate` entfällt.
- [ ] Die vorhandenen Einstellungstests öffnen ihren Reiter (Hilfsfunktion in client/src/testing/).
- [ ] Typprüfung, alle Tests zu Einstellungen, Verlauf und Sprungziele. Commit.

### Task 3: Texte, Skripte, Doku

- [ ] Texte, die die „Seite „Verlauf““ nennen (documentForm.ts, unitForm.ts, Einstellungen.tsx, shared/guides.ts:951, docs/*.md), nennen jetzt „Einstellungen, Reiter „Verlauf““. Anleitungstexte prüft guides.test.ts.
- [ ] browser-check.mjs: Auf jeder Seite mit Reitern wird jeder weitere Reiter als eigene Seite `<seite>-<reiter>` gemessen (axe, Breite, Felder). Danach geht es zurück auf den ersten Reiter. `--pages` kennt diese Kennungen.
- [ ] perf-check.mjs: Die Aktionen des Verlaufs laufen nach dem Klick auf den Reiter „Verlauf“ der Einstellungen.
- [ ] client/CLAUDE.md, scripts/CLAUDE.md, CHANGELOG.
- [ ] Volle Testreihe, Typprüfung. Commit.

**Vorlagen für Schreiben** (Ruling, korrigiert): Der Entwurf legt die Liste in Schritt 2, nicht in die Text-Regeln. Sie steht deshalb in diesem Schritt als Karte „Vorlagen für Schreiben“ mit je einer Zeile (TemplateRow), die Erklärung jeder Vorlage im Fenster.
