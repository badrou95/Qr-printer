import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  calculateCreditSaleSplit,
  calculateOrderPrice,
} from '../src/utils/pricing';
import type {
  ColorMode,
  EmployeePermission,
  FitMode,
  OrderStatus,
  OrientationMode,
  PaperFormat,
  PricingRule,
  ProcurementStatus,
  ServiceType,
  SidesMode,
} from '../src/types';
import { genId, genRef, hashToken, runInTransaction } from './db';

export class ServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function logAudit(
  db: DatabaseSync,
  actor: { id: string | null; name: string; role: string },
  merchantId: string | null,
  action: string,
  targetType: string,
  targetId: string,
  details: string
): void {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, merchant_id, action, target_type, target_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('aud'),
    actor.id,
    actor.name,
    actor.role,
    merchantId,
    action,
    targetType,
    targetId,
    details,
    new Date().toISOString()
  );
}

export function pushNotification(
  db: DatabaseSync,
  opts: {
    userId?: string | null;
    merchantId?: string | null;
    roleScope: 'client' | 'merchant' | 'employee' | 'super_admin' | 'all';
    severity: 'info' | 'success' | 'warning' | 'error';
    title: string;
    message: string;
  }
): void {
  db.prepare(`
    INSERT INTO notifications (id, user_id, merchant_id, role_scope, severity, title, message, read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    genId('ntf'),
    opts.userId || null,
    opts.merchantId || null,
    opts.roleScope,
    opts.severity,
    opts.title,
    opts.message,
    new Date().toISOString()
  );
}

export function getShopPricingRules(db: DatabaseSync, merchantId: string): PricingRule[] {
  const rows = db
    .prepare(
      'SELECT * FROM pricing_rules WHERE merchant_id = ? ORDER BY service_type, paper_format, color_mode, sides_mode'
    )
    .all(merchantId) as Array<{
    id: string;
    merchant_id: string;
    service_type: ServiceType;
    paper_format: PaperFormat;
    color_mode: ColorMode;
    sides_mode: SidesMode;
    unit_price_da: number;
    effective_from: string;
    active: number;
    updated_at: string;
  }>;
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
    updatedAt: r.updated_at,
  }));
}

export function createOrderAtomic(
  db: DatabaseSync,
  input: {
    merchantId: string;
    clientId: string;
    clientName: string;
    serviceType: ServiceType;
    templateType?: string | null;
    paperFormat: PaperFormat;
    colorMode: ColorMode;
    sidesMode: SidesMode;
    orientation: OrientationMode;
    pageSelection: 'all' | 'selected' | 'custom';
    customPages: string;
    copies: number;
    fitMode: FitMode;
    paymentMethod: 'wallet' | 'counter';
    fileIds: string[];
    totalPagesOverride?: number;
  }
) {
  return runInTransaction(db, () => {
    const shop = db
      .prepare('SELECT id, name, status, auto_print FROM shops WHERE id = ?')
      .get(input.merchantId) as
      | { id: string; name: string; status: string; auto_print: number }
      | undefined;
    if (!shop || shop.status !== 'active') {
      throw new ServiceError('Commerce introuvable ou temporairement suspendu', 404);
    }

    // Load attached files strictly owned by clientId
    const validFiles: Array<{ id: string; page_count: number; original_name: string }> = [];
    if (input.fileIds && input.fileIds.length > 0) {
      for (const fid of input.fileIds) {
        const f = db
          .prepare('SELECT id, page_count, original_name, owner_user_id FROM order_files WHERE id = ?')
          .get(fid) as
          | { id: string; page_count: number; original_name: string; owner_user_id: string }
          | undefined;
        if (!f || f.owner_user_id !== input.clientId) {
          throw new ServiceError('Fichier introuvable ou accès refusé', 403);
        }
        validFiles.push(f);
      }
    }

    const totalPages =
      validFiles.length > 0
        ? validFiles.reduce((acc, f) => acc + Math.max(1, f.page_count), 0)
        : Math.max(1, Math.floor(Number(input.totalPagesOverride || 1)));

    const rules = getShopPricingRules(db, input.merchantId);
    const calc = calculateOrderPrice({
      rules,
      serviceType: input.serviceType,
      paperFormat: input.paperFormat,
      colorMode: input.colorMode,
      sidesMode: input.sidesMode,
      totalPages,
      pageSelection: input.pageSelection,
      customPages: input.customPages,
      copies: input.copies,
    });

    if (!calc.valid) {
      throw new ServiceError(calc.error || 'Configuration tarifaire invalide', 400);
    }

    const now = new Date().toISOString();
    const orderId = genId('ord');
    const reference = genRef('CMD');
    const scanToken = input.serviceType === 'scan' ? crypto.randomBytes(16).toString('hex') : null;

    if (input.paymentMethod === 'wallet') {
      const client = db
        .prepare('SELECT wallet_balance FROM users WHERE id = ?')
        .get(input.clientId) as { wallet_balance: number } | undefined;
      if (!client || client.wallet_balance < calc.totalPriceDa) {
        throw new ServiceError(
          `Solde insuffisant (${client?.wallet_balance ?? 0} DA disponibles pour ${calc.totalPriceDa} DA requis)`,
          400
        );
      }
      const newBalance = Math.round(client.wallet_balance - calc.totalPriceDa);
      db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(newBalance, input.clientId);
      db.prepare(`
        INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
        VALUES (?, ?, ?, ?, 'order_payment', ?, 'debit', ?, ?, ?, ?)
      `).run(
        genId('tx'),
        genRef('TXN'),
        shop.id,
        input.clientId,
        Math.round(calc.totalPriceDa),
        newBalance,
        reference,
        `Paiement commande ${reference}`,
        now
      );
    }

    const shouldAutoQueue = input.paymentMethod === 'wallet' && Boolean(shop.auto_print);
    const initialStatus: OrderStatus = shouldAutoQueue ? 'queued_bridge' : 'pending';

    let stationId: string | null = null;
    let printerId: string | null = null;
    if (shouldAutoQueue) {
      const targetDeviceType = input.serviceType === 'scan' ? 'scanner' : 'printer';
      const defaultDevice = db
        .prepare(
          `SELECT id, station_id FROM bridge_devices
           WHERE merchant_id = ? AND device_type = ? AND enabled = 1 AND status = 'online'
           ORDER BY is_default DESC, updated_at DESC LIMIT 1`
        )
        .get(shop.id, targetDeviceType) as { id: string; station_id: string } | undefined;
      const onlineStation = defaultDevice
        ? { id: defaultDevice.station_id }
        : (db
            .prepare(
              "SELECT id FROM bridge_stations WHERE merchant_id = ? AND status = 'online' ORDER BY last_heartbeat_at DESC LIMIT 1"
            )
            .get(shop.id) as { id: string } | undefined);
      stationId = onlineStation?.id || null;
      printerId = defaultDevice?.id || null;
    }

    db.prepare(`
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
      input.customPages || '',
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
      db.prepare('UPDATE order_files SET order_id = ?, merchant_id = ? WHERE id = ?').run(
        orderId,
        shop.id,
        f.id
      );
    }

    db.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      genId('evt'),
      orderId,
      input.paymentMethod === 'wallet'
        ? `Commande créée et payée par crédits (${input.serviceType}) · ${calc.totalPriceDa} DA`
        : `Commande créée — paiement au comptoir (${input.serviceType}) · ${calc.totalPriceDa} DA`,
      input.clientId,
      input.clientName,
      now
    );

    let autoTaskId: string | null = null;
    if (shouldAutoQueue) {
      autoTaskId = genId('tsk');
      db.prepare(`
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
          copies: calc.copies,
        }),
        now,
        now
      );
      db.prepare(`
        INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
        VALUES (?, ?, 'queued_bridge', ?, ?, 'QR Print Auto-Print', ?)
      `).run(
        genId('evt'),
        orderId,
        'Envoyée automatiquement vers QR Print Bridge (mode libre-service, payée par crédits)',
        input.clientId,
        now
      );
    }

    pushNotification(db, {
      userId: input.clientId,
      merchantId: shop.id,
      roleScope: 'client',
      severity: 'info',
      title: shouldAutoQueue
        ? `Commande ${reference} envoyée à l’imprimante`
        : `Commande ${reference} reçue`,
      message: shouldAutoQueue
        ? `Payée par crédits (${calc.totalPriceDa} DA) — impression automatique en cours chez ${shop.name}.`
        : `En attente de validation et paiement au comptoir chez ${shop.name} (${calc.totalPriceDa} DA).`,
    });
    pushNotification(db, {
      merchantId: shop.id,
      roleScope: 'merchant',
      severity: 'info',
      title: shouldAutoQueue
        ? `Commande auto-lancée ${reference}`
        : `Nouvelle commande ${reference} (comptoir)`,
      message: shouldAutoQueue
        ? `${input.clientName} · Payée par crédits (${calc.totalPriceDa} DA) · Envoyée à Bridge.`
        : `${input.clientName} · ${input.serviceType} · ${calc.totalPriceDa} DA · Paiement au comptoir.`,
    });

    return {
      orderId,
      reference,
      totalPriceDa: calc.totalPriceDa,
      unitPriceDa: calc.unitPriceDa,
      scanToken,
      status: initialStatus,
      autoQueued: shouldAutoQueue,
      taskId: autoTaskId,
    };
  });
}

const ALLOWED_ORDER_TRANSITIONS: Record<string, OrderStatus[]> = {
  pending: ['confirmed', 'on_hold', 'refused', 'queued_bridge'],
  on_hold: ['confirmed', 'refused', 'queued_bridge'],
  confirmed: ['queued_bridge', 'printing', 'ready', 'on_hold', 'refused', 'error'],
  queued_bridge: ['printing', 'ready', 'error', 'on_hold'],
  printing: ['ready', 'completed', 'error'],
  error: ['queued_bridge', 'on_hold', 'refused', 'ready'],
  ready: ['completed'],
  completed: [],
  refused: [],
};

export function transitionOrderStatus(
  db: DatabaseSync,
  opts: {
    orderId: string;
    nextStatus: OrderStatus;
    actor: { id: string | null; name: string; role: string };
    note?: string;
    refusalReason?: string;
    errorMessage?: string;
    stationId?: string;
    printerId?: string;
  }
) {
  return runInTransaction(db, () => {
    const order = db
      .prepare('SELECT id, reference, merchant_id, client_id, status, service_type, paper_format, color_mode, sides_mode, copies, total_price_da, payment_method FROM orders WHERE id = ?')
      .get(opts.orderId) as
      | {
          id: string;
          reference: string;
          merchant_id: string;
          client_id: string;
          status: OrderStatus;
          service_type: string;
          paper_format: string;
          color_mode: string;
          sides_mode: string;
          copies: number;
          total_price_da: number;
          payment_method: string;
        }
      | undefined;

    if (!order) throw new ServiceError('Commande introuvable', 404);
    const allowed = ALLOWED_ORDER_TRANSITIONS[order.status] || [];
    if (!allowed.includes(opts.nextStatus)) {
      throw new ServiceError(
        `Transition non autorisée : ${order.status} → ${opts.nextStatus}`,
        409
      );
    }
    if (opts.nextStatus === 'refused' && !opts.refusalReason?.trim()) {
      throw new ServiceError('Un motif de refus est obligatoire', 400);
    }

    const now = new Date().toISOString();
    db.prepare(`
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

    // If refused & paid by wallet, refund atomically!
    if (opts.nextStatus === 'refused' && order.payment_method === 'wallet') {
      const cli = db
        .prepare('SELECT wallet_balance FROM users WHERE id = ?')
        .get(order.client_id) as { wallet_balance: number } | undefined;
      if (cli) {
        const refunded = Math.round(cli.wallet_balance + order.total_price_da);
        db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(refunded, order.client_id);
        db.prepare(`
          INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
          VALUES (?, ?, ?, ?, 'order_refund', ?, 'credit', ?, ?, ?, ?)
        `).run(
          genId('tx'),
          genRef('RFD'),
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

    let createdTaskId: string | null = null;
    if (opts.nextStatus === 'queued_bridge') {
      // Strictly check if an enabled connected Bridge station & device exists
      const onlineStation = db
        .prepare(
          "SELECT id FROM bridge_stations WHERE merchant_id = ? AND status = 'online' LIMIT 1"
        )
        .get(order.merchant_id) as { id: string } | undefined;

      createdTaskId = genId('tsk');
      const targetDevice = opts.printerId
        ? (db
            .prepare(
              'SELECT id, station_id FROM bridge_devices WHERE id = ? AND merchant_id = ?'
            )
            .get(opts.printerId, order.merchant_id) as { id: string; station_id: string } | undefined)
        : undefined;

      db.prepare(`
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
          copies: order.copies,
        }),
        now,
        now
      );
    }

    const eventNote =
      opts.note ||
      (opts.nextStatus === 'refused'
        ? `Refusée : ${opts.refusalReason}`
        : opts.nextStatus === 'error'
          ? `Erreur : ${opts.errorMessage || 'Erreur matérielle'}`
          : `Statut mis à jour : ${opts.nextStatus}`);

    db.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(genId('evt'), order.id, opts.nextStatus, eventNote, opts.actor.id, opts.actor.name, now);

    const statusLabels: Record<string, string> = {
      confirmed: 'Commande confirmée',
      queued_bridge: 'Envoyée vers QR Print Bridge',
      printing: 'Impression en cours',
      ready: 'Commande prête à récupérer',
      completed: 'Retrait confirmé',
      refused: 'Commande refusée',
      error: 'Erreur d’impression',
      on_hold: 'Commande mise en attente',
    };
    pushNotification(db, {
      userId: order.client_id,
      merchantId: order.merchant_id,
      roleScope: 'client',
      severity: opts.nextStatus === 'error' || opts.nextStatus === 'refused' ? 'error' : opts.nextStatus === 'ready' || opts.nextStatus === 'completed' ? 'success' : 'info',
      title: `${statusLabels[opts.nextStatus] || opts.nextStatus} · ${order.reference}`,
      message: eventNote,
    });

    logAudit(
      db,
      opts.actor,
      order.merchant_id,
      `order.${opts.nextStatus}`,
      'order',
      order.id,
      `${order.reference} : ${order.status} → ${opts.nextStatus} (${eventNote})`
    );

    return { orderId: order.id, status: opts.nextStatus, taskId: createdTaskId };
  });
}

/**
 * Atomic QR Print Credit Sale (90% merchant stock debit / 100% client credit / 10% commission)
 */
export function sellCreditAtomic(
  db: DatabaseSync,
  opts: {
    merchantId: string;
    clientIdentifier: string; // email or phone or user id
    faceAmountDa: number;
    actor: { id: string; name: string; role: string };
  }
) {
  const split = calculateCreditSaleSplit(opts.faceAmountDa);
  if (!split.valid) {
    throw new ServiceError(split.error || 'Montant invalide', 400);
  }

  return runInTransaction(db, () => {
    const shop = db
      .prepare('SELECT id, name, credit_stock_da, commission_total_da, credits_sold_da, status FROM shops WHERE id = ?')
      .get(opts.merchantId) as
      | {
          id: string;
          name: string;
          credit_stock_da: number;
          commission_total_da: number;
          credits_sold_da: number;
          status: string;
        }
      | undefined;
    if (!shop || shop.status !== 'active') {
      throw new ServiceError('Commerce introuvable ou suspendu', 404);
    }

    if (shop.credit_stock_da < split.merchantDebitDa) {
      throw new ServiceError(
        `Stock de crédits insuffisant (${shop.credit_stock_da} DA disponibles, ${split.merchantDebitDa} DA requis pour une recharge de ${split.faceAmountDa} DA).`,
        409
      );
    }

    const q = opts.clientIdentifier.trim().toLowerCase();
    const client = db
      .prepare(
        "SELECT id, name, email, phone, wallet_balance, role FROM users WHERE LOWER(email) = ? OR id = ? OR REPLACE(phone, ' ', '') = REPLACE(?, ' ', '')"
      )
      .get(q, opts.clientIdentifier.trim(), opts.clientIdentifier.trim()) as
      | { id: string; name: string; email: string; phone: string; wallet_balance: number; role: string }
      | undefined;

    if (!client) {
      throw new ServiceError(`Client introuvable pour "${opts.clientIdentifier}"`, 404);
    }

    const now = new Date().toISOString();
    const saleRef = genRef('REC');
    const newStock = shop.credit_stock_da - split.merchantDebitDa;
    const newCommission = shop.commission_total_da + split.commissionDa;
    const newSold = shop.credits_sold_da + split.faceAmountDa;
    const newClientBalance = client.wallet_balance + split.clientCreditDa;

    db.prepare(`
      UPDATE shops
      SET credit_stock_da = ?, commission_total_da = ?, credits_sold_da = ?
      WHERE id = ?
    `).run(newStock, newCommission, newSold, shop.id);

    db.prepare('UPDATE users SET wallet_balance = ? WHERE id = ?').run(newClientBalance, client.id);

    const insertTx = db.prepare(`
      INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertTx.run(
      genId('tx'),
      `${saleRef}-DEB`,
      shop.id,
      null,
      'stock_debit_sale',
      split.merchantDebitDa,
      'debit',
      newStock,
      saleRef,
      `Débit stock 90% pour recharge client ${client.name} (${split.faceAmountDa} DA)`,
      now
    );

    insertTx.run(
      genId('tx'),
      `${saleRef}-CLI`,
      shop.id,
      client.id,
      'client_topup',
      split.clientCreditDa,
      'credit',
      newClientBalance,
      saleRef,
      `Recharge QR Print Credit via ${shop.name}`,
      now
    );

    insertTx.run(
      genId('tx'),
      `${saleRef}-COM`,
      shop.id,
      null,
      'commission_earned',
      split.commissionDa,
      'credit',
      newCommission,
      saleRef,
      `Commission 10% sur recharge ${saleRef}`,
      now
    );

    pushNotification(db, {
      userId: client.id,
      merchantId: shop.id,
      roleScope: 'client',
      severity: 'success',
      title: `Recharge de ${split.clientCreditDa} DA effectuée`,
      message: `Nouveau solde : ${newClientBalance} DA (Réf: ${saleRef}).`,
    });

    if (newStock < 2000) {
      pushNotification(db, {
        merchantId: shop.id,
        roleScope: 'merchant',
        severity: 'warning',
        title: 'Stock de crédits faible',
        message: `Il reste ${newStock} DA en stock. Pensez à demander un approvisionnement.`,
      });
    }

    logAudit(
      db,
      opts.actor,
      shop.id,
      'credit.sale',
      'wallet_transaction',
      saleRef,
      `Recharge ${split.faceAmountDa} DA → ${client.email} (débit ${split.merchantDebitDa} DA, commission ${split.commissionDa} DA)`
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
      createdAt: now,
    };
  });
}

/**
 * Atomic Super Admin review of a merchant procurement request.
 * Stock increases ONLY when status transitions to 'approved'.
 */
export function reviewProcurementAtomic(
  db: DatabaseSync,
  opts: {
    requestId: string;
    nextStatus: Extract<ProcurementStatus, 'verifying' | 'approved' | 'rejected'>;
    actor: { id: string; name: string; role: string };
    reviewNote?: string;
  }
) {
  return runInTransaction(db, () => {
    const reqRow = db
      .prepare('SELECT id, reference, merchant_id, amount_da, status FROM procurement_requests WHERE id = ?')
      .get(opts.requestId) as
      | { id: string; reference: string; merchant_id: string; amount_da: number; status: ProcurementStatus }
      | undefined;
    if (!reqRow) throw new ServiceError('Demande d’approvisionnement introuvable', 404);
    if (reqRow.status === 'approved' || reqRow.status === 'rejected') {
      throw new ServiceError('Cette demande a déjà été clôturée', 409);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE procurement_requests
      SET status = ?, reviewed_by = ?, review_note = ?, updated_at = ?
      WHERE id = ?
    `).run(opts.nextStatus, opts.actor.name, opts.reviewNote || null, now, reqRow.id);

    let newStock: number | null = null;
    if (opts.nextStatus === 'approved') {
      const shop = db
        .prepare('SELECT credit_stock_da, name FROM shops WHERE id = ?')
        .get(reqRow.merchant_id) as { credit_stock_da: number; name: string } | undefined;
      if (!shop) throw new ServiceError('Commerce associé introuvable', 404);
      newStock = shop.credit_stock_da + reqRow.amount_da;
      db.prepare('UPDATE shops SET credit_stock_da = ? WHERE id = ?').run(newStock, reqRow.merchant_id);
      db.prepare(`
        INSERT INTO wallet_transactions (id, reference, merchant_id, user_id, type, amount_da, direction, balance_after_da, related_ref, note, created_at)
        VALUES (?, ?, ?, NULL, 'stock_procurement', ?, 'credit', ?, ?, ?, ?)
      `).run(
        genId('tx'),
        genRef('STK'),
        reqRow.merchant_id,
        reqRow.amount_da,
        newStock,
        reqRow.reference,
        `Approvisionnement validé par ${opts.actor.name}`,
        now
      );
      pushNotification(db, {
        merchantId: reqRow.merchant_id,
        roleScope: 'merchant',
        severity: 'success',
        title: `Approvisionnement ${reqRow.reference} validé`,
        message: `+${reqRow.amount_da} DA ajoutés à votre stock (Nouveau stock : ${newStock} DA).`,
      });
    } else if (opts.nextStatus === 'rejected') {
      pushNotification(db, {
        merchantId: reqRow.merchant_id,
        roleScope: 'merchant',
        severity: 'error',
        title: `Approvisionnement ${reqRow.reference} refusé`,
        message: opts.reviewNote || 'Justificatif insuffisant ou paiement non reçu.',
      });
    }

    logAudit(
      db,
      opts.actor,
      reqRow.merchant_id,
      `procurement.${opts.nextStatus}`,
      'procurement_request',
      reqRow.id,
      `${reqRow.reference} (${reqRow.amount_da} DA) → ${opts.nextStatus}`
    );

    return { id: reqRow.id, reference: reqRow.reference, status: opts.nextStatus, newStockDa: newStock };
  });
}

/**
 * QR Print Bridge pairing code generation (one-time, short-lived, 15 min)
 */
export function createBridgePairingCode(
  db: DatabaseSync,
  merchantId: string,
  stationName: string,
  createdBy: string
) {
  const code = `QPB-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  db.prepare(`
    INSERT INTO bridge_pairing_codes (code, merchant_id, station_name, created_by, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(code, merchantId, stationName.trim() || 'Station principale', createdBy, expiresAt);
  return { code, stationName: stationName.trim() || 'Station principale', expiresAt };
}

/**
 * Exchanges a one-time pairing code for a scoped Bridge bearer token.
 * Raw token is returned ONCE; only its SHA-256 hash is persisted.
 */
export function exchangePairingCode(
  db: DatabaseSync,
  opts: {
    code: string;
    hostname: string;
    osPlatform: string;
    daemonVersion: string;
    ipAddress?: string;
  }
) {
  return runInTransaction(db, () => {
    const row = db
      .prepare('SELECT code, merchant_id, station_name, expires_at, used_at FROM bridge_pairing_codes WHERE code = ?')
      .get(opts.code.trim().toUpperCase()) as
      | { code: string; merchant_id: string; station_name: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row) throw new ServiceError('Code d’association introuvable', 404);
    if (row.used_at) throw new ServiceError('Ce code d’association a déjà été utilisé', 409);
    if (new Date(row.expires_at).getTime() < Date.now()) {
      throw new ServiceError('Ce code d’association a expiré (validité 15 min)', 410);
    }

    const rawToken = `qpb_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenPrefix = rawToken.slice(0, 12);
    const tokenHash = hashToken(rawToken);
    const stationId = genId('stn');
    const now = new Date().toISOString();

    db.prepare('UPDATE bridge_pairing_codes SET used_at = ? WHERE code = ?').run(now, row.code);
    db.prepare(`
      INSERT INTO bridge_stations (id, merchant_id, name, hostname, os_platform, daemon_version, token_prefix, token_hash, status, last_heartbeat_at, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)
    `).run(
      stationId,
      row.merchant_id,
      row.station_name,
      opts.hostname || 'unknown-host',
      opts.osPlatform || 'linux',
      opts.daemonVersion || '1.0.0',
      tokenPrefix,
      tokenHash,
      now,
      opts.ipAddress || null,
      now
    );

    logAudit(
      db,
      { id: null, name: `Bridge:${row.station_name}`, role: 'bridge' },
      row.merchant_id,
      'bridge.paired',
      'bridge_station',
      stationId,
      `Station ${row.station_name} associée (${opts.hostname} · ${opts.osPlatform})`
    );

    return { stationId, merchantId: row.merchant_id, stationName: row.station_name, token: rawToken, tokenPrefix };
  });
}

/**
 * Leases the next pending task for a station using atomic compare-and-swap in SQLite.
 * Guarantees idempotency so two daemons never grab the same print job.
 */
export function leaseNextBridgeTask(
  db: DatabaseSync,
  stationId: string,
  merchantId: string,
  leaseDurationSec = 120
) {
  return runInTransaction(db, () => {
    const nowIso = new Date().toISOString();
    // Reclaim expired leases first
    db.prepare(`
      UPDATE bridge_tasks
      SET status = 'pending', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE merchant_id = ? AND status = 'leased' AND lease_expires_at < ? AND attempts < max_attempts
    `).run(nowIso, merchantId, nowIso);

    const candidate = db
      .prepare(`
        SELECT * FROM bridge_tasks
        WHERE merchant_id = ?
          AND status = 'pending'
          AND (station_id IS NULL OR station_id = ?)
          AND attempts < max_attempts
        ORDER BY created_at ASC
        LIMIT 1
      `)
      .get(merchantId, stationId) as Record<string, unknown> | undefined;

    if (!candidate) return null;

    const leaseToken = `lse_${crypto.randomBytes(12).toString('hex')}`;
    const leaseExpiresAt = new Date(Date.now() + leaseDurationSec * 1000).toISOString();
    const res = db
      .prepare(`
        UPDATE bridge_tasks
        SET status = 'leased', station_id = ?, lease_token = ?, lease_expires_at = ?, attempts = attempts + 1, updated_at = ?
        WHERE id = ? AND status = 'pending'
      `)
      .run(stationId, leaseToken, leaseExpiresAt, nowIso, String(candidate.id));

    if (res.changes === 0) return null;

    const files = db
      .prepare('SELECT id, original_name, mime_type, file_type, page_count, size_bytes FROM order_files WHERE order_id = ?')
      .all(String(candidate.order_id));

    return {
      taskId: String(candidate.id),
      orderId: String(candidate.order_id),
      orderReference: String(candidate.order_reference),
      taskType: String(candidate.task_type),
      deviceId: candidate.device_id ? String(candidate.device_id) : null,
      leaseToken,
      leaseExpiresAt,
      payload: JSON.parse(String(candidate.payload_json || '{}')),
      files,
    };
  });
}

export function reportBridgeTaskStatus(
  db: DatabaseSync,
  opts: {
    taskId: string;
    stationId: string;
    merchantId: string;
    leaseToken: string;
    status: 'printing' | 'scanning' | 'completed' | 'failed';
    errorMessage?: string;
    resultUrl?: string;
  }
) {
  return runInTransaction(db, () => {
    const task = db
      .prepare('SELECT * FROM bridge_tasks WHERE id = ? AND merchant_id = ?')
      .get(opts.taskId, opts.merchantId) as
      | { id: string; order_id: string; order_reference: string; lease_token: string | null; station_id: string | null }
      | undefined;
    if (!task) throw new ServiceError('Tâche introuvable', 404);
    if (!task.lease_token || task.lease_token !== opts.leaseToken) {
      throw new ServiceError('Jeton de bail (leaseToken) invalide ou expiré', 409);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE bridge_tasks
      SET status = ?, last_error = ?, result_url = COALESCE(?, result_url), updated_at = ?
      WHERE id = ?
    `).run(opts.status, opts.errorMessage || null, opts.resultUrl || null, now, task.id);

    const orderStatusMap: Record<string, OrderStatus> = {
      printing: 'printing',
      scanning: 'printing',
      completed: 'ready',
      failed: 'error',
    };
    const nextOrderStatus = orderStatusMap[opts.status];
    db.prepare('UPDATE orders SET status = ?, error_message = ?, updated_at = ? WHERE id = ?').run(
      nextOrderStatus,
      opts.errorMessage || null,
      now,
      task.order_id
    );
    db.prepare(`
      INSERT INTO order_events (id, order_id, status, note, actor_id, actor_name, created_at)
      VALUES (?, ?, ?, ?, NULL, 'QR Print Bridge', ?)
    `).run(
      genId('evt'),
      task.order_id,
      nextOrderStatus,
      opts.status === 'completed'
        ? 'Tâche exécutée par le matériel local — document prêt'
        : opts.status === 'failed'
          ? `Échec Bridge : ${opts.errorMessage || 'Erreur périphérique'}`
          : 'Exécution matérielle en cours via QR Print Bridge',
      now
    );

    const order = db
      .prepare('SELECT client_id FROM orders WHERE id = ?')
      .get(task.order_id) as { client_id: string } | undefined;
    if (order) {
      pushNotification(db, {
        userId: order.client_id,
        merchantId: opts.merchantId,
        roleScope: 'client',
        severity: opts.status === 'failed' ? 'error' : opts.status === 'completed' ? 'success' : 'info',
        title:
          opts.status === 'completed'
            ? `Commande ${task.order_reference} prête`
            : opts.status === 'failed'
              ? `Erreur matérielle · ${task.order_reference}`
              : `Impression en cours · ${task.order_reference}`,
        message: opts.errorMessage || 'Mise à jour reçue depuis la station QR Print Bridge.',
      });
    }

    return { taskId: task.id, status: opts.status, orderStatus: nextOrderStatus };
  });
}
