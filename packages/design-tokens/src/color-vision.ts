import { linearRgb } from './contrast.ts';

/**
 * How two colours look to a person with a colour vision deficiency, for the tests of the panel's
 * colour options: Machado et al. (2009) at full severity, compared in OKLab.
 */
export type Vision = 'normal' | 'protanopia' | 'deuteranopia' | 'tritanopia';

type Rgb = readonly [number, number, number];
type Matrix = readonly [Rgb, Rgb, Rgb];

const SIMULATION: Record<Vision, Matrix> = {
  normal: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const TO_LMS: Matrix = [
  [0.4122214708, 0.5363325363, 0.0514459929],
  [0.2119034982, 0.6806995451, 0.1073969566],
  [0.0883024619, 0.2817188376, 0.6299787005],
];
const TO_LAB: Matrix = [
  [0.2104542553, 0.793617785, -0.0040720468],
  [1.9779984951, -2.428592205, 0.4505937099],
  [0.0259040371, 0.7827717662, -0.808675766],
];

const multiply = (matrix: Matrix, [x, y, z]: Rgb): Rgb => {
  const row = ([a, b, c]: Rgb) => a * x + b * y + c * z;
  return [row(matrix[0]), row(matrix[1]), row(matrix[2])];
};
const each = ([x, y, z]: Rgb, change: (value: number) => number): Rgb => [
  change(x),
  change(y),
  change(z),
];

function seen(hex: string, vision: Vision): Rgb {
  const simulated = each(multiply(SIMULATION[vision], linearRgb(hex)), (value) =>
    Math.min(1, Math.max(0, value)),
  );
  return multiply(TO_LAB, each(multiply(TO_LMS, simulated), Math.cbrt));
}

/** The distance between two `#RRGGBB` colours as `vision` sees them: 0 is equal, 100 black/white. */
export function perceivedDistance(a: string, b: string, vision: Vision): number {
  const [first, second] = [seen(a, vision), seen(b, vision)];
  return 100 * Math.hypot(...first.map((value, index) => value - second[index]!));
}
