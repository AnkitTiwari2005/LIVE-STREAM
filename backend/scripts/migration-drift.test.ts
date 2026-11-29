/* Offline schema-vs-migration drift & advisory-lock safety gate.
 * Run: npx ts-node --transpile-only scripts/migration-drift.test.ts
 */
import * as fs from 'fs';
import * as path from 'path';

let pass = 0;
let fail = 0;
const ok = (cond: boolean, msg: string) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`);
};

const backendRoot = path.resolve(__dirname, '..');
const schemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');
const migDir = path.join(backendRoot, 'prisma', 'migrations');
const srcDir = path.join(backendRoot, 'src');

const schema = fs.readFileSync(schemaPath, 'utf8');
const sqlFiles = fs
  .readdirSync(migDir)
  .filter((d) => fs.statSync(path.join(migDir, d)).isDirectory())
  .sort()
  .map((d) => ({ name: d, sql: fs.readFileSync(path.join(migDir, d, 'migration.sql'), 'utf8') }));

ok(sqlFiles.length > 0, `found ${sqlFiles.length} migration folders`);

// 1. Parse all enums from schema.prisma vs SQL migrations
const schemaEnums: Record<string, string[]> = {};
for (const m of schema.matchAll(/enum\s+(\w+)\s*\{([\s\S]*?)\}/g)) {
  schemaEnums[m[1]] = m[2]
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter(Boolean);
}

const sqlEnums: Record<string, string[]> = {};
for (const { sql } of sqlFiles) {
  for (const m of sql.matchAll(/CREATE\s+TYPE\s+"(\w+)"\s+AS\s+ENUM\s*\(([\s\S]*?)\);/gi)) {
    sqlEnums[m[1]] = m[2]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
  }
  for (const m of sql.matchAll(
    /ALTER\s+TYPE\s+"(\w+)"\s+ADD\s+VALUE(?:\s+IF\s+NOT\s+EXISTS)?\s+'([^']+)'/gi,
  )) {
    sqlEnums[m[1]] = sqlEnums[m[1]] || [];
    if (!sqlEnums[m[1]].includes(m[2])) sqlEnums[m[1]].push(m[2]);
  }
}

const enumDrift: string[] = [];
for (const [name, vals] of Object.entries(schemaEnums)) {
  const inSql = sqlEnums[name] || [];
  const missing = vals.filter((v) => !inSql.includes(v));
  const extra = inSql.filter((v) => !vals.includes(v));
  if (missing.length || extra.length) {
    enumDrift.push(`${name}(missing=[${missing.join(',')}], extra=[${extra.join(',')}])`);
  }
}
ok(enumDrift.length === 0, `all schema enums match migrations (${enumDrift.join('; ') || '0 drift'})`);

// 2. Parse models/tables and scalar columns from schema.prisma vs SQL migrations
const allSql = sqlFiles.map((f) => f.sql).join('\n');
const sqlTables = new Set<string>();
for (const m of allSql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"/gi)) {
  sqlTables.add(m[1]);
}

const missingTables: string[] = [];
const missingCols: string[] = [];
const SCALAR_TYPES = new Set([
  'Int',
  'BigInt',
  'Float',
  'Decimal',
  'String',
  'Boolean',
  'DateTime',
  'Json',
  'Bytes',
]);

for (const m of schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\}/g)) {
  const modelName = m[1];
  const body = m[2];
  const mapMatch = body.match(/@@map\("([^"]+)"\)/);
  const tableName = mapMatch ? mapMatch[1] : modelName;

  if (!sqlTables.has(tableName)) {
    missingTables.push(tableName);
    continue;
  }

  const createMatch = allSql.match(new RegExp(`CREATE\\s+TABLE[\\s\\S]*?"${tableName}"\\s*\\(([\\s\\S]*?)\\);`, 'i'));
  const alters = [...allSql.matchAll(new RegExp(`ALTER\\s+TABLE\\s+"${tableName}"[\\s\\S]*?;`, 'gi'))]
    .map((x) => x[0])
    .join('\n');
  const tableSql = (createMatch ? createMatch[1] : '') + '\n' + alters;

  for (const line of body.split('\n')) {
    const clean = line.replace(/\/\/.*$/, '').trim();
    if (!clean || clean.startsWith('@@')) continue;
    const parts = clean.split(/\s+/);
    const colName = parts[0];
    const typeTok = (parts[1] || '').replace(/[?\[\]]/g, '');
    if (SCALAR_TYPES.has(typeTok) || schemaEnums[typeTok]) {
      const colMap = clean.match(/@map\("([^"]+)"\)/);
      const dbCol = colMap ? colMap[1] : colName;
      if (!new RegExp(`"${dbCol}"\\s+`, 'i').test(tableSql)) {
        missingCols.push(`${tableName}.${dbCol}`);
      }
    }
  }
}

ok(missingTables.length === 0, `all schema tables exist in migrations (${missingTables.join(', ') || '0 missing'})`);
ok(missingCols.length === 0, `all schema columns exist in migrations (${missingCols.join(', ') || '0 missing'})`);

// 3. Ensure no backend TS file executes pg_advisory_* via $queryRaw / $queryRawUnsafe
function walkTs(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(p, acc);
    else if (entry.name.endsWith('.ts')) acc.push(p);
  }
  return acc;
}

const badLockQueries: string[] = [];
for (const file of walkTs(srcDir)) {
  const txt = fs.readFileSync(file, 'utf8');
  if (/\$queryRaw(?:Unsafe)?[^;]*pg_advisory/i.test(txt)) {
    badLockQueries.push(path.relative(backendRoot, file).replace(/\\/g, '/'));
  }
}
ok(
  badLockQueries.length === 0,
  `zero pg_advisory calls via $queryRaw/$queryRawUnsafe (${badLockQueries.join(', ') || 'clean'})`,
);

console.log(`\n--- Results: ${pass} passed, ${fail} failed ---`);
process.exit(fail ? 1 : 0);
