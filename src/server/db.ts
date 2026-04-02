import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import Database from 'better-sqlite3'

const DATA_DIR = path.join(process.cwd(), 'data')
const SQLITE_PATH = path.join(DATA_DIR, 'encar.sqlite')

let database: Database.Database | null = null

async function ensureDataDirectory(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true })
}

function createSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cars (
      id TEXT PRIMARY KEY,
      manufacturer TEXT NOT NULL,
      model TEXT NOT NULL,
      badge TEXT NOT NULL,
      title TEXT NOT NULL,
      year INTEGER NOT NULL,
      mileage INTEGER NOT NULL,
      price REAL NOT NULL,
      price_label TEXT NOT NULL,
      fuel_type TEXT NOT NULL,
      location TEXT NOT NULL,
      photo_url TEXT NOT NULL,
      source_url TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      category TEXT NOT NULL,
      listing_tier TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_cars_category ON cars(category);
    CREATE INDEX IF NOT EXISTS idx_cars_listing_tier ON cars(listing_tier);
    CREATE INDEX IF NOT EXISTS idx_cars_price ON cars(price);
    CREATE INDEX IF NOT EXISTS idx_cars_year ON cars(year);
    CREATE INDEX IF NOT EXISTS idx_cars_mileage ON cars(mileage);
    CREATE INDEX IF NOT EXISTS idx_cars_updated_at ON cars(updated_at);
    CREATE INDEX IF NOT EXISTS idx_cars_fuel_type ON cars(fuel_type);
    CREATE INDEX IF NOT EXISTS idx_cars_location ON cars(location);
  `)
}

export async function getDatabase(): Promise<Database.Database> {
  if (database) {
    return database
  }

  await ensureDataDirectory()
  database = new Database(SQLITE_PATH)
  createSchema(database)
  return database
}

export { DATA_DIR }
