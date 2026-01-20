import mjml2html from 'mjml';

/**
 * Match Svelte logic blocks: {#...}, {/...}, {:...}, {@...}
 * and simple expressions {condition ? a : b}
 */
const SVELTE_BLOCKS = /\{[#/:@](?:[^{}]|\{[^{}]*\})*\}|\{(?:[^{}]|\{[^{}]*\})*\}/g;

/**
 * Creates a Svelte preprocessor that compiles MJML to HTML while preserving Svelte syntax
 */
export function mjmlPreprocessor(options = {}) {
	const { tagName = 'mjml', mjmlOptions = {} } = options;

	return {
		name: 'mjml-preprocessor',
		markup: ({ content, filename }) => {
			const regex = new RegExp(`<${tagName}([^>]*)>([\\s\\S]*?)<\\/${tagName}>`, 'g');

			if (!regex.test(content)) {
				return { code: content };
			}

			regex.lastIndex = 0;
			const code = content.replace(regex, (match, attrs, mjmlContent) => {
				try {
					let source = mjmlContent.trim();
					// Ensure valid MJML structure
					if (tagName === 'mjml') {
						source = `<mjml${attrs}>${mjmlContent}</mjml>`;
					} else if (!source.startsWith('<mj-body')) {
						source = `<mjml><mj-body>${mjmlContent}</mj-body></mjml>`;
					} else {
						source = `<mjml>${mjmlContent}</mjml>`;
					}

					return processMjmlWithSvelte(source, filename, mjmlOptions);
				} catch (e) {
					return renderError(e, filename);
				}
			});

			return { code };
		}
	};
}

/**
 * Processes MJML while protecting Svelte logic
 */
function processMjmlWithSvelte(mjmlSource, filename, mjmlOptions) {
	const tokens = [];

	// 1. Protect Svelte syntax by replacing it with tokens wrapped in <mj-raw>
	const protectedMjml = mjmlSource.replace(SVELTE_BLOCKS, (match) => {
		// Avoid tokenizing standard CSS braces (heuristics)
		if (
			/^\{[\s\n]/.test(match) ||
			(match.includes(':') && !/^\{[#/:@]/.test(match) && !match.includes('?'))
		) {
			return match;
		}

		const id = tokens.length;
		tokens.push(match);
		return `<mj-raw>__SVELTE_TOKEN_${id}__</mj-raw>`;
	});

	// 2. Run MJML compilation
	const { html, errors } = mjml2html(protectedMjml, {
		validationLevel: 'soft',
		...mjmlOptions
	});

	if (errors && errors.length > 0) {
		console.warn(
			`[mjml-preprocessor] Warnings in ${filename}:`,
			errors.map((e) => e.message)
		);
	}

	// 3. Detokenize and wrap static HTML in {@html}
	// This allows Svelte to keep logic blocks (like #each) outside of strings
	const parts = html.split(/__SVELTE_TOKEN_(\d+)__/);
	let result = '';

	for (let i = 0; i < parts.length; i++) {
		if (i % 2 === 0) {
			// Even index: Static HTML part
			if (parts[i]) {
				const escaped = escapeStaticHtml(parts[i]);
				result += `{@html \`${escaped}\`}`;
			}
		} else {
			// Odd index: Svelte token index
			const tokenIndex = parseInt(parts[i], 10);
			result += tokens[tokenIndex];
		}
	}

	return result;
}

function escapeStaticHtml(html) {
	return html.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\${/g, '\\${');
}

function renderError(e, filename) {
	const msg = e instanceof Error ? e.message : String(e);
	console.error(`[mjml-preprocessor] Error in ${filename}:`, msg);
	return `{@html \`<div style="color:red;padding:1rem;border:2px solid red;">MJML Error: ${msg}</div>\`}`;
}

export default mjmlPreprocessor;
