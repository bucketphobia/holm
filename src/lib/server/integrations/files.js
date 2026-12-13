// Words for a file in a detail view's facts: its type, size and day.
// Paperless, Papra and Immich share them.

/**
 * 'application/pdf' → 'PDF', 'image/jpeg' → 'JPEG'. A long or compound type
 * (a Word file's, octet-stream) gives way to the name's extension, and so
 * does text/plain, which would read "PLAIN": 'notes.txt' → 'TXT'.
 */
export function fileType(mimeType, name = '') {
	const ext = /\.([a-z0-9]{1,5})$/i.exec(name || '')?.[1].toUpperCase() || '';
	const sub = String(mimeType || '').split(';')[0].split('/')[1] || '';
	if (sub === 'plain') return ext || 'TXT';
	return /^[a-z0-9]{1,5}$/i.test(sub) ? sub.toUpperCase() : ext;
}

/** 312 KB, 4.1 MB: one decimal under ten, like a file manager. */
export function formatSize(bytes) {
	if (!Number.isFinite(bytes) || bytes <= 0) return '';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let i = 0;
	let n = bytes;
	while (n >= 1000 && i < units.length - 1) {
		n /= 1000;
		i++;
	}
	return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

/** 'Car service invoice.pdf' → 'Car service invoice': the File row already gives the type. */
export function withoutExtension(name) {
	return String(name || '').replace(/\.[a-z0-9]{1,5}$/i, '') || String(name || '');
}
