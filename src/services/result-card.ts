/**
 * Allowlisted result-card display model and on-demand PNG cards.
 * Preview, copy and export all use the same immutable fields.
 */

import { DRILL_CONFIGS, getDrillConfig, isSmartCubeDrill } from '../config/drill-config.js';
import { buildDrillShare, PUBLIC_SITE_ORIGIN } from './native-share.js';
import { resultDurationCopy } from './result-summary.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { DrillType, type NotationSessionData, type SessionData } from '../types.js';
import type { TracingResult } from '../storage/tracing-evidence-local.js';

export const RESULT_CARD_SQUARE = Object.freeze({ width: 1080, height: 1080 });
export const RESULT_CARD_STORY = Object.freeze({ width: 1080, height: 1920 });
export const RESULT_CARD_FILENAME = 'blindfoldcubing-result.png';
export const RESULT_CARD_SITE = 'blindfoldcubing.com';
export const RESULT_CARD_LOGO = '/media/logo.svg';

export type ResultCardLayout = 'square' | 'story';
export type ResultCardKind = 'result' | 'invitation';
export type ResultCardSupport = 'mapped' | 'fallback';

export interface ResultCardSize {
  width: number;
  height: number;
}

export interface ResultCardModel {
  kind: ResultCardKind;
  drill: DrillType | null;
  drillName: string;
  scoreLabel: string;
  scoreValue: string;
  details: readonly string[];
  modeLabel: string;
  invitationUrl: string;
  invitationText: string;
  copyText: string;
}

export interface RatedCardInput {
  drillType?: unknown;
  pairCount?: unknown;
  pieceCount?: unknown;
  recallAccuracy?: unknown;
  averageTime?: unknown;
  totalTime?: unknown;
  recallValidation?: { correctPairs?: unknown; missedPairs?: unknown; accuracy?: unknown } | null;
  notes?: unknown;
  id?: unknown;
  isCorrection?: unknown;
}

export interface TracingCardInput {
  drillType?: unknown;
  isCorrect?: unknown;
  score?: unknown;
  totalTime?: unknown;
  isCorrection?: unknown;
  scramble?: unknown;
  notes?: unknown;
}

const NAVY = '#101622';
const PANEL = '#161d2b';
const BLUE = '#155bea';
const ACCENT = '#a6ccff';
const TEXT = '#f3f6fc';
const MUTED = '#b6c2d6';

export function cardLayoutSize(layout: ResultCardLayout): ResultCardSize {
  switch (layout) {
    case 'square':
      return RESULT_CARD_SQUARE;
    case 'story':
      return RESULT_CARD_STORY;
    default: {
      const unexpected: never = layout;
      throw new Error(`Unknown card layout: ${unexpected}`);
    }
  }
}

export function finiteCardNumber(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

export function wrapCardLabel(text: string, maxChars: number): string[] {
  const width = Math.max(1, maxChars);
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const pieces = word.length > width ? word.match(new RegExp(`.{1,${width}}`, 'g')) ?? [word] : [word];
    for (const piece of pieces) {
      const next = current ? `${current} ${piece}` : piece;
      if (next.length <= width) {
        current = next;
      } else {
        if (current) lines.push(current);
        current = piece;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function installedDrillCardSupport(drill: unknown): ResultCardSupport {
  if (typeof drill !== 'string') return 'fallback';
  if (!DRILL_CONFIGS.has(drill as DrillType)) return 'fallback';
  const type = drill as DrillType;
  switch (type) {
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
    case DrillType.ALGORITHM_DRILL:
      return 'mapped';
    default: {
      const unexpected: never = type;
      void unexpected;
      return 'fallback';
    }
  }
}

function knownDrill(value: unknown): DrillType | null {
  if (typeof value !== 'string') return null;
  return DRILL_CONFIGS.has(value as DrillType) && installedDrillCardSupport(value) === 'mapped'
    ? value as DrillType
    : null;
}

function freezeModel(model: ResultCardModel): ResultCardModel {
  Object.freeze(model.details);
  return Object.freeze(model);
}

function invitationFor(drill: DrillType | null, count?: number | null): Pick<ResultCardModel, 'invitationUrl' | 'invitationText'> {
  const payload = drill ? buildDrillShare({ drill, count: count ?? undefined }) : buildDrillShare({});
  return { invitationUrl: payload.url, invitationText: payload.text };
}

function formatScorePercent(value: number): string {
  return `${Math.round(value)}%`;
}

function applyDuration(
  details: string[],
  input: {
    drillType: DrillType;
    averageTime?: number;
    totalTime?: number;
    pairCount?: number;
    pieceCount?: number;
    totalPieces?: number;
    isCorrection?: boolean;
    isReview?: boolean;
  }
): string {
  const duration = resultDurationCopy(input);
  details.push(...duration.competitive.filter(line => line.includes('per')), ...duration.informational);
  return duration.modeLabel;
}

function copyFrom(model: Omit<ResultCardModel, 'copyText'>): string {
  const lines = [
    model.drillName,
    model.kind === 'result' ? `${model.scoreLabel}: ${model.scoreValue}` : model.scoreValue,
    model.modeLabel,
    ...model.details,
    model.invitationText,
    RESULT_CARD_SITE
  ].filter(Boolean);
  return lines.join('\n');
}

function invitationModel(drill: DrillType | null, count?: number | null, reason = 'Practice invitation'): ResultCardModel {
  const name = drill ? formatDrillName(drill) : 'BlindfoldCubing practice';
  const invite = invitationFor(drill, count);
  const base = {
    kind: 'invitation' as const,
    drill,
    drillName: name,
    scoreLabel: 'Invitation',
    scoreValue: reason,
    details: ['Same kind of exercise, with new items each time.'],
    modeLabel: '',
    ...invite
  };
  return freezeModel({ ...base, copyText: copyFrom(base) });
}

function countUnit(drill: DrillType): string {
  switch (drill) {
    case DrillType.FLASH_PAIRS:
    case DrillType.EDGE_MEMORIZATION:
    case DrillType.CORNER_MEMORIZATION:
      return 'pairs';
    case DrillType.EDGE_NOTATION_DRILL:
    case DrillType.CORNER_NOTATION_DRILL:
      return 'stickers';
    case DrillType.EDGE_TRACING_DRILL:
    case DrillType.CORNER_TRACING_DRILL:
      return 'scramble';
    case DrillType.LETTER_EXECUTION:
    case DrillType.BLIND_SEQUENCE:
      return 'letters';
    case DrillType.ALGORITHM_DRILL:
      return 'repetitions';
    default: {
      const unexpected: never = drill;
      throw new Error(`Unknown drill type: ${unexpected}`);
    }
  }
}

function countLabel(drill: DrillType, count: number): string {
  const unit = countUnit(drill);
  if (unit === 'scramble') return count === 1 ? '1 scramble' : `${count} scrambles`;
  return `${count} ${unit}`;
}

export function resultCardCopyText(model: ResultCardModel): string {
  return model.copyText;
}

export function buildResultCardFromRatedSession(input: RatedCardInput | SessionData): ResultCardModel {
  const drill = knownDrill(input.drillType);
  if (!drill) return invitationModel(null);
  const count = finiteCardNumber('pieceCount' in input && input.pieceCount !== undefined ? input.pieceCount : input.pairCount);
  const accuracy = finiteCardNumber(input.recallAccuracy ?? input.recallValidation?.accuracy);
  if (count === null || accuracy === null) return invitationModel(drill, count);

  const details = [countLabel(drill, count)];
  if (drill === DrillType.ALGORITHM_DRILL && 'pairs' in input && Array.isArray(input.pairs)
      && input.pairs.length === count && count > 0) {
    const names = input.pairs.map(item => item?.pair);
    if (names.every(name => ['Edge swap', 'Corner swap', 'Parity'].includes(name))) {
      details.push(new Set(names).size === 1 ? names[0] : 'Mixed algorithms');
    }
  }
  const averageTime = finiteCardNumber(input.averageTime);
  const totalTime = finiteCardNumber(input.totalTime);
  const modeLabel = applyDuration(details, {
    drillType: drill,
    averageTime: averageTime ?? 0,
    totalTime: totalTime ?? undefined,
    pairCount: count,
    pieceCount: count,
    isCorrection: 'isCorrection' in input && input.isCorrection === true
  });

  const missed = Array.isArray(input.recallValidation?.missedPairs) ? input.recallValidation?.missedPairs.length : 0;
  const correct = Array.isArray(input.recallValidation?.correctPairs)
    ? input.recallValidation?.correctPairs.length
    : Math.round((accuracy / 100) * count);
  let scoreLabel = 'Accuracy';
  let scoreValue = formatScorePercent(accuracy);
  if (isSmartCubeDrill(drill)) {
    scoreLabel = drill === DrillType.ALGORITHM_DRILL ? 'Repetitions' : 'Letters';
    scoreValue = `${correct} / ${count}`;
    if (missed > 0) details.push(`Skipped ${missed}`);
  }

  const invite = invitationFor(drill, count);
  const base = {
    kind: 'result' as const,
    drill,
    drillName: formatDrillName(drill),
    scoreLabel,
    scoreValue,
    details,
    modeLabel,
    ...invite
  };
  return freezeModel({ ...base, copyText: copyFrom(base) });
}

export function buildResultCardFromNotation(session: NotationSessionData | Record<string, unknown>): ResultCardModel {
  const drill = knownDrill(session.drillType);
  if (!drill || (drill !== DrillType.EDGE_NOTATION_DRILL && drill !== DrillType.CORNER_NOTATION_DRILL)) {
    return invitationModel(drill);
  }
  const total = finiteCardNumber(session.totalPieces);
  const correct = finiteCardNumber(session.correctCount);
  const accuracy = finiteCardNumber(session.accuracy);
  if (total === null || correct === null || accuracy === null) return invitationModel(drill, total);

  const averageTime = finiteCardNumber(session.averageTime) ?? 0;
  const totalTime = finiteCardNumber(session.totalTime);
  const details = [countLabel(drill, total), `${formatScorePercent(accuracy)} accuracy`];
  const modeLabel = applyDuration(details, {
    drillType: drill,
    averageTime,
    totalTime: totalTime ?? undefined,
    totalPieces: total,
    isCorrection: session.isCorrection === true,
    isReview: session.isReview === true
  });
  const invite = invitationFor(drill, total);
  const base = {
    kind: 'result' as const,
    drill,
    drillName: formatDrillName(drill),
    scoreLabel: 'Stickers',
    scoreValue: `${correct} / ${total}`,
    details,
    modeLabel,
    ...invite
  };
  return freezeModel({ ...base, copyText: copyFrom(base) });
}

export function buildResultCardFromTracing(input: TracingCardInput | TracingResult): ResultCardModel {
  const drill = knownDrill(input.drillType);
  if (!drill || (drill !== DrillType.EDGE_TRACING_DRILL && drill !== DrillType.CORNER_TRACING_DRILL)) {
    return invitationModel(drill);
  }
  const score = finiteCardNumber('score' in input ? input.score : undefined);
  const isCorrect = input.isCorrect === true;
  const details = [countLabel(drill, 1)];
  const totalTime = finiteCardNumber('totalTime' in input ? input.totalTime : undefined);
  const modeLabel = applyDuration(details, {
    drillType: drill,
    totalTime: totalTime ?? undefined,
    isCorrection: input.isCorrection === true
  });
  const invite = invitationFor(drill, getDrillConfig(drill)?.defaultPairCount ?? 1);
  const base = {
    kind: 'result' as const,
    drill,
    drillName: formatDrillName(drill),
    scoreLabel: score !== null ? 'Score' : 'Trace',
    scoreValue: score !== null ? formatScorePercent(score) : (isCorrect ? 'Correct' : 'Needs another try'),
    details,
    modeLabel,
    ...invite
  };
  return freezeModel({ ...base, copyText: copyFrom(base) });
}

export function buildResultCardFromHistory(row: unknown): ResultCardModel {
  if (!row || typeof row !== 'object') return invitationModel(null);
  const record = row as Record<string, unknown>;
  const drill = knownDrill(record.drillType);
  if (!drill) return invitationModel(null);
  if (drill === DrillType.EDGE_NOTATION_DRILL || drill === DrillType.CORNER_NOTATION_DRILL) {
    return buildResultCardFromNotation(record);
  }
  if (drill === DrillType.EDGE_TRACING_DRILL || drill === DrillType.CORNER_TRACING_DRILL) {
    return buildResultCardFromTracing(record);
  }
  return buildResultCardFromRatedSession(record as RatedCardInput);
}

function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
  ctx.fill();
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxChars: number,
  lineHeight: number
): number {
  const lines = wrapCardLabel(text, maxChars);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return y + Math.max(lines.length, 1) * lineHeight;
}

async function loadLogo(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  return await new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = RESULT_CARD_LOGO;
  });
}

export async function drawResultCard(
  ctx: CanvasRenderingContext2D,
  model: ResultCardModel,
  layout: ResultCardLayout
): Promise<void> {
  const { width, height } = cardLayoutSize(layout);
  const margin = layout === 'story' ? 96 : 80;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = PANEL;
  fillRoundRect(ctx, margin, margin, width - margin * 2, height - margin * 2, 36);
  ctx.fillStyle = BLUE;
  ctx.fillRect(margin, margin, width - margin * 2, 12);

  const logo = await loadLogo();
  if (logo) ctx.drawImage(logo, margin + 36, margin + 48, 72, 72);

  ctx.fillStyle = ACCENT;
  ctx.font = '700 36px system-ui, sans-serif';
  ctx.fillText('BlindfoldCubing', margin + (logo ? 128 : 36), margin + 96);

  ctx.fillStyle = TEXT;
  ctx.font = '700 56px system-ui, sans-serif';
  let y = drawWrapped(ctx, model.drillName, margin + 48, layout === 'story' ? 420 : 280, 22, 64);

  ctx.fillStyle = ACCENT;
  ctx.font = '600 32px system-ui, sans-serif';
  y = drawWrapped(ctx, model.scoreLabel, margin + 48, y + 24, 28, 40);

  ctx.fillStyle = TEXT;
  ctx.font = '800 120px system-ui, sans-serif';
  y = drawWrapped(ctx, model.scoreValue, margin + 48, y + 110, 14, 120);

  ctx.fillStyle = MUTED;
  ctx.font = '500 34px system-ui, sans-serif';
  if (model.modeLabel) y = drawWrapped(ctx, model.modeLabel, margin + 48, y + 20, 28, 42);
  for (const detail of model.details) {
    y = drawWrapped(ctx, detail, margin + 48, y + 16, 30, 42);
  }

  ctx.fillStyle = ACCENT;
  ctx.font = '600 32px system-ui, sans-serif';
  ctx.fillText(RESULT_CARD_SITE, margin + 48, height - margin - 48);
}

export async function encodeResultCardPng(model: ResultCardModel, layout: ResultCardLayout): Promise<Blob> {
  const { width, height } = cardLayoutSize(layout);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  await drawResultCard(ctx, model, layout);
  ctx.getImageData(0, 0, 1, 1);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('PNG encoding failed');
  return blob;
}

export function publicCardOrigin(): string {
  return PUBLIC_SITE_ORIGIN;
}
