# Hostel Management + ZTF-JS Integration

This is an isolated integration copy of the Hostel Management application. The original frontend and backend business logic are retained, while the backend is upgraded to Express 5 and protected by the local ZTF-JS workspace package. Existing JWTs issued before this integration do not contain the required ZTF `sid`/`jti` claims; users must sign in again to receive a new session-bound token.

## What is integrated

- Existing MongoDB `User` records and bcrypt password verification remain host-owned.
- Existing host JWTs now include a ZTF-managed `sid` and unique `jti`.
- `fromExpressUser()` maps the MongoDB user ID and `student` / `warden` role into ZTF's verified identity.
- ZTF policy enforcement is added to every existing protected route.
- Existing `authorize()` checks remain as defense-in-depth, and the original Mongoose `req.user` is restored before existing controllers run.
- Login success/failure events and brute-force attempt checks use ZTF hooks.
- Warden allocation cancellation requires a single-use step-up grant.
- ZTF's device/session/MFA/step-up self-service routes are mounted under `/ztf`.
- Public registration always creates a student. Warden accounts must be provisioned by a trusted operator.
- The room detail endpoint no longer returns resident personal information to student accounts.
- CORS rejects unlisted browser origins; JWT fallback secrets were removed.

## Workspace install

Run these commands from the **ZTF-JS repository root** (the directory containing the root `package.json`):

```bash
npm install
npm run build:libs
npm --workspace hostel-management-backend run check
```

The backend is a workspace package so it resolves the local, unpublished `ztf-js` package without publishing anything to npm.

## Local configuration

```bash
cd integrations/hostel-management/backend
cp .env.example .env
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp` if needed.

Generate four independent secrets (run the command four times and use a different result each time):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Set `JWT_SECRET`, `ZTF_MFA_KEY`, `ZTF_CHALLENGE_KEY`, and `ZTF_ACCOUNT_HASH_KEY` in `backend/.env`. Configure `MONGODB_URI` to a **disposable local test database**. Leave `REDIS_URL` blank for a single-process local smoke test; configure Redis before multi-process or persistent testing.

## Run

Start MongoDB locally, then from the ZTF-JS repository root:

```bash
npm --workspace hostel-management-backend run dev
```

In another terminal:

```bash
cd integrations/hostel-management/frontend
cp .env.example .env
```

Set `VITE_API_URL=http://localhost:5000` in `frontend/.env`, then run:

```bash
npm install
npm run dev
```

Open the Vite URL printed in the terminal. The API health check is `http://localhost:5000/api/health`.

## Seed data warning

The seed script deletes existing allocation, room, and user collections. It now refuses to run unless:

- `NODE_ENV` is not `production`;
- `ALLOW_DESTRUCTIVE_SEED=true`;
- `MONGODB_URI` points to localhost/127.0.0.1; and
- `SEED_WARDEN_PASSWORD` and `SEED_STUDENT_PASSWORD` are set to unique values of at least 12 characters.

Only use it against a disposable local database. Never run it against your real hostel database.

## Security policy map

| Application route | ZTF resource/action | Intended role |
|---|---|---|
| `GET /api/auth/me` | `identity:read` | Student, warden |
| `GET /api/students` | `students:list` | Warden |
| `GET /api/rooms` | `rooms:list` | Student, warden |
| `GET /api/rooms/available` | `rooms:available` | Student, warden |
| `GET /api/rooms/:id` | `rooms:read` | Student, warden |
| `GET /api/rooms/stats` | `rooms:stats` | Warden |
| `POST /api/rooms` | `rooms:create` | Warden |
| `DELETE /api/rooms/:id` | `rooms:delete` | Warden |
| `POST /api/allocations/book/:roomId` | `allocations:book` | Student |
| `GET /api/allocations/my` | `allocations:read-own` | Student, owner-bound |
| `GET /api/allocations` | `allocations:list` | Warden |
| `GET /api/allocations/room/:roomId` | `allocations:read-room` | Warden |
| `PUT /api/allocations/cancel/:id` | `allocations:cancel` | Warden + step-up grant |

The original role middleware remains in place. ZTF is an additional policy decision layer, not a replacement for host authentication or business validation.

## ZTF security endpoints

The existing host JWT is required for `/ztf` routes. Available endpoints include session/device management, MFA enrollment/verification, logout, and step-up challenge creation/verification. See `docs/STEP_UP.md` and `docs/SECURITY_FEATURES.md` in the ZTF-JS repository.

Allocation cancellation is intentionally protected by a single-use `X-ZTF-Step-Up-Grant`. A warden must complete the configured step-up challenge flow before this operation is allowed. The current React UI has not been modified to add the challenge wizard; use the ZTF security endpoints or add the UI flow before expecting the cancel button to complete.

## Tests

From the ZTF-JS repository root:

```bash
npm --workspace hostel-management-backend test
```

The integration tests cover Express 5 startup behavior, public health, missing-token rejection across the protected route inventory, CORS rejection, ZTF session-bearing JWT claims, role policy enforcement, and preservation of the host user object. They use synthetic users and stubbed model queries; they do not replace a live MongoDB end-to-end test.

## Important limitations

- The local default ZTF security store is in-memory if `REDIS_URL` is blank. Sessions/devices/rate limits are lost on restart and are not shared across replicas.
- Device mode defaults to `monitor` so existing users can sign in during the first integration test. Change to `step-up` or `require` only after device enrollment/recovery has been tested.
- The ZTF dashboard is not embedded into the Hostel frontend. The security engine and APIs are integrated; the optional admin dashboard can be connected to a separately configured PDS in a later step.
- This is a local integration test copy, not a production deployment or an independent penetration-test result.
