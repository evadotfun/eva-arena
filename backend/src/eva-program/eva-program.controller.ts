import { Public } from '@/common/decorators/public.decorators';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';

import { EvaProgramService } from './eva-program.service';

@ApiTags('Eva Program Admin')
@Controller('eva-program')
export class EvaProgramController {
  constructor(private readonly evaProgramService: EvaProgramService) {}

  @Public()
  @Get('trenches/missing')
  @ApiOperation({ summary: '检查缺失的 Trench 列表' })
  @ApiResponse({
    status: 200,
    description: '返回缺失的 trench ID 列表',
    schema: {
      type: 'object',
      properties: {
        missing: { type: 'array', items: { type: 'number' } },
        count: { type: 'number' },
      },
    },
  })
  async checkMissingTrenches() {
    const missing = await this.evaProgramService.checkMissingTrenches();
    return {
      missing,
      count: missing.length,
    };
  }

  @Public()
  @Post('trenches/sync/:id')
  @HttpCode(200)
  @ApiOperation({ summary: '同步单个缺失的 Trench' })
  @ApiParam({ name: 'id', description: 'Trench ID', type: 'number' })
  @ApiResponse({
    status: 200,
    description: '同步成功，返回 trench 记录',
  })
  async syncMissingTrench(@Param('id', ParseIntPipe) id: number) {
    const trench = await this.evaProgramService.syncMissingTrench(id);
    return {
      success: true,
      trench: {
        id: trench.id,
        trenchId: trench.trenchId.toString(),
        trenchPda: trench.trenchPda,
        status: trench.status,
        creator: trench.creator,
      },
    };
  }

  @Public()
  @Post('trenches/repair')
  @HttpCode(200)
  @ApiOperation({ summary: '自动修复所有缺失的 Trench' })
  @ApiResponse({
    status: 200,
    description: '修复结果',
    schema: {
      type: 'object',
      properties: {
        repaired: { type: 'number' },
        missing: { type: 'array', items: { type: 'number' } },
        failed: { type: 'array' },
      },
    },
  })
  async autoRepairMissingTrenches() {
    return await this.evaProgramService.autoRepairMissingTrenches();
  }

  @Public()
  @Post('trenches/sync-range')
  @HttpCode(200)
  @ApiOperation({ summary: '批量同步指定范围的 Trench' })
  @ApiResponse({
    status: 200,
    description: '批量同步结果',
  })
  async syncMissingTrenches(@Body() body: { fromId: number; toId: number }) {
    const results = await this.evaProgramService.syncMissingTrenches(
      body.fromId,
      body.toId,
    );
    return {
      results,
      summary: {
        total: results.length,
        success: results.filter((r) => r.success).length,
        failed: results.filter((r) => !r.success).length,
      },
    };
  }
}
