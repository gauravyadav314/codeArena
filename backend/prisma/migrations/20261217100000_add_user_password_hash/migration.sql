-- Store only bcrypt hashes; legacy seeded users remain password-less until they register.
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT;
