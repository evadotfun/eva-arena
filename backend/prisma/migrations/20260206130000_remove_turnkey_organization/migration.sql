-- DropForeignKey
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_turnkey_organization_id_fkey";

-- AlterTable
ALTER TABLE "user" DROP COLUMN IF EXISTS "turnkey_organization_id";

-- DropTable
DROP TABLE IF EXISTS "turnkey_organization";
