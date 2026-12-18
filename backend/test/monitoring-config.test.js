const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const monitoringRoot = path.resolve(__dirname, '../../monitoring');
const yamlFile = (relativePath) => YAML.parse(fs.readFileSync(path.join(monitoringRoot, relativePath), 'utf8'));
const jsonFile = (relativePath) => JSON.parse(fs.readFileSync(path.join(monitoringRoot, relativePath), 'utf8'));

test('monitoring YAML configs parse and scrape the correct host exporter per operating system', () => {
  const compose = yamlFile('compose.yml');
  const windows = yamlFile('prometheus/windows.yml');
  const linux = yamlFile('prometheus/linux.yml');
  const exporter = yamlFile('windows-exporter.yml');
  const datasource = yamlFile('grafana/provisioning/datasources/prometheus.yml');
  const providers = yamlFile('grafana/provisioning/dashboards/dashboards.yml');
  const alloy = fs.readFileSync(path.join(monitoringRoot, 'alloy/config.alloy'), 'utf8');

  assert.equal(compose.services.prometheus.ports[0], '${PROMETHEUS_BIND:-127.0.0.1}:${PROMETHEUS_PORT:-9090}:9090');
  assert.equal(compose.services.grafana.environment.GF_AUTH_ANONYMOUS_ENABLED, 'false');
  assert.equal(compose.services['node-exporter'].profiles.includes('linux'), true);
  assert.equal(windows.scrape_configs.find((job) => job.job_name === 'windows-host').static_configs[0].targets[0], 'host.docker.internal:9182');
  assert.equal(linux.scrape_configs.find((job) => job.job_name === 'linux-host').static_configs[0].targets[0], 'node-exporter:9100');
  assert.equal(windows.scrape_configs.find((job) => job.job_name === 'opspulse-backend').static_configs[0].targets[0], 'host.docker.internal:5000');
  assert.equal(linux.scrape_configs.find((job) => job.job_name === 'opspulse-backend').static_configs[0].targets[0], 'host.docker.internal:5000');
  assert.equal(windows.scrape_configs.find((job) => job.job_name === 'opspulse-backend').authorization.credentials_file, '/run/secrets/opspulse-metrics-token');
  assert.equal(linux.scrape_configs.find((job) => job.job_name === 'opspulse-backend').authorization.credentials_file, '/run/secrets/opspulse-metrics-token');
  assert.ok(compose.services.prometheus.volumes.includes('./.metrics-token:/run/secrets/opspulse-metrics-token:ro'));
  assert.deepEqual(exporter.collectors.enabled.split(','), ['cpu', 'memory', 'logical_disk', 'net', 'system']);
  assert.equal(datasource.datasources[0].url, 'http://prometheus:9090');
  assert.equal(providers.providers[0].options.path, '/var/lib/grafana/dashboards');
  assert.ok(compose.services.alloy.profiles.includes('cloud'));
  assert.match(alloy, /prometheus\.remote_write/);
  assert.match(alloy, /sys\.env\("GRAFANA_CLOUD_API_KEY"\)/);
  assert.match(alloy, /sys\.env\("PROMETHEUS_METRICS_TOKEN"\)/);
});

test('provisioned Grafana dashboards query real exporter series for required host metrics', () => {
  const windows = jsonFile('grafana/dashboards/windows-host.json');
  const linux = jsonFile('grafana/dashboards/linux-host.json');
  for (const dashboard of [windows, linux]) {
    const expressions = dashboard.panels.flatMap((panel) => panel.targets.map((target) => target.expr));
    assert.equal(dashboard.panels.length, 5);
    assert.ok(expressions.some((expr) => expr.includes('cpu') && expr.includes('rate(')));
    assert.ok(expressions.some((expr) => expr.includes('memory')));
    assert.ok(expressions.some((expr) => expr.includes('disk') || expr.includes('filesystem')));
    assert.ok(expressions.some((expr) => expr.includes('boot_time')));
    assert.ok(expressions.some((expr) => expr.includes('network') || expr.includes('net_') || expr.includes('network_')));
    assert.ok(expressions.every((expr) => !expr.includes('TODO') && !expr.includes('example')));
  }
  const backend = jsonFile('grafana/dashboards/opspulse-backend.json');
  const backendExpressions = backend.panels.flatMap((panel) => panel.targets.map((target) => target.expr));
  assert.ok(backendExpressions.some((expr) => expr.includes('opspulse_process_cpu_')));
  assert.ok(backendExpressions.some((expr) => expr.includes('opspulse_process_resident_memory_bytes')));
  assert.ok(backendExpressions.some((expr) => expr.includes('opspulse_process_uptime_seconds')));
  assert.ok(backendExpressions.some((expr) => expr.includes('opspulse_http_requests_total')));
  assert.ok(backendExpressions.some((expr) => expr.includes('histogram_quantile')));
  assert.equal(jsonFile('grafana/opspulse-backend-cloud.json').__inputs[0].pluginId, 'prometheus');
});
