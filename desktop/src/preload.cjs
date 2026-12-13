// Brücke zwischen Seite und Fenster (#517). Bewusst nur das Drucken samt Speichern als PDF (#967), der Zugriff aus dem Heimnetz, die Wahl des
// alten Ordners beim Umzug der Daten, die automatischen Updates und die Verbindung mit einem Mietfuchs im Heimnetz: Die
// Seite bleibt eine gewöhnliche Webseite (contextIsolation, sandbox, kein Node), und alles, was sie sonst braucht,
// liefert der Server. Was davon die Seite eines gekoppelten Servers darf, entscheidet main.js (bridgePolicy.js).
//
// CommonJS, weil Electron ein Preload in der Sandbox nicht als ES-Modul lädt.
const { contextBridge, ipcRenderer, webFrame } = require('electron')

contextBridge.exposeInMainWorld('mietfuchsDesktop', {
  print: () => ipcRenderer.invoke('mietfuchs:print'),
  // Abrechnungen als PDF speichern (#967, desktop/src/pdfExport.js). Die Seite nennt nur Dateinamen: `begin` fragt nach
  // dem Ordner (`folder`) bzw. der Datei (`file`, ein Name als Vorschlag) und einmal nach vorhandenen Dateien, ergibt
  // { run, files: [{ name, skip }] } oder { cancelled: true }; `write` speichert die Seite, wie sie gerade gedruckt
  // würde, als Datei `index` des Laufs; `end` beendet ihn.
  pdf: {
    begin: (/** @type {{ mode: string, names: string[] }} */ request) => ipcRenderer.invoke('mietfuchs:save-pdf', { step: 'begin', mode: String(request?.mode ?? ''), names: Array.isArray(request?.names) ? request.names.map(String) : [] }),
    write: (/** @type {string} */ run, /** @type {number} */ index) => ipcRenderer.invoke('mietfuchs:save-pdf', { step: 'write', run: String(run), index: Number(index) }),
    end: (/** @type {string} */ run) => ipcRenderer.invoke('mietfuchs:save-pdf', { step: 'end', run: String(run) }),
  },
  // Zugriff aus dem Heimnetz (Einstellungen): beide ergeben { enabled, port, addresses }. `set` startet den Server
  // neu, danach lädt das Fenster die Seite neu. Mit einem Mietfuchs im Heimnetz verbunden ergibt `get` { remote: true }.
  network: {
    get: () => ipcRenderer.invoke('mietfuchs:network-get'),
    set: (/** @type {boolean} */ enabled) => ipcRenderer.invoke('mietfuchs:network-set', enabled === true),
  },
  // Mietfuchs im Heimnetz (#528, Schritt 2): `get` ergibt { connected, origin?, version? }, `connect` koppelt mit
  // Adresse und Code aus den Einstellungen des Servers und ergibt { ok: true } (dann lädt das Fenster die Seite des
  // Servers) oder { problem, field? }: `field` ist 'address' oder 'code', wenn es an einem Feld liegt, sonst fehlt es.
  // `disconnect` führt zurück zu den Daten auf diesem Rechner.
  remote: {
    get: () => ipcRenderer.invoke('mietfuchs:remote-get'),
    connect: (/** @type {{ address: string, code: string }} */ request) => ipcRenderer.invoke('mietfuchs:remote-connect', { address: String(request?.address ?? ''), code: String(request?.code ?? '') }),
    disconnect: () => ipcRenderer.invoke('mietfuchs:remote-disconnect'),
  },
  // Umzug der Daten: der Ordner-Dialog des Systems, ergibt den gewählten Ordner oder null
  chooseFolder: () => ipcRenderer.invoke('mietfuchs:choose-folder'),
  // Automatische Updates (desktop/src/updater.js): alle ergeben den Stand { phase, current, version, percent, choice,
  // error, checkedAt }; `phase` ist `off`, wo das Fenster nicht selbst aktualisiert (Mac, Store, beim Entwickeln).
  // `restart` beendet den Server, installiert und startet neu; `onChange` meldet jeden neuen Stand und gibt eine
  // Funktion zum Abmelden zurück.
  updater: {
    get: () => ipcRenderer.invoke('mietfuchs:updater-get'),
    // `force` für „Jetzt prüfen“ (höchstens einmal pro Minute), sonst nur, wenn noch nicht oder vor einem Tag geprüft
    check: (/** @type {{ force?: boolean }} */ options) => ipcRenderer.invoke('mietfuchs:updater-check', options?.force === true),
    later: () => ipcRenderer.invoke('mietfuchs:updater-later'),
    restart: () => ipcRenderer.invoke('mietfuchs:updater-restart'),
    onChange: (/** @type {(state: unknown) => void} */ listener) => {
      const forward = (/** @type {unknown} */ _event, /** @type {unknown} */ state) => listener(state)
      ipcRenderer.on('mietfuchs:updater-state', forward)
      return () => { ipcRenderer.off('mietfuchs:updater-state', forward) }
    },
  },
})

// `window.print()` druckt in Electron ohne Hintergründe, das Briefpapier fehlte. Die Seite ruft es an fünf Stellen auf;
// umgeleitet wird es hier, damit die Oberfläche im Browser und im Fenster dieselbe bleibt.
webFrame.executeJavaScript('window.print = () => { void window.mietfuchsDesktop.print() }')
