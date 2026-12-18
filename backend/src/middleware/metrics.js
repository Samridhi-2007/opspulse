const crypto = require('node:crypto');

const requestTotals = new Map();
const requestDurations = new Map();
const buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

function metricKey(method, route, status) {
  return JSON.stringify([method, route, status]);
}

function observeRequest(req, res, next) {
  if (req.path === '/metrics') return next();
  const startedAt = process.hrtime.bigint();
  res.once('finish', () => {
    const route = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : (res.statusCode === 404 ? 'not_found' : 'unmatched');
    const key = metricKey(req.method, route, res.statusCode);
    requestTotals.set(key, (requestTotals.get(key) || 0) + 1);
    const duration = Number(process.hrtime.bigint() - startedAt) / 1e9;
    const histogram = requestDurations.get(key) || { count: 0, sum: 0, buckets: buckets.map(() => 0) };
    histogram.count += 1;
    histogram.sum += duration;
    buckets.forEach((bucket, index) => {
      if (duration <= bucket) histogram.buckets[index] += 1;
    });
    requestDurations.set(key, histogram);
  });
  return next();
}

function escapeLabel(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
}

function labelSet(method, route, status) {
  return `method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${status}"`;
}

function renderMetrics() {
  const cpu = process.cpuUsage();
  const lines = [
    '# HELP opspulse_process_cpu_user_seconds_total Total user CPU time used by the OpsPulse Node.js process.',
    '# TYPE opspulse_process_cpu_user_seconds_total counter',
    `opspulse_process_cpu_user_seconds_total ${(cpu.user / 1e6).toFixed(6)}`,
    '# HELP opspulse_process_cpu_system_seconds_total Total system CPU time used by the OpsPulse Node.js process.',
    '# TYPE opspulse_process_cpu_system_seconds_total counter',
    `opspulse_process_cpu_system_seconds_total ${(cpu.system / 1e6).toFixed(6)}`,
    '# HELP opspulse_process_resident_memory_bytes Resident memory used by the OpsPulse Node.js process.',
    '# TYPE opspulse_process_resident_memory_bytes gauge',
    `opspulse_process_resident_memory_bytes ${process.memoryUsage().rss}`,
    '# HELP opspulse_process_heap_used_bytes JavaScript heap currently used by the OpsPulse Node.js process.',
    '# TYPE opspulse_process_heap_used_bytes gauge',
    `opspulse_process_heap_used_bytes ${process.memoryUsage().heapUsed}`,
    '# HELP opspulse_process_uptime_seconds Time since the OpsPulse Node.js process started.',
    '# TYPE opspulse_process_uptime_seconds gauge',
    `opspulse_process_uptime_seconds ${process.uptime().toFixed(3)}`,
    '# HELP opspulse_http_requests_total Completed HTTP requests, excluding the metrics scrape endpoint.',
    '# TYPE opspulse_http_requests_total counter',
  ];

  for (const [key, count] of requestTotals) {
    const [method, route, status] = JSON.parse(key);
    lines.push(`opspulse_http_requests_total{${labelSet(method, route, status)}} ${count}`);
  }
  lines.push(
    '# HELP opspulse_http_request_duration_seconds Completed HTTP request duration in seconds.',
    '# TYPE opspulse_http_request_duration_seconds histogram',
  );
  for (const [key, histogram] of requestDurations) {
    const [method, route, status] = JSON.parse(key);
    const labels = labelSet(method, route, status);
    for (const [index, bucket] of buckets.entries()) {
      lines.push(`opspulse_http_request_duration_seconds_bucket{${labels},le="${bucket}"} ${histogram.buckets[index]}`);
    }
    lines.push(`opspulse_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${histogram.count}`);
    lines.push(`opspulse_http_request_duration_seconds_sum{${labels}} ${histogram.sum.toFixed(6)}`);
    lines.push(`opspulse_http_request_duration_seconds_count{${labels}} ${histogram.count}`);
  }
  return `${lines.join('\n')}\n`;
}

function metricsEndpoint(req, res) {
  const configuredToken = process.env.PROMETHEUS_METRICS_TOKEN;
  if (!configuredToken) return res.status(503).type('text/plain').send('Metrics endpoint is not configured.\n');
  const authorization = req.get('authorization') || '';
  const expected = `Bearer ${configuredToken}`;
  const suppliedBuffer = Buffer.from(authorization);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)) {
    return res.status(401).type('text/plain').send('Unauthorized.\n');
  }
  res.type('text/plain; version=0.0.4; charset=utf-8').send(renderMetrics());
}

module.exports = { observeRequest, metricsEndpoint, renderMetrics };
