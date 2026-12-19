# Onyx Casino — Christmas Party Employee Attendance

A complete local attendance application with a React interface and a persistent SQLite database. Includes default departments such as Internal Security, Admin and Superadmin accounts, employee management, Excel/CSV imports, live check-ins, corrections and audit history, present-employee lists, and Excel/PDF/A4 print reports. Admins can add more departments from Employee Management or Settings.

Christmas decoration plays automatically: a glass snow globe, rotating 3D gift boxes, floating metallic ornaments, cascading warm lights, drifting snow, and sparkling stars. The Christmas scene uses its requested full animation without Play/Pause controls or a saved paused setting. Employee tables stay clear of decorative overlays, and effects stop while the tab is in the background.

## Run

Requires **Node.js 22.13 or newer** (Node.js 24 recommended).

```powershell
npm install
npm run build
npm start
```

Open **http://127.0.0.1:3000**. On first launch, create your administrator account and set the event name and date. Sign in using your name and password; no separate username is needed. Account names must be distinct (case-insensitive). There is no default password. Add employees manually or import your employee list when you are ready.

For development with live reload:

```powershell
npm run dev
```

You can also double-click `Start Attendance.cmd` after installing dependencies.

## Event workflow

1. Add employees in **Employee Management**, or upload an `.xlsx` or `.csv` file. **Full Name** (or **Name**) headers are recognized even after title/blank rows. Names-only lists and a single varying names column beside repeated company labels are detected automatically. All valid names appear in the scrollable preview. Column selection is available when several text columns make the layout ambiguous. Blank departments appear in **Unassigned**. Existing/repeated names are skipped; add namesakes individually when needed. Invalid department names are shown before importing, and imports are committed atomically. Successful imports open **Employee Management**, clear filters, and display the complete employee directory.
2. After importing, filter **Employee Management** to **Unassigned**. Select employees using the checkboxes, choose a department, and click **Assign department**. You can also edit one employee at a time. Use **Add department** in Employee Management or Settings to create a new department; it becomes available in assignments, filters, imports, and reports. Department names are case-insensitive and duplicate names are rejected. Assigning departments preserves check-ins.
3. In **Settings**, verify the event name/date and create individual Admin accounts. Admins can manage employees, departments, attendance, imports, and reports. Only Superadmin can edit user account names or reset another user's password.
4. In **Attendance Checking**, choose a department or search by name, then click **PRESENT**. Ctrl/⌘ + K jumps to employee search. The database prevents duplicate attendance, including simultaneous requests.
5. **Present Employees** updates automatically. Sort by employee name or department and filter/search the list. Excel/PDF/print exports always include the entire event's present list and all department summaries, regardless of screen filters.
6. **Attendance Reports** provides a print-ready A4 report and Excel/PDF downloads, including event date, attendance totals, department summaries, check-in times, and verification signatures (PDF/print).
7. To reverse a mistaken check-in, an administrator clicks **Unpresent** beside the employee in **Attendance Checking** or **Present Employees**, provides a reason, and clicks **Mark as unpresent**. The employee returns to **Not yet present**, leaves the present list, and can be checked in again. The correction and original check-in time remain in history. Attendance resets require typing a confirmation phrase and preserve employees and history.

## Railway deployment and the permanent administrator account

The account access levels are **Admin** and **Superadmin**. On upgrade, the existing, uniquely named administrator **Elijah** is promoted to Superadmin once. Existing Event staff accounts become Admin accounts, with passwords and sessions retained. The upgrade preserves user IDs, employee assignments, attendance, and audit history. Promotion is recorded by account ID; renaming the Superadmin or creating another account named Elijah later does not grant new privileges. A fresh installation makes its first setup account Superadmin.

After deployment, refresh the browser and open **Settings → User accounts**. Superadmin sees **Edit account** beside each user. Change the name, or enter and confirm a new password; leaving both password fields blank keeps the current password. Existing passwords are never displayed or returned by the API. Password resets revoke the affected user's previous sessions, and account changes are audited without saving passwords in history. Admins can create additional Admin accounts but cannot grant Superadmin access or edit other users' credentials.

The first account created during setup is saved as Superadmin. On later visits, users sign in with that same name and password. Sessions expire after 12 hours, but expiration does not delete the account or reopen setup. The server refuses further setup requests once an account exists.

For the account and attendance to survive a Railway restart or redeploy, attach a **Volume** to the attendance service and mount it at `/data`. Set the following service variables:

```text
PUBLIC_ORIGIN=https://onyx-cp-attendance-production.up.railway.app
DB_PATH=/data/attendance.sqlite
HOST=0.0.0.0
COOKIE_SECURE=true
```

Deploy the updated code, then create the administrator account once. The server also detects `RAILWAY_PUBLIC_DOMAIN` and `RAILWAY_VOLUME_MOUNT_PATH` automatically when explicit overrides are not set. It validates browser requests against the configured public HTTPS origin, rather than the container's internal HTTP address.

If an account or attendance data already exists in a different database location, back up and transfer that database to the volume before switching `DB_PATH`. A new empty path opens first-run setup; it does not recover an old account. Keep one replica for this SQLite-backed service and retain the volume for as long as the account and records are needed. Do not delete the volume when redeploying.

The volume must be attached in Railway; adding these variables alone does not create persistent storage. Confirm the mount and database path before collecting event attendance. Reference: https://docs.railway.com/volumes.

## Departments

ADMIN, BAR, CANTEEN, CONCIERGE, HOUSEKEEPING, IT, MAINTENANCE, MARKETING, SLOT MACHINE TECHNICIAN, TREASURY, INTERNAL SECURITY.

## Data and operation

- **Database:** `data/attendance.sqlite`, created automatically. Separate tables store departments, employees, events, attendance, users, sessions, and audit history. SQLite uses WAL, foreign keys, and a unique employee/event attendance constraint. Stable internal record keys are retained for attendance integrity; employees no longer need a company Employee ID. Attendance and sessions survive browser refreshes and server restarts.
- **Time:** Timestamps are stored in UTC. The interface, PDF, and print report display Singapore time (SGT / UTC+08:00); Excel labels UTC timestamps explicitly.
- **Live updates:** Server-sent events synchronize open signed-in browsers. A 30-second refresh runs only while the live connection is unavailable and the page is visible; reconnecting and focusing the window refresh the data. This reduces free-tunnel traffic. Check-in actions require a live server connection.
- **Accounts:** Passwords use salted scrypt hashes. Sessions use HttpOnly, SameSite=Strict cookies with 12-hour expiration. Sign-in attempts are rate limited. Change your password from Settings; changing it revokes previous sessions. Signing out revokes all sessions for that user.
- **Backups:** Stop the application before copying the `data` folder to a safe location. Keep employee data and database backups private. Do not delete `data` when updating the app. Audit history is append-only through the application.
- **One event:** The application manages one active event. Resetting attendance starts a new check-in round; historical audit records remain available. Export the final attendance report before resetting. Editing an event's name/date does not remove attendance.
- **Local by default:** The server binds to `127.0.0.1`. To use multiple devices on a trusted event network, set `HOST=0.0.0.0` and open the host computer's LAN address. The same server/database must serve every device. Use an HTTPS reverse proxy and `COOKIE_SECURE=true` before exposing the system beyond a trusted local network. Hosted deployment is not configured.
- **Optional configuration:** `PORT` (default 3000), `HOST` (default 127.0.0.1), `DB_PATH` (default data/attendance.sqlite), `COOKIE_SECURE` (default false for local HTTP).

## Verification

```powershell
npm test
npm run build
```

The integration suite uses a temporary isolated database and verifies first-run setup, authentication, permissions, CRUD, concurrent duplicate protection, server-sent updates, persistence after restart, corrections, CSV/XLSX import, Excel report contents, reset safeguards, history, password changes, and logout. It never modifies the application's real database.

## Free internet access for the three-day event

This option uses a free ngrok account to give the administration team an HTTPS link accessible from mobile data or other networks. This computer remains the server and stores the database. It must stay powered on, awake, and connected to the internet for the entire period. An internet or power interruption makes the link unavailable until the computer and tunnel are running again. This is a temporary access arrangement, not an uptime guarantee.

1. Create a free account at https://dashboard.ngrok.com/signup. A verified, digitally signed portable ngrok executable has been prepared in `.tools/ngrok/ngrok.exe` on this computer. If moving the project without this ignored tools folder, install ngrok from https://ngrok.com/download/windows instead.
2. Copy **Your Authtoken** from the ngrok dashboard, double-click `Connect Internet Account.cmd`, and paste it at the hidden prompt. This saves it in ngrok's user configuration, not in the application source. Keep the token private and do not put it in chat. Account connection needs to be completed only once on this computer.
3. Run `Start Attendance.cmd` and keep its window open. Set the actual event date in Settings, add/import the employees, and create separate Admin accounts. Choose a strong administrator password before sharing the public link.
4. Run `Start Internet Access.cmd`. It forwards only this app's local port and disables local request-body inspection. Share the printed **HTTPS Forwarding URL** with the administration team. It uses your assigned free ngrok development domain; no custom domain is needed.
5. Visitors may see ngrok's free-plan welcome page first. They can choose **Visit** to continue, then sign in to the attendance application. ngrok documents a seven-day suppression cookie after this first visit.
6. Test the URL from a phone using mobile data before event day. Verify sign-in, a test check-in and its correction, and Excel/PDF downloads. All devices should use the same shared URL for the event.
7. Keep this PC plugged in and set Windows sleep to **Never while plugged in** during the event. The display can turn off. Keep the app and tunnel windows open and monitor the ngrok dashboard's Usage page.
8. Export the final Excel/PDF reports after the event. Stop internet access with Ctrl+C in the ngrok window. Stop the attendance app before copying the `data` folder for a database backup. Restore your usual sleep setting afterward.

The free plan currently includes **20,000 HTTP requests and 1 GB of outgoing data per month**. Its development-domain endpoints have no time limit, but exhausting the quota can stop access. Only event administrators need to open the system; employees being checked in do not each need a browser session. The app compresses responses, excludes live streams from compression to preserve immediate updates, and avoids idle polling while connected. A large employee list, many operators, or frequent exports can still use the quota.

References: https://ngrok.com/docs/pricing-limits/free-plan-limits and https://ngrok.com/download/windows. These account limits can change; check the dashboard before the event.

The server trusts forwarded HTTPS metadata only from a loopback proxy and issues Secure cookies on HTTPS requests. The database and existing accounts are reused; starting a tunnel does not reset or replace them. No public URL is created until ngrok is configured and running.
