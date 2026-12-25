/**
 * Piece generator service for edge and corner notation training
 */

import { EdgePiece, CornerPiece } from '../types.js';

let cachedEdgePieces: EdgePiece[] | null = null;
let cachedCornerPieces: CornerPiece[] | null = null;

export async function loadEdgePieces(): Promise<EdgePiece[]> {
  if (cachedEdgePieces) {
    return cachedEdgePieces;
  }
  
  const response = await fetch('/public/data/edge-notation.json');
  const pieces: EdgePiece[] = await response.json();
  cachedEdgePieces = pieces;
  return pieces;
}

export async function loadCornerPieces(): Promise<CornerPiece[]> {
  if (cachedCornerPieces) {
    return cachedCornerPieces;
  }
  
  const response = await fetch('/public/data/corner-notation.json');
  const pieces: CornerPiece[] = await response.json();
  cachedCornerPieces = pieces;
  return pieces;
}

function fisherYatesShuffle<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function takePieces<T>(pieces: T[], count?: number): T[] {
  if (!count || count >= pieces.length) return pieces;
  return pieces.slice(0, count);
}

export async function generateRandomEdgeSequence(count?: number): Promise<EdgePiece[]> {
  const edges = await loadEdgePieces();
  const shuffled = takePieces(fisherYatesShuffle(edges), count);
  
  return shuffled.map((edge, index) => ({
    ...edge,
    displayOrder: index
  }));
}

export async function generateRandomCornerSequence(count?: number): Promise<CornerPiece[]> {
  const corners = await loadCornerPieces();
  const shuffled = takePieces(fisherYatesShuffle(corners), count);
  
  return shuffled.map((corner, index) => ({
    ...corner,
    displayOrder: index
  }));
}

