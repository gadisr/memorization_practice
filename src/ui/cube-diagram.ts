// Draws an unfolded cube as SVG from a facelet string, so lesson diagrams use the same engine as the drills

import { COLORS, FACE_COLORS, POSITION_LETTERS } from '../models/cube-models.js';

type Face = keyof typeof FACE_COLORS;

export type LetterFilter = 'all' | 'off' | 'edges' | 'corners';

export interface CubeDiagramOptions {
  facelets: string;
  /** Stickers to outline; all other stickers are faded */
  highlight?: string[];
  /** Stickers that get a numbered badge, in this order */
  steps?: string[];
  showLetters?: boolean;
  /** Which letters to draw. Default all, unless showLetters is false. */
  letters?: LetterFilter;
  /** Fade stickers that are not highlighted or numbered. Default true. */
  fadeOthers?: boolean;
  /** Pairs of sticker letters, drawn as arrows from the first to the second */
  arrows?: [string, string][];
  /** Faces whose layers a setup may turn. Drawn with a tint behind the stickers. */
  tintFaces?: string[];
  /** Face letters printed beside the faces a setup may not turn. */
  faceLabels?: string[];
}

const STICKER = 32;
const FACE = STICKER * 3 + 6;
const FACE_ORDER: Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
const NET_POSITION: Record<Face, [number, number]> = {
  U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2]
};

function letterVisible(letter: string, filter: LetterFilter): boolean {
  if (letter === '*' || filter === 'off') return false;
  if (filter === 'edges') return letter === letter.toLowerCase();
  if (filter === 'corners') return letter === letter.toUpperCase();
  return true;
}

function stickerFaded(letter: string, filter: LetterFilter): boolean {
  if (letter === '*' || filter === 'all' || filter === 'off') return false;
  return !letterVisible(letter, filter);
}

const TINT_FACES = new Set<string>(FACE_ORDER);

function faceBox(face: Face): { x: number; y: number } {
  return { x: NET_POSITION[face][0] * FACE, y: NET_POSITION[face][1] * FACE };
}

/** Place a forbidden-face letter in the empty cell beside that face, or in the outer margin. */
function faceLabelPoint(face: Face, shiftDown: number): { x: number; y: number } {
  const { x, y } = faceBox(face);
  const mid = FACE / 2;
  if (face === 'U') return { x: x + mid, y: y - 10 };
  if (face === 'D') return { x: x + mid, y: y + FACE + shiftDown + 14 };
  if (face === 'L') return { x: x - 12, y: y + mid + 4 };
  if (face === 'B') return { x: x + FACE + 12, y: y + mid + 4 };
  if (face === 'R') return { x: x + mid, y: -10 };
  return { x: x + mid, y: y + FACE + 12 };
}

export function stickerCenter(letter: string): { x: number; y: number } {
  for (const face of FACE_ORDER) {
    const grid = POSITION_LETTERS[face];
    for (let i = 0; i < 9; i++) {
      if (grid[Math.floor(i / 3)][i % 3] !== letter) continue;
      const x = NET_POSITION[face][0] * FACE + (i % 3) * STICKER + 3;
      const y = NET_POSITION[face][1] * FACE + Math.floor(i / 3) * STICKER + 3;
      return { x: x + (STICKER - 2) / 2, y: y + (STICKER - 2) / 2 };
    }
  }
  throw new Error(`Unknown sticker ${letter}`);
}

export function renderCubeDiagram({
  facelets,
  highlight = [],
  steps = [],
  showLetters = true,
  letters,
  fadeOthers = true,
  arrows = [],
  tintFaces = [],
  faceLabels = []
}: CubeDiagramOptions): string {
  const filter: LetterFilter = letters ?? (showLetters ? 'all' : 'off');
  const isFocused = fadeOthers && (highlight.length > 0 || steps.length > 0);
  const tinted = new Set(tintFaces.filter(face => TINT_FACES.has(face)));
  const labeled = faceLabels.filter((face): face is Face => TINT_FACES.has(face));
  const shiftDown = labeled.includes('F') ? 16 : 0;
  const stickers = FACE_ORDER.flatMap((face, faceIndex) =>
    POSITION_LETTERS[face].flat().map((letter, i) => {
      const x = NET_POSITION[face][0] * FACE + (i % 3) * STICKER + 3;
      const y = NET_POSITION[face][1] * FACE + Math.floor(i / 3) * STICKER + 3 + (face === 'D' ? shiftDown : 0);
      const color = FACE_COLORS[facelets[faceIndex * 9 + i] as Face];
      const step = steps.indexOf(letter);
      const isMarked = step >= 0 || highlight.includes(letter);
      const textColor = color === 'white' || color === 'yellow' ? '#111' : '#fff';
      const kindFade = stickerFaded(letter, filter);
      const opacity = (isFocused && !isMarked && letter !== '*') || kindFade ? 0.35 : 1;
      const rect = `<rect x="${x}" y="${y}" width="${STICKER - 2}" height="${STICKER - 2}" rx="4" fill="${COLORS[color]}" stroke="${isMarked ? '#d500f9' : '#222'}" stroke-width="${isMarked ? 4 : 1}"/>`;
      const text = letterVisible(letter, filter)
        ? `<text x="${x + 15}" y="${y + 21}" text-anchor="middle" font-size="16" font-weight="bold" fill="${textColor}">${letter}</text>`
        : '';
      const badge = step >= 0
        ? `<circle cx="${x + 27}" cy="${y + 3}" r="9" fill="#d500f9"/><text x="${x + 27}" y="${y + 7}" text-anchor="middle" font-size="12" font-weight="bold" fill="#fff">${step + 1}</text>`
        : '';
      const letterAttr = letter !== '*' ? ` data-letter="${letter}"` : '';
      return { body: `<g opacity="${opacity}"${letterAttr}>${rect}${text}</g>`, badge };
    })
  );
  const arrowMarkup = arrows.map(([from, to], index) => {
    const start = stickerCenter(from);
    const end = stickerCenter(to);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) || 1;
    const inset = 16;
    const x1 = start.x + (dx / length) * inset;
    const y1 = start.y + (dy / length) * inset;
    const x2 = end.x - (dx / length) * inset;
    const y2 = end.y - (dy / length) * inset;
    return `<line data-arrow="${index}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#d500f9" stroke-width="2.5" marker-end="url(#cube-arrow)"/>`;
  }).join('');
  const defs = arrows.length
    ? '<defs><marker id="cube-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#d500f9"/></marker></defs>'
    : '';
  const tints = [...tinted].map(face => {
    const box = faceBox(face as Face);
    const y = box.y + (face === 'D' ? shiftDown : 0);
    return `<rect data-tint-face="${face}" x="${box.x}" y="${y}" width="${FACE}" height="${FACE}" rx="6" fill="#22d3ee" opacity="0.32" pointer-events="none"/>`;
  }).join('');
  const labels = labeled.map(face => {
    const point = faceLabelPoint(face, shiftDown);
    return `<text data-face-label="${face}" x="${point.x}" y="${point.y}" text-anchor="middle" font-size="14" font-weight="bold" fill="#f87171">${face}</text>`;
  }).join('');
  const left = labeled.includes('L') ? 22 : 6;
  const right = labeled.includes('B') ? 22 : 6;
  const top = labeled.some(face => face === 'U' || face === 'R') ? 18 : 8;
  const bottom = 8 + shiftDown + (labeled.includes('D') ? 12 : 0);
  // Badges and arrows go last so neighbouring stickers do not cover them
  return `<svg viewBox="${-left} ${-top} ${FACE * 4 + left + right} ${FACE * 3 + top + bottom}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Unfolded cube diagram">${defs}${stickers.map(s => s.body).join('')}${tints}${arrowMarkup}${stickers.map(s => s.badge).join('')}${labels}</svg>`;
}
