/**
 * Main application controller for BLD Memory Trainer
 */

import { DrillType, SessionData, NotationSessionData, NotationAttempt, EdgePiece, CornerPiece, ColorMemorizationSessionData } from './types.js';
import { getAllDrillConfigs, isSmartCubeDrill, BLD_TECHNIQUE_INTRO } from './config/drill-config.js';
import { createSession, getActiveSession, recordPairTiming, gradeSession, persistGradedSession, cancelSession } from './services/session-manager.js';
import { startTimer, stopTimer } from './services/timer.js';
import { getQualityMetric } from './services/quality-adapter.js';
import { getAllSessions, getAllNotationSessions, migrateLocalDataToAPI } from './storage/storage-adapter.js';
import { getAuthState, getIdentityVersion, waitForAuthInit, type IdentityChangeDetail } from './services/auth-service.js';
import { getUserStats, getPopulationStats, SOCIAL_PROOF_MIN_SESSIONS } from './services/api-client.js';
import { clearAllSessions } from './storage/session-storage.js';
import { generateCSV, downloadCSV } from './services/csv-exporter.js';
import { initializeAuthUI, refreshAuthUI } from './ui/auth-ui.js';
import { validatePairCount, validateRecallCount, validateQualityRating } from './utils/validators.js';
import { formatDrillName } from './utils/drill-name-formatter.js';
import {
  showScreen,
  renderSetupScreen,
  renderRegistrationPrompt,
  updateDrillDescription,
  renderSessionScreen,
  renderRatingScreen,
  renderRecallFeedback,
  renderDashboard,
  renderHomeDashboard,
  renderStatsPage,
  renderDashboardStats,
  clearAccountDependentView,
  showNotification,
  showPairCountWarning,
  clearPairCountWarning,
  showTechniqueIntro,
  showDrillInfo,
  hideModal,
  hideSessionDetailModal
} from './ui/renderer.js';
import { initializeKeyboardHandler, setKeyboardCallbacks, clearKeyboardCallbacks } from './ui/keyboard-handler.js';
import {
  createNotationSession,
  getActiveNotationSession,
  getActivePieces,
  getCurrentPiece,
  notationSessionPersists,
  notationSessionIsTimed,
  recordAttempt,
  finalizeNotationSession,
  cancelNotationSession
} from './services/notation-session-manager.js';
import { validateEdgeAnswer, validateCornerAnswer } from './services/notation-validator.js';
import { renderEdgeSquares, renderCornerSquares, renderNotationResults } from './ui/notation-renderer.js';
import { TracingRenderer } from './ui/tracing-renderer.js';
import { startSmartCubeDrill } from './ui/smart-cube-renderer.js';
import { loadChartJS } from './ui/chart-renderer.js';
import { initializePlayground } from './ui/playground.js';
import { renderTutorialsGrid } from './ui/tutorials-renderer.js';
import { getSessionRank, getNotationSessionRank, type RankInfo } from './services/session-ranker.js';
import { pickTransferEdge, recommendNextAction, type NotationRecommendation } from './services/notation-recommendation.js';
import { loadEdgePieces } from './services/piece-generator.js';
import {
  createColorMemorizationSession,
  getActiveColorMemorizationSession,
  recordPieceTiming,
  gradeColorMemorizationSession,
  persistColorMemorizationSession,
  cancelColorMemorizationSession
} from './services/color-memorization-session-manager.js';
import {
  renderColorMemorizationSessionScreen,
  renderColorMemorizationRatingScreen
} from './ui/color-memorization-renderer.js';
import {
  applySessionCampaign,
  bindCtaClicks,
  initializeAnalytics,
  rememberCourseStartTrigger,
  trackCtaClick,
  trackEvent,
  trackPageView,
  trackTrainingSessionComplete
} from './services/analytics.js';
import { captureFromWindow, ensureActivation } from './services/attribution.js';
import { mountLeadCapture } from './ui/lead-capture.js';
import { bindAffiliateClicks, renderAffiliateSlots } from './services/affiliate.js';
import {
  BLIND_SOLVER_DRILLS_LABEL,
  CHOOSE_DRILL_LABEL,
  COURSE_LESSON_SUMMARY,
  COURSE_LESSONS,
  GO_TO_DRILLS_LABEL,
  getHomeStartCta,
  getLesson,
  getNextLesson,
  guestProgressOfferKey,
  hasCourseProgress,
  lessonNumberForHref,
  mergeCourseProgress,
  type HomeStartCta
} from './services/learning-path.js';
import {
  readActiveCourseProgress,
  readGuestCourseProgress,
  startActiveCourse,
  writeActiveAccountId,
  writeActiveCourseProgress
} from './storage/course-progress-local.js';
import { syncAccountCourseProgress } from './services/course-progress-sync.js';
import { getDrillConfig } from './config/drill-config.js';
import { captureLessonFromUrl, clearActiveLesson, getActiveLessonNumber } from './ui/lesson-practice.js';
import { measurementId } from './config/firebase-config.js';
import { router } from './services/router.js';
import { initializeDarkMode, toggleDarkMode } from './services/dark-mode.js';
import {
  filterSessionsByDateRange,
  filterNotationSessionsByDateRange
} from './services/chart-data-processor.js';

// Application state
let currentPairIndex = 0;
let furthestPairIndex = 0;
let currentTimer = 0;

// Notation training state
let currentPieceIndex = 0;
let currentNotationTimer = 0;
let timerInterval: number | null = null;
let isNotationSubmitting = false;
let notationAdvanceTimeout: number | null = null;

// Tracing drill state
let tracingRenderer: TracingRenderer | null = null;

// Color memorization state
let currentColorMemorizationPieceIndex = 0;
let currentColorMemorizationTimer = 0;

type StatsTimeRangeKey = '7' | '30' | 'year' | 'all';

let statsPageSessions: SessionData[] = [];
let statsPageNotationSessions: NotationSessionData[] = [];
let homeStartCta: HomeStartCta = { label: 'Start learning', kind: 'learn', href: '/intro.html' };
let lastStartedDrill: DrillType | null = null;
let sessionSaved = false;
let allowEmptyRecall = false;
let notationLessonFirstAnswer = false;
let lastNotationMistakes: (EdgePiece | CornerPiece)[] = [];
let lastNotationRecommendation: NotationRecommendation | null = null;
let reviewEdge: EdgePiece | null = null;
let transferEdge: EdgePiece | null = null;
let lastNotationWasShort = false;

const STATS_TIME_RANGE_LABELS: Record<StatsTimeRangeKey, string> = {
  '7': 'Last 7 Days',
  '30': 'Last 30 Days',
  year: 'This Year',
  all: 'All Time',
};

const STATS_TIME_RANGE_ACTIVE_CLASSES =
  'flex h-9 shrink-0 items-center justify-center gap-x-2 rounded-lg bg-primary/20 px-3 text-sm font-medium text-primary';
const STATS_TIME_RANGE_INACTIVE_CLASSES =
  'flex h-9 shrink-0 items-center justify-center gap-x-2 rounded-lg border border-white/20 bg-background-dark px-3 text-sm font-medium text-gray-300 hover:bg-white/5';

// Initialize the application
export async function initializeApp(): Promise<void> {
  // Initialize dark mode first
  initializeDarkMode();
  
  captureFromWindow(Boolean(getAuthState().isAuthenticated));
  if (measurementId) {
    initializeAnalytics(measurementId);
    applySessionCampaign(measurementId);
  }
  ensureActivation();

  const configs = getAllDrillConfigs();
  renderSetupScreen(configs);
  attachEventListeners();
  initializeAuthUI();
  initializeKeyboardHandler();
  bindCtaClicks(document);
  bindAffiliateClicks();
  renderAffiliateSlots();
  mountLeadCapture();
  document.getElementById('course-map-start')?.addEventListener('click', () => {
    rememberCourseStartTrigger('course_map');
  });
  router.onRouteChange(path => {
    updateActiveNav(path);
    trackPageView(path, document.title);
  });

  setupRoutes();
  router.init();
}

function attachEventListeners(): void {
  // Navigation link handlers - use event delegation on document
  // This must be set up early to catch all navigation clicks
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    // Check if clicked element or any parent is a link with data-route
    const link = target.closest('a[data-route]') as HTMLAnchorElement;
    if (link) {
      const route = link.getAttribute('data-route');
      if (route) {
        e.preventDefault();
        e.stopPropagation();
        console.log('Navigation link clicked, route:', route);
        try {
          router.navigate(route);
        } catch (error) {
          console.error('Error navigating to route:', route, error);
        }
        return false;
      }
    }
  }, true); // Use capture phase to catch events early
  
  // Setup screen
  const drillSelect = document.getElementById('drill-select') as HTMLSelectElement;
  const pairCountInput = document.getElementById('pair-count') as HTMLInputElement;
  const startBtn = document.getElementById('start-btn');
  const viewDashboardBtn = document.getElementById('view-dashboard-btn');
  const showTechniqueIntroBtn = document.getElementById('show-technique-intro-btn');
  const showDrillInfoBtn = document.getElementById('show-drill-info-btn');
  const startTutorialBtn = document.getElementById('start-tutorial-btn');
  const reviewTutorialBtn = document.getElementById('review-tutorial-btn');
  
  if (drillSelect) {
    drillSelect.addEventListener('change', handleDrillChange);
  }
  
  if (pairCountInput) {
    pairCountInput.addEventListener('input', handlePairCountChange);
  }
  
  if (startBtn) {
    startBtn.addEventListener('click', handleStartSession);
  }

  document.getElementById('settings-sign-in-btn')?.addEventListener('click', () => {
    void handleRegistrationSignup();
  });
  
  if (viewDashboardBtn) {
    viewDashboardBtn.addEventListener('click', async () => {
      // Navigate to home dashboard instead of detailed dashboard
      await loadAndRenderHomeDashboard();
    });
  }
  
  if (showTechniqueIntroBtn) {
    showTechniqueIntroBtn.addEventListener('click', () => {
      showTechniqueIntro(BLD_TECHNIQUE_INTRO);
    });
  }
  
  if (showDrillInfoBtn) {
    showDrillInfoBtn.addEventListener('click', () => {
      const select = document.getElementById('drill-select') as HTMLSelectElement;
      if (select?.value) {
        const drillType = select.value as DrillType;
        const config = getDrillConfig(drillType);
        if (config) {
          showDrillInfo(config);
        }
      }
    });
  }
  
  if (startTutorialBtn) {
    startTutorialBtn.addEventListener('click', () => {
      // Tutorial functionality removed
    });
  }
  
  if (reviewTutorialBtn) {
    reviewTutorialBtn.addEventListener('click', () => {
      // Tutorial functionality removed
    });
  }
  
  // Dark mode toggle
  const darkModeToggle = document.getElementById('dark-mode-toggle');
  if (darkModeToggle) {
    darkModeToggle.addEventListener('click', () => {
      toggleDarkMode();
    });
  }

  const mobileMenuToggle = document.getElementById('mobile-menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  if (mobileMenuToggle && mobileMenu) {
    mobileMenuToggle.addEventListener('click', () => {
      mobileMenu.classList.toggle('hidden');
    });
    mobileMenu.addEventListener('click', (event) => {
      const link = (event.target as HTMLElement).closest('a[data-route]');
      if (link) mobileMenu.classList.add('hidden');
    });
  }
  
  // Modal close buttons
  const closeModalBtn = document.getElementById('close-modal-btn');
  const modalCloseFooterBtn = document.getElementById('modal-close-footer-btn');
  const infoModal = document.getElementById('info-modal');
  
  if (closeModalBtn) {
    closeModalBtn.addEventListener('click', hideModal);
  }
  
  if (modalCloseFooterBtn) {
    modalCloseFooterBtn.addEventListener('click', hideModal);
  }
  
  // Close modal when clicking outside
  if (infoModal) {
    infoModal.addEventListener('click', (e) => {
      if (e.target === infoModal) {
        hideModal();
      }
    });
  }
  
  // Session detail modal close buttons
  const closeSessionDetailBtn = document.getElementById('close-session-detail-btn');
  const sessionDetailCloseFooterBtn = document.getElementById('session-detail-close-footer-btn');
  const sessionDetailModal = document.getElementById('session-detail-modal');
  
  if (closeSessionDetailBtn) {
    closeSessionDetailBtn.addEventListener('click', hideSessionDetailModal);
  }
  
  if (sessionDetailCloseFooterBtn) {
    sessionDetailCloseFooterBtn.addEventListener('click', hideSessionDetailModal);
  }
  
  // Close session detail modal when clicking outside
  if (sessionDetailModal) {
    sessionDetailModal.addEventListener('click', (e) => {
      if (e.target === sessionDetailModal) {
        hideSessionDetailModal();
      }
    });
  }
  
  // Session screen
  const prevBtn = document.getElementById('prev-btn');
  const nextBtn = document.getElementById('next-btn');
  const cancelSessionBtn = document.getElementById('cancel-session-btn');
  
  if (prevBtn) {
    prevBtn.addEventListener('click', handlePreviousPair);
  }
  
  if (nextBtn) {
    nextBtn.addEventListener('click', handleNextPair);
  }
  
  if (cancelSessionBtn) {
    cancelSessionBtn.addEventListener('click', handleCancelSession);
  }
  
  // Rating screen
  const saveBtn = document.getElementById('save-btn');
  const discardBtn = document.getElementById('discard-btn');
  
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      void saveCurrentRatingSession();
    });
  }
  
  if (discardBtn) {
    discardBtn.addEventListener('click', handleDiscardSession);
  }
  
  // Stats screen event listeners
  const exportBtnStats = document.getElementById('export-btn-stats');
  const clearAllBtnStats = document.getElementById('clear-all-btn-stats');
  
  if (exportBtnStats) {
    exportBtnStats.addEventListener('click', handleExportCSV);
  }
  
  if (clearAllBtnStats) {
    clearAllBtnStats.addEventListener('click', handleClearAll);
  }
  
  // Notation training screen
  const notationSubmitBtn = document.getElementById('notation-submit');
  const notationInput = document.getElementById('notation-input') as HTMLInputElement;
  const cancelNotationBtn = document.getElementById('cancel-notation-btn');
  
  if (notationSubmitBtn) {
    notationSubmitBtn.addEventListener('click', handleNotationSubmit);
  }
  
  if (notationInput) {
    notationInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault(); // Prevent form submission if this is inside a form
        handleNotationSubmit();
      }
    });
  }
  
  if (cancelNotationBtn) {
    cancelNotationBtn.addEventListener('click', handleCancelNotation);
  }
  
  // Notation results screen
  const saveNotationBtn = document.getElementById('save-notation-btn');
  const discardNotationBtn = document.getElementById('discard-notation-btn');
  
  if (saveNotationBtn) {
    saveNotationBtn.addEventListener('click', handleSaveNotation);
  }
  
  if (discardNotationBtn) {
    discardNotationBtn.addEventListener('click', handleDiscardNotation);
  }

  document.getElementById('notation-retry-btn')?.addEventListener('click', () => {
    void retryNotationMistakes();
  });
  document.getElementById('notation-primary-action')?.addEventListener('click', () => {
    void handlePrimaryRecommendation();
  });
  document.getElementById('notation-review-reveal')?.addEventListener('click', () => {
    void revealReviewLetter();
  });
  document.getElementById('notation-transfer-submit')?.addEventListener('click', () => {
    checkTransferAnswer();
  });
  document.getElementById('stats-solve-retry')?.addEventListener('click', () => {
    void loadAndRenderStatsPage();
  });
  document.getElementById('stats-notation-retry')?.addEventListener('click', () => {
    void loadAndRenderStatsPage();
  });
  document.getElementById('settings-logout-btn')?.addEventListener('click', () => {
    void logOutFromSettings();
  });
  document.getElementById('notation-view-stats-btn')?.addEventListener('click', () => {
    router.navigate('/stats');
  });
  
  // Chart controls
  const timeRangeSelect = document.getElementById('time-range-select') as HTMLSelectElement;
  
  if (timeRangeSelect) {
    timeRangeSelect.addEventListener('change', handleChartFilterChange);
  }

  setupStatsTimeRangeListeners();

  // Home dashboard event listeners
  setupHomeDashboardListeners();
  
  // Back to dashboard button removed - using header navigation instead
  
  window.addEventListener('identity-changed', (event) => {
    const detail = (event as CustomEvent<IdentityChangeDetail>).detail;
    void handleIdentityChange(detail);
  });
}

async function ensureGuestSessionsMigrated(): Promise<void> {
  await waitForAuthInit();
  writeActiveAccountId(getAuthState().user?.uid ?? null);
  if (!getAuthState().isAuthenticated) return;
  try {
    const result = await migrateLocalDataToAPI();
    if (result.uploaded > 0 || result.failed > 0) {
      const transferred = result.uploaded === 1 ? '1 session' : `${result.uploaded} sessions`;
      const failed = result.failed === 1 ? '1 session failed' : `${result.failed} sessions failed`;
      showNotification(`Transferred ${transferred}. ${failed}.`, result.failed ? 'error' : 'success');
    }
  } catch (error) {
    console.error('Migration failed:', error);
  }
}

function cancelUnsavedPractice(): void {
  cancelSession();
  cancelNotationSession();
  cancelColorMemorizationSession();
  tracingRenderer = null;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  clearKeyboardCallbacks();
}

async function handleIdentityChange(detail: IdentityChangeDetail): Promise<void> {
  writeActiveAccountId(detail.uid);
  clearAccountDependentView();
  statsPageSessions = [];
  statsPageNotationSessions = [];

  // Leaving an account must not leave an unsaved drill that the next person could save.
  if (detail.previousUid) {
    cancelUnsavedPractice();
    const practiceScreens = ['setup-screen', 'session-screen', 'rating-screen', 'notation-screen', 'notation-results-screen', 'tracing-screen', 'smart-cube-screen', 'settings-screen'];
    const visible = document.querySelector('.screen:not(.hidden)')?.id;
    if (visible && practiceScreens.includes(visible)) {
      router.navigate('/');
      return;
    }
  }

  await ensureGuestSessionsMigrated();
  if (getIdentityVersion() !== detail.version) return;

  const route = router.getCurrentRoute();
  if (route === '/' || route === '/stats' || route === '/tutorials' || route === '/settings') {
    router.navigate(route, true);
  }
}

/**
 * Setup event listeners for home dashboard
 */
function setupHomeDashboardListeners(): void {
  // Primary CTA button - start training
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (
      target.id === 'start-training-btn' ||
      target.closest('#start-training-btn') ||
      target.id === 'home-start-cta' ||
      target.closest('#home-start-cta') ||
      target.id === 'stats-empty-cta' ||
      target.closest('#stats-empty-cta')
    ) {
      e.preventDefault();
      void handleHomeStartCta();
    }

    if (target.id === 'empty-recall-btn' || target.closest('#empty-recall-btn')) {
      e.preventDefault();
      allowEmptyRecall = true;
      const recallTextInput = document.getElementById('recall-text-input') as HTMLTextAreaElement | null;
      if (recallTextInput) recallTextInput.value = '';
      void saveCurrentRatingSession();
    }

    if (target.id === 'practice-again-btn' || target.closest('#practice-again-btn')) {
      e.preventDefault();
      practiceAgain();
    }

    if (target.id === 'import-guest-progress' || target.closest('#import-guest-progress')) {
      e.preventDefault();
      void importGuestProgress();
    }

    if (target.id === 'keep-guest-progress' || target.closest('#keep-guest-progress')) {
      e.preventDefault();
      keepGuestProgressSeparate();
    }

    if (target.id === 'view-progress-btn' || target.closest('#view-progress-btn')) {
      e.preventDefault();
      router.navigate('/stats');
    }
    
    // View stats page button
    if (target.id === 'view-stats-btn' || target.closest('#view-stats-btn')) {
      e.preventDefault();
      router.navigate('/stats');
    }
    
    // View detailed dashboard button (legacy)
    if (target.id === 'view-detailed-dashboard-btn' || target.closest('#view-detailed-dashboard-btn')) {
      e.preventDefault();
      router.navigate('/stats');
    }
    
    // Drill card start buttons
    if (target.classList.contains('drill-start-btn') || target.closest('.drill-start-btn')) {
      e.preventDefault();
      const btn = target.classList.contains('drill-start-btn') ? target : target.closest('.drill-start-btn') as HTMLElement;
      const drillType = btn.getAttribute('data-drill-type');
      if (drillType) {
        startDrillFromCard(drillType as DrillType);
      }
    }
    
    // Sign-in invitation. Registration stays one click away inside the dialog.
    if (target.classList.contains('registration-signup-btn') || target.closest('.registration-signup-btn')) {
      e.preventDefault();
      handleRegistrationSignup();
    }
  });
}

/**
 * Load and render home dashboard
 */
async function loadAndRenderHomeDashboard(): Promise<void> {
  console.log('loadAndRenderHomeDashboard called - reloading dashboard data');
  // Track dashboard view
  trackEvent('dashboard_view', {
    view_type: 'home_dashboard'
  });
  try {
    // Wait for auth to initialize
    await waitForAuthInit();
    await ensureGuestSessionsMigrated();
    const version = getIdentityVersion();
    const authState = getAuthState();
    const isAuthenticated = authState.isAuthenticated;
    
    console.log('Loading sessions and notation sessions...');
    // Load sessions (from API if authenticated, from localStorage if not)
    const sessions = await getAllSessions();
    const notationSessions = await getAllNotationSessions();
    if (getIdentityVersion() !== version) return;
    if (isAuthenticated) await syncAccountCourseProgress();
    if (getIdentityVersion() !== version) return;
    console.log('Loaded sessions:', sessions.length, 'notation sessions:', notationSessions.length);
    
    // Load population stats (available for all users - public endpoint)
    let populationStats = null;
    try {
      populationStats = await getPopulationStats();
    } catch (error) {
      console.error('Error loading population stats:', error);
      // Continue without population stats
    }
    
    // Render home dashboard
    renderHomeDashboard(sessions, notationSessions, populationStats);
    updateHomeStartCta(sessions.length, notationSessions.length, sessions, notationSessions);
    renderCourseMap();
    renderSocialProof(populationStats);
    renderGuestProgressOffer();
    
    // Skip if the user already left home
    if (router.getCurrentRoute() === '/') {
      showScreen('home-dashboard-screen');
    }
  } catch (error) {
    console.error('Error loading dashboard:', error);
    // Show dashboard with empty data
    renderHomeDashboard([], [], null);
    updateHomeStartCta(0, 0);
    renderCourseMap();
    renderSocialProof(null);
    if (router.getCurrentRoute() === '/') {
      showScreen('home-dashboard-screen');
    }
  }
}

/**
 * Load and render Stats Page (with graphs, filtering, and pagination)
 */
async function loadAndRenderStatsPage(): Promise<void> {
  // Track dashboard view
  trackEvent('dashboard_view', {
    view_type: 'stats_page'
  });
  try {
    // Wait for auth to initialize
    await waitForAuthInit();
    await ensureGuestSessionsMigrated();
    const version = getIdentityVersion();
    
    // Load sessions (from API if authenticated, from localStorage if not)
    showScreen('stats-screen');
    document.getElementById('stats-loading')?.classList.remove('hidden');
    document.getElementById('stats-empty-state')?.classList.add('hidden');
    document.getElementById('stats-body')?.classList.add('hidden');

    const [sessionsResult, notationResult] = await Promise.allSettled([
      getAllSessions(),
      getAllNotationSessions()
    ]);
    if (getIdentityVersion() !== version) return;

    const sessions = sessionsResult.status === 'fulfilled' ? sessionsResult.value : [];
    const notationSessions = notationResult.status === 'fulfilled' ? notationResult.value : [];
    const loadState = {
      sessionsOk: sessionsResult.status === 'fulfilled',
      notationOk: notationResult.status === 'fulfilled'
    };

    statsPageSessions = sessions;
    statsPageNotationSessions = notationSessions;
    updateHomeStartCta(sessions.length, notationSessions.length);

    renderStatsPage(sessions, notationSessions, loadState);
    await applyStatsTimeRange('30');
    if (loadState.sessionsOk && loadState.notationOk) {
      updateStatsRegistrationPrompt(sessions.length, notationSessions.length);
    }
    
    // Ensure auth UI is refreshed after screen is shown and DOM is ready
    setTimeout(() => {
      refreshAuthUI();
    }, 100);
  } catch (error) {
    console.error('Error loading Stats Page:', error);
    // Show stats page with empty data
    showScreen('stats-screen');
    statsPageSessions = [];
    statsPageNotationSessions = [];
    renderStatsPage([], [], { sessionsOk: false, notationOk: false });
    await applyStatsTimeRange('30');
    setTimeout(() => {
      refreshAuthUI();
    }, 100);
  }
}

async function loadAndRenderPlayground(): Promise<void> {
  try {
    // Show playground screen
    showScreen('playground-screen');
    
    // Initialize playground functionality
    await initializePlayground();
  } catch (error) {
    console.error('Error loading playground:', error);
    showNotification('Failed to load playground. Please try again.', 'error');
  }
}

/**
 * Set up route handlers
 */
function setupRoutes(): void {
  // Home route
  router.register('/', async () => {
    clearActiveLesson();
    // Always reload data when navigating to dashboard to ensure fresh data
    // This is especially important when coming back from static pages
    await loadAndRenderHomeDashboard();
  });

  // Stats route
  router.register('/stats', async () => {
    clearActiveLesson();
    await loadAndRenderStatsPage();
  });

  // Drill route
  router.register('/drill', async () => {
    const configs = getAllDrillConfigs();
    captureLessonFromUrl();
    renderSetupScreen(configs);
    showScreen('setup-screen');
    selectDrillFromUrl();
    await updateFirstDrillHint();
  });

  // Playground route
  router.register('/playground', async () => {
    await loadAndRenderPlayground();
  });

  // Tutorials route
  router.register('/tutorials', async () => {
    await waitForAuthInit();
    writeActiveAccountId(getAuthState().user?.uid ?? null);
    if (getAuthState().isAuthenticated) await syncAccountCourseProgress();
    showScreen('tutorials-screen');
    renderTutorialsGrid();
  });

  // Settings route
  router.register('/settings', async () => {
    await waitForAuthInit();
    const signedOut = document.getElementById('settings-signed-out');
    const signedIn = document.getElementById('settings-signed-in');
    const { isAuthenticated } = getAuthState();
    if (!isAuthenticated) {
      signedOut?.classList.remove('hidden');
      signedIn?.classList.add('hidden');
      showScreen('settings-screen');
      return;
    }
    signedOut?.classList.add('hidden');
    signedIn?.classList.remove('hidden');
    renderSettingsProfile();
    showScreen('settings-screen');
  });
}

function updateActiveNav(path: string): void {
  document.querySelectorAll<HTMLAnchorElement>('a.nav-link[data-route]').forEach(link => {
    const route = link.getAttribute('data-route');
    const isActive = route === path;
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function updateHomeStartCta(
  sessionCount: number,
  notationSessionCount: number,
  _sessions: unknown[] = [],
  _notationSessions: unknown[] = []
): void {
  homeStartCta = getHomeStartCta(
    sessionCount,
    notationSessionCount,
    readActiveCourseProgress(),
    getAuthState().isAuthenticated
  );
  const introduction = document.getElementById('home-introduction');
  if (introduction) introduction.hidden = homeStartCta.kind !== 'learn';
  const start = document.getElementById('home-start-cta') as HTMLAnchorElement | null;
  if (start) start.href = homeStartCta.href ?? '/drill';
  const label = document.getElementById('home-start-cta-label');
  if (label) label.textContent = homeStartCta.kind === 'learn' ? 'Start the course' : homeStartCta.label;

  const drillsLink = document.getElementById('home-drills-link');
  if (drillsLink) {
    drillsLink.classList.toggle('hidden', homeStartCta.kind === 'drills');
    if (homeStartCta.kind === 'learn') drillsLink.textContent = BLIND_SOLVER_DRILLS_LABEL;
    else if (homeStartCta.kind === 'find-lesson') drillsLink.textContent = CHOOSE_DRILL_LABEL;
    else drillsLink.textContent = GO_TO_DRILLS_LABEL;
  }

  const statsCta = document.getElementById('stats-empty-cta');
  if (statsCta) statsCta.textContent = homeStartCta.kind === 'drills' ? homeStartCta.label : homeStartCta.label;
}

function renderCourseMap(): void {
  const list = document.getElementById('course-map-list');
  if (!list) return;
  const progress = readActiveCourseProgress();
  const completed = new Set(progress.completedLessons);
  list.replaceChildren();
  for (const lesson of COURSE_LESSONS) {
    const item = document.createElement('li');
    item.className = 'rounded-lg border border-white/10 bg-[#161d2b] p-4';
    const done = completed.has(lesson.number);
    item.innerHTML = `
      <a href="${lesson.href}" data-cta-id="course_map_lesson_${lesson.number}" data-cta-placement="course_map" class="block text-left">
        <p class="text-sm text-primary font-medium">${done ? 'Done · ' : ''}Lesson ${lesson.number}</p>
        <p class="text-white font-bold">${lesson.title}</p>
        <p class="text-white/60 text-sm mt-1">${COURSE_LESSON_SUMMARY[lesson.number] ?? ''}</p>
      </a>`;
    list.appendChild(item);
  }
  list.querySelectorAll<HTMLAnchorElement>('a[href="/intro.html"]').forEach(link => {
    link.addEventListener('click', () => rememberCourseStartTrigger('course_map'));
  });
}

export function renderSocialProof(
  stats: { completed_session_count?: number } | null,
  minSessions: number = SOCIAL_PROOF_MIN_SESSIONS
): void {
  const slot = document.getElementById('social-proof');
  const countNode = document.getElementById('social-proof-count');
  if (!slot) return;
  const count = stats?.completed_session_count ?? 0;
  if (!Number.isFinite(count) || count < minSessions) {
    slot.hidden = true;
    slot.classList.add('hidden');
    slot.setAttribute('data-social-proof-state', 'hidden');
    if (countNode) countNode.textContent = '';
    return;
  }
  slot.hidden = false;
  slot.classList.remove('hidden');
  slot.setAttribute('data-social-proof-state', 'shown');
  if (countNode) countNode.textContent = String(count);
}

async function handleHomeStartCta(): Promise<void> {
  if ((homeStartCta.kind === 'learn' || homeStartCta.kind === 'continue') && homeStartCta.href) {
    trackCtaClick('home_start_learning', 'hero', homeStartCta.href);
    if (homeStartCta.kind === 'learn') {
      startActiveCourse();
      rememberCourseStartTrigger('home_cta');
    }
    if (getAuthState().isAuthenticated) void syncAccountCourseProgress();
    window.location.href = homeStartCta.href;
    return;
  }

  const sessions = await getAllSessions();
  const notationSessions = await getAllNotationSessions();
  homeStartCta = getHomeStartCta(
    sessions.length,
    notationSessions.length,
    readActiveCourseProgress(),
    getAuthState().isAuthenticated
  );

  if (homeStartCta.kind === 'find-lesson') {
    const latest = [...sessions, ...notationSessions].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
    const lessonUrl = latest ? getDrillConfig(latest.drillType)?.lessonUrl : undefined;
    const lessonNumber = lessonUrl ? lessonNumberForHref(lessonUrl) : undefined;
    if (lessonNumber) sessionStorage.setItem('bld_suggested_lesson', String(lessonNumber));
    router.navigate('/tutorials');
    return;
  }

  if ((homeStartCta.kind === 'learn' || homeStartCta.kind === 'continue') && homeStartCta.href) {
    trackCtaClick('home_start_learning', 'hero', homeStartCta.href);
    if (homeStartCta.kind === 'learn') {
      startActiveCourse();
      rememberCourseStartTrigger('home_cta');
    }
    if (getAuthState().isAuthenticated) void syncAccountCourseProgress();
    window.location.href = homeStartCta.href;
    return;
  }
  trackCtaClick('home_start_learning', 'hero', '/drill');
  router.navigate('/drill');
}

function renderSettingsProfile(): void {
  const user = getAuthState().user;
  const name = user?.displayName || user?.email || 'Signed-in learner';
  const email = user?.email || '';
  const nameEl = document.getElementById('settings-user-name');
  const emailEl = document.getElementById('settings-user-email');
  const usernameEl = document.getElementById('settings-username');
  const settingsEmailEl = document.getElementById('settings-email');
  const avatar = document.getElementById('settings-user-avatar');
  if (nameEl) nameEl.textContent = name;
  if (emailEl) emailEl.textContent = email;
  if (usernameEl) usernameEl.textContent = name;
  if (settingsEmailEl) settingsEmailEl.textContent = email;
  if (avatar) {
    avatar.style.backgroundImage = user?.photoURL ? `url("${user.photoURL}")` : '';
    avatar.textContent = user?.photoURL ? '' : name.slice(0, 1).toUpperCase();
  }
}

async function logOutFromSettings(): Promise<void> {
  const { logOutFromUi } = await import('./ui/auth-ui.js');
  await logOutFromUi();
}

function renderGuestProgressOffer(): void {
  const container = document.getElementById('guest-progress-offer');
  if (!container) return;
  const uid = getAuthState().user?.uid;
  const guest = readGuestCourseProgress();
  const decided = uid ? localStorage.getItem(guestProgressOfferKey(uid)) : null;
  if (!uid || !hasCourseProgress(guest) || decided) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="rounded-xl border border-white/10 bg-[#161d2b] p-4 text-left">
      <p class="text-white font-medium">This browser has course progress from before you signed in.</p>
      <p class="mt-1 text-sm text-white/70">Import it into this account, or keep it separate for the next guest.</p>
      <div class="mt-3 flex flex-wrap gap-3">
        <button type="button" id="import-guest-progress" class="btn btn-primary">Import</button>
        <button type="button" id="keep-guest-progress" class="btn btn-secondary">Keep separate</button>
      </div>
    </div>
  `;
}

async function importGuestProgress(): Promise<void> {
  const uid = getAuthState().user?.uid;
  if (!uid) return;
  const merged = mergeCourseProgress(readActiveCourseProgress(), readGuestCourseProgress());
  writeActiveCourseProgress(merged);
  localStorage.setItem(guestProgressOfferKey(uid), 'imported');
  await syncAccountCourseProgress();
  await loadAndRenderHomeDashboard();
}

function keepGuestProgressSeparate(): void {
  const uid = getAuthState().user?.uid;
  if (!uid) return;
  localStorage.setItem(guestProgressOfferKey(uid), 'kept');
  renderGuestProgressOffer();
}

async function updateFirstDrillHint(): Promise<void> {
  const hint = document.getElementById('first-drill-hint');
  if (!hint) return;

  const requested = new URLSearchParams(window.location.search).get('drill');
  if (requested) {
    hint.classList.add('hidden');
    return;
  }

  const sessions = await getAllSessions();
  const notationSessions = await getAllNotationSessions();
  hint.classList.toggle('hidden', sessions.length > 0 || notationSessions.length > 0);
}

function updateStatsRegistrationPrompt(sessionCount: number, notationSessionCount: number): void {
  const container = document.getElementById('stats-registration-prompt-container');
  if (!container) return;

  if (!getAuthState().isAuthenticated && (sessionCount > 0 || notationSessionCount > 0)) {
    renderRegistrationPrompt('stats-registration-prompt-container');
    return;
  }
  container.classList.add('hidden');
}

/** Lessons link to /drill?drill=<type>&lesson=<n> to open the matching drill */
function selectDrillFromUrl(): void {
  const requested = new URLSearchParams(window.location.search).get('drill') as DrillType | null;
  if (!requested || !getDrillConfig(requested)) return;
  (document.getElementById('drill-select') as HTMLSelectElement).value = requested;
  handleDrillChange();
  const lessonNumber = getActiveLessonNumber();
  if (lessonNumber) {
    trackEvent('lesson_drill_start', { lesson: lessonNumber, drill_type: requested });
  }
}

/**
 * Start drill from drill card
 */
function startDrillFromCard(drillType: DrillType): void {
  const config = getDrillConfig(drillType);
  if (!config) return;
  
  // Navigate to drill page
  router.navigate('/drill');
  
  // Pre-select the drill
  setTimeout(() => {
    const drillSelect = document.getElementById('drill-select') as HTMLSelectElement;
    if (drillSelect) {
      drillSelect.value = drillType;
      updateDrillDescription(config);
    }
  }, 100);
}

/**
 * Handle registration signup from dashboard
 */
async function handleRegistrationSignup(): Promise<void> {
  try {
    const { showAuthModal } = await import('./ui/auth-ui.js');
    showAuthModal('login');
  } catch (error) {
    console.error('Failed to open auth modal:', error);
    showNotification('Failed to open sign in. Please try again.', 'error');
  }
}

function handleDrillChange(): void {
  const select = document.getElementById('drill-select') as HTMLSelectElement;
  const setupValidation = document.getElementById('setup-validation');
  setupValidation?.classList.add('hidden');
  if (setupValidation) setupValidation.textContent = '';
  if (!select || !select.value) {
    clearPairCountWarning();
    return;
  }
  
  const drillType = select.value as DrillType;
  const config = getDrillConfig(drillType);
  
  if (config) {
    updateDrillDescription(config);
    const recallNote = document.getElementById('drill-recall-note');
    const needsRecall = drillType === DrillType.FLASH_PAIRS
      || drillType === DrillType.EDGE_MEMORIZATION
      || drillType === DrillType.CORNER_MEMORIZATION;
    recallNote?.classList.toggle('hidden', !needsRecall);
    clearPairCountWarning();
    // Track drill selection
    trackEvent('drill_selected', {
      drill_type: drillType,
      drill_name: formatDrillName(config.type)
    });
  }
}

function handlePairCountChange(): void {
  const select = document.getElementById('drill-select') as HTMLSelectElement;
  const input = document.getElementById('pair-count') as HTMLInputElement;
  
  if (!select?.value || !input) return;
  
  const drillType = select.value as DrillType;
  const count = parseInt(input.value, 10);
  
  const validation = validatePairCount(count, drillType);
  
  if (!validation.valid) {
    showPairCountWarning(`Invalid ${isSmartCubeDrill(drillType) ? 'letter' : 'pair'} count (must be between 1 and 50)`);
  } else if (validation.warning) {
    showPairCountWarning(validation.warning);
  } else {
    clearPairCountWarning();
  }
}

async function handleStartSession(): Promise<void> {
  const select = document.getElementById('drill-select') as HTMLSelectElement;
  const input = document.getElementById('pair-count') as HTMLInputElement;
  
  const setupValidation = document.getElementById('setup-validation');
  if (!select?.value) {
    if (setupValidation) {
      setupValidation.textContent = 'Select a drill before starting a session.';
      setupValidation.classList.remove('hidden');
    }
    select?.focus();
    return;
  }
  if (setupValidation) {
    setupValidation.textContent = '';
    setupValidation.classList.add('hidden');
  }
  
  const drillType = select.value as DrillType;
  
  // Check if it's a notation drill
  if (drillType === DrillType.EDGE_NOTATION_DRILL || drillType === DrillType.CORNER_NOTATION_DRILL) {
    await handleStartNotationSession(drillType);
    return;
  }
  
  // Check if it's a tracing drill
  if (drillType === DrillType.CORNER_TRACING_DRILL || drillType === DrillType.EDGE_TRACING_DRILL) {
    await handleStartTracingSession(drillType);
    return;
  }
  
  // Check if it's a color memorization drill
  if (drillType === DrillType.EDGE_MEMORIZATION || drillType === DrillType.CORNER_MEMORIZATION) {
    await handleStartColorMemorizationSession(drillType);
    return;
  }
  
  // Check if it's a smart cube drill
  if (isSmartCubeDrill(drillType)) {
    handleStartSmartCubeDrill(drillType, parseInt(input.value, 10));
    return;
  }
  
  const pairCount = parseInt(input.value, 10);
  
  const validation = validatePairCount(pairCount, drillType);
  if (!validation.valid) {
    showNotification('Invalid pair count', 'error');
    return;
  }
  
  try {
    const session = await createSession(drillType, pairCount);
    currentPairIndex = 0;
    furthestPairIndex = 0;
    currentTimer = 0; // Reset timer when starting new session
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      pair_count: pairCount,
      session_id: session.id
    });
    
    lastStartedDrill = drillType;
    sessionSaved = false;
    allowEmptyRecall = false;
    const instruction = document.getElementById('session-instruction');
    if (instruction) {
      instruction.textContent = 'Picture each pair. At the end you will type them from memory.';
    }
    showScreen('session-screen');
    displayCurrentPair();
    
    // Set keyboard callbacks for session
    setKeyboardCallbacks({
      space: handleNextPair,
      arrowLeft: handlePreviousPair,
      arrowRight: handleNextPair,
      escape: handleCancelSession
    });
  } catch (error) {
    console.error('Error creating session:', error);
    showNotification('Error starting session', 'error');
  }
}

function displayCurrentPair(): void {
  const session = getActiveSession();
  if (!session) return;
  
  const currentPair = session.pairs[currentPairIndex];
  if (currentPair) {
    renderSessionScreen(currentPair.pair, currentPairIndex, session.pairCount);
    
    // Timer management: timer only starts when advancing to new furthest pair
    // Start timer if at furthest pair and timer not yet started (initial case)
    if (currentPairIndex === furthestPairIndex && currentTimer === 0) {
      currentTimer = startTimer();
    }
    // Don't restart timer when returning to furthest pair or viewing previous pairs
    
    // Update Previous button state
    updatePreviousButtonState();
  }
}

function handlePreviousPair(): void {
  const session = getActiveSession();
  if (!session) return;
  
  // Don't go before first pair
  if (currentPairIndex === 0) return;
  
  // Decrement index (timer keeps running for furthest pair)
  currentPairIndex--;
  
  // Update display (doesn't affect timer)
  displayCurrentPair();
}

function updatePreviousButtonState(): void {
  const prevBtn = document.getElementById('prev-btn') as HTMLButtonElement;
  if (prevBtn) {
    prevBtn.disabled = currentPairIndex === 0;
  }
}

function handleNextPair(): void {
  const session = getActiveSession();
  if (!session) return;
  
  // If at furthest pair, stop timer and record timing
  if (currentPairIndex === furthestPairIndex) {
    const timing = stopTimer(currentTimer);
    recordPairTiming(timing);
  }
  
  currentPairIndex++;
  
  // If moving to a new furthest pair, update furthestPairIndex and start new timer
  if (currentPairIndex > furthestPairIndex) {
    furthestPairIndex = currentPairIndex;
    currentTimer = startTimer();
  }
  
  if (currentPairIndex < session.pairCount) {
    // More pairs to go
    displayCurrentPair();
  } else {
    // Session complete, show rating screen
    const metric = getQualityMetric(session.drillType);
    renderRatingScreen(metric, session.pairCount, session.drillType);
    showScreen('rating-screen');
    
    // Set keyboard callbacks for rating screen
    setKeyboardCallbacks({
      enter: () => {
        void saveCurrentRatingSession();
      },
      escape: handleDiscardSession,
      numbers: handleQuickRating
    });
  }
}

function handleQuickRating(num: number): void {
  const session = getActiveSession();
  if (!session) return;
  
  const metric = getQualityMetric(session.drillType);
  
  if (validateQualityRating(num, metric)) {
    const radios = document.querySelectorAll('input[name="quality"]');
    radios.forEach((radio: Element) => {
      const input = radio as HTMLInputElement;
      if (input.value === num.toString()) {
        input.checked = true;
      }
    });
  }
}

async function saveCurrentRatingSession(): Promise<void> {
  if (getActiveColorMemorizationSession()) {
    await handleSaveColorMemorizationSession();
    return;
  }
  await handleSaveSession();
}

function showSaveRecovery(kind: 'session' | 'notation'): void {
  const retryId = kind === 'session' ? 'retry-save-btn' : 'retry-save-notation-btn';
  let retry = document.getElementById(retryId) as HTMLButtonElement | null;
  if (!retry) {
    retry = document.createElement('button');
    retry.id = retryId;
    retry.type = 'button';
    retry.className = 'btn btn-primary';
    retry.textContent = 'Retry save';
    const host = kind === 'session'
      ? document.getElementById('save-btn')?.parentElement
      : document.getElementById('save-notation-btn')?.parentElement;
    host?.appendChild(retry);
    retry.addEventListener('click', () => {
      retry?.setAttribute('disabled', 'true');
      if (kind === 'session') void persistGradedSession().then(async session => {
        const rankMessage = await rankMessageAfterSave(() => getSessionRank(session));
        showSavedSessionResult(`Session saved. ${rankMessage}`);
        retry?.remove();
      }).catch(() => {
        retry?.removeAttribute('disabled');
        showNotification('Save still failed. Your result is still on screen.', 'error');
      });
      else void handleSaveNotation().finally(() => retry?.removeAttribute('disabled'));
    });
  }
  showNotification('Could not save. Your result is still on screen — retry when you are online.', 'error');
}

function showSavedSessionResult(message: string): void {
  sessionSaved = true;
  document.getElementById('save-btn')?.classList.add('hidden');
  document.getElementById('discard-btn')?.classList.add('hidden');
  document.getElementById('empty-recall-btn')?.classList.add('hidden');
  document.getElementById('session-result-actions')?.classList.remove('hidden');
  showNotification(message, 'success');
  clearKeyboardCallbacks();
}

function practiceAgain(): void {
  const lessonNumber = getActiveLessonNumber();
  const drill = lastStartedDrill;
  if (drill && lessonNumber) {
    window.location.href = `/drill?drill=${drill}&lesson=${lessonNumber}`;
    return;
  }
  if (drill) {
    window.location.href = `/drill?drill=${drill}`;
    return;
  }
  router.navigate('/drill');
}

async function handleSaveSession(): Promise<void> {
  if (sessionSaved) return;
  const session = getActiveSession();
  if (!session) return;
  
  const recallTextInput = document.getElementById('recall-text-input') as HTMLTextAreaElement;
  const notesInput = document.getElementById('notes-input') as HTMLTextAreaElement;
  const qualityRadios = document.querySelectorAll('input[name="quality"]:checked');
  
  if (qualityRadios.length === 0) {
    showNotification('Please select a quality rating', 'error');
    return;
  }
  
  const userRecall = recallTextInput.value.trim();
  
  if (!userRecall && !allowEmptyRecall) {
    showNotification('Please enter your recalled pairs, or choose I don\'t remember any', 'error');
    return;
  }
  
  const quality = parseInt((qualityRadios[0] as HTMLInputElement).value, 10);
  const notes = notesInput.value.trim();
  
  const metric = getQualityMetric(session.drillType);
  if (!validateQualityRating(quality, metric)) {
    showNotification('Invalid quality rating', 'error');
    return;
  }
  
  const saveBtn = document.getElementById('save-btn') as HTMLButtonElement | null;
  if (saveBtn) saveBtn.disabled = true;
  const completedSession = gradeSession(userRecall, quality, notes || undefined);
  trackTrainingSessionComplete(completedSession.drillType, {
    pair_count: completedSession.pairCount,
    accuracy: completedSession.recallValidation?.accuracy || 0,
    quality_rating: quality,
    total_time: completedSession.totalTime,
    session_id: completedSession.id
  }, getAuthState().isAuthenticated);
  if (completedSession.recallValidation) {
    renderRecallFeedback(completedSession.recallValidation);
  }
  try {
    await persistGradedSession();
    const rankMessage = await rankMessageAfterSave(() => getSessionRank(completedSession));
    showSavedSessionResult(`Session saved. ${rankMessage}`);
  } catch (error) {
    console.error('Error saving session:', error);
    if (saveBtn) saveBtn.disabled = false;
    showSaveRecovery('session');
  }
}

function handleDiscardSession(): void {
  if (confirm('Are you sure you want to discard this session?')) {
    cancelSession();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function handleCancelSession(): void {
  if (confirm('Are you sure you want to cancel this session?')) {
    const session = getActiveSession();
    const drillType = session?.drillType || 'unknown';
    
    cancelSession();
    
    // Track training session cancellation
    trackEvent('training_session_cancel', {
      drill_type: drillType,
      pair_count: session?.pairCount || 0
    });
    
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

async function handleExportCSV(): Promise<void> {
  const sessions = await getAllSessions();
  
  if (sessions.length === 0) {
    showNotification('No sessions to export', 'error');
    return;
  }
  
  try {
    const csv = generateCSV(sessions);
    const date = new Date().toISOString().split('T')[0];
    const filename = `bld_training_log_${date}.csv`;
    
    // Track data export
    trackEvent('data_export', {
      session_count: sessions.length,
      export_format: 'csv'
    });
    downloadCSV(csv, filename);
    showNotification('CSV exported successfully!', 'success');
  } catch (error) {
    console.error('Error exporting CSV:', error);
    showNotification('Error exporting CSV', 'error');
  }
}

function handleClearAll(): void {
  if (confirm('Are you sure you want to clear all session data? This cannot be undone.')) {
    if (confirm('Really clear ALL data? This is permanent!')) {
      clearAllSessions();
      renderDashboard([], []);
      showNotification('All data cleared', 'success');
    }
  }
}

// Notation Training Handlers
async function handleStartNotationSession(
  drillType: DrillType.EDGE_NOTATION_DRILL | DrillType.CORNER_NOTATION_DRILL,
  options: { pieces?: (EdgePiece | CornerPiece)[]; persist?: boolean } = {}
): Promise<void> {
  try {
    lastStartedDrill = drillType;
    notationLessonFirstAnswer = false;
    if (!options.pieces) lastNotationWasShort = Boolean(notationCountFromUrl());
    const count = options.pieces ? undefined : notationCountFromUrl();
    const session = await createNotationSession(drillType, {
      count,
      pieces: options.pieces,
      persist: options.persist
    });
    currentPieceIndex = 0;
    isNotationSubmitting = false;
    clearNotationAdvanceTimeout();
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      session_type: 'notation',
      session_id: session.id
    });
    
    showScreen('notation-screen');
    
    // Ensure screen is visible before rendering
    // Use requestAnimationFrame to ensure DOM is ready
    requestAnimationFrame(() => {
      displayCurrentPiece();
    });
    
    // Set keyboard callbacks
    setKeyboardCallbacks({
      escape: handleCancelNotation
    });
  } catch (error) {
    console.error('Error creating notation session:', error);
    showNotification('Error starting notation session', 'error');
  }
}

async function handleStartTracingSession(drillType: DrillType.CORNER_TRACING_DRILL | DrillType.EDGE_TRACING_DRILL): Promise<void> {
  lastStartedDrill = drillType;
  try {
    // Initialize tracing renderer if not already done
    if (!tracingRenderer) {
      tracingRenderer = new TracingRenderer();
    }
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      session_type: 'tracing'
    });
    
    // Render the tracing screen
    tracingRenderer.renderTracingScreen(drillType);
    showScreen('tracing-screen');
    
    // Set keyboard callbacks
    setKeyboardCallbacks({
      escape: handleCancelTracing
    });
  } catch (error) {
    console.error('Error starting tracing session:', error);
    showNotification('Error starting tracing session', 'error');
  }
}

function handleCancelTracing(): void {
  // Clear tracing renderer state
  tracingRenderer = null;
  
  // Clear keyboard callbacks
  clearKeyboardCallbacks();
  
  // Go back to drill page
  router.navigate('/drill');
}

// Smart Cube Handlers
function handleStartSmartCubeDrill(
  drillType: DrillType.LETTER_EXECUTION | DrillType.BLIND_SEQUENCE,
  letterCount: number
): void {
  if (!validatePairCount(letterCount, drillType).valid) {
    showNotification('Invalid letter count', 'error');
    return;
  }
  lastStartedDrill = drillType;
  showScreen('smart-cube-screen');
  startSmartCubeDrill({ drillType, letterCount, onExit: () => router.navigate('/drill') });
}

// Color Memorization Handlers
async function handleStartColorMemorizationSession(drillType: DrillType.EDGE_MEMORIZATION | DrillType.CORNER_MEMORIZATION): Promise<void> {
  const input = document.getElementById('pair-count') as HTMLInputElement;
  const pieceCount = parseInt(input.value, 10) || 12;
  
  try {
    const session = await createColorMemorizationSession(drillType, pieceCount);
    currentColorMemorizationPieceIndex = 0;
    currentColorMemorizationTimer = 0;
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      session_type: 'color_memorization',
      piece_count: pieceCount,
      session_id: session.id
    });
    
    lastStartedDrill = drillType;
    sessionSaved = false;
    allowEmptyRecall = false;
    showScreen('session-screen');
    displayCurrentColorMemorizationPiece();
    
    // Set keyboard callbacks for session
    setKeyboardCallbacks({
      space: handleNextColorMemorizationPiece,
      arrowLeft: handlePreviousColorMemorizationPiece,
      arrowRight: handleNextColorMemorizationPiece,
      escape: handleCancelColorMemorizationSession
    });
  } catch (error) {
    console.error('Error creating color memorization session:', error);
    showNotification('Error starting color memorization session', 'error');
  }
}

function displayCurrentColorMemorizationPiece(): void {
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  const currentPiece = session.pieces[currentColorMemorizationPieceIndex];
  if (!currentPiece) return;
  
  renderColorMemorizationSessionScreen(
    currentPiece,
    currentColorMemorizationPieceIndex,
    session.pieceCount,
    session.drillType
  );
  
  // Timer management: timer only starts when advancing to new piece
  if (currentColorMemorizationPieceIndex === 0 && currentColorMemorizationTimer === 0) {
    currentColorMemorizationTimer = startTimer();
  }
  
  // Attach event listeners
  attachColorMemorizationEventListeners();
  
  // Update Previous button state
  updateColorMemorizationPreviousButtonState();
}

function attachColorMemorizationEventListeners(): void {
  const prevBtn = document.getElementById('prev-btn');
  const nextBtn = document.getElementById('next-btn');
  const cancelBtn = document.getElementById('cancel-btn');
  
  if (prevBtn) {
    prevBtn.replaceWith(prevBtn.cloneNode(true)); // Remove old listeners
    document.getElementById('prev-btn')?.addEventListener('click', handlePreviousColorMemorizationPiece);
  }
  
  if (nextBtn) {
    nextBtn.replaceWith(nextBtn.cloneNode(true)); // Remove old listeners
    document.getElementById('next-btn')?.addEventListener('click', handleNextColorMemorizationPiece);
  }
  
  if (cancelBtn) {
    cancelBtn.replaceWith(cancelBtn.cloneNode(true)); // Remove old listeners
    document.getElementById('cancel-btn')?.addEventListener('click', handleCancelColorMemorizationSession);
  }
}

function updateColorMemorizationPreviousButtonState(): void {
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  const prevBtn = document.getElementById('prev-btn') as HTMLButtonElement;
  if (prevBtn) {
    prevBtn.disabled = currentColorMemorizationPieceIndex === 0;
  }
}

function handlePreviousColorMemorizationPiece(): void {
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  if (currentColorMemorizationPieceIndex === 0) return;
  
  currentColorMemorizationPieceIndex--;
  displayCurrentColorMemorizationPiece();
  
  // Update button state after navigation
  updateColorMemorizationPreviousButtonState();
}

function handleNextColorMemorizationPiece(): void {
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  // If at current piece, stop timer and record timing
  if (currentColorMemorizationTimer > 0) {
    const timing = stopTimer(currentColorMemorizationTimer);
    recordPieceTiming(timing);
  }
  
  currentColorMemorizationPieceIndex++;
  
  if (currentColorMemorizationPieceIndex < session.pieceCount) {
    // More pieces to go - start new timer
    currentColorMemorizationTimer = startTimer();
    displayCurrentColorMemorizationPiece();
  } else {
    // Session complete, show rating screen
    const metric = getQualityMetric(session.drillType);
    renderColorMemorizationRatingScreen(session, metric);
    showScreen('rating-screen');
    
    // Set keyboard callbacks for rating screen
    setKeyboardCallbacks({
      enter: handleSaveColorMemorizationSession,
      escape: handleDiscardColorMemorizationSession,
      numbers: handleQuickColorMemorizationRating
    });
    
    // Attach event listeners for rating screen buttons
    attachColorMemorizationRatingEventListeners();
  }
}

function attachColorMemorizationRatingEventListeners(): void {
  const saveBtn = document.getElementById('save-btn');
  const discardBtn = document.getElementById('discard-btn');
  
  if (saveBtn) {
    saveBtn.replaceWith(saveBtn.cloneNode(true)); // Remove old listeners
    document.getElementById('save-btn')?.addEventListener('click', handleSaveColorMemorizationSession);
  }
  
  if (discardBtn) {
    discardBtn.replaceWith(discardBtn.cloneNode(true)); // Remove old listeners
    document.getElementById('discard-btn')?.addEventListener('click', handleDiscardColorMemorizationSession);
  }
}

function handleQuickColorMemorizationRating(num: number): void {
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  const metric = getQualityMetric(session.drillType);
  
  if (validateQualityRating(num, metric)) {
    const radios = document.querySelectorAll('input[name="quality"]');
    radios.forEach((radio: Element) => {
      const input = radio as HTMLInputElement;
      if (input.value === num.toString()) {
        input.checked = true;
      }
    });
  }
}

async function handleSaveColorMemorizationSession(): Promise<void> {
  if (sessionSaved) return;
  const session = getActiveColorMemorizationSession();
  if (!session) return;
  
  const recallTextInput = document.getElementById('recall-text-input') as HTMLTextAreaElement;
  const notesInput = document.getElementById('notes-input') as HTMLTextAreaElement;
  const qualityRadios = document.querySelectorAll('input[name="quality"]:checked');
  
  if (qualityRadios.length === 0) {
    showNotification('Please select a quality rating', 'error');
    return;
  }
  
  const userRecall = recallTextInput.value.trim();
  
  if (!userRecall && !allowEmptyRecall) {
    showNotification('Please enter your recalled letters, or choose I don\'t remember any', 'error');
    return;
  }
  
  const quality = parseInt((qualityRadios[0] as HTMLInputElement).value, 10);
  const notes = notesInput.value.trim();
  
  const metric = getQualityMetric(session.drillType);
  if (!validateQualityRating(quality, metric)) {
    showNotification('Invalid quality rating', 'error');
    return;
  }
  
  const completedSession = gradeColorMemorizationSession(userRecall, quality, notes || undefined);
  trackTrainingSessionComplete(completedSession.drillType, {
    session_type: 'color_memorization',
    accuracy: completedSession.recallValidation?.accuracy || 0,
    quality_rating: quality,
    total_time: completedSession.totalTime,
    piece_count: completedSession.pieceCount,
    session_id: completedSession.id
  }, getAuthState().isAuthenticated);
  if (completedSession.recallValidation) {
    renderRecallFeedback(completedSession.recallValidation);
  }
  try {
    await persistColorMemorizationSession();
    const rankMessage = await rankMessageAfterSave(() => getSessionRank(completedSession as any));
    showSavedSessionResult(`Session saved. ${rankMessage}`);
  } catch (error) {
    console.error('Error saving color memorization session:', error);
    showSaveRecovery('session');
  }
}

function handleDiscardColorMemorizationSession(): void {
  if (confirm('Are you sure you want to discard this session?')) {
    cancelColorMemorizationSession();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function handleCancelColorMemorizationSession(): void {
  if (confirm('Are you sure you want to cancel this session?')) {
    cancelColorMemorizationSession();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function displayCurrentPiece(): void {
  const session = getActiveNotationSession();
  if (!session) return;
  
  const piece = getCurrentPiece(currentPieceIndex);
  if (!piece) return;
  
  // Update counter
  const counter = document.getElementById('notation-counter');
  if (counter) {
    counter.textContent = `Piece ${currentPieceIndex + 1} of ${session.totalPieces}`;
  }
  
  // Render color squares
  if (session.drillType === DrillType.EDGE_NOTATION_DRILL) {
    renderEdgeSquares((piece as EdgePiece).colors);
  } else {
    renderCornerSquares((piece as CornerPiece).colors);
  }
  
  isNotationSubmitting = false;

  const prompt = document.getElementById('notation-prompt');
  const stickerHint = document.getElementById('notation-sticker-hint');
  if (session.drillType === DrillType.EDGE_NOTATION_DRILL) {
    const colors = (piece as EdgePiece).colors;
    if (prompt) prompt.textContent = `Type the Speffz letter for the highlighted ${colors[0]} sticker`;
    if (stickerHint) {
      stickerHint.textContent = `This edge has ${colors[0]} and ${colors[1]}. Name the ${colors[0]} sticker, shown with the thicker border.`;
    }
  } else {
    const colors = (piece as CornerPiece).colors;
    if (prompt) prompt.textContent = `Type the Speffz letter for the highlighted ${colors[0]} sticker`;
    if (stickerHint) {
      stickerHint.textContent = `This corner has ${colors[0]}, ${colors[1]}, and ${colors[2]}. Name the ${colors[0]} sticker, shown with the thicker border.`;
    }
  }

  // Clear input and focus
  const input = document.getElementById('notation-input') as HTMLInputElement;
  if (input) {
    input.value = '';
    input.readOnly = false;
    input.focus();
  }
  
  // Hide feedback
  const feedback = document.getElementById('notation-feedback');
  if (feedback) {
    feedback.classList.add('hidden');
  }
  
  const timerEl = document.getElementById('notation-timer');
  const untimed = !notationSessionIsTimed();
  timerEl?.classList.toggle('hidden', untimed);

  // Start timer
  currentNotationTimer = startTimer();
  
  // Start visual timer update
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (!untimed) {
    timerInterval = window.setInterval(updateTimerDisplay, 100);
  }
}

function updateTimerDisplay(): void {
  const now = Date.now();
  const elapsed = (now - currentNotationTimer) / 1000;
  const timerEl = document.getElementById('notation-timer');
  if (timerEl) {
    timerEl.textContent = `${elapsed.toFixed(1)}s`;
  }
}

function clearNotationAdvanceTimeout(): void {
  if (notationAdvanceTimeout !== null) {
    clearTimeout(notationAdvanceTimeout);
    notationAdvanceTimeout = null;
  }
}

async function handleNotationSubmit(): Promise<void> {
  if (isNotationSubmitting) return;

  const session = getActiveNotationSession();
  if (!session) return;
  
  const piece = getCurrentPiece(currentPieceIndex);
  if (!piece) return;
  
  const input = document.getElementById('notation-input') as HTMLInputElement;
  const userAnswer = input?.value.trim() || '';
  if (!userAnswer) return;

  isNotationSubmitting = true;
  if (input) input.readOnly = true;
  
  // Stop timer
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  const elapsed = stopTimer(currentNotationTimer);
  
  // Validate answer
  let validation;
  try {
    if (session.drillType === DrillType.EDGE_NOTATION_DRILL) {
      validation = await validateEdgeAnswer((piece as EdgePiece).colors, userAnswer);
    } else {
      validation = await validateCornerAnswer((piece as CornerPiece).colors, userAnswer);
    }
  } catch (error) {
    console.error('Error validating answer:', error);
    showNotification('Error validating answer', 'error');
    isNotationSubmitting = false;
    if (input) input.readOnly = false;
    return;
  }
  
  // Create attempt
  const attempt: NotationAttempt = {
    pieceColors: [...piece.colors],
    correctAnswer: validation.correctAnswer,
    userAnswer,
    isCorrect: validation.isCorrect,
    timeSeconds: elapsed
  };
  
  // Record attempt
  recordAttempt(attempt);
  const lessonNumber = getActiveLessonNumber();
  if (lessonNumber && !notationLessonFirstAnswer) {
    notationLessonFirstAnswer = true;
    trackEvent('lesson_drill_first_answer', { lesson: lessonNumber, drill_type: session.drillType });
  }
  
  // Show feedback
  const feedback = document.getElementById('notation-feedback');
  if (feedback) {
    feedback.classList.remove('hidden', 'correct', 'incorrect');
    feedback.classList.add(validation.isCorrect ? 'correct' : 'incorrect');
    
    const shownAnswer = validation.correctAnswer.toUpperCase();
    const shownGuess = userAnswer.toUpperCase();
    if (validation.isCorrect) {
      feedback.innerHTML = `✓ Correct: <strong>${shownAnswer}</strong> (${elapsed.toFixed(2)}s)`;
    } else {
      feedback.innerHTML = `✗ Incorrect<br>Your answer: <strong>${shownGuess}</strong><br>Correct: <strong>${shownAnswer}</strong> (${elapsed.toFixed(2)}s)`;
    }
  }
  
  // Wait 1 second, then show next piece or results
  clearNotationAdvanceTimeout();
  notationAdvanceTimeout = window.setTimeout(() => {
    notationAdvanceTimeout = null;
    currentPieceIndex++;
    
    if (currentPieceIndex < session.totalPieces) {
      displayCurrentPiece();
    } else {
      showNotationResults();
    }
  }, 1000);
}

function notationCountFromUrl(): number | undefined {
  const count = Number(new URLSearchParams(window.location.search).get('count'));
  return Number.isInteger(count) && count > 0 && count < 24 ? count : undefined;
}

function missedNotationPieces(session: NotationSessionData, pieces: (EdgePiece | CornerPiece)[]): (EdgePiece | CornerPiece)[] {
  return session.attempts.flatMap((attempt, index) => attempt.isCorrect ? [] : [pieces[index]]).filter(Boolean);
}

function paintEdgeSquares(containerId: string, colors: [string, string], askedIndex: number): void {
  const container = document.getElementById(containerId);
  if (!container) return;
  const palette: Record<string, string> = {
    white: '#FFFFFF', yellow: '#FFD700', red: '#E53935', orange: '#FF6F00', green: '#43A047', blue: '#1E88E5'
  };
  container.innerHTML = '';
  colors.forEach((color, index) => {
    const square = document.createElement('div');
    square.style.width = '72px';
    square.style.height = '72px';
    square.style.borderRadius = '4px';
    square.style.backgroundColor = palette[color.toLowerCase()] || '#CCC';
    square.style.border = index === askedIndex ? '4px solid #3b82f6' : '2px solid #333';
    square.dataset.side = index === 0 ? 'first' : 'second';
    container.appendChild(square);
  });
}

function renderNotationRecommendation(session: NotationSessionData): void {
  if (session.drillType !== DrillType.EDGE_NOTATION_DRILL && session.drillType !== DrillType.CORNER_NOTATION_DRILL) return;
  lastNotationRecommendation = recommendNextAction(session.correctCount, session.totalPieces, session.drillType);
  const panel = document.getElementById('notation-recommendation');
  const text = document.getElementById('notation-recommendation-text');
  const primary = document.getElementById('notation-primary-action');
  if (text) text.textContent = lastNotationRecommendation.detail;
  if (primary) primary.textContent = lastNotationRecommendation.label;
  panel?.classList.remove('hidden');
  document.getElementById('notation-review-panel')?.classList.add('hidden');
  trackEvent('notation_recommendation', {
    action: lastNotationRecommendation.action,
    accuracy: lastNotationRecommendation.accuracy,
    correct_count: session.correctCount,
    total_pieces: session.totalPieces,
    drill_type: session.drillType
  });
}

async function handlePrimaryRecommendation(): Promise<void> {
  const action = lastNotationRecommendation?.action;
  switch (action) {
    case 'review':
      await startEdgeReview();
      return;
    case 'retry':
      await retryNotationMistakes();
      return;
    case 'continue':
      document.getElementById('notation-continue-btn')?.click();
      return;
    case undefined:
      return;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

async function startEdgeReview(): Promise<void> {
  const missed = lastNotationMistakes.find((piece): piece is EdgePiece => piece.colors.length === 2);
  if (!missed) {
    await retryNotationMistakes();
    return;
  }
  reviewEdge = missed;
  const edges = await loadEdgePieces();
  transferEdge = pickTransferEdge(edges, missed.colors) ?? null;
  paintEdgeSquares('notation-review-squares', missed.colors, 0);
  const prompt = document.getElementById('notation-review-prompt');
  const side = document.getElementById('notation-review-side');
  if (prompt) {
    prompt.textContent = `The ${missed.colors[0]} and ${missed.colors[1]} stickers belong to the same piece. Which side are you naming?`;
  }
  if (side) side.textContent = `You are naming the ${missed.colors[0]} side.`;
  document.getElementById('notation-review-answer')?.classList.add('hidden');
  document.getElementById('notation-transfer')?.classList.add('hidden');
  document.getElementById('notation-review-reveal')?.classList.remove('hidden');
  document.getElementById('notation-review-panel')?.classList.remove('hidden');
}

async function revealReviewLetter(): Promise<void> {
  if (!reviewEdge) return;
  const edges = await loadEdgePieces();
  const match = edges.find(edge => edge.colors[0] === reviewEdge?.colors[0] && edge.colors[1] === reviewEdge?.colors[1]);
  const answer = document.getElementById('notation-review-answer');
  if (answer) {
    answer.textContent = `The ${reviewEdge.colors[0]} side is ${match?.notation ?? reviewEdge.notation}. The other sticker is a different letter.`;
    answer.classList.remove('hidden');
  }
  document.getElementById('notation-review-reveal')?.classList.add('hidden');
  if (transferEdge) {
    paintEdgeSquares('notation-transfer-squares', transferEdge.colors, 0);
    const prompt = document.getElementById('notation-transfer-prompt');
    if (prompt) {
      prompt.textContent = `Now name a different edge. You are naming the ${transferEdge.colors[0]} side. This question is not saved.`;
    }
    document.getElementById('notation-transfer')?.classList.remove('hidden');
  }
}

function checkTransferAnswer(): void {
  if (!transferEdge) return;
  const input = document.getElementById('notation-transfer-input') as HTMLInputElement | null;
  const result = document.getElementById('notation-transfer-result');
  const given = input?.value.trim().toLowerCase() ?? '';
  const correct = given === transferEdge.notation.toLowerCase();
  if (result) {
    result.textContent = correct
      ? 'Correct. That edge was not the one you just reviewed.'
      : `Not quite. The ${transferEdge.colors[0]} side is ${transferEdge.notation}.`;
    result.classList.remove('hidden');
  }
  trackEvent('notation_transfer_answer', { correct, asked_side: transferEdge.colors[0] });
}

function showNotationLessonActions(session: NotationSessionData): void {
  const actions = document.getElementById('notation-lesson-actions');
  const lessonNumber = getActiveLessonNumber();
  const lesson = lessonNumber ? getLesson(lessonNumber) : undefined;
  if (!actions || !lesson) {
    actions?.classList.add('hidden');
    return;
  }

  const continueBtn = document.getElementById('notation-continue-btn') as HTMLAnchorElement | null;
  const backBtn = document.getElementById('notation-back-lesson-btn') as HTMLAnchorElement | null;
  const retryBtn = document.getElementById('notation-retry-btn');
  const reviewLink = document.getElementById('notation-review-link') as HTMLAnchorElement | null;
  const countQuery = lastNotationWasShort ? '&count=5' : '';
  if (continueBtn) {
    if (session.drillType === DrillType.EDGE_NOTATION_DRILL) {
      continueBtn.href = `/drill?drill=CORNER_NOTATION_DRILL&lesson=${lesson.number}${countQuery}`;
      continueBtn.textContent = 'Continue to corner notation';
    } else {
      const next = getNextLesson(lesson.number);
      continueBtn.href = next?.href ?? '/tutorials';
      continueBtn.textContent = next ? 'Next lesson' : 'Finish course';
    }
  }
  if (backBtn) backBtn.href = lesson.href;
  if (reviewLink) {
    reviewLink.href = lesson.href;
    reviewLink.classList.toggle('hidden', session.drillType !== DrillType.EDGE_NOTATION_DRILL);
  }
  retryBtn?.classList.toggle('hidden', lastNotationMistakes.length === 0);
  renderNotationRecommendation(session);
  actions.classList.remove('hidden');
}

function showNotationResults(): void {
  const session = getActiveNotationSession();
  if (!session) return;

  isNotationSubmitting = false;
  clearNotationAdvanceTimeout();
  
  // Stop any running timer
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  // Calculate metrics before showing results (without saving yet)
  const totalAttempts = session.attempts.length;
  if (totalAttempts > 0) {
    session.accuracy = (session.correctCount / session.totalPieces) * 100;
    const totalTime = session.attempts.reduce((sum, attempt) => sum + attempt.timeSeconds, 0);
    session.averageTime = totalTime / totalAttempts;
  }

  lastNotationMistakes = missedNotationPieces(session, getActivePieces());
  lastNotationWasShort = Boolean(notationCountFromUrl()) || lastNotationWasShort;
  
  renderNotationResults(session);
  trackTrainingSessionComplete(session.drillType, {
    session_type: 'notation',
    accuracy: session.accuracy || 0,
    total_pieces: session.totalPieces,
    correct_count: session.correctCount,
    session_id: session.id
  }, getAuthState().isAuthenticated);
  document.getElementById('notation-registration-prompt-container')?.classList.add('hidden');
  document.getElementById('notation-recommendation')?.classList.add('hidden');
  document.getElementById('notation-review-panel')?.classList.add('hidden');
  showScreen('notation-results-screen');

  const saveBtn = document.getElementById('save-notation-btn');
  const discardBtn = document.getElementById('discard-notation-btn');
  const milestone = document.getElementById('notation-short-milestone');
  const unsaved = !notationSessionPersists();
  milestone?.classList.toggle('hidden', !(lastNotationWasShort && session.totalPieces === 5));
  if (unsaved) {
    saveBtn?.classList.add('hidden');
    discardBtn?.classList.add('hidden');
    showNotationLessonActions(session);
    if (!getActiveLessonNumber()) {
      document.getElementById('notation-lesson-actions')?.classList.add('hidden');
      discardBtn?.classList.remove('hidden');
    }
  } else {
    saveBtn?.classList.remove('hidden');
    discardBtn?.classList.remove('hidden');
    document.getElementById('notation-lesson-actions')?.classList.add('hidden');
    document.getElementById('notation-recommendation')?.classList.add('hidden');
    document.getElementById('notation-review-panel')?.classList.add('hidden');
  }
  
  // Clear keyboard callbacks
  clearKeyboardCallbacks();
}

async function handleSaveNotation(): Promise<void> {
  const notesInput = document.getElementById('notation-notes-input') as HTMLTextAreaElement;
  const notes = notesInput?.value.trim() || undefined;
  
  try {
    const completedSession = await finalizeNotationSession(notes);

    const lessonNumber = getActiveLessonNumber();
    if (lessonNumber) {
      showNotification('Notation training saved.', 'success');
      document.getElementById('save-notation-btn')?.classList.add('hidden');
      document.getElementById('discard-notation-btn')?.classList.add('hidden');
      showNotationLessonActions(completedSession);
      if (!getAuthState().isAuthenticated) renderRegistrationPrompt('notation-registration-prompt-container');
      return;
    }

    const rankMessage = await rankMessageAfterSave(() => getNotationSessionRank(completedSession));
    showNotification(`Notation training saved successfully! ${rankMessage}`, 'success');
    
    // Navigate to dashboard
    router.navigate('/stats');
  } catch (error) {
    console.error('Error saving notation session:', error);
    showSaveRecovery('notation');
  }
}

async function rankMessageAfterSave(rank: () => Promise<RankInfo>): Promise<string> {
  try {
    return (await rank()).message;
  } catch (error) {
    console.error('Ranking failed after a successful save:', error);
    return 'Saved.';
  }
}

async function retryNotationMistakes(): Promise<void> {
  const drillType = lastStartedDrill;
  if (!lastNotationMistakes.length || (drillType !== DrillType.EDGE_NOTATION_DRILL && drillType !== DrillType.CORNER_NOTATION_DRILL)) return;
  const pieces = lastNotationMistakes;
  await handleStartNotationSession(drillType, { pieces, persist: false });
}

function handleDiscardNotation(): void {
  if (confirm('Are you sure you want to discard this notation training session?')) {
    isNotationSubmitting = false;
    clearNotationAdvanceTimeout();
    cancelNotationSession();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function handleCancelNotation(): void {
  if (confirm('Are you sure you want to cancel this notation training?')) {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
    isNotationSubmitting = false;
    clearNotationAdvanceTimeout();
    cancelNotationSession();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}


function setupStatsTimeRangeListeners(): void {
  const buttons: Array<{ id: string; rangeKey: StatsTimeRangeKey }> = [
    { id: 'time-range-7', rangeKey: '7' },
    { id: 'time-range-30', rangeKey: '30' },
    { id: 'time-range-year', rangeKey: 'year' },
    { id: 'time-range-all', rangeKey: 'all' },
  ];

  buttons.forEach(({ id, rangeKey }) => {
    const button = document.getElementById(id);
    if (!button) return;

    button.addEventListener('click', () => {
      void applyStatsTimeRange(rangeKey);
    });
  });
}

function updateStatsTimeRangeButtons(activeKey: StatsTimeRangeKey): void {
  const buttons: Array<{ id: string; rangeKey: StatsTimeRangeKey }> = [
    { id: 'time-range-7', rangeKey: '7' },
    { id: 'time-range-30', rangeKey: '30' },
    { id: 'time-range-year', rangeKey: 'year' },
    { id: 'time-range-all', rangeKey: 'all' },
  ];

  buttons.forEach(({ id, rangeKey }) => {
    const button = document.getElementById(id);
    if (!button) return;
    button.className = rangeKey === activeKey
      ? STATS_TIME_RANGE_ACTIVE_CLASSES
      : STATS_TIME_RANGE_INACTIVE_CLASSES;
  });
}

function updateStatsChartSubtitle(rangeKey: StatsTimeRangeKey): void {
  const label = document.getElementById('stats-chart-time-range-label');
  if (label) {
    label.textContent = STATS_TIME_RANGE_LABELS[rangeKey];
  }
}

async function applyStatsTimeRange(rangeKey: StatsTimeRangeKey): Promise<void> {
  const range = rangeKey === 'all'
    ? 'all'
    : rangeKey === 'year'
      ? 'year'
      : parseInt(rangeKey, 10);

  const filteredSessions = filterSessionsByDateRange(statsPageSessions, range);
  const filteredNotationSessions = filterNotationSessionsByDateRange(
    statsPageNotationSessions,
    range
  );

  renderDashboardStats(filteredSessions, filteredNotationSessions);
  updateStatsTimeRangeButtons(rangeKey);
  updateStatsChartSubtitle(rangeKey);

  const { updateChartsWithFilters } = await import('./ui/chart-renderer.js');
  await updateChartsWithFilters(rangeKey, statsPageSessions, statsPageNotationSessions);
}

// Handle chart filter changes
async function handleChartFilterChange(): Promise<void> {
  try {
    const timeRangeSelect = document.getElementById('time-range-select') as HTMLSelectElement;
    
    if (!timeRangeSelect) return;
    
    const timeRange = timeRangeSelect.value;
    
    // Load sessions
    const sessions = await getAllSessions();
    const notationSessions = await getAllNotationSessions();
    
    // Update charts with new filters
    const { updateChartsWithFilters } = await import('./ui/chart-renderer.js');
    await updateChartsWithFilters(timeRange, sessions, notationSessions);
    
  } catch (error) {
    console.error('Error updating charts with filters:', error);
  }
}

// Initialize app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp);
} else {
  initializeApp();
}


