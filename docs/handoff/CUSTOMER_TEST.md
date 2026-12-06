# Customer test script — live stack

Use disposable browser profiles. Record browser/OS, app, route, steps, expected vs actual.

Prerequisites: follow [`LOCAL_PRODUCTION.md`](LOCAL_PRODUCTION.md) until all three apps and `/health/ready` are green, with a fresh `npm run db:seed`.

## 1. Admin sign-in and lists

1. Open http://localhost:5173/login
2. Sign in as `admin@brainpulses.com` / `Password123!` and choose **NextGenInnov8**
3. Confirm dashboard KPIs load (not empty fixture zeros unless the DB is empty)
4. Open **Sponsors** and **Contests** — sponsor NextGenInnov8 and contest Launch Cup appear with their images
5. Open **Quizzes → All Quizzes** — Launch Quiz (`QZ-26001`) is active
6. Open **Launch Quiz** — its 20 questions from bank `QB-26001` are listed on the quiz (there is no separate Question Banks page)
7. Open **Quizzes → Registrations** — the 12 seeded participants (`BP-24101` …) are registered
8. Open **Quizzes → Reports & Results** — the page loads (empty until someone submits)
9. Sign out and confirm `/dashboard` redirects to login

## 2. Admin mutations (persistence)

1. **Registration Forms → Create New Form** — create a form for Launch Cup that assigns Launch Quiz; open it and copy the public link
2. **Registration Forms → (form) → Add registration** — add a participant manually; confirm the row appears
3. **Quizzes → Create Quiz** — create a quiz with a schedule, one question, and a sponsor/contest; publish it; confirm it appears on the list
4. **Assessments → Create Assessment** — create an assessment with at least one round; confirm it appears on the list
5. **Settings → Users** — add an admin; confirm they appear on Users
6. **Settings → General** — change the organization display name; confirm it persists
7. Refresh the browser — created rows remain (DB-backed)

Optional (needs a real mailbox): **Settings → Email accounts → Connect**, then **Settings → Templates** to edit the registration template, then add a registration with **Send registration email** checked. See [`../ops/EMAIL_ACCOUNTS_OAUTH.md`](../ops/EMAIL_ACCOUNTS_OAUTH.md).

## 3. Participant journey

1. Open the public registration link from step 2.1 in a private window; submit the form; confirm the thank-you screen
2. Open http://localhost:5174/login
3. Sign in with Unique ID `BP-24101` — or, when phone login is enabled, use `+91` / `9876510000` and read the OTP from the API console (`[otp] …`)
4. Dashboard shows the assigned quizzes and assessments
5. Open **Quizzes** → **Launch Quiz**, read the instructions, and start the attempt
6. Answer at least one question; wait briefly (autosave)
7. Refresh the attempt URL — answers and remaining timer restore
8. Submit the attempt and confirm the result screen
9. In Admin → **Quizzes → Reports & Results**, confirm the submitted result appears; open it and check the answer review
10. **Publish results**, then confirm the participant can open the result from their dashboard
11. On the admin result detail, grant a reattempt (continue or restart) and confirm the participant can start again

Optional: a wrong 6-digit OTP fails; Unique ID `BP-NOPE` shows an error; signing in on a second browser offers to replace the active session.

## 4. Integrity checks

1. Second submit of the same attempt with the same Idempotency-Key does not create a duplicate result
2. A participant cannot open another participant's result detail URL (404)
3. A timed attempt at zero auto-submits (or shows the submitted result after the deadline)
4. `viewer@brainpulses.com` sees no create/edit actions, and the API returns 403 on writes

## 5. Build gates

- [ ] `npm run check` passes (API, admin, participant checks plus tests)
- [ ] Direct refresh works on admin and participant SPA routes in preview/host config

## Release decision (local UAT)

- [ ] No P0 defects on the seeded E2E path
- [ ] Stakeholders accept remaining production gates (IdP, monitoring, backups)
- [ ] Do not treat this as a public production launch until those gates are closed
