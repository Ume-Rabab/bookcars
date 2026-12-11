import React from 'react'
import { Tooltip } from '@mui/material'
import * as bookcarsTypes from ':bookcars-types'

import '@/assets/css/maintenance-horizon.css'

interface MaintenanceHorizonProps {
  maintenance?: bookcarsTypes.MaintenanceHorizon | null
  /** Show the full horizon bar (default) or only the status chip. */
  compact?: boolean
}

const labels: Record<bookcarsTypes.MaintenanceHorizonStatus, string> = {
  OK: 'Service OK',
  DUE_SOON: 'Service due soon',
  OVERDUE: 'Service overdue',
  MISSING_DATA: 'Service unverified',
  IN_PROGRESS: 'In service',
}

const tones: Record<bookcarsTypes.MaintenanceHorizonStatus, string> = {
  OK: 'ok',
  DUE_SOON: 'warn',
  OVERDUE: 'bad',
  MISSING_DATA: 'muted',
  IN_PROGRESS: 'bad',
}

const formatKm = (value: number) => Math.round(value).toLocaleString('en-US')

const formatDate = (value: Date | string | null | undefined) => {
  if (!value) {
return ''
}
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * One status chip plus one horizon bar — the only maintenance UI a vehicle card
 * gets, so the card stays uncluttered. Numbers are supplier/handover-entered and
 * are labelled with who recorded them and when.
 */
const MaintenanceHorizonChip = ({ maintenance, compact }: MaintenanceHorizonProps) => {
  if (!maintenance || !maintenance.status) {
    return null
  }

  const { status } = maintenance
  const tone = tones[status] || 'muted'
  const remaining = typeof maintenance.remainingKm === 'number' ? maintenance.remainingKm : null
  const dueDate = formatDate(maintenance.nextServiceDueDate)
  const updatedAt = formatDate(maintenance.odometerUpdatedAt)
  const recordedBy = maintenance.odometerSource === bookcarsTypes.OdometerSource.HandoverReturn
    ? 'handover return reading'
    : maintenance.odometerSource === bookcarsTypes.OdometerSource.HandoverPickup
      ? 'handover pickup reading'
      : maintenance.odometerSource === bookcarsTypes.OdometerSource.AdminVerified
        ? 'admin-verified reading'
        : 'supplier-entered reading'

  const tooltip = status === 'MISSING_DATA'
    ? 'Service history is incomplete for this vehicle. It is not labelled ready to rent.'
    : `${remaining === null ? '' : `${formatKm(remaining)} km until next scheduled service. `}${dueDate ? `Next service date ${dueDate}. ` : ''}Odometer: ${recordedBy}${updatedAt ? ` on ${updatedAt}` : ''}.`

  const percent = remaining === null
    ? 0
    : Math.max(0, Math.min(100, Math.round((remaining / 2000) * 100)))

  return (
    <div className="mh-wrap">
      <Tooltip title={tooltip} placement="top">
        <span className={`mh-chip mh-${tone}`}>
          {labels[status]}
        </span>
      </Tooltip>
      {maintenance.isDemo && <span className="mh-demo">DEMO DATA</span>}
      {!compact && (
        <div className={`mh-bar mh-bar-${tone}`} role="img" aria-label={tooltip}>
          <span className="mh-bar-fill" style={{ width: `${percent}%` }} />
          <span className="mh-bar-text">
            {status === 'MISSING_DATA'
              ? 'Service history not recorded'
              : `${remaining === null ? '—' : formatKm(remaining)} km to next scheduled service`}
          </span>
        </div>
      )}
      {!compact && dueDate && status !== 'MISSING_DATA' && (
        <span className="mh-date">{`Next service ${dueDate}`}</span>
      )}
    </div>
  )
}

export default MaintenanceHorizonChip
