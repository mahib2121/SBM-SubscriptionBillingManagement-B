-- Allow Google OAuth users to be created without a password hash
ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL;
