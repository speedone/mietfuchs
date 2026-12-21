import type { NavIconName } from '../nav'

// Liniensymbole der Navigation (#991, Schritt 5; Konzept Abschnitt 1): eigene Zeichnung auf einem Raster von 24, Strich
// 1,75 in der Schriftfarbe (`currentColor`), 18 px groß; kein Paket, keine Schrift. Nur fürs Auge, die Beschriftung
// steht daneben.
const PATHS: Record<NavIconName, string[]> = {
  gauge: ['M4 15a8 8 0 0 1 16 0', 'M12 15l4-5', 'M4 19h16'],
  inbox: ['M4 13l2.5-7h11l2.5 7', 'M4 13v5h16v-5', 'M4 13h4.5l1 2h5l1-2H20'],
  meter: ['M4 5h16v14H4z', 'M7 9h10v4H7z', 'M8 16h2', 'M14 16h2'],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6', 'M9 16h3'],
  wallet: ['M4 7h14a2 2 0 0 1 2 2v9H4z', 'M4 7l11-3v3', 'M15 12.5h3'],
  flame: ['M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3 0-3-1-5 .5-8z'],
  letter: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M9 12h6', 'M9 16h6'],
  calculator: ['M6 3h12v18H6z', 'M9 6.5h6v3H9z', 'M9 13h.01', 'M12 13h.01', 'M15 13h.01', 'M9 17h.01', 'M12 17h.01', 'M15 17h.01'],
  // Auswertungen (#1099): drei Balken auf einer Grundlinie
  chart: ['M4 20h16', 'M7 20v-6', 'M12 20V8', 'M17 20v-10'],
  house: ['M4 11l8-7 8 7', 'M6 9.5V20h12V9.5', 'M10 20v-6h4v6'],
  folder: ['M3 6h6l2 2h10v11H3z'],
  wrench: ['M14.5 4a4.5 4.5 0 0 0-4 6.5L4 17l3 3 6.5-6.5A4.5 4.5 0 0 0 20 9.5l-3 3-3-1-1-3 3-3a4.5 4.5 0 0 0-1.5-.5z'],
  gear: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M12 3v2.5', 'M12 18.5V21', 'M3 12h2.5', 'M18.5 12H21', 'M5.6 5.6l1.8 1.8', 'M16.6 16.6l1.8 1.8', 'M5.6 18.4l1.8-1.8', 'M16.6 7.4l1.8-1.8'],
  search: ['M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M16 16l4.5 4.5'],
  help: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7', 'M12 17h.01'],
}

export default function NavIcon({ name, size = 18 }: { name: NavIconName; size?: number }) {
  return (
    <svg className="nav-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  )
}
