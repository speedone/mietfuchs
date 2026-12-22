# Oberfläche

React 19 ohne Router: [App.tsx](src/App.tsx) schaltet per State zwischen den Seiten (`pages/`),
gruppiert nach Arbeitsphase in der Seitenleiste; Objekt und Zeitraum liegen in `PropertyProvider`
([src/property.tsx](src/property.tsx)) und `PeriodProvider` ([src/period.tsx](src/period.tsx)).
`api()` und die Helfer `parseEuro`, `fmtEuro`, `fmtDate` stehen in [src/api.ts](src/api.ts). Dark
Mode über `data-theme` auf `<html>`; **gedruckt wird immer hell**. PWA-Manifest und Icons in
`public/` (erzeugt von `server/scripts/make-icons.mjs`). Druck und PDF laufen über die Druckfunktion
des Browsers; Belege rendert pdf.js ([src/pdf.ts](src/pdf.ts)) **in der legacy-Fassung**
(`pdfjs-dist/legacy/build`), sonst bräuchte es die neuesten Browser (pdfIntake.pdfjs.test.ts wacht
darüber). Die Assets kopiert `vite-plugin-static-copy` nach `dist/pdfjs/`.

## Wo was steht

Regeln je Thema stehen in `.claude/rules/` und laden mit den passenden Dateien. Hintergrund und Entscheidungen stehen in
`docs/entwicklung/`; vor einer größeren Änderung den passenden Abschnitt über seine Überschrift suchen und nur ihn lesen:

- [oberflaeche-navigation.md](../docs/entwicklung/oberflaeche-navigation.md): Navigation, Seitenkopf, Reiter, Seitenleiste, Suche, Anmeldung
- [oberflaeche-hinweise.md](../docs/entwicklung/oberflaeche-hinweise.md): Hinweise, Leerzustände, Druck, Lexikon, Anleitungen
- [oberflaeche-bausteine.md](../docs/entwicklung/oberflaeche-bausteine.md): Stile und Tokens, Formulare, Fenster, Rückfragen, Knöpfe, Karten, Entwürfe, Schreibweisen
