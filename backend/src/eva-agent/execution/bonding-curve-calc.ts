import { BN } from '@coral-xyz/anchor';

/**
 * Eva Arena Bonding Curve 计算器
 * 基于合约中的 AMM 实现 (恒定乘积公式 x*y=k)
 */
export class BondingCurveCalc {
  virtualUsdcReserves: BN;
  virtualTokenReserves: BN;
  realUsdcReserves: BN;
  realTokenReserves: BN;

  // 费率: 1% (100 bps)
  static readonly FEE_RATE_BPS = 100;
  static readonly BASIS_POINTS = 10000;

  constructor(props: {
    virtualUsdcReserves: BN;
    virtualTokenReserves: BN;
    realUsdcReserves: BN;
    realTokenReserves: BN;
  }) {
    this.virtualUsdcReserves = props.virtualUsdcReserves;
    this.virtualTokenReserves = props.virtualTokenReserves;
    this.realUsdcReserves = props.realUsdcReserves;
    this.realTokenReserves = props.realTokenReserves;
  }

  /**
   * 获取当前储备情况
   */
  getReserves() {
    return {
      virtualUsdcReserves: this.virtualUsdcReserves,
      virtualTokenReserves: this.virtualTokenReserves,
      realUsdcReserves: this.realUsdcReserves,
      realTokenReserves: this.realTokenReserves,
    };
  }

  /**
   * 计算购买指定数量 token 需要的 USDC (不含手续费)
   * 公式: usdc_needed = k / (virtual_token - tokens) - virtual_usdc
   * @param tokens 要购买的 token 数量 (raw, 最小单位)
   * @returns 需要的 USDC 数量 (atomic units)
   */
  getBuyPrice(tokens: BN): BN | null {
    if (tokens.lte(new BN(0)) || tokens.gt(this.virtualTokenReserves)) {
      return null;
    }

    // k = virtual_usdc * virtual_token
    const k = this.virtualUsdcReserves.mul(this.virtualTokenReserves);
    // new_virtual_token = virtual_token - tokens
    const newVirtualTokenReserves = this.virtualTokenReserves.sub(tokens);

    if (newVirtualTokenReserves.lte(new BN(0))) {
      return null;
    }

    // new_virtual_usdc = k / new_virtual_token + 1 (向上取整)
    const newVirtualUsdcReserves = k
      .div(newVirtualTokenReserves)
      .add(new BN(1));
    // usdc_needed = new_virtual_usdc - virtual_usdc
    const usdcNeeded = newVirtualUsdcReserves.sub(this.virtualUsdcReserves);

    return usdcNeeded;
  }

  /**
   * 计算给定 USDC 能购买多少 token
   * 反向计算: 给定 usdc_in，求 token_out
   * 公式: token_out = virtual_token - k / (virtual_usdc + usdc_in)
   * @param usdcAmount USDC 数量 (atomic units, 不含手续费的净额)
   * @returns 能购买的 token 数量 (raw, 最小单位)
   */
  calculateBuyAmountOut(usdcAmount: BN): BN {
    if (usdcAmount.lte(new BN(0))) {
      return new BN(0);
    }

    // k = virtual_usdc * virtual_token
    const k = this.virtualUsdcReserves.mul(this.virtualTokenReserves);
    // new_virtual_usdc = virtual_usdc + usdc_in
    const newVirtualUsdcReserves = this.virtualUsdcReserves.add(usdcAmount);
    // new_virtual_token = k / new_virtual_usdc
    const newVirtualTokenReserves = k.div(newVirtualUsdcReserves);
    // tokens_out = virtual_token - new_virtual_token
    let tokensOut = this.virtualTokenReserves.sub(newVirtualTokenReserves);

    // 不能超过真实 token 储备
    if (tokensOut.gt(this.realTokenReserves)) {
      tokensOut = this.realTokenReserves;
    }

    return tokensOut;
  }

  /**
   * 计算给定总 USDC (含手续费) 能购买多少 token
   * @param totalUsdcWithFee 总 USDC 数量 (atomic units, 含 1% 手续费)
   * @returns 能购买的 token 数量 (raw, 最小单位)
   */
  calculateBuyAmountOutWithFee(totalUsdcWithFee: BN): BN {
    // 手续费 = total * fee_rate / (basis_points + fee_rate)
    // 净额 = total - fee = total * basis_points / (basis_points + fee_rate)
    // 简化: 净额 ≈ total * 10000 / 10100
    const netUsdc = totalUsdcWithFee
      .mul(new BN(BondingCurveCalc.BASIS_POINTS))
      .div(
        new BN(BondingCurveCalc.BASIS_POINTS + BondingCurveCalc.FEE_RATE_BPS),
      );

    return this.calculateBuyAmountOut(netUsdc);
  }

  /**
   * 计算卖出指定数量 token 能获得的 USDC (不含手续费)
   * @param tokens 要卖出的 token 数量 (raw, 最小单位)
   * @returns 能获得的 USDC 数量 (atomic units)
   */
  getSellPrice(tokens: BN): BN | null {
    if (tokens.lte(new BN(0))) {
      return null;
    }

    // k = virtual_usdc * virtual_token
    const k = this.virtualUsdcReserves.mul(this.virtualTokenReserves);
    // new_virtual_token = virtual_token + tokens
    const newVirtualTokenReserves = this.virtualTokenReserves.add(tokens);
    // new_virtual_usdc = k / new_virtual_token
    const newVirtualUsdcReserves = k.div(newVirtualTokenReserves);
    // usdc_received = virtual_usdc - new_virtual_usdc
    let usdcReceived = this.virtualUsdcReserves.sub(newVirtualUsdcReserves);

    // 不能超过真实 USDC 储备
    if (usdcReceived.gt(this.realUsdcReserves)) {
      usdcReceived = this.realUsdcReserves;
    }

    return usdcReceived;
  }

  /**
   * 计算卖出指定数量 token 能获得的 USDC (扣除手续费后)
   * @param tokens 要卖出的 token 数量 (raw, 最小单位)
   * @returns 扣除手续费后能获得的 USDC 数量 (atomic units)
   */
  getSellPriceAfterFee(tokens: BN): BN | null {
    const grossUsdc = this.getSellPrice(tokens);
    if (!grossUsdc) return null;

    // 扣除 1% 手续费
    const fee = grossUsdc
      .mul(new BN(BondingCurveCalc.FEE_RATE_BPS))
      .div(new BN(BondingCurveCalc.BASIS_POINTS));
    return grossUsdc.sub(fee);
  }
}
