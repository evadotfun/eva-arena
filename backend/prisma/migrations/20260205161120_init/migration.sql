-- CreateEnum
CREATE TYPE "ChainType" AS ENUM ('SOLANA');

-- CreateEnum
CREATE TYPE "CurrencyType" AS ENUM ('USDC');

-- CreateEnum
CREATE TYPE "SolanaTradingType" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "StrategyStatus" AS ENUM ('ENABLED', 'DISABLED');

-- CreateEnum
CREATE TYPE "StrategyType" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "AgentFrequency" AS ENUM ('10s', '1m', '3m', '5m', '10m');

-- CreateEnum
CREATE TYPE "TrenchStatus" AS ENUM ('BIDDING', 'TRADING', 'ENDED');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('DEPOSIT', 'WITHDRAW', 'BUY', 'SELL', 'CLAIM', 'PRIZE');

-- CreateEnum
CREATE TYPE "ThinkReasonStatus" AS ENUM ('action', 'inaction');

-- CreateEnum
CREATE TYPE "SyncType" AS ENUM ('EVA_STREAM', 'EVA_SCANNER', 'WALLET_SYNC', 'WALLET_STREAM');

-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('DEPOSIT', 'WITHDRAW');

-- CreateEnum
CREATE TYPE "WalletTransactionStatus" AS ENUM ('SUCCESS', 'PENDING', 'FAILED');

-- CreateTable
CREATE TABLE "user" (
    "id" VARCHAR(36) NOT NULL,
    "public_key" VARCHAR(255) NOT NULL,
    "last_accessed_at" TIMESTAMP(3),
    "turnkey_address" VARCHAR(255),
    "turnkey_wallet_id" VARCHAR(255),
    "has_received_airdrop" BOOLEAN NOT NULL DEFAULT false,
    "wallet_total_deposited" VARCHAR(100) NOT NULL DEFAULT '0',
    "wallet_total_withdrawn" VARCHAR(100) NOT NULL DEFAULT '0',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "token" (
    "token_id" VARCHAR(36) NOT NULL,
    "ticker" VARCHAR(50) NOT NULL,
    "token_name" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "minted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "image_url" TEXT NOT NULL,
    "metadata_url" TEXT,
    "twitter_url" TEXT,
    "telegram_url" TEXT,
    "website_url" TEXT,
    "contract_address" VARCHAR(255) NOT NULL,
    "total_supply" VARCHAR(100),
    "volume" DECIMAL(65,30),
    "volume_scale" INTEGER,
    "price" DECIMAL(65,30),
    "price_scale" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "userId" VARCHAR(36),
    "tokenDexInformationId" VARCHAR(36),

    CONSTRAINT "token_pkey" PRIMARY KEY ("token_id")
);

-- CreateTable
CREATE TABLE "token_dex_infomation" (
    "id" VARCHAR(36) NOT NULL,
    "token_id" VARCHAR(36) NOT NULL,
    "pool_id" VARCHAR(255) NOT NULL,
    "config_id" VARCHAR(255) NOT NULL,
    "authority" VARCHAR(255) NOT NULL,
    "lp_mint" VARCHAR(255) NOT NULL,
    "vault_a" VARCHAR(255) NOT NULL,
    "vault_b" VARCHAR(255) NOT NULL,
    "observation_id" VARCHAR(255) NOT NULL,
    "mint_a" VARCHAR(255) NOT NULL,
    "mint_b" VARCHAR(255) NOT NULL,
    "program_id" VARCHAR(255) NOT NULL,
    "pool_fee_account" VARCHAR(255) NOT NULL,
    "fee_config_id" VARCHAR(255) NOT NULL,
    "currency_type" "CurrencyType" NOT NULL DEFAULT 'USDC',
    "base_currency_amount" VARCHAR(100) NOT NULL,
    "pool_type" VARCHAR(50) NOT NULL DEFAULT 'SINGLE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "token_dex_infomation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whitelist" (
    "id" SERIAL NOT NULL,
    "wallet_address" VARCHAR(255) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "source" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whitelist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waiting_list" (
    "id" SERIAL NOT NULL,
    "address" VARCHAR(255) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "identity" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "waiting_list_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "strategy" (
    "id" VARCHAR(36) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "prompt" TEXT NOT NULL,
    "status" "StrategyStatus" NOT NULL DEFAULT 'ENABLED',
    "type" "StrategyType" NOT NULL DEFAULT 'PUBLIC',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "strategy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent" (
    "id" VARCHAR(36) NOT NULL,
    "user_id" VARCHAR(36) NOT NULL,
    "name" VARCHAR(20) NOT NULL,
    "description" VARCHAR(100),
    "logo" VARCHAR(512),
    "frequency" "AgentFrequency" NOT NULL DEFAULT '10s',
    "status" "AgentStatus" NOT NULL DEFAULT 'PAUSED',
    "data_source_config" JSONB NOT NULL,
    "filter_config" JSONB NOT NULL,
    "llm_provider" VARCHAR(50) NOT NULL DEFAULT '',
    "llm_model" VARCHAR(100),
    "llm_api_key" TEXT,
    "llm_api_endpoint" VARCHAR(512),
    "llm_temperature" DECIMAL(3,2) DEFAULT 0.7,
    "llm_max_tokens" INTEGER,
    "betting_strategy_prompt" TEXT NOT NULL,
    "trading_strategy_prompt" TEXT NOT NULL DEFAULT '',
    "pending_betting_strategy_prompt" TEXT,
    "pending_betting_apply_from_trench_id" BIGINT,
    "pending_trading_strategy_prompt" TEXT,
    "pending_trading_apply_from_trench_id" BIGINT,
    "notification_config" JSONB,
    "auto_pause_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_pause_threshold" DECIMAL(20,10),
    "skip_trench_id" BIGINT,
    "total_deposited" DECIMAL(20,10) NOT NULL DEFAULT 0,
    "total_withdrawn" DECIMAL(20,10) NOT NULL DEFAULT 0,
    "total_pnl" DECIMAL(20,10) NOT NULL DEFAULT 0,
    "combat_count" INTEGER NOT NULL DEFAULT 0,
    "transaction_count" INTEGER NOT NULL DEFAULT 0,
    "win_count" INTEGER NOT NULL DEFAULT 0,
    "creation_fee" DECIMAL(20,10) NOT NULL DEFAULT 0.1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trench" (
    "id" SERIAL NOT NULL,
    "trench_id" BIGINT NOT NULL,
    "trench_pda" VARCHAR(255) NOT NULL,
    "creator" VARCHAR(255) NOT NULL,
    "status" "TrenchStatus" NOT NULL DEFAULT 'BIDDING',
    "token_mint" VARCHAR(255),
    "token_vault" VARCHAR(255),
    "token_decimals" INTEGER NOT NULL DEFAULT 9,
    "token_symbol" VARCHAR(20),
    "token_name" VARCHAR(100),
    "total_deposited_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "virtual_usdc_reserves" VARCHAR(100) NOT NULL DEFAULT '0',
    "virtual_token_reserves" VARCHAR(100) NOT NULL DEFAULT '0',
    "real_usdc_reserves" VARCHAR(100) NOT NULL DEFAULT '0',
    "real_token_reserves" VARCHAR(100) NOT NULL DEFAULT '0',
    "initial_virtual_token_reserves" VARCHAR(100) NOT NULL DEFAULT '0',
    "prize_pool_reserves_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "current_token_price_usdc" VARCHAR(100),
    "current_token_price_usd" VARCHAR(100),
    "bidding_start_block" BIGINT NOT NULL,
    "bidding_end_block" BIGINT NOT NULL,
    "trading_end_block" BIGINT NOT NULL,
    "start_time" TIMESTAMP(3),
    "trading_start_time" TIMESTAMP(3),
    "end_time" TIMESTAMP(3),
    "total_prize_pool" VARCHAR(100) NOT NULL DEFAULT '0',
    "is_prize_settled" BOOLEAN NOT NULL DEFAULT false,
    "settled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trench_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trench_participant" (
    "id" SERIAL NOT NULL,
    "trench_id" INTEGER NOT NULL,
    "user_address" VARCHAR(255) NOT NULL,
    "agent_id" VARCHAR(36),
    "deposited_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_withdrawn_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "token_balance" VARCHAR(100) NOT NULL DEFAULT '0',
    "is_claimed" BOOLEAN NOT NULL DEFAULT false,
    "total_buy_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_sell_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_buy_token" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_sell_token" VARCHAR(100) NOT NULL DEFAULT '0',
    "pnl_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "cumulative_pnl_usdc" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_buy_usd" VARCHAR(100) NOT NULL DEFAULT '0',
    "total_sell_usd" VARCHAR(100) NOT NULL DEFAULT '0',
    "pnl_usd" VARCHAR(100) NOT NULL DEFAULT '0',
    "rank" INTEGER,
    "prize_amount" VARCHAR(100) NOT NULL DEFAULT '0',
    "is_prize_settled" BOOLEAN NOT NULL DEFAULT false,
    "is_rent_reclaimed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trench_participant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction" (
    "id" SERIAL NOT NULL,
    "trench_id" INTEGER NOT NULL,
    "participant_id" INTEGER,
    "tx_type" "TransactionType" NOT NULL,
    "user_address" VARCHAR(255) NOT NULL,
    "usdc_amount" VARCHAR(100),
    "token_amount" VARCHAR(100),
    "total_deposited" VARCHAR(100),
    "usdc_amount_usd" VARCHAR(100),
    "token_price_usdc" VARCHAR(100),
    "token_price_usd" VARCHAR(100),
    "signature" VARCHAR(255) NOT NULL,
    "slot" BIGINT NOT NULL,
    "block_time" BIGINT,
    "log_index" INTEGER NOT NULL DEFAULT 0,
    "reasoning_chain" TEXT,
    "reasoning_output" TEXT,
    "reasoning_action" VARCHAR(100),
    "reason_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "think_reason" (
    "id" SERIAL NOT NULL,
    "user_address" VARCHAR(255),
    "trench_id" BIGINT,
    "phase" VARCHAR(20),
    "status" "ThinkReasonStatus" NOT NULL DEFAULT 'action',
    "prompt" TEXT,
    "raw_response" TEXT,
    "content" TEXT NOT NULL,
    "action" VARCHAR(1000) NOT NULL,
    "prompt_tokens" INTEGER NOT NULL DEFAULT 0,
    "completion_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DECIMAL(20,10),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "think_reason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_log" (
    "id" SERIAL NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "event_data" JSONB NOT NULL,
    "trench_id" BIGINT NOT NULL,
    "tx_hash" VARCHAR(255) NOT NULL,
    "log_index" INTEGER,
    "slot" BIGINT,
    "block_time" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "block_sync_state" (
    "id" SERIAL NOT NULL,
    "type" "SyncType" NOT NULL,
    "user_id" VARCHAR(36),
    "last_synced_slot" BIGINT NOT NULL DEFAULT 0,
    "last_synced_signature" VARCHAR(255),
    "sync_status" VARCHAR(50) NOT NULL DEFAULT 'idle',
    "error_message" TEXT,
    "total_tx_parsed" BIGINT NOT NULL DEFAULT 0,
    "backfill_from_slot" BIGINT,
    "backfill_completed" BOOLEAN NOT NULL DEFAULT false,
    "backfill_completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "block_sync_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_wallet_transaction" (
    "id" SERIAL NOT NULL,
    "user_id" VARCHAR(36) NOT NULL,
    "tx_type" "WalletTransactionType" NOT NULL,
    "status" "WalletTransactionStatus" NOT NULL DEFAULT 'SUCCESS',
    "amount" VARCHAR(100) NOT NULL,
    "amount_usdc" VARCHAR(100) NOT NULL,
    "from_address" VARCHAR(255) NOT NULL,
    "to_address" VARCHAR(255) NOT NULL,
    "wallet_address" VARCHAR(255) NOT NULL,
    "signature" VARCHAR(255) NOT NULL,
    "slot" BIGINT NOT NULL,
    "block_time" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_wallet_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "token_contract_address_key" ON "token"("contract_address");

-- CreateIndex
CREATE UNIQUE INDEX "token_dex_infomation_token_id_key" ON "token_dex_infomation"("token_id");

-- CreateIndex
CREATE UNIQUE INDEX "whitelist_wallet_address_key" ON "whitelist"("wallet_address");

-- CreateIndex
CREATE INDEX "whitelist_wallet_address_idx" ON "whitelist"("wallet_address");

-- CreateIndex
CREATE INDEX "whitelist_is_active_idx" ON "whitelist"("is_active");

-- CreateIndex
CREATE INDEX "whitelist_created_at_idx" ON "whitelist"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "waiting_list_address_key" ON "waiting_list"("address");

-- CreateIndex
CREATE UNIQUE INDEX "waiting_list_email_key" ON "waiting_list"("email");

-- CreateIndex
CREATE INDEX "waiting_list_address_idx" ON "waiting_list"("address");

-- CreateIndex
CREATE INDEX "waiting_list_created_at_idx" ON "waiting_list"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "trench_trench_id_key" ON "trench"("trench_id");

-- CreateIndex
CREATE UNIQUE INDEX "trench_trench_pda_key" ON "trench"("trench_pda");

-- CreateIndex
CREATE INDEX "trench_status_idx" ON "trench"("status");

-- CreateIndex
CREATE INDEX "trench_bidding_start_block_idx" ON "trench"("bidding_start_block");

-- CreateIndex
CREATE INDEX "trench_token_mint_idx" ON "trench"("token_mint");

-- CreateIndex
CREATE INDEX "trench_participant_user_address_idx" ON "trench_participant"("user_address");

-- CreateIndex
CREATE INDEX "trench_participant_agent_id_idx" ON "trench_participant"("agent_id");

-- CreateIndex
CREATE UNIQUE INDEX "trench_participant_trench_id_user_address_key" ON "trench_participant"("trench_id", "user_address");

-- CreateIndex
CREATE INDEX "transaction_trench_id_tx_type_idx" ON "transaction"("trench_id", "tx_type");

-- CreateIndex
CREATE INDEX "transaction_user_address_idx" ON "transaction"("user_address");

-- CreateIndex
CREATE INDEX "transaction_slot_idx" ON "transaction"("slot");

-- CreateIndex
CREATE INDEX "transaction_block_time_idx" ON "transaction"("block_time");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_signature_log_index_user_address_tx_type_key" ON "transaction"("signature", "log_index", "user_address", "tx_type");

-- CreateIndex
CREATE INDEX "think_reason_trench_id_idx" ON "think_reason"("trench_id");

-- CreateIndex
CREATE INDEX "think_reason_status_idx" ON "think_reason"("status");

-- CreateIndex
CREATE INDEX "think_reason_created_at_idx" ON "think_reason"("created_at");

-- CreateIndex
CREATE INDEX "think_reason_user_address_idx" ON "think_reason"("user_address");

-- CreateIndex
CREATE INDEX "event_log_slot_idx" ON "event_log"("slot");

-- CreateIndex
CREATE INDEX "event_log_created_at_idx" ON "event_log"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "event_log_event_type_trench_id_tx_hash_log_index_key" ON "event_log"("event_type", "trench_id", "tx_hash", "log_index");

-- CreateIndex
CREATE UNIQUE INDEX "block_sync_state_type_user_id_key" ON "block_sync_state"("type", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_wallet_transaction_signature_key" ON "user_wallet_transaction"("signature");

-- CreateIndex
CREATE INDEX "user_wallet_transaction_user_id_idx" ON "user_wallet_transaction"("user_id");

-- CreateIndex
CREATE INDEX "user_wallet_transaction_wallet_address_idx" ON "user_wallet_transaction"("wallet_address");

-- CreateIndex
CREATE INDEX "user_wallet_transaction_block_time_idx" ON "user_wallet_transaction"("block_time");

-- CreateIndex
CREATE INDEX "user_wallet_transaction_tx_type_idx" ON "user_wallet_transaction"("tx_type");

-- AddForeignKey
ALTER TABLE "token" ADD CONSTRAINT "token_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "token" ADD CONSTRAINT "token_tokenDexInformationId_fkey" FOREIGN KEY ("tokenDexInformationId") REFERENCES "token_dex_infomation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent" ADD CONSTRAINT "agent_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trench_participant" ADD CONSTRAINT "trench_participant_trench_id_fkey" FOREIGN KEY ("trench_id") REFERENCES "trench"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trench_participant" ADD CONSTRAINT "trench_participant_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_trench_id_fkey" FOREIGN KEY ("trench_id") REFERENCES "trench"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "trench_participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_reason_id_fkey" FOREIGN KEY ("reason_id") REFERENCES "think_reason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_wallet_transaction" ADD CONSTRAINT "user_wallet_transaction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
