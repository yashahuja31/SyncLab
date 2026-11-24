import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildTokensCss } from '../src/design/tokens-css.js';

const target = resolve(import.meta.dirname, '../src/styles/tokens.css');
writeFileSync(target, buildTokensCss());
console.log(`wrote ${target}`);
