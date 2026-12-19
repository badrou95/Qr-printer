import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  Cable,
  Coins,
  CreditCard,
  Download,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type {
  AppNotification,
  AuditLog,
  BridgeDevice,
  BridgeStation,
  Language,
  Plan,
  ProcurementRequest,
  Shop,
  ThemeMode,
  User,
  WalletTransaction,
} from '../types';
import { apiRequest } from '../utils/api';
import { formatDa } from '../utils/pricing';
import { STATUS_LABELS, TX_LABELS } from '../utils/i18n';
import { BridgeArchitecturePanel } from './BridgeArchitecturePanel';
import { QrPrintLogo } from './QrPrintLogo';

interface SuperAdminDashboardProps {
  user: User;
  plans: Plan[];
  lang: Language;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onRefreshPlans: () => void;
  onLogout: () => void;
  onBackPublic: () => void;
}

type AdminSection =
  | 'overview'
  | 'shops'
  | 'users'
  | 'plans'
  | 'procurements'
  | 'transactions'
  | 'bridge'
  | 'notifications'
  | 'audit';

const ADMIN_NAV: Array<{ id: AdminSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Vue générale', icon: LayoutDashboard },
  { id: 'shops', label: 'Commerces', icon: Building2 },
  { id: 'users', label: 'Utilisateurs', icon: Users },
  { id: 'plans', label: 'Plans & Abonnements', icon: CreditCard },
  { id: 'procurements', label: 'Approvisionnements', icon: FileCheck2 },
  { id: 'transactions', label: 'Transactions & Commissions', icon: Coins },
  { id: 'bridge', label: 'Bridge & Stations', icon: Cable },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'audit', label: 'Journaux d’audit', icon: ShieldCheck },
];

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  user,
  plans,
  lang,
  theme,
  onToggleTheme,
  onRefreshPlans,
  onLogout,
  onBackPublic,
}) => {
  const st = STATUS_LABELS[lang];
  const txLabels = TX_LABELS[lang];
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [overview, setOverview] = useState<{ kpis: Record<string, number>; shops: Shop[] } | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [procurements, setProcurements] = useState<ProcurementRequest[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [bridge, setBridge] = useState<{ stations: BridgeStation[]; devices: BridgeDevice[] }>({
    stations: [],
    devices: [],
  });
  const [notifs, setNotifs] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadAll = () => {
    apiRequest<{ kpis: Record<string, number>; shops: Shop[] }>('/api/admin/overview').then(setOverview).catch(() => {});
    apiRequest<ProcurementRequest[]>('/api/admin/procurements').then(setProcurements).catch(() => {});
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (section === 'users') apiRequest<User[]>('/api/admin/users').then(setUsers).catch(() => {});
    if (section === 'procurements') apiRequest<ProcurementRequest[]>('/api/admin/procurements').then(setProcurements).catch(() => {});
    if (section === 'transactions') apiRequest<WalletTransaction[]>('/api/admin/transactions').then(setTransactions).catch(() => {});
    if (section === 'bridge') apiRequest<typeof bridge>('/api/admin/bridge').then(setBridge).catch(() => {});
    if (section === 'notifications') apiRequest<AppNotification[]>('/api/notifications').then(setNotifs).catch(() => {});
    if (section === 'audit') apiRequest<AuditLog[]>('/api/admin/audit-logs').then(setAuditLogs).catch(() => {});
  }, [section]);

  const handleReviewProcurement = async (id: string, status: 'verifying' | 'approved' | 'rejected') => {
    try {
      await apiRequest(`/api/admin/procurements/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ status, reviewNote: `Action ${status} effectuée par ${user.name}` }),
      });
      notify(`Demande passée au statut : ${st[status] || status}`);
      loadAll();
      apiRequest<ProcurementRequest[]>('/api/admin/procurements').then(setProcurements).catch(() => {});
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur revue');
    }
  };

  const handleToggleShopStatus = async (shop: Shop, nextStatus: 'active' | 'suspended') => {
    try {
      await apiRequest(`/api/admin/shops/${shop.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      notify(`${shop.name} → ${st[nextStatus] || nextStatus}`);
      loadAll();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur statut commerce');
    }
  };

  const exportTransactionsCsv = () => {
    const header = 'reference,type,direction,amount_da,balance_after_da,note,created_at\n';
    const rows = transactions
      .map((t) => `${t.reference},${t.type},${t.direction},${t.amountDa},${t.balanceAfterDa},"${t.note.replace(/"/g, '""')}",${t.createdAt}`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qrprint-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <aside
        className={`${
          mobileMenu ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } fixed lg:sticky top-0 start-0 z-40 h-screen w-64 shrink-0 bg-slate-950 text-slate-300 flex flex-col border-e border-slate-800 transition-transform duration-200`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <button type="button" onClick={onBackPublic}>
            <QrPrintLogo size={26} darkSurface />
          </button>
          <button type="button" onClick={() => setMobileMenu(false)} className="lg:hidden text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-4 py-3 border-b border-slate-800 text-xs">
          <div className="font-semibold text-teal-400">Super Administration</div>
          <div className="text-slate-400 truncate mt-0.5">{user.email}</div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {ADMIN_NAV.map((item) => {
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
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                  active ? 'bg-teal-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setMobileMenu(true)} className="lg:hidden p-2 -ms-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg font-bold truncate">
              {ADMIN_NAV.find((n) => n.id === section)?.label}
            </h1>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Changer de thème"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        {toast && (
          <div className="mx-4 sm:mx-6 mt-4 px-4 py-2.5 rounded-lg text-sm font-medium bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300">
            {toast}
          </div>
        )}

        <main className="p-4 sm:p-6 space-y-6 max-w-7xl w-full mx-auto">
          {section === 'overview' && overview && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Commerces actifs', value: String(overview.kpis.activeShops), sub: `${overview.kpis.suspendedShops} suspendu(s)` },
                  { label: 'Revenus abonnements / mois', value: formatDa(overview.kpis.subscriptionRevenueDa, lang), sub: `${overview.kpis.activeSubscriptions} abonnements actifs` },
                  { label: 'Crédits distribués', value: formatDa(overview.kpis.creditsDistributedDa, lang), sub: `Commissions : ${formatDa(overview.kpis.commissionsTotalDa, lang)}` },
                  { label: 'Demandes en attente', value: String(overview.kpis.pendingProcurements), sub: `${overview.kpis.stationsOnline} station(s) Bridge en ligne` },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs text-slate-500">{k.label}</div>
                    <div className="font-display text-2xl font-bold tabular-nums mt-2">{k.value}</div>
                    <div className="text-xs text-slate-500 mt-1 tabular-nums">{k.sub}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-sm font-bold">File d’approvisionnement en attente</h2>
                  <button type="button" onClick={() => setSection('procurements')} className="text-xs text-blue-600 font-medium">
                    Tout voir
                  </button>
                </div>
                {procurements.filter((p) => p.status === 'pending').length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Aucune demande en attente de validation.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {procurements
                      .filter((p) => p.status === 'pending')
                      .map((p) => (
                        <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="font-semibold">{p.merchantName} · <span className="font-mono">{p.reference}</span></div>
                            <div className="text-slate-500">{formatDa(p.amountDa, lang)} · {p.paymentMethod} ({p.paymentReference})</div>
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => handleReviewProcurement(p.id, 'approved')} className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold">
                              Valider
                            </button>
                            <button type="button" onClick={() => handleReviewProcurement(p.id, 'rejected')} className="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 font-semibold">
                              Refuser
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </>
          )}

          {section === 'shops' && overview && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4 text-start">Code</th>
                    <th className="py-3 px-4 text-start">Commerce</th>
                    <th className="py-3 px-4 text-start">Wilaya</th>
                    <th className="py-3 px-4 text-start">Plan</th>
                    <th className="py-3 px-4 text-end">Stock crédit</th>
                    <th className="py-3 px-4 text-start">Statut</th>
                    <th className="py-3 px-4 text-end">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.shops.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-mono">{s.code}</td>
                      <td className="py-3 px-4 font-semibold">{s.name}</td>
                      <td className="py-3 px-4">{s.wilaya}</td>
                      <td className="py-3 px-4 font-mono">{s.planCode}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{formatDa(s.creditStockDa, lang)}</td>
                      <td className="py-3 px-4">{st[s.status] || s.status}</td>
                      <td className="py-3 px-4 text-end">
                        <button
                          type="button"
                          onClick={() => handleToggleShopStatus(s, s.status === 'active' ? 'suspended' : 'active')}
                          className={`px-2.5 py-1 rounded font-medium ${s.status === 'active' ? 'text-red-600 border border-red-200' : 'text-teal-700 border border-teal-200'}`}
                        >
                          {s.status === 'active' ? 'Suspendre' : 'Réactiver'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'users' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 text-start">Nom</th>
                    <th className="py-3 px-4 text-start">E-mail</th>
                    <th className="py-3 px-4 text-start">Rôle</th>
                    <th className="py-3 px-4 text-end">Solde portefeuille</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-4 font-medium">{u.name}</td>
                      <td className="py-3 px-4 font-mono text-slate-500">{u.email}</td>
                      <td className="py-3 px-4 font-mono">{u.role}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{formatDa(u.walletBalance, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {plans.map((p) => (
                <PlanEditorCard
                  key={p.id}
                  plan={p}
                  onSaved={() => {
                    notify(`Plan ${p.code} mis à jour.`);
                    onRefreshPlans();
                  }}
                />
              ))}
            </div>
          )}

          {section === 'procurements' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 text-start">Référence</th>
                    <th className="py-3 px-4 text-start">Commerce</th>
                    <th className="py-3 px-4 text-end">Montant</th>
                    <th className="py-3 px-4 text-start">Paiement</th>
                    <th className="py-3 px-4 text-start">Statut</th>
                    <th className="py-3 px-4 text-end">Revue atomique</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {procurements.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono">{p.reference}</td>
                      <td className="py-3 px-4 font-medium">{p.merchantName}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums">{formatDa(p.amountDa, lang)}</td>
                      <td className="py-3 px-4 font-mono">{p.paymentMethod} · {p.paymentReference}</td>
                      <td className="py-3 px-4">{st[p.status] || p.status}</td>
                      <td className="py-3 px-4 text-end">
                        {['pending', 'verifying'].includes(p.status) && (
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => handleReviewProcurement(p.id, 'approved')} className="px-2.5 py-1 rounded bg-teal-600 text-white font-medium">
                              Valider
                            </button>
                            <button type="button" onClick={() => handleReviewProcurement(p.id, 'rejected')} className="px-2.5 py-1 rounded border border-red-300 text-red-600 font-medium">
                              Refuser
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'transactions' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button type="button" onClick={exportTransactionsCsv} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Download className="w-3.5 h-3.5" />
                  Exporter CSV
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                    <tr>
                      <th className="py-3 px-4 text-start">Référence</th>
                      <th className="py-3 px-4 text-start">Commerce / Utilisateur</th>
                      <th className="py-3 px-4 text-start">Type</th>
                      <th className="py-3 px-4 text-end">Montant</th>
                      <th className="py-3 px-4 text-end">Solde après</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {transactions.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-4 font-mono">{t.reference}</td>
                        <td className="py-2.5 px-4">{t.merchantName || t.userName || '—'}</td>
                        <td className="py-2.5 px-4">{txLabels[t.type] || t.type}</td>
                        <td className={`py-2.5 px-4 text-end font-mono font-semibold tabular-nums ${t.direction === 'credit' ? 'text-teal-600' : 'text-red-600'}`}>
                          {t.direction === 'credit' ? '+' : '−'}{formatDa(t.amountDa, lang)}
                        </td>
                        <td className="py-2.5 px-4 text-end font-mono tabular-nums">{formatDa(t.balanceAfterDa, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'bridge' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <h2 className="font-display text-sm font-bold flex items-center gap-2 mb-3">
                  <Activity className="w-4 h-4 text-teal-600" />
                  Stations QR Print Bridge enregistrées ({bridge.stations.length})
                </h2>
                {bridge.stations.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucune station locale n’est encore associée à la plateforme.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {bridge.stations.map((stn) => (
                      <div key={stn.id} className="py-2.5 flex justify-between">
                        <span className="font-semibold">{stn.name} ({stn.merchantName})</span>
                        <span className="font-mono">{stn.status} · {stn.hostname}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <BridgeArchitecturePanel />
            </div>
          )}

          {section === 'notifications' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {notifs.map((n) => (
                <div key={n.id} className="p-4 text-xs">
                  <div className="font-semibold">{n.title}</div>
                  <div className="text-slate-500 mt-0.5">{n.message}</div>
                </div>
              ))}
            </div>
          )}

          {section === 'audit' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500">
                  <tr>
                    <th className="py-3 px-4 text-start">Date</th>
                    <th className="py-3 px-4 text-start">Acteur</th>
                    <th className="py-3 px-4 text-start">Action</th>
                    <th className="py-3 px-4 text-start">Détails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="py-2.5 px-4">{a.actorName} ({a.actorRole})</td>
                      <td className="py-2.5 px-4 font-mono text-blue-600 dark:text-blue-400">{a.action}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{a.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

const PlanEditorCard: React.FC<{ plan: Plan; onSaved: () => void }> = ({ plan, onSaved }) => {
  const [monthly, setMonthly] = useState(String(plan.monthlyPriceDa));
  const [annual, setAnnual] = useState(String(plan.annualPriceDa));

  const save = async () => {
    await apiRequest(`/api/admin/plans/${plan.id}`, {
      method: 'PUT',
      body: JSON.stringify({ monthlyPriceDa: Number(monthly), annualPriceDa: Number(annual) }),
    });
    onSaved();
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
      <div className="font-display text-lg font-bold">{plan.code}</div>
      <div>
        <label className="block text-xs text-slate-500 mb-1">Prix mensuel (DA)</label>
        <input type="number" value={monthly} onChange={(e) => setMonthly(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-sm" />
      </div>
      <div>
        <label className="block text-xs text-slate-500 mb-1">Prix annuel (DA)</label>
        <input type="number" value={annual} onChange={(e) => setAnnual(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent font-mono text-sm" />
      </div>
      <button type="button" onClick={save} className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold">
        Enregistrer le tarif
      </button>
    </div>
  );
};
