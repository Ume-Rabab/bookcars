import { Schema, model } from 'mongoose'
import * as env from '../config/env.config'

/**
 * Singleton document holding SafarRent's planning defaults.
 *
 * These are SafarRent planning defaults, NOT manufacturer rules: they decide how
 * far ahead the app warns a customer, and how much distance reserve it adds to a
 * planned trip. They never change a vehicle's real service interval.
 */
const maintenanceSettingsSchema = new Schema<env.MaintenanceSettings>(
  {
    dueSoonKm: { type: Number, default: 500, min: 0 },
    dueSoonDays: { type: Number, default: 30, min: 0 },
    tripReservePercent: { type: Number, default: 10, min: 0, max: 100 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, strict: true, collection: 'MaintenanceSettings' },
)

export default model<env.MaintenanceSettings>('MaintenanceSettings', maintenanceSettingsSchema)
