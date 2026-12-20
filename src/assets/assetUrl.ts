/**
 * Resolve a static asset path (relative to the site root, e.g. "models/crowd/crowd.glb").
 * Hosts that cannot serve some file types from the page's folder (the Claude preview) embed
 * <meta name="shuttle-asset-map" content='{"models/...": "https://..."}'> with direct URLs.
 */
let assetMap: Record<string, string> | null = null;

function loadMap(): Record<string, string> {
  if (assetMap) return assetMap;
  assetMap = {};
  try {
    const el = typeof document !== 'undefined' ? document.querySelector('meta[name="shuttle-asset-map"]') : null;
    const raw = el?.getAttribute('content');
    if (raw) assetMap = JSON.parse(raw) as Record<string, string>;
  } catch {
    assetMap = {};
  }
  return assetMap;
}

export function assetUrl(path: string): string {
  const clean = path.replace(/^\.?\//, '');
  return loadMap()[clean] ?? `./${clean}`;
}
