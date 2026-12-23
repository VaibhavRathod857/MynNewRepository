const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
const User = require('../models/User');
const { ztfProtected } = require('../middleware/ztf');
const { reportLoginSuccess, sendRateLimit } = require('ztf-js');

async function recordLoginFailureEvent(req, reason, allowed) {
  const ztf = req.app.locals.ztf;
  const safeReason = String(reason || '').replace(/[^A-Za-z0-9._:/-]/g, '').slice(0, 40);
  req.ztf?.client?.reportAuthFailure?.({ requestId: req.ztf.requestId, sourceIp: req.ip }).catch(() => undefined);
  await ztf.security.recordEvent({
    type: 'LOGIN_FAILED',
    ip: req.ip,
    detail: `scope=hostel-login allowed=${allowed} reason=${safeReason}`,
    requestId: req.ztf?.requestId,
  });
}

async function issueHostToken(req, user) {
  const ztf = req.app.locals.ztf;
  if (!ztf) throw new Error('ZTF-JS is not initialized');
  const ztfSession = await ztf.startSession(req, String(user._id));
  const tokenId = randomUUID();
  return jwt.sign(
    { id: String(user._id), sid: ztfSession.sessionId, jti: tokenId },
    req.app.locals.jwtSecret,
    { algorithm: 'HS256', expiresIn: '7d' }
  );
}

// Public registration always creates a student. Warden provisioning is a trusted
// operator/seed operation and must never be selected by a public request body.
router.post('/register', async (req, res) => {
  try {
    const { name, studentId, email, password, confirmPassword, course, year } = req.body ?? {};

    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields (name, email, password).',
      });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must contain at least 8 characters.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ success: false, message: 'Passwords do not match.' });
    }
    if (typeof studentId !== 'string' || !studentId.trim()) {
      return res.status(400).json({ success: false, message: 'Student ID is required for student registration.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const normalizedStudentId = studentId.trim();
    const existingStudentId = await User.findOne({ studentId: normalizedStudentId });
    if (existingStudentId) {
      return res.status(400).json({ success: false, message: 'Student ID is already registered.' });
    }
    const existingEmail = await User.findOne({ email: normalizedEmail });
    if (existingEmail) {
      return res.status(400).json({ success: false, message: 'Email address is already registered.' });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: 'student',
      studentId: normalizedStudentId,
      course: typeof course === 'string' ? course.trim() : '',
      year: typeof year === 'string' ? year.trim() : '',
    });

    const token = await issueHostToken(req, user);
    return res.status(201).json({
      success: true,
      message: 'Registration successful!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        studentId: user.studentId,
        course: user.course,
        year: user.year,
      },
    });
  } catch (error) {
    if (error?.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (error?.code === 11000) {
      return res.status(400).json({ success: false, message: 'Email address or Student ID is already registered.' });
    }
    console.error('Registration error:', error.message);
    return res.status(503).json({ success: false, message: 'Registration or security service is temporarily unavailable.' });
  }
});

router.post('/login', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = typeof req.body?.role === 'string' ? req.body.role.toLowerCase().trim() : '';

  if (!email || !password) {
    return res.status(400).json({ success: false, message: 'Please provide both email and password.' });
  }

  try {
    // Check and atomically count BEFORE password verification so locked-out accounts/IPs
    // cannot authenticate even with a correct password or exhaust bcrypt CPU.
    const ztf = req.app.locals.ztf;
    const verdict = await ztf.security.attemptCheck({
      scope: 'hostel-login',
      ip: req.ip ?? 'unknown',
      account: email.slice(0, 320),
    });
    if (!verdict.allowed) {
      await recordLoginFailureEvent(req, 'rate_limited', false);
      sendRateLimit(res, verdict);
      return;
    }
    if (verdict.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, verdict.delayMs));
    }

    const query = { email };
    if (role) query.role = role;
    const user = await User.findOne(query);

    if (!user || !(await user.comparePassword(password))) {
      await recordLoginFailureEvent(req, 'invalid_credentials', true);
      return res.status(401).json({ success: false, message: 'Invalid credentials or incorrect role selected.' });
    }

    if (user.status && user.status !== 'active') {
      await recordLoginFailureEvent(req, 'account_suspended', true);
      return res.status(403).json({ success: false, message: 'This account is suspended or disabled.' });
    }

    await reportLoginSuccess(req, {
      scope: 'hostel-login',
      account: email,
      userId: String(user._id),
      emitEvent: false, // startSession() emits LOGIN_SUCCEEDED with verified device linkage.
      client: ztf.security,
    });
    const token = await issueHostToken(req, user);

    return res.status(200).json({
      success: true,
      message: 'Login successful!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        studentId: user.studentId,
        course: user.course,
        year: user.year,
      },
    });
  } catch (error) {
    console.error('Login/security service error:', error.message);
    return res.status(503).json({ success: false, message: 'Authentication security service is temporarily unavailable.' });
  }
});

router.get('/me', ...ztfProtected('identity', 'read'), async (req, res) => {
  try {
    return res.status(200).json({ success: true, user: req.user });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to retrieve user profile.' });
  }
});

module.exports = router;
