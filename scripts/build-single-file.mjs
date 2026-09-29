// Bundles Tally into one self-contained HTML fragment (dist/tally.html) for
// hosts that serve a single page, such as a Claude artifact. The fragment has
// no <html>/<head>/<body> tags because the host wraps it in its own skeleton.
// The GitHub Pages site doesn't need this; it serves the files as they are.
//
//   node scripts/build-single-file.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** Turn an ES module into an IIFE that returns its exports as one object. */
function wrapModule(src, name, prelude = '') {
  const names = [];
  const body = src
    .replace(/^import .*$/gm, '')
    .replace(/^export (async function|function|const|let)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, id) => { names.push(id); return `${kw} ${id}`; });
  return `const ${name} = (() => {\n${prelude}${body}\nreturn { ${names.join(', ')} };\n})();\n`;
}

const game = wrapModule(read('js/game.js'), 'G');
const store = wrapModule(read('js/store.js'), 'S', 'const { DEFAULT_QUICK, PALETTE, normQuick } = G;\n');
const app = read('js/app.js').replace(/^import .*$/gm, '');

// The host pads the page for the phone's safe areas itself, so page chrome doesn't add them again.
const css = read('css/app.css') + '\n:root { --safe-top: 0px; --safe-bottom: 0px; }\n';

const svgIcon = read('icons/favicon.svg').replace(/\s+/g, ' ').trim();
const iconUri = `data:image/svg+xml,${encodeURIComponent(svgIcon)}`;

const html = read('index.html');
const bodyMarkup = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).trim();
const themeScript = html.match(/<script>\s*\/\/ Apply saved theme[\s\S]*?<\/script>/)[0];

const out = `<title>Tally Scorekeeper</title>
<meta name="description" content="A simple score keeper for card games, board games and trivia.">
<link rel="icon" href="${iconUri}">
<style>
${css}
</style>
${themeScript}
${bodyMarkup}
<script type="module">
window.TALLY_EMBEDDED = true;
${game}
${store}
${app.replace(/src="icons\/icon-192\.png"/g, `src="${iconUri}"`)}
</script>
`;

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist', 'tally.html'), out);
console.log(`dist/tally.html  ${(out.length / 1024).toFixed(1)} KB`);
