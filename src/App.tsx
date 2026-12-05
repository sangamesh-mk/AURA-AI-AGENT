import { useCallback, useEffect, useRef, useState } from 'react';
import { ApprovalModal } from './components/ApprovalModal';
import { AuthScreen } from './components/AuthScreen';
import { Layout, NavSection } from './components/Layout';
import { ProspectDetailDrawer } from './components/ProspectDetailDrawer';
import {
  ComposerPrefill,
  EmailComposerModal,
} from './components/outreach/EmailComposerModal';
import {
  auth,
  authorizeGmailAccess,
  AuthSessionState,
  disconnectGmailAccess,
  initFirebaseAuthListener,
  logoutAll,
  signInSandbox,
  signInWithGoogle,
  validateFirestoreConnection,
} from './firebase/auth';
import {
  deleteChatSessionFromFirestore,
  deleteFollowUpFromFirestore,
  deleteOutreachDraftFromFirestore,
  deleteProspectFromFirestore,
  ensureUserWorkspaceDoc,
  isFirestoreOfflineError,
  loadWorkspaceFromFirestore,
  syncActivityToFirestore,
  syncChatSessionAndMessagesToFirestore,
  syncCommunicationsToFirestore,
  syncFollowUpsToFirestore,
  syncOutreachDraftsToFirestore,
  syncProspectsToFirestore,
} from './firebase/firestoreSync';
import { ChatPage } from './pages/ChatPage';
import { DashboardPage } from './pages/DashboardPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { OpportunityPage } from './pages/OpportunityPage';
import { OutreachPage } from './pages/OutreachPage';
import { ProspectsPage } from './pages/ProspectsPage';
import { ResearchPage } from './pages/ResearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { auraApi } from './services/api';
import {
  clearLocalWorkspaceSnapshot,
  loadLocalWorkspaceSnapshot,
  saveLocalWorkspaceSnapshot,
} from './services/localCache';
import {
  ActivityLogEntry,
  ChatMessage,
  ChatSession,
  DashboardStats,
  FollowUpItem,
  IntegrationStatusView,
  OutreachDraft,
  OutreachStatus,
  Prospect,
  ProspectCommunication,
  TaskItem,
  UserProfile,
} from './shared/types';

export default function App() {
  const [session, setSession] = useState<AuthSessionState>({
    authenticated: false,
    mode: null,
    email: null,
    displayName: null,
    avatarUrl: null,
    gmailConnected: false,
    gmailEmail: null,
  });
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stats, setStats] = useState<DashboardStats>({
    totalProspects: 0,
    highFitProspects: 0,
    emailsDrafted: 0,
    emailsSent: 0,
    tasksCompleted: 0,
    tasksNeedingApproval: 0,
  });
  const [activity, setActivity] = useState<ActivityLogEntry[]>([]);
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatusView[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [activeChatSessionId, setActiveChatSessionId] = useState<string>('default');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const [outreachDrafts, setOutreachDrafts] = useState<OutreachDraft[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpItem[]>([]);
  const [communications, setCommunications] = useState<ProspectCommunication[]>([]);

  const [selectedProspect, setSelectedProspect] = useState<Prospect | null>(null);
  const [approvalTask, setApprovalTask] = useState<TaskItem | null>(null);
  const [researchPrefill, setResearchPrefill] = useState<{
    companyName: string;
    website: string;
    recommendedService?: string;
    triggerKey: number;
  } | null>(null);

  const [composerState, setComposerState] = useState<{
    isOpen: boolean;
    prospect?: Prospect | null;
    draft?: OutreachDraft | null;
    prefill?: ComposerPrefill | null;
  }>({ isOpen: false });

  const hydratedUserRef = useRef<string | null>(null);
  const activeSessionRef = useRef<string>('default');
  const syncedProspectVersionsRef = useRef<Map<string, string>>(new Map());
  const syncedSessionSignaturesRef = useRef<Map<string, string>>(new Map());
  const syncedDraftVersionsRef = useRef<Map<string, string>>(new Map());
  const syncedFollowUpVersionsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  const loadWorkspace = useCallback(async (overrideSessionId?: string) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      let [meRes, prosRes, tskRes, intRes, sesRes, outRes] = await Promise.all([
        auraApi.getMe(),
        auraApi.listProspects(),
        auraApi.listTasks(),
        auraApi.listIntegrations(),
        auraApi.listChatSessions(),
        auraApi.listOutreach(),
      ]);

      const uid = meRes.profile.id;
      const isGoogleUser = Boolean(auth?.currentUser && auth.currentUser.uid === uid);

      // Hydrate ephemeral server SQLite from persistent storage on first load after server/browser restart
      if (hydratedUserRef.current !== uid) {
        hydratedUserRef.current = uid;
        try {
          const backendIsFresh =
            prosRes.prospects.every((p) => p.isSample) &&
            sesRes.sessions.length === 0 &&
            meRes.activity.length <= 1;

          let useLocalSnapshotFallback = !isGoogleUser;

          if (isGoogleUser) {
            await validateFirestoreConnection(uid);
            const cloud = await loadWorkspaceFromFirestore(uid);
            if (cloud.offlineFallback) {
              useLocalSnapshotFallback = true;
            } else {
              const backendNeedsHydration =
                cloud.hasCloudData &&
                (backendIsFresh ||
                  (prosRes.prospects.every((p) => p.isSample) &&
                    (cloud.prospects.some((p) => !p.isSample) || Boolean(cloud.profile?.clearedSamples))) ||
                  (sesRes.sessions.length === 0 && cloud.chatSessions.length > 0) ||
                  (outRes.drafts.length === 0 && cloud.outreachDrafts.length > 0) ||
                  (outRes.followUps.length === 0 && cloud.followUps.length > 0) ||
                  (outRes.communications.length === 0 && cloud.communications.length > 0) ||
                  (meRes.activity.length <= 1 && cloud.activity.length > 1));

              if (backendNeedsHydration) {
                await auraApi.hydrateWorkspace({
                  profile: cloud.profile,
                  prospects: cloud.prospects,
                  chatSessions: cloud.chatSessions,
                  chatMessages: cloud.chatMessages,
                  activity: cloud.activity,
                  outreachDrafts: cloud.outreachDrafts,
                  followUps: cloud.followUps,
                  communications: cloud.communications,
                });
                [meRes, prosRes, sesRes, outRes] = await Promise.all([
                  auraApi.getMe(),
                  auraApi.listProspects(),
                  auraApi.listChatSessions(),
                  auraApi.listOutreach(),
                ]);
              }

              syncedProspectVersionsRef.current = new Map(
                cloud.prospects.map((p) => [p.id, p.updatedAt]),
              );
              syncedSessionSignaturesRef.current = new Map(
                cloud.chatSessions.map((s) => [s.id, `${s.updatedAt}:${s.messageCount}:${s.title}`]),
              );
              syncedDraftVersionsRef.current = new Map(
                cloud.outreachDrafts.map((d) => [d.id, d.updatedAt]),
              );
              syncedFollowUpVersionsRef.current = new Map(
                cloud.followUps.map((f) => [f.id, f.updatedAt]),
              );
            }
          }

          if (useLocalSnapshotFallback) {
            const snap = loadLocalWorkspaceSnapshot(uid);
            if (snap) {
              const cachedMessages = Object.values(snap.chatMessagesBySession || {}).flat();
              const backendNeedsHydration =
                backendIsFresh ||
                (prosRes.prospects.every((p) => p.isSample) &&
                  (snap.prospects.some((p) => !p.isSample) || Boolean(snap.profile?.clearedSamples))) ||
                (sesRes.sessions.length === 0 && snap.chatSessions.length > 0) ||
                (outRes.drafts.length === 0 && (snap.outreachDrafts?.length || 0) > 0) ||
                (outRes.followUps.length === 0 && (snap.followUps?.length || 0) > 0) ||
                (outRes.communications.length === 0 && (snap.communications?.length || 0) > 0) ||
                (meRes.activity.length <= 1 && snap.activity.length > 1);

              if (backendNeedsHydration) {
                await auraApi.hydrateWorkspace({
                  profile: snap.profile,
                  prospects: snap.prospects,
                  chatSessions: snap.chatSessions,
                  chatMessages: cachedMessages,
                  activity: snap.activity,
                  outreachDrafts: snap.outreachDrafts,
                  followUps: snap.followUps,
                  communications: snap.communications,
                });
                [meRes, prosRes, sesRes, outRes] = await Promise.all([
                  auraApi.getMe(),
                  auraApi.listProspects(),
                  auraApi.listChatSessions(),
                  auraApi.listOutreach(),
                ]);
              }
            }
          }
        } catch (err) {
          console.warn('Workspace hydration check warning:', err);
        }
      }

      let chosenSessionId = overrideSessionId || activeSessionRef.current || 'default';
      if (sesRes.sessions.length > 0 && !sesRes.sessions.some((s) => s.id === chosenSessionId)) {
        if (!overrideSessionId) {
          chosenSessionId = sesRes.sessions[0].id;
        }
      }
      activeSessionRef.current = chosenSessionId;
      setActiveChatSessionId(chosenSessionId);

      const chatRes = await auraApi.getChat(chosenSessionId);

      setProfile(meRes.profile);
      setStats(meRes.stats);
      setActivity(meRes.activity);
      setProspects(prosRes.prospects);
      setTasks(tskRes.tasks);
      setIntegrations(intRes.integrations);
      setChatSessions(sesRes.sessions);
      setChatMessages(chatRes.messages);
      setOutreachDrafts(outRes.drafts);
      setFollowUps(outRes.followUps);
      setCommunications(outRes.communications);

      setSelectedProspect((prev) =>
        prev ? prosRes.prospects.find((p) => p.id === prev.id) || null : null,
      );

      // Update local non-secret snapshot (supports offline/Sandbox persistence across server restarts)
      const existingSnap = loadLocalWorkspaceSnapshot(uid);
      const nextMsgMap: Record<string, ChatMessage[]> = {
        ...(existingSnap?.chatMessagesBySession || {}),
        [chosenSessionId]: chatRes.messages,
      };
      for (const key of Object.keys(nextMsgMap)) {
        if (sesRes.sessions.length > 0 && !sesRes.sessions.some((s) => s.id === key) && key !== chosenSessionId) {
          delete nextMsgMap[key];
        }
      }
      saveLocalWorkspaceSnapshot(uid, {
        profile: {
          name: meRes.profile.name,
          roleTitle: meRes.profile.roleTitle,
          businessName: meRes.profile.businessName,
          services: meRes.profile.services,
          scoringWeights: meRes.profile.scoringWeights,
          clearedSamples: Boolean(meRes.profile.clearedSamples),
        },
        prospects: prosRes.prospects,
        chatSessions: sesRes.sessions,
        chatMessagesBySession: nextMsgMap,
        activity: meRes.activity,
        outreachDrafts: outRes.drafts,
        followUps: outRes.followUps,
        communications: outRes.communications,
        updatedAt: new Date().toISOString(),
      });

      // Persist changes to Firestore for Google-authenticated users
      if (isGoogleUser) {
        try {
          await ensureUserWorkspaceDoc(uid, meRes.profile);

          const currentIds = new Set(prosRes.prospects.map((p) => p.id));
          for (const prevId of syncedProspectVersionsRef.current.keys()) {
            if (!currentIds.has(prevId)) {
              await deleteProspectFromFirestore(uid, prevId);
            }
          }

          const changedProspects = prosRes.prospects.filter(
            (p) => syncedProspectVersionsRef.current.get(p.id) !== p.updatedAt,
          );
          if (changedProspects.length > 0) {
            await syncProspectsToFirestore(uid, meRes.profile, changedProspects);
          }
          syncedProspectVersionsRef.current = new Map(
            prosRes.prospects.map((p) => [p.id, p.updatedAt]),
          );

          const currentDraftIds = new Set(outRes.drafts.map((d) => d.id));
          for (const prevDraftId of syncedDraftVersionsRef.current.keys()) {
            if (!currentDraftIds.has(prevDraftId)) {
              await deleteOutreachDraftFromFirestore(uid, prevDraftId);
            }
          }
          const changedDrafts = outRes.drafts.filter(
            (d) => syncedDraftVersionsRef.current.get(d.id) !== d.updatedAt,
          );
          if (changedDrafts.length > 0) {
            await syncOutreachDraftsToFirestore(uid, meRes.profile, changedDrafts);
          }
          syncedDraftVersionsRef.current = new Map(
            outRes.drafts.map((d) => [d.id, d.updatedAt]),
          );

          const currentFollowUpIds = new Set(outRes.followUps.map((f) => f.id));
          for (const prevFollowUpId of syncedFollowUpVersionsRef.current.keys()) {
            if (!currentFollowUpIds.has(prevFollowUpId)) {
              await deleteFollowUpFromFirestore(uid, prevFollowUpId);
            }
          }
          const changedFollowUps = outRes.followUps.filter(
            (f) => syncedFollowUpVersionsRef.current.get(f.id) !== f.updatedAt,
          );
          if (changedFollowUps.length > 0) {
            await syncFollowUpsToFirestore(uid, meRes.profile, changedFollowUps);
          }
          syncedFollowUpVersionsRef.current = new Map(
            outRes.followUps.map((f) => [f.id, f.updatedAt]),
          );

          if (outRes.communications.length > 0) {
            await syncCommunicationsToFirestore(uid, meRes.profile, outRes.communications);
          }

          const activeSesObj = sesRes.sessions.find((s) => s.id === chosenSessionId);
          if (activeSesObj) {
            const sig = `${activeSesObj.updatedAt}:${activeSesObj.messageCount}:${activeSesObj.title}`;
            if (syncedSessionSignaturesRef.current.get(activeSesObj.id) !== sig) {
              await syncChatSessionAndMessagesToFirestore(
                uid,
                meRes.profile,
                activeSesObj,
                chatRes.messages,
              );
              syncedSessionSignaturesRef.current.set(activeSesObj.id, sig);
            }
          }

          if (meRes.activity.length > 0) {
            await syncActivityToFirestore(uid, meRes.profile, meRes.activity);
          }
        } catch (syncErr) {
          if (isFirestoreOfflineError(syncErr)) {
            console.warn('Firestore offline; changes saved locally.');
          } else {
            console.error('Firestore persistence sync error:', syncErr);
          }
        }
      }
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Unable to load workspace.');
      throw err;
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    const unsub = initFirebaseAuthListener(async (nextState) => {
      setSession(nextState);
      setAuthReady(true);
      if (nextState.authenticated) {
        await loadWorkspace().catch(() => undefined);
      }
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      signInSandbox()
        .then(async (s) => {
          setSession(s);
          setAuthReady(true);
          await loadWorkspace().catch(() => undefined);
        })
        .catch(() => setAuthReady(true));
    }

    return unsub;
  }, [loadWorkspace]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      const next = await signInWithGoogle();
      setSession(next);
      await loadWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleSandboxSignIn = async () => {
    setAuthError(null);
    try {
      const next = await signInSandbox();
      setSession(next);
      await loadWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start sandbox.');
    }
  };

  const handleConnectGmail = async () => {
    const res = await authorizeGmailAccess();
    setSession((prev) => ({
      ...prev,
      gmailConnected: true,
      gmailEmail: res.email || prev.email,
    }));
    await loadWorkspace();
  };

  const handleDisconnectGmail = () => {
    disconnectGmailAccess();
    setSession((prev) => ({
      ...prev,
      gmailConnected: false,
      gmailEmail: null,
    }));
  };

  const handleLogout = async () => {
    await logoutAll();
    hydratedUserRef.current = null;
    activeSessionRef.current = 'default';
    syncedProspectVersionsRef.current.clear();
    syncedSessionSignaturesRef.current.clear();
    syncedDraftVersionsRef.current.clear();
    syncedFollowUpVersionsRef.current.clear();
    setSession({
      authenticated: false,
      mode: null,
      email: null,
      displayName: null,
      avatarUrl: null,
      gmailConnected: false,
      gmailEmail: null,
    });
    setProfile(null);
    setChatSessions([]);
    setChatMessages([]);
    setOutreachDrafts([]);
    setFollowUps([]);
    setCommunications([]);
    setActiveChatSessionId('default');
    setActiveNav('dashboard');
  };

  const handleAccountDeleted = async () => {
    if (profile?.id) {
      clearLocalWorkspaceSnapshot(profile.id);
    }
    await handleLogout();
  };

  const handleSelectChatSession = async (sessionId: string) => {
    activeSessionRef.current = sessionId;
    setActiveChatSessionId(sessionId);
    const res = await auraApi.getChat(sessionId);
    setChatMessages(res.messages);
  };

  const handleCreateChatSession = async () => {
    const res = await auraApi.createChatSession('New Chat');
    const newId = res.session.id;
    activeSessionRef.current = newId;
    setActiveChatSessionId(newId);
    setChatMessages([]);
    setChatSessions((prev) => [res.session, ...prev]);

    if (profile) {
      const existingSnap = loadLocalWorkspaceSnapshot(profile.id);
      if (existingSnap) {
        saveLocalWorkspaceSnapshot(profile.id, {
          ...existingSnap,
          chatSessions: [res.session, ...existingSnap.chatSessions.filter((s) => s.id !== newId)],
          chatMessagesBySession: {
            ...existingSnap.chatMessagesBySession,
            [newId]: [],
          },
          updatedAt: new Date().toISOString(),
        });
      }
    }

    if (profile && auth?.currentUser && auth.currentUser.uid === profile.id) {
      try {
        await syncChatSessionAndMessagesToFirestore(profile.id, profile, res.session, []);
      } catch (err) {
        if (!isFirestoreOfflineError(err)) {
          console.error('Firestore chat session create sync error:', err);
        }
      }
    }
  };

  const handleDeleteChatSession = async (sessionId: string) => {
    await auraApi.deleteChatSession(sessionId);
    if (profile && auth?.currentUser && auth.currentUser.uid === profile.id) {
      try {
        await deleteChatSessionFromFirestore(profile.id, sessionId);
        syncedSessionSignaturesRef.current.delete(sessionId);
      } catch (err) {
        if (!isFirestoreOfflineError(err)) {
          console.error('Firestore chat session delete sync error:', err);
        }
      }
    }
    if (profile) {
      const existingSnap = loadLocalWorkspaceSnapshot(profile.id);
      if (existingSnap) {
        const nextMsgs = { ...existingSnap.chatMessagesBySession };
        delete nextMsgs[sessionId];
        saveLocalWorkspaceSnapshot(profile.id, {
          ...existingSnap,
          chatSessions: existingSnap.chatSessions.filter((s) => s.id !== sessionId),
          chatMessagesBySession: nextMsgs,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const remaining = chatSessions.filter((s) => s.id !== sessionId);
    if (activeSessionRef.current === sessionId) {
      const nextId = remaining[0]?.id || 'default';
      activeSessionRef.current = nextId;
      setActiveChatSessionId(nextId);
      await loadWorkspace(nextId);
    } else {
      await loadWorkspace();
    }
  };

  const handleApproveTask = async (taskId: string) => {
    await auraApi.approveTask(taskId);
    await loadWorkspace();
  };

  const handleRejectTask = async (taskId: string) => {
    await auraApi.rejectTask(taskId);
    await loadWorkspace();
  };

  const handleSaveNotes = async (prospectId: string, notes: string) => {
    const res = await auraApi.updateProspect(prospectId, { notes });
    setSelectedProspect(res.prospect);
    await loadWorkspace();
  };

  const handleUpdateOutreachStatus = async (prospectId: string, outreachStatus: OutreachStatus) => {
    const res = await auraApi.updateProspect(prospectId, { outreachStatus });
    setSelectedProspect(res.prospect);
    await loadWorkspace();
  };

  const openComposer = (opts: {
    prospect?: Prospect | null;
    draft?: OutreachDraft | null;
    prefill?: ComposerPrefill | null;
  }) => {
    setComposerState({
      isOpen: true,
      prospect: opts.prospect ?? null,
      draft: opts.draft ?? null,
      prefill: opts.prefill ?? null,
    });
  };

  const handleResearchCompany = (prospect: Prospect) => {
    setResearchPrefill({
      companyName: prospect.companyName,
      website: prospect.website,
      recommendedService: prospect.recommendedService,
      triggerKey: Date.now(),
    });
    setActiveNav('research');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-sm text-black">
        Initializing AURA workspace...
      </div>
    );
  }

  if (!session.authenticated) {
    return (
      <AuthScreen
        onGoogleSignIn={handleGoogleSignIn}
        onSandboxSignIn={handleSandboxSignIn}
        error={authError}
      />
    );
  }

  return (
    <>
      <Layout
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        session={session}
        onLogout={handleLogout}
      >
        {loadingWorkspace && !profile ? (
          <div className="py-16 text-center text-sm text-neutral-600">
            Loading workspace data...
          </div>
        ) : workspaceError && !profile ? (
          <div className="max-w-lg mx-auto my-12 p-6 rounded-xl border border-orange-300 bg-orange-50 space-y-3 text-center">
            <p className="text-sm font-semibold text-black">Unable to load workspace</p>
            <p className="text-xs text-orange-800">{workspaceError}</p>
            <button
              type="button"
              onClick={() => void loadWorkspace().catch(() => undefined)}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
            >
              Retry Loading Workspace
            </button>
          </div>
        ) : profile ? (
          <>
            {activeNav === 'dashboard' && (
              <DashboardPage
                stats={stats}
                activity={activity}
                integrations={integrations}
                onNavigate={setActiveNav}
              />
            )}
            {activeNav === 'chat' && (
              <ChatPage
                sessions={chatSessions}
                activeSessionId={activeChatSessionId}
                messages={chatMessages}
                tasks={tasks}
                onSelectSession={handleSelectChatSession}
                onCreateSession={handleCreateChatSession}
                onDeleteSession={handleDeleteChatSession}
                onRefresh={() => loadWorkspace(activeChatSessionId)}
                onOpenApproval={setApprovalTask}
              />
            )}
            {activeNav === 'opportunities' && (
              <OpportunityPage
                profile={profile}
                prospects={prospects}
                onRefresh={() => loadWorkspace()}
                onSelectProspect={setSelectedProspect}
                onOpenOutreach={(p) => openComposer({ prospect: p })}
                onResearchCompany={handleResearchCompany}
              />
            )}
            {activeNav === 'research' && (
              <ResearchPage
                profile={profile}
                initialCompany={researchPrefill}
                onRefresh={() => loadWorkspace()}
                onSelectProspect={setSelectedProspect}
                onOpenOutreach={(p) => openComposer({ prospect: p })}
              />
            )}
            {activeNav === 'prospects' && (
              <ProspectsPage
                profile={profile}
                prospects={prospects}
                onRefresh={() => loadWorkspace()}
                onSelectProspect={setSelectedProspect}
                onOpenOutreach={(p) => openComposer({ prospect: p })}
              />
            )}
            {activeNav === 'outreach' && (
              <OutreachPage
                profile={profile}
                prospects={prospects}
                drafts={outreachDrafts}
                followUps={followUps}
                gmailConnected={session.gmailConnected}
                gmailEmail={session.gmailEmail}
                onConnectGmail={handleConnectGmail}
                onDisconnectGmail={handleDisconnectGmail}
                onRefresh={() => loadWorkspace()}
                onOpenComposer={openComposer}
                onSelectProspect={setSelectedProspect}
              />
            )}
            {activeNav === 'integrations' && (
              <IntegrationsPage
                integrations={integrations}
                gmailConnected={session.gmailConnected}
                gmailEmail={session.gmailEmail}
                onConnectGmail={handleConnectGmail}
                onDisconnectGmail={handleDisconnectGmail}
                onRefresh={() => loadWorkspace()}
              />
            )}
            {activeNav === 'settings' && (
              <SettingsPage
                profile={profile}
                onRefresh={() => loadWorkspace()}
                onAccountDeleted={handleAccountDeleted}
              />
            )}
          </>
        ) : null}
      </Layout>

      <ProspectDetailDrawer
        prospect={selectedProspect}
        communications={communications}
        drafts={outreachDrafts}
        onClose={() => setSelectedProspect(null)}
        onSaveNotes={handleSaveNotes}
        onUpdateStatus={handleUpdateOutreachStatus}
        onOpenOutreach={(p) => openComposer({ prospect: p })}
      />

      {profile && (
        <EmailComposerModal
          isOpen={composerState.isOpen}
          prospect={composerState.prospect}
          initialDraft={composerState.draft}
          prefill={composerState.prefill}
          profile={profile}
          gmailConnected={session.gmailConnected}
          gmailEmail={session.gmailEmail}
          onConnectGmail={handleConnectGmail}
          onClose={() => setComposerState({ isOpen: false })}
          onSavedOrSent={() => loadWorkspace()}
        />
      )}

      <ApprovalModal
        task={approvalTask}
        onApprove={handleApproveTask}
        onReject={handleRejectTask}
        onClose={() => setApprovalTask(null)}
      />
    </>
  );
}
