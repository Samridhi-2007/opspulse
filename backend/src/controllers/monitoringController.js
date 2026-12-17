const mongoose = require('mongoose');
const HealthCheck = require('../models/HealthCheck');
const Incident = require('../models/Incident');
const Service = require('../models/Service');
const { runHealthCheck } = require('../services/monitoringService');

function validId(id) { return mongoose.isValidObjectId(id); }

async function checkService(req, res) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid service ID.' });
  try {
    const result = await runHealthCheck(req.params.id);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Health check could not be completed.' });
  }
}

async function getChecks(req, res) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid service ID.' });
  try {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const checks = await HealthCheck.find({ serviceId: req.params.id }).sort({ checkedAt: -1 }).limit(limit).lean();
    return res.json({ success: true, count: checks.length, data: checks });
  } catch { return res.status(500).json({ success: false, message: 'Health-check history could not be loaded.' }); }
}

async function getIncidents(req, res) {
  const allowed = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
  if (req.query.status && !allowed.includes(req.query.status)) return res.status(400).json({ success: false, message: 'Invalid incident status.' });
  try {
    const filter = req.query.status ? { status: req.query.status } : {};
    const incidents = await Incident.find(filter).populate('serviceId', 'name url').sort({ startedAt: -1 }).limit(200).lean();
    return res.json({ success: true, count: incidents.length, data: incidents });
  } catch { return res.status(500).json({ success: false, message: 'Incidents could not be loaded.' }); }
}

async function acknowledgeIncident(req, res) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid incident ID.' });
  try {
    const incident = await Incident.findById(req.params.id);
    if (!incident) return res.status(404).json({ success: false, message: 'Incident not found.' });
    if (incident.status === 'RESOLVED') return res.status(409).json({ success: false, message: 'Resolved incidents cannot be acknowledged.' });
    if (incident.status === 'OPEN') {
      incident.status = 'ACKNOWLEDGED';
      incident.acknowledgedAt = new Date();
      await incident.save();
    }
    return res.json({ success: true, data: incident });
  } catch { return res.status(500).json({ success: false, message: 'Incident could not be acknowledged.' }); }
}

async function getDashboard(_req, res) {
  try {
    const [totalServices, upServices, downServices, activeIncidents, recentChecks, recentIncidents, services] = await Promise.all([
      Service.countDocuments(), Service.countDocuments({ currentStatus: 'UP' }), Service.countDocuments({ currentStatus: 'DOWN' }),
      Incident.countDocuments({ status: { $in: ['OPEN', 'ACKNOWLEDGED'] } }),
      HealthCheck.find().sort({ checkedAt: -1 }).limit(100).populate('serviceId', 'name').lean(),
      Incident.find().populate('serviceId', 'name url').sort({ startedAt: -1 }).limit(8).lean(),
      Service.find().sort({ createdAt: -1 }).lean(),
    ]);
    const successful = recentChecks.filter((check) => check.status === 'UP' && Number.isFinite(check.responseTimeMs));
    const averageResponseTimeMs = successful.length ? Math.round(successful.reduce((sum, check) => sum + check.responseTimeMs, 0) / successful.length) : null;
    return res.json({ success: true, data: {
      stats: { totalServices, upServices, downServices, activeIncidents, averageResponseTimeMs },
      services, recentIncidents, recentChecks,
    } });
  } catch { return res.status(500).json({ success: false, message: 'Dashboard data could not be loaded.' }); }
}

module.exports = { checkService, getChecks, getIncidents, acknowledgeIncident, getDashboard };
