import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Check,
  Crosshair,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  PlusCircle,
  X,
} from 'lucide-react';
import type { MapEnvConfig } from '../config/mapEnv';
import { useExpenseStore } from '../context/ExpenseStoreContext';
import { reverseGeocodePoint } from '../services/expenseStorage';
import type { ExpenseCategory, PrecisionPin } from '../types/expense';
import {
  buildGoogleMapsUrl,
  formatAccuracyMeters,
  formatCoord6,
  formatCurrency,
  formatDateTime,
  roundCoord6,
} from '../utils/formatters';
import {
  buildExpenseTooltipHtml,
  buildRecommendationTooltipHtml,
  createExpenseDivIcon,
  createGpsPositionDivIcon,
  createPrecisionPinDivIcon,
  createRecommendationDivIcon,
} from '../utils/markerIcons';

interface MapPageProps {
  envConfig: MapEnvConfig;
}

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

export function MapPage({ envConfig }: MapPageProps) {
  const {
    expenses,
    recommendedVenues,
    editingExpenseId,
    isPickingForExpenseForm,
    focusedMapExpenseId,
    setFocusedMapExpenseId,
    focusedRecommendationId,
    setFocusedRecommendationId,
    focusedCoordinates,
    clearFocusedCoordinates,
    gpsPosition,
    setGpsPosition,
    setEditingExpenseId,
    setActivePage,
    addExpense,
    applyMapPinToForm,
    attachPinToExistingExpense,
  } = useExpenseStore();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const expenseLayerRef = useRef<L.LayerGroup | null>(null);
  const recommendationLayerRef = useRef<L.LayerGroup | null>(null);
  const gpsLayerRef = useRef<L.LayerGroup | null>(null);
  const precisionMarkerRef = useRef<L.Marker | null>(null);
  const geocodeAbortRef = useRef<AbortController | null>(null);

  const [currentZoom, setCurrentZoom] = useState<number>(envConfig.defaultZoom);
  const [selectedExpenseId, setSelectedExpenseId] = useState<string | null>(focusedMapExpenseId);
  const [selectedRecId, setSelectedRecId] = useState<string | null>(focusedRecommendationId);
  const [loggedRecIds, setLoggedRecIds] = useState<Record<string, boolean>>({});
  const [precisionPin, setPrecisionPin] = useState<PrecisionPin | null>(null);
  const [isResolvingPinLabel, setIsResolvingPinLabel] = useState<boolean>(false);
  const [attachTargetId, setAttachTargetId] = useState<string>('');
  const [attachConfirmation, setAttachConfirmation] = useState<string | null>(null);
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [tileErrorCount, setTileErrorCount] = useState<number>(0);

  const mappableExpenses = useMemo(
    () =>
      expenses.filter(
        (item) =>
          item.latitude !== null &&
          item.longitude !== null &&
          Number.isFinite(item.latitude) &&
          Number.isFinite(item.longitude)
      ),
    [expenses]
  );

  const mappableRecommendations = useMemo(
    () =>
      recommendedVenues.filter(
        (item) =>
          item.coordinates !== null &&
          Number.isFinite(item.coordinates.latitude) &&
          Number.isFinite(item.coordinates.longitude)
      ),
    [recommendedVenues]
  );

  const selectedExpense = useMemo(
    () => mappableExpenses.find((item) => item.id === selectedExpenseId) ?? null,
    [mappableExpenses, selectedExpenseId]
  );

  const selectedRecommendation = useMemo(
    () => mappableRecommendations.find((item) => item.id === selectedRecId) ?? null,
    [mappableRecommendations, selectedRecId]
  );

  useEffect(() => {
    if (expenses.length > 0 && !attachTargetId) {
      setAttachTargetId(editingExpenseId || expenses[0]?.id || '');
    }
  }, [expenses, editingExpenseId, attachTargetId]);

  const resolvePinAddress = useCallback(async (lat6: number, lng6: number) => {
    geocodeAbortRef.current?.abort();
    const controller = new AbortController();
    geocodeAbortRef.current = controller;

    setIsResolvingPinLabel(true);
    const label = await reverseGeocodePoint(lat6, lng6, controller.signal);
    if (!controller.signal.aborted) {
      setPrecisionPin((prev) =>
        prev && prev.latitude === lat6 && prev.longitude === lng6
          ? { ...prev, locationName: label }
          : prev
      );
      setIsResolvingPinLabel(false);
    }
  }, []);

  const placeOrMovePrecisionPin = useCallback(
    (rawLat: number, rawLng: number, fetchAddress = true) => {
      const lat6 = roundCoord6(rawLat);
      const lng6 = roundCoord6(rawLng);
      setAttachConfirmation(null);
      setPrecisionPin((prev) => ({
        latitude: lat6,
        longitude: lng6,
        locationName:
          prev?.locationName && !fetchAddress
            ? prev.locationName
            : `Pinned (${formatCoord6(lat6)}, ${formatCoord6(lng6)})`,
        accuracyMeters: null,
      }));
      if (fetchAddress) {
        void resolvePinAddress(lat6, lng6);
      }
    },
    [resolvePinAddress]
  );

  const placeOrMoveRef = useRef(placeOrMovePrecisionPin);
  placeOrMoveRef.current = placeOrMovePrecisionPin;

  // SSR-safe Leaflet initialization & cleanup
  useEffect(() => {
    if (typeof window === 'undefined' || !containerRef.current) {
      return;
    }
    if (mapRef.current) {
      return;
    }

    const containerEl = containerRef.current as HTMLDivElement & { _leaflet_id?: number };
    if (containerEl._leaflet_id) {
      delete containerEl._leaflet_id;
    }

    const initialCenter: [number, number] = gpsPosition
      ? [gpsPosition.latitude, gpsPosition.longitude]
      : [envConfig.defaultLat, envConfig.defaultLng];

    const map = L.map(containerEl, {
      center: initialCenter,
      zoom: envConfig.defaultZoom,
      zoomControl: false,
      attributionControl: false,
      fadeAnimation: false,
      preferCanvas: true,
    });

    const tileLayer = L.tileLayer(envConfig.tileUrl, {
      attribution: envConfig.attribution,
      maxZoom: 19,
    }).addTo(map);

    let loadedTile = false;
    const handleTileLoad = () => {
      loadedTile = true;
      setTileErrorCount(0);
    };
    const handleTileError = () => {
      if (!loadedTile) {
        setTileErrorCount((prev) => prev + 1);
      }
    };
    tileLayer.on('tileload', handleTileLoad);
    tileLayer.on('tileerror', handleTileError);

    const gpsLayer = L.layerGroup().addTo(map);
    const recommendationLayer = L.layerGroup().addTo(map);
    const expenseLayer = L.layerGroup().addTo(map);

    const handleZoomEnd = () => {
      setCurrentZoom(map.getZoom());
    };

    const handleMapClick = (event: L.LeafletMouseEvent) => {
      placeOrMoveRef.current(event.latlng.lat, event.latlng.lng, true);
    };

    map.on('zoomend', handleZoomEnd);
    map.on('click', handleMapClick);
    setCurrentZoom(map.getZoom());

    mapRef.current = map;
    gpsLayerRef.current = gpsLayer;
    recommendationLayerRef.current = recommendationLayer;
    expenseLayerRef.current = expenseLayer;

    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ pan: false });
          })
        : null;
    resizeObserver?.observe(containerEl);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      geocodeAbortRef.current?.abort();
      tileLayer.off('tileload', handleTileLoad);
      tileLayer.off('tileerror', handleTileError);
      map.off('zoomend', handleZoomEnd);
      map.off('click', handleMapClick);
      gpsLayer.clearLayers();
      recommendationLayer.clearLayers();
      expenseLayer.clearLayers();
      precisionMarkerRef.current?.remove();
      precisionMarkerRef.current = null;
      map.remove();
      if (containerEl._leaflet_id) {
        delete containerEl._leaflet_id;
      }
      mapRef.current = null;
      gpsLayerRef.current = null;
      recommendationLayerRef.current = null;
      expenseLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envConfig]);

  // Render exact-coordinate saved expense markers (NO clustering, NO rounding, NO snapping)
  useEffect(() => {
    const expenseLayer = expenseLayerRef.current;
    if (!expenseLayer) return;

    expenseLayer.clearLayers();

    for (const expense of mappableExpenses) {
      if (expense.latitude === null || expense.longitude === null) continue;
      const isSelected = expense.id === selectedExpenseId;

      const marker = L.marker([expense.latitude, expense.longitude], {
        icon: createExpenseDivIcon(expense, isSelected),
        zIndexOffset: isSelected ? 1050 : 500,
      });

      marker.bindTooltip(buildExpenseTooltipHtml(expense), {
        direction: 'top',
        offset: [0, -34],
        className: 'mmm-tooltip',
      });

      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        setSelectedRecId(null);
        setFocusedRecommendationId(null);
        setSelectedExpenseId(expense.id);
        setFocusedMapExpenseId(expense.id);
      });

      marker.addTo(expenseLayer);
    }
  }, [mappableExpenses, selectedExpenseId, setFocusedMapExpenseId, setFocusedRecommendationId]);

  // Render exact-coordinate AI recommended activity markers (NO clustering, NO rounding, NO snapping)
  useEffect(() => {
    const recommendationLayer = recommendationLayerRef.current;
    if (!recommendationLayer) return;

    recommendationLayer.clearLayers();

    for (const venue of mappableRecommendations) {
      if (!venue.coordinates) continue;
      const isSelected = venue.id === selectedRecId;

      const marker = L.marker([venue.coordinates.latitude, venue.coordinates.longitude], {
        icon: createRecommendationDivIcon(venue, isSelected),
        zIndexOffset: isSelected ? 1050 : 420,
      });

      marker.bindTooltip(buildRecommendationTooltipHtml(venue), {
        direction: 'top',
        offset: [0, -34],
        className: 'mmm-tooltip',
      });

      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        setSelectedExpenseId(null);
        setFocusedMapExpenseId(null);
        setSelectedRecId(venue.id);
        setFocusedRecommendationId(venue.id);
      });

      marker.addTo(recommendationLayer);
    }
  }, [mappableRecommendations, selectedRecId, setFocusedMapExpenseId, setFocusedRecommendationId]);

  // Render high-accuracy GPS position & accuracy radius circle (in meters)
  useEffect(() => {
    const gpsLayer = gpsLayerRef.current;
    if (!gpsLayer) return;

    gpsLayer.clearLayers();
    if (!gpsPosition) return;

    const center: L.LatLngExpression = [gpsPosition.latitude, gpsPosition.longitude];

    L.circle(center, {
      radius: gpsPosition.accuracyMeters,
      color: '#4f46e5',
      weight: 1.5,
      dashArray: '5 5',
      fillColor: '#4f46e5',
      fillOpacity: 0.1,
      interactive: false,
    }).addTo(gpsLayer);

    const gpsMarker = L.marker(center, {
      icon: createGpsPositionDivIcon(gpsPosition.accuracyMeters),
      interactive: false,
      zIndexOffset: 800,
    });
    gpsMarker.addTo(gpsLayer);
  }, [gpsPosition]);

  // Render / update draggable precision pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!precisionPin) {
      if (precisionMarkerRef.current) {
        precisionMarkerRef.current.remove();
        precisionMarkerRef.current = null;
      }
      return;
    }

    if (!precisionMarkerRef.current) {
      const marker = L.marker([precisionPin.latitude, precisionPin.longitude], {
        icon: createPrecisionPinDivIcon(),
        draggable: true,
        zIndexOffset: 1100,
      }).addTo(map);

      marker.on('drag', () => {
        const pos = marker.getLatLng();
        const lat6 = roundCoord6(pos.lat);
        const lng6 = roundCoord6(pos.lng);
        setPrecisionPin((prev) =>
          prev
            ? {
                ...prev,
                latitude: lat6,
                longitude: lng6,
              }
            : null
        );
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        placeOrMoveRef.current(pos.lat, pos.lng, true);
      });

      precisionMarkerRef.current = marker;
    } else {
      const currentPos = precisionMarkerRef.current.getLatLng();
      if (
        roundCoord6(currentPos.lat) !== precisionPin.latitude ||
        roundCoord6(currentPos.lng) !== precisionPin.longitude
      ) {
        precisionMarkerRef.current.setLatLng([precisionPin.latitude, precisionPin.longitude]);
      }
    }
  }, [precisionPin]);

  // Focus map when navigated from Expenses, Tracker, or Budget Recommendation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (focusedMapExpenseId) {
      setSelectedExpenseId(focusedMapExpenseId);
      setSelectedRecId(null);
      const target = mappableExpenses.find((item) => item.id === focusedMapExpenseId);
      if (target && target.latitude !== null && target.longitude !== null) {
        map.flyTo([target.latitude, target.longitude], Math.max(map.getZoom(), 16), {
          duration: 0.7,
        });
      }
    }
  }, [focusedMapExpenseId, mappableExpenses]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (focusedRecommendationId) {
      setSelectedRecId(focusedRecommendationId);
      setSelectedExpenseId(null);
      const target = mappableRecommendations.find((item) => item.id === focusedRecommendationId);
      if (target?.coordinates) {
        map.flyTo([target.coordinates.latitude, target.coordinates.longitude], Math.max(map.getZoom(), 16), {
          duration: 0.7,
        });
      }
    } else if (mappableRecommendations.length > 0 && !focusedMapExpenseId && !focusedCoordinates) {
      const bounds = L.latLngBounds(
        mappableRecommendations.map(
          (v) => [v.coordinates!.latitude, v.coordinates!.longitude] as L.LatLngExpression
        )
      );
      map.flyToBounds(bounds, { padding: [64, 64], maxZoom: 16, duration: 0.75 });
    }
  }, [focusedRecommendationId, mappableRecommendations, focusedMapExpenseId, focusedCoordinates]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusedCoordinates) return;
    map.flyTo([focusedCoordinates.latitude, focusedCoordinates.longitude], 17, {
      duration: 0.7,
    });
    clearFocusedCoordinates();
  }, [focusedCoordinates, clearFocusedCoordinates]);

  // Escape key closes info card or clears pin
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (selectedExpenseId) {
          setSelectedExpenseId(null);
        } else if (selectedRecId) {
          setSelectedRecId(null);
        } else if (precisionPin) {
          setPrecisionPin(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedExpenseId, selectedRecId, precisionPin]);

  const handleCenterHighAccuracyGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('High-accuracy geolocation is not supported by this browser.');
      return;
    }

    setIsLocatingGps(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat6 = roundCoord6(position.coords.latitude);
        const lng6 = roundCoord6(position.coords.longitude);
        const accuracyMeters = Number(position.coords.accuracy.toFixed(1));

        setGpsPosition({
          latitude: lat6,
          longitude: lng6,
          accuracyMeters,
          capturedAt: new Date().toISOString(),
        });

        mapRef.current?.flyTo([lat6, lng6], 17, { duration: 0.75 });
        setIsLocatingGps(false);
      },
      (err) => {
        setIsLocatingGps(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'GPS permission denied. Enable location permissions in your browser.'
            : 'Unable to acquire high-accuracy GPS position.'
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  const handleFitAllMarkers = () => {
    const map = mapRef.current;
    if (!map) return;

    const points: L.LatLngExpression[] = [
      ...mappableExpenses.map((e) => [e.latitude as number, e.longitude as number] as L.LatLngExpression),
      ...mappableRecommendations.map(
        (v) => [v.coordinates!.latitude, v.coordinates!.longitude] as L.LatLngExpression
      ),
    ];
    if (gpsPosition) {
      points.push([gpsPosition.latitude, gpsPosition.longitude]);
    }
    if (precisionPin) {
      points.push([precisionPin.latitude, precisionPin.longitude]);
    }

    if (points.length >= 2) {
      map.flyToBounds(L.latLngBounds(points), {
        padding: [64, 64],
        maxZoom: 17,
        duration: 0.75,
      });
    } else if (points.length === 1 && points[0]) {
      map.flyTo(points[0], 16, { duration: 0.75 });
    }
  };

  const handleAttachToExisting = () => {
    if (!precisionPin || !attachTargetId) return;
    attachPinToExistingExpense(attachTargetId, precisionPin);
    const attached = expenses.find((item) => item.id === attachTargetId);
    setAttachConfirmation(`Updated "${attached?.title || 'expense'}" with exact coordinates.`);
    setSelectedExpenseId(attachTargetId);
    setSelectedRecId(null);
  };

  const handleLogSelectedRecommendation = () => {
    if (!selectedRecommendation) return;
    const coords = selectedRecommendation.coordinates;
    const created = addExpense({
      title: selectedRecommendation.name,
      amount: selectedRecommendation.pricing.estimatedCost,
      currency: selectedRecommendation.pricing.currency,
      category: mapRecommendationCategoryToExpense(selectedRecommendation.category),
      timestamp: new Date().toISOString(),
      locationName: selectedRecommendation.address,
      latitude: coords ? roundCoord6(coords.latitude) : null,
      longitude: coords ? roundCoord6(coords.longitude) : null,
      accuracyMeters: null,
    });
    setLoggedRecIds((prev) => ({ ...prev, [selectedRecommendation.id]: true }));
    setSelectedRecId(null);
    setSelectedExpenseId(created.id);
  };

  return (
    <section className="map-page-container" aria-label="Interactive expense map">
      <div ref={containerRef} className="map-canvas map-canvas--pin-mode" />

      {/* Top Instruction / GPS Accuracy Status Pill */}
      <div className="map-top-status-bar">
        <div className="map-status-pill">
          <MapPin size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} aria-hidden="true" />
          <span>
            {isPickingForExpenseForm
              ? 'Click or drag pin anywhere on the map to set the exact expense coordinates'
              : `Exact pins: ${mappableExpenses.length} expense${mappableExpenses.length === 1 ? '' : 's'} • ${mappableRecommendations.length} AI pick${mappableRecommendations.length === 1 ? '' : 's'} • Click map to drop pin`}
          </span>
          {gpsPosition && (
            <span className="accuracy-chip mono-num" aria-label="GPS accuracy radius">
              GPS {formatAccuracyMeters(gpsPosition.accuracyMeters)}
            </span>
          )}
        </div>

        {gpsError && (
          <div className="inline-error-banner" style={{ marginTop: 8, maxWidth: 420 }} role="alert">
            {gpsError}
          </div>
        )}
      </div>

      {/* Custom Map HUD Controls */}
      <nav className="map-hud-controls" aria-label="Map controls">
        <div className="hud-group">
          <button
            type="button"
            className="hud-btn"
            onClick={() => mapRef.current?.zoomIn(1, { animate: true })}
            aria-label="Zoom in map"
            title="Zoom in"
          >
            <Plus size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => mapRef.current?.zoomOut(1, { animate: true })}
            aria-label="Zoom out map"
            title="Zoom out"
          >
            <Minus size={18} aria-hidden="true" />
          </button>
          <div className="hud-zoom-readout tabular-nums" aria-label={`Zoom level ${currentZoom}`}>
            Z{currentZoom}
          </div>
        </div>

        <div className="hud-group">
          <button
            type="button"
            className="hud-btn"
            onClick={handleCenterHighAccuracyGps}
            disabled={isLocatingGps}
            aria-label="Center on my current high-accuracy GPS position"
            title="Center on high-accuracy GPS"
          >
            {isLocatingGps ? (
              <Loader2 size={17} className="spin" aria-hidden="true" />
            ) : (
              <Crosshair size={18} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={handleFitAllMarkers}
            disabled={
              mappableExpenses.length === 0 &&
              mappableRecommendations.length === 0 &&
              !gpsPosition &&
              !precisionPin
            }
            aria-label="Fit all saved markers in view"
            title="Fit all markers"
          >
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        </div>
      </nav>

      {/* Precision Pin Drawer (click/drag anywhere on map) */}
      {precisionPin && (
        <aside className="map-floating-card map-precision-card" aria-label="Precision pin coordinates">
          <div className="floating-card-header">
            <div>
              <span className="category-badge">Precision Pin</span>
              <h2 className="floating-card-title mono-num" style={{ marginTop: 4 }}>
                {formatCoord6(precisionPin.latitude)}, {formatCoord6(precisionPin.longitude)}
              </h2>
            </div>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setPrecisionPin(null)}
              aria-label="Remove precision pin"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="field-group" style={{ marginTop: 10 }}>
            <label htmlFor="precision-pin-label" className="field-label">
              <span>Street Address / Place Label</span>
              {isResolvingPinLabel && <span style={{ color: 'var(--accent-primary)' }}>Resolving…</span>}
            </label>
            <input
              id="precision-pin-label"
              type="text"
              className="text-input"
              value={precisionPin.locationName}
              onChange={(e) =>
                setPrecisionPin((prev) => (prev ? { ...prev, locationName: e.target.value } : null))
              }
            />
          </div>

          <div className="precision-actions-stack">
            <button
              type="button"
              className="primary-submit-btn"
              onClick={() => applyMapPinToForm(precisionPin)}
            >
              <Check size={16} aria-hidden="true" />
              <span>
                {isPickingForExpenseForm && editingExpenseId
                  ? 'Apply Coordinates to Edited Expense'
                  : isPickingForExpenseForm
                    ? 'Use Coordinates for New Expense'
                    : 'Attach to New Expense'}
              </span>
            </button>

            <a
              href={buildGoogleMapsUrl(precisionPin.latitude, precisionPin.longitude)}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Verify in Google Maps</span>
            </a>

            {expenses.length > 0 && (
              <div className="attach-existing-row">
                <select
                  className="select-input"
                  value={attachTargetId}
                  onChange={(e) => setAttachTargetId(e.target.value)}
                  aria-label="Choose existing expense to attach coordinates"
                >
                  {expenses.map((exp) => (
                    <option key={exp.id} value={exp.id}>
                      {exp.title} ({formatCurrency(exp.amount, exp.currency)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ flexShrink: 0 }}
                  onClick={handleAttachToExisting}
                >
                  Attach
                </button>
              </div>
            )}

            {attachConfirmation && (
              <p className="helper-status-text" role="status">
                {attachConfirmation}
              </p>
            )}
          </div>
        </aside>
      )}

      {/* Selected Expense Inline Info Card */}
      {selectedExpense && (
        <aside className="map-floating-card map-expense-info-card" aria-label={`Expense details for ${selectedExpense.title}`}>
          <div className="floating-card-header">
            <div style={{ minWidth: 0 }}>
              <span className="category-badge">{selectedExpense.category}</span>
              <h2 className="floating-card-title" style={{ marginTop: 4 }}>
                {selectedExpense.title}
              </h2>
            </div>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setSelectedExpenseId(null)}
              aria-label="Close expense info card"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="info-card-amount-row">
            <strong className="tabular-nums" style={{ fontSize: 'var(--text-xl)', fontFamily: 'var(--font-display)' }}>
              {formatCurrency(selectedExpense.amount, selectedExpense.currency)}
            </strong>
            <span className="tabular-nums" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
              {formatDateTime(selectedExpense.timestamp)}
            </span>
          </div>

          {selectedExpense.locationName && (
            <p className="info-card-address">{selectedExpense.locationName}</p>
          )}

          <div className="info-card-coords-box">
            <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 600, color: 'var(--ink-muted)' }}>
              EXACT COORDINATES
            </span>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
              <span className="mono-num" style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                {formatCoord6(selectedExpense.latitude as number)},{' '}
                {formatCoord6(selectedExpense.longitude as number)}
              </span>
              {selectedExpense.accuracyMeters != null && (
                <span className="accuracy-chip mono-num">
                  {formatAccuracyMeters(selectedExpense.accuracyMeters)}
                </span>
              )}
            </div>
          </div>

          <div className="location-actions-row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setEditingExpenseId(selectedExpense.id);
                setActivePage('expenses');
              }}
            >
              <Edit3 size={14} aria-hidden="true" />
              <span>Edit Expense</span>
            </button>

            <a
              href={buildGoogleMapsUrl(
                selectedExpense.latitude as number,
                selectedExpense.longitude as number
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Google Maps</span>
            </a>
          </div>
        </aside>
      )}

      {/* Selected AI Recommendation Inline Info Card */}
      {selectedRecommendation && selectedRecommendation.coordinates && (
        <aside
          className="map-floating-card map-expense-info-card"
          aria-label={`AI recommendation details for ${selectedRecommendation.name}`}
        >
          <div className="floating-card-header">
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="category-badge" style={{ background: 'rgba(109, 40, 217, 0.12)', color: '#6d28d9' }}>
                  AI Pick &middot; {selectedRecommendation.category}
                </span>
                <span className={`tier-badge tier-badge--${selectedRecommendation.budgetBreakdown.tierKey}`}>
                  {selectedRecommendation.budgetBreakdown.tier}
                </span>
              </div>
              <h2 className="floating-card-title" style={{ marginTop: 6 }}>
                {selectedRecommendation.name}
              </h2>
            </div>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setSelectedRecId(null)}
              aria-label="Close AI recommendation card"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="info-card-amount-row">
            <strong className="tabular-nums" style={{ fontSize: 'var(--text-xl)', fontFamily: 'var(--font-display)' }}>
              {selectedRecommendation.pricing.estimatedCost === 0
                ? 'Free'
                : formatCurrency(
                    selectedRecommendation.pricing.estimatedCost,
                    selectedRecommendation.pricing.currency
                  )}
            </strong>
            <span className="tabular-nums" style={{ fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
              {formatCurrency(
                selectedRecommendation.budgetBreakdown.remainingBudget,
                selectedRecommendation.pricing.currency
              )}{' '}
              left
            </span>
          </div>

          <p className="info-card-address">{selectedRecommendation.address}</p>
          {selectedRecommendation.description && (
            <p className="info-card-address" style={{ color: 'var(--ink-primary)' }}>
              {selectedRecommendation.description}
            </p>
          )}

          <div className="info-card-coords-box">
            <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 600, color: 'var(--ink-muted)' }}>
              EXACT COORDINATES
            </span>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 }}>
              <span className="mono-num" style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                {formatCoord6(selectedRecommendation.coordinates.latitude)},{' '}
                {formatCoord6(selectedRecommendation.coordinates.longitude)}
              </span>
              {selectedRecommendation.coordinateSource === 'osm_verified' && (
                <span className="accuracy-chip">OSM Verified</span>
              )}
            </div>
          </div>

          <div className="location-actions-row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="primary-submit-btn"
              style={{ height: 36, fontSize: 'var(--text-xs)' }}
              disabled={Boolean(loggedRecIds[selectedRecommendation.id])}
              onClick={handleLogSelectedRecommendation}
            >
              <PlusCircle size={14} aria-hidden="true" />
              <span>{loggedRecIds[selectedRecommendation.id] ? 'Logged' : 'Log Expense'}</span>
            </button>

            <a
              href={buildGoogleMapsUrl(
                selectedRecommendation.coordinates.latitude,
                selectedRecommendation.coordinates.longitude
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Google Maps</span>
            </a>
          </div>
        </aside>
      )}

      {/* Map Tile Attribution */}
      <div
        className="map-attribution-pill"
        role="contentinfo"
        aria-label="Map tile attribution"
        dangerouslySetInnerHTML={{ __html: envConfig.attribution }}
      />

      {tileErrorCount >= 3 && (
        <div
          role="status"
          className="inline-error-banner"
          style={{ position: 'absolute', bottom: 56, right: 16, zIndex: 24, maxWidth: 320 }}
        >
          Map tiles could not be loaded. Check your network connection or{' '}
          <code>VITE_LEAFLET_TILE_URL</code> in <code>client/.env</code>.
        </div>
      )}
    </section>
  );
}
