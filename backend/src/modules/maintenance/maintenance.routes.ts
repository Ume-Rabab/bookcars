import express from 'express'
import authJwt from '../../middlewares/authJwt'
import * as maintenanceController from './maintenance.controller'

const routes = express.Router()

// Vehicle-scoped maintenance (mounted before the generic car routes so that
// POST /api/cars/:id/maintenance is not swallowed by POST /api/cars/:page/:size).
routes.get('/api/cars/:id/maintenance', authJwt.verifyToken, maintenanceController.getVehicleMaintenance)
routes.post('/api/cars/:id/maintenance', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.createRecord)
routes.patch('/api/cars/:id/maintenance/:recordId', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.updateRecord)
routes.post('/api/cars/:id/maintenance/complete', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.completeService)
routes.post('/api/cars/:id/maintenance/request', authJwt.verifyToken, maintenanceController.createServiceRequest)
routes.post('/api/cars/:id/odometer', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.setOdometer)

// Trip check before booking (anonymous visitors may preview a trip fit).
routes.post('/api/maintenance/evaluate-trip', authJwt.verifyTokenOptional, maintenanceController.evaluateTripHandler)

// Service-before-pickup requests.
routes.get('/api/maintenance/requests', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.listServiceRequests)
routes.patch('/api/maintenance/requests/:id', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.decideServiceRequest)

// Supplier / admin fleet views.
routes.get('/api/supplier/maintenance/dashboard', authJwt.verifyToken, authJwt.authSupplier, maintenanceController.supplierDashboard)
routes.get('/api/admin/maintenance/settings', authJwt.verifyToken, authJwt.authAdmin, maintenanceController.getSettingsHandler)
routes.put('/api/admin/maintenance/settings', authJwt.verifyToken, authJwt.authAdmin, maintenanceController.updateSettingsHandler)
routes.get('/api/admin/maintenance/review', authJwt.verifyToken, authJwt.authAdmin, maintenanceController.reviewQueue)

export default routes
