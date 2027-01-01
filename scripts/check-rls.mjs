#!/usr/bin/env node
// Fails if a public table in the migrations does not end up with row level security enabled.
// Usage: node scripts/check-rls.mjs [migrations-dir]

import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2]
	? resolve(process.argv[2])
	: fileURLToPath(new URL('../supabase/migrations', import.meta.url));

const files = readdirSync(dir)
	.filter((file) => file.endsWith('.sql'))
	.sort();

if (files.length === 0) {
	console.error(`No .sql files found in ${dir}`);
	process.exit(1);
}

const ident = String.raw`(?:"(?:[^"]|"")+"|[a-z_][\w$]*)`;
// Optional schema, then the table name.
const qualified = String.raw`(?:(${ident})\s*\.\s*)?(${ident})`;
const statement = new RegExp(
	[
		String.raw`\bcreate\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${qualified}`,
		String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${qualified}\s+(enable|disable)\s+row\s+level\s+security`,
		String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?${qualified}`
	].join('|'),
	'gi'
);

// Removes comments and string literals, leaving quoted identifiers alone.
const strip = (sql) =>
	sql.replace(/("(?:[^"]|"")*")|'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (_, quoted) => quoted ?? ' ');

const unquote = (name) =>
	name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name.toLowerCase();

// Table name -> whether RLS is enabled, applying statements in migration order.
const tables = new Map();

for (const file of files) {
	for (const match of strip(readFileSync(join(dir, file), 'utf8')).matchAll(statement)) {
		const [, createSchema, created, alterSchema, altered, action, dropSchema, dropped] = match;
		const schema = createSchema ?? alterSchema ?? dropSchema;
		if (schema && unquote(schema) !== 'public') continue;

		const name = unquote(created ?? altered ?? dropped);
		if (created) {
			if (!tables.has(name)) tables.set(name, false);
		} else if (dropped) {
			tables.delete(name);
		} else if (tables.has(name)) {
			tables.set(name, action.toLowerCase() === 'enable');
		}
	}
}

const missing = [...tables].filter(([, enabled]) => !enabled).map(([name]) => name);

if (missing.length > 0) {
	console.error(`Row level security is not enabled on:\n${missing.map((name) => `  public.${name}`).join('\n')}`);
	process.exit(1);
}

console.log(`Row level security is enabled on all ${tables.size} public tables.`);
