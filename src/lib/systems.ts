// The app's three systems, labelled the same way on the landing page and in the sidebar.
export const SYSTEMS = {
	com: { code: 'COM', name: 'Mail' },
	cal: { code: 'CAL', name: 'Calendar' },
	fin: { code: 'FIN', name: 'Finance' }
} as const;

export type SystemId = keyof typeof SYSTEMS;

/** Dot-separated ids of the systems collapsed in the sidebar. */
export const COLLAPSED_COOKIE = 'nav_collapsed';
