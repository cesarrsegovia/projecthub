import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
  CanBeLeftOut,
  DescriptionField,
} from '../../../../common/validation/index.js';
import {
  PROJECT_STATUSES,
  PROJECT_VISIBILITIES,
} from '../../domain/project-attributes.js';

export const DESCRIPTION_MAX_LENGTH = 5000;

export function ProjectDescriptionField(): PropertyDecorator {
  return DescriptionField('New public website.\nIncludes the blog.', {
    maxLength: DESCRIPTION_MAX_LENGTH,
  });
}

export function VisibilityField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: PROJECT_VISIBILITIES, description }),
    CanBeLeftOut(),
    IsIn(PROJECT_VISIBILITIES),
  );
}

export function StatusField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiPropertyOptional({ enum: PROJECT_STATUSES, description }),
    CanBeLeftOut(),
    IsIn(PROJECT_STATUSES),
  );
}
