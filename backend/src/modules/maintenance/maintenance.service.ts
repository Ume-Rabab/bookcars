import mongoose from 'mongoose'
import * as bookcarsTypes from ':bookcars-types'
import * as env from '../../config/env.config'
import Car from '../../models/Car'
import Booking from '../../models/Booking'
import Maintenance from '../../models/Maintenance'
import MaintenanceSettings from '../../models/MaintenanceSettings'
import { BOOKING_RESERVATION_STATUSES } from '../../utils/bookingReservationHelper'
import {
  SAFARRENT_PLANNING_DEFAULTS,
  checkReturnAnomaly,
  computeHorizon,
  evaluateTrip,
  projectOdometerAtPickup,
  validateOdometerUpdate,
  type HorizonResult,
} from './maintenance.logic'

/** Statuses that still consume the vehicle before a future pickup. */
export const QUEUED_BOOKING_STATUSES = [...BOOKING_RESERVATION_STATUSES, bookcarsTypes.BookingStatus.Pending]

export const getSettings = async (): Promise<bookcarsTypes.MaintenanceSettings> => {
  const existing = await MaintenanceSettings.findOne().lean()
  if (existing) {
    return {
      dueSoonKm: existing.dueSoonKm ?? SAFARRENT_PLANNING_DEFAULTS.dueSoonKm,
      dueSoonDays: existing.dueSoonDays ?? SAFARRENT_PLANNING_DEFAULTS.dueSoonDays,
      tripReservePercent: existing.tripReservePercent ?? SAFARRENT_PLANNING_DEFAULTS.tripReservePercent,
      updatedAt: existing.updatedAt,
    }
  }
  const created = await MaintenanceSettings.create({ ...SAFARRENT_PLANNING_DEFAULTS })
  return {
    dueSoonKm: created.dueSoonKm,
    dueSoonDays: created.dueSoonDays,
    tripReservePercent: created.tripReservePercent,
    updatedAt: created.updatedAt,
  }
}

export const saveSettings = async (
  patch: Partial<bookcarsTypes.MaintenanceSettings>,
  userId?: string,
): Promise<bookcarsTypes.MaintenanceSettings> => {
  const update: Record<string, unknown> = {}
  if (Number.isFinite(Number(patch.dueSoonKm))) {
update.dueSoonKm = Number(patch.dueSoonKm)
}
  if (Number.isFinite(Number(patch.dueSoonDays))) {
update.dueSoonDays = Number(patch.dueSoonDays)
}
  if (Number.isFinite(Number(patch.tripReservePercent))) {
update.tripReservePercent = Number(patch.tripReservePercent)
}
  if (userId && mongoose.isValidObjectId(userId)) {
update.updatedBy = new mongoose.Types.ObjectId(userId)
}

  const settings = await MaintenanceSettings.findOneAndUpdate(
    {},
    { $set: update },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean()
  return {
    dueSoonKm: settings!.dueSoonKm,
    dueSoonDays: settings!.dueSoonDays,
    tripReservePercent: settings!.tripReservePercent,
    updatedAt: settings!.updatedAt,
  }
}

type CarLike = {
  _id?: mongoose.Types.ObjectId | string
  currentOdometerKm?: number | null
  nextServiceDueOdometerKm?: number | null
  nextServiceDueDate?: Date | null
  odometerUpdatedAt?: Date | null
  odometerUpdatedBy?: mongoose.Types.ObjectId | string | null
  odometerSource?: bookcarsTypes.OdometerSource | null
  isDemo?: boolean
  maintenanceStatus?: bookcarsTypes.MaintenanceHorizonStatus | null
}

export const horizonForCar = (
  car: CarLike,
  settings: bookcarsTypes.MaintenanceSettings,
  options: { today?: Date, projectedOdometerKm?: number | null, inProgress?: boolean } = {},
): HorizonResult => computeHorizon({
  currentOdometerKm: car.currentOdometerKm ?? null,
  projectedOdometerKm: options.projectedOdometerKm ?? car.currentOdometerKm ?? null,
  nextServiceDueOdometerKm: car.nextServiceDueOdometerKm ?? null,
  nextServiceDueDate: car.nextServiceDueDate ?? null,
  today: options.today ?? new Date(),
  dueSoonKm: settings.dueSoonKm,
  dueSoonDays: settings.dueSoonDays,
  inProgress: options.inProgress,
  odometerUpdatedAt: car.odometerUpdatedAt ?? null,
  odometerUpdatedBy: car.odometerUpdatedBy ? String(car.odometerUpdatedBy) : null,
  odometerSource: car.odometerSource ?? null,
  isDemo: car.isDemo,
})

export const isCarInService = async (carId: string | mongoose.Types.ObjectId): Promise<boolean> => {
  const active = await Maintenance.exists({
    vehicle: carId,
    status: { $in: ['reported', 'scheduled', 'in_progress'] },
  })
  return Boolean(active)
}

/**
 * Evaluate one vehicle for a specific trip. `projectedOdometerKm` includes the
 * planned distance of bookings that start before this pickup, so a car that
 * looks healthy today can still be flagged for the customer's actual date.
 */
export const evaluateCarTrip = async (params: {
  carId: string
  from: Date
  to: Date
  plannedDistanceKm?: number | null
  distanceSource?: bookcarsTypes.TripDistanceSource | null
}): Promise<{ evaluation: bookcarsTypes.MaintenanceTripEvaluation | null, car: env.Car | null }> => {
  if (!mongoose.isValidObjectId(params.carId)) {
    return { evaluation: null, car: null }
  }
  const [car, settings] = await Promise.all([
    Car.findById(params.carId).lean<env.Car>(),
    getSettings(),
  ])
  if (!car) {
    return { evaluation: null, car: null }
  }

  const inProgress = await isCarInService(car._id)

  let projectedOdometerKm: number | null = null
  if (typeof car.currentOdometerKm === 'number') {
    const queued = await Booking.find({
      car: car._id,
      from: { $lt: params.from },
      status: { $in: QUEUED_BOOKING_STATUSES },
    }).select('from plannedDistanceKm').lean()
    projectedOdometerKm = projectOdometerAtPickup(
      car.currentOdometerKm,
      queued.map((booking) => ({ from: booking.from, plannedDistanceKm: booking.plannedDistanceKm })),
      params.from,
    )
  }

  const horizon = horizonForCar(car, settings, { projectedOdometerKm, inProgress })
  const trip = evaluateTrip({
    horizon,
    plannedTripDistanceKm: params.plannedDistanceKm ?? null,
    returnDate: params.to,
    dueSoonKm: settings.dueSoonKm,
    tripReservePercent: settings.tripReservePercent,
    distanceSource: params.distanceSource ?? null,
  })

  return {
    car,
    evaluation: {
      result: trip.result,
      horizon: {
        status: horizon.status,
        currentOdometerKm: horizon.currentOdometerKm,
        projectedOdometerKm: horizon.projectedOdometerKm,
        nextServiceDueOdometerKm: horizon.nextServiceDueOdometerKm,
        nextServiceDueDate: horizon.nextServiceDueDate,
        remainingKm: horizon.remainingKm,
        daysUntilService: horizon.daysUntilService,
        odometerUpdatedAt: horizon.odometerUpdatedAt,
        odometerUpdatedBy: horizon.odometerUpdatedBy,
        odometerSource: horizon.odometerSource,
        updatedAt: horizon.odometerUpdatedAt,
        isDemo: horizon.isDemo,
      },
      plannedTripDistanceKm: trip.plannedTripDistanceKm,
      distanceSource: trip.distanceSource,
      tripKmWithReserve: trip.tripKmWithReserve,
      horizonAfterTripKm: trip.horizonAfterTripKm,
      dateConflict: trip.dateConflict,
      message: trip.message,
    },
  }
}

/**
 * Attach a compact maintenance summary to a page of cars for list endpoints.
 * One settings read for the whole page; no per-car queries.
 */
export const attachMaintenanceSummaries = async <T extends CarLike>(cars: T[]): Promise<T[]> => {
  if (!cars.length) {
    return cars
  }
  const settings = await getSettings()
  const ids = cars.map((car) => car._id).filter(Boolean) as mongoose.Types.ObjectId[]
  const inService = await Maintenance.find({
    vehicle: { $in: ids },
    status: { $in: ['reported', 'scheduled', 'in_progress'] },
  }).select('vehicle').lean()
  const inServiceIds = new Set(inService.map((record) => String(record.vehicle)))

  return cars.map((car) => {
    const horizon = horizonForCar(car, settings, { inProgress: inServiceIds.has(String(car._id)) })
    return {
      ...car,
      maintenanceStatus: horizon.status,
      maintenance: {
        status: horizon.status,
        currentOdometerKm: horizon.currentOdometerKm,
        projectedOdometerKm: horizon.projectedOdometerKm,
        nextServiceDueOdometerKm: horizon.nextServiceDueOdometerKm,
        nextServiceDueDate: horizon.nextServiceDueDate,
        remainingKm: horizon.remainingKm,
        daysUntilService: horizon.daysUntilService,
        odometerUpdatedAt: horizon.odometerUpdatedAt,
        odometerUpdatedBy: horizon.odometerUpdatedBy,
        odometerSource: horizon.odometerSource,
        isDemo: horizon.isDemo,
      },
    }
  })
}

export interface OdometerUpdateResult {
  ok: boolean
  code?: string
  message?: string
  car?: env.Car
}

/** Apply a new odometer reading to a vehicle, enforcing monotonic readings. */
export const updateCarOdometer = async (params: {
  carId: string
  odometerKm: number
  source: bookcarsTypes.OdometerSource
  userId?: string
  overrideReason?: string | null
  isAdmin?: boolean
}): Promise<OdometerUpdateResult> => {
  const car = await Car.findById(params.carId)
  if (!car) {
    return { ok: false, code: 'NOT_FOUND', message: 'Vehicle not found.' }
  }
  const validation = validateOdometerUpdate({
    previousOdometerKm: car.currentOdometerKm ?? null,
    newOdometerKm: params.odometerKm,
    overrideReason: params.overrideReason,
    isAdmin: params.isAdmin,
  })
  if (!validation.ok) {
    return { ok: false, code: validation.code, message: validation.message }
  }

  car.currentOdometerKm = params.odometerKm
  car.odometerUpdatedAt = new Date()
  car.odometerUpdatedBy = params.userId && mongoose.isValidObjectId(params.userId)
    ? new mongoose.Types.ObjectId(params.userId)
    : undefined
  car.odometerSource = params.source
  if (params.overrideReason) {
    car.complianceNotes = `${car.complianceNotes ? `${car.complianceNotes}\n` : ''}[odometer override ${new Date().toISOString()}] ${params.overrideReason}`
  }
  await car.save()
  return { ok: true, car }
}

export const returnAnomaly = checkReturnAnomaly
