import * as bookcarsTypes from ':bookcars-types'
import axiosInstance from './axiosInstance'

/** Deterministic trip-bound maintenance check (public — works before sign-in). */
export const evaluateTrip = (payload: bookcarsTypes.EvaluateTripPayload): Promise<bookcarsTypes.MaintenanceTripEvaluation & { tone: string }> =>
  axiosInstance.post('/api/maintenance/evaluate-trip', payload).then((res) => res.data)

/** Ask the supplier to service this vehicle before pickup. */
export const requestServiceBeforePickup = (carId: string, reason?: string) =>
  axiosInstance
    .post(`/api/cars/${encodeURIComponent(carId)}/maintenance/request`, { reason }, { withCredentials: true })
    .then((res) => res.data)

/** Service history + horizon for one vehicle (signed-in). */
export const getVehicleMaintenance = (carId: string): Promise<{ horizon: bookcarsTypes.MaintenanceHorizon, records: bookcarsTypes.Maintenance[], settings: bookcarsTypes.MaintenanceSettings }> =>
  axiosInstance
    .get(`/api/cars/${encodeURIComponent(carId)}/maintenance`, { withCredentials: true })
    .then((res) => res.data)
