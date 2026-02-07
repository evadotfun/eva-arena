import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { EvaArenaSDK } from "../sdk";
import { PublicKey, Keypair, SystemProgram } from "@solana/web3.js";
import { assert } from "chai";
import {
    createMint,
    createAccount,
    mintTo,
    getAccount,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";

describe("bonding_curve", () => {
    const provider = anchor.AnchorProvider.env();
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
    const sdk = new EvaArenaSDK(program, provider);

    let mint: PublicKey;
    let trenchTokenVault: PublicKey;
    let userTokenAccount: PublicKey;
    let user: Keypair;

    // Constants
    const TRENCH_ID = new BN(2); // Use a different ID from program.ts
    const INITIAL_VIRTUAL_TOKEN_RESERVES = new BN(1_000_000_000_000); // 1T virtual tokens

    before(async () => {
        // Setup a user
        user = Keypair.generate();
        await provider.connection.requestAirdrop(user.publicKey, 10 * anchor.web3.LAMPORTS_PER_SOL);

        // Wait for airdrop
        await new Promise((resolve) => setTimeout(resolve, 1000));
    });

    it("Initialize Program", async () => {
        try {
            // Initialize with some reasonable defaults for testing
            await sdk.initialize(new BN(100), new BN(200), PublicKey.default, PublicKey.default);
        } catch (e) {
            // Ignore if already initialized
        }
    });

    it("Create Trench", async () => {
        const trenchPDA = sdk.getTrenchPDA(TRENCH_ID);
        console.log("Trench PDA:", trenchPDA.toBase58());

        await sdk.createTrench(TRENCH_ID, INITIAL_VIRTUAL_TOKEN_RESERVES);

        const trench = await program.account.trench.fetch(trenchPDA);
        assert.ok(trench.id.eq(TRENCH_ID));
        assert.ok(trench.initialVirtualTokenReserves.eq(INITIAL_VIRTUAL_TOKEN_RESERVES));
    });

    it("Deposit SOL", async () => {
        const amount = new BN(1_000_000_000); // 1 SOL
        await sdk.deposit(TRENCH_ID, amount, new BN(1));

        const trench = await program.account.trench.fetch(
            sdk.getTrenchPDA(TRENCH_ID)
        );
        assert.ok(trench.totalDepositedSol.eq(amount));
    });

    it("Finalize Trench", async () => {
        // We need to setup the token environment before finalizing because finalize assumes tokens exist?
        // Actually finalize calculates reserves but doesn't transfer tokens unless we added that logic.
        // In my implementation of finalize:
        // `trench.real_token_reserves = tokens_for_lp;`
        // It doesn't actually mint tokens or check for a vault.

        await sdk.finalize(TRENCH_ID);

        const trench = await program.account.trench.fetch(
            sdk.getTrenchPDA(TRENCH_ID)
        );
        assert.deepEqual(trench.status, { trading: {} });
        assert.ok(trench.realSolReserves.gt(new BN(0)));
        assert.ok(trench.realTokenReserves.gt(new BN(0)));
    });

    it("Buy Tokens", async () => {
        // Setup Token Environment for Buy
        // We need a mint and a vault for the trench.
        // Since the program doesn't create the mint, we create one for testing.
        const payer = (provider.wallet as any).payer;
        mint = await createMint(
            provider.connection,
            payer,
            provider.wallet.publicKey,
            null,
            6
        );

        const trenchPDA = sdk.getTrenchPDA(TRENCH_ID);

        // Create Trench Token Vault (ATA of Trench PDA)
        // Note: In a real scenario, this vault should have been funded during finalize or creation.
        // Since my finalize didn't mint tokens, I need to mint them here to simulate the "pre-funded" state.

        // We need to find the ATA address manually because createAccount helper might not work with PDA signer easily?
        // Actually we can just create an account owned by the trench PDA.
        // Or simpler: use an ATA.

        // Let's use getAssociatedTokenAddress
        const spl = await import("@solana/spl-token");
        // Create the vault account using getOrCreateAssociatedTokenAccount to handle PDA owner (off-curve)
        const trenchTokenAccountInfo = await spl.getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            mint,
            trenchPDA,
            true // allowOwnerOffCurve
        );
        trenchTokenVault = trenchTokenAccountInfo.address;

        // Mint tokens to the vault (Simulate LP tokens + supply)
        const trench = await program.account.trench.fetch(trenchPDA);
        const initialSupply = trench.realTokenReserves; // Use real reserves as available supply
        await mintTo(
            provider.connection,
            payer,
            mint,
            trenchTokenVault,
            provider.wallet.publicKey,
            BigInt(initialSupply.toString())
        );

        // Create User Token Account
        const userTokenAccountInfo = await spl.getOrCreateAssociatedTokenAccount(
            provider.connection,
            payer,
            mint,
            provider.wallet.publicKey
        );
        userTokenAccount = userTokenAccountInfo.address;

        // Perform Buy
        const buyAmountSol = new BN(100_000_000); // 0.1 SOL
        const maxSolCost = new BN(200_000_000); // Slippage tolerance

        // We need to call program.methods.buy directly because SDK buy is incomplete
        await sdk.buy(
            TRENCH_ID,
            buyAmountSol,
            maxSolCost,
            trenchTokenVault,
            userTokenAccount,
            new BN(1)
        );

        // Verify
        const userAccount = await getAccount(provider.connection, userTokenAccount);
        assert.ok(userAccount.amount > BigInt(0));
        console.log("User bought tokens:", userAccount.amount.toString());
    });

    it("Sell Tokens", async () => {
        // Get user balance
        const userAccountBefore = await getAccount(provider.connection, userTokenAccount);
        const sellAmount = new BN(userAccountBefore.amount.toString()); // Sell all
        const minSolOutput = new BN(0); // No slippage protection for test

        await sdk.sell(
            TRENCH_ID,
            sellAmount,
            minSolOutput,
            trenchTokenVault,
            userTokenAccount,
            new BN(1)
        );

        // Verify
        const userAccountAfter = await getAccount(provider.connection, userTokenAccount);
        assert.equal(userAccountAfter.amount, BigInt(0));
        console.log("User sold all tokens");
    });
});
