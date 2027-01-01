// Copies public/ into the j4den.com site: node scripts/copy-to-site.mjs [folder]
// The folder is ../j4den/frontend/public/assembly unless another one is given.
//
// The site has the typefaces once, in /fonts/, so fonts/ stays out and the copy points there.
// Text files get plain line ends. What is no longer in public/ is removed from the folder.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'public');
const to = resolve(process.argv[2] || join(root, '../j4den/frontend/public/assembly'));
if (!existsSync(dirname(to))) {
    console.error(`There is no folder ${dirname(to)}`);
    process.exit(1);
}

const filesIn = (folder) => (existsSync(folder) ? readdirSync(folder, { recursive: true }) : [])
    .map((name) => name.replaceAll('\\', '/')).filter((name) => statSync(join(folder, name)).isFile());
const files = filesIn(from).filter((name) => !name.startsWith('fonts/'));

for (const name of files) {
    let body = readFileSync(join(from, name));
    if (/\.(html|css|js)$/.test(name)) body = body.toString('utf8').replaceAll('\r\n', '\n').replaceAll('"fonts/', '"/fonts/');
    mkdirSync(dirname(join(to, name)), { recursive: true });
    writeFileSync(join(to, name), body);
}
for (const name of filesIn(to)) if (!files.includes(name)) rmSync(join(to, name));
console.log(`${files.length} files copied to ${to}`);
