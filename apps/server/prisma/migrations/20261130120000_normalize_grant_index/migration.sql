-- Fresh databases create the grants table after the original rename migration.
-- RenameIndex
ALTER INDEX IF EXISTS "assistant_connection_grants_connection_id_room_id_member_user_i" RENAME TO "assistant_connection_grants_connection_id_room_id_member_us_key";
