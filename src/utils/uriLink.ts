const KNOWN_PARAM_RE = /(?:^|&)(filePath|snippetB64|snippet)=/g;

function safeDecodeURIComponent(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

export function buildVscodeLink(scheme: string, filePath?: string, snippet?: string): string {
	const baseUrl = `${scheme || 'vscode'}://lirentech.file-ref-tags`;
	const parts: string[] = [];

	if (filePath) {
		parts.push(`filePath=${encodeURIComponent(filePath)}`);
	}
	if (snippet) {
		// Base64URL uses only [A-Za-z0-9_-], so characters like &, =, +, %, #
		// survive VS Code's vscode.Uri percent-decoding intact.
		const encodedSnippet = Buffer.from(snippet, 'utf8').toString('base64url');
		parts.push(`snippetB64=${encodedSnippet}`);
	}

	return parts.length > 0 ? `${baseUrl}?${parts.join('&')}` : baseUrl;
}

export function parseVscodeLinkQuery(rawQuery: string): { filePath?: string; snippet?: string } {
	if (!rawQuery) {
		return { filePath: undefined, snippet: undefined };
	}

	// Split only on known parameter boundaries so that '&' inside a legacy
	// VS Code-decoded 'snippet=' value does not truncate the snippet.
	const matches: Array<{ key: string; valueStart: number; matchStart: number }> = [];
	KNOWN_PARAM_RE.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = KNOWN_PARAM_RE.exec(rawQuery)) !== null) {
		matches.push({
			key: match[1],
			valueStart: match.index + match[0].length,
			matchStart: match.index,
		});
	}

	let filePath: string | undefined;
	let snippetB64: string | undefined;
	let legacySnippet: string | undefined;

	for (let i = 0; i < matches.length; i++) {
		const current = matches[i];
		const valueEnd = i + 1 < matches.length ? matches[i + 1].matchStart : rawQuery.length;
		const rawValue = rawQuery.slice(current.valueStart, valueEnd);

		if (current.key === 'filePath') {
			filePath = safeDecodeURIComponent(rawValue);
		} else if (current.key === 'snippetB64') {
			snippetB64 = rawValue;
		} else if (current.key === 'snippet') {
			legacySnippet = safeDecodeURIComponent(rawValue);
		}
	}

	let snippet: string | undefined;
	if (snippetB64) {
		try {
			snippet = Buffer.from(snippetB64, 'base64url').toString('utf8');
		} catch {
			snippet = legacySnippet;
		}
	} else {
		snippet = legacySnippet;
	}

	return {
		filePath: filePath || undefined,
		snippet: snippet || undefined,
	};
}
