import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync } from 'node:fs';

const file = process.env.DB_FILE ?? (process.env.TEST_MODE === '1' ? ':memory:' : 'data/citas.db');
if (file !== ':memory:') mkdirSync('data', { recursive: true });
export const db = new DatabaseSync(file);

const TABLES = {
  users: 'username TEXT PRIMARY KEY, role TEXT, salt TEXT, hash TEXT, failed INTEGER DEFAULT 0, last_failed INTEGER',
  sessions: 'token TEXT PRIMARY KEY, username TEXT, role TEXT, last_seen INTEGER',
  entities: 'name TEXT PRIMARY KEY, active INTEGER DEFAULT 1',
  dentists: 'id TEXT PRIMARY KEY, name TEXT',
  rooms: 'id TEXT PRIMARY KEY, name TEXT',
  patients: `id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT, doc_number TEXT, first_name TEXT, last_name TEXT,
    phone_code TEXT, phone TEXT, alt_code TEXT, alt TEXT, email TEXT, UNIQUE(doc_type, doc_number)`,
  appointments: `id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id INTEGER, dentist_id TEXT, room_id TEXT,
    start INTEGER, status TEXT, phone_code TEXT, phone TEXT, email TEXT, programmed_at INTEGER, pending_at INTEGER,
    created_at INTEGER, created_by TEXT, reason TEXT, reason_detail TEXT, released TEXT, refund TEXT,
    cancelled_at INTEGER, observation TEXT, resends INTEGER DEFAULT 0, rescheduled_from INTEGER`,
  payments: `id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER, entity TEXT, operation TEXT,
    operation_key TEXT, cents INTEGER, paid_at INTEGER, annulled INTEGER DEFAULT 0, transferred INTEGER DEFAULT 0`,
  incidents: `id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER, original_id INTEGER, entity TEXT,
    operation TEXT, status TEXT, supervisor TEXT, justification TEXT, created_at INTEGER`,
  audit: `id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, user TEXT, action TEXT, appointment_id INTEGER,
    previous TEXT, next TEXT, detail TEXT`,
  outbox: `id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER, kind TEXT, channel TEXT, recipient TEXT,
    body TEXT, status TEXT, at INTEGER`,
  inbox: 'id INTEGER PRIMARY KEY AUTOINCREMENT, appointment_id INTEGER, message TEXT, at INTEGER',
  idempotency: 'key TEXT PRIMARY KEY, appointment_id INTEGER',
};

// Clave de los usuarios semilla: solo para uso local y de pruebas (se puede cambiar con SEED_PASSWORD).
export const SEED_PASSWORD = process.env.SEED_PASSWORD ?? 'Clave#Test123';
export const hashPassword = (password: string, salt: string): string => scryptSync(password, salt, 32).toString('hex');

export function createSchema(): void {
  for (const [name, cols] of Object.entries(TABLES)) db.exec(`CREATE TABLE IF NOT EXISTS ${name} (${cols})`);
  // La auditoría es inmutable (RNF-05).
  for (const op of ['UPDATE', 'DELETE'])
    db.exec(`CREATE TRIGGER IF NOT EXISTS audit_${op} BEFORE ${op} ON audit BEGIN SELECT RAISE(ABORT, 'auditoria inmutable'); END`);
}

export function seed(): void {
  if (db.prepare('SELECT 1 FROM users').get()) return;
  for (const [username, role] of [['rec1', 'RECEPCIONISTA'], ['rec2', 'RECEPCIONISTA'], ['sup1', 'SUPERVISOR'], ['adm1', 'ADMIN']]) {
    const salt = randomBytes(8).toString('hex');
    db.prepare('INSERT INTO users (username, role, salt, hash) VALUES (?, ?, ?, ?)').run(username, role, salt, hashPassword(SEED_PASSWORD, salt));
  }
  for (const name of ['Yape', 'Plin', 'BCP', 'BBVA', 'Interbank', 'Scotiabank', 'Banco de la Nación'])
    db.prepare('INSERT INTO entities (name) VALUES (?)').run(name);
  db.exec(`INSERT INTO dentists VALUES ('DR-RUIZ', 'Dr. Ruiz'), ('DR-SOTO', 'Dr. Soto');
           INSERT INTO rooms VALUES ('C1', 'Consultorio 1'), ('C2', 'Consultorio 2');`);
}

export function reset(): void {
  for (const name of Object.keys(TABLES)) db.exec(`DROP TABLE IF EXISTS ${name}`);
  createSchema();
  seed();
}

export function transaction<T>(work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

createSchema();
seed();
