import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair, Transaction, Connection } from "@solana/web3.js";
import accounts from "../accounts/accounts";
import { EvaArenaSDK } from "../sdk";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import { currentTrenchId } from "./const";

async function claimTokens(adminKeypair: Keypair, userPubkey: PublicKey) {
    const provider = new anchor.AnchorProvider(
        new anchor.web3.Connection(anchor.web3.clusterApiUrl("devnet")),
        new anchor.Wallet(adminKeypair)
    );
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    const connection = new Connection(anchor.web3.clusterApiUrl("devnet"), "processed");
    const latestBlockhash = await connection.getLatestBlockhash();

    // Check if agent account exists (user has deposited)
    const trench = sdk.getTrenchPDA(currentTrenchId);
    const agentPDA = sdk.getAgentPDA(trench, userPubkey);
    
    console.log('=== Debug Info ===');
    console.log('Trench ID:', currentTrenchId.toString());
    console.log('Trench PDA:', trench.toBase58());
    console.log('User:', userPubkey.toBase58());
    console.log('Agent PDA:', agentPDA.toBase58());

    // Try to fetch agent account using Anchor to validate it's a proper Agent account
    try {
        const agentData = await program.account.agent.fetch(agentPDA);
        console.log('Agent deposited SOL:', agentData.depositedSol.toString());
        console.log('Agent is claimed:', agentData.isClaimed);
        console.log('Agent trench:', agentData.trench.toBase58());
        console.log('Agent authority:', agentData.authority.toBase58());
    } catch (e) {
        console.log(`Skipping user ${userPubkey.toBase58()} - no valid agent account found in trench #${currentTrenchId.toString()}`);
        console.log('Error:', (e as Error).message);
        return;
    }

    const trenchTokenVault = await sdk.getTrenchTokenVault(currentTrenchId);
    const userTokenAccount = await sdk.getUserTokenAccount(currentTrenchId, userPubkey);
    
    // Get token mint from trench account directly instead of deriving
    const trenchAccount = await program.account.trench.fetch(trench);
    const tokenMint = trenchAccount.tokenMint;

    console.log('Claiming tokens for user:', userPubkey.toBase58());
    console.log('Token mint:', tokenMint.toBase58());
    console.log('User token account:', userTokenAccount.toBase58());
    console.log('Trench status:', trenchAccount.status);

    // Create ATA for user if it doesn't exist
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
    console.log('Transaction signature:', signature);
}

async function main() {
    // Admin keypair - the admin can claim tokens on behalf of users
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));

    // Users who deposited SOL and need to claim tokens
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

