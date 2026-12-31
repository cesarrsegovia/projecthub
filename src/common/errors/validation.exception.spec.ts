import type { ValidationError } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  createValidationPipe,
  formatValidationErrors,
  MAX_BODY_DEPTH,
  MAX_VALIDATION_DETAILS,
  ValidationException,
} from './validation.exception.js';

function invalid(property: string): ValidationError {
  return { property, constraints: { isString: `${property} is wrong` } };
}

/** `levels` arrays or objects, one inside the other. */
function nested(levels: number, wrap: (inner: unknown) => unknown): unknown {
  let value = wrap(1);
  for (let level = 1; level < levels; level += 1) {
    value = wrap(value);
  }
  return value;
}

describe('formatValidationErrors', () => {
  it('stops at the maximum, without reading the rest', () => {
    const unread = {
      get property(): string {
        throw new Error('It should not be read');
      },
    } as ValidationError;
    const errors = [
      ...Array.from({ length: 30 }, (_, at) => invalid(`top${at}`)),
      {
        property: 'parent',
        children: [
          ...Array.from({ length: 20 }, (_, at) => invalid(`child${at}`)),
          unread,
        ],
      },
      unread,
    ];

    const details = formatValidationErrors(errors);

    expect(MAX_VALIDATION_DETAILS).toBe(50);
    expect(details).toHaveLength(50);
    expect(details[49]?.field).toBe('parent.child19');
  });
});

describe('Body depth', () => {
  const pipe = createValidationPipe();
  const validate = (value: unknown) =>
    pipe.transform(value, { type: 'body', metatype: Object });

  it.each<[string, (inner: unknown) => unknown]>([
    ['arrays', (inner) => [inner]],
    ['objects', (inner) => ({ inner })],
    ['both', (inner) => [1, { a: 'x', inner }]],
  ])('of %s is limited', async (kind, wrap) => {
    const levels = kind === 'both' ? MAX_BODY_DEPTH / 2 : MAX_BODY_DEPTH;
    const accepted = nested(levels, wrap);
    await expect(validate(accepted)).resolves.toBe(accepted);
    await expect(validate([accepted])).rejects.toBeInstanceOf(
      ValidationException,
    );
  });

  it('is checked without recursion', async () => {
    await expect(
      validate(nested(100_000, (inner) => [inner])),
    ).rejects.toBeInstanceOf(ValidationException);
  });
});
