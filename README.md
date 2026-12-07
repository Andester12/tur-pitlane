# TUR Pitlane

A team app for Formula Student workshops, built for **Team TUR**. It's an installable web app (PWA) for Android, iPhone and laptops, and it runs entirely on free plans.

- **Workshop status:** anyone can unlock or lock the workshop; everyone is notified and every change is logged.
- **Attendance:** one-tap "Mark Present" with a location check (verified again by the server rules), synced to a Google Sheet.
- **Task Manager:** multi-domain / interdomain tasks with acknowledgements, assignees, priority (incl. Safety Critical), dependencies, swipe to complete or flag for review.
- **Build tracker:** a car that fills up as tasks are completed, with progress rings per domain.
- **Targeted notifications** plus an in-app 🔔 feed.
- **BOM & procurement**, **vendor contacts**, a **technical-inspection checklist** and a one-tap **WhatsApp daily report**.
- **Roles:** Owner, Admin, Team Captain, Domain Lead and Member, enforced by Firestore security rules.

| Part | Service |
|---|---|
| App hosting, Google sign-in, database | Firebase (Spark free plan) |
| Push notifications, daily cleanup, Sheet sync | Cloudflare Worker (free plan), in `worker/` |

## Project layout

```
src/                       React app (Vite)
  components/              pages and UI
  lib/                     tasks, notifications, roles, location, dates
  data/                    TI checklist (example committed, your own kept local)
  config.js                Firebase web config, domains
public/                    manifest, service worker (sw.js), icons
firestore.rules.template   security rules (the real enforcement); `npm run rules` fills in the owner
worker/                    Cloudflare Worker: notifications, cleanup, attendance Sheet sync
```

## What is and isn't in this repo

| Item | In the repo? | Where it lives |
|---|---|---|
| Firebase web config, Web Push public key (`src/config.js`) | Yes. Public by design; the security rules protect the data. | `src/config.js` |
| Owner email, Worker URL | No | `.env.local` (git-ignored; copy `.env.example`) |
| `firestore.rules` | No (generated) | Built from `firestore.rules.template` by `npm run rules` |
| Your team's TI checklist | No | `src/data/tiChecklist.local.js` (git-ignored) |
| Firebase service-account key, Sheet ID, owner email (Worker) | **Never** | Cloudflare Worker secrets (`wrangler secret put`) |

If the service-account key ever leaks: in **Firebase console → Project settings → Service accounts**, open
**Manage service account permissions**, delete the old key and create a new one, then upload it again with
`npx wrangler secret put SERVICE_ACCOUNT`.

## Using it for your own team

1. Create a Firebase project (Spark plan): enable **Authentication → Google**, create a **Firestore** database, register a
   **Web app**, and generate a **Web Push certificate** under Cloud Messaging.
2. Put your Firebase web config and Web Push key in `src/config.js`, your project id in `.firebaserc`, and your
   domains in `src/config.js` and `firestore.rules.template`.
3. In `worker/wrangler.toml`, set `PROJECT_ID`, `ALLOWED_ORIGINS` and `APP_URL` for your project.
4. Copy `.env.example` to `.env.local` and set `VITE_OWNER_EMAIL` (your Google account; it becomes the owner).
5. Optional: copy `src/data/tiChecklist.example.js` to `src/data/tiChecklist.local.js` and fill in your event's checks.

## Setup and deploy

```
npm install
npx firebase login
npx wrangler login
```

1. **Deploy the Worker** (prints its URL, e.g. `https://<name>.<subdomain>.workers.dev`):
   ```
   cd worker
   npx wrangler deploy
   ```
2. **Give the Worker its secrets.** The key goes straight to Cloudflare and is never stored in this folder:
   ```
   Get-Content "<path-to-your-service-account-key>.json" -Raw | npx wrangler secret put SERVICE_ACCOUNT
   npx wrangler secret put OWNER_EMAIL
   cd ..
   ```
3. Put the Worker URL from step 1 in `.env.local` as `VITE_WORKER_URL`.
4. **Deploy the app and security rules:**
   ```
   npm run deploy
   ```
5. **Let Google sign-in work on iPhone.** In Google Cloud Console → **APIs & Services → Credentials → Web client
   (auto created by Google Service)**, add `https://<your-project>.web.app/__/auth/handler` to **Authorized redirect URIs**.
6. **First run:** sign in with the owner account, then **Admin → Workshop location** (drop the pin) and **Profile → Turn on notifications**.

### Attendance Google Sheet (optional)

The Worker writes attendance into a Google Sheet: one tab per month, a row per member and a column per workshop day.
It updates on every check-in or admin edit, plus once a day.

1. Create a Google Sheet; its ID is the part of the URL between `/d/` and `/edit`.
2. Share it as **Editor** with your service-account email (Firebase console → Project settings → Service accounts).
3. Enable the **Google Sheets API** for your Google Cloud project.
4. In `worker/`, run `npx wrangler secret put SHEET_ID` (paste the ID).

## Updating later

- App changes: `npm run deploy`
- Worker changes: `cd worker`, then `npx wrangler deploy`
- Local development: `npm run dev`, then open http://localhost:5173

## How it works

**Notifications.** Devices register with the Worker, which subscribes them to FCM topics `workshop` (everyone),
`domain-<Domain>` and `user-<uid>`, and records them in the Worker-only `devices` collection.
Workshop changes go to everyone; Interdomain, High and Safety Critical tasks to the tagged domains; assigned tasks to the assignees.
Every push is also written to `feed`, which the 🔔 bell shows (last 30 days). Removing a member unsubscribes their devices.

**TI checklist.** Results live in Firestore `ti/{itemId}`, so don't renumber items once your team starts marking them.
Any checklist derived from an official inspection sheet is a convenience copy; the official sheet is the source of truth.

**Rules at a glance**
- Only the owner starts as admin. Every role except Member has admin powers; the owner can't be demoted or removed.
- Removed members can't rejoin until an admin approves their request.
- Anyone can open or close the workshop; every change is logged (kept 30 days).
- Anyone can add, complete or flag tasks; the creator or an admin-level role can edit them; only admin-level roles can delete unfinished tasks.
  Completed tasks leave the list after 7 days but are kept for the build tracker.
- Attendance is once per day and only within the radius an admin sets; only admin-level roles see team attendance.

## License

[MIT](LICENSE)
