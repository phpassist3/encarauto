import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import { scrapeEncarInventory } from './encar.js'
import { DATA_DIR, getDatabase } from './db.js'
import { translateTexts } from './translation.js'
import type {
  CarRecord,
  CarSort,
  FilterOptions,
  InventoryFilters,
  InventoryResponse,
  InventoryStore,
  LanguageCode,
} from './types.js'

const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json')
const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000
const INVENTORY_SOURCE = 'https://www.encar.com / https://api.encar.com'

type MetadataRow = { value: string }
type CountRow = { count: number }
type NumericRangeRow = { min: number | null; max: number | null }
const ENCAR_DETAIL_BASE = 'https://fem.encar.com/cars/detail'

function canonicalizeSourceUrl(id: string, sourceUrl: string): string {
  if (sourceUrl.startsWith(`${ENCAR_DETAIL_BASE}/`)) {
    return sourceUrl
  }

  return `${ENCAR_DETAIL_BASE}/${id}`
}

function normalizeStringFilter(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function buildWhereClause(filters: InventoryFilters): { whereSql: string; params: Array<number | string> } {
  const clauses: string[] = []
  const params: Array<number | string> = []

  const query = normalizeStringFilter(filters.query)?.toLowerCase()
  if (query) {
    const pattern = `%${query}%`
    clauses.push(`(
      lower(title) LIKE ? OR
      lower(manufacturer) LIKE ? OR
      lower(model) LIKE ? OR
      lower(fuel_type) LIKE ? OR
      lower(location) LIKE ?
    )`)
    params.push(pattern, pattern, pattern, pattern, pattern)
  }

  if (filters.category) {
    clauses.push('category = ?')
    params.push(filters.category)
  }

  if (filters.listingTier) {
    clauses.push('listing_tier = ?')
    params.push(filters.listingTier)
  }

  if (filters.fuelType) {
    clauses.push('fuel_type = ?')
    params.push(filters.fuelType)
  }

  if (filters.location) {
    clauses.push('location = ?')
    params.push(filters.location)
  }

  if (filters.minPrice !== undefined) {
    clauses.push('price >= ?')
    params.push(filters.minPrice)
  }

  if (filters.maxPrice !== undefined) {
    clauses.push('price <= ?')
    params.push(filters.maxPrice)
  }

  if (filters.minYear !== undefined) {
    clauses.push('year >= ?')
    params.push(filters.minYear)
  }

  if (filters.maxYear !== undefined) {
    clauses.push('year <= ?')
    params.push(filters.maxYear)
  }

  if (filters.minMileage !== undefined) {
    clauses.push('mileage >= ?')
    params.push(filters.minMileage)
  }

  if (filters.maxMileage !== undefined) {
    clauses.push('mileage <= ?')
    params.push(filters.maxMileage)
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  }
}

function getOrderBy(sort: CarSort): string {
  switch (sort) {
    case 'priceHigh':
      return 'price DESC, updated_at DESC'
    case 'priceLow':
      return 'price ASC, updated_at DESC'
    case 'mileageLow':
      return 'mileage ASC, updated_at DESC'
    case 'yearHigh':
      return 'year DESC, updated_at DESC'
    case 'yearLow':
      return 'year ASC, updated_at DESC'
    case 'fresh':
    default:
      return 'updated_at DESC, price DESC'
  }
}

function mapCarRecord(row: Record<string, unknown>): CarRecord {
  const id = String(row.id)

  return {
    id,
    manufacturer: String(row.manufacturer),
    model: String(row.model),
    badge: String(row.badge),
    title: String(row.title),
    year: Number(row.year),
    mileage: Number(row.mileage),
    price: Number(row.price),
    priceLabel: String(row.price_label),
    fuelType: String(row.fuel_type),
    location: String(row.location),
    photoUrl: String(row.photo_url),
    sourceUrl: canonicalizeSourceUrl(id, String(row.source_url)),
    updatedAt: String(row.updated_at),
    category: row.category === 'imported' ? 'imported' : 'domestic',
    listingTier: row.listing_tier === 'premium' ? 'premium' : 'general',
  }
}

async function addEnglishTitles(cars: CarRecord[]): Promise<CarRecord[]> {
  if (cars.length === 0) {
    return cars
  }

  const translations = await translateTexts(
    cars.map((car) => car.title),
    'en',
  )

  return cars.map((car) => ({
    ...car,
    englishTitle: translations.translations[car.title] ?? car.title,
  }))
}

async function buildTranslatedOptions(values: string[], language: LanguageCode): Promise<Array<{ value: string; label: string }>> {
  if (values.length === 0) {
    return []
  }

  const translations = await translateTexts(values, language)

  return values.map((value) => ({
    value,
    label: translations.translations[value] ?? value,
  }))
}

async function setMetadata(key: string, value: string): Promise<void> {
  const db = await getDatabase()
  db.prepare(
    `
      INSERT INTO metadata(key, value)
      VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `,
  ).run(key, value)
}

async function getMetadataValue(key: string): Promise<string | null> {
  const db = await getDatabase()
  const row = db.prepare('SELECT value FROM metadata WHERE key = ?').get(key) as MetadataRow | undefined
  return row?.value ?? null
}

export async function saveInventoryToDatabase(inventory: InventoryStore): Promise<void> {
  const db = await getDatabase()
  const insertStatement = db.prepare(`
    INSERT INTO cars (
      id, manufacturer, model, badge, title, year, mileage, price, price_label,
      fuel_type, location, photo_url, source_url, updated_at, category, listing_tier
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  db.exec('BEGIN')

  try {
    db.exec('DELETE FROM cars')

    for (const car of inventory.cars) {
      insertStatement.run(
        car.id,
        car.manufacturer,
        car.model,
        car.badge,
        car.title,
        car.year,
        car.mileage,
        car.price,
        car.priceLabel,
        car.fuelType,
        car.location,
        car.photoUrl,
        car.sourceUrl,
        car.updatedAt,
        car.category,
        car.listingTier,
      )
    }

    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  await setMetadata('generatedAt', inventory.generatedAt)
  await setMetadata('source', inventory.source)
}

async function exportInventorySnapshot(): Promise<void> {
  const inventory = await getInventorySnapshot()
  await writeFile(INVENTORY_FILE, JSON.stringify(inventory, null, 2), 'utf8')
}

export async function refreshInventory(): Promise<InventoryStore> {
  const cars = await scrapeEncarInventory()
  const inventory: InventoryStore = {
    generatedAt: new Date().toISOString(),
    source: INVENTORY_SOURCE,
    totalCars: cars.length,
    cars,
  }

  await saveInventoryToDatabase(inventory)
  await exportInventorySnapshot()
  return inventory
}

export async function getInventorySnapshot(): Promise<InventoryStore> {
  const db = await getDatabase()
  const generatedAt = (await getMetadataValue('generatedAt')) ?? new Date(0).toISOString()
  const source = (await getMetadataValue('source')) ?? INVENTORY_SOURCE
  const rows = db.prepare('SELECT * FROM cars ORDER BY updated_at DESC, price DESC').all() as Record<string, unknown>[]

  return {
    generatedAt,
    source,
    totalCars: rows.length,
    cars: rows.map(mapCarRecord),
  }
}

export async function hasInventory(): Promise<boolean> {
  const db = await getDatabase()
  const row = db.prepare('SELECT COUNT(*) AS count FROM cars').get() as CountRow
  return row.count > 0
}

export async function isInventoryStale(): Promise<boolean> {
  const generatedAt = await getMetadataValue('generatedAt')

  if (!generatedAt) {
    return true
  }

  return Date.now() - new Date(generatedAt).getTime() > REFRESH_INTERVAL_MS
}

export async function ensureFreshInventory(): Promise<void> {
  const inventoryExists = await hasInventory()

  if (!inventoryExists || (await isInventoryStale())) {
    await refreshInventory()
  }
}

async function getFilterOptions(language: LanguageCode): Promise<FilterOptions> {
  const db = await getDatabase()
  const fuelRows = db.prepare('SELECT DISTINCT fuel_type AS value FROM cars ORDER BY fuel_type ASC').all() as Array<{
    value: string
  }>
  const locationRows = db.prepare('SELECT DISTINCT location AS value FROM cars ORDER BY location ASC').all() as Array<{
    value: string
  }>
  const priceRange = db.prepare('SELECT MIN(price) AS min, MAX(price) AS max FROM cars').get() as NumericRangeRow
  const yearRange = db.prepare('SELECT MIN(year) AS min, MAX(year) AS max FROM cars').get() as NumericRangeRow
  const mileageRange = db.prepare('SELECT MIN(mileage) AS min, MAX(mileage) AS max FROM cars').get() as NumericRangeRow
  const fuelTypes = fuelRows.map((row) => row.value)
  const locations = locationRows.map((row) => row.value)

  return {
    fuelTypes: await buildTranslatedOptions(fuelTypes, language),
    locations: await buildTranslatedOptions(locations, language),
    priceRange: {
      min: priceRange.min ?? 0,
      max: priceRange.max ?? 0,
    },
    yearRange: {
      min: yearRange.min ?? 0,
      max: yearRange.max ?? 0,
    },
    mileageRange: {
      min: mileageRange.min ?? 0,
      max: mileageRange.max ?? 0,
    },
  }
}

export async function queryInventory(params: {
  filters: InventoryFilters
  sort: CarSort
  page: number
  pageSize: number
  language: LanguageCode
}): Promise<InventoryResponse> {
  const db = await getDatabase()
  const generatedAt = (await getMetadataValue('generatedAt')) ?? new Date(0).toISOString()
  const source = (await getMetadataValue('source')) ?? INVENTORY_SOURCE
  const { whereSql, params: sqlParams } = buildWhereClause(params.filters)
  const page = Math.max(1, params.page)
  const pageSize = Math.min(36, Math.max(1, params.pageSize))
  const offset = (page - 1) * pageSize

  const totalRow = db.prepare(`SELECT COUNT(*) AS count FROM cars ${whereSql}`).get(...sqlParams) as CountRow
  const totalCars = totalRow.count
  const totalPages = totalCars === 0 ? 1 : Math.ceil(totalCars / pageSize)

  const featuredRows = db
    .prepare(`SELECT * FROM cars ${whereSql} ORDER BY updated_at DESC, price DESC LIMIT 3`)
    .all(...sqlParams) as Record<string, unknown>[]

  const rows = db
    .prepare(`SELECT * FROM cars ${whereSql} ORDER BY ${getOrderBy(params.sort)} LIMIT ? OFFSET ?`)
    .all(...sqlParams, pageSize, offset) as Record<string, unknown>[]

  const featuredCars = await addEnglishTitles(featuredRows.map(mapCarRecord))
  const cars = await addEnglishTitles(rows.map(mapCarRecord))

  return {
    generatedAt,
    source,
    totalCars,
    totalPages,
    page,
    pageSize,
    hasNextPage: page < totalPages,
    sort: params.sort,
    appliedFilters: params.filters,
    availableFilters: await getFilterOptions(params.language),
    featuredCars,
    cars,
  }
}
