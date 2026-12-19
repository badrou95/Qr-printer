import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCreditSaleSplit,
  calculateOrderPrice,
  classifyFileExtension,
  haversineKm,
  parsePageRange,
} from './pricing';
import type { PricingRule } from '../types';

const sampleRules: PricingRule[] = [
  {
    id: 'r1',
    merchantId: 'shop_1',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    unitPriceDa: 10,
    effectiveFrom: '2026-01-01',
    active: true,
    updatedAt: '2026-01-01',
  },
  {
    id: 'r2',
    merchantId: 'shop_1',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'duplex',
    unitPriceDa: 15,
    effectiveFrom: '2026-01-01',
    active: true,
    updatedAt: '2026-01-01',
  },
  {
    id: 'r3',
    merchantId: 'shop_1',
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'color',
    sidesMode: 'simplex',
    unitPriceDa: 40,
    effectiveFrom: '2026-01-01',
    active: true,
    updatedAt: '2026-01-01',
  },
];

test('parsePageRange handles mixed ranges and deduplicates', () => {
  const res = parsePageRange('1-3, 2, 5, 8-9', 10);
  assert.equal(res.valid, true);
  assert.deepEqual(res.pages, [1, 2, 3, 5, 8, 9]);
  assert.equal(res.count, 6);
});

test('parsePageRange rejects out-of-bounds and inverted ranges', () => {
  assert.equal(parsePageRange('1-12', 10).valid, false);
  assert.equal(parsePageRange('5-2', 10).valid, false);
  assert.equal(parsePageRange('', 10).valid, false);
});

test('calculateOrderPrice computes simplex and duplex accurately', () => {
  const simplex = calculateOrderPrice({
    rules: sampleRules,
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'simplex',
    totalPages: 12,
    pageSelection: 'all',
    customPages: '',
    copies: 2,
  });
  assert.equal(simplex.valid, true);
  assert.equal(simplex.totalPriceDa, 240);

  const duplex = calculateOrderPrice({
    rules: sampleRules,
    serviceType: 'print',
    paperFormat: 'A4',
    colorMode: 'bw',
    sidesMode: 'duplex',
    totalPages: 12,
    pageSelection: 'all',
    customPages: '',
    copies: 2,
  });
  assert.equal(duplex.valid, true);
  assert.equal(duplex.billableSheets, 6);
  assert.equal(duplex.totalPriceDa, 180);
});

test('calculateCreditSaleSplit enforces exact 90% debit / 100% credit / 10% commission', () => {
  const s1000 = calculateCreditSaleSplit(1000);
  assert.equal(s1000.valid, true);
  assert.equal(s1000.merchantDebitDa, 900);
  assert.equal(s1000.clientCreditDa, 1000);
  assert.equal(s1000.commissionDa, 100);

  assert.equal(calculateCreditSaleSplit(750).valid, false);
  assert.equal(calculateCreditSaleSplit(500).commissionDa, 50);
  assert.equal(calculateCreditSaleSplit(2000).merchantDebitDa, 1800);
});

test('classifyFileExtension allows only safe document/image types', () => {
  assert.equal(classifyFileExtension('dossier.PDF'), 'pdf');
  assert.equal(classifyFileExtension('photo.jpeg'), 'jpg');
  assert.equal(classifyFileExtension('malware.exe'), null);
  assert.equal(classifyFileExtension('script.sh'), null);
});

test('haversineKm calculates realistic distance between Algiers and Oran', () => {
  const km = haversineKm(36.7712, 3.0588, 35.6971, -0.6308);
  assert.ok(km > 330 && km < 380, `Expected ~350km, got ${km}`);
});
