const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const User = require('../models/User');
const Room = require('../models/Room');
const { createApp, createZtf } = require('../server');

const JWT_SECRET = 'test-only-hostel-jwt-secret-0123456789abcdef';
const TEST_KEYS = {
  jwtSecret: JWT_SECRET,
  mfaKey: 'test-only-hostel-mfa-secret-0123456789abcdef',
  challengeKey: 'test-only-hostel-challenge-secret-0123456789abcdef',
  accountHashKey: 'test-only-hostel-account-hash-secret-0123456789',
  deviceMode: 'monitor',
};

function makeUser(id, role = 'student') {
  return {
    _id: id,
    id,
    name: 'Synthetic Test User',
    email: `${role}@example.test`,
    role,
    studentId: role === 'student' ? 'TEST-001' : undefined,
    select: async function () { return this; },
  };
}

async function makeToken(ztf, user) {
  const session = await ztf.startSession({ ip: '127.0.0.1', headers: { 'user-agent': 'Hostel-ZTF-Test/1.0' } }, user._id);
  return jwt.sign({ id: user._id, sid: session.sessionId, jti: `test-${user._id}` }, JWT_SECRET, {
    algorithm: 'HS256', expiresIn: '5m',
  });
}

test('Express 5 app health endpoint and route authentication smoke tests', async (t) => {
  const ztf = createZtf(TEST_KEYS);
  const app = createApp({ ztf, jwtSecret: JWT_SECRET, allowedOrigins: ['http://localhost:5173'] });

  await t.test('health endpoint remains public', async () => {
    const response = await request(app).get('/api/health').expect(200);
    assert.equal(response.body.status, 'online');
    assert.equal(response.body.security, 'ZTF-JS enabled');
  });

  const protectedRoutes = [
    ['get', '/api/auth/me'],
    ['get', '/api/students'],
    ['post', '/api/rooms'],
    ['get', '/api/rooms'],
    ['get', '/api/rooms/available'],
    ['get', '/api/rooms/stats'],
    ['get', '/api/rooms/507f1f77bcf86cd799439011'],
    ['delete', '/api/rooms/507f1f77bcf86cd799439011'],
    ['post', '/api/allocations/book/507f1f77bcf86cd799439011'],
    ['get', '/api/allocations/my'],
    ['get', '/api/allocations'],
    ['get', '/api/allocations/room/507f1f77bcf86cd799439011'],
    ['put', '/api/allocations/cancel/507f1f77bcf86cd799439011'],
  ];

  await t.test('every private application route rejects missing credentials', async () => {
    for (const [method, route] of protectedRoutes) {
      await request(app)[method](route).expect(401);
    }
  });

  await t.test('unlisted browser origins are rejected', async () => {
    await request(app)
      .options('/api/health')
      .set('Origin', 'https://untrusted.invalid')
      .set('Access-Control-Request-Method', 'GET')
      .expect(403);
  });

  await ztf.close();
});

test('ZTF identity mapping preserves the original host user for existing controllers', async (t) => {
  const ztf = createZtf(TEST_KEYS);
  const app = createApp({ ztf, jwtSecret: JWT_SECRET });
  const originalFindById = User.findById;
  const originalRoomFind = Room.find;
  const originalRoomFindById = Room.findById;
  const student = makeUser('student-test-001', 'student');
  const token = await makeToken(ztf, student);

  User.findById = () => ({ select: async () => student });
  Room.find = () => ({ sort: async () => [] });
  Room.findById = async () => ({ _id: '507f1f77bcf86cd799439011', roomNumber: 'TEST-1' });

  try {
    await t.test('a student with a valid ZTF session can access the room inventory', async () => {
      const response = await request(app)
        .get('/api/rooms')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      assert.equal(response.body.success, true);
      assert.deepEqual(response.body.rooms, []);
    });

    await t.test('a student is denied the warden-only student directory by ZTF policy', async () => {
      await request(app)
        .get('/api/students')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    await t.test('student room detail does not disclose resident records', async () => {
      const response = await request(app)
        .get('/api/rooms/507f1f77bcf86cd799439011')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      assert.equal(response.body.room.roomNumber, 'TEST-1');
      assert.equal(Object.hasOwn(response.body, 'residents'), false);
    });
  } finally {
    User.findById = originalFindById;
    Room.find = originalRoomFind;
    Room.findById = originalRoomFindById;
    await ztf.close();
  }
});

test('warden cancellation is gated by a single-use step-up grant', async () => {
  const ztf = createZtf(TEST_KEYS);
  const app = createApp({ ztf, jwtSecret: JWT_SECRET });
  const originalFindById = User.findById;
  const warden = makeUser('warden-test-001', 'warden');
  const token = await makeToken(ztf, warden);
  User.findById = () => ({ select: async () => warden });

  try {
    const response = await request(app)
      .put('/api/allocations/cancel/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    assert.equal(response.body.error.code, 'ZTF_STEP_UP_REQUIRED');
  } finally {
    User.findById = originalFindById;
    await ztf.close();
  }
});

test('login issues a JWT carrying ZTF session claims and ignores public warden role requests', async () => {
  const ztf = createZtf(TEST_KEYS);
  const app = createApp({ ztf, jwtSecret: JWT_SECRET });
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  const student = makeUser('new-student-test', 'student');
  student.comparePassword = async () => true;
  User.findOne = async () => null;
  User.create = async (data) => ({ ...student, ...data, _id: student._id });

  try {
    const registration = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Synthetic Student',
        studentId: 'SYN-100',
        email: 'synthetic@example.test',
        password: 'synthetic-password-123',
        confirmPassword: 'synthetic-password-123',
        role: 'warden',
      })
      .expect(201);

    assert.equal(registration.body.user.role, 'student');
    const decoded = jwt.verify(registration.body.token, JWT_SECRET, { algorithms: ['HS256'] });
    assert.equal(typeof decoded.sid, 'string');
    assert.equal(typeof decoded.jti, 'string');
    assert.equal(typeof decoded.exp, 'number');

    User.findOne = async () => student;
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: student.email, password: 'synthetic-password-123', role: 'student' })
      .expect(200);
    const loginClaims = jwt.verify(login.body.token, JWT_SECRET, { algorithms: ['HS256'] });
    assert.equal(typeof loginClaims.sid, 'string');
    assert.equal(login.body.user.role, 'student');
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
    await ztf.close();
  }
});

test('security hardening: lockout blocks valid password, suspended users denied, expired/invalid JWTs rejected, and invalid ObjectIds return 400', async (t) => {
  const ztf = createZtf(TEST_KEYS);
  const app = createApp({ ztf, jwtSecret: JWT_SECRET });
  const originalFindOne = User.findOne;
  const originalFindById = User.findById;

  try {
    await t.test('startup rejects placeholder secrets and invalid device mode', () => {
      assert.throws(() => createZtf({ ...TEST_KEYS, jwtSecret: 'replace-with-a-placeholder-secret-0123456789' }), /non-placeholder/);
      assert.throws(() => createZtf({ ...TEST_KEYS, deviceMode: 'invalid-mode' }), /Invalid ZTF_DEVICE_MODE/);
    });

    await t.test('expired, wrong-secret, and incomplete JWTs return 401', async () => {
      const expired = jwt.sign({ id: 'u1', sid: '11111111-1111-1111-1111-111111111111', jti: 'j1' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: -5 });
      await request(app).get('/api/rooms').set('Authorization', `Bearer ${expired}`).expect(401);
      const badSig = jwt.sign({ id: 'u1', sid: '11111111-1111-1111-1111-111111111111', jti: 'j2' }, 'wrong-secret-0123456789abcdef0123456789', { algorithm: 'HS256', expiresIn: '5m' });
      await request(app).get('/api/rooms').set('Authorization', `Bearer ${badSig}`).expect(401);
      const noSid = jwt.sign({ id: 'u1', jti: 'j3' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
      await request(app).get('/api/rooms').set('Authorization', `Bearer ${noSid}`).expect(401);
    });

    await t.test('invalid ObjectId returns 400 instead of 500', async () => {
      const student = makeUser('objid-student-01', 'student');
      User.findById = () => ({ select: async () => student });
      const tok = await makeToken(ztf, student);
      await request(app).get('/api/rooms/not-a-valid-objectid').set('Authorization', `Bearer ${tok}`).expect(400);
    });

    await t.test('suspended user is rejected at login and on protected routes', async () => {
      const suspended = { ...makeUser('susp-001', 'student'), status: 'suspended', comparePassword: async () => true };
      User.findOne = async () => suspended;
      User.findById = () => ({ select: async () => suspended });
      await request(app).post('/api/auth/login').send({ email: suspended.email, password: 'valid-password' }).expect(403);
      const token = await makeToken(ztf, suspended);
      await request(app).get('/api/rooms').set('Authorization', `Bearer ${token}`).expect(403);
    });

    await t.test('brute-force lockout blocks even valid credentials with 429 and Retry-After', async () => {
      const target = { ...makeUser('bf-user-001', 'student'), email: 'bf@example.test', status: 'active' };
      target.comparePassword = async (pw) => pw === 'correct-password';
      User.findOne = async () => target;
      for (let i = 0; i < 5; i++) {
        await request(app).post('/api/auth/login').send({ email: target.email, password: 'wrong' }).expect(401);
      }
      const res = await request(app).post('/api/auth/login').send({ email: target.email, password: 'correct-password' }).expect(429);
      assert.ok(Number(res.headers['retry-after']) > 0);
    });
  } finally {
    User.findOne = originalFindOne;
    User.findById = originalFindById;
    await ztf.close();
  }
});
