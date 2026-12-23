const jwt = require('jsonwebtoken');
const User = require('../models/User');

const protect = async (req, res, next) => {
  const authorization = req.headers.authorization;
  const match = typeof authorization === 'string'
    ? /^Bearer\s+(\S+)$/i.exec(authorization)
    : null;
  const token = match?.[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this resource. No token provided.',
    });
  }

  try {
    const decoded = jwt.verify(token, req.app.locals.jwtSecret, { algorithms: ['HS256'] });
    if (
      typeof decoded.id !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.jti !== 'string' ||
      typeof decoded.iat !== 'number' ||
      typeof decoded.exp !== 'number'
    ) {
      return res.status(401).json({ success: false, message: 'Session token is incomplete. Please sign in again.' });
    }

    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'The user belonging to this token no longer exists.' });
    }
    if (user.status && user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'This account is suspended or disabled.' });
    }

    req.user = user;
    req.ztfAuth = {
      sessionId: decoded.sid,
      tokenId: decoded.jti,
      issuedAt: decoded.iat,
      expiresAt: decoded.exp,
    };
    next();
  } catch (_error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
};

const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: `User role '${req.user ? req.user.role : 'guest'}' is not authorized to access this route.`,
    });
  }
  next();
};

module.exports = { protect, authorize };
