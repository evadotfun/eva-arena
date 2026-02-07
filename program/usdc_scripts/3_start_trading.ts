import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { Keypair, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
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

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const ftx = await sdk.finalize(currentTrenchId);
    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = adminKeypair.publicKey;
    tx.add(ftx);
    tx.sign(adminKeypair);

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Finalize transaction sent: ${sig}`);
}

main().catch((error) => {
    console.error("Error starting USDC trading", error);
    process.exit(1);
});
