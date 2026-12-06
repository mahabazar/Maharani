# Backup, recovery, and portability plan

This is the operational design; no remote database or R2 bucket is provisioned in Phase 1.

## Backup and export

1. Before production, define an export frequency, retention period, responsible operator, and protected destination. Verify that destination has no cost before use; do not enable billing.
2. Export D1 using the currently supported Wrangler/D1 export mechanism, and/or produce SQLite/CSV/JSON exports with stable IDs, timestamps, paise integers, and explicit encoding. Store schema migrations alongside export metadata (date, application version, migration level, row counts, checksum).
3. Export R2 object inventory and preserve object bytes plus keys/metadata mapping. Object storage is not covered by a D1 export.
4. Protect backup files, restrict access, and never check customer data or secrets into Git.
5. Document recovery point and recovery time objectives before production; free service quotas are not a backup guarantee.

## Restore test

Restore an export into an isolated local/staging database, apply the documented migrations, run foreign-key checks, compare per-table counts, inspect key customer/product/order relationships, and recompute representative order totals from immutable line snapshots. Verify object references against a restored R2 inventory. Record date, checksums, discrepancies, and operator. A backup is only accepted after a successful restore test.

## Future migration

Export in dependency order: users, customer/admin profiles, catalog entities, inventory/addresses/delivery configuration, carts if retained, orders, order items, then audit/configuration. Preserve original identifiers where supported, normalize no historical values silently, and retain order snapshots. Import in a transaction or controlled batches with checkpoints; validate counts, constraints, indexes, foreign keys, representative invoices, and image object availability. Keep source exports until migration acceptance. Never purge original customer, product, or order history without explicit authorization.

## Capacity operations

Measure D1 bytes/rows and R2 bytes/objects against the then-current free-tier quotas before launch and periodically after. Define warning thresholds and export cadence only after confirming quota values. If capacity or export options no longer meet the ₹0 constraint, pause growth or ask for approval; do not activate billing or silently discard data.
