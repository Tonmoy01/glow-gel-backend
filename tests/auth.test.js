import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

// Configure test environment before importing app modules
process.env.NODE_ENV = 'test';
process.env.PORT = '5002';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-at-least-32-chars-long';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
process.env.BCRYPT_SALT_ROUNDS = '8';
process.env.LOGIN_RATE_LIMIT_MAX = '5';
process.env.LOGIN_RATE_LIMIT_WINDOW_MS = '60000';

const { default: app } = await import('../src/app.js');
const { prisma, disconnectDatabase } = await import(
  '../src/config/database.js'
);
const { env } = await import('../src/config/env.js');
const { hashPassword, hashToken, generateSecureToken } = await import(
  '../src/utils/crypto.js'
);
const { loginRateLimiter, forgotPasswordRateLimiter } = await import(
  '../src/middleware/rateLimit.middleware.js'
);

const runId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const ADMIN_EMAIL = `admin-${runId}@glowgel.test`;
const INACTIVE_ADMIN_EMAIL = `inactive-admin-${runId}@glowgel.test`;
const CUSTOMER_EMAIL = `customer-${runId}@glowgel.test`;
const INITIAL_PASSWORD = 'GlowGel!Admin2026';
const NEW_PASSWORD = 'GlowGel!NewPass2026';

describe('GlowGel Backend Phase 2 - Admin Authentication System', () => {
  let server;
  let baseUrl;
  const createdUserIds = [];

  let activeAdmin;
  let inactiveAdmin;
  let customerUser;

  before(async () => {
    const passwordHash = await hashPassword(INITIAL_PASSWORD);

    activeAdmin = await prisma.user.create({
      data: {
        name: 'Test Active Admin',
        email: ADMIN_EMAIL,
        passwordHash,
        role: 'ADMIN',
        isActive: true,
      },
    });
    createdUserIds.push(activeAdmin.id);

    inactiveAdmin = await prisma.user.create({
      data: {
        name: 'Test Inactive Admin',
        email: INACTIVE_ADMIN_EMAIL,
        passwordHash,
        role: 'ADMIN',
        isActive: false,
      },
    });
    createdUserIds.push(inactiveAdmin.id);

    customerUser = await prisma.user.create({
      data: {
        name: 'Test Customer',
        email: CUSTOMER_EMAIL,
        passwordHash,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    createdUserIds.push(customerUser.id);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    loginRateLimiter.reset();
    forgotPasswordRateLimiter.reset();
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }

    await disconnectDatabase();
  });

  it('logs in an active admin, updates lastLoginAt, sets HttpOnly cookie, and hides passwordHash', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.tokenType, 'Bearer');
    assert.ok(body.data.accessToken);
    assert.ok(body.data.refreshToken);
    assert.equal(body.data.admin.email, ADMIN_EMAIL);
    assert.equal(body.data.admin.role, 'ADMIN');
    assert.equal(body.data.admin.passwordHash, undefined);
    assert.ok(body.data.admin.lastLoginAt);

    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.match(setCookie, new RegExp(`${env.authCookieName}=`));
    assert.match(setCookie, /HttpOnly/i);
  });

  it('rejects invalid email or password with generic 401 message', async () => {
    const wrongPassRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: 'WrongPassword123!',
      }),
    });
    const wrongPassBody = await wrongPassRes.json();
    assert.equal(wrongPassRes.status, 401);
    assert.equal(wrongPassBody.success, false);
    assert.equal(wrongPassBody.message, 'Invalid email or password');

    const unknownEmailRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `nonexistent-${runId}@glowgel.test`,
        password: INITIAL_PASSWORD,
      }),
    });
    const unknownEmailBody = await unknownEmailRes.json();
    assert.equal(unknownEmailRes.status, 401);
    assert.equal(unknownEmailBody.message, 'Invalid email or password');
  });

  it('rejects inactive admin login with generic 401 message', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: INACTIVE_ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Invalid email or password');
  });

  it('rejects customer account attempting admin login', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: CUSTOMER_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.message, 'Invalid email or password');
  });

  it('GET /api/auth/me returns authenticated admin and rejects missing, invalid, expired, and non-admin tokens', async () => {
    // Missing token
    const missingRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(missingRes.status, 401);

    // Invalid token
    const invalidRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer not.a.valid.jwt' },
    });
    assert.equal(invalidRes.status, 401);

    // Expired token
    const expiredToken = jwt.sign(
      { sub: activeAdmin.id, role: 'ADMIN', type: 'access' },
      env.jwtSecret,
      {
        expiresIn: '-10s',
        issuer: 'glowgel-api',
        audience: 'glowgel-admin',
      }
    );
    const expiredRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    const expiredBody = await expiredRes.json();
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredBody.message, 'Access token has expired');

    // Customer role token attempting admin-only endpoint
    const customerToken = jwt.sign(
      { sub: customerUser.id, role: 'CUSTOMER', type: 'access' },
      env.jwtSecret,
      {
        expiresIn: '5m',
        issuer: 'glowgel-api',
        audience: 'glowgel-admin',
      }
    );
    const forbiddenRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(forbiddenRes.status, 403);

    // Valid admin token
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    const loginBody = await loginRes.json();

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginBody.data.accessToken}` },
    });
    const meBody = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(meBody.success, true);
    assert.equal(meBody.data.admin.id, activeAdmin.id);
    assert.equal(meBody.data.admin.email, ADMIN_EMAIL);
    assert.equal(meBody.data.admin.passwordHash, undefined);
  });

  it('refreshes tokens with rotation and revokes all sessions if a rotated refresh token is reused', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    const loginBody = await loginRes.json();
    const firstRefreshToken = loginBody.data.refreshToken;

    // Refresh using firstRefreshToken
    const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: firstRefreshToken }),
    });
    const refreshBody = await refreshRes.json();

    assert.equal(refreshRes.status, 200);
    assert.equal(refreshBody.success, true);
    assert.ok(refreshBody.data.accessToken);
    assert.ok(refreshBody.data.refreshToken);
    assert.notEqual(refreshBody.data.refreshToken, firstRefreshToken);

    const secondRefreshToken = refreshBody.data.refreshToken;

    // Verify old token is marked revoked in DB
    const oldTokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(firstRefreshToken) },
    });
    assert.ok(oldTokenRecord.revokedAt);
    assert.ok(oldTokenRecord.replacedByTokenId);

    // Reuse of old (already rotated) refresh token must fail AND revoke the replacement token
    const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: firstRefreshToken }),
    });
    assert.equal(reuseRes.status, 401);

    // The secondRefreshToken must now also be revoked due to reuse detection
    const afterReuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: secondRefreshToken }),
    });
    assert.equal(afterReuseRes.status, 401);
  });

  it('logs out a single session and clears cookies', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    const loginBody = await loginRes.json();

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: loginBody.data.refreshToken }),
    });
    const logoutBody = await logoutRes.json();
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutBody.success, true);

    const setCookie = logoutRes.headers.get('set-cookie');
    assert.ok(setCookie);
    assert.match(setCookie, new RegExp(`${env.authCookieName}=;`));

    const refreshAfterLogout = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: loginBody.data.refreshToken }),
    });
    assert.equal(refreshAfterLogout.status, 401);
  });

  it('logs out from all devices for the authenticated admin', async () => {
    const login1 = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ADMIN_EMAIL,
          password: INITIAL_PASSWORD,
        }),
      })
    ).json();

    const login2 = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ADMIN_EMAIL,
          password: INITIAL_PASSWORD,
        }),
      })
    ).json();

    const logoutAllRes = await fetch(`${baseUrl}/api/auth/logout-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${login1.data.accessToken}` },
    });
    const logoutAllBody = await logoutAllRes.json();

    assert.equal(logoutAllRes.status, 200);
    assert.equal(logoutAllBody.success, true);
    assert.ok(logoutAllBody.data.revokedSessions >= 2);

    const refresh1 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: login1.data.refreshToken }),
    });
    const refresh2 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: login2.data.refreshToken }),
    });

    assert.equal(refresh1.status, 401);
    assert.equal(refresh2.status, 401);
  });

  it('handles forgot-password generically and never exposes reset token', async () => {
    const resExisting = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL }),
    });
    const bodyExisting = await resExisting.json();

    const resUnknown = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `nobody-${runId}@glowgel.test` }),
    });
    const bodyUnknown = await resUnknown.json();

    assert.equal(resExisting.status, 200);
    assert.equal(resUnknown.status, 200);
    assert.equal(bodyExisting.message, bodyUnknown.message);
    assert.equal(bodyExisting.data, undefined);

    const storedReset = await prisma.passwordResetToken.findFirst({
      where: { userId: activeAdmin.id, usedAt: null },
    });
    assert.ok(storedReset);
    assert.equal(storedReset.tokenHash.length, 64);
  });

  it('rejects invalid and expired password reset tokens', async () => {
    // Invalid token
    const invalidRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: 'invalid-reset-token',
        newPassword: NEW_PASSWORD,
      }),
    });
    assert.equal(invalidRes.status, 400);

    // Expired token
    const expiredRawToken = generateSecureToken(32);
    await prisma.passwordResetToken.create({
      data: {
        userId: activeAdmin.id,
        tokenHash: hashToken(expiredRawToken),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const expiredRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: expiredRawToken,
        newPassword: NEW_PASSWORD,
      }),
    });
    assert.equal(expiredRes.status, 400);
  });

  it('resets password, revokes existing refresh tokens, and rejects old password', async () => {
    // Create an active session before reset
    const loginBefore = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ADMIN_EMAIL,
          password: INITIAL_PASSWORD,
        }),
      })
    ).json();

    // Create a valid reset token in DB (simulating forgot-password delivery)
    const rawResetToken = generateSecureToken(32);
    await prisma.passwordResetToken.create({
      data: {
        userId: activeAdmin.id,
        tokenHash: hashToken(rawResetToken),
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    // Weak password should fail Zod validation
    const weakRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawResetToken,
        newPassword: 'weak',
      }),
    });
    assert.equal(weakRes.status, 400);

    // Valid password reset
    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawResetToken,
        newPassword: NEW_PASSWORD,
      }),
    });
    const resetBody = await resetRes.json();
    assert.equal(resetRes.status, 200);
    assert.equal(resetBody.success, true);

    // Reusing reset token fails
    const reuseResetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawResetToken,
        newPassword: NEW_PASSWORD,
      }),
    });
    assert.equal(reuseResetRes.status, 400);

    // Existing refresh token was revoked
    const oldRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: loginBefore.data.refreshToken }),
    });
    assert.equal(oldRefreshRes.status, 401);

    // Old password rejected
    const oldPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: INITIAL_PASSWORD,
      }),
    });
    assert.equal(oldPassLogin.status, 401);

    // New password accepted
    const newPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: NEW_PASSWORD,
      }),
    });
    assert.equal(newPassLogin.status, 200);
  });

  it('enforces login rate limiting after exceeding max attempts', async () => {
    for (let i = 0; i < env.loginRateLimitMax; i += 1) {
      const attempt = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: ADMIN_EMAIL,
          password: 'WrongPassword123!',
        }),
      });
      assert.equal(attempt.status, 401);
    }

    const blocked = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: ADMIN_EMAIL,
        password: NEW_PASSWORD,
      }),
    });
    const blockedBody = await blocked.json();

    assert.equal(blocked.status, 429);
    assert.equal(blockedBody.success, false);
    assert.match(blockedBody.message, /Too many login attempts/i);
    assert.ok(blocked.headers.get('retry-after'));
  });
});
