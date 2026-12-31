import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  Clock,
  Users,
  History,
  Sliders,
  Settings,
  PlusCircle,
  HelpCircle,
  UserCheck,
  LogOut,
  Shield,
  User,
  Calendar,
  ShieldCheck,
  Menu,
  MoreHorizontal,
  X,
  ChevronRight,
  ChevronDown,
  Sparkles,
  Building2,
  Briefcase,
  Bell,
  MapPin,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { ConfirmationModal } from './ConfirmationModal';
import { ClockLogo } from './ClockLogo';
import {
  isAppVisibleNotification,
  isNotificationForUser,
  isNotificationUnreadForUser,
  subscribeToNotifications,
} from '../services/notificationService';
import { getCallingName } from '../utils/userNameHelper';
import { useTheme } from '../context/ThemeContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { RoleRate } from '../types';
import {
  formatUserDesignationDisplay,
  subscribeToRoleRates,
} from '../utils/branchRoleManager';

export type NavigationTab =
  | 'dashboard'
  | 'new-claim'
  | 'calendar'
  | 'users'
  | 'branches'
  | 'locations'
  | 'roles'
  | 'employees'
  | 'history'
  | 'designer'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'audit';

interface NavbarProps {
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  onOpenHelp?: () => void;
}

interface MobileNavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive: boolean;
  badge?: boolean;
  onClick: () => void;
}

interface MobileCurvedNavBarProps {
  items: MobileNavItem[];
}

const MobileCurvedNavBar: React.FC<MobileCurvedNavBarProps> = ({ items }) => {
  const navRef = useRef<HTMLElement>(null);
  const [navWidth, setNavWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 400
  );

  const activeIndex = Math.max(0, items.findIndex((item) => item.isActive));
  const numItems = Math.max(1, items.length);
  const safeNavWidth = Number.isFinite(navWidth) && navWidth > 0 ? navWidth : 400;
  const itemWidth = safeNavWidth / numItems;
  const targetX = (activeIndex + 0.5) * itemWidth;
  const [valleyX, setValleyX] = useState<number>(targetX);
  const valleyXRef = useRef<number>(targetX);

  // Measure exact container width dynamically on load, resize, and orientation change
  useEffect(() => {
    const updateSize = () => {
      if (navRef.current) {
        const rect = navRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          setNavWidth(rect.width);
          return;
        }
      }
      if (typeof window !== 'undefined' && window.innerWidth > 0) {
        setNavWidth(window.innerWidth);
      }
    };

    updateSize();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && navRef.current) {
      resizeObserver = new ResizeObserver(() => updateSize());
      resizeObserver.observe(navRef.current);
    }

    window.addEventListener('resize', updateSize);
    window.addEventListener('orientationchange', updateSize);

    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
    };
  }, []);

  // Snap immediately on container width changes without lagging
  useEffect(() => {
    const newTarget = (activeIndex + 0.5) * (safeNavWidth / numItems);
    valleyXRef.current = newTarget;
    setValleyX(newTarget);
  }, [safeNavWidth, numItems]);

  // Smoothly animate curved valley horizontally when active tab changes
  useEffect(() => {
    let animId: number | null = null;
    let active = true;

    const animate = () => {
      if (!active) return;
      const current = valleyXRef.current;
      const diff = targetX - current;
      if (Math.abs(diff) < 0.3) {
        valleyXRef.current = targetX;
        setValleyX(targetX);
        return;
      }
      const next = current + diff * 0.28;
      valleyXRef.current = next;
      setValleyX(next);
      animId = requestAnimationFrame(animate);
    };

    if (Math.abs(targetX - valleyXRef.current) >= 0.3) {
      animId = requestAnimationFrame(animate);
    } else {
      valleyXRef.current = targetX;
      setValleyX(targetX);
    }

    return () => {
      active = false;
      if (animId !== null) cancelAnimationFrame(animId);
    };
  }, [targetX]);

  // Compute exact 1:1 pixel coordinate SVG valley path
  // The curve bends away from the selected button in a pure circular arc of radius 34px (68px diameter),
  // leaving an exact 10px uniform air gap around the 48px circle on ANY screen width!
  const cx = Number.isFinite(valleyX) ? valleyX : targetX;
  const totalW = Math.max(240, Math.round(safeNavWidth));
  const totalH = 76;
  const topY = 16;
  const isCompactPhone = safeNavWidth < 340;
  const r = isCompactPhone ? 28 : 34;

  const x0 = Math.max(0, cx - r);
  const x1 = Math.min(totalW, cx + r);

  const fillPath =
    `M 0 ${topY} ` +
    `L ${x0} ${topY} ` +
    `A ${r} ${r} 0 0 0 ${x1} ${topY} ` +
    `L ${totalW} ${topY} ` +
    `L ${totalW} ${totalH} ` +
    `L 0 ${totalH} Z`;

  const borderPath =
    `M 0 ${topY} ` +
    `L ${x0} ${topY} ` +
    `A ${r} ${r} 0 0 0 ${x1} ${topY} ` +
    `L ${totalW} ${topY}`;

  const { resolvedTheme } = useTheme();
  const isHcLight = resolvedTheme === 'hc-light';
  const isHcDarkOrAmber = resolvedTheme === 'hc-dark' || resolvedTheme === 'hc-amber';
  const isStandardDark = resolvedTheme === 'dark';
  const navFill = isHcLight
    ? '#ffffff'
    : isHcDarkOrAmber
    ? '#000000'
    : isStandardDark
    ? '#111722'
    : '#0f172a';
  const navStroke = isHcLight
    ? '#000000'
    : resolvedTheme === 'hc-amber'
    ? '#ffe066'
    : isHcDarkOrAmber
    ? '#ffffff'
    : isStandardDark
    ? '#2a3548'
    : '#475569';

  return (
    <nav
      ref={navRef}
      className="md:hidden fixed bottom-0 left-0 right-0 z-[70] h-[calc(4rem+env(safe-area-inset-bottom,0px))] pb-[env(safe-area-inset-bottom,0px)] overflow-visible flex items-center justify-around pointer-events-auto"
    >
      {/* Safe-area base backing for iOS/Android gesture bars */}
      <div
        aria-hidden="true"
        className={`absolute bottom-0 left-0 right-0 h-[env(safe-area-inset-bottom,0px)] pointer-events-none ${
          isHcLight
            ? 'bg-white'
            : isHcDarkOrAmber
            ? 'bg-black'
            : isStandardDark
            ? 'bg-[#111722]'
            : 'bg-[#0f172a]'
        }`}
      />
      {/* 1:1 True-Pixel SVG Half-Circle Notch Background (never distorted across any screen size) */}
      <svg
        viewBox={`0 0 ${totalW} 76`}
        className="absolute bottom-[env(safe-area-inset-bottom,0px)] left-0 right-0 w-full h-[76px] pointer-events-none drop-shadow-[0_-8px_25px_rgba(0,0,0,0.45)]"
      >
        <path d={fillPath} fill={navFill} />
        <path d={borderPath} fill="none" stroke={navStroke} strokeWidth={isHcLight || isHcDarkOrAmber ? '2' : '1.25'} />
      </svg>

      {items.map((item) => {
        const Icon = item.icon;
        const isSelected = item.isActive;

        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className="flex-1 min-w-0 h-full flex flex-col items-center justify-center relative cursor-pointer group focus:outline-hidden z-10 pt-1 px-0.5"
          >
            <div
              className={`relative flex items-center justify-center transition-all duration-300 ease-out ${
                isSelected
                  ? `${isCompactPhone ? '-translate-y-6 w-10 h-10' : '-translate-y-7 w-12 h-12'} scale-105 rounded-full bg-[#1d194b] dark:bg-indigo-600 hc-light:bg-black hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-300 hc-amber:text-black text-white shadow-xl shadow-[#0c0a22]/90 dark:shadow-[0_10px_24px_-4px_rgba(79,95,226,0.5)] border border-[#352e82]/80 dark:border-indigo-400/50 hc-light:border-black`
                  : 'translate-y-0 w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 rounded-xl text-slate-400 hc-light:text-black hc-dark:text-white group-hover:text-slate-200 group-hover:bg-[#1d194b]/30 dark:group-hover:bg-slate-800/80'
              }`}
            >
              <Icon
                className={`${isCompactPhone && isSelected ? 'w-4 h-4' : 'w-5 h-5'} relative z-10 transition-transform ${
                  isSelected ? 'stroke-[2.5]' : 'stroke-2'
                }`}
              />

              {/* Subtitle notification dot for Admin if not selected */}
              {item.badge && !isSelected && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-purple-500 ring-2 ring-slate-900 hc-light:ring-white" />
              )}
            </div>

            {/* Selected button label is hidden; unselected button displays label */}
            {!isSelected && (
              <span className="text-[9px] min-[360px]:text-[10px] mt-1 font-medium text-slate-400 hc-light:text-black hc-dark:text-white group-hover:text-slate-200 tracking-tight transition-opacity truncate max-w-full leading-tight">
                {item.label}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
};

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  onOpenHelp,
}) => {
  const { userProfile, isSuperAdmin, isAdmin, logout, currentUser } = useAuth();
  const isOpUser = userProfile?.claimType === 'OP';
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    const unsub = subscribeToRoleRates(setRoleRates);
    return () => unsub();
  }, []);

  // Desktop Dropdown State
  const [isAdminDropdownOpen, setIsAdminDropdownOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const adminDropdownRef = useRef<HTMLDivElement>(null);
  const profileDropdownRef = useRef<HTMLDivElement>(null);
  const profileModalRef = useRef<HTMLDivElement>(null);

  const notifUid = userProfile?.id || currentUser?.uid || '';
  const notifSecondaryUid =
    currentUser?.uid && currentUser.uid !== notifUid ? currentUser.uid : '';
  const notifProfileRef = useRef(userProfile);
  notifProfileRef.current = userProfile;
  const notifBranchKey = `${userProfile?.branch || ''}|${userProfile?.branchCode || ''}`;

  useEffect(() => {
    if (!notifUid) {
      setUnreadNotifCount(0);
      return;
    }
    const extraIds = notifSecondaryUid ? [notifSecondaryUid] : [];
    const unsub = subscribeToNotifications((list) => {
      const profileSnap = notifProfileRef.current;
      const count = list.filter(
        (n) =>
          isAppVisibleNotification(n) &&
          isNotificationForUser(n, profileSnap, notifSecondaryUid || notifUid) &&
          isNotificationUnreadForUser(n, notifUid, extraIds)
      ).length;
      setUnreadNotifCount(count);
    });
    return () => unsub();
  }, [notifUid, notifSecondaryUid, notifBranchKey]);

  // Close dropdowns on outside click or escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (adminDropdownRef.current && !adminDropdownRef.current.contains(event.target as Node)) {
        setIsAdminDropdownOpen(false);
      }
      if (
        profileDropdownRef.current &&
        !profileDropdownRef.current.contains(event.target as Node) &&
        (!profileModalRef.current || !profileModalRef.current.contains(event.target as Node))
      ) {
        setIsProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAdminDropdownOpen(false);
        setIsProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setIsLogoutConfirmOpen(false);
      setIsMobileMenuOpen(false);
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Primary desktop navigation links (everyday workflows)
  const primaryNavItems = [
    { id: 'dashboard' as NavigationTab, label: 'Dashboard', shortLabel: 'Dashboard', icon: Clock },
    { id: 'new-claim' as NavigationTab, label: 'New Claim', shortLabel: 'New', icon: FileText },
    { id: 'history' as NavigationTab, label: 'Claim History', shortLabel: 'History', icon: History },
    { id: 'calendar' as NavigationTab, label: 'Calendar', shortLabel: 'Calendar', icon: Calendar },
    { id: 'branches' as NavigationTab, label: 'Branch Network', shortLabel: 'Branches', icon: Building2 },
  ];

  // Administrative tools grouped into a dropdown (Admin Exclusive)
  const adminMenuItems = [
    {
      id: 'users' as NavigationTab,
      label: 'User Management',
      description: 'Staff accounts, PF numbers, roles & daily limits',
      icon: UserCheck,
      badge: 'Users',
      color: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
    },
    {
      id: 'employees' as NavigationTab,
      label: 'Employee Directory',
      description: 'Master staff database, rates & assigned limits',
      icon: Users,
      badge: 'Staff',
      color: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    },
    {
      id: 'branches' as NavigationTab,
      label: 'Branch Network',
      description: 'Corporate bank branches, branch codes & contacts',
      icon: Building2,
      badge: 'Branches',
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    },
    {
      id: 'roles' as NavigationTab,
      label: 'Roles & Rates',
      description: 'Designations, departments, claim types (OT/OP) & rates',
      icon: Briefcase,
      badge: isOpUser ? 'OP Rates' : 'OT Rates',
      color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    },
    // Super Admin exclusive tools
    ...(isSuperAdmin
      ? [
          {
            id: 'locations' as NavigationTab,
            label: 'Provinces, Areas, Grades',
            description: 'Configure branch provinces, linked areas & grades',
            icon: MapPin,
            badge: 'Super Admin',
            color: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
          },
          {
            id: 'designer' as NavigationTab,
            label: 'Template Designer',
            description: 'Official Form 10756 A4 canvas layout engine',
            icon: Sliders,
            badge: 'Super Admin',
            color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
          },
        ]
      : []),
    {
      id: 'audit' as NavigationTab,
      label: 'Audit Logs',
      description: 'Administrative modification trail & security events',
      icon: ShieldCheck,
      badge: 'Security',
      color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    },
    {
      id: 'notifications' as NavigationTab,
      label: 'Notifications',
      description: 'Broadcast branch/staff alerts & view received notifications',
      icon: Bell,
      badge: unreadNotifCount > 0 ? `${unreadNotifCount} New` : 'Alerts',
      color: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    },
    {
      id: 'profile' as NavigationTab,
      label: 'My Profile',
      description: isOpUser
        ? 'Personal data, OP claim summary & leave balances'
        : 'Personal data, OT claim summary & leave balances',
      icon: User,
      badge: 'Profile',
      color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    },
    {
      id: 'settings' as NavigationTab,
      label: 'System Settings',
      description: 'Default template, print offsets & view options',
      icon: Settings,
      badge: 'Config',
      color: 'text-slate-400 bg-slate-500/10 border-slate-500/30',
    },
  ];

  // Operations dropdown items (Standard Non-Admin Users)
  const userMenuItems = [
    {
      id: 'profile' as NavigationTab,
      label: 'My Profile',
      description: isOpUser
        ? 'Personal data, OP claim summary & leave balances'
        : 'Personal data, OT claim summary & leave balances',
      icon: User,
      badge: 'Profile',
      color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    },
    {
      id: 'notifications' as NavigationTab,
      label: 'Notifications',
      description: 'View announcements and updates from administrators',
      icon: Bell,
      badge: unreadNotifCount > 0 ? `${unreadNotifCount} New` : 'Inbox',
      color: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    },
    {
      id: 'branches' as NavigationTab,
      label: 'Branch Network',
      description: 'Corporate bank branches, branch codes, addresses & contacts',
      icon: Building2,
      badge: 'Branches',
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    },
    {
      id: 'settings' as NavigationTab,
      label: 'Privacy & Security',
      description: 'Personal data protection, account security & export',
      icon: Settings,
      badge: 'Config',
      color: 'text-slate-400 bg-slate-500/10 border-slate-500/30',
    },
  ];

  const dropdownItems = isAdmin ? adminMenuItems : userMenuItems;
  const isDropdownActive = dropdownItems.some(i => i.id === activeTab);
  const currentDropdownItem = dropdownItems.find(i => i.id === activeTab);
  const isMoreTabActive = isDropdownActive;

  return (
    <>
    <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top,0px)] bg-slate-900 dark:bg-[#0f1520]/92 dark:backdrop-blur-md hc-dark:bg-black hc-amber:bg-black hc-light:bg-white text-white hc-light:text-black shadow-md dark:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.75)] border-b border-slate-800 dark:border-slate-700/70 hc-dark:border-white/80 hc-light:border-black">
      <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto px-2.5 sm:px-5 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-2">
          {/* Logo & Branding */}
          <div
            className="flex items-center gap-2 sm:gap-3 cursor-pointer group min-w-0 flex-1 md:flex-initial shrink"
            onClick={() => {
              setIsAdminDropdownOpen(false);
              setIsProfileMenuOpen(false);
              onSelectTab('dashboard');
            }}
          >
            <div className="flex h-8 w-8 sm:h-10 sm:w-10 items-center justify-center group-hover:scale-105 transition-transform shrink-0">
              <ClockLogo className="w-8 h-8 sm:w-10 sm:h-10" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-sm sm:text-base lg:text-lg tracking-tight text-white hc-light:text-black truncate block">
                  Overtime Claim Manager
                </span>
              </div>
              <p className="text-xs text-slate-400 hc-light:text-slate-700 hidden xl:block truncate">
                {isOpUser ? 'Official A4 Claim & Out of Pocket Management' : 'Official A4 Claim & Overtime Management'}
              </p>
            </div>
          </div>

          {/* Desktop Navigation Links (>= md) */}
          <nav className="hidden md:flex items-center space-x-1 lg:space-x-1.5 shrink-0">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setIsAdminDropdownOpen(false);
                    setIsProfileMenuOpen(false);
                    onSelectTab(item.id);
                  }}
                  className={`flex items-center gap-1.5 px-2 lg:px-3 py-1.5 lg:py-2 rounded-xl text-xs lg:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-indigo-600 text-white hc-light:bg-black hc-light:text-white shadow-xs ring-1 ring-indigo-400/30'
                      : 'text-slate-300 hc-light:text-black hover:bg-slate-800 hc-light:hover:bg-slate-100 hover:text-white hc-light:hover:text-black'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden xl:inline">{item.label}</span>
                  <span className="inline xl:hidden">{item.shortLabel}</span>
                </button>
              );
            })}

            {/* Operations / Administration Dropdown */}
            <div className="relative" ref={adminDropdownRef}>
              <button
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  setIsAdminDropdownOpen(!isAdminDropdownOpen);
                }}
                className={`flex items-center gap-1.5 px-2 lg:px-3 py-1.5 lg:py-2 rounded-xl text-xs lg:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  isDropdownActive
                    ? isAdmin
                      ? 'bg-purple-900/50 text-purple-200 hc-light:bg-black hc-light:text-white border border-purple-500/50 shadow-xs ring-1 ring-purple-500/30'
                      : 'bg-indigo-600 text-white hc-light:bg-black hc-light:text-white shadow-xs ring-1 ring-indigo-400/30'
                    : isAdminDropdownOpen
                    ? 'bg-slate-800 text-white hc-light:bg-slate-200 hc-light:text-black border border-slate-700'
                    : 'text-slate-300 hc-light:text-black hover:bg-slate-800 hc-light:hover:bg-slate-100 hover:text-white hc-light:hover:text-black'
                }`}
              >
                {isAdmin ? (
                  <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0" />
                ) : (
                  <Sliders className="w-4 h-4 text-indigo-400 shrink-0" />
                )}
                <span className="hidden xl:inline">{isAdmin ? 'Administration' : 'More Tools'}</span>
                <span className="inline xl:hidden">{isAdmin ? 'Admin' : 'More'}</span>
                {unreadNotifCount > 0 && !currentDropdownItem && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
                {currentDropdownItem && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md hidden xl:inline-block ${
                      isAdmin
                        ? 'bg-purple-500/30 text-purple-200 border border-purple-500/40'
                        : 'bg-indigo-500/30 text-white border border-indigo-400/30'
                    }`}
                  >
                    {currentDropdownItem.badge}
                  </span>
                )}
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    isAdminDropdownOpen ? 'rotate-180 text-white' : 'text-slate-400'
                  }`}
                />
              </button>

              {/* Dropdown Popover */}
              {isAdminDropdownOpen && (
                <div
                  className={`absolute right-0 lg:left-0 lg:right-auto mt-2 ${
                    isAdmin ? 'w-80' : 'w-72'
                  } max-w-[calc(100vw-1.5rem)] rounded-2xl bg-slate-900 dark:bg-[#141b27]/96 dark:backdrop-blur-xl hc-light:bg-white hc-dark:bg-black hc-amber:bg-black border border-slate-700 dark:border-slate-700/90 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 shadow-2xl dark:shadow-[0_20px_50px_-14px_rgba(0,0,0,0.85)] py-2 z-50 animate-scale-in`}
                >
                  <div className="px-3.5 py-2 border-b border-slate-800/80 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40 flex items-center justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-purple-300 hc-light:text-black hc-amber:text-amber-300">
                      {isAdmin ? 'Admin & System Controls' : 'Additional Tools'}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-500/20 hc-light:bg-zinc-200 text-purple-300 hc-light:text-black hc-amber:text-amber-300 border border-purple-500/30 hc-light:border-black font-bold">
                      {dropdownItems.length} Sections
                    </span>
                  </div>

                  <div className="p-1.5 space-y-1 max-h-[calc(100dvh-140px)] overflow-y-auto">
                    {dropdownItems.map((item) => {
                      const Icon = item.icon;
                      const isSelected = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          onClick={() => {
                            setIsAdminDropdownOpen(false);
                            onSelectTab(item.id);
                          }}
                          className={`w-full flex items-start gap-3 p-2.5 rounded-xl transition text-left cursor-pointer group ${
                            isSelected
                              ? 'bg-purple-950/60 hc-light:bg-black hc-dark:bg-white/15 hc-amber:bg-amber-400/20 border border-purple-500/50 hc-light:border-black hc-dark:border-white text-white shadow-xs'
                              : 'hover:bg-slate-800/90 hc-light:hover:bg-zinc-100 text-slate-300 hc-light:text-black hover:text-white hc-light:hover:text-black'
                          }`}
                        >
                          <div
                            className={`p-2 rounded-lg shrink-0 border transition ${item.color} ${
                              isSelected ? 'ring-1 ring-purple-400 hc-light:ring-white' : 'group-hover:scale-105'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs truncate">{item.label}</span>
                              <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md border ${
                                isSelected
                                  ? 'bg-slate-800 hc-light:bg-white hc-light:text-black text-slate-300 border-slate-700'
                                  : 'bg-slate-800 hc-light:bg-zinc-100 text-slate-400 hc-light:text-black border-slate-700 hc-light:border-black'
                              }`}>
                                {item.badge}
                              </span>
                            </div>
                            <p className={`text-[10px] line-clamp-1 mt-0.5 ${
                              isSelected ? 'text-slate-300 hc-light:text-zinc-200' : 'text-slate-400 hc-light:text-slate-700'
                            }`}>
                              {item.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </nav>

          {/* Header Action Tools & User Profile */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* Quick-access Notifications Bell Button */}
            <button
              type="button"
              onClick={() => {
                setIsAdminDropdownOpen(false);
                setIsProfileMenuOpen(false);
                onSelectTab('notifications');
              }}
              className={`relative p-2 rounded-xl border transition cursor-pointer shrink-0 ${
                activeTab === 'notifications'
                  ? 'bg-indigo-600/25 border-indigo-400/70 text-white hc-light:bg-black hc-light:text-white hc-light:border-black hc-dark:bg-white/20 hc-dark:border-white hc-amber:bg-amber-400/20 hc-amber:border-amber-400 hc-amber:text-amber-300'
                  : 'bg-slate-800/80 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 hover:border-slate-600 hc-light:bg-slate-100 hc-light:border-black hc-light:text-black hc-light:hover:bg-slate-200 hc-dark:bg-black hc-dark:border-white/50 hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400/50 hc-amber:text-amber-300'
              }`}
              title={
                unreadNotifCount > 0
                  ? `Notifications (${unreadNotifCount} unread)`
                  : 'Notifications'
              }
              aria-label={
                unreadNotifCount > 0
                  ? `Open notifications, ${unreadNotifCount} unread`
                  : 'Open notifications'
              }
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-rose-500 text-white hc-light:bg-black hc-light:text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-[9px] font-extrabold leading-none flex items-center justify-center shadow-sm tabular-nums ring-2 ring-slate-900 hc-light:ring-white hc-dark:ring-black hc-amber:ring-black">
                  {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                </span>
              )}
            </button>

            {/* User Profile Capsule & Dropdown */}
            {userProfile && (
              <div className="relative" ref={profileDropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsAdminDropdownOpen(false);
                    setIsProfileMenuOpen(!isProfileMenuOpen);
                  }}
                  className={`flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 p-0.5 sm:px-2.5 sm:py-1.5 rounded-full sm:rounded-xl bg-transparent sm:bg-slate-800/90 sm:hc-light:bg-slate-100 sm:hc-dark:bg-black sm:hc-amber:bg-black sm:border transition cursor-pointer ${
                    isProfileMenuOpen || activeTab === 'profile'
                      ? 'sm:border-indigo-500 sm:bg-slate-800 sm:hc-light:bg-slate-200 sm:ring-1 sm:ring-indigo-500/30'
                      : 'sm:border-slate-700/80 sm:hc-light:border-black sm:hc-dark:border-white/50 sm:hc-amber:border-amber-400/50 hover:bg-slate-800/60 sm:hover:bg-slate-800 hc-light:hover:bg-slate-200 sm:hover:border-slate-600'
                  }`}
                  title={`View Profile & Account (${isOnline ? 'Online' : 'Offline'})`}
                  aria-label={`View Profile & Account, internet connection ${isOnline ? 'online' : 'offline'}`}
                >
                  <span
                    className={`inline-flex items-center justify-center rounded-full shrink-0 ring-2 ring-offset-[1.5px] ring-offset-slate-900 sm:ring-offset-slate-800 hc-light:ring-offset-white sm:hc-light:ring-offset-slate-100 hc-dark:ring-offset-black hc-amber:ring-offset-black transition-colors duration-300 ${
                      isOnline ? 'ring-emerald-500' : 'ring-red-500'
                    }`}
                  >
                    {userProfile.photoURL ? (
                      <img
                        src={userProfile.photoURL}
                        alt={getCallingName(userProfile, 'User')}
                        className="h-8 w-8 sm:h-7 sm:w-7 rounded-full object-cover shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-full bg-indigo-600 hc-light:bg-black font-bold text-white text-[11px] shrink-0">
                        {getCallingName(userProfile, 'U').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </span>
                  <div className="text-left hidden md:block">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-200 hc-light:text-black hc-dark:text-white hc-amber:text-amber-300 truncate max-w-[80px] lg:max-w-[130px] xl:max-w-[165px]">
                        {userProfile.employeeNumber || userProfile.pfNumber || getCallingName(userProfile, 'User')}
                      </span>
                      <span
                        className={`text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded hidden sm:inline-block ${
                          isSuperAdmin
                            ? 'bg-amber-500/30 text-amber-300 hc-light:bg-amber-200 hc-light:text-black border border-amber-500/40 hc-light:border-black'
                            : isAdmin
                            ? 'bg-purple-500/30 text-purple-300 hc-light:bg-purple-200 hc-light:text-black border border-purple-500/40 hc-light:border-black'
                            : 'bg-blue-500/30 text-blue-300 hc-light:bg-blue-200 hc-light:text-black border border-blue-500/40 hc-light:border-black'
                        }`}
                      >
                        {isSuperAdmin ? 'Super Admin' : isAdmin ? 'Admin' : 'User'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 hc-light:text-slate-800 hc-amber:text-amber-200/80 font-mono hidden xl:block">
                      {isOpUser
                        ? 'Form 10610 • OP'
                        : `Cap: ${userProfile.maxOtHoursPerDay !== undefined ? `${userProfile.maxOtHoursPerDay}h` : '2h'} • ${userProfile.claimType || 'OT'}`}
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 hc-light:text-black transition-transform hidden sm:block ${
                      isProfileMenuOpen ? 'rotate-180 text-white hc-light:text-black' : ''
                    }`}
                  />
                </button>

              </div>
            )}

            {/* PWA Install Button */}
            <PWAInstallButton />

            {/* Direct Logout Button */}
            <button
              onClick={() => setIsLogoutConfirmOpen(true)}
              className="p-2 text-slate-400 hc-light:text-black hover:text-rose-400 hc-light:hover:text-rose-700 hover:bg-slate-800 hc-light:hover:bg-slate-100 rounded-xl transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>

      {/* Profile Details Modal Card - Rendered at root z-[60] cleanly above page content and below bottom nav z-[70] */}
      {userProfile && isProfileMenuOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center p-4 sm:p-6 bg-slate-950/70 backdrop-blur-xs animate-fade-in">
          {/* Backdrop click to close */}
          <div
            className="fixed inset-0"
            onClick={() => setIsProfileMenuOpen(false)}
          />

          <div
            ref={profileModalRef}
            className="relative w-full max-w-sm sm:max-w-md rounded-3xl bg-slate-900 dark:bg-[#141b27] hc-light:bg-white hc-dark:bg-black hc-amber:bg-black border border-slate-700/90 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 shadow-2xl dark:shadow-[0_24px_60px_-16px_rgba(0,0,0,0.88)] py-4 z-10 animate-scale-in modal-panel-safe max-h-[90dvh] overflow-y-auto"
          >
            {/* Card Title & Close Button */}
            <div className="px-5 pb-3 border-b border-slate-800 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 hc-light:text-black hc-amber:text-amber-300 uppercase tracking-wider">
                Employee Profile &amp; Account
              </span>
              <button
                type="button"
                onClick={() => setIsProfileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hc-light:text-black hover:text-white hc-light:hover:text-black hover:bg-slate-800 hc-light:hover:bg-zinc-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* User Info Header */}
            <div className="px-5 py-4 border-b border-slate-800 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40">
              <div className="flex items-center gap-3.5">
                {userProfile.photoURL ? (
                  <img
                    src={userProfile.photoURL}
                    alt={getCallingName(userProfile, 'User')}
                    className="h-12 w-12 rounded-2xl object-cover border border-slate-600 hc-light:border-black shrink-0 shadow-md"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 hc-light:bg-black font-bold text-white text-base shrink-0 shadow-md">
                    {getCallingName(userProfile, 'U').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h4 className="font-bold text-sm sm:text-base text-white hc-light:text-black hc-amber:text-amber-300 truncate">
                    {getCallingName(userProfile, 'User')}
                  </h4>
                  {userProfile.callingName && userProfile.callingName.trim() !== userProfile.name && (
                    <p className="text-[11px] text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 truncate">
                      Sheet Name: {userProfile.name}
                    </p>
                  )}
                  <p className="text-xs text-slate-400 hc-light:text-slate-800 hc-amber:text-amber-200/80 truncate">{userProfile.email}</p>
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    <span className="font-mono text-[10px] font-bold text-indigo-300 hc-light:text-black bg-indigo-500/20 hc-light:bg-zinc-100 px-2 py-0.5 rounded-md border border-indigo-500/30 hc-light:border-black">
                      {userProfile.employeeNumber || userProfile.pfNumber}
                    </span>
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border ${
                      isSuperAdmin
                        ? 'bg-amber-500/20 text-amber-300 hc-light:bg-amber-100 hc-light:text-black border-amber-500/40 hc-light:border-black'
                        : isAdmin
                        ? 'bg-purple-500/20 text-purple-300 hc-light:bg-purple-100 hc-light:text-black border-purple-500/30 hc-light:border-black'
                        : 'bg-blue-500/20 text-blue-300 hc-light:bg-blue-100 hc-light:text-black border-blue-500/30 hc-light:border-black'
                    }`}>
                      {isSuperAdmin ? 'Super Admin' : isAdmin ? 'Administrator' : 'Standard User'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Profile Specifics Matrix */}
            <div className="px-4 sm:px-5 py-3.5 text-xs border-b border-slate-800 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40 space-y-2 text-slate-300 hc-light:text-black hc-amber:text-amber-200">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 shrink-0">Branch Office:</span>
                <span className="font-semibold text-slate-100 hc-light:text-black hc-amber:text-amber-300 truncate min-w-0 flex-1 text-right">{userProfile.branch}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 shrink-0">Designation:</span>
                <span className="font-semibold text-slate-100 hc-light:text-black hc-amber:text-amber-300 truncate min-w-0 flex-1 text-right">{formatUserDesignationDisplay(userProfile, roleRates, 'Staff')}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 shrink-0">Department:</span>
                <span className="font-semibold text-slate-100 hc-light:text-black hc-amber:text-amber-300 truncate min-w-0 flex-1 text-right">{userProfile.department}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 shrink-0">
                  {isOpUser ? 'Claim Policy:' : 'Daily OT Limit:'}
                </span>
                <span className="font-semibold text-emerald-400 hc-light:text-emerald-800 truncate min-w-0 flex-1 text-right">
                  {isOpUser
                    ? 'No daily cap • OP Sheet'
                    : `${userProfile.maxOtHoursPerDay !== undefined ? `${userProfile.maxOtHoursPerDay} hrs max/day` : '2.0 hrs max/day'} • ${userProfile.claimType || 'OT'} Sheet`}
                </span>
              </div>
            </div>

            {/* Action Shortcuts */}
            <div className="p-3 space-y-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  onSelectTab('profile');
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 hc-light:bg-black hc-light:text-white text-indigo-200 hc-amber:text-amber-200 border border-indigo-500/40 hc-light:border-black transition text-left cursor-pointer font-bold"
              >
                <span className="inline-flex items-center gap-3">
                  <User className="w-4 h-4 text-indigo-400 hc-light:text-white" />
                  <span>My Profile &amp; Summary</span>
                </span>
                <ChevronRight className="w-4 h-4 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  onSelectTab('settings');
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-slate-200 hc-light:text-black hc-amber:text-amber-200 hover:text-white hc-light:hover:text-black hover:bg-slate-800/80 hc-light:hover:bg-zinc-100 transition text-left cursor-pointer border border-transparent hover:border-slate-700 hc-light:hover:border-black"
              >
                <Settings className="w-4 h-4 text-slate-400 hc-light:text-black" />
                <span>Preferences &amp; Printer Offsets</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsProfileMenuOpen(false);
                  setIsLogoutConfirmOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-rose-300 hc-light:text-rose-800 hover:text-rose-200 hc-light:hover:text-rose-950 hover:bg-rose-950/40 hc-light:hover:bg-rose-50 border border-transparent hover:border-rose-900/50 hc-light:hover:border-rose-700 transition text-left cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-rose-400 hc-light:text-rose-700" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom-Docked Hub Drawer (Sits cleanly above bottom nav bar) */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[60] modal-backdrop-safe flex flex-col justify-end bg-slate-950/70 backdrop-blur-xs animate-fade-in">
          <div
            className="fixed inset-0"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div className="relative w-full max-w-lg mx-auto bg-slate-900 hc-light:bg-white hc-dark:bg-black hc-amber:bg-black border border-slate-700/80 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 rounded-3xl p-4 sm:p-5 pb-5 sm:pb-6 shadow-2xl space-y-3 z-10 animate-slide-up modal-panel-safe overflow-y-auto">
            {/* Grab handle */}
            <div className="w-12 h-1.5 bg-slate-700 hc-light:bg-black/30 rounded-full mx-auto mb-2" />

            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {userProfile?.photoURL ? (
                  <img
                    src={userProfile.photoURL}
                    alt={getCallingName(userProfile, 'User')}
                    className="w-8 h-8 rounded-xl object-cover border border-slate-600 hc-light:border-black shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="p-1.5 rounded-lg bg-indigo-500/20 hc-light:bg-zinc-100 text-indigo-400 hc-light:text-black shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-sm text-white hc-light:text-black hc-amber:text-amber-300 truncate">Application Sections</h3>
                  <p className="text-[10px] text-slate-400 hc-light:text-slate-700 hc-amber:text-amber-200/80 truncate">
                    Logged in as {getCallingName(userProfile, 'User')} ({userProfile?.employeeNumber || userProfile?.pfNumber})
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="p-1 rounded-lg text-slate-400 hc-light:text-black hover:text-white hc-light:hover:text-black shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Application Section Links in Pairs (If an item is not paired, spans full area) */}
            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 text-xs">
              {(() => {
                const sectionItems = [
                  ...(isAdmin
                    ? [
                        {
                          id: 'users' as NavigationTab,
                          label: 'User Admin',
                          desc: isOpUser ? 'OP policies & roles' : 'OT limits & roles',
                          icon: UserCheck,
                          color: 'text-purple-400 hc-light:text-black',
                          activeBg: 'bg-purple-900/40 hc-light:bg-black hc-light:text-white border-purple-500 text-purple-200',
                        },
                        {
                          id: 'roles' as NavigationTab,
                          label: 'Roles & Rates',
                          desc: isOpUser ? 'Out of Pocket Rates' : 'Overtime Rates',
                          icon: Briefcase,
                          color: 'text-amber-400 hc-light:text-black',
                          activeBg: 'bg-amber-900/40 hc-light:bg-black hc-light:text-white border-amber-500 text-amber-200',
                        },
                        {
                          id: 'audit' as NavigationTab,
                          label: 'Audit Logs',
                          desc: 'Traceability',
                          icon: ShieldCheck,
                          color: 'text-blue-400 hc-light:text-black',
                          activeBg: 'bg-blue-900/40 hc-light:bg-black hc-light:text-white border-blue-500 text-blue-200',
                        },
                        ...(isSuperAdmin
                          ? [
                              {
                                id: 'locations' as NavigationTab,
                                label: 'Provinces, Areas, Grades',
                                desc: 'Locations & grades',
                                icon: MapPin,
                                color: 'text-teal-400 hc-light:text-black',
                                activeBg: 'bg-teal-900/40 hc-light:bg-black hc-light:text-white border-teal-500 text-teal-200',
                              },
                              {
                                id: 'designer' as NavigationTab,
                                label: 'Designer',
                                desc: 'A4 Template Calib',
                                icon: Sliders,
                                color: 'text-indigo-400 hc-light:text-black',
                                activeBg: 'bg-indigo-900/40 hc-light:bg-black hc-light:text-white border-indigo-500 text-indigo-200',
                              },
                            ]
                          : []),
                        {
                          id: 'employees' as NavigationTab,
                          label: 'Employees',
                          desc: 'Profiles & rates',
                          icon: Users,
                          color: 'text-blue-400 hc-light:text-black',
                          activeBg: 'bg-blue-900/40 hc-light:bg-black hc-light:text-white border-blue-500 text-blue-200',
                        },
                      ]
                    : []),
                  {
                    id: 'profile' as NavigationTab,
                    label: 'My Profile',
                    desc: 'Claims, leaves & info',
                    icon: User,
                    color: 'text-indigo-400 hc-light:text-black',
                    activeBg: 'bg-indigo-900/40 hc-light:bg-black hc-light:text-white border-indigo-500 text-indigo-200',
                  },
                  {
                    id: 'notifications' as NavigationTab,
                    label: 'Notifications',
                    desc: unreadNotifCount > 0 ? `${unreadNotifCount} unread alert${unreadNotifCount === 1 ? '' : 's'}` : 'Alerts & broadcasts',
                    icon: Bell,
                    color: 'text-rose-400 hc-light:text-black',
                    activeBg: 'bg-rose-900/40 hc-light:bg-black hc-light:text-white border-rose-500 text-rose-200',
                  },
                  {
                    id: 'branches' as NavigationTab,
                    label: 'Branches',
                    desc: 'Branch Network',
                    icon: Building2,
                    color: 'text-emerald-400 hc-light:text-black',
                    activeBg: 'bg-emerald-900/40 hc-light:bg-black hc-light:text-white border-emerald-500 text-emerald-200',
                  },
                  {
                    id: 'settings' as NavigationTab,
                    label: 'Settings',
                    desc: 'Theme, format & offsets',
                    icon: Settings,
                    color: 'text-slate-300 hc-light:text-black',
                    activeBg: 'bg-indigo-900/40 hc-light:bg-black hc-light:text-white border-indigo-500 text-indigo-200',
                  },
                  {
                    id: 'logout' as const,
                    label: 'Sign Out',
                    desc: 'End session',
                    icon: LogOut,
                    color: 'text-rose-400 hc-light:text-rose-700',
                    activeBg: '',
                    isLogout: true,
                  },
                ];

                return sectionItems.map((item, index) => {
                  const isUnpaired = sectionItems.length % 2 !== 0 && index === sectionItems.length - 1;
                  const isActive = !item.isLogout && activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        if (item.isLogout) {
                          setIsLogoutConfirmOpen(true);
                        } else {
                          onSelectTab(item.id as NavigationTab);
                        }
                      }}
                      className={`flex flex-col items-center justify-center gap-1.5 p-2.5 sm:p-3 rounded-2xl border text-center transition cursor-pointer min-w-0 ${
                        isUnpaired ? 'min-[340px]:col-span-2 py-3 sm:py-3.5' : ''
                      } ${
                        item.isLogout
                          ? 'bg-rose-950/40 hc-light:bg-rose-50 border-rose-800/50 hc-light:border-rose-700 text-rose-300 hc-light:text-rose-900 hover:bg-rose-900/50 hc-light:hover:bg-rose-100'
                          : isActive
                            ? `${item.activeBg} font-bold`
                            : 'bg-slate-800/80 hc-light:bg-zinc-50 hc-dark:bg-zinc-950 hc-amber:bg-black border-slate-700/80 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 text-slate-200 hc-light:text-black hc-amber:text-amber-200 hover:bg-slate-700 hc-light:hover:bg-zinc-100'
                      }`}
                    >
                      <item.icon className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${isActive ? 'hc-light:text-white' : item.color} shrink-0`} />
                      <div className="min-w-0 w-full text-center">
                        <span className="block font-bold truncate text-center">{item.label}</span>
                        <span
                          className={`text-[10px] block truncate text-center ${
                            item.isLogout ? 'text-rose-400/80 hc-light:text-rose-800' : isActive ? 'text-slate-300 hc-light:text-zinc-200' : 'text-slate-400 hc-light:text-slate-700'
                          }`}
                        >
                          {item.desc}
                        </span>
                      </div>
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      <ConfirmationModal
        isOpen={isLogoutConfirmOpen}
        onClose={() => setIsLogoutConfirmOpen(false)}
        onConfirm={handleConfirmLogout}
        title="Sign Out of Account"
        message={`Are you sure you want to log out, ${getCallingName(userProfile, 'User')}? You will need to sign in again to create or view ${isOpUser ? 'out of pocket' : 'overtime'} claims.`}
        confirmText="Yes, Sign Out"
        cancelText="Stay Signed In"
        variant="warning"
        isLoading={isLoggingOut}
        details={[
          { label: 'Logged-in Account', value: userProfile?.email || currentUser?.email || 'Current User' },
          { label: 'Role', value: isAdmin ? 'Administrator' : 'Standard User' },
        ]}
      />

    {/* Persistent Bottom-Docked Mobile Navigation Bar (outside header stacking context) */}
    {(() => {
      const mobileNavItems: MobileNavItem[] = [
        {
          id: 'dashboard',
          label: 'Dashboard',
          icon: Clock,
          isActive: activeTab === 'dashboard' && !isMobileMenuOpen,
          onClick: () => {
            setIsProfileMenuOpen(false);
            setIsMobileMenuOpen(false);
            onSelectTab('dashboard');
          },
        },
        {
          id: 'history',
          label: 'History',
          icon: History,
          isActive: activeTab === 'history' && !isMobileMenuOpen,
          onClick: () => {
            setIsProfileMenuOpen(false);
            setIsMobileMenuOpen(false);
            onSelectTab('history');
          },
        },
        {
          id: 'new-claim',
          label: 'New Claim',
          icon: PlusCircle,
          isActive: activeTab === 'new-claim' && !isMobileMenuOpen,
          onClick: () => {
            setIsProfileMenuOpen(false);
            setIsMobileMenuOpen(false);
            onSelectTab('new-claim');
          },
        },
        {
          id: 'calendar',
          label: 'Calendar',
          icon: Calendar,
          isActive: activeTab === 'calendar' && !isMobileMenuOpen,
          onClick: () => {
            setIsProfileMenuOpen(false);
            setIsMobileMenuOpen(false);
            onSelectTab('calendar');
          },
        },
        {
          id: 'more',
          label: isAdmin ? 'Admin' : 'More',
          icon: isAdmin ? ShieldCheck : MoreHorizontal,
          isActive: isMoreTabActive || isMobileMenuOpen,
          badge: isAdmin || unreadNotifCount > 0,
          onClick: () => {
            setIsProfileMenuOpen(false);
            setIsMobileMenuOpen(!isMobileMenuOpen);
          },
        },
      ];

      return <MobileCurvedNavBar items={mobileNavItems} />;
    })()}
    </>
  );
};
