import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  createDbContext,
  genId,
  genRef,
  hashPassword,
  runInTransaction,
  verifyPassword,
} from './server/db';
import {
  hasMerchantPermission,
  makeRequireAuth,
  makeRequireBridgeAuth,
  requireRoles,
  signSessionToken,
} from './server/auth';
import {
  createBridgePairingCode,
  createOrderAtomic,
  exchangePairingCode,
  getShopPricingRules,
  leaseNextBridgeTask,
  logAudit,
  pushNotification,
  reportBridgeTaskStatus,
  reviewProcurementAtomic,
  sellCreditAtomic,
  ServiceError,
  transitionOrderStatus,
} from './server/service';
import {
  classifyFileExtension,
  estimatePdfPageCount,
  calculateOrderPrice,
} from './src/utils/pricing';
import type {
  EmployeePermission,
  OrderStatus,
  PaperFormat,
  ServiceType,
} from './src/types';

const PORT = Number(process.env.PORT || 3000);
const { db, uploadDir } = createDbContext();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '20mb' }));

const requireAuth = makeRequireAuth(db);
const requireBridgeAuth = makeRequireBridgeAuth(db);

function wrap(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch((err: unknown) => {
      if (err instanceof ServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[API Error]', err);
      res.status(500).json({ error: 'Erreur interne du serveur' });
    });
  };
}

function mapShopRow(row: Record<string, unknown>, includePricing = false) {
  const id = String(row.id);
  const onlineWindow = new Date(Date.now() - 90_000).toISOString();
  const bridgeOnline = db
    .prepare(
      "SELECT COUNT(*) as c FROM bridge_stations WHERE merchant_id = ? AND status = 'online' AND last_heartbeat_at >= ?"
    )
    .get(id, onlineWindow) as { c: number };
  const printerOnline = db
    .prepare(
      "SELECT COUNT(*) as c FROM bridge_devices WHERE merchant_id = ? AND device_type = 'printer' AND enabled = 1 AND status = 'online'"
    )
    .get(id) as { c: number };
  const scannerOnline = db
    .prepare(
      "SELECT COUNT(*) as c FROM bridge_devices WHERE merchant_id = ? AND device_type = 'scanner' AND enabled = 1 AND status = 'online'"
    )
    .get(id) as { c: number };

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
    autoPrint: row.auto_print === undefined ? true : Boolean(row.auto_print),
    services: JSON.parse(String(row.services_json || '[]')),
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
    accentColor: String(row.accent_color || '#2563EB'),
    createdAt: String(row.created_at),
    ...(includePricing ? { pricingRules: getShopPricingRules(db, id) } : {}),
  };
}

function hydrateOrder(row: Record<string, unknown>) {
  const id = String(row.id);
  const files = db
    .prepare(
      'SELECT id, order_id, original_name, stored_name, mime_type, size_bytes, page_count, file_type, created_at FROM order_files WHERE order_id = ?'
    )
    .all(id) as Array<Record<string, unknown>>;
  const events = db
    .prepare(
      'SELECT id, order_id, status, note, actor_id, actor_name, created_at FROM order_events WHERE order_id = ? ORDER BY created_at ASC'
    )
    .all(id) as Array<Record<string, unknown>>;
  const shop = db.prepare('SELECT name FROM shops WHERE id = ?').get(String(row.merchant_id)) as
    | { name: string }
    | undefined;
  const cli = db
    .prepare('SELECT name, email FROM users WHERE id = ?')
    .get(String(row.client_id)) as { name: string; email: string } | undefined;

  return {
    id,
    reference: String(row.reference),
    merchantId: String(row.merchant_id),
    merchantName: shop?.name || '',
    clientId: String(row.client_id),
    clientName: cli?.name || '',
    clientEmail: cli?.email || '',
    serviceType: String(row.service_type),
    templateType: row.template_type ? String(row.template_type) : null,
    paperFormat: String(row.paper_format),
    colorMode: String(row.color_mode),
    sidesMode: String(row.sides_mode),
    orientation: String(row.orientation),
    pageSelection: String(row.page_selection),
    customPages: String(row.custom_pages || ''),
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
      createdAt: String(f.created_at),
    })),
    events: events.map((e) => ({
      id: String(e.id),
      orderId: String(e.order_id),
      status: String(e.status),
      note: String(e.note),
      actorId: e.actor_id ? String(e.actor_id) : null,
      actorName: String(e.actor_name),
      createdAt: String(e.created_at),
    })),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapUserRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    phone: String(row.phone || ''),
    role: String(row.role),
    merchantId: row.merchant_id ? String(row.merchant_id) : null,
    permissions: JSON.parse(String(row.permissions_json || '[]')),
    walletBalance: Number(row.wallet_balance || 0),
    language: String(row.language || 'fr'),
    active: Boolean(row.active),
    createdAt: String(row.created_at),
  };
}

function safeResolveUpload(storedName: string): string {
  const safeBase = path.basename(storedName);
  const resolved = path.resolve(uploadDir, safeBase);
  const baseWithSep = path.resolve(uploadDir) + path.sep;
  if (!resolved.startsWith(baseWithSep)) {
    throw new ServiceError('Chemin de fichier non autorisé', 400);
  }
  return resolved;
}

// ==========================================
// 1. PUBLIC ENDPOINTS (Plans, Maps, Contact)
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'QR Print SaaS Backend', timestamp: new Date().toISOString() });
});

app.get('/api/public/plans', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM plans WHERE active = 1 ORDER BY monthly_price_da ASC')
    .all() as Array<Record<string, unknown>>;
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
      features: JSON.parse(String(p.features_json || '[]')),
      active: Boolean(p.active),
    }))
  );
});

app.get('/api/public/shops', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const service = String(req.query.service || '').trim();
  const openOnly = req.query.open === 'true';
  const colorOnly = req.query.color === 'true';
  const formatFilter = String(req.query.format || '').trim();

  const rows = db
    .prepare("SELECT * FROM shops WHERE status = 'active' ORDER BY name ASC")
    .all() as Array<Record<string, unknown>>;

  let shops = rows.map((r) => {
    const mapped = mapShopRow(r, true);
    // Strip private financial fields for public API
    return {
      ...mapped,
      creditStockDa: 0,
      commissionTotalDa: 0,
      creditsSoldDa: 0,
    };
  });

  if (q) {
    shops = shops.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.wilaya.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q)
    );
  }
  if (service) {
    shops = shops.filter((s) => s.services.includes(service as ServiceType));
  }
  if (openOnly) {
    shops = shops.filter((s) => s.isOpenNow);
  }
  if (colorOnly) {
    shops = shops.filter((s) =>
      (s.pricingRules || []).some((pr) => pr.active && pr.colorMode === 'color')
    );
  }
  if (formatFilter) {
    shops = shops.filter((s) =>
      (s.pricingRules || []).some((pr) => pr.active && pr.paperFormat === formatFilter)
    );
  }

  res.json(shops);
});

app.get('/api/public/shops/:idOrSlug', (req, res) => {
  const key = req.params.idOrSlug;
  const row = db
    .prepare('SELECT * FROM shops WHERE (id = ? OR slug = ? OR code = ?) AND status = ?')
    .get(key, key, key.toUpperCase(), 'active') as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Commerce introuvable' });
    return;
  }
  const shop = mapShopRow(row, true);
  res.json({
    ...shop,
    creditStockDa: 0,
    commissionTotalDa: 0,
    creditsSoldDa: 0,
  });
});

app.post(
  '/api/public/contact',
  wrap((req, res) => {
    const { name, email, phone, subject, message } = req.body || {};
    if (!name?.trim() || !email?.trim() || !message?.trim()) {
      throw new ServiceError('Nom, e-mail et message sont obligatoires', 400);
    }
    const id = genId('msg');
    db.prepare(`
      INSERT INTO contact_messages (id, name, email, phone, subject, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(name).trim().slice(0, 120),
      String(email).trim().slice(0, 160),
      String(phone || '').trim().slice(0, 40),
      String(subject || 'Demande générale').trim().slice(0, 160),
      String(message).trim().slice(0, 2000),
      new Date().toISOString()
    );
    pushNotification(db, {
      roleScope: 'super_admin',
      severity: 'info',
      title: 'Nouveau message de contact',
      message: `${name} (${email}) : ${subject || 'Contact public'}`,
    });
    res.status(201).json({ ok: true, id });
  })
);

// ==========================================
// 2. AUTHENTICATION & ACCOUNT REGISTRATION
// ==========================================
app.post(
  '/api/auth/login',
  wrap((req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      throw new ServiceError('E-mail et mot de passe requis', 400);
    }
    const row = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .get(String(email).trim().toLowerCase()) as Record<string, unknown> | undefined;
    if (!row || !verifyPassword(String(password), String(row.password_hash))) {
      throw new ServiceError('Identifiants invalides', 401);
    }
    if (!row.active) {
      throw new ServiceError('Ce compte a été désactivé', 403);
    }
    const user = mapUserRow(row);
    const token = signSessionToken({
      userId: user.id,
      role: user.role as 'client' | 'merchant' | 'employee' | 'super_admin',
      merchantId: user.merchantId,
      permissions: user.permissions as EmployeePermission[],
      email: user.email,
      name: user.name,
    });
    res.json({ token, user });
  })
);

app.post(
  '/api/auth/register',
  wrap((req, res) => {
    const { name, email, phone, password, accountType, shopName, wilaya, city, address, planCode } =
      req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      throw new ServiceError('Nom, e-mail et mot de passe (min. 6 caractères) requis', 400);
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail);
    if (exists) {
      throw new ServiceError('Un compte existe déjà avec cet e-mail', 409);
    }

    const result = runInTransaction(db, () => {
      const now = new Date().toISOString();
      const userId = genId('usr');
      const role = accountType === 'merchant' ? 'merchant' : 'client';
      let merchantId: string | null = null;

      if (role === 'merchant') {
        if (!shopName?.trim() || !wilaya?.trim()) {
          throw new ServiceError('Nom du commerce et wilaya requis pour un compte partenaire', 400);
        }
        merchantId = genId('shop');
        const slug = `${String(shopName)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
        const code = `${String(wilaya).slice(0, 3).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const chosenPlan = ['STARTER', 'BUSINESS', 'PRO'].includes(planCode) ? planCode : 'STARTER';
        const subEnd = new Date(Date.now() + 30 * 86400_000).toISOString();

        db.prepare(`
          INSERT INTO shops (id, slug, code, name, owner_id, owner_name, wilaya, city, address, phone, email, lat, lng, hours, is_open_now, services_json, plan_code, subscription_status, subscription_ends_at, status, credit_stock_da, commission_total_da, credits_sold_da, accent_color, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 36.7538, 3.0588, '08:30 – 19:00', 1, '["print","photocopy","scan"]', ?, 'active', ?, 'active', 0, 0, 0, '#2563EB', ?)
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
          String(phone || '').trim(),
          cleanEmail,
          chosenPlan,
          subEnd,
          now
        );

        // Seed starter pricing rules for new merchant
        const insRule = db.prepare(`
          INSERT INTO pricing_rules (id, merchant_id, service_type, paper_format, color_mode, sides_mode, unit_price_da, effective_from, active, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `);
        const base: Array<[string, string, string, string, number]> = [
          ['print', 'A4', 'bw', 'simplex', 10],
          ['print', 'A4', 'bw', 'duplex', 15],
          ['print', 'A4', 'color', 'simplex', 40],
          ['print', 'A4', 'color', 'duplex', 70],
          ['print', 'A3', 'bw', 'simplex', 25],
          ['photocopy', 'A4', 'bw', 'simplex', 10],
          ['photocopy', 'A4', 'bw', 'duplex', 15],
          ['scan', 'A4', 'color', 'simplex', 30],
        ];
        for (const r of base) {
          insRule.run(genId('prc'), merchantId, r[0], r[1], r[2], r[3], r[4], now, now);
        }

        pushNotification(db, {
          roleScope: 'super_admin',
          severity: 'info',
          title: `Nouveau commerce inscrit : ${shopName}`,
          message: `Wilaya ${wilaya} · Formule ${chosenPlan} (${cleanEmail}).`,
        });
      }

      db.prepare(`
        INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 0, 'fr', 1, ?)
      `).run(
        userId,
        cleanEmail,
        String(name).trim(),
        String(phone || '').trim(),
        hashPassword(String(password)),
        role,
        merchantId,
        now
      );

      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
        string,
        unknown
      >;
      return mapUserRow(userRow);
    });

    const token = signSessionToken({
      userId: result.id,
      role: result.role as 'client' | 'merchant' | 'employee' | 'super_admin',
      merchantId: result.merchantId,
      permissions: [],
      email: result.email,
      name: result.name,
    });
    res.status(201).json({ token, user: result });
  })
);

app.get(
  '/api/auth/me',
  requireAuth,
  wrap((req, res) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth!.userId) as Record<
      string,
      unknown
    >;
    res.json({ user: mapUserRow(row) });
  })
);

app.patch(
  '/api/auth/language',
  requireAuth,
  wrap((req, res) => {
    const lang = ['fr', 'ar', 'en'].includes(req.body?.language) ? req.body.language : 'fr';
    db.prepare('UPDATE users SET language = ? WHERE id = ?').run(lang, req.auth!.userId);
    res.json({ ok: true, language: lang });
  })
);

// ==========================================
// 3. FILE UPLOADS (Private Disk Storage)
// ==========================================
app.post(
  '/api/files/upload',
  requireAuth,
  wrap((req, res) => {
    const { fileName, mimeType, base64Data, pageCountHint } = req.body || {};
    if (!fileName || !base64Data) {
      throw new ServiceError('Nom de fichier et contenu requis', 400);
    }
    const fileType = classifyFileExtension(String(fileName));
    if (!fileType) {
      throw new ServiceError(
        'Format non autorisé. Formats acceptés : PDF, DOCX, XLSX, JPG, PNG.',
        400
      );
    }

    const rawBase64 = String(base64Data).includes(',')
      ? String(base64Data).split(',')[1]
      : String(base64Data);
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
      throw new ServiceError('Taille de fichier invalide (max 15 Mo)', 400);
    }

    const fileId = genId('fil');
    const storedName = `${fileId}.${fileType}`;
    const targetPath = safeResolveUpload(storedName);
    fs.writeFileSync(targetPath, buffer);

    let pageCount = Math.max(1, Math.floor(Number(pageCountHint || 1)));
    if (fileType === 'pdf') {
      pageCount = estimatePdfPageCount(buffer);
    }

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO order_files (id, order_id, owner_user_id, merchant_id, original_name, stored_name, mime_type, size_bytes, page_count, file_type, created_at)
      VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fileId,
      req.auth!.userId,
      String(fileName).slice(0, 180),
      storedName,
      String(mimeType || 'application/octet-stream').slice(0, 120),
      buffer.length,
      pageCount,
      fileType,
      now
    );

    res.status(201).json({
      id: fileId,
      originalName: String(fileName),
      mimeType: String(mimeType || 'application/octet-stream'),
      sizeBytes: buffer.length,
      pageCount,
      fileType,
      createdAt: now,
    });
  })
);

app.get(
  '/api/files/:id/download',
  requireAuth,
  wrap((req, res) => {
    const f = db
      .prepare('SELECT * FROM order_files WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!f) throw new ServiceError('Fichier introuvable', 404);

    const auth = req.auth!;
    const isOwner = String(f.owner_user_id) === auth.userId;
    const isMerchantOwner =
      f.merchant_id && hasMerchantPermission(auth, String(f.merchant_id), 'orders.read');
    if (!isOwner && !isMerchantOwner && auth.role !== 'super_admin') {
      throw new ServiceError('Accès interdit à ce fichier privé', 403);
    }

    const filePath = safeResolveUpload(String(f.stored_name));
    if (!fs.existsSync(filePath)) {
      throw new ServiceError('Contenu physique du fichier introuvable', 404);
    }
    res.setHeader('Content-Type', String(f.mime_type || 'application/octet-stream'));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${String(f.original_name).replace(/["\r\n]/g, '')}"`
    );
    fs.createReadStream(filePath).pipe(res);
  })
);

// Public temporary token download for scanned documents
app.get(
  '/api/scans/download/:token',
  wrap((req, res) => {
    const order = db
      .prepare('SELECT id, reference, status FROM orders WHERE scan_download_token = ?')
      .get(req.params.token) as { id: string; reference: string; status: string } | undefined;
    if (!order) throw new ServiceError('Lien de numérisation invalide ou expiré', 404);
    const f = db
      .prepare('SELECT * FROM order_files WHERE order_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(order.id) as Record<string, unknown> | undefined;
    if (!f) {
      res.status(404).json({ error: 'Le scan n’a pas encore été téléversé par le scanner connecté.' });
      return;
    }
    const filePath = safeResolveUpload(String(f.stored_name));
    res.setHeader('Content-Type', String(f.mime_type || 'application/pdf'));
    res.setHeader('Content-Disposition', `attachment; filename="${order.reference}-scan.${f.file_type}"`);
    fs.createReadStream(filePath).pipe(res);
  })
);

// ==========================================
// 4. CLIENT PORTAL ENDPOINTS (Orders, Pricing, Wallet)
// ==========================================
app.post(
  '/api/orders/quote',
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
      copies,
    } = req.body || {};
    if (!merchantId) throw new ServiceError('Commerce requis', 400);
    const rules = getShopPricingRules(db, String(merchantId));
    const result = calculateOrderPrice({
      rules,
      serviceType: serviceType || 'print',
      paperFormat: paperFormat || 'A4',
      colorMode: colorMode || 'bw',
      sidesMode: sidesMode || 'simplex',
      totalPages: Math.max(1, Number(totalPages || 1)),
      pageSelection: pageSelection || 'all',
      customPages: String(customPages || ''),
      copies: Math.max(1, Number(copies || 1)),
    });
    res.json(result);
  })
);

app.post(
  '/api/orders',
  requireAuth,
  wrap((req, res) => {
    const b = req.body || {};
    const out = createOrderAtomic(db, {
      merchantId: String(b.merchantId || ''),
      clientId: req.auth!.userId,
      clientName: req.auth!.name,
      serviceType: b.serviceType || 'print',
      templateType: b.templateType || null,
      paperFormat: b.paperFormat || 'A4',
      colorMode: b.colorMode || 'bw',
      sidesMode: b.sidesMode || 'simplex',
      orientation: b.orientation || 'portrait',
      pageSelection: b.pageSelection || 'all',
      customPages: String(b.customPages || ''),
      copies: Number(b.copies || 1),
      fitMode: b.fitMode || 'fit',
      paymentMethod: b.paymentMethod === 'wallet' ? 'wallet' : 'counter',
      fileIds: Array.isArray(b.fileIds) ? b.fileIds.map(String) : [],
      totalPagesOverride: Number(b.totalPagesOverride || 1),
    });
    const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(out.orderId) as Record<
      string,
      unknown
    >;
    res.status(201).json(hydrateOrder(orderRow));
  })
);

app.get(
  '/api/client/orders',
  requireAuth,
  wrap((req, res) => {
    const rows = db
      .prepare('SELECT * FROM orders WHERE client_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(req.auth!.userId) as Array<Record<string, unknown>>;
    res.json(rows.map(hydrateOrder));
  })
);

app.get(
  '/api/orders/:id',
  requireAuth,
  wrap((req, res) => {
    const row = db
      .prepare('SELECT * FROM orders WHERE id = ? OR reference = ?')
      .get(req.params.id, req.params.id) as Record<string, unknown> | undefined;
    if (!row) throw new ServiceError('Commande introuvable', 404);
    const auth = req.auth!;
    const allowed =
      auth.role === 'super_admin' ||
      String(row.client_id) === auth.userId ||
      hasMerchantPermission(auth, String(row.merchant_id), 'orders.read');
    if (!allowed) throw new ServiceError('Accès non autorisé à cette commande', 403);
    res.json(hydrateOrder(row));
  })
);

app.get(
  '/api/client/wallet',
  requireAuth,
  wrap((req, res) => {
    const user = db
      .prepare('SELECT wallet_balance FROM users WHERE id = ?')
      .get(req.auth!.userId) as { wallet_balance: number };
    const txs = db
      .prepare(`
        SELECT wt.*, s.name as merchant_name
        FROM wallet_transactions wt
        LEFT JOIN shops s ON s.id = wt.merchant_id
        WHERE wt.user_id = ?
        ORDER BY wt.created_at DESC LIMIT 100
      `)
      .all(req.auth!.userId) as Array<Record<string, unknown>>;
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
        createdAt: String(t.created_at),
      })),
    });
  })
);

// ==========================================
// 5. MERCHANT BUSINESS PORTAL (Strict Tenant Isolation + RBAC)
// ==========================================
function requireMerchantScope(
  req: Request,
  permission?: EmployeePermission
): string {
  const auth = req.auth!;
  const merchantId = String(
    req.params.merchantId || req.query.merchantId || auth.merchantId || ''
  );
  if (!merchantId) throw new ServiceError('Aucun commerce associé à ce compte', 400);
  if (!hasMerchantPermission(auth, merchantId, permission)) {
    throw new ServiceError('Permission insuffisante pour accéder à ce commerce', 403);
  }
  return merchantId;
}

app.get(
  '/api/merchant/overview',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'orders.read');
    const range = String(req.query.range || '30d');
    let sinceIso = new Date(Date.now() - 30 * 86400_000).toISOString();
    if (range === 'today') {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      sinceIso = start.toISOString();
    } else if (range === '7d') {
      sinceIso = new Date(Date.now() - 7 * 86400_000).toISOString();
    }

    const shopRow = db.prepare('SELECT * FROM shops WHERE id = ?').get(merchantId) as Record<
      string,
      unknown
    >;
    const shop = mapShopRow(shopRow, false);

    const ordersInPeriod = db
      .prepare('SELECT * FROM orders WHERE merchant_id = ? AND created_at >= ? ORDER BY created_at ASC')
      .all(merchantId, sinceIso) as Array<Record<string, unknown>>;

    const pendingCount = ordersInPeriod.filter((o) =>
      ['pending', 'on_hold', 'confirmed', 'queued_bridge', 'printing'].includes(String(o.status))
    ).length;
    const completedCount = ordersInPeriod.filter((o) =>
      ['ready', 'completed'].includes(String(o.status))
    ).length;
    const revenueDa = ordersInPeriod
      .filter((o) => o.status !== 'refused')
      .reduce((acc, o) => acc + Number(o.total_price_da || 0), 0);
    const pagesPrinted = ordersInPeriod
      .filter((o) => ['ready', 'completed'].includes(String(o.status)))
      .reduce(
        (acc, o) => acc + Number(o.selected_page_count || 0) * Number(o.copies || 1),
        0
      );

    // Group daily series from REAL orders
    const dayMap = new Map<string, { date: string; revenueDa: number; orders: number; pages: number }>();
    for (const o of ordersInPeriod) {
      const d = String(o.created_at).slice(0, 10);
      const cur = dayMap.get(d) || { date: d, revenueDa: 0, orders: 0, pages: 0 };
      if (o.status !== 'refused') cur.revenueDa += Number(o.total_price_da || 0);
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
        stationsOnline: shop.bridgeOnlineCount,
      },
      series: Array.from(dayMap.values()),
    });
  })
);

app.get(
  '/api/merchant/orders',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'orders.read');
    const statusFilter = String(req.query.status || '').trim();
    const search = String(req.query.q || '').trim().toLowerCase();
    let rows = db
      .prepare('SELECT * FROM orders WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 200')
      .all(merchantId) as Array<Record<string, unknown>>;
    if (statusFilter && statusFilter !== 'all') {
      rows = rows.filter((r) => String(r.status) === statusFilter);
    }
    let orders = rows.map(hydrateOrder);
    if (search) {
      orders = orders.filter(
        (o) =>
          o.reference.toLowerCase().includes(search) ||
          o.clientName.toLowerCase().includes(search) ||
          o.clientEmail.toLowerCase().includes(search)
      );
    }
    res.json(orders);
  })
);

app.post(
  '/api/merchant/orders/:id/action',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const order = db
      .prepare('SELECT merchant_id FROM orders WHERE id = ?')
      .get(req.params.id) as { merchant_id: string } | undefined;
    if (!order) throw new ServiceError('Commande introuvable', 404);

    const nextStatus = String(req.body?.status || '') as OrderStatus;
    const neededPerm: EmployeePermission =
      nextStatus === 'queued_bridge' ? 'print.dispatch' : 'orders.manage';
    if (!hasMerchantPermission(req.auth!, order.merchant_id, neededPerm)) {
      throw new ServiceError(`Permission "${neededPerm}" requise pour cette action`, 403);
    }

    const result = transitionOrderStatus(db, {
      orderId: req.params.id,
      nextStatus,
      actor: { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      note: req.body?.note,
      refusalReason: req.body?.refusalReason,
      errorMessage: req.body?.errorMessage,
      stationId: req.body?.stationId,
      printerId: req.body?.printerId,
    });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as Record<
      string,
      unknown
    >;
    res.json({ result, order: hydrateOrder(updated) });
  })
);

// Pricing management
app.get(
  '/api/merchant/pricing',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'orders.read');
    res.json(getShopPricingRules(db, merchantId));
  })
);

app.put(
  '/api/merchant/pricing',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'pricing.manage');
    const { serviceType, paperFormat, colorMode, sidesMode, unitPriceDa, active } = req.body || {};
    const price = Number(unitPriceDa);
    if (!Number.isFinite(price) || price < 0 || price > 50000) {
      throw new ServiceError('Prix unitaire invalide', 400);
    }
    const now = new Date().toISOString();
    const existing = db
      .prepare(
        'SELECT id FROM pricing_rules WHERE merchant_id = ? AND service_type = ? AND paper_format = ? AND color_mode = ? AND sides_mode = ?'
      )
      .get(merchantId, serviceType, paperFormat, colorMode, sidesMode) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        'UPDATE pricing_rules SET unit_price_da = ?, active = ?, effective_from = ?, updated_at = ? WHERE id = ?'
      ).run(price, active === false ? 0 : 1, now, now, existing.id);
    } else {
      db.prepare(`
        INSERT INTO pricing_rules (id, merchant_id, service_type, paper_format, color_mode, sides_mode, unit_price_da, effective_from, active, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        genId('prc'),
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
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      merchantId,
      'pricing.updated',
      'pricing_rule',
      `${serviceType}-${paperFormat}-${colorMode}-${sidesMode}`,
      `Nouveau tarif : ${price} DA`
    );
    res.json(getShopPricingRules(db, merchantId));
  })
);

// QR Print Credit (Merchant)
app.get(
  '/api/merchant/credits',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'orders.read');
    const shopRow = db.prepare('SELECT * FROM shops WHERE id = ?').get(merchantId) as Record<
      string,
      unknown
    >;
    const procurements = db
      .prepare('SELECT * FROM procurement_requests WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(merchantId) as Array<Record<string, unknown>>;
    const transactions = db
      .prepare(
        'SELECT wt.*, u.name as user_name FROM wallet_transactions wt LEFT JOIN users u ON u.id = wt.user_id WHERE wt.merchant_id = ? ORDER BY wt.created_at DESC LIMIT 100'
      )
      .all(merchantId) as Array<Record<string, unknown>>;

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
        proofNote: String(p.proof_note || ''),
        comment: String(p.comment || ''),
        status: String(p.status),
        reviewedBy: p.reviewed_by ? String(p.reviewed_by) : null,
        reviewNote: p.review_note ? String(p.review_note) : null,
        createdAt: String(p.created_at),
        updatedAt: String(p.updated_at),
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
        createdAt: String(t.created_at),
      })),
    });
  })
);

app.post(
  '/api/merchant/credits/sell',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'credits.sell');
    const { clientIdentifier, faceAmountDa } = req.body || {};
    if (!clientIdentifier?.trim()) {
      throw new ServiceError('Identifiant client (e-mail, téléphone ou ID) requis', 400);
    }
    const receipt = sellCreditAtomic(db, {
      merchantId,
      clientIdentifier: String(clientIdentifier),
      faceAmountDa: Number(faceAmountDa),
      actor: { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
    });
    res.status(201).json(receipt);
  })
);

app.post(
  '/api/merchant/credits/procure',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'credits.procure');
    const { amountDa, paymentMethod, paymentReference, proofNote, comment, asDraft } =
      req.body || {};
    const amt = Math.floor(Number(amountDa));
    if (!Number.isFinite(amt) || amt < 1000) {
      throw new ServiceError('Le montant minimum d’approvisionnement est de 1 000 DA', 400);
    }
    if (!paymentReference?.trim() && !asDraft) {
      throw new ServiceError('Référence de paiement requise pour soumettre la demande', 400);
    }
    const now = new Date().toISOString();
    const id = genId('proc');
    const reference = genRef('APP');
    const status = asDraft ? 'draft' : 'pending';
    db.prepare(`
      INSERT INTO procurement_requests (id, reference, merchant_id, amount_da, payment_method, payment_reference, proof_note, comment, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      reference,
      merchantId,
      amt,
      String(paymentMethod || 'baridimob'),
      String(paymentReference || '').trim(),
      String(proofNote || '').trim(),
      String(comment || '').trim(),
      status,
      now,
      now
    );

    if (!asDraft) {
      pushNotification(db, {
        roleScope: 'super_admin',
        severity: 'warning',
        title: `Nouvel approvisionnement ${reference}`,
        message: `${amt} DA via ${paymentMethod} (Réf: ${paymentReference}) en attente de validation.`,
      });
    }
    logAudit(
      db,
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      merchantId,
      'procurement.created',
      'procurement_request',
      id,
      `${reference} · ${amt} DA (${status})`
    );
    res.status(201).json({ id, reference, status, amountDa: amt });
  })
);

// Hardware / Bridge (Merchant)
app.get(
  '/api/merchant/hardware',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'hardware.read');
    const onlineWindow = new Date(Date.now() - 90_000).toISOString();
    // Dynamically mark stale stations offline honestly
    db.prepare(
      "UPDATE bridge_stations SET status = 'offline' WHERE merchant_id = ? AND status = 'online' AND (last_heartbeat_at IS NULL OR last_heartbeat_at < ?)"
    ).run(merchantId, onlineWindow);
    db.prepare(`
      UPDATE bridge_devices SET status = 'offline'
      WHERE merchant_id = ? AND station_id IN (SELECT id FROM bridge_stations WHERE status != 'online')
    `).run(merchantId);

    const stations = db
      .prepare('SELECT id, merchant_id, name, hostname, os_platform, daemon_version, token_prefix, status, last_heartbeat_at, ip_address, created_at FROM bridge_stations WHERE merchant_id = ? ORDER BY created_at DESC')
      .all(merchantId) as Array<Record<string, unknown>>;

    const devices = db
      .prepare(`
        SELECT d.*, s.name as station_name
        FROM bridge_devices d
        LEFT JOIN bridge_stations s ON s.id = d.station_id
        WHERE d.merchant_id = ?
        ORDER BY d.device_type, d.name
      `)
      .all(merchantId) as Array<Record<string, unknown>>;

    const tasks = db
      .prepare('SELECT * FROM bridge_tasks WHERE merchant_id = ? ORDER BY created_at DESC LIMIT 40')
      .all(merchantId) as Array<Record<string, unknown>>;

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
        createdAt: String(s.created_at),
      })),
      devices: devices.map((d) => ({
        id: String(d.id),
        merchantId: String(d.merchant_id),
        stationId: String(d.station_id),
        stationName: d.station_name ? String(d.station_name) : '',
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
        updatedAt: String(d.updated_at),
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
        payloadJson: String(t.payload_json || '{}'),
        resultUrl: t.result_url ? String(t.result_url) : null,
        createdAt: String(t.created_at),
        updatedAt: String(t.updated_at),
      })),
    });
  })
);

app.post(
  '/api/merchant/bridge/pairing-code',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'hardware.manage');
    const code = createBridgePairingCode(
      db,
      merchantId,
      String(req.body?.stationName || 'Station comptoir'),
      req.auth!.userId
    );
    logAudit(
      db,
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      merchantId,
      'bridge.pairing_code_created',
      'bridge_pairing_code',
      code.code,
      `Code généré pour "${code.stationName}"`
    );
    res.status(201).json(code);
  })
);

app.post(
  '/api/merchant/bridge/stations/:id/revoke',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'hardware.manage');
    const st = db
      .prepare('SELECT id, name FROM bridge_stations WHERE id = ? AND merchant_id = ?')
      .get(req.params.id, merchantId) as { id: string; name: string } | undefined;
    if (!st) throw new ServiceError('Station introuvable', 404);
    db.prepare("UPDATE bridge_stations SET status = 'revoked' WHERE id = ?").run(st.id);
    db.prepare("UPDATE bridge_devices SET status = 'offline', enabled = 0 WHERE station_id = ?").run(
      st.id
    );
    logAudit(
      db,
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      merchantId,
      'bridge.station_revoked',
      'bridge_station',
      st.id,
      `Station révoquée : ${st.name}`
    );
    res.json({ ok: true });
  })
);

app.patch(
  '/api/merchant/hardware/devices/:id',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'hardware.manage');
    const dev = db
      .prepare('SELECT id, device_type FROM bridge_devices WHERE id = ? AND merchant_id = ?')
      .get(req.params.id, merchantId) as { id: string; device_type: string } | undefined;
    if (!dev) throw new ServiceError('Périphérique introuvable', 404);
    const { isDefault, enabled } = req.body || {};
    if (isDefault === true) {
      db.prepare('UPDATE bridge_devices SET is_default = 0 WHERE merchant_id = ? AND device_type = ?').run(
        merchantId,
        dev.device_type
      );
      db.prepare('UPDATE bridge_devices SET is_default = 1 WHERE id = ?').run(dev.id);
    }
    if (typeof enabled === 'boolean') {
      db.prepare('UPDATE bridge_devices SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, dev.id);
    }
    res.json({ ok: true });
  })
);

// Employees management
app.get(
  '/api/merchant/employees',
  requireAuth,
  requireRoles('merchant', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const rows = db
      .prepare("SELECT * FROM users WHERE merchant_id = ? AND role IN ('merchant','employee') ORDER BY role DESC, name ASC")
      .all(merchantId) as Array<Record<string, unknown>>;
    res.json(rows.map(mapUserRow));
  })
);

app.post(
  '/api/merchant/employees',
  requireAuth,
  requireRoles('merchant', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const { name, email, phone, password, permissions } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || String(password).length < 6) {
      throw new ServiceError('Nom, e-mail et mot de passe (min 6 car.) requis', 400);
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(cleanEmail)) {
      throw new ServiceError('Cet e-mail est déjà utilisé', 409);
    }
    const id = genId('emp');
    const now = new Date().toISOString();
    const perms = Array.isArray(permissions) ? permissions : ['orders.read'];
    db.prepare(`
      INSERT INTO users (id, email, name, phone, password_hash, role, merchant_id, permissions_json, wallet_balance, language, active, created_at)
      VALUES (?, ?, ?, ?, ?, 'employee', ?, ?, 0, 'fr', 1, ?)
    `).run(id, cleanEmail, String(name).trim(), String(phone || '').trim(), hashPassword(String(password)), merchantId, JSON.stringify(perms), now);
    logAudit(
      db,
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      merchantId,
      'employee.created',
      'user',
      id,
      `Employé ajouté : ${cleanEmail} (${perms.join(', ')})`
    );
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapUserRow(row));
  })
);

app.patch(
  '/api/merchant/employees/:id',
  requireAuth,
  requireRoles('merchant', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req);
    const emp = db
      .prepare("SELECT id FROM users WHERE id = ? AND merchant_id = ? AND role = 'employee'")
      .get(req.params.id, merchantId);
    if (!emp) throw new ServiceError('Employé introuvable', 404);
    if (Array.isArray(req.body?.permissions)) {
      db.prepare('UPDATE users SET permissions_json = ? WHERE id = ?').run(
        JSON.stringify(req.body.permissions),
        req.params.id
      );
    }
    if (typeof req.body?.active === 'boolean') {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(
        req.body.active ? 1 : 0,
        req.params.id
      );
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as Record<
      string,
      unknown
    >;
    res.json(mapUserRow(row));
  })
);

// Merchant Settings
app.patch(
  '/api/merchant/settings',
  requireAuth,
  requireRoles('merchant', 'employee', 'super_admin'),
  wrap((req, res) => {
    const merchantId = requireMerchantScope(req, 'settings.manage');
    const b = req.body || {};
    const fields: string[] = [];
    const values: Array<string | number> = [];

    if (typeof b.name === 'string' && b.name.trim()) {
      fields.push('name = ?');
      values.push(b.name.trim());
    }
    if (typeof b.address === 'string') {
      fields.push('address = ?');
      values.push(b.address.trim());
    }
    if (typeof b.phone === 'string') {
      fields.push('phone = ?');
      values.push(b.phone.trim());
    }
    if (typeof b.hours === 'string') {
      fields.push('hours = ?');
      values.push(b.hours.trim());
    }
    if (typeof b.isOpenNow === 'boolean') {
      fields.push('is_open_now = ?');
      values.push(b.isOpenNow ? 1 : 0);
    }
    if (typeof b.autoPrint === 'boolean') {
      fields.push('auto_print = ?');
      values.push(b.autoPrint ? 1 : 0);
    }
    if (Array.isArray(b.services)) {
      fields.push('services_json = ?');
      values.push(JSON.stringify(b.services));
    }
    if (typeof b.accentColor === 'string') {
      fields.push('accent_color = ?');
      values.push(b.accentColor);
    }
    if (fields.length > 0) {
      values.push(merchantId);
      db.prepare(`UPDATE shops SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    }
    const row = db.prepare('SELECT * FROM shops WHERE id = ?').get(merchantId) as Record<
      string,
      unknown
    >;
    res.json(mapShopRow(row, true));
  })
);

// ==========================================
// 6. QR PRINT BRIDGE DAEMON PROTOCOL
// ==========================================
app.post(
  '/api/bridge/pair',
  wrap((req, res) => {
    const { pairingCode, hostname, osPlatform, daemonVersion } = req.body || {};
    if (!pairingCode) throw new ServiceError('pairingCode requis', 400);
    const out = exchangePairingCode(db, {
      code: String(pairingCode),
      hostname: String(hostname || 'local-host'),
      osPlatform: String(osPlatform || process.platform),
      daemonVersion: String(daemonVersion || '1.0.0'),
      ipAddress: req.ip || '',
    });
    res.status(201).json(out);
  })
);

app.post(
  '/api/bridge/heartbeat',
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth!;
    const { daemonVersion, hostname, devices } = req.body || {};
    const now = new Date().toISOString();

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
        const seenUris = new Set<string>();
        for (const d of devices) {
          const uri = String(d.connectionUri || '').trim();
          if (!uri) continue;
          seenUris.add(uri);
          const existing = db
            .prepare('SELECT id FROM bridge_devices WHERE station_id = ? AND connection_uri = ?')
            .get(stationId, uri) as { id: string } | undefined;

          if (existing) {
            db.prepare(`
              UPDATE bridge_devices
              SET name = ?, model = ?, connection_type = ?, formats_json = ?, supports_color = ?, supports_duplex = ?, max_resolution_dpi = ?, status = ?, last_error = ?, toner_percent = ?, paper_level = ?, updated_at = ?
              WHERE id = ?
            `).run(
              String(d.name || 'Périphérique'),
              String(d.model || ''),
              String(d.connectionType || 'usb'),
              JSON.stringify(Array.isArray(d.formats) ? d.formats : ['A4']),
              d.supportsColor ? 1 : 0,
              d.supportsDuplex ? 1 : 0,
              Number(d.maxResolutionDpi || 600),
              String(d.status || 'online'),
              d.lastError ? String(d.lastError) : null,
              typeof d.tonerPercent === 'number' ? d.tonerPercent : null,
              d.paperLevel ? String(d.paperLevel) : null,
              now,
              existing.id
            );
          } else {
            db.prepare(`
              INSERT INTO bridge_devices (id, merchant_id, station_id, device_type, name, model, connection_type, connection_uri, formats_json, supports_color, supports_duplex, max_resolution_dpi, is_default, enabled, status, last_error, toner_percent, paper_level, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?)
            `).run(
              genId('dev'),
              merchantId,
              stationId,
              d.deviceType === 'scanner' ? 'scanner' : 'printer',
              String(d.name || 'Périphérique'),
              String(d.model || ''),
              String(d.connectionType || 'usb'),
              uri,
              JSON.stringify(Array.isArray(d.formats) ? d.formats : ['A4']),
              d.supportsColor ? 1 : 0,
              d.supportsDuplex ? 1 : 0,
              Number(d.maxResolutionDpi || 600),
              String(d.status || 'online'),
              d.lastError ? String(d.lastError) : null,
              typeof d.tonerPercent === 'number' ? d.tonerPercent : null,
              d.paperLevel ? String(d.paperLevel) : null,
              now
            );
          }
        }
        // Mark disappeared devices offline
        const allStationDevs = db
          .prepare('SELECT id, connection_uri FROM bridge_devices WHERE station_id = ?')
          .all(stationId) as Array<{ id: string; connection_uri: string }>;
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

    res.json({ ok: true, stationId, serverTime: now, nextPollMs: 5000 });
  })
);

app.post(
  '/api/bridge/tasks/lease',
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth!;
    const leased = leaseNextBridgeTask(db, stationId, merchantId, 120);
    if (!leased) {
      res.status(204).end();
      return;
    }
    res.json(leased);
  })
);

app.get(
  '/api/bridge/files/:fileId',
  requireBridgeAuth,
  wrap((req, res) => {
    const { merchantId } = req.bridgeAuth!;
    const f = db
      .prepare('SELECT * FROM order_files WHERE id = ? AND merchant_id = ?')
      .get(req.params.fileId, merchantId) as Record<string, unknown> | undefined;
    if (!f) throw new ServiceError('Fichier non rattaché à cette station/commerce', 403);
    const filePath = safeResolveUpload(String(f.stored_name));
    if (!fs.existsSync(filePath)) throw new ServiceError('Fichier introuvable sur le serveur', 404);
    res.setHeader('Content-Type', String(f.mime_type || 'application/octet-stream'));
    fs.createReadStream(filePath).pipe(res);
  })
);

app.post(
  '/api/bridge/tasks/:taskId/status',
  requireBridgeAuth,
  wrap((req, res) => {
    const { stationId, merchantId } = req.bridgeAuth!;
    const out = reportBridgeTaskStatus(db, {
      taskId: req.params.taskId,
      stationId,
      merchantId,
      leaseToken: String(req.body?.leaseToken || ''),
      status: req.body?.status,
      errorMessage: req.body?.errorMessage,
      resultUrl: req.body?.resultUrl,
    });
    res.json(out);
  })
);

app.post(
  '/api/bridge/scans/upload',
  requireBridgeAuth,
  wrap((req, res) => {
    const { merchantId } = req.bridgeAuth!;
    const { orderId, fileName, mimeType, base64Data } = req.body || {};
    if (!orderId || !base64Data) throw new ServiceError('orderId et base64Data requis', 400);
    const order = db
      .prepare('SELECT id, client_id, scan_download_token FROM orders WHERE id = ? AND merchant_id = ?')
      .get(String(orderId), merchantId) as
      | { id: string; client_id: string; scan_download_token: string | null }
      | undefined;
    if (!order) throw new ServiceError('Commande de scan introuvable pour ce commerce', 404);

    const ext = classifyFileExtension(String(fileName || 'scan.pdf')) || 'pdf';
    const rawBase64 = String(base64Data).includes(',')
      ? String(base64Data).split(',')[1]
      : String(base64Data);
    const buffer = Buffer.from(rawBase64, 'base64');
    const fileId = genId('scn');
    const storedName = `${fileId}.${ext}`;
    fs.writeFileSync(safeResolveUpload(storedName), buffer);

    const now = new Date().toISOString();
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
      String(mimeType || 'application/pdf'),
      buffer.length,
      ext,
      now
    );
    const downloadUrl = `/api/scans/download/${order.scan_download_token}`;
    res.status(201).json({ fileId, downloadUrl, sizeBytes: buffer.length });
  })
);

// ==========================================
// 7. SUPER ADMIN PORTAL
// ==========================================
app.get(
  '/api/admin/overview',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const shopsRows = db.prepare('SELECT * FROM shops ORDER BY created_at DESC').all() as Array<
      Record<string, unknown>
    >;
    const shops = shopsRows.map((r) => mapShopRow(r, false));
    const plans = db.prepare('SELECT * FROM plans').all() as Array<Record<string, unknown>>;
    const planMap = new Map(plans.map((p) => [String(p.code), Number(p.monthly_price_da)]));

    const activeShops = shops.filter((s) => s.status === 'active');
    const suspendedShops = shops.filter((s) => s.status === 'suspended');
    const activeSubs = shops.filter((s) => s.subscriptionStatus === 'active');
    const subRevenueDa = activeSubs.reduce(
      (acc, s) => acc + (planMap.get(s.planCode) || 0),
      0
    );
    const creditsDistributedDa = shops.reduce((acc, s) => acc + s.creditsSoldDa, 0);
    const commissionsTotalDa = shops.reduce((acc, s) => acc + s.commissionTotalDa, 0);
    const totalTx = (db.prepare('SELECT COUNT(*) as c FROM wallet_transactions').get() as { c: number }).c;
    const pendingProc = (
      db
        .prepare("SELECT COUNT(*) as c FROM procurement_requests WHERE status IN ('pending','verifying')")
        .get() as { c: number }
    ).c;
    const stationsOnline = (
      db.prepare("SELECT COUNT(*) as c FROM bridge_stations WHERE status = 'online'").get() as {
        c: number;
      }
    ).c;
    const printersOnline = (
      db
        .prepare("SELECT COUNT(*) as c FROM bridge_devices WHERE device_type = 'printer' AND status = 'online'")
        .get() as { c: number }
    ).c;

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
        printersOnline,
      },
      shops,
    });
  })
);

app.patch(
  '/api/admin/shops/:id',
  requireAuth,
  requireRoles('super_admin'),
  wrap((req, res) => {
    const shop = db.prepare('SELECT id, name, status FROM shops WHERE id = ?').get(req.params.id) as
      | { id: string; name: string; status: string }
      | undefined;
    if (!shop) throw new ServiceError('Commerce introuvable', 404);
    const { status, planCode } = req.body || {};
    if (status && ['active', 'pending', 'suspended'].includes(status)) {
      db.prepare('UPDATE shops SET status = ? WHERE id = ?').run(status, shop.id);
      logAudit(
        db,
        { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
        shop.id,
        `shop.${status}`,
        'shop',
        shop.id,
        `Statut de ${shop.name} : ${shop.status} → ${status}`
      );
    }
    if (planCode && ['STARTER', 'BUSINESS', 'PRO'].includes(planCode)) {
      db.prepare('UPDATE shops SET plan_code = ? WHERE id = ?').run(planCode, shop.id);
    }
    const row = db.prepare('SELECT * FROM shops WHERE id = ?').get(shop.id) as Record<
      string,
      unknown
    >;
    res.json(mapShopRow(row, false));
  })
);

app.get(
  '/api/admin/users',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 200').all() as Array<
      Record<string, unknown>
    >;
    res.json(rows.map(mapUserRow));
  })
);

app.get(
  '/api/admin/procurements',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const rows = db
      .prepare(`
        SELECT p.*, s.name as merchant_name
        FROM procurement_requests p
        LEFT JOIN shops s ON s.id = p.merchant_id
        ORDER BY p.created_at DESC LIMIT 100
      `)
      .all() as Array<Record<string, unknown>>;
    res.json(
      rows.map((p) => ({
        id: String(p.id),
        reference: String(p.reference),
        merchantId: String(p.merchant_id),
        merchantName: String(p.merchant_name || ''),
        amountDa: Number(p.amount_da),
        paymentMethod: String(p.payment_method),
        paymentReference: String(p.payment_reference),
        proofNote: String(p.proof_note || ''),
        comment: String(p.comment || ''),
        status: String(p.status),
        reviewedBy: p.reviewed_by ? String(p.reviewed_by) : null,
        reviewNote: p.review_note ? String(p.review_note) : null,
        createdAt: String(p.created_at),
        updatedAt: String(p.updated_at),
      }))
    );
  })
);

app.post(
  '/api/admin/procurements/:id/review',
  requireAuth,
  requireRoles('super_admin'),
  wrap((req, res) => {
    const { status, reviewNote } = req.body || {};
    if (!['verifying', 'approved', 'rejected'].includes(status)) {
      throw new ServiceError('Statut de revue invalide', 400);
    }
    const out = reviewProcurementAtomic(db, {
      requestId: req.params.id,
      nextStatus: status,
      actor: { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      reviewNote: String(reviewNote || ''),
    });
    res.json(out);
  })
);

app.get(
  '/api/admin/transactions',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const rows = db
      .prepare(`
        SELECT wt.*, s.name as merchant_name, u.name as user_name
        FROM wallet_transactions wt
        LEFT JOIN shops s ON s.id = wt.merchant_id
        LEFT JOIN users u ON u.id = wt.user_id
        ORDER BY wt.created_at DESC LIMIT 200
      `)
      .all() as Array<Record<string, unknown>>;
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
        createdAt: String(t.created_at),
      }))
    );
  })
);

app.get(
  '/api/admin/bridge',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const stations = db
      .prepare(`
        SELECT st.id, st.merchant_id, s.name as merchant_name, st.name, st.hostname, st.os_platform, st.daemon_version, st.token_prefix, st.status, st.last_heartbeat_at, st.ip_address, st.created_at
        FROM bridge_stations st
        LEFT JOIN shops s ON s.id = st.merchant_id
        ORDER BY st.created_at DESC
      `)
      .all() as Array<Record<string, unknown>>;
    const devices = db
      .prepare(`
        SELECT d.*, s.name as station_name
        FROM bridge_devices d
        LEFT JOIN bridge_stations s ON s.id = d.station_id
        ORDER BY d.updated_at DESC
      `)
      .all() as Array<Record<string, unknown>>;
    res.json({
      stations: stations.map((s) => ({
        id: String(s.id),
        merchantId: String(s.merchant_id),
        merchantName: String(s.merchant_name || ''),
        name: String(s.name),
        hostname: String(s.hostname),
        osPlatform: String(s.os_platform),
        daemonVersion: String(s.daemon_version),
        tokenPrefix: String(s.token_prefix),
        status: String(s.status),
        lastHeartbeatAt: s.last_heartbeat_at ? String(s.last_heartbeat_at) : null,
        ipAddress: s.ip_address ? String(s.ip_address) : null,
        createdAt: String(s.created_at),
      })),
      devices: devices.map((d) => ({
        id: String(d.id),
        merchantId: String(d.merchant_id),
        stationId: String(d.station_id),
        stationName: String(d.station_name || ''),
        deviceType: String(d.device_type),
        name: String(d.name),
        model: String(d.model),
        connectionType: String(d.connection_type),
        status: String(d.status),
        supportsColor: Boolean(d.supports_color),
        supportsDuplex: Boolean(d.supports_duplex),
      })),
    });
  })
);

app.get(
  '/api/admin/audit-logs',
  requireAuth,
  requireRoles('super_admin'),
  wrap((_req, res) => {
    const rows = db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200')
      .all() as Array<Record<string, unknown>>;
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
        createdAt: String(a.created_at),
      }))
    );
  })
);

app.put(
  '/api/admin/plans/:id',
  requireAuth,
  requireRoles('super_admin'),
  wrap((req, res) => {
    const { monthlyPriceDa, annualPriceDa } = req.body || {};
    db.prepare('UPDATE plans SET monthly_price_da = ?, annual_price_da = ? WHERE id = ?').run(
      Number(monthlyPriceDa),
      Number(annualPriceDa),
      req.params.id
    );
    logAudit(
      db,
      { id: req.auth!.userId, name: req.auth!.name, role: req.auth!.role },
      null,
      'plan.updated',
      'plan',
      req.params.id,
      `Tarifs mis à jour : ${monthlyPriceDa} DA/mois · ${annualPriceDa} DA/an`
    );
    res.json({ ok: true });
  })
);

// ==========================================
// 8. NOTIFICATIONS CENTER (Role-Scoped)
// ==========================================
app.get(
  '/api/notifications',
  requireAuth,
  wrap((req, res) => {
    const auth = req.auth!;
    let rows: Array<Record<string, unknown>> = [];
    if (auth.role === 'super_admin') {
      rows = db
        .prepare("SELECT * FROM notifications WHERE role_scope IN ('super_admin','all') ORDER BY created_at DESC LIMIT 60")
        .all() as Array<Record<string, unknown>>;
    } else if (auth.role === 'merchant' || auth.role === 'employee') {
      rows = db
        .prepare("SELECT * FROM notifications WHERE (merchant_id = ? AND role_scope = 'merchant') OR user_id = ? ORDER BY created_at DESC LIMIT 60")
        .all(auth.merchantId || '', auth.userId) as Array<Record<string, unknown>>;
    } else {
      rows = db
        .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
        .all(auth.userId) as Array<Record<string, unknown>>;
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
        createdAt: String(n.created_at),
      }))
    );
  })
);

app.post(
  '/api/notifications/:id/read',
  requireAuth,
  wrap((req, res) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  })
);

// ==========================================
// 9. VITE DEV MIDDLEWARE / STATIC PROD SERVING
// ==========================================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Route API introuvable' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QR Print server running on http://0.0.0.0:${PORT}`);
  });
}

export { app };
export default app;

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start QR Print server:', err);
    process.exit(1);
  });
}
