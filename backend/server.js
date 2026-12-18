require('dotenv').config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const csrf = require('./src/middleware/csrf');
const { requireAuth } = require('./src/middleware/auth');
const { observeRequest, metricsEndpoint } = require('./src/middleware/metrics');
const connectDB = require('./src/config/db');
const serviceRoutes = require('./src/routes/serviceRoutes');
const incidentRoutes = require('./src/routes/incidentRoutes');
const authRoutes = require('./src/routes/authRoutes');
const { getDashboard } = require('./src/controllers/monitoringController');
const { startScheduler } = require('./src/services/scheduler');
const Service = require('./src/models/Service');
const HealthCheck = require('./src/models/HealthCheck');
const Incident = require('./src/models/Incident');

const app = express();
const port = process.env.PORT || 5000;

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((origin) => origin.trim());
app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)), credentials: true }));
app.use(express.json({ limit: '32kb' }));
app.use(cookieParser());
app.get('/metrics', metricsEndpoint);
app.use(observeRequest);
app.use(csrf);
app.use('/api/auth', authRoutes);
app.use('/api/services', requireAuth, serviceRoutes);
app.use('/api/incidents', requireAuth, incidentRoutes);
app.get('/api/dashboard', requireAuth, getDashboard);

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'OpsPulse backend is running',
  });
});

app.use((req, res) => res.status(404).json({ success: false, message: 'API route not found.' }));
app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ success: false, message: 'Request body must be valid JSON.' });
  }
  return res.status(error.status || 500).json({ success: false, message: error.status === 413 ? 'Request body is too large.' : 'An unexpected server error occurred.' });
});

const startServer = async () => {
  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 bytes.');
  }
  await connectDB();
  const User = require('./src/models/User');
  await Promise.all([Service.init(), HealthCheck.init(), Incident.init(), User.init()]);
  startScheduler();

  app.listen(port, () => {
    console.log(`OpsPulse backend is running on port ${port}`);
  });
};

if (require.main === module) {
  startServer().catch((error) => {
    console.error(`OpsPulse backend startup failed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { app, startServer };
