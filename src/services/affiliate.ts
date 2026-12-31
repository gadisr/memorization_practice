/**
 * Affiliate click tracking and sub-ID injection (AF-3).
 */

import {
  AFFILIATE_DISCLOSURE,
  activePartnerForProduct,
  getPartner,
  isPartnerActive,
  type AffiliatePartner,
  type AffiliateProduct
} from '../config/affiliates.js';
import { trackEvent } from './analytics.js';
import { firstTouchEventParams, isValidUtmValue, sanitizePath } from './attribution.js';
import { setPartnerActiveForTests } from '../config/affiliates.js';

export { AFFILIATE_DISCLOSURE };

declare global {
  interface Window {
    __bldSetPartnerActive?: (partnerId: string, active: boolean) => void;
    __bldRenderAffiliateSlots?: (root?: ParentNode) => void;
  }
}

const SUB_ID_PART = /[^a-z0-9-]+/g;

export function pageSlug(pathname: string): string {
  const path = sanitizePath(pathname);
  if (path === '/') return 'home';
  const base = path.split('/').filter(Boolean).pop() || 'home';
  const slug = base.replace(/\.html$/i, '').toLowerCase().replace(SUB_ID_PART, '-').replace(/^-+|-+$/g, '');
  return slug || 'home';
}

export function normalizeSubIdPart(value: string): string {
  return value.toLowerCase().replace(SUB_ID_PART, '-').replace(/^-+|-+$/g, '');
}

export function buildAffiliateSubId(input: {
  placement: string;
  pagePath: string;
  campaign?: string | null;
  maxLength?: number;
}): string {
  const placement = normalizeSubIdPart(input.placement) || 'inline';
  const slug = pageSlug(input.pagePath);
  const rawCampaign = input.campaign && isValidUtmValue(input.campaign) ? input.campaign : 'organic';
  const campaign = normalizeSubIdPart(rawCampaign) || 'organic';
  let subId = `${placement}_${slug}_${campaign}`;
  const maxLength = input.maxLength ?? 100;
  if (subId.length > maxLength) subId = subId.slice(0, maxLength);
  return subId;
}

export function injectSubId(url: string, paramName: string, subId: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set(paramName, subId);
  return parsed.toString();
}

export function affiliateClickParams(input: {
  partner: AffiliatePartner;
  product: AffiliateProduct;
  placement: string;
  pagePath: string;
  subId: string;
  firstUtmSource?: string;
  firstUtmCampaign?: string;
}): Record<string, string> {
  return {
    partner: input.partner.id,
    partner_program: input.partner.program,
    placement: input.placement,
    page_path: sanitizePath(input.pagePath),
    product_id: input.product.id,
    product_name: input.product.name,
    affiliate_sub_id: input.subId,
    first_utm_source: input.firstUtmSource || '',
    first_utm_campaign: input.firstUtmCampaign || ''
  };
}

function campaignFromFirstTouch(): string | undefined {
  return firstTouchEventParams().first_utm_campaign;
}

export function prepareAffiliateHref(
  partner: AffiliatePartner,
  product: AffiliateProduct,
  placement: string,
  pagePath: string
): { href: string; subId: string } {
  const first = firstTouchEventParams();
  const subId = buildAffiliateSubId({
    placement,
    pagePath,
    campaign: first.first_utm_campaign ?? campaignFromFirstTouch(),
    maxLength: partner.maxSubIdLength
  });
  return { href: injectSubId(product.url, partner.subIdParam, subId), subId };
}

export function bindAffiliateClicks(root: ParentNode = document): void {
  root.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    const link = target?.closest<HTMLAnchorElement>('a[data-affiliate-partner]');
    if (!link) return;

    const partnerId = link.dataset.affiliatePartner;
    const productId = link.dataset.affiliateProduct || '';
    const placement = link.dataset.affiliatePlacement || 'inline';
    if (!partnerId) return;

    const partner = getPartner(partnerId);
    if (!partner || !isPartnerActive(partner)) return;
    const product = partner.products[productId];
    if (!product) return;

    const pagePath = sanitizePath(window.location.pathname);
    const first = firstTouchEventParams();
    const { href, subId } = prepareAffiliateHref(partner, product, placement, pagePath);
    link.href = href;
    trackEvent('affiliate_click', affiliateClickParams({
      partner,
      product,
      placement,
      pagePath,
      subId,
      firstUtmSource: first.first_utm_source,
      firstUtmCampaign: first.first_utm_campaign
    }));
  });
}

const PRODUCT_COPY: Record<string, string> = {
  cube: 'A normal 3×3 you can already solve with your eyes open.',
  blindfold: 'A cubing blindfold (about $2), or a towel if you do not have one.',
  'smart-cube': 'Optional Bluetooth smart cube (about $30) for Algorithms, Letter Execution and Blind Sequence. Those drills need Chrome or Edge.'
};

function renderSlot(slot: HTMLElement): boolean {
  const productId = slot.dataset.affiliateSlot || '';
  const placement = slot.closest<HTMLElement>('[data-affiliate-placement]')?.dataset.affiliatePlacement
    || slot.dataset.affiliatePlacement
    || 'guide-inline';
  const match = activePartnerForProduct(productId);
  if (!match) {
    slot.innerHTML = `<p>${PRODUCT_COPY[productId] || 'Useful for practice.'}</p>`;
    return false;
  }
  const { href } = prepareAffiliateHref(match.partner, match.product, placement, window.location.pathname);
  slot.innerHTML = `
    <a href="${href}"
       data-affiliate-partner="${match.partner.id}"
       data-affiliate-product="${match.product.id}"
       data-affiliate-placement="${placement}"
       rel="sponsored noopener"
       target="_blank">${match.product.name}</a>
    <p>${PRODUCT_COPY[productId] || ''}</p>
  `;
  return true;
}

export function renderAffiliateSlots(root: ParentNode = document): void {
  const slots = root.querySelectorAll<HTMLElement>('[data-affiliate-slot]');
  let anyActive = false;
  slots.forEach(slot => {
    if (renderSlot(slot)) anyActive = true;
  });
  root.querySelectorAll<HTMLElement>('[data-affiliate-disclosure]').forEach(node => {
    if (anyActive) {
      node.hidden = false;
      node.classList.remove('hidden');
      if (!node.textContent?.trim()) node.textContent = AFFILIATE_DISCLOSURE;
    } else {
      node.hidden = true;
      node.classList.add('hidden');
    }
  });
}

if (typeof window !== 'undefined') {
  window.__bldSetPartnerActive = setPartnerActiveForTests;
  window.__bldRenderAffiliateSlots = renderAffiliateSlots;
}
