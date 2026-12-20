import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { createDbContext, runInTransaction } from './db';
import {
  createBridgePairingCode,
  createOrderAtomic,
  exchangePairingCode,
  leaseNextBridgeTask,
  reportBridgeTaskStatus,
  reviewProcurementAtomic,
  sellCreditAtomic,
  transitionOrderStatus,
} from './service';
import { hasMerchantPermission } from './auth';

function freshDb() {
  return createDbContext(':memory:', path.join(os.tmpdir(), 'qrprint-test-uploads'));
}

test('Atomic QR Print Credit sale debits 90%, credits 100%, records 10% commission', () => {
  const { db } = freshDb();
  const beforeShop = db.prepare('SELECT credit_stock_da, commission_total_da, credits_sold_da FROM shops WHERE id = ?').get('shop_alger_centre') as {
    credit_stock_da: number;
    commission_total_da: number;
    credits_sold_da: number;
  };
  const beforeClient = db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get('usr_client_1') as { wallet_balance: number };

  const receipt = sellCreditAtomic(db, {
    merchantId: 'shop_alger_centre',
    clientIdentifier: 'client@qrprint.dz',
    faceAmountDa: 1000,
    actor: { id: 'usr_merchant_1', name: 'Yacine', role: 'merchant' },
  });

  assert.equal(receipt.merchantDebitDa, 900);
  assert.equal(receipt.commissionDa, 100);
  assert.equal(receipt.clientBalanceAfterDa, beforeClient.wallet_balance + 1000);
  assert.equal(receipt.merchantStockAfterDa, beforeShop.credit_stock_da - 900);

  const afterShop = db.prepare('SELECT credit_stock_da, commission_total_da, credits_sold_da FROM shops WHERE id = ?').get('shop_alger_centre') as {
    credit_stock_da: number;
    commission_total_da: number;
    credits_sold_da: number;
  };
  assert.equal(afterShop.commission_total_da, beforeShop.commission_total_da + 100);
  assert.equal(afterShop.credits_sold_da, beforeShop.credits_sold_da + 1000);
});

test('Atomic failure leaves zero partial persistence on insufficient stock or bad client', () => {
  const { db } = freshDb();
  // Set Oran stock below 900 DA
  db.prepare('UPDATE shops SET credit_stock_da = 500 WHERE id = ?').run('shop_oran_miramar');
  const txCountBefore = (db.prepare('SELECT COUNT(*) as c FROM wallet_transactions').get() as { c: number }).c;

  assert.throws(() =>
    sellCreditAtomic(db, {
      merchantId: 'shop_oran_miramar',
      clientIdentifier: 'client@qrprint.dz',
      faceAmountDa: 1000,
      actor: { id: 'usr_merchant_2', name: 'Salima', role: 'merchant' },
    })
  );

  // Unknown client rollback check
  assert.throws(() =>
    sellCreditAtomic(db, {
      merchantId: 'shop_alger_centre',
      clientIdentifier: 'nobody@invalid.dz',
      faceAmountDa: 1000,
      actor: { id: 'usr_merchant_1', name: 'Yacine', role: 'merchant' },
    })
  );

  const txCountAfter = (db.prepare('SELECT COUNT(*) as c FROM wallet_transactions').get() as { c: number }).c;
  assert.equal(txCountAfter, txCountBefore, 'No partial ledger row should persist');

  // Deliberate mid-transaction exception rollback test
  assert.throws(() =>
    runInTransaction(db, () => {
      db.prepare('UPDATE shops SET credit_stock_da = 0 WHERE id = ?').run('shop_alger_centre');
      throw new Error('Simulated crash mid-transaction');
    })
  );
  const stockCheck = db.prepare('SELECT credit_stock_da FROM shops WHERE id = ?').get('shop_alger_centre') as { credit_stock_da: number };
  assert.ok(stockCheck.credit_stock_da > 0, 'Stock must remain intact after rollback');
});

test('Super Admin procurement approval credits merchant stock exactly once', () => {
  const { db } = freshDb();
  const before = db.prepare('SELECT credit_stock_da FROM shops WHERE id = ?').get('shop_oran_miramar') as { credit_stock_da: number };

  const out = reviewProcurementAtomic(db, {
    requestId: 'proc_seed_1',
    nextStatus: 'approved',
    actor: { id: 'usr_admin', name: 'Karim', role: 'super_admin' },
    reviewNote: 'Virement confirmé',
  });

  assert.equal(out.newStockDa, before.credit_stock_da + 5000);
  // Second approval attempt MUST throw (idempotency guard)
  assert.throws(() =>
    reviewProcurementAtomic(db, {
      requestId: 'proc_seed_1',
      nextStatus: 'approved',
      actor: { id: 'usr_admin', name: 'Karim', role: 'super_admin' },
    })
  );
});

test('QR Print Bridge pairing code is single-use and task lease is idempotent', () => {
  const { db } = freshDb();
  const pair = createBridgePairingCode(db, 'shop_alger_centre', 'PC-Comptoir', 'usr_merchant_1');
  const exchanged = exchangePairingCode(db, {
    code: pair.code,
    hostname: 'comptoir-01',
    osPlatform: 'linux',
    daemonVersion: '1.2.0',
  });
  assert.ok(exchanged.token.startsWith('qpb_'));

  // Code cannot be reused
  assert.throws(() =>
    exchangePairingCode(db, {
      code: pair.code,
      hostname: 'attacker',
      osPlatform: 'linux',
      daemonVersion: '1.2.0',
    })
  );

  // Create order & queue to Bridge
  const order = createOrderAtomic(db, {
    merchantId: 'shop_alger_centre',
    clientId: 'usr_client_1',
    clientName: 'Nadia',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    orientation: 'portrait',
    pageSelection: 'all',
    customPages: '',
    copies: 1,
    fitMode: 'fit',
    paymentMethod: 'counter',
    fileIds: [],
    totalPagesOverride: 3,
  });

  transitionOrderStatus(db, {
    orderId: order.orderId,
    nextStatus: 'queued_bridge',
    actor: { id: 'usr_merchant_1', name: 'Yacine', role: 'merchant' },
  });

  const lease1 = leaseNextBridgeTask(db, exchanged.stationId, 'shop_alger_centre');
  assert.ok(lease1, 'First lease should succeed');
  const lease2 = leaseNextBridgeTask(db, exchanged.stationId, 'shop_alger_centre');
  assert.equal(lease2, null, 'Second concurrent lease must not grab same task');

  const done = reportBridgeTaskStatus(db, {
    taskId: lease1!.taskId,
    stationId: exchanged.stationId,
    merchantId: 'shop_alger_centre',
    leaseToken: lease1!.leaseToken,
    status: 'completed',
  });
  assert.equal(done.orderStatus, 'ready');
});

test('Multi-tenant isolation (Scenario F) and Employee RBAC (Scenario H)', () => {
  // Merchant A cannot access Merchant B
  assert.equal(
    hasMerchantPermission(
      { userId: 'm1', role: 'merchant', merchantId: 'shop_alger_centre', permissions: [], email: 'a@b', name: 'A', exp: 9999999999 },
      'shop_oran_miramar',
      'orders.read'
    ),
    false
  );
  // Employee with limited permissions cannot change pricing or sell credit
  const emp = {
    userId: 'e1',
    role: 'employee' as const,
    merchantId: 'shop_alger_centre',
    permissions: ['orders.read' as const, 'orders.manage' as const],
    email: 'emp@qrprint.dz',
    name: 'Amine',
    exp: 9999999999,
  };
  assert.equal(hasMerchantPermission(emp, 'shop_alger_centre', 'orders.manage'), true);
  assert.equal(hasMerchantPermission(emp, 'shop_alger_centre', 'pricing.manage'), false);
  assert.equal(hasMerchantPermission(emp, 'shop_alger_centre', 'credits.sell'), false);
});

test('Self-service autoPrint queues wallet orders automatically and keeps counter payments pending', () => {
  const { db } = freshDb();

  // 1) auto_print = 1 + wallet => queued_bridge + bridge_task created automatically
  const autoOrder = createOrderAtomic(db, {
    merchantId: 'shop_alger_centre',
    clientId: 'usr_client_1',
    clientName: 'Nadia',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    orientation: 'portrait',
    pageSelection: 'all',
    customPages: '',
    copies: 1,
    fitMode: 'fit',
    paymentMethod: 'wallet',
    fileIds: [],
    totalPagesOverride: 2,
  });
  assert.equal(autoOrder.status, 'queued_bridge');
  assert.equal(autoOrder.autoQueued, true);
  assert.ok(autoOrder.taskId);
  const autoTask = db
    .prepare('SELECT status FROM bridge_tasks WHERE order_id = ?')
    .get(autoOrder.orderId) as { status: string } | undefined;
  assert.equal(autoTask?.status, 'pending');

  // 2) auto_print = 1 + counter => stays pending, zero bridge_tasks
  const counterOrder = createOrderAtomic(db, {
    merchantId: 'shop_alger_centre',
    clientId: 'usr_client_1',
    clientName: 'Nadia',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    orientation: 'portrait',
    pageSelection: 'all',
    customPages: '',
    copies: 1,
    fitMode: 'fit',
    paymentMethod: 'counter',
    fileIds: [],
    totalPagesOverride: 2,
  });
  assert.equal(counterOrder.status, 'pending');
  assert.equal(counterOrder.autoQueued, false);
  const counterTask = db
    .prepare('SELECT id FROM bridge_tasks WHERE order_id = ?')
    .get(counterOrder.orderId);
  assert.equal(counterTask, undefined);

  // 3) auto_print = 0 + wallet => stays pending, zero bridge_tasks
  db.prepare('UPDATE shops SET auto_print = 0 WHERE id = ?').run('shop_alger_centre');
  const manualWalletOrder = createOrderAtomic(db, {
    merchantId: 'shop_alger_centre',
    clientId: 'usr_client_1',
    clientName: 'Nadia',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    orientation: 'portrait',
    pageSelection: 'all',
    customPages: '',
    copies: 1,
    fitMode: 'fit',
    paymentMethod: 'wallet',
    fileIds: [],
    totalPagesOverride: 2,
  });
  assert.equal(manualWalletOrder.status, 'pending');
  assert.equal(manualWalletOrder.autoQueued, false);
  const manualTask = db
    .prepare('SELECT id FROM bridge_tasks WHERE order_id = ?')
    .get(manualWalletOrder.orderId);
  assert.equal(manualTask, undefined);
});
