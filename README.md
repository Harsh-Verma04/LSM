# Lens Stock Manager — React

## Run locally
1. Install Node.js (18+ recommended).
2. Extract the project and open a terminal in this folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env` and fill in your Supabase project URL and publishable (anon) key.
5. Run `npm run dev` and open the local URL shown by Vite.

## Supabase
This React app keeps the existing table and RPC names:
- Table: `lens_inventory`
- Columns: `id`, `sph`, `cyl`, `add_power`, `type`, `cut_type`, `qty`, `threshold`, `notes`
- RPC: `replace_lens_inventory` (used for importing local inventory and restoring backups)

Configure Supabase Auth email/password and database Row Level Security. The publishable/anon key is intended for browser use; never put a service-role key in this app. Add RLS policies so authenticated users can only read/write the inventory they are authorized to share. If all team members should share one stock list, your policies must explicitly permit that intended authenticated team access.

## Deploy to GitHub Pages
For a simple GitHub Pages deployment, configure the Vite `base` setting in `vite.config.js` to `'/YOUR_REPOSITORY_NAME/'`, build with `npm run build`, and publish the `dist` folder using GitHub Actions. Add the two `VITE_...` values as repository Actions secrets and expose them as build environment variables. Note that Vite environment variables are embedded in the browser bundle; only the Supabase publishable/anon key is suitable here, never a service-role secret.

## Features retained
- Email/password sign-in, account creation and sign-out
- SPH, CYL and ADD dropdowns; SPH/CYL default to `0.00`
- Matching power dropdowns in search filters
- Add, edit and delete lenses
- Stock status, low-stock alerts and prominent zero-stock rows
- CSV export, JSON backup and restore
