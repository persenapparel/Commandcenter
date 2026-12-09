# Database layout baselines (structure only)

Snapshot taken 2026-12-09, read-only, before any new database change.
Contains tables, columns, constraints, RLS policies and function names.
No customer data, no keys. Compare against these files to see exactly what a later change added.

- `storefront-2026-12-09.json` — storefront / Command Center project (`public`): 46 tables, 246 constraints, 87 policies, 58 functions.
- `pos-2026-12-09.json` — POS project (`public` + `holiday_shop`): 46 tables, 223 constraints, 28 policies, 87 functions. RLS on for every table.
