import { refreshInventory } from '../storage.js'

async function main(): Promise<void> {
  const inventory = await refreshInventory()
  console.log(`Saved ${inventory.totalCars} cars to data/inventory.json at ${inventory.generatedAt}`)
}

void main().catch((error) => {
  console.error('Data refresh failed', error)
  process.exit(1)
})
