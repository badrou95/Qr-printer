import { useEffect, useState } from 'react';
import type { Language, Plan, Shop, ThemeMode, User } from './types';
import { apiRequest, setAuthToken } from './utils/api';
import { PublicSite } from './components/PublicSite';
import { MapsView } from './components/MapsView';
import { ClientPortal } from './components/ClientPortal';
import { AuthView } from './components/AuthView';
import { BusinessDashboard } from './components/BusinessDashboard';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';

type AppView = 'public' | 'maps' | 'client' | 'login' | 'register' | 'business' | 'admin';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('qrprint_lang');
    return saved === 'ar' || saved === 'en' ? saved : 'fr';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('qrprint_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [view, setView] = useState<AppView>('public');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShop, setSelectedShop] = useState<Shop | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authDefaults, setAuthDefaults] = useState<{
    accountType?: 'client' | 'merchant';
    planCode?: string;
  }>({});

  // Sync HTML language, RTL direction, and dark theme class
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('qrprint_lang', lang);
  }, [lang]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('qrprint_theme', theme);
  }, [theme]);

  const loadPlans = () => {
    apiRequest<Plan[]>('/api/public/plans')
      .then(setPlans)
      .catch(() => {});
  };

  const loadShops = () => {
    apiRequest<Shop[]>('/api/public/shops')
      .then((list) => {
        setShops(list);
        const params = new URLSearchParams(window.location.search);
        const storeParam = params.get('store');
        if (storeParam) {
          const matched = list.find((s) => s.slug === storeParam || s.id === storeParam || s.code === storeParam.toUpperCase());
          if (matched) {
            setSelectedShop(matched);
            setView('client');
            return;
          }
        }
        if (!selectedShop && list.length > 0) {
          setSelectedShop(list[0]);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadPlans();
    loadShops();
  }, []);

  const refreshUser = () => {
    apiRequest<{ user: User }>('/api/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => {});
  };

  const handleAuthSuccess = (loggedUser: User) => {
    setUser(loggedUser);
    if (loggedUser.role === 'super_admin') {
      setView('admin');
    } else if (loggedUser.role === 'merchant' || loggedUser.role === 'employee') {
      setView('business');
    } else {
      setView('client');
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setView('public');
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const handleNavigate = (
    target: 'maps' | 'client' | 'business' | 'admin' | 'login' | 'register',
    extra?: { planCode?: string; accountType?: 'client' | 'merchant' }
  ) => {
    if (extra) setAuthDefaults(extra);
    if (target === 'client' && !selectedShop && shops.length > 0) {
      setSelectedShop(shops[0]);
    }
    setView(target);
  };

  if (view === 'login' || view === 'register') {
    return (
      <AuthView
        mode={view}
        defaultAccountType={authDefaults.accountType}
        defaultPlanCode={authDefaults.planCode}
        plans={plans}
        onSuccess={handleAuthSuccess}
        onSwitchMode={(m) => setView(m)}
        onBack={() => setView('public')}
      />
    );
  }

  if (view === 'maps') {
    return (
      <MapsView
        shops={shops}
        lang={lang}
        onSelectShop={(shop) => {
          setSelectedShop(shop);
          setView('client');
        }}
        onBack={() => setView('public')}
      />
    );
  }

  if (view === 'client') {
    return (
      <ClientPortal
        user={user}
        shop={selectedShop || shops[0] || null}
        lang={lang}
        onChangeShop={() => setView('maps')}
        onRequestAuth={() => setView('login')}
        onBackHome={() => setView('public')}
        onUserRefresh={refreshUser}
      />
    );
  }

  if (view === 'business' && user && (user.role === 'merchant' || user.role === 'employee' || user.role === 'super_admin')) {
    return (
      <BusinessDashboard
        user={user}
        plans={plans}
        lang={lang}
        theme={theme}
        onToggleTheme={toggleTheme}
        onChangeLang={setLang}
        onLogout={handleLogout}
        onBackPublic={() => setView('public')}
      />
    );
  }

  if (view === 'admin' && user && user.role === 'super_admin') {
    return (
      <SuperAdminDashboard
        user={user}
        plans={plans}
        lang={lang}
        theme={theme}
        onToggleTheme={toggleTheme}
        onRefreshPlans={loadPlans}
        onLogout={handleLogout}
        onBackPublic={() => setView('public')}
      />
    );
  }

  return (
    <PublicSite
      plans={plans}
      lang={lang}
      theme={theme}
      user={user}
      onChangeLang={setLang}
      onToggleTheme={toggleTheme}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
    />
  );
}
