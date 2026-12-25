// Draws an unfolded cube as SVG from a facelet string, so lesson diagrams use the same engine as the drills

import { COLORS, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';

type Face = keyof typeof FACE_COLORS;

export interface CubeDiagramOptions {
  facelets: string;
  /** Stickers to outline; all other stickers are faded */
  highlight?: string[];
  /** Stickers that get a numbered badge, in this order */
  steps?: string[];
  showLetters?: boolean;
  /** Fade stickers that are not highlighted or numbered. Default true. */
  fadeOthers?: boolean;
}

const STICKER = 32;
const FACE = STICKER * 3 + 6;
const FACE_ORDER: Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
const NET_POSITION: Record<Face, [number, number]> = {
  U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2]
};

export function renderCubeDiagram({ facelets, highlight = [], steps = [], showLetters = true, fadeOthers = true }: CubeDiagramOptions): string {
  const isFocused = fadeOthers && (highlight.length > 0 || steps.length > 0);
  const stickers = FACE_ORDER.flatMap((face, faceIndex) =>
    POSITION_LETTERS[face].flat().map((letter, i) => {
      const x = NET_POSITION[face][0] * FACE + (i % 3) * STICKER + 3;
      const y = NET_POSITION[face][1] * FACE + Math.floor(i / 3) * STICKER + 3;
      const color = FACE_COLORS[facelets[faceIndex * 9 + i] as Face];
      const step = steps.indexOf(letter);
      const isMarked = step >= 0 || highlight.includes(letter);
      const textColor = color === 'white' || color === 'yellow' ? '#111' : '#fff';
      const opacity = isFocused && !isMarked && letter !== '*' ? 0.35 : 1;
      const rect = `<rect x="${x}" y="${y}" width="${STICKER - 2}" height="${STICKER - 2}" rx="4" fill="${COLORS[color]}" stroke="${isMarked ? '#d500f9' : '#222'}" stroke-width="${isMarked ? 4 : 1}"/>`;
      const text = showLetters && letter !== '*'
        ? `<text x="${x + 15}" y="${y + 21}" text-anchor="middle" font-size="16" font-weight="bold" fill="${textColor}">${letter}</text>`
        : '';
      const badge = step >= 0
        ? `<circle cx="${x + 27}" cy="${y + 3}" r="9" fill="#d500f9"/><text x="${x + 27}" y="${y + 7}" text-anchor="middle" font-size="12" font-weight="bold" fill="#fff">${step + 1}</text>`
        : '';
      const letterAttr = letter !== '*' ? ` data-letter="${letter}"` : '';
      return { body: `<g opacity="${opacity}"${letterAttr}>${rect}${text}</g>`, badge };
    })
  );
  // Badges go last so neighbouring stickers do not cover them
  return `<svg viewBox="-6 -8 ${FACE * 4 + 12} ${FACE * 3 + 14}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Unfolded cube diagram">${stickers.map(s => s.body).join('')}${stickers.map(s => s.badge).join('')}</svg>`;
}
