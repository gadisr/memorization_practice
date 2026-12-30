/**
 * Shared wiring for static landing and guide pages: lead capture and affiliate slots.
 */

import { mountLeadCapture } from './lead-capture.js';
import { bindAffiliateClicks, renderAffiliateSlots } from '../services/affiliate.js';
import { bindLandingPracticeClicks } from '../services/landing-practice.js';

mountLeadCapture();
bindAffiliateClicks();
renderAffiliateSlots();
bindLandingPracticeClicks();
