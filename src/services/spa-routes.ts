/** Known SPA paths and legacy ?route= rewriting (AN-6). */

export const SPA_ROUTES = ['/', '/drill', '/stats', '/tutorials', '/playground', '/settings'] as const;

export function normalizePath(path: string): string {
  if (path === '/index.html' || path === '/index' || path.endsWith('/index.html')) {
    return '/';
  }
  if (path !== '/' && path.endsWith('/')) {
    return path.slice(0, -1);
  }
  return path;
}

export function rewriteLegacyRouteUrl(pathname: string, search: string): { path: string; href: string } | null {
  const urlParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const routeParam = urlParams.get('route');
  if (!routeParam) return null;
  urlParams.delete('route');
  const rest = urlParams.toString();
  const path = normalizePath(routeParam);
  return { path, href: path + (rest ? `?${rest}` : '') };
}
