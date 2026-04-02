import type { CurrencyCode, CurrencyRatesResponse } from './types.js'

const GOOGLE_FINANCE_BASE = 'https://www.google.com/finance/quote'
const CACHE_TTL_MS = 60 * 60 * 1000

const CURRENCIES: CurrencyCode[] = ['KRW', 'USD', 'EUR', 'JPY', 'RUB', 'AED']

const RATE_PAIRS: Record<Exclude<CurrencyCode, 'KRW'>, string> = {
  USD: 'KRW-USD',
  EUR: 'KRW-EUR',
  JPY: 'KRW-JPY',
  RUB: 'KRW-RUB',
  AED: 'KRW-AED',
}

let cachedRates: CurrencyRatesResponse | null = null

function normalizeRateValue(rawValue: string): number {
  const normalized = rawValue.replace(/,/g, '').trim()
  const parsed = Number.parseFloat(normalized)

  if (!Number.isFinite(parsed)) {
    throw new Error(`Unable to parse currency rate: ${rawValue}`)
  }

  return parsed
}

function extractRateFromHtml(html: string): number {
  const regexes = [
    /class="YMlKec fxKbKc">([^<]+)</,
    /<div[^>]*class="YMlKec fxKbKc"[^>]*>([^<]+)</,
    /<div[^>]*data-last-price="([^"]+)"/,
    /<meta itemprop="price" content="([^"]+)"/,
  ]

  for (const regex of regexes) {
    const match = html.match(regex)
    if (match?.[1]) {
      return normalizeRateValue(match[1])
    }
  }

  // Fallback: look around the currency heading and timestamp copy.
  const textContent = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

  const match = textContent.match(/Share\s+([0-9.,]+)\s+[A-Z][a-z]{2}\s+\d{1,2},/)
  if (match?.[1]) {
    return normalizeRateValue(match[1])
  }

  throw new Error('Unable to extract rate from Google Finance response')
}

async function fetchGoogleFinanceRate(pair: string): Promise<number> {
  const url = `${GOOGLE_FINANCE_BASE}/${pair}?hl=en`
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  })

  if (!response.ok) {
    throw new Error(`Google Finance returned ${response.status} for ${pair}`)
  }

  const html = await response.text()
  return extractRateFromHtml(html)
}

export async function refreshCurrencyRates(): Promise<CurrencyRatesResponse> {
  const rates = {
    KRW: 1,
    USD: await fetchGoogleFinanceRate(RATE_PAIRS.USD),
    EUR: await fetchGoogleFinanceRate(RATE_PAIRS.EUR),
    JPY: await fetchGoogleFinanceRate(RATE_PAIRS.JPY),
    RUB: await fetchGoogleFinanceRate(RATE_PAIRS.RUB),
    AED: await fetchGoogleFinanceRate(RATE_PAIRS.AED),
  } satisfies Record<CurrencyCode, number>

  cachedRates = {
    baseCurrency: 'KRW',
    source: 'Google Finance',
    fetchedAt: new Date().toISOString(),
    rates,
  }

  return cachedRates
}

export async function getCurrencyRates(): Promise<CurrencyRatesResponse> {
  if (cachedRates && Date.now() - new Date(cachedRates.fetchedAt).getTime() < CACHE_TTL_MS) {
    return cachedRates
  }

  try {
    return await refreshCurrencyRates()
  } catch (error) {
    if (cachedRates) {
      return cachedRates
    }

    throw error
  }
}

export function getSupportedCurrencies(): CurrencyCode[] {
  return CURRENCIES
}
