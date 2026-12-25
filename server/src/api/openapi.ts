// OpenAPI 3.1 aus den Beschreibungen (#1244); 3.1 nimmt JSON Schema 2020-12 unmittelbar.
import * as z from 'zod'
import { permissionText, type ActionSpec } from './define.ts'
import { REFUSALS } from './writes.ts'

type Json = Record<string, unknown>
const ERRORS: Record<string, string> = {
  400: 'Eine Angabe fehlt oder ist ungültig.',
  401: 'Der Schlüssel fehlt, gilt nicht oder ist abgelaufen.',
  403: 'Dem Zugang fehlt das Recht für diese Aktion.',
  404: 'Das Gesuchte gibt es nicht, oder der Zugang umfasst es nicht.',
  409: 'Der gespeicherte Stand lässt sich nicht lesen.',
  423: 'Der Datenordner ist umgezogen.',
  429: 'Zu viele Abfragen dieses Zugangs auf einmal oder zu viele Versuche mit ungültigen Schlüsseln; Retry-After sagt, nach wie vielen Sekunden es wieder geht.',
  500: 'Unerwarteter Fehler.',
  503: 'Mietfuchs hat gerade keinen Zugriff auf seine Daten.',
}

// Was nur eine schreibende Aktion antwortet (#1247)
const WRITE_ERRORS: Record<string, string> = {
  403: 'Dem Zugang fehlt das Recht, oder die Sendung kam aus dem Netz ohne HTTPS.',
  409: 'Nicht angenommen; warum, sagt reason.',
  413: 'Die Sendung ist zu groß.',
  429: 'Zu viele falsche Schlüssel oder zu viele Belege in 24 Stunden (reason dailyLimit); später noch einmal.',
  507: 'Auf dem Datenträger von Mietfuchs ist zu wenig Platz.',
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
  const refusal = { type: 'object', properties: { error: { type: 'string' }, reason: { type: 'string', enum: Object.keys(REFUSALS), description: Object.entries(REFUSALS).map(([k, v]) => `${k}: ${v}`).join(' ') } }, required: ['error'] }
  const refused = Object.fromEntries(Object.entries(WRITE_ERRORS).map(([status, description]) => [status, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Refusal' } } } }]))
  const paths: Json = {}
  for (const spec of specs) {
    if (spec.writes) {
      schemas.Refusal = refusal
      const { description: _text, ...body } = convert(spec.input, 'input') as Json & { properties?: Json, required?: string[] }
      const form = spec.writes === 'form'
      const schema = form ? { ...body, properties: { ...body.properties, file: { type: 'string', format: 'binary', description: 'Die Datei, höchstens 25 MB' } }, required: [...(body.required ?? []), 'file'] } : body
      paths[spec.path] = {
        post: {
          operationId: spec.name, summary: spec.title, 'x-mietfuchs-writes': true,
          description: `SCHREIBT: ${spec.description} ${permissionText(spec.permission)}`,
          requestBody: { required: true, content: { [form ? 'multipart/form-data' : 'application/json']: { schema } } },
          responses: { 201: { description: 'Angenommen, oder schon früher angenommen (dieselbe Antwort)', content: { 'application/json': { schema: convert(spec.output, 'output') } } }, ...failed, ...refused },
        },
      }
      continue
    }
    const input = convert(spec.input, 'input') as { properties?: Record<string, Json>, required?: string[] }
    const parameters = Object.entries(input.properties ?? {}).map(([name, { description, ...schema }]) => ({
      name, in: spec.path.includes(`{${name}}`) ? 'path' : 'query', required: input.required?.includes(name) === true, ...(description ? { description } : {}), schema,
    }))
    paths[spec.path] = {
      get: {
        operationId: spec.name, summary: spec.title, description: `${spec.description} ${permissionText(spec.permission)}`, parameters,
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
