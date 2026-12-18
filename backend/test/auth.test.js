process.env.JWT_SECRET = 'test-only-secret-with-at-least-thirty-two-bytes-000000';
process.env.ADMIN_BOOTSTRAP_SECRET = 'test-only-bootstrap-secret-never-used-outside-tests';
process.env.NODE_ENV = 'test';
process.env.MONGOMS_VERSION ||= '7.0.14';
process.env.MONGOMS_DOWNLOAD_DIR ||= require('node:path').resolve(__dirname, '../.mongodb-binaries');

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { app } = require('../server');
app.set('trust proxy', 1);
const User = require('../src/models/User');
const BootstrapState = require('../src/models/BootstrapState');
const Service = require('../src/models/Service');
const HealthCheck = require('../src/models/HealthCheck');
const Incident = require('../src/models/Incident');

let mongo;
let testIp = 1;

test.before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { dbName: 'opspulse_auth_test' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([User.init(), BootstrapState.init(), Service.init(), HealthCheck.init(), Incident.init()]);
});

test.beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}), BootstrapState.deleteMany({}), Service.deleteMany({}),
    HealthCheck.deleteMany({}), Incident.deleteMany({}),
  ]);
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

async function csrfFor(client) {
  const response = await client.get('/api/auth/csrf').expect(200);
  return response.body.csrfToken;
}

async function signUp(client, email = 'viewer@example.test', extra = {}) {
  const csrf = await csrfFor(client);
  const response = await client.post('/api/auth/register')
    .set('X-Forwarded-For', `192.0.2.${testIp++}`)
    .set('X-CSRF-Token', csrf)
    .send({ email, password: 'a-safe-test-password-123', ...extra })
    .expect(201);
  return { csrf, response };
}

test('CSRF issuance and protected routes reject anonymous access', async () => {
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  assert.equal(typeof csrf, 'string');
  await request(app).get('/api/dashboard').expect(401);
  await request(app).get('/api/services').expect(401);
  await request(app).get('/api/incidents').expect(401);
  await client.post('/api/services').send({}).expect(403);
});

test('registration hashes passwords and ignores any self-assigned role', async () => {
  const client = request.agent(app);
  const { response, csrf } = await signUp(client, 'Viewer@example.test', { role: 'Admin' });
  assert.equal(response.body.data.role, 'Viewer');
  assert.equal(response.body.data.email, 'viewer@example.test');
  const user = await User.findOne({ email: 'viewer@example.test' }).select('+passwordHash');
  assert.ok(user.passwordHash.startsWith('$2'));
  assert.notEqual(user.passwordHash, 'a-safe-test-password-123');
  const sessionCookie = response.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_session='));
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /SameSite=Strict/i);
  assert.match(sessionCookie, /Max-Age=900/i);
  assert.match(sessionCookie, /Path=\//i);
  await client.get('/api/auth/me').expect(200);
  await client.post('/api/auth/register').send({ email: 'x@example.test', password: 'short' }).expect(403);
  await client.post('/api/auth/register').set('X-CSRF-Token', csrf)
    .send({ email: 'x@example.test', password: 'short' }).expect(400);
  await client.post('/api/auth/register').set('X-CSRF-Token', csrf)
    .send({ email: 'x@example.test', password: '😀'.repeat(19) }).expect(400);
});

test('login accepts valid credentials and rejects invalid credentials', async () => {
  const creator = request.agent(app);
  await signUp(creator);
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  const result = await client.post('/api/auth/login').set('X-CSRF-Token', csrf)
    .send({ email: 'viewer@example.test', password: 'a-safe-test-password-123' }).expect(200);
  assert.equal(result.body.data.role, 'Viewer');
  const sessionCookie = result.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_session='));
  assert.match(sessionCookie, /HttpOnly/i);
  await client.get('/api/auth/me').expect(200); // The cookie survives a fresh authenticated request.

  const badClient = request.agent(app);
  const badCsrf = await csrfFor(badClient);
  await badClient.post('/api/auth/login').set('X-CSRF-Token', badCsrf)
    .send({ email: 'viewer@example.test', password: 'incorrect-password-123' }).expect(401);
});

test('expired JWTs are rejected', async () => {
  const user = await User.create({ email: 'expired@example.test', passwordHash: 'unused-test-hash', role: 'Viewer' });
  const expired = jwt.sign({ sub: user.id, ver: 0 }, process.env.JWT_SECRET, {
    algorithm: 'HS256', expiresIn: -1, issuer: 'opspulse',
  });
  await request(app).get('/api/auth/me').set('Cookie', `opspulse_session=${expired}`).expect(401);
});

test('logout invalidates a previously issued JWT', async () => {
  const client = request.agent(app);
  const { csrf, response } = await signUp(client);
  const oldSession = response.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_session=')).split(';')[0];
  const logout = await client.post('/api/auth/logout').set('X-CSRF-Token', csrf).expect(200);
  const clearedCookie = logout.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_session='));
  assert.match(clearedCookie, /Expires=Thu, 01 Jan 1970/i);
  assert.match(clearedCookie, /HttpOnly/i);
  await request(app).get('/api/auth/me').set('Cookie', oldSession).expect(401);
});

test('production cookies are secure and cross-site compatible', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const csrfResponse = await request(app).get('/api/auth/csrf').expect(200);
    const csrf = csrfResponse.body.csrfToken;
    const result = await request(app).post('/api/auth/register')
      .set('Cookie', `opspulse_csrf=${csrf}`).set('X-CSRF-Token', csrf)
      .send({ email: 'production-cookie@example.test', password: 'a-safe-test-password-123' }).expect(201);
    const sessionCookie = result.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_session='));
    const csrfCookie = csrfResponse.headers['set-cookie'].find((cookie) => cookie.startsWith('opspulse_csrf='));
    assert.match(sessionCookie, /Secure/i);
    assert.match(sessionCookie, /SameSite=None/i);
    assert.match(sessionCookie, /HttpOnly/i);
    assert.match(csrfCookie, /Secure/i);
    assert.match(csrfCookie, /SameSite=None/i);
    const sessionValue = sessionCookie.split(';')[0];
    await request(app).get('/api/auth/me').set('Cookie', sessionValue).expect(200);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
});

test('Admin bootstrap is secret-gated and one-time', async () => {
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  await client.post('/api/auth/bootstrap-admin').set('X-CSRF-Token', csrf)
    .set('X-Admin-Bootstrap-Secret', 'wrong-secret')
    .send({ email: 'admin@example.test', password: 'a-safe-admin-password-123' }).expect(403);
  await client.post('/api/auth/bootstrap-admin').set('X-CSRF-Token', csrf)
    .set('X-Admin-Bootstrap-Secret', process.env.ADMIN_BOOTSTRAP_SECRET)
    .send({ email: 'admin@example.test', password: 'a-safe-admin-password-123' }).expect(201);
  assert.equal((await User.findOne({ email: 'admin@example.test' })).role, 'Admin');
  await client.post('/api/auth/bootstrap-admin').set('X-CSRF-Token', csrf)
    .set('X-Admin-Bootstrap-Secret', process.env.ADMIN_BOOTSTRAP_SECRET)
    .send({ email: 'second-admin@example.test', password: 'a-safe-admin-password-123' }).expect(409);
});

test('Viewers can read monitoring data and create services, but cannot perform Admin actions', async () => {
  const client = request.agent(app);
  const { csrf } = await signUp(client);
  const service = await Service.create({ name: 'Test service', url: 'https://example.test' });
  const incident = await Incident.create({ serviceId: service._id });
  await client.get('/api/dashboard').expect(200);
  await client.get('/api/services').expect(200);
  await client.get('/api/incidents').expect(200);
  // Creation is open to any signed-in user; this invalid payload passes role authorization
  // and is rejected by normal service validation instead.
  await client.post('/api/services').set('X-CSRF-Token', csrf).send({}).expect(400);
  await client.post(`/api/services/${service.id}/check`).set('X-CSRF-Token', csrf).expect(403);
  await client.patch(`/api/incidents/${incident.id}/acknowledge`).set('X-CSRF-Token', csrf).expect(403);
});

test('Admins can acknowledge incidents and pass service mutation authorization', async () => {
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  await client.post('/api/auth/bootstrap-admin').set('X-CSRF-Token', csrf)
    .set('X-Admin-Bootstrap-Secret', process.env.ADMIN_BOOTSTRAP_SECRET)
    .send({ email: 'admin@example.test', password: 'a-safe-admin-password-123' }).expect(201);
  const service = await Service.create({ name: 'Test service', url: 'https://example.test' });
  const incident = await Incident.create({ serviceId: service._id });
  await client.get('/api/dashboard').expect(200);
  await client.post('/api/services').set('X-CSRF-Token', csrf).send({}).expect(400);
  await client.patch(`/api/incidents/${incident.id}/acknowledge`).set('X-CSRF-Token', csrf).expect(200);
});

test('login rate limit returns 429 after ten failures', async () => {
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await client.post('/api/auth/login').set('X-Forwarded-For', '203.0.113.77').set('X-CSRF-Token', csrf)
      .send({ email: 'missing@example.test', password: 'a-safe-test-password-123' }).expect(401);
  }
  await client.post('/api/auth/login').set('X-Forwarded-For', '203.0.113.77').set('X-CSRF-Token', csrf)
    .send({ email: 'missing@example.test', password: 'a-safe-test-password-123' }).expect(429);
});

test('registration rate limit returns 429 after five attempts', async () => {
  const client = request.agent(app);
  const csrf = await csrfFor(client);
  const ip = '198.51.100.45';
  await client.post('/api/auth/register').set('X-Forwarded-For', ip).set('X-CSRF-Token', csrf)
    .send({ email: 'rate@example.test', password: 'a-safe-test-password-123' }).expect(201);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await client.post('/api/auth/register').set('X-Forwarded-For', ip).set('X-CSRF-Token', csrf)
      .send({ email: 'rate@example.test', password: 'a-safe-test-password-123' }).expect(409);
  }
  await client.post('/api/auth/register').set('X-Forwarded-For', ip).set('X-CSRF-Token', csrf)
    .send({ email: 'rate@example.test', password: 'a-safe-test-password-123' }).expect(429);
});
