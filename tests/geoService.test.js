const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createGeoService } = require('../src/services/geoService');
const { ExternalApiError, NotFoundError } = require('../src/middlewares/errorHandler');

const baseConfig = {
  placesProvider: 'google',
  geminiApiKey: 'test-gemini-key',
  geminiModel: 'gemini-3.5-flash-lite',
  placesApiKey: 'test-secret-key',
  geocodingApiKey: 'test-secret-key',
  requestTimeoutMs: 5000,
};

describe('geoService', () => {
  it('geocodes with Nominatim and fetches Gemini activity suggestions', async () => {
    const mockHttp = {
      async get(url) {
        if (url.includes('nominatim.openstreetmap.org')) {
          return {
            data: [
              {
                lat: '12.9352',
                lon: '77.6245',
                display_name: 'Koramangala, Bengaluru, Karnataka, India',
              },
            ],
          };
        }
        if (url.includes('photon.komoot.io')) {
          return {
            data: {
              features: [
                {
                  geometry: { coordinates: [77.6254123, 12.9362346] },
                },
              ],
            },
          };
        }
        throw new Error(`Unexpected GET url: ${url}`);
      },
      async post(url, body, options) {
        assert.ok(url.includes('generativelanguage.googleapis.com'));
        assert.equal(options.headers['x-goog-api-key'], 'test-gemini-key');
        assert.equal(body.generationConfig.responseMimeType, 'application/json');
        return {
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        venues: [
                          {
                            name: 'Third Wave Coffee Roasters',
                            category: 'food',
                            address: '80 Feet Rd, Koramangala',
                            description: 'Specialty pour-over coffee and pastries.',
                            latitude: 12.9361,
                            longitude: 77.6252,
                            rating: 4.5,
                            priceLevel: 1,
                            estimatedCost: 350,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          },
        };
      },
    };

    const geo = createGeoService({
      httpClient: mockHttp,
      runtimeConfig: { ...baseConfig, placesProvider: 'gemini' },
    });

    const result = await geo.discoverVenues({
      location: 'Koramangala, Bengaluru',
      radius: 5000,
      category: 'food',
      limit: 10,
      budget: 1500,
      currency: 'INR',
    });

    assert.equal(result.provider, 'gemini');
    assert.equal(result.resolvedLocation.source, 'geocoded');
    assert.equal(result.venues.length, 1);
    assert.equal(result.venues[0].name, 'Third Wave Coffee Roasters');
    assert.equal(result.venues[0].coordinateSource, 'osm_verified');
    assert.equal(result.venues[0].coordinates.latitude, 12.936235);
    assert.equal(result.venues[0].coordinates.longitude, 77.625412);
    assert.equal(result.venues[0].estimatedCostHint, 350);
    assert.equal(result.venues[0].description, 'Specialty pour-over coffee and pastries.');
    assert.ok(result.venues[0].distanceMeters < 500);
  });

  it('throws 503 ExternalApiError when GEMINI_API_KEY is missing for gemini provider', async () => {
    const geo = createGeoService({
      httpClient: { get: async () => ({}), post: async () => ({}) },
      runtimeConfig: { ...baseConfig, placesProvider: 'gemini', geminiApiKey: '' },
    });

    await assert.rejects(
      () =>
        geo.discoverVenues({
          latitude: 12.9352,
          longitude: 77.6245,
          radius: 5000,
          category: 'all',
          limit: 10,
          budget: 1000,
          currency: 'INR',
        }),
      (err) => err instanceof ExternalApiError && err.statusCode === 503 && err.code === 'MISSING_API_KEY'
    );
  });

  it('falls back to secondary Gemini model when primary model returns 503', async () => {
    const calledModels = [];
    const mockHttp = {
      async get() {
        return { data: { features: [] } };
      },
      async post(url) {
        calledModels.push(url);
        if (url.includes('gemini-3.5-flash-lite')) {
          const err = new Error('Model overloaded');
          err.isAxiosError = true;
          err.response = { status: 503, data: { error: { message: 'High demand' } } };
          throw err;
        }
        return {
          data: {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        venues: [
                          {
                            name: 'Cubbon Park',
                            category: 'adventure',
                            address: 'Kasturba Rd, Bengaluru',
                            description: 'Morning walk in shaded parklands.',
                            latitude: 12.9763,
                            longitude: 77.5929,
                            rating: 4.8,
                            priceLevel: 0,
                            estimatedCost: 0,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          },
        };
      },
    };

    const geo = createGeoService({
      httpClient: mockHttp,
      runtimeConfig: { ...baseConfig, placesProvider: 'gemini' },
    });

    const result = await geo.discoverVenues({
      latitude: 12.9716,
      longitude: 77.5946,
      radius: 5000,
      category: 'all',
      limit: 6,
      budget: 500,
      currency: 'INR',
    });

    assert.equal(result.venues.length, 1);
    assert.equal(result.venues[0].name, 'Cubbon Park');
    assert.ok(calledModels.some((u) => u.includes('gemini-3.1-flash-lite')));
  });
  it('geocodes text location and fetches Google Places venues', async () => {
    const mockHttp = {
      async get(url) {
        if (url.includes('geocode')) {
          return {
            data: {
              status: 'OK',
              results: [
                {
                  formatted_address: 'Koramangala, Bengaluru, Karnataka, India',
                  geometry: { location: { lat: 12.9352, lng: 77.6245 } },
                },
              ],
            },
          };
        }
        return {
          data: {
            status: 'OK',
            results: [
              {
                place_id: 'place-1',
                name: 'Matteo Coffea',
                types: ['cafe', 'food'],
                vicinity: 'Church St',
                rating: 4.4,
                user_ratings_total: 1200,
                price_level: 2,
                geometry: { location: { lat: 12.936, lng: 77.625 } },
                opening_hours: { open_now: true },
              },
            ],
          },
        };
      },
    };

    const geo = createGeoService({ httpClient: mockHttp, runtimeConfig: baseConfig });
    const result = await geo.discoverVenues({
      location: 'Koramangala, Bengaluru',
      radius: 3000,
      category: 'food',
      limit: 10,
    });

    assert.equal(result.provider, 'google');
    assert.equal(result.resolvedLocation.source, 'geocoded');
    assert.equal(result.resolvedLocation.latitude, 12.9352);
    assert.equal(result.venues.length, 1);
    assert.equal(result.venues[0].name, 'Matteo Coffea');
    assert.equal(result.venues[0].priceLevel, 2);
    assert.ok(result.venues[0].distanceMeters >= 0);
  });

  it('supports Foursquare Places provider and normalizes 10-point ratings to 5-point scale', async () => {
    const mockHttp = {
      async get() {
        return {
          data: {
            results: [
              {
                fsq_id: 'fsq-1',
                name: 'Indie Arcade',
                categories: [{ name: 'Arcade' }],
                location: { formatted_address: '123 Main St' },
                rating: 8.6,
                price: 2,
                distance: 320,
                geocodes: { main: { latitude: 37.775, longitude: -122.419 } },
                hours: { open_now: true },
              },
            ],
          },
        };
      },
    };

    const geo = createGeoService({
      httpClient: mockHttp,
      runtimeConfig: { ...baseConfig, placesProvider: 'foursquare' },
    });

    const result = await geo.discoverVenues({
      latitude: 37.7749,
      longitude: -122.4194,
      radius: 5000,
      category: 'entertainment',
      limit: 10,
    });

    assert.equal(result.provider, 'foursquare');
    assert.equal(result.venues[0].rating, 4.3);
    assert.equal(result.venues[0].category, 'entertainment');
    assert.equal(result.venues[0].distanceMeters, 320);
  });

  it('throws 503 ExternalApiError when PLACES_API_KEY is missing', async () => {
    const geo = createGeoService({
      httpClient: { get: async () => ({}) },
      runtimeConfig: { ...baseConfig, placesApiKey: '', geocodingApiKey: '' },
    });

    await assert.rejects(
      () =>
        geo.discoverVenues({
          latitude: 12.9352,
          longitude: 77.6245,
          radius: 5000,
          category: 'all',
          limit: 10,
        }),
      (err) => err instanceof ExternalApiError && err.statusCode === 503 && err.code === 'MISSING_API_KEY'
    );
  });

  it('throws NotFoundError when geocoding finds ZERO_RESULTS', async () => {
    const geo = createGeoService({
      httpClient: { get: async () => ({ data: { status: 'ZERO_RESULTS', results: [] } }) },
      runtimeConfig: baseConfig,
    });

    await assert.rejects(
      () =>
        geo.discoverVenues({
          location: 'Nowhere Fictional City 99999',
          radius: 5000,
          category: 'all',
          limit: 10,
        }),
      (err) => err instanceof NotFoundError && err.statusCode === 404
    );
  });

  it('maps upstream HTTP 429 rate-limit errors without leaking API key', async () => {
    const geo = createGeoService({
      httpClient: {
        get: async () => {
          const error = new Error('Request failed with status code 429');
          error.isAxiosError = true;
          error.response = { status: 429 };
          throw error;
        },
      },
      runtimeConfig: baseConfig,
    });

    await assert.rejects(
      () =>
        geo.discoverVenues({
          latitude: 12.9352,
          longitude: 77.6245,
          radius: 5000,
          category: 'food',
          limit: 10,
        }),
      (err) =>
        err instanceof ExternalApiError &&
        err.statusCode === 429 &&
        !err.message.includes('test-secret-key')
    );
  });
});
