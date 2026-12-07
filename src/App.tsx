import React, { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthScreen } from './components/AuthScreen';
import { Navbar, NavigationTab } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { ClaimEditor } from './components/ClaimEditor';
import { CalendarManager } from './components/CalendarManager';
import { UserManagement } from './components/UserManagement';
import { BranchManagement } from './components/BranchManagement';
import { RoleManagement } from './components/RoleManagement';
import { EmployeeManager } from './components/EmployeeManager';
import { ClaimHistory } from './components/ClaimHistory';
import { TemplateDesigner } from './components/TemplateDesigner';
import { SettingsPage } from './components/SettingsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoadingScreen } from './components/LoadingScreen';
import { PageTransitionOverlay } from './components/PageTransitionOverlay';
import { PasswordResetModal } from './components/PasswordResetModal';
import { AuditLogViewer } from './components/AuditLogViewer';
import { ClaimRecord } from './types';
import { initAutomatedUserCreationListener } from './services/automatedDispatchTrigger';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OTAUpdateBanner } from './components/OTAUpdateBanner';
import { NotificationCenter } from './components/NotificationCenter';
import { MyProfilePage } from './components/MyProfilePage';
import { LiveNotificationToast } from './components/LiveNotificationToast';
import {
  consumeCompletedOtaUpdate,
  consumeRestoredTabAfterOta,
  initOtaUpdater,
  registerOtaTabProvider,
} from './services/otaUpdateService';
import { subscribeToHolidays } from './services/holidayService';
import {
  bindNotificationUserContext,
  notifyAppUpdateCompleted,
  notifyTodayHoliday,
} from './utils/appNotifications';
import { getCallingName } from './utils/userNameHelper';
import { ScreenAnimationsOverlay } from './components/ScreenAnimationsOverlay';
import { testFirestoreAnimationConnection } from './services/animationSettingsService';
import { ThemeProvider, useTheme } from './context/ThemeContext';

const TAB_TITLES: Record<NavigationTab, { message: string; subMessage: string }> = {
  dashboard: { message: 'Loading Dashboard...', subMessage: 'Summarizing claims and monthly statistics...' },
  'new-claim': { message: 'Preparing Overtime Claim...', subMessage: 'Loading timesheet calibrator & branch rates...' },
  history: { message: 'Loading Claim History...', subMessage: 'Retrieving records and printable documents...' },
  calendar: { message: 'Loading Integrated Calendar...', subMessage: 'Checking gazetted, bank, and mercantile holidays...' },
  branches: { message: 'Loading Branch Network...', subMessage: 'Listing active branches and locations...' },
  roles: { message: 'Loading Role Policies...', subMessage: 'Syncing overtime limits and hourly rates...' },
  users: { message: 'Loading User Management...', subMessage: 'Verifying user access and permission roles...' },
  audit: { message: 'Loading Audit Trail...', subMessage: 'Fetching security logs and activity records...' },
  employees: { message: 'Loading Employee Registry...', subMessage: 'Synchronizing staff records...' },
  designer: { message: 'Loading Template Calibration Designer...', subMessage: 'Loading precision millimeter canvas...' },
  notifications: { message: 'Loading Notifications...', subMessage: 'Syncing broadcast alerts & incoming messages...' },
  profile: { message: 'Loading My Profile...', subMessage: 'Summarizing personal details, claims & leave balances...' },
  settings: { message: 'Loading System Settings...', subMessage: 'Loading shift hours and system preferences...' },
};

function AppContent() {
  const { currentUser, userProfile, isSuperAdmin, isAdmin, loading, isLoggingOut, refreshUserProfile } = useAuth();
  const { bindUserSyncTarget } = useTheme();
  const isOpUser = userProfile?.claimType === 'OP';

  useEffect(() => {
    document.title = isOpUser ? 'Out of Pocket Claim Manager' : 'Overtime Claim Manager';
  }, [isOpUser]);

  useEffect(() => {
    bindUserSyncTarget(userProfile?.id || currentUser?.uid || null, userProfile?.themePreference);
  }, [userProfile?.id, currentUser?.uid, userProfile?.themePreference, bindUserSyncTarget]);

  useEffect(() => {
    const primaryId = userProfile?.id || currentUser?.uid || '';
    if (!primaryId) {
      bindNotificationUserContext(null);
      return;
    }
    bindNotificationUserContext({
      userId: primaryId,
      extraUserIds: [currentUser?.uid, userProfile?.id],
      userName: getCallingName(userProfile, currentUser?.email || 'Team Member'),
      userBranch: userProfile?.branch || '',
    });
  }, [
    userProfile?.id,
    userProfile?.name,
    userProfile?.callingName,
    userProfile?.branch,
    currentUser?.uid,
    currentUser?.email,
  ]);
  const [activeTab, setActiveTab] = useState<NavigationTab>(() => {
    const restored = consumeRestoredTabAfterOta();
    if (restored && restored in TAB_TITLES) {
      return restored as NavigationTab;
    }
    return 'dashboard';
  });
  const [editingClaim, setEditingClaim] = useState<ClaimRecord | null>(null);
  const [freshClaimNonce, setFreshClaimNonce] = useState(0);

  // Register current active tab so OTA reloads restore the exact view seamlessly
  useEffect(() => {
    return registerOtaTabProvider(() => activeTab);
  }, [activeTab]);

  // Real initial load tracking based on real auth/database load duration
  const [isInitialReady, setIsInitialReady] = useState(false);
  const [isInitialFadingOut, setIsInitialFadingOut] = useState(false);
  const loadStartRef = useRef<number>(Date.now());

  const [pageTransition, setPageTransition] = useState<{
    isVisible: boolean;
    message: string;
    subMessage: string;
  }>({
    isVisible: false,
    message: 'Loading...',
    subMessage: 'Switching view...',
  });

  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Automatically adjust initial load time according to real database & auth load time
  useEffect(() => {
    if (loading) return;

    // Real loading complete: smoothly fade out with minimum 350ms to appreciate clock spread animation
    const elapsed = Date.now() - loadStartRef.current;
    const remainingDelay = Math.max(0, 350 - elapsed);
    let finishTimer: ReturnType<typeof setTimeout> | null = null;

    const fadeTimer = setTimeout(() => {
      setIsInitialFadingOut(true);
      finishTimer = setTimeout(() => {
        setIsInitialReady(true);
      }, 300);
    }, remainingDelay);

    return () => {
      clearTimeout(fadeTimer);
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [loading]);

  // Safety fallback: ensure initial loading screen never stays visible longer than 3.5s under any condition
  useEffect(() => {
    let safetyFinishTimer: ReturnType<typeof setTimeout> | null = null;
    const safetyTimer = setTimeout(() => {
      setIsInitialFadingOut(true);
      safetyFinishTimer = setTimeout(() => {
        setIsInitialReady(true);
      }, 300);
    }, 3500);

    return () => {
      clearTimeout(safetyTimer);
      if (safetyFinishTimer) clearTimeout(safetyFinishTimer);
    };
  }, []);

  // Watchdog: guarantee PageTransitionOverlay can NEVER remain stuck visible over New Claim or any view
  useEffect(() => {
    if (!pageTransition.isVisible) return;
    const maxTimer = setTimeout(() => {
      setPageTransition(prev => (prev.isVisible ? { ...prev, isVisible: false } : prev));
    }, 950);
    return () => clearTimeout(maxTimer);
  }, [pageTransition.isVisible]);

  // Virtual keyboard scroll-into-view handler: automatically scroll focused mobile inputs into clear view
  useEffect(() => {
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 768) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        !target.closest('[role="dialog"], .fixed') &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          try {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch {
            target.scrollIntoView();
          }
        }, 280);
      }
    };

    window.addEventListener('focusin', handleFocusIn);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      if (scrollTimer) clearTimeout(scrollTimer);
    };
  }, []);

  // Cleanup tab transition timers on unmount
  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
      if (switchTimerRef.current) clearTimeout(switchTimerRef.current);
    };
  }, []);

  // Centralized tab transition without fragile nested rAF blocking
  const transitionToTab = (
    targetTab: NavigationTab,
    onBeforeSwitch?: () => void,
    customMessage?: string,
    customSubMessage?: string
  ) => {
    if (targetTab === activeTab && !onBeforeSwitch) return;

    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (switchTimerRef.current) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }

    const rawInfo = TAB_TITLES[targetTab] || {
      message: 'Loading Page...',
      subMessage: 'Switching view...',
    };
    const info =
      isOpUser && targetTab === 'new-claim'
        ? {
            message: 'Preparing Out of Pocket Claim...',
            subMessage: 'Loading timesheet calibrator & OP rates...',
          }
        : isOpUser && targetTab === 'roles'
        ? {
            message: 'Loading Role Policies...',
            subMessage: 'Syncing out of pocket policies and hourly rates...',
          }
        : rawInfo;

    setPageTransition({
      isVisible: true,
      message: customMessage || info.message,
      subMessage: customSubMessage || info.subMessage,
    });

    switchTimerRef.current = setTimeout(() => {
      try {
        if (onBeforeSwitch) onBeforeSwitch();
        if (targetTab === 'designer' && !isSuperAdmin) {
          setActiveTab('dashboard');
        } else {
          setActiveTab(targetTab);
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
      } catch (err) {
        console.error('Tab transition pre-switch error:', err);
      } finally {
        transitionTimerRef.current = setTimeout(() => {
          setPageTransition(prev => ({ ...prev, isVisible: false }));
        }, 320);
      }
    }, 200);
  };

  // Initialize automated user creation email dispatch trigger for admins
  useEffect(() => {
    if (isAdmin) {
      const unsub = initAutomatedUserCreationListener(isAdmin);
      return () => unsub();
    }
  }, [isAdmin]);

  // Safeguard: non-super-admins cannot access designer; non-admins cannot stay on users, audit, roles, or employees tabs
  useEffect(() => {
    if (loading) return;
    if (activeTab === 'designer' && !isSuperAdmin) {
      transitionToTab('dashboard');
      return;
    }
    if (
      !isAdmin &&
      (activeTab === 'users' ||
        activeTab === 'audit' ||
        activeTab === 'roles' ||
        activeTab === 'employees')
    ) {
      transitionToTab('dashboard');
    }
  }, [loading, isAdmin, isSuperAdmin, activeTab]);

  const needsPasswordReset = Boolean(
    userProfile?.mustChangePassword || userProfile?.isFirstLogin || userProfile?.passwordMatchesPf
  );
  const isAuthenticatedMainView = Boolean(
    !isLoggingOut && isInitialReady && currentUser && !needsPasswordReset
  );

  // Notify once when an OTA app update has just finished applying
  const pendingCompletedUpdateRef = useRef<{ version: string; releaseNotes?: string | null } | null>(null);
  const hasCheckedCompletedUpdateRef = useRef(false);
  useEffect(() => {
    if (!isInitialReady) return;
    if (!hasCheckedCompletedUpdateRef.current) {
      hasCheckedCompletedUpdateRef.current = true;
      pendingCompletedUpdateRef.current = consumeCompletedOtaUpdate();
    }
    const completed = pendingCompletedUpdateRef.current;
    if (!completed) return;

    const timer = setTimeout(() => {
      if (!pendingCompletedUpdateRef.current) return;
      const payload = pendingCompletedUpdateRef.current;
      pendingCompletedUpdateRef.current = null;
      notifyAppUpdateCompleted(payload);
    }, 320);

    return () => clearTimeout(timer);
  }, [isInitialReady]);

  // Notify once per session when today matches a registered holiday
  useEffect(() => {
    if (!isAuthenticatedMainView) return;
    const uid = userProfile?.id || currentUser?.uid || 'guest';
    const storageKey = `ot_holiday_island_shown_${uid}`;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const readShownSet = (): Set<string> => {
      try {
        const raw = sessionStorage.getItem(storageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed : []);
      } catch {
        return new Set();
      }
    };

    const persistShownKey = (key: string) => {
      try {
        const next = readShownSet();
        next.add(key);
        sessionStorage.setItem(storageKey, JSON.stringify(Array.from(next).slice(-20)));
      } catch {
        // ignore sessionStorage error
      }
    };

    const unsub = subscribeToHolidays((holidays) => {
      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      const todayMonthDay = `${mm}-${dd}`;

      const todaysHolidays = holidays.filter((h) => {
        if (!h || !h.date || !h.name) return false;
        if (h.date === todayStr) return true;
        return Boolean(h.isRecurringYearly && h.date.length >= 10 && h.date.slice(5, 10) === todayMonthDay);
      });

      if (todaysHolidays.length === 0) return;

      const shown = readShownSet();
      todaysHolidays.forEach((h, idx) => {
        const entryKey = `${todayStr}:${h.id || h.name}`;
        if (shown.has(entryKey)) return;

        const timer = setTimeout(() => {
          const latestShown = readShownSet();
          if (latestShown.has(entryKey)) return;
          persistShownKey(entryKey);
          notifyTodayHoliday({
            holidayName: h.name,
            holidayId: h.id,
            holidayDate: todayStr,
            description: h.description,
            claimType: userProfile?.claimType,
            onOpenCalendar: () => transitionToTab('calendar'),
          });
        }, 1200 + idx * 600);
        timers.push(timer);
      });
    });

    return () => {
      unsub();
      timers.forEach((t) => clearTimeout(t));
    };
  }, [isAuthenticatedMainView, userProfile?.id, currentUser?.uid, userProfile?.claimType]);

  const handleEditClaim = (claim: ClaimRecord) => {
    const isSubmitted = claim.status !== 'draft';
    transitionToTab(
      'new-claim',
      () => setEditingClaim(claim),
      isSubmitted ? 'Opening Submitted Sheet...' : 'Loading Timesheet...',
      isSubmitted
        ? 'Opening locked submitted claim sheet...'
        : 'Opening draft timesheet for editing...'
    );
  };

  const handleStartFreshClaim = () => {
    transitionToTab(
      'new-claim',
      () => {
        setEditingClaim(null);
        setFreshClaimNonce((prev) => prev + 1);
      },
      'Preparing New Claim...',
      'Initializing fresh timesheet template & rates...'
    );
  };

  let screenContent: React.ReactNode;

  if (isLoggingOut) {
    screenContent = (
      <>
        <LoadingScreen
          message="Signing Out..."
          subMessage="Securing session & clearing credentials..."
        />
        <ScreenAnimationsOverlay suppressed={true} />
      </>
    );
  } else if (!isInitialReady) {
    screenContent = (
      <>
        <LoadingScreen
          message={isOpUser ? 'Loading Out of Pocket Claim Engine...' : 'Loading Overtime Claim Engine...'}
          subMessage="Authenticating session & verifying roles..."
          isFadingOut={isInitialFadingOut}
        />
        <ScreenAnimationsOverlay suppressed={true} />
      </>
    );
  } else if (!currentUser) {
    screenContent = (
      <>
        <AuthScreen />
        <ScreenAnimationsOverlay />
      </>
    );
  } else if (needsPasswordReset) {
    screenContent = (
      <>
        <div className="min-h-dvh bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex flex-col justify-center items-center p-3 sm:p-4">
          <PasswordResetModal
            isOpen={true}
            onPasswordChanged={async () => {
              await refreshUserProfile();
            }}
          />
        </div>
        <ScreenAnimationsOverlay />
      </>
    );
  } else {
    screenContent = (
      <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-slate-900 dark:text-slate-100 hc-dark:text-white hc-light:text-black flex flex-col font-sans overflow-x-clip transition-colors duration-150">
        {/* Inter-Pages Transmission with White Background Expanding from Center */}
        <PageTransitionOverlay
          isVisible={pageTransition.isVisible}
          message={pageTransition.message}
          subMessage={pageTransition.subMessage}
        />

        {/* Top Navigation */}
        <Navbar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            if (tab === 'new-claim') handleStartFreshClaim();
            else transitionToTab(tab);
          }}
        />

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 max-w-7xl 2xl:max-w-[1440px] w-full mx-auto px-2.5 sm:px-5 lg:px-8 pt-3 sm:pt-6 mobile-nav-clearance">
          <ErrorBoundary
            resetKey={`${activeTab}:${editingClaim?.id || `fresh-${freshClaimNonce}`}`}
            fallbackTitle={activeTab === 'new-claim' ? 'Unable to load New Claim sheet' : 'Unable to display this section'}
            onBackHome={() => {
              setEditingClaim(null);
              setActiveTab('dashboard');
            }}
          >
            {activeTab === 'dashboard' && (
              <Dashboard
                onNavigate={(tab) => {
                  if (tab === 'new-claim') handleStartFreshClaim();
                  else transitionToTab(tab);
                }}
                onEditClaim={handleEditClaim}
              />
            )}

            {activeTab === 'new-claim' && (
              <ClaimEditor
                key={editingClaim?.id ? `claim-${editingClaim.id}` : `fresh-${freshClaimNonce}`}
                initialClaim={editingClaim}
                onClaimSaved={() => {}}
                onNavigateToHistory={() => transitionToTab('history', () => setEditingClaim(null))}
                onNavigateToDesigner={isSuperAdmin ? () => transitionToTab('designer') : undefined}
              />
            )}

            {activeTab === 'calendar' && <CalendarManager />}

            {activeTab === 'users' && isAdmin && <UserManagement />}
            {activeTab === 'branches' && <BranchManagement />}
            {activeTab === 'roles' && isAdmin && <RoleManagement />}
            {activeTab === 'audit' && isAdmin && <AuditLogViewer />}

            {activeTab === 'employees' && isAdmin && <EmployeeManager />}

            {activeTab === 'history' && (
              <ClaimHistory
                onEditClaim={handleEditClaim}
                onNavigateToNewClaim={handleStartFreshClaim}
              />
            )}

            {activeTab === 'designer' && isSuperAdmin && <TemplateDesigner />}

            {activeTab === 'notifications' && <NotificationCenter />}

            {activeTab === 'profile' && (
              <MyProfilePage
                onNavigate={(tab) => {
                  if (tab === 'new-claim') handleStartFreshClaim();
                  else transitionToTab(tab);
                }}
                onEditClaim={handleEditClaim}
              />
            )}

            {activeTab === 'settings' && <SettingsPage />}
          </ErrorBoundary>
        </main>

        {/* Footer (Desktop only) */}
        <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 hc-dark:border-white/70 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black py-4 text-center text-xs text-slate-500 dark:text-slate-400 hc-dark:text-zinc-200 hc-light:text-black hidden md:block">
          <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto px-4 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div>
              <strong className="text-slate-900 dark:text-white hc-light:text-black">
                {isOpUser ? 'OP Claim' : 'OT Claim'}
              </strong>{' '}
              &bull; Official A4 {isOpUser ? 'Out of Pocket' : 'Timesheet'} &amp; Claim System
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-light:text-black">
              <span>Signed in as: <strong className="text-slate-700 dark:text-slate-200 hc-dark:text-white hc-light:text-black">{getCallingName(userProfile, currentUser.email || 'User')}</strong> ({isSuperAdmin ? 'Super Admin' : isAdmin ? 'Admin' : 'User'})</span>
            </div>
          </div>
        </footer>

        {/* Screen Animations Overlay */}
        <ScreenAnimationsOverlay />
      </div>
    );
  }

  return (
    <>
      {screenContent}

      {/* Single persistent Dynamic Island host so notifications survive auth/view transitions */}
      <LiveNotificationToast
        activeTab={isAuthenticatedMainView ? activeTab : undefined}
        hasHeader={isAuthenticatedMainView}
        onOpenNotifications={
          isAuthenticatedMainView ? () => transitionToTab('notifications') : undefined
        }
      />

      {/* Offline Status Capsule */}
      <OfflineIndicator />
    </>
  );
}

export default function App() {
  useEffect(() => {
    testFirestoreAnimationConnection();
    return initOtaUpdater();
  }, []);

  return (
    <ErrorBoundary
      fallbackTitle="OT Claim encountered an unexpected display issue"
      onBackHome={() => window.location.reload()}
      backHomeLabel="Reload App"
    >
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
          <OTAUpdateBanner />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
