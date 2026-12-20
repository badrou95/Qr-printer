import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface DbContext {
  db: DatabaseSync;
  uploadDir: string;
}

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function genRef(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if transaction already closed
    }
    throw err;
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      monthly_price_da INTEGER NOT NULL,
      annual_price_da INTEGER NOT NULL,
      max_printers INTEGER NOT NULL,
      max_stations INTEGER NOT NULL,
      max_employees INTEGER NOT NULL,
      features_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('client','merchant','employee','super_admin')),
      merchant_id TEXT,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      wallet_balance INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'fr',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      wilaya TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      hours TEXT NOT NULL,
      is_open_now INTEGER NOT NULL DEFAULT 1,
      auto_print INTEGER NOT NULL DEFAULT 1,
      services_json TEXT NOT NULL,
      plan_code TEXT NOT NULL DEFAULT 'BUSINESS',
      subscription_status TEXT NOT NULL DEFAULT 'active',
      subscription_ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','suspended')),
      credit_stock_da INTEGER NOT NULL DEFAULT 0,
      commission_total_da INTEGER NOT NULL DEFAULT 0,
      credits_sold_da INTEGER NOT NULL DEFAULT 0,
      accent_color TEXT NOT NULL DEFAULT '#2563EB',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pricing_rules (
      id TEXT PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      service_type TEXT NOT NULL CHECK(service_type IN ('print','photocopy','scan')),
      paper_format TEXT NOT NULL CHECK(paper_format IN ('A4','A3','A5')),
      color_mode TEXT NOT NULL CHECK(color_mode IN ('bw','color')),
      sides_mode TEXT NOT NULL CHECK(sides_mode IN ('simplex','duplex')),
      unit_price_da REAL NOT NULL CHECK(unit_price_da >= 0),
      effective_from TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(merchant_id, service_type, paper_format, color_mode, sides_mode),
      FOREIGN KEY (merchant_id) REFERENCES shops(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      merchant_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      service_type TEXT NOT NULL CHECK(service_type IN ('print','photocopy','scan')),
      template_type TEXT,
      paper_format TEXT NOT NULL,
      color_mode TEXT NOT NULL,
      sides_mode TEXT NOT NULL,
      orientation TEXT NOT NULL DEFAULT 'portrait',
      page_selection TEXT NOT NULL DEFAULT 'all',
      custom_pages TEXT NOT NULL DEFAULT '',
      selected_page_count INTEGER NOT NULL DEFAULT 1,
      copies INTEGER NOT NULL DEFAULT 1,
      fit_mode TEXT NOT NULL DEFAULT 'fit',
      unit_price_da REAL NOT NULL,
      total_price_da REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'counter',
      status TEXT NOT NULL,
      refusal_reason TEXT,
      error_message TEXT,
      station_id TEXT,
      printer_id TEXT,
      scan_download_token TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (merchant_id) REFERENCES shops(id),
      FOREIGN KEY (client_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS order_files (
      id TEXT PRIMARY KEY,
      order_id TEXT,
      owner_user_id TEXT NOT NULL,
      merchant_id TEXT,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      file_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_events (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      actor_id TEXT,
      actor_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      merchant_id TEXT,
      user_id TEXT,
      type TEXT NOT NULL,
      amount_da INTEGER NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('credit','debit')),
      balance_after_da INTEGER NOT NULL,
      related_ref TEXT,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS procurement_requests (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      merchant_id TEXT NOT NULL,
      amount_da INTEGER NOT NULL CHECK(amount_da > 0),
      payment_method TEXT NOT NULL,
      payment_reference TEXT NOT NULL,
      proof_note TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('draft','pending','verifying','approved','rejected')),
      reviewed_by TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (merchant_id) REFERENCES shops(id)
    );

    CREATE TABLE IF NOT EXISTS bridge_pairing_codes (
      code TEXT PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      station_name TEXT NOT NULL,
      created_by TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      FOREIGN KEY (merchant_id) REFERENCES shops(id)
    );

    CREATE TABLE IF NOT EXISTS bridge_stations (
      id TEXT PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      hostname TEXT NOT NULL,
      os_platform TEXT NOT NULL,
      daemon_version TEXT NOT NULL,
      token_prefix TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'offline' CHECK(status IN ('online','offline','revoked')),
      last_heartbeat_at TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (merchant_id) REFERENCES shops(id)
    );

    CREATE TABLE IF NOT EXISTS bridge_devices (
      id TEXT PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      station_id TEXT NOT NULL,
      device_type TEXT NOT NULL CHECK(device_type IN ('printer','scanner')),
      name TEXT NOT NULL,
      model TEXT NOT NULL,
      connection_type TEXT NOT NULL,
      connection_uri TEXT NOT NULL,
      formats_json TEXT NOT NULL DEFAULT '["A4"]',
      supports_color INTEGER NOT NULL DEFAULT 0,
      supports_duplex INTEGER NOT NULL DEFAULT 0,
      max_resolution_dpi INTEGER NOT NULL DEFAULT 600,
      is_default INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'offline',
      last_error TEXT,
      toner_percent INTEGER,
      paper_level TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(station_id, connection_uri),
      FOREIGN KEY (merchant_id) REFERENCES shops(id),
      FOREIGN KEY (station_id) REFERENCES bridge_stations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bridge_tasks (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      order_reference TEXT NOT NULL,
      merchant_id TEXT NOT NULL,
      station_id TEXT,
      device_id TEXT,
      task_type TEXT NOT NULL CHECK(task_type IN ('print','scan','photocopy')),
      status TEXT NOT NULL CHECK(status IN ('pending','leased','printing','scanning','completed','failed')),
      lease_token TEXT,
      lease_expires_at TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      last_error TEXT,
      payload_json TEXT NOT NULL,
      result_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      merchant_id TEXT,
      role_scope TEXT NOT NULL DEFAULT 'all',
      severity TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      merchant_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_merchant ON orders(merchant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_client ON orders(client_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tx_merchant ON wallet_transactions(merchant_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_tx_user ON wallet_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_bridge_tasks_status ON bridge_tasks(merchant_id, status);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at);
  `);

  // Safe migration for pre-existing SQLite databases missing shops.auto_print
  const shopCols = db.prepare('PRAGMA table_info(shops)').all() as Array<{ name: string }>;
  if (!shopCols.some((c) => c.name === 'auto_print')) {
    db.exec('ALTER TABLE shops ADD COLUMN auto_print INTEGER NOT NULL DEFAULT 1');
  }
}

function defaultPricingRules(merchantId: string, now: string, multiplier = 1) {
  const base: Array<[string, string, string, string, number]> = [
    ['print', 'A4', 'bw', 'simplex', 10 * multiplier],
    ['print', 'A4', 'bw', 'duplex', 15 * multiplier],
    ['print', 'A4', 'color', 'simplex', 40 * multiplier],
    ['print', 'A4', 'color', 'duplex', 70 * multiplier],
    ['print', 'A3', 'bw', 'simplex', 25 * multiplier],
    ['print', 'A3', 'bw', 'duplex', 40 * multiplier],
    ['print', 'A3', 'color', 'simplex', 80 * multiplier],
    ['print', 'A3', 'color', 'duplex', 140 * multiplier],
    ['print', 'A5', 'bw', 'simplex', 10 * multiplier],
    ['print', 'A5', 'color', 'simplex', 30 * multiplier],
    ['photocopy', 'A4', 'bw', 'simplex', 10 * multiplier],
    ['photocopy', 'A4', 'bw', 'duplex', 15 * multiplier],
    ['photocopy', 'A4', 'color', 'simplex', 40 * multiplier],
    ['photocopy', 'A4', 'color', 'duplex', 70 * multiplier],
    ['photocopy', 'A3', 'bw', 'simplex', 25 * multiplier],
    ['scan', 'A4', 'bw', 'simplex', 20 * multiplier],
    ['scan', 'A4', 'color', 'simplex', 30 * multiplier],
    ['scan', 'A3', 'color', 'simplex', 50 * multiplier],
  ];
  return base.map((b) => ({
    id: genId('prc'),
    merchantId,
    serviceType: b[0],
    paperFormat: b[1],
    colorMode: b[2],
    sidesMode: b[3],
    unitPriceDa: Math.round(b[4]),
    effectiveFrom: now,
  }));
}

export function seedIfEmpty(db: DatabaseSync): void {
  const existingPlans = db.prepare('SELECT COUNT(*) as c FROM plans').get() as { c: number };
  if (existingPlans.c > 0) return;

  const now = new Date().toISOString();
  const nextYear = new Date(Date.now() + 365 * 86400_000).toISOString();
  const soon = new Date(Date.now() + 12 * 86400_000).toISOString();

  runInTransaction(db, () => {
    const insertPlan = db.prepare(`
      INSERT INTO plans (id, code, name, monthly_price_da, annual_price_da, max_printers, max_stations, max_employees, features_json, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertPlan.run(
      'plan_starter',
      'STARTER',
      'Starter',
      1000,
      10000,
      2,
      1,
      2,
      JSON.stringify([
        'QR code unique du commerce',
        'Jusqu’à 2 imprimantes via QR Print Bridge',
        '1 station locale connectée',
        'Gestion des commandes & tarifs',
        'Présence sur QR Print Maps',
      ])
    );
    insertPlan.run(
      'plan_business',
      'BUSINESS',
      'Business',
      1500,
      15000,
      6,
      3,
      6,
      JSON.stringify([
        'Tout le plan Starter',
        'Jusqu’à 6 imprimantes & scanners',
        'QR Print Credit (commission 10%)',
        'Gestion d’équipe (6 employés & rôles)',
        'Statistiques et export CSV',
      ])
    );
    insertPlan.run(
      'plan_pro',
      'PRO',
      'Pro',
      2500,
      25000,
      25,
      10,
      25,
      JSON.stringify([
        'Tout le plan Business',
        'Multi-stations & parc haute capacité',
        'API Bridge dédiée & journaux d’audit',
        'Priorité sur QR Print Maps',
        'Support technique prioritaire',
      ])
    );

    const insertUser = db.prepare(`
      INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'fr', 1, ?)
    `);

    const demoPass = hashPassword('QrPrint2026!');

    insertUser.run(
      'usr_admin',
      'admin@qrprint.dz',
      'Karim Benali',
      '0550 00 00 01',
      demoPass,
      'super_admin',
      null,
      '[]',
      0,
      now
    );
    insertUser.run(
      'usr_merchant_1',
      'alger@qrprint.dz',
      'Yacine Mansouri',
      '0551 23 45 67',
      demoPass,
      'merchant',
      'shop_alger_centre',
      '[]',
      0,
      now
    );
    insertUser.run(
      'usr_merchant_2',
      'oran@qrprint.dz',
      'Salima Bouzid',
      '0552 88 99 10',
      demoPass,
      'merchant',
      'shop_oran_miramar',
      '[]',
      0,
      now
    );
    insertUser.run(
      'usr_emp_1',
      'operateur@qrprint.dz',
      'Amine Haddad',
      '0553 11 22 33',
      demoPass,
      'employee',
      'shop_alger_centre',
      JSON.stringify(['orders.read', 'orders.manage', 'print.dispatch', 'hardware.read']),
      0,
      now
    );
    insertUser.run(
      'usr_client_1',
      'client@qrprint.dz',
      'Nadia Meziane',
      '0661 44 55 66',
      demoPass,
      'client',
      null,
      '[]',
      1500,
      now
    );

    const insertShop = db.prepare(`
      INSERT INTO shops (id, slug, code, name, owner_id, owner_name, wilaya, city, address, phone, email, lat, lng, hours, is_open_now, services_json, plan_code, subscription_status, subscription_ends_at, status, credit_stock_da, commission_total_da, credits_sold_da, accent_color, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const shopsSeed = [
      {
        id: 'shop_alger_centre',
        slug: 'alger-centre-print',
        code: 'ALG-01',
        name: 'Imprimerie Didouche Express',
        ownerId: 'usr_merchant_1',
        ownerName: 'Yacine Mansouri',
        wilaya: 'Alger',
        city: 'Alger Centre',
        address: '42 Rue Didouche Mourad, Alger Centre',
        phone: '021 63 14 28',
        email: 'alger@qrprint.dz',
        lat: 36.7712,
        lng: 3.0588,
        hours: '08:00 – 20:00 (Sam–Jeu)',
        open: 1,
        services: ['print', 'photocopy', 'scan'],
        plan: 'PRO',
        subStatus: 'active',
        subEnd: nextYear,
        status: 'active',
        stock: 18500,
        comm: 1200,
        sold: 12000,
        color: '#2563EB',
        mult: 1,
      },
      {
        id: 'shop_oran_miramar',
        slug: 'oran-miramar-copy',
        code: 'ORA-01',
        name: 'Oran Miramar Copy Center',
        ownerId: 'usr_merchant_2',
        ownerName: 'Salima Bouzid',
        wilaya: 'Oran',
        city: 'Oran Centre',
        address: '15 Boulevard de la Soummam, Oran',
        phone: '041 33 78 90',
        email: 'oran@qrprint.dz',
        lat: 35.6971,
        lng: -0.6308,
        hours: '08:30 – 19:30 (Sam–Jeu)',
        open: 1,
        services: ['print', 'photocopy', 'scan'],
        plan: 'BUSINESS',
        subStatus: 'active',
        subEnd: nextYear,
        status: 'active',
        stock: 6400,
        comm: 450,
        sold: 4500,
        color: '#0D9488',
        mult: 1,
      },
      {
        id: 'shop_constantine_print',
        slug: 'constantine-universite',
        code: 'CON-01',
        name: 'Cirta Print Université',
        ownerId: 'usr_merchant_2',
        ownerName: 'Salima Bouzid',
        wilaya: 'Constantine',
        city: 'El Khroub',
        address: 'Cité Zouaghi Slimane, Route de l’Université',
        phone: '031 89 45 12',
        email: 'cirta@qrprint.dz',
        lat: 36.365,
        lng: 6.6147,
        hours: '07:30 – 18:30',
        open: 1,
        services: ['print', 'photocopy'],
        plan: 'STARTER',
        subStatus: 'expiring',
        subEnd: soon,
        status: 'active',
        stock: 2200,
        comm: 200,
        sold: 2000,
        color: '#1D4ED8',
        mult: 1.0,
      },
      {
        id: 'shop_setif_park',
        slug: 'setif-park-mall',
        code: 'SET-01',
        name: 'Sétif Digital Studio',
        ownerId: 'usr_merchant_1',
        ownerName: 'Yacine Mansouri',
        wilaya: 'Sétif',
        city: 'Sétif',
        address: 'Avenue du 1er Novembre, Sétif',
        phone: '036 91 22 40',
        email: 'setif@qrprint.dz',
        lat: 36.1898,
        lng: 5.4108,
        hours: '08:00 – 19:00',
        open: 0,
        services: ['print', 'scan'],
        plan: 'BUSINESS',
        subStatus: 'active',
        subEnd: nextYear,
        status: 'active',
        stock: 5000,
        comm: 300,
        sold: 3000,
        color: '#0F766E',
        mult: 1.1,
      },
      {
        id: 'shop_bejaia_lib',
        slug: 'bejaia-liberte-print',
        code: 'BEJ-01',
        name: 'Librairie & Print Yemma Gouraya',
        ownerId: 'usr_merchant_2',
        ownerName: 'Salima Bouzid',
        wilaya: 'Béjaïa',
        city: 'Béjaïa',
        address: 'Rue de la Liberté, Béjaïa',
        phone: '034 11 56 78',
        email: 'bejaia@qrprint.dz',
        lat: 36.7509,
        lng: 5.0567,
        hours: '08:00 – 20:00',
        open: 1,
        services: ['print', 'photocopy', 'scan'],
        plan: 'STARTER',
        subStatus: 'active',
        subEnd: nextYear,
        status: 'active',
        stock: 3000,
        comm: 100,
        sold: 1000,
        color: '#3B82F6',
        mult: 1.0,
      },
      {
        id: 'shop_annaba_cours',
        slug: 'annaba-cours-revolution',
        code: 'ANN-01',
        name: 'Hippone Print Pro',
        ownerId: 'usr_merchant_1',
        ownerName: 'Yacine Mansouri',
        wilaya: 'Annaba',
        city: 'Annaba',
        address: 'Cours de la Révolution, Annaba',
        phone: '038 44 10 92',
        email: 'annaba@qrprint.dz',
        lat: 36.9,
        lng: 7.7667,
        hours: '09:00 – 19:00',
        open: 1,
        services: ['print', 'photocopy'],
        plan: 'BUSINESS',
        subStatus: 'active',
        subEnd: nextYear,
        status: 'active',
        stock: 4100,
        comm: 0,
        sold: 0,
        color: '#1E40AF',
        mult: 1.0,
      },
    ];

    const insertRule = db.prepare(`
      INSERT INTO pricing_rules (id, merchant_id, service_type, paper_format, color_mode, sides_mode, unit_price_da, effective_from, active, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    for (const s of shopsSeed) {
      insertShop.run(
        s.id,
        s.slug,
        s.code,
        s.name,
        s.ownerId,
        s.ownerName,
        s.wilaya,
        s.city,
        s.address,
        s.phone,
        s.email,
        s.lat,
        s.lng,
        s.hours,
        s.open,
        JSON.stringify(s.services),
        s.plan,
        s.subStatus,
        s.subEnd,
        s.status,
        s.stock,
        s.comm,
        s.sold,
        s.color,
        now
      );
      for (const r of defaultPricingRules(s.id, now, s.mult)) {
        insertRule.run(
          r.id,
          r.merchantId,
          r.serviceType,
          r.paperFormat,
          r.colorMode,
          r.sidesMode,
          r.unitPriceDa,
          r.effectiveFrom,
          now
        );
      }
    }

    // Seed realistic historical orders (no fake online printers!)
    const insertOrder = db.prepare(`
      INSERT INTO orders (id, reference, merchant_id, client_id, service_type, template_type, paper_format, color_mode, sides_mode, orientation, page_selection, custom_pages, selected_page_count, copies, fit_mode, unit_price_da, total_price_da, payment_method, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'portrait', 'all', '', ?, ?, 'fit', ?, ?, ?, ?, ?, ?)
    `);
    const insertEvent = db.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const yesterday = new Date(Date.now() - 86400_000).toISOString();
    const twoDaysAgo = new Date(Date.now() - 2 * 86400_000).toISOString();

    insertOrder.run('ord_seed_1', 'CMD-20261218-A1F2', 'shop_alger_centre', 'usr_client_1', 'print', null, 'A4', 'bw', 'duplex', 12, 2, 15, 180, 'wallet', 'completed', yesterday, yesterday);
    insertEvent.run(genId('evt'), 'ord_seed_1', 'pending', 'Commande créée par le client', 'usr_client_1', 'Nadia Meziane', yesterday);
    insertEvent.run(genId('evt'), 'ord_seed_1', 'completed', 'Retrait confirmé au comptoir', 'usr_merchant_1', 'Yacine Mansouri', yesterday);

    insertOrder.run('ord_seed_2', 'CMD-20261219-B7C3', 'shop_alger_centre', 'usr_client_1', 'print', null, 'A4', 'color', 'simplex', 4, 1, 40, 160, 'counter', 'pending', now, now);
    insertEvent.run(genId('evt'), 'ord_seed_2', 'pending', 'Commande reçue — en attente de validation commerçant', 'usr_client_1', 'Nadia Meziane', now);

    insertOrder.run('ord_seed_3', 'CMD-20261217-D4E9', 'shop_oran_miramar', 'usr_client_1', 'photocopy', 'carte_nationale', 'A4', 'bw', 'simplex', 1, 2, 10, 20, 'wallet', 'completed', twoDaysAgo, twoDaysAgo);
    insertEvent.run(genId('evt'), 'ord_seed_3', 'pending', 'Photocopie Carte nationale demandée', 'usr_client_1', 'Nadia Meziane', twoDaysAgo);
    insertEvent.run(genId('evt'), 'ord_seed_3', 'completed', 'Imprimée et remise au client', 'usr_merchant_2', 'Salima Bouzid', twoDaysAgo);

    // Seed wallet ledger reflecting real client balance (1500 DA) and procurement request
    const insertTx = db.prepare(`
      INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTx.run('tx_seed_1', 'TXN-INIT-ALG01', 'shop_alger_centre', null, 'stock_procurement', 18500, 'credit', 18500, 'APP-INIT-01', 'Stock initial validé', twoDaysAgo);
    insertTx.run('tx_seed_2', 'TXN-INIT-CLI01', null, 'usr_client_1', 'client_topup', 1680, 'credit', 1680, 'REC-INIT-01', 'Recharge initiale client', twoDaysAgo);
    insertTx.run('tx_seed_3', 'TXN-ORD-A1F2', 'shop_alger_centre', 'usr_client_1', 'order_payment', 180, 'debit', 1500, 'CMD-20261218-A1F2', 'Paiement commande CMD-20261218-A1F2', yesterday);

    // Seed 1 pending procurement request for Super Admin review
    db.prepare(`
      INSERT INTO procurement_requests (id, reference, merchant_id, amount_da, payment_method, payment_reference, proof_note, comment, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      'proc_seed_1',
      'APP-20261219-001',
      'shop_oran_miramar',
      5000,
      'baridimob',
      'BM-98451203',
      'Reçu virement BaridiMob #98451203',
      'Approvisionnement stock mensuel',
      now,
      now
    );

    // Seed honest notifications
    const insertNotif = db.prepare(`
      INSERT INTO notifications (id, user_id, merchant_id, role_scope, severity, title, message, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);
    insertNotif.run(genId('ntf'), null, 'shop_alger_centre', 'merchant', 'info', 'Nouvelle commande CMD-20261219-B7C3', 'Impression couleur A4 (4 pages) en attente de confirmation.', now);
    insertNotif.run(genId('ntf'), null, 'shop_alger_centre', 'merchant', 'warning', 'Aucune station QR Print Bridge connectée', 'Installez et associez QR Print Bridge pour détecter vos imprimantes et scanners locaux.', now);
    insertNotif.run(genId('ntf'), null, null, 'super_admin', 'warning', 'Approvisionnement à vérifier', 'Oran Miramar Copy Center demande un approvisionnement de 5 000 DA (BaridiMob).', now);
    insertNotif.run(genId('ntf'), 'usr_client_1', null, 'client', 'info', 'Commande reçue', 'Votre commande CMD-20261219-B7C3 a été transmise à Imprimerie Didouche Express.', now);

    // Seed audit log
    db.prepare(`
      INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, merchant_id, action, target_type, target_id, details, created_at)
      VALUES (?, 'usr_admin', 'Karim Benali', 'super_admin', NULL, 'system.initialized', 'platform', 'qrprint', 'Initialisation de la base QR Print avec plans STARTER, BUSINESS et PRO', ?)
    `).run(genId('aud'), now);
  });
}

export function createDbContext(dbPath?: string, uploadDir?: string): DbContext {
  const defaultDataDir = process.env.QRPRINT_DATA_DIR
    ? path.resolve(process.env.QRPRINT_DATA_DIR)
    : process.env.VERCEL
      ? path.join('/tmp', 'qrprint-data')
      : path.resolve(process.cwd(), 'data');

  const resolvedDbPath = dbPath || path.join(defaultDataDir, 'qrprint.sqlite');
  const resolvedUploadDir = uploadDir || path.join(defaultDataDir, 'uploads');

  if (resolvedDbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }
  fs.mkdirSync(resolvedUploadDir, { recursive: true });

  const db = new DatabaseSync(resolvedDbPath);
  initSchema(db);
  seedIfEmpty(db);
  return { db, uploadDir: resolvedUploadDir };
}
