import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  type AppPage,
  type BudgetConfig,
  type ExpenseCategory,
  type ExpenseInput,
  type ExpenseRecord,
  type GpsPositionState,
  type PrecisionPin,
} from '../types/expense';
import type { RecommendedVenue } from '../types/recommendation';
import {
  BUDGETS_STORAGE_KEY,
  EXPENSES_STORAGE_KEY,
  loadBudgetConfig,
  loadExpenses,
  saveBudgetConfig,
  saveExpenses,
} from '../services/expenseStorage';
import { roundCoord6 } from '../utils/formatters';

interface ExpenseStoreValue {
  activePage: AppPage;
  setActivePage: (page: AppPage) => void;
  expenses: ExpenseRecord[];
  budgets: BudgetConfig;
  editingExpenseId: string | null;
  setEditingExpenseId: (id: string | null) => void;
  draftLocation: PrecisionPin | null;
  clearDraftLocation: () => void;
  isPickingForExpenseForm: boolean;
  focusedMapExpenseId: string | null;
  setFocusedMapExpenseId: (id: string | null) => void;
  recommendedVenues: RecommendedVenue[];
  setRecommendedVenues: (venues: RecommendedVenue[]) => void;
  focusedRecommendationId: string | null;
  setFocusedRecommendationId: (id: string | null) => void;
  viewRecommendationOnMap: (venueId: string) => void;
  viewAllRecommendationsOnMap: () => void;
  gpsPosition: GpsPositionState | null;
  setGpsPosition: (gps: GpsPositionState | null) => void;
  addExpense: (input: ExpenseInput) => ExpenseRecord;
  updateExpense: (id: string, input: ExpenseInput) => void;
  deleteExpense: (id: string) => void;
  attachPinToExistingExpense: (expenseId: string, pin: PrecisionPin) => void;
  startPickLocationOnMap: (targetExpenseId: string | null) => void;
  applyMapPinToForm: (pin: PrecisionPin) => void;
  viewExpenseOnMap: (expenseId: string) => void;
  viewCoordinatesOnMap: (latitude: number, longitude: number) => void;
  focusedCoordinates: { latitude: number; longitude: number } | null;
  clearFocusedCoordinates: () => void;
  setOverallBudgetTarget: (target: number) => void;
  setCategoryBudgetTarget: (category: ExpenseCategory, target: number | null) => void;
  setBudgetCurrency: (currency: string) => void;
}

const ExpenseStoreContext = createContext<ExpenseStoreValue | null>(null);

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `exp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeExpenseInput(input: ExpenseInput): ExpenseInput {
  const hasCoords =
    input.latitude !== null &&
    input.longitude !== null &&
    Number.isFinite(input.latitude) &&
    Number.isFinite(input.longitude);

  return {
    ...input,
    title: input.title.trim(),
    amount: Number(input.amount),
    currency: input.currency.trim().toUpperCase(),
    locationName: input.locationName.trim(),
    latitude: hasCoords ? roundCoord6(input.latitude as number) : null,
    longitude: hasCoords ? roundCoord6(input.longitude as number) : null,
    accuracyMeters:
      input.accuracyMeters !== undefined &&
      input.accuracyMeters !== null &&
      Number.isFinite(input.accuracyMeters)
        ? Number(input.accuracyMeters.toFixed(1))
        : null,
  };
}

export function ExpenseStoreProvider({ children }: { children: ReactNode }) {
  const [activePage, setActivePage] = useState<AppPage>('expenses');
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => loadExpenses());
  const [budgets, setBudgets] = useState<BudgetConfig>(() => loadBudgetConfig());

  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [draftLocation, setDraftLocation] = useState<PrecisionPin | null>(null);
  const [isPickingForExpenseForm, setIsPickingForExpenseForm] = useState<boolean>(false);
  const [focusedMapExpenseId, setFocusedMapExpenseId] = useState<string | null>(null);
  const [recommendedVenues, setRecommendedVenues] = useState<RecommendedVenue[]>([]);
  const [focusedRecommendationId, setFocusedRecommendationId] = useState<string | null>(null);
  const [focusedCoordinates, setFocusedCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [gpsPosition, setGpsPosition] = useState<GpsPositionState | null>(null);

  // Sync changes to localStorage immediately
  useEffect(() => {
    saveExpenses(expenses);
  }, [expenses]);

  useEffect(() => {
    saveBudgetConfig(budgets);
  }, [budgets]);

  // Real-time cross-tab synchronization via storage events
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === EXPENSES_STORAGE_KEY) {
        setExpenses(loadExpenses());
      } else if (event.key === BUDGETS_STORAGE_KEY) {
        setBudgets(loadBudgetConfig());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const addExpense = useCallback((input: ExpenseInput): ExpenseRecord => {
    const normalized = normalizeExpenseInput(input);
    const created: ExpenseRecord = {
      id: createId(),
      ...normalized,
    };
    setExpenses((prev) => [created, ...prev]);
    return created;
  }, []);

  const updateExpense = useCallback((id: string, input: ExpenseInput) => {
    const normalized = normalizeExpenseInput(input);
    setExpenses((prev) =>
      prev.map((item) => (item.id === id ? { id, ...normalized } : item))
    );
  }, []);

  const deleteExpense = useCallback((id: string) => {
    setExpenses((prev) => prev.filter((item) => item.id !== id));
    setEditingExpenseId((prev) => (prev === id ? null : prev));
    setFocusedMapExpenseId((prev) => (prev === id ? null : prev));
  }, []);

  const attachPinToExistingExpense = useCallback((expenseId: string, pin: PrecisionPin) => {
    const lat6 = roundCoord6(pin.latitude);
    const lng6 = roundCoord6(pin.longitude);
    setExpenses((prev) =>
      prev.map((item) =>
        item.id === expenseId
          ? {
              ...item,
              latitude: lat6,
              longitude: lng6,
              locationName: pin.locationName.trim() || item.locationName,
              accuracyMeters: pin.accuracyMeters ?? null,
            }
          : item
      )
    );
    setFocusedMapExpenseId(expenseId);
  }, []);

  const startPickLocationOnMap = useCallback((targetExpenseId: string | null) => {
    setEditingExpenseId(targetExpenseId);
    setIsPickingForExpenseForm(true);
    setActivePage('map');
  }, []);

  const applyMapPinToForm = useCallback((pin: PrecisionPin) => {
    setDraftLocation({
      latitude: roundCoord6(pin.latitude),
      longitude: roundCoord6(pin.longitude),
      locationName: pin.locationName.trim(),
      accuracyMeters: pin.accuracyMeters ?? null,
    });
    setIsPickingForExpenseForm(false);
    setActivePage('expenses');
  }, []);

  const clearDraftLocation = useCallback(() => {
    setDraftLocation(null);
  }, []);

  const viewExpenseOnMap = useCallback((expenseId: string) => {
    setFocusedMapExpenseId(expenseId);
    setFocusedRecommendationId(null);
    setFocusedCoordinates(null);
    setIsPickingForExpenseForm(false);
    setActivePage('map');
  }, []);

  const viewRecommendationOnMap = useCallback((venueId: string) => {
    setFocusedRecommendationId(venueId);
    setFocusedMapExpenseId(null);
    setFocusedCoordinates(null);
    setIsPickingForExpenseForm(false);
    setActivePage('map');
  }, []);

  const viewAllRecommendationsOnMap = useCallback(() => {
    setFocusedRecommendationId(null);
    setFocusedMapExpenseId(null);
    setFocusedCoordinates(null);
    setIsPickingForExpenseForm(false);
    setActivePage('map');
  }, []);

  const viewCoordinatesOnMap = useCallback((latitude: number, longitude: number) => {
    setFocusedMapExpenseId(null);
    setFocusedRecommendationId(null);
    setFocusedCoordinates({
      latitude: roundCoord6(latitude),
      longitude: roundCoord6(longitude),
    });
    setIsPickingForExpenseForm(false);
    setActivePage('map');
  }, []);

  const clearFocusedCoordinates = useCallback(() => {
    setFocusedCoordinates(null);
  }, []);

  const setOverallBudgetTarget = useCallback((target: number) => {
    const safeTarget = Number.isFinite(target) && target >= 0 ? target : 0;
    setBudgets((prev) => ({ ...prev, overallTarget: safeTarget }));
  }, []);

  const setCategoryBudgetTarget = useCallback((category: ExpenseCategory, target: number | null) => {
    setBudgets((prev) => {
      const nextTargets = { ...prev.categoryTargets };
      if (target === null || !Number.isFinite(target) || target < 0) {
        delete nextTargets[category];
      } else {
        nextTargets[category] = target;
      }
      return { ...prev, categoryTargets: nextTargets };
    });
  }, []);

  const setBudgetCurrency = useCallback((currency: string) => {
    const upper = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(upper)) return;
    setBudgets((prev) => ({ ...prev, currency: upper }));
  }, []);

  return (
    <ExpenseStoreContext.Provider
      value={{
        activePage,
        setActivePage,
        expenses,
        budgets,
        editingExpenseId,
        setEditingExpenseId,
        draftLocation,
        clearDraftLocation,
        isPickingForExpenseForm,
        focusedMapExpenseId,
        setFocusedMapExpenseId,
        recommendedVenues,
        setRecommendedVenues,
        focusedRecommendationId,
        setFocusedRecommendationId,
        viewRecommendationOnMap,
        viewAllRecommendationsOnMap,
        gpsPosition,
        setGpsPosition,
        addExpense,
        updateExpense,
        deleteExpense,
        attachPinToExistingExpense,
        startPickLocationOnMap,
        applyMapPinToForm,
        viewExpenseOnMap,
        viewCoordinatesOnMap,
        focusedCoordinates,
        clearFocusedCoordinates,
        setOverallBudgetTarget,
        setCategoryBudgetTarget,
        setBudgetCurrency,
      }}
    >
      {children}
    </ExpenseStoreContext.Provider>
  );
}

export function useExpenseStore(): ExpenseStoreValue {
  const ctx = useContext(ExpenseStoreContext);
  if (!ctx) {
    throw new Error('useExpenseStore must be used inside ExpenseStoreProvider');
  }
  return ctx;
}
