---
paths:
  - "client/src/pages/**"
  - "client/src/components/**"
  - "client/src/*Form.ts"
  - "client/src/useDraft.ts"
  - "client/src/useSaving.ts"
  - "client/src/staleRecord.ts"
  - "client/src/settingsSeen.ts"
---
# Oberfläche: Formulare, Entwürfe, Fenster

Hintergrund: `docs/entwicklung/oberflaeche-bausteine.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

- **Auswahlfelder enthalten immer den gespeicherten Wert**, sonst zeigt der Browser den ersten Eintrag und gespeichert ist etwas anderes.
- **Nichts speichert beim Anklicken**: Auswahl, Häkchen und Datum sind ein Entwurf (`useDraft` mit `<DraftActions>`). Fällt der Wert aus den Optionen, verwirft ihn `isValid`.
- **Nur Geändertes senden**, sonst wird eine geerbte Angabe zur eigenen. Gespeichertes, das das Formular nicht zeigt, geht unverändert mit (`keep` in vatForm.ts).
- **Offene Eingaben anmelden**, damit Seiten-, Objekt- und Tabwechsel fragen: `useOpenWhenDiffers` (danach `markSaved()`) oder `useOpenForm`. Vor einem Sprung das Formular mit `flushSync` schließen.
- **Handlungen am gespeicherten Wert warten auf den Entwurf daneben** (ungespeichertes Jahr sperrt „Buchen“).
- **Ganze Datensätze mit gesehenem Stand schicken**: `useSeenRecord` und `ifUnchanged`, Ablehnung über `staleText`, bei `isStale` die Liste neu laden. Ersetzt wird der Stand nur, solange der Nutzer nichts getan hat.
- **Einstellungen**: Jede Karte schickt nur ihre Schlüssel (`seenPart`); ein neues Feld gehört in ihre Schlüsselliste. Gesehen ist, was der Server lieferte, nicht die gezeigte Vorgabe.
- **Jeder Aufruf an einem Datensatz nennt das Objekt** (`withProperty`, ohne Prop `useOptionalProperty()`), auch Anlegen und Löschen.
- **`Drawer`: `value` umfasst jeden bearbeiteten Zustand**, aber nichts Nachgeladenes; sonst gehen Eingaben ohne Frage verloren. Zeigt ein offenes Fenster einen anderen Datensatz, `key` auf dessen Kennung setzen.
- **Speichern über `useSaving`** (sperrt den Doppelklick), Löschen über `remove` des Drawers und **nicht** in `saving.run`, sonst kehrt der Fokus nach „Abbrechen“ nicht zurück.
- **Rückfragen über `useConfirm`**, bei Verlust mit `danger` (Startfokus „Abbrechen“). Enter und Tab nie selbst abfangen.
- **Vorschau**: Jede Änderung danach verwirft sie, auch eine verspätete Antwort (Folgenummer je Anfrage).
- **Meldungen**: `useFormError` meldet alle Probleme auf einmal, je mit Feld. Der Browser prüft nie vor (`noValidate`).
- **Unlesbare Eingaben nie verwerfen**: `MonthField` und `YearField` geben dann den Text selbst zurück, das Formular muss ihn prüfen. Die Personenstaffel bleibt tagesgenau.
- **Kein vorbelegtes Ablesedatum außerhalb des Zeitraums** (`newReadingForm`): Ein übersehenes Datum verschiebt Geld zwischen Mietern.
