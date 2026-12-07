// Supabase/PostgREST errors are plain objects, not Error instances; thrown as-is they log
// as "[object Object]". Wrap them so the message, code and hint survive.
export class DbError extends Error {
	code?: string;
	constructor(raw: { message?: string; code?: string; details?: string | null; hint?: string | null }, context?: string) {
		const parts = [raw.message ?? 'Database error'];
		if (raw.code) parts.push(`(code ${raw.code})`);
		if (raw.details) parts.push(`details: ${raw.details}`);
		if (raw.hint) parts.push(`hint: ${raw.hint}`);
		if (raw.code === 'PGRST205' || raw.code === '42P01')
			parts.push('— has the migration in supabase/migrations been applied to this project?');
		super(context ? `${context}: ${parts.join(' ')}` : parts.join(' '));
		this.name = 'DbError';
		this.code = raw.code;
	}
}

/** Throws a readable DbError if a Supabase call returned an error. */
export function check(err: Parameters<typeof toDbError>[0] | null | undefined, context?: string): void {
	if (err) throw toDbError(err, context);
}

export function toDbError(err: unknown, context?: string): Error {
	if (err instanceof Error) return err;
	if (err && typeof err === 'object') return new DbError(err as ConstructorParameters<typeof DbError>[0], context);
	return new Error(String(err));
}
