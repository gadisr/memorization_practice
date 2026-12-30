/**
 * Main application controller for BLD Memory Trainer
 */

import { DrillType, SessionData, NotationSessionData, NotationAttempt, EdgePiece, CornerPiece, ColorMemorizationSessionData } from './types.js';
import { getAllDrillConfigs, isSmartCubeDrill, BLD_TECHNIQUE_INTRO } from './config/drill-config.js';
import { createSession, getActiveSession, recordPairTiming, gradeSession, persistGradedSession, cancelSession } from './services/session-manager.js';
import { startTimer, stopTimer } from './services/timer.js';
import { getQualityMetric } from './services/quality-adapter.js';
import { discardSession, getAllPracticeActivities, getAllSessions, getAllNotationSessions, migrateLocalDataToAPI, retryPendingAccountSaves } from './storage/storage-adapter.js';
import { pendingAccountSessions } from './storage/account-session-local.js';
import { hasCoachHistory } from './services/daily-plan.js';
import { claimGuestActivities, clearGuestPractice } from './storage/practice-activity-local.js';
import { claimGuestHabits } from './storage/weekly-practice-local.js';
import { mountWeeklyPractice, resetWeeklyPracticeMarkup } from './ui/weekly-practice.js';
import {
  bindSettingsMailPreferences,
  mountMailPreferenceOffer,
  renderSettingsMailPreferences
} from './ui/mail-preferences.js';
import { syncHabits } from './services/weekly-practice-sync.js';
import {
  collectRegistrationCounts,
  invitationCopy,
  isRegistrationDismissed,
  shouldOfferRegistration
} from './services/registration-policy.js';
import { learningDatesFromEvidence } from './services/weekly-practice.js';
import { rankSession } from './services/session-ranker.js';
import { readAttempts, readSkillEvidence } from './storage/attempt-journal-local.js';
import { getAuthState, getAuthToken, getIdentityVersion, waitForAuthInit, type IdentityChangeDetail } from './services/auth-service.js';
import { apiBaseUrl, getUserStats, getPopulationStats, SOCIAL_PROOF_MIN_SESSIONS } from './services/api-client.js';
import { clearAllSessions } from './storage/session-storage.js';
import { generateCSV, downloadCSV } from './services/csv-exporter.js';
import { initializeAuthUI, refreshAuthUI } from './ui/auth-ui.js';
import { validatePairCount, validateRecallCount, validateQualityRating } from './utils/validators.js';
import { formatDrillName } from './utils/drill-name-formatter.js';
import {
  showScreen,
  renderSetupScreen,
  renderStickerReviewPanel,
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
import { bindTrainingViewport, focusPracticeField } from './ui/training-chrome.js';
import {
  createNotationSession,
  getActiveNotationSession,
  getActivePieces,
  getCurrentPiece,
  notationSessionPersists,
  notationSessionIsTimed,
  recordAttempt,
  gradeNotationSession,
  finalizeNotationSession,
  persistNotationSession,
  cancelNotationSession
} from './services/notation-session-manager.js';
import { continueHref, undoWindowOpen } from './services/result-summary.js';
import { currentSaveStatus, focusResultSummary, paintResultSummary, paintSaveStatus } from './ui/result-chrome.js';
import { settlePractice } from './services/practice-activity-sync.js';
import { deleteFeedback } from './storage/drill-feedback-local.js';
import { validateEdgeAnswer, validateCornerAnswer } from './services/notation-validator.js';
import { renderEdgeSquares, renderCornerSquares, renderNotationResults, renderReviewOutcome } from './ui/notation-renderer.js';
import { TracingRenderer } from './ui/tracing-renderer.js';
import { startSmartCubeDrill, stopSmartCubeDrill } from './ui/smart-cube-renderer.js';
import { loadChartJS } from './ui/chart-renderer.js';
import { initializePlayground } from './ui/playground.js';
import { renderTutorialsGrid } from './ui/tutorials-renderer.js';
import { getSessionRank, getNotationSessionRank, type RankInfo } from './services/session-ranker.js';
import { pickTransferEdge, recommendNextAction, type NotationRecommendation } from './services/notation-recommendation.js';
import { loadCornerPieces, loadEdgePieces } from './services/piece-generator.js';
import { reduceReviewEvents } from './services/review-reducer.js';
import { selectReviewSet } from './services/review-selector.js';
import { SCHEME_VERSION, reviewStickerFromPiece, type StickerKind } from './services/sticker-identity.js';
import {
  discardReviewSession,
  discardTentativeReviews,
  loadReviewEvents,
  syncStickerReviews
} from './services/sticker-review-sync.js';
import { readReviewEvents } from './storage/sticker-review-local.js';
import { currentOwner } from './services/practice-activity-sync.js';
import { readTracingResults } from './storage/tracing-evidence-local.js';
import { syncTracingResults } from './services/tracing-evidence-sync.js';
import { sourceKindForDrill } from './services/drill-feedback.js';
import { mountDrillFeedback } from './ui/drill-feedback.js';
import {
  closeProductFeedback,
  mountProductFeedback,
  mountResultProductFeedback
} from './ui/product-feedback.js';
import {
  closeNativeShare,
  mountNativeShare
} from './ui/native-share.js';
import {
  closeResultCard,
  mountResultCardUi
} from './ui/result-card.js';
import { mountResultShare } from './ui/share-dialog.js';
import {
  buildResultCardFromNotation,
  buildResultCardFromRatedSession
} from './services/result-card.js';
import { syncDrillFeedback } from './services/drill-feedback-sync.js';
import { clearAllFeedbackDrafts, saveFeedback } from './storage/drill-feedback-local.js';
import { localDateString } from './utils/local-date.js';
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
import {
  beginJourneyAttempt,
  recordDrillSelect,
  recordDrillSetup,
  recordFirstAction,
  recordFirstAnswer,
  recordJourneyCancel,
  recordJourneyRetry,
  recordJourneyStart
} from './services/journey.js';
import {
  clearShareReferral,
  noteReferredDrillCompleted,
  noteReferredDrillStarted,
  observeShareReferralFromWindow
} from './services/share-referral.js';
import {
  bindConfirmedGuestImport,
  flushMeasurementQueue,
  measurementGuestKey,
  rotateMeasurementGuestKey,
  setMeasurementTokenProvider
} from './services/measurement.js';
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
import { syncPracticeActivities } from './services/practice-activity-sync.js';
import { syncAttemptJournal } from './services/attempt-journal-sync.js';
import { mountAttemptJournal } from './ui/attempt-journal.js';
import { isBlindfoldSolveActivity } from './services/attempt-journal.js';
import { resetHomePractice, mountDailyDrill, mountDailyPlan, notePlanActivity, renderResultsCoach } from './ui/daily-plan.js';
import { loadCoachInput, readLocalCoachInput } from './services/coach-history.js';
import { applyCoachingQuery, setCoachingEnabled } from './services/coaching-switch.js';
import {
  FIVE_STICKER_HREF,
  applyHomeVariantQuery,
  configuredHomeVariant,
  SPEFFZ_HINT_RULE,
  fiveStickerIntroActive,
  fiveStickerIntroCopy,
  markFiveStickerIntro,
  setHomeVariantConfig,
  shouldKeepFiveStickerIntro
} from './services/home-variant.js';
import { isInternalTraffic, setInternalTraffic } from './services/telemetry-policy.js';
import { drillCountFromSearch, validatedDrillCount } from './services/drill-count.js';
import { getDrillConfig } from './config/drill-config.js';
import { captureLessonFromUrl, clearActiveLesson, getActiveLessonNumber } from './ui/lesson-practice.js';
import { measurementId } from './config/firebase-config.js';
import { router } from './services/router.js';
import { DAILY_DRILL_HREF, drillHref, drillView, recommendedPracticeStart } from './services/drill-catalog.js';
import { consumeLandingPracticeStart } from './services/landing-practice.js';
import { renderDrillCatalog, renderDrillView } from './ui/drill-catalog.js';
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
let homeStartCta: HomeStartCta = { label: 'Start the course', kind: 'learn', href: '/intro.html' };
let lastStartedDrill: DrillType | null = null;
let startingRecommendedPractice = false;
let sessionSaved = false;
let allowEmptyRecall = false;
let lastSavedNotationSession: NotationSessionData | null = null;
let lastResultSavedAt = 0;
let lastResultOrigin: { lesson: boolean; plan: boolean } = { lesson: false, plan: false };
let lastTracingResultId: string | null = null;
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
let routesReady = false;

function recoverHomePaint(): void {
  const home = document.getElementById('home-dashboard-screen');
  if (!routesReady) {
    try {
      setupRoutes();
      router.init();
      routesReady = true;
    } catch (error) {
      console.error('Home route recovery failed:', error);
    }
  }
  if (home && !home.dataset.mode) {
    revealHomeCourseFallback();
    void loadAndRenderHomeDashboard().catch(() => {
      revealHomeCourseFallback();
    });
  }
}

function bindHomeVariantSwitch(): void {
  const switcher = document.getElementById('home-variant-switch');
  if (!switcher) return;
  const treatment = configuredHomeVariant() === 'treatment';
  switcher.textContent = treatment
    ? 'Use the course-first home'
    : 'Use the five-sticker introduction';
  switcher.onclick = () => {
    setHomeVariantConfig(configuredHomeVariant() === 'treatment' ? 'control' : 'treatment');
    bindHomeVariantSwitch();
  };
}

function bindInternalTrafficSwitch(): void {
  const switcher = document.getElementById('internal-traffic-switch');
  if (!switcher) return;
  switcher.textContent = isInternalTraffic()
    ? 'Include this browser in analytics'
    : 'Exclude this browser from analytics';
  switcher.onclick = () => {
    setInternalTraffic(!isInternalTraffic());
    bindInternalTrafficSwitch();
  };
}

export async function initializeApp(): Promise<void> {
  try {
    // Initialize dark mode first
    initializeDarkMode();

    applyCoachingQuery(window.location.search);
    applyHomeVariantQuery(window.location.search);
    bindInternalTrafficSwitch();
    bindHomeVariantSwitch();
    void fetch(`${apiBaseUrl()}/coaching`)
      .then(response => response.ok ? response.json() : null)
      .then(body => {
        if (body && body.enabled === false) {
          setCoachingEnabled(false);
          void mountDailyPlan('home');
          void mountDailyPlan('drill');
          void mountDailyPlan('stats');
        }
      })
      .catch(() => undefined);
    captureFromWindow(Boolean(getAuthState().isAuthenticated));
    setMeasurementTokenProvider(() => getAuthToken());
    if (measurementId) {
      initializeAnalytics(measurementId);
      applySessionCampaign(measurementId);
    }
    observeShareReferralFromWindow();
    void flushMeasurementQueue();
    ensureActivation();

    const configs = getAllDrillConfigs();
    renderSetupScreen(configs);
    attachEventListeners();
    initializeAuthUI();
    bindSettingsMailPreferences();
    window.addEventListener('identity-changed', () => {
      void mountMailPreferenceOffer();
    });
    void mountMailPreferenceOffer();
    initializeKeyboardHandler();
    bindTrainingViewport();
    bindCtaClicks(document);
    bindAffiliateClicks();
    renderAffiliateSlots();
    mountLeadCapture();
    mountProductFeedback();
    mountNativeShare();
    mountResultCardUi();
    try {
      mountAttemptJournal(() => syncAttemptJournal());
    } catch (error) {
      console.error('Attempt journal could not mount:', error);
    }
    document.getElementById('home-start-cta')?.addEventListener('click', () => {
      if (homeStartCta.kind === 'learn') rememberCourseStartTrigger('home_cta');
    });
    router.onRouteChange(path => {
      closeProductFeedback();
      closeNativeShare();
      closeResultCard();
      updateActiveNav(path);
      trackPageView(path, document.title);
      observeShareReferralFromWindow();
      mountProductFeedback();
      mountNativeShare();
      mountResultCardUi();
    });

    setupRoutes();
    router.init();
    routesReady = true;
  } catch (error) {
    console.error('Error initializing app:', error);
    recoverHomePaint();
  }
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
    startBtn.addEventListener('click', () => {
      markFiveStickerIntro(false);
      setFiveStickerIntroChrome(false);
      void handleStartSession();
    });
  }
  document.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const homeAction = target.closest<HTMLAnchorElement>('#home-daily-action');
    if (homeAction) {
      event.preventDefault();
      void startRecommendedPractice(homeAction.href);
      return;
    }
    const previewStart = target.closest<HTMLButtonElement>('#daily-drill-start');
    if (previewStart) {
      event.preventDefault();
      markFiveStickerIntro(false);
      setFiveStickerIntroChrome(false);
      void startRecommendedPractice(previewStart.dataset.href ?? '');
    }
  });
  document.getElementById('start-edge-review-btn')?.addEventListener('click', () => {
    void startStickerReview('edge');
  });
  document.getElementById('start-corner-review-btn')?.addEventListener('click', () => {
    void startStickerReview('corner');
  });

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
  
  document.getElementById('notation-retry-btn')?.addEventListener('click', () => {
    void retryNotationMistakes();
  });
  document.getElementById('result-continue-btn')?.addEventListener('click', () => continueAfterResult());
  document.getElementById('rating-continue-btn')?.addEventListener('click', () => continueAfterResult());
  document.getElementById('notation-practice-again-btn')?.addEventListener('click', () => practiceAgain());
  document.getElementById('undo-result-btn')?.addEventListener('click', () => {
    if (lastSavedNotationSession) void undoSavedResult('notation', lastSavedNotationSession.id);
  });
  document.getElementById('undo-save-btn')?.addEventListener('click', () => {
    const rated = lastSavedRatedSession;
    if (rated) void undoSavedResult('session', rated.id);
  });
  document.getElementById('retry-save-notation-btn')?.addEventListener('click', () => {
    void persistNotationOnce();
  });
  document.getElementById('retry-save-btn')?.addEventListener('click', () => {
    void retryRatedSave();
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
  document.getElementById('stats-pending-retry')?.addEventListener('click', () => {
    void retryPendingAccountSaves().then(() => loadAndRenderStatsPage());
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
  window.addEventListener('online', () => {
    void syncPracticeActivities();
    void syncStickerReviews();
    void syncAttemptJournal();
    void syncDrillFeedback();
    void syncHabits();
    void flushMeasurementQueue();
  });
  window.addEventListener('attempt-journal-changed', () => {
    void mountDailyPlan('home');
    void mountDailyPlan('drill');
    void mountDailyPlan('stats');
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

function cancelUnsavedPractice(previousOwner?: string | null): void {
  cancelSession();
  cancelNotationSession();
  cancelColorMemorizationSession();
  clearAllFeedbackDrafts(previousOwner);
  tracingRenderer = null;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  clearKeyboardCallbacks();
}

async function handleIdentityChange(detail: IdentityChangeDetail): Promise<void> {
  writeActiveAccountId(detail.uid);
  clearShareReferral(undefined, window.location.search);
  closeResultCard();
  clearAccountDependentView();
  resetWeeklyPracticeMarkup();
  resetHomePractice();
  statsPageSessions = [];
  statsPageNotationSessions = [];

  // Leaving an account must not leave an unsaved drill that the next person could save.
  if (detail.previousUid) {
    rotateMeasurementGuestKey();
    cancelUnsavedPractice(detail.previousUid);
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
    router.navigate(window.location.pathname + window.location.search + window.location.hash, true);
  }
  if (route === '/drill') {
    renderDrillView(window.location.search);
    if (drillView(window.location.search) === 'daily') void mountDailyDrill();
    else void mountDailyPlan('drill');
    mountAttemptJournal(() => syncAttemptJournal());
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
      target.closest('#home-start-cta')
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
function browserStorageBlocked(): boolean {
  try {
    localStorage.getItem('bld_storage_probe');
    sessionStorage.getItem('bld_storage_probe');
    return false;
  } catch {
    return true;
  }
}

function revealHomeCourseFallback(): void {
  document.documentElement.classList.remove('home-boot');
  const home = document.getElementById('home-dashboard-screen');
  if (home && !home.dataset.mode) home.dataset.mode = 'new';
}

async function loadAndRenderHomeDashboard(): Promise<void> {
  console.log('loadAndRenderHomeDashboard called - reloading dashboard data');
  if (browserStorageBlocked()) revealHomeCourseFallback();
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
    const activities = await getAllPracticeActivities();
    if (getIdentityVersion() !== version) return;
    if (isAuthenticated) await syncAccountCourseProgress();
    if (getIdentityVersion() !== version) return;
    console.log('Loaded sessions:', sessions.length, 'notation sessions:', notationSessions.length);
    
    // Social proof is optional and must not delay the personalized home card.
    void getPopulationStats()
      .then(stats => renderSocialProof(stats))
      .catch(error => console.error('Error loading population stats:', error));

    // Render home dashboard
    renderHomeDashboard(sessions, notationSessions, { activities });
    updateHomeStartCta(sessions.length, notationSessions.length, sessions, notationSessions);
    renderCourseMap();
    try { renderGuestProgressOffer(); } catch { /* guest offer is optional when storage is blocked */ }
    try { mountAttemptJournal(() => syncAttemptJournal()); } catch { /* journal is optional on the home card */ }
    await mountDailyPlan('home').catch(() => {
      document.getElementById('home-dashboard-screen')?.setAttribute('data-mode', 'new');
    });
    await mountWeeklyPractice('home').catch(() => undefined);
    await refreshRegistrationInvitations().catch(() => undefined);
    await refreshBackupStatus().catch(() => undefined);
    
    // Skip if the user already left home
    if (router.getCurrentRoute() === '/') {
      showScreen('home-dashboard-screen');
    }
  } catch (error) {
    console.error('Error loading dashboard:', error);
    // Show dashboard with empty data
    renderHomeDashboard([], []);
    try { updateHomeStartCta(0, 0); } catch { /* storage can be blocked */ }
    try { renderCourseMap(); } catch { /* keep the static course links */ }
    renderSocialProof(null);
    await mountDailyPlan('home').catch(() => {
      document.getElementById('home-dashboard-screen')?.setAttribute('data-mode', 'new');
    });
    await mountWeeklyPractice('home').catch(() => undefined);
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
    document.getElementById('daily-plan-stats')?.replaceChildren();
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

    const owner = currentOwner();
    if (owner) await syncTracingResults().catch(() => false);
    if (getIdentityVersion() !== version) return;
    const activities = await getAllPracticeActivities().catch(() => []);
    const pending = pendingAccountSessions(owner);
    const lessonOnly = sessions.length === 0
      && notationSessions.length === 0
      && readTracingResults(owner).filter(result => !result.isCorrection).length === 0
      && (readActiveCourseProgress().completedLessons.length > 0
        || activities.some(activity => activity.kind === 'lesson'));
    renderStatsPage(sessions, notationSessions, loadState, readTracingResults(owner), {
      lessonOnly,
      pendingCount: pending.length
    });
    mountAttemptJournal(() => syncAttemptJournal());
    await mountDailyPlan('stats');
    await mountWeeklyPractice('stats');
    await applyStatsTimeRange('30');
    if (loadState.sessionsOk && loadState.notationOk) {
      await refreshRegistrationInvitations();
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
    const owner = currentOwner();
    const sessions = await getAllSessions().catch(() => []);
    const notationSessions = await getAllNotationSessions().catch(() => []);
    statsPageSessions = sessions;
    statsPageNotationSessions = notationSessions;
    renderStatsPage(sessions, notationSessions, {
      sessionsOk: sessions.length > 0,
      notationOk: notationSessions.length > 0
    }, readTracingResults(owner), { pendingCount: pendingAccountSessions(owner).length });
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
    applyHomeVariantQuery(window.location.search);
    stopSmartCubeDrill();
    clearActiveLesson();
    markFiveStickerIntro(false);
    setFiveStickerIntroChrome(false);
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
    renderDrillCatalog();
    renderDrillView(window.location.search);
    mountAttemptJournal(() => syncAttemptJournal());
    const view = drillView(window.location.search);
    const requested = new URLSearchParams(window.location.search).get('drill') as DrillType | null;
    const landingStart = consumeLandingPracticeStart();
    if (!shouldKeepFiveStickerIntro({
      startingRecommendedPractice,
      introActive: fiveStickerIntroActive(),
      landingStart
    })) {
      markFiveStickerIntro(false);
      setFiveStickerIntroChrome(false);
    }
    if (view === 'setup' && requested && isSmartCubeDrill(requested)) {
      handleStartSmartCubeDrill(requested, drillCountFromSearch(window.location.search, requested));
      return;
    }
    stopSmartCubeDrill();
    if (view === 'catalog') {
      void updateFirstDrillHint();
      await mountDailyPlan('drill');
    } else if (view === 'daily') {
      await mountDailyDrill();
    } else if (view === 'plan') {
      await mountDailyPlan('drill');
    } else if (view === 'review') {
      await renderDrillReviewPanel();
    }
    if (landingStart) {
      if (landingStart === FIVE_STICKER_HREF) markFiveStickerIntro(true);
      void startRecommendedPractice(landingStart);
    }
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
      void mountDailyPlan('home');
      bindHomeVariantSwitch();
      showScreen('settings-screen');
      return;
    }
    signedOut?.classList.add('hidden');
    signedIn?.classList.remove('hidden');
    renderSettingsProfile();
    void renderSettingsMailPreferences();
    void mountDailyPlan('home');
    bindHomeVariantSwitch();
    showScreen('settings-screen');
  });
}

function updateActiveNav(path: string): void {
  const active = path === '/drill' && ['daily', 'plan'].includes(drillView(window.location.search)) ? DAILY_DRILL_HREF : path;
  document.querySelectorAll<HTMLAnchorElement>('a.nav-link').forEach(link => {
    const route = link.getAttribute('data-route') ?? link.getAttribute('href');
    const isActive = route === active;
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
  let progress = { started: false, completedLessons: [] as number[], lastVisitedLesson: null as number | null, lastVisitedAt: null as string | null };
  try { progress = readActiveCourseProgress(); } catch { /* blocked storage still gets the course CTA */ }
  homeStartCta = getHomeStartCta(
    sessionCount,
    notationSessionCount,
    progress,
    getAuthState().isAuthenticated
  );
  const label = document.getElementById('home-start-cta-label');
  if (label) label.textContent = homeStartCta.label;

  const drillsLink = document.getElementById('home-explore-drills');
  if (drillsLink) drillsLink.textContent = 'Explore drills';


}

function renderCourseMap(): void {
  const list = document.getElementById('course-map-list');
  if (!list) return;
  let progress = { started: false, completedLessons: [] as number[], lastVisitedLesson: null as number | null, lastVisitedAt: null as string | null };
  try { progress = readActiveCourseProgress(); } catch { /* keep the crawlable fallback links if storage is blocked */ }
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
  const home = document.getElementById('home-dashboard-screen');
  if (home?.dataset.mode === 'new' && home.dataset.variant === 'treatment') {
    recordDrillSelect(DrillType.EDGE_NOTATION_DRILL);
    markFiveStickerIntro(true);
    await startRecommendedPractice(FIVE_STICKER_HREF);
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
  let decided: string | null = null;
  try {
    decided = uid ? localStorage.getItem(guestProgressOfferKey(uid)) : null;
  } catch {
    decided = null;
  }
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

let guestImportInFlight = false;

async function importGuestProgress(): Promise<void> {
  const uid = getAuthState().user?.uid;
  if (!uid || guestImportInFlight) return;
  guestImportInFlight = true;
  try {
    const merged = mergeCourseProgress(readActiveCourseProgress(), readGuestCourseProgress());
    writeActiveCourseProgress(merged);
    claimGuestActivities(uid, ['lesson', 'solve']);
    claimGuestHabits(uid);
    void syncHabits();
    void bindConfirmedGuestImport(measurementGuestKey()).then(bound => {
      if (bound) rotateMeasurementGuestKey();
    });
    void syncPracticeActivities();
    localStorage.setItem(guestProgressOfferKey(uid), 'imported');
    await syncAccountCourseProgress();
    await loadAndRenderHomeDashboard();
  } finally {
    guestImportInFlight = false;
  }
}

function keepGuestProgressSeparate(): void {
  const uid = getAuthState().user?.uid;
  if (!uid) return;
  localStorage.setItem(guestProgressOfferKey(uid), 'kept');
  renderGuestProgressOffer();
}

function learnerLooksReturning(input: ReturnType<typeof readLocalCoachInput>): boolean {
  return hasCourseProgress(input.progress)
    || hasCoachHistory({
      ...input,
      activities: input.activities.filter(activity => activity.kind !== 'drill' || activity.outcome !== 'discarded')
    });
}

function paintFirstDrillHint(returning: boolean): void {
  const hint = document.getElementById('first-drill-hint');
  if (!hint) return;
  const requested = new URLSearchParams(window.location.search).get('drill');
  hint.classList.toggle('hidden', Boolean(requested) || returning);
}

async function updateFirstDrillHint(): Promise<void> {
  const hint = document.getElementById('first-drill-hint');
  if (!hint) return;

  const requested = new URLSearchParams(window.location.search).get('drill');
  if (requested) {
    hint.classList.add('hidden');
    return;
  }

  try {
    paintFirstDrillHint(learnerLooksReturning(readLocalCoachInput()));
  } catch {
    hint.classList.remove('hidden');
  }

  const input = await loadCoachInput().catch(() => null);
  if (input) paintFirstDrillHint(learnerLooksReturning(input));
}

function practiceIsOpen(): boolean {
  const visible = document.querySelector('.screen:not(.hidden)')?.id;
  return ['session-screen', 'notation-screen', 'tracing-screen', 'smart-cube-screen', 'rating-screen'].includes(visible ?? '');
}

async function registrationEvidence(): Promise<{
  independentGradedSets: number;
  learningDays: number;
  improvedOverBaseline: boolean;
}> {
  const owner = getAuthState().user?.uid ?? null;
  const [activities, sessions, notationSessions] = await Promise.all([
    getAllPracticeActivities().catch(() => []),
    getAllSessions().catch(() => []),
    getAllNotationSessions().catch(() => [])
  ]);
  const learningDays = learningDatesFromEvidence({
    activities,
    attempts: readAttempts(owner, undefined, { includeAll: true }),
    skillEvidence: readSkillEvidence(owner),
    sessions: [...sessions, ...notationSessions]
  }).length;
  const history = [...sessions, ...notationSessions].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const latest = history[history.length - 1];
  const improvedOverBaseline = Boolean(latest && rankSession(latest, history).kind === 'ranked' && rankSession(latest, history).rank === 1);
  return collectRegistrationCounts({
    activities,
    sessions: [...sessions, ...notationSessions],
    learningDays,
    improvedOverBaseline
  });
}

async function refreshRegistrationInvitations(): Promise<void> {
  const containers = [
    'registration-prompt-container',
    'stats-registration-prompt-container',
    'notation-registration-prompt-container'
  ];
  const evidence = await registrationEvidence();
  const show = shouldOfferRegistration({
    isAuthenticated: getAuthState().isAuthenticated,
    dismissed: isRegistrationDismissed(),
    inSet: practiceIsOpen(),
    ...evidence
  });
  const copy = invitationCopy(evidence);
  containers.forEach(id => {
    const container = document.getElementById(id);
    if (!container) return;
    if (show && (id !== 'notation-registration-prompt-container' || document.getElementById('notation-results-screen') && !document.getElementById('notation-results-screen')?.classList.contains('hidden'))) {
      renderRegistrationPrompt(id, copy);
    } else if (id !== 'notation-registration-prompt-container' || !show) {
      container.classList.add('hidden');
    }
  });
}

async function refreshBackupStatus(): Promise<void> {
  const status = document.getElementById('backup-status');
  if (!status) return;
  if (!getAuthState().isAuthenticated) {
    status.classList.add('hidden');
    status.textContent = '';
    return;
  }
  const synced = await syncHabits().catch(() => false);
  status.classList.remove('hidden');
  status.textContent = synced ? 'Progress backed up to your account.' : 'Completed on this device.';
}

/** Lessons link to /drill?drill=<type>&lesson=<n> to open the matching drill */
function selectDrillFromUrl(): void {
  if (isBlindfoldSolveActivity(window.location.search)) return;
  const requested = new URLSearchParams(window.location.search).get('drill') as DrillType | null;
  if (!requested || !getDrillConfig(requested)) return;
  (document.getElementById('drill-select') as HTMLSelectElement).value = requested;
  handleDrillChange();
  recordDrillSetup(requested);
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
  recordDrillSelect(drillType);
  router.navigate(drillHref(drillType));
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
    const requested = new URLSearchParams(window.location.search).get('drill');
    if (requested !== drillType) recordDrillSelect(drillType);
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
    showPairCountWarning(`Invalid ${drillType === DrillType.ALGORITHM_DRILL ? 'repetition' : isSmartCubeDrill(drillType) ? 'letter' : 'pair'} count (must be between 1 and 50)`);
  } else if (validation.warning) {
    showPairCountWarning(validation.warning);
  } else {
    clearPairCountWarning();
  }
}

async function waitForVisibleScreen(screenId: string): Promise<boolean> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const screen = document.getElementById(screenId);
    if (screen && !screen.classList.contains('hidden')) return true;
    await new Promise(resolve => window.setTimeout(resolve, 50));
  }
  return false;
}

async function waitForVisibleElement(id: string): Promise<boolean> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const node = document.getElementById(id);
    if (node && !node.classList.contains('hidden') && !node.hidden) return true;
    await new Promise(resolve => window.setTimeout(resolve, 50));
  }
  return false;
}

async function startRecommendedPractice(href: string): Promise<void> {
  if (startingRecommendedPractice) return;
  startingRecommendedPractice = true;
  try {
    const start = recommendedPracticeStart(href);
    switch (start.kind) {
      case 'review':
        router.navigate(start.href);
        await waitForVisibleElement('sticker-review-panel');
        await startStickerReview(start.review);
        await waitForVisibleScreen('notation-screen');
        return;
      case 'setup':
        router.navigate(start.href);
        await waitForVisibleScreen('smart-cube-screen');
        return;
      case 'unsupported':
        router.navigate(DAILY_DRILL_HREF);
        return;
      case 'drill': {
        router.navigate(start.href);
        const select = document.getElementById('drill-select') as HTMLSelectElement | null;
        const input = document.getElementById('pair-count') as HTMLInputElement | null;
        const configuration = document.getElementById('drill-configuration');
        let ready = false;
        for (let attempt = 0; attempt < 80; attempt++) {
          if (select?.value === start.drill && configuration && !configuration.classList.contains('hidden')) {
            ready = true;
            break;
          }
          await new Promise(resolve => window.setTimeout(resolve, 50));
        }
        if (!ready || !select) return;
        select.value = start.drill;
        handleDrillChange();
        if (input && start.drill !== DrillType.EDGE_NOTATION_DRILL && start.drill !== DrillType.CORNER_NOTATION_DRILL) {
          input.value = String(start.count);
        }
        await handleStartSession();
        return;
      }
      default: {
        const exhaustive: never = start;
        return exhaustive;
      }
    }
  } finally {
    startingRecommendedPractice = false;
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
    beginJourneyAttempt(drillType, undefined, { selection: 'explicit' });
    recordJourneyStart();
    currentPairIndex = 0;
    furthestPairIndex = 0;
    currentTimer = 0; // Reset timer when starting new session
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      pair_count: pairCount,
      session_id: session.id
    });
    noteReferredDrillStarted(drillType);
    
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
    void loadCoachInput().catch(() => null).then(history => {
      const earlier = (history?.sessions ?? []).filter(row => row.id !== session.id);
      renderResultsCoach('rating-results-coach', {
        hasBaseline: earlier.length + (history?.notationSessions.length ?? 0) > 0,
        pendingSync: getAuthState().isAuthenticated
      });
    });
    recordFirstAction();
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

/** Save whichever graded drill is still on the rating screen. */
function persistRatedSession(): Promise<SessionData | ColorMemorizationSessionData> {
  return getActiveColorMemorizationSession() ? persistColorMemorizationSession() : persistGradedSession();
}

function showSaveRecovery(kind: 'session' | 'notation'): void {
  const retryId = kind === 'session' ? 'retry-save-btn' : 'retry-save-notation-btn';
  const statusId = kind === 'session' ? 'rating-save-status' : 'result-save-status';
  paintSaveStatus(statusId, 'failed');
  document.getElementById(retryId)?.classList.remove('hidden');
  if (kind === 'session') document.getElementById('session-result-actions')?.classList.remove('hidden');
  showNotification('Could not save. Your result is still on screen — retry when you are online.', 'error');
}

async function retryRatedSave(): Promise<void> {
  const retry = document.getElementById('retry-save-btn') as HTMLButtonElement | null;
  retry?.setAttribute('disabled', 'true');
  try {
    const session = await persistRatedSession();
    lastSavedRatedSession = session;
    const rankMessage = await rankMessageAfterSave(() => getSessionRank(session));
    showSavedSessionResult(`Session saved. ${rankMessage}`);
    retry?.classList.add('hidden');
  } catch {
    showSaveRecovery('session');
  } finally {
    retry?.removeAttribute('disabled');
  }
}

let lastSavedRatedSession: SessionData | ColorMemorizationSessionData | null = null;

function paintRatedSummary(session: SessionData | ColorMemorizationSessionData): void {
  const total = 'pairCount' in session ? session.pairCount : session.pieceCount;
  const accuracy = session.recallAccuracy ?? 0;
  const host = paintResultSummary('rating-result-summary', {
    correctCount: Math.round((accuracy / 100) * total),
    totalCount: total,
    accuracy,
    drillType: session.drillType,
    pairCount: 'pairCount' in session ? session.pairCount : undefined,
    pieceCount: 'pieceCount' in session ? session.pieceCount : undefined,
    averageTimeSeconds: session.averageTime,
    totalTimeSeconds: session.totalTime
  });
  focusResultSummary(host);
}

async function undoSavedResult(kind: 'session' | 'notation' | 'tracing', resultId: string): Promise<void> {
  if (!undoWindowOpen(lastResultSavedAt)) {
    showNotification('Undo is only available for 15 minutes after the save.', 'error');
    return;
  }
  if (!confirm('Undo save? Only this result will be removed.')) return;
  try {
    await discardSession(kind, resultId);
    settlePractice(resultId, 'discarded');
    if (kind === 'notation') discardReviewSession(resultId);
    deleteFeedback(currentOwner(), kind, resultId);
    void syncDrillFeedback();
    void syncStickerReviews();
    showNotification('Save undone. This result is no longer in your history.', 'success');
    router.navigate('/stats');
  } catch (error) {
    console.error('Undo failed:', error);
    showNotification('Could not undo the save. Retry when you are online.', 'error');
  }
}

function continueAfterResult(): void {
  const lessonContinue = document.getElementById('notation-continue-btn') as HTMLAnchorElement | null;
  if (lastResultOrigin.lesson && lessonContinue?.href) {
    window.location.href = lessonContinue.href;
    return;
  }
  router.navigate(lastResultOrigin.plan ? continueHref({ fromPlan: true, planHref: '/drill?activity=daily-plan' }) : '/stats');
}

function offerRatingFeedback(): void {
  const session = lastSavedRatedSession ?? getActiveSession() ?? getActiveColorMemorizationSession();
  const host = document.getElementById('rating-drill-feedback');
  if (!session || !host) return;
  host.classList.remove('hidden');
  mountDrillFeedback(host, {
    sourceKind: sourceKindForDrill(session.drillType),
    sourceId: session.id,
    drillType: session.drillType,
    sessionNotes: session.notes
  });
}

function persistMountedFeedback(hostId: string, sourceKind: 'session' | 'notation' | 'tracing', sourceId: string, drillType: DrillType): void {
  const host = document.getElementById(hostId);
  if (!host || (!host.hasAttribute('data-drill-feedback') && !host.querySelector('[data-feedback-save]'))) return;
  const tags = Array.from(host.querySelectorAll<HTMLInputElement>('input[data-feedback-tag]:checked')).map(input => input.value);
  const note = host.querySelector('textarea')?.value ?? '';
  if (!tags.length && !note.trim()) return;
  saveFeedback(currentOwner(), { sourceKind, sourceId, drillType, tags, note });
  void syncDrillFeedback();
}

function showSavedSessionResult(_message?: string): void {
  sessionSaved = true;
  document.getElementById('save-btn')?.classList.add('hidden');
  document.getElementById('discard-btn')?.classList.add('hidden');
  document.getElementById('empty-recall-btn')?.classList.add('hidden');
  document.getElementById('session-result-actions')?.classList.remove('hidden');
  document.getElementById('retry-save-btn')?.classList.add('hidden');
  document.getElementById('undo-save-btn')?.classList.remove('hidden');
  document.getElementById('rating-note-details')?.classList.remove('hidden');
  offerRatingFeedback();
  const productHost = document.getElementById('rating-product-feedback');
  const rated = lastSavedRatedSession ?? getActiveSession() ?? getActiveColorMemorizationSession();
  if (rated) paintRatedSummary(rated);
  paintSaveStatus('rating-save-status', currentSaveStatus(getAuthState().isAuthenticated, false, false));
  lastResultSavedAt = Date.now();
  if (productHost && rated) {
    productHost.classList.remove('hidden');
    mountResultProductFeedback(productHost, rated.drillType);
  }
  const shareHost = document.getElementById('rating-native-share');
  const cardHost = document.getElementById('rating-result-card');
  if (shareHost && rated) {
    shareHost.classList.remove('hidden');
    const shareCount = 'pairCount' in rated ? rated.pairCount : ('pieceCount' in rated ? rated.pieceCount : undefined);
    mountResultShare(shareHost, { drill: rated.drillType, count: shareCount }, buildResultCardFromRatedSession(rated));
  }
  cardHost?.replaceChildren();
  cardHost?.classList.add('hidden');
  clearKeyboardCallbacks();
}

function practiceAgain(): void {
  const drill = lastStartedDrill;
  if (!drill) {
    router.navigate('/drill');
    return;
  }
  const select = document.getElementById('drill-select') as HTMLSelectElement | null;
  if (select) select.value = drill;
  recordJourneyRetry();
  void handleStartSession();
}

async function handleSaveSession(): Promise<void> {
  if (sessionSaved) return;
  const session = getActiveSession();
  if (!session) return;
  
  const recallTextInput = document.getElementById('recall-text-input') as HTMLTextAreaElement;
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
  recordFirstAnswer();
  
  const quality = parseInt((qualityRadios[0] as HTMLInputElement).value, 10);
  const notes = '';
  
  const metric = getQualityMetric(session.drillType);
  if (!validateQualityRating(quality, metric)) {
    showNotification('Invalid quality rating', 'error');
    return;
  }
  
  const saveBtn = document.getElementById('save-btn') as HTMLButtonElement | null;
  if (saveBtn) saveBtn.disabled = true;
  const isFirstGrade = !session.gradedAt;
  const completedSession = gradeSession(userRecall, quality, notes || undefined);
  if (isFirstGrade) {
    trackTrainingSessionComplete(completedSession.drillType, {
      pair_count: completedSession.pairCount,
      accuracy: completedSession.recallValidation?.accuracy || 0,
      quality_rating: quality,
      total_time: completedSession.totalTime,
      session_id: completedSession.id,
      activity_id: completedSession.id
    }, getAuthState().isAuthenticated);
    noteReferredDrillCompleted(completedSession.drillType);
  }
  if (completedSession.recallValidation) {
    renderRecallFeedback(completedSession.recallValidation);
  }
  lastResultOrigin = {
    lesson: Boolean(getActiveLessonNumber()),
    plan: /activity=daily-(plan|drill)/.test(window.location.search)
  };
  paintRatedSummary(completedSession);
  paintSaveStatus('rating-save-status', 'saving');
  document.getElementById('save-btn')?.classList.add('hidden');
  document.getElementById('discard-btn')?.classList.add('hidden');
  document.getElementById('empty-recall-btn')?.classList.add('hidden');
  try {
    await persistGradedSession();
    lastSavedRatedSession = completedSession;
    void notePlanActivity({ id: completedSession.id, drillType: completedSession.drillType, kind: 'drill' });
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
    clearAllFeedbackDrafts();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function handleCancelSession(): void {
  if (confirm('Are you sure you want to cancel this session?')) {
    const session = getActiveSession();
    const drillType = session?.drillType || 'unknown';
    
    cancelSession();
    recordJourneyCancel();
    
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
      if (!getAuthState().isAuthenticated) clearGuestPractice();
      renderDashboard([], []);
      showNotification('All data cleared', 'success');
    }
  }
}

// Notation Training Handlers
async function renderDrillReviewPanel(): Promise<void> {
  discardTentativeReviews();
  const events = await loadReviewEvents();
  const records = reduceReviewEvents(events);
  const today = localDateString(new Date());
  const edgeDue = records.filter(record => record.kind === 'edge' && record.nextDueDate && record.nextDueDate <= today);
  const cornerDue = records.filter(record => record.kind === 'corner' && record.nextDueDate && record.nextDueDate <= today);
  const upcoming = records.map(record => record.nextDueDate).filter((date): date is string => Boolean(date && date > today)).sort()[0] ?? null;
  const dueCount = edgeDue.length + cornerDue.length;
  const status = dueCount
    ? `${dueCount} sticker${dueCount === 1 ? '' : 's'} due today. Edges and corners keep separate histories.`
    : 'Mixed practice. Eight oriented stickers, with edges and corners kept separate.';
  renderStickerReviewPanel(status, upcoming, dueCount === 0);
}

async function startStickerReview(kind: StickerKind): Promise<void> {
  markFiveStickerIntro(false);
  setFiveStickerIntroChrome(false);
  const drillType = kind === 'edge' ? DrillType.EDGE_NOTATION_DRILL : DrillType.CORNER_NOTATION_DRILL;
  const catalog = (kind === 'edge' ? await loadEdgePieces() : await loadCornerPieces())
    .map(piece => reviewStickerFromPiece(kind, piece));
  const events = await loadReviewEvents();
  const today = localDateString(new Date());
  const owner = currentOwner() ?? 'guest';
  const selected = selectReviewSet({
    catalog,
    records: reduceReviewEvents(events).filter(record => record.kind === kind && record.scheme === SCHEME_VERSION),
    localDate: today,
    seed: `${owner}|${today}|${kind}|${SCHEME_VERSION}`
  });
  const pieces = selected.pieces.map(sticker => ({
    colors: sticker.colors as EdgePiece['colors'] | CornerPiece['colors'],
    notation: sticker.letter
  })) as (EdgePiece | CornerPiece)[];
  await handleStartNotationSession(drillType, { pieces, persist: true, review: true });
}

async function handleStartNotationSession(
  drillType: DrillType.EDGE_NOTATION_DRILL | DrillType.CORNER_NOTATION_DRILL,
  options: { pieces?: (EdgePiece | CornerPiece)[]; persist?: boolean; review?: boolean } = {}
): Promise<void> {
  try {
    lastStartedDrill = drillType;
    lastSavedNotationSession = null;
    notationLessonFirstAnswer = false;
    if (!options.pieces) lastNotationWasShort = Boolean(notationCountFromUrl());
    const count = options.pieces ? undefined : notationCountFromUrl();
    const session = await createNotationSession(drillType, {
      count,
      pieces: options.pieces,
      persist: options.persist,
      review: options.review
    });
    beginJourneyAttempt(drillType, undefined, { selection: 'automatic' });
    recordJourneyStart();
    currentPieceIndex = 0;
    isNotationSubmitting = false;
    clearNotationAdvanceTimeout();
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      session_type: 'notation',
      session_id: session.id
    });
    noteReferredDrillStarted(drillType);
    
    showScreen('notation-screen');
    displayCurrentPiece();
    void paintFiveStickerIntro();
    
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
    noteReferredDrillStarted(drillType);
    
    // Render the tracing screen
    beginJourneyAttempt(drillType, undefined, { selection: 'automatic' });
    recordJourneyStart();
    tracingRenderer.renderTracingScreen(drillType);
    showScreen('tracing-screen');
    focusPracticeField(document.getElementById('tracing-sequence'));
    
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
  recordJourneyCancel();
  // Clear tracing renderer state
  tracingRenderer = null;
  
  // Clear keyboard callbacks
  clearKeyboardCallbacks();
  
  // Go back to drill page
  router.navigate('/drill');
}

// Smart Cube Handlers
function handleStartSmartCubeDrill(
  drillType: DrillType.ALGORITHM_DRILL | DrillType.LETTER_EXECUTION | DrillType.BLIND_SEQUENCE,
  letterCount: number
): void {
  if (!validatePairCount(letterCount, drillType).valid) {
    showNotification(drillType === DrillType.ALGORITHM_DRILL ? 'Invalid repetition count' : 'Invalid letter count', 'error');
    return;
  }
  lastStartedDrill = drillType;
  recordDrillSetup(drillType);
  showScreen('smart-cube-screen');
  startSmartCubeDrill({ drillType, letterCount, onExit: () => router.navigate('/drill') });
}

// Color Memorization Handlers
async function handleStartColorMemorizationSession(drillType: DrillType.EDGE_MEMORIZATION | DrillType.CORNER_MEMORIZATION): Promise<void> {
  const input = document.getElementById('pair-count') as HTMLInputElement;
  const pieceCount = parseInt(input.value, 10) || 12;
  
  try {
    const session = await createColorMemorizationSession(drillType, pieceCount);
    beginJourneyAttempt(drillType, undefined, { selection: 'explicit' });
    recordJourneyStart();
    currentColorMemorizationPieceIndex = 0;
    currentColorMemorizationTimer = 0;
    
    // Track training session start
    trackEvent('training_session_start', {
      drill_type: drillType,
      session_type: 'color_memorization',
      piece_count: pieceCount,
      session_id: session.id
    });
    noteReferredDrillStarted(drillType);
    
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
    recordFirstAction();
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
  recordFirstAnswer();
  
  const quality = parseInt((qualityRadios[0] as HTMLInputElement).value, 10);
  
  const metric = getQualityMetric(session.drillType);
  if (!validateQualityRating(quality, metric)) {
    showNotification('Invalid quality rating', 'error');
    return;
  }
  
  const isFirstGrade = !session.gradedAt;
  const completedSession = gradeColorMemorizationSession(userRecall, quality);
  if (isFirstGrade) {
    trackTrainingSessionComplete(completedSession.drillType, {
      session_type: 'color_memorization',
      accuracy: completedSession.recallValidation?.accuracy || 0,
      quality_rating: quality,
      total_time: completedSession.totalTime,
      piece_count: completedSession.pieceCount,
      session_id: completedSession.id,
      activity_id: completedSession.id
    }, getAuthState().isAuthenticated);
    noteReferredDrillCompleted(completedSession.drillType);
  }
  if (completedSession.recallValidation) {
    renderRecallFeedback(completedSession.recallValidation);
  }
  lastResultOrigin = {
    lesson: Boolean(getActiveLessonNumber()),
    plan: /activity=daily-(plan|drill)/.test(window.location.search)
  };
  paintRatedSummary(completedSession);
  paintSaveStatus('rating-save-status', 'saving');
  document.getElementById('save-btn')?.classList.add('hidden');
  document.getElementById('discard-btn')?.classList.add('hidden');
  document.getElementById('empty-recall-btn')?.classList.add('hidden');
  try {
    await persistColorMemorizationSession();
    lastSavedRatedSession = completedSession;
    const rankMessage = await rankMessageAfterSave(() => getSessionRank(completedSession));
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
    recordJourneyCancel();
    router.navigate('/drill');
    clearKeyboardCallbacks();
  }
}

function setFiveStickerIntroChrome(active: boolean): void {
  const screen = document.getElementById('notation-screen');
  screen?.classList.toggle('five-sticker-intro', active);
  const panel = document.getElementById('notation-five-intro');
  if (panel) {
    panel.hidden = !active;
    panel.classList.toggle('hidden', !active);
  }
  const stickerHint = document.getElementById('notation-sticker-hint');
  if (stickerHint) {
    stickerHint.hidden = active;
    stickerHint.classList.toggle('hidden', active);
  }
}

async function paintFiveStickerIntro(): Promise<void> {
  const active = fiveStickerIntroActive();
  setFiveStickerIntroChrome(active);
  const hint = document.getElementById('notation-five-hint');
  if (hint) hint.textContent = SPEFFZ_HINT_RULE;
  if (!active) return;
  const edges = await loadEdgePieces();
  const sample = edges.find(edge => edge.colors[0] === 'white' && edge.colors[1] === 'blue') ?? edges[0];
  if (!sample) return;
  const copy = fiveStickerIntroCopy({
    colors: sample.colors,
    letter: sample.notation,
    highlighted: sample.colors[0]
  });
  const orientation = document.getElementById('notation-five-orientation');
  const example = document.getElementById('notation-five-example');
  if (orientation) orientation.textContent = copy.orientation;
  if (example) example.textContent = copy.example;
  if (hint) hint.textContent = copy.hint;
}

function displayCurrentPiece(): void {
  const session = getActiveNotationSession();
  if (!session) return;
  
  const piece = getCurrentPiece(currentPieceIndex);
  if (!piece) return;

  const hint = document.getElementById('notation-speffz-hint');
  if (hint instanceof HTMLDetailsElement) hint.open = false;
  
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

  setFiveStickerIntroChrome(fiveStickerIntroActive());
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
    focusPracticeField(input);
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
  recordFirstAnswer();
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
      feedback.innerHTML = `✗ Incorrect. Your answer: <strong>${shownGuess}</strong>. Correct: <strong>${shownAnswer}</strong> (${elapsed.toFixed(2)}s)`;
    }
  }
  
  // Wait 1 second, then show next piece or results
  clearNotationAdvanceTimeout();
  notationAdvanceTimeout = window.setTimeout(() => {
    notationAdvanceTimeout = null;
    currentPieceIndex++;
    const live = getActiveNotationSession();
    if (live && currentPieceIndex < live.totalPieces) {
      displayCurrentPiece();
    } else {
      void showNotationResults();
    }
  }, 1000);
}

function notationCountFromUrl(): number | undefined {
  const drillType = lastStartedDrill === DrillType.CORNER_NOTATION_DRILL
    ? DrillType.CORNER_NOTATION_DRILL
    : DrillType.EDGE_NOTATION_DRILL;
  const count = validatedDrillCount(drillType, new URLSearchParams(window.location.search).get('count'));
  return count < 24 ? count : undefined;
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

async function showNotationResults(): Promise<void> {
  const activeSession = getActiveNotationSession();
  if (!activeSession) return;

  isNotationSubmitting = false;
  clearNotationAdvanceTimeout();
  
  // Stop any running timer
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  
  // Grade before showing results (without saving yet)
  const isFirstGrade = !activeSession.gradedAt;
  const session = gradeNotationSession();

  lastNotationMistakes = missedNotationPieces(session, getActivePieces());
  lastNotationWasShort = Boolean(notationCountFromUrl()) || lastNotationWasShort;
  
  renderNotationResults(session);
  const preview = [
    ...(await loadReviewEvents()),
    ...readReviewEvents(currentOwner()).filter(event => event.tentative).map(event => ({ ...event, tentative: false }))
  ];
  const records = reduceReviewEvents(preview);
  const today = localDateString(new Date());
  const upcoming = records.map(record => record.nextDueDate).filter((date): date is string => Boolean(date && date >= today)).sort()[0] ?? null;
  renderReviewOutcome({
    correctCount: session.correctCount,
    totalPieces: session.totalPieces,
    nextDueDate: upcoming,
    missedLetters: session.attempts.filter(attempt => !attempt.isCorrect).map(attempt => attempt.correctAnswer)
  });
  if (isFirstGrade) {
    trackTrainingSessionComplete(session.drillType, {
      session_type: 'notation',
      accuracy: session.accuracy || 0,
      total_pieces: session.totalPieces,
      correct_count: session.correctCount,
      session_id: session.id,
      activity_id: session.id,
      ...(session.isCorrection ? { is_correction: true } : {})
    }, getAuthState().isAuthenticated);
    if (!session.isCorrection) noteReferredDrillCompleted(session.drillType);
  }
  document.getElementById('notation-registration-prompt-container')?.classList.add('hidden');
  document.getElementById('notation-recommendation')?.classList.add('hidden');
  document.getElementById('notation-review-panel')?.classList.add('hidden');
  const history = await loadCoachInput().catch(() => null);
  const earlierNotation = (history?.notationSessions ?? []).filter(row => row.id !== session.id);
  const earlierSessions = history?.sessions ?? [];
  renderResultsCoach('results-coach', {
    hasBaseline: earlierNotation.length + earlierSessions.length > 0,
    nextDueDate: upcoming,
    pendingSync: getAuthState().isAuthenticated
  });

  const milestone = document.getElementById('notation-short-milestone');
  const unsaved = !notationSessionPersists();
  lastSavedNotationSession = null;
  milestone?.classList.toggle('hidden', !(lastNotationWasShort && session.totalPieces === 5));
  lastResultOrigin = {
    lesson: Boolean(getActiveLessonNumber()),
    plan: /activity=daily-(plan|drill)/.test(window.location.search)
  };
  const summary = paintResultSummary('notation-result-summary', {
    correctCount: session.correctCount,
    totalCount: session.totalPieces,
    accuracy: session.accuracy,
    missedLetters: session.attempts.filter(attempt => !attempt.isCorrect).map(attempt => attempt.correctAnswer),
    drillType: session.drillType,
    totalPieces: session.totalPieces,
    averageTimeSeconds: session.averageTime,
    totalTimeSeconds: session.totalTime,
    isCorrection: session.isCorrection,
    isReview: session.isReview,
    nextDueDate: upcoming
  });
  focusResultSummary(summary);
  const feedbackHost = document.getElementById('notation-drill-feedback');
  if (feedbackHost) {
    if (unsaved) {
      feedbackHost.replaceChildren();
    } else {
      mountDrillFeedback(feedbackHost, {
        sourceKind: 'notation',
        sourceId: session.id,
        drillType: session.drillType,
        sessionNotes: session.notes
      });
    }
  }
  mountResultProductFeedback(document.getElementById('notation-product-feedback'), session.drillType);
  mountResultShare(document.getElementById('notation-native-share'), {
    drill: session.drillType,
    count: session.totalPieces
  }, buildResultCardFromNotation(session));
  document.getElementById('notation-result-card')?.replaceChildren();
  document.getElementById('undo-result-btn')?.classList.add('hidden');
  const lesson = Boolean(getActiveLessonNumber());
  document.getElementById('result-continue-btn')?.classList.toggle('hidden', lesson);
  if (unsaved) {
    paintSaveStatus('result-save-status', 'saved-device');
    document.getElementById('result-save-status')!.textContent = 'Practice only. This retry is not saved.';
    showNotationLessonActions(session);
    if (!lesson) {
      document.getElementById('notation-lesson-actions')?.classList.add('hidden');
    }
  } else {
    document.getElementById('notation-lesson-actions')?.classList.add('hidden');
    document.getElementById('notation-recommendation')?.classList.add('hidden');
    document.getElementById('notation-review-panel')?.classList.add('hidden');
    await persistNotationOnce();
  }

  markFiveStickerIntro(false);
  setFiveStickerIntroChrome(false);
  showScreen('notation-results-screen');
  focusResultSummary(document.getElementById('notation-result-summary') ?? summary);
  
  // Clear keyboard callbacks
  clearKeyboardCallbacks();
}

let notationSaveInFlight = false;

async function persistNotationOnce(): Promise<void> {
  if (notationSaveInFlight) return;
  notationSaveInFlight = true;
  paintSaveStatus('result-save-status', 'saving');
  document.getElementById('retry-save-notation-btn')?.classList.add('hidden');
  try {
    const completedSession = getActiveNotationSession()
      ? await persistNotationSession()
      : lastSavedNotationSession;
    if (!completedSession) throw new Error('No graded notation session to save');
    lastSavedNotationSession = completedSession;
    lastResultSavedAt = Date.now();
    void notePlanActivity({
      id: completedSession.id,
      drillType: completedSession.drillType,
      kind: completedSession.isReview ? 'review' : 'drill'
    });
    document.getElementById('undo-result-btn')?.classList.toggle('hidden', Boolean(completedSession.isCorrection));
    persistMountedFeedback('notation-drill-feedback', 'notation', completedSession.id, completedSession.drillType);
    paintSaveStatus('result-save-status', currentSaveStatus(getAuthState().isAuthenticated, false, false));
    if (getAuthState().isAuthenticated) {
      const synced = await syncPracticeActivities().catch(() => false);
      paintSaveStatus('result-save-status', currentSaveStatus(true, !synced, false));
    }
    if (getActiveLessonNumber()) {
      document.getElementById('result-continue-btn')?.classList.add('hidden');
      showNotationLessonActions(completedSession);
    } else {
      document.getElementById('result-continue-btn')?.classList.remove('hidden');
    }
    await refreshRegistrationInvitations();
    await rankMessageAfterSave(() => getNotationSessionRank(completedSession));
  } catch (error) {
    console.error('Error saving notation session:', error);
    paintSaveStatus('result-save-status', 'failed');
    document.getElementById('retry-save-notation-btn')?.classList.remove('hidden');
    const graded = getActiveNotationSession() ?? lastSavedNotationSession;
    if (graded) {
      void notePlanActivity({
        id: graded.id,
        drillType: graded.drillType,
        kind: graded.isReview ? 'review' : 'drill'
      });
    }
    showSaveRecovery('notation');
  } finally {
    notationSaveInFlight = false;
  }
}

async function handleSaveNotation(): Promise<void> {
  await persistNotationOnce();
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
    clearAllFeedbackDrafts();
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
    recordJourneyCancel();
    markFiveStickerIntro(false);
    setFiveStickerIntroChrome(false);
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

if (typeof window !== 'undefined') {
  (window as Window & { __bldAppReady?: boolean }).__bldAppReady = true;
}

// Initialize app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp);
} else {
  initializeApp();
}


