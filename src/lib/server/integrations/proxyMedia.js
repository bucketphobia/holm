// Content types the integration proxy will serve: thumbnails, covers,
// audio and video. Everything it returns comes from Holm's own origin. A `download`
// handler (kit.js) serves any type, as an attachment.
export function isProxiedMedia(contentType) {
	const type = mediaType(contentType);
	return type.startsWith('image/') || type.startsWith('audio/') || type.startsWith('video/') || type === 'application/octet-stream';
}

// Some servers send raw files (a FLAC stream, say) as octet-stream. Those
// pass, but only ever as a download: opened directly they can't render.
export function isOpaque(contentType) {
	return mediaType(contentType) === 'application/octet-stream';
}

// A download handler's reply is saved, never shown: whatever the app sent,
// it goes out as an attachment, keeping the file name when the app gave one.
export function attachment(disposition) {
	const params = /^\s*(?:inline|attachment)\s*(;.*)$/i.exec(disposition || '')?.[1] || '';
	return `attachment${/filename\*?=/i.test(params) ? params : ''}`;
}

function mediaType(contentType) {
	return (contentType || '').split(';')[0].trim().toLowerCase();
}
