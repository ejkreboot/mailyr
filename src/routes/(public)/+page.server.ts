import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Signed-out visitors get the landing page; signed-in ones go to their mail.
export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/mail/inbox');
};
