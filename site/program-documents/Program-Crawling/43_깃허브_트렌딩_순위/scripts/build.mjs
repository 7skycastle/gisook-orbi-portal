import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/^\uFEFF/, '');
const write = (name, text) => writeFileSync(new URL('../' + name, import.meta.url), text);
const dataFiles = readdirSync(new URL('../data/', import.meta.url)).filter(file => /^20\d{2}-\d{2}\.json$/.test(file));
const months = Object.fromEntries(dataFiles.sort().map(file => [file.slice(0, -5), JSON.parse(read('data/' + file))]));
const categories = JSON.parse(read('data/categories.json'));
const seed = JSON.stringify({ months, categories }).replace(/</g, '\\u003c');
const pageName = 'github_trending_ranking_codex_V2.html';
const html = read('ui/' + pageName).replace('<!-- embedded-seed -->', '<script type="application/json" id="seed-data">' + seed + '</script>');
const client = read('ui/app.js');
const worker = read('worker/index.js');

for (const dir of ['dist/.openai/', 'dist/server/', 'preview/']) mkdirSync(new URL('../' + dir, import.meta.url), { recursive: true });
write('dist/.openai/hosting.json', read('.openai/hosting.json'));
write('dist/server/index.js', 'const seed = ' + seed + ';\nconst html = ' + JSON.stringify(html) +
  ';\nconst client = ' + JSON.stringify(client) + ';\n' + worker);
const standalone = html.replace('<script src="./app.js" defer></script>', '').replace('</body>', '<script>\n' + client.replace(/<\/script/gi, '<\\/script') + '\n</script>\n</body>');
write('preview/github_trending_ranking_codex_V3.html', standalone.replace('if (location.protocol === \'file:\') start();', 'if (true) start();'));
