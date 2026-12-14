export const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Groceries',
  'Transport',
  'Entertainment',
  'Shopping',
  'Utilities',
  'Health',
  'Travel',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD'] as const;

export type AppPage = 'expenses' | 'map' | 'tracker' | 'recommendations';

export interface ExpenseRecord {
  id: string;
  title: string;
  amount: number;
  currency: string;
  category: ExpenseCategory;
  timestamp: string;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters?: number | null;
}

export type ExpenseInput = Omit<ExpenseRecord, 'id'>;

export interface BudgetConfig {
  currency: string;
  overallTarget: number;
  categoryTargets: Partial<Record<ExpenseCategory, number>>;
}

export interface PrecisionPin {
  latitude: number;
  longitude: number;
  locationName: string;
  accuracyMeters?: number | null;
}

export interface GpsPositionState {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: string;
}
