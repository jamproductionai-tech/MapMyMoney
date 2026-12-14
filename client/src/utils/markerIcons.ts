import L from 'leaflet';
import type { ExpenseCategory, ExpenseRecord } from '../types/expense';
import type { RecommendedVenue } from '../types/recommendation';
import { formatCoord6, formatCurrency } from './formatters';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCategoryColorClass(category: ExpenseCategory): string {
  switch (category) {
    case 'Food & Dining':
    case 'Groceries':
      return 'mmm-marker--budget_friendly';
    case 'Transport':
    case 'Utilities':
    case 'Health':
      return 'mmm-marker--fully_covered';
    case 'Entertainment':
    case 'Shopping':
    case 'Travel':
    case 'Other':
    default:
      return 'mmm-marker--splurge';
  }
}

export function createExpenseDivIcon(expense: ExpenseRecord, isSelected: boolean): L.DivIcon {
  const amountLabel = formatCurrency(expense.amount, expense.currency);
  const colorClass = getCategoryColorClass(expense.category);
  const selectedClass = isSelected ? 'mmm-marker--selected' : '';
  const pulseHtml = isSelected ? '<span class="mmm-pulse-ring" aria-hidden="true"></span>' : '';

  return L.divIcon({
    className: 'mmm-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `
      <div class="mmm-marker ${colorClass} ${selectedClass}" role="button" aria-label="${escapeHtml(expense.title)}, ${escapeHtml(amountLabel)}">
        ${pulseHtml}
        <span class="tabular-nums">${escapeHtml(amountLabel)}</span>
      </div>
    `,
  });
}

export function createPrecisionPinDivIcon(): L.DivIcon {
  return L.divIcon({
    className: 'mmm-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `
      <div class="mmm-precision-pin" role="img" aria-label="Draggable precision pin">
        <div class="mmm-precision-head">
          <span class="mmm-precision-core"></span>
        </div>
        <div class="mmm-precision-needle"></div>
      </div>
    `,
  });
}

export function createGpsPositionDivIcon(accuracyMeters: number): L.DivIcon {
  return L.divIcon({
    className: 'mmm-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `
      <div class="mmm-user-pin-wrap" role="img" aria-label="Your GPS position, accuracy ${Math.round(accuracyMeters)} meters">
        <span class="mmm-user-label tabular-nums">GPS ±${accuracyMeters < 10 ? accuracyMeters.toFixed(1) : Math.round(accuracyMeters)}m</span>
        <div class="mmm-user-dot"></div>
      </div>
    `,
  });
}

export function buildExpenseTooltipHtml(expense: ExpenseRecord): string {
  const amount = formatCurrency(expense.amount, expense.currency);
  const coords =
    expense.latitude !== null && expense.longitude !== null
      ? `${formatCoord6(expense.latitude)}, ${formatCoord6(expense.longitude)}`
      : '';
  return `<strong>${escapeHtml(expense.title)}</strong> &middot; <span class="tabular-nums">${escapeHtml(amount)}</span>${coords ? `<br/><span class="mono-num" style="opacity:0.85">${escapeHtml(coords)}</span>` : ''}`;
}

export function createRecommendationDivIcon(venue: RecommendedVenue, isSelected: boolean): L.DivIcon {
  const priceLabel =
    venue.pricing.estimatedCost === 0
      ? 'Free'
      : formatCurrency(venue.pricing.estimatedCost, venue.pricing.currency);
  const selectedClass = isSelected ? 'mmm-marker--selected' : '';
  const pulseHtml = isSelected ? '<span class="mmm-pulse-ring" aria-hidden="true"></span>' : '';

  return L.divIcon({
    className: 'mmm-div-icon',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `
      <div class="mmm-marker mmm-marker--ai ${selectedClass}" role="button" aria-label="AI Pick: ${escapeHtml(venue.name)}, ${escapeHtml(priceLabel)}">
        ${pulseHtml}
        <span class="mmm-ai-tag">AI</span>
        <span class="tabular-nums">${escapeHtml(priceLabel)}</span>
      </div>
    `,
  });
}

export function buildRecommendationTooltipHtml(venue: RecommendedVenue): string {
  const price =
    venue.pricing.estimatedCost === 0
      ? 'Free'
      : formatCurrency(venue.pricing.estimatedCost, venue.pricing.currency);
  const coords = venue.coordinates
    ? `${formatCoord6(venue.coordinates.latitude)}, ${formatCoord6(venue.coordinates.longitude)}`
    : '';
  return `<strong>AI: ${escapeHtml(venue.name)}</strong> &middot; <span class="tabular-nums">${escapeHtml(price)}</span>${coords ? `<br/><span class="mono-num" style="opacity:0.85">${escapeHtml(coords)}</span>` : ''}`;
}
