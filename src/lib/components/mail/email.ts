// Helpers for rendering untrusted email content. The iframe sandbox + CSP are the real
// security boundary; the stripping here is defense in depth.

/** Remove script-ish elements, event-handler attributes and javascript: URLs. */
export function sanitizeHtml(html: string): string {
	return html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<\s*(script|iframe|frame|frameset|object|embed|applet)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
		.replace(/<\s*\/?\s*(script|iframe|frame|frameset|object|embed|applet|base|form|link|meta)\b[^>]*>/gi, '')
		.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
		.replace(/(\b(?:href|src|action|xlink:href|formaction)\s*=\s*)(["']?)\s*(?:javascript|vbscript):[^"'>\s]*\2/gi, '$1"#"');
}

/** True if the HTML would fetch remote http(s) resources (images, CSS backgrounds). */
export function hasRemoteImages(html: string): boolean {
	return (
		/<img\b[^>]*\bsrc\s*=\s*["']?\s*https?:/i.test(html) ||
		/\bbackground\s*=\s*["']?\s*https?:/i.test(html) ||
		/url\(\s*["']?\s*https?:/i.test(html) ||
		/<img\b[^>]*\bsrcset\s*=\s*["']?\s*https?:/i.test(html)
	);
}

const BASE_CSS = `
html{background:#fff}
body{margin:0;padding:24px;background:#fff;color:#1b1f2a;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere;word-break:break-word}
img{max-width:100%;height:auto}
table{max-width:100%}
a{color:#1d4ed8}
blockquote{margin:0 0 0 4px;padding-left:12px;border-left:3px solid #d0d5e0;color:#4a5163}
pre{white-space:pre-wrap}
`;

export function buildSrcdoc(html: string, allowRemote: boolean): string {
	// Remote stylesheets/fonts are open-tracking vectors too, so they follow the image switch.
	const csp = allowRemote
		? `default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:; img-src https: http: data: cid:; form-action 'none'`
		: `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: cid:; form-action 'none'`;
	return (
		`<!doctype html><html><head><meta charset="utf-8">` +
		`<meta http-equiv="Content-Security-Policy" content="${csp}">` +
		`<base target="_blank"><meta name="referrer" content="no-referrer">` +
		`<style>${BASE_CSS}</style></head><body>${sanitizeHtml(html)}</body></html>`
	);
}

export function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Escape first, then turn http(s) URLs into safe links. */
export function linkify(text: string): string {
	return escapeHtml(text).replace(/https?:\/\/[^\s<]+/g, (m) => {
		let url = m;
		const cut = url.search(/&(?:quot|#39|gt|lt);/);
		if (cut >= 0) url = url.slice(0, cut);
		const trail = url.match(/[.,;:!?)\]]+$/)?.[0] ?? '';
		if (trail) url = url.slice(0, -trail.length);
		if (!url) return m;
		return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${m.slice(url.length)}`;
	});
}

/** Crude HTML → text, for quoting HTML-only originals. */
export function htmlToText(html: string): string {
	return html
		.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, '')
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, '\n')
		.replace(/<[^>]+>/g, '')
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, '&')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function formatBytes(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
