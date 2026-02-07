import { applyDecorators, Type } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { CommonResponse } from '@/common/types/dto/common.dto';

export const ApiOkCommonResponse = <DataDto extends Type<unknown>>(
  dataDto: DataDto,
  description?: string,
) =>
  applyDecorators(
    ApiExtraModels(CommonResponse, dataDto),
    ApiOkResponse({
      description,
      schema: {
        type: 'object',
        properties: {
          code: {
            type: 'number',
            description: 'Response success code',
            example: 0,
          },
          message: {
            type: 'string',
            description: 'Response message',
            nullable: true,
            example: null,
          },
          data: {
            $ref: getSchemaPath(dataDto),
          },
        },
        required: ['code', 'message', 'data'],
      },
    }),
  );
