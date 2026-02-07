import { ApiProperty } from '@nestjs/swagger';

export class CommonResponse<T> {
  @ApiProperty({
    description: 'Response success code',
    example: 0,
  })
  code: number;

  @ApiProperty({
    description: 'Response message',
    nullable: true,
    example: null,
  })
  message: string;

  // Don't use @ApiProperty here since it will be overridden by ApiOkCommonResponse decorator
  data: T;
}

export class PaginationParameter {
  @ApiProperty({
    type: 'number',
    description: 'Page number',
  })
  page: number;

  @ApiProperty({
    type: 'number',
    description: 'Number of items per page',
  })
  limit: number;
}

export class EmptyType {}
