# Inventaris Sekolah — source bundle

This archive contains the application source for the operational preview, Next.js configuration, Supabase client helpers, and SQL migrations. It intentionally excludes `.env`, `node_modules`, generated `.next` output, spreadsheets, and imported data batches.

## Publish to the existing private GitHub repository

1. Keep the repository private. Extract this archive at the repository root, preserving paths, and review the changed files.
2. Commit and push the source to the branch configured as the Vercel production branch (currently `main`).
3. Vercel should start a production build from that branch. Confirm the deployment is `READY` and assigned to the production alias before announcing it.

Vercel's project environment already uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Do not put secret keys in this archive or commit a real `.env` file.

## Local build

```sh
npm install
npm run build
```

## Supabase migrations

The SQL migration files are included under `supabase/migrations/`. Migrations `001`–`004` were part of the earlier schema/RBAC setup and are already applied to production.

To enable the unified SSOT workflow (`alur-sistem-aset-sekolah.html`), apply in **strict order** as separate committed runs in Supabase SQL Editor:
1. `supabase/migrations/005_extend_enums.sql` — run & commit first (PostgreSQL requires newly added enum values to be committed before use).
2. `supabase/migrations/006_unified_ssot_workflow.sql` — adds `asset_transfers`, `stocktake_asset_lines`, `notification_logs`, SQL Views (`stock_balances`, `stock_balances_by_unit`, `loan_sla_summary`), immutable append-only BHP ledger guard, asset status guard, automatic `audit_logs` triggers, 13 atomic RPCs, RLS policies, and the `inventory-docs` Storage bucket.

Before applying migrations to another database, inspect its current schema and migration history; do not blindly replay SQL on the production database.

## Optional Environment Variables (Vercel)
- `NEXT_PUBLIC_APP_URL`: public base URL used when printing QR labels pointing to `/scan/[kode]`.
- `FONNTE_TOKEN`: server-only WhatsApp Gateway token used by `POST /api/notifications/send` and `GET /api/cron/overdue`.
- `CRON_SECRET`: bearer token protecting `GET /api/cron/overdue`.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only key used exclusively by `GET /api/cron/overdue` for anti-spam overdue checks. Never expose this to the browser.

## Scope and data notes

The UI uses the live Supabase project and preserves role/unit access through database RLS. It includes an analytics dashboard (unit assets/loans, asset status, six-month procurement value), CRUD workflows for assets, catalog, procurement header/primary line, loans, stock movements, stocktake sessions/count lines, and maintenance, plus Super Admin role/active-state/unit assignment controls, CSV export, and QR label printing. Deleting an active loan returns the linked asset to Available when its current status is Loaned. Imported sheet records remain in Supabase. The source does not invent missing values; the UI calls out stock movement, stocktake, and maintenance history that was not migrated.
