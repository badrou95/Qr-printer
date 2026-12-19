import React, { useState } from 'react';
import {
  Cable,
  Cloud,
  Copy,
  Check,
  KeyRound,
  Printer,
  RefreshCw,
  ScanLine,
  Server,
  ShieldCheck,
  Upload,
  Usb,
  Wifi,
} from 'lucide-react';

interface BridgeArchitecturePanelProps {
  pairingCode?: string | null;
  pairingExpiresAt?: string | null;
  serverOrigin?: string;
}

export const BridgeArchitecturePanel: React.FC<BridgeArchitecturePanelProps> = ({
  pairingCode,
  pairingExpiresAt,
  serverOrigin,
}) => {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = serverOrigin || (typeof window !== 'undefined' ? window.location.origin : 'https://qrprint.dz');

  const pairCmd = `npx tsx bridge-daemon/index.ts --server ${origin} --pair ${pairingCode || 'QPB-XXXXXX-XXXX'}`;

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(id);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Architecture Flow Diagram */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Architecture technique — QR Print Bridge
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Flux bidirectionnel sécurisé entre périphériques locaux (USB / LAN), le démon poste de travail et le cloud QR Print.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            daemon v1.2.0 · HTTPS / Bearer qpb_
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-stretch">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col">
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-semibold text-sm mb-2">
              <Usb className="w-4 h-4" />
              <span>1. Découverte locale</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
              USB (<span className="font-mono">libusb / CUPS / WinSpool</span>) et réseau local (<span className="font-mono">IPP 631 · RAW 9100 · eSCL · SANE · WSD</span>). Détection temps réel des formats A4/A3/A5, couleur, recto verso et résolution DPI.
            </p>
            <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><Printer className="w-3 h-3" /> Spooler</span>
              <span className="inline-flex items-center gap-1"><ScanLine className="w-3 h-3" /> Flatbed</span>
              <span className="inline-flex items-center gap-1"><Wifi className="w-3 h-3" /> LAN</span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col">
            <div className="flex items-center gap-2 text-teal-600 dark:text-teal-400 font-semibold text-sm mb-2">
              <KeyRound className="w-4 h-4" />
              <span>2. Authentification jeton</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
              Code d’association unique (<span className="font-mono">QPB-...</span>, validité 15 min) échangé contre un jeton haute entropie (<span className="font-mono">qpb_...</span>). Le serveur ne stocke que son empreinte <span className="font-mono">SHA-256</span> ; le poste le conserve en <span className="font-mono">chmod 0600</span>.
            </p>
            <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
              <ShieldCheck className="w-3 h-3" /> Révocation instantanée par station
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-semibold text-sm mb-2">
              <RefreshCw className="w-4 h-4" />
              <span>3. Polling & bail idempotent</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
              Le démon interroge <span className="font-mono">POST /api/bridge/tasks/lease</span> avec backoff exponentiel (3s → 30s). SQLite attribue atomiquement un <span className="font-mono">leaseToken</span> expirant sous 120 s afin qu’aucun job ne soit imprimé deux fois.
            </p>
            <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
              <Server className="w-3 h-3" /> Heartbeat 15s · Timeout offline 90s
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-semibold text-sm mb-2">
              <Upload className="w-4 h-4" />
              <span>4. Fichiers & retour scans</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
              Téléchargement authentifié via <span className="font-mono">GET /api/bridge/files/:id</span> (isolation stricte par commerce), exécution spooler, puis téléversement scan <span className="font-mono">POST /api/bridge/scans/upload</span> générant un lien QR temporaire.
            </p>
            <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
              <Cloud className="w-3 h-3" /> Callback statut signé par bail
            </div>
          </div>
        </div>
      </div>

      {/* Pairing Command & Endpoint Specs */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Cable className="w-4 h-4 text-blue-600" />
              Associer une station locale
            </h4>
            {pairingExpiresAt && (
              <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                Expire {new Date(pairingExpiresAt).toLocaleTimeString()}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Exécutez le démon QR Print Bridge (<span className="font-mono">bridge-daemon/index.ts</span>) sur le PC relié aux imprimantes USB/LAN du commerce.
          </p>
          <div className="relative rounded-lg bg-slate-950 text-slate-100 p-3.5 pr-12 font-mono text-xs overflow-x-auto">
            <code>{pairCmd}</code>
            <button
              type="button"
              onClick={() => copyText('pair', pairCmd)}
              aria-label="Copier la commande d'association"
              className="absolute top-2.5 right-2.5 p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
            >
              {copied === 'pair' ? <Check className="w-3.5 h-3.5 text-teal-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3">
            Le jeton brut n’est transmis qu’une seule fois lors de l’échange et enregistré localement dans <span className="font-mono">bridge.config.json</span> (permissions restreintes 0600).
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Protocole HTTP du démon Bridge
          </h4>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
              <tr>
                <td className="py-2 pr-3 text-teal-600 dark:text-teal-400 font-semibold whitespace-nowrap">POST</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/pair</td>
                <td className="py-2 text-slate-500 font-sans">Échange code unique → jeton qpb_</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 text-teal-600 dark:text-teal-400 font-semibold whitespace-nowrap">POST</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/heartbeat</td>
                <td className="py-2 text-slate-500 font-sans">Inventaire réel imprimantes/scanners</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 text-teal-600 dark:text-teal-400 font-semibold whitespace-nowrap">POST</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/tasks/lease</td>
                <td className="py-2 text-slate-500 font-sans">Bail atomique (204 si file vide)</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 text-blue-600 dark:text-blue-400 font-semibold whitespace-nowrap">GET</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/files/:id</td>
                <td className="py-2 text-slate-500 font-sans">Téléchargement privé scopé commerce</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 text-teal-600 dark:text-teal-400 font-semibold whitespace-nowrap">POST</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/tasks/:id/status</td>
                <td className="py-2 text-slate-500 font-sans">Mise à jour état + leaseToken</td>
              </tr>
              <tr>
                <td className="py-2 pr-3 text-teal-600 dark:text-teal-400 font-semibold whitespace-nowrap">POST</td>
                <td className="py-2 pr-3 text-slate-900 dark:text-slate-200">/api/bridge/scans/upload</td>
                <td className="py-2 text-slate-500 font-sans">Envoi scan + lien QR temporaire</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
