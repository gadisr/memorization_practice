// Run after npm run build. Reuse the actual lesson diagram and sticker layout.
import { chromium } from 'playwright';
import { renderCubeDiagram } from '../dist/ui/cube-diagram.js';
import { SOLVED_FACELETS } from '../dist/services/cube-facelets.js';

const previews = [
  ['index', 'Blindfold cubing', '10 free lessons and interactive drills'],
  ['intro', 'How a blind solve works', 'Trace the pieces. Remember the targets.'],
  ['lettering-system', 'Speffz lettering scheme', '3×3 edge and corner maps'],
  ['speffz-notation', 'Printable Speffz chart', 'Letters, setup moves and algorithms'],
  ['speffz-trainer', 'Speffz trainer', 'Try a five-sticker quiz'],
  ['letter-pairs', 'Letter pair practice', 'Turn pairs of letters into pictures'],
  ['edge-tracing', 'Edge tracing practice', 'Follow the pieces through a cycle'],
  ['parity', 'Old Pochmann parity', 'When to use the parity algorithm'],
  ['gear', 'Blindfold cubing gear', 'What you need for your first solve']
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [slug, title, subtitle] of previews) {
    const diagram = renderCubeDiagram({
      facelets: SOLVED_FACELETS,
      letters: slug === 'edge-tracing' ? 'edges' : slug === 'gear' ? 'off' : 'all'
    });
    await page.setContent(`<!doctype html><style>
      body { margin:0; display:flex; align-items:center; height:100vh; color:white;
             font-family:Arial,sans-serif; background:radial-gradient(circle at 80% 40%,#233e61,#0c1422 70%); }
      main { width:520px; margin:0 24px 0 64px; }
      header { font-size:26px; color:#93c5fd; font-weight:700; }
      h1 { font-size:72px; line-height:1.03; letter-spacing:-3px; margin:36px 0 24px; }
      p { font-size:32px; line-height:1.25; color:#d3dfed; margin:0; }
      svg { width:540px; }
    </style>
    <main><header>BlindfoldCubing.com</header><h1>${title}</h1><p>${subtitle}</p></main>${diagram}`);
    await page.screenshot({ path: `public/media/share/${slug}.png` });
  }
} finally {
  await browser.close();
}
