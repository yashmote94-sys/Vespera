import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {
  db,
  getPaymentProfile,
  getTenantSubscription,
  initDatabase,
  logAudit,
  recalculateSessionTotal,
  upsertPaymentProfile,
} from './src/server/db.ts';
import {
  checkLoginLockout,
  clearLoginFailures,
  createAccessToken,
  hashPassword,
  recordLoginFailure,
  requireAuth,
  requireRoles,
  roleMatchesPortal,
  verifyPassword,
  type AuthenticatedRequest,
  type AuthPortal,
  type UserRole,
} from './src/server/auth.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const PAYMENT_MODE = (process.env.PAYMENT_MODE || 'test').toLowerCase();

// Security response headers (iframe-compatible)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Raw body capture for Razorpay webhook HMAC verification
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true }));

const authGuard = requireAuth((payload) => {
  // Verify token has not been explicitly revoked on logout
  const revoked = db.prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(payload.jti);
  if (revoked) {
    return { ok: false, status: 401, detail: 'Session has been signed out' };
  }

  const row = db
    .prepare(
      `SELECT u.is_active as user_active, u.token_version, u.role,
              COALESCE(t.is_active, 1) as tenant_active
       FROM users u
       LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = ?`
    )
    .get(payload.user_id) as
    | { user_active: number; token_version: number; role: UserRole; tenant_active: number }
    | undefined;

  if (!row || !row.user_active) {
    return { ok: false, status: 403, detail: 'Account is deactivated' };
  }
  if (row.token_version !== payload.token_version) {
    return { ok: false, status: 401, detail: 'Session invalidated after password change' };
  }
  if (!roleMatchesPortal(row.role, payload.portal)) {
    return { ok: false, status: 403, detail: 'Portal scope mismatch' };
  }
  if (row.role !== 'super_admin' && !row.tenant_active) {
    return { ok: false, status: 403, detail: 'Venue is currently suspended by platform administration' };
  }

  return { ok: true };
});

function requireActiveSubscription(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const tenantId = req.authUser?.tenant_id;
  if (!tenantId) {
    next();
    return;
  }
  const sub = getTenantSubscription(tenantId);
  if (!sub || !sub.is_entitled) {
    res.status(402).json({
      detail: 'Monthly venue subscription has expired. Renew your plan in the Owner Billing tab to restore access.',
      code: 'SUBSCRIPTION_REQUIRED',
    });
    return;
  }
  next();
}

function formatSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const VALID_ORDER_STATUSES = new Set([
  'pending',
  'accepted',
  'preparing',
  'ready',
  'served',
  'cancelled',
]);

function sanitizePaymentProfileInput(
  body: Record<string, unknown>,
  allowCashToggle: boolean
):
  | {
      ok: true;
      data: {
        display_name: string;
        upi_id: string;
        bank_account_holder: string;
        bank_name: string;
        bank_account_number: string;
        bank_ifsc: string;
        payment_link_url: string;
        accept_cash: boolean;
        instructions: string;
      };
    }
  | { ok: false; detail: string } {
  const displayName = String(body.display_name ?? '').trim().slice(0, 80);
  const upiId = String(body.upi_id ?? '').trim().slice(0, 80);
  const bankHolder = String(body.bank_account_holder ?? '').trim().slice(0, 80);
  const bankName = String(body.bank_name ?? '').trim().slice(0, 80);
  const bankAcc = String(body.bank_account_number ?? '').replace(/\s+/g, '').slice(0, 34);
  const bankIfsc = String(body.bank_ifsc ?? '').trim().toUpperCase().slice(0, 20);
  const paymentLink = String(body.payment_link_url ?? '').trim().slice(0, 300);
  const acceptCash = allowCashToggle ? body.accept_cash !== false : false;
  const instructions = String(body.instructions ?? '').trim().slice(0, 260);

  if (upiId && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/.test(upiId)) {
    return { ok: false, detail: 'Please enter a valid UPI ID (for example: yourname@okhdfcbank)' };
  }

  if (bankAcc && !/^[a-zA-Z0-9-]{6,34}$/.test(bankAcc)) {
    return { ok: false, detail: 'Bank account number should be 6 to 34 letters or digits' };
  }

  if (bankIfsc && !/^[A-Z0-9]{6,20}$/.test(bankIfsc)) {
    return { ok: false, detail: 'IFSC / routing code should be 6 to 20 uppercase letters or digits' };
  }

  if (paymentLink) {
    try {
      const parsed = new URL(paymentLink);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== 'https:') {
        return { ok: false, detail: 'Payment link must start with https://' };
      }
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
      ) {
        return { ok: false, detail: 'Payment link must point to a public checkout domain' };
      }
    } catch {
      return { ok: false, detail: 'Please enter a valid https:// payment link URL' };
    }
  }

  return {
    ok: true,
    data: {
      display_name: displayName,
      upi_id: upiId,
      bank_account_holder: bankHolder,
      bank_name: bankName,
      bank_account_number: bankAcc,
      bank_ifsc: bankIfsc,
      payment_link_url: paymentLink,
      accept_cash: acceptCash,
      instructions,
    },
  };
}

// ============================================================================
// HEALTH & PUBLIC SUBSCRIPTION PLANS
// ============================================================================
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/public/config', (_req, res) => {
  res.json({
    payment_mode: PAYMENT_MODE,
    show_demo_accounts: PAYMENT_MODE !== 'live',
  });
});

app.get('/api/public/plans', (_req, res) => {
  const plans = db
    .prepare(
      'SELECT id, code, name, tagline, monthly_price_inr, max_tables, max_staff, features_json FROM subscription_plans ORDER BY monthly_price_inr ASC'
    )
    .all() as Array<Record<string, unknown>>;

  res.json(
    plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      tagline: p.tagline,
      monthly_price_inr: Number(p.monthly_price_inr),
      max_tables: Number(p.max_tables),
      max_staff: Number(p.max_staff),
      features: JSON.parse(String(p.features_json || '[]')),
    }))
  );
});

// ============================================================================
// SEGREGATED AUTH ROUTES (OWNER / STAFF / ADMIN PORTALS)
// ============================================================================
app.post('/api/auth/login', (req, res) => {
  const portalRaw = String(req.body.portal ?? '').toLowerCase();
  const portal: AuthPortal | null =
    portalRaw === 'owner' || portalRaw === 'staff' || portalRaw === 'admin' ? portalRaw : null;

  if (!portal) {
    res.status(400).json({ detail: 'Valid login portal (owner, staff, or admin) is required' });
    return;
  }

  const email = String(req.body.email ?? req.body.username ?? '').trim().toLowerCase();
  const password = String(req.body.password ?? '');
  const venueSlug = String(req.body.venue_slug ?? '').trim().toLowerCase();

  if (!email || !password) {
    res.status(400).json({ detail: 'Email and password are required' });
    return;
  }

  if (portal === 'staff' && !venueSlug) {
    res.status(400).json({ detail: 'Venue code is required for Floor Staff sign-in' });
    return;
  }

  const clientIp = req.ip || 'unknown';
  const rateKey = `${portal}:${clientIp}:${email}`;
  const lockStatus = checkLoginLockout(rateKey);
  if (lockStatus.locked) {
    res.status(429).json({
      detail: `Too many failed sign-in attempts. Please wait ${lockStatus.retryAfterSec} seconds and try again.`,
    });
    return;
  }

  const user = db
    .prepare(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.hashed_password, u.role, u.is_active, u.token_version,
              t.name as tenant_name, t.slug as tenant_slug, COALESCE(t.is_active, 1) as tenant_active
       FROM users u
       LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE LOWER(u.email) = ?`
    )
    .get(email) as
    | {
        id: number;
        tenant_id: number | null;
        name: string;
        email: string;
        hashed_password: string;
        role: UserRole;
        is_active: number;
        token_version: number;
        tenant_name: string | null;
        tenant_slug: string | null;
        tenant_active: number;
      }
    | undefined;

  const passwordValid = user ? verifyPassword(password, user.hashed_password) : false;
  const portalValid = user ? roleMatchesPortal(user.role, portal) : false;
  const venueMatches =
    portal !== 'staff' || (user?.tenant_slug && user.tenant_slug.toLowerCase() === venueSlug);

  if (!user || !passwordValid || !portalValid || !venueMatches) {
    const failure = recordLoginFailure(rateKey);
    logAudit(
      user?.tenant_id ?? null,
      email,
      portal,
      'login_failed',
      `Denied sign-in on ${portal} portal${!portalValid && user ? ' (wrong portal)' : ''}`
    );
    res.status(401).json({
      detail: failure.locked
        ? 'Too many failed attempts. Sign-in temporarily locked for 5 minutes.'
        : 'Invalid credentials for this portal',
    });
    return;
  }

  if (!user.is_active) {
    res.status(403).json({ detail: 'This account has been deactivated by your administrator' });
    return;
  }

  if (user.role !== 'super_admin' && !user.tenant_active) {
    res.status(403).json({ detail: 'This venue is currently suspended' });
    return;
  }

  const subscription = user.tenant_id ? getTenantSubscription(user.tenant_id) : null;

  // Floor staff are blocked at login when the venue's monthly subscription is expired
  if (portal === 'staff' && subscription && !subscription.is_entitled) {
    res.status(402).json({
      detail: `${user.tenant_name}'s monthly subscription has expired. Please ask the venue owner to renew in the Owner Portal.`,
    });
    return;
  }

  clearLoginFailures(rateKey);

  const { token } = createAccessToken({
    user_id: user.id,
    tenant_id: user.tenant_id,
    role: user.role,
    portal,
    token_version: user.token_version,
    email: user.email,
    name: user.name,
  });

  logAudit(user.tenant_id, user.email, user.role, 'login_success', `Signed in via ${portal} portal`);

  res.json({
    access_token: token,
    token_type: 'bearer',
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      portal,
      tenant_id: user.tenant_id,
      tenant_name: user.tenant_name,
      tenant_slug: user.tenant_slug,
    },
    subscription,
  });
});

app.post('/api/auth/logout', authGuard, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  db.prepare('INSERT OR REPLACE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)').run(
    user.jti,
    user.exp
  );
  // Cleanup expired revoked entries opportunistically
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(Math.floor(Date.now() / 1000));
  logAudit(user.tenant_id, user.email, user.role, 'logout', 'Signed out and revoked session token');
  res.json({ message: 'Signed out cleanly' });
});

app.post('/api/auth/change-password', authGuard, (req: AuthenticatedRequest, res) => {
  const currentPassword = String(req.body.current_password ?? '');
  const newPassword = String(req.body.new_password ?? '');

  if (newPassword.length < 8) {
    res.status(400).json({ detail: 'New password must be at least 8 characters long' });
    return;
  }

  const user = db
    .prepare('SELECT id, tenant_id, email, name, role, hashed_password, token_version FROM users WHERE id = ?')
    .get(req.authUser!.user_id) as
    | {
        id: number;
        tenant_id: number | null;
        email: string;
        name: string;
        role: UserRole;
        hashed_password: string;
        token_version: number;
      }
    | undefined;

  if (!user || !verifyPassword(currentPassword, user.hashed_password)) {
    res.status(400).json({ detail: 'Current password is incorrect' });
    return;
  }

  const nextVersion = user.token_version + 1;
  db.prepare('UPDATE users SET hashed_password = ?, token_version = ? WHERE id = ?').run(
    hashPassword(newPassword),
    nextVersion,
    user.id
  );

  const { token } = createAccessToken({
    user_id: user.id,
    tenant_id: user.tenant_id,
    role: user.role,
    portal: req.authUser!.portal,
    token_version: nextVersion,
    email: user.email,
    name: user.name,
  });

  logAudit(user.tenant_id, user.email, user.role, 'password_changed', 'Password rotated and prior sessions invalidated');

  res.json({ message: 'Password updated. All other sessions have been signed out.', access_token: token });
});

// ============================================================================
// PUBLIC CUSTOMER QR MENU & RUNNING BILL (100% ISOLATED FROM STAFF/ADMIN)
// ============================================================================
app.get('/api/public/menu/:tenantSlug/:qrToken', (req, res) => {
  const { tenantSlug, qrToken } = req.params;

  const tenant = db
    .prepare('SELECT id, name, slug, cuisine_type, is_active FROM tenants WHERE slug = ?')
    .get(tenantSlug) as
    | { id: number; name: string; slug: string; cuisine_type: string; is_active: number }
    | undefined;

  if (!tenant) {
    res.status(404).json({ detail: 'Restaurant venue not found' });
    return;
  }

  const sub = getTenantSubscription(tenant.id);
  if (!tenant.is_active || !sub || !sub.is_entitled) {
    res.status(403).json({
      detail: 'Digital ordering is temporarily paused for this venue. Please ask your host for assistance.',
    });
    return;
  }

  const table = db
    .prepare(
      'SELECT id, tenant_id, number, label, seats, qr_token, is_active FROM tables WHERE qr_token = ? AND tenant_id = ?'
    )
    .get(qrToken, tenant.id) as
    | {
        id: number;
        tenant_id: number;
        number: string;
        label: string;
        seats: number;
        qr_token: string;
        is_active: number;
      }
    | undefined;

  if (!table || !table.is_active) {
    res.status(404).json({ detail: 'Table QR code is invalid or inactive' });
    return;
  }

  const categories = db
    .prepare(
      'SELECT id, name, sort_order FROM menu_categories WHERE tenant_id = ? ORDER BY sort_order ASC, id ASC'
    )
    .all(tenant.id);

  const items = db
    .prepare(
      `SELECT id, category_id, name, description, price, image_url, is_available, is_veg
       FROM menu_items
       WHERE tenant_id = ? AND is_available = 1
       ORDER BY id ASC`
    )
    .all(tenant.id);

  const activeSession = db
    .prepare(
      `SELECT id, status, opened_at, total_amount, payment_request_method
       FROM table_sessions
       WHERE table_id = ? AND status IN ('open', 'awaiting_settlement')
       ORDER BY id DESC LIMIT 1`
    )
    .get(table.id) as
    | {
        id: number;
        status: string;
        opened_at: string;
        total_amount: number;
        payment_request_method: string | null;
      }
    | undefined;

  let activeOrderCount = 0;
  if (activeSession) {
    const c = db
      .prepare("SELECT COUNT(*) as count FROM orders WHERE session_id = ? AND status != 'cancelled'")
      .get(activeSession.id) as { count: number };
    activeOrderCount = c.count;
  }

  res.json({
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, cuisine_type: tenant.cuisine_type },
    table: { id: table.id, number: table.number, label: table.label, seats: table.seats, qr_token: table.qr_token },
    categories,
    items: (items as Array<Record<string, unknown>>).map((it) => ({
      ...it,
      is_available: Boolean(it.is_available),
      is_veg: Boolean(it.is_veg),
    })),
    active_session: activeSession ? { ...activeSession, order_count: activeOrderCount } : null,
  });
});

app.post('/api/menu/:qrToken/order', (req, res) => {
  const { qrToken } = req.params;
  const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
  const notes = String(req.body.notes ?? '').trim().slice(0, 240);

  if (rawItems.length === 0) {
    res.status(400).json({ detail: 'Your order selection is empty' });
    return;
  }

  const table = db
    .prepare(
      `SELECT tb.id, tb.tenant_id, tb.is_active as table_active, t.is_active as tenant_active
       FROM tables tb
       JOIN tenants t ON t.id = tb.tenant_id
       WHERE tb.qr_token = ?`
    )
    .get(qrToken) as
    | { id: number; tenant_id: number; table_active: number; tenant_active: number }
    | undefined;

  if (!table || !table.table_active) {
    res.status(404).json({ detail: 'Invalid table QR code' });
    return;
  }

  const sub = getTenantSubscription(table.tenant_id);
  if (!table.tenant_active || !sub || !sub.is_entitled) {
    res.status(403).json({ detail: 'This venue is currently not accepting digital orders' });
    return;
  }

  const validatedItems: Array<{ id: number; name: string; price: number; quantity: number }> = [];
  const getItemStmt = db.prepare(
    'SELECT id, name, price, is_available FROM menu_items WHERE id = ? AND tenant_id = ?'
  );

  for (const entry of rawItems) {
    const itemId = Number(entry?.menu_item_id);
    const qty = Math.floor(Number(entry?.quantity));
    if (!Number.isInteger(itemId) || !Number.isInteger(qty) || qty <= 0 || qty > 50) {
      res.status(400).json({ detail: 'Invalid item or quantity' });
      return;
    }
    const item = getItemStmt.get(itemId, table.tenant_id) as
      | { id: number; name: string; price: number; is_available: number }
      | undefined;
    if (!item || !item.is_available) {
      res.status(400).json({ detail: 'One or more selected dishes are currently unavailable' });
      return;
    }
    validatedItems.push({
      id: item.id,
      name: item.name,
      price: Number(item.price),
      quantity: qty,
    });
  }

  db.exec('BEGIN');
  try {
    let session = db
      .prepare(
        `SELECT id, status FROM table_sessions
         WHERE table_id = ? AND status IN ('open', 'awaiting_settlement')
         ORDER BY id DESC LIMIT 1`
      )
      .get(table.id) as { id: number; status: string } | undefined;

    if (!session) {
      const info = db
        .prepare("INSERT INTO table_sessions (tenant_id, table_id, status, total_amount) VALUES (?, ?, 'open', 0)")
        .run(table.tenant_id, table.id);
      session = { id: Number(info.lastInsertRowid), status: 'open' };
    } else if (session.status === 'awaiting_settlement') {
      db.prepare("UPDATE table_sessions SET status = 'open', payment_request_method = NULL WHERE id = ?").run(
        session.id
      );
    }

    const orderTotal =
      Math.round(validatedItems.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100;

    const orderInfo = db
      .prepare("INSERT INTO orders (tenant_id, session_id, status, notes, total) VALUES (?, ?, 'pending', ?, ?)")
      .run(table.tenant_id, session.id, notes, orderTotal);
    const orderId = Number(orderInfo.lastInsertRowid);

    const insertOrderItem = db.prepare(
      'INSERT INTO order_items (order_id, menu_item_id, item_name_snapshot, unit_price_snapshot, quantity) VALUES (?, ?, ?, ?, ?)'
    );
    for (const item of validatedItems) {
      insertOrderItem.run(orderId, item.id, item.name, item.price, item.quantity);
    }

    const newSessionTotal = recalculateSessionTotal(session.id);
    db.exec('COMMIT');

    res.status(201).json({
      message: 'Order sent to kitchen',
      order_id: orderId,
      session_id: session.id,
      order_total: orderTotal,
      session_total: newSessionTotal,
    });
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Order creation failed:', err);
    res.status(500).json({ detail: 'Could not place order' });
  }
});

app.get('/api/public/bill/:tenantSlug/:qrToken', (req, res) => {
  const { tenantSlug, qrToken } = req.params;

  const tenant = db
    .prepare('SELECT id, name, slug, cuisine_type FROM tenants WHERE slug = ?')
    .get(tenantSlug) as { id: number; name: string; slug: string; cuisine_type: string } | undefined;

  if (!tenant) {
    res.status(404).json({ detail: 'Venue not found' });
    return;
  }

  const table = db
    .prepare('SELECT id, number, label, qr_token FROM tables WHERE qr_token = ? AND tenant_id = ?')
    .get(qrToken, tenant.id) as { id: number; number: string; label: string; qr_token: string } | undefined;

  if (!table) {
    res.status(404).json({ detail: 'Table not found' });
    return;
  }

  let session = db
    .prepare(
      `SELECT id, status, opened_at, closed_at, total_amount, payment_request_method
       FROM table_sessions
       WHERE table_id = ? AND status IN ('open', 'awaiting_settlement')
       ORDER BY id DESC LIMIT 1`
    )
    .get(table.id) as
    | {
        id: number;
        status: string;
        opened_at: string;
        closed_at: string | null;
        total_amount: number;
        payment_request_method: string | null;
      }
    | undefined;

  if (!session) {
    session = db
      .prepare(
        `SELECT id, status, opened_at, closed_at, total_amount, payment_request_method
         FROM table_sessions
         WHERE table_id = ? AND status = 'paid' AND closed_at >= datetime('now', '-2 hours')
         ORDER BY id DESC LIMIT 1`
      )
      .get(table.id) as typeof session;
  }

  const orders = session
    ? (
        db
          .prepare('SELECT id, status, notes, created_at, total FROM orders WHERE session_id = ? ORDER BY id ASC')
          .all(session.id) as Array<{
          id: number;
          status: string;
          notes: string;
          created_at: string;
          total: number;
        }>
      ).map((o) => ({
        ...o,
        items: db
          .prepare(
            'SELECT id, item_name_snapshot as name, unit_price_snapshot as unit_price, quantity FROM order_items WHERE order_id = ?'
          )
          .all(o.id),
      }))
    : [];

  const payments = session
    ? db
        .prepare(
          'SELECT id, amount, method, status, gateway_order_id, gateway_payment_id, payer_reference, created_at FROM payments WHERE session_id = ? ORDER BY id DESC'
        )
        .all(session.id)
    : [];

  res.json({
    tenant,
    table,
    session: session || null,
    orders,
    payments,
    payment_profile: getPaymentProfile('tenant', tenant.id),
    payment_mode: PAYMENT_MODE,
  });
});

app.post('/api/public/session/:sessionId/request-cash', (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const qrToken = String(req.body.qr_token ?? '');

  const session = db
    .prepare(
      `SELECT s.id, s.status, s.total_amount
       FROM table_sessions s
       JOIN tables tb ON tb.id = s.table_id
       WHERE s.id = ? AND tb.qr_token = ?`
    )
    .get(sessionId, qrToken) as { id: number; status: string; total_amount: number } | undefined;

  if (!session || session.status === 'paid' || session.status === 'closed') {
    res.status(400).json({ detail: 'Active session not found' });
    return;
  }
  if (session.total_amount <= 0) {
    res.status(400).json({ detail: 'Nothing to settle on this bill' });
    return;
  }

  db.prepare(
    "UPDATE table_sessions SET status = 'awaiting_settlement', payment_request_method = 'cash' WHERE id = ?"
  ).run(session.id);

  res.json({ message: 'Your server has been notified for tableside cash settlement.' });
});

app.post('/api/public/payments/submit-reference', (req, res) => {
  const sessionId = Number(req.body.session_id);
  const qrToken = String(req.body.qr_token ?? '');
  const utr = String(req.body.utr_reference ?? '').trim();

  if (!qrToken) {
    res.status(400).json({ detail: 'Table verification token required' });
    return;
  }
  if (!/^[a-zA-Z0-9._-]{6,40}$/.test(utr)) {
    res.status(400).json({
      detail: 'Please enter a valid 6–40 character UPI UTR or transaction reference number',
    });
    return;
  }

  const session = db
    .prepare(
      `SELECT s.id, s.tenant_id, s.status, s.total_amount
       FROM table_sessions s
       JOIN tables tb ON tb.id = s.table_id
       WHERE s.id = ? AND tb.qr_token = ?`
    )
    .get(sessionId, qrToken) as
    | { id: number; tenant_id: number; status: string; total_amount: number }
    | undefined;

  if (!session || session.status === 'paid' || session.status === 'closed') {
    res.status(400).json({ detail: 'Active unpaid table session not found' });
    return;
  }
  if (Number(session.total_amount) <= 0) {
    res.status(400).json({ detail: 'Nothing to settle on this folio' });
    return;
  }

  const amount = Math.round(Number(session.total_amount) * 100) / 100;
  const gwOrderId = `upi_ref_${session.id}_${Date.now()}`;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO payments (tenant_id, session_id, amount, method, status, gateway_order_id, payer_reference)
       VALUES (?, ?, ?, 'online', 'pending', ?, ?)`
    ).run(session.tenant_id, session.id, amount, gwOrderId, utr);

    db.prepare(
      "UPDATE table_sessions SET status = 'awaiting_settlement', payment_request_method = 'online' WHERE id = ?"
    ).run(session.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Submit guest reference error:', err);
    res.status(500).json({ detail: 'Could not record payment reference' });
    return;
  }

  res.json({
    message: `Reference ${utr} sent to the cashier desk for confirmation.`,
  });
});

// ============================================================================
// CUSTOMER BILL PAYMENTS (RAZORPAY LIVE + TEST CHECKOUT)
// ============================================================================
app.post('/api/payments/initiate', (req, res) => {
  const sessionId = Number(req.body.session_id);
  const qrToken = String(req.body.qr_token ?? '');

  if (!qrToken) {
    res.status(400).json({ detail: 'Table verification token required' });
    return;
  }

  const session = db
    .prepare(
      `SELECT s.id, s.tenant_id, s.status, s.total_amount
       FROM table_sessions s
       JOIN tables tb ON tb.id = s.table_id
       WHERE s.id = ? AND tb.qr_token = ?`
    )
    .get(sessionId, qrToken) as
    | { id: number; tenant_id: number; status: string; total_amount: number }
    | undefined;

  if (!session) {
    res.status(404).json({ detail: 'Table session not found' });
    return;
  }
  if (session.status === 'paid' || session.status === 'closed') {
    res.status(400).json({ detail: 'This bill is already settled' });
    return;
  }
  if (Number(session.total_amount) <= 0) {
    res.status(400).json({ detail: 'Cannot initiate payment for a zero-balance bill' });
    return;
  }

  const amount = Math.round(Number(session.total_amount) * 100) / 100;
  const gatewayOrderId = `order_${PAYMENT_MODE}_${session.id}_${Date.now()}`;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO payments (tenant_id, session_id, amount, method, status, gateway_order_id)
       VALUES (?, ?, ?, 'online', 'pending', ?)`
    ).run(session.tenant_id, session.id, amount, gatewayOrderId);

    db.prepare(
      "UPDATE table_sessions SET status = 'awaiting_settlement', payment_request_method = 'online' WHERE id = ?"
    ).run(session.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Payment initiate error:', err);
    res.status(500).json({ detail: 'Could not initiate payment' });
    return;
  }

  res.json({
    gateway_order_id: gatewayOrderId,
    amount,
    currency: process.env.DEFAULT_CURRENCY || 'INR',
    payment_mode: PAYMENT_MODE,
  });
});

app.post('/api/payments/confirm-test', (req, res) => {
  if (PAYMENT_MODE === 'live') {
    res.status(403).json({ detail: 'Test confirmation disabled in live payment mode' });
    return;
  }

  const gatewayOrderId = String(req.body.gateway_order_id ?? '');
  const payment = db
    .prepare('SELECT id, session_id, status FROM payments WHERE gateway_order_id = ?')
    .get(gatewayOrderId) as { id: number; session_id: number; status: string } | undefined;

  if (!payment) {
    res.status(404).json({ detail: 'Payment order not found' });
    return;
  }
  if (payment.status === 'success') {
    res.json({ status: 'paid', message: 'Payment already verified' });
    return;
  }

  const mockPaymentId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE payments SET status = 'success', gateway_payment_id = ? WHERE id = ?").run(
      mockPaymentId,
      payment.id
    );
    db.prepare("UPDATE table_sessions SET status = 'paid', closed_at = datetime('now') WHERE id = ?").run(
      payment.session_id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Payment confirm-test error:', err);
    res.status(500).json({ detail: 'Could not complete test payment' });
    return;
  }

  res.json({
    status: 'paid',
    gateway_payment_id: mockPaymentId,
    message: 'Payment verified and bill settled',
  });
});

app.post('/api/payments/webhook', (req, res) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  const signature = String(req.headers['x-razorpay-signature'] || '');
  const rawBody = (req as express.Request & { rawBody?: string }).rawBody || JSON.stringify(req.body);

  if (webhookSecret) {
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(400).json({ detail: 'Invalid webhook signature' });
      return;
    }
  } else if (PAYMENT_MODE === 'live') {
    res.status(500).json({ detail: 'Webhook secret not configured' });
    return;
  }

  const event = req.body?.event;
  if (event === 'payment.captured') {
    const entity = req.body?.payload?.payment?.entity;
    const gwOrderId = entity?.order_id;
    const gwPaymentId = entity?.id;
    if (gwOrderId) {
      const payment = db
        .prepare('SELECT id, session_id FROM payments WHERE gateway_order_id = ?')
        .get(gwOrderId) as { id: number; session_id: number } | undefined;
      if (payment) {
        db.exec('BEGIN');
        try {
          db.prepare("UPDATE payments SET status = 'success', gateway_payment_id = ? WHERE id = ?").run(
            gwPaymentId || null,
            payment.id
          );
          db.prepare("UPDATE table_sessions SET status = 'paid', closed_at = datetime('now') WHERE id = ?").run(
            payment.session_id
          );
          db.exec('COMMIT');
        } catch {
          db.exec('ROLLBACK');
        }
      }
    }
  }

  res.json({ status: 'ok' });
});

// ============================================================================
// WAITER / KITCHEN ROUTES (SEGREGATED: NO FINANCIAL SETTLEMENT ACCESS)
// ============================================================================
app.get(
  '/api/staff/orders',
  authGuard,
  requireActiveSubscription,
  requireRoles('waiter', 'bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const includeHistory = req.query.history === 'true';

    const orders = db
      .prepare(
        includeHistory
          ? `SELECT o.id, o.session_id, o.status, o.notes, o.created_at, o.total,
                    tb.number as table_number, tb.label as table_label, s.status as session_status
             FROM orders o
             JOIN table_sessions s ON s.id = o.session_id
             JOIN tables tb ON tb.id = s.table_id
             WHERE o.tenant_id = ? AND o.created_at >= datetime('now', '-24 hours')
             ORDER BY o.id DESC`
          : `SELECT o.id, o.session_id, o.status, o.notes, o.created_at, o.total,
                    tb.number as table_number, tb.label as table_label, s.status as session_status
             FROM orders o
             JOIN table_sessions s ON s.id = o.session_id
             JOIN tables tb ON tb.id = s.table_id
             WHERE o.tenant_id = ? AND o.status IN ('pending', 'accepted', 'preparing', 'ready')
             ORDER BY o.id ASC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const getItems = db.prepare(
      'SELECT id, item_name_snapshot as name, unit_price_snapshot as unit_price, quantity as qty FROM order_items WHERE order_id = ?'
    );

    res.json(orders.map((o) => ({ ...o, items: getItems.all(Number(o.id)) })));
  }
);

app.put(
  '/api/staff/orders/:orderId/status',
  authGuard,
  requireActiveSubscription,
  requireRoles('waiter', 'bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const orderId = Number(req.params.orderId);
    const nextStatus = String(req.body.status ?? '').toLowerCase();

    if (!VALID_ORDER_STATUSES.has(nextStatus)) {
      res.status(400).json({ detail: 'Invalid order status' });
      return;
    }

    const order = db
      .prepare('SELECT id, session_id, status FROM orders WHERE id = ? AND tenant_id = ?')
      .get(orderId, req.authUser!.tenant_id!) as
      | { id: number; session_id: number; status: string }
      | undefined;

    if (!order) {
      res.status(404).json({ detail: 'Order not found' });
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(nextStatus, order.id);
      if (nextStatus === 'cancelled' || order.status === 'cancelled') {
        recalculateSessionTotal(order.session_id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Status update error:', err);
      res.status(500).json({ detail: 'Could not update order status' });
      return;
    }

    res.json({ message: 'Order status updated', status: nextStatus });
  }
);

// ============================================================================
// CASHIER ROUTES (STRICTLY CASHIER & BAR_OWNER ONLY — WAITERS SEGREGATED OUT)
// ============================================================================
app.get(
  '/api/cashier/sessions',
  authGuard,
  requireActiveSubscription,
  requireRoles('cashier', 'bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const activeSessions = db
      .prepare(
        `SELECT s.id, s.status, s.opened_at, s.closed_at, s.total_amount, s.payment_request_method,
                tb.number as table_number, tb.label as table_label,
                (SELECT p.payer_reference FROM payments p WHERE p.session_id = s.id AND p.status = 'pending' AND p.payer_reference != '' ORDER BY p.id DESC LIMIT 1) as pending_reference
         FROM table_sessions s
         JOIN tables tb ON tb.id = s.table_id
         WHERE s.tenant_id = ? AND s.status IN ('open', 'awaiting_settlement')
         ORDER BY CASE WHEN s.status = 'awaiting_settlement' THEN 0 ELSE 1 END, s.opened_at ASC`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const settledToday = db
      .prepare(
        `SELECT s.id, s.status, s.opened_at, s.closed_at, s.total_amount,
                tb.number as table_number, tb.label as table_label,
                (SELECT p.method FROM payments p WHERE p.session_id = s.id AND p.status = 'success' ORDER BY p.id DESC LIMIT 1) as paid_method
         FROM table_sessions s
         JOIN tables tb ON tb.id = s.table_id
         WHERE s.tenant_id = ? AND s.status = 'paid' AND date(s.closed_at) = date('now')
         ORDER BY s.closed_at DESC LIMIT 30`
      )
      .all(tenantId) as Array<Record<string, unknown>>;

    const getOrders = db.prepare(
      'SELECT id, status, notes, created_at, total FROM orders WHERE session_id = ? ORDER BY id ASC'
    );
    const getItems = db.prepare(
      'SELECT id, item_name_snapshot as name, unit_price_snapshot as unit_price, quantity FROM order_items WHERE order_id = ?'
    );

    const hydrate = (rows: Array<Record<string, unknown>>) =>
      rows.map((s) => ({
        ...s,
        orders: (getOrders.all(Number(s.id)) as Array<Record<string, unknown>>).map((o) => ({
          ...o,
          items: getItems.all(Number(o.id)),
        })),
      }));

    res.json({
      active_sessions: hydrate(activeSessions),
      settled_today: hydrate(settledToday),
    });
  }
);

app.post(
  '/api/staff/sessions/:sessionId/cash-settle',
  authGuard,
  requireActiveSubscription,
  requireRoles('cashier', 'bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const sessionId = Number(req.params.sessionId);
    const method = req.body.method === 'online' ? 'online' : 'cash';

    const session = db
      .prepare('SELECT id, tenant_id, status, total_amount FROM table_sessions WHERE id = ? AND tenant_id = ?')
      .get(sessionId, req.authUser!.tenant_id!) as
      | { id: number; tenant_id: number; status: string; total_amount: number }
      | undefined;

    if (!session) {
      res.status(404).json({ detail: 'Table session not found' });
      return;
    }
    if (session.status === 'paid' || session.status === 'closed') {
      res.status(400).json({ detail: 'Session is already settled' });
      return;
    }

    let amount = 0;
    db.exec('BEGIN');
    try {
      amount = recalculateSessionTotal(session.id);
      const pendingOnline = db
        .prepare(
          "SELECT id, payer_reference FROM payments WHERE session_id = ? AND method = 'online' AND status = 'pending' ORDER BY id DESC LIMIT 1"
        )
        .get(session.id) as { id: number; payer_reference: string } | undefined;

      if (method === 'online' && pendingOnline) {
        db.prepare(
          "UPDATE payments SET status = 'success', amount = ?, gateway_payment_id = ? WHERE id = ?"
        ).run(
          amount,
          pendingOnline.payer_reference || `online_verified_${session.id}_${Date.now()}`,
          pendingOnline.id
        );
      } else {
        db.prepare(
          `INSERT INTO payments (tenant_id, session_id, amount, method, status, gateway_payment_id)
           VALUES (?, ?, ?, ?, 'success', ?)`
        ).run(
          session.tenant_id,
          session.id,
          amount,
          method,
          `${method}_settle_${session.id}_${Date.now()}`
        );
      }
      db.prepare("UPDATE table_sessions SET status = 'paid', closed_at = datetime('now') WHERE id = ?").run(
        session.id
      );
      db.prepare(
        "UPDATE orders SET status = 'served' WHERE session_id = ? AND status IN ('pending', 'accepted', 'preparing', 'ready')"
      ).run(session.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Cash settle error:', err);
      res.status(500).json({ detail: 'Could not settle session' });
      return;
    }

    logAudit(
      req.authUser!.tenant_id,
      req.authUser!.email,
      req.authUser!.role,
      'bill_settled',
      `Settled session #${session.id} via ${method} (₹${amount})`
    );

    res.json({ message: 'Session settled and closed' });
  }
);

// ============================================================================
// OWNER SUBSCRIPTION BILLING ROUTES (ACCESSIBLE EVEN WHEN EXPIRED SO OWNER CAN RENEW)
// ============================================================================
app.get(
  '/api/owner/subscription',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const subscription = getTenantSubscription(tenantId);
    const tablesUsed = (
      db.prepare('SELECT COUNT(*) as count FROM tables WHERE tenant_id = ?').get(tenantId) as {
        count: number;
      }
    ).count;
    const staffUsed = (
      db
        .prepare("SELECT COUNT(*) as count FROM users WHERE tenant_id = ? AND role != 'bar_owner'")
        .get(tenantId) as { count: number }
    ).count;

    const plans = (
      db
        .prepare(
          'SELECT id, code, name, tagline, monthly_price_inr, max_tables, max_staff, features_json FROM subscription_plans ORDER BY monthly_price_inr ASC'
        )
        .all() as Array<Record<string, unknown>>
    ).map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      tagline: p.tagline,
      monthly_price_inr: Number(p.monthly_price_inr),
      max_tables: Number(p.max_tables),
      max_staff: Number(p.max_staff),
      features: JSON.parse(String(p.features_json || '[]')),
    }));

    const invoices = db
      .prepare(
        `SELECT id, plan_code, plan_name, amount_inr, status, billing_period_start, billing_period_end,
                gateway_order_id, gateway_payment_id, payer_reference, payment_method, paid_at, created_at
         FROM subscription_invoices
         WHERE tenant_id = ?
         ORDER BY id DESC LIMIT 24`
      )
      .all(tenantId);

    res.json({
      subscription,
      usage: { tables_used: tablesUsed, staff_used: staffUsed },
      plans,
      invoices,
      platform_payment_profile: getPaymentProfile('platform', null),
      payment_mode: PAYMENT_MODE,
    });
  }
);

app.get(
  '/api/owner/payment-settings',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const profile = getPaymentProfile('tenant', req.authUser!.tenant_id!);
    res.json(profile);
  }
);

app.put(
  '/api/owner/payment-settings',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const parsed = sanitizePaymentProfileInput(req.body || {}, true);
    if (!parsed.ok) {
      res.status(400).json({ detail: parsed.detail });
      return;
    }

    const updated = upsertPaymentProfile('tenant', req.authUser!.tenant_id!, parsed.data);
    logAudit(
      req.authUser!.tenant_id,
      req.authUser!.email,
      req.authUser!.role,
      'payment_settings_updated',
      `Updated venue receiving options (UPI: ${updated.upi_id ? 'configured' : 'none'}, Bank: ${updated.bank_account_number ? 'configured' : 'none'}, Link: ${updated.payment_link_url ? 'configured' : 'none'})`
    );
    res.json(updated);
  }
);

app.post(
  '/api/owner/subscription/submit-reference',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const gatewayOrderId = String(req.body.gateway_order_id ?? '');
    const utr = String(req.body.utr_reference ?? '').trim();
    const paymentMethod = String(req.body.payment_method ?? 'upi').slice(0, 30);

    if (!/^[a-zA-Z0-9._-]{6,40}$/.test(utr)) {
      res.status(400).json({
        detail: 'Please enter a valid 6–40 character UTR or bank transaction reference',
      });
      return;
    }

    const invoice = db
      .prepare(
        'SELECT id, plan_name, amount_inr, status FROM subscription_invoices WHERE gateway_order_id = ? AND tenant_id = ?'
      )
      .get(gatewayOrderId, tenantId) as
      | { id: number; plan_name: string; amount_inr: number; status: string }
      | undefined;

    if (!invoice) {
      res.status(404).json({ detail: 'Subscription invoice not found' });
      return;
    }
    if (invoice.status === 'paid') {
      res.status(400).json({ detail: 'This invoice is already paid' });
      return;
    }

    db.prepare(
      'UPDATE subscription_invoices SET payer_reference = ?, payment_method = ? WHERE id = ?'
    ).run(utr, paymentMethod, invoice.id);

    logAudit(
      tenantId,
      req.authUser!.email,
      req.authUser!.role,
      'subscription_reference_submitted',
      `Submitted payment reference ${utr} for ${invoice.plan_name} (₹${invoice.amount_inr})`
    );

    res.json({
      message: `Reference ${utr} submitted! Super Admin will verify receipt and activate your 30-day license shortly.`,
    });
  }
);

app.post(
  '/api/owner/subscription/initiate',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const planCode = String(req.body.plan_code ?? '').trim().toLowerCase();

    const plan = db
      .prepare('SELECT id, code, name, monthly_price_inr FROM subscription_plans WHERE code = ?')
      .get(planCode) as
      | { id: number; code: string; name: string; monthly_price_inr: number }
      | undefined;

    if (!plan) {
      res.status(400).json({ detail: 'Selected subscription plan does not exist' });
      return;
    }

    const sub = db.prepare('SELECT id FROM subscriptions WHERE tenant_id = ?').get(tenantId) as
      | { id: number }
      | undefined;

    if (!sub) {
      res.status(404).json({ detail: 'Subscription record not found' });
      return;
    }

    const gatewayOrderId = `sub_ord_${PAYMENT_MODE}_${tenantId}_${Date.now()}`;
    const info = db
      .prepare(
        `INSERT INTO subscription_invoices
         (tenant_id, subscription_id, plan_code, plan_name, amount_inr, status, billing_period_start, billing_period_end, gateway_order_id)
         VALUES (?, ?, ?, ?, ?, 'pending', datetime('now'), datetime('now', '+30 days'), ?)`
      )
      .run(tenantId, sub.id, plan.code, plan.name, plan.monthly_price_inr, gatewayOrderId);

    res.json({
      invoice_id: Number(info.lastInsertRowid),
      gateway_order_id: gatewayOrderId,
      plan_code: plan.code,
      plan_name: plan.name,
      amount_inr: Number(plan.monthly_price_inr),
      payment_mode: PAYMENT_MODE,
    });
  }
);

app.post(
  '/api/owner/subscription/confirm-test',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    if (PAYMENT_MODE === 'live') {
      res.status(403).json({ detail: 'Test subscription payment disabled in live mode' });
      return;
    }

    const tenantId = req.authUser!.tenant_id!;
    const gatewayOrderId = String(req.body.gateway_order_id ?? '');

    const invoice = db
      .prepare(
        'SELECT id, subscription_id, plan_code, plan_name, amount_inr, status FROM subscription_invoices WHERE gateway_order_id = ? AND tenant_id = ?'
      )
      .get(gatewayOrderId, tenantId) as
      | {
          id: number;
          subscription_id: number;
          plan_code: string;
          plan_name: string;
          amount_inr: number;
          status: string;
        }
      | undefined;

    if (!invoice) {
      res.status(404).json({ detail: 'Subscription invoice not found' });
      return;
    }
    if (invoice.status === 'paid') {
      res.json({ subscription: getTenantSubscription(tenantId), message: 'Invoice already settled' });
      return;
    }

    const plan = db
      .prepare('SELECT id FROM subscription_plans WHERE code = ?')
      .get(invoice.plan_code) as { id: number };
    const paymentRef = `sub_pay_${crypto.randomBytes(6).toString('hex')}`;

    db.exec('BEGIN');
    try {
      db.prepare(
        "UPDATE subscription_invoices SET status = 'paid', gateway_payment_id = ?, paid_at = datetime('now') WHERE id = ?"
      ).run(paymentRef, invoice.id);

      db.prepare(
        `UPDATE subscriptions
         SET plan_id = ?, status = 'active', current_period_start = datetime('now'),
             current_period_end = datetime('now', '+30 days'), auto_renew = 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(plan.id, invoice.subscription_id);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Subscription confirm error:', err);
      res.status(500).json({ detail: 'Failed to activate subscription' });
      return;
    }

    logAudit(
      tenantId,
      req.authUser!.email,
      req.authUser!.role,
      'subscription_paid',
      `Activated ${invoice.plan_name} monthly plan (₹${invoice.amount_inr})`
    );

    res.json({
      message: `${invoice.plan_name} monthly plan is now active for 30 days.`,
      subscription: getTenantSubscription(tenantId),
    });
  }
);

app.get(
  '/api/owner/audit-logs',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const logs = db
      .prepare(
        'SELECT id, actor_email, actor_role, action, detail, created_at FROM audit_logs WHERE tenant_id = ? ORDER BY id DESC LIMIT 40'
      )
      .all(req.authUser!.tenant_id!);
    res.json(logs);
  }
);

// ============================================================================
// BAR OWNER OPERATIONS ROUTES (ENTITLEMENT + PLAN LIMIT ENFORCED)
// ============================================================================
app.get(
  '/api/owner/stats',
  authGuard,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;

    const todaySales = (
      db
        .prepare(
          `SELECT COALESCE(SUM(total_amount), 0) as total
           FROM table_sessions
           WHERE tenant_id = ? AND status = 'paid' AND date(closed_at) = date('now')`
        )
        .get(tenantId) as { total: number }
    ).total;

    const openTabValue = (
      db
        .prepare(
          `SELECT COALESCE(SUM(total_amount), 0) as total
           FROM table_sessions
           WHERE tenant_id = ? AND status IN ('open', 'awaiting_settlement')`
        )
        .get(tenantId) as { total: number }
    ).total;

    const activeTables = (
      db
        .prepare(
          `SELECT COUNT(*) as count
           FROM table_sessions
           WHERE tenant_id = ? AND status IN ('open', 'awaiting_settlement')`
        )
        .get(tenantId) as { count: number }
    ).count;

    const totalTables = (
      db
        .prepare('SELECT COUNT(*) as count FROM tables WHERE tenant_id = ? AND is_active = 1')
        .get(tenantId) as { count: number }
    ).count;

    const totalOrders = (
      db
        .prepare(
          `SELECT COUNT(*) as count FROM orders
           WHERE tenant_id = ? AND status != 'cancelled' AND date(created_at) = date('now')`
        )
        .get(tenantId) as { count: number }
    ).count;

    const pendingOrders = (
      db
        .prepare(
          `SELECT COUNT(*) as count FROM orders
           WHERE tenant_id = ? AND status IN ('pending', 'accepted', 'preparing', 'ready')`
        )
        .get(tenantId) as { count: number }
    ).count;

    const topItems = db
      .prepare(
        `SELECT oi.item_name_snapshot as name,
                SUM(oi.quantity) as qty_sold,
                SUM(oi.quantity * oi.unit_price_snapshot) as revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.tenant_id = ? AND o.status != 'cancelled'
         GROUP BY oi.item_name_snapshot
         ORDER BY revenue DESC
         LIMIT 6`
      )
      .all(tenantId);

    const recentOrders = db
      .prepare(
        `SELECT o.id, o.status, o.total, o.created_at, tb.number as table_number
         FROM orders o
         JOIN table_sessions s ON s.id = o.session_id
         JOIN tables tb ON tb.id = s.table_id
         WHERE o.tenant_id = ?
         ORDER BY o.id DESC
         LIMIT 8`
      )
      .all(tenantId);

    res.json({
      today_sales: Math.round(Number(todaySales) * 100) / 100,
      open_tab_value: Math.round(Number(openTabValue) * 100) / 100,
      active_tables: activeTables,
      total_tables: totalTables,
      total_orders: totalOrders,
      pending_orders: pendingOrders,
      top_items: topItems,
      recent_orders: recentOrders,
    });
  }
);

app.get('/api/owner/menu', authGuard, requireRoles('bar_owner'), (req: AuthenticatedRequest, res) => {
  const tenantId = req.authUser!.tenant_id!;
  const categories = db
    .prepare('SELECT id, name, sort_order FROM menu_categories WHERE tenant_id = ? ORDER BY sort_order ASC, id ASC')
    .all(tenantId);
  const items = db
    .prepare(
      'SELECT id, category_id, name, description, price, image_url, is_available, is_veg FROM menu_items WHERE tenant_id = ? ORDER BY id ASC'
    )
    .all(tenantId) as Array<Record<string, unknown>>;

  res.json({
    categories,
    items: items.map((it) => ({
      ...it,
      is_available: Boolean(it.is_available),
      is_veg: Boolean(it.is_veg),
    })),
  });
});

app.post(
  '/api/owner/categories',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const name = String(req.body.name ?? '').trim();
    if (!name || name.length > 60) {
      res.status(400).json({ detail: 'Category name is required (max 60 characters)' });
      return;
    }
    const tenantId = req.authUser!.tenant_id!;
    const maxOrder = (
      db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM menu_categories WHERE tenant_id = ?').get(tenantId) as {
        m: number;
      }
    ).m;
    const info = db
      .prepare('INSERT INTO menu_categories (tenant_id, name, sort_order) VALUES (?, ?, ?)')
      .run(tenantId, name, maxOrder + 1);
    res.status(201).json({ id: Number(info.lastInsertRowid), name, sort_order: maxOrder + 1 });
  }
);

app.delete(
  '/api/owner/categories/:id',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM menu_categories WHERE id = ? AND tenant_id = ?')
      .run(id, req.authUser!.tenant_id!);
    if (info.changes === 0) {
      res.status(404).json({ detail: 'Category not found' });
      return;
    }
    res.json({ message: 'Category removed' });
  }
);

app.post(
  '/api/owner/items',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const categoryId = Number(req.body.category_id);
    const name = String(req.body.name ?? '').trim();
    const description = String(req.body.description ?? '').trim().slice(0, 300);
    const price = Number(req.body.price);
    const isVeg = req.body.is_veg !== false ? 1 : 0;

    if (!name || !Number.isFinite(price) || price < 0) {
      res.status(400).json({ detail: 'Valid item name and non-negative price are required' });
      return;
    }

    const category = db
      .prepare('SELECT id FROM menu_categories WHERE id = ? AND tenant_id = ?')
      .get(categoryId, tenantId);
    if (!category) {
      res.status(400).json({ detail: 'Invalid menu category' });
      return;
    }

    const info = db
      .prepare(
        'INSERT INTO menu_items (tenant_id, category_id, name, description, price, is_available, is_veg) VALUES (?, ?, ?, ?, ?, 1, ?)'
      )
      .run(tenantId, categoryId, name, description, Math.round(price * 100) / 100, isVeg);

    res.status(201).json({ id: Number(info.lastInsertRowid), message: 'Menu item created' });
  }
);

app.put(
  '/api/owner/items/:id',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const id = Number(req.params.id);

    const existing = db
      .prepare('SELECT * FROM menu_items WHERE id = ? AND tenant_id = ?')
      .get(id, tenantId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ detail: 'Menu item not found' });
      return;
    }

    const name = req.body.name !== undefined ? String(req.body.name).trim() : String(existing.name);
    const description =
      req.body.description !== undefined ? String(req.body.description).trim() : String(existing.description);
    const price = req.body.price !== undefined ? Number(req.body.price) : Number(existing.price);
    const categoryId =
      req.body.category_id !== undefined ? Number(req.body.category_id) : Number(existing.category_id);
    const isAvailable =
      req.body.is_available !== undefined ? (req.body.is_available ? 1 : 0) : Number(existing.is_available);
    const isVeg = req.body.is_veg !== undefined ? (req.body.is_veg ? 1 : 0) : Number(existing.is_veg);

    if (!name || !Number.isFinite(price) || price < 0) {
      res.status(400).json({ detail: 'Invalid item fields' });
      return;
    }

    const validCategory = db
      .prepare('SELECT id FROM menu_categories WHERE id = ? AND tenant_id = ?')
      .get(categoryId, tenantId);
    if (!validCategory) {
      res.status(400).json({ detail: 'Invalid menu category' });
      return;
    }

    db.prepare(
      `UPDATE menu_items
       SET category_id = ?, name = ?, description = ?, price = ?, is_available = ?, is_veg = ?
       WHERE id = ? AND tenant_id = ?`
    ).run(categoryId, name, description, Math.round(price * 100) / 100, isAvailable, isVeg, id, tenantId);

    res.json({ message: 'Menu item updated' });
  }
);

app.delete(
  '/api/owner/items/:id',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const info = db
      .prepare('DELETE FROM menu_items WHERE id = ? AND tenant_id = ?')
      .run(Number(req.params.id), req.authUser!.tenant_id!);
    if (info.changes === 0) {
      res.status(404).json({ detail: 'Menu item not found' });
      return;
    }
    res.json({ message: 'Menu item deleted' });
  }
);

app.get('/api/owner/tables', authGuard, requireRoles('bar_owner'), (req: AuthenticatedRequest, res) => {
  const tenantId = req.authUser!.tenant_id!;
  const tenant = db.prepare('SELECT slug FROM tenants WHERE id = ?').get(tenantId) as { slug: string };
  const tables = db
    .prepare(
      `SELECT tb.id, tb.number, tb.label, tb.seats, tb.qr_token, tb.is_active,
              (SELECT s.status FROM table_sessions s WHERE s.table_id = tb.id AND s.status IN ('open', 'awaiting_settlement') ORDER BY s.id DESC LIMIT 1) as active_status,
              (SELECT s.total_amount FROM table_sessions s WHERE s.table_id = tb.id AND s.status IN ('open', 'awaiting_settlement') ORDER BY s.id DESC LIMIT 1) as active_total
       FROM tables tb
       WHERE tb.tenant_id = ?
       ORDER BY tb.number ASC`
    )
    .all(tenantId) as Array<Record<string, unknown>>;

  res.json({
    tenant_slug: tenant.slug,
    tables: tables.map((t) => ({ ...t, is_active: Boolean(t.is_active) })),
  });
});

app.post(
  '/api/owner/tables',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const sub = getTenantSubscription(tenantId)!;
    const count = (
      db.prepare('SELECT COUNT(*) as count FROM tables WHERE tenant_id = ?').get(tenantId) as {
        count: number;
      }
    ).count;

    if (count >= sub.max_tables) {
      res.status(402).json({
        detail: `Your ${sub.plan_name} plan allows up to ${sub.max_tables} tables. Upgrade your monthly plan in Billing to add more.`,
      });
      return;
    }

    const number = String(req.body.number ?? '').trim();
    const label = String(req.body.label ?? 'Main Floor').trim().slice(0, 60);
    const seats = Math.max(1, Math.min(24, Math.floor(Number(req.body.seats) || 4)));

    if (!number || number.length > 16) {
      res.status(400).json({ detail: 'Table number is required' });
      return;
    }

    const qrToken = `tbl_${tenantId}_${formatSlug(number)}_${crypto.randomBytes(6).toString('hex')}`;
    try {
      const info = db
        .prepare('INSERT INTO tables (tenant_id, number, label, seats, qr_token, is_active) VALUES (?, ?, ?, ?, ?, 1)')
        .run(tenantId, number, label, seats, qrToken);
      res.status(201).json({ id: Number(info.lastInsertRowid), number, label, seats, qr_token: qrToken });
    } catch {
      res.status(409).json({ detail: `Table ${number} already exists` });
    }
  }
);

app.delete(
  '/api/owner/tables/:id',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const tenantId = req.authUser!.tenant_id!;
    const openSession = db
      .prepare(
        "SELECT id FROM table_sessions WHERE table_id = ? AND tenant_id = ? AND status IN ('open', 'awaiting_settlement')"
      )
      .get(id, tenantId);
    if (openSession) {
      res.status(400).json({ detail: 'Settle the active bill on this table before removing it' });
      return;
    }
    const info = db.prepare('DELETE FROM tables WHERE id = ? AND tenant_id = ?').run(id, tenantId);
    if (info.changes === 0) {
      res.status(404).json({ detail: 'Table not found' });
      return;
    }
    res.json({ message: 'Table deleted' });
  }
);

app.get('/api/owner/staff', authGuard, requireRoles('bar_owner'), (req: AuthenticatedRequest, res) => {
  const staff = db
    .prepare(
      `SELECT id, name, email, role, is_active, created_at
       FROM users
       WHERE tenant_id = ?
       ORDER BY CASE role WHEN 'bar_owner' THEN 0 WHEN 'cashier' THEN 1 ELSE 2 END, id ASC`
    )
    .all(req.authUser!.tenant_id!) as Array<Record<string, unknown>>;

  res.json(staff.map((u) => ({ ...u, is_active: Boolean(u.is_active) })));
});

app.post(
  '/api/owner/staff',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = req.authUser!.tenant_id!;
    const sub = getTenantSubscription(tenantId)!;
    const staffCount = (
      db
        .prepare("SELECT COUNT(*) as count FROM users WHERE tenant_id = ? AND role != 'bar_owner'")
        .get(tenantId) as { count: number }
    ).count;

    if (staffCount >= sub.max_staff) {
      res.status(402).json({
        detail: `Your ${sub.plan_name} plan supports up to ${sub.max_staff} staff accounts. Upgrade in Billing to add more.`,
      });
      return;
    }

    const name = String(req.body.name ?? '').trim();
    const email = String(req.body.email ?? '').trim().toLowerCase();
    const password = String(req.body.password ?? '');
    const role = String(req.body.role ?? 'waiter');

    if (!name || !email.includes('@') || password.length < 8) {
      res.status(400).json({ detail: 'Name, valid email, and password (min 8 chars) are required' });
      return;
    }
    if (role !== 'waiter' && role !== 'cashier') {
      res.status(400).json({ detail: 'Role must be waiter or cashier' });
      return;
    }

    try {
      const info = db
        .prepare(
          'INSERT INTO users (tenant_id, name, email, hashed_password, role, is_active, token_version) VALUES (?, ?, ?, ?, ?, 1, 1)'
        )
        .run(tenantId, name, email, hashPassword(password), role);

      logAudit(tenantId, req.authUser!.email, req.authUser!.role, 'staff_created', `Added ${role} account ${email}`);
      res.status(201).json({ id: Number(info.lastInsertRowid), name, email, role, is_active: true });
    } catch {
      res.status(409).json({ detail: 'An account with this email already exists' });
    }
  }
);

app.put(
  '/api/owner/staff/:id/status',
  authGuard,
  requireActiveSubscription,
  requireRoles('bar_owner'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (id === req.authUser!.user_id) {
      res.status(400).json({ detail: 'You cannot deactivate your own owner account' });
      return;
    }
    const target = db
      .prepare('SELECT id, email, is_active FROM users WHERE id = ? AND tenant_id = ?')
      .get(id, req.authUser!.tenant_id!) as { id: number; email: string; is_active: number } | undefined;

    if (!target) {
      res.status(404).json({ detail: 'Staff member not found' });
      return;
    }
    const next = target.is_active ? 0 : 1;
    db.prepare('UPDATE users SET is_active = ?, token_version = token_version + 1 WHERE id = ?').run(
      next,
      target.id
    );
    logAudit(
      req.authUser!.tenant_id,
      req.authUser!.email,
      req.authUser!.role,
      next ? 'staff_reactivated' : 'staff_deactivated',
      `Updated status for ${target.email}`
    );
    res.json({ is_active: Boolean(next) });
  }
);

// ============================================================================
// PLATFORM SUPER ADMIN ROUTES (SUBSCRIPTIONS, MRR, TENANTS, AUDIT LOGS)
// ============================================================================
app.get('/api/admin/bars', authGuard, requireRoles('super_admin'), (_req, res) => {
  const bars = db
    .prepare(
      `SELECT t.id, t.name, t.slug, t.cuisine_type, t.is_active, t.created_at,
              (SELECT u.email FROM users u WHERE u.tenant_id = t.id AND u.role = 'bar_owner' LIMIT 1) as owner_email,
              (SELECT COUNT(*) FROM tables tb WHERE tb.tenant_id = t.id) as table_count,
              (SELECT COUNT(*) FROM table_sessions s WHERE s.tenant_id = t.id AND s.status IN ('open', 'awaiting_settlement')) as active_sessions,
              (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = t.id AND o.status != 'cancelled') as total_orders,
              (SELECT COALESCE(SUM(s.total_amount), 0) FROM table_sessions s WHERE s.tenant_id = t.id AND s.status = 'paid') as total_revenue,
              (SELECT tb.qr_token FROM tables tb WHERE tb.tenant_id = t.id ORDER BY tb.id ASC LIMIT 1) as sample_qr_token
       FROM tenants t
       ORDER BY t.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  res.json(
    bars.map((b) => ({
      ...b,
      is_active: Boolean(b.is_active),
      subscription: getTenantSubscription(Number(b.id)),
    }))
  );
});

app.post('/api/admin/bars', authGuard, requireRoles('super_admin'), (req: AuthenticatedRequest, res) => {
  const name = String(req.body.name ?? '').trim();
  const slug = formatSlug(String(req.body.slug || name));
  const cuisineType = String(req.body.cuisine_type ?? 'Fine Dining & Bar').trim().slice(0, 80);
  const ownerName = String(req.body.owner_name ?? 'Venue Owner').trim();
  const ownerEmail = String(req.body.owner_email ?? '').trim().toLowerCase();
  const ownerPassword = String(req.body.owner_password ?? '');
  const planCode = String(req.body.plan_code ?? 'starter').toLowerCase();

  if (!name || !slug || !ownerEmail.includes('@') || ownerPassword.length < 8) {
    res.status(400).json({ detail: 'Venue name, owner email, and password (min 8 chars) are required' });
    return;
  }

  const plan = db
    .prepare('SELECT id, code, name, monthly_price_inr FROM subscription_plans WHERE code = ?')
    .get(planCode) as
    | { id: number; code: string; name: string; monthly_price_inr: number }
    | undefined;

  if (!plan) {
    res.status(400).json({ detail: 'Invalid subscription plan selected' });
    return;
  }

  db.exec('BEGIN');
  try {
    const tInfo = db
      .prepare('INSERT INTO tenants (name, slug, cuisine_type, is_active) VALUES (?, ?, ?, 1)')
      .run(name, slug, cuisineType);
    const tenantId = Number(tInfo.lastInsertRowid);

    db.prepare(
      "INSERT INTO users (tenant_id, name, email, hashed_password, role, is_active, token_version) VALUES (?, ?, ?, ?, 'bar_owner', 1, 1)"
    ).run(tenantId, ownerName, ownerEmail, hashPassword(ownerPassword));

    const subInfo = db
      .prepare(
        "INSERT INTO subscriptions (tenant_id, plan_id, status, current_period_start, current_period_end, auto_renew) VALUES (?, ?, 'active', datetime('now'), datetime('now', '+30 days'), 1)"
      )
      .run(tenantId, plan.id);

    db.prepare(
      "INSERT INTO subscription_invoices (tenant_id, subscription_id, plan_code, plan_name, amount_inr, status, billing_period_start, billing_period_end, gateway_order_id, gateway_payment_id, paid_at) VALUES (?, ?, ?, ?, ?, 'paid', datetime('now'), datetime('now', '+30 days'), ?, ?, datetime('now'))"
    ).run(
      tenantId,
      Number(subInfo.lastInsertRowid),
      plan.code,
      plan.name,
      plan.monthly_price_inr,
      `sub_onboard_${tenantId}_${Date.now()}`,
      `pay_onboard_${tenantId}_${Date.now()}`
    );

    db.prepare(
      `INSERT INTO payment_profiles
       (scope, tenant_id, display_name, upi_id, bank_account_holder, bank_name, bank_account_number, bank_ifsc, payment_link_url, accept_cash, instructions)
       VALUES ('tenant', ?, ?, '', '', '', '', '', '', 1, 'Configure your UPI ID, bank account, or payment link in Payment Receiving to accept digital guest payments.')`
    ).run(tenantId, name);

    const qrToken = `${slug}_t1_${crypto.randomBytes(6).toString('hex')}`;
    db.prepare(
      "INSERT INTO tables (tenant_id, number, label, seats, qr_token, is_active) VALUES (?, '01', 'Main Dining', 4, ?, 1)"
    ).run(tenantId, qrToken);

    const catDrinks = Number(
      db.prepare("INSERT INTO menu_categories (tenant_id, name, sort_order) VALUES (?, 'Signature Drinks', 1)").run(tenantId)
        .lastInsertRowid
    );
    const catFood = Number(
      db.prepare("INSERT INTO menu_categories (tenant_id, name, sort_order) VALUES (?, 'Mains', 2)").run(tenantId)
        .lastInsertRowid
    );
    db.prepare(
      "INSERT INTO menu_items (tenant_id, category_id, name, description, price, is_available, is_veg) VALUES (?, ?, 'Reserve Negroni', 'Botanical gin, aged vermouth, bitter aperitivo over clear ice.', 480, 1, 1)"
    ).run(tenantId, catDrinks);
    db.prepare(
      "INSERT INTO menu_items (tenant_id, category_id, name, description, price, is_available, is_veg) VALUES (?, ?, 'Wild Mushroom Risotto', 'Acquerello rice, porcini reduction, shaved truffle pecorino.', 560, 1, 1)"
    ).run(tenantId, catFood);

    db.exec('COMMIT');
    logAudit(
      tenantId,
      req.authUser!.email,
      'super_admin',
      'venue_onboarded',
      `Onboarded ${name} (${slug}) on ${plan.name} plan`
    );
    res.status(201).json({ id: tenantId, name, slug, qr_token: qrToken });
  } catch (err) {
    db.exec('ROLLBACK');
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ detail: 'Venue slug or owner email already exists' });
      return;
    }
    console.error('Create tenant error:', err);
    res.status(500).json({ detail: 'Could not onboard venue' });
  }
});

app.put(
  '/api/admin/bars/:tenantId/status',
  authGuard,
  requireRoles('super_admin'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = Number(req.params.tenantId);
    const bar = db.prepare('SELECT id, name, is_active FROM tenants WHERE id = ?').get(tenantId) as
      | { id: number; name: string; is_active: number }
      | undefined;

    if (!bar) {
      res.status(404).json({ detail: 'Venue not found' });
      return;
    }

    const nextActive = bar.is_active ? 0 : 1;
    db.prepare('UPDATE tenants SET is_active = ? WHERE id = ?').run(nextActive, tenantId);
    logAudit(
      tenantId,
      req.authUser!.email,
      'super_admin',
      nextActive ? 'venue_activated' : 'venue_suspended',
      `${nextActive ? 'Activated' : 'Suspended'} venue ${bar.name}`
    );
    res.json({ message: 'Status updated', is_active: Boolean(nextActive) });
  }
);

app.put(
  '/api/admin/bars/:tenantId/subscription',
  authGuard,
  requireRoles('super_admin'),
  (req: AuthenticatedRequest, res) => {
    const tenantId = Number(req.params.tenantId);
    const action = String(req.body.action ?? '');
    const planCode = req.body.plan_code ? String(req.body.plan_code).toLowerCase() : null;

    const sub = db.prepare('SELECT id, plan_id FROM subscriptions WHERE tenant_id = ?').get(tenantId) as
      | { id: number; plan_id: number }
      | undefined;

    if (!sub) {
      res.status(404).json({ detail: 'Venue subscription not found' });
      return;
    }

    let nextPlanId = sub.plan_id;
    if (planCode) {
      const plan = db.prepare('SELECT id FROM subscription_plans WHERE code = ?').get(planCode) as
        | { id: number }
        | undefined;
      if (!plan) {
        res.status(400).json({ detail: 'Invalid plan code' });
        return;
      }
      nextPlanId = plan.id;
    }

    if (action === 'expire') {
      db.prepare(
        "UPDATE subscriptions SET status = 'expired', current_period_end = datetime('now', '-1 day'), updated_at = datetime('now') WHERE id = ?"
      ).run(sub.id);
      logAudit(tenantId, req.authUser!.email, 'super_admin', 'subscription_expired', 'Marked subscription expired');
    } else if (action === 'extend') {
      db.prepare(
        "UPDATE subscriptions SET plan_id = ?, status = 'active', current_period_start = datetime('now'), current_period_end = datetime('now', '+30 days'), updated_at = datetime('now') WHERE id = ?"
      ).run(nextPlanId, sub.id);
      logAudit(tenantId, req.authUser!.email, 'super_admin', 'subscription_extended', 'Extended active subscription by 30 days');
    } else {
      res.status(400).json({ detail: 'Unsupported subscription action' });
      return;
    }

    res.json({ subscription: getTenantSubscription(tenantId) });
  }
);

app.get('/api/admin/audit-logs', authGuard, requireRoles('super_admin'), (_req, res) => {
  const logs = db
    .prepare(
      `SELECT a.id, a.actor_email, a.actor_role, a.action, a.detail, a.created_at,
              t.name as tenant_name
       FROM audit_logs a
       LEFT JOIN tenants t ON t.id = a.tenant_id
       ORDER BY a.id DESC LIMIT 60`
    )
    .all();
  res.json(logs);
});

app.get('/api/admin/payment-settings', authGuard, requireRoles('super_admin'), (_req, res) => {
  res.json(getPaymentProfile('platform', null));
});

app.put(
  '/api/admin/payment-settings',
  authGuard,
  requireRoles('super_admin'),
  (req: AuthenticatedRequest, res) => {
    const parsed = sanitizePaymentProfileInput(req.body || {}, false);
    if (!parsed.ok) {
      res.status(400).json({ detail: parsed.detail });
      return;
    }

    const updated = upsertPaymentProfile('platform', null, parsed.data);
    logAudit(
      null,
      req.authUser!.email,
      'super_admin',
      'platform_payment_settings_updated',
      `Updated platform subscription receiving options (UPI: ${updated.upi_id ? 'configured' : 'none'}, Bank: ${updated.bank_account_number ? 'configured' : 'none'}, Link: ${updated.payment_link_url ? 'configured' : 'none'})`
    );
    res.json(updated);
  }
);

app.get('/api/admin/invoices', authGuard, requireRoles('super_admin'), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT inv.id, inv.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
              inv.plan_code, inv.plan_name, inv.amount_inr, inv.status,
              inv.billing_period_start, inv.billing_period_end,
              inv.gateway_order_id, inv.gateway_payment_id, inv.payer_reference, inv.payment_method,
              inv.paid_at, inv.created_at
       FROM subscription_invoices inv
       JOIN tenants t ON t.id = inv.tenant_id
       ORDER BY CASE WHEN inv.status = 'pending' AND inv.payer_reference != '' THEN 0 WHEN inv.status = 'pending' THEN 1 ELSE 2 END, inv.id DESC
       LIMIT 50`
    )
    .all();
  res.json(rows);
});

app.post(
  '/api/admin/invoices/:invoiceId/review',
  authGuard,
  requireRoles('super_admin'),
  (req: AuthenticatedRequest, res) => {
    const invoiceId = Number(req.params.invoiceId);
    const action = String(req.body.action ?? '').toLowerCase();

    if (action !== 'approve' && action !== 'reject') {
      res.status(400).json({ detail: 'Action must be approve or reject' });
      return;
    }

    const invoice = db
      .prepare(
        `SELECT inv.id, inv.tenant_id, inv.subscription_id, inv.plan_code, inv.plan_name, inv.amount_inr,
                inv.status, inv.payer_reference, t.name as tenant_name
         FROM subscription_invoices inv
         JOIN tenants t ON t.id = inv.tenant_id
         WHERE inv.id = ?`
      )
      .get(invoiceId) as
      | {
          id: number;
          tenant_id: number;
          subscription_id: number;
          plan_code: string;
          plan_name: string;
          amount_inr: number;
          status: string;
          payer_reference: string;
          tenant_name: string;
        }
      | undefined;

    if (!invoice) {
      res.status(404).json({ detail: 'Subscription invoice not found' });
      return;
    }
    if (invoice.status === 'paid') {
      res.status(400).json({ detail: 'Invoice is already approved and paid' });
      return;
    }

    if (action === 'reject') {
      db.prepare("UPDATE subscription_invoices SET status = 'failed' WHERE id = ?").run(invoice.id);
      logAudit(
        invoice.tenant_id,
        req.authUser!.email,
        'super_admin',
        'subscription_payment_rejected',
        `Rejected reference ${invoice.payer_reference || '(none)'} for ${invoice.tenant_name}`
      );
      res.json({ message: `Invoice #${invoice.id} marked failed.` });
      return;
    }

    const plan = db
      .prepare('SELECT id FROM subscription_plans WHERE code = ?')
      .get(invoice.plan_code) as { id: number } | undefined;

    if (!plan) {
      res.status(400).json({ detail: 'Associated subscription plan not found' });
      return;
    }

    const verifiedRef = invoice.payer_reference || `admin_verified_${invoice.id}_${Date.now()}`;
    db.exec('BEGIN');
    try {
      db.prepare(
        "UPDATE subscription_invoices SET status = 'paid', gateway_payment_id = ?, paid_at = datetime('now') WHERE id = ?"
      ).run(verifiedRef, invoice.id);

      db.prepare(
        `UPDATE subscriptions
         SET plan_id = ?, status = 'active', current_period_start = datetime('now'),
             current_period_end = datetime('now', '+30 days'), auto_renew = 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(plan.id, invoice.subscription_id);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Approve invoice error:', err);
      res.status(500).json({ detail: 'Failed to approve subscription payment' });
      return;
    }

    logAudit(
      invoice.tenant_id,
      req.authUser!.email,
      'super_admin',
      'subscription_payment_approved',
      `Approved ${invoice.plan_name} (₹${invoice.amount_inr}, Ref: ${verifiedRef}) for ${invoice.tenant_name}`
    );

    res.json({
      message: `Approved payment for ${invoice.tenant_name} — ${invoice.plan_name} active for 30 days.`,
    });
  }
);

// Reject unknown /api routes cleanly with JSON 404 before SPA fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ detail: 'API endpoint not found' });
});

// ============================================================================
// VITE / STATIC SPA SERVING
// ============================================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vespera server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Vespera server:', err);
  process.exit(1);
});
