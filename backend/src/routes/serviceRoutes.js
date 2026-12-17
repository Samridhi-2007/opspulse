const express = require('express');
const {
  getServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
} = require('../controllers/serviceController');
const { checkService, getChecks } = require('../controllers/monitoringController');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', getServices);
router.post('/:id/check', requireRole('Admin'), checkService);
router.get('/:id/checks', getChecks);
router.get('/:id', getServiceById);
router.post('/', requireRole('Admin'), createService);
router.patch('/:id', requireRole('Admin'), updateService);
router.delete('/:id', requireRole('Admin'), deleteService);

module.exports = router;
