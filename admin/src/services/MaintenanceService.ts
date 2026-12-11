import * as bookcarsTypes from ':bookcars-types'
import axiosInstance from './axiosInstance'

export interface FleetMaintenanceRow {
  _id: string
  name: string
  licensePlate?: string
  available: boolean
  isDemo: boolean
  tone: 'ok' | 'warn' | 'bad' | 'muted'
  maintenance: bookcarsTypes.MaintenanceHorizon
}

export interface FleetMaintenanceDashboard {
  settings: bookcarsTypes.MaintenanceSettings
  rows: FleetMaintenanceRow[]
  counts: { total: number, overdue: number, dueSoon: number, inProgress: number, missingData: number }
}

export const getByVehicle = (vehicle: string): Promise<bookcarsTypes.Maintenance[]> =>
  axiosInstance.get(`/api/maintenance/vehicle/${encodeURIComponent(vehicle)}`, { withCredentials: true }).then((res) => res.data)

export const create = (data: Omit<bookcarsTypes.Maintenance, '_id' | 'createdAt' | 'updatedAt' | 'reportedBy' | 'supplier'>): Promise<bookcarsTypes.Maintenance> =>
  axiosInstance.post('/api/maintenance', data, { withCredentials: true }).then((res) => res.data)

export const update = (id: string, data: Partial<bookcarsTypes.Maintenance>): Promise<bookcarsTypes.Maintenance> =>
  axiosInstance.put(`/api/maintenance/${encodeURIComponent(id)}`, data, { withCredentials: true }).then((res) => res.data)

/** SafarRent v2 — fleet maintenance management. */

export const getDashboard = (): Promise<FleetMaintenanceDashboard> =>
  axiosInstance.get('/api/supplier/maintenance/dashboard', { withCredentials: true }).then((res) => res.data)

export const getVehicleMaintenance = (carId: string): Promise<{ horizon: bookcarsTypes.MaintenanceHorizon, records: bookcarsTypes.Maintenance[], settings: bookcarsTypes.MaintenanceSettings }> =>
  axiosInstance.get(`/api/cars/${encodeURIComponent(carId)}/maintenance`, { withCredentials: true }).then((res) => res.data)

export const createRecord = (carId: string, data: Partial<bookcarsTypes.Maintenance>): Promise<bookcarsTypes.Maintenance> =>
  axiosInstance.post(`/api/cars/${encodeURIComponent(carId)}/maintenance`, data, { withCredentials: true }).then((res) => res.data)

export const completeService = (carId: string, odometerAtServiceKm: number): Promise<{ horizon: bookcarsTypes.MaintenanceHorizon }> =>
  axiosInstance.post(`/api/cars/${encodeURIComponent(carId)}/maintenance/complete`, { odometerAtServiceKm }, { withCredentials: true }).then((res) => res.data)

export const setOdometer = (carId: string, odometerKm: number, overrideReason?: string): Promise<{ horizon: bookcarsTypes.MaintenanceHorizon }> =>
  axiosInstance.post(`/api/cars/${encodeURIComponent(carId)}/odometer`, { odometerKm, overrideReason }, { withCredentials: true }).then((res) => res.data)

export const verifyRecord = (carId: string, recordId: string, verificationStatus: bookcarsTypes.MaintenanceVerificationStatus): Promise<bookcarsTypes.Maintenance> =>
  axiosInstance.patch(`/api/cars/${encodeURIComponent(carId)}/maintenance/${encodeURIComponent(recordId)}`, { verificationStatus }, { withCredentials: true }).then((res) => res.data)

export const getSettings = (): Promise<bookcarsTypes.MaintenanceSettings> =>
  axiosInstance.get('/api/admin/maintenance/settings', { withCredentials: true }).then((res) => res.data)

export const updateSettings = (data: Partial<bookcarsTypes.MaintenanceSettings>): Promise<bookcarsTypes.MaintenanceSettings> =>
  axiosInstance.put('/api/admin/maintenance/settings', data, { withCredentials: true }).then((res) => res.data)

export const getReviewQueue = (): Promise<Array<bookcarsTypes.Maintenance & { vehicle?: { _id?: string, name?: string, licensePlate?: string } }>> =>
  axiosInstance.get('/api/admin/maintenance/review', { withCredentials: true }).then((res) => res.data)
