import { ApiProperty } from '@nestjs/swagger';

/**
 * SOL 价格响应
 */
export class SolPriceResponseDto {
  @ApiProperty({
    description: 'SOL/USD 价格',
    example: '220.50',
  })
  price: string;

  @ApiProperty({
    description: '价格精度 (小数位数)',
    example: 8,
  })
  decimals: number;

  @ApiProperty({
    description: '原始价格值 (需要除以 10^decimals)',
    example: '22050000000',
  })
  rawPrice: string;

  @ApiProperty({
    description: '数据更新时间',
    example: '2025-01-01T00:00:00.000Z',
  })
  updatedAt: Date;
}
