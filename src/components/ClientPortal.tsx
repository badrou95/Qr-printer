import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Home,
  MapPin,
  Minus,
  Plus,
  Printer,
  ScanLine,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import type {
  ColorMode,
  FitMode,
  Language,
  Order,
  OrderFile,
  OrientationMode,
  PaperFormat,
  ServiceType,
  Shop,
  SidesMode,
  User,
  WalletTransaction,
} from '../types';
import { apiRequest } from '../utils/api';
import { calculateOrderPrice, formatDa } from '../utils/pricing';
import { STATUS_LABELS, TX_LABELS, UI_COPY } from '../utils/i18n';
import { QrCodeCanvas } from './QrCodeCanvas';
import { QrPrintLogo } from './QrPrintLogo';

interface ClientPortalProps {
  user: User | null;
  shop: Shop | null;
  lang: Language;
  onChangeShop: () => void;
  onRequestAuth: () => void;
  onBackHome: () => void;
  onUserRefresh: () => void;
}

type ClientTab = 'home' | 'print' | 'photocopy' | 'scan' | 'orders' | 'wallet';

const PHOTOCOPY_TEMPLATES = [
  { id: 'simple', label: 'Photocopie simple', desc: 'Feuille standard recto' },
  { id: 'duplex', label: 'Recto verso', desc: 'Économie de papier' },
  { id: 'carte_nationale', label: 'Carte nationale', desc: 'Recto + Verso sur une feuille A4' },
  { id: 'passeport', label: 'Passeport', desc: 'Page identité cadrée A4' },
  { id: 'permis', label: 'Permis de conduire', desc: 'Double face centré' },
  { id: 'multiple', label: 'Documents multiples', desc: 'Série de pages successives' },
];

export const ClientPortal: React.FC<ClientPortalProps> = ({
  user,
  shop,
  lang,
  onChangeShop,
  onRequestAuth,
  onBackHome,
  onUserRefresh,
}) => {
  const t = UI_COPY[lang];
  const st = STATUS_LABELS[lang];
  const txLabels = TX_LABELS[lang];

  const [tab, setTab] = useState<ClientTab>('home');
  const [uploadedFiles, setUploadedFiles] = useState<OrderFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState('');

  // Print configuration
  const [serviceType, setServiceType] = useState<ServiceType>('print');
  const [paperFormat, setPaperFormat] = useState<PaperFormat>('A4');
  const [colorMode, setColorMode] = useState<ColorMode>('bw');
  const [sidesMode, setSidesMode] = useState<SidesMode>('simplex');
  const [orientation, setOrientation] = useState<OrientationMode>('portrait');
  const [pageSelection, setPageSelection] = useState<'all' | 'custom'>('all');
  const [customPages, setCustomPages] = useState('');
  const [copies, setCopies] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>('fit');
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'counter'>('counter');
  const [submitting, setSubmitting] = useState(false);
  const [orderErr, setOrderErr] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);

  // Photocopy guided state
  const [selectedTemplate, setSelectedTemplate] = useState<string>('carte_nationale');
  const [idStep, setIdStep] = useState(1);

  // Scan state
  const [scanFormat, setScanFormat] = useState<'PDF' | 'JPG'>('PDF');
  const [scanDpi, setScanDpi] = useState<'150' | '300' | '600'>('300');

  // Orders & wallet
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [wallet, setWallet] = useState<{ balanceDa: number; transactions: WalletTransaction[] }>({
    balanceDa: user?.walletBalance || 0,
    transactions: [],
  });

  const totalPages = uploadedFiles.reduce((acc, f) => acc + Math.max(1, f.pageCount), 0) || 1;

  const liveQuote = shop?.pricingRules
    ? calculateOrderPrice({
        rules: shop.pricingRules,
        serviceType,
        paperFormat,
        colorMode,
        sidesMode,
        totalPages,
        pageSelection,
        customPages,
        copies,
      })
    : null;

  useEffect(() => {
    if (!user) return;
    if (tab === 'orders') {
      apiRequest<Order[]>('/api/client/orders')
        .then(setOrders)
        .catch(() => {});
    } else if (tab === 'wallet') {
      apiRequest<{ balanceDa: number; transactions: WalletTransaction[] }>('/api/client/wallet')
        .then(setWallet)
        .catch(() => {});
    }
  }, [tab, user]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user) {
      onRequestAuth();
      return;
    }
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploading(true);
    setUploadErr('');
    try {
      for (const file of files) {
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
          reader.readAsDataURL(file);
        });
        const uploaded = await apiRequest<OrderFile>('/api/files/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64Data,
            pageCountHint: 1,
          }),
        });
        setUploadedFiles((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Erreur lors du téléversement');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleConfirmOrder = async (overrideService?: ServiceType, template?: string) => {
    if (!user) {
      onRequestAuth();
      return;
    }
    if (!shop) {
      onChangeShop();
      return;
    }
    setOrderErr('');
    setSubmitting(true);
    try {
      const order = await apiRequest<Order>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          merchantId: shop.id,
          serviceType: overrideService || serviceType,
          templateType: template || null,
          paperFormat,
          colorMode,
          sidesMode,
          orientation,
          pageSelection,
          customPages,
          copies,
          fitMode,
          paymentMethod,
          fileIds: uploadedFiles.map((f) => f.id),
          totalPagesOverride: totalPages,
        }),
      });
      setCreatedOrder(order);
      setUploadedFiles([]);
      onUserRefresh();
    } catch (err) {
      setOrderErr(err instanceof Error ? err.message : 'Impossible de créer la commande');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-24 lg:pb-12">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 h-14 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={tab === 'home' ? onBackHome : () => { setTab('home'); setCreatedOrder(null); }}
            aria-label="Retour"
            className="p-2 -ms-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <QrPrintLogo size={24} withWordmark={false} />
          <span className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
            {shop ? shop.name : 'Espace client'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => setTab('wallet')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums"
            >
              {formatDa(user.walletBalance, lang)}
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestAuth}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold"
            >
              {t.nav.login}
            </button>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* Selected Shop Card */}
        {shop && tab === 'home' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <div
                  className="w-3 h-3 rounded-sm shrink-0"
                  style={{ backgroundColor: shop.accentColor || '#2563EB' }}
                />
                <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {shop.name}
                </h1>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {shop.address} · {shop.hours}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {shop.isOpenNow ? 'Ouvert actuellement' : 'Actuellement fermé'} ·{' '}
                {shop.printerOnlineCount > 0
                  ? `${shop.printerOnlineCount} imprimante(s) prête(s)`
                  : 'Matériel local non signalé en ligne (traitement au comptoir)'}
              </p>
            </div>
            <button
              type="button"
              onClick={onChangeShop}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap self-start sm:self-center"
            >
              <MapPin className="w-3.5 h-3.5" />
              {t.client.changeShop}
            </button>
          </div>
        )}

        {/* Confirmation Banner after Real Order */}
        {createdOrder && (
          <div className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-teal-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Commande enregistrée : {createdOrder.reference}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Total validé : <strong className="font-mono tabular-nums">{formatDa(createdOrder.totalPriceDa, lang)}</strong> · Statut : <strong>{st[createdOrder.status] || createdOrder.status}</strong>
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  {createdOrder.status === 'queued_bridge'
                    ? 'Commande payée par crédits et envoyée automatiquement vers l’imprimante du commerce.'
                    : 'Commande en attente : réglez au comptoir pour que le commerçant lance l’impression.'}
                </p>
              </div>
            </div>
            {createdOrder.scanDownloadToken && (
              <div className="pt-2 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <QrCodeCanvas value={`${window.location.origin}/api/scans/download/${createdOrder.scanDownloadToken}`} size={132} />
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">QR code temporaire de numérisation</div>
                  <p>Une fois le document numérisé par le scanner connecté du commerce, scannez ce code pour le télécharger.</p>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => { setCreatedOrder(null); setTab('orders'); }}
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
              >
                Voir le suivi de commande
              </button>
              <button
                type="button"
                onClick={() => { setCreatedOrder(null); setTab('home'); }}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Nouvelle demande
              </button>
            </div>
          </div>
        )}

        {/* Screen 1: Client Home Action Cards */}
        {tab === 'home' && !createdOrder && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={() => { setServiceType('print'); setTab('print'); }}
              className="text-start rounded-2xl p-5 sm:p-6 bg-blue-600 hover:bg-blue-700 text-white transition-all shadow-sm flex flex-col justify-between min-h-[118px] sm:min-h-[144px]"
            >
              <Printer className="w-7 h-7" />
              <div>
                <div className="font-display text-lg font-bold">{t.client.printDoc}</div>
                <div className="text-xs text-blue-100 mt-0.5">PDF, DOCX, XLSX, JPG, PNG</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => { setServiceType('photocopy'); setTab('photocopy'); }}
              className="text-start rounded-2xl p-5 sm:p-6 bg-teal-600 hover:bg-teal-700 text-white transition-all shadow-sm flex flex-col justify-between min-h-[118px] sm:min-h-[144px]"
            >
              <Copy className="w-7 h-7" />
              <div>
                <div className="font-display text-lg font-bold">{t.client.photocopy}</div>
                <div className="text-xs text-teal-100 mt-0.5">Simple, recto verso, Carte nationale, Passeport</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => { setServiceType('scan'); setTab('scan'); }}
              className="text-start rounded-2xl p-5 sm:p-6 bg-indigo-600 hover:bg-indigo-700 text-white transition-all shadow-sm flex flex-col justify-between min-h-[118px] sm:min-h-[144px]"
            >
              <ScanLine className="w-7 h-7" />
              <div>
                <div className="font-display text-lg font-bold">{t.client.scanDoc}</div>
                <div className="text-xs text-indigo-100 mt-0.5">Lien sécurisé &amp; QR code temporaire</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => (user ? setTab('wallet') : onRequestAuth())}
              className="text-start rounded-2xl p-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 transition-colors flex flex-col justify-between min-h-[130px]"
            >
              <Wallet className="w-7 h-7 text-amber-600" />
              <div>
                <div className="font-display text-base font-bold text-slate-900 dark:text-white">{t.client.credits}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {user ? formatDa(user.walletBalance, lang) : 'Connexion requise'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => (user ? setTab('orders') : onRequestAuth())}
              className="text-start rounded-2xl p-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 transition-colors flex flex-col justify-between min-h-[130px]"
            >
              <Clock className="w-7 h-7 text-blue-600" />
              <div>
                <div className="font-display text-base font-bold text-slate-900 dark:text-white">{t.client.orders}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Suivi et chronologie en direct</div>
              </div>
            </button>

            <button
              type="button"
              onClick={onChangeShop}
              className="text-start rounded-2xl p-6 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 transition-colors flex flex-col justify-between min-h-[130px]"
            >
              <MapPin className="w-7 h-7 text-slate-600 dark:text-slate-400" />
              <div>
                <div className="font-display text-base font-bold text-slate-900 dark:text-white">QR Print Maps</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Choisir un autre point d’impression</div>
              </div>
            </button>
          </div>
        )}

        {/* Screen 2: Print Upload & Configuration */}
        {tab === 'print' && !createdOrder && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              {/* Upload Zone */}
              <div className="rounded-2xl border-2 border-dashed border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 p-6 text-center space-y-3">
                <Upload className="w-8 h-8 text-blue-600 mx-auto" />
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Importez vos documents à imprimer
                </div>
                <p className="text-xs text-slate-500">Formats acceptés : PDF, DOCX, XLSX, JPG, PNG (max 15 Mo)</p>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer transition-colors">
                  <span>{uploading ? 'Importation...' : t.client.selectFiles}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {uploadErr && <p className="text-xs text-red-600 font-medium">{uploadErr}</p>}
              </div>

              {/* Selected Files List */}
              {uploadedFiles.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                  {uploadedFiles.map((f) => (
                    <div key={f.id} className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 flex items-center justify-center uppercase text-[10px] font-bold shrink-0">
                          {f.fileType}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{f.originalName}</div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {Math.max(1, Math.round(f.sizeBytes / 1024))} Ko · {f.pageCount} page(s)
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUploadedFiles((prev) => prev.filter((x) => x.id !== f.id))}
                        aria-label={`Supprimer ${f.originalName}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Print Options */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Configuration d’impression
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Format</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['A4', 'A3', 'A5'] as PaperFormat[]).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setPaperFormat(fmt)}
                          className={`py-2.5 rounded-lg text-sm font-semibold border transition-colors ${
                            paperFormat === fmt
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {fmt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Couleur</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['bw', 'color'] as ColorMode[]).map((cm) => (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => setColorMode(cm)}
                          className={`py-2.5 rounded-lg text-sm font-semibold border transition-colors ${
                            colorMode === cm
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {cm === 'bw' ? 'Noir & blanc' : 'Couleur'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Faces</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['simplex', 'duplex'] as SidesMode[]).map((sm) => (
                        <button
                          key={sm}
                          type="button"
                          onClick={() => setSidesMode(sm)}
                          className={`py-2.5 rounded-lg text-sm font-semibold border transition-colors ${
                            sidesMode === sm
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {sm === 'simplex' ? 'Recto' : 'Recto verso'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Orientation</label>
                    <select
                      value={orientation}
                      onChange={(e) => setOrientation(e.target.value as OrientationMode)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Paysage</option>
                      <option value="auto">Automatique</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Pages</label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPageSelection('all')}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
                          pageSelection === 'all' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        Toutes
                      </button>
                      <button
                        type="button"
                        onClick={() => setPageSelection('custom')}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border ${
                          pageSelection === 'custom' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        Plage
                      </button>
                    </div>
                    {pageSelection === 'custom' && (
                      <input
                        type="text"
                        value={customPages}
                        onChange={(e) => setCustomPages(e.target.value)}
                        placeholder="ex: 1-3, 5"
                        className="mt-2 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm font-mono"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">Copies</label>
                    <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        aria-label="Diminuer les copies"
                        onClick={() => setCopies((c) => Math.max(1, c - 1))}
                        className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-12 text-center font-mono font-bold tabular-nums">{copies}</span>
                      <button
                        type="button"
                        aria-label="Augmenter les copies"
                        onClick={() => setCopies((c) => Math.min(500, c + 1))}
                        className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500">Ajustement :</span>
                  {(['fit', 'actual'] as FitMode[]).map((fm) => (
                    <button
                      key={fm}
                      type="button"
                      onClick={() => setFitMode(fm)}
                      className={`font-semibold ${fitMode === fm ? 'text-blue-600 underline underline-offset-4' : 'text-slate-500'}`}
                    >
                      {fm === 'fit' ? 'Adapter à la page' : 'Taille réelle'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Real-Time Server-Verified Price Summary */}
            <aside className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 lg:sticky lg:top-20">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Récapitulatif tarifaire
              </h3>
              <dl className="space-y-2 text-sm border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Document(s)</dt>
                  <dd className="font-medium text-slate-900 dark:text-white truncate max-w-[160px]">
                    {uploadedFiles.length > 0 ? `${uploadedFiles.length} fichier(s)` : 'Aucun fichier importé'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Pages / Copies</dt>
                  <dd className="font-mono tabular-nums">{liveQuote?.selectedPageCount || totalPages} p. × {copies}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Options</dt>
                  <dd>{paperFormat} · {colorMode === 'color' ? 'Couleur' : 'N&B'} · {sidesMode === 'duplex' ? 'R/V' : 'Recto'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Tarif unitaire</dt>
                  <dd className="font-mono tabular-nums">
                    {liveQuote?.valid ? formatDa(liveQuote.unitPriceDa, lang) : '—'}
                  </dd>
                </div>
              </dl>

              {liveQuote && !liveQuote.valid && (
                <p className="text-xs text-red-600 dark:text-red-400 font-medium">{liveQuote.error}</p>
              )}

              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">Total estimé</span>
                <span className="font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                  {liveQuote?.valid ? formatDa(liveQuote.totalPriceDa, lang) : '—'}
                </span>
              </div>

              <div className="space-y-2 pt-2">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Mode de paiement</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('counter')}
                    className={`py-2 px-2 rounded-lg border font-semibold ${
                      paymentMethod === 'counter' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Au comptoir
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('wallet')}
                    className={`py-2 px-2 rounded-lg border font-semibold inline-flex items-center justify-center gap-1 ${
                      paymentMethod === 'wallet' ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Portefeuille
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {paymentMethod === 'wallet'
                    ? shop?.autoPrint !== false
                      ? 'Impression lancée automatiquement sans attente au comptoir.'
                      : 'Paiement immédiat par crédits ; impression lancée après validation du commerce.'
                    : 'La commande reste en attente jusqu’à votre paiement au comptoir.'}
                </p>
              </div>

              {orderErr && <p className="text-xs text-red-600 font-medium">{orderErr}</p>}

              <button
                type="button"
                disabled={submitting || !liveQuote?.valid}
                onClick={() => handleConfirmOrder('print')}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
              >
                {submitting ? 'Confirmation...' : t.client.confirmOrder}
              </button>
            </aside>
          </div>
        )}

        {/* Screen 3: Guided Photocopy */}
        {tab === 'photocopy' && !createdOrder && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {PHOTOCOPY_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => { setSelectedTemplate(tpl.id); setIdStep(1); }}
                  className={`text-start p-4 rounded-xl border transition-colors ${
                    selectedTemplate === tpl.id
                      ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{tpl.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{tpl.desc}</div>
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Parcours guidé : {PHOTOCOPY_TEMPLATES.find((p) => p.id === selectedTemplate)?.label}
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  {shop?.scannerOnlineCount ? `${shop.scannerOnlineCount} scanner(s) connecté(s)` : 'Scanner local hors ligne — demande transmise au comptoir'}
                </span>
              </div>

              {selectedTemplate === 'carte_nationale' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Étape 1 — Recto de la carte</div>
                    <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 mx-auto max-w-[200px] border border-slate-300 dark:border-slate-600 flex items-center justify-center text-xs text-slate-400">
                      {idStep >= 2 ? 'Recto positionné' : 'Cadre ID-1 (85 × 54 mm)'}
                    </div>
                  </div>
                  <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">Étape 2 — Verso de la carte</div>
                    <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800 mx-auto max-w-[200px] border border-slate-300 dark:border-slate-600 flex items-center justify-center text-xs text-slate-400">
                      {idStep >= 3 ? 'Verso positionné' : 'Cadre ID-1 (85 × 54 mm)'}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3 text-sm">
                  <span className="text-slate-500">Copies :</span>
                  <button type="button" onClick={() => setCopies((c) => Math.max(1, c - 1))} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700">−</button>
                  <span className="font-mono font-bold tabular-nums">{copies}</span>
                  <button type="button" onClick={() => setCopies((c) => c + 1)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700">+</button>
                </div>
                <div className="flex items-center gap-3">
                  {selectedTemplate === 'carte_nationale' && idStep < 3 && (
                    <button
                      type="button"
                      onClick={() => setIdStep((s) => s + 1)}
                      className="px-4 py-2 rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 text-xs font-semibold"
                    >
                      Valider étape {idStep}/3
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleConfirmOrder('photocopy', selectedTemplate)}
                    className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold"
                  >
                    Confirmer la photocopie {liveQuote?.valid ? `(${formatDa(liveQuote.totalPriceDa, lang)})` : ''}
                  </button>
                </div>
              </div>
              {orderErr && <p className="text-xs text-red-600 font-medium">{orderErr}</p>}
            </div>
          </div>
        )}

        {/* Screen 4: Scan */}
        {tab === 'scan' && !createdOrder && (
          <div className="max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Numériser un document
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {shop?.scannerOnlineCount
                ? `${shop.scannerOnlineCount} scanner(s) détecté(s) via QR Print Bridge.`
                : 'Aucun scanner physique actuellement signalé en ligne : la demande sera traitée manuellement par le commerce et un QR code de récupération sera généré.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Format sortie</label>
                <select
                  value={scanFormat}
                  onChange={(e) => setScanFormat(e.target.value as 'PDF' | 'JPG')}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                >
                  <option value="PDF">PDF</option>
                  <option value="JPG">JPG</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Couleur</label>
                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as ColorMode)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                >
                  <option value="color">Couleur</option>
                  <option value="bw">Niveaux de gris</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">Résolution</label>
                <select
                  value={scanDpi}
                  onChange={(e) => setScanDpi(e.target.value as '150' | '300' | '600')}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                >
                  <option value="150">150 DPI</option>
                  <option value="300">300 DPI</option>
                  <option value="600">600 DPI</option>
                </select>
              </div>
            </div>
            {orderErr && <p className="text-xs text-red-600 font-medium">{orderErr}</p>}
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleConfirmOrder('scan', `${scanFormat}-${scanDpi}dpi`)}
              className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
            >
              Lancer la demande de numérisation
            </button>
          </div>
        )}

        {/* Screen 5: Orders History & Timeline */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Mes commandes
            </h2>
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
                Aucune commande enregistrée pour le moment.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-3 px-4 text-start font-medium">Référence</th>
                        <th className="py-3 px-4 text-start font-medium">Commerce</th>
                        <th className="py-3 px-4 text-end font-medium">Montant</th>
                        <th className="py-3 px-4 text-start font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {orders.map((ord) => (
                        <tr
                          key={ord.id}
                          onClick={() => setSelectedOrder(ord)}
                          className={`cursor-pointer transition-colors ${
                            selectedOrder?.id === ord.id
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                            {ord.reference}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                            {ord.merchantName}
                          </td>
                          <td className="py-3 px-4 text-end font-mono text-xs tabular-nums whitespace-nowrap">
                            {formatDa(ord.totalPriceDa, lang)}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                            {st[ord.status] || ord.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                  {selectedOrder ? (
                    <>
                      <div>
                        <div className="font-mono text-xs text-blue-600 dark:text-blue-400">{selectedOrder.reference}</div>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          Chronologie de la commande
                        </h3>
                        <p className="text-xs text-slate-500 mt-1">
                          {selectedOrder.paperFormat} · {selectedOrder.colorMode === 'color' ? 'Couleur' : 'N&B'} · {selectedOrder.copies} copie(s) · {formatDa(selectedOrder.totalPriceDa, lang)}
                        </p>
                      </div>
                      <ol className="space-y-3 border-s border-slate-200 dark:border-slate-700 ps-4 ms-1">
                        {selectedOrder.events.map((ev) => (
                          <li key={ev.id} className="text-xs">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {st[ev.status] || ev.status}
                            </div>
                            <div className="text-slate-600 dark:text-slate-400">{ev.note}</div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {new Date(ev.createdAt).toLocaleString()} · {ev.actorName}
                            </div>
                          </li>
                        ))}
                      </ol>
                      {selectedOrder.scanDownloadToken && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3">
                          <QrCodeCanvas value={`${window.location.origin}/api/scans/download/${selectedOrder.scanDownloadToken}`} size={84} />
                          <div className="text-xs text-slate-500">
                            Lien QR temporaire pour récupérer le document numérisé.
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-sm text-slate-500 py-8 text-center">
                      Sélectionnez une commande pour afficher son détail et sa chronologie.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Screen 6: Client Wallet */}
        {tab === 'wallet' && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-slate-900 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">Solde QR Print Credit disponible</div>
                <div className="font-display text-3xl font-bold tabular-nums mt-1">
                  {formatDa(wallet.balanceDa, lang)}
                </div>
              </div>
              <p className="text-xs text-slate-300 max-w-xs leading-relaxed">
                Rechargez votre solde directement chez un commerce partenaire QR Print (500, 1 000 ou 2 000 DA).
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
                Historique des transactions
              </div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 text-start font-medium">Référence</th>
                    <th className="py-3 px-4 text-start font-medium">Opération</th>
                    <th className="py-3 px-4 text-end font-medium">Montant</th>
                    <th className="py-3 px-4 text-end font-medium">Solde après</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {wallet.transactions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                        Aucune transaction enregistrée.
                      </td>
                    </tr>
                  ) : (
                    wallet.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {tx.reference}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-800 dark:text-slate-200">
                          <div>{txLabels[tx.type] || tx.type}</div>
                          <div className="text-[11px] text-slate-400">{tx.note}</div>
                        </td>
                        <td
                          className={`py-3 px-4 text-end font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                            tx.direction === 'credit' ? 'text-teal-600 dark:text-teal-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {tx.direction === 'credit' ? '+' : '−'}{formatDa(tx.amountDa, lang)}
                        </td>
                        <td className="py-3 px-4 text-end font-mono text-xs tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                          {formatDa(tx.balanceAfterDa, lang)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Navigation mobile client"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
      >
        {[
          { id: 'home', label: 'Accueil', icon: Home },
          { id: 'print', label: 'Imprimer', icon: FileText },
          { id: 'photocopy', label: 'Copie', icon: Copy },
          { id: 'orders', label: 'Suivi', icon: Clock },
          { id: 'wallet', label: 'Crédits', icon: Wallet },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if ((item.id === 'orders' || item.id === 'wallet') && !user) return onRequestAuth();
                setTab(item.id as ClientTab);
              }}
              className={`flex flex-col items-center justify-center h-full text-[10px] font-medium transition-colors ${
                active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
