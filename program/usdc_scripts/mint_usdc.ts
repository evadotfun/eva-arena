import * as anchor from "@coral-xyz/anchor";
import { Keypair } from "@solana/web3.js";
import {
    ASSOCIATED_TOKEN_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    createMint,
    getOrCreateAssociatedTokenAccount,
    mintTo,
} from "@solana/spl-token";
import accounts from "../accounts/accounts";

async function main() {
    const adminKeypair = Keypair.fromSecretKey(Uint8Array.from(accounts.Admin));
    const connection = new anchor.web3.Connection(
        anchor.web3.clusterApiUrl("devnet"),
        "confirmed"
    );
    
    console.log("Admin pubkey:", adminKeypair.publicKey.toBase58());
    
    const adminBalance = await connection.getBalance(adminKeypair.publicKey);
    console.log("Admin balance:", adminBalance / anchor.web3.LAMPORTS_PER_SOL, "SOL");
    
    if (adminBalance < 1 * anchor.web3.LAMPORTS_PER_SOL) {
        console.log("Requesting airdrop...");
        const sig = await connection.requestAirdrop(
            adminKeypair.publicKey,
            2 * anchor.web3.LAMPORTS_PER_SOL
        );
        await connection.confirmTransaction(sig, "confirmed");
        console.log("Airdrop confirmed");
    }

    console.log("Creating mint with TOKEN_PROGRAM_ID:", TOKEN_PROGRAM_ID.toBase58());
    
    // Generate a new keypair for the mint to ensure it's fresh
    const mintKeypair = Keypair.generate();
    
    const mint = await createMint(
        connection,
        adminKeypair,
        adminKeypair.publicKey,
        null,
        6,
        mintKeypair,
        { commitment: "confirmed" },
        TOKEN_PROGRAM_ID
    );

    console.log("Mint created:", mint.toBase58());
    
    // Verify mint account exists and is owned by TOKEN_PROGRAM_ID
    const mintInfo = await connection.getAccountInfo(mint);
    if (!mintInfo) {
        throw new Error("Mint account not found after creation");
    }
    console.log("Mint owner:", mintInfo.owner.toBase58());
    
    if (!mintInfo.owner.equals(TOKEN_PROGRAM_ID)) {
        throw new Error(`Mint is owned by ${mintInfo.owner.toBase58()}, expected ${TOKEN_PROGRAM_ID.toBase58()}`);
    }

    console.log("Creating associated token account...");
    
    const adminUsdcAccount = await getOrCreateAssociatedTokenAccount(
        connection,
        adminKeypair,
        mint,
        adminKeypair.publicKey,
        false,
        "confirmed",
        { commitment: "confirmed" },
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
    );

    console.log("ATA created:", adminUsdcAccount.address.toBase58());

    const mintAmount = BigInt(process.env.MINT_AMOUNT ?? "100000000000000");
    console.log("Minting", mintAmount.toString(), "tokens...");
    
    await mintTo(
        connection,
        adminKeypair,
        mint,
        adminUsdcAccount.address,
        adminKeypair.publicKey,
        mintAmount,
        [],
        { commitment: "confirmed" },
        TOKEN_PROGRAM_ID
    );

    console.log("\n=== SUCCESS ===");
    console.log("USDC_MINT:", mint.toBase58());
    console.log("USDC_FEE_RECIPIENT:", adminUsdcAccount.address.toBase58());
    console.log("MINT_AMOUNT:", mintAmount.toString());
}

main().catch((error) => {
    console.error("Error creating USDC mint", error);
    process.exit(1);
});
