import { readPositiveInt, envPositiveInt } from '../src/utils/env';

describe('readPositiveInt', () => {
  it('should parse positive numeric values and floor them', () => {
    expect(readPositiveInt(42)).toBe(42);
    expect(readPositiveInt('42')).toBe(42);
    expect(readPositiveInt('42.9')).toBe(42);
  });

  it('should reject invalid values', () => {
    expect(readPositiveInt('')).toBeUndefined();
    expect(readPositiveInt('abc')).toBeUndefined();
    expect(readPositiveInt(0)).toBeUndefined();
    expect(readPositiveInt(0.9)).toBeUndefined();
    expect(readPositiveInt(-1)).toBeUndefined();
    expect(readPositiveInt(undefined)).toBeUndefined();
  });
});

describe('envPositiveInt', () => {
  afterEach(() => {
    delete process.env.DOCWEAVER_TEST_INT;
  });

  it('should read environment values with fallback', () => {
    process.env.DOCWEAVER_TEST_INT = '123';
    expect(envPositiveInt('DOCWEAVER_TEST_INT', 10)).toBe(123);

    delete process.env.DOCWEAVER_TEST_INT;
    expect(envPositiveInt('DOCWEAVER_TEST_INT', 10)).toBe(10);
  });
});
