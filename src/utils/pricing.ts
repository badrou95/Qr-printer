import type {
  ColorMode,
  PaperFormat,
  PricingRule,
  ServiceType,
  SidesMode,
} from '../types';

export interface PageRangeResult {
  valid: boolean;
  pages: number[];
  count: number;
  error?: string;
}

/**
 * Parses custom page ranges like "1-3, 5, 8-10" against total document pages.
 * Pure function usable on both client preview and server validation.
 */
export function parsePageRange(
  input: string,
  totalPages: number
): PageRangeResult {
  const safeTotal = Math.max(1, Math.floor(totalPages));
  const cleaned = input.trim();
  if (!cleaned) {
    return { valid: false, pages: [], count: 0, error: 'Plage de pages vide' };
  }

  const parts = cleaned.split(',');
  const pageSet = new Set<number>();

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) {
      return { valid: false, pages: [], count: 0, error: 'Virgule superflue dans la plage' };
    }
    if (part.includes('-')) {
      const bounds = part.split('-').map((s) => s.trim());
      if (bounds.length !== 2 || !bounds[0] || !bounds[1]) {
        return { valid: false, pages: [], count: 0, error: `Plage invalide: "${part}"` };
      }
      const start = Number(bounds[0]);
      const end = Number(bounds[1]);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end < 1 ||
        start > end
      ) {
        return { valid: false, pages: [], count: 0, error: `Intervalle invalide: "${part}"` };
      }
      if (end > safeTotal) {
        return {
          valid: false,
          pages: [],
          count: 0,
          error: `La page ${end} dépasse le total (${safeTotal})`,
        };
      }
      for (let p = start; p <= end; p++) {
        pageSet.add(p);
      }
    } else {
      const num = Number(part);
      if (!Number.isInteger(num) || num < 1) {
        return { valid: false, pages: [], count: 0, error: `Numéro invalide: "${part}"` };
      }
      if (num > safeTotal) {
        return {
          valid: false,
          pages: [],
          count: 0,
          error: `La page ${num} dépasse le total (${safeTotal})`,
        };
      }
      pageSet.add(num);
    }
  }

  const pages = Array.from(pageSet).sort((a, b) => a - b);
  return { valid: true, pages, count: pages.length };
}

export interface PriceCalculationInput {
  rules: PricingRule[];
  serviceType: ServiceType;
  paperFormat: PaperFormat;
  colorMode: ColorMode;
  sidesMode: SidesMode;
  totalPages: number;
  pageSelection: 'all' | 'selected' | 'custom';
  customPages: string;
  copies: number;
}

export interface PriceCalculationResult {
  valid: boolean;
  error?: string;
  matchedRuleId: string | null;
  unitPriceDa: number;
  selectedPageCount: number;
  billableSheets: number;
  copies: number;
  totalPriceDa: number;
}

/**
 * Matches the active merchant pricing rule and calculates exact DA total.
 * Duplex bills per sheet-side pair adjusted by the rule's explicit duplex unitPriceDa.
 */
export function calculateOrderPrice(
  input: PriceCalculationInput
): PriceCalculationResult {
  const copies = Math.floor(Number(input.copies));
  if (!Number.isFinite(copies) || copies < 1 || copies > 500) {
    return {
      valid: false,
      error: 'Le nombre de copies doit être compris entre 1 et 500',
      matchedRuleId: null,
      unitPriceDa: 0,
      selectedPageCount: 0,
      billableSheets: 0,
      copies: 0,
      totalPriceDa: 0,
    };
  }

  let selectedPageCount = Math.max(1, Math.floor(input.totalPages || 1));
  if (input.pageSelection === 'custom' || input.pageSelection === 'selected') {
    const parsed = parsePageRange(input.customPages, input.totalPages || 1);
    if (!parsed.valid) {
      return {
        valid: false,
        error: parsed.error,
        matchedRuleId: null,
        unitPriceDa: 0,
        selectedPageCount: 0,
        billableSheets: 0,
        copies,
        totalPriceDa: 0,
      };
    }
    selectedPageCount = parsed.count;
  }

  const activeRules = input.rules.filter((r) => r.active);
  const exact = activeRules.find(
    (r) =>
      r.serviceType === input.serviceType &&
      r.paperFormat === input.paperFormat &&
      r.colorMode === input.colorMode &&
      r.sidesMode === input.sidesMode
  );

  // If no explicit duplex rule exists, fall back to simplex rule x 1.8? NO — strictly require real configured rule!
  if (!exact) {
    return {
      valid: false,
      error: `Aucun tarif actif configuré pour ${input.serviceType} · ${input.paperFormat} · ${
        input.colorMode === 'color' ? 'Couleur' : 'N&B'
      } · ${input.sidesMode === 'duplex' ? 'Recto verso' : 'Recto'}`,
      matchedRuleId: null,
      unitPriceDa: 0,
      selectedPageCount,
      billableSheets: 0,
      copies,
      totalPriceDa: 0,
    };
  }

  // Duplex pricing rules represent the price per physical double-sided sheet (ceil(pages/2))
  // Scan/simplex rules represent the price per page.
  const billableSheets =
    input.sidesMode === 'duplex' && input.serviceType !== 'scan'
      ? Math.ceil(selectedPageCount / 2)
      : selectedPageCount;

  const totalPriceDa = Math.round(exact.unitPriceDa * billableSheets * copies * 100) / 100;

  return {
    valid: true,
    matchedRuleId: exact.id,
    unitPriceDa: exact.unitPriceDa,
    selectedPageCount,
    billableSheets,
    copies,
    totalPriceDa,
  };
}

/**
 * Pure QR Print Credit split calculator:
 * - Client receives 100% of face value
 * - Merchant stock is debited 90% of face value
 * - Merchant earns 10% commission
 */
export const ALLOWED_RECHARGE_AMOUNTS = [500, 1000, 2000] as const;

export function calculateCreditSaleSplit(faceAmountDa: number): {
  valid: boolean;
  faceAmountDa: number;
  merchantDebitDa: number;
  commissionDa: number;
  clientCreditDa: number;
  error?: string;
} {
  if (!ALLOWED_RECHARGE_AMOUNTS.includes(faceAmountDa as (typeof ALLOWED_RECHARGE_AMOUNTS)[number])) {
    return {
      valid: false,
      faceAmountDa,
      merchantDebitDa: 0,
      commissionDa: 0,
      clientCreditDa: 0,
      error: 'Montant non autorisé. Valeurs acceptées : 500, 1 000 ou 2 000 DA.',
    };
  }
  const merchantDebitDa = Math.round(faceAmountDa * 0.9);
  const commissionDa = faceAmountDa - merchantDebitDa;
  return {
    valid: true,
    faceAmountDa,
    merchantDebitDa,
    commissionDa,
    clientCreditDa: faceAmountDa,
  };
}

/**
 * Haversine distance in kilometers between two GPS coordinates.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Formats Algerian Dinar cleanly with spaces as thousands separators.
 */
export function formatDa(amount: number, lang: 'fr' | 'ar' | 'en' = 'fr'): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  if (lang === 'ar') return `${formatted} دج`;
  return `${formatted} DA`;
}

/**
 * Validates allowed upload file types and detects extension.
 */
export const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'jpg', 'jpeg', 'png'] as const;

export function classifyFileExtension(filename: string): 'pdf' | 'docx' | 'xlsx' | 'jpg' | 'png' | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpg';
  if (ext === 'png') return 'png';
  return null;
}

/**
 * Lightweight, safe PDF page count estimator for raw Buffer/Uint8Array uploads.
 * Inspects /Type /Page dictionary entries (excluding /Pages).
 */
export function estimatePdfPageCount(bytes: Uint8Array): number {
  const text = new TextDecoder('latin1').decode(bytes);
  const countMatches = text.match(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g);
  if (countMatches && countMatches.length > 0) {
    let maxCount = 0;
    for (const m of countMatches) {
      const c = m.match(/\/Count\s+(\d+)/);
      if (c) {
        const val = Number(c[1]);
        if (val > maxCount && val < 5000) maxCount = val;
      }
    }
    if (maxCount > 0) return maxCount;
  }
  const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
  if (pageMatches && pageMatches.length > 0) return pageMatches.length;
  return 1;
}
