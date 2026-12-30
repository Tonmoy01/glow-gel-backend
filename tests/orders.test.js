import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.PORT = '5003';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-chars-long';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
process.env.BCRYPT_SALT_ROUNDS = '8';

const { default: app } = await import('../src/app.js');
const { prisma, disconnectDatabase } = await import('../src/config/database.js');
const { hashPassword } = await import('../src/utils/crypto.js');
const { publicOrderRateLimiter } = await import('../src/middleware/rateLimit.middleware.js');

describe('GlowGel Backend Phase 3 - Order Management', () => {
  let server;
  let baseUrl;
  let admin;
  let accessToken;
  const runId = crypto.randomBytes(5).toString('hex');
  const createdOrderIds = [];

  before(async () => {
    const passwordHash = await hashPassword('GlowGel!Admin2026');
    admin = await prisma.user.create({
      data: {
        name: 'Order Test Admin',
        email: `orders-${runId}@glowgel.test`,
        passwordHash,
        role: 'ADMIN',
        isActive: true,
      },
    });

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: admin.email, password: 'GlowGel!Admin2026' }),
    });
    const loginBody = await login.json();
    accessToken = loginBody.data?.accessToken;
  });

  beforeEach(() => publicOrderRateLimiter.reset());

  after(async () => {
    if (createdOrderIds.length) {
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (admin) await prisma.user.delete({ where: { id: admin.id } });
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  });

  async function postOrder(body) {
    return fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
  }

  it('submits and persists a public Bengali-phone order securely', async () => {
    const res = await postOrder({
      name: '  Customer Name  ',
      phone: '০১৭১২-৩৪০৯১১',
      address: '  House 18, Dhaka  ',
      quantity: '99',
      unitPrice: '1',
      status: 'DELIVERED',
      productName: 'Fake',
      paymentMethod: 'ONLINE',
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.ok, true);
    assert.equal(body.order.status, 'PENDING');
    assert.equal(body.order.totalAmount, 890);
    createdOrderIds.push(body.order.id);

    const saved = await prisma.order.findUnique({ where: { id: body.order.id } });
    assert.equal(saved.customerPhone, '01712340911');
    assert.equal(saved.customerName, 'Customer Name');
    assert.equal(saved.quantity, 1);
    assert.equal(saved.unitPrice, 890);
    assert.equal(saved.totalAmount, 890);
    assert.equal(saved.productName, 'Glowing Gel');
  });

  it('accepts +88 and 88 phone prefixes and rejects invalid numbers', async () => {
    const valid = await postOrder({ name: 'Valid Customer', phone: '+8801819482034', address: 'Valid delivery address' });
    assert.equal(valid.status, 201);
    const validBody = await valid.json();
    createdOrderIds.push(validBody.order.id);
    const saved = await prisma.order.findUnique({ where: { id: validBody.order.id } });
    assert.equal(saved.customerPhone, '01819482034');

    const invalid = await postOrder({ name: 'Invalid Customer', phone: '01234567890', address: 'Valid delivery address' });
    assert.equal(invalid.status, 400);
  });

  it('rejects missing and whitespace-only required fields', async () => {
    for (const body of [
      { phone: '01712340911', address: 'Valid address' },
      { name: '   ', phone: '01712340911', address: 'Valid address' },
      { name: 'Customer', address: 'Valid address' },
      { name: 'Customer', phone: '01712340911', address: '   ' },
      {},
    ]) {
      const res = await postOrder(body);
      assert.equal(res.status, 400);
    }
  });

  it('protects admin order APIs with authentication and role checks', async () => {
    for (const [path, method] of [
      ['/api/orders', 'GET'],
      ['/api/dashboard/stats', 'GET'],
    ]) {
      const res = await fetch(`${baseUrl}${path}`, { method });
      assert.equal(res.status, 401);
    }

    const customerHash = await hashPassword('Customer!Pass2026');
    const customer = await prisma.user.create({
      data: { name: 'Customer', email: `customer-${runId}@glowgel.test`, passwordHash: customerHash, role: 'CUSTOMER' },
    });
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: customer.email, password: 'Customer!Pass2026' }),
    });
    assert.equal(login.status, 401);
    await prisma.user.delete({ where: { id: customer.id } });
  });

  it('lists, searches, updates status, retrieves, and deletes orders for an admin', async () => {
    const create = await postOrder({ name: 'Admin Search Name', phone: '01911765210', address: 'Sector 11, Uttara' });
    const created = await create.json();
    createdOrderIds.push(created.order.id);

    const headers = { Authorization: `Bearer ${accessToken}` };
    const list = await fetch(`${baseUrl}/api/orders?search=Admin&page=1&pageSize=10&status=PENDING`, { headers });
    assert.equal(list.status, 200);
    const listBody = await list.json();
    assert.ok(listBody.data.orders.some((order) => order.id === created.order.id));

    const detail = await fetch(`${baseUrl}/api/orders/${created.order.id}`, { headers });
    assert.equal(detail.status, 200);

    const update = await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    assert.equal(update.status, 200);
    assert.equal((await update.json()).data.order.status, 'CONFIRMED');

    const invalidUpdate = await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'INVALID' }),
    });
    assert.equal(invalidUpdate.status, 400);

    const remove = await fetch(`${baseUrl}/api/orders/${created.order.id}`, { method: 'DELETE', headers });
    assert.equal(remove.status, 200);
  });

  it('returns dashboard counts and delivered-only sales', async () => {
    const create = await postOrder({ name: 'Sales Customer', phone: '01612345678', address: 'Sales test address' });
    const created = await create.json();
    createdOrderIds.push(created.order.id);

    const headers = { Authorization: `Bearer ${accessToken}` };
    await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'CONFIRMED' }),
    });
    await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'PROCESSING' }),
    });
    await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'SHIPPED' }),
    });
    await fetch(`${baseUrl}/api/orders/${created.order.id}/status`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'DELIVERED' }),
    });

    const res = await fetch(`${baseUrl}/api/dashboard/stats`, { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.deliveredOrders >= 1, true);
    assert.equal(body.data.totalSales >= 890, true);
  });
});
