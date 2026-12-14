import { useEffect, useMemo, useState } from 'react';
import {
  Crosshair,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useExpenseStore } from '../context/ExpenseStoreContext';
import { reverseGeocodePoint } from '../services/expenseStorage';
import {
  EXPENSE_CATEGORIES,
  SUPPORTED_CURRENCIES,
  type ExpenseCategory,
} from '../types/expense';
import {
  buildGoogleMapsUrl,
  formatAccuracyMeters,
  formatCoord6,
  formatCurrency,
  formatDateTime,
  fromDateTimeLocalValue,
  roundCoord6,
  toDateTimeLocalValue,
} from '../utils/formatters';

type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'category_asc';
type DateRangeFilter = 'all' | 'today' | 'week' | 'month';

interface ExpenseFormState {
  title: string;
  amount: string;
  currency: string;
  category: ExpenseCategory;
  timestampLocal: string;
  locationName: string;
  latitude: string;
  longitude: string;
  accuracyMeters: number | null;
}

function createEmptyForm(defaultCurrency: string): ExpenseFormState {
  return {
    title: '',
    amount: '',
    currency: defaultCurrency,
    category: 'Food & Dining',
    timestampLocal: toDateTimeLocalValue(new Date().toISOString()),
    locationName: '',
    latitude: '',
    longitude: '',
    accuracyMeters: null,
  };
}

export function ExpensesPage() {
  const {
    expenses,
    budgets,
    editingExpenseId,
    setEditingExpenseId,
    draftLocation,
    clearDraftLocation,
    addExpense,
    updateExpense,
    deleteExpense,
    startPickLocationOnMap,
    viewExpenseOnMap,
    setGpsPosition,
  } = useExpenseStore();

  const [form, setForm] = useState<ExpenseFormState>(() => createEmptyForm(budgets.currency));
  const [formError, setFormError] = useState<string | null>(null);
  const [isCapturingGps, setIsCapturingGps] = useState<boolean>(false);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);

  // Inline filtering & sorting state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');

  // Populate form when editing an existing expense
  useEffect(() => {
    if (!editingExpenseId) return;
    const target = expenses.find((item) => item.id === editingExpenseId);
    if (!target) return;

    setForm({
      title: target.title,
      amount: String(target.amount),
      currency: target.currency,
      category: target.category,
      timestampLocal: toDateTimeLocalValue(target.timestamp),
      locationName: target.locationName,
      latitude: target.latitude !== null ? formatCoord6(target.latitude) : '',
      longitude: target.longitude !== null ? formatCoord6(target.longitude) : '',
      accuracyMeters: target.accuracyMeters ?? null,
    });
    setFormError(null);
  }, [editingExpenseId, expenses]);

  // Populate coordinates & label when returning from the Map pin picker
  useEffect(() => {
    if (!draftLocation) return;
    setForm((prev) => ({
      ...prev,
      latitude: formatCoord6(draftLocation.latitude),
      longitude: formatCoord6(draftLocation.longitude),
      locationName: draftLocation.locationName || prev.locationName,
      accuracyMeters: draftLocation.accuracyMeters ?? null,
    }));
    setGpsStatusMessage(
      `Location populated from Map: ${formatCoord6(draftLocation.latitude)}, ${formatCoord6(draftLocation.longitude)}`
    );
    clearDraftLocation();
  }, [draftLocation, clearDraftLocation]);

  const handleCaptureHighAccuracyGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFormError('High-accuracy geolocation is not supported by this browser.');
      return;
    }

    setIsCapturingGps(true);
    setFormError(null);
    setGpsStatusMessage('Acquiring high-accuracy GPS fix…');

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat6 = roundCoord6(position.coords.latitude);
        const lng6 = roundCoord6(position.coords.longitude);
        const acc = Number(position.coords.accuracy.toFixed(1));

        setGpsPosition({
          latitude: lat6,
          longitude: lng6,
          accuracyMeters: acc,
          capturedAt: new Date().toISOString(),
        });

        setForm((prev) => ({
          ...prev,
          latitude: formatCoord6(lat6),
          longitude: formatCoord6(lng6),
          accuracyMeters: acc,
        }));
        setGpsStatusMessage(`GPS locked (${formatAccuracyMeters(acc)}) — resolving address…`);

        const address = await reverseGeocodePoint(lat6, lng6);
        setForm((prev) => ({
          ...prev,
          locationName: address,
        }));
        setGpsStatusMessage(`GPS coordinates saved (${formatAccuracyMeters(acc)})`);
        setIsCapturingGps(false);
      },
      (err) => {
        setIsCapturingGps(false);
        setGpsStatusMessage(null);
        setFormError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Allow GPS access or pick a point on the Map page.'
            : 'Unable to acquire high-accuracy GPS fix. Try picking a point directly on the Map page.'
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const handleResetForm = () => {
    setEditingExpenseId(null);
    setForm(createEmptyForm(budgets.currency));
    setFormError(null);
    setGpsStatusMessage(null);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const trimmedTitle = form.title.trim();
    if (!trimmedTitle) {
      setFormError('Please enter an expense title.');
      return;
    }

    const parsedAmount = Number(form.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter an amount greater than 0.');
      return;
    }

    const latRaw = form.latitude.trim();
    const lngRaw = form.longitude.trim();
    const hasLat = latRaw.length > 0;
    const hasLng = lngRaw.length > 0;

    if (hasLat !== hasLng) {
      setFormError('Provide both latitude and longitude, or leave both blank.');
      return;
    }

    let latitude: number | null = null;
    let longitude: number | null = null;

    if (hasLat && hasLng) {
      const parsedLat = Number(latRaw);
      const parsedLng = Number(lngRaw);
      if (
        !Number.isFinite(parsedLat) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        !Number.isFinite(parsedLng) ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        setFormError('Coordinates must be valid numbers: latitude (-90..90) and longitude (-180..180).');
        return;
      }
      latitude = roundCoord6(parsedLat);
      longitude = roundCoord6(parsedLng);
    }

    const payload = {
      title: trimmedTitle,
      amount: parsedAmount,
      currency: form.currency,
      category: form.category,
      timestamp: fromDateTimeLocalValue(form.timestampLocal),
      locationName: form.locationName.trim(),
      latitude,
      longitude,
      accuracyMeters: latitude !== null ? form.accuracyMeters : null,
    };

    if (editingExpenseId) {
      updateExpense(editingExpenseId, payload);
    } else {
      addExpense(payload);
    }

    handleResetForm();
  };

  const filteredAndSortedExpenses = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const queryLower = searchQuery.trim().toLowerCase();

    return expenses
      .filter((item) => {
        if (categoryFilter !== 'all' && item.category !== categoryFilter) {
          return false;
        }
        if (queryLower) {
          const matchesTitle = item.title.toLowerCase().includes(queryLower);
          const matchesLocation = item.locationName.toLowerCase().includes(queryLower);
          if (!matchesTitle && !matchesLocation) return false;
        }
        if (dateFilter !== 'all') {
          const itemTime = new Date(item.timestamp).getTime();
          if (dateFilter === 'today' && itemTime < startOfToday) return false;
          if (dateFilter === 'week' && itemTime < sevenDaysAgo) return false;
          if (dateFilter === 'month' && itemTime < startOfMonth) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'date_asc':
            return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
          case 'amount_desc':
            return b.amount - a.amount;
          case 'amount_asc':
            return a.amount - b.amount;
          case 'category_asc':
            return a.category.localeCompare(b.category);
          case 'date_desc':
          default:
            return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
        }
      });
  }, [expenses, categoryFilter, dateFilter, searchQuery, sortBy]);

  return (
    <section className="page-container" aria-label="Expenses management">
      <div className="expenses-grid">
        {/* Left Column: Add / Edit Expense Form */}
        <div className="panel-card expenses-form-card">
          <div className="panel-card-header">
            <div>
              <h1 className="panel-title">
                {editingExpenseId ? 'Edit Expense' : 'Record Expense'}
              </h1>
              <p className="panel-subtitle">
                Capture high-accuracy GPS coordinates or select an exact pin from the Map.
              </p>
            </div>
            {editingExpenseId && (
              <button
                type="button"
                className="ghost-btn"
                onClick={handleResetForm}
                aria-label="Cancel editing expense"
              >
                <X size={15} aria-hidden="true" />
                Cancel
              </button>
            )}
          </div>

          <form className="search-form" onSubmit={handleSubmit} noValidate>
            <div className="field-group">
              <label htmlFor="expense-title" className="field-label">
                <span>Title</span>
              </label>
              <input
                id="expense-title"
                type="text"
                required
                className="text-input"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g. Filter Coffee & Breakfast"
              />
            </div>

            <div className="form-row-2">
              <div className="field-group">
                <label htmlFor="expense-amount" className="field-label">
                  <span>Amount</span>
                </label>
                <input
                  id="expense-amount"
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  className="text-input tabular-nums"
                  value={form.amount}
                  onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                  placeholder="0.00"
                />
              </div>

              <div className="field-group">
                <label htmlFor="expense-currency" className="field-label">
                  <span>Currency</span>
                </label>
                <select
                  id="expense-currency"
                  className="select-input tabular-nums"
                  value={form.currency}
                  onChange={(e) => setForm((prev) => ({ ...prev, currency: e.target.value }))}
                >
                  {SUPPORTED_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-coords-2">
              <div className="field-group">
                <label htmlFor="expense-category" className="field-label">
                  <span>Category</span>
                </label>
                <select
                  id="expense-category"
                  className="select-input"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, category: e.target.value as ExpenseCategory }))
                  }
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="expense-datetime" className="field-label">
                  <span>Date &amp; Time</span>
                </label>
                <input
                  id="expense-datetime"
                  type="datetime-local"
                  className="text-input tabular-nums"
                  value={form.timestampLocal}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, timestampLocal: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="location-picker-box">
              <div className="field-label" style={{ marginBottom: 8 }}>
                <span>Exact Location</span>
                {form.accuracyMeters !== null && (
                  <span className="accuracy-chip mono-num">
                    GPS {formatAccuracyMeters(form.accuracyMeters)}
                  </span>
                )}
              </div>

              <div className="location-actions-row">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={handleCaptureHighAccuracyGps}
                  disabled={isCapturingGps}
                >
                  {isCapturingGps ? (
                    <Loader2 size={15} className="spin" aria-hidden="true" />
                  ) : (
                    <Crosshair size={15} aria-hidden="true" />
                  )}
                  <span>Use High-Accuracy GPS</span>
                </button>

                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => startPickLocationOnMap(editingExpenseId)}
                >
                  <MapPin size={15} aria-hidden="true" />
                  <span>Select on Map</span>
                </button>
              </div>

              <div className="field-group" style={{ marginTop: 10 }}>
                <label htmlFor="expense-location-name" className="field-label">
                  <span>Place / Street Address</span>
                </label>
                <input
                  id="expense-location-name"
                  type="text"
                  className="text-input"
                  value={form.locationName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, locationName: e.target.value }))
                  }
                  placeholder="e.g. 80 Feet Rd, Koramangala"
                />
              </div>

              <div className="form-coords-2" style={{ marginTop: 8 }}>
                <div className="field-group">
                  <label htmlFor="expense-lat" className="field-label">
                    <span>Latitude (6 dec.)</span>
                  </label>
                  <input
                    id="expense-lat"
                    type="number"
                    step="0.000001"
                    className="text-input mono-num"
                    value={form.latitude}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        latitude: e.target.value,
                        accuracyMeters: null,
                      }))
                    }
                    placeholder="12.935200"
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="expense-lng" className="field-label">
                    <span>Longitude (6 dec.)</span>
                  </label>
                  <input
                    id="expense-lng"
                    type="number"
                    step="0.000001"
                    className="text-input mono-num"
                    value={form.longitude}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        longitude: e.target.value,
                        accuracyMeters: null,
                      }))
                    }
                    placeholder="77.624500"
                  />
                </div>
              </div>

              {gpsStatusMessage && (
                <p className="helper-status-text" role="status">
                  {gpsStatusMessage}
                </p>
              )}
            </div>

            {formError && (
              <div className="inline-error-banner" role="alert">
                {formError}
              </div>
            )}

            <button type="submit" className="primary-submit-btn">
              <Plus size={16} aria-hidden="true" />
              <span>{editingExpenseId ? 'Save Expense Changes' : 'Add Expense'}</span>
            </button>
          </form>
        </div>

        {/* Right Column: Filterable & Sortable Expense Ledger */}
        <div className="panel-card expenses-list-card">
          <div className="panel-card-header">
            <div>
              <h2 className="panel-title">Recorded Expenses</h2>
              <p className="panel-subtitle tabular-nums">
                Showing {filteredAndSortedExpenses.length} of {expenses.length} total entries
              </p>
            </div>
          </div>

          <div className="filters-toolbar" role="region" aria-label="Filter and sort expenses">
            <div className="search-input-icon-wrap">
              <Search size={15} className="search-input-icon" aria-hidden="true" />
              <input
                type="text"
                className="text-input"
                style={{ paddingLeft: 34 }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or address…"
                aria-label="Filter expenses by title or location"
              />
            </div>

            <select
              className="select-input"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | ExpenseCategory)}
              aria-label="Filter by category"
            >
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              className="select-input"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as DateRangeFilter)}
              aria-label="Filter by time range"
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="week">Last 7 Days</option>
              <option value="month">This Month</option>
            </select>

            <select
              className="select-input"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort expenses"
            >
              <option value="date_desc">Date: Newest First</option>
              <option value="date_asc">Date: Oldest First</option>
              <option value="amount_desc">Amount: High to Low</option>
              <option value="amount_asc">Amount: Low to High</option>
              <option value="category_asc">Category: A to Z</option>
            </select>
          </div>

          <div className="expenses-ledger-scroll" role="list" aria-label="Expense entries">
            {filteredAndSortedExpenses.length === 0 ? (
              <div className="state-card">
                <MapPin size={22} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} aria-hidden="true" />
                <h3 style={{ margin: '0 0 6px', fontSize: 'var(--text-base)', fontFamily: 'var(--font-display)' }}>
                  {expenses.length === 0 ? 'No expenses recorded yet' : 'No matching expenses'}
                </h3>
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                  {expenses.length === 0
                    ? 'Add your first expense using the form and attach a GPS position or Map pin.'
                    : 'Adjust your search, category, or date filters to view recorded expenses.'}
                </p>
              </div>
            ) : (
              filteredAndSortedExpenses.map((expense) => {
                const hasCoords = expense.latitude !== null && expense.longitude !== null;
                const isEditing = editingExpenseId === expense.id;

                return (
                  <article
                    key={expense.id}
                    role="listitem"
                    className={`expense-row-card ${isEditing ? 'expense-row-card--editing' : ''}`}
                  >
                    <div className="expense-row-main">
                      <div style={{ minWidth: 0 }}>
                        <div className="expense-row-title-line">
                          <h3 className="expense-row-title">{expense.title}</h3>
                          <span className="category-badge">{expense.category}</span>
                        </div>

                        <div className="expense-row-meta tabular-nums">
                          <span>{formatDateTime(expense.timestamp)}</span>
                          {expense.locationName && (
                            <>
                              <span>&middot;</span>
                              <span>{expense.locationName}</span>
                            </>
                          )}
                        </div>

                        <div className="expense-coords-line">
                          <MapPin size={12} aria-hidden="true" />
                          {hasCoords ? (
                            <span className="mono-num">
                              {formatCoord6(expense.latitude as number)},{' '}
                              {formatCoord6(expense.longitude as number)}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--ink-muted)' }}>No coordinates saved</span>
                          )}
                          {expense.accuracyMeters != null && (
                            <span className="accuracy-chip mono-num">
                              {formatAccuracyMeters(expense.accuracyMeters)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="expense-row-right">
                        <strong className="expense-amount tabular-nums">
                          {formatCurrency(expense.amount, expense.currency)}
                        </strong>

                        <div className="expense-row-actions">
                          {hasCoords && (
                            <>
                              <button
                                type="button"
                                className="icon-chip-btn"
                                onClick={() => viewExpenseOnMap(expense.id)}
                                title="View exact marker on Map"
                                aria-label={`View ${expense.title} on Map`}
                              >
                                <Navigation size={13} aria-hidden="true" />
                                <span>Map</span>
                              </button>
                              <a
                                href={buildGoogleMapsUrl(
                                  expense.latitude as number,
                                  expense.longitude as number
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="icon-chip-btn"
                                style={{ textDecoration: 'none' }}
                                title="Open exact coordinates in Google Maps"
                                aria-label={`Open ${expense.title} in Google Maps`}
                              >
                                <ExternalLink size={12} aria-hidden="true" />
                                <span>Google Maps</span>
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            className="icon-chip-btn"
                            onClick={() => setEditingExpenseId(expense.id)}
                            title="Edit expense"
                            aria-label={`Edit ${expense.title}`}
                          >
                            <Edit3 size={13} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="icon-chip-btn icon-chip-btn--danger"
                            onClick={() => deleteExpense(expense.id)}
                            title="Delete expense"
                            aria-label={`Delete ${expense.title}`}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
