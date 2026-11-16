import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { AUTH_HEADER, HOST, MAX_BODY_BYTES } from '../shared/config';
import { envelopeSchema } from '../shared/hookEvent';
import { log } from './logger';
import type { PromptBroker } from './promptBroker';
import type { SessionStore } from './sessionStore';

// Local-only HTTP endpoint that hook.js talks to.
// Security: binds 127.0.0.1 only; requires a per-install secret header (a
// browser page cannot send it cross-origin without a CORS preflight, which we
// never answer); checks the Host header against DNS rebinding; caps body size;
// validates every payload with zod; never echoes internals in errors.

export interface ServerDeps {
  readonly store: SessionStore;
  readonly broker: PromptBroker;
  readonly token: string;
  readonly port: number;
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

function tokenMatches(given: string | string[] | undefined, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413));
        req.destroy();
        return;
      }
      parts.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent || res.writableEnded) return;
  const json = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(json);
}

async function parseEnvelope(req: IncomingMessage) {
  const raw = await readBody(req);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new HttpError(400);
  }
  const parsed = envelopeSchema.safeParse(json);
  if (!parsed.success) throw new HttpError(400);
  return parsed.data;
}

export function startServer(deps: ServerDeps): Promise<Server> {
  const allowedHosts = new Set([`${HOST}:${deps.port}`, `localhost:${deps.port}`]);

  const server = createServer((req, res) => {
    void handle(req, res).catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) log.error('request failed', { path: req.url, error: String(err) });
      send(res, status, { error: status === 500 ? 'internal error' : 'bad request' });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!allowedHosts.has(req.headers.host ?? '')) throw new HttpError(403);
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
    if (req.method !== 'POST') throw new HttpError(405);
    if (!tokenMatches(req.headers[AUTH_HEADER], deps.token)) throw new HttpError(401);

    if (req.url === '/event') {
      deps.store.apply(await parseEnvelope(req));
      return send(res, 200, { ok: true });
    }
    if (req.url === '/prompt') {
      const envelope = await parseEnvelope(req);
      const abort = new AbortController();
      res.on('close', () => abort.abort()); // hook.js killed/timed out → release
      const reply = await deps.broker.request(envelope, abort.signal);
      return send(res, 200, reply);
    }
    throw new HttpError(404);
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(deps.port, HOST, () => {
      server.off('error', reject);
      server.requestTimeout = 0; // /prompt intentionally long-polls
      log.info('server listening', { host: HOST, port: deps.port });
      resolve(server);
    });
  });
}
