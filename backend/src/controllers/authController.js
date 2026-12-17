const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const BootstrapState = require('../models/BootstrapState');
const { issueSession, clearSession } = require('../middleware/auth');

const publicUser = (user) => ({ id: user.id, email: user.email, role: user.role });
const validEmail = (email) => typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
const validPassword = (password) => typeof password === 'string' && password.length >= 12 && Buffer.byteLength(password, 'utf8') <= 72;
const normalizeEmail = (email) => email.trim().toLowerCase();

async function register(req, res) {
  const { email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) return res.status(400).json({ success: false, message: 'Provide a valid email and a password of at least 12 characters and at most 72 UTF-8 bytes.' });
  try {
    const user = await User.create({ email: normalizeEmail(email), passwordHash: await bcrypt.hash(password, 12), role: 'Viewer' });
    issueSession(res, user);
    return res.status(201).json({ success: true, data: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'An account with that email already exists.' });
    return res.status(500).json({ success: false, message: 'Account registration failed.' });
  }
}

async function login(req, res) {
  const { email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) return res.status(400).json({ success: false, message: 'Email or password is invalid.' });
  const user = await User.findOne({ email: normalizeEmail(email) }).select('+passwordHash +tokenVersion');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ success: false, message: 'Email or password is incorrect.' });
  issueSession(res, user);
  return res.json({ success: true, data: publicUser(user) });
}

async function me(req, res) { return res.json({ success: true, data: publicUser(req.user) }); }

async function logout(req, res) {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  clearSession(res);
  return res.json({ success: true, message: 'You have been logged out.' });
}

async function bootstrapAdmin(req, res) {
  const configured = process.env.ADMIN_BOOTSTRAP_SECRET;
  const submitted = req.get('x-admin-bootstrap-secret') || '';
  if (!configured || Buffer.byteLength(configured) !== Buffer.byteLength(submitted) || !crypto.timingSafeEqual(Buffer.from(configured), Buffer.from(submitted))) {
    return res.status(403).json({ success: false, message: 'Admin bootstrap is not enabled or the setup secret is invalid.' });
  }
  const { email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) return res.status(400).json({ success: false, message: 'Provide a valid email and a password of at least 12 characters and at most 72 UTF-8 bytes.' });
  try {
    if (await User.exists({ role: 'Admin' })) return res.status(409).json({ success: false, message: 'An administrator already exists; bootstrap is closed.' });
    try {
      await BootstrapState.create({ _id: 'admin-bootstrap', completed: true });
    } catch (lockError) {
      if (lockError.code === 11000) return res.status(409).json({ success: false, message: 'Admin bootstrap has already been used.' });
      throw lockError;
    }
    const user = await User.create({ email: normalizeEmail(email), passwordHash: await bcrypt.hash(password, 12), role: 'Admin' });
    issueSession(res, user);
    return res.status(201).json({ success: true, data: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'An account with that email already exists.' });
    return res.status(500).json({ success: false, message: 'Admin bootstrap failed.' });
  }
}

module.exports = { register, login, me, logout, bootstrapAdmin };
