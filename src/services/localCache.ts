import {
  ActivityLogEntry,
  ChatMessage,
  ChatSession,
  FollowUpItem,
  OutreachDraft,
  Prospect,
  ProspectCommunication,
  UserProfile,
} from '../shared/types';

export interface LocalWorkspaceSnapshot {
  profile?: Partial<UserProfile> & { clearedSamples?: boolean };
  prospects: Prospect[];
  chatSessions: ChatSession[];
  chatMessagesBySession: Record<string, ChatMessage[]>;
  activity: ActivityLogEntry[];
  outreachDrafts?: OutreachDraft[];
  followUps?: FollowUpItem[];
  communications?: ProspectCommunication[];
  updatedAt: string;
}

const STORAGE_PREFIX = 'aura_workspace_snapshot_v1_';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId || 'sandbox-preview'}`;
}

export function loadLocalWorkspaceSnapshot(userId: string): LocalWorkspaceSnapshot | null {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalWorkspaceSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalWorkspaceSnapshot(
  userId: string,
  snapshot: LocalWorkspaceSnapshot,
): void {
  try {
    const compactDrafts = (snapshot.outreachDrafts || []).map((d) => ({
      ...d,
      attachments: (d.attachments || []).map(({ base64Data: _b, ...meta }) => meta),
    }));
    window.localStorage.setItem(
      storageKey(userId),
      JSON.stringify({
        ...snapshot,
        outreachDrafts: compactDrafts,
      }),
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearLocalWorkspaceSnapshot(userId: string): void {
  try {
    window.localStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore
  }
}
