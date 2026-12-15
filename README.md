# Vespera — Hospitality Ordering & Venue Operations

Vespera is a full-stack, multi-tenant SaaS platform designed for upscale cocktail lounges, bars, and fine-dining venues. It unifies contactless table QR ordering, real-time kitchen dispatch, cashier folio settlement, direct venue payment receiving (UPI QR, hosted links, and bank transfer), and monthly SaaS subscription management under strictly isolated security portals.

---

## Key Features

- **Guest Tableside QR Ordering (`/menu/:slug/:qrToken` & `/bill/:slug/:qrToken`)**
  - Zero-login dark luxury menu experience with category & dietary filtering, order notes, live 4-step kitchen progress tracking, and running table folio.
  - Direct guest settlement via venue-configured dynamic exact-amount UPI QR codes, hosted payment links, NEFT/IMPS bank details, or tableside Cash/POS requests.
- **Executive Owner Console (`/owner/dashboard`)**
  - Live Floor Occupancy Matrix, Average Order Value, revenue share by signature dish, menu catalog management, printable table QR kits, staff role management, venue payout accounts, monthly plan invoices, and security audit logs.
- **Segregated Staff Operations**
  - **Kitchen Dispatch (`/staff/waiter`)**: Real-time order queue (`Received → Preparing → Ready → Served`) synced automatically.
  - **Cashier Terminal (`/staff/cashier`)**: Open table folios, guest-submitted UPI UTR verification, and settlement history.
- **Platform Administration (`/admin/dashboard`)**
  - Enterprise console for managing onboarded venues, MRR/ARR analytics, monthly subscription plans (`Starter`, `Growth`, `Signature`), UTR payout verification, platform receiving accounts, and cross-tenant security audits.
- **Security Architecture**
  - Strictly segregated authentication gateways (`/login/owner`, `/login/staff` with Venue Code scoping, `/login/admin`).
  - `scrypt` salted password hashing, HMAC-SHA256 signed tokens with server-side revocation (`token_version` + `revoked_tokens`), brute-force login lockout, and audit trail logging.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, Lucide Icons, `qrcode`
- **Backend**: Node.js (22.5+), Express, `node:sqlite` (`DatabaseSync` in WAL mode)
- **Typography**: Cormorant Garamond, Plus Jakarta Sans, JetBrains Mono

---

## Prerequisites

- **Node.js `>= 22.5.0`** (required for built-in `node:sqlite`)
- **npm** (or Bun / pnpm)

---

## Quick Start (Local Development)

1. **Clone the repository**
   ```bash
   git clone <your-repo-url>
   cd vespera-hospitality
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Open `.env` and set a strong `SECRET_KEY` (at least 16 characters, ideally 64 hex characters).

4. **Start the development server**
   ```bash
   npm run dev
   ```
   The application runs on **http://localhost:3000** and automatically initializes the SQLite database on first launch.

---

## Production Build & Deployment

1. **Set production environment variables** in your hosting provider (Render, Railway, Fly.io, DigitalOcean, or VPS):
   - `NODE_ENV=production`
   - `PORT=3000` (or provider-assigned port)
   - `APP_URL=https://yourdomain.com`
   - `SECRET_KEY=<64-char-random-hex>`
   - `PAYMENT_MODE=live` *(hides demo credentials and disables test payment simulation)*
   - `DATABASE_PATH=/path/to/persistent/vespera.db` *(mount a persistent volume so data survives restarts)*

2. **Build and run**
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP server port |
| `NODE_ENV` | No | `development` | Set to `production` to serve compiled `dist/` bundle |
| `APP_URL` | Recommended | `http://localhost:3000` | Public base URL used for generated table QR codes |
| `SECRET_KEY` | **Yes (Prod)** | Ephemeral random key | HMAC signing secret for auth tokens (`>= 16` chars) |
| `DATABASE_PATH` | No | `./tabletap.db` | File path for SQLite database storage |
| `PAYMENT_MODE` | No | `test` | `test` enables demo hints & test checkout; `live` enforces live receiving verification |
| `DEFAULT_CURRENCY` | No | `INR` | Default billing currency code |
| `TIMEZONE` | No | `Asia/Kolkata` | Server timezone reference |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | `""` | Secret used to verify `/api/payments/webhook` signatures |

---

## Portal Routes

| Portal | Route | Purpose |
| --- | --- | --- |
| Public Landing | `/` | Commercial overview & monthly pricing tiers |
| Owner Sign In / Registration | `/login/owner` | Venue registration & owner login |
| Floor Staff Sign In | `/login/staff` | Venue-code scoped Waiter & Cashier login |
| Platform Administration | `/login/admin` | Super Admin governance login |
| Guest QR Menu | `/menu/:slug/:qrToken` | Contactless guest dining menu |
| Guest Running Folio | `/bill/:slug/:qrToken` | Order progress tracker & direct payment |

---

## Available Scripts

- `npm run dev` — Run Express + Vite development server on port 3000
- `npm run build` — Compile production frontend assets into `dist/`
- `npm start` — Run the production server (`node server.ts`)
- `npm run lint` — Run TypeScript static type-checking (`tsc --noEmit`)

---

## License

MIT License — see [LICENSE](./LICENSE) for details.
