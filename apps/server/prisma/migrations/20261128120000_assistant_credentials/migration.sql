CREATE TABLE "assistant_connections" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(24) NOT NULL,
    "model" VARCHAR(128) NOT NULL,
    "encrypted_api_key" TEXT NOT NULL,
    "iv" VARCHAR(32) NOT NULL,
    "auth_tag" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_connections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assistant_connection_grants" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "member_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_connection_grants_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "assistant_connection_grants_connection_id_room_id_member_user_id_key"
    ON "assistant_connection_grants"("connection_id", "room_id", "member_user_id");
CREATE UNIQUE INDEX "assistant_connection_grants_one_room_wide_key"
    ON "assistant_connection_grants"("connection_id", "room_id")
    WHERE "member_user_id" IS NULL;
CREATE INDEX "assistant_connections_owner_id_idx" ON "assistant_connections"("owner_id");
CREATE INDEX "assistant_connection_grants_room_id_member_user_id_idx"
    ON "assistant_connection_grants"("room_id", "member_user_id");

ALTER TABLE "assistant_connections"
    ADD CONSTRAINT "assistant_connections_owner_id_fkey"
    FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assistant_connection_grants"
    ADD CONSTRAINT "assistant_connection_grants_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "assistant_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assistant_connection_grants"
    ADD CONSTRAINT "assistant_connection_grants_room_id_fkey"
    FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assistant_connection_grants"
    ADD CONSTRAINT "assistant_connection_grants_member_user_id_fkey"
    FOREIGN KEY ("member_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
