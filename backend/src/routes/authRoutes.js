const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { register, login, me, logout, bootstrapAdmin } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { success: false, message: 'Too many login attempts. Try again later.' } });
const registerLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { success: false, message: 'Too many registration attempts. Try again later.' } });
const bootstrapLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, message: { success: false, message: 'Too many bootstrap attempts. Try again later.' } });
router.post('/register', registerLimit, register);
router.post('/login', loginLimit, login);
router.post('/bootstrap-admin', bootstrapLimit, bootstrapAdmin);
router.get('/me', requireAuth, me);
router.post('/logout', requireAuth, logout);
module.exports = router;
