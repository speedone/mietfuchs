# Oberfläche: Stile, Formulare, Fenster, Knöpfe, Entwürfe

Hintergrund und Entscheidungen zu `client/`. Verbindliche Regeln stehen in `client/CLAUDE.md` und `.claude/rules/`.

## Stile und Tokens

- **Tailwind v4 neben index.css**: Einstieg [src/tw.css](../../client/src/tw.css) (über `@tailwindcss/vite`, nur zur
  Bauzeit). index.css liegt vollständig in der Schicht `legacy`, Utilities darüber gewinnen.
  Weiteres CSS nur über tw.css in eine Schicht (ungeschichtet gewönne es gegen alles); eine eigene
  Regeldatei wie [src/fields.css](../../client/src/fields.css) hängt als Schicht `components` dazwischen. Darunter, in `base`, nur
  [src/measure.css](../../client/src/measure.css): Fließtext in `main` endet am Bildschirm nach 72ch, während `--page-max` (1440 px)
  Tabellen die Breite lässt; eine Regel in index.css mit eigener Breite geht vor. Die Wächter in uiRules.test.ts
  übersetzen tw.css ohne die eigenen Regeldateien, eine neue gehört in deren Liste.
  `!important` in `legacy` schlägt jede Utility (gewollt für `.no-print`). `dark:` gilt nur am
  Bildschirm. **Kein Preflight**, solange index.css lebt.
- **Tailwind erzeugt eine Utility für jedes passende Wort in `src/`**, auch in Kommentaren (Tests
  ausgenommen). Deshalb **keine Markdown-Dateien unter `src/`**, und Namen, die mit index.css
  kollidieren, nimmt tw.css mit `@source not inline` heraus (`sr-only`, `grow`, `grow-2`).
  Animationen in index.css heißen nie wie eine aus dem Theme.
- **Die Tokens in index.css sind die einzige Quelle**: `@theme inline` macht sie als `bg-card`,
  `text-muted`, `border-line` … benutzbar; die Standardpalette und Standardskalen sind abgeschaltet.
  Abstand `--space-N` (N × 4 px), Schrift `--text-*`, Gewicht `--weight-*`, Radius `--radius-*`,
  `--target` (36 px, 44 px bei Finger oder < 640 px), `--focus-ring`. Dunkle Tokens in
  `@media not print`.
- **Farben nur in `:root`-Blöcken**, eine neue Farbe als Token-Paar hell/dunkel; S6 rechnet die
  Kontraste nach. Gestaltung „Mittelweg“ (Werte in
  [docs/superpowers/specs/2026-10-18-oberflaeche-gesamtkonzept-design.md](../superpowers/specs/2026-10-18-oberflaeche-gesamtkonzept-design.md)):
  zinc-Flächen, weiße Karten, Indigo nur für Primärknopf, Links, Fortschritt, Fokus, aktiven
  Menüpunkt und Objekt-Marke. Ausnahme nach freigegebenem Entwurf (#488): in „Hilfe & Begriffe“ die Kennzeile des
  Themas über einem Begriff, die Kästen „Trifft das auf Sie zu?“ und „Brauche ich das?“ (Akzent getönt), der gewählte
  Themenfilter und der Grund über einer Kachel in „Passend zu Ihrem Bestand“; dort trägt die Farbe die Gliederung, die der Nutzer so gesehen und gewollt hat.
  Knöpfe: `.btn`, `.btn.secondary`, `.btn.ghost`, `.btn.danger`.
- **Wächter in [src/uiRules.test.ts](../../client/src/uiRules.test.ts)** (sie fragen Tailwind selbst): S17 keine
  beliebigen Werte (`p-[13px]`), keine Standardpalette, keine Hex-/rgba-Werte außerhalb `:root`; S20
  keine Klasse in index.css mit Tailwind-Namen.
  Ausnahmelisten in den Wächtern nennen Grund und Anzahl und werden nur kürzer.

## Formulare und Meldungen

- **Eine Meldung steht am Feld und in der Sammelmeldung** (nach GOV.UK): `useFormError<F>()` mit
  `<ErrorSummary errors>` und `<Field>`. Prüfungen liefern `Problem`e
  ([formProblems.ts](../../client/src/formProblems.ts)): Feld, kurze Fassung fürs Feld, Satz mit Ort für die
  Sammelmeldung, **alle auf einmal und je mit Feld**. `report(problems)`, `show(text)` (ohne Feld,
  etwa die Ablehnung des Servers), `set(text)`. Jedes Melden fokussiert die Sammelmeldung (ein
  Ladefehler mit `{ focus: false }` nicht); `role="alert"` sitzt innen, der Fokus außen. Ihre Zeilen
  sind Links aufs Feld und klappen ein `<details>` auf. Im Seitenfenster steht sie im Fuß, in einer
  Karte oben; ein Feld mitten im Text nimmt `FieldMessage`. Aktionen ohne Formular melden über
  `toast(text, 'error')`; oben auf der Seite stehen nur Ladefehler, als `NoticeBox level="error"`. Wächter S15.
- **`<Field label hint optional width required>`** ist ein `<label class="field">` und vergibt `id`,
  `aria-labelledby` (nur die Beschriftung), `aria-describedby` und `aria-invalid`;
  `{...errors.field('date')}` reicht Meldung und `onFix` hinein.
- **Nicht vereinbarte Kosten im Kostenformular** (#258): Wer eine Wohnung aus den Teilnehmern nimmt,
  beantwortet „Warum trägt <Wohnung> diese Kosten nicht?“ (leer, eigengenutzt, nicht im Mietvertrag
  …); bei mehreren Mietverhältnissen je eines als Kontrollkästchen. Der stille Textlink „Ein Mieter
  trägt das laut Mietvertrag nicht …“ öffnet dieselbe Frage ohne Umweg. Bei „Sonstige“ steht je Mieter
  eine Ja/Nein-Frage (`namedTenancyIds`), bei Heizung nur ein Satz zur Inklusivmiete. Die Musterseite
  zeigt alles.
- **Pflichtfelder tragen `required`**: Sternchen (für Vorleser ausgeblendet) und das HTML-Attribut;
  erklärt durch die Legende „* Pflichtangabe“ (der Drawer zeigt sie selbst, sonst
  `<RequiredLegend />`). Pflicht sind genau die Felder, deren Fehlen die Prüfung meldet
  (requiredFields.test.tsx). **Der Browser prüft nie vor**: `<form noValidate>`, nie über
  `:invalid`/`:required` gestalten (S25).
- **Hinweis am Feld, der nicht hindert** (`notice` an `Field`, #902): etwa dieselbe Mieternummer an einem anderen
  Mietverhältnis. Steht unter dem grauen `hint` als `field-message is-notice` (Farbe der Hinweise, ⚠, für Vorleser
  „Hinweis:“) und wird über `aria-describedby` angesagt; kein Fehler, `aria-invalid` bleibt aus.
- **Felder in Stufen**: Die Breite gehört dem Eingabefeld, `width` = `s` (8,5rem: Betrag, Datum,
  Monat, PLZ, Fläche), `m` (13rem), `l` (21rem: Adresse, Name, IBAN), `full`. **Ohne Angabe nach
  Feldart** (`widthOf`, dieselbe Regel per `:has()` in fields.css): Datum, Monat und `inputMode`
  decimal/numeric kurz, `<textarea>` voll, Auswahl nach Inhalt, sonst lang; **ein Betrag braucht
  deshalb `inputMode`**. `field-grid` ist eine umbrechende Zeile, am Handy ist jedes Feld voll breit.
  Keine Breite als Inline-Stil, keine px-Breiten (S28).
- **Der Browserlauf misst abgeschnittene Felder** je Seite und in jedem Seitenfenster
  (`clippedFields` in scripts/browser-check.mjs, auch den Platzhalter). Abhilfe ist ein kürzerer
  Eintrag mit der Erklärung als Hinweis am Feld. Ausnahmen in scripts/browser-check-fields.json
  (heute leer). Grenze: nur der gewählte Eintrag eines Auswahlfelds im Beispielbestand wird gemessen.
- **Ein Monat ist ein Monatsfeld** ([MonthField.tsx](../../client/src/components/MonthField.tsx)): Text, der
  „3.2025“, „03/25“, „2025-03“, „März 2025“ liest (`parseMonthText` in [monthText.ts](../../client/src/monthText.ts);
  Mehrdeutiges wie „1.10“ ergibt eine Meldung), dazu ▦ mit Raster als Popover. Der Wert ist
  `'JJJJ-MM'` oder, wenn kein Monat, der Text selbst; er wird nie verworfen. **Die Personenstaffel
  bleibt ein Datum** (tagesgenau). Kein `type="month"`, kein `type="number"`, Monatsnamen nur in
  monthText.ts (S14). Popover nur über `usePopover` ([popover.tsx](../../client/src/components/popover.tsx), Portal
  im nächsten `<dialog>` bzw. `body`; S12). Bekannte Grenze: ohne `showPopover` (alte Safari/Firefox)
  stimmt die Lage im einfahrenden Seitenfenster nicht.
- **Ein reines Jahr ist ein Jahresfeld** ([YearField.tsx](../../client/src/components/YearField.tsx)): Textfeld mit
  `inputMode="numeric"` und ‹ › zum Blättern (leer ab dem Jahr von `today`, Grenzen `YEAR_MIN`/`YEAR_MAX`
  aus monthText.ts), **kein Raster**. `parseYearText` ([yearText.ts](../../client/src/yearText.ts)) liest nur vierstellige
  Jahre, ein zweistelliges ergibt eine Meldung. Wert ist der Text, wie beim Monatsfeld nie verworfen. Eine
  Zeile, die mehrere Blöcke unterscheidet, setzt den Block als `sr-only` hinter die Beschriftung
  (ServiceImportReview).

## Rückfragen, Seitenfenster, Mitteilungen

- **Rückfragen** (`useConfirm`, [feedback.tsx](../../client/src/components/feedback.tsx)): `<dialog
  role="alertdialog">` mit `showModal()`, im Top-Layer auch über Menüblatt und Seitenfenster.
  **Kein Abfänger für Enter** (S13): Enter wirkt auf den Knopf mit dem Fokus. Bei `danger` Startfokus
  „Abbrechen“ (`defaultChoice` überstimmt), gesetzt nach `showModal()`. **Tab lenkt kein Baustein
  selbst**, der Browser hält ihn im Dialog. Esc bricht schon am `keydown` ab, außer ein Element darin
  hat es verhindert. Ein `close`, das ankommt, wenn der Dialog wieder offen ist, zählt nicht. Fokus
  zurück an den Auslöser (`focusBack` in [dialogKeys.ts](../../client/src/components/dialogKeys.ts)). Eine zweite
  Rückfrage beantwortet die offene mit „nein“; `onAlternative` läuft nach dem Schließen.
  `confirmLabel` ist Pflicht.
- **Mitteilungen** (`useToast`) sind `popover="manual"` über offenen Dialogen und werden zusätzlich im
  obersten modalen Dialog angesagt (`role="status"`/`alert`, `sr-only`).
- **Seitenfenster** (`Drawer`, [Drawer.tsx](../../client/src/components/Drawer.tsx)): `<dialog>` mit `showModal()`
  von rechts; Kopf mit Titel und ✕, scrollender Körper, fester Fuß mit `hint`, **„Abbrechen“ aus dem
  Baustein** und den Knöpfen des Formulars (`actions`). **Schließen mit Änderungen fragt**
  „Änderungen verwerfen?“. Erkannt am Pflicht-Prop **`value`**, verglichen mit `sameDraft` gegen den
  Stand vor der ersten Eingabe (in der Einfangphase gemerkt, nicht beim Öffnen). **`value` umfasst
  jeden Zustand, den das Fenster bearbeitet**, aber nichts Nachgeladenes und keine bloße Hilfe;
  Umgeschriebenes (IBAN) wird normalisiert. `changedFrom` gibt einen Vergleichsstand von Anfang an
  (vorbelegt geöffnet gilt als geändert). Nur ein geändertes Fenster meldet sich bei `useOpenForm`.
  Zeigt ein offenes Fenster einen anderen Datensatz, setzt der Aufrufer `key` auf dessen Kennung.
  Esc gilt nicht dem Fenster, wenn es zuerst etwas darin schließt (Begriff, Popover, IME). `cancel`
  und `close` zählen nur am Fenster selbst. Das erste Feld bekommt den Fokus, bei nachladendem Inhalt
  nach 60 ms noch einmal. Wächter S12b: `value` immer (kein fester Wert), kein `footer`, kein eigener
  Schließer in `actions`; ob `value` alles umfasst, prüft die Durchsicht.
- **Seitenfenster Mieterhöhung** (#191, [RentIncreaseDrawer.tsx](../../client/src/components/RentIncreaseDrawer.tsx), Logik in
  [rentIncreaseForm.ts](../../client/src/rentIncreaseForm.ts) und [rentIncreaseLetterForm.ts](../../client/src/rentIncreaseLetterForm.ts)):
  `cancelLabel="Schließen"`, keine `actions`; die Rechnung folgt `value` nach 250 ms mit Folgenummer, ein unlesbares Feld
  steht als Satz an der Stelle der Rechnung. Der Zustand steht als Wort („Möglich“, „Noch nicht möglich“, „Angaben fehlen“,
  „Nicht möglich“; rot nur der letzte, `RENT_INCREASE_STATE_BADGES`, #793), die Kappungsgrenzen-Verordnung ist vom Objekt
  vorbelegt. `RentIncreasePlanView` steht auf der Musterseite. PR 3: Ist der Plan nicht gesperrt, folgen die Eingaben des
  Schreibens (`letterInputsShown`; bei der Vergleichsmiete auch bei „Angaben fehlen“, sichtbar nach der letzten Rechnung,
  damit sie beim Neurechnen stehen bleiben; der Knopf zum Anlegen ist bis „Möglich“/„Noch nicht möglich“ gesperrt und nennt
  den Grund, `draftUnavailable`; „rechnet neu“ nur, solange eine Anfrage unterwegs ist, `pending`, sonst verweist er auf
  den Satz unter „Rechnung“, und die Warnungen des Schreibens gehen nie nach einem überholten Plan). Drei
  Vergleichswohnungen (Pflichtfelder) setzen die Vergleichsmiete auf die niedrigste Miete je m² (`followComparables`,
  `comparisonAuto` im Zustand): nur solange das Feld leer ist oder den selbst gesetzten Wert trägt, nur bei einer Änderung
  der Wohnungen oder des Begründungsmittels (ein geleertes Feld bleibt leer), mit Hinweis am Feld und einer Zeile unter den
  Wohnungen (`comparablesSourceLine`); eine eigene Eingabe bleibt, ein anderes Begründungsmittel nimmt den gesetzten Wert
  zurück. Je Vergleichswohnung „Aus Ihrem Bestand“ (#793, `comparableUnitOptions`/`takeComparable`, geladen beim ersten
  Wählen des Begründungsmittels): übernimmt Anschrift, Lage, Fläche und Miete je m² in die Felder, danach frei änderbar;
  eine in einer anderen Vergleichswohnung gewählte steht nicht zur Wahl, die gespeicherte immer (auch nicht mehr angeboten).
  Jede Option nennt Objekt, Anschrift (Gemeinde, § 558 Abs. 2 BGB) und „seit MM.JJJJ“; der Hinweis `COMPARABLES_STOCK_HINT`
  folgt dem Wortlaut von § 558a Abs. 2 Nr. 4 und § 558 Abs. 2 Satz 1 und 2 BGB (Lexikon `rentJustification` gleichlautend).
  `unitId` geht seit #1041 mit an den Server (nie gedruckt; `comparableUses` erkennt daran die Verwendung), dazu je Wohnung
  `equipment` (freiwillig, vorbelegt aus `RentComparableCandidate.equipment`, Hinweis `COMPARABLES_EQUIPMENT_HINT`) und der
  Schalter `breakdown` (Aufschlüsselung, `BREAKDOWN_HINT`). Oben im Fenster `comparableUseNote` (aus
  `GET …/rent-increase/comparable-uses`) und bei offenem Entwurf `DRAFT_FROZEN_NOTE`; eine Option des Bestands mit eigenem
  offenen Verlangen trägt „· eigene Mieterhöhung offen“. Neue Angaben im Schreiben sind optional in der Ansicht
  (`breakdown?`), Wächter rentIncreaseLetter.frozen.test.ts. Ohne weitere vermietete Wohnung steht ein Satz statt der Auswahl. Das Fenster öffnet
  außer über „Mehr“ und „Demnächst fällig“ ein Knopf unter der Kaltmiete der Stammdaten (`rentIncreaseOpen`, dieselbe
  Regel wie im Menü). Die Eingaben des Schreibens (`value` des Fensters umfasst sie; Meldungen am Feld über den
  Pfad im Rumpf, etwa `survey.name`, dieselbe Prüfung wie der Server) und „Schreiben als Entwurf anlegen“ mit der Marke des
  Plans; darunter die Verlangen des Mietverhältnisses mit „Schreiben ansehen“ (Aufklapper), „Drucken“, „Als versendet
  speichern …“ und den Antworten, jede mit Rückfrage (`sendQuestion`, `decisionQuestion`; zur Zustimmung der Satz „Schweigen
  ist keine Zustimmung“), Fehler als Mitteilung. Das Schreiben ([RentIncreaseLetter.tsx](../../client/src/components/RentIncreaseLetter.tsx),
  Text in [rentIncreaseLetter.ts](../../client/src/rentIncreaseLetter.ts)) nimmt `LetterHead` aus Letter.tsx, Logo und Briefpapier wie die
  Abrechnung, und druckt aus `basis` als Blatt am Ende von body (`print-rent-increase` in letter.css), die
  Zustimmungserklärung auf eigener Seite. Druckbreite: Fall `mieterhoehung` in scripts/print-width-views.mjs.
  **Ein Schritt zurück** (#764, `undoStep` in rentIncreaseLetterForm.ts): unter „Falsch eingetragen?“ „Versand ungeschehen machen …“ am versendeten, „Eingetragene Antwort löschen …“ am beantworteten Verlangen (Korrektur einer Eingabe: Knopf `ghost`, nicht `danger`, Rückfrage `danger` mit Stufe der Staffel und Überzahlung je Monat; kein Bearbeiten eines versendeten Schreibens). Der Rechtsakt heißt „Verlangen zurückziehen …“ (Stand „Zurückgezogen“, `withdrawn`); „zurücknehmen“ gibt es bei der Mieterhöhung nicht mehr, damit beide nicht verwechselt werden. Nacharbeit: **`onChanged`** nach Versand, Antwort und Rücknahme (auch nach einer Ablehnung), die Seite lädt damit die
  Mietverhältnisse neu; sonst zeigte das Formular die alte Staffel und scheiterte an der Marke (409). **Gespeichert gilt
  nicht als geändert**: `changedFrom` ist der Stand beim Öffnen, und gleichen die Eingaben dem zuletzt als Entwurf
  angelegten Stand (`saved`), bekommt der Drawer als `value` wieder den Stand beim Öffnen; erst eine Eingabe danach fragt
  wieder. Nach „Entwurf löschen“ gelten sie wieder als ungespeichert (`saved` zurück). **Ohne Namen des Vermieters
  eine Warnung, keine Sperre** (`rentSenderWarning` in shared/rentIncreaseLetter.ts, § 126b BGB, wie „Absender fehlt“ der
  Abrechnung: Der Name kann von Hand auf den Ausdruck kommen): im Fenster, am Entwurf (`SENDER_MISSING_DRAFT`) und in
  der Rückfrage vor „Als versendet markieren …“ (`sendQuestion` mit `SENDER_MISSING_SEND`); kein Text behauptet, die Form
  fehle. Das Häkchen zum Briefkopf ist dann gesperrt, geht als „nein“ an den Server und ist nicht verlangt; das Briefpapier erfragt das Fenster
  beim Öffnen (`GET /api/letter-design`), mit Briefpapier bleibt es bei der Warnung `SENDER_ON_PAPER_ONLY`, ein Entwurf ohne
  Namen trägt `SENDER_MISSING_DRAFT`. Fehlt die Art der Miete oder die Antwort zum Ausschluss (`tenancyGap`), öffnet „Hier
  beheben → Mietverhältnis“ (`onEditTenancy`) das Formular an der ersten fehlenden (`rentJumpField`, `data-autofocus` am
  Auswahlfeld) **ohne Rückfrage** (#793): Die Seite hält die Eingaben im Speicher (`rentIncreaseKept`) und öffnet das
  Fenster nach Speichern oder Abbrechen des Mietverhältnisses mit ihnen wieder (`initial`); sie gelten dann als ungespeichert.
  Stand die Art der Erhöhung noch auf der Vorgabe, folgt sie der neu gespeicherten Art der Miete (`keptValue`,
  `startKind`). Derselbe Sprung steht bei „Ja“ auf die Frage nach dem Ausschluss (Sperre, „Stimmt das nicht, …“).
  `onChanged` wartet das Fenster ab, bevor es die Aktion meldet (solange `busy`). Der Druck setzt
  ohne Briefpapier `pageNumbers` (nur Chromium, nur beim Verlangen nach § 558 mit seiner Zustimmungserklärung; die
  Indexerklärung druckte sonst „Seite 1 von 1“); den Fußvermerk der Abrechnung hat das Schreiben nicht. **Mit Briefpapier**
  stehen Schreiben und Zustimmungserklärung je in der Hülle `PrintPages` (`paper`, `follow`, die Erklärung mit `newPage`):
  Der Rahmen wiederholt die Ränder je Druckseite, der Kopf trägt das Papier der Folgeseiten (`useLetterDesign` lädt es
  mit). Weil der Brief ab der Blattkante misst, rückt `letter-paged` (letter.css) ihn um den oberen und die
  seitlichen Ränder zurück, ohne Mindesthöhe und ohne eigenen Seitenumbruch. Ohne `canPagePaper` druckt es wie ohne
  Briefpapier, das Fenster sagt es (`PAPER_BROWSER_NOTE`), und für die Prüfung des Absenders zählt das Briefpapier dann
  nicht. Geprüft im Fall `mieterhoehung-briefpapier` von scripts/print-width-check.mjs.
  **Eigene Texte** (#793, Logik in [rentLetterTextsForm.ts](../../client/src/rentLetterTextsForm.ts), Felder in
  [RentLetterTextFields.tsx](../../client/src/components/RentLetterTextFields.tsx)): Unter dem Zusatzabsatz „Texte des Schreibens“, je
  Baustein der geltende Text mit seiner Ebene („Es gilt: …“), Chips der Platzhalter, „Vorlage wiederherstellen“ (nur mit
  eigenem Text; in den Einstellungen „Vorgabe wiederherstellen“), „Vorlage des Objekts entfernen“ (wenn die Ebene Objekt
  gilt, schickt `null`), eine Warnung bei Betrag, Prozent, Monat oder Jahr ohne Platzhalter (`rentTextWarnings`) und
  Vorschau mit den Werten der Rechnung (`rentTextPreviewValues`). Darüber `fixedPartsNote(kind)` (warum der Rest fest ist)
  und `freeTextHint(kind)` (Vergleichsmiete: VIII ZR 108/20 Rn. 18; Indexmiete: § 557b Abs. 3 BGB). Die Vorlagen der Art
  lädt das Fenster nach (`GET /api/rent-letter-texts/:kind?property=`, nicht Teil von `value`); bis sie da sind, ist
  „Schreiben als Entwurf anlegen“ gesperrt, ein Ladefehler bietet „Erneut versuchen“. Die eigenen Texte stehen in `letter.texts` und damit in
  `value`. „Als Vorlage für dieses Objekt speichern“ schreibt sie an das Objekt und leert sie im Schreiben. Die Vorlage
  aller Objekte bearbeiten je Art die Karten „Schreiben zur Mieterhöhung bis zur Vergleichsmiete“ und „… bei Indexmiete“
  der Einstellungen
  ([RentLetterTemplateCard.tsx](../../client/src/components/RentLetterTemplateCard.tsx)), geschickt wird nur das Geänderte
  (`rentTextChanges`).
- **Aufstellung der Kaution als Brief** (#228, [DepositLetter.tsx](../../client/src/components/DepositLetter.tsx), Text in
  [depositLetter.ts](../../client/src/depositLetter.ts)): „Aufstellung drucken“ im Fenster „Kaution“ druckt nach demselben Muster
  (`LetterHead`, `useLetterDesign` aus RentIncreaseLetter.tsx, Blatt am Ende von body, `print-deposit` in letter.css).
  Der Text steht fest und kommt aus dem heutigen Bestand (ein Satz am Druckknopf sagt es); ohne Namen des Vermieters
  warnt das Fenster nur, mit Briefpapier nicht (es fragt `GET /api/letter-design` beim Öffnen). **Mit Briefpapier** steht
  der Brief wie das Schreiben der Mieterhöhung in `PrintPages` (`paper`, `follow`) mit der gemeinsamen Klasse
  `letter-paged`; ohne `canPagePaper` druckt er wie ohne, und das Fenster sagt es (`PAPER_BROWSER_NOTE`). Druckbreite:
  Fall `kaution`, Ränder je Seite: Fall `kaution-briefpapier` (29 Buchungen, drei Seiten) in scripts/print-width-check.mjs.
  Gedruckt über `startPrint` (Dateiname „Kaution {Mieter}“). **Schreiben zur Freigabe** (#899, Text in
  [depositRelease.ts](../../client/src/depositRelease.ts), `DepositReleaseSheet`/`DepositReleasePrint`): bei `pledged`/`guarantee` ab
  dem Mietende eine eigene Region im Fenster mit Einbehalt (nur, wenn die Aufstellung ihn nicht schon zeigt), Druck
  (Dateiname „Freigabe der Kaution {Mieter}“, dasselbe Blatt `print-deposit`) und „Als versendet markieren …“; ein
  ungespeicherter Einbehalt sperrt beides mit Satz (`holdUnsavedOf`: geprüft gegen die gespeicherten Cent und den Grund, nicht gegen den Text im Feld). Druckbreite: Fall `kaution-freigabe` (eigenes Haus „Freigabeweg 9“; `kaution` bleibt eine Kaution in Geld). `generatedTarget` führt einen Eintrag mit `#kaution` in das Fenster
  „Kaution“. Vorschau und Mitteilung beim Einlesen
  eines Kontoauszugs bauen `importPreviewText`/`importDoneText` (bankView.ts) aus `summary`, nie aus dem Satz des
  Servers: eingelesen, nichts gebucht, weiter unter „Offene Umsätze“.
- **Auszug des Mietkontos und Zahlungserinnerung zur Miete als Brief** (#696, [RentLetterDrawer.tsx](../../client/src/components/RentLetterDrawer.tsx),
  [RentLetter.tsx](../../client/src/components/RentLetter.tsx), Text in [rentLetter.ts](../../client/src/rentLetter.ts)): „Auszug, Stand
  oder Erinnerung drucken …“ in der Kopfzeile jeder Karte des Mietkontos (auch zugeklappt, `no-print`) und
  „Zahlungserinnerung drucken …“ unter „Offene Salden früherer Mietverhältnisse“ öffnen ein Druckfenster (Primärknopf
  „Drucken“) für **ein** Mietverhältnis. Es holt `RentStatementView` vom Server (server/src/CLAUDE.md,
  Mietkonto) und das Briefpapier; Absender (`effectiveLandlord`), Vorgabe des QR-Codes (`printPaymentQr`) und die Posten
  aus `GET /api/settlement-claims` (`claimsForYear`) reicht die Seite herein. Es **rechnet nichts**: Auch die Summe der
  Erinnerung ist `reminder.totalCents`, die Posten beschreibt `claimView`. Ein vergangenes Jahr steht wie die Seite zum
  31.12. (`closingLines`, später bezahlt mit `paidLaterText`, Teile nach dem 31.12. aus `laterPayments` mit Zusatz „nach dem
  31.12.“, eine Zahlung mit `fromDeposit` „aus der Kaution“; ein Monat mit nicht mehr einzeln einforderbarer Vorauszahlung
  trägt in „Offen“ „**“ mit Fußnote), das laufende endet mit dem Rückstand zum Stand des Drucks.
  Gedruckt nach dem Muster der Erinnerung zur Nachzahlung (`LetterHead`, `useLetterDesign`, `PrintPages` mit
  `letter-paged`, Blatt am Ende von body, `print-rent-letter` in letter.css, `startPrint`), mit Vorschau im Fenster.
  **Fester Text ohne Rechtsfolge** (kein Verzug, keine Zinsen, keine Kündigung, keine Mahnstufe; ein Test in
  rentLetter.test.ts hält die Wörter fern), kein „ich/wir“; „Bitte zahlen bis“ mit `defaultPayBy`/`payByProblem` und der
  Wortlaut der Bitte folgen settlementReminder.ts, der freie Zusatz wird nicht gespeichert. Ohne IBAN nennt der Brief kein
  Konto und das Fenster meldet „Bankverbindung fehlt“; der QR-Code (`PaymentQr`, Zweck wie im Satz) ist ein Häkchen nur für
  diesen Druck, gesperrt mit Grund ohne Vermieter oder IBAN aus dem EWR. Eine offene Nachzahlung steht nicht in der
  Erinnerung zur Miete; das Fenster nennt den Weg. Ein gesperrtes „Drucken“ nennt seinen Grund (nichts offen; kein
  Mietverhältnis im Jahr). Druckbreite: Fälle `mietkonto-auszug`, `mietkonto-auszug-laufend`, `mietkonto-erinnerung` und
  die beiden mit Briefpapier. Tests: rentLetter.test.ts, RentLetterDrawer.test.tsx, mietkontoDrucken.test.tsx.
- **Stand des Mietverhältnisses** (#1140, [tenancyStanding.ts](../../client/src/tenancyStanding.ts)): dritter Eintrag in „Was
  drucken?“ desselben Fensters, kein Teil des Auszugs, denn der zeigt ein Jahr (ein vergangenes zum 31.12.), Posten,
  Forderungen, Raten und Kaution gibt es aber nur mit dem Stand von heute. Das Fenster lädt die fünf Antworten erst bei der Wahl
  und druckt nur, wenn alle da sind; gefiltert wird nach `tenancyId` im Modul. Ohne Anrede, Bitte und Unterschrift (weder
  Mahnung noch Anerkenntnis), ohne Gesamtsumme (keine Aufrechnung, § 388 BGB); ein Guthaben steht in voller Höhe, auch wenn
  die Seite es mit dem Rückstand ausgleicht. Notizen und `depositHoldCents` stehen nie darauf. `RentStatement.account` trägt, was
  das Konto außer dem Rückstand sagt, auch ohne Zeile im Jahr; `null` heißt kein geführtes Konto. `RentStatement.recording` sagt, was erfasst
  ist: ohne jede Mietzahlung im Objekt steht ein Satz statt eines Rückstands. Kopf und Hülle wie die Abrechnung
  ohne Anschreiben (`StatementHead`, `PrintPages` mit Fußvermerk). Druckbreite: `stand-mieter`,
  `stand-mieter-briefpapier`, `stand-ausgezogen`.
- **Gespeichert wird über `useSaving`** ([useSaving.ts](../../client/src/useSaving.ts)): `run(save)` lässt einen
  zweiten Aufruf fallen, `busy` sperrt im Drawer alle Wege zum Schließen und Strg+S.
- **Ein Formular, das einen Datensatz ganz schickt, schickt den Stand mit, den es zeigt** ([staleRecord.ts](../../client/src/staleRecord.ts),
  Server: db/CLAUDE.md „Zwei Fenster, ein Datensatz“): `useSeenRecord(form?.id, liste, fresh)` merkt ihn beim Öffnen (nicht
  aus der Liste beim Speichern, die lädt neu), `ifUnchanged(seen.current)` hängt ihn an den Rumpf, und die Ablehnung
  steht über `staleText(e, seen, FELDER) ?? errorText(e)` im Fuß des Fensters: Satz des Servers, „Inzwischen geändert: …“
  aus `current` und dass die Eingabe stehen bleibt. **Die Liste, aus der ein Formular gefüllt wird, kann älter sein als
  der Bestand** (die Wohnungen hält die App und lädt sie nur auf Zuruf; viele Wege schreiben an Wohnung, Objekt oder
  Position, ohne jede Liste nachzuladen). Deshalb zwei Regeln, sonst lehnte der Server im selben Tab zu Unrecht ab:
  **Beim Öffnen holt das Formular den Datensatz frisch** (`fresh.load`, ein GET der Liste; `refreshSeen` ohne Hook im
  Objekt); weicht er ab, zeigt es den Stand von jetzt (`adopt`), der dann als gesehen gilt. **Ersetzt wird nur, solange
  der Nutzer seit dem Öffnen nichts getan hat** (Taste, Klick, Eingabe; `watchActions`): danach spränge die Einfügemarke,
  und das Seitenfenster hielte ein nur angeklicktes Formular für geändert (es merkt seinen Vergleichsstand beim ersten
  Klick). Was das Formular selbst ableitet (ein Schlüssel, den ein Effekt setzt), ist keine Handlung. Nach der ersten
  Handlung bleibt der Stand der Liste gesehen und das Speichern wird abgelehnt. Verglichen wird mit `recordMark` aus
  shared/recordMark.ts, wie im Server. **Nach einer Ablehnung
  (`isStale`) lädt die Seite ihre Liste neu**, damit „schließen und erneut öffnen“ zum Ziel führt. So Kostenposition
  (auch beim Aufteilen; `COST_STALE_FIELDS` in costForm.ts), Wohnung, Zähler, Ablesung (`READING_STALE_FIELDS` in
  readingForm.ts, der Zählerstand mit dem Wert von jetzt) und Objekt; das Mietverhältnis hat
  `tenancyStamp`. Teilrümpfe (Beleg zuordnen, Betrag prüfen, Art einer Zahlung) schicken nichts mit, sie ändern nur, was
  sie nennen. Tests: gleichzeitigBearbeiten.test.tsx, kostenGleichzeitig.test.tsx.
- **Ändern und Löschen nennen das gewählte Objekt** (#692): Jeder Aufruf von `PUT`/`DELETE /api/<Sammlung>/:id` (und
  `…/split`) geht durch `withProperty(…, propertyId)`, ebenso jedes Anlegen von Mietverhältnis, Zahlung, Ablesung,
  Kautionsbuchung und CO₂-Erstattung (der Server prüft dann den Verweis im Rumpf), ebenso jeder Aufruf an Heizanlage, Lieferung, CO₂-Erstattung,
  Kautionsbuchung, Mieterhöhung und an `…/change`, `…/rent-increases`, `…/rent-increase/plan`, `…/interim-gaps` (dort
  auch die lesenden, der Wächter sieht die Methode nicht); der Server prüft beim Ändern, Löschen und Versenden, ob der
  Datensatz dazu gehört, und lehnt sonst ab. Dasselbe gilt für Adressen aus `settlementPaths` und `closedCheckPath`
  (zweiter Wächter dort). Unterkomponenten ohne Prop nehmen `useOptionalProperty()`. Ausgenommen ist
  nur, was über alle Objekte arbeitet (Ordner der Belege, „Beleg zuordnen“, „Betrag prüfen“), und fuelCredit.ts, das nur
  die Adresse baut (FuelCard hängt das Objekt an). Wächter mit Ausnahmeliste in pages/objektBeimAendern.test.tsx.
- **Umsatzsteuer in den Stammdaten** (#316, S1-4.2, [VatTenancyFields.tsx](../../client/src/components/VatTenancyFields.tsx), Logik in
  [vatForm.ts](../../client/src/vatForm.ts), Karte [VatSettingsCard.tsx](../../client/src/components/VatSettingsCard.tsx) mit
  [vatSettingsForm.ts](../../client/src/vatSettingsForm.ts)): Die Fragen stehen nur an einer Einheit der Art Gewerbe oder Stellplatz
  oder bei einer gespeicherten Stufe mit Umsatzsteuer (`vatQuestions`), in der Reihenfolge der Spezifikation; ohne
  Umsatzsteuer schickt `vatBody` keinen Schlüssel. **Stellplatz** (#890, `vatModeOf`: gespeicherte Stufe vor Art der
  Einheit): „Vermieten Sie den Stellplatz mit Umsatzsteuer?“ mit eigenen Antworten (`VAT_PARKING_OPTIONS`), ohne Frage
  nach der Nutzung; „Ja“ schreibt `parking` (`vatBody(…, unitKind)`), Bestätigungen bleiben unverändert in `keep`; Ende
  und Grund mit eigenen Listen (`usageLeft` heißt dort „gehört ab dann zu einer steuerfreien Vermietung an denselben
  Mieter“). Ein 409 mit `parkingStatus` fragt „Kleinunternehmer oder regelbesteuert?“ (Bestätigen, dritte Wahl,
  Abbrechen speichert nichts) und schickt `vatStatusAnswer`. Keine Hinweise, die über den Namen raten, ob Wohnungs- und
  Stellplatzmieter dieselbe Person sind. Stufen und Bestätigungen, die das Formular nicht zeigt, gehen unverändert mit (`keep`). Ob Beträge netto
  erfasst sind, nimmt `vatBody` je Monat aus der gespeicherten Staffel (`storedVat`, `keepAmountsBasis`), nie aus dem
  Formular; eine vorgezogene Option ist davor brutto. Eine gespeicherte Antwort „Nein oder weiß nicht“ behält ihren Tag
  (`savedNoOn`). Ein 409 mit
  `smallBusiness` fragt „Auf die Kleinunternehmerregelung verzichtet?“ und schickt `waiveSmallBusiness`. Die Karte
  „Umsatzsteuer“ der Einstellungen erscheint erst mit gespeichertem Status oder Nummer (`showsVatSettings`), schickt nur
  Geändertes mit `seenPart(VAT_SETTINGS_KEYS)` und fragt bei `vatStatusTouches` nach (`confirmVatStatus`). Cockpit:
  `vatOptionUnconfirmed` (Hilfe, zählt nie; jede Antwort des laufenden Jahres beendet sie). Am Objekt ([PropertyVatFields.tsx](../../client/src/components/PropertyVatFields.tsx) in
  PropertyFields, Logik `propertyVatBody` in vatSettingsForm.ts, Teil `vat`/`vatSaved` der `PropertyForm`): zugeklappt und
  nur da, wenn Einstellungen oder Objekt Angaben haben (`showsPropertyVat`); „Wie in den Einstellungen“ leert Status,
  Steuernummer und USt-IdNr. des Objekts. PropertyCard fragt bei `vatStatusTouches` nach (`confirmVatStatus`, neben
  `confirmSpread`). Tests: vatForm.test.ts, vatSettingsForm.test.ts, pages/Stammdaten.vat.test.tsx,
  components/PropertyCard.vat.test.tsx, Brückentests in formBodies.server.test.ts.
- **Umsatzsteuer an der Kostenposition** (#316, S1-4.3, [InputVatField.tsx](../../client/src/components/InputVatField.tsx), Logik in
  [inputVatForm.ts](../../client/src/inputVatForm.ts)): erscheint nur bei `showsInputVat` (Mietverhältnis mit Option im Objekt und im
  Zeitraum der Position, `hasVatTenancyIn`, oder gespeicherte Angabe). `ItemForm.inputVat`/`inputVatHad`; ohne Angabe
  und ohne Gespeichertes schickt `buildCostItemBody` keinen Schlüssel. Eine gespeicherte Steuer geht unverändert
  zurück, solange Betrag und Auswahl gleich sind (`InputVatForm.saved`, I8: Teile einer aufgeteilten Rechnung). Sätze der Auswahl aus dem Register (E25,
  `rateButtons`), ein gespeicherter anderer Satz steht zusätzlich zur Wahl. Gebühren zeigen `MUNICIPAL_ASK` (E13),
  Grundsteuer/Versicherung/Gemeinschaftsabrechnung bieten „keine“ mit einem Klick (im Formular nicht still vorbelegt,
  in der Sammelerfassung vorbelegt). `carryOverForm` leert die Angaben. Sammelerfassung im Seitenfenster
  [UstNachtragen.tsx](../../client/src/components/UstNachtragen.tsx) (Knopf „Umsatzsteuer nachtragen …“ an der Karte der
  Kostenpositionen, `nachtragenRows`/`nachtragenBody`, ein `PUT /api/cost-items/input-vat` mit `withProperty`). In der kompakten Maske des
  Eingangs (AssessmentReview) steht unter dem Betrag einer Zeile aus der E-Rechnung „darin … Umsatzsteuer (E-Rechnung)“
  (`lineVatNote` in assessment.ts), nur bei `AssessmentView.inputVatApplies`; ein berichtigter Betrag sagt, dass die
  Steuer dann im Formular einzutragen ist. Gebucht wird sie vom Server (bookingPlan.ts), die Maske hat kein eigenes Feld.
  **Anzeige** (#889): Erscheint das Feld, sagt der Hinweis am „Betrag €“ vor dem Satz zur Gutschrift, dass der Betrag brutto
  ist, ein Beleg ohne Umsatzsteuer aber mit seinem Betrag gilt (`GROSS_AMOUNT_HINT`; nie „wie auf dem Beleg“, ein Teil einer
  aufgeteilten Rechnung trägt nur seinen Anteil; ohne Feld wörtlich wie vorher, `CREDIT_HINT`), und solange eine Position
  des Zeitraums ohne Angabe ist, nennt `NACHTRAGEN_NOTE` darunter den Knopf an der Karte. Bewusst dieselbe Auswahl wie der
  Knopf (`nachtragenRows`), also auch Positionen, bei denen dort nur „keine“ vorbelegt ist. Die Kostenliste zeigt unter dem Betrag wie den
  Lohnanteil „darin Umsatzsteuer: …“, nur bei einem Wert ungleich 0. Tests: pages/Kosten.umsatzsteuer.test.tsx.
- **Beträge auf netto umstellen** (#316, S1-4.4, [VatConvertDrawer.tsx](../../client/src/components/VatConvertDrawer.tsx), Logik in
  [vatConvert.ts](../../client/src/vatConvert.ts), Rechnung in shared/vatConvert.ts wie in der Route): Knopf unter der Kaltmiete der
  Stammdaten, solange `pendingConversion` eine Stufe mit „kommt hinzu“ und brutto erfassten Beträgen findet. Eigenes
  Fenster, nicht Teil des Formulars „Mietverhältnis“ (der Umstieg schreibt dessen Staffeln; ein offenes Formular hielte
  einen überholten Stand). Vorschau je Staffel (`convertPreview`: bisher, netto, Umsatzsteuer; `offText` bei einer Rundung,
  die nicht aufgeht; `skipped`: Monate ohne Umsatzsteuer mit Grund, `refused` ohne „Speichern“, wenn keiner umstellbar
  ist; `context` aus Stammdaten mit `conversionContext` wie in der Route), Primärknopf „Speichern“ (S16 verbietet „Umstellen“), `PUT …/vat-convert` mit dem Monat, danach
  `reload`. Das Feld „Kommt die Umsatzsteuer … hinzu?“ nennt den Weg (`onTopHint`), das Cockpit zeigt
  `staffelConvertCheck` (offener Punkt, zählt zum Fortschritt und ändert offen eine Zahl, `changesNumbers`; nach dem
  Abschluss nur Hilfe; Geldprüfung S1-6a, K3: bis zum Umstieg trägt der Vermieter die Steuer aus dem vereinbarten Betrag). Tests: vatConvert.test.ts, vatForm.test.ts, pages/Stammdaten.vat.test.tsx.
- **Die Einstellungen schicken nur die Schlüssel ihrer Karte mit** ([settingsSeen.ts](../../client/src/settingsSeen.ts)): „Vermieter &
  Zahlung“, die Druckeinstellungen der Seite Abrechnung und die KI-Belegauswertung (ohne `consent`) hängen
  `ifUnchanged(seenPart(…))` an `PUT /api/settings`. **Gesehen ist, was der Server geliefert hat, nicht was das Formular
  zeigt** (eine Vorgabe wie „30 Tage“ oder „aus“ gliche dem gespeicherten „nichts“ nicht), gemerkt beim Füllen des
  Formulars und nach dem eigenen Speichern aus der Antwort; die Druckeinstellungen merken ihn, solange kein Entwurf offen
  ist. Nach einer Ablehnung zeigt die Karte „Vermieter & Zahlung“ den Stand von jetzt, außer in den hier geänderten
  Feldern (`mergeStale`), nennt das Geänderte mit seinem Wert von jetzt und lässt erneut speichern (eine Karte hat kein
  „schließen und erneut öffnen“). **Was beide geändert haben, und was im Brief zusammensteht** (`LANDLORD_GROUPS`:
  Name und IBAN, Name und Anschrift), ist vor dem nächsten Speichern zu entscheiden („Meine Eingabe behalten“ /
  „Wert(e) von dort übernehmen“), und die Entscheidung nennt je Knopf die Werte, die danach gelten; sonst stünde still
  ein Kontoinhaber neben einer IBAN, die niemand so zusammen eingegeben hat. **Ein Feld, das nur dort geändert wurde,
  zeigt auch in einer solchen Gruppe den Wert von dort, nie den alten** (Durchsicht S1: sonst setzte „Meine Eingabe
  behalten“ die IBAN des anderen Fensters still zurück); zur Wahl steht nur die eigene Eingabe. Die KI-Karte
  (`keepOwnValues`) und die Druckeinstellungen führen ebenso zusammen, ohne Rückfrage, und der Stand von jetzt gilt
  danach als gesehen. **Die
  Einstellungen hält die App** und lädt sie beim Seitenwechsel nicht neu: Beim Öffnen fragen die Seite Einstellungen und
  das Fenster „Drucken“ den Stand von jetzt (`useFreshSettings`), weicht er ab, lädt die App neu, und ein unberührtes
  Formular übernimmt ihn. Die Antwort zur Update-Prüfung bleibt ein Teilrumpf ohne Angabe. Wer einer dieser Karten ein Feld gibt, trägt es in ihre
  Schlüsselliste ein. Tests: Einstellungen.gleichzeitig.test.tsx.
- **Tests**: jsdom bekommt `showModal()`, Popover-Ereignisse und `:modal` aus
  [src/testing/dialog.ts](../../client/src/testing/dialog.ts), Tastendrücke wie im Browser aus
  [src/testing/keys.ts](../../client/src/testing/keys.ts) (`press`). `<dialog>` hat die Rolle `dialog`, die
  Rückfrage `alertdialog`; wer nach einer Eingabe „Abbrechen“ klickt, bestätigt danach „Verwerfen“.
- **Verlauf** ([pages/Verlauf.tsx](../../client/src/pages/Verlauf.tsx), Logik in [journalRevert.ts](../../client/src/journalRevert.ts) und
  [journalView.ts](../../client/src/journalView.ts), #318; seit #991 der Reiter „Verlauf“ der Einstellungen, `embedded` ohne eigenen
  Seitenkopf, sein Untertitel als erster Absatz; alte Ziele `verlauf` leiten über `RENAMED` weiter): Filterzeile über der Liste (`field-grid` mit `Field`: Objekt als „Nur
  gewähltes Objekt / Alle Objekte“, weil die Seitenleiste das Objekt wählt; Bereich aus `KIND_OPTIONS`; „Von“/„Bis“ als
  Datum, Breite `s`, gerechnet in der Zeitzone des Browsers; Suche nach 300 ms Pause). Ein Filter beginnt die Liste neu,
  Blättern bleibt `before` in Stücken zu 50. Aufgeklappt trägt ein Eintrag Gefahrknöpfe mit Rückfrage (`useConfirm`,
  `danger`): an der neuesten Gruppe insgesamt „Rückgängig …“ (der Server sagt es mit `newest`; der oberste Eintrag der
  Liste ist es nicht immer, denn sie zeigt nur das gewählte Objekt), sonst „Diese und alle späteren Änderungen
  zurücknehmen …“ und „Nur die späteren Änderungen zurücknehmen …“. Die Rückfrage kommt aus der Vorschau des Servers
  (`revertQuestion`: Titel „Zum Stand vor/nach „…“ zurückkehren?“, die ersten acht Einträge, Dateien aus dem
  Papierkorb, die Sätze des Servers wie „Zustimmungen bleiben“); eine Grenze steht als `NoticeBox` am Eintrag, ohne
  Rückfrage. Danach eine Mitteilung (`revertedMessage`: ein Eintrag mit Titel, mehrere mit ihrer Zahl), der Bestand der App neu
  geladen (`onReverted`, das `reload` der App samt Objekten; Zeitraum, Namen, Wohnungen, Mietverhältnisse und
  Heizanlagen können sich geändert haben) und die Liste neu. Zurückgenommene Einträge tragen
  „zurückgenommen“, Schranken haben keine Knöpfe; nur lesbare tragen beide Knöpfe, denn die Vorschau entscheidet, ob
  der Stand über eine Sicherung erreichbar ist. Mitteilungen haben keine Aktion; nach Läufen mit vielen Einträgen
  („Monate als bezahlt erfassen“, Stände zu einem Stichtag, #1004) steht stattdessen die Zeile
  [UndoRun.tsx](../../client/src/components/UndoRun.tsx) mit „Rückgängig …“: Sie nimmt nur die Gruppe dieses Laufs zurück
  (`undoRunRefusal` in journalRevert.ts) und verweist nach weiteren Änderungen auf den Verlauf.
- **Sicherungspunkte in der Zeitachse** (#318, server/src/db/CLAUDE.md „Sicherungspunkte im Verlauf“): Die Liste kommt
  mit `snapshots=1` (`journalQuery`); `isSnapshot` trennt die Zeilen, geblättert wird ab der ältesten **Gruppe**, und eine
  Seite ist voll, wenn sie 50 Gruppen trägt. Eine Sicherung ist eine eigene, ruhige Zeile (`SnapshotRow`, `data-snapshot`,
  `bg-chip`, 💾, kein `<details>`): Zeitpunkt (`snapshotWhen`, „laut Datei“ bei der Dateizeit), Titel, Größe
  (`fileSize`) und „Zu diesem Stand zurückkehren …“ (Gefahrknopf, `aria-describedby` auf die Zeile). Vorschau, dann die
  Rückfrage aus `snapshotQuestion` (`danger`, also Startfokus „Abbrechen“; „Zurückkehren“): alles danach wird ersetzt,
  die aktuellen Daten werden vorher als `mietfuchs.sqlite.vor-restore` gesichert, fehlende Belege, Belege aus dem
  Papierkorb, die Zustimmungen. Kommt die Vorschau eines Eintrags mit `kind: 'snapshot'`, steht der Eintrag im Titel und
  darunter „Schritt für Schritt geht das nicht, nur über die Sicherung …“ mit den Gründen; über einen Abschluss hinweg
  schickt der Server diese Vorschau nie, die Ablehnung nennt dann die Abrechnungen und „Wieder öffnen“ (Durchsicht von
  PR #442, M2). Ohne sichere Zählung (`later: null`) nennt die Rückfrage keine Zahl. Die Einleitung der Seite ist kurz
  (drei Sätze), die Einzelheiten stehen in einem eingeklappten „Mehr dazu“. Nach dem Einspielen lädt die
  Seite **immer** neu (`reloadPage`, im Test hineingereicht); die Sätze des Servers stehen danach einmal oben
  (sessionStorage, `keepRestoreNotes`/`readRestoreNotes`, mit try/catch). In den Einstellungen steht an Stelle der
  früheren Karte „Automatische Vorversionen“ nur „Automatische Sicherungen und frühere Stände finden Sie im Verlauf.“
  mit Link, der in den Reiter „Verlauf“ wechselt; das ZIP-Backup bleibt dort.

## Übersetzung durch den Browser ist aus

Eine Übersetzung ersetzt die Textknoten der Seite. React schreibt danach in Knoten, die nicht mehr angezeigt werden: Beträge
bleiben auf dem alten Stand, und beim Entfernen stürzt die Seite mit `removeChild` ab (#1134, beides nachgestellt).
`client/index.html` trägt deshalb zwei Angaben, und beide sind nötig:

- `<meta name="google" content="notranslate">`: Chrome bietet die Übersetzung nicht mehr von selbst an
  ([Entwurf von Chromium](https://www.chromium.org/developers/design-documents/translate/)).
- `translate="no"` an `<html>`: Von Hand lässt sich die Übersetzung in Chrome weiter starten (`CanManuallyTranslateInternal` in
  translate_manager.cc prüft den Vermerk nicht). Das Skript von Google, das Chrome dafür lädt, überspringt aber Elemente mit
  `translate="no"` samt Inhalt (im Quelltext gelesen im Dezember 2026, nicht im echten Chrome ausprobiert). Allgemein:
  [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/translate).

Übersetzt etwas trotzdem (Erweiterung), fängt die Fehlergrenze den Absturz (ErrorBoundary.tsx); veraltete Beträge sieht sie nicht.

## Aufklappen

- **Ein Pfeil für alles, was aufklappt**, ▸ zu und ▾ offen, gedämpft, vor dem Text: zentral in index.css über
  `summary::before` (der Marker des Browsers ist aus, `list-style: none`) und für Knöpfe über die Klasse `disclosure`
  mit `aria-expanded`. Für Vorleser ist der Pfeil leer (`content: '▸' / ''`), im Druck fehlt er. In Safari < 17.4 und
  Firefox < 128 ist diese Schreibweise ungültig; dann gilt die Rückfalldeklaration davor, und der Vorleser liest den Pfeil
  mit (bewusst hingenommen). Im `summary` steht der Pfeil absolut am Anfang, ein umbrechender Titel hat hängenden Einzug
  (`padding-inline-start`, kein `text-indent`, das sich auf Plaketten vererbte). Keine Sonderregel zeichnet einen eigenen
  Pfeil oder Marker; ein Flex-`summary` (Register im Ordner der Belege) und ein Knopf tragen ihn als erstes Flex-Kind.
- **Ein `<summary>` behält seinen Titel**, den Zustand zeigt der Pfeil (Titel zitieren die Anleitungen, guides.test.ts).
- **Ein Knopf, der etwas in der Seite auf- und zuklappt, ist `DisclosureButton`**
  ([components/DisclosureButton.tsx](../../client/src/components/DisclosureButton.tsx): `open`, `onToggle`, `closedLabel`,
  `openLabel`, `controls`, `className`, `describedBy`). Sein Text nennt, was der Klick tut: „Mehr dazu“/„Weniger“
  (Hinweise, beschrieben durch ihren Titel), „Mehr“/„Weniger“ (Kopfzeile der Abrechnung), „Rechenweg“/„Rechenweg
  schließen“, „Ablesungen (N)“/„Ablesungen schließen“ (Zähler). Kein Pfeil im Text. Ein Knopf, dessen Text an einem
  Zustand hängt (`{open ? '…' : …}`), gilt als Aufklapper und ist ohne den Baustein ein Befund. Menüs und Popover
  (MobileNav, popover.tsx) sind keine Aufklapper; ein Knopf, der nur nachlädt („Ältere anzeigen (N)“ unter „Ohne Position“), auch
  nicht. Wächter S33 in uiRules.test.ts; der Browserlauf misst, dass der Pfeil neben der ersten Textzeile steht und ein
  umbrechender Titel jede Zeile an derselben Stelle beginnt.

## Knöpfe, Karten, Anlegen

- **Feste Verben**: Im Seitenfenster heißt der Primärknopf „Anlegen“ oder „Speichern“, „Abbrechen“
  ist nie primär; kein „OK“, „Übernehmen“, „Hinzufügen“, „Umstellen“ als Primärknopf. „+ … anlegen“
  öffnet ein Fenster, „+ weitere …“ fügt eine Zeile an; „… hinzufügen“ gibt es nicht. Fachliche
  Verben mit Folgen bleiben („… abschließen“, „Buchen“, „Zuordnen“). Ausnahme: „Anlegen und zu …
  wechseln“. **Gefahrknöpfe** (`btn ghost danger-ghost`) tragen „…“, wenn eine Rückfrage folgt, und
  stehen mit `ml-auto` rechts. Wächter S16 für verbotene Verben und „…“; das Verb im Seitenfenster und den Abstand prüft die Durchsicht. **Wer einen Knopf umbenennt, zieht die Anleitungen und
  die Meldungen des Servers mit** (guides.test.ts, ui-labels.test.ts).
- **Anlegen oder Bearbeiten heißt Seitenfenster**, auch Ablesung, Lieferung, Mieterwechsel,
  Zeitraumwechsel, der Zeitraum der Heizung, die getrennte Heizkostenabrechnung, die Schätzung nach § 9a
  (geöffnet aus der Zeile der Wohnung, „Schätzen“/„Ändern“) und das Objekt (die Karte „Objekt“ zeigt nur an,
  `propertySummary`; angespannter Wohnungsmarkt und Kappungsgrenze stehen in Karte und Formular zugeklappt unter „Weitere
  Angaben“, `propertyRentRows`, `rentExtraOpen`, #765). **Ablesung** (Zaehler.tsx, Logik in [readingForm.ts](../../client/src/readingForm.ts)): ein Fenster für
  Anlegen und Bearbeiten (✎ je Zeile, `PUT /api/readings/:id` mit `buildReadingUpdate`: Abgewähltes ausdrücklich, nie
  der Zähler und nie das Eichjahr des neuen Zählers, das der Server im PUT ablehnt; Abgewähltes als `null`, damit kein
  `replacement: false` gespeichert wird; ein Stichtagswert des Heizkostenverteilers hat kein ✎, er hat sein eigenes
  Formular). Vor dem Speichern fragt `readingQuestion`: Datum nach heute oder ein negatives Segment zur Ablesung
  unmittelbar davor oder danach, **verglichen wie `meterSegments` in calc.ts** (ist die spätere Ablesung ein
  Zählerwechsel, zählt ihr Endstand des alten Zählers, ohne Endstand keine Frage; am selben Tag gilt die letzte der
  Liste, `latestReading`, wie beim Anhalt „Letzter Stand“); beim Heizkostenverteiler rät sie zum Stichtagswert statt
  zum Zählerwechsel. **Rückfrage, kein Verbot**. Das Datum einer neuen Ablesung ist nur dann mit heute vorbelegt, wenn
  heute im gewählten Zeitraum liegt (`newReadingForm`; sonst leer, denn ein übersehenes Datum verschiebt Geld zwischen
  Mietern), ohne `changedFrom` (vorbelegt gilt hier nicht als geändert), und solange es unberührt ist, steht
  `PREFILLED_DATE_HINT` am Feld. Der Mieterwechsel erfasst seine Stände über tenantChange.ts und fragt nicht.
  Mit Vorschau
  verwirft **jede Änderung nach der Vorschau die Vorschau** (auch eine verspätete Antwort gilt dann
  nicht, Folgenummer je Anfrage), und ein Satz sagt, dass sie neu nötig ist.
  Beispiel „Monate als bezahlt erfassen“ im Mietkonto (#608, [markPaidForm.ts](../../client/src/markPaidForm.ts)): Die Vorschau
  folgt `value` über einen Effekt; ein Auswahlfeld, dessen `onChange` selbst fragt, hält saveOnChange.test.ts für Speichern.
  Was die Vorschau verhindert, steht als Satz an ihrer Stelle, nicht am Feld: `Field` nimmt die Meldung bei der nächsten
  Eingabe zurück (`onFix`).
- **Mietkonto je Mieter einklappbar** (#765, Punkt 9, Logik in [ledgerFold.ts](../../client/src/ledgerFold.ts)): Offen von selbst nur,
  wo etwas zu tun ist (`needsAttention`: Rückstand, keine Kaltmiete, Übertrag eines Rückstands, „offen seit“, Hinweis der
  Stufe Warnung zur nicht mehr einforderbaren Vorauszahlung, Monat laut Verwendungszweck außerhalb); sonst zugeklappt mit
  der Zeile `foldSummary` (Soll, gezahlt, Stand) neben „Monate und Beträge“ (`DisclosureButton`), das Abzeichen im Kopf
  bleibt. Die Wahl gilt je Sitzung, Objekt und Jahr (sessionStorage, `foldKey`, mit try/catch) vor der Voreinstellung;
  „Alle öffnen“/„Alle schließen“ ab zwei Karten; ein Sprung (`rentLedger`) öffnet sein Ziel. Zugeklappt ist der Inhalt
  `hidden print:block`: **gedruckt wird alles**. Die Reihenfolge der Karten bleibt die des Servers (wie im Druck); wer im
  Rückstand ist, nennt eine Zeile darüber mit Sprung (`arrearsList`), der die Karte öffnet und hervorhebt.
- **Seltene Aktionen einer Zeile im Menü „Mehr“** (#765, Punkt 6, [ActionMenu.tsx](../../client/src/components/ActionMenu.tsx), Einträge
  der Mietverhältnisse in [tenancyActions.ts](../../client/src/tenancyActions.ts)): Die häufigste Aktion bleibt als Knopf (✎), alles
  Übrige (Mieterwechsel, Akte, Kaution führen, Mieterhöhung) steht im Menü, Löschen nicht (siehe unten). Gebaut auf `usePopover`
  mit `role: 'menu'` (dritter Nutzer in S12), Knopf „Mehr“ mit dem Mieter als `sr-only`, `aria-haspopup="menu"`; Einträge
  `menuitem` mit `tabIndex={-1}` (Pfeiltasten rundum, Pos1, Ende; Tab schließt und gibt den Fokus an „Mehr“), Fokus beginnt
  beim ersten. **Ein gesperrter Eintrag bleibt stehen** (`aria-disabled`, nicht `disabled`, damit er erreichbar ist), sieht
  gesperrt aus (`menu-item` in tw.css) und trägt seinen Grund im Text. Ein Eintrag mit Gefahr steht hinter einem
  `separator` immer in Rot (`menu-danger`); Breite höchstens 24rem (`action-menu`), am Handy über den Einträgen der Name. Gewählt wird erst, wenn das Menü zu ist und
  den Fokus an „Mehr“ zurückgegeben hat; sonst nähme er dem eben geöffneten Seitenfenster den Fokus. Tests wählen über
  `chooseAction` (src/testing/actionMenu.ts), der Browserlauf öffnet Seitenfenster auch aus dem ersten Menü einer Seite.
- **Löschen im Fenster** (Rückmeldung zu #991: „löschen ins Bearbeiten-Fenster, einheitlich überall“): Eine Zeile trägt
  „✎ Bearbeiten“ und höchstens eine Hauptaktion; „Löschen …“ steht im Fenster „… bearbeiten“ links im Fuß, über das Prop
  `remove` von `Drawer` (`{ onRemove, reason?, label? }`, Klasse `btn ghost danger-ghost`, vor „Abbrechen“). Die Rückfrage
  bleibt dieselbe; ein gesperrtes Löschen nennt seinen Grund daneben (`reason`, `aria-describedby`: gesperrtes Dokument,
  verknüpfte Lieferung). Eine Ablehnung oder Sperre steht in der Sammelmeldung des Fensters (`errors.show`), nach dem
  Löschen schließt es. **Den Löschaufruf nicht in `saving.run` legen**: Der gesperrte Knopf bekäme nach „Abbrechen“ der
  Rückfrage den Fokus nicht zurück (confirmFocus.test.tsx). Ausnahmen mit Löschen an der Zeile, weil sie kein eigenes
  Fenster haben: gekoppelte Programmfenster, gemerkte Zahler, Kautionsbuchungen im Fenster „Kaution“, die
  Stichtagsablesung, Zahlungen aus der Kaution, Belege im Eingang, die Sicht „Kann weg“, die Leiste der Auswahl; dazu
  Einträge einer Liste im Fenster („Entwurf löschen …“ der Mieterhöhung). Ein eigener Ordner der Unterlagen hat statt
  „Mehr“ mit „Umbenennen“ den Knopf „✎ Bearbeiten“ (Fenster „Ordner bearbeiten“), ein Konto des Kontoauszugs statt
  „Umbenennen“ und „Konto entfernen …“ ebenso („Konto bearbeiten“, gesperrt mit Grund, solange Auszüge daran hängen).
  Ein laufender Löschaufruf sperrt das Fenster nicht (`busy` bleibt aus, damit der Fokus zurückkommt); bewusst
  hingenommen, ein zweiter Klick ergibt höchstens eine Ablehnung des Servers. Wächter `deleteOutsideWindow` in
  server/test/ui-labels.test.ts (kein Menüeintrag „… löschen …“, kein eigener Löschknopf im Körper eines Fensters); Tests
  öffnen das Fenster mit `deleteInDrawer` (src/testing/deleteInDrawer.ts).
- **Ein Ort je Aktion** (#991, Rückmeldung „mal hier, mal dort, mal zweimal“): Was eine Seite oder ein Reiter als
  Ganzes anlegt, einliest, auswählt, druckt oder exportiert, steht oben rechts im Seitenkopf (`PageHeader actions`; ein
  Reiter oder ein Baustein, der den Zustand hält, über `TabActionsSlot`/`TabActions`, so Mietkonto, Kosten, Stammdaten
  mit der Karte „Heizung“, Eingang), **auch im leeren Zustand**, der Primärknopf zuerst, dann die sekundären, die
  Gefahr (`ml-auto`) zuletzt. Abrechnung: die ganze Gruppe des Zustands (abschließen, als versendet markieren samt
  Datum, Drucken, Mehr, Wieder öffnen …) mit dem Sprungziel `sentAt`; „Mehr“ geht direkt unter dem Kopf auf. Steuer:
  Drucken und ZIP oben, Jahr, Ansatz und der Haken des ZIP in der Karte. Was nur einer Karte gilt (Lieferung,
  Erstattung, eigener Termin, Unterordner, „Alle grünen übernehmen“ der offenen Umsätze), steht in ihrem Kopf,
  **immer `btn small secondary`** (S42), höchstens ein Knopf. Ein Leerzustand wiederholt keinen Knopf seiner Seite
  (S41), sein Satz nennt ihn („oben rechts mit „+ Gerät anlegen““); ein Knopf im Leerzustand führt nur woandershin.
  Dieselbe Aktion steht nicht an zwei Stellen zugleich (kein „+ Gerät anlegen“ je Bereich neben dem im Kopf; „Ergebnis
  je Mieter ansehen“ nur an der Karte „Abrechnungen je Mieter“, unter „Mehr“ nur „Ergebnis aller Objekte“).
  Im Fuß einer Karte nur „Speichern“ links und Gefahrknöpfe rechts. Ein kleiner Knopf ist nie primär (S44; Ausnahmen
  mit Grund in der Liste), und im Seitenkopf steht der Primärknopf zuerst (S43). **Zeilen mit Daten** tragen „✎ Bearbeiten“
  (`btn small secondary`) und „Löschen …“ (`btn small ghost danger-ghost`) als Wort, der Name für Vorleser nennt den
  Datensatz (S45); das bloße Symbol bleibt dem Entfernen einer Zeile im Formular. **Ein Verb je Datensatz**: „anlegen“
  (Zahlung, Arbeit, Kostenposition …), „erfassen“ nur für „Monate als bezahlt erfassen …“ und „Von Hand erfassen“ eines
  Belegs; abgelöste Beschriftungen stehen in `RETIRED` (server/test/ui-labels.test.ts). Ein Leerzustand nennt den Knopf
  oben rechts mit Namen. Fehlt die Voraussetzung ganz (Mietkonto ohne Mietverhältnis), steht kein gesperrter Kopfknopf,
  der Leerzustand führt hin; ein gesperrter Knopf nennt seinen Grund dahinter. **Fenstertitel** sagen, was der Knopf
  sagt: „Zähler anlegen“, „Kostenposition anlegen“, nie „Neuer …“ (S46); alte Zeilenverben („Ändern“, „Entfernen“, ein
  nacktes „Bearbeiten“) verbietet S47, ein fester `aria-label` ohne Datensatz an „✎ Bearbeiten“ oder „Löschen …“ S48.
  Dokumente legt überall „+ Dokument anlegen“ an (Fensterknopf „Anlegen“), in den Unterlagen oben rechts für den gewählten
  Ordner samt „+ Notiz anlegen“. Eine Karte speichert mit „Speichern“, den Namen der Angabe hört der Vorleser
  (`sr-only`). **Formularzeilen**: Entfernen mit 🗑 (`icon-btn danger`, `aria-label` „… entfernen“), Anfügen mit
  „+ weitere …“ (`btn small secondary field-add`). Jeder „✎ Bearbeiten“ und „Löschen …“ nennt den Datensatz für
  Vorleser (S49; ohne nur, wo Umfeld oder Fenster ihn nennt, Liste `NAMED_BY_CONTEXT`). **„… ändern“ statt
  „✎ Bearbeiten“** nur für eine Einstellung mit Folgen für die Rechnung (Abrechnungszeitraum, Erfassung, Zeitraum der
  Heizung); Server, Lexikon und Anleitungen nennen sie so. **Löschen** steht im Fenster „… bearbeiten“ links im
  Fuß, nie in der Zeile oder unter „Mehr“, außer wo die Zeile kein Fenster hat (siehe „Löschen im Fenster“). In
  Tabellenzellen kein `ml-auto`, in einer Zeile aus Flex steht die Gefahr damit rechts. Trägt der Kopf einer Karte die
  Plakette ihres Stands (Mietkonto je Mieter) oder hat eine Ansicht ihre eigene Bedienzeile (Jahresplan mit Jahr), steht
  die eine Aktion dort statt im Kopf. „✎ anpassen“ an der Vorauszahlung der Abrechnung ist eine Aktion an einem Feld und
  heißt so, weil Rechentexte und eingefrorene Stände sie nennen. Versand heißt überall „Als versendet markieren“.
  Dateien in den Eingang heißen überall „Dateien ablegen …“, der Sprung vom Beleg zur Position „Position öffnen“, das
  Lösen „Zuordnung lösen“; ein Fenster heißt wie sein Knopf (Druck des Mietkontos je nach Einstieg „Auszug, Stand oder
  Erinnerung: …“ bzw. „Zahlungserinnerung an …“). Sprünge zum Versand heißen wie der Knopf („Als versendet markieren“), Fenster einer Aktion aus „Mehr“ tragen ihren Namen
  („Kaution führen: …“). S48 prüft auch Template-Literale: Ein `aria-label`, das nur ein Gattungswort einsetzt, nennt
  keinen Datensatz. Texte zitieren keine Knöpfe von vor #991 (RETIRED in ui-labels.test.ts: „Ändern“, „Entfernen …“). **Einzige bewusste Doppelung**: „Mieterhöhung“ an der
  Kaltmiete (#793, nur solange sie möglich ist) und im Menü „Mehr“ der Zeile, das nach dem Auszug den Grund nennt.
  Ein weiteres Objekt legt die Karte „Weitere Objekte“ der Stammdaten an („+ Objekt anlegen“); ab
  zwei Objekten steht als Abkürzung ein „+“ neben dem Umschalter (einzige Ausnahme von S27). Beide
  öffnen dasselbe Fenster (`NewPropertyProvider`) mit denselben Feldern wie „Objekt bearbeiten“
  (`PropertyFields`).
- **Eine Karte mit Überschrift ist `Card`** (Titel, höchstens eine Aktion als `aside`, weitere Angaben
  wie Drag-Handler gehen an die `section`). Wächter S31 erkennt auch `className` als Ausdruck, einen
  Kommentar vor der Überschrift und einen eigenen Kopf als `div` um sie.
- **Eine Karte, ein Speichern** ([Card.tsx](../../client/src/components/Card.tsx)): Trägt eine Karte ein Formular,
  ist es ein Entwurf mit **einem** `<DraftActions layout="card">` am Fuß. Was je Zeile einer Liste
  gespeichert wird, ist ein Entwurf am Feld in einer eigenen kleinen Komponente. Eine Karte, die ein
  Seitenfenster öffnet, speichert dort. Wächter S19 (sieht keine Unterkomponenten).

## Entwürfe: nichts speichert beim Anklicken

- **Auswahlfelder und Häkchen speichern nicht beim Anklicken** (#309). Sofort gespeichert wird nur,
  was keine Daten ändert (Zeitraum, Objekt, Design, Antwort zur Update-Prüfung). Alles andere ist
  ein Entwurf: `useDraft(saved, { scope, isValid })` ([useDraft.ts](../../client/src/useDraft.ts), Logik in
  [draft.ts](../../client/src/draft.ts)) mit `set`, `dirty`, `discard`, `save(fn)` (Doppelklick-Sperre, Fehler
  lässt den Entwurf stehen); ein neuer gespeicherter Wert wird nur ohne offenen Entwurf übernommen.
  `<DraftActions>` zeigt „Speichern“/„Verwerfen“ nur bei Änderung; `what` steht unsichtbar **hinter**
  dem sichtbaren Text, nicht als `aria-label` (WCAG 2.5.3). Wechselt die Seite den `scope` selbst,
  fragt sie vorher (`useConfirmDiscard`).
- **`isValid`**: Fällt der Wert eines Entwurfs aus den Optionen, ist der Entwurf verworfen, sonst
  zeigte der Browser den ersten Eintrag und „Speichern“ schickte einen unsichtbaren Wert. Bei einer
  Karte mit mehreren Feldern wird nur gesendet, was sich geändert hat (sonst würde eine geerbte
  Angabe als eigene gespeichert). Eine Rückfrage vor dem Speichern ergibt bei „Abbrechen“ `keepDraft`.
- **Offene Formulare melden sich an**, damit Wechsel von Seite, Objekt und Zeitraum und das
  Schließen des Tabs (`beforeunload`) fragen: Entwürfe von selbst, Karten mit eigenem Zustand über
  `useOpenWhenDiffers(gezeigt, gespeichert)` (nach dem Speichern `markSaved()`), auf/zu-Formulare
  über `useOpenForm(offen)`. Wer ein Formular schließt und zugleich wegspringt, schließt es mit
  `flushSync` vorher. Wächter [openFormGuard.test.ts](../../client/src/openFormGuard.test.ts); Karten prüfen ihre
  Anmeldung mit `OpenFormScope`/`hasOpenForm` aus src/testing/openForm.tsx.
- **Wächter [saveOnChange.test.ts](../../client/src/saveOnChange.test.ts)**: Ein `<select>` oder ein `<input>` vom
  Typ checkbox, radio oder date, dessen `onChange` speichert, ist verboten, ohne Ausnahme (seit #281
  sind auch Art und Monat einer Zahlung im Mietkonto ein Entwurf). Rückrufe aus Props mit anderem Namen
  sieht er nicht.
- **Auswertung prüfen** ([AssessmentReview.tsx](../../client/src/components/AssessmentReview.tsx), Logik in
  [assessment.ts](../../client/src/assessment.ts)): Begründungen unter der Tabelle stehen je Wortlaut einmal, in der schlechtesten
  Farbe (`reasonChips`), Notizen der E-Rechnung nur im Kasten darüber (`noteGroups`: Zweifel als Warnung, bezahlte
  Abschläge als Hinweis mit dem Satz zu einzeln gebuchten Abschlägen); steht der Grund einer Ampel nur dort, sagt sie es
  Vorlesern (`ampelNote`). „Was geschieht?“ bietet auch die aus diesem Beleg schon gebuchten Positionen an
  (`sameReceipt`, „Mit „…“ aus diesem Beleg verknüpfen“, ohne Betrag: den nennt die Vorschau). Ab zwei offenen Zeilen
  mit Betrag über 0 steht unter der Tabelle „Alle Zeilen als eine Position anlegen“
  ([CombineLinesDrawer.tsx](../../client/src/components/CombineLinesDrawer.tsx)): Seitenfenster mit Kostenart (vorbelegt nur, wenn
  alle Zeilen dieselbe tragen) und Beschreibung (Rechnungssteller, Rechnungsnummer), dem Satz, was entsteht, und
  „Anlegen“. Gebucht wird in einer Entscheidung und einer Transaktion (`bookAsOne`, `joined` im Planer, #1315): Er ordnet
  jede gewählte Zeile mit der gewählten Kostenart ein und bucht **alle oder keine**, unabhängig von ihrer Reihenfolge. Passt
  eine nicht zu den übrigen (andere Heizperiode, anderer Zeitraum), nennt der Fuß Zeile, Grund und Ausweg; abwählen lässt
  sie sich im Fenster. Rückfragen kommen vorher, auch wenn eine als kalte Kosten erkannte Zeile zu Heizkosten würde. **Gutschriften bleiben offen**: Das Fenster nennt ihren Betrag, die Folge
  („… zu viel um“) und den Rechnungsbetrag, die Karte danach „… ist noch offen“ (`openCredits`). **§35a-Lohn** steht als
  Häkchen mit Betrag da, angehakt nur, wenn er gelesen ist; ein nur vorgeschlagener (`laborGuessed`) kommt nie ungesehen
  mit, ohne Häkchen trägt auch keine Zeile einen (wegen der Summenregel). Trägt die Auswertung die
  Notiz zu bezahlten Abschlägen, steht ihr Hinweis auch im Fenster. **Ist aus dem Beleg schon eine Position gebucht** (`sameReceiptTargets`:
  „Rückgängig“ im Verlauf, Zeile für Zeile begonnen), entfällt der Knopf zum Anlegen; stattdessen „Alle
  offenen Zeilen mit „…“ verknüpfen“ (bei mehreren Positionen mit Auswahl): Es setzt die Zeilen und zeigt die gewohnte
  Vorschau, gebucht wird mit „Buchen“. Nach „Anlegen“ im Fenster steht der Fokus auf der Erfolgsmeldung. **Wohnung beim Buchen** (#932): Bei
  `showsTaxUnitField` (Nicht umlagefähig, Entnahme aus der Rücklage) steht unter dem Umlageschlüssel einer Zeile und im
  Fenster „Betrifft (für die Steuer)“ (`taxUnitChoices` über `taxUnitOptions` aus costForm.ts, dieselben Einträge wie im Kostenformular ohne „bestimmte
  Einheiten“, mit den Einheiten des Objekts der Auswertung, die gewählte immer; ohne Einheiten und ohne Wahl kein Feld),
  gesendet als `LineFields.taxUnitId` nur dort und nur mit Wahl; die Vorgabe ist `undefined` (`taxUnitPatch`, sonst hielte
  `sameDraft` das Zurückwählen für eine Änderung), ein Wechsel der Kostenart leert sie. Umlagefähige Kosten bekommen das Feld nicht: Dort hieße eine
  Wohnung Direktzuordnung, also ein anderer Umlageschlüssel, und den bietet die Maske bewusst nicht an. „Jahr der Buchung“ enthält immer das gewählte Jahr
  (`yearOptions`), nicht das Beginnjahr eines abweichenden Zeitraums.
- **Was an einem gespeicherten Wert vorbei handelt, wartet auf den Entwurf daneben**: Ein
  ungespeichertes Jahr der Buchung sperrt Vorschau und Buchen und nimmt die Auswertung aus „Alle
  grünen übernehmen“; ein ungespeichertes Objekt oder Jahr eines Belegs ohne Position sperrt „Per KI auswerten“
  und „Weiter prüfen“.

## Musterseite und Schreibweisen

- **Musterseite** ([pages/Muster.tsx](../../client/src/pages/Muster.tsx)) unter `?muster`, dunkel `?muster=dunkel`: alle
  Bausteine mit festen Werten, ohne Server und ohne Navigation. Browserlauf und `npm run screenshots`
  nehmen sie mit (scripts/CLAUDE.md). Wer einen Baustein ändert oder einen neuen baut, ergänzt ihn dort.
- **Grafiken** (#801, E29): Für Grafiken gibt es nur den Baustein [components/Chart.tsx](../../client/src/components/Chart.tsx), ein
  eigenes SVG ohne Bibliothek: Balken gruppiert oder gestapelt (`kind` `grouped`/`stacked`) und Linie (`line`), Werte in
  Cent; `null` ist eine Lücke (#1107: Linie bricht ab, kein Punkt, kein Balken, leere Zelle), keine 0. Achse über `format`
  (Vorgabe `fmtEuro`). Darunter steht **immer** eine Tabelle derselben Zahlen (`stacked`, gestapelt
  mit Summenspalte); sie trägt die Aussage für Vorleser, Druck und schmale Bildschirme, das SVG hat `role="img"` mit Titel
  und kurzer Zusammenfassung. Farben nur `--chart-1` bis `--chart-4` (hell und dunkel, S6 rechnet 3:1 gegen die Karte),
  Achsen und Balken `crispEdges`, gedruckt hell wie alles. Lange Beschriftungen kürzt `fitLabel` (voller Text im
  `<title>`), die Grafik skaliert über `viewBox` bis 266 px. Wer später eine Bibliothek will, setzt sie hinter dieselbe
  Schnittstelle (`ChartProps`), ohne die Seiten zu ändern. `table` ersetzt die vorgegebene Tabelle durch eine eigene
  derselben Zahlen mit mehr Spalten (#1100: Veränderung zum Vorjahr, Jahre mit Fehler); sie muss jede Zahl der Grafik
  nennen. Tests: Chart.test.tsx; Beispiel auf der Musterseite.
- **Paragrafen** frei stehend mit Leerzeichen („§ 556 BGB“), Feldnamen wie „§35a-Lohn“ bleiben (S29).
