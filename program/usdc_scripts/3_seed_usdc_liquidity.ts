import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { Keypair } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { currentTrenchId, getEnvPubkey } from "./const";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount } from "@solana/spl-token";

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));
    const usdcMint = getEnvPubkey("USDC_MINT");

    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const connection = new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet"), "processed");

    const adminUsdcAccount = await getOrCreateAssociatedTokenAccount(
        connection,
        adminKeypair,
        usdcMint,
        adminKeypair.publicKey,
        undefined,
        undefined,
        undefined,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const trenchUsdcVault = sdk.getTrenchUsdcVault(currentTrenchId, usdcMint);
    const seedAmount = new BN(process.env.SEED_USDC_AMOUNT ?? "500000000");

    const seedIx = await sdk.seedUsdcLiquidity(
        currentTrenchId,
        seedAmount,
        trenchUsdcVault,
        adminUsdcAccount.address
    );

    const tx = new anchor.web3.Transaction().add(seedIx);
    await provider.sendAndConfirm(tx);

    console.log("Seeded USDC liquidity:", seedAmount.toString());
}

main().catch((error) => {
    console.error("Error seeding USDC liquidity", error);
    process.exit(1);
});
