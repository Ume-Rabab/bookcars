import React, { useEffect, useState } from 'react'
import { Alert, Button, TextField, Typography } from '@mui/material'
import * as bookcarsTypes from ':bookcars-types'
import * as MaintenanceService from '@/services/MaintenanceService'

interface MaintenanceTripCheckProps {
  carId: string
  from: Date
  to: Date
  onEvaluation?: (evaluation: bookcarsTypes.MaintenanceTripEvaluation | null) => void
  onDistanceChange?: (distanceKm: number | null) => void
}

const toneToSeverity = (result: bookcarsTypes.TripMaintenanceResult): 'success' | 'info' | 'warning' | 'error' =>
  result === 'FITS' ? 'success' : result === 'CAUTION' ? 'warning' : result === 'UNVERIFIED' ? 'info' : 'error'

/**
 * Trip-bound maintenance check shown inside checkout. The distance the customer
 * types is an estimate and is labelled as such; the verdict itself is computed
 * server-side and never by the language model.
 */
const MaintenanceTripCheck = ({ carId, from, to, onEvaluation, onDistanceChange }: MaintenanceTripCheckProps) => {
  const [distance, setDistance] = useState('')
  const [evaluation, setEvaluation] = useState<(bookcarsTypes.MaintenanceTripEvaluation & { tone: string }) | null>(null)
  const [requested, setRequested] = useState(false)
  const [requestError, setRequestError] = useState('')

  useEffect(() => {
    let active = true
    const run = async () => {
      const parsed = distance.trim() === '' ? null : Number(distance)
      try {
        const result = await MaintenanceService.evaluateTrip({
          carId,
          from,
          to,
          plannedDistanceKm: parsed !== null && Number.isFinite(parsed) && parsed >= 0 ? parsed : null,
          distanceSource: parsed !== null ? bookcarsTypes.TripDistanceSource.CustomerEstimate : undefined,
        })
        if (active) {
          setEvaluation(result)
          onEvaluation?.(result)
        }
      } catch {
        if (active) {
          setEvaluation(null)
          onEvaluation?.(null)
        }
      }
    }
    void run()
    return () => {
 active = false 
}
  }, [carId, from, to, distance]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleDistance = (value: string) => {
    setDistance(value)
    const parsed = value.trim() === '' ? null : Number(value)
    onDistanceChange?.(parsed !== null && Number.isFinite(parsed) && parsed >= 0 ? parsed : null)
  }

  const requestService = async () => {
    try {
      await MaintenanceService.requestServiceBeforePickup(carId, 'Customer requested service before pickup after a maintenance threshold conflict.')
      setRequested(true)
      setRequestError('')
    } catch {
      setRequestError('Could not send the service request. Please try again.')
    }
  }

  if (!evaluation) {
    return null
  }

  const blocked = evaluation.result === 'BLOCKED' || evaluation.result === 'CONFLICT'
  const severity = toneToSeverity(evaluation.result)

  return (
    <div className="maintenance-trip-check" style={{ margin: '16px 0' }}>
      <TextField
        fullWidth
        size="small"
        type="number"
        label="Estimated trip distance (km)"
        helperText="Optional. Customer estimate — the supplier still confirms the real distance."
        value={distance}
        onChange={(event) => handleDistance(event.target.value)}
        inputProps={{ min: 0, step: 10 }}
      />
      <Alert severity={severity} sx={{ mt: 1.5 }}>
        <Typography variant="body2">{evaluation.message}</Typography>
        {evaluation.horizon.remainingKm !== null && (
          <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
            {`${Math.round(evaluation.horizon.remainingKm).toLocaleString('en-US')} km until next scheduled service`}
            {evaluation.horizon.nextServiceDueDate
              ? ` · next service date ${new Date(evaluation.horizon.nextServiceDueDate).toLocaleDateString('en-GB')}`
              : ''}
            {evaluation.horizon.projectedOdometerKm !== null ? ' · projected at pickup' : ''}
          </Typography>
        )}
        {evaluation.horizon.isDemo && <Typography variant="caption" display="block">DEMO DATA</Typography>}
      </Alert>
      {blocked && (
        <div style={{ marginTop: 8 }}>
          {requested ? (
            <Alert severity="info">Service request sent. The supplier will confirm whether the vehicle can be serviced before pickup.</Alert>
          ) : (
            <>
              <Typography variant="caption" display="block" sx={{ mb: 1 }}>
                Choose another vehicle, or ask the supplier to service this one before pickup.
              </Typography>
              <Button size="small" variant="outlined" onClick={() => void requestService()}>
                Request service before pickup
              </Button>
              {requestError && <Typography variant="caption" color="error" display="block">{requestError}</Typography>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default MaintenanceTripCheck
