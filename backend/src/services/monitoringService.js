const axios = require('axios');
const http = require('node:http');
const https = require('node:https');
const HealthCheck = require('../models/HealthCheck');
const Incident = require('../models/Incident');
const Service = require('../models/Service');
const { validateAndResolveUrl } = require('./urlSafety');

const inFlight = new Set();

async function recordStatus(service, result) {
  await Service.updateOne({ _id: service._id }, {
    $set: { currentStatus: result.status, lastCheckedAt: result.checkedAt, lastResponseTimeMs: result.responseTimeMs },
  });
  if (result.status === 'DOWN') {
    const existing = await Incident.findOne({ serviceId: service._id, active: true });
    if (existing) {
      existing.latestError = result.error;
      await existing.save();
    } else {
      try { await Incident.create({ serviceId: service._id, status: 'OPEN', active: true, latestError: result.error, startedAt: result.checkedAt }); }
      catch (error) {
        if (error.code !== 11000) throw error;
        await Incident.updateOne({ serviceId: service._id, active: true }, { $set: { latestError: result.error } });
      }
    }
  } else {
    await Incident.updateOne({ serviceId: service._id, active: true }, {
      $set: { status: 'RESOLVED', active: false, resolvedAt: result.checkedAt },
    });
  }
}

async function runHealthCheck(serviceOrId) {
  const service = typeof serviceOrId === 'string' ? await Service.findById(serviceOrId) : serviceOrId;
  if (!service) throw Object.assign(new Error('Service not found.'), { statusCode: 404 });
  const key = String(service._id);
  if (inFlight.has(key)) throw Object.assign(new Error('A health check is already running for this service.'), { statusCode: 409 });
  inFlight.add(key);
  const started = Date.now();
  const checkedAt = new Date();
  let result;
  try {
    const { parsed, hostname, records } = await validateAndResolveUrl(service.url);
    const pinned = records[0];
    const lookup = (_hostname, options, callback) => {
      if (typeof options === 'function') { callback = options; options = {}; }
      if (options?.all) callback(null, records);
      else callback(null, pinned.address, pinned.family);
    };
    const agent = parsed.protocol === 'https:' ? new https.Agent({ lookup }) : new http.Agent({ lookup });
    try {
      const response = await axios.request({
        url: parsed.toString(), method: 'GET', timeout: service.timeoutMs,
        maxRedirects: 0, validateStatus: () => true, responseType: 'arraybuffer',
        maxContentLength: 1024 * 1024, maxBodyLength: 1024 * 1024,
        httpAgent: agent, httpsAgent: agent, proxy: false,
        headers: { 'User-Agent': 'OpsPulse-Monitor/1.0' },
      });
      const elapsed = Date.now() - started;
      result = {
        serviceId: service._id, status: response.status >= 200 && response.status < 300 ? 'UP' : 'DOWN',
        httpStatus: response.status, responseTimeMs: elapsed,
        error: response.status >= 200 && response.status < 300 ? null : `Endpoint returned HTTP ${response.status}.`, checkedAt,
      };
    } finally { agent?.destroy(); }
  } catch (error) {
    result = {
      serviceId: service._id, status: 'DOWN', httpStatus: error.response?.status || null,
      responseTimeMs: Date.now() - started,
      error: error.response ? `Endpoint returned HTTP ${error.response.status}.` : (error.message || 'Endpoint could not be reached.').slice(0, 500),
      checkedAt,
    };
  }
  try {
    const [saved] = await Promise.all([HealthCheck.create(result), recordStatus(service, result)]);
    return saved;
  } finally { inFlight.delete(key); }
}

module.exports = { runHealthCheck };
