import { describe, expect, it } from 'vitest';
import { toStableJson } from './openapi-json.js';

describe('toStableJson', () => {
  it('sorts object keys recursively, indents with 2 spaces and ends with a newline', () => {
    const output = toStableJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } });
    expect(output).toBe(
      '{\n  "a": {\n    "c": null,\n    "d": [\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n',
    );
  });

  it('produces identical output regardless of the input key order', () => {
    expect(toStableJson({ a: 1, b: 2 })).toBe(toStableJson({ b: 2, a: 1 }));
  });
});
