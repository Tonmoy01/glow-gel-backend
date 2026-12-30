# GlowGel Backend

Production-ready REST API backend for the GlowGel e-commerce platform, built with Node.js (ES Modules), Express, PostgreSQL, and Prisma.

## Tech Stack

- **Runtime:** Node.js (>=20)
- **Framework:** Express.js
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Validation:** Zod
- **Security:** Helmet, CORS, bcryptjs, jsonwebtoken, rate limiting

## Project Structure

```text
glow-gel-backend/
├── src/
│   ├── config/        # Environment, Prisma database client, and CORS configuration
│   ├── controllers/   # HTTP request/response handlers
│   ├── middleware/    # Auth, role guard, rate limiting, validation, error handling
│   ├── routes/        # Express route definitions
│   ├── scripts/       # CLI utilities (admin:create)
│   ├── services/      # Business logic (auth, email, health)
│   ├── utils/         # ApiError, ApiResponse, crypto/token helpers, logger
│   ├── validators/    # Zod schemas
│   ├── app.js         # Express application setup
│   └── server.js      # Server entrypoint and graceful shutdown
├── prisma/
│   ├── migrations/    # Prisma SQL migrations
│   └── schema.prisma  # Database schema
├── tests/             # Integration tests (node:test)
├── .env.example       # Environment variable template
├── .gitignore
├── package.json
└── README.md
```

## Setup & Running

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure environment variables:

   ```bash
   cp .env.example .env
   ```

   Update `DATABASE_URL`, `JWT_SECRET`, `PORT`, and `FRONTEND_URL` in `.env`.

3. Validate & generate Prisma client:

   ```bash
   npx prisma validate
   npx prisma generate
   ```

4. Run database migrations:

   ```bash
   npx prisma migrate dev
   ```

5. Start the server:

   ```bash
   # Development (with file watching)
   npm run dev

   # Production
   npm start
   ```

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `5000` | HTTP server port |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test` |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `JWT_SECRET` | Yes | — | Secret key for signing JWT access tokens (min 16 chars; use 32+ chars in production) |
| `FRONTEND_URL` | No | `http://localhost:3000` | Comma-separated allowed CORS origins |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` | Short-lived access token TTL |
| `JWT_REFRESH_EXPIRES_DAYS` | No | `7` | Refresh token lifetime in days (max 90) |
| `PASSWORD_RESET_EXPIRES_MINUTES` | No | `30` | Password reset token TTL in minutes (max 120) |
| `BCRYPT_SALT_ROUNDS` | No | `12` | bcrypt cost factor (4–14) |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | No | `900000` | Login rate-limit window in ms (15 minutes) |
| `LOGIN_RATE_LIMIT_MAX` | No | `5` | Max login attempts per IP per window |
| `AUTH_COOKIE_NAME` | No | `glowgel_refresh_token` | HttpOnly cookie name for refresh tokens |
| `AUTH_COOKIE_DOMAIN` | No | — | Optional cookie domain for cross-subdomain deployments |
| `EMAIL_PROVIDER` | No | `none` | `none`, `resend`, or `webhook` |
| `RESEND_API_KEY` | If `resend` | — | Resend API key |
| `EMAIL_WEBHOOK_URL` | If `webhook` | — | HTTP endpoint for sending transactional emails |
| `EMAIL_WEBHOOK_SECRET` | No | — | Optional `X-Webhook-Secret` header for webhook provider |
| `EMAIL_FROM` | If email enabled | — | Sender address (e.g., `GlowGel Admin <no-reply@glowgel.com>`) |
| `ADMIN_RESET_PASSWORD_URL` | No | `<FRONTEND_URL>/admin/reset-password` | Base URL used in password reset emails |

## Admin Authentication Architecture

- **Access Tokens:** Short-lived JWTs (`15m` by default) signed with `JWT_SECRET`, `iss: "glowgel-api"`, `aud: "glowgel-admin"`. Sent via `Authorization: Bearer <accessToken>`.
- **Refresh Tokens:** 48-byte cryptographically random opaque tokens. Only their **SHA-256 hash** (`tokenHash`) is stored in PostgreSQL (`refresh_tokens`).
- **Token Rotation & Reuse Detection:** Every `POST /api/auth/refresh` revokes the presented refresh token (`revokedAt`, `replacedByTokenId`) and issues a new pair. If a previously revoked refresh token is presented again, all active sessions for that admin are immediately revoked.
- **Password Reset Tokens:** 32-byte cryptographically random tokens stored exclusively as SHA-256 hashes in `password_reset_tokens`. Resetting a password invalidates the reset token and revokes all active refresh tokens for that admin.
- **Cookie & Bearer Support:** Login and refresh return tokens in JSON and also set an `HttpOnly` refresh cookie (`glowgel_refresh_token`, `Secure` in production, `SameSite=None` in production / `Lax` in development, `Path=/api/auth`).

### Token Expiration Policy

- **Access Token:** `15m` (`JWT_ACCESS_EXPIRES_IN`)
- **Refresh Token:** `7 days` (`JWT_REFRESH_EXPIRES_DAYS`)
- **Password Reset Token:** `30 minutes` (`PASSWORD_RESET_EXPIRES_MINUTES`)

## Admin Provisioning (CLI)

Public admin registration is intentionally disabled. Create the initial admin via the dedicated CLI script:

```bash
npm run admin:create
```

The script prompts interactively for **Name**, **Email**, and **Password** (masked on TTY), enforces strong password rules, hashes the password with bcrypt before insertion, and prevents accidental duplicate admin creation. To explicitly create an additional admin later:

```bash
node src/scripts/createAdmin.js --allow-additional
```

## API Endpoints

### Phase 1 (Core & Health)

- `GET /api` — API metadata and version
- `GET /api/health` — Backend service health status
- `GET /api/health/database` — PostgreSQL connectivity check

### Phase 2 (Admin Authentication)

#### 1. `POST /api/auth/login`

Authenticates an active `ADMIN` account (rate-limited).

**Request:**

```json
{
  "email": "admin@glowgel.com",
  "password": "StrongPassword!123"
}
```

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Admin logged in successfully",
  "data": {
    "admin": {
      "id": "uuid",
      "name": "GlowGel Admin",
      "email": "admin@glowgel.com",
      "role": "ADMIN",
      "isActive": true,
      "lastLoginAt": "2026-12-30T05:20:00.000Z",
      "createdAt": "2026-12-30T05:00:00.000Z",
      "updatedAt": "2026-12-30T05:20:00.000Z"
    },
    "accessToken": "<jwt>",
    "refreshToken": "<opaque-refresh-token>",
    "tokenType": "Bearer",
    "expiresIn": "15m"
  }
}
```

#### 2. `GET /api/auth/me`

Returns the currently authenticated admin. Requires `Authorization: Bearer <accessToken>`.

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Authenticated admin retrieved successfully",
  "data": {
    "admin": {
      "id": "uuid",
      "name": "GlowGel Admin",
      "email": "admin@glowgel.com",
      "role": "ADMIN",
      "isActive": true,
      "lastLoginAt": "2026-12-30T05:20:00.000Z",
      "createdAt": "2026-12-30T05:00:00.000Z",
      "updatedAt": "2026-12-30T05:20:00.000Z"
    }
  }
}
```

#### 3. `POST /api/auth/refresh`

Rotates a refresh token (supplied in JSON `{ "refreshToken": "..." }` or via the `HttpOnly` cookie) and issues new tokens.

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Session refreshed successfully",
  "data": {
    "admin": { "...": "..." },
    "accessToken": "<new-jwt>",
    "refreshToken": "<new-opaque-refresh-token>",
    "tokenType": "Bearer",
    "expiresIn": "15m"
  }
}
```

#### 4. `POST /api/auth/logout`

Revokes the current refresh token (from body or cookie) and clears the refresh cookie.

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Logged out successfully",
  "data": {
    "loggedOut": true
  }
}
```

#### 5. `POST /api/auth/logout-all`

Revokes all active refresh tokens for the authenticated admin. Requires `Authorization: Bearer <accessToken>`.

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Logged out from all devices successfully",
  "data": {
    "revokedSessions": 2
  }
}
```

#### 6. `POST /api/auth/forgot-password`

Generates a short-lived password reset token for active admins and dispatches an email if an email provider is configured. Always returns a generic `200` response to prevent email enumeration.

**Request:**

```json
{
  "email": "admin@glowgel.com"
}
```

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "If an active admin account exists for that email, password reset instructions have been processed."
}
```

#### 7. `POST /api/auth/reset-password`

Verifies the reset token, enforces password strength (min 8 chars, uppercase, lowercase, number, special character), updates the password, invalidates the reset token, and revokes all active refresh tokens.

**Request:**

```json
{
  "token": "<reset-token-from-email>",
  "newPassword": "NewStrongPassword!123"
}
```

**Response (`200 OK`):**

```json
{
  "success": true,
  "message": "Password reset successfully",
  "data": {
    "passwordReset": true
  }
}
```

## Frontend Integration Guide

1. **CORS & Credentials:** Configure `FRONTEND_URL` in `.env` with the exact admin frontend origin(s). Send requests with `credentials: 'include'` if using the `HttpOnly` refresh cookie.
2. **Access Token Handling:** Keep `accessToken` in memory (avoid `localStorage` where possible) and attach `Authorization: Bearer <accessToken>` on protected requests.
3. **Automatic Refresh:** On a `401` response from protected endpoints, call `POST /api/auth/refresh` (with `credentials: 'include'` or `{ refreshToken }`), update the in-memory `accessToken`, and retry the original request once. If `/refresh` returns `401`, redirect to the admin login page.
4. **Error Shape:** All error responses follow:
   ```json
   {
     "success": false,
     "message": "Human-readable error message",
     "errors": [{ "field": "email", "message": "Valid email is required" }]
   }
   ```

## Email Provider Configuration

Password reset emails require an external email provider in `.env`:

- **Resend:** Set `EMAIL_PROVIDER="resend"`, `RESEND_API_KEY="re_..."`, and `EMAIL_FROM="GlowGel Admin <no-reply@yourdomain.com>"`.
- **Webhook:** Set `EMAIL_PROVIDER="webhook"`, `EMAIL_WEBHOOK_URL="https://..."`, `EMAIL_FROM="..."`, and optionally `EMAIL_WEBHOOK_SECRET`.
- **Unconfigured (`EMAIL_PROVIDER="none"`):** Reset tokens are still hashed and stored in PostgreSQL, no email is sent, a warning is logged without exposing the token, and the API returns the generic `200` response.

## Running Tests

```bash
npm test
```

## Phase 3 - Order Management

The fixed product is **Glowing Gel**, 70 ml, ৳890, with ৳0 delivery charge and COD payment. Product, quantity, price, payment method, and status are controlled by the backend and ignored if submitted by the customer.

### Public Order API

`POST /api/orders`

The endpoint accepts URL-encoded or JSON form fields:

```json
{
  "name": "Customer Name",
  "phone": "01712340911",
  "address": "House 18, Road 7, Dhaka"
}
```

Bangla digits, spaces, hyphens, and optional `+88`/`88` prefixes are normalized to an English Bangladesh mobile number. Success:

```json
{
  "ok": true,
  "message": "Order placed successfully",
  "order": {
    "id": "uuid",
    "orderNumber": "GG-20261230-0001",
    "status": "PENDING",
    "totalAmount": 890
  }
}
```

Public submissions are limited to 10 requests per 15 minutes per IP in production and 1,000 in test mode.

### Protected Order APIs

Send `Authorization: Bearer <accessToken>` to every protected endpoint.

- `GET /api/orders` - paginated list with `search`, `status`, `dateFrom`, `dateTo`, `page`, and `pageSize` (maximum 100)
- `GET /api/orders/:id` - order detail
- `PATCH /api/orders/:id/status` - change status to `PENDING`, `CONFIRMED`, `PROCESSING`, `SHIPPED`, `DELIVERED`, or `CANCELLED`
- `DELETE /api/orders/:id` - delete an order
- `GET /api/dashboard/stats` - total/status counts and delivered-only sales

Status transitions are restricted: PENDING -> CONFIRMED/CANCELLED, CONFIRMED -> PROCESSING/CANCELLED, PROCESSING -> SHIPPED/CANCELLED, and SHIPPED -> DELIVERED/CANCELLED. DELIVERED and CANCELLED are terminal.

Dashboard totals use Asia/Dhaka for today's order and sales boundaries. Today's and overall sales include only `DELIVERED` orders.

### Astro Integration

Set these frontend environment variables:

```text
PUBLIC_API_BASE_URL=http://localhost:5000
PUBLIC_ORDER_URL=http://localhost:5000/api/orders
```

The landing form sends URL-encoded `name`, `phone`, and `address` fields. Conversion pixels fire only after `ok: true` is returned.

For the admin dashboard, set `PUBLIC_API_BASE_URL` to the backend origin. The existing login UI sends credentials to `POST /api/auth/login`, keeps the access token in memory, and sends it to protected order and dashboard APIs. Dashboard admin routes remain protected when this API mode is configured.

Run migrations and verification:

```bash
node_modules/.bin/prisma validate
node_modules/.bin/prisma generate
node_modules/.bin/prisma migrate status
```

### Production domains: glowinggel.tech, admin.glowinggel.tech, and api.glowinggel.tech

Build the Astro site to use the dedicated API subdomain:

```text
PUBLIC_API_BASE_URL=https://api.glowinggel.tech
PUBLIC_ORDER_URL=https://api.glowinggel.tech/api/orders
```

See the frontend `.env.production.example` and this project’s `.env.production.example` for environment templates. Frontend `PUBLIC_*` values are embedded in the static build; rebuild after changing them. Keep `DATABASE_URL` and `JWT_SECRET` only in the backend host's protected environment settings.

Attach `api.glowinggel.tech` to the Express service on internal port `5000`; preserve the `/api` prefix used by the Express routes. The browser origins `https://glowinggel.tech` and `https://admin.glowinggel.tech` must be allowed in backend CORS. HTTPS is required in production for the refresh-token cookie. Configure `FRONTEND_URL=https://glowinggel.tech,https://admin.glowinggel.tech` with exact origins and no trailing slashes or paths. The current Astro admin routes are under `/admin/*`, so configure the admin hostname root to redirect/rewrite to `/admin/`.

Before deploying the backend, apply additive migrations using `prisma migrate deploy` (not `migrate dev` or `migrate reset`). Then verify `https://api.glowinggel.tech/api/health` and `https://api.glowinggel.tech/api/health/database`. Attach the API domain to the backend service on port `5000`.

### Dockploy Docker deployment

Deploy the backend directory as its own Dockploy Dockerfile app using the [Dockerfile](./Dockerfile). It listens on port `5000`, runs `prisma migrate deploy` before starting Express, and includes a health check. Set `DATABASE_URL`, a unique strong `JWT_SECRET`, `NODE_ENV=production`, `PORT=5000`, and `FRONTEND_URL=https://glowinggel.tech,https://admin.glowinggel.tech` in Dockploy. Use a managed PostgreSQL database; the container does not include PostgreSQL.

In Dockploy, attach the domain `api.glowinggel.tech` to this backend app on port `5000`. Do not attach the public or admin frontend domains to the backend.

`DATABASE_URL` must be configured as a backend runtime environment variable/secret in Dockploy before deployment. The `.env.production.example` file is only a template; Prisma does not automatically load it. The container runs `prisma migrate deploy` at startup and exits if the database URL is missing or migrations fail, which leaves the API unavailable and can result in a gateway 502. Never put this database URL in the Astro frontend.
