import { Project } from '../types/animation';
import { apiRequest } from './api';

/** Server-side project persistence (Django /api/projects). The project id + version live in localStorage. */
const KEY = 'kinetix.savedProject';

export interface SavedRef {
  id: string;
  version: number;
}

export function getSavedRef(): SavedRef | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v.id === 'string' && typeof v.version === 'number' ? v : null;
  } catch {
    return null;
  }
}

function setSavedRef(ref: SavedRef | null) {
  if (ref) localStorage.setItem(KEY, JSON.stringify(ref));
  else localStorage.removeItem(KEY);
}

/** Transient playback state is not saved. */
function toSaved(project: Project): Project {
  return { ...project, isPlaying: false, lastSaved: new Date().toISOString() };
}

const CLIENT_KEY = 'kinetix.clientKey';

function getClientKey(): string {
  try {
    const existing = localStorage.getItem(CLIENT_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `kc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_KEY, generated);
    return generated;
  } catch {
    return 'kinetix-browser-client';
  }
}

export async function saveProject(project: Project): Promise<{ ref: SavedRef; updatedAt: string }> {
  const ref = getSavedRef();
  const body = { name: project.name || 'Untitled', data: toSaved(project) };
  const hdrs = { 'x-studio-client': getClientKey() };
  const res = ref
    ? await apiRequest('PUT', `/api/projects/${ref.id}`, { ...body, version: ref.version }, undefined, hdrs)
    : await apiRequest('POST', '/api/projects', body, undefined, hdrs);
  const next = { id: res.id, version: res.version };
  setSavedRef(next);
  return { ref: next, updatedAt: res.updatedAt };
}

/** Loads the last saved project, or null when nothing was saved from this browser. */
export async function loadSavedProject(): Promise<{ project: Project; updatedAt: string } | null> {
  const ref = getSavedRef();
  if (!ref) return null;
  try {
    const res = await apiRequest('GET', `/api/projects/${ref.id}`, undefined, undefined, {
      'x-studio-client': getClientKey(),
    });
    setSavedRef({ id: res.id, version: res.version });
    return { project: { ...res.data, isPlaying: false }, updatedAt: res.updatedAt };
  } catch (err: any) {
    if (err?.status === 404 || err?.status === 403) setSavedRef(null); // deleted or unowned: start fresh
    throw err;
  }
}

/** After a version conflict the user can choose to keep their copy: save it as a new project. */
export function forgetSavedRef() {
  setSavedRef(null);
}
