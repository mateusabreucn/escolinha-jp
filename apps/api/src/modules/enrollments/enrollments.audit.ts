/** The snapshot sections whose values never reach an audit row (M4-D19): field paths only. */
const SENSITIVE_SECTIONS = ['health', 'socioeconomic'] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * An enrollment snapshot as `path → value` (`athlete.fullName`, `guardians.0.cpf`), so the audit
 * diff names each changed field. Arrays of plain values (`modalityIds`) stay one value.
 */
export function snapshotPaths(snapshot: unknown): Record<string, unknown> {
  const paths: Record<string, unknown> = {};
  const walk = (value: unknown, path: string) => {
    if (isPlainObject(value)) {
      for (const [key, child] of Object.entries(value)) walk(child, path ? `${path}.${key}` : key);
    } else if (Array.isArray(value) && value.some((item) => isPlainObject(item))) {
      value.forEach((item, index) => walk(item, `${path}.${index}`));
    } else if (path !== '') {
      paths[path] = value;
    }
  };
  if (isPlainObject(snapshot)) walk(snapshot, '');
  return paths;
}

/** Every health and socioeconomic path in either snapshot: pass as `sensitiveFields`. */
export function sensitivePaths(...snapshots: Record<string, unknown>[]): string[] {
  const all = new Set(snapshots.flatMap((paths) => Object.keys(paths)));
  return [...all].filter((path) =>
    SENSITIVE_SECTIONS.some((section) => path.startsWith(`${section}.`)),
  );
}
