-- Data-parity check for a database move (e.g. Neon -> Supabase). READ-ONLY.
-- Run the SAME file against the OLD and the NEW database and diff the two outputs:
--   psql "$OLD_UNPOOLED_URL" -q -X -A -t -f scripts/db-parity-check.sql > parity_old.txt
--   psql "$NEW_SESSION_URL"  -q -X -A -t -f scripts/db-parity-check.sql > parity_new.txt
--   diff parity_old.txt parity_new.txt && echo "IDENTICAL - safe to cut over"
-- Every public table gets: exact row count + an order-independent checksum of ALL columns of ALL rows.
-- Then the money columns get explicit sums. Any difference means data was lost or altered.
SET TIME ZONE 'UTC';
SET extra_float_digits = 3;

SELECT 'table|' || c.relname || '|rows=' ||
       (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text ||
       '|md5=' ||
       (xpath('/row/h/text()', query_to_xml(
          format('SELECT coalesce(md5(string_agg(md5(t::text), '''' ORDER BY md5(t::text))), ''empty'') AS h FROM public.%I t', c.relname),
          false, true, '')))[1]::text
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname COLLATE "C";

SELECT 'money|UserWallet.balanceCoins|' || coalesce(sum("balanceCoins"), 0) FROM "UserWallet";
SELECT 'money|UserWallet.purchasedCoins|' || coalesce(sum("purchasedCoins"), 0) FROM "UserWallet";
SELECT 'money|UserWallet.bonusCoins|' || coalesce(sum("bonusCoins"), 0) FROM "UserWallet";
SELECT 'money|StreamerEarning.coins|' || coalesce(sum("coins"), 0) FROM "StreamerEarning";
SELECT 'schema|enum_values|' || count(*) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public';
SELECT 'schema|indexes|' || count(*) FROM pg_indexes WHERE schemaname = 'public';
SELECT 'schema|foreign_keys|' || count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.contype = 'f';
SELECT 'schema|migrations_applied|' || count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
