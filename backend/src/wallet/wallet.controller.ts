import { CurrentUser } from '@/auth/decorators';
import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  GetTransactionsQueryDto,
  WalletTransactionListResponseDto,
} from './dto';
import { WalletService } from './wallet.service';

@ApiTags('Wallet')
@ApiBearerAuth()
@Controller('wallet')
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  /**
   * 获取交易记录列表
   */
  @Get('transactions')
  @ApiOperation({
    summary: '获取交易记录列表',
    description: '分页获取用户钱包的充值/提现交易记录',
  })
  @ApiOkCommonResponse(WalletTransactionListResponseDto, '交易记录列表')
  async getTransactions(
    @CurrentUser('userId') userId: string,
    @Query() query: GetTransactionsQueryDto,
  ): Promise<WalletTransactionListResponseDto> {
    return this.walletService.getTransactions(userId, query);
  }
}
