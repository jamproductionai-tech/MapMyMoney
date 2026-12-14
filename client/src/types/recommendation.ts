export type RecommendationCategory =
  | 'all'
  | 'food'
  | 'entertainment'
  | 'adventure'
  | 'culture'
  | 'shopping'
  | 'nightlife';

export type BudgetTier = 'Budget Friendly' | 'Fully Covered' | 'Splurge';
export type BudgetTierKey = 'budget_friendly' | 'fully_covered' | 'splurge';
export type TierFilter = 'all' | BudgetTierKey;

export interface RecommendedVenue {
  id: string;
  name: string;
  category: string;
  rawCategories: string[];
  address: string;
  description?: string | null;
  rating: number | null;
  ratingCount: number | null;
  priceLevel: number | null;
  coordinates: {
    latitude: number;
    longitude: number;
  } | null;
  coordinateSource?: 'osm_verified' | 'ai_estimated';
  distanceMeters: number | null;
  isOpenNow: boolean | null;
  pricing: {
    currency: string;
    estimatedCost: number;
    estimatedRange: {
      min: number;
      max: number;
    };
    priceLevelLabel: string;
    priceSource: 'api_price_level' | 'category_estimate' | 'gemini_estimate';
  };
  budgetBreakdown: {
    tier: BudgetTier;
    tierKey: BudgetTierKey;
    remainingBudget: number;
    budgetUtilizationPercent: number;
    affordabilityNote: string;
  };
}

export interface RecommendationResponseData {
  query: {
    budget: number;
    currency: string;
    radius: number;
    category: RecommendationCategory;
    limit: number;
    resolvedLocation: {
      latitude: number | null;
      longitude: number | null;
      formattedAddress: string;
      source: string;
    };
    provider: string;
  };
  summary: {
    budget: number;
    currency: string;
    totalDiscovered: number;
    totalAffordable: number;
    filteredOutOverBudget: number;
    tierCounts: {
      budgetFriendly: number;
      fullyCovered: number;
      splurge: number;
    };
    averageEstimatedCost: number | null;
    minEstimatedCost: number | null;
    maxEstimatedCost: number | null;
  };
  tiers: Record<BudgetTier, RecommendedVenue[]>;
  recommendations: RecommendedVenue[];
}

export interface RecommendationRequest {
  budget: number;
  currency: string;
  latitude?: number;
  longitude?: number;
  location?: string;
  radius: number;
  category: RecommendationCategory;
  limit?: number;
}
