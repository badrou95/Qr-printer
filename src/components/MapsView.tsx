import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Filter,
  MapPin,
  Phone,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type { Language, Shop } from '../types';
import { formatDa, haversineKm } from '../utils/pricing';
import { UI_COPY } from '../utils/i18n';
import { QrPrintLogo } from './QrPrintLogo';

interface MapsViewProps {
  shops: Shop[];
  lang: Language;
  onSelectShop: (shop: Shop) => void;
  onBack: () => void;
}

// Reference center (Algiers) for deterministic distance calculation when GPS isn't granted
const DEFAULT_LAT = 36.7538;
const DEFAULT_LNG = 3.0588;

// Bounding box for Northern Algeria vector map projection
const MAP_BOUNDS = { minLng: -2.6, maxLng: 10.2, minLat: 34.2, maxLat: 37.6 };

function projectCoords(lat: number, lng: number, w = 800, h = 480) {
  const x = ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * w;
  const y = ((MAP_BOUNDS.maxLat - lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat)) * h;
  return { x: Math.max(48, Math.min(w - 76, x)), y: Math.max(40, Math.min(h - 36, y)) };
}

export const MapsView: React.FC<MapsViewProps> = ({ shops, lang, onSelectShop, onBack }) => {
  const t = UI_COPY[lang];
  const [query, setQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'print' | 'photocopy' | 'scan'>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | 'A4' | 'A3'>('all');
  const [colorOnly, setColorOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showMobileList, setShowMobileList] = useState(false);
  const [zoom, setZoom] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shops
      .map((s) => ({
        ...s,
        distanceKm: haversineKm(DEFAULT_LAT, DEFAULT_LNG, s.lat, s.lng),
      }))
      .filter((s) => {
        if (q) {
          const hay = `${s.name} ${s.wilaya} ${s.city} ${s.address}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (serviceFilter !== 'all' && !s.services.includes(serviceFilter)) return false;
        if (openOnly && !s.isOpenNow) return false;
        if (colorOnly && !(s.pricingRules || []).some((r) => r.active && r.colorMode === 'color')) return false;
        if (formatFilter !== 'all' && !(s.pricingRules || []).some((r) => r.active && r.paperFormat === formatFilter)) return false;
        return true;
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [shops, query, serviceFilter, formatFilter, colorOnly, openOnly]);

  const selectedShop = filtered.find((s) => s.id === selectedId) || filtered[0] || null;

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden">
      {/* Header */}
      <header className="h-14 shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between gap-4 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Retour"
            className="p-2 -ms-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <QrPrintLogo size={26} />
          <span className="hidden sm:inline text-xs font-medium text-slate-400">·</span>
          <span className="hidden sm:inline text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
            QR Print Maps
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowMobileList(!showMobileList)}
          className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
        >
          <Filter className="w-3.5 h-3.5" />
          Liste ({filtered.length})
        </button>
      </header>

      {/* Main Split View */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Lateral Search & List Panel */}
        <aside
          className={`${
            showMobileList ? 'flex' : 'hidden'
          } lg:flex flex-col w-full lg:w-[400px] xl:w-[430px] shrink-0 bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 z-10 absolute lg:static inset-0`}
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.maps.searchPlaceholder}
                className="w-full ps-9 pe-8 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Effacer recherche"
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs">
              {(['all', 'print', 'photocopy', 'scan'] as const).map((svc) => (
                <button
                  key={svc}
                  type="button"
                  onClick={() => setServiceFilter(svc)}
                  className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                    serviceFilter === svc
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {svc === 'all' ? t.maps.allServices : svc === 'print' ? 'Impression' : svc === 'photocopy' ? 'Photocopie' : 'Scanner'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(e) => setOpenOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                {t.maps.openNow}
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={colorOnly}
                  onChange={(e) => setColorOnly(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Couleur
              </label>
              <select
                aria-label="Format papier"
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value as 'all' | 'A4' | 'A3')}
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
              >
                <option value="all">Tous formats</option>
                <option value="A4">A4</option>
                <option value="A3">A3</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t.maps.noResults}</div>
            ) : (
              filtered.map((shop) => {
                const isSelected = selectedShop?.id === shop.id;
                const a4Bw = (shop.pricingRules || []).find(
                  (r) => r.active && r.serviceType === 'print' && r.paperFormat === 'A4' && r.colorMode === 'bw' && r.sidesMode === 'simplex'
                );
                return (
                  <button
                    key={shop.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(shop.id);
                      setShowMobileList(false);
                    }}
                    className={`w-full text-start p-4 transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {shop.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {shop.wilaya} · {shop.distanceKm} km
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap ${
                          shop.isOpenNow
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {shop.isOpenNow ? 'Ouvert' : 'Fermé'}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span>{shop.services.map((s) => (s === 'print' ? 'Impression' : s === 'photocopy' ? 'Copie' : 'Scan')).join(' · ')}</span>
                      {a4Bw && (
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                          A4 N&B {formatDa(a4Bw.unitPriceDa, lang)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Interactive Algeria Vector Map + Detail Drawer */}
        <main className="flex-1 relative bg-slate-100 dark:bg-slate-950 overflow-hidden flex flex-col">
          <div className="absolute top-4 end-4 z-10 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.2) * 10) / 10))}
              aria-label="Zoom avant"
              className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 shadow-sm hover:bg-slate-50"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.2) * 10) / 10))}
              aria-label="Zoom arrière"
              className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 shadow-sm hover:bg-slate-50"
            >
              −
            </button>
          </div>

          <div className="flex-1 relative overflow-hidden flex items-center justify-center bg-sky-100/80 dark:bg-slate-900">
            <svg
              viewBox="0 0 800 480"
              preserveAspectRatio="xMidYMid slice"
              className="w-full h-full transition-transform duration-200"
              style={{ transform: `scale(${zoom})` }}
              role="img"
              aria-label="Carte des points d'impression QR Print en Algérie"
            >
              {/* Mediterranean Sea */}
              <rect x="-200" y="-200" width="1200" height="880" className="fill-sky-100/80 dark:fill-slate-900" />
              {/* Northern Algeria stylized landmass */}
              <path
                d="M -200 320 L 0 280 Q 60 265 110 250 Q 175 235 235 190 Q 305 145 385 115 Q 465 95 545 108 Q 625 90 715 72 L 1000 45 L 1000 680 L -200 680 Z"
                className="fill-slate-50 dark:fill-slate-800/80 stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="2"
              />
              {/* Major Road Corridors (East-West Highway) */}
              <path
                d="M 30 315 Q 150 285 280 230 Q 395 165 520 190 Q 645 200 760 150"
                fill="none"
                className="stroke-blue-200 dark:stroke-blue-900/60"
                strokeWidth="3"
                strokeDasharray="6 6"
              />
              <text x="380" y="55" textAnchor="middle" className="fill-sky-700/60 dark:fill-slate-500 text-xs font-medium tracking-widest uppercase">
                Mer Méditerranée
              </text>

              {/* Coordinate Grid */}
              {[160, 320, 480, 640].map((gx) => (
                <line key={gx} x1={gx} y1="0" x2={gx} y2="480" className="stroke-slate-200/50 dark:stroke-slate-700/30" strokeWidth="1" />
              ))}
              {[120, 240, 360].map((gy) => (
                <line key={gy} x1="0" y1={gy} x2="800" y2={gy} className="stroke-slate-200/50 dark:stroke-slate-700/30" strokeWidth="1" />
              ))}

              {/* Real Shop Markers */}
              {filtered.map((shop) => {
                const { x, y } = projectCoords(shop.lat, shop.lng);
                const active = selectedShop?.id === shop.id;
                return (
                  <g
                    key={shop.id}
                    transform={`translate(${x}, ${y})`}
                    className="cursor-pointer"
                    onClick={() => setSelectedId(shop.id)}
                  >
                    <circle
                      r={active ? 18 : 11}
                      className={active ? 'fill-blue-600/20' : 'fill-transparent'}
                    />
                    <circle
                      r={active ? 10 : 7.5}
                      fill={shop.isOpenNow ? '#2563EB' : '#64748B'}
                      stroke="white"
                      strokeWidth={active ? 3 : 2}
                    />
                    <text
                      y={-14}
                      textAnchor="middle"
                      className="fill-slate-800 dark:fill-slate-100 text-[11px] font-semibold pointer-events-none"
                    >
                      {shop.wilaya}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Selected Shop Floating Sheet */}
          {selectedShop && (
            <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-lg">
              <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
                      {selectedShop.name}
                    </h3>
                    <span className="text-xs font-mono text-slate-500">{selectedShop.code}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" /> {selectedShop.address} ({selectedShop.distanceKm} km)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> {selectedShop.hours}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" /> {selectedShop.phone}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1 text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Printer className="w-3.5 h-3.5" />
                      {selectedShop.printerOnlineCount > 0
                        ? `${selectedShop.printerOnlineCount} imprimante(s) en ligne`
                        : 'Disponibilité imprimante non signalée par Bridge'}
                    </span>
                    {selectedShop.pricingRules && (
                      <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                        {selectedShop.pricingRules
                          .filter((r) => r.active && r.serviceType === 'print' && r.paperFormat === 'A4' && r.sidesMode === 'simplex')
                          .map((r) => `${r.colorMode === 'color' ? 'Couleur' : 'N&B'} ${formatDa(r.unitPriceDa, lang)}`)
                          .join(' · ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${selectedShop.lat},${selectedShop.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {t.maps.directions}
                  </a>
                  <button
                    type="button"
                    onClick={() => onSelectShop(selectedShop)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    {t.maps.orderHere}
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
