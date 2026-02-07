import { ApiOkCommonResponse } from '@/common/decorators/common-response.decorator';
import { Public } from '@/common/decorators/public.decorators';
import { Controller, Get, Logger } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { SolPriceResponseDto } from './dto';
import { PriceService } from './price.service';

@ApiTags('Price')
@Controller('price')
export class PriceController {
  private readonly logger = new Logger(PriceController.name);

  constructor(private readonly priceService: PriceService) {}

  /**
   * 获取当前 SOL/USD 价格
   */
  @Public()
  @Get('sol')
  @ApiOperation({
    summary: '获取 SOL 价格',
    description:
      '获取当前 SOL/USD 实时价格，数据来源于 Pyth Network（无需鉴权）',
  })
  @ApiOkCommonResponse(SolPriceResponseDto, 'SOL 价格数据')
  @ApiResponse({ status: 500, description: '价格数据不可用' })
  async getSolPrice(): Promise<SolPriceResponseDto> {
    this.logger.log('Getting SOL price');
    return this.priceService.getSolPrice();
  }
}
