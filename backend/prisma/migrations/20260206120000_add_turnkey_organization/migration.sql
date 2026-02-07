-- CreateTable
CREATE TABLE "turnkey_organization" (
    "id" VARCHAR(36) NOT NULL,
    "turnkey_organization_id" VARCHAR(255) NOT NULL,
    "wallet_count" INTEGER NOT NULL DEFAULT 0,
    "is_root" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "turnkey_organization_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "turnkey_organization_turnkey_organization_id_key" ON "turnkey_organization" ("turnkey_organization_id");

-- AlterTable
ALTER TABLE "user" ADD COLUMN "turnkey_organization_id" VARCHAR(36);

-- AddForeignKey
ALTER TABLE "user"
ADD CONSTRAINT "user_turnkey_organization_id_fkey" FOREIGN KEY ("turnkey_organization_id") REFERENCES "turnkey_organization" ("id") ON DELETE SET NULL ON UPDATE CASCADE;