import { HttpStatus } from '@nestjs/common';

export interface CreateProjectDto {
  readonly name: string;
}

export const CREATE_PROJECT_STATUS = HttpStatus.CREATED;
