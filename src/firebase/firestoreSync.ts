import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './auth';
import {
  FirestoreErrorInfo,
  FirestoreOfflineError,
  getFirestoreErrorMessage,
  isFirestoreOfflineError,
  isFirestorePermissionError,
  OperationType,
} from './firestoreErrors';
import {
  ActivityLogEntry,
  ChatMessage,
  ChatSession,
  DEFAULT_SCORING_WEIGHTS,
  DEFAULT_SERVICE_CATEGORIES,
  FollowUpItem,
  OutreachDraft,
  OutreachStatus,
  Prospect,
  ProspectCommunication,
  UserProfile,
} from '../shared/types';

export {
  FirestoreOfflineError,
  isFirestoreOfflineError,
  isFirestorePermissionError,
  OperationType,
};
export type { FirestoreErrorInfo };

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  if (isFirestoreOfflineError(error)) {
    throw new FirestoreOfflineError(getFirestoreErrorMessage(error), operationType, path);
  }
  const errInfo: FirestoreErrorInfo = {
    error: getFirestoreErrorMessage(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function safeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || 'id').slice(0, 128);
}

function clamp(n: number, min: number, max: number): number {
  const num = Number.isFinite(Number(n)) ? Number(n) : min;
  return Math.min(max, Math.max(min, num));
}

function str(val: unknown, max: number): string {
  return String(val ?? '').slice(0, max);
}

function toIsoString(ts: unknown, fallback = new Date().toISOString()): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string' && ts) return ts;
  return fallback;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

function sanitizeWorkspacePayload(uid: string, profile: UserProfile) {
  const services = (profile.services?.length ? profile.services : [...DEFAULT_SERVICE_CATEGORIES])
    .map((s) => str(s, 100).trim())
    .filter(Boolean)
    .slice(0, 25);
  const w = profile.scoringWeights || DEFAULT_SCORING_WEIGHTS;
  return {
    userId: uid,
    name: str(profile.name || 'AURA User', 120) || 'AURA User',
    roleTitle: str(profile.roleTitle || 'AI & Digital Solutions Partner', 120),
    businessName: str(profile.businessName || 'AURA Workspace', 140),
    services: services.length > 0 ? services : [...DEFAULT_SERVICE_CATEGORIES],
    scoringWeights: {
      serviceRelevance: clamp(w.serviceRelevance, 0, 100),
      industryFit: clamp(w.industryFit, 0, 100),
      profileCompleteness: clamp(w.profileCompleteness, 0, 100),
      opportunityEvidence: clamp(w.opportunityEvidence, 0, 100),
      contactAvailability: clamp(w.contactAvailability, 0, 100),
      researchConfidence: clamp(w.researchConfidence, 0, 100),
    },
    clearedSamples: Boolean(profile.clearedSamples),
  };
}

function sanitizeProspectPayload(uid: string, p: Prospect) {
  const confidenceLevel = p.confidenceLevel === 'High' || p.confidenceLevel === 'Medium' ? p.confidenceLevel : 'Low';
  const validStatuses = new Set(Object.values(OutreachStatus) as string[]);
  const outreachStatus = validStatuses.has(p.outreachStatus) ? p.outreachStatus : OutreachStatus.NOT_CONTACTED;

  return {
    userId: uid,
    companyName: str(p.companyName || 'Untitled Company', 200) || 'Untitled Company',
    website: str(p.website, 500),
    normalizedDomain: str(p.normalizedDomain, 200),
    country: str(p.country, 100),
    location: str(p.location, 200),
    industry: str(p.industry, 120),
    description: str(p.description, 4000),
    companySize: str(p.companySize, 80),
    contacts: Array.isArray(p.contacts) ? stripUndefined(p.contacts.slice(0, 20)) : [],
    contactEmail: str(p.contactEmail, 250),
    research: {
      summary: str(p.research?.summary, 4000),
      verifiedFacts: (p.research?.verifiedFacts || []).map((x) => str(x, 500)).slice(0, 30),
      observedSignals: (p.research?.observedSignals || []).map((x) => str(x, 500)).slice(0, 30),
      aiHypotheses: (p.research?.aiHypotheses || []).map((x) => str(x, 500)).slice(0, 30),
    },
    opportunitySignals: (p.opportunitySignals || []).map((x) => str(x, 400)).slice(0, 30),
    recommendedService: str(p.recommendedService, 120),
    score: clamp(p.score, 0, 100),
    scoreBreakdown: p.scoreBreakdown ? stripUndefined(p.scoreBreakdown) : {},
    confidenceLevel,
    sourceUrls: (p.sourceUrls || []).map((x) => str(x, 500)).slice(0, 30),
    outreachStatus,
    notes: str(p.notes, 5000),
    isSample: Boolean(p.isSample),
    discoveredAt: str(p.discoveredAt || new Date().toISOString(), 64),
  };
}

export interface HydratedFirestoreWorkspace {
  hasCloudData: boolean;
  offlineFallback?: boolean;
  profile?: Partial<UserProfile> & { clearedSamples?: boolean };
  prospects: Prospect[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
  activity: ActivityLogEntry[];
  outreachDrafts: OutreachDraft[];
  followUps: FollowUpItem[];
  communications: ProspectCommunication[];
}

export async function ensureUserWorkspaceDoc(uid: string, profile: UserProfile): Promise<void> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', safeId(uid));
  const payload = sanitizeWorkspacePayload(uid, profile);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        name: payload.name,
        roleTitle: payload.roleTitle,
        businessName: payload.businessName,
        services: payload.services,
        scoringWeights: payload.scoringWeights,
        clearedSamples: payload.clearedSamples,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function loadWorkspaceFromFirestore(uid: string): Promise<HydratedFirestoreWorkspace> {
  const cleanUid = safeId(uid);
  const userPath = `users/${cleanUid}`;
  let hasCloudData = false;
  let profile: (Partial<UserProfile> & { clearedSamples?: boolean }) | undefined;

  try {
    const userSnap = await getDoc(doc(db, 'users', cleanUid));
    if (userSnap.exists()) {
      hasCloudData = true;
      const d = userSnap.data();
      profile = {
        name: str(d.name, 120),
        roleTitle: str(d.roleTitle, 120),
        businessName: str(d.businessName, 140),
        services: Array.isArray(d.services) ? d.services.map(String) : undefined,
        scoringWeights: d.scoringWeights,
        clearedSamples: Boolean(d.clearedSamples),
      };
    }
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      console.warn('Firestore client appears offline during workspace load; using local fallback.');
      return {
        hasCloudData: false,
        offlineFallback: true,
        prospects: [],
        chatSessions: [],
        chatMessages: [],
        activity: [],
        outreachDrafts: [],
        followUps: [],
        communications: [],
      };
    }
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const prospects: Prospect[] = [];
  const prospectsPath = `users/${cleanUid}/prospects`;
  try {
    const q = query(
      collection(db, 'users', cleanUid, 'prospects'),
      where('userId', '==', uid),
      limit(250),
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      hasCloudData = true;
      const data = d.data();
      prospects.push({
        id: d.id,
        userId: String(data.userId || uid),
        companyName: String(data.companyName || ''),
        website: String(data.website || ''),
        normalizedDomain: String(data.normalizedDomain || ''),
        country: String(data.country || ''),
        location: String(data.location || ''),
        industry: String(data.industry || ''),
        description: String(data.description || ''),
        companySize: String(data.companySize || ''),
        contacts: Array.isArray(data.contacts) ? data.contacts : [],
        contactEmail: String(data.contactEmail || ''),
        research: data.research || { summary: '', verifiedFacts: [], observedSignals: [], aiHypotheses: [] },
        opportunitySignals: Array.isArray(data.opportunitySignals) ? data.opportunitySignals : [],
        recommendedService: String(data.recommendedService || ''),
        score: Number(data.score || 0),
        scoreBreakdown: data.scoreBreakdown || {
          overallScore: Number(data.score || 0),
          confidenceLevel: 'Low',
          breakdown: [],
          supportingEvidence: [],
          missingInformation: [],
          disclaimer: '',
        },
        confidenceLevel: (data.confidenceLevel as Prospect['confidenceLevel']) || 'Low',
        sourceUrls: Array.isArray(data.sourceUrls) ? data.sourceUrls : [],
        outreachStatus: (data.outreachStatus as OutreachStatus) || OutreachStatus.NOT_CONTACTED,
        notes: String(data.notes || ''),
        isSample: Boolean(data.isSample),
        discoveredAt: String(data.discoveredAt || toIsoString(data.createdAt)),
        updatedAt: toIsoString(data.updatedAt),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, prospectsPath);
  }

  const chatSessions: ChatSession[] = [];
  const chatMessages: ChatMessage[] = [];
  const sessionsPath = `users/${cleanUid}/chatSessions`;
  try {
    const sq = query(
      collection(db, 'users', cleanUid, 'chatSessions'),
      where('userId', '==', uid),
      limit(100),
    );
    const sSnap = await getDocs(sq);
    for (const sd of sSnap.docs) {
      hasCloudData = true;
      const sData = sd.data();
      chatSessions.push({
        id: sd.id,
        userId: String(sData.userId || uid),
        title: String(sData.title || 'New Chat'),
        preview: String(sData.preview || ''),
        messageCount: Number(sData.messageCount || 0),
        createdAt: toIsoString(sData.createdAt),
        updatedAt: toIsoString(sData.updatedAt),
      });

      const msgPath = `users/${cleanUid}/chatSessions/${sd.id}/messages`;
      try {
        const mq = query(
          collection(db, 'users', cleanUid, 'chatSessions', sd.id, 'messages'),
          where('userId', '==', uid),
          limit(250),
        );
        const mSnap = await getDocs(mq);
        for (const md of mSnap.docs) {
          const mData = md.data();
          chatMessages.push({
            id: md.id,
            userId: String(mData.userId || uid),
            sessionId: sd.id,
            role: mData.role === 'user' ? 'user' : 'assistant',
            content: String(mData.content || ''),
            toolCalls: Array.isArray(mData.toolCalls) ? mData.toolCalls : [],
            plan: Array.isArray(mData.plan) ? mData.plan : [],
            approvalTaskId: mData.approvalTaskId ? String(mData.approvalTaskId) : null,
            createdAt: String(mData.clientCreatedAt || toIsoString(mData.createdAt)),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, msgPath);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, sessionsPath);
  }

  chatSessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  chatMessages.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const activity: ActivityLogEntry[] = [];
  const actPath = `users/${cleanUid}/activity`;
  try {
    const aq = query(
      collection(db, 'users', cleanUid, 'activity'),
      where('userId', '==', uid),
      limit(100),
    );
    const aSnap = await getDocs(aq);
    for (const ad of aSnap.docs) {
      const aData = ad.data();
      activity.push({
        id: ad.id,
        userId: String(aData.userId || uid),
        action: String(aData.action || ''),
        category: String(aData.category || ''),
        summary: String(aData.summary || ''),
        createdAt: String(aData.clientCreatedAt || toIsoString(aData.createdAt)),
      });
    }
    activity.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, actPath);
  }

  const outreachDrafts: OutreachDraft[] = [];
  const draftsPath = `users/${cleanUid}/outreachDrafts`;
  try {
    const dq = query(
      collection(db, 'users', cleanUid, 'outreachDrafts'),
      where('userId', '==', uid),
      limit(200),
    );
    const dSnap = await getDocs(dq);
    for (const dd of dSnap.docs) {
      hasCloudData = true;
      const dData = dd.data();
      outreachDrafts.push({
        id: dd.id,
        userId: String(dData.userId || uid),
        prospectId: dData.prospectId ? String(dData.prospectId) : null,
        companyName: String(dData.companyName || ''),
        recipientEmail: String(dData.recipientEmail || ''),
        cc: String(dData.cc || ''),
        bcc: String(dData.bcc || ''),
        subject: String(dData.subject || ''),
        body: String(dData.body || ''),
        bodyHtml: String(dData.bodyHtml || ''),
        purpose: String(dData.purpose || ''),
        tone: String(dData.tone || ''),
        length: String(dData.length || ''),
        recommendedService: String(dData.recommendedService || ''),
        personalizationExplanation: String(dData.personalizationExplanation || ''),
        sources: Array.isArray(dData.sources) ? dData.sources.map(String) : [],
        attachments: Array.isArray(dData.attachments) ? dData.attachments : [],
        gmailDraftId: dData.gmailDraftId ? String(dData.gmailDraftId) : null,
        gmailMessageId: dData.gmailMessageId ? String(dData.gmailMessageId) : null,
        gmailThreadId: dData.gmailThreadId ? String(dData.gmailThreadId) : null,
        inReplyTo: dData.inReplyTo ? String(dData.inReplyTo) : null,
        referencesHeader: dData.referencesHeader ? String(dData.referencesHeader) : null,
        status: (dData.status as OutreachDraft['status']) || 'DRAFT',
        sentFromEmail: dData.sentFromEmail ? String(dData.sentFromEmail) : null,
        sentAt: dData.sentAt ? String(dData.sentAt) : null,
        errorMessage: dData.errorMessage ? String(dData.errorMessage) : null,
        createdAt: String(dData.clientCreatedAt || toIsoString(dData.createdAt)),
        updatedAt: toIsoString(dData.updatedAt),
      });
    }
    outreachDrafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, draftsPath);
  }

  const followUps: FollowUpItem[] = [];
  const followUpsPath = `users/${cleanUid}/followUps`;
  try {
    const fq = query(
      collection(db, 'users', cleanUid, 'followUps'),
      where('userId', '==', uid),
      limit(200),
    );
    const fSnap = await getDocs(fq);
    for (const fd of fSnap.docs) {
      hasCloudData = true;
      const fData = fd.data();
      followUps.push({
        id: fd.id,
        userId: String(fData.userId || uid),
        prospectId: fData.prospectId ? String(fData.prospectId) : null,
        draftId: fData.draftId ? String(fData.draftId) : null,
        companyName: String(fData.companyName || ''),
        recipientEmail: String(fData.recipientEmail || ''),
        gmailThreadId: fData.gmailThreadId ? String(fData.gmailThreadId) : null,
        reason: String(fData.reason || ''),
        suggestedSubject: String(fData.suggestedSubject || ''),
        suggestedBody: String(fData.suggestedBody || ''),
        dueDate: String(fData.dueDate || ''),
        status: (fData.status as FollowUpItem['status']) || 'PENDING',
        createdAt: String(fData.clientCreatedAt || toIsoString(fData.createdAt)),
        updatedAt: toIsoString(fData.updatedAt),
      });
    }
    followUps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, followUpsPath);
  }

  const communications: ProspectCommunication[] = [];
  const commsPath = `users/${cleanUid}/communications`;
  try {
    const cq = query(
      collection(db, 'users', cleanUid, 'communications'),
      where('userId', '==', uid),
      limit(200),
    );
    const cSnap = await getDocs(cq);
    for (const cd of cSnap.docs) {
      hasCloudData = true;
      const cData = cd.data();
      communications.push({
        id: cd.id,
        userId: String(cData.userId || uid),
        prospectId: String(cData.prospectId || ''),
        direction: (cData.direction as ProspectCommunication['direction']) || 'OUTBOUND',
        subject: String(cData.subject || ''),
        snippet: String(cData.snippet || ''),
        fromEmail: String(cData.fromEmail || ''),
        toEmail: String(cData.toEmail || ''),
        gmailMessageId: cData.gmailMessageId ? String(cData.gmailMessageId) : null,
        gmailThreadId: cData.gmailThreadId ? String(cData.gmailThreadId) : null,
        draftId: cData.draftId ? String(cData.draftId) : null,
        status: String(cData.status || ''),
        occurredAt: String(cData.occurredAt || toIsoString(cData.createdAt)),
      });
    }
    communications.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, commsPath);
  }

  return {
    hasCloudData,
    profile,
    prospects,
    chatSessions,
    chatMessages,
    activity,
    outreachDrafts,
    followUps,
    communications,
  };
}

export async function syncProspectsToFirestore(
  uid: string,
  profile: UserProfile,
  prospects: Prospect[],
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, profile);

  for (const p of prospects) {
    const pId = safeId(p.id);
    const path = `users/${cleanUid}/prospects/${pId}`;
    const ref = doc(db, 'users', cleanUid, 'prospects', pId);
    const payload = sanitizeProspectPayload(uid, p);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { userId: _u, discoveredAt: _d, ...updatable } = payload;
        await updateDoc(ref, {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function deleteProspectFromFirestore(uid: string, prospectId: string): Promise<void> {
  const cleanUid = safeId(uid);
  const pId = safeId(prospectId);
  const path = `users/${cleanUid}/prospects/${pId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, 'prospects', pId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteSampleProspectsFromFirestore(
  uid: string,
  sampleIds: string[],
  profile: UserProfile,
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, { ...profile, clearedSamples: true });
  for (const id of sampleIds) {
    await deleteProspectFromFirestore(uid, id);
  }
}

export async function syncChatSessionAndMessagesToFirestore(
  uid: string,
  profile: UserProfile,
  session: ChatSession,
  messages: ChatMessage[],
): Promise<void> {
  const cleanUid = safeId(uid);
  const cleanSesId = safeId(session.id);
  await ensureUserWorkspaceDoc(uid, profile);

  const sessionPath = `users/${cleanUid}/chatSessions/${cleanSesId}`;
  const sessionRef = doc(db, 'users', cleanUid, 'chatSessions', cleanSesId);

  try {
    const sesSnap = await getDoc(sessionRef);
    const cleanTitle = str(session.title || 'New Chat', 160) || 'New Chat';
    const cleanPreview = str(session.preview, 300);
    const count = clamp(Math.floor(session.messageCount || messages.length), 0, 5000);

    if (!sesSnap.exists()) {
      await setDoc(sessionRef, {
        userId: uid,
        title: cleanTitle,
        preview: cleanPreview,
        messageCount: count,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sessionRef, {
        title: cleanTitle,
        preview: cleanPreview,
        messageCount: count,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sessionPath);
  }

  for (const m of messages) {
    const cleanMsgId = safeId(m.id);
    const msgPath = `users/${cleanUid}/chatSessions/${cleanSesId}/messages/${cleanMsgId}`;
    const msgRef = doc(db, 'users', cleanUid, 'chatSessions', cleanSesId, 'messages', cleanMsgId);
    try {
      const msgSnap = await getDoc(msgRef);
      if (!msgSnap.exists()) {
        await setDoc(msgRef, {
          userId: uid,
          sessionId: cleanSesId,
          role: m.role === 'user' ? 'user' : 'assistant',
          content: str(m.content || ' ', 24000) || ' ',
          toolCalls: Array.isArray(m.toolCalls) ? stripUndefined(m.toolCalls.slice(0, 20)) : [],
          plan: Array.isArray(m.plan) ? m.plan.map((x) => str(x, 300)).slice(0, 20) : [],
          approvalTaskId: str(m.approvalTaskId || '', 128),
          clientCreatedAt: str(m.createdAt || new Date().toISOString(), 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, msgPath);
    }
  }
}

export async function deleteChatSessionFromFirestore(uid: string, sessionId: string): Promise<void> {
  const cleanUid = safeId(uid);
  const cleanSesId = safeId(sessionId);
  const msgPath = `users/${cleanUid}/chatSessions/${cleanSesId}/messages`;
  try {
    const mq = query(
      collection(db, 'users', cleanUid, 'chatSessions', cleanSesId, 'messages'),
      where('userId', '==', uid),
    );
    const mSnap = await getDocs(mq);
    if (!mSnap.empty) {
      const batch = writeBatch(db);
      for (const d of mSnap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }

  const sessionPath = `users/${cleanUid}/chatSessions/${cleanSesId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, 'chatSessions', cleanSesId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, sessionPath);
  }
}

export async function syncActivityToFirestore(
  uid: string,
  profile: UserProfile,
  entries: ActivityLogEntry[],
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, profile);

  for (const a of entries.slice(0, 15)) {
    const aId = safeId(a.id);
    const actPath = `users/${cleanUid}/activity/${aId}`;
    const actRef = doc(db, 'users', cleanUid, 'activity', aId);
    try {
      const snap = await getDoc(actRef);
      if (!snap.exists()) {
        await setDoc(actRef, {
          userId: uid,
          action: str(a.action || 'EVENT', 80) || 'EVENT',
          category: str(a.category || 'system', 80) || 'system',
          summary: str(a.summary || 'Activity recorded', 500) || 'Activity recorded',
          clientCreatedAt: str(a.createdAt || new Date().toISOString(), 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, actPath);
    }
  }
}

export async function syncOutreachDraftsToFirestore(
  uid: string,
  profile: UserProfile,
  drafts: OutreachDraft[],
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, profile);

  for (const d of drafts) {
    const dId = safeId(d.id);
    const path = `users/${cleanUid}/outreachDrafts/${dId}`;
    const ref = doc(db, 'users', cleanUid, 'outreachDrafts', dId);
    const compactAttachments = (d.attachments || []).slice(0, 5).map((a) => ({
      id: str(a.id, 128),
      filename: str(a.filename, 180),
      mimeType: str(a.mimeType, 140),
      sizeBytes: clamp(a.sizeBytes, 0, 10_000_000),
    }));
    const payload = {
      userId: uid,
      prospectId: str(d.prospectId || '', 128),
      companyName: str(d.companyName || 'Company', 200) || 'Company',
      recipientEmail: str(d.recipientEmail, 250),
      cc: str(d.cc, 500),
      bcc: str(d.bcc, 500),
      subject: str(d.subject || 'Outreach', 300) || 'Outreach',
      body: str(d.body || ' ', 24000) || ' ',
      bodyHtml: str(d.bodyHtml, 60000),
      purpose: str(d.purpose, 160),
      tone: str(d.tone, 120),
      length: ['Short', 'Medium', 'Detailed', ''].includes(str(d.length, 60)) ? str(d.length, 60) : 'Medium',
      recommendedService: str(d.recommendedService, 160),
      personalizationExplanation: str(d.personalizationExplanation, 3000),
      sources: (d.sources || []).map((x) => str(x, 500)).slice(0, 20),
      attachments: compactAttachments,
      gmailDraftId: str(d.gmailDraftId || '', 200),
      gmailMessageId: str(d.gmailMessageId || '', 200),
      gmailThreadId: str(d.gmailThreadId || '', 200),
      inReplyTo: str(d.inReplyTo || '', 500),
      referencesHeader: str(d.referencesHeader || '', 1500),
      status: (['DRAFT', 'APPROVED', 'SENT', 'FAILED'].includes(d.status) ? d.status : 'DRAFT'),
      sentFromEmail: str(d.sentFromEmail || '', 250),
      sentAt: str(d.sentAt || '', 64),
      errorMessage: str(d.errorMessage || '', 1000),
    };

    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ...payload,
          clientCreatedAt: str(d.createdAt || new Date().toISOString(), 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { userId: _u, ...updatable } = payload;
        await updateDoc(ref, {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function deleteOutreachDraftFromFirestore(uid: string, draftId: string): Promise<void> {
  const cleanUid = safeId(uid);
  const dId = safeId(draftId);
  const path = `users/${cleanUid}/outreachDrafts/${dId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, 'outreachDrafts', dId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncFollowUpsToFirestore(
  uid: string,
  profile: UserProfile,
  followUps: FollowUpItem[],
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, profile);

  for (const f of followUps) {
    const fId = safeId(f.id);
    const path = `users/${cleanUid}/followUps/${fId}`;
    const ref = doc(db, 'users', cleanUid, 'followUps', fId);
    const payload = {
      userId: uid,
      prospectId: str(f.prospectId || '', 128),
      draftId: str(f.draftId || '', 128),
      companyName: str(f.companyName || 'Company', 200) || 'Company',
      recipientEmail: str(f.recipientEmail, 250),
      gmailThreadId: str(f.gmailThreadId || '', 200),
      reason: str(f.reason, 1000),
      suggestedSubject: str(f.suggestedSubject, 300),
      suggestedBody: str(f.suggestedBody, 12000),
      dueDate: str(f.dueDate, 64),
      status: (['PENDING', 'APPROVED', 'SENT', 'DISMISSED'].includes(f.status) ? f.status : 'PENDING'),
    };
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ...payload,
          clientCreatedAt: str(f.createdAt || new Date().toISOString(), 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { userId: _u, ...updatable } = payload;
        await updateDoc(ref, {
          ...updatable,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function deleteFollowUpFromFirestore(uid: string, followUpId: string): Promise<void> {
  const cleanUid = safeId(uid);
  const fId = safeId(followUpId);
  const path = `users/${cleanUid}/followUps/${fId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid, 'followUps', fId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncCommunicationsToFirestore(
  uid: string,
  profile: UserProfile,
  comms: ProspectCommunication[],
): Promise<void> {
  const cleanUid = safeId(uid);
  await ensureUserWorkspaceDoc(uid, profile);

  for (const c of comms.slice(0, 40)) {
    const cId = safeId(c.id);
    const path = `users/${cleanUid}/communications/${cId}`;
    const ref = doc(db, 'users', cleanUid, 'communications', cId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          userId: uid,
          prospectId: str(c.prospectId, 128),
          direction: (['OUTBOUND', 'INBOUND', 'NOTE'].includes(c.direction) ? c.direction : 'OUTBOUND'),
          subject: str(c.subject, 300),
          snippet: str(c.snippet, 1000),
          fromEmail: str(c.fromEmail, 250),
          toEmail: str(c.toEmail, 250),
          gmailMessageId: str(c.gmailMessageId || '', 200),
          gmailThreadId: str(c.gmailThreadId || '', 200),
          draftId: str(c.draftId || '', 128),
          status: str(c.status, 80),
          occurredAt: str(c.occurredAt || new Date().toISOString(), 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}

