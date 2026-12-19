export interface TestDatabase {
  url: string;
  stop(): Promise<void>;
}

/**
 * Integration tests get a real Postgres with TimescaleDB. In CI we point at the
 * service container through TEST_DATABASE_URL; locally a throwaway container is
 * started so a developer never touches their dev database.
 */
export async function startTestDatabase(): Promise<TestDatabase> {
  const provided = process.env.TEST_DATABASE_URL;
  if (provided) {
    return { url: provided, stop: async () => undefined };
  }
  // Loaded only when a container is really needed: the package pulls in a
  // runtime that is not available on every machine that runs this suite, and a
  // TEST_DATABASE_URL means it is not needed at all.
  const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
  const container = await new PostgreSqlContainer('timescale:2.32.3-pg17')
    .withDatabase('raqeem_test')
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
