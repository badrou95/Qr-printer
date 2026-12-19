import React, { useState } from 'react';
import { ArrowLeft, Building2, UserRound } from 'lucide-react';
import type { Plan, User } from '../types';
import { apiRequest, setAuthToken } from '../utils/api';
import { formatDa } from '../utils/pricing';
import { QrPrintLogo } from './QrPrintLogo';

interface AuthViewProps {
  mode: 'login' | 'register';
  defaultAccountType?: 'client' | 'merchant';
  defaultPlanCode?: string;
  plans: Plan[];
  onSuccess: (user: User) => void;
  onSwitchMode: (m: 'login' | 'register') => void;
  onBack: () => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Client (Nadia)', email: 'client@qrprint.dz', role: 'Client · 1 500 DA' },
  { label: 'Commerçant Alger', email: 'alger@qrprint.dz', role: 'Imprimerie Didouche' },
  { label: 'Commerçant Oran', email: 'oran@qrprint.dz', role: 'Oran Miramar' },
  { label: 'Employé (Opérateur)', email: 'operateur@qrprint.dz', role: 'Droits limités' },
  { label: 'Super Admin', email: 'admin@qrprint.dz', role: 'Plateforme globale' },
];

export const AuthView: React.FC<AuthViewProps> = ({
  mode,
  defaultAccountType = 'client',
  defaultPlanCode = 'BUSINESS',
  plans,
  onSuccess,
  onSwitchMode,
  onBack,
}) => {
  const [accountType, setAccountType] = useState<'client' | 'merchant'>(defaultAccountType);
  const [planCode, setPlanCode] = useState(defaultPlanCode);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    shopName: '',
    wilaya: 'Alger',
    city: '',
    address: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email: form.email, password: form.password }
          : { ...form, accountType, planCode };
      const res = await apiRequest<{ token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’authentification');
    } finally {
      setBusy(false);
    }
  };

  const quickFillDemo = (email: string) => {
    setForm((prev) => ({ ...prev, email, password: 'QrPrint2026!' }));
    setError('');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center py-10 px-4">
      <div className="max-w-lg w-full mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à l’accueil
          </button>
          <QrPrintLogo size={28} />
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {mode === 'login' ? 'Connexion à QR Print' : 'Créer un compte QR Print'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {mode === 'login'
              ? 'Accédez à votre espace client, commerçant ou Super Admin.'
              : 'Choisissez votre profil pour commencer.'}
          </p>

          {mode === 'register' && (
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mt-5">
              <button
                type="button"
                onClick={() => setAccountType('client')}
                className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors ${
                  accountType === 'client'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <UserRound className="w-4 h-4" />
                Client
              </button>
              <button
                type="button"
                onClick={() => setAccountType('merchant')}
                className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-medium transition-colors ${
                  accountType === 'merchant'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Building2 className="w-4 h-4" />
                Commerçant
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom complet</label>
                  <input
                    required
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Téléphone</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="0550 00 00 00"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Adresse e-mail</label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="vous@exemple.dz"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mot de passe</label>
              <input
                required
                type="password"
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {mode === 'register' && accountType === 'merchant' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom du commerce</label>
                  <input
                    required
                    type="text"
                    value={form.shopName}
                    onChange={(e) => setForm({ ...form, shopName: e.target.value })}
                    placeholder="Imprimerie du Centre"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Wilaya</label>
                    <input
                      required
                      type="text"
                      value={form.wilaya}
                      onChange={(e) => setForm({ ...form, wilaya: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Formule</label>
                    <select
                      value={planCode}
                      onChange={(e) => setPlanCode(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.code}>
                          {p.code} — {formatDa(p.monthlyPriceDa)}/mois
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Adresse</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Rue, quartier..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            {error && (
              <p className="text-sm text-red-600 dark:text-red-400 font-medium">{error}</p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {busy
                ? 'Vérification...'
                : mode === 'login'
                  ? 'Se connecter'
                  : 'Créer mon compte'}
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            {mode === 'login' ? (
              <>
                Pas encore inscrit ?{' '}
                <button type="button" onClick={() => onSwitchMode('register')} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">
                  Créer un compte
                </button>
              </>
            ) : (
              <>
                Déjà inscrit ?{' '}
                <button type="button" onClick={() => onSwitchMode('login')} className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">
                  Se connecter
                </button>
              </>
            )}
          </p>
        </div>

        {/* Seeded Test Accounts Helper for Instant Role Verification */}
        {mode === 'login' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Comptes de test configurés (mot de passe : <span className="font-mono">QrPrint2026!</span>)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => quickFillDemo(acc.email)}
                  className="text-start px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{acc.label}</div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">{acc.email}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
