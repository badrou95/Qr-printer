import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Globe,
  MapPin,
  Moon,
  Printer,
  QrCode,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sun,
  Wallet,
} from 'lucide-react';
import type { Language, Plan, ThemeMode, User } from '../types';
import { formatDa } from '../utils/pricing';
import { UI_COPY } from '../utils/i18n';
import { apiRequest } from '../utils/api';
import { QrPrintLogo } from './QrPrintLogo';
import { BridgeArchitecturePanel } from './BridgeArchitecturePanel';

interface PublicSiteProps {
  plans: Plan[];
  lang: Language;
  theme: ThemeMode;
  user: User | null;
  onChangeLang: (l: Language) => void;
  onToggleTheme: () => void;
  onNavigate: (view: 'maps' | 'client' | 'business' | 'admin' | 'login' | 'register', extra?: { planCode?: string; accountType?: 'client' | 'merchant' }) => void;
  onLogout: () => void;
}

const FAQS = [
  {
    q: 'Faut-il installer une application pour imprimer un document ?',
    a: 'Non. Le client scanne simplement le QR code du commerce depuis l’appareil photo de son téléphone ou sélectionne un point d’impression sur QR Print Maps.',
  },
  {
    q: 'Comment sont calculés les prix d’impression ?',
    a: 'Chaque commerçant configure ses propres tarifs (format, couleur, recto/recto verso). Le prix affiché au client est recalculé et validé côté serveur avant la confirmation de la commande.',
  },
  {
    q: 'Comment fonctionne la commission QR Print Credit ?',
    a: 'Lorsqu’un commerçant vend une recharge (500, 1 000 ou 2 000 DA), son stock est débité de 90 %, le portefeuille client est crédité de 100 % et la commission de 10 % est enregistrée dans une transaction atomique.',
  },
  {
    q: 'Comment le commerce connecte-t-il ses imprimantes ?',
    a: 'Grâce au démon local QR Print Bridge (USB/CUPS/WinSpool et réseau IPP/9100/eSCL/SANE), associé par un code unique à validité limitée.',
  },
];

export const PublicSite: React.FC<PublicSiteProps> = ({
  plans,
  lang,
  theme,
  user,
  onChangeLang,
  onToggleTheme,
  onNavigate,
  onLogout,
}) => {
  const t = UI_COPY[lang];
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contact, setContact] = useState({ name: '', email: '', phone: '', subject: '', message: '' });
  const [contactState, setContactState] = useState<{ status: 'idle' | 'sending' | 'sent' | 'error'; msg?: string }>({ status: 'idle' });

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactState({ status: 'sending' });
    try {
      await apiRequest('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(contact),
      });
      setContactState({ status: 'sent', msg: 'Merci ! Votre message a bien été transmis à l’équipe QR Print.' });
      setContact({ name: '', email: '', phone: '', subject: '', message: '' });
    } catch (err) {
      setContactState({
        status: 'error',
        msg: err instanceof Error ? err.message : 'Échec de l’envoi du message',
      });
    }
  };

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const primaryWorkspaceAction = () => {
    if (!user) return onNavigate('register', { accountType: 'client' });
    if (user.role === 'super_admin') return onNavigate('admin');
    if (user.role === 'merchant' || user.role === 'employee') return onNavigate('business');
    return onNavigate('client');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md">
            <QrPrintLogo size={32} />
          </a>

          <nav aria-label="Navigation principale" className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button type="button" onClick={() => scrollTo('top')} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t.nav.home}
            </button>
            <button type="button" onClick={() => scrollTo('how-it-works')} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t.nav.howItWorks}
            </button>
            <button type="button" onClick={() => onNavigate('maps')} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t.nav.maps}
            </button>
            <button type="button" onClick={() => scrollTo('pricing')} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              {t.nav.pricing}
            </button>
            <button type="button" onClick={() => scrollTo('contact')} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0">
              Contact
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={primaryWorkspaceAction}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {user.role === 'super_admin'
                  ? t.nav.adminSpace
                  : user.role === 'merchant' || user.role === 'employee'
                    ? t.nav.businessSpace
                    : t.nav.clientSpace}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="hidden sm:inline-flex px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                >
                  {t.nav.login}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('register', { accountType: 'client' })}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  {t.nav.start}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="relative overflow-hidden bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-700 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-medium tracking-wide text-blue-100">
                Algérie · Impression QR · Photocopie · Numérisation · QR Print Bridge
              </p>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-tight leading-[1.08] [text-wrap:balance]">
                {t.hero.title}
              </h1>
              <p className="text-base sm:text-lg text-blue-100/95 leading-relaxed max-w-xl">
                {t.hero.subtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('maps')}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white text-blue-700 hover:bg-blue-50 font-semibold text-sm shadow-sm transition-all whitespace-nowrap shrink-0"
                >
                  <MapPin className="w-4 h-4" />
                  {t.hero.findPoint}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('register', { accountType: 'merchant' })}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-950/30 hover:bg-slate-950/45 border border-white/25 text-white font-semibold text-sm transition-all whitespace-nowrap shrink-0"
                >
                  {t.hero.becomePartner}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              <div className="pt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-blue-100/90">
                <button type="button" onClick={() => onNavigate('client')} className="underline underline-offset-4 hover:text-white">
                  Ouvrir l’espace client
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => onNavigate('login')} className="underline underline-offset-4 hover:text-white">
                  Espace commerçant &amp; Super Admin
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-white/20 shadow-2xl shadow-slate-950/30 bg-blue-900/40">
                <img
                  src="/src/assets/images/hero_qr_print_workflow_1797711462671.jpg"
                  alt="Parcours QR Print entre smartphone, cloud et imprimante multifonction"
                  className="w-full h-auto object-cover aspect-[16/9]"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Utility Ribbon: Language, Theme & Quick Portal Switch */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-900 dark:text-white">Plateforme unifiée</span>
            <span aria-hidden="true">·</span>
            <span>Tarifs validés côté serveur</span>
            <span aria-hidden="true">·</span>
            <span>Transactions atomiques QR Print Credit</span>
            <span aria-hidden="true">·</span>
            <span>Démon local QR Print Bridge</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <Globe className="w-3.5 h-3.5 text-slate-500 mx-1.5" />
              {(['fr', 'ar', 'en'] as Language[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onChangeLang(l)}
                  className={`px-2 py-1 rounded-md font-medium uppercase transition-colors ${
                    lang === l
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Basculer thème clair ou sombre"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? t.common.light : t.common.dark}</span>
            </button>
            {user && (
              <button
                type="button"
                onClick={onLogout}
                className="text-slate-500 hover:text-red-600 transition-colors font-medium"
              >
                {t.nav.logout}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 1. How It Works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 space-y-14">
        <div className="max-w-2xl">
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            {t.how.title}
          </h2>
          <p className="mt-3 text-slate-600 dark:text-slate-400 text-base leading-relaxed">
            {t.how.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {t.how.steps.map((step, idx) => {
            const Icon = [QrCode, Smartphone, Wallet, Printer][idx] || Printer;
            return (
              <div
                key={step.title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col gap-3"
              >
                <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {step.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {step.desc}
                </p>
              </div>
            );
          })}
        </div>

        {/* Bridge Architecture Explanation for Professionals */}
        <div className="pt-4">
          <div className="mb-6">
            <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {t.how.bridgeTitle}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              {t.how.bridgeDesc}
            </p>
          </div>
          <BridgeArchitecturePanel />
        </div>
      </section>

      {/* 2, 3, 4. Services Showcase (Print, Photocopy/Scan, Maps) */}
      <section className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
                <img
                  src="/src/assets/images/service_photocopy_id_1797711461931.jpg"
                  alt="Scanner de bureau et gabarits de photocopie de pièces d'identité"
                  className="w-full h-auto object-cover aspect-[4/3]"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
            <div className="lg:col-span-6 space-y-5">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Photocopie guidée et numérisation sécurisée
              </h2>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Un parcours étape par étape pour les cartes nationales (recto/verso recadrés sur la même feuille A4), passeports, permis et documents multiples. Les numérisations génèrent un lien sécurisé et un QR code temporaire.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-sm">
                <div className="flex items-start gap-2.5">
                  <ScanLine className="w-4 h-4 text-teal-600 mt-0.5 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300">PDF ou JPG, couleur ou niveaux de gris</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300">Stockage privé avec contrôle d’accès serveur</span>
                </div>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('client')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity"
                >
                  Tester le parcours client
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-5 order-2 lg:order-1">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Trouver un commerce près de soi avec QR Print Maps
              </h2>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Filtrez par service (impression, photocopie, scanner), format (A4, A3), couleur et ouverture actuelle. Chaque fiche affiche les horaires, coordonnées et tarifs réels enregistrés par le commerce.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('maps')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors"
                >
                  <MapPin className="w-4 h-4" />
                  Ouvrir QR Print Maps
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('register', { accountType: 'merchant' })}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition-colors"
                >
                  Référencer mon commerce
                </button>
              </div>
            </div>
            <div className="lg:col-span-6 order-1 lg:order-2">
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
                <img
                  src="/src/assets/images/merchant_print_shop_1797711462804.jpg"
                  alt="Commerce d'impression équipé de QR Print et imprimantes multifonctions"
                  className="w-full h-auto object-cover aspect-[4/3]"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5 & 6. Pricing (Fetched from DB!) */}
      <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
              {t.pricing.title}
            </h2>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              {t.pricing.subtitle}
            </p>
          </div>
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 self-start">
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                billing === 'monthly'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.pricing.monthly}
            </button>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                billing === 'annual'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.pricing.annual}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {plans.map((plan) => {
            const isPopular = plan.code === 'BUSINESS';
            const price = billing === 'monthly' ? plan.monthlyPriceDa : plan.annualPriceDa;
            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-7 flex flex-col border transition-colors ${
                  isPopular
                    ? 'border-blue-600 bg-white dark:bg-slate-900 ring-1 ring-blue-600/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {plan.code}
                  </h3>
                  {isPopular && (
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                      Recommandé
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatDa(price, lang)}
                  </span>
                  <span className="text-sm text-slate-500">
                    {billing === 'monthly' ? t.pricing.perMonth : t.pricing.perYear}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {plan.maxPrinters} imprimantes · {plan.maxStations} stations · {plan.maxEmployees} employés
                </p>

                <ul className="mt-6 space-y-3 text-sm text-slate-700 dark:text-slate-300 flex-1">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-teal-600 dark:text-teal-400 mt-0.5 shrink-0" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => onNavigate('register', { accountType: 'merchant', planCode: plan.code })}
                  className={`mt-8 w-full py-3 rounded-xl text-sm font-semibold transition-colors ${
                    isPopular
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white'
                  }`}
                >
                  {t.pricing.choose}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 7. FAQ & 8. Contact */}
      <section className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mb-6">
              Questions fréquentes
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full py-4 flex items-center justify-between gap-4 text-start text-sm font-semibold text-slate-900 dark:text-white hover:text-blue-600 transition-colors"
                    >
                      <span>{item.q}</span>
                      <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <p className="pb-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div id="contact" className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-6 sm:p-8">
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Contactez QR Print
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 mb-6">
                Déploiement multi-agences, partenariat ou support QR Print Bridge.
              </p>
              <form onSubmit={handleContactSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom complet</label>
                    <input
                      required
                      type="text"
                      value={contact.name}
                      onChange={(e) => setContact({ ...contact, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">E-mail</label>
                    <input
                      required
                      type="email"
                      value={contact.email}
                      onChange={(e) => setContact({ ...contact, email: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Téléphone</label>
                    <input
                      type="text"
                      value={contact.phone}
                      onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Sujet</label>
                    <input
                      type="text"
                      value={contact.subject}
                      onChange={(e) => setContact({ ...contact, subject: e.target.value })}
                      placeholder="Partenariat, Bridge, Support..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Message</label>
                  <textarea
                    required
                    rows={4}
                    value={contact.message}
                    onChange={(e) => setContact({ ...contact, message: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                {contactState.status === 'sent' && (
                  <p className="text-sm text-teal-700 dark:text-teal-400 font-medium">{contactState.msg}</p>
                )}
                {contactState.status === 'error' && (
                  <p className="text-sm text-red-600 dark:text-red-400 font-medium">{contactState.msg}</p>
                )}
                <button
                  type="submit"
                  disabled={contactState.status === 'sending'}
                  className="px-6 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                >
                  {contactState.status === 'sending' ? 'Envoi...' : 'Envoyer le message'}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* 9. Legal Footer */}
      <footer className="bg-slate-900 text-slate-300 py-12 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row justify-between gap-8 text-sm">
          <div className="space-y-3 max-w-sm">
            <QrPrintLogo size={28} darkSurface />
            <p className="text-slate-400 text-xs leading-relaxed">
              Infrastructure logicielle d’impression par QR code, photocopie, numérisation, portefeuille de crédits et passerelle matérielle locale QR Print Bridge.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-white">Plateforme</div>
              <button type="button" onClick={() => scrollTo('how-it-works')} className="block hover:text-white">Comment ça marche</button>
              <button type="button" onClick={() => onNavigate('maps')} className="block hover:text-white">QR Print Maps</button>
              <button type="button" onClick={() => scrollTo('pricing')} className="block hover:text-white">Tarifs</button>
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-white">Espaces</div>
              <button type="button" onClick={() => onNavigate('client')} className="block hover:text-white">Espace client</button>
              <button type="button" onClick={() => onNavigate('login')} className="block hover:text-white">QR Print Business</button>
              <button type="button" onClick={() => onNavigate('login')} className="block hover:text-white">Super Admin</button>
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-white">Mentions</div>
              <p className="text-slate-400">Conditions d’utilisation</p>
              <p className="text-slate-400">Confidentialité des fichiers</p>
              <p className="text-slate-500 pt-2">© 2026 QR Print</p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
