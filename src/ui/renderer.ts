/**
 * UI rendering functions
 */

import { DrillConfig, QualityMetric, SessionData, DrillType, RecallValidation, NotationSessionData } from '../types.js';
import { canonicalSourceId, isMachineGeneratedSummary, sourceKindForDrill } from '../services/drill-feedback.js';
import { findFeedback } from '../storage/drill-feedback-local.js';
import type { TracingResult } from '../storage/tracing-evidence-local.js';
import { currentOwner } from '../services/practice-activity-sync.js';
import { renderHistoryFeedback } from './drill-feedback.js';
import { closeResultCard } from './result-card.js';
import { mountResultShare } from './share-dialog.js';
import { buildResultCardFromHistory, buildResultCardFromTracing } from '../services/result-card.js';
import { historyDurationLabels } from '../services/result-summary.js';
import { getQualityScaleLabel, getQualityScaleMax } from '../services/quality-adapter.js';
import { formatTime } from '../services/timer.js';
import { isOrderRequired } from '../services/recall-validator.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { calendarDaysBetween } from '../utils/local-date.js';
import { calculateUserStats, calculateDrillGroupStats, UserStats, UserStatsOptions, getUnderPracticedDrills } from '../services/stats-calculator.js';
import { buildEncouragementMessages } from '../services/practice-encouragement.js';
import { hasComparableSpeed } from '../services/session-mode.js';
import { drillCountLabel, getAllDrillConfigs, isSmartCubeDrill } from '../config/drill-config.js';
import { validatedDrillCount } from '../services/drill-count.js';
import { getAuthState } from '../services/auth-service.js';
import { refreshAuthUI } from './auth-ui.js';
import { updateLessonPracticeBar } from './lesson-practice.js';
import {
  dismissRegistration,
  invitationCopy,
  isRegistrationDismissed
} from '../services/registration-policy.js';
import { resetTrainingScroll, syncTrainingChrome } from './training-chrome.js';

export function showScreen(screenId: string): void {
  const screens = document.querySelectorAll('.screen');
  screens.forEach(screen => screen.classList.add('hidden'));
  
  const targetScreen = document.getElementById(screenId);
  if (targetScreen) {
    targetScreen.classList.remove('hidden');
    
    // Refresh auth UI when showing dashboard screens (both training dashboard and home dashboard)
    // Use setTimeout to ensure DOM is ready after screen is shown
    if (screenId === 'dashboard-screen' || screenId === 'home-dashboard-screen' || screenId === 'stats-screen') {
      setTimeout(() => {
        refreshAuthUI();
      }, 0);
    }
  }

  updateLessonPracticeBar(screenId);
  resetTrainingScroll();
  syncTrainingChrome(screenId);
}

export function renderStickerReviewPanel(status: string, nextDueDate: string | null, isMixedPractice: boolean): void {
  const panelStatus = document.getElementById('sticker-review-status');
  const nextDue = document.getElementById('sticker-review-next-due');
  if (panelStatus) panelStatus.textContent = status;
  if (nextDue) {
    nextDue.textContent = nextDueDate
      ? `Next due date: ${nextDueDate}`
      : (isMixedPractice ? 'No stickers are due yet. Mixed practice is ready.' : '');
  }
}

export function renderSetupScreen(configs: DrillConfig[]): void {
  const select = document.getElementById('drill-select') as HTMLSelectElement;
  if (!select) return;
  
  // Clear existing options except the first placeholder
  select.innerHTML = '<option value="">Select a drill...</option>';
  
  // Add drill options
  configs.forEach(config => {
    const option = document.createElement('option');
    option.value = config.type;
    option.textContent = formatDrillName(config.type);
    select.appendChild(option);
  });
}

export function updateDrillDescription(config: DrillConfig): void {
  const desc = document.getElementById('drill-description');
  const pairCountInput = document.getElementById('pair-count') as HTMLInputElement;
  const drillInfoBtn = document.getElementById('show-drill-info-btn');
  
  if (desc) {
    desc.textContent = config.description;
  }
  
  // Show/hide drill info button based on whether we have intro text
  if (drillInfoBtn) {
    if (config.introduction && config.howItHelps) {
      drillInfoBtn.classList.remove('hidden');
    } else {
      drillInfoBtn.classList.add('hidden');
    }
  }
  
  const countLabel = document.querySelector('label[for="pair-count"]');
  if (countLabel) {
    countLabel.textContent = drillCountLabel(config.type);
  }
  
  if (pairCountInput) {
    pairCountInput.value = config.defaultPairCount.toString();
    
    // Disable pair count for notation drills (always 24 pieces, or a short lesson set)
    if (config.type === DrillType.EDGE_NOTATION_DRILL || config.type === DrillType.CORNER_NOTATION_DRILL) {
      const shortCount = validatedDrillCount(config.type, new URLSearchParams(window.location.search).get('count'));
      const isShortSet = shortCount > 0 && shortCount < 24;
      pairCountInput.value = String(shortCount);
      pairCountInput.disabled = true;
      pairCountInput.title = isShortSet ? `${shortCount} untimed pieces` : 'All 24 pieces must be practiced';
    } else {
      const requested = new URLSearchParams(window.location.search).get('count');
      if (requested !== null) {
        pairCountInput.value = String(validatedDrillCount(config.type, requested));
      }
      pairCountInput.disabled = false;
      pairCountInput.title = '';
    }
  }
}

export function renderSessionScreen(pair: string, currentIndex: number, total: number): void {
  const pairDisplay = document.getElementById('current-pair');
  const counter = document.getElementById('pair-counter');
  
  if (pairDisplay) {
    pairDisplay.textContent = pair;
  }
  
  if (counter) {
    counter.textContent = `Pair ${currentIndex + 1} of ${total}`;
  }
}

export function renderRatingScreen(metric: QualityMetric, pairCount: number, drillType: DrillType): void {
  const qualityLabel = document.getElementById('quality-label');
  const qualityRating = document.getElementById('quality-rating');
  const recallHint = document.getElementById('recall-hint');
  const recallTextInput = document.getElementById('recall-text-input') as HTMLTextAreaElement;
  
  if (qualityLabel) {
    const labelText = metric === QualityMetric.VIVIDNESS 
      ? 'Vividness Rating (1-5)' 
      : 'Flow Rating (1-3)';
    qualityLabel.textContent = labelText;
  }
  
  if (qualityRating) {
    const maxRating = getQualityScaleMax(metric);
    qualityRating.innerHTML = '';
    
    for (let i = 1; i <= maxRating; i++) {
      const label = document.createElement('label');
      label.className = 'rating-option';
      
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'quality';
      radio.value = i.toString();
      radio.id = `quality-${i}`;
      
      const text = document.createElement('span');
      text.textContent = getQualityScaleLabel(metric, i);
      
      label.appendChild(radio);
      label.appendChild(text);
      qualityRating.appendChild(label);
    }
  }
  
  // Set hint text based on drill type
  if (recallHint) {
    const orderRequired = isOrderRequired(drillType);
    recallHint.textContent = orderRequired
      ? "⚠️ Enter pairs in the exact order they were shown"
      : "✓ Order doesn't matter - just recall all pairs";
  }
  
  // Focus on textarea
  if (recallTextInput) {
    recallTextInput.value = '';
    recallTextInput.focus();
  }

  const feedbackContainer = document.getElementById('recall-feedback');
  if (feedbackContainer) {
    feedbackContainer.classList.add('hidden');
  }

  const saveBtn = document.getElementById('save-btn');
  const discardBtn = document.getElementById('discard-btn');
  const emptyRecallBtn = document.getElementById('empty-recall-btn');
  const resultActions = document.getElementById('session-result-actions');
  const feedbackHost = document.getElementById('rating-drill-feedback');
  const productHost = document.getElementById('rating-product-feedback');
  const shareHost = document.getElementById('rating-native-share');
  const cardHost = document.getElementById('rating-result-card');
  saveBtn?.classList.remove('hidden');
  discardBtn?.classList.remove('hidden');
  emptyRecallBtn?.classList.remove('hidden');
  resultActions?.classList.add('hidden');
  document.getElementById('rating-result-summary')?.classList.add('hidden');
  document.getElementById('rating-save-status')?.classList.add('hidden');
  document.getElementById('rating-note-details')?.classList.add('hidden');
  document.getElementById('retry-save-btn')?.classList.add('hidden');
  document.getElementById('undo-save-btn')?.classList.add('hidden');
  feedbackHost?.classList.add('hidden');
  feedbackHost?.replaceChildren();
  productHost?.classList.add('hidden');
  productHost?.replaceChildren();
  shareHost?.classList.add('hidden');
  shareHost?.replaceChildren();
  cardHost?.classList.add('hidden');
  cardHost?.replaceChildren();
  if (saveBtn) (saveBtn as HTMLButtonElement).disabled = false;
}

export function renderRecallFeedback(validation: RecallValidation): void {
  const feedbackContainer = document.getElementById('recall-feedback');
  const statsContainer = document.getElementById('recall-stats');
  const detailsContainer = document.getElementById('recall-details');
  
  if (!feedbackContainer || !statsContainer || !detailsContainer) return;
  
  // Show feedback container
  feedbackContainer.classList.remove('hidden');
  
  // Render stats
  statsContainer.innerHTML = '';
  
  const accuracyDiv = document.createElement('div');
  accuracyDiv.className = 'recall-stat';
  accuracyDiv.innerHTML = `
    <div class="stat-value" style="color: ${validation.accuracy >= 90 ? '#4CAF50' : validation.accuracy >= 70 ? '#FF9800' : '#F44336'}">
      ${validation.accuracy.toFixed(0)}%
    </div>
    <div class="stat-label">Accuracy</div>
  `;
  
  const correctDiv = document.createElement('div');
  correctDiv.className = 'recall-stat';
  correctDiv.innerHTML = `
    <div class="stat-value" style="color: #4CAF50">${validation.correctPairs.length}</div>
    <div class="stat-label">Correct</div>
  `;
  
  const missedDiv = document.createElement('div');
  missedDiv.className = 'recall-stat';
  missedDiv.innerHTML = `
    <div class="stat-value" style="color: #F44336">${validation.missedPairs.length}</div>
    <div class="stat-label">Missed</div>
  `;
  
  statsContainer.appendChild(accuracyDiv);
  statsContainer.appendChild(correctDiv);
  statsContainer.appendChild(missedDiv);
  
  // Render details
  detailsContainer.innerHTML = '';
  
  // Correct pairs
  validation.correctPairs.forEach(pair => {
    const item = document.createElement('div');
    item.className = 'recall-item correct';
    item.innerHTML = `
      <span class="recall-icon">✓</span>
      <span>${pair}</span>
      <span style="margin-left: auto; opacity: 0.7;">Correct</span>
    `;
    detailsContainer.appendChild(item);
  });
  
  // Incorrect pairs (for ordered validation)
  validation.incorrectPairs.forEach(pair => {
    const item = document.createElement('div');
    item.className = 'recall-item incorrect';
    item.innerHTML = `
      <span class="recall-icon">✗</span>
      <span>${pair}</span>
      <span style="margin-left: auto; opacity: 0.7;">Wrong position</span>
    `;
    detailsContainer.appendChild(item);
  });
  
  // Missed pairs
  validation.missedPairs.forEach(pair => {
    const item = document.createElement('div');
    item.className = 'recall-item missed';
    item.innerHTML = `
      <span class="recall-icon">⚠</span>
      <span>${pair}</span>
      <span style="margin-left: auto; opacity: 0.7;">Not recalled</span>
    `;
    detailsContainer.appendChild(item);
  });
  
  // Extra pairs
  validation.extraPairs.forEach(pair => {
    const item = document.createElement('div');
    item.className = 'recall-item extra';
    item.innerHTML = `
      <span class="recall-icon">ℹ</span>
      <span>${pair}</span>
      <span style="margin-left: auto; opacity: 0.7;">Not in session</span>
    `;
    detailsContainer.appendChild(item);
  });
}

export function renderDashboard(sessions: SessionData[], notationSessions: any[] = []): void {
  renderDashboardStats(sessions, notationSessions);
  renderSessionsTable(sessions, notationSessions);
  
  // Refresh auth UI to ensure correct authentication state is displayed
  refreshAuthUI();
  
  // Initialize charts - load Chart.js first if needed
  if (typeof window !== 'undefined') {
    import('./chart-renderer.js').then(async ({ initializeCharts, loadChartJS }) => {
      // Load Chart.js if not already loaded
      if (typeof (window as any).Chart === 'undefined') {
        await loadChartJS();
      }
      initializeCharts(sessions, notationSessions);
    }).catch(error => {
      console.error('Failed to load chart renderer:', error);
    });
  }
}

/**
 * Render Stats Page with filtering and pagination
 */
export function renderStatsPage(
  sessions: SessionData[],
  notationSessions: any[] = [],
  loadState: { sessionsOk: boolean; notationOk: boolean } = { sessionsOk: true, notationOk: true },
  tracingResults: TracingResult[] = [],
  progress: { lessonOnly?: boolean; pendingCount?: number } = {}
): void {
  const emptyState = document.getElementById('stats-empty-state');
  const statsBody = document.getElementById('stats-body');
  const loading = document.getElementById('stats-loading');
  const bothReady = loadState.sessionsOk && loadState.notationOk;
  const gradedTracing = tracingResults.filter(result => !result.isCorrection);
  const hasSessions = sessions.length > 0 || notationSessions.length > 0;
  const lessonOnly = Boolean(progress.lessonOnly) && !hasSessions && gradedTracing.length === 0;
  const showEmpty = bothReady && !hasSessions && gradedTracing.length === 0;

  loading?.classList.add('hidden');
  document.getElementById('stats-solve-error')?.classList.toggle('hidden', loadState.sessionsOk);
  document.getElementById('stats-notation-error')?.classList.toggle('hidden', loadState.notationOk);
  const pending = document.getElementById('stats-pending-state');
  const pendingCount = progress.pendingCount ?? 0;
  if (pending) {
    pending.classList.toggle('hidden', pendingCount === 0);
    pending.toggleAttribute('hidden', pendingCount === 0);
    const copy = pending.querySelector('[data-pending-copy]');
    if (copy) {
      copy.textContent = pendingCount === 1
        ? 'Save failed or is still pending. This result is kept on this device until Retry succeeds.'
        : `${pendingCount} results are still pending. They stay on this device until Retry succeeds.`;
    }
  }
  if (emptyState && statsBody) {
    emptyState.classList.toggle('hidden', !showEmpty);
    statsBody.classList.toggle('hidden', !hasSessions);
    const heading = emptyState.querySelector('h1');
    const detail = emptyState.querySelector('p');
    if (heading && detail) {
      heading.textContent = lessonOnly ? 'Lessons count even without a saved drill' : 'Your training history starts here';
      detail.textContent = lessonOnly
        ? 'A completed lesson is a learning day. Drill accuracy, speed and review appear after your first graded set.'
        : 'Complete your first drill to track your accuracy, speed and improvement.';
    }
    emptyState.toggleAttribute('data-lesson-only', lessonOnly);
  }

  if (hasSessions) {
    renderStatsPageFilters();
    renderStatsPageSessionsTable(sessions, notationSessions);
  }
  renderTracingHistory(gradedTracing);

  // Refresh auth UI to ensure correct authentication state is displayed
  refreshAuthUI();
}

function renderTracingHistory(results: TracingResult[]): void {
  const root = document.getElementById('tracing-history');
  if (!root) return;
  root.replaceChildren();
  const visible = [...results].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  root.hidden = visible.length === 0;
  root.classList.toggle('hidden', visible.length === 0);
  if (!visible.length) return;

  const heading = document.createElement('h2');
  heading.className = 'text-xl font-bold text-white';
  heading.textContent = 'Tracing results';
  const intro = document.createElement('p');
  intro.className = 'mt-2 text-sm text-white/70';
  intro.textContent = 'Open a graded trace to review or edit optional feedback.';
  const list = document.createElement('ol');
  list.className = 'mt-4 flex flex-col gap-2';
  visible.forEach(result => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.tracingResult = result.id;
    button.className = 'w-full rounded-lg border border-white/10 px-3 py-3 text-left text-white';
    button.textContent = `${formatSessionDate(result.occurredAt)} · ${formatDrillName(result.drillType)} · ${result.isCorrect ? 'Correct' : 'Needs another try'}`;
    button.addEventListener('click', () => showTracingDetailModal(result));
    item.append(button);
    list.append(item);
  });
  root.append(heading, intro, list);
}

function showTracingDetailModal(result: TracingResult): void {
  const modal = document.getElementById('session-detail-modal');
  const titleEl = document.getElementById('session-detail-title');
  const bodyEl = document.getElementById('session-detail-body');
  if (!modal || !titleEl || !bodyEl) return;
  titleEl.textContent = `Session Details - ${formatDrillName(result.drillType)}`;
  bodyEl.replaceChildren();
  const summary = document.createElement('div');
  summary.className = 'session-detail-section';
  const heading = document.createElement('h3');
  heading.textContent = 'Summary';
  const date = document.createElement('p');
  date.textContent = `Date: ${formatSessionDate(result.occurredAt)}`;
  const outcome = document.createElement('p');
  outcome.textContent = result.isCorrect ? 'Correct trace' : 'This trace still needs work';
  const scramble = document.createElement('p');
  scramble.textContent = `Scramble: ${result.scramble}`;
  const elapsed = historyDurationLabels({
    drillType: result.drillType,
    isCorrection: result.isCorrection
  });
  summary.append(heading, date, outcome, scramble);
  if (elapsed.total !== '—') {
    const time = document.createElement('p');
    time.textContent = elapsed.total;
    summary.append(time);
  }
  const host = document.createElement('div');
  host.id = 'session-detail-feedback';
  const cardHost = document.createElement('div');
  cardHost.id = 'session-detail-result-card';
  bodyEl.append(summary, host, cardHost);
  renderHistoryFeedback(host, {
    sourceKind: 'tracing',
    sourceId: result.id,
    drillType: result.drillType
  });
  mountResultShare(cardHost, { drill: result.drillType }, buildResultCardFromTracing(result));
  modal.classList.remove('hidden');
}

/**
 * Render filter controls for stats page
 */
function renderStatsPageFilters(): void {
  const filterContainer = document.getElementById('stats-filter-container');
  if (!filterContainer) return;
  
  const allDrills = getAllDrillConfigs();
  
  filterContainer.innerHTML = `
    <div class="stats-filters">
      <div class="filter-group">
        <label for="drill-filter-select">Drill:</label>
        <select id="drill-filter-select" class="input-field filter-select-small">
          <option value="">All</option>
          ${allDrills.map(drill => `
            <option value="${drill.type}">${formatDrillName(drill.type)}</option>
          `).join('')}
        </select>
      </div>
    </div>
  `;
  
  // Add event listener for filter change
  const filterSelect = document.getElementById('drill-filter-select') as HTMLSelectElement;
  if (filterSelect) {
    filterSelect.addEventListener('change', () => {
      // Re-render sessions table with filter
      const currentPage = parseInt(sessionStorage.getItem('stats-page') || '1');
      const pageSize = parseInt(sessionStorage.getItem('stats-page-size') || '20');
      renderStatsPageSessionsTable(
        statsTableSessions,
        statsTableNotationSessions,
        filterSelect.value || undefined,
        currentPage,
        pageSize
      );
    });
  }
}

/**
 * Render sessions table with filtering and pagination
 */
function renderStatsPageSessionsTable(
  sessions: SessionData[], 
  notationSessions: any[] = [],
  filterDrillType?: string,
  currentPage: number = 1,
  pageSize: number = 20
): void {
  statsTableSessions = sessions;
  statsTableNotationSessions = notationSessions;
  
  const tbody = document.getElementById('stats-sessions-tbody');
  const noSessionsMsg = document.getElementById('stats-no-sessions-message');
  const table = document.getElementById('stats-sessions-table');
  const paginationContainer = document.getElementById('stats-pagination-container');
  
  if (!tbody) return;
  
  tbody.innerHTML = '';
  
  // Combine all sessions and sort by date
  let allSessions: any[] = [
    ...sessions.map(s => ({ ...s, isNotation: false })),
    ...notationSessions.map(s => ({ ...s, isNotation: true }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  
  // Apply drill type filter
  if (filterDrillType) {
    allSessions = allSessions.filter(s => s.drillType === filterDrillType);
  }
  
  const totalSessions = allSessions.length;
  const totalPages = Math.ceil(totalSessions / pageSize);
  
  if (allSessions.length === 0) {
    if (noSessionsMsg) noSessionsMsg.classList.remove('hidden');
    if (table) table.classList.add('hidden');
    if (paginationContainer) paginationContainer.innerHTML = '';
    return;
  }
  
  if (noSessionsMsg) noSessionsMsg.classList.add('hidden');
  if (table) table.classList.remove('hidden');
  
  // Get sessions for current page
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const pageSessions = allSessions.slice(startIndex, endIndex);
  
  // Render sessions
  pageSessions.forEach(session => {
    const row = document.createElement('tr');
    row.className = 'clickable-row';
    row.style.cursor = 'pointer';
    
    // Store session data for click handler
    (row as any).sessionData = session;
    
    const dateCell = document.createElement('td');
    dateCell.textContent = formatSessionDate(session.date);
    
    const drillCell = document.createElement('td');
    drillCell.textContent = formatDrillName(session.drillType);
    
    const pairsCell = document.createElement('td');
    if (session.isNotation) {
      pairsCell.textContent = session.totalPieces.toString();
    } else {
      pairsCell.textContent = session.pairCount.toString();
    }
    
    let totalTime: number | undefined;
    
    if (session.isNotation) {
      // For notation sessions: totalPieces * averageTime
      if (session.totalPieces !== undefined && session.averageTime !== undefined) {
        totalTime = session.totalPieces * session.averageTime;
      } else if (session.attempts) {
        // Fallback: sum of all attempt times
        totalTime = session.attempts.reduce((sum: number, attempt: any) => sum + attempt.timeSeconds, 0);
      }
    } else {
      // For regular sessions: pairCount * averageTime
      if (session.drillType === DrillType.ALGORITHM_DRILL && session.totalTime != null) {
        totalTime = session.totalTime;
      } else if (session.pairCount !== undefined && session.averageTime !== undefined) {
        totalTime = session.pairCount * session.averageTime;
      } else if (session.timings && session.timings.length > 0) {
        // Fallback: sum of all timing values
        totalTime = session.timings.reduce((sum: number, time: number) => sum + time, 0);
      }
    }

    const duration = historyDurationLabels({
      drillType: session.drillType,
      averageTime: session.averageTime,
      totalTime: session.totalTime ?? totalTime,
      pairCount: session.pairCount,
      totalPieces: session.totalPieces,
      isCorrection: session.isCorrection,
      isReview: session.isReview
    });
    const avgTimeCell = document.createElement('td');
    avgTimeCell.textContent = duration.comparable ? formatTime(session.averageTime) : '—';
    
    const totalTimeCell = document.createElement('td');
    if (!duration.comparable) {
      totalTimeCell.textContent = duration.total;
    } else if (totalTime !== undefined && totalTime !== null && !isNaN(totalTime)) {
      totalTimeCell.textContent = formatTime(totalTime);
    } else {
      totalTimeCell.textContent = '-';
    }
    
    const accuracyCell = document.createElement('td');
    if (session.isNotation) {
      accuracyCell.textContent = `${session.accuracy.toFixed(0)}%`;
      accuracyCell.className = getAccuracyClass(session.accuracy);
    } else {
      accuracyCell.textContent = Number.isFinite(session.recallAccuracy) ? `${session.recallAccuracy.toFixed(0)}%` : '—';
      accuracyCell.className = getAccuracyClass(session.recallAccuracy);
    }
    
    const qualityCell = document.createElement('td');
    if (session.isNotation) {
      qualityCell.textContent = '-';
    } else if (session.vividness !== undefined) {
      qualityCell.textContent = `V: ${session.vividness}`;
    } else if (session.flow !== undefined) {
      qualityCell.textContent = `F: ${session.flow}`;
    } else {
      qualityCell.textContent = '-';
    }
    
    row.appendChild(dateCell);
    row.appendChild(drillCell);
    row.appendChild(pairsCell);
    row.appendChild(avgTimeCell);
    row.appendChild(totalTimeCell);
    row.appendChild(accuracyCell);
    row.appendChild(qualityCell);
    
    // Add click handler to open session detail modal
    row.addEventListener('click', () => {
      showSessionDetailModal(session);
    });
    
    tbody.appendChild(row);
  });
  
  // Render pagination controls
  if (paginationContainer) {
    const filterSelect = document.getElementById('drill-filter-select') as HTMLSelectElement;
    const currentFilter = filterSelect?.value || '';
    
    paginationContainer.innerHTML = `
      <div class="pagination-controls">
        <div class="pagination-info">
          Showing ${startIndex + 1}-${Math.min(endIndex, totalSessions)} of ${totalSessions} sessions
        </div>
        <div class="pagination-buttons">
          <button 
            id="stats-prev-page" 
            class="btn btn-secondary" 
            ${currentPage === 1 ? 'disabled' : ''}
          >
            Previous
          </button>
          <div class="pagination-page-info">
            Page <strong>${currentPage}</strong> of <strong>${totalPages || 1}</strong>
          </div>
          <button 
            id="stats-next-page" 
            class="btn btn-secondary" 
            ${currentPage >= totalPages ? 'disabled' : ''}
          >
            Next
          </button>
        </div>
        <div class="pagination-size">
          <label for="stats-page-size-select">Per page:</label>
          <select id="stats-page-size-select" class="input-field">
            <option value="10" ${pageSize === 10 ? 'selected' : ''}>10</option>
            <option value="20" ${pageSize === 20 ? 'selected' : ''}>20</option>
            <option value="50" ${pageSize === 50 ? 'selected' : ''}>50</option>
            <option value="100" ${pageSize === 100 ? 'selected' : ''}>100</option>
          </select>
        </div>
      </div>
    `;
    
    // Add event listeners for pagination
    const prevBtn = document.getElementById('stats-prev-page');
    const nextBtn = document.getElementById('stats-next-page');
    const pageSizeSelect = document.getElementById('stats-page-size-select') as HTMLSelectElement;
    
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
          renderStatsPageSessionsTable(sessions, notationSessions, currentFilter || undefined, currentPage - 1, pageSize);
        }
      });
    }
    
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
          renderStatsPageSessionsTable(sessions, notationSessions, currentFilter || undefined, currentPage + 1, pageSize);
        }
      });
    }
    
    if (pageSizeSelect) {
      pageSizeSelect.addEventListener('change', () => {
        const newPageSize = parseInt(pageSizeSelect.value);
        renderStatsPageSessionsTable(sessions, notationSessions, currentFilter || undefined, 1, newPageSize);
      });
    }
  }
}

function renderStatsGroupCards(
  prefix: 'solve' | 'notation',
  items: { averageTime: number; accuracy: number; hasComparableSpeed: boolean }[]
): void {
  const group = calculateDrillGroupStats(items);
  const hasData = group.sessionCount > 0;
  const avgTimeEl = document.getElementById(`${prefix}-avg-time`);
  const accuracyEl = document.getElementById(`${prefix}-accuracy`);
  const bestTimeEl = document.getElementById(`${prefix}-best-time`);
  const sessionsEl = document.getElementById(`${prefix}-sessions`);

  if (avgTimeEl) avgTimeEl.textContent = group.avgTime > 0 ? formatTime(group.avgTime) : 'N/A';
  if (accuracyEl) accuracyEl.textContent = hasData ? `${group.avgAccuracy.toFixed(1)}%` : 'N/A';
  if (bestTimeEl) bestTimeEl.textContent = group.bestTime > 0 ? formatTime(group.bestTime) : 'N/A';
  if (sessionsEl) sessionsEl.textContent = group.sessionCount.toString();
}

export function renderDashboardStats(sessions: SessionData[], notationSessions: any[] = []): void {
  renderStatsGroupCards('solve', sessions.map(session => ({
    averageTime: session.averageTime,
    accuracy: session.recallAccuracy,
    hasComparableSpeed: hasComparableSpeed(session)
  })));
  renderStatsGroupCards('notation', notationSessions.map(session => ({
    averageTime: session.averageTime,
    accuracy: session.accuracy,
    hasComparableSpeed: hasComparableSpeed(session)
  })));
}

function renderSessionsTable(sessions: SessionData[], notationSessions: any[] = []): void {
  const tbody = document.getElementById('sessions-tbody');
  const noSessionsMsg = document.getElementById('no-sessions-message');
  const table = document.getElementById('sessions-table');
  
  if (!tbody) return;
  
  tbody.innerHTML = '';
  
  // Combine all sessions and sort by date
  const allSessions: any[] = [
    ...sessions.map(s => ({ ...s, isNotation: false })),
    ...notationSessions.map(s => ({ ...s, isNotation: true }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  
  if (allSessions.length === 0) {
    if (noSessionsMsg) noSessionsMsg.classList.remove('hidden');
    if (table) table.classList.add('hidden');
    return;
  }
  
  if (noSessionsMsg) noSessionsMsg.classList.add('hidden');
  if (table) table.classList.remove('hidden');
  
  // Show most recent 10 sessions
  const recentSessions = allSessions.slice(0, 10);
  
  recentSessions.forEach(session => {
    const row = document.createElement('tr');
    row.className = 'clickable-row';
    row.style.cursor = 'pointer';
    
    // Store session data for click handler
    (row as any).sessionData = session;
    
    const dateCell = document.createElement('td');
    dateCell.textContent = formatSessionDate(session.date);
    
    const drillCell = document.createElement('td');
    drillCell.textContent = formatDrillName(session.drillType);
    
    const pairsCell = document.createElement('td');
    if (session.isNotation) {
      pairsCell.textContent = session.totalPieces.toString();
    } else {
      pairsCell.textContent = session.pairCount.toString();
    }
    
    let totalTime: number | undefined;
    
    if (session.isNotation) {
      // For notation sessions: totalPieces * averageTime
      if (session.totalPieces !== undefined && session.averageTime !== undefined) {
        totalTime = session.totalPieces * session.averageTime;
      } else if (session.attempts) {
        // Fallback: sum of all attempt times
        totalTime = session.attempts.reduce((sum: number, attempt: any) => sum + attempt.timeSeconds, 0);
      }
    } else {
      // For regular sessions: pairCount * averageTime
      if (session.drillType === DrillType.ALGORITHM_DRILL && session.totalTime != null) {
        totalTime = session.totalTime;
      } else if (session.pairCount !== undefined && session.averageTime !== undefined) {
        totalTime = session.pairCount * session.averageTime;
      } else if (session.timings && session.timings.length > 0) {
        // Fallback: sum of all timing values
        totalTime = session.timings.reduce((sum: number, time: number) => sum + time, 0);
      }
    }

    const duration = historyDurationLabels({
      drillType: session.drillType,
      averageTime: session.averageTime,
      totalTime: session.totalTime ?? totalTime,
      pairCount: session.pairCount,
      totalPieces: session.totalPieces,
      isCorrection: session.isCorrection,
      isReview: session.isReview
    });
    const avgTimeCell = document.createElement('td');
    avgTimeCell.textContent = duration.comparable ? formatTime(session.averageTime) : '—';
    
    const totalTimeCell = document.createElement('td');
    if (!duration.comparable) {
      totalTimeCell.textContent = duration.total;
    } else if (totalTime !== undefined && totalTime !== null && !isNaN(totalTime)) {
      totalTimeCell.textContent = formatTime(totalTime);
    } else {
      totalTimeCell.textContent = '-';
    }
    
    const accuracyCell = document.createElement('td');
    if (session.isNotation) {
      accuracyCell.textContent = `${session.accuracy.toFixed(0)}%`;
      accuracyCell.className = getAccuracyClass(session.accuracy);
    } else {
      accuracyCell.textContent = Number.isFinite(session.recallAccuracy) ? `${session.recallAccuracy.toFixed(0)}%` : '—';
      accuracyCell.className = getAccuracyClass(session.recallAccuracy);
    }
    
    const qualityCell = document.createElement('td');
    if (session.isNotation) {
      qualityCell.textContent = '-';
    } else if (session.vividness !== undefined) {
      qualityCell.textContent = `V: ${session.vividness}`;
    } else if (session.flow !== undefined) {
      qualityCell.textContent = `F: ${session.flow}`;
    } else {
      qualityCell.textContent = '-';
    }
    
    row.appendChild(dateCell);
    row.appendChild(drillCell);
    row.appendChild(pairsCell);
    row.appendChild(avgTimeCell);
    row.appendChild(totalTimeCell);
    row.appendChild(accuracyCell);
    row.appendChild(qualityCell);
    
    // Add click handler to open session detail modal
    row.addEventListener('click', () => {
      showSessionDetailModal(session);
    });
    
    tbody.appendChild(row);
  });
}

export function showNotification(message: string, type: 'success' | 'error' = 'success'): void {
  const notification = document.getElementById('notification');
  const messageEl = document.getElementById('notification-message');
  
  if (!notification || !messageEl) return;
  
  messageEl.textContent = message;
  notification.className = `notification ${type}`;
  notification.classList.remove('hidden');
  
  setTimeout(() => {
    notification.classList.add('hidden');
  }, 3000);
}

function formatSessionDate(isoDate: string): string {
  const date = new Date(isoDate);
  const now = new Date();
  const diffDays = calendarDaysBetween(date, now);
  
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return `${diffDays} days ago`;
  
  // Include year if different from current year
  const isSameYear = date.getFullYear() === now.getFullYear();
  if (isSameYear) {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getAccuracyClass(accuracy: number): string {
  if (accuracy >= 90) return 'accuracy-high';
  if (accuracy >= 70) return 'accuracy-medium';
  return 'accuracy-low';
}

export function showPairCountWarning(warning: string): void {
  const warningEl = document.getElementById('pair-count-warning');
  if (warningEl) {
    warningEl.textContent = warning;
    warningEl.classList.remove('hidden');
  }
}

export function clearPairCountWarning(): void {
  const warningEl = document.getElementById('pair-count-warning');
  if (warningEl) {
    warningEl.textContent = '';
    warningEl.classList.add('hidden');
  }
}

export function showModal(title: string, content: string): void {
  const modal = document.getElementById('info-modal');
  const modalTitle = document.getElementById('modal-title');
  const modalBody = document.getElementById('modal-body');
  
  if (!modal || !modalTitle || !modalBody) return;
  
  modalTitle.textContent = title;
  modalBody.innerHTML = content;
  modal.classList.remove('hidden');
}

export function hideModal(): void {
  const modal = document.getElementById('info-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
}

export function showSessionDetailModal(session: any): void {
  const modal = document.getElementById('session-detail-modal');
  if (modal) {
    modal.classList.remove('hidden');
    renderSessionDetail(session, session.isNotation);
  }
}

export function hideSessionDetailModal(): void {
  closeResultCard();
  const modal = document.getElementById('session-detail-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
}

let statsTableSessions: SessionData[] = [];
let statsTableNotationSessions: NotationSessionData[] = [];

const LEGACY_STATS_STORAGE_KEYS = ['stats-sessions', 'stats-notation-sessions', 'stats-page', 'stats-page-size'];

/** Drop rows, details, charts inputs and cached History data from the previous identity. */
export function clearAccountDependentView(): void {
  hideSessionDetailModal();
  document.getElementById('daily-plan-stats')?.replaceChildren();
  document.getElementById('attempt-journal-stats')?.replaceChildren();
  statsTableSessions = [];
  statsTableNotationSessions = [];
  LEGACY_STATS_STORAGE_KEYS.forEach(key => sessionStorage.removeItem(key));

  const tbody = document.getElementById('stats-sessions-tbody');
  if (tbody) tbody.innerHTML = '';
  const tracingHistory = document.getElementById('tracing-history');
  if (tracingHistory) {
    tracingHistory.replaceChildren();
    tracingHistory.hidden = true;
    tracingHistory.classList.add('hidden');
  }
  const pagination = document.getElementById('stats-pagination-container');
  if (pagination) pagination.innerHTML = '';
  const filter = document.getElementById('drill-filter-select') as HTMLSelectElement | null;
  if (filter) filter.value = '';

  const emptyState = document.getElementById('stats-empty-state');
  const statsBody = document.getElementById('stats-body');
  const loading = document.getElementById('stats-loading');
  emptyState?.classList.add('hidden');
  statsBody?.classList.add('hidden');
  loading?.classList.remove('hidden');
  document.getElementById('stats-solve-error')?.classList.add('hidden');
  document.getElementById('stats-notation-error')?.classList.add('hidden');

  ['solve', 'notation'].forEach(prefix => {
    ['avg-time', 'accuracy', 'best-time'].forEach(metric => {
      const el = document.getElementById(`${prefix}-${metric}`);
      if (el) el.textContent = 'N/A';
    });
    const sessionsEl = document.getElementById(`${prefix}-sessions`);
    if (sessionsEl) sessionsEl.textContent = '0';
  });

  void import('./chart-renderer.js').then(({ destroyAllCharts }) => destroyAllCharts()).catch(() => undefined);
}

export function showTechniqueIntro(introHtml: string): void {
  showModal('About BLD Memorization Technique', introHtml);
}

export function showDrillInfo(config: DrillConfig): void {
  const drillName = formatDrillName(config.type);
  const content = `
    <div class="info-section">
      <div class="info-section-title">What is ${drillName}?</div>
      <div class="info-section-content">
        <p>${config.introduction || config.description}</p>
      </div>
    </div>
    
    <div class="info-section">
      <div class="info-section-title">How It Helps Your BLD Solving</div>
      <div class="info-section-content">
        <p>${config.howItHelps || 'This drill helps improve your memorization skills for blindfold cubing.'}</p>
      </div>
    </div>

    <p><a href="${config.lessonUrl}" class="text-primary hover:underline">Read the lesson for this drill →</a></p>
  `;
  
  showModal(`${drillName} - Drill Information`, content);
}

export function renderSessionDetail(session: SessionData | NotationSessionData, isNotation: boolean = false): void {
  const titleEl = document.getElementById('session-detail-title');
  const bodyEl = document.getElementById('session-detail-body');
  
  if (!titleEl || !bodyEl) return;
  
  if (isNotation) {
    const notationSession = session as NotationSessionData;
    const drillTypeName = formatDrillName(notationSession.drillType);
    titleEl.textContent = `Session Details - ${drillTypeName}`;
    
    let totalTime: number;
    if (notationSession.totalTime && notationSession.totalTime > 0) {
      totalTime = notationSession.totalTime;
    } else if (notationSession.attempts?.length) {
      totalTime = notationSession.attempts.reduce((sum, a) => sum + a.timeSeconds, 0);
    } else if (notationSession.totalPieces !== undefined && notationSession.averageTime !== undefined) {
      totalTime = notationSession.totalPieces * notationSession.averageTime;
    } else {
      totalTime = 0;
    }
    
    bodyEl.innerHTML = `
      <div class="session-detail-section">
        <h3>Summary</h3>
        <div class="result-stats">
          <div class="stat">
            <span class="stat-label">Date:</span>
            <span class="stat-value">${formatSessionDate(notationSession.date)}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Accuracy:</span>
            <span class="stat-value">${notationSession.correctCount} / ${notationSession.totalPieces} (${notationSession.accuracy.toFixed(1)}%)</span>
          </div>
          ${(() => {
            const duration = historyDurationLabels({
              drillType: notationSession.drillType,
              averageTime: notationSession.averageTime,
              totalTime: notationSession.totalTime ?? totalTime,
              totalPieces: notationSession.totalPieces,
              isCorrection: notationSession.isCorrection,
              isReview: notationSession.isReview
            });
            if (duration.comparable) {
              return `
          <div class="stat">
            <span class="stat-label">Average Time:</span>
            <span class="stat-value">${notationSession.averageTime.toFixed(2)}s per piece</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total Time:</span>
            <span class="stat-value">${formatTime(totalTime)}</span>
          </div>`;
            }
            return `
          <div class="stat">
            <span class="stat-label">Time:</span>
            <span class="stat-value">${duration.total}</span>
          </div>`;
          })()}
        </div>
      </div>
      
      <div id="session-detail-feedback"></div>
      <div id="session-detail-result-card"></div>
      
      <div class="session-detail-section">
        <h3>Attempts Breakdown</h3>
        <div class="attempts-list">
          ${notationSession.attempts.map((attempt, index) => `
            <div class="attempt-item ${attempt.isCorrect ? 'correct' : 'incorrect'}">
              <span class="attempt-number">#${index + 1}</span>
              <span class="attempt-colors">${attempt.pieceColors.join(' - ')}</span>
              <span class="attempt-answer">
                Your answer: <strong>${attempt.userAnswer || '(no answer)'}</strong>
                ${!attempt.isCorrect ? `<br>Correct: <strong>${attempt.correctAnswer}</strong>` : ''}
              </span>
              <span class="attempt-time">${attempt.timeSeconds.toFixed(2)}s</span>
              <span class="attempt-icon">${attempt.isCorrect ? '✓' : '✗'}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  } else {
    const regularSession = session as SessionData;
    titleEl.textContent = `Session Details - ${formatDrillName(regularSession.drillType)}`;
    
    const isSmartCube = isSmartCubeDrill(regularSession.drillType);
    const isAlgorithm = regularSession.drillType === DrillType.ALGORITHM_DRILL;
    const hasRecallValidation = regularSession.recallValidation !== undefined;
    const accuracyDisplay = hasRecallValidation 
      ? regularSession.recallValidation!.accuracy.toFixed(0) + '%'
      : Number.isFinite(regularSession.recallAccuracy) ? regularSession.recallAccuracy.toFixed(0) + '%' : '—';
    
    bodyEl.innerHTML = `
      <div class="session-detail-section">
        <h3>Summary</h3>
        <div class="result-stats">
          <div class="stat">
            <span class="stat-label">Date:</span>
            <span class="stat-value">${formatSessionDate(regularSession.date)}</span>
          </div>
          <div class="stat">
            <span class="stat-label">${isAlgorithm ? 'Repetitions' : isSmartCube ? 'Letters' : 'Pairs'}:</span>
            <span class="stat-value">${regularSession.pairCount}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Accuracy:</span>
            <span class="stat-value">${accuracyDisplay}</span>
          </div>
          ${(() => {
            let calculatedTotalTime: number | undefined;
            if (isAlgorithm && regularSession.totalTime != null) {
              calculatedTotalTime = regularSession.totalTime;
            } else if (regularSession.pairCount !== undefined && regularSession.averageTime !== undefined) {
              calculatedTotalTime = regularSession.pairCount * regularSession.averageTime;
            } else if (regularSession.timings && regularSession.timings.length > 0) {
              calculatedTotalTime = regularSession.timings.reduce((sum: number, time: number) => sum + time, 0);
            }
            const duration = historyDurationLabels({
              drillType: regularSession.drillType,
              averageTime: regularSession.averageTime,
              totalTime: regularSession.totalTime ?? calculatedTotalTime,
              pairCount: regularSession.pairCount
            });
            if (!duration.comparable) {
              return `
          <div class="stat">
            <span class="stat-label">Time:</span>
            <span class="stat-value">${duration.total}</span>
          </div>`;
            }
            return `
          <div class="stat">
            <span class="stat-label">Avg Time/${isAlgorithm ? 'Rep' : isSmartCube ? 'Letter' : 'Pair'}:</span>
            <span class="stat-value">${formatTime(regularSession.averageTime)}</span>
          </div>
          ${calculatedTotalTime !== undefined && !isNaN(calculatedTotalTime) ? `
                <div class="stat">
                  <span class="stat-label">Total Time:</span>
                  <span class="stat-value">${formatTime(calculatedTotalTime)}</span>
                </div>
              ` : ''}`;
          })()}
          ${regularSession.vividness !== undefined ? `
            <div class="stat">
              <span class="stat-label">Vividness:</span>
              <span class="stat-value">${regularSession.vividness}</span>
            </div>
          ` : ''}
          ${regularSession.flow !== undefined ? `
            <div class="stat">
              <span class="stat-label">Flow:</span>
              <span class="stat-value">${regularSession.flow}</span>
            </div>
          ` : ''}
        </div>
      </div>
      
      ${hasRecallValidation ? `
        <div class="session-detail-section">
          <h3>${isAlgorithm ? 'Algorithm results' : 'Recall Breakdown'}</h3>
          <div class="recall-stats">
            <div class="recall-stat">
              <div class="stat-value" style="color: #4CAF50">${regularSession.recallValidation!.correctPairs.length}</div>
              <div class="stat-label">Correct</div>
            </div>
            <div class="recall-stat">
              <div class="stat-value" style="color: #F44336">${regularSession.recallValidation!.missedPairs.length}</div>
              <div class="stat-label">Missed</div>
            </div>
            ${regularSession.recallValidation!.incorrectPairs.length > 0 ? `
              <div class="recall-stat">
                <div class="stat-value" style="color: #FF9800">${regularSession.recallValidation!.incorrectPairs.length}</div>
                <div class="stat-label">${isAlgorithm ? 'Wrong algorithm' : isSmartCube ? 'Wrong Letter' : 'Wrong Position'}</div>
              </div>
            ` : ''}
            ${regularSession.recallValidation!.extraPairs.length > 0 ? `
              <div class="recall-stat">
                <div class="stat-value" style="color: #9E9E9E">${regularSession.recallValidation!.extraPairs.length}</div>
                <div class="stat-label">Extra</div>
              </div>
            ` : ''}
          </div>
          
          <div class="recall-details">
            ${regularSession.recallValidation!.correctPairs.map(pair => `
              <div class="recall-item correct">
                <span class="recall-icon">✓</span>
                <span>${pair}</span>
              </div>
            `).join('')}
            ${regularSession.recallValidation!.incorrectPairs.map(pair => `
              <div class="recall-item incorrect">
                <span class="recall-icon">✗</span>
                <span>${pair}</span>
                <span style="margin-left: auto; opacity: 0.7;">${isAlgorithm ? 'Wrong algorithm' : isSmartCube ? 'Wrong letter' : 'Wrong position'}</span>
              </div>
            `).join('')}
            ${regularSession.recallValidation!.missedPairs.map(pair => `
              <div class="recall-item missed">
                <span class="recall-icon">⚠</span>
                <span>${pair}</span>
                <span style="margin-left: auto; opacity: 0.7;">${isSmartCube ? 'Not done' : 'Not recalled'}</span>
              </div>
            `).join('')}
            ${regularSession.recallValidation!.extraPairs.map(pair => `
              <div class="recall-item extra">
                <span class="recall-icon">ℹ</span>
                <span>${pair}</span>
                <span style="margin-left: auto; opacity: 0.7;">${isAlgorithm ? 'Extra algorithm' : isSmartCube ? 'Extra letter' : 'Not in session'}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
      
      <div id="session-detail-feedback"></div>
      <div id="session-detail-result-card"></div>
    `;
  }

  const host = document.getElementById('session-detail-feedback');
  if (host) {
    const record = isNotation ? session as NotationSessionData : session as SessionData;
    const kind = sourceKindForDrill(record.drillType);
    const canonical = canonicalSourceId(record);
    const owner = currentOwner();
    const sourceId = findFeedback(owner, kind, canonical)
      ? canonical
      : findFeedback(owner, kind, record.id)
        ? record.id
        : canonical;
    renderHistoryFeedback(host, {
      sourceKind: kind,
      sourceId,
      drillType: record.drillType,
      sessionNotes: record.notes,
      machineSummary: isMachineGeneratedSummary(record.drillType, record.notes) ? record.notes : null
    });
  }
  const historyModel = buildResultCardFromHistory(isNotation ? { ...session, drillType: (session as NotationSessionData).drillType } : session);
  mountResultShare(
    document.getElementById('session-detail-result-card'),
    { drill: historyModel.drill ?? undefined },
    historyModel
  );
}

/**
 * Render home dashboard with stats, best performance, and drill access
 */
export function renderHomeDashboard(
  sessions: SessionData[],
  notationSessions: NotationSessionData[] = [],
  { activities }: Pick<UserStatsOptions, 'activities'> = {}
): void {
  const authState = getAuthState();
  const isAuthenticated = authState.isAuthenticated;
  
  // Calculate user stats
  const userStats = calculateUserStats(sessions, notationSessions, { activities });
  
  // Render navigation
  renderNavigation();
  
  // The earned invitation is decided by the shared registration policy after evidence is loaded.
  document.getElementById('registration-prompt-container')?.classList.add('hidden');
  
  // Render primary CTA
  renderPrimaryCTA(isAuthenticated);
  
  // Render key stats
  renderKeyStats(userStats);
  
  // Render drill quick access
  renderDrillQuickAccess(userStats, isAuthenticated);
  
  // Keep dynamic insights off the marketing homepage; stats live on /stats
  const valueIndicatorsContainer = document.getElementById('value-indicators-container');
  if (valueIndicatorsContainer) {
    valueIndicatorsContainer.classList.add('hidden');
    valueIndicatorsContainer.innerHTML = '';
  }
  renderEncouragementSection(userStats);
}

/**
 * Render navigation/footer with SEO page links
 */
export function renderNavigation(): void {
  // Navigation is rendered in HTML, but we can update it if needed
  // This function can be expanded to dynamically update navigation
}

/**
 * Render registration prompt banner
 */
export function renderRegistrationPrompt(
  containerId = 'registration-prompt-container',
  copy = invitationCopy({ independentGradedSets: 3, learningDays: 2, improvedOverBaseline: false })
): void {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (isRegistrationDismissed()) {
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="registration-prompt">
      <div class="registration-prompt-content">
        <div class="registration-prompt-text">
          <strong>Sign in to back up your progress</strong>
          <span class="registration-benefits">${copy}</span>
        </div>
        <div class="registration-prompt-actions">
          <button type="button" class="btn btn-primary btn-large registration-signup-btn">
            Sign in to back up
          </button>
        </div>
      </div>
      <button type="button" class="registration-close-btn">&times;</button>
    </div>
  `;

  const closeBtn = container.querySelector('.registration-close-btn');

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      dismissRegistration();
      document.querySelectorAll('#registration-prompt-container, #stats-registration-prompt-container, #notation-registration-prompt-container')
        .forEach(prompt => prompt.classList.add('hidden'));
      import('./auth-ui.js').then(({ refreshAuthUI }) => {
        refreshAuthUI();
      }).catch(() => {
        // Auth UI might not be available, that's okay
      });
    });
  }
  
  // Refresh auth UI after rendering prompt to ensure header button visibility is correct
  // Use setTimeout to ensure auth UI is initialized
  setTimeout(() => {
    import('./auth-ui.js').then(({ refreshAuthUI }) => {
      refreshAuthUI();
    }).catch(() => {
      // Auth UI might not be initialized yet, that's okay
    });
  }, 0);
}

/**
 * Render primary CTA button
 */
export function renderPrimaryCTA(isAuthenticated: boolean): void {
  const container = document.getElementById('primary-cta-container');
  if (!container) return;
  
  if (isAuthenticated) {
    container.innerHTML = `
      <div class="primary-cta compact">
        <div class="cta-buttons-row">
          <button id="start-training-btn" class="btn btn-primary">
            🚀 Start Training
          </button>
          <button id="view-stats-btn" class="btn btn-secondary">
            📊 View Stats
          </button>
        </div>
      </div>
    `;
  } else {
    container.innerHTML = `
      <div class="primary-cta compact">
        <div class="cta-buttons-row">
          <button id="start-training-btn" class="btn btn-primary">
            🚀 Start Training
          </button>
          <button id="view-stats-btn" class="btn btn-secondary">
            📊 View Stats
          </button>
        </div>
        <p class="primary-cta-note" style="margin-top: 0.5rem; color: var(--text-secondary, #666); font-size: 0.85rem; text-align: center;">
          Sessions are saved in this browser. Sign in to sync them across devices.
        </p>
      </div>
    `;
  }
}

/**
 * Render key stats grid
 */
function renderKeyStats(userStats: UserStats): void {
  const container = document.getElementById('home-stats-grid');
  if (!container) return;
  
  container.innerHTML = `
    <div class="stat-card">
      <div class="stat-value">${userStats.totalSessions}</div>
      <div class="stat-label">Total Sessions</div>
    </div>
    <div class="stat-card">
      <div class="stat-value">${userStats.totalPairs}</div>
      <div class="stat-label">Total Pairs</div>
    </div>
    <div class="stat-card">
      <div class="stat-value">${userStats.avgAccuracy.toFixed(1)}%</div>
      <div class="stat-label">Avg Accuracy</div>
    </div>
    <div class="stat-card">
      <div class="stat-value">${formatTime(userStats.avgSpeed)}</div>
      <div class="stat-label">Avg Speed/Pair</div>
    </div>
  `;
}

/**
 * Render best performance section
 */
export function renderBestPerformance(userStats: UserStats): void {
  const container = document.getElementById('best-performance-container');
  if (!container) return;
  
  container.innerHTML = `
    <h3>🏆 Best Performance</h3>
    <div class="best-performance-grid compact">
      <div class="best-performance-card">
        <div class="best-performance-label">Best Accuracy</div>
        <div class="best-performance-value">${userStats.bestAccuracy > 0 ? userStats.bestAccuracy.toFixed(1) + '%' : 'N/A'}</div>
      </div>
      <div class="best-performance-card">
        <div class="best-performance-label">Best Speed</div>
        <div class="best-performance-value">${userStats.bestSpeed > 0 ? formatTime(userStats.bestSpeed) : 'N/A'}</div>
      </div>
      <div class="best-performance-card">
        <div class="best-performance-label">Best Quality</div>
        <div class="best-performance-value">${userStats.bestQuality > 0 ? userStats.bestQuality : 'N/A'}</div>
      </div>
    </div>
  `;
}

/**
 * Render drill quick access cards
 */
export function renderDrillQuickAccess(userStats: UserStats, isAuthenticated: boolean): void {
  const container = document.getElementById('drill-quick-access-container');
  if (!container) return;
  
  const allDrills = getAllDrillConfigs();
  const underPracticed = getUnderPracticedDrills(userStats.drillStats, allDrills.map(d => d.type));
  
  container.innerHTML = `
    <h3>🎯 Training Drills</h3>
    <div class="drill-cards-grid compact">
      ${allDrills.map(drill => {
        const stats = userStats.drillStats.get(drill.type);
        const isUnderPracticed = underPracticed.includes(drill.type);
        
        return `
          <div class="drill-card compact ${isUnderPracticed ? 'under-practiced' : ''}" data-drill-type="${drill.type}">
            <div class="drill-card-header">
              <h4>${formatDrillName(drill.type)}</h4>
              ${isUnderPracticed ? '<span class="drill-badge">New</span>' : ''}
            </div>
            <p class="drill-card-description">${drill.description}</p>
            ${stats ? `
              <div class="drill-card-stats">
                <span>Best: ${stats.bestAccuracy.toFixed(0)}%</span>
                <span>${stats.sessionCount} session${stats.sessionCount !== 1 ? 's' : ''}</span>
              </div>
            ` : '<div class="drill-card-stats"><span>Not tried yet</span></div>'}
            <button class="btn btn-primary btn-small drill-start-btn" data-drill-type="${drill.type}">
              Start
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

/**
 * Render encouragement section
 */
export function renderEncouragementSection(userStats: UserStats): void {
  const container = document.getElementById('encouragement-container');
  if (!container) return;

  const messages = buildEncouragementMessages(userStats);
  container.innerHTML = `
    <div class="encouragement-section compact">
      <h3>💬 Motivation</h3>
      <div class="encouragement-messages">
        ${messages.map(msg => `<div class="encouragement-message">${msg}</div>`).join('')}
      </div>
    </div>
  `;
}
