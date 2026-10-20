# TUR Pitlane

Team app for TUR: workshop OPEN/CLOSED status, task manager with a build tracker, location-based attendance,
targeted notifications, BOM & procurement, vendor contacts and the SUPRA SAEINDIA 2026 TI checklist.
It's a PWA (installable web app) for Android and iPhone, and it runs entirely on free plans.

| Part | Service |
|---|---|
| App hosting, Google sign-in, database | Firebase (Spark free plan) |
| Push notifications, daily cleanup | Cloudflare Worker (free plan), in `worker/` |

## Project layout

```
src/                 React app
  components/        Home (Workshop, MarkPresent, Checklist), Admin, Profile, SignIn, Onboarding
  lib/               notifications, location and date helpers
  config.js          Firebase config, owner email, domains
public/              manifest, service worker (sw.js), icons
firestore.rules      security rules: who can do what (the real enforcement)
worker/              Cloudflare Worker: notifications and cleanup
```

## Secrets: what is and isn't in this repo

| Item | In the repo? | Where it lives |
|---|---|---|
| Firebase web config (`src/config.js`), Web Push public key | Yes. These are public by design; the security rules protect the data. | `src/config.js` |
| Worker URL | No. `.env.local` is git-ignored; copy `.env.example` to `.env.local`. | `.env.local` on your laptop |
| **Firebase service-account key** (`*.json`) | **Never.** | Offline copy in `Documents\secrets`, live copy as the Cloudflare secret `SERVICE_ACCOUNT` |
| Firebase / Cloudflare logins | No | Your own accounts (`npx firebase login`, `npx wrangler login`) |

If the service-account key ever leaks: in **Firebase console → Project settings → Service accounts**, open **Manage service account permissions**, delete the old key and create a new one. Then upload the new key with `wrangler secret put SERVICE_ACCOUNT` (see step 3 below).

### Setting up on a new laptop
```
git clone <repo-url>
cd tur-pitlane
npm install
copy .env.example .env.local     # then fill in the Worker URL
npx firebase login
npx wrangler login
```

## First-time deploy

Run these from this folder in a terminal.

1. **Log in to Firebase** (opens a browser):
   ```
   npx firebase login
   ```
2. **Deploy the Worker** (prints its URL, `https://tur-pitlane-worker.<subdomain>.workers.dev`):
   ```
   cd worker
   npx wrangler deploy
   ```
3. **Give the Worker the private key.** It goes straight to Cloudflare and is never stored in this folder:
   ```
   Get-Content "$HOME\Documents\secrets\<your-key-file>.json" -Raw | npx wrangler secret put SERVICE_ACCOUNT
   cd ..
   ```
4. Put the Worker URL from step 2 in `.env.local`:
   ```
   VITE_WORKER_URL=https://tur-pitlane-worker.<subdomain>.workers.dev
   ```
5. **Deploy the app and security rules:**
   ```
   npm run deploy
   ```
   The app is then live at **https://tur-pitlane.web.app**.
6. **Let Google sign-in work on iPhone.** In Google Cloud Console, open **APIs & Services → Credentials → Web client (auto created by Google Service)**. Under **Authorized redirect URIs**, add `https://tur-pitlane.web.app/__/auth/handler`, then Save.
7. **Set up the app:**
   - Open the app and sign in with `owner@example.com`. That account becomes the owner/admin.
   - Go to **Admin → Workshop location**, stand inside the workshop and tap **Use my current location**.
   - Go to **Profile** and tap **Turn on notifications**.
8. Share `https://tur-pitlane.web.app` with the team.

## Attendance Google Sheet

The Worker writes attendance into a Google Sheet: one tab per month, a row per member and a column per workshop day.
It updates on every check-in or admin edit, plus once a day. Admins can also use **Admin → Attendance sheet → Sync now**.

One-time setup:
1. Create a Google Sheet. Its ID is the part of the URL between `/d/` and `/edit`.
2. Share it with the service account email (Firebase console → Project settings → Service accounts,
   e.g. `firebase-adminsdk-xxxxx@tur-pitlane.iam.gserviceaccount.com`) as **Editor**.
3. Enable the Google Sheets API: https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=tur-pitlane
4. In `worker/`, run `npx wrangler secret put SHEET_ID` (paste the ID), then `npx wrangler deploy`.

## Notifications

Devices register with the Worker, which subscribes them to FCM topics `workshop` (everyone), `domain-<Domain>`
and `user-<uid>`, and records them in the `devices` collection (Worker-only). Pushes:
- Workshop open/closed → everyone
- Interdomain, High or Safety Critical tasks → the tagged domains
- Assigned tasks → the assignees

Every push is also written to `feed`, which the 🔔 bell shows (last 30 days). Removing a member unsubscribes their devices.

## TI checklist

`src/data/tiChecklist.js` holds the SUPRA SAEINDIA 2026 ICV handbook, condensed ([EV ONLY] items left out).
Results live in Firestore `ti/{itemId}`, so don't renumber existing items when editing the list.

## Updating later

- App changes: `npm run deploy`
- Worker changes: `cd worker`, then `npx wrangler deploy`
- Local development: `npm run dev`, then open http://localhost:5173

## Rules at a glance

- Only the owner starts as admin. Admins can make other members admins or remove their admin rights. The owner can't be demoted.
- Anyone can open or close the workshop. Every change is logged, and the log keeps 30 days.
- Anyone can add or complete tasks; the creator or an admin-level role can edit them. Only admin-level roles can delete unfinished tasks. Completed tasks leave the list after 7 days but are kept for the build tracker.
- Tasks can have several domains (2+ = Interdomain, which members of those domains acknowledge), assignees, a priority and up to 5 dependencies that must be done first.
- Attendance is once per day, and only within the radius set by an admin. The distance is checked again by the server rules. Only admins see attendance and can mark people present or absent.
