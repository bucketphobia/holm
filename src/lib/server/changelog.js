import { marked } from 'marked';
import { version as APP_VERSION } from '../../../package.json';
import changelog from '../../../CHANGELOG.md?raw';
import { parseChangelog } from '$lib/changelog.js';

// CHANGELOG.md is bundled at build time, so an instance never asks GitHub
// for its own. Its notes are rendered once, the first time they're asked for.

export const version = APP_VERSION;

let rendered = null;
export async function releases() {
	if (!rendered) rendered = await render(parseChangelog(changelog));
	return rendered;
}

/** Releases ({ version, date, notes }) with their notes as sanitized `html`: the bundled ones, or a newer release's from GitHub. */
export async function render(list) {
	const { default: DOMPurify } = await import('isomorphic-dompurify');
	// A link in What's new opens in a new tab rather than leaving Holm.
	// DOMPurify drops target, so the hook adds it back after sanitizing,
	// and only for these notes.
	DOMPurify.addHook('afterSanitizeAttributes', newTab);
	try {
		return list.map((r) => ({ ...r, html: DOMPurify.sanitize(marked.parse(r.notes)) }));
	} finally {
		DOMPurify.removeHook('afterSanitizeAttributes', newTab);
	}
}

function newTab(node) {
	if (node.tagName === 'A' && node.getAttribute('href')) {
		node.setAttribute('target', '_blank');
		node.setAttribute('rel', 'noopener noreferrer');
	}
}
