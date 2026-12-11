import {
  checkReturnAnomaly,
  computeHorizon,
  evaluateTrip,
  nextThresholdAfterService,
  projectOdometerAtPickup,
  statusTone,
  validateOdometerUpdate,
  type HorizonResult,
} from '../src/modules/maintenance/maintenance.logic'

const TODAY = '2026-06-01T00:00:00.000Z'

const horizonFor = (overrides: Partial<Parameters<typeof computeHorizon>[0]> = {}): HorizonResult =>
  computeHorizon({
    currentOdometerKm: 43_200,
    nextServiceDueOdometerKm: 45_000,
    nextServiceDueDate: '2026-09-01T00:00:00.000Z',
    today: TODAY,
    dueSoonKm: 500,
    dueSoonDays: 30,
    ...overrides,
  })

describe('computeHorizon', () => {
  test('a healthy vehicle is OK with the remaining km', () => {
    const horizon = horizonFor()
    expect(horizon.status).toBe('OK')
    expect(horizon.remainingKm).toBe(1_800)
    expect(horizon.daysUntilService).toBe(92)
  })

  test('remaining = 0 is OVERDUE', () => {
    expect(horizonFor({ currentOdometerKm: 45_000 }).status).toBe('OVERDUE')
  })

  test('negative remaining is OVERDUE', () => {
    const horizon = horizonFor({ currentOdometerKm: 46_200 })
    expect(horizon.status).toBe('OVERDUE')
    expect(horizon.remainingKm).toBe(-1_200)
  })

  test('exactly at the due-soon boundary is DUE_SOON', () => {
    expect(horizonFor({ currentOdometerKm: 44_500 }).status).toBe('DUE_SOON')
    expect(horizonFor({ currentOdometerKm: 44_499 }).status).toBe('OK')
  })

  test('a passed service date is OVERDUE even with plenty of km left', () => {
    expect(horizonFor({ nextServiceDueDate: '2026-05-31T00:00:00.000Z' }).status).toBe('OVERDUE')
  })

  test('a service date within the warning window is DUE_SOON', () => {
    expect(horizonFor({ nextServiceDueDate: '2026-06-20T00:00:00.000Z' }).status).toBe('DUE_SOON')
  })

  test('missing service data is MISSING_DATA, never assumed healthy', () => {
    expect(horizonFor({ nextServiceDueOdometerKm: null }).status).toBe('MISSING_DATA')
    expect(horizonFor({ nextServiceDueDate: null }).status).toBe('MISSING_DATA')
    expect(horizonFor({ currentOdometerKm: null }).status).toBe('MISSING_DATA')
  })

  test('an in-progress service overrides every other status', () => {
    expect(horizonFor({ inProgress: true }).status).toBe('IN_PROGRESS')
    expect(horizonFor({ inProgress: true, currentOdometerKm: null }).status).toBe('IN_PROGRESS')
  })
})

describe('evaluateTrip', () => {
  const trip = (planned: number | null, overrides: Partial<Parameters<typeof computeHorizon>[0]> = {}, returnDate = '2026-06-06T00:00:00.000Z') =>
    evaluateTrip({
      horizon: horizonFor(overrides),
      plannedTripDistanceKm: planned,
      returnDate,
      dueSoonKm: 500,
      tripReservePercent: 10,
    })

  test('Demo A: 1,800 km horizon FITS a 450 km trip', () => {
    const result = trip(450)
    expect(result.result).toBe('FITS')
    expect(result.tripKmWithReserve).toBe(495)
    expect(result.horizonAfterTripKm).toBe(1_305)
  })

  test('Demo B: a 100 km horizon CONFLICTS with a 1,000 km trip', () => {
    const result = trip(1_000, { currentOdometerKm: 900, nextServiceDueOdometerKm: 1_000 })
    expect(result.result).toBe('CONFLICT')
    expect(result.message).toContain('Maintenance threshold conflict')
    expect(result.message).toContain('planning reserve')
  })

  test('Demo C: an overdue vehicle is BLOCKED', () => {
    expect(trip(100, { currentOdometerKm: 46_000 }).result).toBe('BLOCKED')
  })

  test('Demo F: missing data is UNVERIFIED', () => {
    expect(trip(450, { nextServiceDueOdometerKm: null }).result).toBe('UNVERIFIED')
  })

  test('the reserve percent changes the outcome at the boundary', () => {
    // remaining = 1,000; a 900 km trip fits with a 10% reserve (990) but not with 15% (1,035).
    const base = { currentOdometerKm: 44_000 }
    const ten = trip(900, base)
    const fifteen = evaluateTrip({
      horizon: horizonFor(base),
      plannedTripDistanceKm: 900,
      returnDate: '2026-06-06T00:00:00.000Z',
      dueSoonKm: 500,
      tripReservePercent: 15,
    })
    expect(ten.result).toBe('CAUTION')
    expect(ten.horizonAfterTripKm).toBe(10)
    expect(fifteen.result).toBe('CONFLICT')
  })

  test('a service date before the return date CONFLICTS even with km left', () => {
    const result = trip(100, { nextServiceDueDate: '2026-06-04T00:00:00.000Z' })
    expect(result.result).toBe('CONFLICT')
    expect(result.dateConflict).toBe(true)
  })

  test('without a distance it reports FITS but never invents a distance', () => {
    const result = trip(null)
    expect(result.result).toBe('FITS')
    expect(result.plannedTripDistanceKm).toBeNull()
    expect(result.horizonAfterTripKm).toBeNull()
  })
})

describe('projectOdometerAtPickup', () => {
  test('adds the planned distance of bookings that start before pickup', () => {
    const projected = projectOdometerAtPickup(43_200, [
      { from: '2026-06-02T00:00:00.000Z', plannedDistanceKm: 200 },
      { from: '2026-06-03T00:00:00.000Z', plannedDistanceKm: 300 },
      { from: '2026-06-10T00:00:00.000Z', plannedDistanceKm: 900 },
    ], '2026-06-05T00:00:00.000Z')
    expect(projected).toBe(43_700)
  })

  test('ignores bookings without a planned distance', () => {
    expect(projectOdometerAtPickup(1_000, [{ from: '2026-06-02T00:00:00.000Z' }], '2026-06-05T00:00:00.000Z')).toBe(1_000)
  })

  test('a queued booking can push a healthy car over its threshold', () => {
    const projected = projectOdometerAtPickup(44_800, [{ from: '2026-06-02T00:00:00.000Z', plannedDistanceKm: 400 }], '2026-06-05T00:00:00.000Z')
    expect(computeHorizon({
      currentOdometerKm: 44_800,
      projectedOdometerKm: projected,
      nextServiceDueOdometerKm: 45_000,
      nextServiceDueDate: '2026-09-01T00:00:00.000Z',
      today: TODAY,
      dueSoonKm: 500,
      dueSoonDays: 30,
    }).status).toBe('OVERDUE')
  })
})

describe('validateOdometerUpdate', () => {
  test('rejects negative readings', () => {
    expect(validateOdometerUpdate({ previousOdometerKm: 100, newOdometerKm: -1 }).code).toBe('NEGATIVE')
  })

  test('rejects a decrease without an admin override', () => {
    expect(validateOdometerUpdate({ previousOdometerKm: 100, newOdometerKm: 99 }).code).toBe('DECREASE')
  })

  test('an admin decrease needs a written reason', () => {
    expect(validateOdometerUpdate({ previousOdometerKm: 100, newOdometerKm: 99, isAdmin: true }).code).toBe('OVERRIDE_REASON_REQUIRED')
    expect(validateOdometerUpdate({ previousOdometerKm: 100, newOdometerKm: 99, isAdmin: true, overrideReason: 'Cluster replaced' }).ok).toBe(true)
  })

  test('an increase is always accepted', () => {
    expect(validateOdometerUpdate({ previousOdometerKm: 100, newOdometerKm: 101 }).ok).toBe(true)
  })
})

describe('checkReturnAnomaly', () => {
  test('a lower return reading is an anomaly', () => {
    expect(checkReturnAnomaly({ pickupOdometerKm: 1_000, returnOdometerKm: 900 }).anomaly).toBe(true)
  })

  test('a return far above the planned distance is an anomaly', () => {
    // 1.5 * 200 + 50 = 350
    expect(checkReturnAnomaly({ pickupOdometerKm: 1_000, returnOdometerKm: 1_351, plannedDistanceKm: 200 }).anomaly).toBe(true)
    expect(checkReturnAnomaly({ pickupOdometerKm: 1_000, returnOdometerKm: 1_350, plannedDistanceKm: 200 }).anomaly).toBe(false)
  })
})

describe('nextThresholdAfterService', () => {
  test('uses the per-vehicle interval, not a hard-coded one', () => {
    const next = nextThresholdAfterService({
      odometerAtServiceKm: 45_000,
      serviceDate: '2026-06-01T00:00:00.000Z',
      serviceIntervalKm: 5_000,
      serviceIntervalDays: 180,
    })
    expect(next.nextServiceDueOdometerKm).toBe(50_000)
    expect(next.nextServiceDueDate?.toISOString()).toBe('2026-11-28T00:00:00.000Z')
  })

  test('returns null thresholds when the vehicle has no interval', () => {
    const next = nextThresholdAfterService({ odometerAtServiceKm: 1, serviceDate: TODAY })
    expect(next.nextServiceDueOdometerKm).toBeNull()
    expect(next.nextServiceDueDate).toBeNull()
  })
})

describe('statusTone', () => {
  test('maps statuses to the four UI tones', () => {
    expect(statusTone('OK')).toBe('ok')
    expect(statusTone('DUE_SOON')).toBe('warn')
    expect(statusTone('OVERDUE')).toBe('bad')
    expect(statusTone('MISSING_DATA')).toBe('muted')
  })
})
