import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/** Users mirror Keycloak subjects; we never store passwords or tokens here. */
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
});

export const clients = pgTable(
  'clients',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** api | worker | mcp | cli - the fourth permission dimension. */
    surface: text('surface').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('clients_surface_idx').on(table.surface)],
);
