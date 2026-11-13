import { ConfigError, loadConfig, type AppConfig } from './config/env.js';
import { buildApp } from './app.js';
import { createDb } from './db/client.js';

let config: AppConfig;
try {
  config = loadConfig(process.env);
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
}

const connection = createDb(config.databaseUrl);
const app = await buildApp({ config, db: connection.db });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app
      .close()
      .then(() => connection.close())
      .then(() => process.exit(0));
  });
}

await app.listen({ host: config.host, port: config.port });
