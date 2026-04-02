export type CarCategory = 'domestic' | 'imported'
export type ListingTier = 'general' | 'premium'
export type CarSort = 'fresh' | 'priceHigh' | 'priceLow' | 'mileageLow' | 'yearHigh' | 'yearLow'
export type CurrencyCode = 'KRW' | 'USD' | 'EUR' | 'JPY' | 'RUB' | 'AED'
export type LanguageCode = 'en' | 'ru' | 'ar' | 'zh'

export interface CarRecord {
  id: string
  manufacturer: string
  model: string
  badge: string
  title: string
  englishTitle?: string
  year: number
  mileage: number
  price: number
  priceLabel: string
  fuelType: string
  location: string
  photoUrl: string
  sourceUrl: string
  updatedAt: string
  category: CarCategory
  listingTier: ListingTier
}

export interface InventoryFilters {
  query?: string
  category?: CarCategory
  listingTier?: ListingTier
  fuelType?: string
  location?: string
  minPrice?: number
  maxPrice?: number
  minYear?: number
  maxYear?: number
  minMileage?: number
  maxMileage?: number
}

export interface FilterOptions {
  fuelTypes: Array<{
    value: string
    label: string
  }>
  locations: Array<{
    value: string
    label: string
  }>
  priceRange: {
    min: number
    max: number
  }
  yearRange: {
    min: number
    max: number
  }
  mileageRange: {
    min: number
    max: number
  }
}

export interface InventoryResponse {
  generatedAt: string
  source: string
  totalCars: number
  totalPages: number
  page: number
  pageSize: number
  hasNextPage: boolean
  sort: CarSort
  appliedFilters: InventoryFilters
  availableFilters: FilterOptions
  featuredCars: CarRecord[]
  cars: CarRecord[]
}

export interface MarketResponse {
  baseCurrency: 'KRW'
  source: 'Google Finance'
  fetchedAt: string
  rates: Record<CurrencyCode, number>
  supportedCurrencies: CurrencyCode[]
}

export interface TranslationResponse {
  language: LanguageCode
  translations: Record<string, string>
}
