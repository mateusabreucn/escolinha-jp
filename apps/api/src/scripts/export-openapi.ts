import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../app.js';
import { loadConfig } from '../config/env.js';
import { createDb } from '../db/client.js';
import { toStableJson } from './openapi-json.js';

const outputPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/api-client/openapi.json',
);

// The spec is generated from route schemas only. The pool is lazy, so no connection is ever opened.
const config = loadConfig({
  APP_ENV: 'test',
  APP_VERSION: '0.0.0',
  LOG_LEVEL: 'fatal',
  DATABASE_URL: 'postgres://openapi:openapi@127.0.0.1:1/openapi',
});
const connection = createDb(config.databaseUrl);
const app = await buildApp({ config, db: connection.db });
await app.ready();

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, toStableJson(app.swagger()));
await app.close();
await connection.close();
console.log(`OpenAPI spec written to ${outputPath}`);
