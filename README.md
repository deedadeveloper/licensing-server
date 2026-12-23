# Licensing Server

A small, readable license-key server, published for review and portfolio purposes.

Issue a key, verify it from another app, revoke it when needed, and see the whole flow without a big framework getting in the way. Built with plain Node.js and SQLite — no npm dependencies to install.

> **All rights reserved.** This source is public so the work can be reviewed. No license is granted to use, copy, modify, host, or distribute it without written permission from Derrick Smith.
>
> This is an early, local-first version of business software under active development.

## What it does

- Generates UUID license keys for a named client
- Optional expiry, from 1 to 3,650 days, or no expiry
- Verifies whether a key is active, expired, revoked, or unknown
- Revokes keys
- Lists issued keys in a small admin dashboard
- Stores data in a local SQLite database
- Protects admin actions with a server-side `ADMIN_TOKEN`
- Binds to localhost by default and refuses remote binding unless you explicitly allow it

## Requirements

- Node.js with the built-in `node:sqlite` module
  - Use a current Node.js release. If `node server.js` complains that `node:sqlite` cannot be found, update Node.js first.
- No `npm install` step. There are no package dependencies.

Check your Node version:

```bash
node --version
```

## Quick start

Clone the repo, enter it, set an admin token, and start the server:

```bash
git clone https://github.com/deedadeveloper/licensing-server.git
cd licensing-server
ADMIN_TOKEN='replace-this-with-a-long-random-secret' node server.js
```

Then open:

```text
http://127.0.0.1:3000
```

Paste the same admin token into the dashboard's **Admin Token** box and click **Save**. The dashboard keeps it in that browser tab's `sessionStorage`; closing the tab clears it.

Do not use the example token above for anything real. Generate a long random one, for example:

```bash
openssl rand -hex 32
```

Keep the real token out of git, screenshots, chat, and client-side code.

### Windows PowerShell

```powershell
$env:ADMIN_TOKEN = "replace-this-with-a-long-random-secret"
node server.js
```

### Termux

```bash
ADMIN_TOKEN='replace-this-with-a-long-random-secret' node server.js
```

Then open `http://127.0.0.1:3000` in the phone browser.

## Configuration

All configuration is through environment variables.

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_TOKEN` | unset | Required for listing, creating, and revoking licenses. If unset, those admin endpoints return `503` and stay disabled. |
| `HOST` | `127.0.0.1` | Address the server binds to. Loopback only unless `ALLOW_REMOTE=1` is also set. |
| `PORT` | `3000` | Port the server listens on. |
| `DB_PATH` | `./licensing.sqlite` | Where the SQLite database file lives. |
| `ALLOW_REMOTE` | unset | Set to `1` only when intentionally binding beyond loopback, behind a TLS reverse proxy. |

Example with a custom port and database location:

```bash
ADMIN_TOKEN='replace-this-with-a-long-random-secret' \
PORT=8080 \
DB_PATH="$HOME/licensing-data.sqlite" \
node server.js
```

## Using the dashboard

1. Start the server with `ADMIN_TOKEN` set.
2. Open `http://127.0.0.1:3000`.
3. Paste the token into **Admin Token** and click **Save**.
4. Enter a client name, optionally add a duration in days, and click **Issue Key**.
5. Copy the generated key.
6. Paste it into **Verify License Key** to test verification.
7. Use **Revoke** beside an active key when it should stop working.

Leaving duration blank creates a key that never expires.

## API

Admin endpoints require this header:

```text
x-admin-token: YOUR_ADMIN_TOKEN
```

The verify endpoint does not require the admin token, because client software needs a way to check its own key. It returns only validity and expiry information, not the client name or the full license list.

### Health check

```bash
curl http://127.0.0.1:3000/health
```

Example response:

```json
{
  "status": "healthy",
  "database": "native-sqlite"
}
```

### Create a license

`POST /licenses` and `POST /api/licenses` both work.

```bash
curl -X POST http://127.0.0.1:3000/licenses \
  -H 'Content-Type: application/json' \
  -H 'x-admin-token: YOUR_ADMIN_TOKEN' \
  -d '{"client_name":"Test Client","duration_days":30}'
```

Example response:

```json
{
  "key": "00000000-0000-4000-8000-000000000000",
  "client_name": "Test Client",
  "status": "active",
  "expires_at": "2027-01-21 12:00:00"
}
```

The key in a real response is randomly generated. The all-zero key above is only an example shape, not a usable key.

Fields:

| Field | Required | Rules |
| --- | --- | --- |
| `client_name` | Yes | Non-empty string, maximum 200 characters after trimming. |
| `duration_days` | No | Whole number from 1 to 3,650. Omit it, or send `null`, for no expiry. |

Request bodies are limited to 16 KB.

### List licenses

Admin only.

```bash
curl http://127.0.0.1:3000/api/licenses \
  -H 'x-admin-token: YOUR_ADMIN_TOKEN'
```

Returns licenses newest first, including key, client name, status, expiry, and creation time. Treat this response as sensitive: anyone with it has every license key.

### Verify a license

```bash
curl http://127.0.0.1:3000/verify/YOUR_LICENSE_KEY
```

Active key:

```json
{
  "valid": true,
  "expires_at": "2027-01-21 12:00:00"
}
```

`expires_at` is `null` for a key that never expires.

Unknown key returns HTTP `404`:

```json
{
  "valid": false,
  "error": "License not found"
}
```

Revoked and expired keys return `valid: false` with an explanatory error.

### Revoke a license

Admin only.

```bash
curl -X POST http://127.0.0.1:3000/revoke/YOUR_LICENSE_KEY \
  -H 'x-admin-token: YOUR_ADMIN_TOKEN'
```

Example response:

```json
{
  "success": true,
  "message": "License YOUR_LICENSE_KEY has been revoked"
}
```

Revoking is one-way in this version. There is no un-revoke endpoint; issue a new key instead.

### Error responses

| Status | Meaning |
| --- | --- |
| `400` | Bad URL, invalid JSON, missing/invalid `client_name`, invalid `duration_days`, or missing key. |
| `401` | Admin token missing or wrong. |
| `404` | Unknown route, unknown license on verify, or unknown license on revoke. |
| `413` | Request body larger than 16 KB. |
| `503` | `ADMIN_TOKEN` is not set on the server, so admin endpoints are disabled. |

## Test data and the database file

Running the server creates `licensing.sqlite` beside `server.js`, unless `DB_PATH` points somewhere else. That file contains the license keys and client names you create.

Important:

- Test keys are still keys. Do not commit the database.
- Keep `*.sqlite`, `.env`, and database backups in `.gitignore`.
- If you experiment with fake clients, use obviously fake names.
- To start completely fresh locally, stop the server and move or delete your local test database. Only do that when you are sure it contains no keys you need.
- Back up the database before relying on it for real users. Losing it means losing the record of issued keys.

## Security notes

This project already includes a few guardrails:

- Admin endpoints fail closed when `ADMIN_TOKEN` is unset.
- The token is compared in constant time.
- The server binds to `127.0.0.1` by default.
- Non-loopback binding is refused unless `ALLOW_REMOTE=1` is set.
- Request bodies are capped at 16 KB.
- Input is validated before insertion.
- Verify responses do not expose client names.
- The dashboard renders license data as text, not raw HTML.

You are still responsible for deployment safety:

1. **Use a long random `ADMIN_TOKEN`.** Never hard-code it in source, commit it, or ship it inside a client app.
2. **Do not expose plain HTTP to the internet.** If this runs beyond your own machine, put it behind HTTPS/TLS, normally through a reverse proxy.
3. **Only set `ALLOW_REMOTE=1` deliberately.** It exists to stop accidental public exposure, not as a routine setting.
4. **Protect the SQLite file.** It contains every issued key.
5. **Understand what verification proves.** A client that can be modified can also be taught to skip a license check. This server is a licensing checkpoint, not tamper-proof DRM.
6. **Add rate limiting and monitoring before public production use.** They are not built into this small local version.
7. **Rotate the token if it leaks.** Restart the server with a new `ADMIN_TOKEN`; existing license keys stay in the database.

## Project layout

```text
.
├── server.js          # HTTP server, API, SQLite access, admin-token checks
├── public/
│   └── index.html     # Admin dashboard
└── licensing.sqlite   # Created locally at runtime; do not commit
```

## Ideas to try

Planned directions:

- Add a product or plan field to each license.
- Add seat limits or device activations.
- Add an audit log for create, verify, and revoke events.
- Add search and pagination to the dashboard.
- Add expiry reminders.
- Connect verification to your own desktop, Android, or web app.
- Write tests around expiry and revoked-key behavior.

Feedback is welcome. Please do not submit real tokens, real client data, or a populated database in an issue.

## Roadmap

The next major version is planned as a Cloudflare Worker with D1 storage. That would make the service easier to deploy as a small hosted API, with the admin token stored as a platform secret and access controls in front of the dashboard.

Until then, this Node + SQLite version is the simple local edition: easy to inspect, easy to run, and easy to learn from.

## Status

Early and actively evolving. Expect the API and storage layout to change as the hosted version takes shape.

Feedback is welcome.

## License

Copyright (c) 2026 Derrick Smith. All rights reserved.

No license is granted to use, copy, modify, host, or distribute this software without written permission from the copyright holder. See [LICENSE](LICENSE).
