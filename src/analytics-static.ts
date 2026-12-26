/**
 * Page views and first-touch capture for static HTML that does not load the SPA.
 */

import {
  applySessionCampaign,
  bindCtaClicks,
  GA4_MEASUREMENT_ID,
  initializeAnalytics,
  trackPageView
} from './services/analytics.js';
import { captureFromWindow, ensureActivation } from './services/attribution.js';

ensureActivation();
captureFromWindow(false);
initializeAnalytics(GA4_MEASUREMENT_ID);
applySessionCampaign(GA4_MEASUREMENT_ID);
trackPageView(window.location.pathname, document.title);
bindCtaClicks(document);
