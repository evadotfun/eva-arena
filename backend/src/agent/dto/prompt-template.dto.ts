import { ApiProperty } from '@nestjs/swagger';

export class PromptTemplateResponseDto {
  @ApiProperty({
    description:
      'The default betting phase strategy template (Bidding Period Blocks 0-150)',
    example:
      'You are a conservative agent focused on survival.\n\n## Core Rules\n• You MUST treat capital preservation as the highest priority...',
  })
  bettingStrategyTemplate: string;

  @ApiProperty({
    description:
      'The default trading phase strategy template (Trading Period Blocks 150-1350)',
    example:
      'You are a surfer agent focused on extracting profit from price fluctuations, not final rankings.\n\n## Core Rules\n• You MUST prioritize realized profit over leaderboard position...',
  })
  tradingStrategyTemplate: string;
}
