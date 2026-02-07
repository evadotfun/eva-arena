import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ErrorCode } from '../constants/error-code.constant';
import { BusinessException } from '../exceptions';

export async function validateObject<T extends ClassConstructor<any>>(
  param: Record<string, any>,
  type: T,
) {
  const object = plainToInstance(type, param);
  const errors = await validate(object);
  if (errors.length <= 0) return;

  const errorMessages: string[] = [];
  errors.forEach((error) =>
    Object.entries(error.constraints!).forEach((elt) =>
      errorMessages.push(elt[1]),
    ),
  );

  throw new BusinessException(
    ErrorCode.INVALID_PARAMS,
    `Validation failed: ${errorMessages.join(', ')}`,
  );
}
