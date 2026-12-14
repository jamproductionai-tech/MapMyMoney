import {
  EXPENSE_CATEGORIES,
  type BudgetConfig,
  type ExpenseCategory,
  type ExpenseRecord,
} from '../types/expense';
import { formatCoord6, roundCoord6 } from '../utils/formatters';

const EXPENSES_STORAGE_KEY = 'map_my_money_expenses_v1';
const BUDGETS_STORAGE_KEY = 'map_my_money_budgets_v1';

const CATEGORY_SET = new Set<string>(EXPENSE_CATEGORIES);

const DEFAULT_BUDGETS: BudgetConfig = {
  currency: 'INR',
  overallTarget: 15000,
  categoryTargets: {
    'Food & Dining': 4500,
    Groceries: 3500,
    Transport: 2000,
    Entertainment: 2000,
  },
};

function sanitizeExpenseRecord(raw: unknown): ExpenseRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;

  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  if (typeof item.title !== 'string' || !item.title.trim()) return null;

  const amount = Number(item.amount);
  if (!Number.isFinite(amount) || amount < 0) return null;

  const currency =
    typeof item.currency === 'string' && /^[A-Za-z]{3}$/.test(item.currency.trim())
      ? item.currency.trim().toUpperCase()
      : 'INR';

  const category: ExpenseCategory =
    typeof item.category === 'string' && CATEGORY_SET.has(item.category)
      ? (item.category as ExpenseCategory)
      : 'Other';

  const timestamp =
    typeof item.timestamp === 'string' && !Number.isNaN(Date.parse(item.timestamp))
      ? new Date(item.timestamp).toISOString()
      : new Date().toISOString();

  const rawLat = item.latitude === null || item.latitude === undefined ? null : Number(item.latitude);
  const rawLng = item.longitude === null || item.longitude === undefined ? null : Number(item.longitude);
  const hasValidCoords =
    rawLat !== null &&
    rawLng !== null &&
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    rawLat >= -90 &&
    rawLat <= 90 &&
    rawLng >= -180 &&
    rawLng <= 180;

  const rawAcc =
    item.accuracyMeters === null || item.accuracyMeters === undefined
      ? null
      : Number(item.accuracyMeters);

  return {
    id: item.id,
    title: item.title.trim(),
    amount,
    currency,
    category,
    timestamp,
    locationName: typeof item.locationName === 'string' ? item.locationName.trim() : '',
    latitude: hasValidCoords ? roundCoord6(rawLat) : null,
    longitude: hasValidCoords ? roundCoord6(rawLng) : null,
    accuracyMeters: rawAcc !== null && Number.isFinite(rawAcc) && rawAcc >= 0 ? Number(rawAcc.toFixed(1)) : null,
  };
}

export function loadExpenses(): ExpenseRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXPENSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeExpenseRecord)
      .filter((record): record is ExpenseRecord => record !== null);
  } catch {
    return [];
  }
}

export function saveExpenses(expenses: ExpenseRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPENSES_STORAGE_KEY, JSON.stringify(expenses));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadBudgetConfig(): BudgetConfig {
  if (typeof window === 'undefined') return DEFAULT_BUDGETS;
  try {
    const raw = window.localStorage.getItem(BUDGETS_STORAGE_KEY);
    if (!raw) return DEFAULT_BUDGETS;
    const parsed = JSON.parse(raw) as Partial<BudgetConfig>;

    const currency =
      typeof parsed.currency === 'string' && /^[A-Za-z]{3}$/.test(parsed.currency.trim())
        ? parsed.currency.trim().toUpperCase()
        : DEFAULT_BUDGETS.currency;

    const overallTarget =
      typeof parsed.overallTarget === 'number' && Number.isFinite(parsed.overallTarget) && parsed.overallTarget >= 0
        ? parsed.overallTarget
        : DEFAULT_BUDGETS.overallTarget;

    const categoryTargets: Partial<Record<ExpenseCategory, number>> = {};
    if (parsed.categoryTargets && typeof parsed.categoryTargets === 'object') {
      for (const cat of EXPENSE_CATEGORIES) {
        const val = parsed.categoryTargets[cat];
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          categoryTargets[cat] = val;
        }
      }
    }

    return { currency, overallTarget, categoryTargets };
  } catch {
    return DEFAULT_BUDGETS;
  }
}

export function saveBudgetConfig(config: BudgetConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BUDGETS_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

/**
 * Reverse-geocodes exact coordinates via OpenStreetMap Nominatim with graceful fallback.
 */
export async function reverseGeocodePoint(
  latitude: number,
  longitude: number,
  signal?: AbortSignal
): Promise<string> {
  const latStr = formatCoord6(latitude);
  const lngStr = formatCoord6(longitude);
  const fallback = `Pinned (${latStr}, ${lngStr})`;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latStr)}&lon=${encodeURIComponent(lngStr)}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return fallback;

    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        amenity?: string;
        shop?: string;
        road?: string;
        house_number?: string;
        neighbourhood?: string;
        suburb?: string;
        city?: string;
        town?: string;
      };
    };

    if (data.name && data.address?.road) {
      return `${data.name}, ${data.address.road}`;
    }
    if (data.address?.road) {
      const roadPart = data.address.house_number
        ? `${data.address.house_number} ${data.address.road}`
        : data.address.road;
      const areaPart = data.address.neighbourhood || data.address.suburb || data.address.city || data.address.town;
      return areaPart ? `${roadPart}, ${areaPart}` : roadPart;
    }
    if (typeof data.display_name === 'string' && data.display_name.trim().length > 0) {
      return data.display_name.split(',').slice(0, 3).join(',').trim();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export { EXPENSES_STORAGE_KEY, BUDGETS_STORAGE_KEY };
