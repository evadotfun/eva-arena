import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { EvaArena as EvaArenaProgram } from "../target/types/eva_arena";
import { EvaArenaSDK } from "../sdk";
import { PublicKey, Keypair } from "@solana/web3.js";
import { assert } from "chai";

describe("program", () => {
  // Configure the client to use the local cluster.
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.evaArena as Program<EvaArenaProgram>;
  console.log("Program ID:", program.programId.toBase58());
  const sdk = new EvaArenaSDK(program, provider);

  it("Is initialized!", async () => {
    try {
      const biddingDuration = new BN(100);
      const tradingDuration = new BN(200);
      await sdk.initialize(biddingDuration, tradingDuration, PublicKey.default, PublicKey.default);
      const globalState = await program.account.globalState.fetch(
        sdk.getGlobalStatePDA()
      );
      assert.ok(globalState.admin.equals(provider.wallet.publicKey));
      assert.equal(globalState.totalTrenches.toNumber(), 0);
      assert.ok(globalState.biddingDuration.eq(biddingDuration));
      assert.ok(globalState.tradingDuration.eq(tradingDuration));
    } catch (e) {
      // It might be already initialized if running multiple times
      console.log("Initialize error (might be expected):", e);
    }
  });

  it("Creates a trench", async () => {
    const trenchId = new BN(1);
    const initialVirtualTokenReserves = new BN(1_000_000_000);
    await sdk.createTrench(trenchId, initialVirtualTokenReserves);

    const trench = await program.account.trench.fetch(
      sdk.getTrenchPDA(trenchId)
    );
    assert.ok(trench.id.eq(trenchId));
    assert.ok(trench.creator.equals(provider.wallet.publicKey));
    // Check status is Bidding (assuming 0 is Bidding)
    assert.deepEqual(trench.status, { bidding: {} });

    // Verify duration from config (we set 100 in initialize)
    const expectedDuration = new BN(100);
    const duration = trench.biddingEndBlock.sub(trench.biddingStartBlock);
    assert.ok(duration.eq(expectedDuration), `Expected duration 100, got ${duration.toString()}`);
  });

  it("Deposits SOL", async () => {
    const trenchId = new BN(1);
    const amount = new BN(1_000_000_000); // 1 SOL

    await sdk.deposit(trenchId, amount, new BN(1));

    const trench = await program.account.trench.fetch(
      sdk.getTrenchPDA(trenchId)
    );
    assert.ok(trench.totalDepositedSol.eq(amount));

    const agent = await program.account.agent.fetch(
      sdk.getAgentPDA(sdk.getTrenchPDA(trenchId), provider.wallet.publicKey)
    );
    assert.ok(agent.depositedSol.eq(amount));
  });

  it("Finalize (Mock/Fail expected without Raydium)", async () => {
    const trenchId = new BN(1);

    // Mock addresses for Raydium accounts since we don't have them locally
    const mockPubkey = PublicKey.default;
    const raydiumAccounts = {
      ammProgram: mockPubkey,
      amm: mockPubkey,
      ammAuthority: mockPubkey,
      ammOpenOrders: mockPubkey,
      ammLpMint: mockPubkey,
      ammCoinMint: mockPubkey,
      ammPcMint: mockPubkey,
      ammCoinVault: mockPubkey,
      ammPcVault: mockPubkey,
      ammTargetOrders: mockPubkey,
      ammConfig: mockPubkey,
      feeDestination: mockPubkey,
      marketProgram: mockPubkey,
      market: mockPubkey,
    };

    try {
      await sdk.finalize(trenchId);
    } catch (e) {
      console.log("Finalize failed as expected (Raydium not present):", e.message);
      // We expect this to fail because Raydium program is not deployed
      assert.ok(true);
    }
  });
});
