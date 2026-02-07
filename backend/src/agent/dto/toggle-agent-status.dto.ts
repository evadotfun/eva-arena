import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class ToggleAgentStatusDto {
  @ApiProperty({
    required: false,
    description:
      '是否立即开启。true: 立即参与当前轮; false/不传: 等待下一轮开启（默认）',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  immediate?: boolean;
}

