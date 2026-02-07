import { ApiQuery } from '@nestjs/swagger';

export function PaginationQuery() {
  return function (
    target: any,
    key: string | symbol,
    descriptor: PropertyDescriptor,
  ) {
    ApiQuery({
      name: 'page',
      description: 'Page number',
      required: false,
      type: 'number',
    })(target, key, descriptor);

    ApiQuery({
      name: 'limit',
      description: 'Number of items per page',
      required: false,
      type: 'number',
    })(target, key, descriptor);
  };
}
