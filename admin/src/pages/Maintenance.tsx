import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material'
import * as bookcarsTypes from ':bookcars-types'
import Layout from '@/components/Layout'
import * as MaintenanceService from '@/services/MaintenanceService'
import * as UserService from '@/services/UserService'
import * as helper from '@/utils/helper'

import '@/assets/css/maintenance.css'

const statusLabel: Record<bookcarsTypes.MaintenanceHorizonStatus, string> = {
  OK: 'Service OK',
  DUE_SOON: 'Due soon',
  OVERDUE: 'Overdue',
  MISSING_DATA: 'Unverified',
  IN_PROGRESS: 'In service',
}

const toneColor: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  ok: 'success',
  warn: 'warning',
  bad: 'error',
  muted: 'default',
}

const serviceTypes: bookcarsTypes.MaintenanceServiceType[] = [
  bookcarsTypes.MaintenanceServiceType.EngineOil,
  bookcarsTypes.MaintenanceServiceType.OilFilter,
  bookcarsTypes.MaintenanceServiceType.AirFilter,
  bookcarsTypes.MaintenanceServiceType.Brakes,
  bookcarsTypes.MaintenanceServiceType.Tyres,
  bookcarsTypes.MaintenanceServiceType.Battery,
  bookcarsTypes.MaintenanceServiceType.Coolant,
  bookcarsTypes.MaintenanceServiceType.GeneralInspection,
  bookcarsTypes.MaintenanceServiceType.Other,
]

const Maintenance = () => {
  const currentUser = UserService.getCurrentUser()
  const isAdmin = currentUser?.type === bookcarsTypes.UserType.Admin
  const [tab, setTab] = useState(0)
  const [dashboard, setDashboard] = useState<MaintenanceService.FleetMaintenanceDashboard>()
  const [filter, setFilter] = useState<'ALL' | bookcarsTypes.MaintenanceHorizonStatus>('ALL')
  const [selected, setSelected] = useState<string>('')
  const [history, setHistory] = useState<{ horizon: bookcarsTypes.MaintenanceHorizon, records: bookcarsTypes.Maintenance[] }>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // forms
  const [odometer, setOdometer] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [serviceType, setServiceType] = useState<bookcarsTypes.MaintenanceServiceType>(bookcarsTypes.MaintenanceServiceType.EngineOil)
  const [serviceOdometer, setServiceOdometer] = useState('')
  const [nextDueKm, setNextDueKm] = useState('')
  const [nextDueDate, setNextDueDate] = useState('')
  const [invoiceUrl, setInvoiceUrl] = useState('')
  const [cost, setCost] = useState('')
  const [notes, setNotes] = useState('')
  const [settings, setSettings] = useState<bookcarsTypes.MaintenanceSettings>()
  const [reviewQueue, setReviewQueue] = useState<Array<bookcarsTypes.Maintenance & { vehicle?: { _id?: string, name?: string, licensePlate?: string } }>>([])

  const load = useCallback(async () => {
    try {
      const data = await MaintenanceService.getDashboard()
      setDashboard(data)
      setSettings(data.settings)
    } catch (err) {
      helper.error(err)
    }
  }, [])

  const loadHistory = useCallback(async (carId: string) => {
    try {
      const data = await MaintenanceService.getVehicleMaintenance(carId)
      setHistory({ horizon: data.horizon, records: data.records })
    } catch (err) {
      helper.error(err)
    }
  }, [])

  const loadReview = useCallback(async () => {
    if (!isAdmin) {
return
}
    try {
      setReviewQueue(await MaintenanceService.getReviewQueue())
    } catch (err) {
      helper.error(err)
    }
  }, [isAdmin])

  useEffect(() => {
    void load()
    void loadReview()
  }, [load, loadReview])

  useEffect(() => {
    const vehicleId = new URLSearchParams(window.location.search).get('cr')
    if (vehicleId) {
      setSelected(vehicleId)
      void loadHistory(vehicleId)
    }
  }, [loadHistory])

  const rows = useMemo(() => {
    if (!dashboard) {
return []
}
    return filter === 'ALL' ? dashboard.rows : dashboard.rows.filter((row) => row.maintenance.status === filter)
  }, [dashboard, filter])

  const selectVehicle = async (carId: string) => {
    setSelected(carId)
    setMessage('')
    setError('')
    await loadHistory(carId)
  }

  const submitOdometer = async () => {
    if (!selected || !odometer) {
return
}
    try {
      await MaintenanceService.setOdometer(selected, Number(odometer), overrideReason || undefined)
      setMessage('Odometer updated.')
      setOdometer('')
      setOverrideReason('')
      await Promise.all([load(), loadHistory(selected)])
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not update the odometer.')
    }
  }

  const submitRecord = async () => {
    if (!selected || !serviceOdometer) {
      setError('An odometer reading at service is required.')
      return
    }
    try {
      await MaintenanceService.createRecord(selected, {
        serviceType,
        odometerAtServiceKm: Number(serviceOdometer),
        nextServiceDueOdometerKm: nextDueKm ? Number(nextDueKm) : undefined,
        nextServiceDueDate: nextDueDate ? new Date(nextDueDate) : undefined,
        invoiceUrl: invoiceUrl || undefined,
        cost: cost ? Number(cost) : undefined,
        notes: notes || undefined,
        status: 'completed',
        type: 'general_inspection',
        startDate: new Date(),
        expectedCompletionDate: new Date(),
      })
      setMessage('Service record added. History is kept; thresholds updated.')
      setServiceOdometer('')
      setNextDueKm('')
      setNextDueDate('')
      setInvoiceUrl('')
      setCost('')
      setNotes('')
      await Promise.all([load(), loadHistory(selected)])
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not add the service record.')
    }
  }

  const submitComplete = async () => {
    if (!selected || !serviceOdometer) {
      setError('Enter the odometer at service completion.')
      return
    }
    try {
      await MaintenanceService.completeService(selected, Number(serviceOdometer))
      setMessage('Service completed and thresholds updated.')
      setServiceOdometer('')
      await Promise.all([load(), loadHistory(selected)])
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not complete the service.')
    }
  }

  const saveSettings = async () => {
    if (!settings) {
return
}
    try {
      setSettings(await MaintenanceService.updateSettings(settings))
      setMessage('Planning defaults saved.')
      await load()
    } catch (err) {
      helper.error(err)
    }
  }

  const verify = async (recordId: string, status: bookcarsTypes.MaintenanceVerificationStatus, carId?: string) => {
    if (!carId) {
return
}
    try {
      await MaintenanceService.verifyRecord(carId, recordId, status)
      setMessage(`Record ${status.toLowerCase()}.`)
      await loadReview()
      if (selected === carId) {
await loadHistory(carId)
}
    } catch (err) {
      helper.error(err)
    }
  }

  return (
    <Layout admin strict>
      <div className="maintenance-page">
        <Typography variant="h4">Fleet maintenance management</Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Service horizons use supplier/handover-entered odometers. Due-soon and reserve values are SafarRent planning defaults, not manufacturer rules.
        </Typography>

        {dashboard && (
          <div className="maintenance-stats" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            {[
              ['Total vehicles', dashboard.counts.total, 'default'],
              ['Overdue', dashboard.counts.overdue, 'error'],
              ['Due soon', dashboard.counts.dueSoon, 'warning'],
              ['In service', dashboard.counts.inProgress, 'error'],
              ['Unverified', dashboard.counts.missingData, 'default'],
            ].map(([label, value, color]) => (
              <Card key={String(label)} variant="outlined" sx={{ minWidth: 130 }}>
                <CardContent sx={{ py: 1.5 }}>
                  <Typography variant="caption" color="text.secondary">{label}</Typography>
                  <Typography variant="h5">
                    <Chip size="small" label={value} color={color as any} />
                  </Typography>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {message && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMessage('')}>{message}</Alert>}
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

        <Tabs value={tab} onChange={(_, value) => setTab(value)} sx={{ mb: 2 }}>
          <Tab label="Fleet" />
          <Tab label="Vehicle record" />
          {isAdmin && <Tab label="Planning defaults" />}
          {isAdmin && <Tab label={`Verification (${reviewQueue.length})`} />}
        </Tabs>

        {tab === 0 && (
          <Card>
            <CardContent>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
                <FormControl size="small" sx={{ minWidth: 200 }}>
                  <InputLabel>Status filter</InputLabel>
                  <Select label="Status filter" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
                    <MenuItem value="ALL">All vehicles</MenuItem>
                    {Object.keys(statusLabel).map((status) => (
                      <MenuItem key={status} value={status}>{statusLabel[status as bookcarsTypes.MaintenanceHorizonStatus]}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <Button variant="outlined" onClick={() => void load()}>Refresh</Button>
              </div>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Vehicle</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Odometer</TableCell>
                    <TableCell>Next service</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row._id} hover>
                      <TableCell>
                        {row.name}
                        {row.licensePlate ? ` (${row.licensePlate})` : ''}
                        {row.isDemo && <Chip size="small" label="DEMO DATA" sx={{ ml: 1, height: 18, fontSize: 10 }} />}
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color={toneColor[row.tone]} label={statusLabel[row.maintenance.status]} />
                      </TableCell>
                      <TableCell>
                        {row.maintenance.currentOdometerKm === null ? '—' : `${row.maintenance.currentOdometerKm.toLocaleString('en-US')} km`}
                        {row.maintenance.odometerUpdatedAt && (
                          <Typography variant="caption" display="block" color="text.secondary">
                            {new Date(row.maintenance.odometerUpdatedAt).toLocaleDateString('en-GB')}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.maintenance.remainingKm === null ? '—' : `${Math.round(row.maintenance.remainingKm).toLocaleString('en-US')} km`}
                        {row.maintenance.nextServiceDueDate && (
                          <Typography variant="caption" display="block" color="text.secondary">
                            {new Date(row.maintenance.nextServiceDueDate).toLocaleDateString('en-GB')}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <Button size="small" onClick={() => {
 setTab(1); void selectVehicle(row._id) 
}}>Manage</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow><TableCell colSpan={5}><Typography color="text.secondary">No vehicles match this filter.</Typography></TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {tab === 1 && (
          <Card>
            <CardContent>
              <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                <InputLabel>Vehicle</InputLabel>
                <Select label="Vehicle" value={selected} onChange={(event) => void selectVehicle(event.target.value)}>
                  {(dashboard?.rows || []).map((row) => (
                    <MenuItem key={row._id} value={row._id}>{row.name}{row.licensePlate ? ` (${row.licensePlate})` : ''}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              {!selected && <Alert severity="info">Select a vehicle to record a service or update its odometer.</Alert>}

              {selected && history && (
                <>
                  <Alert severity={history.horizon.status === 'OK' ? 'success' : history.horizon.status === 'DUE_SOON' ? 'warning' : history.horizon.status === 'MISSING_DATA' ? 'info' : 'error'}>
                    {statusLabel[history.horizon.status]}
                    {history.horizon.remainingKm !== null ? ` · ${Math.round(history.horizon.remainingKm).toLocaleString('en-US')} km until next scheduled service` : ' · service history incomplete'}
                  </Alert>

                  <Divider sx={{ my: 2 }} />
                  <Typography variant="h6">Update odometer</Typography>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                    <TextField size="small" type="number" label="Odometer (km)" value={odometer} onChange={(event) => setOdometer(event.target.value)} />
                    <TextField size="small" label="Override reason (admin only)" value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} sx={{ minWidth: 240 }} />
                    <Button variant="contained" onClick={() => void submitOdometer()} disabled={!odometer}>Save reading</Button>
                  </div>

                  <Divider sx={{ my: 2 }} />
                  <Typography variant="h6">Record a service</Typography>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginTop: 8 }}>
                    <FormControl size="small">
                      <InputLabel>Service type</InputLabel>
                      <Select label="Service type" value={serviceType} onChange={(event) => setServiceType(event.target.value as bookcarsTypes.MaintenanceServiceType)}>
                        {serviceTypes.map((type) => <MenuItem key={type} value={type}>{type.replace(/_/g, ' ').toLowerCase()}</MenuItem>)}
                      </Select>
                    </FormControl>
                    <TextField size="small" type="number" label="Odometer at service" value={serviceOdometer} onChange={(event) => setServiceOdometer(event.target.value)} />
                    <TextField size="small" type="number" label="Next due odometer (km)" value={nextDueKm} onChange={(event) => setNextDueKm(event.target.value)} helperText="Leave blank to use the vehicle's interval" />
                    <TextField size="small" type="date" label="Next due date" InputLabelProps={{ shrink: true }} value={nextDueDate} onChange={(event) => setNextDueDate(event.target.value)} />
                    <TextField size="small" label="Invoice URL" value={invoiceUrl} onChange={(event) => setInvoiceUrl(event.target.value)} />
                    <TextField size="small" type="number" label="Cost (PKR)" value={cost} onChange={(event) => setCost(event.target.value)} />
                    <TextField size="small" label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
                    <Button variant="contained" onClick={() => void submitRecord()} disabled={!serviceOdometer}>Add service record</Button>
                    <Button variant="outlined" onClick={() => void submitComplete()} disabled={!serviceOdometer}>Complete in-progress service</Button>
                  </div>

                  <Divider sx={{ my: 2 }} />
                  <Typography variant="h6">Service history (append-only)</Typography>
                  {history.records.length === 0 && <Typography color="text.secondary">No service records yet.</Typography>}
                  {history.records.map((record) => (
                    <div className="maintenance-row" key={record._id}>
                      <strong>{(record.serviceType || record.type || '').replace(/_/g, ' ').toLowerCase()}</strong>
                      <span>{record.status}</span>
                      <span>{record.odometerAtServiceKm ? `${record.odometerAtServiceKm.toLocaleString('en-US')} km` : record.mileage ? `${record.mileage.toLocaleString('en-US')} km` : '—'}</span>
                      <span>{record.verificationStatus || 'PENDING'}</span>
                      <span>{record.createdAt ? new Date(record.createdAt).toLocaleDateString('en-GB') : ''}</span>
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        )}

        {tab === 2 && isAdmin && settings && (
          <Card>
            <CardContent>
              <Typography variant="h6">SafarRent planning defaults</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                These are SafarRent planning defaults, not manufacturer rules.
              </Typography>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <TextField size="small" type="number" label="Due-soon distance (km)" value={settings.dueSoonKm} onChange={(event) => setSettings({ ...settings, dueSoonKm: Number(event.target.value) })} />
                <TextField size="small" type="number" label="Due-soon window (days)" value={settings.dueSoonDays} onChange={(event) => setSettings({ ...settings, dueSoonDays: Number(event.target.value) })} />
                <TextField size="small" type="number" label="Trip reserve (%)" value={settings.tripReservePercent} onChange={(event) => setSettings({ ...settings, tripReservePercent: Number(event.target.value) })} />
                <Button variant="contained" onClick={() => void saveSettings()}>Save defaults</Button>
              </div>
            </CardContent>
          </Card>
        )}

        {tab === 3 && isAdmin && (
          <Card>
            <CardContent>
              <Typography variant="h6">Records awaiting verification</Typography>
              {reviewQueue.length === 0 && <Typography color="text.secondary">Nothing to verify.</Typography>}
              {reviewQueue.map((record) => (
                <div key={record._id} className="maintenance-row" style={{ alignItems: 'center' }}>
                  <strong>{record.vehicle?.name || record.vehicle}</strong>
                  <span>{(record.serviceType || record.type || '').replace(/_/g, ' ').toLowerCase()}</span>
                  <span>{record.odometerAtServiceKm ? `${record.odometerAtServiceKm.toLocaleString('en-US')} km` : '—'}</span>
                  <Button size="small" color="success" onClick={() => void verify(record._id!, bookcarsTypes.MaintenanceVerificationStatus.Verified, record.vehicle?._id)}>Verify</Button>
                  <Button size="small" color="error" onClick={() => void verify(record._id!, bookcarsTypes.MaintenanceVerificationStatus.Rejected, record.vehicle?._id)}>Reject</Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </Layout>
  )
}

export default Maintenance
