// UI rendering components for tracing drills

import { DrillType } from '../types.js';
import { SequenceValidator } from '../services/sequence-validator.js';
import { CornerTracingValidator } from '../services/corner-tracing-validator.js';
import { generate_scramble_sequence, scramble_cube_with_tracing } from '../services/cube-scrambler.js';
import { trackTrainingSessionComplete } from '../services/analytics.js';
import { recordFirstAction, recordFirstAnswer, recordJourneyCancel, recordJourneyRetry, recordJourneyStart } from '../services/journey.js';
import { noteReferredDrillCompleted } from '../services/share-referral.js';
import { getAuthState } from '../services/auth-service.js';
import { currentOwner, recordPractice, settlePractice } from '../services/practice-activity-sync.js';
import { recordTracingResult } from '../storage/tracing-evidence-local.js';
import { syncTracingResults } from '../services/tracing-evidence-sync.js';
import { discardSession } from '../storage/storage-adapter.js';
import { deleteFeedback } from '../storage/drill-feedback-local.js';
import { syncDrillFeedback } from '../services/drill-feedback-sync.js';
import { notePlanActivity } from './daily-plan.js';
import { AnimCubeJSViewer } from './animcubejs-viewer.js';
import { mountDrillFeedback } from './drill-feedback.js';
import { mountResultProductFeedback } from './product-feedback.js';
import { mountResultShare } from './share-dialog.js';
import { buildResultCardFromTracing } from '../services/result-card.js';
import { currentSaveStatus, focusResultSummary, paintResultSummary, paintSaveStatus } from './result-chrome.js';
import { continueHrefFromSearch, undoWindowOpen } from '../services/result-summary.js';
import { focusPracticeField, resetTrainingScroll, syncTrainingChrome } from './training-chrome.js';

export class TracingRenderer {
  private sequenceValidator: SequenceValidator;
  private cornerTracingValidator: CornerTracingValidator;
  private currentScramble: string = '';
  private startTime: number = 0;
  private isActive: boolean = false;
  private hasGradedAttempt: boolean = false;
  /** The scramble whose solution was already shown. Tracing it again is a correction. */
  private revealedScramble: string | null = null;
  private lastResultId: string | null = null;
  private lastSavedAt = 0;
  private animCubeJSViewer: AnimCubeJSViewer | null = null;

  constructor() {
    this.sequenceValidator = new SequenceValidator();
    this.cornerTracingValidator = new CornerTracingValidator();
  }

  /**
   * Render the tracing drill screen
   */
  public renderTracingScreen(drillType: DrillType): void {
    const container = document.getElementById('tracing-screen') as HTMLElement;
    if (!container) return;

    // Generate a new scramble (shorter for easier tracing)
    this.currentScramble = generate_scramble_sequence(6); // 6 moves
    this.startTime = Date.now();
    this.isActive = true;
    this.hasGradedAttempt = false;

    const isCornerDrill = drillType === DrillType.CORNER_TRACING_DRILL;
    const drillName = isCornerDrill ? 'Corner Tracing' : 'Edge Tracing';
    const instructionText = isCornerDrill 
      ? 'Trace the corner cycles from the scramble below. Enter the letter sequence that represents the corner movements.'
      : 'Trace the edge cycles from the scramble below. Enter the letter sequence that represents the edge movements.';

    container.innerHTML = `
      <div class="tracing-drill-container practice-stage">
        <div class="tracing-header training-toolbar practice-toolbar">
          <h2>${drillName} Drill</h2>
          <div class="timer" id="tracing-timer">00:00</div>
          <button id="back-to-menu" class="btn btn-secondary" type="button">Back to Menu</button>
        </div>
        
        <div class="tracing-content">
          <div class="practice-body">
          <div class="scramble-display">
            <h3>Scramble:</h3>
            <div class="scramble-string" id="scramble-string">${this.currentScramble}</div>
          </div>
          
          <div class="cube-3d-container">
            <div id="cube-3d-viewer"></div>
          </div>
          
          <div class="instruction">
            <p>${instructionText}</p>
          </div>
          </div>
          
          <div class="practice-actions">
          <div class="tracing-input">
            <label for="tracing-sequence">Your ${isCornerDrill ? 'Corner' : 'Edge'} Sequence:</label>
            <textarea 
              id="tracing-sequence"
              class="input-field"
              placeholder="Enter letter sequence (e.g., a b c d e f)"
              rows="3"
            ></textarea>
          </div>
          
          <div class="tracing-actions">
            <button id="submit-tracing" class="btn btn-primary">Submit</button>
            <button id="new-scramble" class="btn btn-secondary">New Scramble</button>
          </div>
          </div>
        </div>
        
        <div class="tracing-results" id="tracing-results" style="display: none;">
          <!-- Results will be populated here -->
        </div>
      </div>
    `;

    this.attachTracingEventListeners(drillType);
    this.startTracingTimer();
    this.initializeAnimCubeJSViewer();
    syncTrainingChrome('tracing-screen');
    this.focusInput();
  }

  /**
   * Initialize AnimCubeJS viewer
   */
  private async initializeAnimCubeJSViewer(): Promise<void> {
    try {
      // Create AnimCubeJS viewer
      this.animCubeJSViewer = new AnimCubeJSViewer({
        containerId: 'cube-3d-viewer',
        width: 180,
        height: 180,
        backgroundColor: '#f5f5f5',
        enableControls: true,
        enableAnimations: true,
        size: 140,
        bgColor: '#f5f5f5',
        scheme: 'WOBGRY',
        edit: false,
        buttons: true,
        sliders: true,
        colors: 'WOBGRY',
        speed: 1
      });

      // Initialize the viewer
      await this.animCubeJSViewer.initialize();

      // Wait longer for AnimCubeJS to be fully ready and rendered
      await new Promise(resolve => setTimeout(resolve, 500));

      // Apply the scramble using initmove parameter
      console.log('Applying initial scramble to visual cube:', this.currentScramble);
      await this.animCubeJSViewer.applyScrambleAsInitMove(this.currentScramble);

      // Wait a bit more to ensure the scramble is visually applied
      await new Promise(resolve => setTimeout(resolve, 200));

    } catch (error) {
      console.error('Failed to initialize AnimCubeJS viewer:', error);
    }
  }

  /**
   * Attach event listeners for tracing drill
   */
  private attachTracingEventListeners(drillType: DrillType): void {
    const submitButton = document.getElementById('submit-tracing');
    const newScrambleButton = document.getElementById('new-scramble');
    const backButton = document.getElementById('back-to-menu');
    const sequenceInput = document.getElementById('tracing-sequence') as HTMLTextAreaElement;

    if (submitButton) {
      submitButton.addEventListener('click', () => {
        this.handleTracingSubmission(drillType);
      });
    }

    if (newScrambleButton) {
      newScrambleButton.addEventListener('click', async () => {
        await this.generateNewScramble();
      });
    }

    if (backButton) {
      backButton.addEventListener('click', () => {
        this.goBackToMenu();
      });
    }

    if (sequenceInput) {
      sequenceInput.addEventListener('input', () => {
        if (sequenceInput.value.trim()) recordFirstAction();
      });
      sequenceInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
          this.handleTracingSubmission(drillType);
        }
      });
    }
  }

  /**
   * Handle tracing submission and validation
   */
  private async handleTracingSubmission(drillType: DrillType): Promise<void> {
    const sequenceInput = document.getElementById('tracing-sequence') as HTMLTextAreaElement;
    const resultsDiv = document.getElementById('tracing-results');
    
    if (!sequenceInput || !resultsDiv) return;

    const userSequence = sequenceInput.value.trim();
    if (!userSequence) {
      this.showNotification('Please enter a sequence before submitting.', 'error');
      return;
    }
    if (this.hasGradedAttempt) return;

    recordFirstAction();
    recordFirstAnswer();
    this.isActive = false;
    this.hasGradedAttempt = true;
    const endTime = Date.now();
    const totalTime = Math.round((endTime - this.startTime) / 1000);

    try {
      let validationResult;
      
      if (drillType === DrillType.CORNER_TRACING_DRILL) {
        validationResult = this.cornerTracingValidator.scrambleAndValidateCorners(
          this.currentScramble, 
          userSequence
        );
      } else {
        validationResult = this.sequenceValidator.scrambleAndValidate(
          this.currentScramble, 
          userSequence
        );
      }

      const isCorrection = this.revealedScramble === this.currentScramble;
      this.revealedScramble = this.currentScramble;
      const activity = recordPractice(isCorrection ? { kind: 'correction', drillType } : { kind: 'drill', drillType, outcome: 'graded' });
      if (drillType === DrillType.EDGE_TRACING_DRILL || drillType === DrillType.CORNER_TRACING_DRILL) {
        recordTracingResult(currentOwner(), {
          id: activity.id,
          drillType,
          scramble: this.currentScramble,
          isCorrect: Boolean(validationResult.isValid),
          isCorrection
        });
        this.lastResultId = isCorrection ? null : activity.id;
        this.lastSavedAt = Date.now();
        if (!isCorrection) settlePractice(activity.id, 'saved');
      }
      this.displayTracingResults(validationResult, totalTime, drillType);
      if (drillType === DrillType.EDGE_TRACING_DRILL || drillType === DrillType.CORNER_TRACING_DRILL) {
        if (this.lastResultId) {
          const host = document.getElementById('tracing-drill-feedback') ?? document.createElement('div');
          host.id = 'tracing-drill-feedback';
          document.getElementById('tracing-note-body')?.append(host);
          mountDrillFeedback(host, {
            sourceKind: 'tracing',
            sourceId: this.lastResultId,
            drillType
          });
        }
        const productHost = document.createElement('div');
        productHost.id = 'tracing-product-feedback';
        document.getElementById('tracing-results')?.append(productHost);
        mountResultProductFeedback(productHost, drillType);
        const shareHost = document.createElement('div');
        shareHost.id = 'tracing-native-share';
        document.getElementById('tracing-results')?.append(shareHost);
        mountResultShare(shareHost, { drill: drillType }, buildResultCardFromTracing({
          drillType,
          isCorrect: Boolean(validationResult.isValid),
          score: validationResult.score,
          totalTime,
          isCorrection,
          scramble: this.currentScramble
        }));
        void this.persistTracingSave();
        void notePlanActivity({ id: activity.id, drillType, kind: 'drill' });
      }
      trackTrainingSessionComplete(drillType, {
        session_type: 'tracing',
        accuracy: validationResult.score ?? 0,
        total_time: totalTime,
        ...(isCorrection ? { is_correction: true } : {})
      }, getAuthState().isAuthenticated);
      if (!isCorrection) noteReferredDrillCompleted(drillType);
    } catch (error) {
      this.showNotification(`Validation error: ${error}`, 'error');
    }
  }

  /**
   * Display tracing results
   */
  private displayTracingResults(result: any, totalTime: number, drillType: DrillType): void {
    const resultsDiv = document.getElementById('tracing-results');
    if (!resultsDiv) return;

    const isCornerDrill = drillType === DrillType.CORNER_TRACING_DRILL;
    const pieceType = isCornerDrill ? 'corner' : 'edge';
    const pieceTypePlural = isCornerDrill ? 'corners' : 'edges';

    const successClass = result.isValid ? 'success' : 'error';
    const statusText = result.isValid ? 'Correct!' : 'Incorrect';
    const scoreText = `Score: ${result.score}%`;

    const correct = result.isValid ? 1 : 0;
    resultsDiv.innerHTML = `
      <div class="tracing-results-content">
        <div id="tracing-result-summary" class="card" tabindex="-1"></div>
        <p id="tracing-save-status" data-save-status role="status"></p>
        <div class="results-actions">
          <button id="tracing-continue-btn" class="btn btn-primary" type="button">Continue</button>
          <button id="tracing-practice-again-btn" class="btn btn-secondary" type="button">Practice again</button>
          <button id="retry-save-tracing-btn" class="btn btn-secondary hidden" type="button">Retry save</button>
          <button id="tracing-undo-btn" class="btn btn-text ${this.lastResultId ? '' : 'hidden'}" type="button" data-undo-result>Undo save</button>
          <button id="try-again" class="btn btn-text">Try Again</button>
          <button id="new-scramble-results" class="btn btn-secondary">New Scramble</button>
          <button id="back-to-menu-results" class="btn btn-secondary">Back to Menu</button>
        </div>
        <details id="tracing-result-review" class="card">
          <summary>Review answers</summary>
          <div class="results-header ${successClass}">
            <h3>${statusText}</h3>
            <p>${scoreText} | Elapsed ${totalTime}s (informational)</p>
          </div>
          <div class="results-details">
            <div class="correct-solution-section">
              <h4>✅ Correct Solution:</h4>
              <div class="sequence-display correct-solution">${result.expectedSequence || 'No solution available'}</div>
              <p class="solution-hint">This is what you should have traced:</p>
            </div>
            <div class="sequence-comparison">
              <div class="sequence-item">
                <h4>Your Sequence:</h4>
                <div class="sequence-display user-sequence">${result.userSequence || 'None'}</div>
              </div>
            </div>
            ${result.errors && result.errors.length > 0 ? `
              <div class="errors-section">
                <h4>Issues Found:</h4>
                <ul class="error-list">
                  ${result.errors.map((error: string) => `<li>${error}</li>`).join('')}
                </ul>
              </div>
            ` : ''}
            ${result.edgesInPosition && result.edgesInPosition.length > 0 ? `
              <div class="position-info">
                <h4>${pieceTypePlural.charAt(0).toUpperCase() + pieceTypePlural.slice(1)} in Position:</h4>
                <div class="position-list">${result.edgesInPosition.join(', ')}</div>
              </div>
            ` : ''}
            ${result.flippedEdges && result.flippedEdges.length > 0 ? `
              <div class="orientation-info">
                <h4>${isCornerDrill ? 'Twisted' : 'Flipped'} ${pieceTypePlural.charAt(0).toUpperCase() + pieceTypePlural.slice(1)}:</h4>
                <div class="orientation-list">${result.flippedEdges.join(', ')}</div>
              </div>
            ` : ''}
          </div>
        </details>
        <details id="tracing-note-details" class="card">
          <summary>Add a private note</summary>
          <div id="tracing-note-body"></div>
        </details>
      </div>
    `;

    const summary = paintResultSummary('tracing-result-summary', {
      correctCount: correct,
      totalCount: 1,
      accuracy: result.isValid ? 100 : 0,
      drillType,
      totalTimeSeconds: totalTime
    });
    focusResultSummary(summary);
    paintSaveStatus('tracing-save-status', currentSaveStatus(getAuthState().isAuthenticated, getAuthState().isAuthenticated, false));

    resultsDiv.style.display = 'block';
    resetTrainingScroll();
    syncTrainingChrome('tracing-screen');

    // Attach event listeners for result actions
    this.attachResultsEventListeners(drillType);
  }

  private async persistTracingSave(): Promise<void> {
    paintSaveStatus('tracing-save-status', 'saving');
    document.getElementById('retry-save-tracing-btn')?.classList.add('hidden');
    try {
      const synced = await syncTracingResults();
      const authenticated = getAuthState().isAuthenticated;
      paintSaveStatus('tracing-save-status', currentSaveStatus(authenticated, authenticated && !synced, false));
    } catch (error) {
      console.error('Tracing save failed:', error);
      paintSaveStatus('tracing-save-status', 'failed');
      document.getElementById('retry-save-tracing-btn')?.classList.remove('hidden');
    }
  }

  /**
   * Attach event listeners for results screen
   */
  private attachResultsEventListeners(drillType: DrillType): void {
    const tryAgainButton = document.getElementById('try-again');
    const newScrambleButton = document.getElementById('new-scramble-results');
    const backButton = document.getElementById('back-to-menu-results');

    if (tryAgainButton) {
      tryAgainButton.addEventListener('click', () => {
        this.clearResults();
        this.focusInput();
      });
    }

    if (newScrambleButton) {
      newScrambleButton.addEventListener('click', async () => {
        await this.generateNewScramble();
      });
    }

    if (backButton) {
      backButton.addEventListener('click', () => {
        this.goBackToMenu();
      });
    }

    document.getElementById('tracing-continue-btn')?.addEventListener('click', () => {
      window.location.href = continueHrefFromSearch(window.location.search);
    });
    document.getElementById('tracing-practice-again-btn')?.addEventListener('click', () => {
      recordJourneyRetry();
      void this.generateNewScramble().then(() => recordJourneyStart());
    });
    document.getElementById('retry-save-tracing-btn')?.addEventListener('click', () => {
      void this.persistTracingSave();
    });
    document.getElementById('tracing-undo-btn')?.addEventListener('click', () => {
      void this.undoTracingResult();
    });
  }

  private async undoTracingResult(): Promise<void> {
    if (!this.lastResultId) return;
    if (!undoWindowOpen(this.lastSavedAt)) {
      this.showNotification('Undo is only available for 15 minutes after the save.', 'error');
      return;
    }
    if (!window.confirm('Undo save? Only this result will be removed.')) return;
    try {
      await discardSession('tracing', this.lastResultId);
      settlePractice(this.lastResultId, 'discarded');
      deleteFeedback(currentOwner(), 'tracing', this.lastResultId);
      void syncDrillFeedback();
      window.location.href = '/stats';
    } catch (error) {
      console.error('Undo failed:', error);
      this.showNotification('Could not undo the save. Retry when you are online.', 'error');
    }
  }

  /**
   * Generate a new scramble
   */
  private async generateNewScramble(): Promise<void> {
    this.currentScramble = generate_scramble_sequence(6);
    this.startTime = Date.now();
    this.isActive = true;
    this.hasGradedAttempt = false;

    const scrambleElement = document.getElementById('scramble-string');
    const sequenceInput = document.getElementById('tracing-sequence') as HTMLTextAreaElement;
    const resultsDiv = document.getElementById('tracing-results');

    if (scrambleElement) {
      scrambleElement.textContent = this.currentScramble;
    }

    if (sequenceInput) {
      sequenceInput.value = '';
    }

    if (resultsDiv) {
      resultsDiv.style.display = 'none';
    }
    syncTrainingChrome('tracing-screen');

    // Apply the new scramble to the visual cube using initmove
    if (this.animCubeJSViewer) {
      try {
        await this.animCubeJSViewer.applyScrambleAsInitMove(this.currentScramble);
        console.log('Applied new scramble to visual cube as initmove:', this.currentScramble);
      } catch (error) {
        console.error('Failed to apply scramble to visual cube:', error);
      }
    }

    this.focusInput();
  }

  /**
   * Clear results and reset for new attempt
   */
  private clearResults(): void {
    this.hasGradedAttempt = false;
    this.isActive = true;
    const resultsDiv = document.getElementById('tracing-results');
    const sequenceInput = document.getElementById('tracing-sequence') as HTMLTextAreaElement;

    if (resultsDiv) {
      resultsDiv.style.display = 'none';
    }

    if (sequenceInput) {
      sequenceInput.value = '';
    }
    syncTrainingChrome('tracing-screen');
  }

  /**
   * Focus the input field
   */
  private focusInput(): void {
    const sequenceInput = document.getElementById('tracing-sequence') as HTMLTextAreaElement | null;
    focusPracticeField(sequenceInput);
  }

  /**
   * Start the tracing timer
   */
  private startTracingTimer(): void {
    const timerElement = document.getElementById('tracing-timer');
    if (!timerElement) return;

    const updateTimer = () => {
      if (!this.isActive) return;

      const elapsed = Math.floor((Date.now() - this.startTime) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      
      timerElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      
      setTimeout(updateTimer, 1000);
    };

    updateTimer();
  }

  /**
   * Go back to main menu
   */
  private goBackToMenu(): void {
    if (this.isActive) recordJourneyCancel();
    window.location.href = '/drill';
  }

  /**
   * Show notification
   */
  private showNotification(message: string, type: 'success' | 'error' | 'info' = 'info'): void {
    // Simple notification implementation
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      padding: 10px 20px;
      background: ${type === 'error' ? '#f44336' : type === 'success' ? '#4caf50' : '#2196f3'};
      color: white;
      border-radius: 4px;
      z-index: 1000;
      max-width: 300px;
    `;

    document.body.appendChild(notification);

    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 3000);
  }

  /**
   * Dispose of AnimCubeJS viewer resources
   */
  public dispose(): void {
    if (this.animCubeJSViewer) {
      this.animCubeJSViewer.dispose();
      this.animCubeJSViewer = null;
    }
  }
}
