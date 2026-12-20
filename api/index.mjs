// server.ts
import "dotenv/config";
import express from "express";
import crypto4 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";

// server/db.ts
import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
function hashPassword(password, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
function hashToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function genId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}
function genRef(prefix) {
  const d = /* @__PURE__ */ new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}
function runInTransaction(db2, fn) {
  db2.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db2.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db2.exec("ROLLBACK");
    } catch {
    }
    throw err;
  }
}
function initSchema(db2) {
  db2.exec(`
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
  const shopCols = db2.prepare("PRAGMA table_info(shops)").all();
  if (!shopCols.some((c) => c.name === "auto_print")) {
    db2.exec("ALTER TABLE shops ADD COLUMN auto_print INTEGER NOT NULL DEFAULT 1");
  }
}
function defaultPricingRules(merchantId, now, multiplier = 1) {
  const base = [
    ["print", "A4", "bw", "simplex", 10 * multiplier],
    ["print", "A4", "bw", "duplex", 15 * multiplier],
    ["print", "A4", "color", "simplex", 40 * multiplier],
    ["print", "A4", "color", "duplex", 70 * multiplier],
    ["print", "A3", "bw", "simplex", 25 * multiplier],
    ["print", "A3", "bw", "duplex", 40 * multiplier],
    ["print", "A3", "color", "simplex", 80 * multiplier],
    ["print", "A3", "color", "duplex", 140 * multiplier],
    ["print", "A5", "bw", "simplex", 10 * multiplier],
    ["print", "A5", "color", "simplex", 30 * multiplier],
    ["photocopy", "A4", "bw", "simplex", 10 * multiplier],
    ["photocopy", "A4", "bw", "duplex", 15 * multiplier],
    ["photocopy", "A4", "color", "simplex", 40 * multiplier],
    ["photocopy", "A4", "color", "duplex", 70 * multiplier],
    ["photocopy", "A3", "bw", "simplex", 25 * multiplier],
    ["scan", "A4", "bw", "simplex", 20 * multiplier],
    ["scan", "A4", "color", "simplex", 30 * multiplier],
    ["scan", "A3", "color", "simplex", 50 * multiplier]
  ];
  return base.map((b) => ({
    id: genId("prc"),
    merchantId,
    serviceType: b[0],
    paperFormat: b[1],
    colorMode: b[2],
    sidesMode: b[3],
    unitPriceDa: Math.round(b[4]),
    effectiveFrom: now
  }));
}
function seedIfEmpty(db2) {
  const existingPlans = db2.prepare("SELECT COUNT(*) as c FROM plans").get();
  if (existingPlans.c > 0) return;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const nextYear = new Date(Date.now() + 365 * 864e5).toISOString();
  const soon = new Date(Date.now() + 12 * 864e5).toISOString();
  runInTransaction(db2, () => {
    const insertPlan = db2.prepare(`
      INSERT INTO plans (id, code, name, monthly_price_da, annual_price_da, max_printers, max_stations, max_employees, features_json, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertPlan.run(
      "plan_starter",
      "STARTER",
      "Starter",
      1e3,
      1e4,
      2,
      1,
      2,
      JSON.stringify([
        "QR code unique du commerce",
        "Jusqu\u2019\xE0 2 imprimantes via QR Print Bridge",
        "1 station locale connect\xE9e",
        "Gestion des commandes & tarifs",
        "Pr\xE9sence sur QR Print Maps"
      ])
    );
    insertPlan.run(
      "plan_business",
      "BUSINESS",
      "Business",
      1500,
      15e3,
      6,
      3,
      6,
      JSON.stringify([
        "Tout le plan Starter",
        "Jusqu\u2019\xE0 6 imprimantes & scanners",
        "QR Print Credit (commission 10%)",
        "Gestion d\u2019\xE9quipe (6 employ\xE9s & r\xF4les)",
        "Statistiques et export CSV"
      ])
    );
    insertPlan.run(
      "plan_pro",
      "PRO",
      "Pro",
      2500,
      25e3,
      25,
      10,
      25,
      JSON.stringify([
        "Tout le plan Business",
        "Multi-stations & parc haute capacit\xE9",
        "API Bridge d\xE9di\xE9e & journaux d\u2019audit",
        "Priorit\xE9 sur QR Print Maps",
        "Support technique prioritaire"
      ])
    );
    const insertUser = db2.prepare(`
      INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'fr', 1, ?)
    `);
    const demoPass = hashPassword("QrPrint2026!");
    insertUser.run(
      "usr_admin",
      "admin@qrprint.dz",
      "Karim Benali",
      "0550 00 00 01",
      demoPass,
      "super_admin",
      null,
      "[]",
      0,
      now
    );
    insertUser.run(
      "usr_merchant_1",
      "alger@qrprint.dz",
      "Yacine Mansouri",
      "0551 23 45 67",
      demoPass,
      "merchant",
      "shop_alger_centre",
      "[]",
      0,
      now
    );
    insertUser.run(
      "usr_merchant_2",
      "oran@qrprint.dz",
      "Salima Bouzid",
      "0552 88 99 10",
      demoPass,
      "merchant",
      "shop_oran_miramar",
      "[]",
      0,
      now
    );
    insertUser.run(
      "usr_emp_1",
      "operateur@qrprint.dz",
      "Amine Haddad",
      "0553 11 22 33",
      demoPass,
      "employee",
      "shop_alger_centre",
      JSON.stringify(["orders.read", "orders.manage", "print.dispatch", "hardware.read"]),
      0,
      now
    );
    insertUser.run(
      "usr_client_1",
      "client@qrprint.dz",
      "Nadia Meziane",
      "0661 44 55 66",
      demoPass,
      "client",
      null,
      "[]",
      1500,
      now
    );
    const insertShop = db2.prepare(`
      INSERT INTO shops (id, slug, code, name, owner_id, owner_name, wilaya, city, address, phone, email, lat, lng, hours, is_open_now, services_json, plan_code, subscription_status, subscription_ends_at, status, credit_stock_da, commission_total_da, credits_sold_da, accent_color, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const shopsSeed = [
      {
        id: "shop_alger_centre",
        slug: "alger-centre-print",
        code: "ALG-01",
        name: "Imprimerie Didouche Express",
        ownerId: "usr_merchant_1",
        ownerName: "Yacine Mansouri",
        wilaya: "Alger",
        city: "Alger Centre",
        address: "42 Rue Didouche Mourad, Alger Centre",
        phone: "021 63 14 28",
        email: "alger@qrprint.dz",
        lat: 36.7712,
        lng: 3.0588,
        hours: "08:00 \u2013 20:00 (Sam\u2013Jeu)",
        open: 1,
        services: ["print", "photocopy", "scan"],
        plan: "PRO",
        subStatus: "active",
        subEnd: nextYear,
        status: "active",
        stock: 18500,
        comm: 1200,
        sold: 12e3,
        color: "#2563EB",
        mult: 1
      },
      {
        id: "shop_oran_miramar",
        slug: "oran-miramar-copy",
        code: "ORA-01",
        name: "Oran Miramar Copy Center",
        ownerId: "usr_merchant_2",
        ownerName: "Salima Bouzid",
        wilaya: "Oran",
        city: "Oran Centre",
        address: "15 Boulevard de la Soummam, Oran",
        phone: "041 33 78 90",
        email: "oran@qrprint.dz",
        lat: 35.6971,
        lng: -0.6308,
        hours: "08:30 \u2013 19:30 (Sam\u2013Jeu)",
        open: 1,
        services: ["print", "photocopy", "scan"],
        plan: "BUSINESS",
        subStatus: "active",
        subEnd: nextYear,
        status: "active",
        stock: 6400,
        comm: 450,
        sold: 4500,
        color: "#0D9488",
        mult: 1
      },
      {
        id: "shop_constantine_print",
        slug: "constantine-universite",
        code: "CON-01",
        name: "Cirta Print Universit\xE9",
        ownerId: "usr_merchant_2",
        ownerName: "Salima Bouzid",
        wilaya: "Constantine",
        city: "El Khroub",
        address: "Cit\xE9 Zouaghi Slimane, Route de l\u2019Universit\xE9",
        phone: "031 89 45 12",
        email: "cirta@qrprint.dz",
        lat: 36.365,
        lng: 6.6147,
        hours: "07:30 \u2013 18:30",
        open: 1,
        services: ["print", "photocopy"],
        plan: "STARTER",
        subStatus: "expiring",
        subEnd: soon,
        status: "active",
        stock: 2200,
        comm: 200,
        sold: 2e3,
        color: "#1D4ED8",
        mult: 1
      },
      {
        id: "shop_setif_park",
        slug: "setif-park-mall",
        code: "SET-01",
        name: "S\xE9tif Digital Studio",
        ownerId: "usr_merchant_1",
        ownerName: "Yacine Mansouri",
        wilaya: "S\xE9tif",
        city: "S\xE9tif",
        address: "Avenue du 1er Novembre, S\xE9tif",
        phone: "036 91 22 40",
        email: "setif@qrprint.dz",
        lat: 36.1898,
        lng: 5.4108,
        hours: "08:00 \u2013 19:00",
        open: 0,
        services: ["print", "scan"],
        plan: "BUSINESS",
        subStatus: "active",
        subEnd: nextYear,
        status: "active",
        stock: 5e3,
        comm: 300,
        sold: 3e3,
        color: "#0F766E",
        mult: 1.1
      },
      {
        id: "shop_bejaia_lib",
        slug: "bejaia-liberte-print",
        code: "BEJ-01",
        name: "Librairie & Print Yemma Gouraya",
        ownerId: "usr_merchant_2",
        ownerName: "Salima Bouzid",
        wilaya: "B\xE9ja\xEFa",
        city: "B\xE9ja\xEFa",
        address: "Rue de la Libert\xE9, B\xE9ja\xEFa",
        phone: "034 11 56 78",
        email: "bejaia@qrprint.dz",
        lat: 36.7509,
        lng: 5.0567,
        hours: "08:00 \u2013 20:00",
        open: 1,
        services: ["print", "photocopy", "scan"],
        plan: "STARTER",
        subStatus: "active",
        subEnd: nextYear,
        status: "active",
        stock: 3e3,
        comm: 100,
        sold: 1e3,
        color: "#3B82F6",
        mult: 1
      },
      {
        id: "shop_annaba_cours",
        slug: "annaba-cours-revolution",
        code: "ANN-01",
        name: "Hippone Print Pro",
        ownerId: "usr_merchant_1",
        ownerName: "Yacine Mansouri",
        wilaya: "Annaba",
        city: "Annaba",
        address: "Cours de la R\xE9volution, Annaba",
        phone: "038 44 10 92",
        email: "annaba@qrprint.dz",
        lat: 36.9,
        lng: 7.7667,
        hours: "09:00 \u2013 19:00",
        open: 1,
        services: ["print", "photocopy"],
        plan: "BUSINESS",
        subStatus: "active",
        subEnd: nextYear,
        status: "active",
        stock: 4100,
        comm: 0,
        sold: 0,
        color: "#1E40AF",
        mult: 1
      }
    ];
    const insertRule = db2.prepare(`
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
    const insertOrder = db2.prepare(`
      INSERT INTO orders (id, reference, merchant_id, client_id, service_type, template_type, paper_format, color_mode, sides_mode, orientation, page_selection, custom_pages, selected_page_count, copies, fit_mode, unit_price_da, total_price_da, payment_method, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'portrait', 'all', '', ?, ?, 'fit', ?, ?, ?, ?, ?, ?)
    `);
    const insertEvent = db2.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const yesterday = new Date(Date.now() - 864e5).toISOString();
    const twoDaysAgo = new Date(Date.now() - 2 * 864e5).toISOString();
    insertOrder.run("ord_seed_1", "CMD-20261218-A1F2", "shop_alger_centre", "usr_client_1", "print", null, "A4", "bw", "duplex", 12, 2, 15, 180, "wallet", "completed", yesterday, yesterday);
    insertEvent.run(genId("evt"), "ord_seed_1", "pending", "Commande cr\xE9\xE9e par le client", "usr_client_1", "Nadia Meziane", yesterday);
    insertEvent.run(genId("evt"), "ord_seed_1", "completed", "Retrait confirm\xE9 au comptoir", "usr_merchant_1", "Yacine Mansouri", yesterday);
    insertOrder.run("ord_seed_2", "CMD-20261219-B7C3", "shop_alger_centre", "usr_client_1", "print", null, "A4", "color", "simplex", 4, 1, 40, 160, "counter", "pending", now, now);
    insertEvent.run(genId("evt"), "ord_seed_2", "pending", "Commande re\xE7ue \u2014 en attente de validation commer\xE7ant", "usr_client_1", "Nadia Meziane", now);
    insertOrder.run("ord_seed_3", "CMD-20261217-D4E9", "shop_oran_miramar", "usr_client_1", "photocopy", "carte_nationale", "A4", "bw", "simplex", 1, 2, 10, 20, "wallet", "completed", twoDaysAgo, twoDaysAgo);
    insertEvent.run(genId("evt"), "ord_seed_3", "pending", "Photocopie Carte nationale demand\xE9e", "usr_client_1", "Nadia Meziane", twoDaysAgo);
    insertEvent.run(genId("evt"), "ord_seed_3", "completed", "Imprim\xE9e et remise au client", "usr_merchant_2", "Salima Bouzid", twoDaysAgo);
    const insertTx = db2.prepare(`
      INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTx.run("tx_seed_1", "TXN-INIT-ALG01", "shop_alger_centre", null, "stock_procurement", 18500, "credit", 18500, "APP-INIT-01", "Stock initial valid\xE9", twoDaysAgo);
    insertTx.run("tx_seed_2", "TXN-INIT-CLI01", null, "usr_client_1", "client_topup", 1680, "credit", 1680, "REC-INIT-01", "Recharge initiale client", twoDaysAgo);
    insertTx.run("tx_seed_3", "TXN-ORD-A1F2", "shop_alger_centre", "usr_client_1", "order_payment", 180, "debit", 1500, "CMD-20261218-A1F2", "Paiement commande CMD-20261218-A1F2", yesterday);
    db2.prepare(`
      INSERT INTO procurement_requests (id, reference, merchant_id, amount_da, payment_method, payment_reference, proof_note, comment, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      "proc_seed_1",
      "APP-20261219-001",
      "shop_oran_miramar",
      5e3,
      "baridimob",
      "BM-98451203",
      "Re\xE7u virement BaridiMob #98451203",
      "Approvisionnement stock mensuel",
      now,
      now
    );
    const insertNotif = db2.prepare(`
      INSERT INTO notifications (id, user_id, merchant_id, role_scope, severity, title, message, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);
    insertNotif.run(genId("ntf"), null, "shop_alger_centre", "merchant", "info", "Nouvelle commande CMD-20261219-B7C3", "Impression couleur A4 (4 pages) en attente de confirmation.", now);
    insertNotif.run(genId("ntf"), null, "shop_alger_centre", "merchant", "warning", "Aucune station QR Print Bridge connect\xE9e", "Installez et associez QR Print Bridge pour d\xE9tecter vos imprimantes et scanners locaux.", now);
    insertNotif.run(genId("ntf"), null, null, "super_admin", "warning", "Approvisionnement \xE0 v\xE9rifier", "Oran Miramar Copy Center demande un approvisionnement de 5 000 DA (BaridiMob).", now);
    insertNotif.run(genId("ntf"), "usr_client_1", null, "client", "info", "Commande re\xE7ue", "Votre commande CMD-20261219-B7C3 a \xE9t\xE9 transmise \xE0 Imprimerie Didouche Express.", now);
    db2.prepare(`
      INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, merchant_id, action, target_type, target_id, details, created_at)
      VALUES (?, 'usr_admin', 'Karim Benali', 'super_admin', NULL, 'system.initialized', 'platform', 'qrprint', 'Initialisation de la base QR Print avec plans STARTER, BUSINESS et PRO', ?)
    `).run(genId("aud"), now);
  });
}
function createDbContext(dbPath, uploadDir2) {
  const defaultDataDir = process.env.QRPRINT_DATA_DIR ? path.resolve(process.env.QRPRINT_DATA_DIR) : process.env.VERCEL ? path.join("/tmp", "qrprint-data") : path.resolve(process.cwd(), "data");
  const resolvedDbPath = dbPath || path.join(defaultDataDir, "qrprint.sqlite");
  const resolvedUploadDir = uploadDir2 || path.join(defaultDataDir, "uploads");
  if (resolvedDbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }
  fs.mkdirSync(resolvedUploadDir, { recursive: true });
  const db2 = new DatabaseSync(resolvedDbPath);
  initSchema(db2);
  seedIfEmpty(db2);
  return { db: db2, uploadDir: resolvedUploadDir };
}

// server/auth.ts
import crypto2 from "node:crypto";
var SECRET_KEY = process.env.SESSION_SECRET || crypto2.randomBytes(32).toString("hex");
function signSessionToken(payload, ttlSeconds = 86400) {
  const session = {
    ...payload,
    exp: Math.floor(Date.now() / 1e3) + ttlSeconds
  };
  const body = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const sig = crypto2.createHmac("sha256", SECRET_KEY).update(body).digest("base64url");
  return `${body}.${sig}`;
}
function verifySessionToken(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = crypto2.createHmac("sha256", SECRET_KEY).update(body).digest();
    const actual = Buffer.from(sig, "base64url");
    if (expected.length !== actual.length || !crypto2.timingSafeEqual(expected, actual)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1e3)) return null;
    return parsed;
  } catch {
    return null;
  }
}
function makeRequireAuth(db2) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ error: "Authentification requise" });
      return;
    }
    const decoded = verifySessionToken(token);
    if (!decoded) {
      res.status(401).json({ error: "Session expir\xE9e ou invalide" });
      return;
    }
    const row = db2.prepare("SELECT id, email, name, role, merchant_id, permissions_json, active FROM users WHERE id = ?").get(decoded.userId);
    if (!row || !row.active) {
      res.status(403).json({ error: "Compte d\xE9sactiv\xE9 ou introuvable" });
      return;
    }
    req.auth = {
      userId: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      merchantId: row.merchant_id,
      permissions: JSON.parse(row.permissions_json || "[]"),
      exp: decoded.exp
    };
    next();
  };
}
function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.auth) {
      res.status(401).json({ error: "Authentification requise" });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({ error: "Acc\xE8s refus\xE9 pour ce r\xF4le" });
      return;
    }
    next();
  };
}
function hasMerchantPermission(auth, targetMerchantId, permission) {
  if (auth.role === "super_admin") return true;
  if (auth.merchantId !== targetMerchantId) return false;
  if (auth.role === "merchant") return true;
  if (auth.role === "employee") {
    if (!permission) return true;
    return auth.permissions.includes(permission);
  }
  return false;
}
function makeRequireBridgeAuth(db2) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || "";
    const rawToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : String(req.headers["x-bridge-token"] || "").trim();
    if (!rawToken || !rawToken.startsWith("qpb_")) {
      res.status(401).json({ error: "Jeton QR Print Bridge manquant ou invalide" });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const station = db2.prepare("SELECT id, merchant_id, name, status FROM bridge_stations WHERE token_hash = ?").get(tokenHash);
    if (!station || station.status === "revoked") {
      res.status(401).json({ error: "Station r\xE9voqu\xE9e ou jeton non reconnu" });
      return;
    }
    req.bridgeAuth = {
      stationId: station.id,
      merchantId: station.merchant_id,
      stationName: station.name
    };
    next();
  };
}

// server/service.ts
import crypto3 from "node:crypto";

// src/utils/pricing.ts
function parsePageRange(input, totalPages) {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const cleaned = input.trim();
  if (!cleaned) {
    return { valid: false, pages: [], count: 0, error: "Plage de pages vide" };
  }
  const parts = cleaned.split(",");
  const pageSet = /* @__PURE__ */ new Set();
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) {
      return { valid: false, pages: [], count: 0, error: "Virgule superflue dans la plage" };
    }
    if (part.includes("-")) {
      const bounds = part.split("-").map((s) => s.trim());
      if (bounds.length !== 2 || !bounds[0] || !bounds[1]) {
        return { valid: false, pages: [], count: 0, error: `Plage invalide: "${part}"` };
      }
      const start = Number(bounds[0]);
      const end = Number(bounds[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1 || start > end) {
        return { valid: false, pages: [], count: 0, error: `Intervalle invalide: "${part}"` };
      }
      if (end > safeTotal) {
        return {
          valid: false,
          pages: [],
          count: 0,
          error: `La page ${end} d\xE9passe le total (${safeTotal})`
        };
      }
      for (let p = start; p <= end; p++) {
        pageSet.add(p);
      }
    } else {
      const num = Number(part);
      if (!Number.isInteger(num) || num < 1) {
        return { valid: false, pages: [], count: 0, error: `Num\xE9ro invalide: "${part}"` };
      }
      if (num > safeTotal) {
        return {
          valid: false,
          pages: [],
          count: 0,
          error: `La page ${num} d\xE9passe le total (${safeTotal})`
        };
      }
      pageSet.add(num);
    }
  }
  const pages = Array.from(pageSet).sort((a, b) => a - b);
  return { valid: true, pages, count: pages.length };
}
function calculateOrderPrice(input) {
  const copies = Math.floor(Number(input.copies));
  if (!Number.isFinite(copies) || copies < 1 || copies > 500) {
    return {
      valid: false,
      error: "Le nombre de copies doit \xEAtre compris entre 1 et 500",
      matchedRuleId: null,
      unitPriceDa: 0,
      selectedPageCount: 0,
      billableSheets: 0,
      copies: 0,
      totalPriceDa: 0
    };
  }
  let selectedPageCount = Math.max(1, Math.floor(input.totalPages || 1));
  if (input.pageSelection === "custom" || input.pageSelection === "selected") {
    const parsed = parsePageRange(input.customPages, input.totalPages || 1);
    if (!parsed.valid) {
      return {
        valid: false,
        error: parsed.error,
        matchedRuleId: null,
        unitPriceDa: 0,
        selectedPageCount: 0,
        billableSheets: 0,
        copies,
        totalPriceDa: 0
      };
    }
    selectedPageCount = parsed.count;
  }
  const activeRules = input.rules.filter((r) => r.active);
  const exact = activeRules.find(
    (r) => r.serviceType === input.serviceType && r.paperFormat === input.paperFormat && r.colorMode === input.colorMode && r.sidesMode === input.sidesMode
  );
  if (!exact) {
    return {
      valid: false,
      error: `Aucun tarif actif configur\xE9 pour ${input.serviceType} \xB7 ${input.paperFormat} \xB7 ${input.colorMode === "color" ? "Couleur" : "N&B"} \xB7 ${input.sidesMode === "duplex" ? "Recto verso" : "Recto"}`,
      matchedRuleId: null,
      unitPriceDa: 0,
      selectedPageCount,
      billableSheets: 0,
      copies,
      totalPriceDa: 0
    };
  }
  const billableSheets = input.sidesMode === "duplex" && input.serviceType !== "scan" ? Math.ceil(selectedPageCount / 2) : selectedPageCount;
  const totalPriceDa = Math.round(exact.unitPriceDa * billableSheets * copies * 100) / 100;
  return {
    valid: true,
    matchedRuleId: exact.id,
    unitPriceDa: exact.unitPriceDa,
    selectedPageCount,
    billableSheets,
    copies,
    totalPriceDa
  };
}
var ALLOWED_RECHARGE_AMOUNTS = [500, 1e3, 2e3];
function calculateCreditSaleSplit(faceAmountDa) {
  if (!ALLOWED_RECHARGE_AMOUNTS.includes(faceAmountDa)) {
    return {
      valid: false,
      faceAmountDa,
      merchantDebitDa: 0,
      commissionDa: 0,
      clientCreditDa: 0,
      error: "Montant non autoris\xE9. Valeurs accept\xE9es : 500, 1 000 ou 2 000 DA."
    };
  }
  const merchantDebitDa = Math.round(faceAmountDa * 0.9);
  const commissionDa = faceAmountDa - merchantDebitDa;
  return {
    valid: true,
    faceAmountDa,
    merchantDebitDa,
    commissionDa,
    clientCreditDa: faceAmountDa
  };
}
function classifyFileExtension(filename) {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "xlsx") return "xlsx";
  if (ext === "jpg" || ext === "jpeg") return "jpg";
  if (ext === "png") return "png";
  return null;
}
function estimatePdfPageCount(bytes) {
  const text = new TextDecoder("latin1").decode(bytes);
  const countMatches = text.match(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g);
  if (countMatches && countMatches.length > 0) {
    let maxCount = 0;
    for (const m of countMatches) {
      const c = m.match(/\/Count\s+(\d+)/);
      if (c) {
        const val = Number(c[1]);
        if (val > maxCount && val < 5e3) maxCount = val;
      }
    }
    if (maxCount > 0) return maxCount;
  }
  const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
  if (pageMatches && pageMatches.length > 0) return pageMatches.length;
  return 1;
}

// server/service.ts
var ServiceError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};
function logAudit(db2, actor, merchantId, action, targetType, targetId, details) {
  db2.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, merchant_id, action, target_type, target_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId("aud"),
    actor.id,
    actor.name,
    actor.role,
    merchantId,
    action,
    targetType,
    targetId,
    details,
    (/* @__PURE__ */ new Date()).toISOString()
  );
}
function pushNotification(db2, opts) {
  db2.prepare(`
    INSERT INTO notifications (id, user_id, merchant_id, role_scope, severity, title, message, read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    genId("ntf"),
    opts.userId || null,
    opts.merchantId || null,
    opts.roleScope,
    opts.severity,
    opts.title,
    opts.message,
    (/* @__PURE__ */ new Date()).toISOString()
  );
}
function getShopPricingRules(db2, merchantId) {
  const rows = db2.prepare(
    "SELECT * FROM pricing_rules WHERE merchant_id = ? ORDER BY service_type, paper_format, color_mode, sides_mode"
  ).all(merchantId);
  return rows.map((r) => ({
    id: r.id,
    merchantId: r.merchant_id,
    serviceType: r.service_type,
    paperFormat: r.paper_format,
    colorMode: r.color_mode,
    sidesMode: r.sides_mode,
    unitPriceDa: r.unit_price_da,
    effectiveFrom: r.effective_from,
    active: Boolean(r.active),
    updatedAt: r.updated_at
  }));
}
function createOrderAtomic(db2, input) {
  return runInTransaction(db2, () => {
    const shop = db2.prepare("SELECT id, name, status, auto_print FROM shops WHERE id = ?").get(input.merchantId);
    if (!shop || shop.status !== "active") {
      throw new ServiceError("Commerce introuvable ou temporairement suspendu", 404);
    }
    const validFiles = [];
    if (input.fileIds && input.fileIds.length > 0) {
      for (const fid of input.fileIds) {
        const f = db2.prepare("SELECT id, page_count, original_name, owner_user_id FROM order_files WHERE id = ?").get(fid);
        if (!f || f.owner_user_id !== input.clientId) {
          throw new ServiceError("Fichier introuvable ou acc\xE8s refus\xE9", 403);
        }
        validFiles.push(f);
      }
    }
    const totalPages = validFiles.length > 0 ? validFiles.reduce((acc, f) => acc + Math.max(1, f.page_count), 0) : Math.max(1, Math.floor(Number(input.totalPagesOverride || 1)));
    const rules = getShopPricingRules(db2, input.merchantId);
    const calc = calculateOrderPrice({
      rules,
      serviceType: input.serviceType,
      paperFormat: input.paperFormat,
      colorMode: input.colorMode,
      sidesMode: input.sidesMode,
      totalPages,
      pageSelection: input.pageSelection,
      customPages: input.customPages,
      copies: input.copies
    });
    if (!calc.valid) {
      throw new ServiceError(calc.error || "Configuration tarifaire invalide", 400);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const orderId = genId("ord");
    const reference = genRef("CMD");
    const scanToken = input.serviceType === "scan" ? crypto3.randomBytes(16).toString("hex") : null;
    if (input.paymentMethod === "wallet") {
      const client = db2.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(input.clientId);
      if (!client || client.wallet_balance < calc.totalPriceDa) {
        throw new ServiceError(
          `Solde insuffisant (${client?.wallet_balance ?? 0} DA disponibles pour ${calc.totalPriceDa} DA requis)`,
          400
        );
      }
      const newBalance = Math.round(client.wallet_balance - calc.totalPriceDa);
      db2.prepare("UPDATE users SET wallet_balance = ? WHERE id = ?").run(newBalance, input.clientId);
      db2.prepare(`
        INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
        VALUES (?, ?, ?, ?, 'order_payment', ?, 'debit', ?, ?, ?, ?)
      `).run(
        genId("tx"),
        genRef("TXN"),
        shop.id,
        input.clientId,
        Math.round(calc.totalPriceDa),
        newBalance,
        reference,
        `Paiement commande ${reference}`,
        now
      );
    }
    const shouldAutoQueue = input.paymentMethod === "wallet" && Boolean(shop.auto_print);
    const initialStatus = shouldAutoQueue ? "queued_bridge" : "pending";
    let stationId = null;
    let printerId = null;
    if (shouldAutoQueue) {
      const targetDeviceType = input.serviceType === "scan" ? "scanner" : "printer";
      const defaultDevice = db2.prepare(
        `SELECT id, station_id FROM bridge_devices
           WHERE merchant_id = ? AND device_type = ? AND enabled = 1 AND status = 'online'
           ORDER BY is_default DESC, updated_at DESC LIMIT 1`
      ).get(shop.id, targetDeviceType);
      const onlineStation = defaultDevice ? { id: defaultDevice.station_id } : db2.prepare(
        "SELECT id FROM bridge_stations WHERE merchant_id = ? AND status = 'online' ORDER BY last_heartbeat_at DESC LIMIT 1"
      ).get(shop.id);
      stationId = onlineStation?.id || null;
      printerId = defaultDevice?.id || null;
    }
    db2.prepare(`
      INSERT INTO orders (id, reference, merchant_id, client_id, service_type, template_type, paper_format, color_mode, sides_mode, orientation, page_selection, custom_pages, selected_page_count, copies, fit_mode, unit_price_da, total_price_da, payment_method, status, station_id, printer_id, scan_download_token, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      reference,
      shop.id,
      input.clientId,
      input.serviceType,
      input.templateType || null,
      input.paperFormat,
      input.colorMode,
      input.sidesMode,
      input.orientation,
      input.pageSelection,
      input.customPages || "",
      calc.selectedPageCount,
      calc.copies,
      input.fitMode,
      calc.unitPriceDa,
      calc.totalPriceDa,
      input.paymentMethod,
      initialStatus,
      stationId,
      printerId,
      scanToken,
      now,
      now
    );
    for (const f of validFiles) {
      db2.prepare("UPDATE order_files SET order_id = ?, merchant_id = ? WHERE id = ?").run(
        orderId,
        shop.id,
        f.id
      );
    }
    db2.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      genId("evt"),
      orderId,
      input.paymentMethod === "wallet" ? `Commande cr\xE9\xE9e et pay\xE9e par cr\xE9dits (${input.serviceType}) \xB7 ${calc.totalPriceDa} DA` : `Commande cr\xE9\xE9e \u2014 paiement au comptoir (${input.serviceType}) \xB7 ${calc.totalPriceDa} DA`,
      input.clientId,
      input.clientName,
      now
    );
    let autoTaskId = null;
    if (shouldAutoQueue) {
      autoTaskId = genId("tsk");
      db2.prepare(`
        INSERT INTO bridge_tasks (id, order_id, order_reference, merchant_id, station_id, device_id, task_type, status, attempts, max_attempts, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, 3, ?, ?, ?)
      `).run(
        autoTaskId,
        orderId,
        reference,
        shop.id,
        stationId,
        printerId,
        input.serviceType,
        JSON.stringify({
          paperFormat: input.paperFormat,
          colorMode: input.colorMode,
          sidesMode: input.sidesMode,
          copies: calc.copies
        }),
        now,
        now
      );
      db2.prepare(`
        INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
        VALUES (?, ?, 'queued_bridge', ?, ?, 'QR Print Auto-Print', ?)
      `).run(
        genId("evt"),
        orderId,
        "Envoy\xE9e automatiquement vers QR Print Bridge (mode libre-service, pay\xE9e par cr\xE9dits)",
        input.clientId,
        now
      );
    }
    pushNotification(db2, {
      userId: input.clientId,
      merchantId: shop.id,
      roleScope: "client",
      severity: "info",
      title: shouldAutoQueue ? `Commande ${reference} envoy\xE9e \xE0 l\u2019imprimante` : `Commande ${reference} re\xE7ue`,
      message: shouldAutoQueue ? `Pay\xE9e par cr\xE9dits (${calc.totalPriceDa} DA) \u2014 impression automatique en cours chez ${shop.name}.` : `En attente de validation et paiement au comptoir chez ${shop.name} (${calc.totalPriceDa} DA).`
    });
    pushNotification(db2, {
      merchantId: shop.id,
      roleScope: "merchant",
      severity: "info",
      title: shouldAutoQueue ? `Commande auto-lanc\xE9e ${reference}` : `Nouvelle commande ${reference} (comptoir)`,
      message: shouldAutoQueue ? `${input.clientName} \xB7 Pay\xE9e par cr\xE9dits (${calc.totalPriceDa} DA) \xB7 Envoy\xE9e \xE0 Bridge.` : `${input.clientName} \xB7 ${input.serviceType} \xB7 ${calc.totalPriceDa} DA \xB7 Paiement au comptoir.`
    });
    return {
      orderId,
      reference,
      totalPriceDa: calc.totalPriceDa,
      unitPriceDa: calc.unitPriceDa,
      scanToken,
      status: initialStatus,
      autoQueued: shouldAutoQueue,
      taskId: autoTaskId
    };
  });
}
var ALLOWED_ORDER_TRANSITIONS = {
  pending: ["confirmed", "on_hold", "refused", "queued_bridge"],
  on_hold: ["confirmed", "refused", "queued_bridge"],
  confirmed: ["queued_bridge", "printing", "ready", "on_hold", "refused", "error"],
  queued_bridge: ["printing", "ready", "error", "on_hold"],
  printing: ["ready", "completed", "error"],
  error: ["queued_bridge", "on_hold", "refused", "ready"],
  ready: ["completed"],
  completed: [],
  refused: []
};
function transitionOrderStatus(db2, opts) {
  return runInTransaction(db2, () => {
    const order = db2.prepare("SELECT id, reference, merchant_id, client_id, status, service_type, paper_format, color_mode, sides_mode, copies, total_price_da, payment_method FROM orders WHERE id = ?").get(opts.orderId);
    if (!order) throw new ServiceError("Commande introuvable", 404);
    const allowed = ALLOWED_ORDER_TRANSITIONS[order.status] || [];
    if (!allowed.includes(opts.nextStatus)) {
      throw new ServiceError(
        `Transition non autoris\xE9e : ${order.status} \u2192 ${opts.nextStatus}`,
        409
      );
    }
    if (opts.nextStatus === "refused" && !opts.refusalReason?.trim()) {
      throw new ServiceError("Un motif de refus est obligatoire", 400);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db2.prepare(`
      UPDATE orders
      SET status = ?,
          refusal_reason = COALESCE(?, refusal_reason),
          error_message = ?,
          station_id = COALESCE(?, station_id),
          printer_id = COALESCE(?, printer_id),
          updated_at = ?
      WHERE id = ?
    `).run(
      opts.nextStatus,
      opts.refusalReason || null,
      opts.errorMessage || null,
      opts.stationId || null,
      opts.printerId || null,
      now,
      order.id
    );
    if (opts.nextStatus === "refused" && order.payment_method === "wallet") {
      const cli = db2.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(order.client_id);
      if (cli) {
        const refunded = Math.round(cli.wallet_balance + order.total_price_da);
        db2.prepare("UPDATE users SET wallet_balance = ? WHERE id = ?").run(refunded, order.client_id);
        db2.prepare(`
          INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
          VALUES (?, ?, ?, ?, 'order_refund', ?, 'credit', ?, ?, ?, ?)
        `).run(
          genId("tx"),
          genRef("RFD"),
          order.merchant_id,
          order.client_id,
          Math.round(order.total_price_da),
          refunded,
          order.reference,
          `Remboursement suite au refus de ${order.reference}`,
          now
        );
      }
    }
    let createdTaskId = null;
    if (opts.nextStatus === "queued_bridge") {
      const onlineStation = db2.prepare(
        "SELECT id FROM bridge_stations WHERE merchant_id = ? AND status = 'online' LIMIT 1"
      ).get(order.merchant_id);
      createdTaskId = genId("tsk");
      const targetDevice = opts.printerId ? db2.prepare(
        "SELECT id, station_id FROM bridge_devices WHERE id = ? AND merchant_id = ?"
      ).get(opts.printerId, order.merchant_id) : void 0;
      db2.prepare(`
        INSERT INTO bridge_tasks (id, order_id, order_reference, merchant_id, station_id, device_id, task_type, status, attempts, max_attempts, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, 3, ?, ?, ?)
      `).run(
        createdTaskId,
        order.id,
        order.reference,
        order.merchant_id,
        targetDevice?.station_id || opts.stationId || onlineStation?.id || null,
        targetDevice?.id || null,
        order.service_type,
        JSON.stringify({
          paperFormat: order.paper_format,
          colorMode: order.color_mode,
          sidesMode: order.sides_mode,
          copies: order.copies
        }),
        now,
        now
      );
    }
    const eventNote = opts.note || (opts.nextStatus === "refused" ? `Refus\xE9e : ${opts.refusalReason}` : opts.nextStatus === "error" ? `Erreur : ${opts.errorMessage || "Erreur mat\xE9rielle"}` : `Statut mis \xE0 jour : ${opts.nextStatus}`);
    db2.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(genId("evt"), order.id, opts.nextStatus, eventNote, opts.actor.id, opts.actor.name, now);
    const statusLabels = {
      confirmed: "Commande confirm\xE9e",
      queued_bridge: "Envoy\xE9e vers QR Print Bridge",
      printing: "Impression en cours",
      ready: "Commande pr\xEAte \xE0 r\xE9cup\xE9rer",
      completed: "Retrait confirm\xE9",
      refused: "Commande refus\xE9e",
      error: "Erreur d\u2019impression",
      on_hold: "Commande mise en attente"
    };
    pushNotification(db2, {
      userId: order.client_id,
      merchantId: order.merchant_id,
      roleScope: "client",
      severity: opts.nextStatus === "error" || opts.nextStatus === "refused" ? "error" : opts.nextStatus === "ready" || opts.nextStatus === "completed" ? "success" : "info",
      title: `${statusLabels[opts.nextStatus] || opts.nextStatus} \xB7 ${order.reference}`,
      message: eventNote
    });
    logAudit(
      db2,
      opts.actor,
      order.merchant_id,
      `order.${opts.nextStatus}`,
      "order",
      order.id,
      `${order.reference} : ${order.status} \u2192 ${opts.nextStatus} (${eventNote})`
    );
    return { orderId: order.id, status: opts.nextStatus, taskId: createdTaskId };
  });
}
function sellCreditAtomic(db2, opts) {
  const split = calculateCreditSaleSplit(opts.faceAmountDa);
  if (!split.valid) {
    throw new ServiceError(split.error || "Montant invalide", 400);
  }
  return runInTransaction(db2, () => {
    const shop = db2.prepare("SELECT id, name, credit_stock_da, commission_total_da, credits_sold_da, status FROM shops WHERE id = ?").get(opts.merchantId);
    if (!shop || shop.status !== "active") {
      throw new ServiceError("Commerce introuvable ou suspendu", 404);
    }
    if (shop.credit_stock_da < split.merchantDebitDa) {
      throw new ServiceError(
        `Stock de cr\xE9dits insuffisant (${shop.credit_stock_da} DA disponibles, ${split.merchantDebitDa} DA requis pour une recharge de ${split.faceAmountDa} DA).`,
        409
      );
    }
    const q = opts.clientIdentifier.trim().toLowerCase();
    const client = db2.prepare(
      "SELECT id, name, email, phone, wallet_balance, role FROM users WHERE LOWER(email) = ? OR id = ? OR REPLACE(phone, ' ', '') = REPLACE(?, ' ', '')"
    ).get(q, opts.clientIdentifier.trim(), opts.clientIdentifier.trim());
    if (!client) {
      throw new ServiceError(`Client introuvable pour "${opts.clientIdentifier}"`, 404);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const saleRef = genRef("REC");
    const newStock = shop.credit_stock_da - split.merchantDebitDa;
    const newCommission = shop.commission_total_da + split.commissionDa;
    const newSold = shop.credits_sold_da + split.faceAmountDa;
    const newClientBalance = client.wallet_balance + split.clientCreditDa;
    db2.prepare(`
      UPDATE shops
      SET credit_stock_da = ?, commission_total_da = ?, credits_sold_da = ?
      WHERE id = ?
    `).run(newStock, newCommission, newSold, shop.id);
    db2.prepare("UPDATE users SET wallet_balance = ? WHERE id = ?").run(newClientBalance, client.id);
    const insertTx = db2.prepare(`
      INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTx.run(
      genId("tx"),
      `${saleRef}-DEB`,
      shop.id,
      null,
      "stock_debit_sale",
      split.merchantDebitDa,
      "debit",
      newStock,
      saleRef,
      `D\xE9bit stock 90% pour recharge client ${client.name} (${split.faceAmountDa} DA)`,
      now
    );
    insertTx.run(
      genId("tx"),
      `${saleRef}-CLI`,
      shop.id,
      client.id,
      "client_topup",
      split.clientCreditDa,
      "credit",
      newClientBalance,
      saleRef,
      `Recharge QR Print Credit via ${shop.name}`,
      now
    );
    insertTx.run(
      genId("tx"),
      `${saleRef}-COM`,
      shop.id,
      null,
      "commission_earned",
      split.commissionDa,
      "credit",
      newCommission,
      saleRef,
      `Commission 10% sur recharge ${saleRef}`,
      now
    );
    pushNotification(db2, {
      userId: client.id,
      merchantId: shop.id,
      roleScope: "client",
      severity: "success",
      title: `Recharge de ${split.clientCreditDa} DA effectu\xE9e`,
      message: `Nouveau solde : ${newClientBalance} DA (R\xE9f: ${saleRef}).`
    });
    if (newStock < 2e3) {
      pushNotification(db2, {
        merchantId: shop.id,
        roleScope: "merchant",
        severity: "warning",
        title: "Stock de cr\xE9dits faible",
        message: `Il reste ${newStock} DA en stock. Pensez \xE0 demander un approvisionnement.`
      });
    }
    logAudit(
      db2,
      opts.actor,
      shop.id,
      "credit.sale",
      "wallet_transaction",
      saleRef,
      `Recharge ${split.faceAmountDa} DA \u2192 ${client.email} (d\xE9bit ${split.merchantDebitDa} DA, commission ${split.commissionDa} DA)`
    );
    return {
      reference: saleRef,
      faceAmountDa: split.faceAmountDa,
      merchantDebitDa: split.merchantDebitDa,
      commissionDa: split.commissionDa,
      clientName: client.name,
      clientEmail: client.email,
      clientBalanceAfterDa: newClientBalance,
      merchantStockAfterDa: newStock,
      createdAt: now
    };
  });
}
function reviewProcurementAtomic(db2, opts) {
  return runInTransaction(db2, () => {
    const reqRow = db2.prepare("SELECT id, reference, merchant_id, amount_da, status FROM procurement_requests WHERE id = ?").get(opts.requestId);
    if (!reqRow) throw new ServiceError("Demande d\u2019approvisionnement introuvable", 404);
    if (reqRow.status === "approved" || reqRow.status === "rejected") {
      throw new ServiceError("Cette demande a d\xE9j\xE0 \xE9t\xE9 cl\xF4tur\xE9e", 409);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db2.prepare(`
      UPDATE procurement_requests
      SET status = ?, reviewed_by = ?, review_note = ?, updated_at = ?
      WHERE id = ?
    `).run(opts.nextStatus, opts.actor.name, opts.reviewNote || null, now, reqRow.id);
    let newStock = null;
    if (opts.nextStatus === "approved") {
      const shop = db2.prepare("SELECT credit_stock_da, name FROM shops WHERE id = ?").get(reqRow.merchant_id);
      if (!shop) throw new ServiceError("Commerce associ\xE9 introuvable", 404);
      newStock = shop.credit_stock_da + reqRow.amount_da;
      db2.prepare("UPDATE shops SET credit_stock_da = ? WHERE id = ?").run(newStock, reqRow.merchant_id);
      db2.prepare(`
        INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
        VALUES (?, ?, ?, NULL, 'stock_procurement', ?, 'credit', ?, ?, ?, ?)
      `).run(
        genId("tx"),
        genRef("STK"),
        reqRow.merchant_id,
        reqRow.amount_da,
        newStock,
        reqRow.reference,
        `Approvisionnement valid\xE9 par ${opts.actor.name}`,
        now
      );
      pushNotification(db2, {
        merchantId: reqRow.merchant_id,
        roleScope: "merchant",
        severity: "success",
        title: `Approvisionnement ${reqRow.reference} valid\xE9`,
        message: `+${reqRow.amount_da} DA ajout\xE9s \xE0 votre stock (Nouveau stock : ${newStock} DA).`
      });
    } else if (opts.nextStatus === "rejected") {
      pushNotification(db2, {
        merchantId: reqRow.merchant_id,
        roleScope: "merchant",
        severity: "error",
        title: `Approvisionnement ${reqRow.reference} refus\xE9`,
        message: opts.reviewNote || "Justificatif insuffisant ou paiement non re\xE7u."
      });
    }
    logAudit(
      db2,
      opts.actor,
      reqRow.merchant_id,
      `procurement.${opts.nextStatus}`,
      "procurement_request",
      reqRow.id,
      `${reqRow.reference} (${reqRow.amount_da} DA) \u2192 ${opts.nextStatus}`
    );
    return { id: reqRow.id, reference: reqRow.reference, status: opts.nextStatus, newStockDa: newStock };
  });
}
function createBridgePairingCode(db2, merchantId, stationName, createdBy) {
  const code = `QPB-${crypto3.randomBytes(3).toString("hex").toUpperCase()}-${crypto3.randomBytes(2).toString("hex").toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 15 * 6e4).toISOString();
  db2.prepare(`
    INSERT INTO bridge_pairing_codes (code, merchant_id, station_name, created_by, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(code, merchantId, stationName.trim() || "Station principale", createdBy, expiresAt);
  return { code, stationName: stationName.trim() || "Station principale", expiresAt };
}
function exchangePairingCode(db2, opts) {
  return runInTransaction(db2, () => {
    const row = db2.prepare("SELECT code, merchant_id, station_name, expires_at, used_at FROM bridge_pairing_codes WHERE code = ?").get(opts.code.trim().toUpperCase());
    if (!row) throw new ServiceError("Code d\u2019association introuvable", 404);
    if (row.used_at) throw new ServiceError("Ce code d\u2019association a d\xE9j\xE0 \xE9t\xE9 utilis\xE9", 409);
    if (new Date(row.expires_at).getTime() < Date.now()) {
      throw new ServiceError("Ce code d\u2019association a expir\xE9 (validit\xE9 15 min)", 410);
    }
    const rawToken = `qpb_${crypto3.randomBytes(24).toString("base64url")}`;
    const tokenPrefix = rawToken.slice(0, 12);
    const tokenHash = hashToken(rawToken);
    const stationId = genId("stn");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db2.prepare("UPDATE bridge_pairing_codes SET used_at = ? WHERE code = ?").run(now, row.code);
    db2.prepare(`
      INSERT INTO bridge_stations (id, merchant_id, name, hostname, os_platform, daemon_version, token_prefix, token_hash, status, last_heartbeat_at, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)
    `).run(
      stationId,
      row.merchant_id,
      row.station_name,
      opts.hostname || "unknown-host",
      opts.osPlatform || "linux",
      opts.daemonVersion || "1.0.0",
      tokenPrefix,
      tokenHash,
      now,
      opts.ipAddress || null,
      now
    );
    logAudit(
      db2,
      { id: null, name: `Bridge:${row.station_name}`, role: "bridge" },
      row.merchant_id,
      "bridge.paired",
      "bridge_station",
      stationId,
      `Station ${row.station_name} associ\xE9e (${opts.hostname} \xB7 ${opts.osPlatform})`
    );
    return { stationId, merchantId: row.merchant_id, stationName: row.station_name, token: rawToken, tokenPrefix };
  });
}
function leaseNextBridgeTask(db2, stationId, merchantId, leaseDurationSec = 120) {
  return runInTransaction(db2, () => {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    db2.prepare(`
      UPDATE bridge_tasks
      SET status = 'pending', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE merchant_id = ? AND status = 'leased' AND lease_expires_at < ? AND attempts < max_attempts
    `).run(nowIso, merchantId, nowIso);
    const candidate = db2.prepare(`
        SELECT * FROM bridge_tasks
        WHERE merchant_id = ?
          AND status = 'pending'
          AND (station_id IS NULL OR station_id = ?)
          AND attempts < max_attempts
        ORDER BY created_at ASC
        LIMIT 1
      `).get(merchantId, stationId);
    if (!candidate) return null;
    const leaseToken = `lse_${crypto3.randomBytes(12).toString("hex")}`;
    const leaseExpiresAt = new Date(Date.now() + leaseDurationSec * 1e3).toISOString();
    const res = db2.prepare(`
        UPDATE bridge_tasks
        SET status = 'leased', station_id = ?, lease_token = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(stationId, leaseToken, leaseExpiresAt, nowIso, String(candidate.id));
    if (res.changes === 0) return null;
    const files = db2.prepare("SELECT id, original_name, mime_type, file_type, page_count, size_bytes FROM order_files WHERE order_id = ?").all(String(candidate.order_id));
    return {
      taskId: String(candidate.id),
      orderId: String(candidate.order_id),
      orderReference: String(candidate.order_reference),
      taskType: String(candidate.task_type),
      deviceId: candidate.device_id ? String(candidate.device_id) : null,
      leaseToken,
      leaseExpiresAt,
      payload: JSON.parse(String(candidate.payload_json || "{}")),
      files
    };
  });
}
function reportBridgeTaskStatus(db2, opts) {
  return runInTransaction(db2, () => {
    const task = db2.prepare("SELECT * FROM bridge_tasks WHERE id = ? AND merchant_id = ?").get(opts.taskId, opts.merchantId);
    if (!task) throw new ServiceError("T\xE2che introuvable", 404);
    if (!task.lease_token || task.lease_token !== opts.leaseToken) {
      throw new ServiceError("Jeton de bail (leaseToken) invalide ou expir\xE9", 409);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db2.prepare(`
      UPDATE bridge_tasks
      SET status = ?, last_error = ?, result_url = COALESCE(?, result_url), updated_at = ?
      WHERE id = ?
    `).run(opts.status, opts.errorMessage || null, opts.resultUrl || null, now, task.id);
    const orderStatusMap = {
      printing: "printing",
      scanning: "printing",
      completed: "ready",
      failed: "error"
    };
    const nextOrderStatus = orderStatusMap[opts.status];
    db2.prepare("UPDATE orders SET status = ?, error_message = ?, updated_at = ? WHERE id = ?").run(
      nextOrderStatus,
      opts.errorMessage || null,
      now,
      task.order_id
    );
    db2.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, NULL, 'QR Print Bridge', ?)
    `).run(
      genId("evt"),
      task.order_id,
      nextOrderStatus,
      opts.status === "completed" ? "T\xE2che ex\xE9cut\xE9e par le mat\xE9riel local \u2014 document pr\xEAt" : opts.status === "failed" ? `\xC9chec Bridge : ${opts.errorMessage || "Erreur p\xE9riph\xE9rique"}` : "Ex\xE9cution mat\xE9rielle en cours via QR Print Bridge",
      now
    );
    const order = db2.prepare("SELECT client_id FROM orders WHERE id = ?").get(task.order_id);
    if (order) {
      pushNotification(db2, {
        userId: order.client_id,
        merchantId: opts.merchantId,
        roleScope: "client",
        severity: opts.status === "failed" ? "error" : opts.status === "completed" ? "success" : "info",
        title: opts.status === "completed" ? `Commande ${task.order_reference} pr\xEAte` : opts.status === "failed" ? `Erreur mat\xE9rielle \xB7 ${task.order_reference}` : `Impression en cours \xB7 ${task.order_reference}`,
        message: opts.errorMessage || "Mise \xE0 jour re\xE7ue depuis la station QR Print Bridge."
      });
    }
    return { taskId: task.id, status: opts.status, orderStatus: nextOrderStatus };
  });
}

// server.ts
var PORT = Number(process.env.PORT || 3e3);
var { db, uploadDir } = createDbContext();
var app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "20mb" }));
var requireAuth = makeRequireAuth(db);
var requireBridgeAuth = makeRequireBridgeAuth(db);
function wrap(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((err) => {
      if (err instanceof ServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("[API Error]", err);
      res.status(500).json({ error: "Erreur interne du serveur" });
    });
  };
}
function mapShopRow(row, includePricing = false) {
  const id = String(row.id);
  const onlineWindow = new Date(Date.now() - 9e4).toISOString();
  const bridgeOnline = db.prepare(
    "SELECT COUNT(*) as c FROM bridge_stations WHERE merchant_id = ? AND status = 'online' AND last_heartbeat_at >= ?"
  ).get(id, onlineWindow);
  const printerOnline = db.prepare(
    "SELECT COUNT(*) as c FROM bridge_devices WHERE merchant_id = ? AND device_type = 'printer' AND enabled = 1 AND status = 'online'"
  ).get(id);
  const scannerOnline = db.prepare(
    "SELECT COUNT(*) as c FROM bridge_devices WHERE merchant_id = ? AND device_type = 'scanner' AND enabled = 1 AND status = 'online'"
  ).get(id);
  return {
    id,
    slug: String(row.slug),
    code: String(row.code),
    name: String(row.name),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name),
    wilaya: String(row.wilaya),
    city: String(row.city),
    address: String(row.address),
    phone: String(row.phone),
    email: String(row.email),
    lat: Number(row.lat),
    lng: Number(row.lng),
    hours: String(row.hours),
    isOpenNow: Boolean(row.is_open_now),
    autoPrint: row.auto_print === void 0 ? true : Boolean(row.auto_print),
    services: JSON.parse(String(row.services_json || "[]")),
    planCode: String(row.plan_code),
    subscriptionStatus: String(row.subscription_status),
    subscriptionEndsAt: String(row.subscription_ends_at),
    status: String(row.status),
    creditStockDa: Number(row.credit_stock_da),
    commissionTotalDa: Number(row.commission_total_da),
    creditsSoldDa: Number(row.credits_sold_da),
    bridgeOnlineCount: bridgeOnline.c,
    printerOnlineCount: printerOnline.c,
    scannerOnlineCount: scannerOnline.c,
    accentColor: String(row.accent_color || "#2563EB"),
    createdAt: String(row.created_at),
    ...includePricing ? { pricingRules: getShopPricingRules(db, id) } : {}
  };
}
function hydrateOrder(row) {
  const id = String(row.id);
  const files = db.prepare(
    "SELECT id, order_id, original_name, stored_name, mime_type, size_bytes, page_count, file_type, created_at FROM order_files WHERE order_id = ?"
  ).all(id);
  const events = db.prepare(
    "SELECT id, order_id, status, note, actor_id, actor_name, created_at FROM order_events WHERE order_id = ? ORDER BY created_at ASC"
  ).all(id);
  const shop = db.prepare("SELECT name FROM shops WHERE id = ?").get(String(row.merchant_id));
  const cli = db.prepare("SELECT name, email FROM users WHERE id = ?").get(String(row.client_id));
  return {
    id,
    reference: String(row.reference),
    merchantId: String(row.merchant_id),
    merchantName: shop?.name || "",
    clientId: String(row.client_id),
    clientName: cli?.name || "",
    clientEmail: cli?.email || "",
    serviceType: String(row.service_type),
    templateType: row.template_type ? String(row.template_type) : null,
    paperFormat: String(row.paper_format),
    colorMode: String(row.color_mode),
    sidesMode: String(row.sides_mode),
    orientation: String(row.orientation),
    pageSelection: String(row.page_selection),
    customPages: String(row.custom_pages || ""),
    selectedPageCount: Number(row.selected_page_count),
    copies: Number(row.copies),
    fitMode: String(row.fit_mode),
    unitPriceDa: Number(row.unit_price_da),
    totalPriceDa: Number(row.total_price_da),
    paymentMethod: String(row.payment_method),
    status: String(row.status),
    refusalReason: row.refusal_reason ? String(row.refusal_reason) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    stationId: row.station_id ? String(row.station_id) : null,
    printerId: row.printer_id ? String(row.printer_id) : null,
    scanDownloadToken: row.scan_download_token ? String(row.scan_download_token) : null,
    files: files.map((f) => ({
      id: String(f.id),
      orderId: String(f.order_id),
      originalName: String(f.original_name),
      storedName: String(f.stored_name),
      mimeType: String(f.mime_type),
      sizeBytes: Number(f.size_bytes),
      pageCount: Number(f.page_count),
      fileType: String(f.file_type),
      createdAt: String(f.created_at)
    })),
    events: events.map((e) => ({
      id: String(e.id),
      orderId: String(e.order_id),
      status: String(e.status),
      note: String(e.note),
      actorId: e.actor_id ? String(e.actor_id) : null,
      actorName: String(e.actor_name),
      createdAt: String(e.created_at)
    })),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}
function mapUserRow(row) {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    phone: String(row.phone || ""),
    role: String(row.role),
    merchantId: row.merchant_id ? String(row.merchant_id) : null,
    permissions: JSON.parse(String(row.permissions_json || "[]")),
    walletBalance: Number(row.wallet_balance || 0),
    language: String(row.language || "fr"),
    active: Boolean(row.active),
    createdAt: String(row.created_at)
  };
}
function safeResolveUpload(storedName) {
  const safeBase = path2.basename(storedName);
  const resolved = path2.resolve(uploadDir, safeBase);
  const baseWithSep = path2.resolve(uploadDir) + path2.sep;
  if (!resolved.startsWith(baseWithSep)) {
    throw new ServiceError("Chemin de fichier non autoris\xE9", 400);
  }
  return resolved;
}
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "QR Print SaaS Backend", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
});
app.get("/api/public/plans", (_req, res) => {
  const rows = db.prepare("SELECT * FROM plans WHERE active = 1 ORDER BY monthly_price_da ASC").all();
  res.json(
    rows.map((p) => ({
      id: String(p.id),
      code: String(p.code),
      name: String(p.name),
      monthlyPriceDa: Number(p.monthly_price_da),
      annualPriceDa: Number(p.annual_price_da),
      maxPrinters: Number(p.max_printers),
      maxStations: Number(p.max_stations),
      maxEmployees: Number(p.max_employees),
      features: JSON.parse(String(p.features_json || "[]")),
      active: Boolean(p.active)
    }))
  );
});
app.get("/api/public/shops", (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const service = String(req.query.service || "").trim();
  const openOnly = req.query.open === "true";
  const colorOnly = req.query.color === "true";
  const formatFilter = String(req.query.format || "").trim();
  const rows = db.prepare("SELECT * FROM shops WHERE status = 'active' ORDER BY name ASC").all();
  let shops = rows.map((r) => {
    const mapped = mapShopRow(r, true);
    return {
      ...mapped,
      creditStockDa: 0,
      commissionTotalDa: 0,
      creditsSoldDa: 0
    };
  });
  if (q) {
    shops = shops.filter(
      (s) => s.name.toLowerCase().includes(q) || s.wilaya.toLowerCase().includes(q) || s.city.toLowerCase().includes(q) || s.address.toLowerCase().includes(q)
    );
  }
  if (service) {
    shops = shops.filter((s) => s.services.includes(service));
  }
  if (openOnly) {
    shops = shops.filter((s) => s.isOpenNow);
  }
  if (colorOnly) {
    shops = shops.filter(
      (s) => (s.pricingRules || []).some((pr) => pr.active && pr.colorMode === "color")
    );
  }
  if (formatFilter) {
    shops = shops.filter(
      (s) => (s.pricingRules || []).some((pr) => pr.active && pr.paperFormat === formatFilter)
    );
  }
  res.json(shops);
});
app.get("/api/public/shops/:idOrSlug", (req, res) => {
  const key = req.params.idOrSlug;
  const row = db.prepare("SELECT * FROM shops WHERE (id = ? OR slug = ? OR code = ?) AND status = ?").get(key, key, key.toUpperCase(), "active");
  if (!row) {
    res.status(404).json({ error: "Commerce introuvable" });
    return;
  }
  const shop = mapShopRow(row, true);
  res.json({
    ...shop,
    creditStockDa: 0,
    commissionTotalDa: 0,
    creditsSoldDa: 0
  });
});
app.post(
  "/api/public/contact",
  wrap((req, res) => {
    const { name, email, phone, subject, message } = req.body || {};
    if (!name?.trim() || !email?.trim() || !message?.trim()) {
      throw new ServiceError("Nom, e-mail et message sont obligatoires", 400);
    }
    const id = genId("msg");
    db.prepare(`
      INSERT INTO contact_messages (id, name, email, phone, subject, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(name).trim().slice(0, 120),
      String(email).trim().slice(0, 160),
      String(phone || "").trim().slice(0, 40),
      String(subject || "Demande g\xE9n\xE9rale").trim().slice(0, 160),
      String(message).trim().slice(0, 2e3),
      (/* @__PURE__ */ new Date()).toISOString()
    );
    pushNotification(db, {
      roleScope: "super_admin",
      severity: "info",
      title: "Nouveau message de contact",
      message: `${name} (${email}) : ${subject || "Contact public"}`
    });
    res.status(201).json({ ok: true, id });
  })
);
app.post(
  "/api/auth/login",
  wrap((req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      throw new ServiceError("E-mail et mot de passe requis", 400);
    }
    const row = db.prepare("SELECT * FROM users WHERE LOWER(email) = ?").get(String(email).trim().toLowerCase());
    if (!row || !verifyPassword(String(password), String(row.password_hash))) {
      throw new ServiceError("Identifiants invalides", 401);
    }
    if (!row.active) {
      throw new ServiceError("Ce compte a \xE9t\xE9 d\xE9sactiv\xE9", 403);
    }
    const user = mapUserRow(row);
    const token = signSessionToken({
      userId: user.id,
      role: user.role,
      merchantId: user.merchantId,
      permissions: user.permissions,
      email: user.email,
      name: user.name
    });
    res.json({ token, user });
  })
);
app.post(
  "/api/auth/register",
  wrap((req, res) => {
    const { name, email, phone, password, accountType, shopName, wilaya, city, address, planCode } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      throw new ServiceError("Nom, e-mail et mot de passe (min. 6 caract\xE8res) requis", 400);
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const exists = db.prepare("SELECT id FROM users WHERE LOWER(email) = ?").get(cleanEmail);
    if (exists) {
      throw new ServiceError("Un compte existe d\xE9j\xE0 avec cet e-mail", 409);
    }
    const result = runInTransaction(db, () => {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const userId = genId("usr");
      const role = accountType === "merchant" ? "merchant" : "client";
      let merchantId = null;
      if (role === "merchant") {
        if (!shopName?.trim() || !wilaya?.trim()) {
          throw new ServiceError("Nom du commerce et wilaya requis pour un compte partenaire", 400);
        }
        merchantId = genId("shop");
        const slug = `${String(shopName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}-${crypto4.randomBytes(2).toString("hex")}`;
        const code = `${String(wilaya).slice(0, 3).toUpperCase()}-${crypto4.randomBytes(2).toString("hex").toUpperCase()}`;
        const chosenPlan = ["STARTER", "BUSINESS", "PRO"].includes(planCode) ? planCode : "STARTER";
        const subEnd = new Date(Date.now() + 30 * 864e5).toISOString();
        db.prepare(`
          INSERT INTO shops (id, slug, code, name, owner_id, owner_name, wilaya, city, address, phone, email, lat, lng, hours, is_open_now, services_json, plan_code, subscription_status, subscription_ends_at, status, credit_stock_da, commission_total_da, credits_sold_da, accent_color, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 36.7538, 3.0588, '08:30 \u2013 19:00', 1, '["print","photocopy","scan"]', ?, 'active', ?, 'active', 0, 0, 0, '#2563EB', ?)
        `).run(
          merchantId,
          slug,
          code,
          String(shopName).trim(),
          userId,
          String(name).trim(),
          String(wilaya).trim(),
          String(city || wilaya).trim(),
          String(address || city || wilaya).trim(),
          String(phone || "").trim(),
          cleanEmail,
          chosenPlan,
          subEnd,
          now
        );
        const insRule = db.prepare(`
          INSERT INTO pricing_rules (id, merchant_id, service_type, paper_format, color_mode, sides_mode, unit_price_da, effective_from, active, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `);
        const base = [
          ["print", "A4", "bw", "simplex", 10],
          ["print", "A4", "bw", "duplex", 15],
          ["print", "A4", "color", "simplex", 40],
          ["print", "A4", "color", "duplex", 70],
          ["print", "A3", "bw", "simplex", 25],
          ["photocopy", "A4", "bw", "simplex", 10],
          ["photocopy", "A4", "bw", "duplex", 15],
          ["scan", "A4", "color", "simplex", 30]
        ];
        for (const r of base) {
          insRule.run(genId("prc"), merchantId, r[0], r[1], r[2], r[3], r[4], now, now);
        }
        pushNotification(db, {
          roleScope: "super_admin",
          severity: "info",
          title: `Nouveau commerce inscrit : ${shopName}`,
          message: `Wilaya ${wilaya} \xB7 Formule ${chosenPlan} (${cleanEmail}).`
        });
      }
      db.prepare(`
        INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 0, 'fr', 1, ?)
      `).run(
        userId,
        cleanEmail,
        String(name).trim(),
        String(phone || "").trim(),
        hashPassword(String(password)),
        role,
        merchantId,
        now
      );
      const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
      return mapUserRow(userRow);
    });
    const token = signSessionToken({
      userId: result.id,
      role: result.role,
      merchantId: result.merchantId,
      permissions: [],
      email: result.email,
      name: result.name
    });
    res.status(201).json({ token, user: result });
  })
);
app.get(
  "/api/auth/me",
  requireAuth,
  wrap((req, res) => {
    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(req.auth.userId);
    res.json({ user: mapUserRow(row) });
  })
);
app.patch(
  "/api/auth/language",
  requireAuth,
  wrap((req, res) => {
    const lang = ["fr", "ar", "en"].includes(req.body?.language) ? req.body.language : "fr";
    db.prepare("UPDATE users SET language = ? WHERE id = ?").run(lang, req.auth.userId);
    res.json({ ok: true, language: lang });
  })
);
app.post(
  "/api/files/upload",
  requireAuth,
  wrap((req, res) => {
    const { fileName, mimeType, base64Data, pageCountHint } = req.body || {};
    if (!fileName || !base64Data) {
      throw new ServiceError("Nom de fichier et contenu requis", 400);
    }
    const fileType = classifyFileExtension(String(fileName));
    if (!fileType) {
      throw new ServiceError(
        "Format non autoris\xE9. Formats accept\xE9s : PDF, DOCX, XLSX, JPG, PNG.",
        400
      );
    }
    const rawBase64 = String(base64Data).includes(",") ? String(base64Data).split(",")[1] : String(base64Data);
    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
      throw new ServiceError("Taille de fichier invalide (max 15 Mo)", 400);
    }
    const fileId = genId("fil");
    const storedName = `${fileId}.${fileType}`;
    const targetPath = safeResolveUpload(storedName);
    fs2.writeFileSync(targetPath, buffer);
    let pageCount = Math.max(1, Math.floor(Number(pageCountHint || 1)));
    if (fileType === "pdf") {
      pageCount = estimatePdfPageCount(buffer);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(`
      INSERT INTO order_files (id, order_id, owner_user_id, merchant_id, original_name, stored_name, mime_type, size_bytes, page_count, file_type, created_at)
      VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fileId,
      req.auth.userId,
      String(fileName).slice(0, 180),
      storedName,
      String(mimeType || "application/octet-stream").slice(0, 120),
      buffer.length,
      pageCount,
      fileType,
      now
    );
    res.status(201).json({
      id: fileId,
      originalName: String(fileName),
      mimeType: String(mimeType || "application/octet-stream"),
      sizeBytes: buffer.length,
      pageCount,
      fileType,
      createdAt: now
    });
  })
);
app.get(
  "/api/files/:id/download",
  requireAuth,
  wrap((req, res) => {
    const f = db.prepare("SELECT * FROM order_files WHERE id = ?").get(req.params.id);
    if (!f) throw new ServiceError("Fichier introuvable", 404);
    const auth = req.auth;
    const isOwner = String(f.owner_user_id) === auth.userId;
    const isMerchantOwner = f.merchant_id && hasMerchantPermission(auth, String(f.merchant_id), "orders.read");
    if (!isOwner && !isMerchantOwner && auth.role !== "super_admin") {
      throw new ServiceError("Acc\xE8s interdit \xE0 ce fichier priv\xE9", 403);
    }
    const filePath = safeResolveUpload(String(f.stored_name));
    if (!fs2.existsSync(filePath)) {
      throw new ServiceError("Contenu physique du fichier introuvable", 404);
    }
    res.setHeader("Content-Type", String(f.mime_type || "application/octet-stream"));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${String(f.original_name).replace(/["\r\n]/g, "")}"`
    );
    fs2.createReadStream(filePath).pipe(res);
  })
);
app.get(
  "/api/scans/download/:token",
  wrap((req, res) => {
    const order = db.prepare("SELECT id, reference, status FROM orders WHERE scan_download_token = ?").get(req.params.token);
    if (!order) throw new ServiceError("Lien de num\xE9risation invalide ou expir\xE9", 404);
    const f = db.prepare("SELECT * FROM order_files WHERE order_id = ? ORDER BY created_at DESC LIMIT 1").get(order.id);
    if (!f) {
      res.status(404).json({ error: "Le scan n\u2019a pas encore \xE9t\xE9 t\xE9l\xE9vers\xE9 par le scanner connect\xE9." });
      return;
    }
    const filePath = safeResolveUpload(String(f.stored_name));
    res.setHeader("Content-Type", String(f.mime_type || "application/pdf"));
    res.setHeader("Content-Disposition", `attachment; filename="${order.reference}-scan.${f.file_type}"`);
    fs2.createReadStream(filePath).pipe(res);
  })
);
app.post(
  "/api/orders/quote",
  wrap((req, res) => {
    const {
      merchantId,
      serviceType,
      paperFormat,
      colorMode,
      sidesMode,
      totalPages,
      pageSelection,
      customPages,
      copies
    } = req.body || {};
    if (!merchantId) throw new ServiceError("Commerce requis", 400);
    const rules = getShopPricingRules(db, String(merchantId));
    const result = calculateOrderPrice({
      rules,
      serviceType: serviceType || "print",
      paperFormat: paperFormat || "A4",
      colorMode: colorMode || "bw",
      sidesMode: sidesMode || "simplex",
      totalPages: Math.max(1, Number(totalPages || 1)),
      pageSelection: pageSelection || "all",
      customPages: String(customPages || ""),
      copies: Math.max(1, Number(copies || 1))
    });
    res.json(result);
  })
);
app.post(
  "/api/orders",
  requireAuth,
  wrap((req, res) => {
    const b = req.body || {};
    const out = createOrderAtomic(db, {
      merchantId: String(b.merchantId || ""),
      clientId: req.auth.userId,
      clientName: req.auth.name,
      serviceType: b.serviceType || "print",
      templateType: b.templateType || null,
      paperFormat: b.paperFormat || "A4",
      colorMode: b.colorMode || "bw",
      sidesMode: b.sidesMode || "simplex",
      orientation: b.orientation || "portrait",
      pageSelection: b.pageSelection || "all",
      customPages: String(b.customPages || ""),
      copies: Number(b.copies || 1),
      fitMode: b.fitMode || "fit",
      paymentMethod: b.paymentMethod === "wallet" ? "wallet" : "counter",
      fileIds: Array.isArray(b.fileIds) ? b.fileIds.map(String) : [],
      totalPagesOverride: Number(b.totalPagesOverride || 1)
    });
    const orderRow = db.prepare("SELECT * FROM orders WHERE id = ?").get(out.orderId);
    res.status(201).json(hydrateOrder(orderRow));
  })
);
app.get(
  "/api/client/orders",
  requireAuth,
  wrap((req, res) => {
    const rows = db.prepare("SELECT * FROM orders WHERE client_id = ? ORDER BY created_at DESC LIMIT 100").all(req.auth.userId);
    res.json(rows.map(hydrateOrder));
  })
);
app.get(
  "/api/orders/:id",
  requireAuth,
  wrap((req, res) => {
    const row = db.prepare("SELECT * FROM orders WHERE id = ? OR reference = ?").get(req.params.id, req.params.id);
    if (!row) throw new ServiceError("Commande introuvable", 404);
    const auth = req.auth;
    const allowed = auth.role === "super_admin" || String(row.client_id) === auth.userId || hasMerchantPermission(auth, String(row.merchant_id), "orders.read");
    if (!allowed) throw new ServiceError("Acc\xE8s non autoris\xE9 \xE0 cette commande", 403);
    res.json(hydrateOrder(row));
  })
);
app.get(
  "/api/client/wallet",
  requireAuth,
  wrap((req, res) => {
    const user = db.prepare("SELECT wallet_balance FROM users WHERE id = ?").get(req.auth.userId);
    const txs = db.prepare(`
        SELECT wt.*, s.name as merchant_name
        FROM wallet_transactions wt
        LEFT JOIN shops s ON s.id = wt.merchant_id
        WHERE wt.user_id = ?
        ORDER BY wt.created_at DESC LIMIT 100
      `).all(req.auth.userId);
    res.json({
      balanceDa: user.wallet_balance,
      transactions: txs.map((t) => ({
        id: String(t.id),
        reference: String(t.reference),
        merchantId: t.merchant_id ? String(t.merchant_id) : null,
        merchantName: t.merchant_name ? String(t.merchant_name) : null,
        userId: t.user_id ? String(t.user_id) : null,
        type: String(t.type),
        amountDa: Number(t.amount_da),
        direction: String(t.direction),
        balanceAfterDa: Number(t.balance_after_da),
        relatedRef: t.related_ref ? String(t.related_ref) : null,
        note: String(t.note),
        createdAt: String(t.created_at)
      }))
    });
  })
);
function requireMerchantScope(req, permission) {
  const auth = req.auth;
  const merchantId = String(
    req.params.merchantId || req.query.merchantId || auth.merchantId || ""
  );
  if (!merchantId) throw new ServiceError("Aucun commerce associ\xE9 \xE0 ce compte", 400);
  if (!hasMerchantPermission(auth, merchantId, permission)) {
    throw new ServiceError("Permission insuffisante pour acc\xE9der \xE0 ce commerce", 403);
  }
  return merchantId;
}
app.get(
  "/api/merchant/overview",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "orders.read");
    const range = String(req.query.range || "30d");
    let sinceIso = new Date(Date.now() - 30 * 864e5).toISOString();
    if (range === "today") {
      const start = /* @__PURE__ */ new Date();
      start.setUTCHours(0, 0, 0, 0);
      sinceIso = start.toISOString();
    } else if (range === "7d") {
      sinceIso = new Date(Date.now() - 7 * 864e5).toISOString();
    }
    const shopRow = db.prepare("SELECT * FROM shops WHERE id = ?").get(merchantId);
    const shop = mapShopRow(shopRow, false);
    const ordersInPeriod = db.prepare("SELECT * FROM orders WHERE merchant_id = ? AND created_at >= ? ORDER BY created_at ASC").all(merchantId, sinceIso);
    const pendingCount = ordersInPeriod.filter(
      (o) => ["pending", "on_hold", "confirmed", "queued_bridge", "printing"].includes(String(o.status))
    ).length;
    const completedCount = ordersInPeriod.filter(
      (o) => ["ready", "completed"].includes(String(o.status))
    ).length;
    const revenueDa = ordersInPeriod.filter((o) => o.status !== "refused").reduce((acc, o) => acc + Number(o.total_price_da || 0), 0);
    const pagesPrinted = ordersInPeriod.filter((o) => ["ready", "completed"].includes(String(o.status))).reduce(
      (acc, o) => acc + Number(o.selected_page_count || 0) * Number(o.copies || 1),
      0
    );
    const dayMap = /* @__PURE__ */ new Map();
    for (const o of ordersInPeriod) {
      const d = String(o.created_at).slice(0, 10);
      const cur = dayMap.get(d) || { date: d, revenueDa: 0, orders: 0, pages: 0 };
      if (o.status !== "refused") cur.revenueDa += Number(o.total_price_da || 0);
      cur.orders += 1;
      cur.pages += Number(o.selected_page_count || 0) * Number(o.copies || 1);
      dayMap.set(d, cur);
    }
    res.json({
      shop,
      range,
      kpis: {
        ordersCount: ordersInPeriod.length,
        pendingCount,
        completedCount,
        revenueDa: Math.round(revenueDa),
        pagesPrinted,
        creditStockDa: shop.creditStockDa,
        commissionTotalDa: shop.commissionTotalDa,
        printersOnline: shop.printerOnlineCount,
        scannersOnline: shop.scannerOnlineCount,
        stationsOnline: shop.bridgeOnlineCount
      },
      series: Array.from(dayMap.values())
    });
  })
);
app.get(
  "/api/merchant/orders",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "orders.read");
    const statusFilter = String(req.query.status || "").trim();
    const search = String(req.query.q || "").trim().toLowerCase();
    let rows = db.prepare("SELECT * FROM orders WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 200").all(merchantId);
    if (statusFilter && statusFilter !== "all") {
      rows = rows.filter((r) => String(r.status) === statusFilter);
    }
    let orders = rows.map(hydrateOrder);
    if (search) {
      orders = orders.filter(
        (o) => o.reference.toLowerCase().includes(search) || o.clientName.toLowerCase().includes(search) || o.clientEmail.toLowerCase().includes(search)
      );
    }
    res.json(orders);
  })
);
app.post(
  "/api/merchant/orders/:id/action",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const order = db.prepare("SELECT merchant_id FROM orders WHERE id = ?").get(req.params.id);
    if (!order) throw new ServiceError("Commande introuvable", 404);
    const nextStatus = String(req.body?.status || "");
    const neededPerm = nextStatus === "queued_bridge" ? "print.dispatch" : "orders.manage";
    if (!hasMerchantPermission(req.auth, order.merchant_id, neededPerm)) {
      throw new ServiceError(`Permission "${neededPerm}" requise pour cette action`, 403);
    }
    const result = transitionOrderStatus(db, {
      orderId: req.params.id,
      nextStatus,
      actor: { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      note: req.body?.note,
      refusalReason: req.body?.refusalReason,
      errorMessage: req.body?.errorMessage,
      stationId: req.body?.stationId,
      printerId: req.body?.printerId
    });
    const updated = db.prepare("SELECT * FROM orders WHERE id = ?").get(req.params.id);
    res.json({ result, order: hydrateOrder(updated) });
  })
);
app.get(
  "/api/merchant/pricing",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "orders.read");
    res.json(getShopPricingRules(db, merchantId));
  })
);
app.put(
  "/api/merchant/pricing",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "pricing.manage");
    const { serviceType, paperFormat, colorMode, sidesMode, unitPriceDa, active } = req.body || {};
    const price = Number(unitPriceDa);
    if (!Number.isFinite(price) || price < 0 || price > 5e4) {
      throw new ServiceError("Prix unitaire invalide", 400);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const existing = db.prepare(
      "SELECT id FROM pricing_rules WHERE merchant_id = ? AND service_type = ? AND paper_format = ? AND color_mode = ? AND sides_mode = ?"
    ).get(merchantId, serviceType, paperFormat, colorMode, sidesMode);
    if (existing) {
      db.prepare(
        "UPDATE pricing_rules SET unit_price_da = ?, active = ?, effective_from = ?, updated_at = ? WHERE id = ?"
      ).run(price, active === false ? 0 : 1, now, now, existing.id);
    } else {
      db.prepare(`
        INSERT INTO pricing_rules (id, merchant_id, service_type, paper_format, color_mode, sides_mode, unit_price_da, effective_from, active, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        genId("prc"),
        merchantId,
        serviceType,
        paperFormat,
        colorMode,
        sidesMode,
        price,
        now,
        active === false ? 0 : 1,
        now
      );
    }
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      merchantId,
      "pricing.updated",
      "pricing_rule",
      `${serviceType}-${paperFormat}-${colorMode}-${sidesMode}`,
      `Nouveau tarif : ${price} DA`
    );
    res.json(getShopPricingRules(db, merchantId));
  })
);
app.get(
  "/api/merchant/credits",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "orders.read");
    const shopRow = db.prepare("SELECT * FROM shops WHERE id = ?").get(merchantId);
    const procurements = db.prepare("SELECT * FROM procurement_requests WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 50").all(merchantId);
    const transactions = db.prepare(
      "SELECT wt.*, u.name as user_name FROM wallet_transactions wt LEFT JOIN users u ON u.id = wt.user_id WHERE wt.merchant_id = ? ORDER BY wt.created_at DESC LIMIT 100"
    ).all(merchantId);
    res.json({
      stockDa: Number(shopRow.credit_stock_da),
      creditsSoldDa: Number(shopRow.credits_sold_da),
      commissionTotalDa: Number(shopRow.commission_total_da),
      procurements: procurements.map((p) => ({
        id: String(p.id),
        reference: String(p.reference),
        merchantId: String(p.merchant_id),
        merchantName: String(shopRow.name),
        amountDa: Number(p.amount_da),
        paymentMethod: String(p.payment_method),
        paymentReference: String(p.payment_reference),
        proofNote: String(p.proof_note || ""),
        comment: String(p.comment || ""),
        status: String(p.status),
        reviewedBy: p.reviewed_by ? String(p.reviewed_by) : null,
        reviewNote: p.review_note ? String(p.review_note) : null,
        createdAt: String(p.created_at),
        updatedAt: String(p.updated_at)
      })),
      transactions: transactions.map((t) => ({
        id: String(t.id),
        reference: String(t.reference),
        merchantId: t.merchant_id ? String(t.merchant_id) : null,
        userId: t.user_id ? String(t.user_id) : null,
        userName: t.user_name ? String(t.user_name) : null,
        type: String(t.type),
        amountDa: Number(t.amount_da),
        direction: String(t.direction),
        balanceAfterDa: Number(t.balance_after_da),
        relatedRef: t.related_ref ? String(t.related_ref) : null,
        note: String(t.note),
        createdAt: String(t.created_at)
      }))
    });
  })
);
app.post(
  "/api/merchant/credits/sell",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "credits.sell");
    const { clientIdentifier, faceAmountDa } = req.body || {};
    if (!clientIdentifier?.trim()) {
      throw new ServiceError("Identifiant client (e-mail, t\xE9l\xE9phone ou ID) requis", 400);
    }
    const receipt = sellCreditAtomic(db, {
      merchantId,
      clientIdentifier: String(clientIdentifier),
      faceAmountDa: Number(faceAmountDa),
      actor: { id: req.auth.userId, name: req.auth.name, role: req.auth.role }
    });
    res.status(201).json(receipt);
  })
);
app.post(
  "/api/merchant/credits/procure",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "credits.procure");
    const { amountDa, paymentMethod, paymentReference, proofNote, comment, asDraft } = req.body || {};
    const amt = Math.floor(Number(amountDa));
    if (!Number.isFinite(amt) || amt < 1e3) {
      throw new ServiceError("Le montant minimum d\u2019approvisionnement est de 1 000 DA", 400);
    }
    if (!paymentReference?.trim() && !asDraft) {
      throw new ServiceError("R\xE9f\xE9rence de paiement requise pour soumettre la demande", 400);
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const id = genId("proc");
    const reference = genRef("APP");
    const status = asDraft ? "draft" : "pending";
    db.prepare(`
      INSERT INTO procurement_requests (id, reference, merchant_id, amount_da, payment_method, payment_reference, proof_note, comment, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      reference,
      merchantId,
      amt,
      String(paymentMethod || "baridimob"),
      String(paymentReference || "").trim(),
      String(proofNote || "").trim(),
      String(comment || "").trim(),
      status,
      now,
      now
    );
    if (!asDraft) {
      pushNotification(db, {
        roleScope: "super_admin",
        severity: "warning",
        title: `Nouvel approvisionnement ${reference}`,
        message: `${amt} DA via ${paymentMethod} (R\xE9f: ${paymentReference}) en attente de validation.`
      });
    }
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      merchantId,
      "procurement.created",
      "procurement_request",
      id,
      `${reference} \xB7 ${amt} DA (${status})`
    );
    res.status(201).json({ id, reference, status, amountDa: amt });
  })
);
app.get(
  "/api/merchant/hardware",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "hardware.read");
    const onlineWindow = new Date(Date.now() - 9e4).toISOString();
    db.prepare(
      "UPDATE bridge_stations SET status = 'offline' WHERE merchant_id = ? AND status = 'online' AND (last_heartbeat_at IS NULL OR last_heartbeat_at < ?)"
    ).run(merchantId, onlineWindow);
    db.prepare(`
      UPDATE bridge_devices SET status = 'offline'
      WHERE merchant_id = ? AND station_id IN (SELECT id FROM bridge_stations WHERE status != 'online')
    `).run(merchantId);
    const stations = db.prepare("SELECT id, merchant_id, name, hostname, os_platform, daemon_version, token_prefix, status, last_heartbeat_at, ip_address, created_at FROM bridge_stations WHERE merchant_id = ? ORDER BY created_at DESC").all(merchantId);
    const devices = db.prepare(`
        SELECT d.*, s.name as station_name
        FROM bridge_devices d
        LEFT JOIN bridge_stations s ON s.id = d.station_id
        WHERE d.merchant_id = ?
        ORDER BY d.device_type, d.name
      `).all(merchantId);
    const tasks = db.prepare("SELECT * FROM bridge_tasks WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 40").all(merchantId);
    res.json({
      stations: stations.map((s) => ({
        id: String(s.id),
        merchantId: String(s.merchant_id),
        name: String(s.name),
        hostname: String(s.hostname),
        osPlatform: String(s.os_platform),
        daemonVersion: String(s.daemon_version),
        tokenPrefix: String(s.token_prefix),
        status: String(s.status),
        lastHeartbeatAt: s.last_heartbeat_at ? String(s.last_heartbeat_at) : null,
        ipAddress: s.ip_address ? String(s.ip_address) : null,
        createdAt: String(s.created_at)
      })),
      devices: devices.map((d) => ({
        id: String(d.id),
        merchantId: String(d.merchant_id),
        stationId: String(d.station_id),
        stationName: d.station_name ? String(d.station_name) : "",
        deviceType: String(d.device_type),
        name: String(d.name),
        model: String(d.model),
        connectionType: String(d.connection_type),
        connectionUri: String(d.connection_uri),
        formats: JSON.parse(String(d.formats_json || '["A4"]')),
        supportsColor: Boolean(d.supports_color),
        supportsDuplex: Boolean(d.supports_duplex),
        maxResolutionDpi: Number(d.max_resolution_dpi || 600),
        isDefault: Boolean(d.is_default),
        enabled: Boolean(d.enabled),
        status: String(d.status),
        lastError: d.last_error ? String(d.last_error) : null,
        tonerPercent: d.toner_percent === null ? null : Number(d.toner_percent),
        paperLevel: d.paper_level ? String(d.paper_level) : null,
        updatedAt: String(d.updated_at)
      })),
      tasks: tasks.map((t) => ({
        id: String(t.id),
        orderId: String(t.order_id),
        orderReference: String(t.order_reference),
        merchantId: String(t.merchant_id),
        stationId: t.station_id ? String(t.station_id) : null,
        deviceId: t.device_id ? String(t.device_id) : null,
        taskType: String(t.task_type),
        status: String(t.status),
        attempts: Number(t.attempts),
        maxAttempts: Number(t.max_attempts),
        lastError: t.last_error ? String(t.last_error) : null,
        payloadJson: String(t.payload_json || "{}"),
        resultUrl: t.result_url ? String(t.result_url) : null,
        createdAt: String(t.created_at),
        updatedAt: String(t.updated_at)
      }))
    });
  })
);
app.post(
  "/api/merchant/bridge/pairing-code",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "hardware.manage");
    const code = createBridgePairingCode(
      db,
      merchantId,
      String(req.body?.stationName || "Station comptoir"),
      req.auth.userId
    );
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      merchantId,
      "bridge.pairing_code_created",
      "bridge_pairing_code",
      code.code,
      `Code g\xE9n\xE9r\xE9 pour "${code.stationName}"`
    );
    res.status(201).json(code);
  })
);
app.post(
  "/api/merchant/bridge/stations/:id/revoke",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "hardware.manage");
    const st = db.prepare("SELECT id, name FROM bridge_stations WHERE id = ? AND merchant_id = ?").get(req.params.id, merchantId);
    if (!st) throw new ServiceError("Station introuvable", 404);
    db.prepare("UPDATE bridge_stations SET status = 'revoked' WHERE id = ?").run(st.id);
    db.prepare("UPDATE bridge_devices SET status = 'offline', enabled = 0 WHERE station_id = ?").run(
      st.id
    );
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      merchantId,
      "bridge.station_revoked",
      "bridge_station",
      st.id,
      `Station r\xE9voqu\xE9e : ${st.name}`
    );
    res.json({ ok: true });
  })
);
app.patch(
  "/api/merchant/hardware/devices/:id",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "hardware.manage");
    const dev = db.prepare("SELECT id, device_type FROM bridge_devices WHERE id = ? AND merchant_id = ?").get(req.params.id, merchantId);
    if (!dev) throw new ServiceError("P\xE9riph\xE9rique introuvable", 404);
    const { isDefault, enabled } = req.body || {};
    if (isDefault === true) {
      db.prepare("UPDATE bridge_devices SET is_default = 0 WHERE merchant_id = ? AND device_type = ?").run(
        merchantId,
        dev.device_type
      );
      db.prepare("UPDATE bridge_devices SET is_default = 1 WHERE id = ?").run(dev.id);
    }
    if (typeof enabled === "boolean") {
      db.prepare("UPDATE bridge_devices SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, dev.id);
    }
    res.json({ ok: true });
  })
);
app.get(
  "/api/merchant/employees",
  requireAuth,
  requireRoles("merchant", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const rows = db.prepare("SELECT * FROM users WHERE merchant_id = ? AND role IN ('merchant','employee') ORDER BY role DESC, name ASC").all(merchantId);
    res.json(rows.map(mapUserRow));
  })
);
app.post(
  "/api/merchant/employees",
  requireAuth,
  requireRoles("merchant", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const { name, email, phone, password, permissions } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      throw new ServiceError("Nom, e-mail et mot de passe (min 6 car.) requis", 400);
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (db.prepare("SELECT id FROM users WHERE LOWER(email) = ?").get(cleanEmail)) {
      throw new ServiceError("Cet e-mail est d\xE9j\xE0 utilis\xE9", 409);
    }
    const id = genId("emp");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const perms = Array.isArray(permissions) ? permissions : ["orders.read"];
    db.prepare(`
      INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
      VALUES (?, ?, ?, ?, ?, 'employee', ?, ?, 0, 'fr', 1, ?)
    `).run(id, cleanEmail, String(name).trim(), String(phone || "").trim(), hashPassword(String(password)), merchantId, JSON.stringify(perms), now);
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      merchantId,
      "employee.created",
      "user",
      id,
      `Employ\xE9 ajout\xE9 : ${cleanEmail} (${perms.join(", ")})`
    );
    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    res.status(201).json(mapUserRow(row));
  })
);
app.patch(
  "/api/merchant/employees/:id",
  requireAuth,
  requireRoles("merchant", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const emp = db.prepare("SELECT id FROM users WHERE id = ? AND merchant_id = ? AND role = 'employee'").get(req.params.id, merchantId);
    if (!emp) throw new ServiceError("Employ\xE9 introuvable", 404);
    if (Array.isArray(req.body?.permissions)) {
      db.prepare("UPDATE users SET permissions_json = ? WHERE id = ?").run(
        JSON.stringify(req.body.permissions),
        req.params.id
      );
    }
    if (typeof req.body?.active === "boolean") {
      db.prepare("UPDATE users SET active = ? WHERE id = ?").run(
        req.body.active ? 1 : 0,
        req.params.id
      );
    }
    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
    res.json(mapUserRow(row));
  })
);
app.patch(
  "/api/merchant/settings",
  requireAuth,
  requireRoles("merchant", "employee", "super_admin"),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, "settings.manage");
    const b = req.body || {};
    const fields = [];
    const values = [];
    if (typeof b.name === "string" && b.name.trim()) {
      fields.push("name = ?");
      values.push(b.name.trim());
    }
    if (typeof b.address === "string") {
      fields.push("address = ?");
      values.push(b.address.trim());
    }
    if (typeof b.phone === "string") {
      fields.push("phone = ?");
      values.push(b.phone.trim());
    }
    if (typeof b.hours === "string") {
      fields.push("hours = ?");
      values.push(b.hours.trim());
    }
    if (typeof b.isOpenNow === "boolean") {
      fields.push("is_open_now = ?");
      values.push(b.isOpenNow ? 1 : 0);
    }
    if (typeof b.autoPrint === "boolean") {
      fields.push("auto_print = ?");
      values.push(b.autoPrint ? 1 : 0);
    }
    if (Array.isArray(b.services)) {
      fields.push("services_json = ?");
      values.push(JSON.stringify(b.services));
    }
    if (typeof b.accentColor === "string") {
      fields.push("accent_color = ?");
      values.push(b.accentColor);
    }
    if (fields.length > 0) {
      values.push(merchantId);
      db.prepare(`UPDATE shops SET ${fields.join(", ")} WHERE id = ?`).run(...values);
    }
    const row = db.prepare("SELECT * FROM shops WHERE id = ?").get(merchantId);
    res.json(mapShopRow(row, true));
  })
);
app.post(
  "/api/bridge/pair",
  wrap((req, res) => {
    const { pairingCode, hostname, osPlatform, daemonVersion } = req.body || {};
    if (!pairingCode) throw new ServiceError("pairingCode requis", 400);
    const out = exchangePairingCode(db, {
      code: String(pairingCode),
      hostname: String(hostname || "local-host"),
      osPlatform: String(osPlatform || process.platform),
      daemonVersion: String(daemonVersion || "1.0.0"),
      ipAddress: req.ip || ""
    });
    res.status(201).json(out);
  })
);
app.post(
  "/api/bridge/heartbeat",
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth;
    const { daemonVersion, hostname, devices } = req.body || {};
    const now = (/* @__PURE__ */ new Date()).toISOString();
    runInTransaction(db, () => {
      db.prepare(`
        UPDATE bridge_stations
        SET status = 'online',
            last_heartbeat_at = ?,
            daemon_version = COALESCE(?, daemon_version),
            hostname = COALESCE(?, hostname),
            ip_address = ?
        WHERE id = ?
      `).run(now, daemonVersion || null, hostname || null, req.ip || null, stationId);
      if (Array.isArray(devices)) {
        const seenUris = /* @__PURE__ */ new Set();
        for (const d of devices) {
          const uri = String(d.connectionUri || "").trim();
          if (!uri) continue;
          seenUris.add(uri);
          const existing = db.prepare("SELECT id FROM bridge_devices WHERE station_id = ? AND connection_uri = ?").get(stationId, uri);
          if (existing) {
            db.prepare(`
              UPDATE bridge_devices
              SET name = ?, model = ?, connection_type = ?, formats_json = ?, supports_color = ?, supports_duplex = ?, max_resolution_dpi = ?, status = ?, last_error = ?, toner_percent = ?, paper_level = ?, updated_at = ?
              WHERE id = ?
            `).run(
              String(d.name || "P\xE9riph\xE9rique"),
              String(d.model || ""),
              String(d.connectionType || "usb"),
              JSON.stringify(Array.isArray(d.formats) ? d.formats : ["A4"]),
              d.supportsColor ? 1 : 0,
              d.supportsDuplex ? 1 : 0,
              Number(d.maxResolutionDpi || 600),
              String(d.status || "online"),
              d.lastError ? String(d.lastError) : null,
              typeof d.tonerPercent === "number" ? d.tonerPercent : null,
              d.paperLevel ? String(d.paperLevel) : null,
              now,
              existing.id
            );
          } else {
            db.prepare(`
              INSERT INTO bridge_devices (id, merchant_id, station_id, device_type, name, model, connection_type, connection_uri, formats_json, supports_color, supports_duplex, max_resolution_dpi, is_default, enabled, status, last_error, toner_percent, paper_level, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?)
            `).run(
              genId("dev"),
              merchantId,
              stationId,
              d.deviceType === "scanner" ? "scanner" : "printer",
              String(d.name || "P\xE9riph\xE9rique"),
              String(d.model || ""),
              String(d.connectionType || "usb"),
              uri,
              JSON.stringify(Array.isArray(d.formats) ? d.formats : ["A4"]),
              d.supportsColor ? 1 : 0,
              d.supportsDuplex ? 1 : 0,
              Number(d.maxResolutionDpi || 600),
              String(d.status || "online"),
              d.lastError ? String(d.lastError) : null,
              typeof d.tonerPercent === "number" ? d.tonerPercent : null,
              d.paperLevel ? String(d.paperLevel) : null,
              now
            );
          }
        }
        const allStationDevs = db.prepare("SELECT id, connection_uri FROM bridge_devices WHERE station_id = ?").all(stationId);
        for (const row of allStationDevs) {
          if (!seenUris.has(row.connection_uri)) {
            db.prepare("UPDATE bridge_devices SET status = 'offline', updated_at = ? WHERE id = ?").run(
              now,
              row.id
            );
          }
        }
      }
    });
    res.json({ ok: true, stationId, serverTime: now, nextPollMs: 5e3 });
  })
);
app.post(
  "/api/bridge/tasks/lease",
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth;
    const leased = leaseNextBridgeTask(db, stationId, merchantId, 120);
    if (!leased) {
      res.status(204).end();
      return;
    }
    res.json(leased);
  })
);
app.get(
  "/api/bridge/files/:fileId",
  requireBridgeAuth,
  wrap((req, res) => {
    const { merchantId } = req.bridgeAuth;
    const f = db.prepare("SELECT * FROM order_files WHERE id = ? AND merchant_id = ?").get(req.params.fileId, merchantId);
    if (!f) throw new ServiceError("Fichier non rattach\xE9 \xE0 cette station/commerce", 403);
    const filePath = safeResolveUpload(String(f.stored_name));
    if (!fs2.existsSync(filePath)) throw new ServiceError("Fichier introuvable sur le serveur", 404);
    res.setHeader("Content-Type", String(f.mime_type || "application/octet-stream"));
    fs2.createReadStream(filePath).pipe(res);
  })
);
app.post(
  "/api/bridge/tasks/:taskId/status",
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth;
    const out = reportBridgeTaskStatus(db, {
      taskId: req.params.taskId,
      stationId,
      merchantId,
      leaseToken: String(req.body?.leaseToken || ""),
      status: req.body?.status,
      errorMessage: req.body?.errorMessage,
      resultUrl: req.body?.resultUrl
    });
    res.json(out);
  })
);
app.post(
  "/api/bridge/scans/upload",
  requireBridgeAuth,
  wrap((req, res) => {
    const { merchantId } = req.bridgeAuth;
    const { orderId, fileName, mimeType, base64Data } = req.body || {};
    if (!orderId || !base64Data) throw new ServiceError("orderId et base64Data requis", 400);
    const order = db.prepare("SELECT id, client_id, scan_download_token FROM orders WHERE id = ? AND merchant_id = ?").get(String(orderId), merchantId);
    if (!order) throw new ServiceError("Commande de scan introuvable pour ce commerce", 404);
    const ext = classifyFileExtension(String(fileName || "scan.pdf")) || "pdf";
    const rawBase64 = String(base64Data).includes(",") ? String(base64Data).split(",")[1] : String(base64Data);
    const buffer = Buffer.from(rawBase64, "base64");
    const fileId = genId("scn");
    const storedName = `${fileId}.${ext}`;
    fs2.writeFileSync(safeResolveUpload(storedName), buffer);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.prepare(`
      INSERT INTO order_files (id, order_id, owner_user_id, merchant_id, original_name, stored_name, mime_type, size_bytes, page_count, file_type, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      fileId,
      order.id,
      order.client_id,
      merchantId,
      String(fileName || `scan.${ext}`),
      storedName,
      String(mimeType || "application/pdf"),
      buffer.length,
      ext,
      now
    );
    const downloadUrl = `/api/scans/download/${order.scan_download_token}`;
    res.status(201).json({ fileId, downloadUrl, sizeBytes: buffer.length });
  })
);
app.get(
  "/api/admin/overview",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const shopsRows = db.prepare("SELECT * FROM shops ORDER BY created_at DESC").all();
    const shops = shopsRows.map((r) => mapShopRow(r, false));
    const plans = db.prepare("SELECT * FROM plans").all();
    const planMap = new Map(plans.map((p) => [String(p.code), Number(p.monthly_price_da)]));
    const activeShops = shops.filter((s) => s.status === "active");
    const suspendedShops = shops.filter((s) => s.status === "suspended");
    const activeSubs = shops.filter((s) => s.subscriptionStatus === "active");
    const subRevenueDa = activeSubs.reduce(
      (acc, s) => acc + (planMap.get(s.planCode) || 0),
      0
    );
    const creditsDistributedDa = shops.reduce((acc, s) => acc + s.creditsSoldDa, 0);
    const commissionsTotalDa = shops.reduce((acc, s) => acc + s.commissionTotalDa, 0);
    const totalTx = db.prepare("SELECT COUNT(*) as c FROM wallet_transactions").get().c;
    const pendingProc = db.prepare("SELECT COUNT(*) as c FROM procurement_requests WHERE status IN ('pending','verifying')").get().c;
    const stationsOnline = db.prepare("SELECT COUNT(*) as c FROM bridge_stations WHERE status = 'online'").get().c;
    const printersOnline = db.prepare("SELECT COUNT(*) as c FROM bridge_devices WHERE device_type = 'printer' AND status = 'online'").get().c;
    res.json({
      kpis: {
        activeShops: activeShops.length,
        suspendedShops: suspendedShops.length,
        activeSubscriptions: activeSubs.length,
        subscriptionRevenueDa: subRevenueDa,
        creditsDistributedDa,
        commissionsTotalDa,
        transactionsCount: totalTx,
        pendingProcurements: pendingProc,
        stationsOnline,
        printersOnline
      },
      shops
    });
  })
);
app.patch(
  "/api/admin/shops/:id",
  requireAuth,
  requireRoles("super_admin"),
  wrap((req, res) => {
    const shop = db.prepare("SELECT id, name, status FROM shops WHERE id = ?").get(req.params.id);
    if (!shop) throw new ServiceError("Commerce introuvable", 404);
    const { status, planCode } = req.body || {};
    if (status && ["active", "pending", "suspended"].includes(status)) {
      db.prepare("UPDATE shops SET status = ? WHERE id = ?").run(status, shop.id);
      logAudit(
        db,
        { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
        shop.id,
        `shop.${status}`,
        "shop",
        shop.id,
        `Statut de ${shop.name} : ${shop.status} \u2192 ${status}`
      );
    }
    if (planCode && ["STARTER", "BUSINESS", "PRO"].includes(planCode)) {
      db.prepare("UPDATE shops SET plan_code = ? WHERE id = ?").run(planCode, shop.id);
    }
    const row = db.prepare("SELECT * FROM shops WHERE id = ?").get(shop.id);
    res.json(mapShopRow(row, false));
  })
);
app.get(
  "/api/admin/users",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const rows = db.prepare("SELECT * FROM users ORDER BY created_at DESC LIMIT 200").all();
    res.json(rows.map(mapUserRow));
  })
);
app.get(
  "/api/admin/procurements",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const rows = db.prepare(`
        SELECT p.*, s.name as merchant_name
        FROM procurement_requests p
        LEFT JOIN shops s ON s.id = p.merchant_id
        ORDER BY p.created_at DESC LIMIT 100
      `).all();
    res.json(
      rows.map((p) => ({
        id: String(p.id),
        reference: String(p.reference),
        merchantId: String(p.merchant_id),
        merchantName: String(p.merchant_name || ""),
        amountDa: Number(p.amount_da),
        paymentMethod: String(p.payment_method),
        paymentReference: String(p.payment_reference),
        proofNote: String(p.proof_note || ""),
        comment: String(p.comment || ""),
        status: String(p.status),
        reviewedBy: p.reviewed_by ? String(p.reviewed_by) : null,
        reviewNote: p.review_note ? String(p.review_note) : null,
        createdAt: String(p.created_at),
        updatedAt: String(p.updated_at)
      }))
    );
  })
);
app.post(
  "/api/admin/procurements/:id/review",
  requireAuth,
  requireRoles("super_admin"),
  wrap((req, res) => {
    const { status, reviewNote } = req.body || {};
    if (!["verifying", "approved", "rejected"].includes(status)) {
      throw new ServiceError("Statut de revue invalide", 400);
    }
    const out = reviewProcurementAtomic(db, {
      requestId: req.params.id,
      nextStatus: status,
      actor: { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      reviewNote: String(reviewNote || "")
    });
    res.json(out);
  })
);
app.get(
  "/api/admin/transactions",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const rows = db.prepare(`
        SELECT wt.*, s.name as merchant_name, u.name as user_name
        FROM wallet_transactions wt
        LEFT JOIN shops s ON s.id = wt.merchant_id
        LEFT JOIN users u ON u.id = wt.user_id
        ORDER BY wt.created_at DESC LIMIT 200
      `).all();
    res.json(
      rows.map((t) => ({
        id: String(t.id),
        reference: String(t.reference),
        merchantId: t.merchant_id ? String(t.merchant_id) : null,
        merchantName: t.merchant_name ? String(t.merchant_name) : null,
        userId: t.user_id ? String(t.user_id) : null,
        userName: t.user_name ? String(t.user_name) : null,
        type: String(t.type),
        amountDa: Number(t.amount_da),
        direction: String(t.direction),
        balanceAfterDa: Number(t.balance_after_da),
        relatedRef: t.related_ref ? String(t.related_ref) : null,
        note: String(t.note),
        createdAt: String(t.created_at)
      }))
    );
  })
);
app.get(
  "/api/admin/bridge",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const stations = db.prepare(`
        SELECT st.id, st.merchant_id, s.name as merchant_name, st.name, st.hostname, st.os_platform, st.daemon_version, st.token_prefix, st.status, st.last_heartbeat_at, st.ip_address, st.created_at
        FROM bridge_stations st
        LEFT JOIN shops s ON s.id = st.merchant_id
        ORDER BY st.created_at DESC
      `).all();
    const devices = db.prepare(`
        SELECT d.*, s.name as station_name
        FROM bridge_devices d
        LEFT JOIN bridge_stations s ON s.id = d.station_id
        ORDER BY d.updated_at DESC
      `).all();
    res.json({
      stations: stations.map((s) => ({
        id: String(s.id),
        merchantId: String(s.merchant_id),
        merchantName: String(s.merchant_name || ""),
        name: String(s.name),
        hostname: String(s.hostname),
        osPlatform: String(s.os_platform),
        daemonVersion: String(s.daemon_version),
        tokenPrefix: String(s.token_prefix),
        status: String(s.status),
        lastHeartbeatAt: s.last_heartbeat_at ? String(s.last_heartbeat_at) : null,
        ipAddress: s.ip_address ? String(s.ip_address) : null,
        createdAt: String(s.created_at)
      })),
      devices: devices.map((d) => ({
        id: String(d.id),
        merchantId: String(d.merchant_id),
        stationId: String(d.station_id),
        stationName: String(d.station_name || ""),
        deviceType: String(d.device_type),
        name: String(d.name),
        model: String(d.model),
        connectionType: String(d.connection_type),
        status: String(d.status),
        supportsColor: Boolean(d.supports_color),
        supportsDuplex: Boolean(d.supports_duplex)
      }))
    });
  })
);
app.get(
  "/api/admin/audit-logs",
  requireAuth,
  requireRoles("super_admin"),
  wrap((_req, res) => {
    const rows = db.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200").all();
    res.json(
      rows.map((a) => ({
        id: String(a.id),
        actorId: a.actor_id ? String(a.actor_id) : null,
        actorName: String(a.actor_name),
        actorRole: String(a.actor_role),
        merchantId: a.merchant_id ? String(a.merchant_id) : null,
        action: String(a.action),
        targetType: String(a.target_type),
        targetId: String(a.target_id),
        details: String(a.details),
        createdAt: String(a.created_at)
      }))
    );
  })
);
app.put(
  "/api/admin/plans/:id",
  requireAuth,
  requireRoles("super_admin"),
  wrap((req, res) => {
    const { monthlyPriceDa, annualPriceDa } = req.body || {};
    db.prepare("UPDATE plans SET monthly_price_da = ?, annual_price_da = ? WHERE id = ?").run(
      Number(monthlyPriceDa),
      Number(annualPriceDa),
      req.params.id
    );
    logAudit(
      db,
      { id: req.auth.userId, name: req.auth.name, role: req.auth.role },
      null,
      "plan.updated",
      "plan",
      req.params.id,
      `Tarifs mis \xE0 jour : ${monthlyPriceDa} DA/mois \xB7 ${annualPriceDa} DA/an`
    );
    res.json({ ok: true });
  })
);
app.get(
  "/api/notifications",
  requireAuth,
  wrap((req, res) => {
    const auth = req.auth;
    let rows = [];
    if (auth.role === "super_admin") {
      rows = db.prepare("SELECT * FROM notifications WHERE role_scope IN ('super_admin','all') ORDER BY created_at DESC LIMIT 60").all();
    } else if (auth.role === "merchant" || auth.role === "employee") {
      rows = db.prepare("SELECT * FROM notifications WHERE (merchant_id = ? AND role_scope = 'merchant') OR user_id = ? ORDER BY created_at DESC LIMIT 60").all(auth.merchantId || "", auth.userId);
    } else {
      rows = db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60").all(auth.userId);
    }
    res.json(
      rows.map((n) => ({
        id: String(n.id),
        userId: n.user_id ? String(n.user_id) : null,
        merchantId: n.merchant_id ? String(n.merchant_id) : null,
        roleScope: String(n.role_scope),
        severity: String(n.severity),
        title: String(n.title),
        message: String(n.message),
        read: Boolean(n.read),
        createdAt: String(n.created_at)
      }))
    );
  })
);
app.post(
  "/api/notifications/:id/read",
  requireAuth,
  wrap((req, res) => {
    db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(req.params.id);
    res.json({ ok: true });
  })
);
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ error: "Route API introuvable" });
        return;
      }
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`QR Print server running on http://0.0.0.0:${PORT}`);
  });
}
var server_default = app;
if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error("Failed to start QR Print server:", err);
    process.exit(1);
  });
}
export {
  app,
  server_default as default
};
