import type {
  CarRecord,
  EncarPhoto,
  EncarSearchResponse,
  EncarSearchResult,
} from './types.js'

const ENCAR_API_BASE = 'https://api.encar.com/search/car/list'
const ENCAR_SITE_BASE = 'https://www.encar.com'
const ENCAR_DETAIL_BASE = 'https://fem.encar.com/cars/detail'
const ENCAR_IMAGE_BASE = 'https://ci.encar.com'

const SEGMENTS = [
  { category: 'domestic', listingTier: 'premium', limit: 36, carTypeQuery: 'Y', endpoint: 'premium' },
  { category: 'domestic', listingTier: 'general', limit: 84, carTypeQuery: 'Y', endpoint: 'general' },
  { category: 'imported', listingTier: 'premium', limit: 24, carTypeQuery: 'N', endpoint: 'premium' },
  { category: 'imported', listingTier: 'general', limit: 56, carTypeQuery: 'N', endpoint: 'general' },
] as const

type Segment = (typeof SEGMENTS)[number]

function buildSearchUrl(segment: Segment): string {
  const params = new URLSearchParams({
    count: 'true',
    q: `(And.Hidden.N._.CarType.${segment.carTypeQuery}.)`,
    sr: `|ModifiedDate|0|${segment.limit}`,
  })

  return `${ENCAR_API_BASE}/${segment.endpoint}?${params.toString()}`
}

function toYear(rawYear: number, fallback?: string): number {
  if (fallback) {
    const parsed = Number.parseInt(fallback, 10)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return Math.floor(rawYear / 100)
}

function buildPriceLabel(price: number): string {
  return `${new Intl.NumberFormat('ko-KR').format(price)}만원`
}

function buildPhotoUrl(photos?: EncarPhoto[], fallbackPhoto?: string): string {
  const preferredPhoto =
    photos?.find((photo) => photo.type === '007') ??
    photos?.find((photo) => photo.type === '001') ??
    photos?.[0]

  const location = preferredPhoto?.location ?? `${fallbackPhoto ?? ''}001.jpg`
  const normalizedLocation = location.startsWith('/') ? location : `/${location}`
  const url = new URL(`${ENCAR_IMAGE_BASE}${normalizedLocation}`)

  url.searchParams.set('impolicy', 'heightRate')
  url.searchParams.set('rh', '640')
  url.searchParams.set('cw', '960')
  url.searchParams.set('ch', '640')
  url.searchParams.set('cg', 'Center')

  return url.toString()
}

function buildTitle(car: EncarSearchResult): string {
  return [car.Manufacturer, car.Model, car.Badge, car.BadgeDetail].filter(Boolean).join(' ')
}

function normalizeUpdatedAt(rawDate?: string): string {
  if (!rawDate) {
    return new Date().toISOString()
  }

  const normalized = rawDate.replace(' +09', '+09:00')
  const parsed = new Date(normalized)

  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString()
}

function normalizeCar(car: EncarSearchResult, segment: Segment): CarRecord {
  return {
    id: car.Id,
    manufacturer: car.Manufacturer,
    model: car.Model,
    badge: [car.Badge, car.BadgeDetail].filter(Boolean).join(' '),
    title: buildTitle(car),
    year: toYear(car.Year, car.FormYear),
    mileage: Math.round(car.Mileage),
    price: car.Price,
    priceLabel: buildPriceLabel(car.Price),
    fuelType: car.FuelType ?? 'Unknown',
    location: car.OfficeCityState ?? 'Korea',
    photoUrl: buildPhotoUrl(car.Photos, car.Photo),
    sourceUrl: `${ENCAR_DETAIL_BASE}/${car.Id}`,
    updatedAt: normalizeUpdatedAt(car.ModifiedDate),
    category: segment.category,
    listingTier: segment.listingTier,
  }
}

async function fetchSegment(segment: Segment): Promise<CarRecord[]> {
  const response = await fetch(buildSearchUrl(segment), {
    headers: {
      Accept: 'application/json, text/javascript, */*; q=0.01',
      Origin: ENCAR_SITE_BASE,
      Referer: `${ENCAR_SITE_BASE}/`,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36',
    },
  })

  if (!response.ok) {
    throw new Error(`Failed to fetch ENCAR ${segment.endpoint}/${segment.category}: ${response.status}`)
  }

  const payload = (await response.json()) as EncarSearchResponse
  return payload.SearchResults.map((car) => normalizeCar(car, segment))
}

export async function scrapeEncarInventory(): Promise<CarRecord[]> {
  const segmentResults = await Promise.all(SEGMENTS.map((segment) => fetchSegment(segment)))
  const deduplicated = new Map<string, CarRecord>()

  for (const cars of segmentResults) {
    for (const car of cars) {
      if (!deduplicated.has(car.id)) {
        deduplicated.set(car.id, car)
      }
    }
  }

  return [...deduplicated.values()].sort((left, right) => {
    return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
  })
}
