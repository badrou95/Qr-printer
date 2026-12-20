import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Bell,
  Cable,
  Check,
  Coins,
  Copy,
  CreditCard,
  DollarSign,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Plus,
  Printer,
  RefreshCw,
  ScanLine,
  Search,
  Settings,
  Shield,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppNotification,
  BridgeDevice,
  BridgeStation,
  BridgeTask,
  EmployeePermission,
  Language,
  Order,
  OrderStatus,
  Plan,
  PricingRule,
  ProcurementRequest,
  Shop,
  ThemeMode,
  User,
  WalletTransaction,
} from '../types';
import { ALL_EMPLOYEE_PERMISSIONS } from '../types';
import { apiRequest } from '../utils/api';
import { calculateCreditSaleSplit, formatDa } from '../utils/pricing';
import { STATUS_LABELS, TX_LABELS } from '../utils/i18n';
import { BridgeArchitecturePanel } from './BridgeArchitecturePanel';
import { QrCodeCanvas } from './QrCodeCanvas';
import { QrPrintLogo } from './QrPrintLogo';

interface BusinessDashboardProps {
  user: User;
  plans: Plan[];
  lang: Language;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onChangeLang: (l: Language) => void;
  onLogout: () => void;
  onBackPublic: () => void;
}

type BizSection =
  | 'overview'
  | 'orders'
  | 'print'
  | 'photocopy'
  | 'scan'
  | 'printers'
  | 'scanners'
  | 'stations'
  | 'credit'
  | 'wallet'
  | 'pricing'
  | 'employees'
  | 'maps'
  | 'stats'
  | 'notifications'
  | 'settings'
  | 'subscription';

const NAV_ITEMS: Array<{ id: BizSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Vue générale', icon: LayoutDashboard },
  { id: 'orders', label: 'Commandes', icon: FileText },
  { id: 'print', label: 'Impression', icon: Printer },
  { id: 'photocopy', label: 'Photocopie', icon: Copy },
  { id: 'scan', label: 'Numérisation', icon: ScanLine },
  { id: 'printers', label: 'Imprimantes', icon: Printer },
  { id: 'scanners', label: 'Scanners', icon: ScanLine },
  { id: 'stations', label: 'Stations Bridge', icon: Cable },
  { id: 'credit', label: 'QR Print Credit', icon: Coins },
  { id: 'wallet', label: 'Portefeuille', icon: Wallet },
  { id: 'pricing', label: 'Tarifs', icon: DollarSign },
  { id: 'employees', label: 'Employés', icon: Users },
  { id: 'maps', label: 'QR Print Maps', icon: MapPin },
  { id: 'stats', label: 'Statistiques', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Paramètres', icon: Settings },
  { id: 'subscription', label: 'Abonnement', icon: CreditCard },
];

export const BusinessDashboard: React.FC<BusinessDashboardProps> = ({
  user,
  plans,
  lang,
  theme,
  onToggleTheme,
  onChangeLang,
  onLogout,
  onBackPublic,
}) => {
  const st = STATUS_LABELS[lang];
  const txLabels = TX_LABELS[lang];
  const [section, setSection] = useState<BizSection>('overview');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [range, setRange] = useState<'today' | '7d' | '30d'>('30d');
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null);

  const showToast = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Data state
  const [overview, setOverview] = useState<{
    shop: Shop;
    kpis: Record<string, number>;
    series: Array<{ date: string; revenueDa: number; orders: number; pages: number }>;
  } | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [hardware, setHardware] = useState<{
    stations: BridgeStation[];
    devices: BridgeDevice[];
    tasks: BridgeTask[];
  }>({ stations: [], devices: [], tasks: [] });
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string; stationName: string } | null>(null);
  const [credits, setCredits] = useState<{
    stockDa: number;
    creditsSoldDa: number;
    commissionTotalDa: number;
    procurements: ProcurementRequest[];
    transactions: WalletTransaction[];
  } | null>(null);
  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [employees, setEmployees] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Credit sale form
  const [saleClient, setSaleClient] = useState('client@qrprint.dz');
  const [saleAmount, setSaleAmount] = useState<number>(1000);
  const [lastReceipt, setLastReceipt] = useState<{
    reference: string;
    faceAmountDa: number;
    merchantDebitDa: number;
    commissionDa: number;
    clientName: string;
    clientBalanceAfterDa: number;
    merchantStockAfterDa: number;
  } | null>(null);

  // Procurement form
  const [procForm, setProcForm] = useState({
    amountDa: 10000,
    paymentMethod: 'baridimob',
    paymentReference: '',
    proofNote: '',
    comment: '',
  });

  // New Employee form
  const [empForm, setEmpForm] = useState<{
    name: string;
    email: string;
    phone: string;
    password: string;
    permissions: EmployeePermission[];
  }>({
    name: '',
    email: '',
    phone: '',
    password: '',
    permissions: ['orders.read', 'orders.manage'],
  });

  // Settings form
  const [shopForm, setShopForm] = useState({
    name: '',
    address: '',
    phone: '',
    hours: '',
    isOpenNow: true,
    autoPrint: true,
  });

  const can = (perm: EmployeePermission) =>
    user.role === 'merchant' || user.role === 'super_admin' || user.permissions.includes(perm);

  const loadOverview = () =>
    apiRequest<typeof overview>(`/api/merchant/overview?range=${range}`)
      .then((d) => {
        setOverview(d);
        if (d?.shop) {
          setShopForm({
            name: d.shop.name,
            address: d.shop.address,
            phone: d.shop.phone,
            hours: d.shop.hours,
            isOpenNow: d.shop.isOpenNow,
            autoPrint: d.shop.autoPrint ?? true,
          });
        }
      })
      .catch((e) => showToast(e.message, 'err'));

  const loadOrders = () =>
    apiRequest<Order[]>(`/api/merchant/orders?status=${orderStatusFilter}&q=${encodeURIComponent(orderSearch)}`)
      .then(setOrders)
      .catch((e) => showToast(e.message, 'err'));

  const loadHardware = () =>
    apiRequest<typeof hardware>('/api/merchant/hardware')
      .then(setHardware)
      .catch((e) => showToast(e.message, 'err'));

  const loadCredits = () =>
    apiRequest<typeof credits>('/api/merchant/credits')
      .then(setCredits)
      .catch((e) => showToast(e.message, 'err'));

  const loadPricing = () =>
    apiRequest<PricingRule[]>('/api/merchant/pricing')
      .then(setPricingRules)
      .catch((e) => showToast(e.message, 'err'));

  const loadEmployees = () => {
    if (user.role === 'employee') return;
    apiRequest<User[]>('/api/merchant/employees')
      .then(setEmployees)
      .catch((e) => showToast(e.message, 'err'));
  };

  const loadNotifs = () =>
    apiRequest<AppNotification[]>('/api/notifications')
      .then(setNotifications)
      .catch(() => {});

  useEffect(() => {
    loadOverview();
    loadOrders();
    loadNotifs();
  }, [range]);

  useEffect(() => {
    if (['orders', 'print', 'photocopy', 'scan'].includes(section)) loadOrders();
    if (['printers', 'scanners', 'stations'].includes(section)) loadHardware();
    if (['credit', 'wallet'].includes(section)) loadCredits();
    if (section === 'pricing') loadPricing();
    if (section === 'employees') loadEmployees();
    if (section === 'notifications') loadNotifs();
  }, [section, orderStatusFilter]);

  const handleOrderAction = async (orderId: string, status: OrderStatus, extra?: { refusalReason?: string; errorMessage?: string }) => {
    try {
      await apiRequest(`/api/merchant/orders/${orderId}/action`, {
        method: 'POST',
        body: JSON.stringify({ status, ...extra }),
      });
      showToast(`Commande mise à jour : ${st[status] || status}`);
      loadOrders();
      loadOverview();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Action refusée', 'err');
    }
  };

  const handleGeneratePairing = async () => {
    try {
      const res = await apiRequest<{ code: string; expiresAt: string; stationName: string }>(
        '/api/merchant/bridge/pairing-code',
        { method: 'POST', body: JSON.stringify({ stationName: `Station-${overview?.shop.code || 'PC'}` }) }
      );
      setPairing(res);
      showToast(`Code d’association généré : ${res.code}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erreur génération code', 'err');
    }
  };

  const handleSellCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const receipt = await apiRequest<NonNullable<typeof lastReceipt>>('/api/merchant/credits/sell', {
        method: 'POST',
        body: JSON.stringify({ clientIdentifier: saleClient, faceAmountDa: saleAmount }),
      });
      setLastReceipt(receipt);
      showToast(`Recharge ${receipt.reference} confirmée atomiquement.`);
      loadCredits();
      loadOverview();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Échec de la recharge', 'err');
    }
  };

  const handleProcurement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ reference: string }>('/api/merchant/credits/procure', {
        method: 'POST',
        body: JSON.stringify(procForm),
      });
      showToast(`Demande d’approvisionnement ${res.reference} transmise au Super Admin.`);
      setProcForm({ amountDa: 10000, paymentMethod: 'baridimob', paymentReference: '', proofNote: '', comment: '' });
      loadCredits();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erreur demande', 'err');
    }
  };

  const handleUpdatePricing = async (rule: PricingRule, newPrice: number) => {
    try {
      const updated = await apiRequest<PricingRule[]>('/api/merchant/pricing', {
        method: 'PUT',
        body: JSON.stringify({
          serviceType: rule.serviceType,
          paperFormat: rule.paperFormat,
          colorMode: rule.colorMode,
          sidesMode: rule.sidesMode,
          unitPriceDa: newPrice,
          active: rule.active,
        }),
      });
      setPricingRules(updated);
      showToast('Tarif mis à jour et appliqué aux prochaines commandes.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Permission refusée', 'err');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/merchant/settings', {
        method: 'PATCH',
        body: JSON.stringify(shopForm),
      });
      showToast('Paramètres du commerce enregistrés.');
      loadOverview();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erreur enregistrement', 'err');
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/merchant/employees', {
        method: 'POST',
        body: JSON.stringify(empForm),
      });
      setEmpForm({ name: '', email: '', phone: '', password: '', permissions: ['orders.read', 'orders.manage'] });
      showToast('Employé créé avec succès.');
      loadEmployees();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erreur création employé', 'err');
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (section === 'print') return o.serviceType === 'print';
    if (section === 'photocopy') return o.serviceType === 'photocopy';
    if (section === 'scan') return o.serviceType === 'scan';
    return true;
  });

  const saleSplit = calculateCreditSaleSplit(saleAmount);
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* DashLite-inspired Dark Slate Fixed Sidebar */}
      <aside
        className={`${
          mobileMenu ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } fixed lg:sticky top-0 start-0 z-40 h-screen w-64 shrink-0 bg-slate-900 text-slate-300 flex flex-col border-e border-slate-800 transition-transform duration-200`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <button type="button" onClick={onBackPublic} className="focus:outline-none">
            <QrPrintLogo size={26} darkSurface />
          </button>
          <button type="button" onClick={() => setMobileMenu(false)} className="lg:hidden text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-800/80 text-xs">
          <div className="font-semibold text-white truncate">{overview?.shop.name || 'QR Print Business'}</div>
          <div className="text-slate-400 mt-0.5 truncate">
            {user.name} · {user.role === 'employee' ? 'Employé' : 'Propriétaire'}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileMenu(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadNotifs > 0 && (
                  <span className="text-[10px] font-mono bg-amber-500 text-slate-950 font-bold px-1.5 rounded">
                    {unreadNotifs}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenu(true)}
              aria-label="Menu"
              className="lg:hidden p-2 -ms-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
              {NAV_ITEMS.find((i) => i.id === section)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <select
              aria-label="Langue"
              value={lang}
              onChange={(e) => onChangeLang(e.target.value as Language)}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-medium"
            >
              <option value="fr">FR</option>
              <option value="ar">AR</option>
              <option value="en">EN</option>
            </select>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Changer de thème"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`mx-4 sm:mx-6 mt-4 px-4 py-2.5 rounded-lg text-sm font-medium border ${
              toast.type === 'err'
                ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                : 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
            }`}
          >
            {toast.msg}
          </div>
        )}

        <main className="p-4 sm:p-6 space-y-6 max-w-7xl w-full mx-auto">
          {/* 1. OVERVIEW */}
          {section === 'overview' && overview && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Indicateurs calculés à partir des vraies commandes et transactions SQLite de <strong>{overview.shop.name}</strong>.
                </p>
                <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
                  {(['today', '7d', '30d'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`px-3 py-1.5 rounded-md font-medium ${
                        range === r ? 'bg-white dark:bg-slate-900 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'
                      }`}
                    >
                      {r === 'today' ? 'Aujourd’hui' : r === '7d' ? '7 jours' : '30 jours'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Commandes (période)', value: String(overview.kpis.ordersCount), sub: `${overview.kpis.pendingCount} en attente / cours` },
                  { label: 'Revenus enregistrés', value: formatDa(overview.kpis.revenueDa, lang), sub: `${overview.kpis.pagesPrinted} pages imprimées` },
                  { label: 'Stock QR Print Credit', value: formatDa(overview.kpis.creditStockDa, lang), sub: `Commissions : ${formatDa(overview.kpis.commissionTotalDa, lang)}` },
                  { label: 'Matériel Bridge en ligne', value: `${overview.kpis.printersOnline} imp. / ${overview.kpis.scannersOnline} scan.`, sub: `${overview.kpis.stationsOnline} station(s) connectée(s)` },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</div>
                    <div className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-2">
                      {kpi.value}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white mb-4">
                    Revenus quotidiens réels (DA)
                  </h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={overview.series.length ? overview.series : [{ date: 'Aujourd’hui', revenueDa: 0, orders: 0, pages: 0 }]}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(value: unknown) => [formatDa(Number(value), lang), 'Revenus']}
                          contentStyle={{ borderRadius: '8px', borderColor: '#cbd5e1', fontSize: '12px' }}
                        />
                        <Area
                          type="monotone"
                          dataKey="revenueDa"
                          stroke="#2563EB"
                          fill="#2563EB"
                          fillOpacity={0.14}
                          strokeWidth={2}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Activité récente
                  </h2>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {orders.slice(0, 5).map((ord) => (
                      <div key={ord.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-blue-600 dark:text-blue-400">{ord.reference}</div>
                          <div className="text-slate-500 truncate">{ord.clientName}</div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="font-mono tabular-nums font-medium">{formatDa(ord.totalPriceDa, lang)}</div>
                          <div className="text-slate-400">{st[ord.status] || ord.status}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 2-5. ORDERS / PRINT / PHOTOCOPY / SCAN QUEUES */}
          {['orders', 'print', 'photocopy', 'scan'].includes(section) && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadOrders()}
                    placeholder="Référence ou client..."
                    className="w-full ps-9 pe-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                  >
                    <option value="all">Tous statuts</option>
                    <option value="pending">En attente</option>
                    <option value="confirmed">Confirmées</option>
                    <option value="queued_bridge">File Bridge</option>
                    <option value="ready">Prêtes</option>
                    <option value="completed">Terminées</option>
                    <option value="refused">Refusées</option>
                  </select>
                  <button type="button" onClick={loadOrders} className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Actualiser">
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4 text-start font-medium">Référence</th>
                      <th className="py-3 px-4 text-start font-medium">Client</th>
                      <th className="py-3 px-4 text-start font-medium">Service / Options</th>
                      <th className="py-3 px-4 text-end font-medium">Montant</th>
                      <th className="py-3 px-4 text-start font-medium">Statut</th>
                      <th className="py-3 px-4 text-end font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">Aucune commande trouvée.</td>
                      </tr>
                    ) : (
                      filteredOrders.map((ord) => (
                        <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                            {ord.reference}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-white">{ord.clientName}</div>
                            <div className="text-slate-400">{ord.files.length} fichier(s)</div>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                            {ord.serviceType} · {ord.paperFormat} · {ord.colorMode === 'color' ? 'Couleur' : 'N&B'} · {ord.copies}x
                          </td>
                          <td className="py-3 px-4 text-end font-mono tabular-nums whitespace-nowrap">
                            {formatDa(ord.totalPriceDa, lang)}
                          </td>
                          <td className="py-3 px-4 font-medium whitespace-nowrap">
                            {st[ord.status] || ord.status}
                          </td>
                          <td className="py-3 px-4 text-end whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {ord.status === 'pending' && can('orders.manage') && (
                                <>
                                  <button type="button" onClick={() => handleOrderAction(ord.id, 'confirmed')} className="px-2 py-1 rounded bg-blue-600 text-white font-medium hover:bg-blue-700">
                                    Confirmer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOrderAction(ord.id, 'refused', { refusalReason: 'Document illisible ou indisponibilité matérielle' })}
                                    className="px-2 py-1 rounded border border-red-300 text-red-600 hover:bg-red-50"
                                  >
                                    Refuser
                                  </button>
                                </>
                              )}
                              {['confirmed', 'pending'].includes(ord.status) && can('print.dispatch') && (
                                <button type="button" onClick={() => handleOrderAction(ord.id, 'queued_bridge')} className="px-2 py-1 rounded bg-indigo-600 text-white font-medium hover:bg-indigo-700">
                                  Bridge
                                </button>
                              )}
                              {['confirmed', 'queued_bridge', 'printing'].includes(ord.status) && can('orders.manage') && (
                                <button type="button" onClick={() => handleOrderAction(ord.id, 'ready')} className="px-2 py-1 rounded bg-teal-600 text-white font-medium hover:bg-teal-700">
                                  Prête
                                </button>
                              )}
                              {ord.status === 'ready' && can('orders.manage') && (
                                <button type="button" onClick={() => handleOrderAction(ord.id, 'completed')} className="px-2 py-1 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-medium">
                                  Retrait OK
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6-8. HARDWARE / PRINTERS / SCANNERS / BRIDGE */}
          {['printers', 'scanners', 'stations'].includes(section) && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {section === 'printers' ? 'Imprimantes détectées par QR Print Bridge' : section === 'scanners' ? 'Scanners détectés par QR Print Bridge' : 'Stations locales QR Print Bridge'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Aucun périphérique fictif n’est affiché : seules les stations réellement associées et actives apparaissent en ligne.
                  </p>
                </div>
                {can('hardware.manage') && (
                  <button
                    type="button"
                    onClick={handleGeneratePairing}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    Générer un code d’association
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                {section === 'stations' ? (
                  hardware.stations.length === 0 ? (
                    <div className="text-center py-8 text-sm text-slate-500">
                      Aucune station locale connectée. Générez un code d’association ci-dessus et lancez le démon <span className="font-mono">bridge-daemon/index.ts</span>.
                    </div>
                  ) : (
                    <table className="w-full text-xs">
                      <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 text-start">Station</th>
                          <th className="py-2 text-start">Hôte / OS</th>
                          <th className="py-2 text-start">Préfixe jeton</th>
                          <th className="py-2 text-start">Statut</th>
                          <th className="py-2 text-end">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {hardware.stations.map((stn) => (
                          <tr key={stn.id}>
                            <td className="py-2.5 font-semibold">{stn.name}</td>
                            <td className="py-2.5 font-mono text-slate-500">{stn.hostname} · {stn.osPlatform}</td>
                            <td className="py-2.5 font-mono">{stn.tokenPrefix}…</td>
                            <td className="py-2.5 font-medium">{st[stn.status] || stn.status}</td>
                            <td className="py-2.5 text-end">
                              {stn.status !== 'revoked' && can('hardware.manage') && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/merchant/bridge/stations/${stn.id}/revoke`, { method: 'POST' });
                                    loadHardware();
                                  }}
                                  className="text-red-600 hover:underline font-medium"
                                >
                                  Révoquer
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                ) : (
                  (() => {
                    const list = hardware.devices.filter((d) =>
                      section === 'printers' ? d.deviceType === 'printer' : d.deviceType === 'scanner'
                    );
                    if (list.length === 0) {
                      return (
                        <div className="text-center py-8 text-sm text-slate-500">
                          Aucun {section === 'printers' ? 'imprimante' : 'scanner'} détecté pour le moment par QR Print Bridge.
                        </div>
                      );
                    }
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {list.map((d) => (
                          <div key={d.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-sm">{d.name}</span>
                              <span className="font-medium">{st[d.status] || d.status}</span>
                            </div>
                            <div className="text-slate-500 font-mono">{d.connectionType.toUpperCase()} · {d.stationName}</div>
                            <div className="text-slate-600 dark:text-slate-300">
                              Formats : {d.formats.join(', ')} · {d.supportsColor ? 'Couleur' : 'N&B'} · {d.supportsDuplex ? 'Recto verso' : 'Recto'}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()
                )}
              </div>

              <BridgeArchitecturePanel pairingCode={pairing?.code} pairingExpiresAt={pairing?.expiresAt} />
            </div>
          )}

          {/* 9-10. QR PRINT CREDIT & WALLET */}
          {['credit', 'wallet'].includes(section) && credits && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Stock professionnel disponible</div>
                  <div className="font-display text-2xl font-bold tabular-nums mt-1 text-slate-900 dark:text-white">
                    {formatDa(credits.stockDa, lang)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Crédits vendus aux clients</div>
                  <div className="font-display text-2xl font-bold tabular-nums mt-1 text-blue-600 dark:text-blue-400">
                    {formatDa(credits.creditsSoldDa, lang)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Commissions gagnées (10%)</div>
                  <div className="font-display text-2xl font-bold tabular-nums mt-1 text-teal-600 dark:text-teal-400">
                    {formatDa(credits.commissionTotalDa, lang)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Atomic Client Top-up */}
                <form onSubmit={handleSellCredit} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Nouvelle recharge client (transaction atomique)
                  </h2>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Montant facial</label>
                    <div className="grid grid-cols-3 gap-2">
                      {[500, 1000, 2000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setSaleAmount(amt)}
                          className={`py-2.5 rounded-lg border font-mono text-sm font-bold tabular-nums ${
                            saleAmount === amt
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {formatDa(amt, lang)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">E-mail, téléphone ou ID du client</label>
                    <input
                      required
                      type="text"
                      value={saleClient}
                      onChange={(e) => setSaleClient(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-1 tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Crédit client (100%)</span>
                      <span className="font-mono font-semibold">{formatDa(saleSplit.clientCreditDa, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Débit stock commerçant (90%)</span>
                      <span className="font-mono font-semibold text-red-600">−{formatDa(saleSplit.merchantDebitDa, lang)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Commission commerçant (10%)</span>
                      <span className="font-mono font-semibold text-teal-600">+{formatDa(saleSplit.commissionDa, lang)}</span>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!can('credits.sell')}
                    className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold"
                  >
                    Confirmer la vente de crédit
                  </button>
                  {lastReceipt && (
                    <div className="p-3 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-xs space-y-1">
                      <div className="font-bold text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                        <Check className="w-4 h-4" /> Reçu {lastReceipt.reference}
                      </div>
                      <p>Client {lastReceipt.clientName} crédité ({formatDa(lastReceipt.faceAmountDa, lang)}). Nouveau stock : {formatDa(lastReceipt.merchantStockAfterDa, lang)}.</p>
                    </div>
                  )}
                </form>

                {/* Procurement Request */}
                <form onSubmit={handleProcurement} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Acheter des crédits (approvisionnement)
                  </h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Montant (DA)</label>
                      <input
                        required
                        type="number"
                        min={1000}
                        value={procForm.amountDa}
                        onChange={(e) => setProcForm({ ...procForm, amountDa: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Moyen de paiement</label>
                      <select
                        value={procForm.paymentMethod}
                        onChange={(e) => setProcForm({ ...procForm, paymentMethod: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                      >
                        <option value="baridimob">BaridiMob</option>
                        <option value="ccp">CCP</option>
                        <option value="bank_transfer">Virement bancaire</option>
                        <option value="cash">Espèces</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Référence de paiement</label>
                    <input
                      required
                      type="text"
                      value={procForm.paymentReference}
                      onChange={(e) => setProcForm({ ...procForm, paymentReference: e.target.value })}
                      placeholder="Ex: BM-20261219-8841"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Justificatif / Commentaire</label>
                    <input
                      type="text"
                      value={procForm.comment}
                      onChange={(e) => setProcForm({ ...procForm, comment: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!can('credits.procure')}
                    className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-50 text-sm font-semibold"
                  >
                    Soumettre la demande d’approvisionnement
                  </button>
                  <p className="text-[11px] text-slate-500">
                    Votre stock n’est augmenté qu’après validation réelle par le Super Admin.
                  </p>
                </form>
              </div>

              {/* Transactions Ledger */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 text-sm font-bold">
                  Derniers mouvements financiers
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4 text-start">Référence</th>
                      <th className="py-2.5 px-4 text-start">Type</th>
                      <th className="py-2.5 px-4 text-end">Montant</th>
                      <th className="py-2.5 px-4 text-end">Solde après</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {credits.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 px-4 font-mono">{tx.reference}</td>
                        <td className="py-2.5 px-4">{txLabels[tx.type] || tx.type}</td>
                        <td className={`py-2.5 px-4 text-end font-mono font-semibold tabular-nums ${tx.direction === 'credit' ? 'text-teal-600' : 'text-red-600'}`}>
                          {tx.direction === 'credit' ? '+' : '−'}{formatDa(tx.amountDa, lang)}
                        </td>
                        <td className="py-2.5 px-4 text-end font-mono tabular-nums">{formatDa(tx.balanceAfterDa, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 11. PRICING */}
          {section === 'pricing' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                <h2 className="font-display text-base font-bold">Grille tarifaire persistante</h2>
                <p className="text-xs text-slate-500">Toute modification est immédiatement utilisée pour le calcul des nouvelles commandes clients.</p>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 text-start">Service</th>
                    <th className="py-3 px-4 text-start">Format</th>
                    <th className="py-3 px-4 text-start">Couleur</th>
                    <th className="py-3 px-4 text-start">Faces</th>
                    <th className="py-3 px-4 text-end">Prix (DA)</th>
                    <th className="py-3 px-4 text-end">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pricingRules.map((rule) => (
                    <PricingRow key={rule.id} rule={rule} canEdit={can('pricing.manage')} onSave={handleUpdatePricing} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 12. EMPLOYEES */}
          {section === 'employees' && (
            <div className="space-y-6">
              {user.role === 'employee' ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-6 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-3">
                  <Shield className="w-5 h-5" />
                  La gestion des employés est réservée au propriétaire du commerce.
                </div>
              ) : (
                <>
                  <form onSubmit={handleAddEmployee} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                    <h2 className="font-display text-base font-bold">Ajouter un employé</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <input required placeholder="Nom complet" value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                      <input required type="email" placeholder="E-mail" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                      <input placeholder="Téléphone" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                      <input required type="password" minLength={6} placeholder="Mot de passe" value={empForm.password} onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      {ALL_EMPLOYEE_PERMISSIONS.map((perm) => (
                        <label key={perm} className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={empForm.permissions.includes(perm)}
                            onChange={(e) =>
                              setEmpForm((prev) => ({
                                ...prev,
                                permissions: e.target.checked
                                  ? [...prev.permissions, perm]
                                  : prev.permissions.filter((p) => p !== perm),
                              }))
                            }
                          />
                          <span className="font-mono">{perm}</span>
                        </label>
                      ))}
                    </div>
                    <button type="submit" className="px-5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                      Créer le compte employé
                    </button>
                  </form>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                        <tr>
                          <th className="py-3 px-4 text-start">Nom</th>
                          <th className="py-3 px-4 text-start">E-mail</th>
                          <th className="py-3 px-4 text-start">Rôle</th>
                          <th className="py-3 px-4 text-start">Permissions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {employees.map((emp) => (
                          <tr key={emp.id}>
                            <td className="py-3 px-4 font-medium">{emp.name}</td>
                            <td className="py-3 px-4 font-mono text-slate-500">{emp.email}</td>
                            <td className="py-3 px-4">{emp.role}</td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                              {emp.role === 'merchant' ? 'Toutes (propriétaire)' : emp.permissions.join(', ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 13. QR PRINT MAPS & STORE QR STAND */}
          {section === 'maps' && overview && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row items-center gap-6">
              <QrCodeCanvas value={`${window.location.origin}/?store=${overview.shop.slug}`} size={160} />
              <div className="space-y-2 text-sm">
                <h2 className="font-display text-lg font-bold">{overview.shop.name}</h2>
                <p className="text-slate-500">{overview.shop.address} · Code : <span className="font-mono">{overview.shop.code}</span></p>
                <p className="text-xs text-slate-500 max-w-md">
                  Imprimez ce QR code pour votre comptoir. Vos clients arrivent directement sur votre interface de commande avec vos vrais tarifs.
                </p>
                <div className="font-mono text-xs text-blue-600 dark:text-blue-400">
                  {window.location.origin}/?store={overview.shop.slug}
                </div>
              </div>
            </div>
          )}

          {/* 14. STATS */}
          {section === 'stats' && overview && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <h2 className="font-display text-base font-bold mb-4">Volume de pages imprimées</h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.series.length ? overview.series : [{ date: 'Aujourd’hui', pages: 0, orders: 0, revenueDa: 0 }]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="pages" fill="#0D9488" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* 15. NOTIFICATIONS */}
          {section === 'notifications' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Aucune notification.</div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'opacity-60' : ''}`}>
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold">{n.title}</div>
                      <div className="text-xs text-slate-500">{n.message}</div>
                    </div>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
                          loadNotifs();
                        }}
                        className="text-xs text-blue-600 font-medium whitespace-nowrap"
                      >
                        Marquer lue
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* 16. SETTINGS */}
          {section === 'settings' && (
            <form onSubmit={handleSaveSettings} className="max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <h2 className="font-display text-base font-bold">Informations du commerce</h2>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Nom</label>
                <input value={shopForm.name} onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Adresse</label>
                <input value={shopForm.address} onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Téléphone</label>
                  <input value={shopForm.phone} onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Horaires</label>
                  <input value={shopForm.hours} onChange={(e) => setShopForm({ ...shopForm, hours: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm" />
                </div>
              </div>
              <div className="space-y-3 pt-1">
                <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" className="mt-1" checked={shopForm.isOpenNow} onChange={(e) => setShopForm({ ...shopForm, isOpenNow: e.target.checked })} />
                  <span>Commerce actuellement ouvert (visible sur QR Print Maps)</span>
                </label>
                <label className="flex items-start gap-2.5 text-sm cursor-pointer rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30 p-3">
                  <input type="checkbox" className="mt-1" checked={shopForm.autoPrint} onChange={(e) => setShopForm({ ...shopForm, autoPrint: e.target.checked })} />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">Mode libre-service (impression automatique)</strong>
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      Les commandes payées par <strong>crédits QR Print (portefeuille)</strong> partent automatiquement vers QR Print Bridge sans validation. Les paiements <strong>au comptoir</strong> restent toujours en attente.
                    </span>
                  </span>
                </label>
              </div>
              <div>
                <button type="submit" disabled={!can('settings.manage')} className="px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">
                  Enregistrer les modifications
                </button>
              </div>
            </form>
          )}

          {/* 17. SUBSCRIPTION */}
          {section === 'subscription' && overview && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {plans.map((p) => {
                const isCurrent = p.code === overview.shop.planCode;
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-6 ${isCurrent ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'}`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-display font-bold">{p.code}</span>
                      {isCurrent && <span className="text-xs font-semibold text-blue-600">Actuel</span>}
                    </div>
                    <div className="font-display text-2xl font-bold tabular-nums mt-2">{formatDa(p.monthlyPriceDa, lang)}/mois</div>
                    <p className="text-xs text-slate-500 mt-1">{formatDa(p.annualPriceDa, lang)}/an</p>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

const PricingRow: React.FC<{
  rule: PricingRule;
  canEdit: boolean;
  onSave: (rule: PricingRule, price: number) => void;
}> = ({ rule, canEdit, onSave }) => {
  const [val, setVal] = useState(String(rule.unitPriceDa));
  return (
    <tr>
      <td className="py-2.5 px-4 capitalize">{rule.serviceType}</td>
      <td className="py-2.5 px-4 font-mono">{rule.paperFormat}</td>
      <td className="py-2.5 px-4">{rule.colorMode === 'color' ? 'Couleur' : 'N&B'}</td>
      <td className="py-2.5 px-4">{rule.sidesMode === 'duplex' ? 'Recto verso' : 'Recto'}</td>
      <td className="py-2.5 px-4 text-end">
        <input
          type="number"
          min={0}
          disabled={!canEdit}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent text-end font-mono tabular-nums"
        />
      </td>
      <td className="py-2.5 px-4 text-end">
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => onSave(rule, Number(val))}
          className="px-3 py-1 rounded bg-blue-600 text-white font-medium disabled:opacity-40"
        >
          Sauver
        </button>
      </td>
    </tr>
  );
};
