import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AUTH_HEADER, HOST, MAX_BODY_BYTES } from '../shared/config';
import { envelopeSchema } from '../shared/hookEvent';
import { usageReportSchema } from '../shared/usage';
import { log } from './logger';
import type { PromptBroker } from './promptBroker';
import type { SessionStore } from './sessionStore';
import type { UsageStore } from './usageStore';

// Local-only HTTP endpoint that hook.js talks to.
// Security: binds 127.0.0.1 only; requires a per-install secret header (a
// browser page cannot send it cross-origin without a CORS preflight, which we
// never answer); checks the Host header against DNS rebinding; caps body size;
// validates every payload with zod; never echoes internals in errors.

export interface ServerDeps {
  readonly store: SessionStore;
  readonly broker: PromptBroker;
  /** Plan usage limits relayed by statusline.js. */
  readonly usage: UsageStore;
  /** A session's running cost from its status line (today's total). */
  readonly onCost?: (sessionId: string, costUsd: number, durationMs: number | undefined) => void;
  readonly token: string;
  /** Ports to try in order; the first free one is used. */
  readonly ports: readonly number[];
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

async function readJson(req: IncomingMessage): Promise<unknown> {
  const raw = await readBody(req);
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400);
  }
}

async function parseEnvelope(req: IncomingMessage) {
  const parsed = envelopeSchema.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400);
  return parsed.data;
}

async function parseUsage(req: IncomingMessage) {
  const parsed = usageReportSchema.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400);
  return parsed.data;
}

/** Resolves false when the port is taken, so the caller can try the next one. */
function listenOn(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException): void => {
      server.off('listening', onListening);
      if (err.code === 'EADDRINUSE' || err.code === 'EACCES') resolve(false);
      else reject(err);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve(true);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

/** The port a started server is bound to. */
export function boundPort(server: Server): number {
  return (server.address() as AddressInfo).port;
}

export async function startServer(deps: ServerDeps): Promise<Server> {
  let allowedHosts = new Set<string>();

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
    if (req.url === '/usage') {
      const report = await parseUsage(req);
      deps.usage.apply(report);
      if (report.session_id && report.context) deps.store.setContext(report.session_id, report.context);
      if (report.session_id && report.stats) deps.store.setStats(report.session_id, report.stats);
      if (report.session_id && report.stats?.cost_usd !== undefined) deps.onCost?.(report.session_id, report.stats.cost_usd, report.stats.duration_ms);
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

  for (const port of deps.ports) {
    if (await listenOn(server, port)) {
      allowedHosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
      server.requestTimeout = 0; // /prompt intentionally long-polls
      log.info('server listening', { host: HOST, port });
      return server;
    }
    log.warn('port busy, trying next', { port });
  }
  throw new Error(`no free port in ${deps.ports[0]}–${deps.ports[deps.ports.length - 1]}`);
}
