const axios = require('axios');
const { config } = require('../config/env');
const { ExternalApiError, NotFoundError, ValidationError } = require('../middlewares/errorHandler');

const GOOGLE_GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json';
const GOOGLE_NEARBY_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/nearbysearch/json';
const FOURSQUARE_SEARCH_URL = 'https://api.foursquare.com/v3/places/search';
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api';
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];

function roundCoord6(value) {
  return Number(Number(value).toFixed(6));
}

const GOOGLE_CATEGORY_PARAMS = {
  all: { keyword: 'restaurant cafe attraction museum park entertainment' },
  food: { type: 'restaurant', keyword: 'restaurant cafe bakery street food' },
  entertainment: { keyword: 'cinema theater bowling arcade comedy live music' },
  adventure: { keyword: 'adventure park hiking climbing kayaking outdoor' },
  culture: { type: 'museum', keyword: 'museum art gallery landmark cultural' },
  shopping: { type: 'shopping_mall', keyword: 'market boutique shopping mall' },
  nightlife: { type: 'bar', keyword: 'bar pub lounge nightlife' },
};

// Foursquare Places v3 top-level category IDs
const FOURSQUARE_CATEGORY_IDS = {
  all: '13000,10000,16000,17000',
  food: '13000',
  entertainment: '10000',
  adventure: '16000',
  culture: '10027,16020,10000',
  shopping: '17000',
  nightlife: '13003,10032',
};

const GOOGLE_PRICE_ENUM_MAP = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    venues: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          category: {
            type: 'STRING',
            enum: ['food', 'entertainment', 'adventure', 'culture', 'shopping', 'nightlife'],
          },
          address: { type: 'STRING' },
          description: { type: 'STRING' },
          latitude: { type: 'NUMBER' },
          longitude: { type: 'NUMBER' },
          rating: { type: 'NUMBER' },
          priceLevel: { type: 'INTEGER' },
          estimatedCost: { type: 'NUMBER' },
        },
        required: [
          'name',
          'category',
          'address',
          'description',
          'latitude',
          'longitude',
          'priceLevel',
          'estimatedCost',
        ],
      },
    },
  },
  required: ['venues'],
};

/**
 * Computes great-circle distance in meters between two lat/lng points.
 */
function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => typeof v !== 'number' || Number.isNaN(v))) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(earthRadiusMeters * c);
}

/**
 * Infers one of our normalized app categories from provider types/categories.
 */
function inferAppCategory(rawTypes = [], requestedCategory = 'all') {
  const joined = rawTypes.join(' ').toLowerCase();

  if (/(bar|pub|night_club|nightlife|brewery|lounge|cocktail)/.test(joined)) {
    return 'nightlife';
  }
  if (/(restaurant|cafe|bakery|food|meal|bistro|diner|coffee|tea|pizza|burger)/.test(joined)) {
    return 'food';
  }
  if (/(museum|art_gallery|gallery|landmark|historic|monument|temple|library|cultural|culture)/.test(joined)) {
    return 'culture';
  }
  if (/(park|hiking|campground|beach|trail|zoo|aquarium|botanical|mountain|outdoor|kayak|climb|adventure)/.test(joined)) {
    return 'adventure';
  }
  if (/(movie_theater|cinema|bowling|amusement|arcade|theater|stadium|casino|music|entertainment)/.test(joined)) {
    return 'entertainment';
  }
  if (/(shopping|mall|store|market|boutique|book_store|retail)/.test(joined)) {
    return 'shopping';
  }

  return requestedCategory !== 'all' ? requestedCategory : 'entertainment';
}

function normalizePriceLevel(rawPrice) {
  if (typeof rawPrice === 'number' && Number.isFinite(rawPrice)) {
    return Math.min(4, Math.max(0, Math.round(rawPrice)));
  }
  if (typeof rawPrice === 'string' && rawPrice in GOOGLE_PRICE_ENUM_MAP) {
    return GOOGLE_PRICE_ENUM_MAP[rawPrice];
  }
  return null;
}

function sanitizeUpstreamMessage(rawMsg) {
  if (typeof rawMsg !== 'string') return '';
  return rawMsg
    .replace(/AIza[0-9A-Za-z\-_]+/g, '[REDACTED_KEY]')
    .replace(/AQ\.[0-9A-Za-z\-_]+/g, '[REDACTED_KEY]')
    .trim()
    .slice(0, 220);
}

/**
 * Wraps Axios errors safely without leaking API keys or query secrets.
 */
function handleUpstreamHttpError(error, providerName) {
  if (error instanceof ExternalApiError || error instanceof NotFoundError || error instanceof ValidationError) {
    throw error;
  }

  const status = error?.response?.status;
  const upstreamMsg = sanitizeUpstreamMessage(
    error?.response?.data?.error?.message || error?.response?.data?.message || ''
  );

  if (status === 429) {
    throw new ExternalApiError(
      `${providerName} API rate limit exceeded. Please try again later.`,
      429,
      'UPSTREAM_RATE_LIMIT'
    );
  }
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(upstreamMsg))) {
    throw new ExternalApiError(
      `${providerName} API authentication failed. Verify your API key configuration.`,
      502,
      'PROVIDER_AUTH_ERROR'
    );
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    throw new ExternalApiError(
      `${providerName} API request timed out.`,
      504,
      'UPSTREAM_TIMEOUT'
    );
  }

  const detail = status
    ? ` (HTTP ${status}${upstreamMsg ? `: ${upstreamMsg}` : ''})`
    : error?.code
      ? ` (${error.code})`
      : '';

  throw new ExternalApiError(
    `Unable to retrieve data from ${providerName} API${detail}.`,
    502,
    'EXTERNAL_API_ERROR'
  );
}

function isRetryableUpstreamError(error) {
  const status = error?.response?.status;
  if (status && [429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  return ['ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'EAI_AGAIN'].includes(error?.code);
}

async function withRetry(fn, retries = 1, delayMs = 450) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === retries || !isRetryableUpstreamError(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function createGeoService({ httpClient = axios, runtimeConfig = config } = {}) {
  function assertApiKey(apiKey, providerName, envVarName = 'PLACES_API_KEY') {
    if (!apiKey || apiKey === 'your_places_api_key_here' || apiKey === 'your_gemini_api_key_here') {
      throw new ExternalApiError(
        `${providerName} API key is not configured. Set ${envVarName} in your .env file.`,
        503,
        'MISSING_API_KEY'
      );
    }
  }

  /**
   * Free OpenStreetMap Nominatim geocoding for text locations (used by Gemini provider).
   */
  async function geocodeWithNominatim(locationText) {
    try {
      const response = await withRetry(
        () =>
          httpClient.get(NOMINATIM_SEARCH_URL, {
            params: {
              q: locationText,
              format: 'jsonv2',
              limit: 1,
              addressdetails: 1,
            },
            headers: {
              'User-Agent': 'MapMyMoney/1.0 (https://localhost)',
              Accept: 'application/json',
            },
            timeout: runtimeConfig.requestTimeoutMs,
          }),
        1,
        450
      );

      const results = Array.isArray(response.data) ? response.data : [];
      if (results.length === 0) {
        throw new NotFoundError(`Could not find coordinates for location "${locationText}".`);
      }

      const topMatch = results[0];
      const lat = Number(topMatch.lat);
      const lng = Number(topMatch.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new ExternalApiError('Invalid coordinate data returned by Nominatim geocoder.', 502, 'EXTERNAL_API_ERROR');
      }

      return {
        latitude: roundCoord6(lat),
        longitude: roundCoord6(lng),
        formattedAddress: topMatch.display_name || locationText,
        source: 'geocoded',
      };
    } catch (error) {
      handleUpstreamHttpError(error, 'OpenStreetMap Nominatim');
    }
  }

  /**
   * Refines an AI-suggested venue's coordinates against real OpenStreetMap POI data (Photon)
   * biased toward the search center so map & Google Maps pins match real-world locations precisely.
   */
  async function refineVenueWithPhoton({ name, address, centerLat, centerLng, maxAllowedDistance }) {
    try {
      const queries = [`${name} ${address}`.trim(), name.trim()];
      for (const q of queries) {
        if (!q) continue;
        const response = await httpClient.get(PHOTON_SEARCH_URL, {
          params: {
            q,
            lat: centerLat,
            lon: centerLng,
            limit: 3,
          },
          timeout: 2500,
        });

        const features = Array.isArray(response?.data?.features) ? response.data.features : [];
        for (const feature of features) {
          const coords = feature?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) continue;
          const osmLng = Number(coords[0]);
          const osmLat = Number(coords[1]);
          if (!Number.isFinite(osmLat) || !Number.isFinite(osmLng)) continue;

          const dist = calculateDistanceMeters(centerLat, centerLng, osmLat, osmLng);
          if (dist !== null && dist <= maxAllowedDistance) {
            return {
              latitude: roundCoord6(osmLat),
              longitude: roundCoord6(osmLng),
              coordinateSource: 'osm_verified',
            };
          }
        }
      }
    } catch {
      // Graceful fallback to Gemini coordinates if Photon lookup fails or times out
    }
    return null;
  }

  /**
   * Generates real-world local activity & venue suggestions with coordinates and realistic pricing via Gemini API.
   */
  async function searchWithGemini({
    latitude,
    longitude,
    formattedAddress,
    radius,
    category,
    limit,
    budget,
    currency,
  }) {
    assertApiKey(runtimeConfig.geminiApiKey, 'Gemini', 'GEMINI_API_KEY');

    const primaryModel = runtimeConfig.geminiModel || 'gemini-3.5-flash-lite';
    const modelCandidates = Array.from(new Set([primaryModel, ...GEMINI_FALLBACK_MODELS]));
    const targetCount = Math.min(Math.max(limit || 10, 6), 12);

    const budgetContext =
      typeof budget === 'number' && currency
        ? `User budget: ${budget} ${currency}. Include options across different spend levels (free/low-cost, mid-range, and near-budget treats, plus 1-2 slightly pricier places if typical for the area so budget filtering can showcase variety).`
        : 'Include a realistic mix of free, inexpensive, moderate, and upscale local spots.';

    const categoryInstruction =
      category && category !== 'all'
        ? `Focus strictly on the "${category}" category.`
        : 'Include a diverse mix across food, entertainment, culture, adventure, shopping, and nightlife.';

    const prompt = [
      `Suggest ${targetCount} real-world activities, experiences, restaurants, parks, or venues within approximately ${radius} meters of coordinates (${latitude}, ${longitude}) (${formattedAddress}).`,
      categoryInstruction,
      budgetContext,
      'For each venue return:',
      '- name: real venue or activity name in that neighborhood/city',
      '- category: one of food, entertainment, adventure, culture, shopping, nightlife',
      '- address: realistic street or neighborhood address',
      '- description: concise 1-sentence highlight explaining what to do there and what the estimated spend covers',
      '- latitude and longitude: accurate coordinates within the search radius around the center point',
      '- rating: realistic 1.0 to 5.0 rating',
      '- priceLevel: integer 0 (Free) to 4 (Very Expensive)',
      `- estimatedCost: realistic typical spend per person in ${currency || 'USD'} (0 for free venues)`,
    ].join('\n');

    try {
      const requestBody = {
        systemInstruction: {
          parts: [
            {
              text: 'You are a local geospatial travel & budget concierge. Always return strictly valid JSON matching the requested schema with real venues and accurate local coordinates near the provided latitude and longitude.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 4096,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_RESPONSE_SCHEMA,
        },
      };

      const requestOptions = {
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': runtimeConfig.geminiApiKey,
        },
        timeout: runtimeConfig.requestTimeoutMs,
      };

      let response;
      let lastModelError;
      for (const candidateModel of modelCandidates) {
        const endpoint = `${GEMINI_API_BASE_URL}/${encodeURIComponent(candidateModel)}:generateContent`;
        try {
          response = await withRetry(
            () => httpClient.post(endpoint, requestBody, requestOptions),
            1,
            450
          );
          break;
        } catch (err) {
          lastModelError = err;
          const status = err?.response?.status;
          const isFallbackWorthy =
            isRetryableUpstreamError(err) || status === 404;
          if (!isFallbackWorthy) {
            throw err;
          }
        }
      }

      if (!response) {
        throw lastModelError;
      }

      const rawText = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof rawText !== 'string' || rawText.trim().length === 0) {
        throw new ExternalApiError('Gemini API returned an empty recommendation response.', 502, 'EXTERNAL_API_ERROR');
      }

      const cleanedJson = rawText
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '');

      let parsed;
      try {
        parsed = JSON.parse(cleanedJson);
      } catch {
        throw new ExternalApiError('Gemini API returned malformed JSON output.', 502, 'EXTERNAL_API_ERROR');
      }

      const rawVenues = Array.isArray(parsed?.venues) ? parsed.venues : [];
      const maxAllowedDistance = Math.max(radius * 2.5, 25000);

      const candidates = rawVenues
        .filter((item) => {
          const vLat = Number(item?.latitude);
          const vLng = Number(item?.longitude);
          if (!item?.name || !Number.isFinite(vLat) || !Number.isFinite(vLng)) return false;
          if (vLat < -90 || vLat > 90 || vLng < -180 || vLng > 180) return false;
          const dist = calculateDistanceMeters(latitude, longitude, vLat, vLng);
          return dist === null || dist <= maxAllowedDistance;
        })
        .slice(0, limit);

      return Promise.all(
        candidates.map(async (item, idx) => {
          const fallbackLat = roundCoord6(Number(item.latitude));
          const fallbackLng = roundCoord6(Number(item.longitude));
          const refined = await refineVenueWithPhoton({
            name: String(item.name).trim(),
            address: String(item.address || '').trim(),
            centerLat: latitude,
            centerLng: longitude,
            maxAllowedDistance,
          });

          const vLat = refined ? refined.latitude : fallbackLat;
          const vLng = refined ? refined.longitude : fallbackLng;
          const normalizedCat = inferAppCategory([item.category || ''], category);
          const numericCost = Number(item.estimatedCost);
          const numericRating = Number(item.rating);

          return {
            id: `gemini-${idx + 1}-${String(item.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
            name: String(item.name).trim(),
            category: normalizedCat,
            rawCategories: [normalizedCat],
            address: String(item.address || formattedAddress).trim(),
            description: typeof item.description === 'string' ? item.description.trim() : null,
            rating:
              Number.isFinite(numericRating) && numericRating >= 0 && numericRating <= 5
                ? Number(numericRating.toFixed(1))
                : null,
            ratingCount: null,
            priceLevel: normalizePriceLevel(item.priceLevel),
            estimatedCostHint:
              Number.isFinite(numericCost) && numericCost >= 0 ? numericCost : null,
            coordinates: { latitude: vLat, longitude: vLng },
            coordinateSource: refined ? refined.coordinateSource : 'ai_estimated',
            distanceMeters: calculateDistanceMeters(latitude, longitude, vLat, vLng),
            isOpenNow: null,
          };
        })
      );
    } catch (error) {
      handleUpstreamHttpError(error, 'Gemini');
    }
  }

  /**
   * Resolves a text location into coordinates via Google Geocoding API.
   */
  async function geocodeWithGoogle(locationText) {
    const apiKey = runtimeConfig.geocodingApiKey || runtimeConfig.placesApiKey;
    assertApiKey(apiKey, 'Google Geocoding');

    try {
      const response = await httpClient.get(GOOGLE_GEOCODE_URL, {
        params: { address: locationText, key: apiKey },
        timeout: runtimeConfig.requestTimeoutMs,
      });

      const payload = response.data || {};
      if (payload.status === 'ZERO_RESULTS' || !Array.isArray(payload.results) || payload.results.length === 0) {
        throw new NotFoundError(`Could not find coordinates for location "${locationText}".`);
      }
      if (payload.status === 'OVER_DAILY_LIMIT' || payload.status === 'OVER_QUERY_LIMIT') {
        throw new ExternalApiError('Google Geocoding API quota exceeded.', 429, 'UPSTREAM_RATE_LIMIT');
      }
      if (payload.status === 'REQUEST_DENIED') {
        throw new ExternalApiError('Google Geocoding API request denied. Verify API key permissions.', 502, 'PROVIDER_AUTH_ERROR');
      }
      if (payload.status !== 'OK') {
        throw new ExternalApiError(`Google Geocoding API returned status: ${payload.status}`, 502, 'EXTERNAL_API_ERROR');
      }

      const topMatch = payload.results[0];
      return {
        latitude: topMatch.geometry.location.lat,
        longitude: topMatch.geometry.location.lng,
        formattedAddress: topMatch.formatted_address || locationText,
        source: 'geocoded',
      };
    } catch (error) {
      handleUpstreamHttpError(error, 'Google Geocoding');
    }
  }

  /**
   * Fetches nearby places from Google Places Nearby Search API.
   */
  async function searchGooglePlaces({ latitude, longitude, radius, category, limit }) {
    assertApiKey(runtimeConfig.placesApiKey, 'Google Places');

    const categoryFilter = GOOGLE_CATEGORY_PARAMS[category] || GOOGLE_CATEGORY_PARAMS.all;
    const params = {
      location: `${latitude},${longitude}`,
      radius,
      key: runtimeConfig.placesApiKey,
      ...(categoryFilter.type ? { type: categoryFilter.type } : {}),
      ...(categoryFilter.keyword ? { keyword: categoryFilter.keyword } : {}),
    };

    try {
      const response = await httpClient.get(GOOGLE_NEARBY_SEARCH_URL, {
        params,
        timeout: runtimeConfig.requestTimeoutMs,
      });

      const payload = response.data || {};
      if (payload.status === 'ZERO_RESULTS') {
        return [];
      }
      if (payload.status === 'OVER_QUERY_LIMIT') {
        throw new ExternalApiError('Google Places API rate limit exceeded.', 429, 'UPSTREAM_RATE_LIMIT');
      }
      if (payload.status === 'REQUEST_DENIED') {
        throw new ExternalApiError('Google Places API request denied. Verify PLACES_API_KEY permissions.', 502, 'PROVIDER_AUTH_ERROR');
      }
      if (payload.status === 'INVALID_REQUEST') {
        throw new ValidationError('Invalid location or search parameters for Google Places.');
      }
      if (payload.status !== 'OK') {
        throw new ExternalApiError(`Google Places API returned unexpected status: ${payload.status}`, 502, 'EXTERNAL_API_ERROR');
      }

      const rawResults = Array.isArray(payload.results) ? payload.results : [];
      return rawResults.slice(0, limit).map((place) => {
        const placeLat = place.geometry?.location?.lat;
        const placeLng = place.geometry?.location?.lng;
        const rawTypes = Array.isArray(place.types) ? place.types : [];

        return {
          id: place.place_id || place.name,
          name: place.name,
          category: inferAppCategory(rawTypes, category),
          rawCategories: rawTypes,
          address: place.vicinity || place.formatted_address || 'Address unavailable',
          description: null,
          rating: typeof place.rating === 'number' ? Number(place.rating.toFixed(1)) : null,
          ratingCount: typeof place.user_ratings_total === 'number' ? place.user_ratings_total : null,
          priceLevel: normalizePriceLevel(place.price_level),
          coordinates:
            typeof placeLat === 'number' && typeof placeLng === 'number'
              ? { latitude: placeLat, longitude: placeLng }
              : null,
          distanceMeters: calculateDistanceMeters(latitude, longitude, placeLat, placeLng),
          isOpenNow: typeof place.opening_hours?.open_now === 'boolean' ? place.opening_hours.open_now : null,
        };
      });
    } catch (error) {
      handleUpstreamHttpError(error, 'Google Places');
    }
  }

  /**
   * Fetches places from Foursquare Places v3 API.
   */
  async function searchFoursquarePlaces({ latitude, longitude, location, radius, category, limit }) {
    assertApiKey(runtimeConfig.placesApiKey, 'Foursquare Places');

    const hasCoords = typeof latitude === 'number' && typeof longitude === 'number';
    const params = {
      ...(hasCoords ? { ll: `${latitude},${longitude}`, radius } : { near: location }),
      categories: FOURSQUARE_CATEGORY_IDS[category] || FOURSQUARE_CATEGORY_IDS.all,
      fields: 'fsq_id,name,categories,location,rating,price,geocodes,hours,distance',
      limit: Math.min(limit, 50),
    };

    try {
      const response = await httpClient.get(FOURSQUARE_SEARCH_URL, {
        params,
        headers: {
          Authorization: runtimeConfig.placesApiKey,
          Accept: 'application/json',
        },
        timeout: runtimeConfig.requestTimeoutMs,
      });

      const payload = response.data || {};
      const results = Array.isArray(payload.results) ? payload.results : [];

      const contextCenter = payload.context?.geo_bounds?.circle?.center;
      const resolvedLat = hasCoords ? latitude : contextCenter?.latitude ?? null;
      const resolvedLng = hasCoords ? longitude : contextCenter?.longitude ?? null;

      const venues = results.map((place) => {
        const rawCategories = Array.isArray(place.categories)
          ? place.categories.map((c) => c.name).filter(Boolean)
          : [];
        const placeLat = place.geocodes?.main?.latitude;
        const placeLng = place.geocodes?.main?.longitude;

        const normalizedRating =
          typeof place.rating === 'number' ? Number((place.rating / 2).toFixed(1)) : null;

        const computedDistance =
          typeof place.distance === 'number'
            ? Math.round(place.distance)
            : calculateDistanceMeters(resolvedLat, resolvedLng, placeLat, placeLng);

        return {
          id: place.fsq_id || place.name,
          name: place.name,
          category: inferAppCategory(rawCategories, category),
          rawCategories,
          address:
            place.location?.formatted_address ||
            [place.location?.address, place.location?.locality].filter(Boolean).join(', ') ||
            'Address unavailable',
          description: null,
          rating: normalizedRating,
          ratingCount: null,
          priceLevel: normalizePriceLevel(place.price),
          coordinates:
            typeof placeLat === 'number' && typeof placeLng === 'number'
              ? { latitude: placeLat, longitude: placeLng }
              : null,
          distanceMeters: computedDistance,
          isOpenNow: typeof place.hours?.open_now === 'boolean' ? place.hours.open_now : null,
        };
      });

      return {
        resolvedLocation: {
          latitude: resolvedLat,
          longitude: resolvedLng,
          formattedAddress: location || `${resolvedLat}, ${resolvedLng}`,
          source: hasCoords ? 'coordinates' : 'provider_resolved',
        },
        venues,
      };
    } catch (error) {
      handleUpstreamHttpError(error, 'Foursquare Places');
    }
  }

  /**
   * Discovers venues/activities near coordinates or a text location using the configured provider.
   */
  async function discoverVenues({
    latitude,
    longitude,
    location,
    radius,
    category = 'all',
    limit = 20,
    budget,
    currency,
  }) {
    const provider = runtimeConfig.placesProvider;
    const hasCoords = typeof latitude === 'number' && typeof longitude === 'number';

    if (provider === 'gemini') {
      const resolvedLocation = hasCoords
        ? {
            latitude,
            longitude,
            formattedAddress: location || `${latitude}, ${longitude}`,
            source: 'coordinates',
          }
        : await geocodeWithNominatim(location);

      const venues = await searchWithGemini({
        latitude: resolvedLocation.latitude,
        longitude: resolvedLocation.longitude,
        formattedAddress: resolvedLocation.formattedAddress,
        radius,
        category,
        limit,
        budget,
        currency,
      });

      return {
        provider: 'gemini',
        resolvedLocation,
        venues,
      };
    }

    if (provider === 'foursquare') {
      const fsqResult = await searchFoursquarePlaces({
        latitude,
        longitude,
        location,
        radius,
        category,
        limit,
      });

      return {
        provider: 'foursquare',
        resolvedLocation: fsqResult.resolvedLocation,
        venues: fsqResult.venues,
      };
    }

    const resolvedLocation = hasCoords
      ? {
          latitude,
          longitude,
          formattedAddress: `${latitude}, ${longitude}`,
          source: 'coordinates',
        }
      : await geocodeWithGoogle(location);

    const venues = await searchGooglePlaces({
      latitude: resolvedLocation.latitude,
      longitude: resolvedLocation.longitude,
      radius,
      category,
      limit,
    });

    return {
      provider: 'google',
      resolvedLocation,
      venues,
    };
  }

  return {
    discoverVenues,
    geocodeWithNominatim,
    searchWithGemini,
    geocodeWithGoogle,
    searchGooglePlaces,
    searchFoursquarePlaces,
  };
}

const defaultGeoService = createGeoService();

module.exports = {
  createGeoService,
  discoverVenues: defaultGeoService.discoverVenues,
  calculateDistanceMeters,
  inferAppCategory,
  normalizePriceLevel,
};
