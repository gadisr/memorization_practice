/**
 * Drill configuration data for all training modes
 */

import { DrillType, QualityMetric, DrillConfig } from '../types.js';

/**
 * General introduction to BLD memorization technique
 */
export const BLD_TECHNIQUE_INTRO = `
<h3>About Blindfold Cubing Memorization</h3>
<p>Blindfold (BLD) cubing requires memorizing the cube's state using a letter-pair system (typically Speffz notation). 
Each piece position is assigned a letter, and the solution is encoded as a sequence of letter pairs representing 
piece swaps or cycles.</p>

<p><strong>The Challenge:</strong> A 3x3 BLD solve requires memorizing about 10 letter pairs (edges and corners), 
ideally in under a minute, then recalling them accurately during execution. Success depends on three key skills:</p>

<ul>
  <li><strong>Speed:</strong> Convert letters to vivid mental images instantly</li>
  <li><strong>Story Building:</strong> Chain images into memorable narratives</li>
  <li><strong>Recall Accuracy:</strong> Retrieve the sequence without errors under pressure</li>
</ul>

<p>This trainer develops these skills progressively through targeted drills, from individual pair recognition 
to executing letters on a smart cube.</p>
`;

export const DRILL_CONFIGS: Map<DrillType, DrillConfig> = new Map([
  [DrillType.FLASH_PAIRS, {
    type: DrillType.FLASH_PAIRS,
    lessonUrl: '/guides/improve-visualization-memory.html',
    defaultPairCount: 8,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'See letter pairs one at a time, picture each one, then type them from memory',
    introduction: 'Flash Pairs presents individual letter pairs one at a time at your own pace. Each pair should trigger an immediate mental image based on your memorization system.',
    howItHelps: 'This drill builds the foundational skill of instant letter-to-image conversion. During a BLD solve, you need to convert each letter pair to a vivid mental image in under 1 second. Flash Pairs trains raw visualization speed and image clarity, which directly impacts your overall memorization speed. The vividness rating helps you identify weak pairs that need more practice or better imagery.'
  }],
  [DrillType.EDGE_NOTATION_DRILL, {
    type: DrillType.EDGE_NOTATION_DRILL,
    lessonUrl: '/lettering-system.html',
    defaultPairCount: 24,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Recognize Speffz notation from 2-color edge pieces - Accuracy & Speed',
    introduction: 'Edge Notation Drill shows you cube edge pieces (2 colors) and asks you to identify the correct Speffz letter. You must know which letter corresponds to each color combination and orientation.',
    howItHelps: 'Before you can memorize, you must accurately and quickly identify pieces using Speffz notation. Mistakes in notation = memorizing the wrong solution. This drill trains automatic piece recognition, reducing the time spent identifying letters during memo. It also reinforces the physical letter scheme, making the conversion from physical piece → letter → image completely automatic. Fast, accurate notation reading is the foundation that everything else builds on.'
  }],
  [DrillType.CORNER_NOTATION_DRILL, {
    type: DrillType.CORNER_NOTATION_DRILL,
    lessonUrl: '/lettering-system.html',
    defaultPairCount: 24,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Recognize Speffz notation from 3-color corner pieces - Accuracy & Speed',
    introduction: 'Corner Notation Drill displays corner pieces (3 colors) and asks for the Speffz letter. Corners are more complex than edges due to three stickers and multiple possible orientations.',
    howItHelps: 'Corner notation is trickier than edges because you must identify which of the three stickers is the "reference" sticker in your scheme. This drill builds automatic corner recognition, preventing notation errors that would ruin your solve. Like edge notation, speed here directly reduces your memo time. Mastering both edge and corner notation means you can focus entirely on memorization during actual solves, rather than struggling to identify pieces.'
  }],
  [DrillType.CORNER_TRACING_DRILL, {
    type: DrillType.CORNER_TRACING_DRILL,
    lessonUrl: '/guides/tracing-corners.html',
    defaultPairCount: 1,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Trace corner cycles from scramble string',
    introduction: 'Corner Tracing Drill presents you with a scramble string and asks you to trace the corner cycles, inputting the correct letter sequence that represents the corner movements.',
    howItHelps: 'This drill trains the core skill of corner tracing - following how corner pieces move through cycles during a scramble. It builds the foundation for corner memorization by teaching you to track piece movements and convert them to letter sequences. This is essential for BLD corner memorization where you must trace and memorize corner cycles accurately.'
  }],
  [DrillType.EDGE_TRACING_DRILL, {
    type: DrillType.EDGE_TRACING_DRILL,
    lessonUrl: '/guides/tracing-edges.html',
    defaultPairCount: 1,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Trace edge cycles from scramble string',
    introduction: 'Edge Tracing Drill presents you with a scramble string and asks you to trace the edge cycles, inputting the correct letter sequence that represents the edge movements.',
    howItHelps: 'This drill trains the core skill of edge tracing - following how edge pieces move through cycles during a scramble. It builds the foundation for edge memorization by teaching you to track piece movements and convert them to letter sequences. This is essential for BLD edge memorization where you must trace and memorize edge cycles accurately.'
  }],
  [DrillType.EDGE_MEMORIZATION, {
    type: DrillType.EDGE_MEMORIZATION,
    lessonUrl: '/guides/improve-visualization-memory.html',
    defaultPairCount: 8,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Memorize edge colors and recall as letters - Color to letter memorization',
    introduction: 'Edge Memorization shows you edge pieces (2 colors) one at a time. Your task is to memorize the colors, convert them to Speffz letters in your mind, and then recall the letters in sequence at the end.',
    howItHelps: 'This drill bridges the gap between recognizing piece colors and memorizing letter sequences. You practice the full workflow: see colors → identify notation → memorize as letters → recall. This trains the complete memorization process from visual piece recognition to letter recall, which is exactly what you do during a real BLD solve. It builds automatic color-to-letter conversion while also training memorization and recall skills.'
  }],
  [DrillType.CORNER_MEMORIZATION, {
    type: DrillType.CORNER_MEMORIZATION,
    lessonUrl: '/guides/improve-visualization-memory.html',
    defaultPairCount: 8,
    qualityMetric: QualityMetric.VIVIDNESS,
    description: 'Memorize corner colors and recall as letters - Color to letter memorization',
    introduction: 'Corner Memorization displays corner pieces (3 colors) one at a time. Your task is to memorize the colors, convert them to Speffz letters in your mind, and then recall the letters in sequence at the end.',
    howItHelps: 'Like Edge Memorization, this drill trains the complete workflow from visual piece recognition to letter recall. Corners are more challenging due to three stickers and multiple orientations. This drill builds automatic corner color-to-letter conversion while training memorization and ordered recall. Mastering this means you can seamlessly go from seeing a scrambled corner to memorizing and recalling its letter notation during actual solves.'
  }],
  [DrillType.ALGORITHM_DRILL, {
    type: DrillType.ALGORITHM_DRILL,
    lessonUrl: '/guides/speffz-notation.html',
    defaultPairCount: 6,
    qualityMetric: QualityMetric.FLOW,
    description: 'Practice edge swap, corner swap and parity with automatic timing.',
    introduction: 'Choose one algorithm or cycle through all three. Use a Bluetooth cube in Chrome or Edge. The drill checks the effect of each algorithm from your current cube state.',
    howItHelps: 'Build muscle memory for the three Old Pochmann algorithms before adding setup moves and undo moves.'
  }],
  [DrillType.LETTER_EXECUTION, {
    type: DrillType.LETTER_EXECUTION,
    lessonUrl: '/guides/solving-edges.html',
    defaultPairCount: 10,
    qualityMetric: QualityMetric.FLOW,
    description: 'Execute letters on a smart cube - setup, swap, undo, timed per letter',
    introduction: 'Letter Execution shows one letter at a time. Perform its setup move, the swap algorithm and the undo on your Bluetooth smart cube. The cube detects when the letter is complete and moves to the next one. Requires Chrome or Edge.',
    howItHelps: 'Memorization is only half of a blindfold solve. This drill trains fast, correct execution of every letter, shows which letters are slow or wrong, and works from any cube state.'
  }],
  [DrillType.BLIND_SEQUENCE, {
    type: DrillType.BLIND_SEQUENCE,
    lessonUrl: '/guides/first-blind-solve.html',
    defaultPairCount: 6,
    qualityMetric: QualityMetric.FLOW,
    description: 'Memorize letters, then execute them blind on a smart cube',
    introduction: 'Blind Sequence shows a list of letters to memorize, hides them, and checks your execution on a Bluetooth smart cube. The results show where the sequence broke. Requires Chrome or Edge.',
    howItHelps: 'This drill joins memo and execution, the way a real blindfold solve does, without needing a full solve. You learn whether errors come from memory or from execution.'
  }]
]);

export function getDrillConfig(type: DrillType): DrillConfig | undefined {
  return DRILL_CONFIGS.get(type);
}

export function isSmartCubeDrill(
  type: DrillType
): type is DrillType.ALGORITHM_DRILL | DrillType.LETTER_EXECUTION | DrillType.BLIND_SEQUENCE {
  return type === DrillType.ALGORITHM_DRILL || type === DrillType.LETTER_EXECUTION || type === DrillType.BLIND_SEQUENCE;
}

export function getAllDrillConfigs(): DrillConfig[] {
  return Array.from(DRILL_CONFIGS.values());
}

export function drillCountLabel(type: DrillType): string {
  switch (type) {
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
      return 'Number of Pairs';
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
      return 'Number of Pieces';
    case DrillType.ALGORITHM_DRILL:
      return 'Number of Repetitions';
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
      return 'Number of Letters';
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
      return 'Number of Scrambles';
    default: {
      const unexpected: never = type;
      throw new Error(`Unknown drill type: ${unexpected}`);
    }
  }
}


