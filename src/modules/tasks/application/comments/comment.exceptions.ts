import { NotFoundException } from '@nestjs/common';

export function commentNotFoundException(): NotFoundException {
  return new NotFoundException({
    code: 'COMMENT_NOT_FOUND',
    message: 'Comment not found',
  });
}
