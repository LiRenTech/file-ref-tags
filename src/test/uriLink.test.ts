import * as assert from 'assert';
import { buildVscodeLink, parseVscodeLinkQuery } from '../utils/uriLink';

/**
 * Simulate VS Code's vscode.Uri.parse() behavior:
 * VS Code percent-decodes uri.query before passing it to UriHandler.handleUri().
 */
function simulateVscodeUriQuery(link: string): string {
	const qIndex = link.indexOf('?');
	if (qIndex === -1) {
		return '';
	}
	return decodeURIComponent(link.slice(qIndex + 1));
}

suite('URI Link Encoding & Parsing (Issue #8)', () => {
	test('round-trips snippet containing & and && through VS Code URI decoding', () => {
		const snippet = 'if (a && b) { return x & y; }';
		const link = buildVscodeLink('vscode', 'src/app.ts', snippet);
		const vscodeDecodedQuery = simulateVscodeUriQuery(link);
		const parsed = parseVscodeLinkQuery(vscodeDecodedQuery);
		assert.strictEqual(parsed.filePath, 'src/app.ts');
		assert.strictEqual(parsed.snippet, snippet);
	});

	test('round-trips snippet containing +, =, %, #, and Chinese characters', () => {
		const snippet = 'const url = "a=1&b=2&c=x+y#hash"; // 100% 中文';
		const link = buildVscodeLink('vscode', 'src/dir/测试.ts', snippet);
		const parsed = parseVscodeLinkQuery(simulateVscodeUriQuery(link));
		assert.strictEqual(parsed.filePath, 'src/dir/测试.ts');
		assert.strictEqual(parsed.snippet, snippet);
	});

	test('parses legacy snippet= links containing unencoded & after VS Code decoding', () => {
		const legacyQuery = 'filePath=src/app.ts&snippet=if (a && b) { c & d }';
		const parsed = parseVscodeLinkQuery(legacyQuery);
		assert.strictEqual(parsed.filePath, 'src/app.ts');
		assert.strictEqual(parsed.snippet, 'if (a && b) { c & d }');
	});

	test('parses legacy snippet= before filePath= when snippet contains &', () => {
		const legacyQuery = 'snippet=foo && bar&filePath=src/app.ts';
		const parsed = parseVscodeLinkQuery(legacyQuery);
		assert.strictEqual(parsed.filePath, 'src/app.ts');
		assert.strictEqual(parsed.snippet, 'foo && bar');
	});

	test('supports filePath-only and snippet-only links', () => {
		const fileOnly = buildVscodeLink('vscode', 'README.md');
		assert.deepStrictEqual(parseVscodeLinkQuery(simulateVscodeUriQuery(fileOnly)), {
			filePath: 'README.md',
			snippet: undefined,
		});

		const snippetOnly = buildVscodeLink('vscode', undefined, 'a && b');
		assert.deepStrictEqual(parseVscodeLinkQuery(simulateVscodeUriQuery(snippetOnly)), {
			filePath: undefined,
			snippet: 'a && b',
		});
	});
});
