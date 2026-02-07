-- CreateTable
CREATE TABLE "turnkey_master_wallet" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "wallet_id" VARCHAR(255) NOT NULL,
    "next_account_index" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "turnkey_master_wallet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "turnkey_master_wallet_wallet_id_key" ON "turnkey_master_wallet" ("wallet_id");
