import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://landed:landed@localhost:5432/landed_test';
process.env.MASTER_KEY = crypto.randomBytes(32).toString('base64');
process.env.STORAGE_DIR = path.join(os.tmpdir(), 'landed-test-' + process.pid);
process.env.APP_URL = 'http://localhost:3999';
process.env.SMTP_HOST = '';
process.env.ANTHROPIC_API_KEY = '';

const { pool } = await import('../server/db.js');
const { migrate } = await import('../server/migrate.js');
const { createApp } = await import('../server/app.js');
const request = (await import('supertest')).default;

export async function freshApp() {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(() => {});
  return createApp();
}

/** A signed-in agent with CSRF header helper. */
export async function signup(app, email = `rep${Math.random().toString(36).slice(2, 7)}@example.com`, firmName = 'Test Firm') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/signup').send({ firmName, name: 'Jordan Lee', email, password: 'a long enough password 1', acceptTerms: true });
  if (r.status !== 201) throw new Error('signup failed: ' + JSON.stringify(r.body));
  const csrf = r.body.csrf;
  const h = req => req.set('x-csrf-token', csrf);
  return { agent, csrf, me: r.body, email, get: p => agent.get(p), post: (p, b) => h(agent.post(p)).send(b), put: (p, b) => h(agent.put(p)).send(b), del: p => h(agent.delete(p)), patch: (p, b) => h(agent.patch(p)).send(b), upload: p => h(agent.post(p)) };
}

export const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
export { pool, request };
