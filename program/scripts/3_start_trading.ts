import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair, Transaction, Connection } from "@solana/web3.js";
import { assert } from "chai";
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

    const ftx = await sdk.finalize(currentTrenchId);
    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = adminKeypair.publicKey;
    tx.add(ftx)
    tx.sign(adminKeypair)

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Finalize transaction sent: ${sig}`);
}

main().catch((error) => {
    console.error("Error starting trading", error);
    process.exit(1);
});