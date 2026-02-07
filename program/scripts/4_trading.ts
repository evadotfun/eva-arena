import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair, Transaction, Connection } from "@solana/web3.js";
import { assert } from "chai";
import accounts from "../accounts/accounts";
import { EvaArenaSDK } from "../sdk";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { currentTrenchId } from "./const";

async function buy(userKeypair: Keypair) {
    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(userKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const trenchTokenVault = await sdk.getTrenchTokenVault(currentTrenchId);
    const userTokenAccount = await sdk.getUserTokenAccount(currentTrenchId, userKeypair.publicKey);

    const tokenMint = await sdk.getTokenMint(currentTrenchId);
    console.log('token mint:', tokenMint.toBase58());

    const createAtaInstruction = createAssociatedTokenAccountIdempotentInstruction(userKeypair.publicKey, userTokenAccount, userKeypair.publicKey, tokenMint);

    const btx = await sdk.buy(currentTrenchId, new BN(0.1 * 10 ** 2), new BN(0.2 * 10 ** 9), trenchTokenVault, userTokenAccount, new BN(1));

    const tx = new Transaction().add(createAtaInstruction).add(btx);
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.sign(userKeypair);
    await connection.sendRawTransaction(tx.serialize());
}

async function sell(userKeypair: Keypair) {
    const provider = new anchor.AnchorProvider(new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")), new anchor.Wallet(userKeypair));
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const trenchTokenVault = await sdk.getTrenchTokenVault(currentTrenchId);
    const userTokenAccount = await sdk.getUserTokenAccount(currentTrenchId, userKeypair.publicKey);

    const tokenMint = await sdk.getTokenMint(currentTrenchId);
    const ataAccount = await getAssociatedTokenAddressSync(tokenMint, userKeypair.publicKey);
    console.log('ata account:', ataAccount.toBase58());

    const tokenBalance = await sdk.getTokenBalance(currentTrenchId, userKeypair.publicKey);

    const btx = await sdk.sell(currentTrenchId, tokenBalance, new BN(0), trenchTokenVault, userTokenAccount, new BN(1));

    const tx = new Transaction().add(btx);
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.sign(userKeypair);
    await connection.sendRawTransaction(tx.serialize());
}

async function main() {
    const accountArray = [accounts.User1, accounts.User2, accounts.User3];

    for (const item of accountArray) {
        const userKeypair = Keypair.fromSecretKey(Uint8Array.from(item));
        await buy(userKeypair);
    }

    // for (const item of accountArray) {
    //     const userKeypair = Keypair.fromSecretKey(Uint8Array.from(item));
    //     await sell(userKeypair);
    // }
}

main().then(() => {
    console.log("Users trading done");
}).catch(console.error);