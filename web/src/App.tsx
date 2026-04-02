import { useEffect, useMemo, useRef, useState } from 'react'

import { currencyOptions, languageMeta, languageOptions, translations } from './i18n'
import type {
  CarCategory,
  CarRecord,
  CarSort,
  CurrencyCode,
  InventoryResponse,
  LanguageCode,
  ListingTier,
  MarketResponse,
} from './types'

type CategoryFilter = 'all' | CarCategory
type TierFilter = 'all' | ListingTier

const initialRangeValues = {
  minPrice: '',
  maxPrice: '',
  minYear: '',
  maxYear: '',
  minMileage: '',
  maxMileage: '',
}

interface SelectOption {
  value: string
  label: string
}

interface FilterSelectProps {
  ariaLabel: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  className?: string
}

function FilterSelect({ ariaLabel, value, options, onChange, className }: FilterSelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const selectedOption = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleEscape)

    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [])

  return (
    <div className={`custom-select ${className ?? ''} ${isOpen ? 'is-open' : ''}`.trim()} ref={rootRef}>
      <button
        type="button"
        className="custom-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((current) => !current)}
      >
        <span>{selectedOption?.label ?? ''}</span>
        <span className="custom-select-arrow" aria-hidden="true">
          ▾
        </span>
      </button>

      {isOpen && (
        <div className="custom-select-menu" role="listbox" aria-label={ariaLabel}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={`custom-select-option ${option.value === value ? 'is-selected' : ''}`}
              onClick={() => {
                onChange(option.value)
                setIsOpen(false)
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function getVisiblePages(currentPage: number, totalPages: number): number[] {
  const start = Math.max(1, currentPage - 2)
  const end = Math.min(totalPages, currentPage + 2)
  return Array.from({ length: end - start + 1 }, (_, index) => start + index)
}

function getStoredValue<T extends string>(key: string, fallback: T): T {
  if (typeof window === 'undefined') {
    return fallback
  }

  const value = window.localStorage.getItem(key)
  return (value as T | null) ?? fallback
}

function convertPriceManToKrw(priceMan: number): number {
  return priceMan * 10_000
}

function convertKrwToCurrency(krwAmount: number, currency: CurrencyCode, market: MarketResponse | null): number {
  if (!market || currency === 'KRW') {
    return krwAmount
  }

  return krwAmount * (market.rates[currency] ?? 1)
}

function convertDisplayValueToPriceMan(
  rawValue: string,
  currency: CurrencyCode,
  market: MarketResponse | null,
): number | undefined {
  if (!rawValue) {
    return undefined
  }

  const parsed = Number(rawValue)
  if (!Number.isFinite(parsed)) {
    return undefined
  }

  if (!market && currency !== 'KRW') {
    return undefined
  }

  const krwAmount = currency === 'KRW' ? parsed : parsed / (market?.rates[currency] ?? 1)
  return krwAmount / 10_000
}

function formatPlainNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(value)
}

function formatMileage(mileage: number, locale: string): string {
  return `${formatPlainNumber(mileage, locale)} km`
}

function formatConvertedPrice(
  priceMan: number,
  currency: CurrencyCode,
  locale: string,
  market: MarketResponse | null,
): string {
  const effectiveCurrency = market ? currency : 'KRW'
  const amount = convertKrwToCurrency(convertPriceManToKrw(priceMan), effectiveCurrency, market)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: effectiveCurrency,
    maximumFractionDigits: effectiveCurrency === 'JPY' || effectiveCurrency === 'KRW' ? 0 : 2,
  }).format(amount)
}

function getTopPrice(
  cars: CarRecord[],
  currency: CurrencyCode,
  locale: string,
  market: MarketResponse | null,
): string {
  if (cars.length === 0) {
    return '--'
  }

  const maxPrice = cars.reduce((max, car) => (car.price > max ? car.price : max), cars[0].price)
  return formatConvertedPrice(maxPrice, currency, locale, market)
}

function formatPricePlaceholder(
  priceMan: number | undefined,
  currency: CurrencyCode,
  locale: string,
  market: MarketResponse | null,
): string {
  if (priceMan === undefined) {
    return ''
  }

  const effectiveCurrency = market ? currency : 'KRW'
  const amount = convertKrwToCurrency(convertPriceManToKrw(priceMan), effectiveCurrency, market)
  return formatPlainNumber(amount, locale)
}

function getDisplayTitle(car: CarRecord): string {
  return car.englishTitle ?? car.title
}

function App() {
  const [inventory, setInventory] = useState<InventoryResponse | null>(null)
  const [market, setMarket] = useState<MarketResponse | null>(null)
  const [language, setLanguage] = useState<LanguageCode>(() => getStoredValue('encar-language', 'en'))
  const [currency, setCurrency] = useState<CurrencyCode>(() => getStoredValue('encar-currency', 'USD'))
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [listingTier, setListingTier] = useState<TierFilter>('all')
  const [fuelType, setFuelType] = useState('')
  const [location, setLocation] = useState('')
  const [sort, setSort] = useState<CarSort>('fresh')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(9)
  const [ranges, setRanges] = useState(initialRangeValues)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const previousCurrencyRef = useRef(currency)

  const copy = translations[language]
  const { locale, dir } = languageMeta[language]

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dir = dir
    window.localStorage.setItem('encar-language', language)
  }, [dir, language])

  useEffect(() => {
    window.localStorage.setItem('encar-currency', currency)
  }, [currency])

  useEffect(() => {
    if (previousCurrencyRef.current !== currency) {
      previousCurrencyRef.current = currency
      setRanges((current) => ({
        ...current,
        minPrice: '',
        maxPrice: '',
      }))
    }
  }, [currency])

  useEffect(() => {
    const abortController = new AbortController()

    async function fetchMarket() {
      try {
        const response = await fetch('/api/market', {
          signal: abortController.signal,
        })

        if (!response.ok) {
          throw new Error('Unable to load Google Finance currency rates.')
        }

        const payload = (await response.json()) as MarketResponse
        setMarket(payload)
      } catch (fetchError) {
        if (fetchError instanceof Error && fetchError.name === 'AbortError') {
          return
        }

        console.error(fetchError)
      }
    }

    void fetchMarket()

    return () => abortController.abort()
  }, [])

  useEffect(() => {
    const abortController = new AbortController()

    async function fetchCars() {
      try {
        setLoading(true)

        const searchParams = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          sort,
          language,
        })

        if (query.trim()) {
          searchParams.set('q', query.trim())
        }

        if (category !== 'all') {
          searchParams.set('category', category)
        }

        if (listingTier !== 'all') {
          searchParams.set('listingTier', listingTier)
        }

        if (fuelType) {
          searchParams.set('fuelType', fuelType)
        }

        if (location) {
          searchParams.set('location', location)
        }

        const minPrice = convertDisplayValueToPriceMan(ranges.minPrice, currency, market)
        const maxPrice = convertDisplayValueToPriceMan(ranges.maxPrice, currency, market)

        if (minPrice !== undefined) {
          searchParams.set('minPrice', String(minPrice))
        }

        if (maxPrice !== undefined) {
          searchParams.set('maxPrice', String(maxPrice))
        }

        if (ranges.minYear) {
          searchParams.set('minYear', ranges.minYear)
        }

        if (ranges.maxYear) {
          searchParams.set('maxYear', ranges.maxYear)
        }

        if (ranges.minMileage) {
          searchParams.set('minMileage', ranges.minMileage)
        }

        if (ranges.maxMileage) {
          searchParams.set('maxMileage', ranges.maxMileage)
        }

        const response = await fetch(`/api/cars?${searchParams.toString()}`, {
          signal: abortController.signal,
        })

        if (!response.ok) {
          throw new Error('Unable to load the ENCAR inventory right now.')
        }

        const payload = (await response.json()) as InventoryResponse
        setInventory(payload)
        setError(null)
      } catch (fetchError) {
        if (fetchError instanceof Error && fetchError.name === 'AbortError') {
          return
        }

        setError(fetchError instanceof Error ? fetchError.message : 'Unexpected client error.')
      } finally {
        setLoading(false)
      }
    }

    void fetchCars()

    return () => abortController.abort()
  }, [category, currency, fuelType, language, listingTier, location, market, page, pageSize, query, ranges, sort])

  const updatedLabel = inventory
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(inventory.generatedAt))
    : '--'

  const marketUpdatedLabel = market
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(market.fetchedAt))
    : copy.marketLoading

  const visiblePages = useMemo(() => {
    return inventory ? getVisiblePages(inventory.page, inventory.totalPages) : []
  }, [inventory])

  const sortOptions: SelectOption[] = [
    { value: 'fresh', label: copy.newestFirst },
    { value: 'priceHigh', label: copy.priceHigh },
    { value: 'priceLow', label: copy.priceLow },
    { value: 'mileageLow', label: copy.mileageLow },
    { value: 'yearHigh', label: copy.yearHigh },
    { value: 'yearLow', label: copy.yearLow },
  ]

  const tierOptions: SelectOption[] = [
    { value: 'all', label: copy.allTiers },
    { value: 'premium', label: copy.premium },
    { value: 'general', label: copy.general },
  ]

  const fuelOptions: SelectOption[] = [
    { value: '', label: copy.allFuelTypes },
    ...((inventory?.availableFilters.fuelTypes ?? []).map((option) => ({
      value: option.value,
      label: option.label,
    })) satisfies SelectOption[]),
  ]

  const locationOptions: SelectOption[] = [
    { value: '', label: copy.allLocations },
    ...((inventory?.availableFilters.locations ?? []).map((option) => ({
      value: option.value,
      label: option.label,
    })) satisfies SelectOption[]),
  ]

  const pageSizeOptions: SelectOption[] = [
    { value: '9', label: '9' },
    { value: '12', label: '12' },
    { value: '18', label: '18' },
  ]

  function resetFilters(): void {
    setQuery('')
    setCategory('all')
    setListingTier('all')
    setFuelType('')
    setLocation('')
    setSort('fresh')
    setPage(1)
    setPageSize(9)
    setRanges(initialRangeValues)
  }

  function updateRange(name: keyof typeof initialRangeValues, value: string): void {
    setPage(1)
    setRanges((current) => ({ ...current, [name]: value }))
  }

  return (
    <div className="page-shell">
      <header className="hero-panel">
        <div className="hero-copy">
          <div className="hero-toolbar">
            <FilterSelect
              ariaLabel="Language"
              value={language}
              options={languageOptions}
              onChange={(nextValue) => setLanguage(nextValue as LanguageCode)}
              className="is-compact"
            />
            <FilterSelect
              ariaLabel="Currency"
              value={currency}
              options={currencyOptions}
              onChange={(nextValue) => setCurrency(nextValue as CurrencyCode)}
              className="is-compact"
            />
          </div>

          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.heroTitle}</h1>
          <p className="hero-text">{copy.heroText}</p>

          <div className="hero-actions">
            <a href="#inventory" className="primary-action">
              {copy.browseInventory}
            </a>
            <span className="secondary-meta">
              {copy.updated} {updatedLabel}
            </span>
          </div>
          <p className="market-meta">
            Google Finance · {marketUpdatedLabel}
          </p>
        </div>

        <div className="hero-stats">
          <article className="stat-card">
            <span className="stat-label">{copy.carsMatched}</span>
            <strong>{inventory?.totalCars ?? 0}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">{copy.storage}</span>
            <strong>{copy.storageValue}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">{copy.topAskingPrice}</span>
            <strong>
              {inventory
                ? getTopPrice(inventory.featuredCars.length ? inventory.featuredCars : inventory.cars, currency, locale, market)
                : '--'}
            </strong>
          </article>
        </div>
      </header>

      <section className="featured-strip">
        {(inventory?.featuredCars ?? []).map((car) => (
          <article key={car.id} className="featured-card">
            <img src={car.photoUrl} alt={getDisplayTitle(car)} loading="lazy" />
            <div className="featured-overlay">
              <span>{car.category === 'domestic' ? copy.domestic : copy.imported}</span>
              <h2>{getDisplayTitle(car)}</h2>
              <p>
                {car.year} · {formatMileage(car.mileage, locale)} · {car.location}
              </p>
            </div>
          </article>
        ))}
      </section>

      <section id="inventory" className="inventory-section">
        <div className="inventory-header">
          <div>
            <p className="eyebrow">{copy.inventoryEyebrow}</p>
            <h2>{copy.inventoryTitle}</h2>
          </div>

          <div className="controls controls-primary">
            <label className="search-field">
              <span className="sr-only">{copy.searchPlaceholder}</span>
              <input
                type="search"
                placeholder={copy.searchPlaceholder}
                value={query}
                onChange={(event) => {
                  setPage(1)
                  setQuery(event.target.value)
                }}
              />
            </label>

            <div className="pill-group" role="tablist" aria-label="Category filters">
              <button
                type="button"
                className={category === 'all' ? 'is-active' : ''}
                onClick={() => {
                  setPage(1)
                  setCategory('all')
                }}
              >
                {copy.all}
              </button>
              <button
                type="button"
                className={category === 'domestic' ? 'is-active' : ''}
                onClick={() => {
                  setPage(1)
                  setCategory('domestic')
                }}
              >
                {copy.domestic}
              </button>
              <button
                type="button"
                className={category === 'imported' ? 'is-active' : ''}
                onClick={() => {
                  setPage(1)
                  setCategory('imported')
                }}
              >
                {copy.imported}
              </button>
            </div>

            <label className="sort-field">
              <span className="sr-only">{copy.sort}</span>
              <FilterSelect
                ariaLabel={copy.sort}
                value={sort}
                options={sortOptions}
                onChange={(nextValue) => {
                  setPage(1)
                  setSort(nextValue as CarSort)
                }}
              />
            </label>
          </div>

          <div className="controls controls-secondary">
            <label className="sort-field">
              <span className="field-label">{copy.tier}</span>
              <FilterSelect
                ariaLabel={copy.tier}
                value={listingTier}
                options={tierOptions}
                onChange={(nextValue) => {
                  setPage(1)
                  setListingTier(nextValue as TierFilter)
                }}
              />
            </label>

            <label className="sort-field">
              <span className="field-label">{copy.fuel}</span>
              <FilterSelect
                ariaLabel={copy.fuel}
                value={fuelType}
                options={fuelOptions}
                onChange={(nextValue) => {
                  setPage(1)
                  setFuelType(nextValue)
                }}
              />
            </label>

            <label className="sort-field">
              <span className="field-label">{copy.location}</span>
              <FilterSelect
                ariaLabel={copy.location}
                value={location}
                options={locationOptions}
                onChange={(nextValue) => {
                  setPage(1)
                  setLocation(nextValue)
                }}
              />
            </label>

            <label className="sort-field">
              <span className="field-label">{copy.perPage}</span>
              <FilterSelect
                ariaLabel={copy.perPage}
                value={String(pageSize)}
                options={pageSizeOptions}
                onChange={(nextValue) => {
                  setPage(1)
                  setPageSize(Number(nextValue))
                }}
              />
            </label>

            <button type="button" className="secondary-action" onClick={resetFilters}>
              {copy.resetFilters}
            </button>
          </div>

          <div className="range-grid">
            <label className="range-field">
              <span className="field-label">{copy.priceMin}</span>
              <input
                type="number"
                value={ranges.minPrice}
                placeholder={formatPricePlaceholder(inventory?.availableFilters.priceRange.min, currency, locale, market)}
                onChange={(event) => updateRange('minPrice', event.target.value)}
              />
            </label>
            <label className="range-field">
              <span className="field-label">{copy.priceMax}</span>
              <input
                type="number"
                value={ranges.maxPrice}
                placeholder={formatPricePlaceholder(inventory?.availableFilters.priceRange.max, currency, locale, market)}
                onChange={(event) => updateRange('maxPrice', event.target.value)}
              />
            </label>
            <label className="range-field">
              <span className="field-label">{copy.yearMin}</span>
              <input
                type="number"
                min={inventory?.availableFilters.yearRange.min}
                max={inventory?.availableFilters.yearRange.max}
                value={ranges.minYear}
                placeholder={String(inventory?.availableFilters.yearRange.min ?? '')}
                onChange={(event) => updateRange('minYear', event.target.value)}
              />
            </label>
            <label className="range-field">
              <span className="field-label">{copy.yearMax}</span>
              <input
                type="number"
                min={inventory?.availableFilters.yearRange.min}
                max={inventory?.availableFilters.yearRange.max}
                value={ranges.maxYear}
                placeholder={String(inventory?.availableFilters.yearRange.max ?? '')}
                onChange={(event) => updateRange('maxYear', event.target.value)}
              />
            </label>
            <label className="range-field">
              <span className="field-label">{copy.mileageMin}</span>
              <input
                type="number"
                min={inventory?.availableFilters.mileageRange.min}
                max={inventory?.availableFilters.mileageRange.max}
                value={ranges.minMileage}
                placeholder={String(inventory?.availableFilters.mileageRange.min ?? '')}
                onChange={(event) => updateRange('minMileage', event.target.value)}
              />
            </label>
            <label className="range-field">
              <span className="field-label">{copy.mileageMax}</span>
              <input
                type="number"
                min={inventory?.availableFilters.mileageRange.min}
                max={inventory?.availableFilters.mileageRange.max}
                value={ranges.maxMileage}
                placeholder={String(inventory?.availableFilters.mileageRange.max ?? '')}
                onChange={(event) => updateRange('maxMileage', event.target.value)}
              />
            </label>
          </div>
        </div>

        {loading && <div className="status-panel">{copy.loading}</div>}
        {error && <div className="status-panel is-error">{error}</div>}

        {!loading && !error && inventory && (
          <>
            <div className="results-summary">
              <span>
                {formatPlainNumber(inventory.totalCars, locale)} {copy.foundCars} · {copy.page}{' '}
                {inventory.page} {copy.of} {inventory.totalPages}
              </span>
            </div>

            <div className="inventory-grid">
              {inventory.cars.map((car) => (
                <article key={car.id} className="car-card">
                  <div className="card-media">
                    <img src={car.photoUrl} alt={getDisplayTitle(car)} loading="lazy" />
                    <div className="card-chip-row">
                      <span>{car.listingTier === 'premium' ? copy.premium : copy.general}</span>
                      <span>{car.fuelType}</span>
                    </div>
                  </div>

                  <div className="card-body">
                    <div className="card-topline">
                      <span>{car.location}</span>
                      <span>{car.year}</span>
                    </div>

                    <h3>{getDisplayTitle(car)}</h3>

                    <dl className="card-specs">
                      <div>
                        <dt>{copy.mileage}</dt>
                        <dd>{formatMileage(car.mileage, locale)}</dd>
                      </div>
                      <div>
                        <dt>{copy.price}</dt>
                        <dd>{formatConvertedPrice(car.price, currency, locale, market)}</dd>
                      </div>
                    </dl>

                    <p className="price-caption">{formatConvertedPrice(car.price, currency, locale, market)}</p>

                    <a
                      className="card-action"
                      href={car.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {copy.openOnEncar}
                    </a>
                  </div>
                </article>
              ))}
            </div>

            <nav className="pagination" aria-label="Inventory pagination">
              <button
                type="button"
                disabled={inventory.page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {copy.previous}
              </button>

              {visiblePages.map((pageNumber) => (
                <button
                  key={pageNumber}
                  type="button"
                  className={pageNumber === inventory.page ? 'is-active' : ''}
                  onClick={() => setPage(pageNumber)}
                >
                  {pageNumber}
                </button>
              ))}

              <button
                type="button"
                disabled={!inventory.hasNextPage}
                onClick={() => setPage((current) => current + 1)}
              >
                {copy.next}
              </button>
            </nav>
          </>
        )}
      </section>
    </div>
  )
}

export default App
