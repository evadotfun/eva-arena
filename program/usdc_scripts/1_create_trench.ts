import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import * as anchor from "@coral-xyz/anchor";
import accounts from "../accounts/accounts";
import { Keypair } from "@solana/web3.js";
import { currentTrenchId } from "./const";

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));

    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const initialVirtualTokenReserves = new BN(1_000_000_000_000);
    await sdk.createTrench(currentTrenchId, initialVirtualTokenReserves);
    console.log("USDC trench created:", currentTrenchId.toString());
}

main().catch((error) => {
    console.error("Error creating USDC trench", error);
    process.exit(1);
});
