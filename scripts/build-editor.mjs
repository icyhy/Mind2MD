import { build } from 'esbuild';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const output = 'src/Mind2MD/Web';
const result = await build({
  entryPoints: ['src/editor/app.js'], outfile: path.join(output, 'editor.js'),
  format: 'iife', target: 'es2022', bundle: true, minify: true, legalComments: 'eof', metafile: true
});

// The shipped bundle includes transitive dependencies such as individual D3 modules.
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = [];
for (const directory of [...packages].sort()) {
  const metadata = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  const files = (await readdir(directory)).filter(name => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name));
  const licenses = await Promise.all(files.map(name => readFile(path.join(directory, name), 'utf8')));
  notices.push([metadata.name + ' ' + metadata.version, metadata.license, ...licenses].join('\n'));
}
await writeFile(path.join(output, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'));

