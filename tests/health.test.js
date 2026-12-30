import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Set minimal test environment variables before importing app
process.env.NODE_ENV = 'test';
process.env.PORT = '5001';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/glowgel_db?schema=public';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-chars-long';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

const { default: app } = await import('../src/app.js');

describe('GlowGel Backend Phase 1 - API & Error Handling', () => {
  let server;
  let baseUrl;

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('GET /api returns API information and version', async () => {
    const res = await fetch(`${baseUrl}/api`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.message, 'GlowGel API is running');
    assert.equal(body.data.name, 'GlowGel API');
    assert.equal(body.data.version, '1.0.0');
  });

  it('GET /api/health returns backend health status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.status, 'ok');
    assert.equal(typeof body.data.uptimeSeconds, 'number');
  });

  it('GET /api/health/database returns structured database connectivity response', async () => {
    const res = await fetch(`${baseUrl}/api/health/database`);
    const body = await res.json();

    assert.ok(res.status === 200 || res.status === 503);
    assert.equal(typeof body.success, 'boolean');
    assert.equal(body.data.database, 'postgresql');
    assert.ok(
      body.data.status === 'connected' || body.data.status === 'disconnected'
    );
  });

  it('GET /api/non-existent returns 404 JSON error', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent`);
    const body = await res.json();

    assert.equal(res.status, 404);
    assert.equal(body.success, false);
    assert.match(body.message, /Route not found/);
  });

  it('POST /api with malformed JSON returns 400 JSON error', async () => {
    const res = await fetch(`${baseUrl}/api`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{ invalid json',
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Invalid JSON payload');
  });
});
