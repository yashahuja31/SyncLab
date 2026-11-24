-- Optional Clerk sign-in (D25): accounts linked to a Clerk user have no local password.
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN "clerk_id" VARCHAR(64);
CREATE UNIQUE INDEX "users_clerk_id_key" ON "users"("clerk_id");
