# Ibrahim Transport Services Website

## Requirements
- Node.js 20 or newer
- Visual Studio Code

## Run locally
1. Open this folder in VS Code.
2. Open Terminal > New Terminal.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Change `SESSION_SECRET` and `ADMIN_PASSWORD` in `.env`.
6. Run `npm run dev` (or `npm start`).
7. Open http://localhost:3000

## Admin
Open http://localhost:3000/admin/login.html and use the username/password you set in `.env`.

## Included
- Public home, fleet, booking, about, and contact pages
- Express backend and SQLite database
- Admin login, dashboard, booking status management, vehicle management
- Sample vehicles are inserted automatically on first run

## Important before publishing
- Change the default admin password and session secret.
- Use HTTPS on your hosting provider.
- Add CSRF protection, rate limiting, backups, and privacy/consent language before production use.
- Confirm all sample vehicle rates and details before showing them to customers.
- Add your actual vehicle photos and official Facebook page link.
- This starter does not yet process online payments or automatically guarantee date-based vehicle availability; bookings are requests that need admin confirmation.
