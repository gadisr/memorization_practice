/**
 * CSV export service for session data
 */

import { SessionData, NotationSessionData, DrillType } from '../types.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { canonicalSourceId, displayFeedbackNote, sourceKindForDrill } from './drill-feedback.js';
import { findFeedback } from '../storage/drill-feedback-local.js';
import { readActiveAccountId } from '../storage/course-progress-local.js';

function exportNote(session: SessionData | NotationSessionData): string {
  const owner = readActiveAccountId();
  const feedback = findFeedback(owner, sourceKindForDrill(session.drillType), canonicalSourceId(session))
    ?? findFeedback(null, sourceKindForDrill(session.drillType), canonicalSourceId(session));
  const displayed = displayFeedbackNote({
    feedback,
    sessionNotes: session.notes,
    drillType: session.drillType
  });
  if (displayed) return displayed;
  if (session.notes && (session.drillType === DrillType.LETTER_EXECUTION || session.drillType === DrillType.BLIND_SEQUENCE)) {
    return session.notes;
  }
  return '';
}

const CSV_HEADERS = [
  'Date',
  'Drill',
  '#Pairs',
  'Avg Time (sec)',
  'Recall Accuracy (%)',
  'Vividness (1-5)',
  'Flow (1-3)',
  'Notes'
];

export function generateCSV(sessions: SessionData[]): string {
  const rows: string[] = [CSV_HEADERS.join(',')];
  
  for (const session of sessions) {
    const row = [
      formatDate(session.date),
      formatDrillType(session.drillType),
      session.pairCount.toString(),
      session.averageTime.toFixed(2),
      session.recallAccuracy.toFixed(1),
      session.vividness?.toString() || '-',
      session.flow?.toString() || '-',
      escapeCsvField(exportNote(session) || session.notes || '')
    ];
    rows.push(row.join(','));
  }
  
  return rows.join('\n');
}

export function downloadCSV(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  
  // Check for IE 10+ (legacy browser support)
  const nav = navigator as any;
  if (nav.msSaveBlob) {
    nav.msSaveBlob(blob, filename);
  } else {
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  return date.toLocaleDateString('en-US');
}

function formatDrillType(type: DrillType): string {
  return formatDrillName(type);
}

function escapeCsvField(field: string): string {
  if (field.includes(',') || field.includes('"') || field.includes('\n')) {
    return `"${field.replace(/"/g, '""')}"`;
  }
  return field;
}

export function generateNotationCSV(sessions: NotationSessionData[]): string {
  const headers = [
    'Date',
    'Drill Type',
    'Total Pieces',
    'Correct',
    'Accuracy (%)',
    'Avg Time (sec)',
    'Notes'
  ];
  
  const rows: string[] = [headers.join(',')];
  
  for (const session of sessions) {
    const row = [
      formatDate(session.date),
      formatDrillType(session.drillType),
      session.totalPieces.toString(),
      session.correctCount.toString(),
      session.accuracy.toFixed(1),
      session.averageTime.toFixed(2),
      escapeCsvField(exportNote(session) || session.notes || '')
    ];
    rows.push(row.join(','));
  }
  
  return rows.join('\n');
}

export function generateCombinedCSV(pairSessions: SessionData[], notationSessions: NotationSessionData[]): string {
  const headers = [
    'Date',
    'Drill Type',
    'Count',
    'Avg Time (sec)',
    'Accuracy/Recall (%)',
    'Quality',
    'Notes'
  ];
  
  const rows: string[] = [headers.join(',')];
  
  // Add pair sessions
  for (const session of pairSessions) {
    const quality = session.vividness 
      ? `Vividness: ${session.vividness}`
      : session.flow 
        ? `Flow: ${session.flow}`
        : '-';
    
    const row = [
      formatDate(session.date),
      formatDrillType(session.drillType),
      session.pairCount.toString(),
      session.averageTime.toFixed(2),
      session.recallAccuracy.toFixed(1),
      quality,
      escapeCsvField(exportNote(session) || session.notes || '')
    ];
    rows.push(row.join(','));
  }
  
  // Add notation sessions
  for (const session of notationSessions) {
    const row = [
      formatDate(session.date),
      formatDrillType(session.drillType),
      session.totalPieces.toString(),
      session.averageTime.toFixed(2),
      session.accuracy.toFixed(1),
      '-',
      escapeCsvField(exportNote(session) || session.notes || '')
    ];
    rows.push(row.join(','));
  }
  
  return rows.join('\n');
}

