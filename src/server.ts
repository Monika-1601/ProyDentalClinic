import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { db, reset, hashPassword, transaction } from './db.ts';
import { AppError, fail, message, type Code } from './errors.ts';
import { now, freeze, parseLima, HOUR } from './clock.ts';
import { channelMode } from './notifications.ts';
import * as svc from './services.ts';
import { report, toXlsx, toPdf } from './reports.ts';

const TEST_MODE = process.env.TEST_MODE === '1';
const PORT = Number(process.env.PORT ?? 3000);
const IDLE = 30 * 60_000;
const RECEPTION = ['RECEPCIONISTA'];
const SUPERVISION = ['SUPERVISOR', 'ADMIN'];
let jobEnabled = true;

// ---------- Autenticación (RNF-11, RNF-12) ----------

function login({ username, password }: any): svc.Result {
  const u: any = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username ?? '').toLowerCase());
  if (!u) fail('AUTH-00');
  const locked = u.failed >= 5 && now() < u.last_failed + 15 * 60_000;
  if (locked) fail('AUTH-02');
  const valid = timingSafeEqual(Buffer.from(u.hash, 'hex'), Buffer.from(hashPassword(String(password ?? ''), u.salt), 'hex'));
  if (!valid) {
    const failed = (u.failed >= 5 ? 0 : u.failed) + 1;
    db.prepare('UPDATE users SET failed = ?, last_failed = ? WHERE username = ?').run(failed, now(), u.username);
    fail('AUTH-00');
  }
  db.prepare('UPDATE users SET failed = 0 WHERE username = ?').run(u.username);
  const token = randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(token, u.username, u.role, now());
  return { status: 200, body: { token, username: u.username, role: u.role } };
}

function authenticate(req: IncomingMessage): svc.User {
  const token = (req.headers.authorization ?? '').replace('Bearer ', '');
  const s: any = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!s || now() - s.last_seen >= IDLE) fail('AUTH-03');
  db.prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(now(), token);
  return { username: s.username, role: s.role };
}

const requireRole = (user: svc.User, roles: string[], code: Code = 'ROL-01') => { if (!roles.includes(user.role)) fail(code); };

// ---------- Endpoints de prueba (solo TEST_MODE) ----------

function testRoutes(action: string, body: any): svc.Result {
  if (action === 'reset') {
    reset();
    freeze(parseLima(body.now ?? '2026-12-09 10:00:00'));
    channelMode.email = channelMode.whatsapp = 'ok';
    jobEnabled = true;
  } else if (action === 'clock') {
    freeze(parseLima(body.now));
    // Saltar en el tiempo no debe expirar la sesión de la prueba, salvo que se pida.
    if (body.keepSessions !== false) db.prepare('UPDATE sessions SET last_seen = ?').run(now());
  } else if (action === 'channels') {
    Object.assign(channelMode, body);
  } else if (action === 'job') {
    jobEnabled = body.enabled !== false;
  } else if (action === 'run-job') {
    return { status: 200, body: { cancelled: svc.sweep() } };
  } else if (action === 'bulk') {
    bulk(Number(body.count), body.from ?? '2026-01-01');
  } else fail('GEN-404');
  return { status: 200, body: { ok: true } };
}

/** Carga masiva de citas confirmadas para pruebas de volumen. */
function bulk(count: number, from: string): void {
  transaction(() => {
    const p = db.prepare(`INSERT INTO patients (doc_type, doc_number, first_name, last_name, phone_code, phone, alt_code, alt, email)
      VALUES ('DNI', '00000001', 'Carga', 'Masiva', '+51', '900000001', '+51', '900000002', 'carga@mail.com')`).run();
    const a = db.prepare(`INSERT INTO appointments (patient_id, dentist_id, room_id, start, status, phone_code, phone, email, programmed_at, created_at, created_by)
      VALUES (?, 'DR-RUIZ', 'C1', ?, ?, '+51', '900000001', 'carga@mail.com', ?, ?, 'carga')`);
    const y = db.prepare(`INSERT INTO payments (appointment_id, entity, operation, operation_key, cents, paid_at) VALUES (?, 'BCP', ?, ?, 15000, ?)`);
    const start = parseLima(`${from} 00:00`);
    for (let i = 0; i < count; i++) {
      const { lastInsertRowid } = a.run(Number(p.lastInsertRowid), start + i * HOUR, svc.ST.confirmed, now(), now());
      y.run(Number(lastInsertRowid), `BULK${i}`, `BULK${i}`, now());
    }
  });
}

/** Vista de tablas internas para verificar auditoría y envíos en las pruebas. */
function testState(table: string): svc.Result {
  if (!['outbox', 'audit', 'inbox', 'payments', 'patients', 'incidents'].includes(table)) fail('GEN-404');
  return { status: 200, body: db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() };
}

// ---------- Enrutamiento ----------

async function api(req: IncomingMessage, res: ServerResponse, url: URL, body: any): Promise<void> {
  const route = `${req.method} ${url.pathname}`;
  const send = (r: svc.Result) => {
    res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(r.body));
  };

  if (TEST_MODE && url.pathname.startsWith('/__test__/')) {
    const action = url.pathname.slice('/__test__/'.length);
    return send(req.method === 'GET' ? testState(action) : testRoutes(action, body));
  }
  if (route === 'POST /api/login') return send(login(body));

  const user = authenticate(req);
  const q = url.searchParams;

  if (route === 'GET /api/catalog') return send(svc.catalog());
  if (route === 'POST /api/catalog/entities') { requireRole(user, ['ADMIN']); return send(svc.saveEntity(body)); }
  if (route === 'GET /api/inbox') return send({ status: 200, body: db.prepare('SELECT * FROM inbox ORDER BY id DESC').all() });
  if (route === 'POST /api/patients') { requireRole(user, RECEPTION); return send(svc.createPatient(body)); }
  if (route === 'GET /api/patients/search') return send(svc.searchPatient(q.get('docType') ?? '', q.get('docNumber') ?? ''));
  if (route === 'GET /api/appointments') { svc.sweep(); return send(svc.listAppointments()); }
  if (route === 'POST /api/appointments') { requireRole(user, RECEPTION); return send(svc.createAppointment(body, user)); }

  let m = /^\/api\/appointments\/(\d+)(?:\/(confirm|cancel|resend|notice))?$/.exec(url.pathname);
  if (m) {
    const id = Number(m[1]);
    if (req.method === 'GET' && !m[2]) { svc.sweep(); return send({ status: 200, body: svc.view(id) }); }
    if (req.method === 'POST' && m[2]) {
      requireRole(user, RECEPTION);
      if (m[2] === 'confirm') return send(svc.confirm(id, body, user));
      if (m[2] === 'cancel') return send(svc.cancel(id, body, user));
      if (m[2] === 'resend') return send(svc.resend(id, body, user));
      return send(svc.overdueNotice(id, user));
    }
  }

  if (url.pathname.startsWith('/api/supervisor/')) {
    requireRole(user, SUPERVISION, 'SUP-02'); // RNF-01: antes de revelar cualquier dato
    if (route === 'GET /api/supervisor/duplicates') return send(svc.pendingList());
    m = /^\/api\/supervisor\/duplicates\/(\d+)(?:\/(approve|reject))?$/.exec(url.pathname);
    if (m && req.method === 'GET' && !m[2]) return send(svc.comparison(Number(m[1])));
    if (m && req.method === 'POST' && m[2]) return send((m[2] === 'approve' ? svc.approve : svc.reject)(Number(m[1]), body, user));
  }

  m = /^\/api\/reports\/(\w+)(\/export)?$/.exec(url.pathname);
  if (m && req.method === 'GET') {
    requireRole(user, SUPERVISION, 'AUTH-01');
    const data = report(m[1], q);
    if (!m[2]) return send({ status: 200, body: data });
    const pdf = q.get('format') === 'pdf';
    const file = pdf ? await toPdf(data) : await toXlsx(data);
    res.writeHead(200, {
      'content-type': pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${m[1]}_${data.from}_${data.to}.${pdf ? 'pdf' : 'xlsx'}"`,
    });
    res.end(file);
    return;
  }
  fail('GEN-404');
}

const STATIC: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'],
};

async function readBody(req: IncomingMessage): Promise<any> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) fail('GEN-400');
  }
  if (!raw) return {};
  try { return JSON.parse(raw) ?? {}; } catch { fail('GEN-400'); }
}

export const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    const asset = STATIC[url.pathname];
    if (asset && req.method === 'GET') {
      res.writeHead(200, { 'content-type': `${asset[1]}; charset=utf-8`, 'content-security-policy': "default-src 'self'" });
      res.end(await readFile(new URL(`../public/${asset[0]}`, import.meta.url)));
      return;
    }
    await api(req, res, url, await readBody(req));
  } catch (error) {
    const known = error instanceof AppError;
    if (!known) console.error('Error interno:', (error as Error).message);
    res.writeHead(known ? error.status : 500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(known ? { code: error.code, message: message(error.code) } : { code: 'GEN-500', message: 'Error interno.' }));
  }
});

// Proceso de cancelación automática (RNF-08: al menos cada 60 s).
setInterval(() => { if (jobEnabled) svc.sweep(); }, 30_000).unref();

server.listen(PORT, '127.0.0.1', () => console.log(`Sistema de citas en http://127.0.0.1:${PORT}${TEST_MODE ? ' (modo prueba)' : ''}`));
