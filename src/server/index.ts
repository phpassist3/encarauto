import path from 'node:path'

import cors from 'cors'
import cron from 'node-cron'
import express from 'express'

import { getCurrencyRates, getSupportedCurrencies, refreshCurrencyRates } from './currency.js'
import { translateTexts } from './translation.js'
import type { CarSort, InventoryFilters, LanguageCode, ListingTier } from './types.js'
import { ensureFreshInventory, hasInventory, queryInventory, refreshInventory } from './storage.js'

const app = express()
const port = Number.parseInt(process.env.PORT ?? '4000', 10)
const webDistPath = path.join(process.cwd(), 'web', 'dist')

function getPositiveInteger(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function getOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined
  }

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function getSort(value: unknown): CarSort {
  const sort = String(value ?? '')
  const allowedSorts: CarSort[] = ['fresh', 'priceHigh', 'priceLow', 'mileageLow', 'yearHigh', 'yearLow']

  return allowedSorts.includes(sort as CarSort) ? (sort as CarSort) : 'fresh'
}

function getLanguage(value: unknown): LanguageCode {
  const language = String(value ?? '')
  const allowedLanguages: LanguageCode[] = ['en', 'ru', 'ar', 'zh']

  return allowedLanguages.includes(language as LanguageCode) ? (language as LanguageCode) : 'en'
}

function getFilters(query: express.Request['query']): InventoryFilters {
  const category = query.category === 'domestic' || query.category === 'imported' ? query.category : undefined
  const listingTier =
    query.listingTier === 'general' || query.listingTier === 'premium'
      ? (query.listingTier as ListingTier)
      : undefined

  return {
    query: typeof query.q === 'string' ? query.q : undefined,
    category,
    listingTier,
    fuelType: typeof query.fuelType === 'string' ? query.fuelType : undefined,
    location: typeof query.location === 'string' ? query.location : undefined,
    minPrice: getOptionalNumber(query.minPrice),
    maxPrice: getOptionalNumber(query.maxPrice),
    minYear: getOptionalNumber(query.minYear),
    maxYear: getOptionalNumber(query.maxYear),
    minMileage: getOptionalNumber(query.minMileage),
    maxMileage: getOptionalNumber(query.maxMileage),
  }
}

app.use(cors())
app.use(express.json())

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    timestamp: new Date().toISOString(),
    storage: 'sqlite',
  })
})

app.get('/api/cars', async (request, response, next) => {
  try {
    await ensureFreshInventory()
    const inventory = await queryInventory({
      filters: getFilters(request.query),
      sort: getSort(request.query.sort),
      page: getPositiveInteger(request.query.page, 1),
      pageSize: getPositiveInteger(request.query.pageSize, 9),
      language: getLanguage(request.query.language),
    })
    response.json(inventory)
  } catch (error) {
    next(error)
  }
})

app.get('/api/market', async (_request, response, next) => {
  try {
    const rates = await getCurrencyRates()
    response.json({
      ...rates,
      supportedCurrencies: getSupportedCurrencies(),
    })
  } catch (error) {
    next(error)
  }
})

app.post('/api/translations', async (request, response, next) => {
  try {
    const language = request.body?.language as LanguageCode | undefined
    const texts = Array.isArray(request.body?.texts)
      ? request.body.texts.filter((text: unknown): text is string => typeof text === 'string')
      : []

    if (!language) {
      response.status(400).json({ message: 'language is required' })
      return
    }

    const translations = await translateTexts(texts, language)
    response.json(translations)
  } catch (error) {
    next(error)
  }
})

app.post('/api/refresh', async (_request, response, next) => {
  try {
    const inventory = await refreshInventory()
    response.json(inventory)
  } catch (error) {
    next(error)
  }
})

app.use(express.static(webDistPath))

app.get('*name', (_request, response) => {
  response.sendFile(path.join(webDistPath, 'index.html'))
})

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : 'Unknown server error'
  response.status(500).json({ message })
})

async function start(): Promise<void> {
  const inventoryExists = await hasInventory()

  if (!inventoryExists) {
    await refreshInventory()
  } else {
    void ensureFreshInventory().catch((error) => {
      console.error('Failed to refresh stale inventory', error)
    })
  }

  void refreshCurrencyRates().catch((error) => {
    console.error('Initial currency rate refresh failed', error)
  })

  cron.schedule('0 3 * * *', () => {
    void refreshInventory().catch((error) => {
      console.error('Scheduled inventory refresh failed', error)
    })
  })

  cron.schedule('15 * * * *', () => {
    void refreshCurrencyRates().catch((error) => {
      console.error('Scheduled currency refresh failed', error)
    })
  })

  app.listen(port, () => {
    console.log(`Server listening on http://localhost:${port}`)
  })
}

void start().catch((error) => {
  console.error('Unable to start server', error)
  process.exit(1)
})
