import { Schema, model } from 'mongoose'
import * as env from '../config/env.config'

/**
 * A customer asks a supplier to service a vehicle in the gap before pickup,
 * because the maintenance horizon conflict would otherwise block the booking.
 */
const maintenanceRequestSchema = new Schema<env.MaintenanceRequest>(
  {
    car: { type: Schema.Types.ObjectId, ref: 'Car', required: true, index: true },
    booking: { type: Schema.Types.ObjectId, ref: 'Booking' },
    customer: { type: Schema.Types.ObjectId, ref: 'User' },
    supplier: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'DECLINED'],
      default: 'PENDING',
      index: true,
    },
    reason: { type: String, maxlength: 1000 },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date },
    decisionNote: { type: String, maxlength: 1000 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true, strict: true, collection: 'MaintenanceRequest' },
)

export default model<env.MaintenanceRequest>('MaintenanceRequest', maintenanceRequestSchema)
