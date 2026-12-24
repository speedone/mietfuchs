// Einstieg: MIETFUCHS_URL (Adresse) und MIETFUCHS_KEY (Schlüssel) setzt das KI-Programm
import { start } from './adapter.ts'
import { BUILT_IN } from './builtIn.ts'

start({ address: process.env.MIETFUCHS_URL || 'http://localhost:3001', key: process.env.MIETFUCHS_KEY ?? '', ...BUILT_IN })
