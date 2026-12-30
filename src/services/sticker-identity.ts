/**
 * Stable identity for one oriented Speffz sticker. An edge letter and a corner letter stay separate,
 * and a scheme change cannot reuse the previous history.
 */

import type { CornerPiece, EdgePiece } from '../types.js';

export const SCHEME_VERSION = 'speffz-1';
export const COMFORTABLE_SECONDS = 3;

export type StickerKind = 'edge' | 'corner';

export interface StickerIdentity {
  scheme: string;
  kind: StickerKind;
  pieceId: string;
  askedSide: string;
}

export interface ReviewSticker extends StickerIdentity {
  key: string;
  letter: string;
  colors: string[];
}

export function pieceIdFor(colors: readonly string[]): string {
  return [...colors].map(color => color.toLowerCase()).sort().join('|');
}

export function askedSideFor(colors: readonly string[]): string {
  return colors[0].toLowerCase();
}

export function stickerKey(identity: StickerIdentity): string {
  return `${identity.scheme}:${identity.kind}:${identity.pieceId}:${identity.askedSide}`;
}

export function identityFromPiece(
  kind: StickerKind,
  piece: Pick<EdgePiece | CornerPiece, 'colors'>,
  scheme: string = SCHEME_VERSION
): StickerIdentity {
  return {
    scheme,
    kind,
    pieceId: pieceIdFor(piece.colors),
    askedSide: askedSideFor(piece.colors)
  };
}

export function reviewStickerFromPiece(
  kind: StickerKind,
  piece: EdgePiece | CornerPiece,
  scheme: string = SCHEME_VERSION
): ReviewSticker {
  const identity = identityFromPiece(kind, piece, scheme);
  return { ...identity, key: stickerKey(identity), letter: piece.notation, colors: [...piece.colors] };
}
