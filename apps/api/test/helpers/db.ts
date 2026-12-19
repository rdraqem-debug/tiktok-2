import { PostgreSqlContainer } from '@testcontainers/postgresql';

export interface TestDatabase {
  url: string;
  stop(): Promise<void>;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const provided = process.env.TEST_DATABASE_URL;
  if (provided) {
    return { url: provided, stop: async () => undefined };
  }
  // Loaded only when a container is really needed: the package pulls in a
  // runtime that is not available on every machine that runs this suite, and a
  // TEST_DATABASE_URL means it is not needed at all.
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('timescale/timescaledb:2.32.3-pg17')
    .withDatabase('raqeem_api_test')
    .withUsername('raqeem')
    .withPassword('raqeem')
    .start();
  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}
