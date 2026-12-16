import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { fillCities, fillStateNames, openDb } from './db.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = await openDb(config.databaseUrl);
  const app = await buildApp(db, config);

  const stop = async (signal: string): Promise<void> => {
    console.log(`${signal} received, shutting down`);
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  console.log(`Fynix Sales is running at http://${config.host}:${config.port}`);

  // Runs once after an upgrade. It is not waited for, so a large table cannot delay the app past its health check.
  void fillStateNames(db)
    .then((filled) => {
      if (filled > 0) console.log(`Worked out the state of ${filled} leads`);
    })
    .catch((error: unknown) => console.error('Could not work out the state of older leads', error));
  void fillCities(db)
    .then((filled) => {
      if (filled > 0) console.log(`Worked out the city of ${filled} leads`);
    })
    .catch((error: unknown) => console.error('Could not work out the city of older leads', error));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
