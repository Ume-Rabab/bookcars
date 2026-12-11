import mongoose from 'mongoose'
import type { Request, Response } from 'express'
import * as bookcarsTypes from ':bookcars-types'
import * as env from '../../config/env.config'
import Car from '../../models/Car'
import Maintenance from '../../models/Maintenance'
import MaintenanceRequest from '../../models/MaintenanceRequest'
import * as helper from '../../utils/helper'
import {
  attachMaintenanceSummaries,
  evaluateCarTrip,
  getSettings,
  horizonForCar,
  isCarInService,
  saveSettings,
  updateCarOdometer,
} from './maintenance.service'
import { nextThresholdAfterService, statusTone } from './maintenance.logic'

const isAdmin = (req: Request) => req.user?.type === bookcarsTypes.UserType.Admin
const isSupplier = (req: Request) => req.user?.type === bookcarsTypes.UserType.Supplier

/** Load a car and enforce that the caller may manage it (admin, or its supplier). */
const loadManageableCar = async (req: Request, res: Response) => {
  const carId = String(req.params.id || '')
  if (!helper.isValidObjectId(carId)) {
    res.status(400).json({ message: 'Invalid vehicle ID' })
    return null
  }
  const car = await Car.findById(carId)
  if (!car) {
    res.status(404).json({ message: 'Vehicle not found' })
    return null
  }
  if (!isAdmin(req) && (!isSupplier(req) || car.supplier.toString() !== req.user?._id)) {
    res.status(403).json({ message: 'Forbidden: Access denied' })
    return null
  }
  return car
}

const readOdometer = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
return null
}
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

/** GET /api/cars/:id/maintenance — history + current horizon (any signed-in role). */
export const getVehicleMaintenance = async (req: Request, res: Response) => {
  const carId = String(req.params.id || '')
  if (!helper.isValidObjectId(carId)) {
    res.status(400).json({ message: 'Invalid vehicle ID' })
    return
  }
  const car = await Car.findById(carId).lean<env.Car>()
  if (!car) {
    res.status(404).json({ message: 'Vehicle not found' })
    return
  }
  // Customers may read any approved vehicle; suppliers only their own fleet.
  if (isSupplier(req) && car.supplier.toString() !== req.user?._id) {
    res.status(403).json({ message: 'Forbidden: Access denied' })
    return
  }

  const [records, settings, inProgress] = await Promise.all([
    Maintenance.find({ vehicle: carId }).sort({ createdAt: -1, _id: 1 }).lean(),
    getSettings(),
    isCarInService(carId),
  ])
  const horizon = horizonForCar(car, settings, { inProgress })

  res.json({
    vehicle: carId,
    horizon,
    settings,
    records: records.map((record) => ({
      ...record,
      tone: record.verificationStatus === bookcarsTypes.MaintenanceVerificationStatus.Rejected
        ? 'bad'
        : record.verificationStatus === bookcarsTypes.MaintenanceVerificationStatus.Pending
          ? 'warn'
          : 'ok',
    })),
  })
}

/** POST /api/cars/:id/maintenance — append a service record (supplier/admin). */
export const createRecord = async (req: Request, res: Response) => {
  const car = await loadManageableCar(req, res)
  if (!car) {
return
}

  const body = req.body as Partial<bookcarsTypes.Maintenance>
  const odometerAtServiceKm = readOdometer(body.odometerAtServiceKm)
  if (odometerAtServiceKm === null) {
    res.status(400).json({ message: 'An odometer reading at service is required.' })
    return
  }
  if (odometerAtServiceKm < (car.currentOdometerKm ?? 0)) {
    res.status(400).json({ message: 'The service odometer cannot be lower than the recorded odometer.' })
    return
  }

  const now = new Date()
  const serviceDate = body.startDate ? new Date(body.startDate) : now
  const next = nextThresholdAfterService({
    odometerAtServiceKm,
    serviceDate,
    serviceIntervalKm: body.nextServiceDueOdometerKm ? null : car.serviceIntervalKm,
    serviceIntervalDays: body.nextServiceDueDate ? null : car.serviceIntervalDays,
  })

  const record = await Maintenance.create({
    vehicle: car._id,
    supplier: car.supplier,
    reportedBy: new mongoose.Types.ObjectId(req.user!._id),
    createdBy: new mongoose.Types.ObjectId(req.user!._id),
    type: body.type || 'general_inspection',
    status: body.status || 'completed',
    description: body.description,
    notes: body.notes,
    cost: body.cost,
    startDate: serviceDate,
    expectedCompletionDate: body.expectedCompletionDate ? new Date(body.expectedCompletionDate) : serviceDate,
    completedDate: body.status === 'completed' || !body.status ? serviceDate : undefined,
    mileage: odometerAtServiceKm,
    serviceType: body.serviceType || bookcarsTypes.MaintenanceServiceType.GeneralInspection,
    odometerAtServiceKm,
    invoiceUrl: body.invoiceUrl,
    nextServiceDueOdometerKm: body.nextServiceDueOdometerKm ?? next.nextServiceDueOdometerKm ?? undefined,
    nextServiceDueDate: body.nextServiceDueDate ?? next.nextServiceDueDate ?? undefined,
    verificationStatus: bookcarsTypes.MaintenanceVerificationStatus.Pending,
    isDemo: Boolean(car.isDemo),
  })

  if (body.status === 'completed' || !body.status) {
    car.lastServiceOdometerKm = odometerAtServiceKm
    car.lastServiceDate = serviceDate
    if (record.nextServiceDueOdometerKm) {
car.nextServiceDueOdometerKm = record.nextServiceDueOdometerKm
}
    if (record.nextServiceDueDate) {
car.nextServiceDueDate = record.nextServiceDueDate
}
    if (odometerAtServiceKm > (car.currentOdometerKm ?? 0)) {
      car.currentOdometerKm = odometerAtServiceKm
      car.odometerUpdatedAt = now
      car.odometerUpdatedBy = new mongoose.Types.ObjectId(req.user!._id)
      car.odometerSource = bookcarsTypes.OdometerSource.SupplierEntry
    }
    await car.save()
  }

  res.status(201).json(record)
}

/** PATCH /api/cars/:id/maintenance/:recordId — edit / verify an existing record. */
export const updateRecord = async (req: Request, res: Response) => {
  const car = await loadManageableCar(req, res)
  if (!car) {
return
}

  const recordId = String(req.params.recordId || '')
  if (!helper.isValidObjectId(recordId)) {
    res.status(400).json({ message: 'Invalid maintenance record ID' })
    return
  }
  const record = await Maintenance.findOne({ _id: recordId, vehicle: car._id })
  if (!record) {
    res.status(404).json({ message: 'Maintenance record not found' })
    return
  }

  const editable = ['description', 'notes', 'cost', 'invoiceUrl', 'odometerAtServiceKm', 'nextServiceDueOdometerKm', 'nextServiceDueDate', 'serviceType']
  for (const key of editable) {
    if (Object.prototype.hasOwnProperty.call(req.body, key)) {
      ;(record as unknown as Record<string, unknown>)[key] = req.body[key]
    }
  }

  // Only an admin may verify or reject a service record.
  if (Object.prototype.hasOwnProperty.call(req.body, 'verificationStatus')) {
    if (!isAdmin(req)) {
      res.status(403).json({ message: 'Only an admin can verify maintenance records.' })
      return
    }
    const status = req.body.verificationStatus as bookcarsTypes.MaintenanceVerificationStatus
    if (!Object.values(bookcarsTypes.MaintenanceVerificationStatus).includes(status)) {
      res.status(400).json({ message: 'Invalid verification status.' })
      return
    }
    record.verificationStatus = status
    record.verifiedBy = status === bookcarsTypes.MaintenanceVerificationStatus.Verified
      ? new mongoose.Types.ObjectId(req.user!._id)
      : undefined
  }

  await record.save()
  res.json(record)
}

/** POST /api/cars/:id/maintenance/complete — close an in-progress service. */
export const completeService = async (req: Request, res: Response) => {
  const car = await loadManageableCar(req, res)
  if (!car) {
return
}

  const odometerAtServiceKm = readOdometer(req.body?.odometerAtServiceKm)
  if (odometerAtServiceKm === null) {
    res.status(400).json({ message: 'The odometer at service completion is required.' })
    return
  }
  if (odometerAtServiceKm < (car.currentOdometerKm ?? 0)) {
    res.status(400).json({ message: 'The service odometer cannot be lower than the recorded odometer.' })
    return
  }

  const now = new Date()
  const next = nextThresholdAfterService({
    odometerAtServiceKm,
    serviceDate: now,
    serviceIntervalKm: car.serviceIntervalKm,
    serviceIntervalDays: car.serviceIntervalDays,
  })

  const openRecord = await Maintenance.findOne({
    vehicle: car._id,
    status: { $in: ['reported', 'scheduled', 'in_progress'] },
  }).sort({ createdAt: -1 })

  if (openRecord) {
    openRecord.status = 'completed'
    openRecord.completedDate = now
    openRecord.odometerAtServiceKm = odometerAtServiceKm
    openRecord.nextServiceDueOdometerKm = next.nextServiceDueOdometerKm ?? openRecord.nextServiceDueOdometerKm
    openRecord.nextServiceDueDate = next.nextServiceDueDate ?? openRecord.nextServiceDueDate
    await openRecord.save()
  } else {
    await Maintenance.create({
      vehicle: car._id,
      supplier: car.supplier,
      reportedBy: new mongoose.Types.ObjectId(req.user!._id),
      createdBy: new mongoose.Types.ObjectId(req.user!._id),
      type: 'general_inspection',
      serviceType: bookcarsTypes.MaintenanceServiceType.GeneralInspection,
      status: 'completed',
      startDate: now,
      expectedCompletionDate: now,
      completedDate: now,
      mileage: odometerAtServiceKm,
      odometerAtServiceKm,
      nextServiceDueOdometerKm: next.nextServiceDueOdometerKm ?? undefined,
      nextServiceDueDate: next.nextServiceDueDate ?? undefined,
      verificationStatus: bookcarsTypes.MaintenanceVerificationStatus.Pending,
      isDemo: Boolean(car.isDemo),
    })
  }

  // Service completion is the only path that advances the vehicle's thresholds.
  // History stays append-only: earlier records are never overwritten.
  car.lastServiceOdometerKm = odometerAtServiceKm
  car.lastServiceDate = now
  if (next.nextServiceDueOdometerKm) {
car.nextServiceDueOdometerKm = next.nextServiceDueOdometerKm
}
  if (next.nextServiceDueDate) {
car.nextServiceDueDate = next.nextServiceDueDate
}
  car.currentOdometerKm = odometerAtServiceKm
  car.odometerUpdatedAt = now
  car.odometerUpdatedBy = new mongoose.Types.ObjectId(req.user!._id)
  car.odometerSource = bookcarsTypes.OdometerSource.SupplierEntry
  await car.save()

  const settings = await getSettings()
  res.json({ car, horizon: horizonForCar(car, settings) })
}

/** POST /api/maintenance/evaluate-trip — public trip check before booking. */
export const evaluateTripHandler = async (req: Request, res: Response) => {
  const { carId, from, to, plannedDistanceKm, distanceSource } = req.body as bookcarsTypes.EvaluateTripPayload
  const start = new Date(from)
  const end = new Date(to)
  if (!helper.isValidObjectId(carId) || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    res.status(400).json({ message: 'Provide a valid vehicle and pickup/return dates.' })
    return
  }
  const distance = plannedDistanceKm === null || plannedDistanceKm === undefined || (plannedDistanceKm as unknown) === ''
    ? null
    : Number(plannedDistanceKm)
  if (distance !== null && (!Number.isFinite(distance) || distance < 0)) {
    res.status(400).json({ message: 'Planned distance must be a positive number of kilometres.' })
    return
  }

  const { evaluation } = await evaluateCarTrip({
    carId,
    from: start,
    to: end,
    plannedDistanceKm: distance,
    distanceSource: distanceSource || (distance === null ? null : bookcarsTypes.TripDistanceSource.CustomerEstimate),
  })
  if (!evaluation) {
    res.status(404).json({ message: 'Vehicle not found.' })
    return
  }
  res.json({ ...evaluation, tone: statusTone(evaluation.result) })
}

/** GET /api/supplier/maintenance/dashboard — fleet view (admin sees all). */
export const supplierDashboard = async (req: Request, res: Response) => {
  if (!isAdmin(req) && !isSupplier(req)) {
    res.status(403).json({ message: 'Forbidden: Access denied' })
    return
  }
  const filter = isAdmin(req) ? {} : { supplier: new mongoose.Types.ObjectId(req.user!._id) }
  const cars = await Car.find(filter)
    .select('name licensePlate image currentOdometerKm odometerUpdatedAt odometerUpdatedBy odometerSource nextServiceDueOdometerKm nextServiceDueDate lastServiceDate isDemo maintenanceStatus available supplier')
    .lean()
  const summarised = await attachMaintenanceSummaries(cars)
  const settings = await getSettings()

  const rows = summarised
    .map((car) => ({
      _id: String(car._id),
      name: (car as any).name,
      licensePlate: (car as any).licensePlate,
      available: (car as any).available,
      isDemo: Boolean(car.isDemo),
      maintenance: (car as any).maintenance,
      tone: statusTone((car as any).maintenance.status),
    }))
    .sort((a, b) => {
      const rank: Record<string, number> = { OVERDUE: 0, IN_PROGRESS: 1, DUE_SOON: 2, MISSING_DATA: 3, OK: 4 }
      return (rank[a.maintenance.status] ?? 9) - (rank[b.maintenance.status] ?? 9)
    })

  res.json({ settings, rows, counts: {
    total: rows.length,
    overdue: rows.filter((row) => row.maintenance.status === 'OVERDUE').length,
    dueSoon: rows.filter((row) => row.maintenance.status === 'DUE_SOON').length,
    inProgress: rows.filter((row) => row.maintenance.status === 'IN_PROGRESS').length,
    missingData: rows.filter((row) => row.maintenance.status === 'MISSING_DATA').length,
  } })
}

/** GET /api/admin/maintenance/settings */
export const getSettingsHandler = async (_req: Request, res: Response) => {
  res.json(await getSettings())
}

/** PUT /api/admin/maintenance/settings */
export const updateSettingsHandler = async (req: Request, res: Response) => {
  const { dueSoonKm, dueSoonDays, tripReservePercent } = req.body || {}
  for (const value of [dueSoonKm, dueSoonDays, tripReservePercent]) {
    if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
      res.status(400).json({ message: 'Planning defaults must be non-negative numbers.' })
      return
    }
  }
  res.json(await saveSettings({ dueSoonKm, dueSoonDays, tripReservePercent }, req.user?._id))
}

/** GET /api/admin/maintenance/review — records awaiting verification. */
export const reviewQueue = async (_req: Request, res: Response) => {
  const records = await Maintenance.find({
    verificationStatus: bookcarsTypes.MaintenanceVerificationStatus.Pending,
  })
    .populate('vehicle', 'name licensePlate isDemo')
    .sort({ createdAt: 1 })
    .lean()
  res.json(records)
}

/** POST /api/cars/:id/maintenance/request — ask the supplier to service before pickup. */
export const createServiceRequest = async (req: Request, res: Response) => {
  const carId = String(req.params.id || '')
  if (!helper.isValidObjectId(carId)) {
    res.status(400).json({ message: 'Invalid vehicle ID' })
    return
  }
  const car = await Car.findById(carId).lean<env.Car>()
  if (!car) {
    res.status(404).json({ message: 'Vehicle not found' })
    return
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 1000) : ''
  const request = await MaintenanceRequest.create({
    car: car._id,
    supplier: car.supplier,
    customer: req.user?._id && mongoose.isValidObjectId(req.user._id) ? new mongoose.Types.ObjectId(req.user._id) : undefined,
    booking: req.body?.booking && helper.isValidObjectId(req.body.booking) ? new mongoose.Types.ObjectId(req.body.booking) : undefined,
    reason,
    status: 'PENDING',
    isDemo: Boolean(car.isDemo),
  })
  res.status(201).json(request)
}

/** PATCH /api/maintenance/requests/:id — supplier approves or declines. */
export const decideServiceRequest = async (req: Request, res: Response) => {
  const id = String(req.params.id || '')
  if (!helper.isValidObjectId(id)) {
    res.status(400).json({ message: 'Invalid request ID' })
    return
  }
  const request = await MaintenanceRequest.findById(id)
  if (!request) {
    res.status(404).json({ message: 'Service request not found' })
    return
  }
  if (!isAdmin(req) && (!isSupplier(req) || request.supplier.toString() !== req.user?._id)) {
    res.status(403).json({ message: 'Forbidden: Access denied' })
    return
  }
  const status = req.body?.status
  if (!['APPROVED', 'DECLINED'].includes(status)) {
    res.status(400).json({ message: 'Status must be APPROVED or DECLINED.' })
    return
  }
  request.status = status
  request.decidedBy = new mongoose.Types.ObjectId(req.user!._id)
  request.decidedAt = new Date()
  request.decisionNote = typeof req.body?.decisionNote === 'string' ? req.body.decisionNote.slice(0, 1000) : undefined
  await request.save()

  if (status === 'APPROVED') {
    // The vehicle enters service; it is no longer bookable until completion.
    await Car.findByIdAndUpdate(request.car, { $set: { available: false } })
    await Maintenance.create({
      vehicle: request.car,
      supplier: request.supplier,
      reportedBy: new mongoose.Types.ObjectId(req.user!._id),
      createdBy: new mongoose.Types.ObjectId(req.user!._id),
      type: 'general_inspection',
      serviceType: bookcarsTypes.MaintenanceServiceType.GeneralInspection,
      status: 'in_progress',
      startDate: new Date(),
      expectedCompletionDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      notes: request.reason,
      isDemo: request.isDemo,
    })
  }

  res.json(request)
}

/** GET /api/maintenance/requests — supplier inbox of pending requests. */
export const listServiceRequests = async (req: Request, res: Response) => {
  if (!isAdmin(req) && !isSupplier(req)) {
    res.status(403).json({ message: 'Forbidden: Access denied' })
    return
  }
  const filter = isAdmin(req) ? {} : { supplier: new mongoose.Types.ObjectId(req.user!._id) }
  const requests = await MaintenanceRequest.find(filter)
    .populate('car', 'name licensePlate')
    .sort({ createdAt: -1 })
    .lean()
  res.json(requests)
}

/** POST /api/cars/:id/odometer — supplier/admin odometer entry. */
export const setOdometer = async (req: Request, res: Response) => {
  const car = await loadManageableCar(req, res)
  if (!car) {
return
}
  const odometerKm = readOdometer(req.body?.odometerKm)
  if (odometerKm === null) {
    res.status(400).json({ message: 'A valid odometer reading is required.' })
    return
  }
  const result = await updateCarOdometer({
    carId: String(car._id),
    odometerKm,
    source: isAdmin(req) ? bookcarsTypes.OdometerSource.AdminVerified : bookcarsTypes.OdometerSource.SupplierEntry,
    userId: req.user?._id,
    overrideReason: req.body?.overrideReason,
    isAdmin: isAdmin(req),
  })
  if (!result.ok) {
    res.status(result.code === 'NOT_FOUND' ? 404 : 400).json({ code: result.code, message: result.message })
    return
  }
  const settings = await getSettings()
  res.json({ car: result.car, horizon: horizonForCar(result.car as env.Car, settings) })
}
