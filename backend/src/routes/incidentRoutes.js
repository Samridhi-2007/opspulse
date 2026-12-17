const express = require('express');
const { getIncidents, acknowledgeIncident } = require('../controllers/monitoringController');
const { requireRole } = require('../middleware/auth');
const router = express.Router();
router.get('/', getIncidents);
router.patch('/:id/acknowledge', requireRole('Admin'), acknowledgeIncident);
module.exports = router;
