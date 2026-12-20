import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCupsLpArgs,
  buildWindowsSumatraArgs,
  isVirtualPrinter,
  sanitizeCopies,
  sanitizeExtension,
  sanitizePaperFormat,
  selectTargetPrinter,
  sortPrintersByPriority,
  WINDOWS_POWERSHELL_PRINT_SCRIPT,
  type DiscoveredDevice,
} from './index.ts';

const samplePrinter = (name: string): DiscoveredDevice => ({
  deviceType: 'printer',
  name,
  model: name,
  connectionType: 'usb',
  connectionUri: `winspool://${encodeURIComponent(name)}`,
  formats: ['A4'],
  supportsColor: false,
  supportsDuplex: true,
  maxResolutionDpi: 600,
  status: 'online',
});

test('isVirtualPrinter detects Microsoft Print to PDF / XPS / OneNote / Fax', () => {
  assert.equal(isVirtualPrinter('Microsoft Print to PDF'), true);
  assert.equal(isVirtualPrinter('Microsoft XPS Document Writer'), true);
  assert.equal(isVirtualPrinter('OneNote (Desktop)'), true);
  assert.equal(isVirtualPrinter('HP LaserJet Pro M404dn'), false);
  assert.equal(isVirtualPrinter('Epson EcoTank L3250'), false);
});

test('sortPrintersByPriority and selectTargetPrinter prefer physical printers or explicit name', () => {
  const list = [
    samplePrinter('Microsoft Print to PDF'),
    samplePrinter('Canon i-SENSYS LBP6030'),
    samplePrinter('HP LaserJet Pro'),
  ];
  const sorted = sortPrintersByPriority(list);
  assert.equal(isVirtualPrinter(sorted[0].name), false);
  assert.equal(isVirtualPrinter(sorted[sorted.length - 1].name), true);

  assert.equal(selectTargetPrinter(list)?.name, 'Canon i-SENSYS LBP6030');
  assert.equal(selectTargetPrinter(list, 'HP LaserJet Pro')?.name, 'HP LaserJet Pro');
  assert.equal(selectTargetPrinter(list, 'hp laserjet pro')?.name, 'HP LaserJet Pro');
  assert.equal(selectTargetPrinter([]), null);
});

test('sanitizeExtension allows only safe print extensions and blocks injection payloads', () => {
  assert.equal(sanitizeExtension('PDF'), 'pdf');
  assert.equal(sanitizeExtension('.jpg'), 'jpg');
  assert.throws(() => sanitizeExtension('exe'));
  assert.throws(() => sanitizeExtension('pdf; calc.exe'));
});

test('buildWindowsSumatraArgs builds safe silent CLI flags with clamped values', () => {
  const args = buildWindowsSumatraArgs({
    printerName: 'Epson L3250',
    filePath: 'C:\\Temp\\doc.pdf',
    copies: 150,
    paperFormat: 'A3',
    sidesMode: 'duplex',
    colorMode: 'color',
  });
  assert.deepEqual(args, [
    '-print-to',
    'Epson L3250',
    '-silent',
    '-print-settings',
    'paper=A3,duplexlong,color,99x',
    'C:\\Temp\\doc.pdf',
  ]);
  assert.equal(sanitizeCopies(0), 1);
  assert.equal(sanitizeCopies(Number.NaN), 1);
  assert.equal(sanitizePaperFormat('LETTER'), 'A4');
});

test('buildCupsLpArgs and Windows PowerShell script remain injection-safe', () => {
  const lpArgs = buildCupsLpArgs({
    printerName: 'HP_USB',
    filePath: '/tmp/test.pdf',
    copies: 2,
    paperFormat: 'A4',
    sidesMode: 'simplex',
  });
  assert.deepEqual(lpArgs, ['-d', 'HP_USB', '-n', '2', '-o', 'media=A4', '-o', 'sides=one-sided', '/tmp/test.pdf']);
  assert.ok(WINDOWS_POWERSHELL_PRINT_SCRIPT.includes('$env:QRP_FILE_PATH'));
  assert.ok(WINDOWS_POWERSHELL_PRINT_SCRIPT.includes('$env:QRP_PRINTER_NAME'));
  assert.ok(!WINDOWS_POWERSHELL_PRINT_SCRIPT.includes('${'));
});
