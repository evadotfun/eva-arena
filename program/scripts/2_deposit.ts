import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair, Transaction, Connection } from "@solana/web3.js";
import { assert } from "chai";
import accounts from "../accounts/accounts";
import { EvaArenaSDK } from "../sdk";
import { currentTrenchId } from "./const";

const amountToDeposit = new BN(0.5 * 10 ** 9);

async function deposit(user: Keypair, trenchId: BN) {
    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(user));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const dptx = await sdk.deposit(trenchId, amountToDeposit, new BN(1));
    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = user.publicKey;
    tx.add(dptx)
    tx.sign(user)

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Deposit transaction sent: ${sig}`);
}

async function withdraw(user: Keypair, trenchId: BN) {
    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(user));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const wtx = await sdk.withdraw(trenchId, amountToDeposit, new BN(1));
    const tx = new Transaction();
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = user.publicKey;
    tx.add(wtx)
    tx.sign(user)

    const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 });
    console.log(`Deposit transaction sent: ${sig}`);
}

async function main() {
    const users = [accounts.User1, accounts.User2, accounts.User3];
    for (const user of users) {
        const userKeypair = Keypair.fromSecretKey(Uint8Array.from(user));
        await deposit(userKeypair, currentTrenchId);
    }

    // for (const user of users) {
    //     const userKeypair = Keypair.fromSecretKey(Uint8Array.from(user));
    //     await withdraw(userKeypair, currentTrenchId);
    // }
}

main().then(() => {
    console.log("Deposit and withdraw successful");
}).catch((error) => {
    console.error("Error depositing and withdrawing", error);
});