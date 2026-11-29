import { describe, expect, it } from 'vitest';
import { maskCep, maskCpf, maskPhone, maskState } from './masks';

describe('maskState', () => {
  it.each([
    ['', ''],
    ['g', 'G'],
    ['go', 'GO'],
    ['g1o', 'GO'],
    ['goias', 'GO'],
  ])('formats %j as %j', (input, expected) => {
    expect(maskState(input)).toBe(expected);
  });
});

describe('maskCpf', () => {
  it.each([
    ['', ''],
    ['529', '529'],
    ['5299', '529.9'],
    ['529982', '529.982'],
    ['5299822', '529.982.2'],
    ['52998224725', '529.982.247-25'],
    ['529.982.247-25', '529.982.247-25'],
    ['5299822472599', '529.982.247-25'],
    ['abc529x', '529'],
  ])('formats %j as %j', (input, expected) => {
    expect(maskCpf(input)).toBe(expected);
  });
});

describe('maskPhone', () => {
  it.each([
    ['', ''],
    ['6', '(6'],
    ['64', '(64'],
    ['649', '(64) 9'],
    ['6499999', '(64) 9999-9'],
    ['6433334444', '(64) 3333-4444'],
    ['64999990000', '(64) 99999-0000'],
    ['649999900001', '(64) 99999-0000'],
  ])('formats %j as %j', (input, expected) => {
    expect(maskPhone(input)).toBe(expected);
  });
});

describe('maskCep', () => {
  it.each([
    ['', ''],
    ['7590', '7590'],
    ['75901', '75901'],
    ['759010', '75901-0'],
    ['75901000', '75901-000'],
    ['759010001', '75901-000'],
  ])('formats %j as %j', (input, expected) => {
    expect(maskCep(input)).toBe(expected);
  });
});
