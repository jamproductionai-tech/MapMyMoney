import { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  MapPin,
  Navigation,
  TrendingUp,
} from 'lucide-react';
import { useExpenseStore } from '../context/ExpenseStoreContext';
import {
  EXPENSE_CATEGORIES,
  SUPPORTED_CURRENCIES,
  type ExpenseCategory,
} from '../types/expense';
import { formatCoord6, formatCurrency, formatDateTime } from '../utils/formatters';

interface LocationSummaryGroup {
  key: string;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
  totalSpent: number;
  count: number;
  lastTimestamp: string;
}

export function TrackerPage() {
  const {
    expenses,
    budgets,
    setOverallBudgetTarget,
    setCategoryBudgetTarget,
    setBudgetCurrency,
    viewCoordinatesOnMap,
  } = useExpenseStore();

  // Group all currency totals if mixed currencies exist, and compute breakdowns in active budget currency
  const currencyTotals = useMemo(() => {
    const map = new Map<string, { total: number; count: number }>();
    for (const exp of expenses) {
      const prev = map.get(exp.currency) || { total: 0, count: 0 };
      map.set(exp.currency, { total: prev.total + exp.amount, count: prev.count + 1 });
    }
    return Array.from(map.entries());
  }, [expenses]);

  const activeExpenses = useMemo(
    () => expenses.filter((exp) => exp.currency === budgets.currency),
    [expenses, budgets.currency]
  );

  const periodStats = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfWeek = startOfDay - 6 * 24 * 60 * 60 * 1000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let dailyTotal = 0;
    let dailyCount = 0;
    let weeklyTotal = 0;
    let weeklyCount = 0;
    let monthlyTotal = 0;
    let monthlyCount = 0;
    let allTimeTotal = 0;

    for (const exp of activeExpenses) {
      const t = new Date(exp.timestamp).getTime();
      allTimeTotal += exp.amount;
      if (t >= startOfMonth) {
        monthlyTotal += exp.amount;
        monthlyCount += 1;
      }
      if (t >= startOfWeek) {
        weeklyTotal += exp.amount;
        weeklyCount += 1;
      }
      if (t >= startOfDay) {
        dailyTotal += exp.amount;
        dailyCount += 1;
      }
    }

    return {
      dailyTotal,
      dailyCount,
      weeklyTotal,
      weeklyCount,
      monthlyTotal,
      monthlyCount,
      allTimeTotal,
      allTimeCount: activeExpenses.length,
    };
  }, [activeExpenses]);

  const categoryBreakdown = useMemo(() => {
    const sums = new Map<ExpenseCategory, { spent: number; count: number }>();
    for (const cat of EXPENSE_CATEGORIES) {
      sums.set(cat, { spent: 0, count: 0 });
    }
    for (const exp of activeExpenses) {
      const entry = sums.get(exp.category) || { spent: 0, count: 0 };
      entry.spent += exp.amount;
      entry.count += 1;
      sums.set(exp.category, entry);
    }

    const total = periodStats.allTimeTotal;
    return EXPENSE_CATEGORIES.map((category) => {
      const data = sums.get(category) || { spent: 0, count: 0 };
      const target = budgets.categoryTargets[category];
      const hasTarget = typeof target === 'number' && target > 0;
      const remaining = hasTarget ? target - data.spent : null;
      const isOverspent = remaining !== null && remaining < 0;
      const sharePercent = total > 0 ? (data.spent / total) * 100 : 0;
      const targetPercent = hasTarget ? (data.spent / target) * 100 : 0;

      return {
        category,
        spent: data.spent,
        count: data.count,
        target: hasTarget ? target : null,
        remaining,
        isOverspent,
        sharePercent,
        targetPercent,
      };
    }).sort((a, b) => b.spent - a.spent);
  }, [activeExpenses, budgets.categoryTargets, periodStats.allTimeTotal]);

  const locationSummaries = useMemo<LocationSummaryGroup[]>(() => {
    const groups = new Map<string, LocationSummaryGroup>();

    for (const exp of activeExpenses) {
      const hasCoords = exp.latitude !== null && exp.longitude !== null;
      const key = hasCoords
        ? `${formatCoord6(exp.latitude as number)},${formatCoord6(exp.longitude as number)}`
        : `unlocated:${exp.locationName || 'unspecified'}`;

      const existing = groups.get(key);
      if (existing) {
        existing.totalSpent += exp.amount;
        existing.count += 1;
        if (!existing.locationName && exp.locationName) {
          existing.locationName = exp.locationName;
        }
        if (new Date(exp.timestamp).getTime() > new Date(existing.lastTimestamp).getTime()) {
          existing.lastTimestamp = exp.timestamp;
        }
      } else {
        groups.set(key, {
          key,
          locationName: exp.locationName || (hasCoords ? 'Pinned Coordinates' : 'No Location Saved'),
          latitude: exp.latitude,
          longitude: exp.longitude,
          totalSpent: exp.amount,
          count: 1,
          lastTimestamp: exp.timestamp,
        });
      }
    }

    return Array.from(groups.values()).sort((a, b) => b.totalSpent - a.totalSpent || b.count - a.count);
  }, [activeExpenses]);

  const overallTarget = budgets.overallTarget;
  const overallSpent = periodStats.monthlyTotal;
  const overallRemaining = overallTarget - overallSpent;
  const isOverallOverspent = overallTarget > 0 && overallRemaining < 0;
  const overallPercent = overallTarget > 0 ? Math.min(100, (overallSpent / overallTarget) * 100) : 0;

  return (
    <section className="page-container" aria-label="Budget and spending tracker">
      <div className="tracker-stack">
        {/* Header & Inline Currency / Overall Budget Controls */}
        <div className="panel-card">
          <div className="tracker-header-row">
            <div>
              <h1 className="panel-title">Spending &amp; Budget Tracker</h1>
              <p className="panel-subtitle">
                Real-time analytics computed strictly from your recorded expenses.
              </p>
            </div>

            <div className="tracker-controls-row">
              <div className="field-group" style={{ width: 110 }}>
                <label htmlFor="tracker-currency" className="field-label">
                  <span>Currency</span>
                </label>
                <select
                  id="tracker-currency"
                  className="select-input tabular-nums"
                  value={budgets.currency}
                  onChange={(e) => setBudgetCurrency(e.target.value)}
                >
                  {SUPPORTED_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group" style={{ width: 180 }}>
                <label htmlFor="overall-budget-input" className="field-label">
                  <span>Monthly Target</span>
                </label>
                <input
                  id="overall-budget-input"
                  type="number"
                  min="0"
                  step="any"
                  className="text-input tabular-nums"
                  value={overallTarget}
                  onChange={(e) => setOverallBudgetTarget(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          {currencyTotals.length > 1 && (
            <div className="mixed-currency-note" role="note">
              Other recorded currencies:{' '}
              {currencyTotals
                .filter(([code]) => code !== budgets.currency)
                .map(([code, stat]) => `${formatCurrency(stat.total, code)} (${stat.count})`)
                .join(' • ')}
            </div>
          )}

          {/* Overall Monthly Budget Progress Bar */}
          <div className="overall-budget-banner">
            <div className="overall-budget-top">
              <div>
                <span className="field-label">This Month vs Monthly Target</span>
                <div className="overall-amounts-line tabular-nums">
                  <strong>{formatCurrency(overallSpent, budgets.currency)}</strong>
                  <span style={{ color: 'var(--ink-muted)' }}>
                    / {formatCurrency(overallTarget, budgets.currency)}
                  </span>
                </div>
              </div>

              <div className={`budget-status-pill tabular-nums ${isOverallOverspent ? 'budget-status-pill--over' : 'budget-status-pill--ok'}`}>
                {isOverallOverspent ? (
                  <>
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>Over by {formatCurrency(Math.abs(overallRemaining), budgets.currency)}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{formatCurrency(Math.max(0, overallRemaining), budgets.currency)} remaining</span>
                  </>
                )}
              </div>
            </div>

            <div className="utilization-track" style={{ height: 8, marginTop: 10 }}>
              <div
                className={`utilization-fill ${isOverallOverspent ? 'utilization-fill--over' : 'utilization-fill--budget_friendly'}`}
                style={{ width: `${Math.max(overallSpent > 0 ? 3 : 0, overallPercent)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Time-Period Breakdown Cards (Daily / Weekly / Monthly / All-Time) */}
        <div className="kpi-grid">
          <div className="panel-card kpi-card">
            <div className="kpi-label">
              <Calendar size={14} aria-hidden="true" />
              <span>Daily (Today)</span>
            </div>
            <strong className="kpi-value tabular-nums">
              {formatCurrency(periodStats.dailyTotal, budgets.currency)}
            </strong>
            <span className="kpi-meta tabular-nums">
              {periodStats.dailyCount} expense{periodStats.dailyCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="panel-card kpi-card">
            <div className="kpi-label">
              <Calendar size={14} aria-hidden="true" />
              <span>Weekly (7 Days)</span>
            </div>
            <strong className="kpi-value tabular-nums">
              {formatCurrency(periodStats.weeklyTotal, budgets.currency)}
            </strong>
            <span className="kpi-meta tabular-nums">
              {periodStats.weeklyCount} expense{periodStats.weeklyCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="panel-card kpi-card">
            <div className="kpi-label">
              <Calendar size={14} aria-hidden="true" />
              <span>Monthly (This Month)</span>
            </div>
            <strong className="kpi-value tabular-nums">
              {formatCurrency(periodStats.monthlyTotal, budgets.currency)}
            </strong>
            <span className="kpi-meta tabular-nums">
              {periodStats.monthlyCount} expense{periodStats.monthlyCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="panel-card kpi-card">
            <div className="kpi-label">
              <TrendingUp size={14} aria-hidden="true" />
              <span>All-Time Total</span>
            </div>
            <strong className="kpi-value tabular-nums">
              {formatCurrency(periodStats.allTimeTotal, budgets.currency)}
            </strong>
            <span className="kpi-meta tabular-nums">
              {periodStats.allTimeCount} expense{periodStats.allTimeCount === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Two-Column Breakdowns: Categories + Exact Location Spending */}
        <div className="tracker-two-col">
          {/* Category Breakdown & Per-Category Inline Targets */}
          <div className="panel-card">
            <div className="panel-card-header">
              <div>
                <h2 className="panel-title">Category Budgets &amp; Breakdown</h2>
                <p className="panel-subtitle">
                  Set per-category targets inline to track remaining balance or overspend.
                </p>
              </div>
            </div>

            <div className="tracker-list-stack">
              {categoryBreakdown.map((item) => (
                <div key={item.category} className="category-budget-row">
                  <div className="category-budget-top">
                    <div>
                      <strong style={{ fontSize: 'var(--text-sm)' }}>{item.category}</strong>
                      <span className="tabular-nums" style={{ marginLeft: 8, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                        {item.count} {item.count === 1 ? 'entry' : 'entries'} &middot; {item.sharePercent.toFixed(1)}%
                      </span>
                    </div>

                    <div className="category-target-inline">
                      <span className="tabular-nums" style={{ fontWeight: 700 }}>
                        {formatCurrency(item.spent, budgets.currency)}
                      </span>
                      <span style={{ color: 'var(--ink-muted)', fontSize: 'var(--text-xs)' }}>/</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`${item.category} budget target`}
                        placeholder="Target"
                        className="target-mini-input tabular-nums"
                        value={item.target ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          setCategoryBudgetTarget(
                            item.category,
                            raw === '' ? null : Number(raw)
                          );
                        }}
                      />
                    </div>
                  </div>

                  {item.target !== null && (
                    <>
                      <div className="utilization-track" style={{ marginTop: 8 }}>
                        <div
                          className={`utilization-fill ${item.isOverspent ? 'utilization-fill--over' : 'utilization-fill--fully_covered'}`}
                          style={{ width: `${Math.min(100, Math.max(item.spent > 0 ? 3 : 0, item.targetPercent))}%` }}
                        />
                      </div>
                      <div
                        className="tabular-nums"
                        style={{
                          marginTop: 5,
                          fontSize: 'var(--text-2xs)',
                          fontWeight: 600,
                          color: item.isOverspent ? 'var(--danger-fg)' : 'var(--tier-budget-fg)',
                        }}
                      >
                        {item.isOverspent
                          ? `Overspent by ${formatCurrency(Math.abs(item.remaining as number), budgets.currency)}`
                          : `${formatCurrency(item.remaining as number, budgets.currency)} remaining`}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Exact Location-Based Spending Summary */}
          <div className="panel-card">
            <div className="panel-card-header">
              <div>
                <h2 className="panel-title">Spending by Exact Location</h2>
                <p className="panel-subtitle">
                  Grouped by exact saved coordinates (6 decimal places) and place label.
                </p>
              </div>
            </div>

            {locationSummaries.length === 0 ? (
              <div className="state-card">
                <MapPin size={22} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} aria-hidden="true" />
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                  Record expenses in {budgets.currency} to see location spending summaries.
                </p>
              </div>
            ) : (
              <div className="tracker-list-stack">
                {locationSummaries.map((loc) => {
                  const hasCoords = loc.latitude !== null && loc.longitude !== null;
                  return (
                    <div key={loc.key} className="location-summary-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)', color: 'var(--ink-primary)' }}>
                          {loc.locationName}
                        </div>
                        <div className="expense-coords-line" style={{ marginTop: 3 }}>
                          <MapPin size={12} aria-hidden="true" />
                          {hasCoords ? (
                            <span className="mono-num">
                              {formatCoord6(loc.latitude as number)},{' '}
                              {formatCoord6(loc.longitude as number)}
                            </span>
                          ) : (
                            <span>No saved coordinates</span>
                          )}
                        </div>
                        <div className="tabular-nums" style={{ fontSize: 'var(--text-2xs)', color: 'var(--ink-muted)', marginTop: 3 }}>
                          {loc.count} {loc.count === 1 ? 'visit' : 'visits'} &middot; Last: {formatDateTime(loc.lastTimestamp)}
                        </div>
                      </div>

                      <div className="location-summary-right">
                        <strong className="tabular-nums" style={{ fontSize: 'var(--text-base)' }}>
                          {formatCurrency(loc.totalSpent, budgets.currency)}
                        </strong>
                        {hasCoords && (
                          <button
                            type="button"
                            className="icon-chip-btn"
                            onClick={() =>
                              viewCoordinatesOnMap(loc.latitude as number, loc.longitude as number)
                            }
                            aria-label={`View ${loc.locationName} on Map`}
                          >
                            <Navigation size={12} aria-hidden="true" />
                            <span>Map</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
