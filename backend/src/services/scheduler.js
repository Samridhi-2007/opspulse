const Service = require('../models/Service');
const { runHealthCheck } = require('./monitoringService');

let timer;
async function tick() {
  try {
    const services = await Service.find({ isActive: true }).select('_id checkIntervalSeconds lastCheckedAt').lean();
    const now = Date.now();
    for (const service of services) {
      const dueAt = service.lastCheckedAt ? new Date(service.lastCheckedAt).getTime() + service.checkIntervalSeconds * 1000 : 0;
      if (dueAt <= now) runHealthCheck(service._id.toString()).catch(() => {});
    }
  } catch { /* A transient database issue must not stop future scheduler ticks. */ }
}

function startScheduler() {
  if (timer) return;
  timer = setInterval(tick, 5000);
  timer.unref();
  tick();
}
module.exports = { startScheduler };
