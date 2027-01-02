import { COLORS, FACE_COLORS } from '../models/cube-models.js';
import { applyMovesToFacelets, SOLVED_FACELETS } from '../services/cube-facelets.js';

type Point = [number, number];
type Face = keyof typeof FACE_COLORS;
// Fixed camera so that "top-left" always refers to the learner's original grip.
const project = (x: number, y: number, z: number): Point =>
  [145 + 34*x - 25*z, 43 + 12*x + 17*z + 34*y];

const spots = {
  destination: { label: 'Top-left', indices: [3, 37], anchor: [54, 21], align: 'left' },
  buffer: { label: 'Top-right', indices: [5, 10], anchor: [262, 21], align: 'right' },
  front: { label: 'Top-front', indices: [19, 7], anchor: [6, 204], align: 'left' },
  side: { label: 'Front-right', indices: [12, 23], anchor: [313, 228], align: 'right' }
} as const;
type Spot = keyof typeof spots;

function draw(canvas: HTMLCanvasElement, state: string, targets: Spot[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = 316 * 3;
  canvas.height = 250 * 3;
  ctx.scale(3, 3);
  ctx.lineJoin = ctx.lineCap = 'round';
  const centers = new Map<number, Point>();
  const color = (index: number) => FACE_COLORS[state[index] as Face];

  const face = (offset: number, at: (col: number, row: number) => Point) => {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const index = offset + row*3 + col;
        centers.set(index, at(col + .5, row + .5));
        ctx.beginPath();
        ctx.moveTo(...at(col, row));
        ctx.lineTo(...at(col+1, row));
        ctx.lineTo(...at(col+1, row+1));
        ctx.lineTo(...at(col, row+1));
        ctx.closePath();
        ctx.fillStyle = COLORS[color(index)];
        ctx.fill();
        ctx.fillStyle = offset === 9 ? '#00000024' : offset === 18 ? '#00000009' : '#ffffff0d';
        ctx.fill();
        ctx.strokeStyle = '#101725';
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
    }
  };
  face(0, (x,z) => project(x,0,z));
  face(18, (x,y) => project(x,y,3));
  face(9, (z,y) => project(3,y,3-z));

  const ink = getComputedStyle(canvas).color;
  const descriptions = targets.map(key => {
    const { label, indices, anchor, align } = spots[key];
    const [x,y] = centers.get(indices[0])!;
    const [ax,ay] = anchor;
    const end = align === 'left' ? ax + 22 : ax - 22;
    const lineY = ay + (key === 'front' || key === 'side' ? -12 : 12);
    ctx.beginPath();
    ctx.moveTo(end, lineY);
    ctx.lineTo(end + (align === 'left' ? 14 : -14), lineY);
    ctx.lineTo(x,y);
    for (const [width, stroke] of [[5,'#101725'],[2.5,'#8bceff']] as const) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x,y,5,0,Math.PI*2);
    ctx.fillStyle = '#101725';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(label,ax,ay);
    return label + ': ' + indices.map(color).join(' and ');
  });
  canvas.setAttribute('aria-label', 'Cube after these turns. ' + descriptions.join('. '));
}

export function drawEdgeWalk() {
  let state = SOLVED_FACELETS;
  document.querySelectorAll<HTMLElement>('[data-walk-moves]').forEach(code => {
    // innerText is empty while the section is collapsed.
    state = applyMovesToFacelets(state, code.textContent!.trim().split(/\s+/));
    const canvas = code.closest('.walk-step')?.querySelector<HTMLCanvasElement>('canvas[data-spots]');
    if (canvas) draw(canvas, state, canvas.dataset.spots!.split(' ') as Spot[]);
  });
}
