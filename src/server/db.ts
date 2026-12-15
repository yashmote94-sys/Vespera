import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { hashPassword } from './auth.ts';

const dbPath = path.resolve(process.cwd(), process.env.DATABASE_PATH || 'tabletap.db');

export const db = new DatabaseSync(dbPath);

export interface TenantSubscriptionInfo {
  id: number;
  tenant_id: number;
  plan_id: number;
  plan_code: string;
  plan_name: string;
  plan_tagline: string;
  monthly_price_inr: number;
  max_tables: number;
  max_staff: number;
  features: string[];
  status: 'active' | 'trialing' | 'past_due' | 'expired' | 'cancelled';
  current_period_start: string;
  current_period_end: string;
  auto_renew: boolean;
  is_entitled: boolean;
  days_remaining: number;
}

export function initDatabase(): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      cuisine_type TEXT NOT NULL DEFAULT 'Fine Dining & Craft Bar',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      hashed_password TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'bar_owner', 'cashier', 'waiter')),
      is_active INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      number TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Main Floor',
      seats INTEGER NOT NULL DEFAULT 4,
      qr_token TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(tenant_id, number)
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      category_id INTEGER NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL CHECK (price >= 0),
      image_url TEXT,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_veg INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS table_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'awaiting_settlement', 'paid', 'closed')),
      opened_at TEXT NOT NULL DEFAULT (datetime('now')),
      closed_at TEXT,
      total_amount REAL NOT NULL DEFAULT 0,
      payment_request_method TEXT
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      session_id INTEGER NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      total REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
      item_name_snapshot TEXT NOT NULL,
      unit_price_snapshot REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      session_id INTEGER NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      method TEXT NOT NULL CHECK (method IN ('cash', 'online')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
      gateway_order_id TEXT UNIQUE,
      gateway_payment_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      monthly_price_inr REAL NOT NULL,
      max_tables INTEGER NOT NULL,
      max_staff INTEGER NOT NULL,
      features_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
      plan_id INTEGER NOT NULL REFERENCES subscription_plans(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'expired', 'cancelled')),
      current_period_start TEXT NOT NULL DEFAULT (datetime('now')),
      current_period_end TEXT NOT NULL DEFAULT (datetime('now', '+30 days')),
      auto_renew INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscription_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      amount_inr REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
      billing_period_start TEXT NOT NULL,
      billing_period_end TEXT NOT NULL,
      gateway_order_id TEXT UNIQUE,
      gateway_payment_id TEXT UNIQUE,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope TEXT NOT NULL CHECK (scope IN ('platform', 'tenant')),
      tenant_id INTEGER REFERENCES tenants(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL DEFAULT '',
      upi_id TEXT NOT NULL DEFAULT '',
      bank_account_holder TEXT NOT NULL DEFAULT '',
      bank_name TEXT NOT NULL DEFAULT '',
      bank_account_number TEXT NOT NULL DEFAULT '',
      bank_ifsc TEXT NOT NULL DEFAULT '',
      payment_link_url TEXT NOT NULL DEFAULT '',
      accept_cash INTEGER NOT NULL DEFAULT 1,
      instructions TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_profiles_platform
      ON payment_profiles(scope) WHERE scope = 'platform';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_profiles_tenant
      ON payment_profiles(tenant_id) WHERE scope = 'tenant' AND tenant_id IS NOT NULL;
  `);

  runSafeMigrations();
  seedPlans();
  seedIfEmpty();
  ensureSubscriptionsAndMedia();
  ensurePaymentProfiles();
}

function runSafeMigrations(): void {
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
  }

  const paymentCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
  if (!paymentCols.some((c) => c.name === 'payer_reference')) {
    db.exec("ALTER TABLE payments ADD COLUMN payer_reference TEXT NOT NULL DEFAULT ''");
  }

  const invoiceCols = db
    .prepare('PRAGMA table_info(subscription_invoices)')
    .all() as Array<{ name: string }>;
  if (!invoiceCols.some((c) => c.name === 'payer_reference')) {
    db.exec("ALTER TABLE subscription_invoices ADD COLUMN payer_reference TEXT NOT NULL DEFAULT ''");
  }
  if (!invoiceCols.some((c) => c.name === 'payment_method')) {
    db.exec("ALTER TABLE subscription_invoices ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'upi'");
  }
}

function seedPlans(): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM subscription_plans').get() as {
    count: number;
  };
  if (existing.count > 0) return;

  const insertPlan = db.prepare(
    'INSERT INTO subscription_plans (code, name, tagline, monthly_price_inr, max_tables, max_staff, features_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );

  insertPlan.run(
    'starter',
    'Starter',
    'For boutique bars & cafes',
    1499,
    10,
    5,
    JSON.stringify([
      'Up to 10 QR-enabled dining tables',
      'Up to 5 Waiter & Cashier accounts',
      'Live kitchen service queue & cash settlement',
      'Online Razorpay guest checkout',
    ])
  );

  insertPlan.run(
    'growth',
    'Growth',
    'For high-volume restaurants & lounges',
    3499,
    35,
    20,
    JSON.stringify([
      'Up to 35 QR-enabled dining tables',
      'Up to 20 Waiter & Cashier accounts',
      'Daily revenue & top-dish analytics',
      'High-resolution printable QR table kits',
      'Security & billing audit log',
    ])
  );

  insertPlan.run(
    'signature',
    'Signature',
    'For flagship multi-floor venues',
    6999,
    999,
    999,
    JSON.stringify([
      'Unlimited dining tables & zones',
      'Unlimited segregated staff accounts',
      'Full financial ledger & invoice exports',
      'Priority onboarding & venue concierge',
      'Complete security audit history',
    ])
  );
}

function seedIfEmpty(): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM tenants').get() as { count: number };
  if (existing.count > 0) return;

  const insertTenant = db.prepare(
    'INSERT INTO tenants (name, slug, cuisine_type, is_active) VALUES (?, ?, ?, 1)'
  );
  const rustyInfo = insertTenant.run('The Rusty Anchor', 'rusty-anchor', 'Craft Gastropub & Cocktail Lounge');
  const tenantId = Number(rustyInfo.lastInsertRowid);

  const cedarInfo = insertTenant.run('Cedar & Ember Kitchen', 'cedar-ember', 'Wood-Fired Fine Dining');
  const cedarId = Number(cedarInfo.lastInsertRowid);

  const insertUser = db.prepare(
    'INSERT INTO users (tenant_id, name, email, hashed_password, role, is_active, token_version) VALUES (?, ?, ?, ?, ?, 1, 1)'
  );

  const demoPasswordHash = hashPassword('password123');
  insertUser.run(null, 'Platform Admin', 'super@tabletap.com', demoPasswordHash, 'super_admin');
  insertUser.run(tenantId, 'Rohan Mehta', 'admin@rusty.com', demoPasswordHash, 'bar_owner');
  insertUser.run(tenantId, 'Priya Nair', 'cashier@rusty.com', demoPasswordHash, 'cashier');
  insertUser.run(tenantId, 'Kabir Sharma', 'waiter@rusty.com', demoPasswordHash, 'waiter');
  insertUser.run(cedarId, 'Ananya Kulkarni', 'owner@cedarember.com', demoPasswordHash, 'bar_owner');

  const insertTable = db.prepare(
    'INSERT INTO tables (tenant_id, number, label, seats, qr_token, is_active) VALUES (?, ?, ?, ?, ?, 1)'
  );
  insertTable.run(tenantId, '10', 'Patio Lounge', 4, 'table_10_secret_xyz');
  const table4Info = insertTable.run(tenantId, '04', 'Main Bar', 2, 'table_04_bar_main');
  const table4Id = Number(table4Info.lastInsertRowid);
  const table12Info = insertTable.run(tenantId, '12', 'Corner Booth', 6, 'table_12_booth_vip');
  const table12Id = Number(table12Info.lastInsertRowid);
  insertTable.run(cedarId, '01', 'Terrace', 4, 'cedar_table_01_qr');

  const insertCategory = db.prepare(
    'INSERT INTO menu_categories (tenant_id, name, sort_order) VALUES (?, ?, ?)'
  );
  const drinksId = Number(insertCategory.run(tenantId, 'Signature Drinks', 1).lastInsertRowid);
  const foodId = Number(insertCategory.run(tenantId, 'Mains', 2).lastInsertRowid);
  const platesId = Number(insertCategory.run(tenantId, 'Small Plates', 3).lastInsertRowid);

  const cedarFoodId = Number(insertCategory.run(cedarId, 'Wood-Fired Mains', 1).lastInsertRowid);

  const insertItem = db.prepare(
    'INSERT INTO menu_items (tenant_id, category_id, name, description, price, image_url, is_available, is_veg) VALUES (?, ?, ?, ?, ?, ?, 1, ?)'
  );
  const ipaId = Number(
    insertItem.run(
      tenantId,
      drinksId,
      'Craft IPA',
      'Small-batch West Coast IPA with pine aromatics, bright citrus peel, and crisp bitter finish.',
      350,
      '/src/assets/images/menu_craft_ipa_1797343865162.jpg',
      1
    ).lastInsertRowid
  );
  const cocktailId = Number(
    insertItem.run(
      tenantId,
      drinksId,
      'Old Fashioned',
      'Small-batch Kentucky bourbon stirred over hand-carved crystal ice with aromatic bitters and expressed orange peel.',
      450,
      '/src/assets/images/menu_old_fashioned_1797343866150.jpg',
      1
    ).lastInsertRowid
  );
  insertItem.run(
    tenantId,
    drinksId,
    'Smoked Ginger Mule',
    'House-pressed ginger cordial, fresh lime, and torched rosemary served in hammered matte bronze.',
    380,
    '/src/assets/images/menu_ginger_mule_1797345708850.jpg',
    1
  );
  const friesId = Number(
    insertItem.run(
      tenantId,
      foodId,
      'Loaded Truffle Fries',
      'Triple-cooked hand-cut potatoes tossed in white truffle oil, 24-month aged parmesan, and roasted garlic aioli.',
      250,
      '/src/assets/images/menu_truffle_fries_1797343867173.jpg',
      1
    ).lastInsertRowid
  );
  const burgerId = Number(
    insertItem.run(
      tenantId,
      foodId,
      'Smash Burger',
      'Double seared dry-aged patties, melted sharp cheddar, caramelized shallots, house pickles, toasted brioche.',
      400,
      '/src/assets/images/menu_smash_burger_1797343868455.jpg',
      0
    ).lastInsertRowid
  );
  insertItem.run(
    tenantId,
    platesId,
    'Charred Halloumi Skewers',
    'Flame-grilled Cypriot halloumi glazed with wildflower honey, Tellicherry black pepper, and micro herbs.',
    340,
    '/src/assets/images/menu_halloumi_skewers_1797345708866.jpg',
    1
  );

  insertItem.run(
    cedarId,
    cedarFoodId,
    'Charcoal Margherita Flatbread',
    'San Marzano tomatoes, fior di latte, torn basil, cold-pressed olive oil.',
    420,
    null,
    1
  );

  // Active table session on Table 04
  const session4 = db
    .prepare("INSERT INTO table_sessions (tenant_id, table_id, status, total_amount) VALUES (?, ?, 'open', 1050)")
    .run(tenantId, table4Id);
  const session4Id = Number(session4.lastInsertRowid);

  const order1 = db
    .prepare(
      "INSERT INTO orders (tenant_id, session_id, status, notes, total) VALUES (?, ?, 'preparing', 'Extra crispy fries please', 1050)"
    )
    .run(tenantId, session4Id);
  const order1Id = Number(order1.lastInsertRowid);

  const insertOrderItem = db.prepare(
    'INSERT INTO order_items (order_id, menu_item_id, item_name_snapshot, unit_price_snapshot, quantity) VALUES (?, ?, ?, ?, ?)'
  );
  insertOrderItem.run(order1Id, ipaId, 'Craft IPA', 350, 1);
  insertOrderItem.run(order1Id, cocktailId, 'Old Fashioned', 450, 1);
  insertOrderItem.run(order1Id, friesId, 'Loaded Truffle Fries', 250, 1);

  // Settled bill today on Table 12
  const session12 = db
    .prepare(
      "INSERT INTO table_sessions (tenant_id, table_id, status, closed_at, total_amount) VALUES (?, ?, 'paid', datetime('now', '-35 minutes'), 1150)"
    )
    .run(tenantId, table12Id);
  const session12Id = Number(session12.lastInsertRowid);

  const order2 = db
    .prepare(
      "INSERT INTO orders (tenant_id, session_id, status, notes, created_at, total) VALUES (?, ?, 'served', '', datetime('now', '-75 minutes'), 1150)"
    )
    .run(tenantId, session12Id);
  const order2Id = Number(order2.lastInsertRowid);
  insertOrderItem.run(order2Id, burgerId, 'Smash Burger', 400, 2);
  insertOrderItem.run(order2Id, ipaId, 'Craft IPA', 350, 1);

  db.prepare(
    "INSERT INTO payments (tenant_id, session_id, amount, method, status, gateway_order_id, gateway_payment_id, created_at) VALUES (?, ?, 1150, 'online', 'success', 'order_seed_001', 'pay_seed_001', datetime('now', '-35 minutes'))"
  ).run(tenantId, session12Id);
}

function ensureSubscriptionsAndMedia(): void {
  // Attach newly generated moody photos to Smoked Ginger Mule & Charred Halloumi Skewers if upgrading an existing DB
  db.prepare(
    "UPDATE menu_items SET image_url = '/src/assets/images/menu_ginger_mule_1797345708850.jpg' WHERE name = 'Smoked Ginger Mule' AND (image_url IS NULL OR image_url = '')"
  ).run();
  db.prepare(
    "UPDATE menu_items SET image_url = '/src/assets/images/menu_halloumi_skewers_1797345708866.jpg' WHERE name = 'Charred Halloumi Skewers' AND (image_url IS NULL OR image_url = '')"
  ).run();

  const growthPlan = db
    .prepare("SELECT id, code, name, monthly_price_inr FROM subscription_plans WHERE code = 'growth'")
    .get() as { id: number; code: string; name: string; monthly_price_inr: number };
  const starterPlan = db
    .prepare("SELECT id, code, name, monthly_price_inr FROM subscription_plans WHERE code = 'starter'")
    .get() as { id: number; code: string; name: string; monthly_price_inr: number };

  const tenants = db.prepare('SELECT id, slug FROM tenants').all() as Array<{ id: number; slug: string }>;

  for (const t of tenants) {
    const sub = db.prepare('SELECT id FROM subscriptions WHERE tenant_id = ?').get(t.id) as
      | { id: number }
      | undefined;
    if (!sub) {
      if (t.slug === 'cedar-ember') {
        // Seed Cedar & Ember with an expired monthly subscription so Owner billing lockout & renewal can be tested live
        const subInfo = db
          .prepare(
            "INSERT INTO subscriptions (tenant_id, plan_id, status, current_period_start, current_period_end, auto_renew) VALUES (?, ?, 'expired', datetime('now', '-33 days'), datetime('now', '-3 days'), 0)"
          )
          .run(t.id, starterPlan.id);
        db.prepare(
          "INSERT INTO subscription_invoices (tenant_id, subscription_id, plan_code, plan_name, amount_inr, status, billing_period_start, billing_period_end, gateway_order_id, gateway_payment_id, paid_at, created_at) VALUES (?, ?, ?, ?, ?, 'paid', datetime('now', '-33 days'), datetime('now', '-3 days'), ?, ?, datetime('now', '-33 days'), datetime('now', '-33 days'))"
        ).run(
          t.id,
          Number(subInfo.lastInsertRowid),
          starterPlan.code,
          starterPlan.name,
          starterPlan.monthly_price_inr,
          `sub_seed_ord_${t.id}`,
          `sub_seed_pay_${t.id}`
        );
      } else {
        // Active Growth monthly subscription with 28 days left
        const subInfo = db
          .prepare(
            "INSERT INTO subscriptions (tenant_id, plan_id, status, current_period_start, current_period_end, auto_renew) VALUES (?, ?, 'active', datetime('now', '-2 days'), datetime('now', '+28 days'), 1)"
          )
          .run(t.id, growthPlan.id);
        db.prepare(
          "INSERT INTO subscription_invoices (tenant_id, subscription_id, plan_code, plan_name, amount_inr, status, billing_period_start, billing_period_end, gateway_order_id, gateway_payment_id, paid_at, created_at) VALUES (?, ?, ?, ?, ?, 'paid', datetime('now', '-2 days'), datetime('now', '+28 days'), ?, ?, datetime('now', '-2 days'), datetime('now', '-2 days'))"
        ).run(
          t.id,
          Number(subInfo.lastInsertRowid),
          growthPlan.code,
          growthPlan.name,
          growthPlan.monthly_price_inr,
          `sub_seed_ord_${t.id}`,
          `sub_seed_pay_${t.id}`
        );
      }
    }
  }
}

export function getTenantSubscription(tenantId: number): TenantSubscriptionInfo | null {
  const row = db
    .prepare(
      `SELECT s.id, s.tenant_id, s.plan_id, s.status, s.current_period_start, s.current_period_end, s.auto_renew,
              p.code as plan_code, p.name as plan_name, p.tagline as plan_tagline,
              p.monthly_price_inr, p.max_tables, p.max_staff, p.features_json
       FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.tenant_id = ?`
    )
    .get(tenantId) as
    | {
        id: number;
        tenant_id: number;
        plan_id: number;
        status: TenantSubscriptionInfo['status'];
        current_period_start: string;
        current_period_end: string;
        auto_renew: number;
        plan_code: string;
        plan_name: string;
        plan_tagline: string;
        monthly_price_inr: number;
        max_tables: number;
        max_staff: number;
        features_json: string;
      }
    | undefined;

  if (!row) return null;

  const endIso = row.current_period_end.includes('T')
    ? row.current_period_end
    : row.current_period_end.replace(' ', 'T') + 'Z';
  const endMs = Date.parse(endIso);
  const diffDays = Number.isNaN(endMs) ? 0 : Math.ceil((endMs - Date.now()) / (1000 * 60 * 60 * 24));
  const isEntitled = (row.status === 'active' || row.status === 'trialing') && diffDays >= 0;

  let features: string[] = [];
  try {
    features = JSON.parse(row.features_json);
  } catch {
    features = [];
  }

  return {
    id: row.id,
    tenant_id: row.tenant_id,
    plan_id: row.plan_id,
    plan_code: row.plan_code,
    plan_name: row.plan_name,
    plan_tagline: row.plan_tagline,
    monthly_price_inr: Number(row.monthly_price_inr),
    max_tables: Number(row.max_tables),
    max_staff: Number(row.max_staff),
    features,
    status: isEntitled ? row.status : row.status === 'cancelled' ? 'cancelled' : 'expired',
    current_period_start: row.current_period_start,
    current_period_end: row.current_period_end,
    auto_renew: Boolean(row.auto_renew),
    is_entitled: isEntitled,
    days_remaining: Math.max(0, diffDays),
  };
}

export function logAudit(
  tenantId: number | null,
  actorEmail: string,
  actorRole: string,
  action: string,
  detail: string
): void {
  try {
    db.prepare(
      'INSERT INTO audit_logs (tenant_id, actor_email, actor_role, action, detail) VALUES (?, ?, ?, ?, ?)'
    ).run(tenantId, actorEmail, actorRole, action, detail.slice(0, 260));
  } catch {
    // Audit logging never crashes primary business flow
  }
}

export interface PaymentProfileRecord {
  scope: 'platform' | 'tenant';
  tenant_id: number | null;
  display_name: string;
  upi_id: string;
  bank_account_holder: string;
  bank_name: string;
  bank_account_number: string;
  bank_ifsc: string;
  payment_link_url: string;
  accept_cash: boolean;
  instructions: string;
  has_digital_method: boolean;
  updated_at: string;
}

function ensurePaymentProfiles(): void {
  const platformRow = db
    .prepare("SELECT id, display_name, upi_id FROM payment_profiles WHERE scope = 'platform'")
    .get() as { id: number; display_name: string; upi_id: string } | undefined;

  if (!platformRow) {
    db.prepare(
      `INSERT INTO payment_profiles
       (scope, tenant_id, display_name, upi_id, bank_account_holder, bank_name, bank_account_number, bank_ifsc, payment_link_url, accept_cash, instructions)
       VALUES ('platform', NULL, 'Vespera Hospitality Pvt Ltd', 'vespera.billing@okicici', 'Vespera Hospitality Pvt Ltd', 'ICICI Bank', '041205009841', 'ICIC0000412', '', 0, 'Scan the UPI QR or transfer via NEFT/IMPS and enter your 12-digit UTR reference to activate your monthly license.')`
    ).run();
  } else if (
    platformRow.display_name === 'TableTap Hospitality Pvt Ltd' &&
    platformRow.upi_id === 'tabletap.billing@okicici'
  ) {
    db.prepare(
      `UPDATE payment_profiles
       SET display_name = 'Vespera Hospitality Pvt Ltd',
           upi_id = 'vespera.billing@okicici',
           bank_account_holder = 'Vespera Hospitality Pvt Ltd'
       WHERE id = ?`
    ).run(platformRow.id);
  }

  const tenants = db.prepare('SELECT id, name, slug FROM tenants').all() as Array<{
    id: number;
    name: string;
    slug: string;
  }>;

  for (const t of tenants) {
    const existing = db
      .prepare("SELECT id FROM payment_profiles WHERE scope = 'tenant' AND tenant_id = ?")
      .get(t.id) as { id: number } | undefined;
    if (!existing) {
      const defaultUpi = t.slug === 'rusty-anchor' ? 'rustyanchor@okhdfcbank' : '';
      const defaultInstructions =
        t.slug === 'rusty-anchor'
          ? 'Scan the UPI QR in GPay, PhonePe, or Paytm and share your UTR reference below to close your table folio.'
          : 'Configure your UPI ID, bank account, or payment link in Payment Receiving to accept digital guest payments.';
      db.prepare(
        `INSERT INTO payment_profiles
         (scope, tenant_id, display_name, upi_id, bank_account_holder, bank_name, bank_account_number, bank_ifsc, payment_link_url, accept_cash, instructions)
         VALUES ('tenant', ?, ?, ?, '', '', '', '', '', 1, ?)`
      ).run(t.id, t.name, defaultUpi, defaultInstructions);
    }
  }
}

export function getPaymentProfile(
  scope: 'platform' | 'tenant',
  tenantId: number | null
): PaymentProfileRecord {
  const row = (
    scope === 'platform'
      ? db.prepare("SELECT * FROM payment_profiles WHERE scope = 'platform'").get()
      : db
          .prepare("SELECT * FROM payment_profiles WHERE scope = 'tenant' AND tenant_id = ?")
          .get(tenantId)
  ) as Record<string, unknown> | undefined;

  if (!row) {
    return {
      scope,
      tenant_id: scope === 'platform' ? null : tenantId,
      display_name: scope === 'platform' ? 'Vespera Billing' : '',
      upi_id: '',
      bank_account_holder: '',
      bank_name: '',
      bank_account_number: '',
      bank_ifsc: '',
      payment_link_url: '',
      accept_cash: scope === 'tenant',
      instructions: '',
      has_digital_method: false,
      updated_at: new Date().toISOString(),
    };
  }

  const upiId = String(row.upi_id || '');
  const bankAcc = String(row.bank_account_number || '');
  const payLink = String(row.payment_link_url || '');

  return {
    scope,
    tenant_id: scope === 'platform' ? null : Number(row.tenant_id),
    display_name: String(row.display_name || ''),
    upi_id: upiId,
    bank_account_holder: String(row.bank_account_holder || ''),
    bank_name: String(row.bank_name || ''),
    bank_account_number: bankAcc,
    bank_ifsc: String(row.bank_ifsc || ''),
    payment_link_url: payLink,
    accept_cash: Boolean(row.accept_cash),
    instructions: String(row.instructions || ''),
    has_digital_method: Boolean(upiId || bankAcc || payLink),
    updated_at: String(row.updated_at || ''),
  };
}

export function upsertPaymentProfile(
  scope: 'platform' | 'tenant',
  tenantId: number | null,
  input: {
    display_name: string;
    upi_id: string;
    bank_account_holder: string;
    bank_name: string;
    bank_account_number: string;
    bank_ifsc: string;
    payment_link_url: string;
    accept_cash: boolean;
    instructions: string;
  }
): PaymentProfileRecord {
  const existing = (
    scope === 'platform'
      ? db.prepare("SELECT id FROM payment_profiles WHERE scope = 'platform'").get()
      : db
          .prepare("SELECT id FROM payment_profiles WHERE scope = 'tenant' AND tenant_id = ?")
          .get(tenantId)
  ) as { id: number } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE payment_profiles
       SET display_name = ?, upi_id = ?, bank_account_holder = ?, bank_name = ?,
           bank_account_number = ?, bank_ifsc = ?, payment_link_url = ?,
           accept_cash = ?, instructions = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      input.display_name,
      input.upi_id,
      input.bank_account_holder,
      input.bank_name,
      input.bank_account_number,
      input.bank_ifsc,
      input.payment_link_url,
      input.accept_cash ? 1 : 0,
      input.instructions,
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO payment_profiles
       (scope, tenant_id, display_name, upi_id, bank_account_holder, bank_name, bank_account_number, bank_ifsc, payment_link_url, accept_cash, instructions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      scope,
      scope === 'platform' ? null : tenantId,
      input.display_name,
      input.upi_id,
      input.bank_account_holder,
      input.bank_name,
      input.bank_account_number,
      input.bank_ifsc,
      input.payment_link_url,
      input.accept_cash ? 1 : 0,
      input.instructions
    );
  }

  return getPaymentProfile(scope, tenantId);
}

export function recalculateSessionTotal(sessionId: number): number {
  const row = db
    .prepare(
      "SELECT COALESCE(SUM(total), 0) as sum_total FROM orders WHERE session_id = ? AND status != 'cancelled'"
    )
    .get(sessionId) as { sum_total: number };
  const total = Math.round(Number(row.sum_total || 0) * 100) / 100;
  db.prepare('UPDATE table_sessions SET total_amount = ? WHERE id = ?').run(total, sessionId);
  return total;
}
