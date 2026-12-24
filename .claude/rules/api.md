---
paths:
  - "server/src/index.ts"
  - "server/src/requestProperty.ts"
  - "server/src/routePath.ts"
  - "server/src/snapshot.ts"
  - "server/src/closeQuestion.ts"
  - "server/src/noticeParts.ts"
  - "server/src/update.ts"
  - "server/src/browser.ts"
  - "server/src/ids.ts"
  - "shared/noticeParts.ts"
  - "shared/notices.ts"
  - "shared/law/*.ts"
---
# API, Schnappschuss, Hinweise, Rechtsregister

Hintergrund: `docs/entwicklung/api.md` (vor größeren Änderungen den passenden Abschnitt per Überschrift suchen und lesen).

## Jede Route

- **Objekt**: Datenrouten nehmen `?property=`. Fehlt es, gilt das einzige Objekt; bei mehreren 400, nie still alle. Ändern und Löschen prüfen das genannte Objekt, ohne Angabe gilt die Kennung allein (`requireInProperty`, Vorschaltung `RECORD_ROUTES`), Verweise im Rumpf `requireReferencesInProperty`. Eine neue Route an einem Datensatz gehört dort hinein.
- **Pfade vergleichen** nur mit `routePath(req.path)`: Express nimmt Groß- und Kleinschreibung und einen Schrägstrich am Ende an, ein eigener Vergleich mit `req.path` ließe sich umgehen.
- **Nur am Rechner selbst** (`AT_THIS_COMPUTER`, `fromThisComputer`): Beenden, KI-Schlüssel, KI-Zustimmung und `updateCheck` im Fenster, die Wahl des Browsers immer. Eine Sitzung vom Handy öffnet diese Sperren nicht.
- **Methoden**: Schreibende Routen sind POST, PUT oder DELETE, nie PATCH; Verlauf und Wächter kennen nur diese drei.
- **Erst prüfen, dann schreiben**: `writeData` rollt nicht zurück. Eine Ablehnung schreibt nichts und legt keinen Schritt im Verlauf an.
- **`null` ist keine Angabe**: Formulare schicken leere Felder als `null`. Ein Wächter, der nur `!== undefined` prüft, lehnt jedes Speichern aus dem Formular ab.
- **Krumm, nicht kaputt**: IBAN, Kalendertage (`requireDay`) und Verweise werden nur geprüft, wenn sie neu oder geändert sind. Backup, Wiederherstellen und Umstieg prüfen sie nicht.
- **`/api/restore`** setzt keinen vorhandenen Stand voraus und prüft vor jedem Überschreiben.
- **Auswertungen rechnen nicht neu**: Offen kommen Beträge aus `settlementOf`/`computeHeating`, abgeschlossen aus dem eingefrorenen Stand. Kein eigener Rechenweg, nichts aus heutigen Stammdaten in einen Abschluss nachtragen.

## Schnappschuss

- **Eingegrenzt wird nur**, was seinen Zeitraum als Feld trägt (Kostenpositionen, Abschluss). Ablesungen, Mietverhältnisse, Zahlungen, Wohnungen und Zähler gehen vollständig hinein; wer dort filtert, bekommt still eine Falschrechnung.
- **Kein `?? []`** für eine fehlende Sammlung: Das ergäbe eine stimmig aussehende Abrechnung, in der jeder alles erstattet bekommt.
- **Eingefrorene Stände** liest nur, wer über `openFrozen` (`frozenStand.ts`) geht. Ein neues gelesenes Feld ist Speicherformat (`FrozenExtract`).

## Hinweise

- **Stufe, Titel und Regel hängen am Code** (`noticeKinds` in `calc.ts`); ein anderer Fall bekommt einen eigenen Code.
- **Marken** `FINDING`, `TODO`, `REASON` gliedern den Text. Nie einen Text mit Marken vergleichen (`stripMarks`); der Wortlaut in `warnings` bleibt ohne Marken derselbe.
- **`error` sperrt das Abschließen**, bis `despiteErrors` die Marke des Stands trägt. Ohne „trotzdem“ sperren nur die Codes in `CLOSE_BLOCKS`; reine Auskünfte stehen in `INFORMATIONAL`.

## Rechtsregister (`shared/law/`)

- **Jede Rechtszahl steht nur dort**, mit Fundstelle, Prüfstand und genau einer Zeitregel. Abgefragt wird mit `law(param, ctx, log)` erst dort, wo der Wert gebraucht wird, denn das Protokoll friert mit ein.
- **Eine Fassung nie ändern, nur eine neue anlegen.** Erlaubt ist nur, ein offenes Ende zu schließen oder `null` eines überschreibbaren Werts durch den amtlichen zu ersetzen.
- **Nach einer Prüfung** `retrieved` und `LAW_AS_OF` gemeinsam setzen. Ein Wert mit `checked: 'unchecked'` hält das Release an.
- **Überschreibbare Werte** fragt nur `lawOverridable`.

## Update und Browser

- **Update**: Ohne `updateCheck === 'on'` geht keine Anfrage hinaus, im Store nie. Links führen nur ins eigene Repo.
- **Browser**: Gespeichert wird nur eine Kennung aus `BROWSER_IDS`, gestartet nur, was `findBrowsers` an festen Orten findet, der gewählte ohne Shell.
