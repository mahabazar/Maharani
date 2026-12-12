# Live schema verification (read-only)

Goal: prove that the **live** `maharani` database contains every table, column,
index and constraint that migrations `0001`, `0002` and `0003` create — *before*
anyone considers recording migration history.

Nothing in this document writes, creates, drops or deploys. Every statement is a
`SELECT` over `sqlite_master` / `pragma_*`.

Why this comes first: the live database answered
`no such table: d1_migrations`. That means Wrangler never recorded history there.
It says **nothing** about whether the tables exist. If we recorded history and the
schema turned out to be missing 0003's additions, the application would fail at
runtime with no way to tell which half of the schema is real.

---

## The five queries

Run them in **Cloudflare dashboard → Workers & Pages → D1 → maharani → Console**.
One at a time, in this order. Each is independent, so a single paste is enough.

### Q1 — object inventory

```sql
SELECT type, COUNT(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' GROUP BY type ORDER BY type;
```

### Q2 — every table and every column (single row answer)

```sql
SELECT group_concat(tbl || '=' || cols, ' ; ') AS schema_map FROM (SELECT m.name AS tbl, (SELECT group_concat(p.name, ',') FROM pragma_table_info(m.name) p) AS cols FROM sqlite_master m WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE 'product_search%' ORDER BY m.name);
```

### Q3 — every index

```sql
SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name;
```

### Q4 — primary key / unique / foreign key / not-null counts per table

```sql
SELECT m.name AS tbl, (SELECT COUNT(*) FROM pragma_index_list(m.name) l WHERE l.origin='pk') AS pk, (SELECT COUNT(*) FROM pragma_index_list(m.name) l WHERE l.origin='u') AS uniq, (SELECT COUNT(*) FROM pragma_foreign_key_list(m.name)) AS fk, (SELECT COUNT(*) FROM pragma_table_info(m.name) p WHERE p.[notnull]=1 AND p.pk=0) AS nn FROM sqlite_master m WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE 'product_search%' ORDER BY m.name;
```

### Q5 — the actual `CREATE` text (the ground truth for constraints)

```sql
SELECT sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'product_search%' ORDER BY name;
```

> Q5 is the definitive proof. `CREATE TABLE` text carries every `CHECK`, `UNIQUE`,
> `NOT NULL` and `REFERENCES` clause. If Q5 contains `inventory_movements` with
> `reason TEXT NOT NULL CHECK (reason IN (...))`, migration 0003 really is applied.

### Q6 — FTS5 search table (created by 0003)

```sql
SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'product_search%' ORDER BY name;
```

Expect `product_search` plus six shadow tables
(`_config`, `_content`, `_data`, `_docsize`, `_idx`).

---

## Expected results (from the repository)

| Object | Expected |
| --- | --- |
| Tables | **24** business tables |
| FTS | `product_search` + 6 shadow tables |
| Indexes | **33** (32 `idx_*` + 1 `ux_orders_idempotency`) |
| History table | `d1_migrations` — **absent** on your database (expected) |

The 24 business tables:

```
addresses, admin_users, audit_logs, auth_attempts, banners, brands, cart_items,
carts, catalog_media, categories, customers, inventory, inventory_movements,
offers, order_items, order_status_events, orders, password_reset_requests,
pincodes, product_images, products, sessions, settings, users
```

Q1 should therefore report `table → 30` (24 + `product_search` + 6 shadows − 1 for
`d1_migrations` never existing) and `index → 33`. Treat a missing
`d1_migrations` row as correct, not a failure.

---

## How to compare without running anything remotely

1. Paste the outputs into three text files on any machine that has the repo:
   * `live-q2.txt` — the `schema_map` cell from Q2
   * `live-q3.txt` — the index names from Q3
   * `live-q4.txt` — the rows from Q4, as `tbl|pk|uniq|fk|nn` lines
2. Run:

```bash
node scripts/d1-reconcile.mjs --write-reference .recon/reference.json   # once
node scripts/compare-live-schema.mjs \
  --tables live-q2.txt --indexes live-q3.txt --constraints live-q4.txt
```

The script reads only local files. It prints `✅ MATCH` or `❌ DRIFT` plus the exact
missing tables/columns/indexes/constraint problems, and exits non-zero on drift.

> `compare-live-schema.mjs` accepts the Q2 output verbatim: it splits the
> `tbl=col,col ; tbl=col,col` string. You can also paste the JSON array from
> "View as JSON".

---

## Decision table

| Result | Meaning | Next step (only with your approval) |
| --- | --- | --- |
| `✅ MATCH` (24 tables, 33 indexes, no missing columns) | The schema is fully migrated; only the history table is absent | Back up, then record 3 history rows with `scripts/baseline-migrations.mjs` (no DDL). |
| `❌` missing only `inventory_movements`, `catalog_media`, `order_status_events`, `password_reset_requests` and/or the 0003 columns | Live schema stopped after 0002 | Write an additive `0004_*.sql` that creates **only** the missing objects, review it, then apply after a backup. Never re-run 0001–0003. |
| `❌` anything from 0001 missing | The live database is not the schema this app expects | Stop. Nothing is recorded or applied; the deployment cannot proceed safely. |

---

## Reminders

* `d1_migrations` will **not** be created by this document.
* No history rows are inserted by this document.
* No migration is applied, no resource is created, nothing is deployed.

---

## Recorded finding — 2026-12-07 (live index check)

The live database returned **21 indexes**. The repository defines **33**.

| Migration | Indexes defined | Present live |
| --- | --- | --- |
| `0001_initial_schema.sql` | 18 | 18 ✅ |
| `0002_auth_sessions.sql` | 3 | 3 ✅ |
| `0003_catalog_storefront.sql` | 12 | **0** ❌ |

Conclusion: live index set = exactly `0001 ∪ 0002`. **Migration 0003 is not applied.**
This is consistent with the live `no such table: d1_migrations` error (Wrangler has
never recorded any history on this database) — the schema was created by some other
path that stopped after 0002.

`0001` and `0002` are intact. The repair (later, with approval) is an additive
`0004_*.sql` containing only 0003's objects — never a re-run of 0001–0003.

### The 12 missing indexes (all from 0003)

| Index | Table | Table created by 0003? |
| --- | --- | --- |
| `idx_inventory_movements_product` | inventory_movements | yes |
| `idx_inventory_movements_created` | inventory_movements | yes |
| `idx_order_status_events_order` | order_status_events | yes |
| `idx_password_reset_requests_user` | password_reset_requests | yes |
| `idx_offers_target` | offers | no |
| `idx_orders_created` | orders | no |
| `idx_orders_number` | orders | no |
| `ux_orders_idempotency` | orders | no |
| `idx_products_barcode` | products | no |
| `idx_products_featured` | products | no |
| `idx_products_category_status_updated` | products | no |
| `idx_products_name` | products | no |

### Still unproven (needs one more read-only query)

Indexes only prove the *table set* of 0003 partially. The remaining question is
whether 0003's `ALTER TABLE … ADD COLUMN` statements and its `CREATE VIRTUAL TABLE`
ran. See "Diagnostic query" below.

### Diagnostic query (single cell, read-only)

```sql
SELECT 'tables=' || COALESCE((SELECT group_concat(name,',') FROM sqlite_master WHERE type='table' AND name IN ('catalog_media','inventory_movements','order_status_events','password_reset_requests')),'(none)') || ' | products=' || (SELECT COUNT(*) FROM pragma_table_info('products') WHERE name IN ('search_text','barcode','is_featured','pack_size','unit_label','box_price_paise','box_units','subcategory_id')) || '/8 | offers=' || (SELECT COUNT(*) FROM pragma_table_info('offers') WHERE name IN ('title','apply_to','target_id','min_quantity','carton_only','priority')) || '/6 | orders=' || (SELECT COUNT(*) FROM pragma_table_info('orders') WHERE name IN ('idempotency_key','courier_reference','admin_note')) || '/3 | fts=' || (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'product_search%') AS diag;
```

A correctly migrated database prints:

```
tables=catalog_media,inventory_movements,order_status_events,password_reset_requests | products=8/8 | offers=6/6 | orders=3/3 | fts=6
```

`tables=(none)` and `0/8`, `0/6`, `0/3`, `fts=0` would mean **none** of 0003 ran — in
which case the repair is simply "apply 0003's statements to a schema that matches
0002", which is exactly what an additive `0004` file would contain.
