import { describe, expect, it } from 'vitest';
import { createValidationPipe, ValidationException } from '../errors/index.js';
import {
  CodePointLength,
  DisplayNameField,
  EmailField,
  IsWellFormedString,
} from './index.js';

class WellFormedDto {
  @IsWellFormedString()
  text!: string;
}

class CodePointsDto {
  @CodePointLength(2, 5)
  label!: string;
}

class EmailDto {
  @EmailField()
  email!: string;
}

class RequiredNameDto {
  @DisplayNameField('Acme Labs')
  name!: string;
}

class OptionalNameDto {
  @DisplayNameField('Acme', { optional: true })
  name?: string;
}

class TitleDto {
  @DisplayNameField('Write the docs', { maxLength: 200 })
  title!: string;
}

const pipe = createValidationPipe();

async function transform<T>(
  metatype: new () => T,
  payload: Record<string, unknown>,
): Promise<T> {
  return (await pipe.transform(payload, {
    type: 'body',
    metatype,
  })) as T;
}

async function expectInvalidField(
  metatype: new () => unknown,
  payload: Record<string, unknown>,
  field: string,
): Promise<string[]> {
  let caught: unknown;
  try {
    await pipe.transform(payload, { type: 'body', metatype });
  } catch (error: unknown) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ValidationException);
  const validation = caught as ValidationException;
  const match = validation.details.find((detail) => detail.field === field);
  expect(match).toBeDefined();
  return match?.constraints ?? [];
}

describe('Shared validation decorators', () => {
  describe('IsWellFormedString', () => {
    it('accepts well-formed strings including astral code points', async () => {
      await expect(
        transform(WellFormedDto, { text: 'Hola 😀 café' }),
      ).resolves.toEqual({ text: 'Hola 😀 café' });
    });

    it.each(['bad\uD800', '\uDC00bad', 42, null, undefined, ['a']])(
      'rejects malformed or non-string value %j',
      async (text) => {
        const constraints = await expectInvalidField(
          WellFormedDto,
          { text },
          'text',
        );
        expect(constraints).toContain(
          'text must be a string of well-formed text',
        );
      },
    );
  });

  describe('CodePointLength', () => {
    it.each(['ab', '😀😁', '😀😁😂🤣😃', 'a\u0301'])(
      'counts code points accurately for %j',
      async (label) => {
        await expect(transform(CodePointsDto, { label })).resolves.toEqual({
          label,
        });
      },
    );

    it.each([
      'a',
      '😀',
      'abcdef',
      '😀😁😂🤣😃😄',
      'a' + '\uFE0F'.repeat(5),
      123,
      null,
    ])('rejects invalid length or non-string: %j', async (label) => {
      const constraints = await expectInvalidField(
        CodePointsDto,
        { label },
        'label',
      );
      expect(constraints).toContain(
        'label must have between 2 and 5 characters',
      );
    });

    it.each(['ab\0c', '\0', 'abcdef\0'])(
      'rejects %j for its null character, not for its length',
      async (label) => {
        expect(
          await expectInvalidField(CodePointsDto, { label }, 'label'),
        ).toEqual(['label must not have null characters']);
      },
    );
  });

  describe('EmailField', () => {
    it('trims, lowercases and accepts deliverable ASCII emails', async () => {
      await expect(
        transform(EmailDto, { email: '  Ana.GARCIA+dev@Example.COM  ' }),
      ).resolves.toEqual({
        email: 'ana.garcia+dev@example.com',
      });
    });

    it.each([
      'not-an-email',
      '"ana"@example.com',
      'ana,eva@example.com',
      'ana;eva@example.com',
      '<ana@example.com>',
      'aña@example.com',
      'ana@exámple.com',
      'ana.\u212Aent@example.com',
      'ana\u200B@example.com',
      'ana\uD800@example.com',
      `${'a'.repeat(245)}@example.com`,
      7,
      null,
      undefined,
    ])('rejects undeliverable or non-ASCII email %j', async (email) => {
      const constraints = await expectInvalidField(
        EmailDto,
        { email },
        'email',
      );
      expect(constraints[0]).toContain('email must be an email of up to 254');
    });
  });

  describe('DisplayNameField', () => {
    it.each([
      ['  Ana García  ', 'Ana García'],
      ['  ProjectHub & Co. 2026  ', 'ProjectHub & Co. 2026'],
      ['李小龙', '李小龙'],
      ['Мария', 'Мария'],
      ['محمد', 'محمد'],
      ['3', '3'],
      ['שרה כהן', 'שרה כהן'],
      ['محمد Smith', 'محمد Smith'],
      // Zero-width joiner and non-joiner.
      ['Acme 👩‍👩‍👧‍👦🏳️‍🌈', 'Acme 👩‍👩‍👧‍👦🏳️‍🌈'],
      ['می\u200Cخواهم', 'می\u200Cخواهم'],
      ['𠮷'.repeat(100), '𠮷'.repeat(100)],
    ])('trims and accepts visible name %j', async (raw, expected) => {
      await expect(transform(RequiredNameDto, { name: raw })).resolves.toEqual({
        name: expected,
      });
    });

    it.each([
      '',
      '   ',
      'a'.repeat(101),
      'a' + '\uFE0F'.repeat(100),
      'Acme\0',
      'Acme\uD800',
      '\u200B\u2060',
      '\u3164',
      '--- . ---',
      '😀🚀',
      '\u0301',
      null,
      undefined,
      99,
    ])('rejects invalid required display name %j', async (name) => {
      await expectInvalidField(RequiredNameDto, { name }, 'name');
    });

    it.each([
      'Ana\nGarcía',
      'Ana\r\nGarcía',
      'Ana\tGarcía',
      'Ana\u001B[31mGarcía',
      'Ana\u007F',
      'Ana\u0085García',
      'Ana\u2028García',
      'Ana\u2029García',
      'Ana\u202Egpj.exe',
      '\u202AAna\u202C',
      '\u2066Ana\u2069',
      'Ana\u200E',
      'Ana\u200FGarcía',
      'Ana\u061CGarcía',
    ])('rejects %j, which is not shown as it is written', async (name) => {
      expect(
        await expectInvalidField(RequiredNameDto, { name }, 'name'),
      ).toEqual([
        'name must not have control characters, line breaks or text direction marks',
      ]);
    });

    it('rejects null characters and malformed text with their own message', async () => {
      const messages = await expectInvalidField(
        RequiredNameDto,
        { name: 'Acme\0' },
        'name',
      );
      expect(messages).toContain('name must not have null characters');
      expect(messages.join()).not.toContain('between');
      expect(
        await expectInvalidField(
          RequiredNameDto,
          { name: 'Acme\uD800' },
          'name',
        ),
      ).toEqual(['name must be a string of well-formed text']);
    });

    it('accepts another maximum', async () => {
      const title = '😀a'.repeat(100);
      await expect(transform(TitleDto, { title })).resolves.toEqual({ title });
      expect(
        await expectInvalidField(TitleDto, { title: `${title}a` }, 'title'),
      ).toEqual(['title must have between 1 and 200 characters']);
    });

    it('supports optional display names while still rejecting null and overly long values', async () => {
      await expect(transform(OptionalNameDto, {})).resolves.toEqual({});
      await expect(
        transform(OptionalNameDto, { name: '  Acme 12345  ' }),
      ).resolves.toEqual({ name: 'Acme 12345' });

      await expectInvalidField(OptionalNameDto, { name: null }, 'name');
      await expectInvalidField(
        OptionalNameDto,
        { name: 'a'.repeat(101) },
        'name',
      );
    });
  });
});
