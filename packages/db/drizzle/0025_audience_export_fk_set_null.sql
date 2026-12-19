-- Disconnecting a platform must not be blocked by the exports that pointed at it.
-- The export row keeps its history and its connection reference goes null.
alter table audience_exports drop constraint if exists audience_exports_connection_id_fkey;
alter table audience_exports
  add constraint audience_exports_connection_id_fkey
  foreign key (connection_id) references platform_connections(id) on delete set null;
