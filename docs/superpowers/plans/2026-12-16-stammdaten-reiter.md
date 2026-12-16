# Stammdaten in Reitern (Schritt 3 von #991)

**Spec:** docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md, Abschnitte 2, 3 (Stammdaten), 4, 7.3

## Aufgaben

1. **Reiter** Objekt · Wohnungen · Mietverhältnisse · Heizung (`stammdatenTabs.ts`: Liste, `stammdatenTabOf(focus)`),
   `PAGE_VIEWS.stammdaten`, Zahl an „Wohnungen“ und „Mietverhältnisse“. Ein Sprung setzt erst den Reiter; die
   Empfänger des Sprungs (Seite, PropertyCard, HeatingCard, Karten) bekommen ihn erst, wenn der Reiter offen ist
   (`tabFocus`), sonst rollten sie in ein verborgenes Panel. Panels erst beim Öffnen eingehängt.
2. **Wohnungen**: je Zeile ✎ und „Mehr“ (Löschen …); Kopf „+ Wohnung anlegen“; Belegung, Müllmeldung unter der Tabelle
   ohne Erklärsatz, „Belegung aller Objekte“ als Wahl im Fenster „Belegung“ (ab zwei Objekten).
3. **Mietverhältnisse**: Kaltmiete, Personen und Vorauszahlung mit dem heutigen Wert, eine kommende Änderung als
   „650,00 € → 680,00 € ab 03/2027“ (`currentAndNext`, rein, mit Tests); die Staffel bleibt im Fenster. Der Absatz über
   der Tabelle entfällt; stattdessen **Warnung beim Tun**: Ändert sich im Fenster „Mietverhältnis bearbeiten“ der Name,
   steht der Satz mit „Mieterwechsel stattdessen“ (Speichern bleibt möglich).
4. **Objekt**: „Archivieren …“ und „Objekt löschen …“ ins Menü „Mehr“ neben „Bearbeiten“.
5. **Heizung**: eine Zeile und „Heizung einrichten“, die Erklärung hinter ⓘ (neuer Baustein `InfoTip`, `usePopover`).
6. Anleitungen, Lexikon, docs: Stammdaten-Schritte nennen den Reiter (Wächter aus Schritt 2 erzwingt es).
