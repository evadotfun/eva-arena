import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { DatabaseModule } from '../../database/database.module';
import { EvaluationService } from './evaluation.service';

/**
 * LLM 评估模块
 *
 * 提供 LLM 输入输出捕获和评估功能：
 * - 记录 LLM 调用
 * - 创建评估数据集
 * - 推送到 Confident AI
 * - 运行评估指标
 */
@Module({
  imports: [ConfigModule, DatabaseModule],
  providers: [EvaluationService],
  exports: [EvaluationService],
})
export class EvaluationModule {}
