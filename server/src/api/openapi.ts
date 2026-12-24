// OpenAPI 3.1 aus den Beschreibungen (#1244); 3.1 nimmt JSON Schema 2020-12 unmittelbar.
import * as z from 'zod'
import { PERMISSION_LABELS, type ActionSpec } from './define.ts'

type Json = Record<string, unknown>
const ERRORS: Record<string, string> = {
  400: 'Eine Angabe fehlt oder ist ungültig.',
  401: 'Der Schlüssel fehlt, gilt nicht oder ist abgelaufen.',
  403: 'Dem Zugang fehlt das Recht für diese Aktion.',
  404: 'Das Gesuchte gibt es nicht, oder der Zugang umfasst es nicht.',
  409: 'Der gespeicherte Stand lässt sich nicht lesen.',
  423: 'Der Datenordner ist umgezogen.',
  429: 'Zu viele Versuche mit ungültigen Schlüsseln.',
  500: 'Unerwarteter Fehler.',
  503: 'Mietfuchs hat gerade keinen Zugriff auf seine Daten.',
}

export function openApi(specs: readonly ActionSpec[], version: string): Json {
  // Benannte Schemas (`.meta({ id })`) nach components/schemas statt nach #/$defs je Antwort
  const schemas: Json = { Error: { type: 'object', properties: { error: { type: 'string' } }, required: ['error'] } }
  const convert = (schema: z.ZodObject, io: 'input' | 'output'): Json => {
    const { $defs, $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io }) as Json & { $defs?: Json }
    const moved = (value: unknown): Json => JSON.parse(JSON.stringify(value).replaceAll('"#/$defs/', '"#/components/schemas/')) as Json
    for (const [name, def] of Object.entries($defs ?? {})) {
      const { id: _id, ...clean } = moved(def)
      schemas[name] = clean
    }
    return moved(rest)
  }
  const failed = Object.fromEntries(Object.entries(ERRORS).map(([status, description]) => [status, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }]))
  const paths: Json = {}
  for (const spec of specs) {
    const input = convert(spec.input, 'input') as { properties?: Record<string, Json>, required?: string[] }
    const parameters = Object.entries(input.properties ?? {}).map(([name, { description, ...schema }]) => ({
      name, in: spec.path.includes(`{${name}}`) ? 'path' : 'query', required: input.required?.includes(name) === true, ...(description ? { description } : {}), schema,
    }))
    paths[spec.path] = {
      get: {
        operationId: spec.name, summary: spec.title, description: `${spec.description} Nötiges Recht: „${PERMISSION_LABELS[spec.permission]}“.`, parameters,
        responses: { 200: { description: 'Die Antwort', content: { 'application/json': { schema: convert(spec.output, 'output') } } }, ...failed },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Mietfuchs', version, description: 'Vorschau: Die Schnittstelle kann sich mit jeder Version ändern. Geldbeträge sind Cent als ganze Zahlen.' },
    servers: [{ url: '/api/v1' }],
    security: [{ key: [] }],
    paths,
    components: { schemas, securitySchemes: { key: { type: 'http', scheme: 'bearer', description: 'Schlüssel aus „Einstellungen → Zugang & Geräte“' } } },
  }
}
