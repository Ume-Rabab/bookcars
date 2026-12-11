/*
 * SafarRent v2 — deterministic demo fleet for the Smart Maintenance Horizon.
 *
 *   npm run seed:demo      (from backend/, inside the api container)
 *
 * Idempotent: demo vehicles are matched by their DEMO-A…DEMO-F licence plate and
 * updated in place. Every row is isDemo: true and is labelled DEMO DATA in the UI.
 * Run the Pakistan operations seed first so a supplier and hub locations exist.
 */
const mongoose = require('mongoose')
require('dotenv').config()

const DB_URI = process.env.BC_DB_URI
if (!DB_URI) {
  throw new Error('BC_DB_URI must be configured explicitly.')
}

const DAY = 24 * 60 * 60 * 1000
const today = new Date()
const plusDays = (days) => new Date(today.getTime() + days * DAY)

const demoCars = [
  {
    demoKey: 'A',
    name: 'Demo A — Honda City (sedan)',
    licensePlate: 'DEMO-A',
    seats: 5,
    is4x4: false,
    groundClearanceMm: 150,
    luggageCapacity: 2,
    terrainCapability: 'HIGHWAY_INTERCITY',
    currentOdometerKm: 43_200,
    nextServiceDueOdometerKm: 45_000,
    nextServiceDueDate: plusDays(120),
    lastServiceOdometerKm: 40_000,
    lastServiceDate: plusDays(-60),
  },
  {
    demoKey: 'B',
    name: 'Demo B — Suzuki Cultus (hatchback)',
    licensePlate: 'DEMO-B',
    seats: 5,
    is4x4: false,
    groundClearanceMm: 145,
    luggageCapacity: 1,
    terrainCapability: 'CITY_ONLY',
    currentOdometerKm: 900,
    nextServiceDueOdometerKm: 1_000,
    nextServiceDueDate: plusDays(120),
    lastServiceOdometerKm: 100,
    lastServiceDate: plusDays(-30),
  },
  {
    demoKey: 'C',
    name: 'Demo C — Toyota Fortuner (4x4, overdue)',
    licensePlate: 'DEMO-C',
    seats: 7,
    is4x4: true,
    groundClearanceMm: 225,
    luggageCapacity: 3,
    terrainCapability: 'NORTHERN_MOUNTAINS',
    currentOdometerKm: 60_000,
    nextServiceDueOdometerKm: 59_000,
    nextServiceDueDate: plusDays(-10),
    lastServiceOdometerKm: 54_000,
    lastServiceDate: plusDays(-200),
  },
  {
    demoKey: 'D',
    name: 'Demo D — Toyota Prado (4x4, Hunza-ready)',
    licensePlate: 'DEMO-D',
    seats: 5,
    is4x4: true,
    groundClearanceMm: 220,
    luggageCapacity: 3,
    terrainCapability: 'NORTHERN_MOUNTAINS',
    currentOdometerKm: 40_000,
    nextServiceDueOdometerKm: 45_000,
    nextServiceDueDate: plusDays(150),
    lastServiceOdometerKm: 35_000,
    lastServiceDate: plusDays(-45),
  },
  {
    demoKey: 'E',
    name: 'Demo E — Suzuki WagonR (hatchback, not 4x4)',
    licensePlate: 'DEMO-E',
    seats: 5,
    is4x4: false,
    groundClearanceMm: 140,
    luggageCapacity: 1,
    terrainCapability: 'HIGHWAY_INTERCITY',
    currentOdometerKm: 20_000,
    nextServiceDueOdometerKm: 25_000,
    nextServiceDueDate: plusDays(150),
    lastServiceOdometerKm: 15_000,
    lastServiceDate: plusDays(-45),
  },
  {
    demoKey: 'F',
    name: 'Demo F — Unverified vehicle (missing service data)',
    licensePlate: 'DEMO-F',
    seats: 5,
    is4x4: false,
    groundClearanceMm: null,
    luggageCapacity: null,
    terrainCapability: 'HIGHWAY_INTERCITY',
    currentOdometerKm: null,
    nextServiceDueOdometerKm: null,
    nextServiceDueDate: null,
    lastServiceOdometerKm: null,
    lastServiceDate: null,
  },
]

async function run() {
  await mongoose.connect(DB_URI)
  const db = mongoose.connection.db
  const cars = db.collection('Car')
  const users = db.collection('User')

  const template = await cars.findOne({ listingStatus: 'APPROVED' })
  if (!template) {
    throw new Error('Run the Pakistan operations seed first (npm run seed:fyp-demo) so a supplier and hub locations exist.')
  }

  const supplier = await users.findOne({ type: 'supplier' })
  if (!supplier) {
    throw new Error('No supplier account found. Run the Pakistan operations seed first.')
  }

  let created = 0
  let updated = 0

  for (const spec of demoCars) {
    const existing = await cars.findOne({ licensePlate: spec.licensePlate })
    const doc = {
      name: spec.name,
      licensePlate: spec.licensePlate,
      registrationPlate: spec.licensePlate,
      supplier: supplier._id,
      locations: template.locations,
      deliveryLocations: template.deliveryLocations || [],
      minimumAge: 21,
      dailyPrice: 9000,
      deposit: 15000,
      securityDepositPkr: 15000,
      available: spec.demoKey !== 'C',
      fullyBooked: false,
      comingSoon: false,
      type: 'gasoline',
      gearbox: 'automatic',
      aircon: true,
      seats: spec.seats,
      doors: 4,
      fuelPolicy: 'TANK_TO_TANK',
      mileage: -1,
      cancellation: 0,
      amendments: 0,
      theftProtection: 0,
      collisionDamageWaiver: 0,
      fullInsurance: 0,
      additionalDriver: 0,
      range: 'Midi',
      multimedia: [],
      rating: 4.7,
      trips: 12,
      terrainCapability: spec.terrainCapability,
      selfDriveAvailable: true,
      withDriverAvailable: true,
      driverDailyAllowancePkr: 2500,
      outOfCitySurchargePkr: 1500,
      listingStatus: 'APPROVED',
      reviewedAt: today,
      // maintenance horizon
      currentOdometerKm: spec.currentOdometerKm,
      odometerUpdatedAt: today,
      odometerUpdatedBy: supplier._id,
      odometerSource: 'SUPPLIER_ENTRY',
      lastServiceOdometerKm: spec.lastServiceOdometerKm,
      lastServiceDate: spec.lastServiceDate,
      nextServiceDueOdometerKm: spec.nextServiceDueOdometerKm,
      nextServiceDueDate: spec.nextServiceDueDate,
      serviceIntervalKm: 5_000,
      serviceIntervalDays: 180,
      is4x4: spec.is4x4,
      groundClearanceMm: spec.groundClearanceMm,
      passengerCapacity: spec.seats,
      luggageCapacity: spec.luggageCapacity,
      isDemo: true,
      floorPricePerDay: 7000,
      autoAcceptPricePerDay: 8500,
      updatedAt: today,
    }

    if (existing) {
      await cars.updateOne({ _id: existing._id }, { $set: doc })
      updated += 1
    } else {
      await cars.insertOne({ ...doc, createdAt: today })
      created += 1
    }
  }

  console.log(JSON.stringify({
    created,
    updated,
    demoVehicles: demoCars.map((car) => car.licensePlate),
    note: 'All demo vehicles are isDemo: true and display a DEMO DATA label.',
  }, null, 2))

  await mongoose.disconnect()
}

run().catch(async (error) => {
  console.error(error.message)
  try { await mongoose.disconnect() } catch { /* ignore */ }
  process.exit(1)
})
