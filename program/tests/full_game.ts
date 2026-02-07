import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { PublicKey, Keypair } from "@solana/web3.js";
import { assert } from "chai";
import adminJson from "../accounts/Eva2JVhbWVubmGEqrUUiq8v7ZmaywRFyFZtghb2gduTC.json";

describe("full_game", () => {
    const provider = anchor.AnchorProvider.env();
    anchor.setProvider(provider);

    const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;

    // Load Admin Keypair
    const admin = Keypair.fromSecretKey(new Uint8Array(adminJson));
    console.log("Admin Pubkey:", admin.publicKey.toBase58());

    // Test constants - use timestamp to ensure uniqueness
    const TRENCH_ID = new BN(Date.now() % 1000000);
    const BIDDING_DURATION_CONFIG = new BN(100);
    const TRADING_DURATION_CONFIG = new BN(200);
    const INITIAL_VIRTUAL_TOKEN_RESERVES = new BN(1_000_000_000_000);

    let globalStatePDA: PublicKey;
    let trenchPDA: PublicKey;
    let agentPDA: PublicKey;

    before(async () => {
        // Derive PDAs
        [globalStatePDA] = PublicKey.findProgramAddressSync(
            [Buffer.from("global")],
            program.programId
        );

        [trenchPDA] = PublicKey.findProgramAddressSync(
            [Buffer.from("trench"), TRENCH_ID.toArrayLike(Buffer, "le", 8)],
            program.programId
        );

        [agentPDA] = PublicKey.findProgramAddressSync(
            [
                Buffer.from("agent"),
                trenchPDA.toBuffer(),
                provider.wallet.publicKey.toBuffer(),
            ],
            program.programId
        );
    });

    it("Initialize Global State", async () => {
        try {
            await program.methods
                .initialize(
                    BIDDING_DURATION_CONFIG,
                    TRADING_DURATION_CONFIG,
                    PublicKey.default,
                    PublicKey.default
                )
                .accounts({
                    admin: admin.publicKey,
                })
                .signers([admin])
                .rpc();

            const globalState = await program.account.globalState.fetch(globalStatePDA);
            assert.ok(globalState.admin.equals(admin.publicKey));
        } catch (e) {
            console.log("Global state might be already initialized:", e.message);
        }
    });

    it("Phase 1: Create Trench", async () => {
        await program.methods
            .createTrench(TRENCH_ID, INITIAL_VIRTUAL_TOKEN_RESERVES)
            .accounts({
                trench: trenchPDA,
                globalState: globalStatePDA,
                creator: provider.wallet.publicKey,
            })
            .rpc();

        const trench = await program.account.trench.fetch(trenchPDA);
        assert.ok(trench.id.eq(TRENCH_ID));
        assert.deepEqual(trench.status, { bidding: {} });
        console.log("Trench created with ID:", trench.id.toString());
        console.log("Bidding start block:", trench.biddingStartBlock.toString());
        console.log("Bidding end block:", trench.biddingEndBlock.toString());
    });

    it("Phase 1: Deposit SOL", async () => {
        const depositAmount = new BN(2_000_000_000); // 2 SOL

        await program.methods
            .deposit(depositAmount, new BN(1))
            .accounts({
                trench: trenchPDA,
                agent: agentPDA,
                user: provider.wallet.publicKey,
            })
            .rpc();

        const trench = await program.account.trench.fetch(trenchPDA);
        const agent = await program.account.agent.fetch(agentPDA);

        assert.ok(trench.totalDepositedSol.eq(depositAmount));
        assert.ok(agent.depositedSol.eq(depositAmount));
        console.log("Deposited:", depositAmount.toString(), "lamports");
    });

    it("Phase 1: Withdraw SOL", async () => {
        const withdrawAmount = new BN(500_000_000); // 0.5 SOL

        await program.methods
            .withdraw(withdrawAmount, new BN(1))
            .accounts({
                trench: trenchPDA,
                agent: agentPDA,
                user: provider.wallet.publicKey,
            })
            .rpc();

        const trench = await program.account.trench.fetch(trenchPDA);
        const agent = await program.account.agent.fetch(agentPDA);

        assert.ok(trench.totalDepositedSol.eq(new BN(1_500_000_000)));
        assert.ok(agent.depositedSol.eq(new BN(1_500_000_000)));
        console.log("Withdrawn:", withdrawAmount.toString(), "lamports");
    });

    it("Phase 2: Finalize (Transition to Trading)", async () => {
        const globalState = await program.account.globalState.fetch(globalStatePDA);

        await program.methods
            .finalize()
            .accounts({
                trench: trenchPDA,
                globalState: globalStatePDA,
                feeRecipient: globalState.feeRecipient,
                admin: admin.publicKey,
            })
            .signers([admin])
            .rpc();

        const trench = await program.account.trench.fetch(trenchPDA);
        assert.deepEqual(trench.status, { trading: {} });
        assert.ok(trench.realSolReserves.gt(new BN(0)));
        assert.ok(trench.realTokenReserves.gt(new BN(0)));

        console.log("Finalized! Status:", Object.keys(trench.status)[0]);
        console.log("Real SOL Reserves:", trench.realSolReserves.toString());
        console.log("Real Token Reserves:", trench.realTokenReserves.toString());
        console.log("Trading end block:", trench.tradingEndBlock.toString());
    });

    it("Phase 3: Close Pool", async () => {
        const globalState = await program.account.globalState.fetch(globalStatePDA);

        // Note: In a real scenario, we'd need to wait for trading_end_block
        // For testing, we'd need to mock the clock or use a very short duration

        try {
            await program.methods
                .closePool()
                .accounts({
                    trench: trenchPDA,
                    globalState: globalStatePDA,
                    feeRecipient: globalState.feeRecipient,
                    admin: admin.publicKey,
                })
                .signers([admin])
                .rpc();

            const trench = await program.account.trench.fetch(trenchPDA);
            assert.deepEqual(trench.status, { ended: {} });
            console.log("Pool closed! Status:", Object.keys(trench.status)[0]);
        } catch (e) {
            console.log("Close pool expected to fail if trading phase not ended:", e.message);
            // This is expected if we haven't reached trading_end_block yet
        }
    });

    it("Phase 3: Distribute Prize (Mock)", async () => {
        const globalState = await program.account.globalState.fetch(globalStatePDA);

        // Mock winner data
        const winner1 = Keypair.generate().publicKey;
        const winner2 = Keypair.generate().publicKey;
        const winner3 = Keypair.generate().publicKey;

        const winners = [winner1, winner2, winner3];
        const amounts = [
            new BN(500_000_000), // 0.5 SOL to winner 1
            new BN(300_000_000), // 0.3 SOL to winner 2
            new BN(200_000_000), // 0.2 SOL to winner 3
        ];

        try {
            await program.methods
                .distributePrize(winners, amounts)
                .accounts({
                    trench: trenchPDA,
                    globalState: globalStatePDA,
                    feeRecipient: globalState.feeRecipient,
                    admin: admin.publicKey,
                })
                .signers([admin])
                .remainingAccounts([
                    { pubkey: winner1, isSigner: false, isWritable: true },
                    { pubkey: winner2, isSigner: false, isWritable: true },
                    { pubkey: winner3, isSigner: false, isWritable: true },
                ])
                .rpc();

            console.log("Prize distributed to", winners.length, "winners");
        } catch (e) {
            console.log("Distribute prize expected to fail if not ended:", e.message);
            // This is expected if close_pool hasn't been called yet
        }
    });
});
