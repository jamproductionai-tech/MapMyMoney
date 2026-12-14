import type { RecommendationRequest, RecommendationResponseData } from '../types/recommendation';

export class RecommendationApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'RecommendationApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function fetchBudgetRecommendations(
  apiBaseUrl: string,
  payload: RecommendationRequest,
  signal?: AbortSignal
): Promise<RecommendationResponseData> {
  const url = apiBaseUrl ? `${apiBaseUrl}/api/v1/recommendations` : '/api/v1/recommendations';

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  const body = (await response.json().catch(() => null)) as
    | { success: true; data: RecommendationResponseData }
    | { success: false; error?: { code?: string; message?: string; details?: { field: string; message: string }[] } }
    | null;

  if (!response.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : undefined;
    const detailsText = err?.details?.map((d) => `${d.field}: ${d.message}`).join(' • ');
    const fallbackMessage =
      !body && response.status >= 500
        ? `Backend API server is not reachable (HTTP ${response.status}). Make sure the backend server is running on port 3000 (npm run dev in the project root).`
        : `Request failed with status ${response.status}`;
    const msg = detailsText
      ? `${err?.message || 'Validation failed'} (${detailsText})`
      : err?.message || fallbackMessage;

    throw new RecommendationApiError(msg, response.status, err?.code || 'REQUEST_FAILED');
  }

  return body.data;
}
