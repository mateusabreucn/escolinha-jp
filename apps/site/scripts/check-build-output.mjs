import console from 'node:console';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const FORBIDDEN_HOST = '127.0.0.1:3000';
const MANIFESTS = ['routes-manifest.json', 'required-server-files.json'];

const siteDir = fileURLToPath(new URL('..', import.meta.url));
const nextDir = resolve(siteDir, '.next');

for (const manifest of MANIFESTS) {
  const filePath = resolve(nextDir, manifest);
  const content = readFileSync(filePath, 'utf8');
  if (content.includes(FORBIDDEN_HOST)) {
    console.error(
      `[site build check] ${manifest} contains baked API address "${FORBIDDEN_HOST}". ` +
        'Read API_INTERNAL_URL at request time instead of in next.config.ts.',
    );
    process.exit(1);
  }
}
