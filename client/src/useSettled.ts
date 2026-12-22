// Ein Wert erst nach einer Pause: damit nicht jeder Tastendruck neu rechnet, angesagt oder als Fehler gemeldet wird.
import { useEffect, useState } from 'react'

export function useSettled<T>(value: T, ms = 400): T {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setShown(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return shown
}
