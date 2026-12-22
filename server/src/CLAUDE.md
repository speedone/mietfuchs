# Server: Berechnung, Routen und Fachliches

Regeln je Thema stehen in `.claude/rules/` und laden mit den passenden Dateien. Hintergrund und Entscheidungen stehen in
[docs/entwicklung/](../../docs/entwicklung/README.md): vor einer größeren Änderung den passenden Abschnitt über seine
Überschrift suchen (`grep -n '^## '`) und nur ihn lesen, nicht die ganze Datei.

| Arbeit an | Hintergrund |
| --- | --- |
| Verteilung, Zähler, Staffeln, Kleinreparaturen | [verteilung.md](../../docs/entwicklung/verteilung.md) |
| Mietkonto, Forderungen, Hauswarttätigkeiten | [mietkonto.md](../../docs/entwicklung/mietkonto.md) |
| Steuer (Anlage V) | [steuer.md](../../docs/entwicklung/steuer.md) |
| Heizung | [docs/heizung.md](../../docs/heizung.md) |
| Kostenpositionen | [kosten.md](../../docs/entwicklung/kosten.md) |
| Belege, Belegbuchung | [belege.md](../../docs/entwicklung/belege.md) |
| KI-Belegauswertung | [ai/CLAUDE.md](ai/CLAUDE.md) |
| Kaution, Ratenvereinbarung | [kaution-raten.md](../../docs/entwicklung/kaution-raten.md) |
| Mieterhöhung | [mieterhoehung.md](../../docs/entwicklung/mieterhoehung.md) |
| Anschreiben, Zahlungs-QR-Code, IBAN | [schreiben.md](../../docs/entwicklung/schreiben.md) |
| Ausstattung, Wartung, Schäden, Dokumente | [ausstattung-dokumente.md](../../docs/entwicklung/ausstattung-dokumente.md) |
| Kontoauszug, Einlesen aus Tabellen | [kontoauszug-tabellen.md](../../docs/entwicklung/kontoauszug-tabellen.md) |
| Objekte, Archivieren, Verschieben | [objekte.md](../../docs/entwicklung/objekte.md) |
| Abrechnungszeitraum, Fristen, Termine | [zeitraum-fristen.md](../../docs/entwicklung/zeitraum-fristen.md) |
| Routen, Schnappschuss, Hinweise, Rechtsregister, Testgriffe | [api.md](../../docs/entwicklung/api.md) |
| Anmeldung und Zugriff | [anmeldung.md](../../docs/entwicklung/anmeldung.md) |
| Datenordner, Umzug ins Programmfenster | [datenordner.md](../../docs/entwicklung/datenordner.md) |
| Datenbank | [db/CLAUDE.md](db/CLAUDE.md) |

## Immer

- **Beträge in Cent als Integer**, Tage in UTC mit inklusiven Grenzen, nichts nach der Locale der Laufzeit.
- **Eine Zahl entsteht an einer Stelle.** Eine neue Ansicht liest das Ergebnis der Engine und rechnet nicht nach.
- **Abgeschlossenes bleibt, wie es zugestellt wurde.** Keine Änderung verschiebt eine Zahl einer abgeschlossenen Abrechnung.
- **Rechtliches ist belegt** (Gesetz, BGH, VDI/DIN); eine eigene Lesart heißt im Text „Auslegung“.
