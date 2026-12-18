process.env.JWT_SECRET ||= 'test-only-secret-with-at-least-thirty-two-bytes-000000';
process.env.NODE_ENV = 'test';
delete process.env.PROMETHEUS_METRICS_TOKEN;

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { app } = require('../server');

test('metrics endpoint exposes actual process and HTTP instrumentation', async () => {
  process.env.PROMETHEUS_METRICS_TOKEN = 'metrics-endpoint-test-token';
  await request(app).get('/api/health').expect(200);
  await request(app).get('/metrics').expect(401);
  const response = await request(app).get('/metrics')
    .set('Authorization', `Bearer ${process.env.PROMETHEUS_METRICS_TOKEN}`).expect(200);
  assert.match(response.headers['content-type'], /text\/plain/);
  assert.match(response.text, /opspulse_process_cpu_user_seconds_total/);
  assert.match(response.text, /opspulse_process_resident_memory_bytes \d+/);
  assert.match(response.text, /opspulse_process_heap_used_bytes \d+/);
  assert.match(response.text, /opspulse_process_uptime_seconds [\d.]+/);
  assert.match(response.text, /opspulse_http_requests_total\{method="GET",route="\/api\/health",status="200"\} 1/);
  assert.match(response.text, /opspulse_http_request_duration_seconds_bucket/);
  assert.doesNotMatch(response.text, /route="\/metrics"/);
});

test('metrics endpoint rejects incorrect tokens and is disabled when no token is configured', async () => {
  process.env.PROMETHEUS_METRICS_TOKEN = 'a-test-only-metrics-token';
  await request(app).get('/metrics').expect(401);
  await request(app).get('/metrics').set('Authorization', 'Bearer wrong-token').expect(401);
  await request(app).get('/metrics').set('Authorization', `Bearer ${process.env.PROMETHEUS_METRICS_TOKEN}`).expect(200);

  const previousNodeEnv = process.env.NODE_ENV;
  delete process.env.PROMETHEUS_METRICS_TOKEN;
  process.env.NODE_ENV = 'production';
  try {
    await request(app).get('/metrics').expect(503);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    delete process.env.PROMETHEUS_METRICS_TOKEN;
  }
});
