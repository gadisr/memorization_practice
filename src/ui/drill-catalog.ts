import { catalogDrillLabel, DRILL_GROUPS, drillHref, drillView } from '../services/drill-catalog.js';
import { DrillType } from '../types.js';
import { getDrillConfig, isSmartCubeDrill } from '../config/drill-config.js';
import { validatedDrillCount } from '../services/drill-count.js';

const cardClass = 'rounded-xl border border-white/10 bg-[#161d2b] text-left overflow-hidden';

function descriptor(title: string, description: string, iconName: string): HTMLElement {
  const row = document.createElement('span');
  row.className = 'flex min-w-0 flex-1 items-center gap-3';
  const icon = document.createElement('span');
  icon.className = 'material-symbols-outlined flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = iconName;
  const copy = document.createElement('span');
  copy.className = 'min-w-0 flex-1';
  const name = document.createElement('span');
  name.className = 'block text-base font-bold text-white';
  name.textContent = title;
  const detail = document.createElement('span');
  detail.className = 'mt-1 block text-sm leading-snug text-gray-400';
  detail.textContent = description;
  copy.append(name, detail);
  row.append(icon, copy);
  return row;
}

function addGroup(root: HTMLElement, group: typeof DRILL_GROUPS[number]): void {
  const details = document.createElement('details');
  details.className = cardClass + ' group';
  details.dataset.drillGroup = group.title;
  const summary = document.createElement('summary');
  summary.className = 'flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary';
  const arrow = document.createElement('span');
  arrow.className = 'material-symbols-outlined text-gray-400 group-open:rotate-180';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = 'expand_more';
  summary.append(descriptor(group.title, group.description, group.icon), arrow);
  const links = document.createElement('div');
  links.className = 'border-t border-white/10 px-4 py-2';
  for (const drill of group.drills) {
    const link = document.createElement('a');
    link.href = drillHref(drill);
    link.dataset.drillChoice = drill;
    link.className = 'flex min-h-11 items-center justify-between gap-2 rounded px-2 py-2 text-sm font-medium text-white hover:bg-white/5 hover:text-primary';
    link.textContent = catalogDrillLabel(drill);
    links.append(link);
  }
  details.append(summary, links);
  root.append(details);
}

function activityLink(root: HTMLElement, id: string, href: string, title: string, description: string, iconName: string): void {
  const link = document.createElement('a');
  link.id = id;
  link.href = href;
  link.className = cardClass + ' flex items-center gap-3 p-4 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';
  const arrow = document.createElement('span');
  arrow.className = 'material-symbols-outlined text-gray-400';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = 'chevron_right';
  link.append(descriptor(title, description, iconName), arrow);
  root.append(link);
}

export function renderDrillCatalog(): void {
  const root = document.getElementById('drill-catalog-choices');
  if (!root || root.childElementCount) return;
  DRILL_GROUPS.slice(0, 3).forEach(group => addGroup(root, group));
  activityLink(root, 'sticker-review-chooser', '/drill?activity=sticker-review',
    'Sticker review', 'Eight letters · about two minutes', 'repeat');
  activityLink(root, 'blindfold-solve-chooser', '/drill?activity=blindfold-solve',
    'Blindfold Solve Practice', 'Use an ordinary cube and record your attempt', 'timer');
  addGroup(root, DRILL_GROUPS[3]);
}

export function renderDrillView(search: string): void {
  const view = drillView(search);
  const ids = {
    daily: 'daily-drill-view', plan: 'plan-view', catalog: 'drill-browser', setup: 'drill-configuration', review: 'sticker-review-panel',
    solve: 'blindfold-solve-activity'
  } as const;
  for (const [name, id] of Object.entries(ids)) {
    const root = document.getElementById(id);
    if (!root) continue;
    root.hidden = name !== view;
    root.classList.toggle('hidden', name !== view);
  }
  document.getElementById('drill-back')?.classList.toggle('hidden', view === 'catalog');
  if (view !== 'setup') return;
  const params = new URLSearchParams(search);
  const drill = params.get('drill') as DrillType;
  if (!getDrillConfig(drill)) return;
  const title = document.getElementById('drill-configuration-title');
  if (title) title.textContent = catalogDrillLabel(drill);
  const isTrace = drill === DrillType.EDGE_TRACING_DRILL || drill === DrillType.CORNER_TRACING_DRILL;
  const smartCube = isSmartCubeDrill(drill);
  const configuration = document.getElementById('drill-configuration');
  if (configuration) {
    configuration.hidden = smartCube;
    configuration.classList.toggle('hidden', smartCube);
  }
  document.getElementById('drill-count-field')?.classList.toggle('hidden', isTrace);
  document.getElementById('drill-device-note')?.classList.toggle('hidden', !smartCube);
  const presets = document.getElementById('notation-count-presets');
  if (!presets) return;
  const notation = drill === DrillType.EDGE_NOTATION_DRILL || drill === DrillType.CORNER_NOTATION_DRILL;
  // A course-provided count remains fixed. Manual notation offers quick presets.
  const showPresets = notation && !params.has('lesson');
  presets.hidden = !showPresets;
  presets.classList.toggle('hidden', !showPresets);
  presets.replaceChildren();
  if (!showPresets) return;
  const selected = validatedDrillCount(drill, params.get('count'));
  for (const count of [5, 12, 24]) {
    const link = document.createElement('a');
    const target = new URLSearchParams(params);
    target.set('count', String(count));
    link.href = '/drill?' + target.toString();
    link.textContent = String(count);
    link.className = 'flex min-h-11 flex-1 items-center justify-center rounded-lg border px-3 text-sm font-bold ' +
      (count === selected ? 'border-primary bg-primary/20 text-white' : 'border-white/15 text-gray-300 hover:bg-white/5');
    if (count === selected) link.setAttribute('aria-current', 'true');
    presets.append(link);
  }
}
