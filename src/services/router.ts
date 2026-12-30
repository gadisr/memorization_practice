/**
 * Client-side router for URL-based navigation
 * Supports routes: /, /stats, /drill, /tutorials, /playground, /settings
 */

import { normalizePath, rewriteLegacyRouteUrl } from './spa-routes.js';

type RouteHandler = () => void | Promise<void>;
type RouteChangeListener = (path: string) => void;

class Router {
  private routes: Map<string, RouteHandler> = new Map();
  private currentRoute: string = '/';
  private routeChangeListeners: RouteChangeListener[] = [];

  constructor() {
    window.addEventListener('popstate', () => {
      this.handleRouteChange(normalizePath(window.location.pathname));
    });
  }

  onRouteChange(listener: RouteChangeListener): () => void {
    this.routeChangeListeners.push(listener);
    return () => {
      this.routeChangeListeners = this.routeChangeListeners.filter(item => item !== listener);
    };
  }

  register(path: string, handler: RouteHandler): void {
    this.routes.set(path, handler);
  }

  navigate(path: string, replace: boolean = false): void {
    const target = new URL(path, window.location.origin);
    const normalizedPath = normalizePath(target.pathname);
    const href = normalizedPath + target.search + target.hash;

    console.log('Navigate called - from', this.currentRoute, 'to', normalizedPath);

    if (href !== window.location.pathname + window.location.search + window.location.hash) {
      if (replace) {
        window.history.replaceState({}, '', href);
      } else {
        window.history.pushState({}, '', href);
      }
    }

    this.handleRouteChange(normalizedPath);
  }

  getCurrentRoute(): string {
    return this.currentRoute;
  }

  private handleRouteChange(path: string): void {
    const normalizedPath = normalizePath(path);
    const previousRoute = this.currentRoute;
    this.currentRoute = normalizedPath;

    console.log('Handling route change to:', normalizedPath, 'from:', previousRoute);
    console.log('Registered routes:', Array.from(this.routes.keys()));

    const handler = this.routes.get(normalizedPath);
    if (handler) {
      console.log('Found handler for route:', normalizedPath);
      handler();
    } else {
      console.warn('No handler found for route:', normalizedPath, '- defaulting to home');
      const homeHandler = this.routes.get('/');
      if (homeHandler) {
        homeHandler();
      }
    }

    for (const listener of this.routeChangeListeners) {
      listener(this.currentRoute);
    }
  }

  init(): void {
    const rewritten = rewriteLegacyRouteUrl(window.location.pathname, window.location.search);
    if (rewritten) {
      window.history.replaceState({}, '', rewritten.href);
      this.handleRouteChange(rewritten.path);
      return;
    }
    this.handleRouteChange(normalizePath(window.location.pathname));
  }
}

export const router = new Router();
export { normalizePath, rewriteLegacyRouteUrl, SPA_ROUTES } from './spa-routes.js';
