import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { Keypair, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { currentTrenchId, getEnvPubkey } from "./const";
import {
    ASSOCIATED_TOKEN_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    createAssociatedTokenAccountIdempotentInstruction,
    getOrCreateAssociatedTokenAccount,
    mintTo,
} from "@solana/spl-token";

async function ensureUserUsdc(userKeypair: Keypair, mintAuthority: Keypair, usdcMint: anchor.web3.PublicKey) {
    const connection = new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet"));
    const userUsdcAccount = await getOrCreateAssociatedTokenAccount(
        connection,
        mintAuthority,
        usdcMint,
        userKeypair.publicKey,
        undefined,
        undefined,
        undefined,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );

    if (process.env.MINT_TO_USERS === "1") {
        await mintTo(
            connection,
            mintAuthority,
            usdcMint,
            userUsdcAccount.address,
            mintAuthority.publicKey,
            BigInt(200_000_000),
            [],
            undefined,
            TOKEN_PROGRAM_ID
        );
    }
}

async function buy(userKeypair: Keypair) {
    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(userKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const usdcMint = getEnvPubkey("USDC_MINT");
    const trenchTokenVault = sdk.getTrenchTokenVault(currentTrenchId);
    const trenchUsdcVault = sdk.getTrenchUsdcVault(currentTrenchId, usdcMint);
    const userTokenAccount = sdk.getUserTokenAccount(currentTrenchId, userKeypair.publicKey);
    const userUsdcAccount = sdk.getUserUsdcAccount(usdcMint, userKeypair.publicKey);

    const tokenMint = sdk.getTokenMint(currentTrenchId);
    const createAtaInstruction = createAssociatedTokenAccountIdempotentInstruction(
        userKeypair.publicKey,
        userTokenAccount,
        userKeypair.publicKey,
        tokenMint,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const btx = await sdk.buyUsdc(
        currentTrenchId,
        new BN(50_000_000),
        new BN(150_000_000),
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        new BN(1)
    );

    const tx = new Transaction().add(createAtaInstruction).add(btx);
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.sign(userKeypair);
    await connection.sendRawTransaction(tx.serialize());
}

async function sell(userKeypair: Keypair) {
    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(userKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const usdcMint = getEnvPubkey("USDC_MINT");
    const trenchTokenVault = sdk.getTrenchTokenVault(currentTrenchId);
    const trenchUsdcVault = sdk.getTrenchUsdcVault(currentTrenchId, usdcMint);
    const userTokenAccount = sdk.getUserTokenAccount(currentTrenchId, userKeypair.publicKey);
    const userUsdcAccount = sdk.getUserUsdcAccount(usdcMint, userKeypair.publicKey);

    const tokenBalance = await sdk.getTokenBalance(currentTrenchId, userKeypair.publicKey);
    const btx = await sdk.sellUsdc(
        currentTrenchId,
        tokenBalance,
        new BN(0),
        trenchTokenVault,
        userTokenAccount,
        trenchUsdcVault,
        userUsdcAccount,
        new BN(1)
    );

    const tx = new Transaction().add(btx);
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.sign(userKeypair);
    await connection.sendRawTransaction(tx.serialize());
}

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));
    const usdcMint = getEnvPubkey("USDC_MINT");
    const users = [accounts.User1, accounts.User2, accounts.User3];

    for (const user of users) {
        const userKeypair = Keypair.fromSecretKey(Uint8Array.from(user));
        await ensureUserUsdc(userKeypair, adminKeypair, usdcMint);
        await buy(userKeypair);
    }

    // for (const user of users) {
    //     const userKeypair = Keypair.fromSecretKey(Uint8Array.from(user));
    //     await sell(userKeypair);
    // }
}

main().then(() => {
    console.log("USDC trading done");
}).catch(console.error);
