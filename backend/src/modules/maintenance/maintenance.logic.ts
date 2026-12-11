import type * as bookcarsTypes from ':bookcars-types'

/**
 * Pure maintenance-horizon logic for SafarRent v2.
 *
 * No database, no Express, no clock side effects: every function takes its
 * inputs (including "today") as arguments so it can be unit-tested and so the
 * same inputs always produce the same verdict. The LLM never produces any of
 * these values.
 */

export const MS_PER_DAY = 24 * 60 * 60 * 1000

export interface MaintenanceDefaults {
  dueSoonKm: number
  dueSoonDays: number
  tripReservePercent: number
}

export const SAFARRENT_PLANNING_DEFAULTS: MaintenanceDefaults = {
  dueSoonKm: 500,
  dueSoonDays: 30,
  tripReservePercent: 10,
}

/** Normalise any date-like value to UTC midnight so day counts are stable. */
export const toDayStart = (value: Date | string): Date => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

/** Whole days from `from` to `to` (negative when `to` is in the past). */
export const daysBetween = (from: Date | string, to: Date | string): number =>
  Math.round((toDayStart(to).getTime() - toDayStart(from).getTime()) / MS_PER_DAY)

export interface HorizonInput {
  currentOdometerKm?: number | null
  /** Odometer at the relevant date (pickup). Defaults to currentOdometerKm. */
  projectedOdometerKm?: number | null
  nextServiceDueOdometerKm?: number | null
  nextServiceDueDate?: Date | string | null
  today: Date | string
  dueSoonKm: number
  dueSoonDays: number
  /** Set only by an explicit supplier/admin action; never bookable. */
  inProgress?: boolean
  odometerUpdatedAt?: Date | string | null
  odometerUpdatedBy?: string | null
  odometerSource?: bookcarsTypes.OdometerSource | null
  isDemo?: boolean
}

export interface HorizonResult {
  status: bookcarsTypes.MaintenanceHorizonStatus
  currentOdometerKm: number | null
  projectedOdometerKm: number | null
  nextServiceDueOdometerKm: number | null
  nextServiceDueDate: Date | null
  remainingKm: number | null
  daysUntilService: number | null
  odometerUpdatedAt: Date | null
  odometerUpdatedBy: string | null
  odometerSource: bookcarsTypes.OdometerSource | null
  isDemo: boolean
}

const isMissingNumber = (value: unknown): boolean =>
  value === null || value === undefined || !Number.isFinite(Number(value))

const isMissingDate = (value: unknown): boolean =>
  value === null || value === undefined || Number.isNaN(new Date(value as string).getTime())

/**
 * Compute the service horizon for one vehicle.
 *
 *   remainingKm      = nextServiceDueOdometerKm - projectedOdometerKm
 *   daysUntilService = nextServiceDueDate - today
 *   status           = MISSING_DATA | OVERDUE | DUE_SOON | OK   (+ IN_PROGRESS)
 */
export const computeHorizon = (input: HorizonInput): HorizonResult => {
  const {
    currentOdometerKm,
    nextServiceDueOdometerKm,
    nextServiceDueDate,
    today,
    dueSoonKm,
    dueSoonDays,
  } = input

  const projected = isMissingNumber(input.projectedOdometerKm) ? currentOdometerKm : input.projectedOdometerKm

  const base: HorizonResult = {
    status: 'MISSING_DATA',
    currentOdometerKm: isMissingNumber(currentOdometerKm) ? null : Number(currentOdometerKm),
    projectedOdometerKm: isMissingNumber(projected) ? null : Number(projected),
    nextServiceDueOdometerKm: isMissingNumber(nextServiceDueOdometerKm) ? null : Number(nextServiceDueOdometerKm),
    nextServiceDueDate: isMissingDate(nextServiceDueDate) ? null : toDayStart(nextServiceDueDate as Date | string),
    remainingKm: null,
    daysUntilService: null,
    odometerUpdatedAt: isMissingDate(input.odometerUpdatedAt) ? null : new Date(input.odometerUpdatedAt as Date | string),
    odometerUpdatedBy: input.odometerUpdatedBy ?? null,
    odometerSource: input.odometerSource ?? null,
    isDemo: Boolean(input.isDemo),
  }

  if (input.inProgress) {
    return { ...base, status: 'IN_PROGRESS' }
  }

  if (isMissingNumber(currentOdometerKm) || isMissingNumber(nextServiceDueOdometerKm) || isMissingDate(nextServiceDueDate)) {
    return base
  }

  const remainingKm = Number(nextServiceDueOdometerKm) - Number(projected)
  const daysUntilService = daysBetween(today, nextServiceDueDate as Date | string)

  let status: bookcarsTypes.MaintenanceHorizonStatus = 'OK'
  if (remainingKm <= 0 || daysUntilService <= 0) {
    status = 'OVERDUE'
  } else if (remainingKm <= dueSoonKm || daysUntilService <= dueSoonDays) {
    status = 'DUE_SOON'
  }

  return { ...base, status, remainingKm, daysUntilService }
}

export interface TripCheckInput {
  horizon: HorizonResult
  plannedTripDistanceKm?: number | null
  returnDate?: Date | string | null
  dueSoonKm: number
  tripReservePercent: number
  distanceSource?: bookcarsTypes.TripDistanceSource | null
}

export interface TripCheckResult {
  result: bookcarsTypes.TripMaintenanceResult
  plannedTripDistanceKm: number | null
  distanceSource: bookcarsTypes.TripDistanceSource | null
  tripKmWithReserve: number | null
  horizonAfterTripKm: number | null
  dateConflict: boolean
  message: string
}

export const formatKm = (value: number): string => Math.round(value).toLocaleString('en-US')

/**
 * Decide whether a specific trip crosses the vehicle's next scheduled service.
 *
 * Order matters: a blocked vehicle is never downgraded to a softer result, and
 * missing data is reported as unverified rather than assumed healthy.
 */
export const evaluateTrip = (input: TripCheckInput): TripCheckResult => {
  const { horizon, dueSoonKm, tripReservePercent } = input
  const planned = isMissingNumber(input.plannedTripDistanceKm) ? null : Number(input.plannedTripDistanceKm)
  const distanceSource = input.distanceSource ?? null
  const round2 = (value: number) => Math.round(value * 100) / 100
  const tripKmWithReserve = planned === null ? null : round2(planned * (1 + tripReservePercent / 100))
  const horizonAfterTripKm = tripKmWithReserve === null || horizon.remainingKm === null
    ? null
    : round2(horizon.remainingKm - tripKmWithReserve)
  const dateConflict = !isMissingDate(input.returnDate)
    && !isMissingDate(horizon.nextServiceDueDate)
    && toDayStart(horizon.nextServiceDueDate as Date).getTime() <= toDayStart(input.returnDate as Date | string).getTime()

  const build = (result: bookcarsTypes.TripMaintenanceResult, message: string): TripCheckResult => ({
    result,
    plannedTripDistanceKm: planned,
    distanceSource,
    tripKmWithReserve,
    horizonAfterTripKm,
    dateConflict,
    message,
  })

  if (horizon.status === 'MISSING_DATA') {
    return build('UNVERIFIED', 'Service history is incomplete for this vehicle, so its maintenance horizon is unverified.')
  }
  if (horizon.status === 'OVERDUE') {
    return build('BLOCKED', 'This vehicle is past its next scheduled service and cannot be booked until the service is recorded.')
  }
  if (horizon.status === 'IN_PROGRESS') {
    return build('BLOCKED', 'This vehicle is currently in service and cannot be booked.')
  }

  const remaining = horizon.remainingKm as number

  if (dateConflict) {
    return build(
      'CONFLICT',
      `Maintenance threshold conflict: this vehicle has ${formatKm(remaining)} km until its next scheduled service, and its next service date falls before your return date.`,
    )
  }

  if (horizonAfterTripKm !== null && horizonAfterTripKm <= 0) {
    return build(
      'CONFLICT',
      `Maintenance threshold conflict: this vehicle has ${formatKm(remaining)} km until its next scheduled service; your planned trip is about ${formatKm(tripKmWithReserve as number)} km (including a ${tripReservePercent}% planning reserve).`,
    )
  }

  if (horizonAfterTripKm !== null && horizonAfterTripKm <= dueSoonKm) {
    return build(
      'CAUTION',
      `This trip would leave about ${formatKm(horizonAfterTripKm)} km until the next scheduled service — the supplier should plan a service soon after your return.`,
    )
  }

  if (horizonAfterTripKm === null && remaining <= dueSoonKm) {
    return build('CAUTION', `Only ${formatKm(remaining)} km remain until the next scheduled service.`)
  }

  if (horizonAfterTripKm === null) {
    return build('FITS', `${formatKm(remaining)} km until the next scheduled service. Enter a trip distance for a trip-bound check.`)
  }

  return build('FITS', `${formatKm(horizonAfterTripKm)} km would remain until the next scheduled service after this trip.`)
}

export interface ProjectionBooking {
  from: Date | string
  plannedDistanceKm?: number | null
}

/**
 * Projected odometer at a future pickup date: today's reading plus the planned
 * distance of every still-active booking that starts before that pickup.
 */
export const projectOdometerAtPickup = (
  currentOdometerKm: number,
  bookings: ProjectionBooking[],
  pickupDate: Date | string,
): number => {
  const cutoff = toDayStart(pickupDate).getTime()
  const queuedKm = bookings.reduce((total, booking) => {
    if (isMissingNumber(booking.plannedDistanceKm)) {
      return total
    }
    const start = toDayStart(booking.from).getTime()
    return start < cutoff ? total + Number(booking.plannedDistanceKm) : total
  }, 0)
  return currentOdometerKm + queuedKm
}

export type OdometerValidationCode = 'NEGATIVE' | 'DECREASE' | 'OVERRIDE_REASON_REQUIRED'

export interface OdometerValidation {
  ok: boolean
  code?: OdometerValidationCode
  message?: string
}

/**
 * Odometer readings are monotonic. A decrease is only accepted with an explicit
 * admin override and a written reason (the caller audit-logs it).
 */
export const validateOdometerUpdate = (params: {
  previousOdometerKm?: number | null
  newOdometerKm: number
  overrideReason?: string | null
  isAdmin?: boolean
}): OdometerValidation => {
  const { newOdometerKm } = params
  if (!Number.isFinite(newOdometerKm) || newOdometerKm < 0) {
    return { ok: false, code: 'NEGATIVE', message: 'Odometer readings cannot be negative.' }
  }
  if (isMissingNumber(params.previousOdometerKm)) {
    return { ok: true }
  }
  if (newOdometerKm >= Number(params.previousOdometerKm)) {
    return { ok: true }
  }
  if (!params.isAdmin) {
    return { ok: false, code: 'DECREASE', message: 'A new odometer reading cannot be lower than the last recorded reading.' }
  }
  if (!params.overrideReason || !params.overrideReason.trim()) {
    return { ok: false, code: 'OVERRIDE_REASON_REQUIRED', message: 'A written reason is required to lower a recorded odometer reading.' }
  }
  return { ok: true }
}

export interface ReturnAnomalyResult {
  anomaly: boolean
  deltaKm: number | null
  message: string
}

/**
 * Return-distance sanity check. Flags a review; it never accuses anyone.
 */
export const checkReturnAnomaly = (params: {
  pickupOdometerKm?: number | null
  returnOdometerKm?: number | null
  plannedDistanceKm?: number | null
}): ReturnAnomalyResult => {
  const { pickupOdometerKm, returnOdometerKm, plannedDistanceKm } = params
  if (isMissingNumber(pickupOdometerKm) || isMissingNumber(returnOdometerKm)) {
    return { anomaly: false, deltaKm: null, message: 'Odometer readings are incomplete.' }
  }
  const deltaKm = Number(returnOdometerKm) - Number(pickupOdometerKm)
  if (deltaKm < 0) {
    return { anomaly: true, deltaKm, message: 'Return odometer is lower than the pickup odometer.' }
  }
  if (!isMissingNumber(plannedDistanceKm)) {
    const threshold = 1.5 * Number(plannedDistanceKm) + 50
    if (deltaKm > threshold) {
      return { anomaly: true, deltaKm, message: `Return distance of ${formatKm(deltaKm)} km is well above the planned distance.` }
    }
  }
  return { anomaly: false, deltaKm, message: 'Return distance is within the expected range.' }
}

/** The next service threshold after a completed service (per-vehicle interval). */
export const nextThresholdAfterService = (params: {
  odometerAtServiceKm: number
  serviceDate: Date | string
  serviceIntervalKm?: number | null
  serviceIntervalDays?: number | null
}): { nextServiceDueOdometerKm: number | null, nextServiceDueDate: Date | null } => {
  const nextServiceDueOdometerKm = isMissingNumber(params.serviceIntervalKm)
    ? null
    : params.odometerAtServiceKm + Number(params.serviceIntervalKm)
  const nextServiceDueDate = isMissingNumber(params.serviceIntervalDays)
    ? null
    : new Date(toDayStart(params.serviceDate).getTime() + Number(params.serviceIntervalDays) * MS_PER_DAY)
  return { nextServiceDueOdometerKm, nextServiceDueDate }
}

/** Map a horizon status to the single chip colour class used across the UI. */
export const statusTone = (status: bookcarsTypes.MaintenanceHorizonStatus | bookcarsTypes.TripMaintenanceResult): 'ok' | 'warn' | 'bad' | 'muted' => {
  switch (status) {
    case 'OK':
    case 'FITS':
      return 'ok'
    case 'DUE_SOON':
    case 'CAUTION':
      return 'warn'
    case 'OVERDUE':
    case 'IN_PROGRESS':
    case 'BLOCKED':
    case 'CONFLICT':
      return 'bad'
    default:
      return 'muted'
  }
}
