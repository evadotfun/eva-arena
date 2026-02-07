import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaSDK } from "../sdk";
import { currentTrenchId } from "./const";

async function main() {
    const admin = accounts.Admin;
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(admin));

    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(adminKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    // Get PDAs
    const globalStatePDA = sdk.getGlobalStatePDA();
    const trenchPDA = sdk.getTrenchPDA(currentTrenchId);

    // Fetch global state to get fee recipient
    const globalState = await program.account.globalState.fetch(globalStatePDA);

    // Build closePool instruction
    const closePoolIx = await program.methods
        .closePool()
        .accounts({
            trench: trenchPDA,
            globalState: globalStatePDA,
            feeRecipient: globalState.feeRecipient,
            admin: adminKeypair.publicKey,
        })
        .instruction();

    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = adminKeypair.publicKey;
    tx.add(closePoolIx);
    tx.sign(adminKeypair);

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Close pool transaction sent: ${sig}`);
}

main().catch((error) => {
    console.error("Error closing pool", error);
    process.exit(1);
});

