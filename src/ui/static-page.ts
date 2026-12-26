/**
 * Shared wiring for static landing and guide pages: lead capture and affiliate slots.
 */

import { mountLeadCapture } from './lead-capture.js';
import { bindAffiliateClicks, renderAffiliateSlots } from '../services/affiliate.js';

mountLeadCapture();
bindAffiliateClicks();
renderAffiliateSlots();
