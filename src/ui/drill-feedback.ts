/**
 * One optional private-note form for every graded drill result.
 * Collapsed until requested. Saved notes show a compact summary.
 * Renders tags and notes as text. Never writes innerHTML from learner input.
 */

import { DrillType } from '../types.js';
import { currentOwner } from '../services/practice-activity-sync.js';
import {
  displayFeedbackNote,
  feedbackNextStep,
  tagsForDrill,
  validateFeedback,
  type FeedbackSourceKind
} from '../services/drill-feedback.js';
import {
  clearFeedbackDraft,
  deleteFeedback,
  findFeedback,
  readFeedbackDraft,
  saveFeedback,
  writeFeedbackDraft
} from '../storage/drill-feedback-local.js';
import { syncDrillFeedback } from '../services/drill-feedback-sync.js';

export interface MountFeedbackOptions {
  sourceKind: FeedbackSourceKind;
  sourceId: string;
  drillType: DrillType | string;
  sessionNotes?: string | null;
  persistEmpty?: boolean;
  onStored?: () => void;
}

type NoteMode = 'collapsed' | 'editing' | 'saved';

function owner(): string | null {
  return currentOwner();
}

function selectedTags(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>('input[data-feedback-tag]:checked')).map(input => input.value);
}

function savedFeedback(options: MountFeedbackOptions) {
  const existing = findFeedback(owner(), options.sourceKind, options.sourceId);
  if (!existing || existing.deleted) return null;
  if (!existing.tags.length && !existing.note) return null;
  return existing;
}

function isValidDraft(options: MountFeedbackOptions, tags: string[], note: string): boolean {
  const checked = validateFeedback({ drillType: options.drillType, tags, note });
  return checked.ok && (checked.tags.length > 0 || checked.note.length > 0 || Boolean(options.persistEmpty));
}

function detailsFor(host: HTMLElement): HTMLDetailsElement | null {
  return host.closest('details');
}

function setSummaryLabel(host: HTMLElement, saved: boolean): void {
  const details = detailsFor(host);
  const summary = details?.querySelector('summary');
  if (summary) summary.textContent = saved ? 'Private note' : 'Add a private note';
}

function paintSummary(host: HTMLElement, options: MountFeedbackOptions, onEdit: () => void): void {
  host.replaceChildren();
  host.dataset.drillFeedback = '';
  host.classList.add('drill-feedback');
  const existing = savedFeedback(options);
  const note = displayFeedbackNote({
    feedback: existing,
    sessionNotes: options.sessionNotes,
    drillType: options.drillType
  });
  const summary = document.createElement('p');
  summary.dataset.feedbackSummary = '';
  const tagText = (existing?.tags ?? [])
    .map(id => tagsForDrill(options.drillType).find(tag => tag.id === id)?.label ?? id)
    .join(', ');
  summary.textContent = [tagText, note].filter(Boolean).join(' — ') || 'Private note saved.';
  host.append(summary);

  const status = document.createElement('p');
  status.dataset.feedbackStatus = '';
  status.setAttribute('role', 'status');
  status.textContent = owner()
    ? 'Saved on this device. Waiting to sync to your account.'
    : 'Saved on this device.';
  host.append(status);

  const actions = document.createElement('div');
  actions.className = 'drill-feedback-actions';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn btn-text';
  edit.dataset.feedbackEdit = '';
  edit.textContent = 'Edit';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn btn-text';
  remove.dataset.feedbackDelete = '';
  remove.textContent = 'Remove';
  actions.append(edit, remove);
  host.append(actions);
  setSummaryLabel(host, true);
  const details = detailsFor(host);
  if (details) details.open = true;

  edit.addEventListener('click', onEdit);
  remove.addEventListener('click', () => {
    if (!window.confirm('Remove this private feedback? The drill result stays saved.')) return;
    deleteFeedback(owner(), options.sourceKind, options.sourceId);
    clearFeedbackDraft(owner(), options.sourceKind, options.sourceId);
    void syncDrillFeedback();
    options.onStored?.();
    if (!options.onStored) mountDrillFeedback(host, options);
  });
}

function paintEditor(
  host: HTMLElement,
  options: MountFeedbackOptions,
  mode: NoteMode,
  onCancel: () => void
): void {
  host.replaceChildren();
  host.dataset.drillFeedback = '';
  host.classList.add('drill-feedback');

  const heading = document.createElement('h3');
  heading.textContent = 'What did you struggle with? (optional)';
  host.append(heading);

  const existing = findFeedback(owner(), options.sourceKind, options.sourceId);
  const draft = readFeedbackDraft(owner(), options.sourceKind, options.sourceId);
  const tags = draft?.tags ?? existing?.tags ?? [];
  const noteValue = draft?.note ?? displayFeedbackNote({
    feedback: existing,
    sessionNotes: options.sessionNotes,
    drillType: options.drillType
  });

  const list = document.createElement('div');
  list.className = 'drill-feedback-tags';
  tagsForDrill(options.drillType).forEach(tag => {
    const label = document.createElement('label');
    label.className = 'drill-feedback-tag';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = tag.id;
    input.dataset.feedbackTag = tag.id;
    input.checked = tags.includes(tag.id);
    const text = document.createElement('span');
    text.textContent = tag.label;
    label.append(input, text);
    list.append(label);
  });
  host.append(list);

  const noteLabel = document.createElement('label');
  noteLabel.textContent = 'Private note (optional)';
  const note = document.createElement('textarea');
  note.rows = 3;
  note.maxLength = 500;
  note.className = 'input-field';
  note.value = noteValue;
  noteLabel.append(note);
  host.append(noteLabel);

  const suggestion = document.createElement('p');
  suggestion.dataset.feedbackSuggestion = '';
  suggestion.setAttribute('role', 'status');
  host.append(suggestion);

  const status = document.createElement('p');
  status.dataset.feedbackStatus = '';
  status.setAttribute('role', 'status');
  host.append(status);

  const actions = document.createElement('div');
  actions.className = 'drill-feedback-actions';
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn btn-secondary';
  save.dataset.feedbackSave = '';
  save.textContent = mode === 'saved' ? 'Save changes' : 'Save';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-text';
  cancel.dataset.feedbackCancel = '';
  cancel.textContent = 'Cancel';
  actions.append(save);
  if (mode === 'saved') actions.append(cancel);
  host.append(actions);

  const refreshSave = () => {
    const valid = isValidDraft(options, selectedTags(host), note.value);
    save.hidden = !valid;
    save.classList.toggle('hidden', !valid);
  };

  const persistDraft = () => {
    writeFeedbackDraft(owner(), {
      sourceKind: options.sourceKind,
      sourceId: options.sourceId,
      drillType: options.drillType,
      tags: selectedTags(host),
      note: note.value
    });
    const next = feedbackNextStep({
      drillType: options.drillType,
      tags: selectedTags(host),
      note: note.value
    });
    suggestion.textContent = next ?? '';
    refreshSave();
  };
  list.addEventListener('change', persistDraft);
  note.addEventListener('input', persistDraft);
  persistDraft();

  save.addEventListener('click', () => {
    const checked = validateFeedback({
      drillType: options.drillType,
      tags: selectedTags(host),
      note: note.value
    });
    if (!checked.ok) {
      status.textContent = checked.error ?? 'Feedback could not be saved.';
      return;
    }
    if (!checked.tags.length && !checked.note && !options.persistEmpty) {
      clearFeedbackDraft(owner(), options.sourceKind, options.sourceId);
      status.textContent = 'No feedback saved.';
      return;
    }
    try {
      saveFeedback(owner(), {
        sourceKind: options.sourceKind,
        sourceId: options.sourceId,
        drillType: options.drillType,
        tags: checked.tags,
        note: checked.note
      });
      clearFeedbackDraft(owner(), options.sourceKind, options.sourceId);
      void syncDrillFeedback();
      options.onStored?.();
      if (!options.onStored) mountDrillFeedback(host, options);
    } catch {
      status.textContent = 'Feedback is still on screen. Retry when storage is available.';
    }
  });

  cancel.addEventListener('click', onCancel);
}

export function mountDrillFeedback(host: HTMLElement, options: MountFeedbackOptions): void {
  const details = detailsFor(host);
  const existing = savedFeedback(options);
  const startEditing = () => {
    paintEditor(host, options, existing ? 'saved' : 'editing', () => {
      if (savedFeedback(options) || existing) paintSummary(host, options, startEditing);
      else {
        host.replaceChildren();
        if (details) details.open = false;
        setSummaryLabel(host, false);
      }
    });
  };

  if (existing) {
    paintSummary(host, options, startEditing);
    return;
  }

  setSummaryLabel(host, false);
  if (details && !details.open) {
    host.replaceChildren();
    host.dataset.drillFeedback = '';
    if (details.dataset.noteBound !== '1') {
      details.dataset.noteBound = '1';
      details.addEventListener('toggle', () => {
        if (details.open) mountDrillFeedback(host, options);
        else if (!savedFeedback(options)) host.replaceChildren();
      });
    }
    return;
  }
  startEditing();
}

export function renderHistoryFeedback(
  host: HTMLElement,
  options: MountFeedbackOptions & { machineSummary?: string | null }
): void {
  const paint = () => {
    host.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'session-detail-section';
    if (options.machineSummary) {
      const summaryTitle = document.createElement('h3');
      summaryTitle.textContent = 'Result summary';
      const summary = document.createElement('p');
      summary.textContent = options.machineSummary;
      wrap.append(summaryTitle, summary);
    }
    const form = document.createElement('div');
    wrap.append(form);
    host.append(wrap);
    const details = document.createElement('details');
    details.className = 'history-note-details';
    const summary = document.createElement('summary');
    summary.textContent = 'Add a private note';
    details.append(summary);
    const inner = document.createElement('div');
    details.append(inner);
    form.append(details);
    mountDrillFeedback(inner, { ...options, onStored: paint });
  };
  paint();
}
