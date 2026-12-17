/**
 * Dev without Docker/Mongo: starts an in-memory MongoDB, seeds it, then starts the API.
 * Data is lost when the process stops. Run without --watch: a restart would wipe the data.
 * Use `npm run dev` with a real MONGO_URI for persistence and auto-restart.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
const uri = mongod.getUri('capms');
process.env.MONGO_URI = uri;

// Seed before the API listens so no request ever sees a half-seeded database.
const { seed } = await import('./seed/seed.js');
await mongoose.connect(uri);
await seed();
await mongoose.disconnect();

const { start } = await import('./server.js');
await start(uri);
console.log(`\nIn-memory MongoDB at ${uri} (seeded). Data resets on restart.\n`);

const stop = async () => {
  await mongod.stop().catch(() => {});
};
process.on('exit', stop);
