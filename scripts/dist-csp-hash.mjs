import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../dist/web/index.html', import.meta.url), 'utf8');
const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
if (!match) throw new Error('JSON-LD script not found in dist');
console.log(createHash('sha256').update(match[1]).digest('base64'));
