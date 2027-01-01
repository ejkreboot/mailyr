#!/usr/bin/env node
// Fails if Supabase's Security Advisor reports an ERROR lint.
// Usage: SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... node scripts/supabase-advisors.mjs
//
// The endpoint is marked experimental by Supabase, so an unexpected response fails loudly:
// https://supabase.com/docs/reference/api/v1-get-security-advisors

const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref } = process.env;
const inActions = process.env.GITHUB_ACTIONS === 'true';

if (!token || !ref) {
	const message = 'Supabase advisor check skipped: set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.';
	console.log(inActions ? `::notice::${message}` : message);
	process.exit(0);
}

const escape = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

function fail(message) {
	console.error(inActions ? `::error::${escape(message)}` : message);
	process.exit(1);
}

let body;
try {
	const response = await fetch(
		`https://api.supabase.com/v1/projects/${encodeURIComponent(ref)}/advisors/security`,
		{
			headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
			signal: AbortSignal.timeout(60_000)
		}
	);
	if (!response.ok) fail(`Supabase API returned ${response.status} ${response.statusText}`);
	body = await response.json();
} catch (error) {
	fail(`Supabase API request failed: ${error.message}`);
}

if (!Array.isArray(body?.lints)) fail('Unexpected Supabase API response: no "lints" array.');

// Actions logs of a public repository are public, so CI output names the rule but not the
// affected object. Run locally, or open the dashboard's Security Advisor, for details.
function describe(lint) {
	const summary = `${lint.title ?? 'Untitled lint'} (${lint.name ?? 'unknown'})`;
	if (inActions) return summary;
	return [summary, lint.detail, lint.remediation].filter(Boolean).join('\n    ');
}

const counts = { ERROR: 0, WARN: 0, other: 0 };

for (const lint of body.lints) {
	const level = String(lint?.level).toUpperCase();
	if (level === 'INFO') {
		counts.other++;
		continue;
	}
	// Anything that is not a known level is surfaced as a warning.
	const error = level === 'ERROR';
	counts[error ? 'ERROR' : 'WARN']++;
	const text = describe(lint ?? {});
	if (inActions) console.log(`::${error ? 'error' : 'warning'}::${escape(text)}`);
	else console.log(`${error ? 'ERROR' : 'WARN'}  ${text}`);
}

console.log(`Security Advisor: ${counts.ERROR} error(s), ${counts.WARN} warning(s), ${counts.other} info.`);
process.exitCode = counts.ERROR > 0 ? 1 : 0;
