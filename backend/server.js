const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config();

const { ZTF } = require('ztf-js');
const authRoutes = require('./routes/auth');
const roomRoutes = require('./routes/rooms');
const allocationRoutes = require('./routes/allocations');
const studentRoutes = require('./routes/students');
const { protect } = require('./middleware/auth');
const { hostIdentityAdapter } = require('./middleware/ztf');

const policies = JSON.parse(fs.readFileSync(path.join(__dirname, 'ztf-policies.json'), 'utf8')).policies;

const VALID_DEVICE_MODES = new Set(['off', 'monitor', 'step-up', 'require']);

function requiredSecret(name, value) {
  if (typeof value !== 'string' || value.length < 32 || /change[-_ ]?me|replace[-_ ]?with|example|placeholder/i.test(value)) {
    throw new Error(`${name} must be configured with at least 32 non-placeholder characters. Copy backend/.env.example to backend/.env and generate secrets.`);
  }
  return value;
}

function createZtf(options = {}) {
  const jwtSecret = requiredSecret('JWT_SECRET', options.jwtSecret ?? process.env.JWT_SECRET);
  const deviceMode = options.deviceMode ?? process.env.ZTF_DEVICE_MODE ?? 'monitor';
  if (!VALID_DEVICE_MODES.has(deviceMode)) {
    throw new Error(`Invalid ZTF_DEVICE_MODE "${deviceMode}". Must be one of: off, monitor, step-up, require.`);
  }

  const policyServiceUrl = options.policyServiceUrl ?? process.env.ZTF_PDS_URL;
  if (policyServiceUrl) {
    const serviceApiKey = requiredSecret('ZTF_SERVICE_KEY', options.serviceApiKey ?? process.env.ZTF_SERVICE_KEY);
    return new ZTF({
      jwtSecret,
      policyServiceUrl,
      serviceApiKey,
      security: {
        continuousVerification: true,
        sessionSecurity: true,
        deviceTrust: deviceMode,
      },
    });
  }

  const mfaKey = requiredSecret('ZTF_MFA_KEY', options.mfaKey ?? process.env.ZTF_MFA_KEY);
  const challengeKey = requiredSecret('ZTF_CHALLENGE_KEY', options.challengeKey ?? process.env.ZTF_CHALLENGE_KEY);
  const accountHashKey = requiredSecret('ZTF_ACCOUNT_HASH_KEY', options.accountHashKey ?? process.env.ZTF_ACCOUNT_HASH_KEY);

  return new ZTF({
    jwtSecret,
    mfaKey,
    challengeKey,
    accountHashKey,
    redisUrl: options.redisUrl ?? process.env.REDIS_URL,
    policies: options.policies ?? policies,
    security: {
      continuousVerification: true,
      sessionSecurity: true,
      // Start in monitor mode so existing users can sign in while device telemetry is collected.
      // Move to "step-up" or "require" after device enrollment and recovery flows are tested.
      deviceTrust: deviceMode,
    },
    sessions: {
      absoluteTimeoutSeconds: 60 * 60 * 24 * 7,
      idleTimeoutSeconds: 60 * 60 * 12,
    },
  });
}

function createApp(options = {}) {
  const ztf = options.ztf ?? createZtf(options);
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET;
  const app = express();
  app.locals.ztf = ztf;
  app.locals.jwtSecret = requiredSecret('JWT_SECRET', jwtSecret);

  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', true);
  else if (process.env.TRUST_PROXY && /^\d+$/.test(process.env.TRUST_PROXY)) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY));
  }

  const allowedOrigins = [
    'https://frontend-eight-kohl-20.vercel.app',
    ...(process.env.FRONTEND_URL ?? '').split(',').map((origin) => origin.trim()),
    ...(options.allowedOrigins ?? []),
  ].filter(Boolean);
  if (process.env.NODE_ENV !== 'production') {
    allowedOrigins.push(
      'http://localhost:5173',
      'http://localhost:5174',
      'http://localhost:3000',
      'http://localhost:5000',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
      'http://127.0.0.1:3000',
    );
  }

  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      const error = new Error('Origin is not allowed by CORS');
      error.status = 403;
      return callback(error);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-ZTF-Step-Up-Grant', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
  }));
  app.use(express.json({ limit: '1mb' }));

  // ZTF context must exist before login hooks, security routes, and route guards.
  // The facade's first middleware is its built-in JWT parser; the host owns JWT
  // verification, so mount only the second (PEP context) middleware here.
  const [, ztfPep] = ztf.middleware();
  app.use(ztfPep);

  // ZTF self-service endpoints use the same host JWT + MongoDB identity source.
  app.use('/ztf', protect, hostIdentityAdapter(), ztf.routes({
    cookie: { secure: process.env.NODE_ENV === 'production', sameSite: 'strict', httpOnly: true },
  }));

  app.use('/api/auth', authRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/allocations', allocationRoutes);
  app.use('/api/students', studentRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'online',
      message: 'Hostel Management System API is running smoothly',
      security: 'ZTF-JS enabled',
      timestamp: new Date().toISOString(),
    });
  });

  app.use((err, _req, res, _next) => {
    if (err.message === 'Origin is not allowed by CORS') {
      return res.status(403).json({ success: false, message: 'Origin is not allowed.' });
    }
    console.error('Unhandled error:', err.stack || err.message);
    return res.status(err.status || 500).json({
      success: false,
      message: process.env.NODE_ENV === 'production' ? 'Internal Server Error' : (err.message || 'Internal Server Error'),
    });
  });

  return app;
}

async function startServer() {
  const jwtSecret = requiredSecret('JWT_SECRET', process.env.JWT_SECRET);
  const ztf = createZtf({ jwtSecret });
  const app = createApp({ ztf, jwtSecret });
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) throw new Error('MONGODB_URI must be configured.');
  await mongoose.connect(mongoUri);
  if (typeof ztf.security?.store?.ready === 'function') {
    await ztf.security.store.ready();
  }
  const port = Number(process.env.PORT || 5000);
  const server = app.listen(port, () => {
    const mode = process.env.ZTF_PDS_URL ? `remote PDS (${process.env.ZTF_PDS_URL})` : 'embedded';
    console.log(`Hostel Management + ZTF-JS listening on port ${port}`);
    console.log(`ZTF mode: ${mode}`);
    console.log(`ZTF device mode: ${process.env.ZTF_DEVICE_MODE || 'monitor'}`);
  });

  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await ztf.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return { app, server, ztf };
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error('Startup failed:', error.message);
    process.exit(1);
  });
}

module.exports = { createApp, createZtf, startServer };
