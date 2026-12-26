-- Inventaris Sekolah: Migration 005 — Extend Enums
-- Run and COMMIT this file BEFORE running 006_unified_ssot_workflow.sql.
-- PostgreSQL requires new enum values added via ALTER TYPE ... ADD VALUE
-- to be committed before they can be referenced in defaults, functions, or constraints.

alter type public.app_role add value if not exists 'pj_unit';
alter type public.app_role add value if not exists 'staff';
alter type public.app_role add value if not exists 'viewer';

alter type public.asset_status add value if not exists 'in_use';
