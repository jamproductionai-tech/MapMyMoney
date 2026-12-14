import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  PlusCircle,
  RefreshCw,
  Sparkles,
  Star,
} from 'lucide-react';
import type { MapEnvConfig } from '../config/mapEnv';
import { useExpenseStore } from '../context/ExpenseStoreContext';
import {
  fetchBudgetRecommendations,
  RecommendationApiError,
} from '../services/recommendationApi';
import {
  SUPPORTED_CURRENCIES,
  type ExpenseCategory,
} from '../types/expense';
import type {
  RecommendationCategory,
  RecommendationResponseData,
  RecommendedVenue,
  TierFilter,
} from '../types/recommendation';
import { buildGoogleMapsUrl, formatCoord6, formatCurrency, roundCoord6 } from '../utils/formatters';

interface BudgetRecommendationPageProps {
  envConfig: MapEnvConfig;
}

const CATEGORIES: { value: RecommendationCategory; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'food', label: 'Food' },
  { value: 'entertainment', label: 'Entertainment' },
  { value: 'adventure', label: 'Adventure' },
  { value: 'culture', label: 'Culture' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'nightlife', label: 'Nightlife' },
];

function mapRecommendationCategoryToExpense(rawCategory: string): ExpenseCategory {
  switch (rawCategory.toLowerCase()) {
    case 'food':
      return 'Food & Dining';
    case 'shopping':
      return 'Shopping';
    case 'adventure':
      return 'Travel';
    case 'entertainment':
    case 'culture':
    case 'nightlife':
      return 'Entertainment';
    default:
      return 'Other';
  }
}

function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '—';
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function formatRadius(meters: number): string {
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 1)} km`;
}

export function BudgetRecommendationPage({ envConfig }: BudgetRecommendationPageProps) {
  const {
    expenses,
    budgets,
    gpsPosition,
    setGpsPosition,
    addExpense,
    setRecommendedVenues,
    viewRecommendationOnMap,
    viewAllRecommendationsOnMap,
  } = useExpenseStore();

  // Compute live monthly spend & remaining budget in budgets.currency
  const budgetContext = useMemo(() => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let monthlySpent = 0;
    for (const exp of expenses) {
      if (exp.currency === budgets.currency && new Date(exp.timestamp).getTime() >= startOfMonth) {
        monthlySpent += exp.amount;
      }
    }

    const overallTarget = budgets.overallTarget;
    const remaining = overallTarget - monthlySpent;
    const available = Math.max(0, remaining);

    return {
      currency: budgets.currency,
      overallTarget,
      monthlySpent,
      remainingRaw: remaining,
      availableBudget: available,
      isOverspent: overallTarget > 0 && remaining < 0,
    };
  }, [expenses, budgets]);

  const latestLocatedExpense = useMemo(
    () => expenses.find((e) => e.latitude !== null && e.longitude !== null) ?? null,
    [expenses]
  );

  const [budgetInput, setBudgetInput] = useState<string>(() =>
    String(budgetContext.availableBudget > 0 ? budgetContext.availableBudget : budgets.overallTarget || 1500)
  );
  const [currency, setCurrency] = useState<string>(budgets.currency);
  const [locationMode, setLocationMode] = useState<'text' | 'coords'>(() =>
    gpsPosition || latestLocatedExpense ? 'coords' : 'text'
  );
  const [locationText, setLocationText] = useState<string>(
    latestLocatedExpense?.locationName || ''
  );
  const [latitude, setLatitude] = useState<string>(() => {
    if (gpsPosition) return formatCoord6(gpsPosition.latitude);
    if (latestLocatedExpense?.latitude != null) return formatCoord6(latestLocatedExpense.latitude);
    return formatCoord6(envConfig.defaultLat);
  });
  const [longitude, setLongitude] = useState<string>(() => {
    if (gpsPosition) return formatCoord6(gpsPosition.longitude);
    if (latestLocatedExpense?.longitude != null) return formatCoord6(latestLocatedExpense.longitude);
    return formatCoord6(envConfig.defaultLng);
  });
  const [radius, setRadius] = useState<number>(5000);
  const [category, setCategory] = useState<RecommendationCategory>('all');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resultData, setResultData] = useState<RecommendationResponseData | null>(null);
  const [activeTier, setActiveTier] = useState<TierFilter>('all');
  const [loggedIds, setLoggedIds] = useState<Record<string, boolean>>({});

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSyncRemainingBudget = () => {
    setCurrency(budgetContext.currency);
    setBudgetInput(String(budgetContext.availableBudget > 0 ? budgetContext.availableBudget : 0));
    setErrorMessage(null);
  };

  const handleCaptureGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMessage('High-accuracy geolocation is not supported by this browser.');
      return;
    }

    setIsLocating(true);
    setErrorMessage(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat6 = roundCoord6(position.coords.latitude);
        const lng6 = roundCoord6(position.coords.longitude);
        const acc = Number(position.coords.accuracy.toFixed(1));

        setGpsPosition({
          latitude: lat6,
          longitude: lng6,
          accuracyMeters: acc,
          capturedAt: new Date().toISOString(),
        });
        setLocationMode('coords');
        setLatitude(formatCoord6(lat6));
        setLongitude(formatCoord6(lng6));
        setIsLocating(false);
      },
      () => {
        setIsLocating(false);
        setErrorMessage('Unable to capture GPS location. Enter a neighborhood name or coordinates.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleUseLatestExpenseLocation = () => {
    if (!latestLocatedExpense || latestLocatedExpense.latitude === null || latestLocatedExpense.longitude === null) {
      return;
    }
    setLocationMode('coords');
    setLatitude(formatCoord6(latestLocatedExpense.latitude));
    setLongitude(formatCoord6(latestLocatedExpense.longitude));
    setErrorMessage(null);
  };

  const handleGetRecommendations = useCallback(async () => {
    const parsedBudget = Number(budgetInput);
    if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      setErrorMessage('Enter an available activity budget greater than 0.');
      return;
    }

    const payload: Parameters<typeof fetchBudgetRecommendations>[1] = {
      budget: parsedBudget,
      currency,
      radius,
      category,
      limit: 12,
    };

    if (locationMode === 'coords') {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        setErrorMessage('Enter valid coordinates: latitude (-90..90) and longitude (-180..180).');
        return;
      }
      payload.latitude = roundCoord6(lat);
      payload.longitude = roundCoord6(lng);
    } else {
      const trimmed = locationText.trim();
      if (trimmed.length < 2) {
        setErrorMessage('Enter a neighborhood, city, or street name to get AI recommendations.');
        return;
      }
      payload.location = trimmed;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const data = await fetchBudgetRecommendations(envConfig.apiBaseUrl, payload, controller.signal);
      setResultData(data);
      setRecommendedVenues(data.recommendations);
      setActiveTier('all');
      setLoggedIds({});
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof RecommendationApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Unable to reach the backend AI recommendation endpoint. Ensure the server is running.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [budgetInput, currency, radius, category, locationMode, latitude, longitude, locationText, envConfig.apiBaseUrl]);

  const filteredRecommendations = useMemo(() => {
    if (!resultData) return [];
    if (activeTier === 'all') return resultData.recommendations;
    return resultData.recommendations.filter((item) => item.budgetBreakdown.tierKey === activeTier);
  }, [resultData, activeTier]);

  const handleLogActivityAsExpense = (venue: RecommendedVenue) => {
    const hasCoords = venue.coordinates !== null;
    addExpense({
      title: venue.name,
      amount: venue.pricing.estimatedCost,
      currency: venue.pricing.currency,
      category: mapRecommendationCategoryToExpense(venue.category),
      timestamp: new Date().toISOString(),
      locationName: venue.address,
      latitude: hasCoords ? roundCoord6(venue.coordinates!.latitude) : null,
      longitude: hasCoords ? roundCoord6(venue.coordinates!.longitude) : null,
      accuracyMeters: null,
    });
    setLoggedIds((prev) => ({ ...prev, [venue.id]: true }));
  };

  return (
    <section className="page-container" aria-label="AI budget recommendations">
      <div className="recommendation-page-stack">
        {/* Live Spent vs Remaining Budget Context Strip */}
        <div className="panel-card">
          <div className="tracker-header-row">
            <div>
              <h1 className="panel-title">AI Budget Recommendation</h1>
              <p className="panel-subtitle">
                Gemini suggests real-world activities tailored to what you have spent and what remains in your budget.
              </p>
            </div>

            <button
              type="button"
              className="secondary-btn"
              onClick={handleSyncRemainingBudget}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Use Remaining Budget</span>
            </button>
          </div>

          <div className="budget-context-strip">
            <div className="budget-context-metric">
              <span className="field-label">Monthly Target</span>
              <strong className="tabular-nums" style={{ fontSize: 'var(--text-lg)', fontFamily: 'var(--font-display)' }}>
                {formatCurrency(budgetContext.overallTarget, budgetContext.currency)}
              </strong>
            </div>
            <div className="budget-context-metric">
              <span className="field-label">Already Spent (This Month)</span>
              <strong className="tabular-nums" style={{ fontSize: 'var(--text-lg)', fontFamily: 'var(--font-display)' }}>
                {formatCurrency(budgetContext.monthlySpent, budgetContext.currency)}
              </strong>
            </div>
            <div className="budget-context-metric">
              <span className="field-label">Remaining Available</span>
              <strong
                className="tabular-nums"
                style={{
                  fontSize: 'var(--text-lg)',
                  fontFamily: 'var(--font-display)',
                  color: budgetContext.isOverspent ? 'var(--danger-fg)' : 'var(--tier-budget-fg)',
                }}
              >
                {budgetContext.isOverspent
                  ? `Over by ${formatCurrency(Math.abs(budgetContext.remainingRaw), budgetContext.currency)}`
                  : formatCurrency(budgetContext.availableBudget, budgetContext.currency)}
              </strong>
            </div>
          </div>
        </div>

        {/* Two-Column Query Form + AI Activity Results */}
        <div className="expenses-grid">
          <div className="panel-card">
            <div className="panel-card-header">
              <div>
                <h2 className="panel-title" style={{ fontSize: 'var(--text-lg)' }}>
                  Recommendation Parameters
                </h2>
                <p className="panel-subtitle">
                  Powered by Gemini &amp; synced with your saved expenses.
                </p>
              </div>
            </div>

            <form
              className="search-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleGetRecommendations();
              }}
              noValidate
            >
              <div className="form-row-2">
                <div className="field-group">
                  <label htmlFor="rec-budget" className="field-label">
                    <span>Spendable Budget</span>
                  </label>
                  <input
                    id="rec-budget"
                    type="number"
                    min="1"
                    step="any"
                    required
                    className="text-input tabular-nums"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    placeholder="e.g. 1500"
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="rec-currency" className="field-label">
                    <span>Currency</span>
                  </label>
                  <select
                    id="rec-currency"
                    className="select-input tabular-nums"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    {SUPPORTED_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <div className="field-label">
                  <span>Location</span>
                  <div className="segmented-toggle" role="tablist" aria-label="Recommendation location mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={locationMode === 'text'}
                      className={`segmented-btn ${locationMode === 'text' ? 'segmented-btn--active' : ''}`}
                      onClick={() => setLocationMode('text')}
                    >
                      Area / City
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={locationMode === 'coords'}
                      className={`segmented-btn ${locationMode === 'coords' ? 'segmented-btn--active' : ''}`}
                      onClick={() => setLocationMode('coords')}
                    >
                      Lat / Lng
                    </button>
                  </div>
                </div>

                {locationMode === 'text' ? (
                  <input
                    type="text"
                    className="text-input"
                    value={locationText}
                    onChange={(e) => setLocationText(e.target.value)}
                    placeholder="e.g. Koramangala, Bengaluru"
                    aria-label="Neighborhood or city name"
                  />
                ) : (
                  <div className="form-coords-2">
                    <input
                      type="number"
                      step="0.000001"
                      className="text-input mono-num"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      placeholder="Latitude"
                      aria-label="Latitude"
                    />
                    <input
                      type="number"
                      step="0.000001"
                      className="text-input mono-num"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      placeholder="Longitude"
                      aria-label="Longitude"
                    />
                  </div>
                )}

                <div className="location-actions-row" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={handleCaptureGps}
                    disabled={isLocating}
                  >
                    {isLocating ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <Crosshair size={14} aria-hidden="true" />
                    )}
                    <span>Use GPS</span>
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    disabled={!latestLocatedExpense}
                    onClick={handleUseLatestExpenseLocation}
                    title={
                      latestLocatedExpense
                        ? `Use coordinates from ${latestLocatedExpense.title}`
                        : 'No saved expense has coordinates yet'
                    }
                  >
                    <MapPin size={14} aria-hidden="true" />
                    <span>Last Expense Spot</span>
                  </button>
                </div>
              </div>

              <div className="field-group">
                <div className="field-label">
                  <label htmlFor="rec-radius">Search Radius</label>
                  <span className="mono-num" style={{ color: 'var(--ink-primary)' }}>
                    {formatRadius(radius)}
                  </span>
                </div>
                <input
                  id="rec-radius"
                  type="range"
                  min={500}
                  max={25000}
                  step={500}
                  className="range-slider"
                  value={radius}
                  onChange={(e) => setRadius(Number(e.target.value))}
                />
              </div>

              <div className="field-group">
                <span className="field-label">Activity Category</span>
                <div className="category-pills" role="radiogroup" aria-label="Activity category">
                  {CATEGORIES.map((item) => {
                    const active = category === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`pill-chip ${active ? 'pill-chip--active' : ''}`}
                        onClick={() => setCategory(item.value)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMessage && (
                <div className="inline-error-banner" role="alert">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 2 }}>
                    <AlertCircle size={14} aria-hidden="true" />
                    <span>Recommendation Error</span>
                  </div>
                  {errorMessage}
                </div>
              )}

              <button type="submit" className="primary-submit-btn" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                    <span>Asking Gemini for activities…</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} aria-hidden="true" />
                    <span>Recommend Activities</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Column: AI Activity Results */}
          <div className="panel-card expenses-list-card">
            <div className="panel-card-header">
              <div>
                <h2 className="panel-title" style={{ fontSize: 'var(--text-lg)' }}>
                  AI Activity Suggestions
                </h2>
                <p className="panel-subtitle">
                  {resultData
                    ? `${resultData.summary.totalAffordable} affordable options near ${resultData.query.resolvedLocation.formattedAddress}`
                    : 'Run a search to see tiered activities you can afford right now.'}
                </p>
              </div>
              {resultData && resultData.recommendations.length > 0 && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={viewAllRecommendationsOnMap}
                >
                  <Navigation size={14} aria-hidden="true" />
                  <span>Show All on Map</span>
                </button>
              )}
            </div>

            {resultData && (
              <div className="tier-filter-tabs" role="tablist" aria-label="Filter recommendations by tier">
                {(
                  [
                    { key: 'all', label: `All (${resultData.summary.totalAffordable})` },
                    { key: 'budget_friendly', label: `Budget Friendly (${resultData.summary.tierCounts.budgetFriendly})` },
                    { key: 'fully_covered', label: `Fully Covered (${resultData.summary.tierCounts.fullyCovered})` },
                    { key: 'splurge', label: `Splurge (${resultData.summary.tierCounts.splurge})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTier === tab.key}
                    className={`pill-chip tabular-nums ${activeTier === tab.key ? 'pill-chip--active' : ''}`}
                    onClick={() => setActiveTier(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <div className="expenses-ledger-scroll">
              {isLoading ? (
                [1, 2, 3].map((idx) => (
                  <div key={idx} className="skeleton-card">
                    <div className="skeleton-line" style={{ width: '62%', height: 15, marginBottom: 8 }} />
                    <div className="skeleton-line" style={{ width: '45%', marginBottom: 12 }} />
                    <div className="skeleton-line" style={{ width: '100%', height: 6, marginBottom: 10 }} />
                    <div className="skeleton-line" style={{ width: '35%' }} />
                  </div>
                ))
              ) : !resultData ? (
                <div className="state-card">
                  <Sparkles size={22} style={{ color: 'var(--accent-primary)', marginBottom: 8 }} aria-hidden="true" />
                  <h3 style={{ margin: '0 0 6px', fontSize: 'var(--text-base)', fontFamily: 'var(--font-display)' }}>
                    Ready for personalized AI picks
                  </h3>
                  <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                    Click <strong>Recommend Activities</strong> to ask Gemini what you can do nearby with your remaining budget, then log any pick straight to your Expenses &amp; Map.
                  </p>
                </div>
              ) : filteredRecommendations.length === 0 ? (
                <div className="state-card">
                  <MapPin size={22} style={{ color: 'var(--ink-muted)', marginBottom: 8 }} aria-hidden="true" />
                  <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                    {resultData.summary.filteredOutOverBudget > 0
                      ? `${resultData.summary.filteredOutOverBudget} venues exceeded your budget. Try increasing the budget or switching tiers.`
                      : 'No activities matched this filter. Try expanding the radius or switching to All.'}
                  </p>
                </div>
              ) : (
                filteredRecommendations.map((venue) => {
                  const isLogged = Boolean(loggedIds[venue.id]);
                  const hasCoords = venue.coordinates !== null;

                  return (
                    <article key={venue.id} className="expense-row-card">
                      <div className="expense-row-main">
                        <div style={{ minWidth: 0 }}>
                          <div className="expense-row-title-line">
                            <h3 className="expense-row-title">{venue.name}</h3>
                            <span className={`tier-badge tier-badge--${venue.budgetBreakdown.tierKey}`}>
                              {venue.budgetBreakdown.tier}
                            </span>
                            <span className="category-badge">{venue.category}</span>
                          </div>

                          <p style={{ margin: '4px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                            {venue.address}
                          </p>

                          {venue.description && (
                            <p style={{ margin: '6px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-secondary)' }}>
                              {venue.description}
                            </p>
                          )}

                          <div className="expense-coords-line tabular-nums" style={{ marginTop: 8 }}>
                            {venue.rating !== null && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Star size={12} fill="#f59e0b" color="#f59e0b" aria-hidden="true" />
                                {venue.rating.toFixed(1)}
                              </span>
                            )}
                            <span>&middot;</span>
                            <span className="mono-num">{formatDistance(venue.distanceMeters)}</span>
                            {hasCoords && (
                              <>
                                <span>&middot;</span>
                                <span className="mono-num">
                                  {formatCoord6(venue.coordinates!.latitude)},{' '}
                                  {formatCoord6(venue.coordinates!.longitude)}
                                </span>
                                {venue.coordinateSource === 'osm_verified' && (
                                  <span className="accuracy-chip">OSM Verified</span>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <div className="expense-row-right">
                          <strong className="expense-amount tabular-nums">
                            {venue.pricing.estimatedCost === 0
                              ? 'Free'
                              : formatCurrency(venue.pricing.estimatedCost, venue.pricing.currency)}
                          </strong>
                          <span className="tabular-nums" style={{ fontSize: 'var(--text-2xs)', color: 'var(--ink-muted)' }}>
                            {formatCurrency(venue.budgetBreakdown.remainingBudget, venue.pricing.currency)} left
                          </span>

                          <div className="expense-row-actions">
                            {hasCoords && (
                              <>
                                <button
                                  type="button"
                                  className="icon-chip-btn"
                                  onClick={() => viewRecommendationOnMap(venue.id)}
                                >
                                  <Navigation size={12} aria-hidden="true" />
                                  <span>Map</span>
                                </button>
                                <a
                                  href={buildGoogleMapsUrl(
                                    venue.coordinates!.latitude,
                                    venue.coordinates!.longitude
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="icon-chip-btn"
                                  style={{ textDecoration: 'none' }}
                                >
                                  <ExternalLink size={12} aria-hidden="true" />
                                  <span>Google Maps</span>
                                </a>
                              </>
                            )}
                            <button
                              type="button"
                              className="icon-chip-btn"
                              disabled={isLogged}
                              onClick={() => handleLogActivityAsExpense(venue)}
                              style={
                                isLogged
                                  ? {
                                      background: 'var(--tier-budget-bg)',
                                      color: 'var(--tier-budget-fg)',
                                      borderColor: 'var(--tier-budget-border)',
                                    }
                                  : undefined
                              }
                            >
                              {isLogged ? (
                                <>
                                  <Check size={12} aria-hidden="true" />
                                  <span>Logged</span>
                                </>
                              ) : (
                                <>
                                  <PlusCircle size={12} aria-hidden="true" />
                                  <span>Log Expense</span>
                                </>
                              )}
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
      </div>
    </section>
  );
}
