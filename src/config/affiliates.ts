/**
 * Affiliate partner map (AF-1, AF-2, AF-3).
 * Partners stay inactive until applications are approved — no unconfirmed URLs go live.
 */

export interface AffiliateProduct {
  id: string;
  name: string;
  url: string;
}

export interface AffiliatePartner {
  id: string;
  program: 'shareasale' | 'amazon-associates' | 'direct';
  subIdParam: string;
  maxSubIdLength: number;
  active: boolean;
  products: Record<string, AffiliateProduct>;
}

export const AFFILIATE_DISCLOSURE =
  'Some links are affiliate links. If you buy through them, we may earn a small commission at no extra cost to you.';

export const AFFILIATES: Record<string, AffiliatePartner> = {
  cubezz: {
    id: 'cubezz',
    program: 'shareasale',
    subIdParam: 'afftrack',
    maxSubIdLength: 100,
    active: false,
    products: {
      cube: {
        id: 'cube',
        name: 'Standard 3x3 speedcube',
        url: 'https://www.cubezz.com/'
      },
      blindfold: {
        id: 'blindfold',
        name: 'Cubing blindfold',
        url: 'https://www.cubezz.com/'
      },
      'smart-cube': {
        id: 'smart-cube',
        name: 'Bluetooth smart cube',
        url: 'https://www.cubezz.com/'
      }
    }
  },
  speedcubeshop: {
    id: 'speedcubeshop',
    program: 'direct',
    subIdParam: 'subid',
    maxSubIdLength: 80,
    active: false,
    products: {
      cube: {
        id: 'cube',
        name: 'Standard 3x3 speedcube',
        url: 'https://speedcubeshop.com/'
      },
      blindfold: {
        id: 'blindfold',
        name: 'Cubing blindfold',
        url: 'https://speedcubeshop.com/'
      }
    }
  },
  thecubicle: {
    id: 'thecubicle',
    program: 'direct',
    subIdParam: 'subid',
    maxSubIdLength: 80,
    active: false,
    products: {
      cube: {
        id: 'cube',
        name: 'Standard 3x3 speedcube',
        url: 'https://www.thecubicle.com/'
      },
      'smart-cube': {
        id: 'smart-cube',
        name: 'Bluetooth smart cube',
        url: 'https://www.thecubicle.com/'
      }
    }
  }
};

const activityOverrides = new Map<string, boolean>();

export function setPartnerActiveForTests(partnerId: string, active: boolean): void {
  activityOverrides.set(partnerId, active);
}

export function resetAffiliateTestOverrides(): void {
  activityOverrides.clear();
}

export function isPartnerActive(partner: AffiliatePartner): boolean {
  const override = activityOverrides.get(partner.id);
  if (override !== undefined) return override;
  return partner.active;
}

export function getPartner(id: string): AffiliatePartner | undefined {
  return AFFILIATES[id];
}

/** First active partner that sells this product, if any. */
export function activePartnerForProduct(productId: string): { partner: AffiliatePartner; product: AffiliateProduct } | null {
  for (const partner of Object.values(AFFILIATES)) {
    if (!isPartnerActive(partner)) continue;
    const product = partner.products[productId];
    if (product) return { partner, product };
  }
  return null;
}
