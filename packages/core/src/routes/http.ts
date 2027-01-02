import type { cetePaths, FetchRoute } from '@cete/contracts/route.ts'
import { notice } from '@cete/contracts/notice.ts'
import { CeteError, errorMessage } from '../errors.ts'

export function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function errorToStatus(err: unknown): number {
  if (err instanceof CeteError) {
    switch (err.code) {
      case 'CETE_NOT_FOUND': return 404
      case 'CETE_INVALID_ARGS':
      case 'CETE_ATTACHMENT_ERROR': return 400
      case 'CETE_MESSAGE_CONFLICT':
      case 'CETE_RUN_ACTIVE': return 409
      case 'CETE_MODEL_UNAVAILABLE':
      case 'CETE_AGENT_UNAVAILABLE': return 503
      case 'CETE_ABORTED': return 499
      default: return 500
    }
  }
  return 500
}

export async function readJson<T>(req: Request, scoped = false): Promise<T & { sessionId?: string }> {
  let body: T & { sessionId?: string }
  try {
    body = await req.json()
  } catch {
    throw new CeteError(notice('Invalid JSON request body.'), 'CETE_INVALID_ARGS')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new CeteError(notice('Expected a JSON object.'), 'CETE_INVALID_ARGS')
  }
  if (!scoped && Object.hasOwn(body, 'sessionId')) {
    throw new CeteError(notice('This endpoint does not support a session selector.'), 'CETE_INVALID_ARGS')
  }
  return body
}

interface RouteOptions {
  methods: FetchRoute['methods']
  sessionQuery?: FetchRoute['methods']
}

export function defineRoute(
  path: typeof cetePaths[keyof typeof cetePaths],
  { methods, sessionQuery }: RouteOptions,
  fetch: FetchRoute['fetch'],
): FetchRoute {
  return {
    path,
    methods,
    requestBody: 'buffered',
    async fetch(req) {
      try {
        const { searchParams } = new URL(req.url)
        const sessions = searchParams.getAll('sessionId')
        const allowed = sessionQuery?.some(method => method === req.method)
        if (sessions.length && (!allowed || sessions.length !== 1)) {
          throw new CeteError(notice('This endpoint does not support a session selector.'), 'CETE_INVALID_ARGS')
        }
        return await fetch(req)
      } catch (err) {
        return jsonResponse({
          ok: false,
          error: errorMessage(err),
          code: err instanceof CeteError ? err.code : 'CETE_RUN_FAILED',
          ...(err instanceof CeteError && err.notice ? { notice: err.notice } : {}),
        }, errorToStatus(err))
      }
    },
  }
}
