import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArenaUsdc as EvaArenaUsdcProgram } from "../target/types/eva_arena_usdc";
import { Keypair, PublicKey, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaUsdcSDK } from "../sdk-usdc";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { currentTrenchId } from "./const";

async function claimTokens(adminKeypair: Keypair, userPubkey: PublicKey) {
    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArenaUsdc as Program<EvaArenaUsdcProgram>;
    const sdk = new EvaArenaUsdcSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    const trench = sdk.getTrenchPDA(currentTrenchId);
    const agentPDA = sdk.getAgentPDA(trench, userPubkey);

    try {
        const agentData = await program.account.agent.fetch(agentPDA);
        console.log("Agent deposited USDC:", agentData.depositedUsdc.toString());
    } catch (e) {
        console.log(`Skipping user ${userPubkey.toBase58()} - no agent account found`);
        return;
    }

    const trenchTokenVault = sdk.getTrenchTokenVault(currentTrenchId);
    const userTokenAccount = sdk.getUserTokenAccount(currentTrenchId, userPubkey);

    const trenchAccount = await program.account.trench.fetch(trench);
    const tokenMint = trenchAccount.tokenMint;

    const createAtaInstruction = createAssociatedTokenAccountIdempotentInstruction(
        adminKeypair.publicKey,
        userTokenAccount,
        userPubkey,
        tokenMint
    );

    const claimInstruction = await sdk.claimTokens(
        currentTrenchId,
        userPubkey,
        trenchTokenVault,
        userTokenAccount
    );

    const tx = new Transaction().add(createAtaInstruction).add(claimInstruction);
    tx.recentBlockhash = latestBlockhash.blockhash;
    tx.feePayer = adminKeypair.publicKey;
    tx.sign(adminKeypair);

    const signature = await connection.sendRawTransaction(tx.serialize());
    console.log("Transaction signature:", signature);
}

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));
    const userAccounts = [
        accounts.User1,
        // accounts.User2,
        // accounts.User3,
    ];

    for (const userAccount of userAccounts) {
        const userKeypair = Keypair.fromSecretKey(Uint8Array.from(userAccount));
        await claimTokens(adminKeypair, userKeypair.publicKey);
    }
}

main().then(() => {
    console.log("Claim tokens done");
}).catch(console.error);
