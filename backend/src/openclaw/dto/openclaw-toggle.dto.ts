import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class OpenClawToggleAgentDto {
  @ApiProperty({
    required: false,
    description:
      'Whether to start immediately. true: join current round immediately; false/omit: wait for next round (default)',
    example: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  immediate?: boolean;
}

export class OpenClawToggleResultDto {
  @ApiProperty({
    description: 'Agent ID',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  agentId: string;

  @ApiProperty({
    description: 'New agent status after toggle',
    example: 'ACTIVE',
    enum: ['ACTIVE', 'PAUSED'],
  })
  status: 'ACTIVE' | 'PAUSED';

  @ApiProperty({
    description: 'Human-readable message',
    example: 'Agent activated, will join from next round',
  })
  message: string;
}
