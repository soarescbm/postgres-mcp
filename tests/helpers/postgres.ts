import { PostgreSqlContainer } from '@testcontainers/postgresql';

export type PgVersion = '13' | '14' | '15' | '16';

export type PgHandle = {
  url: string;
  stop: () => Promise<void>;
};

export async function startPg(version: PgVersion = '16'): Promise<PgHandle> {
  const container = await new PostgreSqlContainer(`postgres:${version}-alpine`)
    .withDatabase('postgres_mcp_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  return {
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop({ timeout: 10000 });
    },
  };
}
