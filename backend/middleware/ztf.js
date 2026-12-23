const { fromExpressUser, requireZtfAccess } = require('ztf-js');
const { protect } = require('./auth');

/**
 * Compose the host application's existing JWT/MongoDB authentication with ZTF-JS.
 * The original Mongoose document is restored after the ZTF decision so legacy
 * controllers and authorize() continue receiving the same req.user shape.
 */
function mapAuthState(user) {
  if (user.status === 'suspended' || user.status === 'disabled') return 'disabled';
  if (user.status === 'locked') return 'locked';
  if (user.status === 'revoked') return 'revoked';
  return 'authenticated';
}

function hostIdentityAdapter() {
  return fromExpressUser((user, req) => ({
    userId: String(user._id),
    roles: [String(user.role)],
    authState: mapAuthState(user),
    sessionId: req.ztfAuth?.sessionId,
    tokenId: req.ztfAuth?.tokenId,
    authenticatedAt: req.ztfAuth?.issuedAt,
    tokenExpiresAt: req.ztfAuth?.expiresAt,
    authMethod: 'host-jwt',
    attributes: { role: String(user.role) },
  }), { rejectMissing: true });
}

function ztfProtected(resource, action, options = {}) {
  const adaptIdentity = hostIdentityAdapter();
  const guard = requireZtfAccess({ resource, action, ...options });

  return [
    protect,
    (req, _res, next) => {
      req.hostUser = req.user;
      next();
    },
    adaptIdentity,
    guard,
    (req, _res, next) => {
      req.user = req.hostUser;
      delete req.hostUser;
      next();
    },
  ];
}

module.exports = { ztfProtected, hostIdentityAdapter };
