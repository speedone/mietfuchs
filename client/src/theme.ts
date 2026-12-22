// Das gewählte Design (hell, dunkel oder wie das System), je Browser gemerkt.
export type ThemeChoice = 'system' | 'light' | 'dark'

// Sperrt der Browser den Speicher (Chrome mit „Alle Cookies blockieren“), wirft schon der Zugriff auf `localStorage`; ungefangen
// blieb die ganze App weiß (#1134).
export function storedTheme(): ThemeChoice {
  try {
    return (localStorage.getItem('nka-theme') as ThemeChoice) || 'system'
  } catch {
    return 'system'
  }
}

export function storeTheme(choice: ThemeChoice): void {
  try { localStorage.setItem('nka-theme', choice) } catch { /* ohne Speicher gilt die Wahl bis zum Neuladen */ }
}

export function applyTheme(choice: ThemeChoice, systemDark: boolean): void {
  document.documentElement.dataset.theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice
}

// Das Design setzt sonst erst die Schale (App.tsx); was vorher erscheint, stünde auch im dunklen Design weiß da (#1134)
export function ensureTheme(): void {
  if (!document.documentElement.dataset.theme) applyTheme(storedTheme(), window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
}
