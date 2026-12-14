/**
 * Resolves a static public asset path relative to Vite's `BASE_URL`
 * so both root (`/`) and subpath deployments (`/drawing-training/`) work seamlessly.
 */
export function assetUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  const base = import.meta.env?.BASE_URL ?? './';
  return base.endsWith('/') ? `${base}${clean}` : `${base}/${clean}`;
}
