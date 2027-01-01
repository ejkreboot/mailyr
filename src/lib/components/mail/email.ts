// Helpers for rendering untrusted email content. The iframe sandbox + CSP are the real
// security boundary; the stripping here is defense in depth.
//
// Mail is written by strangers, so everything here takes time proportional to its length. A
// pattern like /<script[\s\S]*?<\/script>/ doesn't: each unmatched "<script" searches to the end.

interface Attribute {
	name: string;
	value: string;
	/** Where it sits in the HTML, and its value within that (quotes included). */
	start: number;
	valueStart: number;
	end: number;
}

interface Tag {
	kind: 'tag';
	name: string;
	closing: boolean;
	attributes: Attribute[];
	start: number;
	end: number;
}

/** `raw` is the content of an element whose content isn't markup. */
type Token = Tag | { kind: 'text'; start: number; end: number } | { kind: 'raw'; start: number; end: number };

const RAW_TEXT: Record<string, RegExp> = {
	script: /<\/script(?=[\s/>])/gi,
	style: /<\/style(?=[\s/>])/gi,
	title: /<\/title(?=[\s/>])/gi,
	iframe: /<\/iframe(?=[\s/>])/gi
};

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

/** Reads the tag at `start` ("<a" or "</a") the way a browser does, or null if it never ends. */
function readTag(html: string, start: number): Tag | null {
	const closing = html[start + 1] === '/';
	const nameStart = start + (closing ? 2 : 1);
	let i = nameStart;
	while (i < html.length && !isSpace(html[i]) && html[i] !== '/' && html[i] !== '>') i++;
	const name = html.slice(nameStart, i).toLowerCase();
	const attributes: Attribute[] = [];
	while (i < html.length) {
		if (html[i] === '>') return { kind: 'tag', name, closing, attributes, start, end: i + 1 };
		if (isSpace(html[i]) || html[i] === '/') {
			i++;
			continue;
		}
		const from = i++;
		while (i < html.length && !isSpace(html[i]) && !'/>='.includes(html[i])) i++;
		const attribute: Attribute = { name: html.slice(from, i).toLowerCase(), value: '', start: from, valueStart: i, end: i };
		attributes.push(attribute);
		while (isSpace(html[i])) i++;
		if (html[i] !== '=') continue;
		i++;
		while (isSpace(html[i])) i++;
		attribute.valueStart = i;
		const quote = html[i];
		if (quote === '"' || quote === "'") {
			const close = html.indexOf(quote, i + 1);
			if (close < 0) return null;
			attribute.value = html.slice(i + 1, close);
			i = close + 1;
		} else {
			while (i < html.length && !isSpace(html[i]) && html[i] !== '>') i++;
			attribute.value = html.slice(attribute.valueStart, i);
		}
		attribute.end = i;
	}
	return null;
}

/** Splits HTML into tags and text in one pass. Comments, and a tag or comment that never ends, are left out. */
function* tokenize(html: string): Generator<Token> {
	let i = 0;
	while (i < html.length) {
		let lt = html.indexOf('<', i);
		// A "<" that doesn't start anything is text.
		while (lt >= 0 && !/[a-z/!?]/i.test(html[lt + 1] ?? '')) lt = html.indexOf('<', lt + 1);
		if (lt < 0) lt = html.length;
		if (lt > i) yield { kind: 'text', start: i, end: lt };
		if (lt === html.length) return;

		if (!/[a-z]/i.test(html[lt + 1] === '/' ? (html[lt + 2] ?? '') : html[lt + 1])) {
			// "<!-- … -->", or something browsers read as a comment: "<!doctype …>", "<![if …]>", "<?xml …>".
			const comment = html.startsWith('<!--', lt);
			const end = comment ? html.indexOf('-->', lt + 2) : html.indexOf('>', lt);
			if (end < 0) return;
			i = end + (comment ? 3 : 1);
			continue;
		}

		const tag = readTag(html, lt);
		if (!tag) return;
		yield tag;
		i = tag.end;
		const close = tag.closing || !Object.hasOwn(RAW_TEXT, tag.name) ? null : RAW_TEXT[tag.name];
		if (close) {
			close.lastIndex = i;
			const end = close.exec(html)?.index ?? html.length;
			if (end > i) yield { kind: 'raw', start: i, end };
			i = end;
		}
	}
}

const REMOVED_TAGS = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'form', 'link', 'meta']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'xlink:href', 'formaction']);

/** Remove script-ish elements, event-handler attributes and javascript: URLs. */
export function sanitizeHtml(html: string): string {
	let out = '';
	let last = '';
	for (const token of tokenize(html)) {
		if (token.kind === 'text') {
			// A stray "<" is text only while what follows it stays put. Once a tag or comment after it
			// is removed it can join the next characters into a tag that was never checked.
			out += html.slice(token.start, token.end).replaceAll('<', '&lt;');
		} else if (token.kind === 'raw') {
			if (REMOVED_TAGS.has(last)) continue;
			// Style sheets: old mail wraps them in "<!-- -->". Nothing in them may read as a tag.
			out += html
				.slice(token.start, token.end)
				.replace(/<!--|-->/g, '')
				.replace(/<(?=[a-z/!?])/gi, '< ');
		} else {
			last = token.name;
			if (REMOVED_TAGS.has(token.name)) continue;
			let tag = '';
			let from = token.start;
			for (const a of token.attributes) {
				// A name starting with "=" goes too: once the attribute before it is removed, it would
				// give a value to an earlier one ("href onx=1 =javascript:…").
				if (a.name.startsWith('on') || a.name.startsWith('=')) {
					tag += html.slice(from, a.start);
					from = a.end;
				} else if (URL_ATTRIBUTES.has(a.name) && /^(?:java|vb)script:/i.test(a.value.replace(/[\u0000-\u0020]/g, ''))) {
					tag += html.slice(from, a.valueStart) + '"#"';
					from = a.end;
				}
			}
			tag += html.slice(from, token.end);
			// Where browsers read tags as text (<textarea>, <xmp>), an attribute can hold the closing
			// tag and then markup that hasn't been checked. Escaped, it stays part of the attribute.
			out += '<' + tag.slice(1).replace(/</g, '&lt;');
		}
	}
	return out;
}

/** True if the HTML would fetch remote http(s) resources (images, CSS backgrounds). */
export function hasRemoteImages(html: string): boolean {
	if (/url\(\s*(?:["']\s*)?https?:/i.test(html)) return true;
	for (const token of tokenize(html)) {
		if (token.kind !== 'tag') continue;
		for (const { name, value } of token.attributes) {
			const image = name === 'background' || (token.name === 'img' && (name === 'src' || name === 'srcset'));
			if (image && /^\s*https?:/i.test(value)) return true;
		}
	}
	return false;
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
		// Punctuation after a URL belongs to the sentence.
		let end = url.length;
		while (end > 0 && '.,;:!?)]'.includes(url[end - 1])) end--;
		url = url.slice(0, end);
		if (!url) return m;
		return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${m.slice(url.length)}`;
	});
}

const ENDS_LINE = new Set(['p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);
const ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };

/** Crude HTML → text, for quoting HTML-only originals. */
export function htmlToText(html: string): string {
	let out = '';
	for (const token of tokenize(html)) {
		if (token.kind === 'text') out += html.slice(token.start, token.end);
		else if (token.kind === 'tag' && (token.name === 'br' || (token.closing && ENDS_LINE.has(token.name)))) out += '\n';
	}
	return out
		.replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (_, entity: string) => ENTITIES[entity])
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function formatBytes(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
