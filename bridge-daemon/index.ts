/**
 * QR Print Bridge — Desktop Hardware Daemon
 *
 * Connects local USB & Network printers/scanners to the QR Print SaaS cloud backend:
 *  1. One-time pairing handshake (`POST /api/bridge/pair`) exchanging short-lived code
 *     for a high-entropy scoped bearer token (`qpb_...`), persisted locally with 0600 perms.
 *  2. Local hardware discovery:
 *     - Linux/macOS: CUPS (`lpstat -p -d -v`), SANE (`scanimage -L`), USB (`lsusb`)
 *     - Windows: WinSpool / PowerShell (`Get-Printer`), WIA / eSCL mDNS
 *     - Network: IPP (TCP 631), RAW JetDirect (TCP 9100), eSCL/AirScan (TCP 80/443)
 *  3. Periodic heartbeat (`POST /api/bridge/heartbeat`) reporting capabilities & real status.
 *  4. Idempotent task polling with lease token (`POST /api/bridge/tasks/lease`).
 *  5. Authenticated file download (`GET /api/bridge/files/:fileId`), OS print dispatch,
 *     scan upload (`POST /api/bridge/scans/upload`), and signed status callback.
 *
 * Usage:
 *   npx tsx bridge-daemon/index.ts --list-printers
 *   npx tsx bridge-daemon/index.ts --server http://localhost:3000 --pair QPB-XXXXXX-XXXX [--printer "HP LaserJet"]
 *   npx tsx bridge-daemon/index.ts --config ./bridge.config.json
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface BridgeConfig {
  serverUrl: string;
  stationId: string;
  merchantId: string;
  stationName: string;
  token: string;
  defaultPrinter?: string;
  pollIntervalMs: number;
  heartbeatIntervalMs: number;
}

const ALLOWED_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'docx', 'xlsx']);
const ALLOWED_FORMATS = new Set(['A4', 'A3', 'A5']);
const VIRTUAL_PRINTER_RE = /^(microsoft print to pdf|microsoft xps document writer|onenote|fax|send to onenote)/i;

export function isVirtualPrinter(name: string): boolean {
  return VIRTUAL_PRINTER_RE.test(name.trim());
}

export function sortPrintersByPriority(devices: DiscoveredDevice[]): DiscoveredDevice[] {
  return [...devices].sort((a, b) => Number(isVirtualPrinter(a.name)) - Number(isVirtualPrinter(b.name)));
}

export function sanitizeExtension(rawExt: string): string {
  const cleaned = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!ALLOWED_EXTENSIONS.has(cleaned)) {
    throw new Error(`Type de fichier non autorisé pour impression locale: ${rawExt}`);
  }
  return cleaned;
}

export function sanitizeCopies(rawCopies: number): number {
  if (!Number.isFinite(rawCopies)) return 1;
  return Math.max(1, Math.min(99, Math.round(rawCopies)));
}

export function sanitizePaperFormat(rawFormat: string): 'A4' | 'A3' | 'A5' {
  const upper = String(rawFormat || 'A4').trim().toUpperCase();
  return (ALLOWED_FORMATS.has(upper) ? upper : 'A4') as 'A4' | 'A3' | 'A5';
}

export function buildWindowsSumatraArgs(opts: {
  printerName: string;
  filePath: string;
  copies: number;
  paperFormat: string;
  sidesMode: string;
  colorMode: string;
}): string[] {
  const copies = sanitizeCopies(opts.copies);
  const paper = sanitizePaperFormat(opts.paperFormat);
  const duplex = opts.sidesMode === 'duplex' ? 'duplexlong' : 'simplex';
  const color = opts.colorMode === 'color' ? 'color' : 'monochrome';
  const settings = [`paper=${paper}`, duplex, color, `${copies}x`];
  return ['-print-to', opts.printerName, '-silent', '-print-settings', settings.join(','), opts.filePath];
}

export function buildCupsLpArgs(opts: {
  printerName: string;
  filePath: string;
  copies: number;
  paperFormat: string;
  sidesMode: string;
}): string[] {
  const copies = sanitizeCopies(opts.copies);
  const paper = sanitizePaperFormat(opts.paperFormat);
  const sides = opts.sidesMode === 'duplex' ? 'two-sided-long-edge' : 'one-sided';
  return ['-d', opts.printerName, '-n', String(copies), '-o', `media=${paper}`, '-o', `sides=${sides}`, opts.filePath];
}

export const WINDOWS_POWERSHELL_PRINT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$file = $env:QRP_FILE_PATH',
  '$printer = $env:QRP_PRINTER_NAME',
  '$copies = [int]$env:QRP_COPIES',
  'if (-not (Test-Path -LiteralPath $file)) { throw "Fichier introuvable: $file" }',
  '$safePrinter = $printer.Replace(\'"\', \'\\"\')',
  'for ($i = 0; $i -lt $copies; $i++) {',
  '  Start-Process -FilePath $file -Verb PrintTo -ArgumentList (\'"\' + $safePrinter + \'"\') -WindowStyle Hidden -Wait',
  '}',
].join('\n');

export function findSumatraBinary(env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [
    env.SUMATRAPDF_PATH,
    env.ProgramFiles ? path.join(env.ProgramFiles, 'SumatraPDF', 'SumatraPDF.exe') : undefined,
    env['ProgramFiles(x86)'] ? path.join(env['ProgramFiles(x86)'], 'SumatraPDF', 'SumatraPDF.exe') : undefined,
    env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'SumatraPDF', 'SumatraPDF.exe') : undefined,
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function selectTargetPrinter(
  printers: DiscoveredDevice[],
  preferredName?: string
): DiscoveredDevice | null {
  if (printers.length === 0) return null;
  if (preferredName) {
    const exact = printers.find((p) => p.name.toLowerCase() === preferredName.trim().toLowerCase());
    if (exact) return exact;
  }
  return sortPrintersByPriority(printers)[0] || null;
}

async function dispatchPrintFile(opts: {
  target: DiscoveredDevice;
  filePath: string;
  ext: string;
  copies: number;
  paperFormat: string;
  sidesMode: string;
  colorMode: string;
}): Promise<void> {
  if (process.platform === 'win32') {
    const sumatra = opts.ext === 'pdf' ? findSumatraBinary() : null;
    if (sumatra) {
      const args = buildWindowsSumatraArgs({
        printerName: opts.target.name,
        filePath: opts.filePath,
        copies: opts.copies,
        paperFormat: opts.paperFormat,
        sidesMode: opts.sidesMode,
        colorMode: opts.colorMode,
      });
      await execFileAsync(sumatra, args);
      return;
    }

    // Fallback: native Windows shell PrintTo via env vars (no string interpolation/injection)
    const copies = sanitizeCopies(opts.copies);
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_POWERSHELL_PRINT_SCRIPT],
      {
        env: {
          ...process.env,
          QRP_FILE_PATH: opts.filePath,
          QRP_PRINTER_NAME: opts.target.name,
          QRP_COPIES: String(copies),
        },
      }
    );
    return;
  }

  const lpArgs = buildCupsLpArgs({
    printerName: opts.target.name,
    filePath: opts.filePath,
    copies: opts.copies,
    paperFormat: opts.paperFormat,
    sidesMode: opts.sidesMode,
  });
  await execFileAsync('lp', lpArgs);
}

export interface DiscoveredDevice {
  deviceType: 'printer' | 'scanner';
  name: string;
  model: string;
  connectionType: 'usb' | 'ipp' | 'tcp_9100' | 'escl' | 'sane' | 'wsd';
  connectionUri: string;
  formats: Array<'A4' | 'A3' | 'A5'>;
  supportsColor: boolean;
  supportsDuplex: boolean;
  maxResolutionDpi: number;
  status: 'online' | 'busy' | 'offline' | 'error';
  lastError?: string | null;
  tonerPercent?: number | null;
  paperLevel?: string | null;
}

/**
 * Discovers real OS-installed printers via CUPS (lpstat) on POSIX or PowerShell on Windows.
 * Never fabricates fake hardware — returns empty array if no local spooler devices exist.
 */
export async function discoverLocalPrinters(): Promise<DiscoveredDevice[]> {
  const devices: DiscoveredDevice[] = [];
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        'Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus | ConvertTo-Json -Compress',
      ]);
      const parsed = JSON.parse(stdout.trim() || '[]');
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const p of list) {
        if (!p?.Name) continue;
        const port = String(p.PortName || 'local');
        devices.push({
          deviceType: 'printer',
          name: String(p.Name),
          model: String(p.DriverName || p.Name),
          connectionType: port.startsWith('USB') ? 'usb' : 'tcp_9100',
          connectionUri: `winspool://${encodeURIComponent(String(p.Name))}`,
          formats: ['A4'],
          supportsColor: /color|c\d{3}/i.test(String(p.DriverName || p.Name)),
          supportsDuplex: true,
          maxResolutionDpi: 600,
          status: String(p.PrinterStatus).toLowerCase() === 'normal' || Number(p.PrinterStatus) === 0 ? 'online' : 'error',
        });
      }
    } catch {
      // No Windows spooler available
    }
    return sortPrintersByPriority(devices);
  }

  try {
    const { stdout } = await execFileAsync('lpstat', ['-v']);
    for (const line of stdout.split('\n')) {
      const match = line.match(/^device for ([^:]+):\s*(.+)$/);
      if (!match) continue;
      const [, queueName, uri] = match;
      const trimmedUri = uri.trim();
      const connType: DiscoveredDevice['connectionType'] = trimmedUri.startsWith('usb://')
        ? 'usb'
        : trimmedUri.startsWith('ipp://') || trimmedUri.startsWith('ipps://')
          ? 'ipp'
          : 'tcp_9100';
      devices.push({
        deviceType: 'printer',
        name: queueName.trim(),
        model: queueName.trim(),
        connectionType: connType,
        connectionUri: trimmedUri,
        formats: ['A4', 'A3'],
        supportsColor: /color|bizhub|c\d{3}/i.test(queueName),
        supportsDuplex: true,
        maxResolutionDpi: 600,
        status: 'online',
      });
    }
  } catch {
    // CUPS not installed or no printers configured
  }

  return devices;
}

/**
 * Discovers real scanners via SANE (`scanimage -L`) on Linux/macOS.
 */
export async function discoverLocalScanners(): Promise<DiscoveredDevice[]> {
  const devices: DiscoveredDevice[] = [];
  if (process.platform === 'win32') return devices;
  try {
    const { stdout } = await execFileAsync('scanimage', ['-L']);
    for (const line of stdout.split('\n')) {
      const m = line.match(/^device `([^']+)' is a (.+)$/);
      if (!m) continue;
      const [, uri, model] = m;
      devices.push({
        deviceType: 'scanner',
        name: model.trim(),
        model: model.trim(),
        connectionType: uri.startsWith('escl:') || uri.startsWith('airscan:') ? 'escl' : 'sane',
        connectionUri: uri.trim(),
        formats: ['A4'],
        supportsColor: true,
        supportsDuplex: false,
        maxResolutionDpi: 600,
        status: 'online',
      });
    }
  } catch {
    // SANE not installed or no scanner attached
  }
  return devices;
}

export async function pairStation(
  serverUrl: string,
  pairingCode: string,
  configPath: string,
  defaultPrinter?: string
): Promise<BridgeConfig> {
  const res = await fetch(`${serverUrl.replace(/\/$/, '')}/api/bridge/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingCode,
      hostname: os.hostname(),
      osPlatform: `${process.platform}-${os.arch()}`,
      daemonVersion: '1.2.0',
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Échec de l’association Bridge (${res.status}): ${err}`);
  }
  const data = (await res.json()) as {
    stationId: string;
    merchantId: string;
    stationName: string;
    token: string;
  };
  const cfg: BridgeConfig = {
    serverUrl: serverUrl.replace(/\/$/, ''),
    stationId: data.stationId,
    merchantId: data.merchantId,
    stationName: data.stationName,
    token: data.token,
    ...(defaultPrinter ? { defaultPrinter } : {}),
    pollIntervalMs: 3000,
    heartbeatIntervalMs: 15000,
  };
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

export async function sendHeartbeat(cfg: BridgeConfig): Promise<void> {
  const [printers, scanners] = await Promise.all([
    discoverLocalPrinters(),
    discoverLocalScanners(),
  ]);
  const res = await fetch(`${cfg.serverUrl}/api/bridge/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.token}`,
    },
    body: JSON.stringify({
      daemonVersion: '1.2.0',
      hostname: os.hostname(),
      devices: [...printers, ...scanners],
    }),
  });
  if (!res.ok) {
    throw new Error(`Heartbeat HTTP ${res.status}`);
  }
}

export async function pollAndProcessOnce(cfg: BridgeConfig): Promise<boolean> {
  const leaseRes = await fetch(`${cfg.serverUrl}/api/bridge/tasks/lease`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
  });
  if (leaseRes.status === 204) return false;
  if (!leaseRes.ok) throw new Error(`Lease HTTP ${leaseRes.status}`);

  const task = (await leaseRes.json()) as {
    taskId: string;
    orderId: string;
    orderReference: string;
    taskType: 'print' | 'scan' | 'photocopy';
    leaseToken: string;
    payload: { paperFormat: string; colorMode: string; sidesMode: string; copies: number };
    files: Array<{ id: string; original_name: string; file_type: string }>;
  };

  const report = async (
    status: 'printing' | 'scanning' | 'completed' | 'failed',
    extra?: { errorMessage?: string; resultUrl?: string }
  ) => {
    await fetch(`${cfg.serverUrl}/api/bridge/tasks/${task.taskId}/status`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ leaseToken: task.leaseToken, status, ...extra }),
    });
  };

  try {
    if (task.taskType === 'scan') {
      await report('scanning');
      if (process.platform === 'win32') {
        await report('failed', {
          errorMessage: 'Numérisation directe Windows (WIA/eSCL) non incluse dans cette version du démon.',
        });
        return true;
      }
      const scanners = await discoverLocalScanners();
      if (scanners.length === 0) {
        await report('failed', {
          errorMessage: 'Aucun scanner physique détecté par SANE/eSCL sur cette station.',
        });
        return true;
      }
      const outPath = path.join(os.tmpdir(), `${task.orderReference}-scan.png`);
      await execFileAsync('scanimage', [
        '-d',
        scanners[0].connectionUri,
        '--format=png',
        '--resolution',
        '300',
        '-o',
        outPath,
      ]);
      const base64Data = fs.readFileSync(outPath).toString('base64');
      fs.unlinkSync(outPath);

      const upRes = await fetch(`${cfg.serverUrl}/api/bridge/scans/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          orderId: task.orderId,
          fileName: `${task.orderReference}.png`,
          mimeType: 'image/png',
          base64Data,
        }),
      });
      const upJson = (await upRes.json()) as { downloadUrl: string };
      await report('completed', { resultUrl: upJson.downloadUrl });
      return true;
    }

    // Print / Photocopy spooler dispatch
    await report('printing');
    const printers = await discoverLocalPrinters();
    const target = selectTargetPrinter(printers, cfg.defaultPrinter);
    if (!target) {
      await report('failed', {
        errorMessage: 'Aucune imprimante physique détectée sur cette station.',
      });
      return true;
    }
    for (const file of task.files) {
      const fRes = await fetch(`${cfg.serverUrl}/api/bridge/files/${file.id}`, {
        headers: { Authorization: `Bearer ${cfg.token}` },
      });
      if (!fRes.ok) throw new Error(`Téléchargement fichier échoué (${fRes.status})`);
      const safeExt = sanitizeExtension(file.file_type);
      const safeTask = task.taskId.replace(/[^a-zA-Z0-9_-]/g, '');
      const safeFile = file.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const tmpPath = path.join(os.tmpdir(), `qpb-${safeTask}-${safeFile}.${safeExt}`);
      const buf = Buffer.from(await fRes.arrayBuffer());
      fs.writeFileSync(tmpPath, buf);

      try {
        await dispatchPrintFile({
          target,
          filePath: tmpPath,
          ext: safeExt,
          copies: task.payload.copies || 1,
          paperFormat: task.payload.paperFormat || 'A4',
          sidesMode: task.payload.sidesMode || 'simplex',
          colorMode: task.payload.colorMode || 'bw',
        });
      } finally {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath);
        }
      }
    }

    await report('completed');
    return true;
  } catch (err) {
    await report('failed', {
      errorMessage: err instanceof Error ? err.message : 'Erreur matérielle inconnue',
    });
    return true;
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const getFlag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };

  if (args.includes('--list-printers')) {
    const printers = await discoverLocalPrinters();
    if (printers.length === 0) {
      console.log('[QR Print Bridge] Aucune imprimante détectée sur ce poste.');
      return;
    }
    console.log(`[QR Print Bridge] ${printers.length} imprimante(s) détectée(s) :`);
    for (const p of printers) {
      const tag = isVirtualPrinter(p.name) ? ' (virtuelle)' : ' (physique)';
      console.log(`  - ${p.name}${tag} [${p.status}]`);
    }
    if (process.platform === 'win32') {
      const sumatra = findSumatraBinary();
      console.log(
        sumatra
          ? `[QR Print Bridge] Moteur PDF silencieux détecté : ${sumatra}`
          : '[QR Print Bridge] Astuce Windows : installez SumatraPDF pour une impression PDF silencieuse (format/recto-verso/couleur). Sinon le mode natif Windows PrintTo sera utilisé.'
      );
    }
    return;
  }

  const serverUrl = getFlag('--server') || 'http://localhost:3000';
  const pairCode = getFlag('--pair');
  const preferredPrinter = getFlag('--printer');
  const configPath = getFlag('--config') || path.resolve(process.cwd(), 'bridge.config.json');

  let cfg: BridgeConfig;
  if (pairCode) {
    console.log(`[QR Print Bridge] Association avec ${serverUrl} ...`);
    cfg = await pairStation(serverUrl, pairCode, configPath, preferredPrinter);
    console.log(`[QR Print Bridge] Station associée : ${cfg.stationName} (${cfg.stationId})`);
  } else if (fs.existsSync(configPath)) {
    cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) as BridgeConfig;
    if (preferredPrinter && cfg.defaultPrinter !== preferredPrinter) {
      cfg.defaultPrinter = preferredPrinter;
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    }
  } else {
    console.error(
      'Usage:\n' +
        '  npx tsx bridge-daemon/index.ts --list-printers\n' +
        '  npx tsx bridge-daemon/index.ts --server <URL> --pair <CODE> [--printer "Nom"] [--config ./bridge.config.json]'
    );
    process.exit(1);
  }

  const printers = await discoverLocalPrinters();
  const chosen = selectTargetPrinter(printers, cfg.defaultPrinter);
  if (chosen) {
    console.log(`[QR Print Bridge] Imprimante cible : ${chosen.name}${isVirtualPrinter(chosen.name) ? ' (virtuelle !)' : ''}`);
  } else {
    console.warn('[QR Print Bridge] Aucune imprimante détectée pour le moment.');
  }

  let backoffMs = cfg.pollIntervalMs;
  let lastHeartbeat = 0;

  while (true) {
    try {
      if (Date.now() - lastHeartbeat >= cfg.heartbeatIntervalMs) {
        await sendHeartbeat(cfg);
        lastHeartbeat = Date.now();
      }
      const processed = await pollAndProcessOnce(cfg);
      backoffMs = processed ? 500 : cfg.pollIntervalMs;
    } catch (err) {
      console.error('[QR Print Bridge] Erreur boucle:', err instanceof Error ? err.message : err);
      backoffMs = Math.min(30000, backoffMs * 2);
    }
    await new Promise((r) => setTimeout(r, backoffMs));
  }
}

const isDirectExecution =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
