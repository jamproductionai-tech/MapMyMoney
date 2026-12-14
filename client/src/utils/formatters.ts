const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'IDR']);

export function roundCoord6(value: number): number {
  return Number(value.toFixed(6));
}

export function formatCoord6(value: number): string {
  return value.toFixed(6);
}

export function formatCoordPair6(latitude: number | null, longitude: number | null): string {
  if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return 'No coordinates';
  }
  return `${formatCoord6(latitude)}, ${formatCoord6(longitude)}`;
}

export function buildGoogleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${formatCoord6(latitude)},${formatCoord6(longitude)}`;
}

export function formatCurrency(amount: number, currency: string): string {
  const upper = (currency || 'INR').toUpperCase();
  const maxFractionDigits = ZERO_DECIMAL_CURRENCIES.has(upper) ? 0 : Number.isInteger(amount) ? 0 : 2;

  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: 0,
      maximumFractionDigits: maxFractionDigits,
    }).format(amount);
  } catch {
    return `${upper} ${amount.toLocaleString()}`;
  }
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDateTimeLocalValue(localValue: string): string {
  const parsed = new Date(localValue);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

export function formatAccuracyMeters(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) {
    return '';
  }
  return meters < 10 ? `±${meters.toFixed(1)} m` : `±${Math.round(meters)} m`;
}
