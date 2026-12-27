/**
 * UI rendering functions
 */

import { DrillConfig, QualityMetric, SessionData, DrillType, RecallValidation, NotationSessionData } from '../types.js';
import { getQualityScaleLabel, getQualityScaleMax } from '../services/quality-adapter.js';
import { formatTime } from '../services/timer.js';
import { isOrderRequired } from '../services/recall-validator.js';
import { formatDrillName } from '../utils/drill-name-formatter.js';
import { calculateUserStats, calculateDrillGroupStats, UserStats, getUnderPracticedDrills } from '../services/stats-calculator.js';
import { calculateUserPercentiles, getPerformanceBadge, generateValueIndicators, formatPercentile, compareToAverage, PopulationStats } from '../services/population-stats-service.js';
import { drillCountLabel, getAllDrillConfigs, isSmartCubeDrill } from '../config/drill-config.js';
import { getAuthState } from '../services/auth-service.js';
import { refreshAuthUI } from './auth-ui.js';
import { updateLessonPracticeBar } from './lesson-practice.js';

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
      const shortCount = Number(new URLSearchParams(window.location.search).get('count'));
      const isShortSet = Number.isInteger(shortCount) && shortCount > 0 && shortCount < 24;
      pairCountInput.value = isShortSet ? String(shortCount) : '24';
      pairCountInput.disabled = true;
      pairCountInput.title = isShortSet ? `${shortCount} untimed pieces` : 'All 24 pieces must be practiced';
    } else {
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
  saveBtn?.classList.remove('hidden');
  discardBtn?.classList.remove('hidden');
  emptyRecallBtn?.classList.remove('hidden');
  resultActions?.classList.add('hidden');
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
  loadState: { sessionsOk: boolean; notationOk: boolean } = { sessionsOk: true, notationOk: true }
): void {
  const emptyState = document.getElementById('stats-empty-state');
  const statsBody = document.getElementById('stats-body');
  const loading = document.getElementById('stats-loading');
  const bothReady = loadState.sessionsOk && loadState.notationOk;
  const hasSessions = sessions.length > 0 || notationSessions.length > 0;
  const showEmpty = bothReady && !hasSessions;

  loading?.classList.add('hidden');
  document.getElementById('stats-solve-error')?.classList.toggle('hidden', loadState.sessionsOk);
  document.getElementById('stats-notation-error')?.classList.toggle('hidden', loadState.notationOk);
  if (emptyState && statsBody) {
    emptyState.classList.toggle('hidden', !showEmpty);
    statsBody.classList.toggle('hidden', showEmpty || (!hasSessions && !bothReady));
  }

  if (hasSessions) {
    renderStatsPageFilters();
    renderStatsPageSessionsTable(sessions, notationSessions);
  }

  // Refresh auth UI to ensure correct authentication state is displayed
  refreshAuthUI();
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
    
    const avgTimeCell = document.createElement('td');
    avgTimeCell.textContent = formatTime(session.averageTime);
    
    const totalTimeCell = document.createElement('td');
    // Calculate total time as pairs x avg time (or totalPieces x avg time for notation)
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
      if (session.pairCount !== undefined && session.averageTime !== undefined) {
        totalTime = session.pairCount * session.averageTime;
      } else if (session.timings && session.timings.length > 0) {
        // Fallback: sum of all timing values
        totalTime = session.timings.reduce((sum: number, time: number) => sum + time, 0);
      }
    }
    
    if (totalTime !== undefined && totalTime !== null && !isNaN(totalTime)) {
      totalTimeCell.textContent = formatTime(totalTime);
    } else {
      totalTimeCell.textContent = '-';
    }
    
    const accuracyCell = document.createElement('td');
    if (session.isNotation) {
      accuracyCell.textContent = `${session.accuracy.toFixed(0)}%`;
      accuracyCell.className = getAccuracyClass(session.accuracy);
    } else {
      accuracyCell.textContent = `${session.recallAccuracy.toFixed(0)}%`;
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
  items: { averageTime: number; accuracy: number }[]
): void {
  const group = calculateDrillGroupStats(items);
  const hasData = group.sessionCount > 0;
  const avgTimeEl = document.getElementById(`${prefix}-avg-time`);
  const accuracyEl = document.getElementById(`${prefix}-accuracy`);
  const bestTimeEl = document.getElementById(`${prefix}-best-time`);
  const sessionsEl = document.getElementById(`${prefix}-sessions`);

  if (avgTimeEl) avgTimeEl.textContent = hasData ? formatTime(group.avgTime) : 'N/A';
  if (accuracyEl) accuracyEl.textContent = hasData ? `${group.avgAccuracy.toFixed(1)}%` : 'N/A';
  if (bestTimeEl) bestTimeEl.textContent = hasData ? formatTime(group.bestTime) : 'N/A';
  if (sessionsEl) sessionsEl.textContent = group.sessionCount.toString();
}

export function renderDashboardStats(sessions: SessionData[], notationSessions: any[] = []): void {
  renderStatsGroupCards('solve', sessions.map(session => ({
    averageTime: session.averageTime,
    accuracy: session.recallAccuracy
  })));
  renderStatsGroupCards('notation', notationSessions.map(session => ({
    averageTime: session.averageTime,
    accuracy: session.accuracy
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
    
    const avgTimeCell = document.createElement('td');
    avgTimeCell.textContent = formatTime(session.averageTime);
    
    const totalTimeCell = document.createElement('td');
    // Calculate total time as pairs x avg time (or totalPieces x avg time for notation)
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
      if (session.pairCount !== undefined && session.averageTime !== undefined) {
        totalTime = session.pairCount * session.averageTime;
      } else if (session.timings && session.timings.length > 0) {
        // Fallback: sum of all timing values
        totalTime = session.timings.reduce((sum: number, time: number) => sum + time, 0);
      }
    }
    
    if (totalTime !== undefined && totalTime !== null && !isNaN(totalTime)) {
      totalTimeCell.textContent = formatTime(totalTime);
    } else {
      totalTimeCell.textContent = '-';
    }
    
    const accuracyCell = document.createElement('td');
    if (session.isNotation) {
      accuracyCell.textContent = `${session.accuracy.toFixed(0)}%`;
      accuracyCell.className = getAccuracyClass(session.accuracy);
    } else {
      accuracyCell.textContent = `${session.recallAccuracy.toFixed(0)}%`;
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
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  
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
  statsTableSessions = [];
  statsTableNotationSessions = [];
  LEGACY_STATS_STORAGE_KEYS.forEach(key => sessionStorage.removeItem(key));

  const tbody = document.getElementById('stats-sessions-tbody');
  if (tbody) tbody.innerHTML = '';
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
    
    // Calculate total time as totalPieces * averageTime
    let totalTime: number;
    if (notationSession.totalPieces !== undefined && notationSession.averageTime !== undefined) {
      totalTime = notationSession.totalPieces * notationSession.averageTime;
    } else {
      // Fallback: sum of all attempt times
      totalTime = notationSession.attempts.reduce((sum, a) => sum + a.timeSeconds, 0);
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
          <div class="stat">
            <span class="stat-label">Average Time:</span>
            <span class="stat-value">${notationSession.averageTime.toFixed(2)}s per piece</span>
          </div>
          <div class="stat">
            <span class="stat-label">Total Time:</span>
            <span class="stat-value">${formatTime(totalTime)}</span>
          </div>
        </div>
      </div>
      
      ${notationSession.notes ? `
        <div class="session-detail-section">
          <h3>Notes</h3>
          <p>${notationSession.notes}</p>
        </div>
      ` : ''}
      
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
    const hasRecallValidation = regularSession.recallValidation !== undefined;
    const accuracyDisplay = hasRecallValidation 
      ? regularSession.recallValidation!.accuracy.toFixed(0) + '%'
      : regularSession.recallAccuracy.toFixed(0) + '%';
    
    bodyEl.innerHTML = `
      <div class="session-detail-section">
        <h3>Summary</h3>
        <div class="result-stats">
          <div class="stat">
            <span class="stat-label">Date:</span>
            <span class="stat-value">${formatSessionDate(regularSession.date)}</span>
          </div>
          <div class="stat">
            <span class="stat-label">${isSmartCube ? 'Letters' : 'Pairs'}:</span>
            <span class="stat-value">${regularSession.pairCount}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Accuracy:</span>
            <span class="stat-value">${accuracyDisplay}</span>
          </div>
          <div class="stat">
            <span class="stat-label">Avg Time/${isSmartCube ? 'Letter' : 'Pair'}:</span>
            <span class="stat-value">${formatTime(regularSession.averageTime)}</span>
          </div>
          ${(() => {
            // Calculate total time as pairCount * averageTime
            let calculatedTotalTime: number | undefined;
            if (regularSession.pairCount !== undefined && regularSession.averageTime !== undefined) {
              calculatedTotalTime = regularSession.pairCount * regularSession.averageTime;
            } else if (regularSession.timings && regularSession.timings.length > 0) {
              calculatedTotalTime = regularSession.timings.reduce((sum: number, time: number) => sum + time, 0);
            }
            
            if (calculatedTotalTime !== undefined && !isNaN(calculatedTotalTime)) {
              return `
                <div class="stat">
                  <span class="stat-label">Total Time:</span>
                  <span class="stat-value">${formatTime(calculatedTotalTime)}</span>
                </div>
              `;
            }
            return '';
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
          <h3>Recall Breakdown</h3>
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
                <div class="stat-label">${isSmartCube ? 'Wrong Letter' : 'Wrong Position'}</div>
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
                <span style="margin-left: auto; opacity: 0.7;">${isSmartCube ? 'Wrong letter' : 'Wrong position'}</span>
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
                <span style="margin-left: auto; opacity: 0.7;">${isSmartCube ? 'Extra letter' : 'Not in session'}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
      
      ${regularSession.notes ? `
        <div class="session-detail-section">
          <h3>Notes</h3>
          <p>${regularSession.notes}</p>
        </div>
      ` : ''}
    `;
  }
}

/**
 * Render home dashboard with stats, best performance, and drill access
 */
export function renderHomeDashboard(
  sessions: SessionData[],
  notationSessions: NotationSessionData[] = [],
  populationStats: any = null
): void {
  const authState = getAuthState();
  const isAuthenticated = authState.isAuthenticated;
  
  // Calculate user stats
  const userStats = calculateUserStats(sessions, notationSessions);
  
  // Render navigation
  renderNavigation();
  
  // Ask to sign in only after a saved session, so the first action stays the course
  const hasSavedSession = sessions.length > 0 || notationSessions.length > 0;
  if (!isAuthenticated && hasSavedSession) {
    renderRegistrationPrompt();
  } else {
    document.getElementById('registration-prompt-container')?.classList.add('hidden');
  }
  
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
  renderEncouragementSection(userStats, isAuthenticated, populationStats);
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
export function renderRegistrationPrompt(containerId = 'registration-prompt-container'): void {
  const container = document.getElementById(containerId);
  if (!container) return;

  // Check if user has dismissed the prompt
  const dismissed = localStorage.getItem('registration-prompt-dismissed');
  if (dismissed === 'true') {
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="registration-prompt">
      <div class="registration-prompt-content">
        <div class="registration-prompt-text">
          <strong>Sign in to sync across devices</strong>
          <span class="registration-benefits">Sessions are saved in this browser. Sign in to keep them on your account.</span>
        </div>
        <div class="registration-prompt-actions">
          <button type="button" class="btn btn-primary btn-large registration-signup-btn">
            Sign in to sync
          </button>
        </div>
      </div>
      <button type="button" class="registration-close-btn">&times;</button>
    </div>
  `;

  const closeBtn = container.querySelector('.registration-close-btn');

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      localStorage.setItem('registration-prompt-dismissed', 'true');
      document.querySelectorAll('#registration-prompt-container, #stats-registration-prompt-container, #notation-registration-prompt-container')
        .forEach(prompt => prompt.classList.add('hidden'));
      // Refresh auth UI when prompt is dismissed to show header button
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
 * Render population comparison section
 */
export function renderPopulationComparison(userStats: UserStats, populationStats: any): void {
  const container = document.getElementById('population-comparison-container');
  if (!container) return;
  
  try {
    // Normalize population stats structure (handle both snake_case and camelCase)
    const normalizedStats: PopulationStats = {
      avg_accuracy: populationStats.avg_accuracy || populationStats.avgAccuracy,
      avg_speed: populationStats.avg_speed || populationStats.avgSpeed,
      avg_quality: populationStats.avg_quality || populationStats.avgQuality,
      percentiles: populationStats.percentiles || {
        accuracy: {
          p25: populationStats.percentiles?.accuracy?.p25 || 0,
          p50: populationStats.percentiles?.accuracy?.p50 || 0,
          p75: populationStats.percentiles?.accuracy?.p75 || 0,
          p90: populationStats.percentiles?.accuracy?.p90 || 0
        },
        speed: {
          p25: populationStats.percentiles?.speed?.p25 || 0,
          p50: populationStats.percentiles?.speed?.p50 || 0,
          p75: populationStats.percentiles?.speed?.p75 || 0,
          p90: populationStats.percentiles?.speed?.p90 || 0
        },
        quality: {
          p25: populationStats.percentiles?.quality?.p25 || 0,
          p50: populationStats.percentiles?.quality?.p50 || 0,
          p75: populationStats.percentiles?.quality?.p75 || 0,
          p90: populationStats.percentiles?.quality?.p90 || 0
        }
      }
    };
    
    if (!normalizedStats.percentiles) {
      container.classList.add('hidden');
      return;
    }
    
    const percentiles = calculateUserPercentiles(userStats, normalizedStats);
    
    container.innerHTML = `
      <h3>📊 How You Compare</h3>
      <div class="population-comparison-grid compact">
        <div class="population-card">
          <div class="population-metric">Accuracy</div>
          <div class="population-badge ${percentiles.accuracyBadge.toLowerCase().replace(/\s+/g, '-')}">${percentiles.accuracyBadge}</div>
          <div class="population-percentile">${formatPercentile(percentiles.accuracyPercentile)}</div>
        </div>
        <div class="population-card">
          <div class="population-metric">Speed</div>
          <div class="population-badge ${percentiles.speedBadge.toLowerCase().replace(/\s+/g, '-')}">${percentiles.speedBadge}</div>
          <div class="population-percentile">${formatPercentile(percentiles.speedPercentile)}</div>
        </div>
        <div class="population-card">
          <div class="population-metric">Quality</div>
          <div class="population-badge ${percentiles.qualityBadge.toLowerCase().replace(/\s+/g, '-')}">${percentiles.qualityBadge}</div>
          <div class="population-percentile">${formatPercentile(percentiles.qualityPercentile)}</div>
        </div>
      </div>
    `;
    container.classList.remove('hidden');
  } catch (error) {
    console.error('Error rendering population comparison:', error);
    container.classList.add('hidden');
  }
}

/**
 * Render value indicators
 */
export function renderValueIndicators(userStats: UserStats, populationStats: any): void {
  const container = document.getElementById('value-indicators-container');
  if (!container) return;
  
  try {
    // Normalize population stats structure
    const normalizedStats: PopulationStats = {
      avg_accuracy: populationStats.avg_accuracy || populationStats.avgAccuracy,
      avg_speed: populationStats.avg_speed || populationStats.avgSpeed,
      avg_quality: populationStats.avg_quality || populationStats.avgQuality,
      improvement_benchmarks: populationStats.improvement_benchmarks || populationStats.improvementBenchmarks || []
    };
    
    const indicators = generateValueIndicators(userStats, normalizedStats);
    
    if (indicators.length === 0) {
      container.classList.add('hidden');
      return;
    }
    
    container.innerHTML = `
      <h3>💡 Insights</h3>
      <div class="value-indicators-list compact">
        ${indicators.map(indicator => `
          <div class="value-indicator">${indicator}</div>
        `).join('')}
      </div>
    `;
    container.classList.remove('hidden');
  } catch (error) {
    console.error('Error rendering value indicators:', error);
    container.classList.add('hidden');
  }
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
export function renderEncouragementSection(
  userStats: UserStats,
  isAuthenticated: boolean,
  populationStats: any
): void {
  const container = document.getElementById('encouragement-container');
  if (!container) return;
  
  const messages: string[] = [];
  
  // Streak messages
  if (userStats.currentStreak > 0) {
    if (userStats.currentStreak >= 7) {
      messages.push(`🔥 Amazing! ${userStats.currentStreak} day streak! You're on fire!`);
    } else if (userStats.currentStreak >= 3) {
      messages.push(`✨ Great streak! ${userStats.currentStreak} days in a row!`);
    } else {
      messages.push(`👍 ${userStats.currentStreak} day streak! Keep it up!`);
    }
  } else if (userStats.daysSinceLastSession > 0) {
    if (userStats.daysSinceLastSession === 1) {
      messages.push(`💪 Ready for another session?`);
    } else if (userStats.daysSinceLastSession <= 3) {
      messages.push(`📅 It's been ${userStats.daysSinceLastSession} days since your last session. Time to practice!`);
    } else {
      messages.push(`🎯 Welcome back! Let's get back to training!`);
    }
  }
  
  // Session count messages
  if (userStats.totalSessions === 0) {
    messages.push(`🚀 Ready to start your BLD training journey?`);
  } else if (userStats.totalSessions < 5) {
    messages.push(`💪 You're just getting started! Keep practicing to see improvement.`);
  } else if (userStats.totalSessions < 10) {
    messages.push(`🌟 Great progress! You're building a solid foundation.`);
  }
  
  // Population comparison messages (available for all users if population stats available)
  if (populationStats) {
    try {
      const normalizedStats: PopulationStats = {
        avg_accuracy: populationStats.avg_accuracy || populationStats.avgAccuracy,
        avg_speed: populationStats.avg_speed || populationStats.avgSpeed,
        avg_quality: populationStats.avg_quality || populationStats.avgQuality,
        percentiles: populationStats.percentiles
      };
      if (normalizedStats.percentiles) {
        const percentiles = calculateUserPercentiles(userStats, normalizedStats);
        if (percentiles.accuracyPercentile >= 75) {
          messages.push(`🏆 You're performing better than ${100 - percentiles.accuracyPercentile}% of users!`);
        }
      }
    } catch (error) {
      // Ignore errors
    }
  }
  
  if (messages.length === 0) {
    messages.push(`💪 Keep practicing to improve your BLD skills!`);
  }
  
  container.innerHTML = `
    <div class="encouragement-section compact">
      <h3>💬 Motivation</h3>
      <div class="encouragement-messages">
        ${messages.map(msg => `<div class="encouragement-message">${msg}</div>`).join('')}
      </div>
    </div>
  `;
}

/**
 * Render global stats overview for unauthenticated users with no sessions
 */
function renderGlobalStatsOverview(populationStats: any): void {
  const container = document.getElementById('population-comparison-container');
  if (!container) return;
  
  try {
    const avgAccuracy = populationStats.avg_accuracy || populationStats.avgAccuracy || 0;
    const avgSpeed = populationStats.avg_speed || populationStats.avgSpeed || 0;
    const avgQuality = populationStats.avg_quality || populationStats.avgQuality || 0;
    
    container.innerHTML = `
      <h2>📊 Community Stats</h2>
      <p style="margin-bottom: 1rem; color: var(--text-secondary);">
        See how the community is performing! Sign up to track your progress and compare your stats.
      </p>
      <div class="population-comparison-grid">
        <div class="population-card">
          <div class="population-metric">Average Accuracy</div>
          <div class="best-performance-value">${avgAccuracy.toFixed(1)}%</div>
          <div class="population-percentile" style="margin-top: 0.5rem;">
            Across all users
          </div>
        </div>
        <div class="population-card">
          <div class="population-metric">Average Speed</div>
          <div class="best-performance-value">${formatTime(avgSpeed)}</div>
          <div class="population-percentile" style="margin-top: 0.5rem;">
            Per pair/piece
          </div>
        </div>
        <div class="population-card">
          <div class="population-metric">Average Quality</div>
          <div class="best-performance-value">${avgQuality.toFixed(1)}</div>
          <div class="population-percentile" style="margin-top: 0.5rem;">
            Visualization rating
          </div>
        </div>
      </div>
      <div style="margin-top: 1.5rem; padding: 1rem; background: var(--bg-primary); border-radius: 8px; border-left: 4px solid var(--color-primary);">
        <strong>💡 Want to see how you compare?</strong>
        <p style="margin: 0.5rem 0 0 0; color: var(--text-secondary); font-size: 0.9rem;">
          Sign up to track your progress, compare your performance to the community, and see detailed statistics about your improvement over time.
        </p>
      </div>
    `;
    container.classList.remove('hidden');
  } catch (error) {
    console.error('Error rendering global stats overview:', error);
    container.classList.add('hidden');
  }
}
