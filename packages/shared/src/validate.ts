/**
 * Zero-dependency request validation.
 *
 * A compact `v` helper produces `Schema<T>` objects (see http.ts) so that every
 * route handler validates untrusted input server-side without pulling a large
 * validation library into the Worker bundle.
 */

type Issue = { path: (string | number)[]; message: string };

export class ValidationError extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) {
    super('Validation failed');
    this.name = 'ValidationError';
    this.issues = issues;
  }
}

export interface ParseResult<T> {
  ok: true;
  value: T;
}
export interface ParseFailure {
  ok: false;
  issues: Issue[];
}

/**
 * Internal builder result: value or issue list.
 *
 * The branches are deliberately symmetric — `value` and `issues` are both
 * declared on both sides (optional where not applicable). Discriminated-union
 * narrowing only works when `strictNullChecks`/`strict` is on, and this monorepo
 * has two tsconfigs with different settings (`apps/api` strict, `apps/web` not).
 * Symmetric branches let `if (!result.ok) return fail(result.issues)` type-check
 * under both, and narrowing still yields exactly `T` / `Issue[]` when strict is
 * on.
 */
export type Built<T> =
  | { ok: true; value: T; issues?: undefined }
  | { ok: false; issues: Issue[]; value?: undefined };

export interface Field<T> {
  parse(input: unknown, path?: (string | number)[]): Built<T>;
  optional(): Field<T | undefined>;
  default(value: T): Field<T>;
}

function makeField<T>(parser: (input: unknown, path: (string | number)[]) => Built<T>): Field<T> {
  return {
    parse: (input: unknown, path: (string | number)[] = []) => parser(input, path),
    optional() {
      return makeField<T | undefined>((input, path) => (input === undefined || input === null ? { ok: true, value: undefined } : parser(input, path)));
    },
    default(value: T) {
      return makeField<T>((input, path) => (input === undefined || input === null ? { ok: true, value } : parser(input, path)));
    },
  };
}

const fail = (path: (string | number)[], message: string): ParseFailure => ({ ok: false, issues: [{ path, message }] });

const asNumber = (input: unknown): number | null => {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  if (typeof input === 'string' && input.trim() !== '' && Number.isFinite(Number(input))) return Number(input);
  return null;
};

export const v = {
  string(options: { min?: number; max?: number; pattern?: RegExp; message?: string; trim?: boolean } = {}): Field<string> {
    return makeField<string>((input, path) => {
      if (typeof input !== 'string') return fail(path, options.message ?? 'Enter a value.');
      const value = options.trim === false ? input : input.trim();
      if (options.min !== undefined && value.length < options.min) return fail(path, options.message ?? `Must be at least ${options.min} characters.`);
      if (options.max !== undefined && value.length > options.max) return fail(path, options.message ?? `Must be at most ${options.max} characters.`);
      if (options.pattern && !options.pattern.test(value)) return fail(path, options.message ?? 'Invalid format.');
      return { ok: true, value };
    });
  },
  email(): Field<string> {
    return makeField<string>((input, path) => {
      if (typeof input !== 'string') return fail(path, 'Enter a valid email address.');
      const value = input.trim().toLowerCase();
      if (value.length < 3 || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)) return fail(path, 'Enter a valid email address.');
      return { ok: true, value };
    });
  },
  password(): Field<string> {
    return makeField<string>((input, path) => {
      if (typeof input !== 'string' || input.length < 12) return fail(path, 'Password must be at least 12 characters.');
      if (input.length > 128) return fail(path, 'Password must be at most 128 characters.');
      return { ok: true, value: input };
    });
  },
  int(options: { min?: number; max?: number; message?: string } = {}): Field<number> {
    return makeField<number>((input, path) => {
      const value = asNumber(input);
      if (value === null || !Number.isInteger(value)) return fail(path, options.message ?? 'Enter a whole number.');
      if (options.min !== undefined && value < options.min) return fail(path, options.message ?? `Must be at least ${options.min}.`);
      if (options.max !== undefined && value > options.max) return fail(path, options.message ?? `Must be at most ${options.max}.`);
      return { ok: true, value };
    });
  },
  bool(): Field<boolean> {
    return makeField<boolean>((input, path) => {
      if (typeof input === 'boolean') return { ok: true, value: input };
      if (input === 'true' || input === 1 || input === '1') return { ok: true, value: true };
      if (input === 'false' || input === 0 || input === '0') return { ok: true, value: false };
      return fail(path, 'Enter true or false.');
    });
  },
  enum<T extends readonly string[]>(values: T, message?: string): Field<T[number]> {
    return makeField<T[number]>((input, path) => {
      if (typeof input === 'string' && (values as readonly string[]).includes(input)) return { ok: true, value: input as T[number] };
      return fail(path, message ?? `Choose one of: ${values.join(', ')}.`);
    });
  },
  array<T>(item: Field<T>, options: { min?: number; max?: number } = {}): Field<T[]> {
    return makeField<T[]>((input, path) => {
      if (!Array.isArray(input)) return fail(path, 'Expected a list.');
      if (options.min !== undefined && input.length < options.min) return fail(path, `Add at least ${options.min} item(s).`);
      if (options.max !== undefined && input.length > options.max) return fail(path, `Add at most ${options.max} item(s).`);
      const output: T[] = [];
      const issues: Issue[] = [];
      input.forEach((entry, index) => {
        const result = item.parse(entry, [...path, index]);
        if (result.ok) output.push(result.value);
        else issues.push(...result.issues);
      });
      return issues.length > 0 ? { ok: false, issues } : { ok: true, value: output };
    });
  },
  /** Nullable version of a field: null is accepted and preserved. */
  nullable<T>(field: Field<T>): Field<T | null> {
    return makeField<T | null>((input, path) => {
      if (input === null || input === undefined || input === '') return { ok: true, value: null };
      return field.parse(input, path) as Built<T | null>;
    });
  },
  /** ISO timestamp or epoch-seconds integer -> epoch seconds (nullable). */
  timestamp(): Field<number | null> {
    return makeField<number | null>((input, path) => {
      if (input === null || input === undefined || input === '') return { ok: true, value: null };
      if (typeof input === 'number' && Number.isFinite(input)) return { ok: true, value: input > 1e12 ? Math.floor(input / 1000) : Math.floor(input) };
      if (typeof input === 'string') {
        const asNumberValue = Number(input);
        if (Number.isFinite(asNumberValue) && input.trim() !== '') return { ok: true, value: asNumberValue > 1e12 ? Math.floor(asNumberValue / 1000) : Math.floor(asNumberValue) };
        const parsed = Date.parse(input);
        if (Number.isFinite(parsed)) return { ok: true, value: Math.floor(parsed / 1000) };
      }
      return fail(path, 'Enter a valid date.');
    });
  },
};

export type ObjectShape = Record<string, Field<unknown>>;
type ShapeValue<S extends ObjectShape> = { [K in keyof S]: S[K] extends Field<infer U> ? U : never };

export type Refinement<T> = (value: T) => Issue[];

export interface ObjectField<T> extends Field<T> {
  /** Partial variant for PATCH-style updates. */
  partial(): ObjectField<Partial<T>>;
  /**
   * Cross-field validation (e.g. "wholesale price cannot exceed MRP").
   * Runs only after every field parses successfully.
   */
  refine(check: Refinement<T>): ObjectField<T>;
}

export function object<S extends ObjectShape>(shape: S): ObjectField<ShapeValue<S>> {
  const parseShape = (input: unknown, path: (string | number)[], partial: boolean): Built<Record<string, unknown>> => {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail(path, 'Expected an object.');
    const source = input as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    const issues: Issue[] = [];
    for (const [key, field] of Object.entries(shape)) {
      if (partial && !(key in source)) continue;
      const result = field.parse(source[key], [...path, key]);
      if (result.ok) output[key] = result.value;
      else issues.push(...result.issues);
    }
    return issues.length > 0 ? { ok: false, issues } : { ok: true, value: output };
  };
  const base = makeField<ShapeValue<S>>((input, path) => parseShape(input, path, false) as Built<ShapeValue<S>>) as unknown as ObjectField<ShapeValue<S>>;
  base.partial = () => makeField<Partial<ShapeValue<S>>>((input, path) => parseShape(input, path, true) as Built<Partial<ShapeValue<S>>>) as unknown as ObjectField<Partial<ShapeValue<S>>>;
  base.refine = (check: Refinement<ShapeValue<S>>) => {
    const refined = makeField<ShapeValue<S>>((input, path) => {
      const parsed = base.parse(input, path);
      if (!parsed.ok) return parsed;
      const issues = check(parsed.value);
      return issues.length > 0 ? { ok: false, issues } : parsed;
    }) as unknown as ObjectField<ShapeValue<S>>;
    refined.partial = base.partial;
    refined.refine = base.refine;
    return refined;
  };
  return base;
}
