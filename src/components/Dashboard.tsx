import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Clock,
  FileText,
  Users,
  PlusCircle,
  Sparkles,
  CheckCircle2,
  Shield,
  Banknote,
  Building2,
  Search,
  RotateCcw,
  Lock,
  Check,
  X,
  ChevronDown,
  Calendar,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import { ClaimRecord, Branch, UserProfile } from '../types';
import { MONTH_NAMES } from '../utils/timeCalculations';
import { NavigationTab } from './Navbar';
import { useAuth } from '../context/AuthContext';
import { subscribeToBranches } from '../utils/branchRoleManager';
import { KpiGridSkeleton } from './Skeleton';
import { MonthlyProgressChart, MonthlyProgressDatum } from './MonthlyProgressChart';
import { getCallingName } from '../utils/userNameHelper';
import { ModernSelect } from './ModernSelect';

interface DashboardProps {
  onNavigate: (tab: NavigationTab) => void;
  onEditClaim?: (claim: ClaimRecord) => void;
  onOpenHelp?: () => void;
}

function getPreviousCalendarMonth(refDate: Date = new Date()): { month: string; monthIndex: number; year: number } {
  const prev = new Date(refDate.getFullYear(), refDate.getMonth() - 1, 1);
  const idx = prev.getMonth();
  return {
    month: MONTH_NAMES[idx],
    monthIndex: idx,
    year: prev.getFullYear(),
  };
}

function normalizeStr(val?: string | null): string {
  return (val || '').trim().toLowerCase();
}

function normalizeMonthIndex(monthVal: string | number | undefined): number {
  if (typeof monthVal === 'number' && Number.isFinite(monthVal)) {
    if (monthVal >= 1 && monthVal <= 12) return monthVal - 1;
    if (monthVal >= 0 && monthVal <= 11) return monthVal;
    return -1;
  }
  const clean = normalizeStr(String(monthVal || ''));
  if (!clean) return -1;
  const fullIdx = MONTH_NAMES.findIndex(m => m.toLowerCase() === clean);
  if (fullIdx >= 0) return fullIdx;
  const shortIdx = MONTH_NAMES.findIndex(m => m.slice(0, 3).toLowerCase() === clean);
  if (shortIdx >= 0) return shortIdx;
  const parsed = parseInt(clean, 10);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 12) return parsed - 1;
  return -1;
}

function getClaimAmount(c: ClaimRecord): number {
  if (typeof c.totalOtPayment === 'number' && Number.isFinite(c.totalOtPayment)) {
    return c.totalOtPayment;
  }
  const payA = typeof c.otPaymentDueA === 'number' && Number.isFinite(c.otPaymentDueA) ? c.otPaymentDueA : 0;
  const payB = typeof c.otPaymentDueB === 'number' && Number.isFinite(c.otPaymentDueB) ? c.otPaymentDueB : 0;
  const daysPay = typeof c.daysPayTotal === 'number' && Number.isFinite(c.daysPayTotal) ? c.daysPayTotal : 0;
  if (payA + payB + daysPay > 0) {
    return Math.round((payA + payB + daysPay) * 100) / 100;
  }
  if (c.hourlyRate && c.totalDecimalHours) {
    return Math.round(Number(c.hourlyRate) * Number(c.totalDecimalHours) * 100) / 100;
  }
  return 0;
}

interface SuperAdminBranchOption {
  key: string;
  label: string;
  code?: string;
}

interface SuperAdminUserOption {
  id: string;
  name: string;
  fullName: string;
  pf: string;
  email: string;
  branch: string;
  branchCode?: string;
}

interface SearchableSingleSelectDropdownProps<T> {
  label: string;
  selectedValue: string;
  allLabel: string;
  placeholder: string;
  emptyText: string;
  options: T[];
  getValue: (item: T) => string;
  getTriggerText: (item: T) => string;
  getSearchText: (item: T) => string;
  renderOption: (item: T, isSelected: boolean) => React.ReactNode;
  icon: React.ReactNode;
  onChange: (value: string) => void;
}

function SearchableSingleSelectDropdown<T>({
  label,
  selectedValue,
  allLabel,
  placeholder,
  emptyText,
  options,
  getValue,
  getTriggerText,
  getSearchText,
  renderOption,
  icon,
  onChange,
}: SearchableSingleSelectDropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSearchTerm('');
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  const filteredOptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return options;
    return options.filter((item) => getSearchText(item).toLowerCase().includes(q));
  }, [options, searchTerm, getSearchText]);

  const selectedItem = useMemo(() => {
    if (selectedValue === 'ALL') return null;
    return options.find((item) => getValue(item) === selectedValue) || null;
  }, [options, selectedValue, getValue]);

  const displayTriggerText = selectedItem ? getTriggerText(selectedItem) : allLabel;
  const showAllRow = !searchTerm.trim() || allLabel.toLowerCase().includes(searchTerm.trim().toLowerCase());

  return (
    <div className="min-w-0">
      <div className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-300 hc-light:text-black mb-1 truncate">
        {label}
      </div>
      <div
        role="combobox"
        tabIndex={0}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label}
        onClick={() => setIsOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsOpen(true);
          }
        }}
        className={`w-full h-10 px-2.5 sm:px-3 rounded-xl border bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black flex items-center justify-between gap-1.5 sm:gap-2 cursor-pointer select-none transition ${
          isOpen
            ? 'border-indigo-500 dark:border-indigo-400 hc-dark:border-sky-400 hc-amber:border-amber-300 ring-2 ring-indigo-500/20'
            : 'border-slate-300 dark:border-slate-700 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 hover:border-slate-400 dark:hover:border-slate-600'
        }`}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <span className="shrink-0 text-indigo-600 dark:text-indigo-400 hc-dark:text-sky-300 hc-amber:text-amber-300 hc-light:text-black">{icon}</span>
          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black truncate">
            {displayTriggerText}
          </span>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 dark:text-slate-400 hc-light:text-black shrink-0 transition-transform ${
            isOpen ? 'rotate-180 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300' : ''
          }`}
        />
      </div>

      {isOpen && (
        <div
          className="fixed inset-0 z-[95] modal-backdrop-safe flex items-center justify-center p-3 sm:p-4 bg-slate-950/45 dark:bg-black/70 backdrop-blur-xs animate-fade-in"
          onClick={() => setIsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-light:border-2 hc-light:border-black hc-dark:border-white hc-amber:border-amber-400 shadow-2xl overflow-hidden animate-scale-in modal-panel-safe max-h-[82dvh] sm:max-h-[72dvh] flex flex-col"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 hc-light:border-black hc-dark:border-white/30 hc-amber:border-amber-400/40 bg-slate-50/80 dark:bg-slate-800/80 hc-dark:bg-zinc-950 hc-amber:bg-amber-950/30 hc-light:bg-zinc-100 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-indigo-600 dark:text-indigo-400 hc-dark:text-sky-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">{icon}</span>
                <span className="text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-300 hc-light:text-black truncate">{label}</span>
              </div>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setIsOpen(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsOpen(false);
                  }
                }}
                className="p-1 rounded-lg text-slate-400 dark:text-slate-300 hc-light:text-black hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700 transition cursor-pointer"
                aria-label={`Close ${label} selector`}
              >
                <X className="w-4 h-4" />
              </div>
            </div>

            <div className="p-3 border-b border-slate-100 dark:border-slate-800 hc-light:border-black/30 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 hc-light:text-black absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={placeholder}
                  className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-light:border-black hc-dark:border-white/50 hc-amber:border-amber-400/60 rounded-xl focus:bg-white dark:focus:bg-slate-950 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black"
                />
                {searchTerm && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setSearchTerm('')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSearchTerm('');
                      }
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 hc-light:divide-black/20 hc-dark:divide-white/20 py-1" role="listbox">
              {showAllRow && (
                <div
                  role="option"
                  tabIndex={0}
                  aria-selected={selectedValue === 'ALL'}
                  onClick={() => {
                    onChange('ALL');
                    setIsOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange('ALL');
                      setIsOpen(false);
                    }
                  }}
                  className={`w-full px-4 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                    selectedValue === 'ALL'
                      ? 'bg-indigo-50 dark:bg-indigo-500/20 hc-dark:bg-white/15 hc-amber:bg-amber-400/20 hc-light:bg-black hc-light:text-white text-indigo-900 dark:text-indigo-200 hc-amber:text-amber-300 font-bold'
                      : 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800 hc-light:hover:bg-zinc-100 font-semibold'
                  }`}
                >
                  <span>{allLabel}</span>
                  {selectedValue === 'ALL' && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300 hc-light:text-white hc-amber:text-amber-300 shrink-0" />}
                </div>
              )}

              {filteredOptions.map((item) => {
                const val = getValue(item);
                const isSelected = selectedValue === val;
                return (
                  <div
                    key={val}
                    role="option"
                    tabIndex={0}
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(val);
                      setIsOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onChange(val);
                        setIsOpen(false);
                      }
                    }}
                    className={`w-full px-4 py-2.5 text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-500/20 hc-dark:bg-white/15 hc-amber:bg-amber-400/20 hc-light:bg-zinc-200 text-indigo-900 dark:text-indigo-200 hc-amber:text-amber-300 hc-light:text-black font-bold'
                        : 'text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800 hc-light:hover:bg-zinc-100'
                    }`}
                  >
                    <div className="min-w-0 flex-1">{renderOption(item, isSelected)}</div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300 hc-amber:text-amber-300 hc-light:text-black shrink-0" />}
                  </div>
                );
              })}

              {filteredOptions.length === 0 && !showAllRow && (
                <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400 hc-light:text-black">{emptyText}</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export const Dashboard: React.FC<DashboardProps> = ({
  onNavigate,
}) => {
  const { currentUser, userProfile, isSuperAdmin, isAdmin } = useAuth();
  const isOpUser = userProfile?.claimType === 'OP';
  const claimWord = isOpUser ? 'Out of Pocket' : 'Overtime';
  const claimShort = isOpUser ? 'OP' : 'OT';
  const opShiftStart = userProfile?.shiftStartTime || '08:00';
  const opShiftEnd = userProfile?.shiftEndTime || '16:45';

  const lastMonthPeriod = useMemo(() => getPreviousCalendarMonth(), []);

  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);

  // Scoped filter state:
  // - Standard User: strictly own claims only (no user/branch filters)
  // - Regular Admin: strictly same-branch users with 'all' | 'selected' mode
  // - Super Admin: searchable Branch ('ALL' default), searchable User ('ALL' default), Year & Month dropdowns
  const [selectedBranchKey, setSelectedBranchKey] = useState<string>('ALL');
  const [superAdminUserKey, setSuperAdminUserKey] = useState<string>('ALL');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(String(lastMonthPeriod.monthIndex));
  const [userFilterMode, setUserFilterMode] = useState<'all' | 'selected'>('all');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState<string>('');
  const [chartYear, setChartYear] = useState<number>(lastMonthPeriod.year);

  const myUid = currentUser?.uid || '';
  const myProfileId = userProfile?.id || '';
  const myPf = normalizeStr(userProfile?.employeeNumber || userProfile?.pfNumber);
  const adminBranchNorm = normalizeStr(userProfile?.branch);
  const adminBranchCodeNorm = normalizeStr(userProfile?.branchCode);

  const isOwnClaim = (c: ClaimRecord): boolean => {
    if (myUid && c.userId === myUid) return true;
    if (myProfileId && c.userId === myProfileId) return true;
    const claimPf = normalizeStr(c.employeeNumber);
    if (myPf && claimPf && claimPf === myPf) return true;
    return false;
  };

  const isUserInBranch = (u: Pick<UserProfile, 'id' | 'branch' | 'branchCode'>, targetBranchName: string, targetBranchCode?: string): boolean => {
    const tName = normalizeStr(targetBranchName);
    const tCode = normalizeStr(targetBranchCode);
    const uBranch = normalizeStr(u.branch);
    const uCode = normalizeStr(u.branchCode);
    if (tName && uBranch && uBranch === tName) return true;
    if (tCode && uCode && uCode === tCode) return true;
    return false;
  };

  // Subscribe to branches for Super Admin filtering
  useEffect(() => {
    if (!isSuperAdmin) return;
    const unsub = subscribeToBranches(list => {
      setBranches(list);
    });
    return () => unsub();
  }, [isSuperAdmin]);

  // Real-time subscription to scoped users & claims strictly respecting RBAC role boundaries
  const rawUserPf = (userProfile?.employeeNumber || userProfile?.pfNumber || '').trim();
  useEffect(() => {
    if (!myUid && !myProfileId) {
      setClaims([]);
      setDirectoryUsers([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubs: Array<() => void> = [];

    if (isSuperAdmin) {
      let claimsLoaded = false;
      let usersLoaded = false;
      const markReady = () => {
        if (claimsLoaded && usersLoaded) setLoading(false);
      };

      unsubs.push(
        onSnapshot(
          collection(db, 'claims'),
          (claimsSnap) => {
            const allClaims: ClaimRecord[] = [];
            claimsSnap.forEach((d) => allClaims.push({ ...(d.data() as ClaimRecord), id: d.id }));
            setClaims(allClaims);
            claimsLoaded = true;
            markReady();
          },
          (err) => {
            console.warn('Dashboard live claims listener error:', err);
            claimsLoaded = true;
            markReady();
          }
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (usersSnap) => {
            const allUsersList: UserProfile[] = [];
            usersSnap.forEach((d) => allUsersList.push({ ...(d.data() as UserProfile), id: d.id }));
            allUsersList.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            setDirectoryUsers(allUsersList);
            usersLoaded = true;
            markReady();
          },
          (err) => {
            console.warn('Dashboard live users listener error:', err);
            usersLoaded = true;
            markReady();
          }
        )
      );
    } else if (isAdmin) {
      let latestClaims: ClaimRecord[] = [];
      let latestUsers: UserProfile[] = [];
      let claimsLoaded = false;
      let usersLoaded = false;

      const recomputeBranchView = () => {
        const branchUsers: UserProfile[] = [];
        const allowedUserIds = new Set<string>();
        const allowedUserPfs = new Set<string>();
        if (myUid) allowedUserIds.add(myUid);
        if (myProfileId) allowedUserIds.add(myProfileId);
        if (myPf) allowedUserPfs.add(myPf);

        for (const u of latestUsers) {
          const isSelf = u.id === myUid || (myProfileId && u.id === myProfileId);
          const sameBr =
            adminBranchNorm || adminBranchCodeNorm
              ? isUserInBranch(u, adminBranchNorm, adminBranchCodeNorm)
              : false;
          if (isSelf || sameBr) {
            branchUsers.push(u);
            allowedUserIds.add(u.id);
            const pf = normalizeStr(u.employeeNumber || u.pfNumber);
            if (pf) allowedUserPfs.add(pf);
          }
        }
        branchUsers.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

        const branchClaims: ClaimRecord[] = latestClaims.filter((c) => {
          const cBranch = normalizeStr(c.branch);
          const cCode = normalizeStr(c.branchCode);
          const cPf = normalizeStr(c.employeeNumber);
          const matchesBranchField =
            (adminBranchNorm && cBranch && cBranch === adminBranchNorm) ||
            (adminBranchCodeNorm && cCode && cCode === adminBranchCodeNorm);
          const matchesBranchUser =
            allowedUserIds.has(c.userId) || (cPf !== '' && allowedUserPfs.has(cPf));
          return isOwnClaim(c) || matchesBranchField || matchesBranchUser;
        });

        setDirectoryUsers(branchUsers);
        setClaims(branchClaims);
        if (claimsLoaded && usersLoaded) setLoading(false);
      };

      unsubs.push(
        onSnapshot(
          collection(db, 'claims'),
          (claimsSnap) => {
            latestClaims = claimsSnap.docs.map((d) => ({ ...(d.data() as ClaimRecord), id: d.id }));
            claimsLoaded = true;
            recomputeBranchView();
          },
          (err) => {
            console.warn('Dashboard branch claims listener error:', err);
            claimsLoaded = true;
            if (usersLoaded) setLoading(false);
          }
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'users'),
          (usersSnap) => {
            latestUsers = usersSnap.docs.map((d) => ({ ...(d.data() as UserProfile), id: d.id }));
            usersLoaded = true;
            recomputeBranchView();
          },
          (err) => {
            console.warn('Dashboard branch users listener error:', err);
            usersLoaded = true;
            if (claimsLoaded) setLoading(false);
          }
        )
      );
    } else {
      // Standard non-admin user: live-subscribe ONLY to own claims
      const buckets = new Map<string, Map<string, ClaimRecord>>();
      const publishOwnClaims = () => {
        const merged = new Map<string, ClaimRecord>();
        buckets.forEach((bucket) => {
          bucket.forEach((claim, id) => merged.set(id, claim));
        });
        const strictOwnClaims = Array.from(merged.values()).filter((c) => isOwnClaim(c));
        setDirectoryUsers([]);
        setClaims(strictOwnClaims);
        setLoading(false);
      };

      const attachBucket = (key: string, qRef: ReturnType<typeof query>) => {
        buckets.set(key, new Map());
        unsubs.push(
          onSnapshot(
            qRef,
            (snap) => {
              const nextMap = new Map<string, ClaimRecord>();
              snap.forEach((d) => {
                nextMap.set(d.id, { ...(d.data() as ClaimRecord), id: d.id });
              });
              buckets.set(key, nextMap);
              publishOwnClaims();
            },
            (err) => {
              console.warn(`Dashboard user claims listener (${key}) notice:`, err);
              setLoading(false);
            }
          )
        );
      };

      if (myUid) {
        attachBucket('uid', query(collection(db, 'claims'), where('userId', '==', myUid)));
      }
      if (myProfileId && myProfileId !== myUid) {
        attachBucket('prof', query(collection(db, 'claims'), where('userId', '==', myProfileId)));
      }
      if (myPf && rawUserPf) {
        attachBucket('pf', query(collection(db, 'claims'), where('employeeNumber', '==', rawUserPf)));
      }
      if (unsubs.length === 0) {
        setDirectoryUsers([]);
        setClaims([]);
        setLoading(false);
      }
    }

    return () => {
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {
          // ignore cleanup errors
        }
      });
    };
  }, [isAdmin, isSuperAdmin, myUid, myProfileId, myPf, rawUserPf, adminBranchNorm, adminBranchCodeNorm]);

  // Build unified Super Admin branch options ordered by branch code ascending
  const branchOptions = useMemo<SuperAdminBranchOption[]>(() => {
    const map = new Map<string, SuperAdminBranchOption>();
    for (const b of branches) {
      const k = normalizeStr(b.name);
      if (k && !map.has(k)) {
        map.set(k, {
          key: b.name,
          label: b.branchCode ? `${b.branchCode} — ${b.name}` : b.name,
          code: b.branchCode,
        });
      }
    }
    for (const u of directoryUsers) {
      const k = normalizeStr(u.branch);
      if (k && !map.has(k)) {
        map.set(k, {
          key: u.branch,
          label: u.branchCode ? `${u.branchCode} — ${u.branch}` : u.branch,
          code: u.branchCode,
        });
      }
    }
    for (const c of claims) {
      const k = normalizeStr(c.branch);
      if (k && !map.has(k)) {
        map.set(k, {
          key: c.branch,
          label: c.branchCode ? `${c.branchCode} — ${c.branch}` : c.branch,
          code: c.branchCode,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const codeA = (a.code || '').trim();
      const codeB = (b.code || '').trim();
      if (codeA && !codeB) return -1;
      if (!codeA && codeB) return 1;
      const cmp = codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp : a.key.localeCompare(b.key);
    });
  }, [branches, directoryUsers, claims]);

  // Selected branch metadata for Super Admin
  const selectedBranchMeta = useMemo(() => {
    if (!isSuperAdmin || selectedBranchKey === 'ALL') return null;
    return branchOptions.find(b => normalizeStr(b.key) === normalizeStr(selectedBranchKey)) || {
      key: selectedBranchKey,
      label: selectedBranchKey,
      code: '',
    };
  }, [isSuperAdmin, selectedBranchKey, branchOptions]);

  // Eligible selectable users based on active branch scope, ordered by PF number ascending
  const selectableUsers = useMemo<SuperAdminUserOption[]>(() => {
    if (!isAdmin) return [];
    const userMap = new Map<string, SuperAdminUserOption>();

    for (const u of directoryUsers) {
      if (isSuperAdmin && selectedBranchMeta) {
        if (!isUserInBranch(u, selectedBranchMeta.key, selectedBranchMeta.code)) continue;
      }
      userMap.set(u.id, {
        id: u.id,
        name: getCallingName(u, u.email || 'Staff Member'),
        fullName: u.name || u.email || 'Staff Member',
        pf: (u.employeeNumber || u.pfNumber || '').trim().toUpperCase(),
        email: u.email || '',
        branch: u.branch || '',
        branchCode: u.branchCode,
      });
    }

    // Ensure claim authors whose user doc was removed/archived still appear cleanly in filter list
    for (const c of claims) {
      if (isSuperAdmin && selectedBranchMeta) {
        const cBranch = normalizeStr(c.branch);
        const cCode = normalizeStr(c.branchCode);
        const matchB =
          (cBranch && cBranch === normalizeStr(selectedBranchMeta.key)) ||
          (selectedBranchMeta.code && cCode && cCode === normalizeStr(selectedBranchMeta.code));
        if (!matchB) continue;
      }
      if (c.userId && !userMap.has(c.userId)) {
        userMap.set(c.userId, {
          id: c.userId,
          name: c.employeeName || 'Staff Member',
          fullName: c.employeeName || 'Staff Member',
          pf: (c.employeeNumber || '').trim().toUpperCase(),
          email: '',
          branch: c.branch || '',
          branchCode: c.branchCode,
        });
      }
    }

    return Array.from(userMap.values()).sort((a, b) => {
      const pfA = (a.pf || '').trim();
      const pfB = (b.pf || '').trim();
      if (pfA && !pfB) return -1;
      if (!pfA && pfB) return 1;
      const cmp = pfA.localeCompare(pfB, undefined, { numeric: true, sensitivity: 'base' });
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    });
  }, [isAdmin, isSuperAdmin, directoryUsers, claims, selectedBranchMeta]);

  // Prune selected user(s) if branch filter changes so selected user always matches visible branch
  useEffect(() => {
    if (!isAdmin) return;
    if (isSuperAdmin) {
      if (superAdminUserKey !== 'ALL' && !selectableUsers.some(u => u.id === superAdminUserKey)) {
        setSuperAdminUserKey('ALL');
      }
      return;
    }
    if (selectedUserIds.length === 0) return;
    const validSet = new Set(selectableUsers.map(u => u.id));
    const pruned = selectedUserIds.filter(id => validSet.has(id));
    if (pruned.length !== selectedUserIds.length) {
      setSelectedUserIds(pruned);
    }
  }, [selectableUsers, isAdmin, isSuperAdmin, superAdminUserKey, selectedUserIds]);

  const filteredPickerUsers = useMemo(() => {
    const q = normalizeStr(userSearchQuery);
    if (!q) return selectableUsers;
    return selectableUsers.filter(
      u =>
        normalizeStr(u.name).includes(q) ||
        normalizeStr(u.fullName).includes(q) ||
        normalizeStr(u.pf).includes(q) ||
        normalizeStr(u.branch).includes(q)
    );
  }, [selectableUsers, userSearchQuery]);

  // Fast map of selected user identifiers (IDs & PF numbers) for accurate claim matching
  const selectedUserMatchers = useMemo(() => {
    const idSet = new Set<string>(selectedUserIds);
    const pfSet = new Set<string>();
    for (const u of selectableUsers) {
      if (idSet.has(u.id) && u.pf) {
        pfSet.add(normalizeStr(u.pf));
      }
    }
    return { idSet, pfSet };
  }, [selectedUserIds, selectableUsers]);

  // Claims matching active Branch + User selection (excluding drafts & rejected claims)
  const scopedSubmittedClaims = useMemo(() => {
    const submittedOnly = claims.filter(c => c.status !== 'draft' && c.status !== 'rejected');

    if (!isAdmin) {
      return submittedOnly;
    }

    let result = submittedOnly;

    // 1. Branch filter for Super Admin (Regular Admin claims are already locked to own branch on fetch)
    if (isSuperAdmin && selectedBranchMeta) {
      const targetName = normalizeStr(selectedBranchMeta.key);
      const targetCode = normalizeStr(selectedBranchMeta.code);
      const branchUserIds = new Set(selectableUsers.map(u => u.id));
      const branchUserPfs = new Set(selectableUsers.map(u => normalizeStr(u.pf)).filter(Boolean));

      result = result.filter(c => {
        const cBranch = normalizeStr(c.branch);
        const cCode = normalizeStr(c.branchCode);
        const cPf = normalizeStr(c.employeeNumber);
        if (targetName && cBranch && cBranch === targetName) return true;
        if (targetCode && cCode && cCode === targetCode) return true;
        if (c.userId && branchUserIds.has(c.userId)) return true;
        if (cPf && branchUserPfs.has(cPf)) return true;
        return false;
      });
    }

    // 2. Super Admin single searchable user dropdown
    if (isSuperAdmin) {
      if (superAdminUserKey !== 'ALL') {
        const chosenUser = selectableUsers.find(u => u.id === superAdminUserKey);
        const chosenPf = normalizeStr(chosenUser?.pf);
        result = result.filter(c => {
          if (c.userId && c.userId === superAdminUserKey) return true;
          const cPf = normalizeStr(c.employeeNumber);
          if (chosenPf && cPf && cPf === chosenPf) return true;
          return false;
        });
      }
      return result;
    }

    // 3. Regular Branch Admin Selected Users filter
    if (userFilterMode === 'selected') {
      if (selectedUserMatchers.idSet.size === 0) {
        return [];
      }
      result = result.filter(c => {
        if (c.userId && selectedUserMatchers.idSet.has(c.userId)) return true;
        const cPf = normalizeStr(c.employeeNumber);
        if (cPf && selectedUserMatchers.pfSet.has(cPf)) return true;
        return false;
      });
    }

    return result;
  }, [
    claims,
    isAdmin,
    isSuperAdmin,
    selectedBranchMeta,
    selectableUsers,
    superAdminUserKey,
    userFilterMode,
    selectedUserMatchers,
  ]);

  // Period Claimed Metrics (Super Admin can inspect chosen Year + Month/'ALL'; regular users/admins see Last Month)
  const activePeriod = useMemo(() => {
    if (isSuperAdmin) {
      if (selectedMonthKey === 'ALL') {
        return {
          year: chartYear,
          monthIndex: null as number | null,
          shortTitle: `${chartYear}`,
          heading: `Full Year ${chartYear}`,
        };
      }
      const mIdx = Math.min(11, Math.max(0, Number(selectedMonthKey) || 0));
      const mName = MONTH_NAMES[mIdx] || lastMonthPeriod.month;
      return {
        year: chartYear,
        monthIndex: mIdx,
        shortTitle: mName,
        heading: `${mName} ${chartYear}`,
      };
    }

    return {
      year: lastMonthPeriod.year,
      monthIndex: lastMonthPeriod.monthIndex,
      shortTitle: lastMonthPeriod.month,
      heading: `${lastMonthPeriod.month} ${lastMonthPeriod.year}`,
    };
  }, [isSuperAdmin, selectedMonthKey, chartYear, lastMonthPeriod]);

  const lastMonthStats = useMemo(() => {
    const matching = scopedSubmittedClaims.filter(c => {
      const mIdx = normalizeMonthIndex(c.month);
      const y = Number(c.year);
      if (y !== activePeriod.year) return false;
      if (activePeriod.monthIndex === null) return true;
      return mIdx === activePeriod.monthIndex;
    });

    let totalMinutes = 0;
    let totalEarnings = 0;
    let totalOtDays = 0;
    const uniqueClaimants = new Set<string>();

    for (const c of matching) {
      totalMinutes += c.totalMinutes || 0;
      totalEarnings += getClaimAmount(c);
      totalOtDays += c.otDaysCount || 0;
      const who = normalizeStr(c.employeeNumber) || c.userId || c.employeeName;
      if (who) uniqueClaimants.add(who);
    }

    const totalHours = Math.floor(totalMinutes / 60);
    const totalRemMinutes = Math.floor(totalMinutes % 60);
    const totalHoursFormatted = `${String(totalHours).padStart(2, '0')}:${String(totalRemMinutes).padStart(2, '0')}`;
    const totalDecimalHours = (totalMinutes / 60).toFixed(1);

    const latestStatus = matching[0]?.status;

    return {
      claimsCount: matching.length,
      totalHoursFormatted,
      totalDecimalHours,
      totalEarnings: Math.round(totalEarnings * 100) / 100,
      totalOtDays,
      uniqueUsersCount: uniqueClaimants.size,
      latestStatus,
    };
  }, [scopedSubmittedClaims, activePeriod]);

  // Available chart years (chronological descending)
  const availableChartYears = useMemo(() => {
    const set = new Set<number>([new Date().getFullYear(), lastMonthPeriod.year]);
    for (const c of claims) {
      const y = Number(c.year);
      if (Number.isFinite(y) && y >= 2000 && y <= 2100) set.add(y);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [claims, lastMonthPeriod.year]);

  // Monthly Progress Chart Data (X-Axis: Jan..Dec of chartYear, Y-Axis: Amount Rs.)
  const monthlyProgressData = useMemo<MonthlyProgressDatum[]>(() => {
    const buckets: MonthlyProgressDatum[] = MONTH_NAMES.map((mName, idx) => ({
      monthIndex: idx,
      monthName: mName,
      shortLabel: mName.slice(0, 3),
      amount: 0,
      minutes: 0,
      claimsCount: 0,
      isLastMonth: chartYear === lastMonthPeriod.year && idx === lastMonthPeriod.monthIndex,
    }));

    for (const c of scopedSubmittedClaims) {
      if (Number(c.year) !== chartYear) continue;
      const mIdx = normalizeMonthIndex(c.month);
      if (mIdx < 0 || mIdx > 11) continue;
      buckets[mIdx].amount = Math.round((buckets[mIdx].amount + getClaimAmount(c)) * 100) / 100;
      buckets[mIdx].minutes += c.totalMinutes || 0;
      buckets[mIdx].claimsCount += 1;
    }

    return buckets;
  }, [scopedSubmittedClaims, chartYear, lastMonthPeriod]);

  // Helpers for filter interactions
  const handleToggleUserSelection = (userId: string) => {
    setUserFilterMode('selected');
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectPreset = (preset: 'all_branches_all_users' | 'branch_all_users' | 'branch_selected_users' | 'only_me') => {
    if (preset === 'all_branches_all_users') {
      setSelectedBranchKey('ALL');
      setUserFilterMode('all');
      setSelectedUserIds([]);
      setUserSearchQuery('');
    } else if (preset === 'branch_all_users') {
      if (isSuperAdmin && selectedBranchKey === 'ALL' && branchOptions.length > 0) {
        setSelectedBranchKey(branchOptions[0].key);
      }
      setUserFilterMode('all');
      setSelectedUserIds([]);
      setUserSearchQuery('');
    } else if (preset === 'branch_selected_users') {
      if (isSuperAdmin && selectedBranchKey === 'ALL' && branchOptions.length > 0) {
        setSelectedBranchKey(branchOptions[0].key);
      }
      setUserFilterMode('selected');
    } else if (preset === 'only_me') {
      if (isSuperAdmin) setSelectedBranchKey('ALL');
      setUserFilterMode('selected');
      const me = selectableUsers.find(u => u.id === myUid || u.id === myProfileId || (myPf && normalizeStr(u.pf) === myPf));
      setSelectedUserIds(me ? [me.id] : myUid ? [myUid] : []);
    }
  };

  // Dynamic Chart & KPI scope labels
  const activeScopeSummary = useMemo(() => {
    if (!isAdmin) {
      return {
        scopeTag: 'My Claims',
        chartTitle: `My Monthly ${claimWord} Progress`,
        chartSubtitle: `Monthly claimed amount progression across ${chartYear} (X: Month, Y: Amount in Rs.)`,
        isMultiUser: false,
      };
    }

    if (isSuperAdmin) {
      const branchLabel = selectedBranchMeta ? selectedBranchMeta.key : 'All Branches';
      if (superAdminUserKey === 'ALL') {
        return {
          scopeTag: `${branchLabel} · All Users`,
          chartTitle: `${claimWord} Progress — ${branchLabel} (All Users)`,
          chartSubtitle: `Monthly claimed amount progression across ${chartYear} for all staff in ${branchLabel.toLowerCase()}`,
          isMultiUser: true,
        };
      }
      const singleUser = selectableUsers.find(u => u.id === superAdminUserKey) || null;
      const userLabel = singleUser
        ? `${singleUser.name}${singleUser.pf ? ` (${singleUser.pf})` : ''}`
        : 'Selected User';
      return {
        scopeTag: `${branchLabel} · ${userLabel}`,
        chartTitle: `${claimWord} Progress — ${userLabel}`,
        chartSubtitle: `${branchLabel} monthly claimed amount progression across ${chartYear}`,
        isMultiUser: false,
      };
    }

    // Regular Branch Admin (locked to own branch)
    const ownBranch = userProfile?.branch || 'My Branch';
    if (userFilterMode === 'all') {
      return {
        scopeTag: `${ownBranch} · All Users`,
        chartTitle: `Branch ${claimWord} Progress — ${ownBranch}`,
        chartSubtitle: `Monthly claimed amount across ${chartYear} for all users in ${ownBranch}`,
        isMultiUser: true,
      };
    }
    const count = selectedUserIds.length;
    const singleUser = count === 1 ? selectableUsers.find(u => u.id === selectedUserIds[0]) : null;
    const userLabel =
      count === 0
        ? 'No Users Selected'
        : count === 1 && singleUser
        ? `${singleUser.name}${singleUser.pf ? ` (${singleUser.pf})` : ''}`
        : `${count} Selected Users`;
    return {
      scopeTag: `${ownBranch} · ${userLabel}`,
      chartTitle: `${claimWord} Progress — ${userLabel}`,
      chartSubtitle: `${ownBranch} branch · Monthly claimed amount across ${chartYear}`,
      isMultiUser: count !== 1,
    };
  }, [
    isAdmin,
    isSuperAdmin,
    selectedBranchMeta,
    superAdminUserKey,
    userFilterMode,
    selectedUserIds,
    selectableUsers,
    userProfile?.branch,
    chartYear,
    claimWord,
  ]);

  const userCap = userProfile?.maxOtHoursPerDay !== undefined ? userProfile.maxOtHoursPerDay : 2.0;
  const lastMonthHeading = `${lastMonthPeriod.month} ${lastMonthPeriod.year}`;

  return (
    <div className="space-y-5 sm:space-y-6 pb-10 w-full">
      {/* Welcome Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 dark:from-[#121927] dark:via-[#1a2240] dark:to-[#121822] hc-dark:from-black hc-dark:via-black hc-dark:to-black hc-amber:from-black hc-amber:via-black hc-amber:to-black p-5 sm:p-8 text-white dark:text-slate-100 hc-amber:text-amber-200 shadow-xl dark:shadow-[0_18px_46px_-22px_rgba(0,0,0,0.88)] border border-slate-800 dark:border-indigo-400/20 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-2 hc-light:border-black">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5">
          <div className="max-w-2xl min-w-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/20 dark:bg-indigo-400/15 hc-amber:bg-amber-400/20 text-indigo-300 dark:text-indigo-200 hc-amber:text-amber-300 text-xs font-semibold mb-3 border border-indigo-500/30 dark:border-indigo-400/30 hc-amber:border-amber-400/50">
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isOpUser
                  ? `Shift: ${opShiftStart} – ${opShiftEnd} • 15-Min Step Engine`
                  : 'Shift: 8:00 AM – 4:45 PM • 15-Min Step Engine'}
              </span>
            </div>
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white dark:text-slate-100 hc-amber:text-amber-300">
              Welcome, {getCallingName(userProfile, 'User')}!
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-300 hc-amber:text-amber-100 leading-relaxed">
              {isOpUser
                ? `Assigned shift is ${opShiftStart} to ${opShiftEnd}. Weekday Out of Pocket starts 1 hour after shift end at 1× rate, and weekends & holidays are calculated at 1.5× in 15-minute intervals with no daily cap.`
                : `General shift is 8:00 AM to 4:45 PM. Overtime is automatically generated in 15-minute intervals only for time worked after 4:45 PM, capped at your assigned limit (${userCap} hrs max/day).`}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-300 hc-amber:text-amber-200">
              <span className="bg-slate-800/80 dark:bg-slate-900/75 hc-dark:bg-zinc-900 hc-amber:bg-amber-950/50 px-2.5 py-1 rounded-lg border border-slate-700 dark:border-slate-700/80 hc-dark:border-white/40 hc-amber:border-amber-400/40">
                {isOpUser ? `Shift: ${opShiftStart} - ${opShiftEnd}` : 'Shift: 08:00 - 16:45'}
              </span>
              <span className="bg-slate-800/80 dark:bg-slate-900/75 hc-dark:bg-zinc-900 hc-amber:bg-amber-950/50 px-2.5 py-1 rounded-lg border border-slate-700 dark:border-slate-700/80 hc-dark:border-white/40 hc-amber:border-amber-400/40">
                {isOpUser ? 'OP Starts +1h After Shift' : 'OT Starts After 4:45 PM'}
              </span>
              <span className="bg-slate-800/80 dark:bg-slate-900/75 hc-dark:bg-zinc-900 hc-amber:bg-amber-950/50 px-2.5 py-1 rounded-lg border border-slate-700 dark:border-slate-700/80 hc-dark:border-white/40 hc-amber:border-amber-400/40">
                Claim Period: {lastMonthHeading}
              </span>
              <span className="bg-emerald-500/20 dark:bg-emerald-500/15 text-emerald-300 dark:text-emerald-200 px-2.5 py-1 rounded-lg border border-emerald-500/40 dark:border-emerald-400/35">
                {isOpUser ? '1× Wkdy • 1.5× Wknd/Hol' : `Daily Cap: ${userCap}h`}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('new-claim')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 hc-dark:bg-sky-500 hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white px-5 py-2.5 text-xs font-bold shadow-md transition cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Claim {lastMonthPeriod.month} {claimShort}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('branches')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300 text-slate-100 px-5 py-2.5 text-xs font-semibold border border-slate-700 shadow-md transition cursor-pointer"
              title="Access corporate bank branch network directory"
            >
              <Building2 className="w-4 h-4 text-emerald-400 hc-amber:text-amber-300" />
              <span>Branch Network</span>
            </button>
          </div>
        </div>
      </div>

      {/* Super Admin Analytics Filter (Dropdowns Only: Searchable Branch & User in Line 1; Year & Month in Line 2) */}
      {isSuperAdmin ? (
        <div className="rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 space-y-3.5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 hc-light:border-black/30 hc-dark:border-white/25 hc-amber:border-amber-400/30">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl shrink-0 border bg-amber-500/10 text-amber-600 dark:text-amber-400 hc-amber:text-amber-300 border-amber-500/20 hc-light:border-black">
                <Shield className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black">
                  Super Admin Analytics Filter
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 mt-0.5 truncate">
                  Filter progress chart and claimed metrics by branch, staff member, year, and month.
                </p>
              </div>
            </div>
          </div>

          {/* Row 1: Searchable Branch & Searchable User always in one line */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <SearchableSingleSelectDropdown<SuperAdminBranchOption>
              label="Branch"
              selectedValue={selectedBranchKey}
              allLabel="All"
              placeholder="Search branch code or name..."
              emptyText="No branches match your search."
              options={branchOptions}
              getValue={(b) => b.key}
              getTriggerText={(b) => (b.code ? `${b.code} — ${b.key}` : b.key)}
              getSearchText={(b) => `${b.code || ''} ${b.key} ${b.label}`}
              icon={<Building2 className="w-4 h-4" />}
              onChange={(branchVal) => {
                setSelectedBranchKey(branchVal);
                setSuperAdminUserKey('ALL');
              }}
              renderOption={(b) => (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[10px] font-bold text-slate-600 dark:text-slate-300 hc-light:text-black bg-slate-100 dark:bg-slate-800 hc-light:bg-zinc-200 border border-slate-200 dark:border-slate-700 hc-light:border-black px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                    {b.code || '—'}
                  </span>
                  <span className="truncate font-semibold">{b.key}</span>
                </div>
              )}
            />

            <SearchableSingleSelectDropdown<SuperAdminUserOption>
              label="User"
              selectedValue={superAdminUserKey}
              allLabel="All"
              placeholder="Search PF number, calling name, or name..."
              emptyText="No users found in selected branch."
              options={selectableUsers}
              getValue={(u) => u.id}
              getTriggerText={(u) => (u.pf ? `${u.pf} — ${u.name}` : u.name)}
              getSearchText={(u) => `${u.pf} ${u.name} ${u.fullName} ${u.email} ${u.branch}`}
              icon={<Users className="w-4 h-4" />}
              onChange={(userVal) => setSuperAdminUserKey(userVal)}
              renderOption={(u) => (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hc-light:text-black bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-200 border border-indigo-200 dark:border-indigo-500/40 hc-light:border-black px-1.5 py-0.5 rounded shrink-0 tabular-nums">
                      {u.pf || 'No PF'}
                    </span>
                    <span className="truncate font-semibold">{u.name}</span>
                  </div>
                  {(u.fullName && u.fullName !== u.name) || u.branch ? (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 hc-light:text-slate-700 truncate mt-0.5">
                      {u.fullName !== u.name ? `${u.fullName}${u.branch ? ' · ' : ''}` : ''}
                      {u.branch || ''}
                    </div>
                  ) : null}
                </div>
              )}
            />
          </div>

          {/* Row 2: Year and Month dropdowns in one line */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <div className="min-w-0">
              <label
                htmlFor="super-admin-year-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-300 hc-light:text-black mb-1 truncate"
              >
                Year
              </label>
              <ModernSelect
                id="super-admin-year-select"
                modalTitle="Select Year"
                ariaLabel="Year"
                value={String(chartYear)}
                onChange={(val) => setChartYear(Number(val))}
                icon={<Calendar className="w-4 h-4" />}
                searchable={false}
                triggerClassName="border-slate-300 dark:border-slate-700 hc-light:border-black tabular-nums"
                options={availableChartYears.map((y) => ({
                  value: String(y),
                  label: String(y),
                }))}
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="super-admin-month-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-300 hc-light:text-black mb-1 truncate"
              >
                Month
              </label>
              <ModernSelect
                id="super-admin-month-select"
                modalTitle="Select Month"
                ariaLabel="Month"
                value={selectedMonthKey}
                onChange={(val) => setSelectedMonthKey(val)}
                icon={<Calendar className="w-4 h-4" />}
                searchable={false}
                triggerClassName="border-slate-300 dark:border-slate-700 hc-light:border-black"
                options={[
                  { value: 'ALL', label: 'All' },
                  ...MONTH_NAMES.map((mName, idx) => ({
                    value: String(idx),
                    label: mName,
                  })),
                ]}
              />
            </div>
          </div>
        </div>
      ) : isAdmin ? (
        /* Regular Branch Admin Scope & Chart Filter Bar (Same-Branch Only) */
        <div className="rounded-2xl sm:rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 hc-light:border-black/30">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl shrink-0 border bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-100 text-indigo-600 dark:text-indigo-300 hc-light:text-black border-indigo-200 dark:border-indigo-500/30 hc-light:border-black">
                <Users className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black">
                    Branch Analytics Filter
                  </h3>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hc-light:bg-zinc-200 text-slate-700 dark:text-slate-200 hc-light:text-black text-[11px] font-semibold border border-slate-200 dark:border-slate-700 hc-light:border-black">
                    <Lock className="w-3 h-3 text-slate-500 dark:text-slate-400 hc-light:text-black" />
                    <span>{userProfile?.branch || 'Assigned Branch'}</span>
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 mt-0.5 truncate">
                  Inspect {isOpUser ? 'out of pocket' : 'overtime'} progress for staff in {userProfile?.branch || 'your branch'} only.
                </p>
              </div>
            </div>

            {/* Quick Scope Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectPreset('branch_all_users')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  userFilterMode === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-600 hc-light:bg-black hc-light:border-black shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-800 hc-dark:bg-zinc-950 hc-amber:bg-black text-slate-700 dark:text-slate-200 hc-light:text-black border-slate-200 dark:border-slate-700 hc-light:border-black hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                All Users (Same Branch)
              </button>
              <button
                type="button"
                onClick={() => setUserFilterMode('selected')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  userFilterMode === 'selected'
                    ? 'bg-indigo-600 text-white border-indigo-600 hc-light:bg-black hc-light:border-black shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-800 hc-dark:bg-zinc-950 hc-amber:bg-black text-slate-700 dark:text-slate-200 hc-light:text-black border-slate-200 dark:border-slate-700 hc-light:border-black hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                Selected Users
              </button>
              <button
                type="button"
                onClick={() => handleSelectPreset('only_me')}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hc-light:border-black bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black text-slate-700 dark:text-slate-200 hc-light:text-black hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                My Own Only
              </button>
            </div>
          </div>

          {/* Branch Admin User Scope Controls */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
            <div className="md:col-span-6">
              <label
                htmlFor="dashboard-user-mode"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-light:text-black hc-amber:text-amber-300 mb-1"
              >
                User Scope
              </label>
              <ModernSelect
                id="dashboard-user-mode"
                modalTitle="User Scope"
                ariaLabel="User Scope"
                value={userFilterMode}
                onChange={(val) => setUserFilterMode(val as 'all' | 'selected')}
                icon={<Users className="w-4 h-4" />}
                searchable={false}
                triggerClassName="border-slate-300 dark:border-slate-700 hc-light:border-black"
                options={[
                  {
                    value: 'all',
                    label: `All Users (${selectableUsers.length} in ${userProfile?.branch || 'Branch'})`,
                  },
                  {
                    value: 'selected',
                    label: `Selected Users (${selectedUserIds.length} chosen)`,
                  },
                ]}
              />
            </div>

            <div className="md:col-span-6 flex items-end justify-between md:justify-end gap-2 md:pt-5">
              <span className="text-xs text-slate-500 dark:text-slate-400 hc-light:text-black truncate">
                Active: <strong className="text-slate-800 dark:text-slate-100 hc-light:text-black hc-amber:text-amber-300">{activeScopeSummary.scopeTag}</strong>
              </span>
              {(userFilterMode !== 'all' || selectedUserIds.length > 0) && (
                <button
                  type="button"
                  onClick={() => handleSelectPreset('branch_all_users')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hc-light:text-rose-800 hover:text-rose-700 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Searchable Multi-User Picker */}
          {userFilterMode === 'selected' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 hc-light:border-black bg-slate-50/70 dark:bg-slate-950/70 hc-dark:bg-zinc-950 hc-amber:bg-amber-950/20 p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 hc-light:text-black absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    placeholder="Search staff by name or PF number..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 hc-light:border-black bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black text-xs text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black focus:outline-hidden focus:border-indigo-500"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedUserIds(filteredPickerUsers.map(u => u.id))}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hc-dark:bg-black border border-slate-300 dark:border-slate-700 hc-light:border-black text-slate-700 dark:text-slate-200 hc-light:text-black font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Select Shown ({filteredPickerUsers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUserIds([])}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hc-dark:bg-black border border-slate-300 dark:border-slate-700 hc-light:border-black text-slate-600 dark:text-slate-300 hc-light:text-black font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {selectedUserIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedUserIds.map(uid => {
                    const u = selectableUsers.find(item => item.id === uid);
                    if (!u) return null;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() => handleToggleUserSelection(uid)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hc-light:bg-black text-white text-[11px] font-semibold hover:bg-indigo-700 transition cursor-pointer"
                        title="Click to remove user"
                      >
                        <span className="truncate max-w-[160px]">{u.name}</span>
                        {u.pf && <span className="opacity-80 font-mono">({u.pf})</span>}
                        <X className="w-3 h-3 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredPickerUsers.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400 hc-light:text-black">
                  No staff found matching your branch/search criteria.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[min(14rem,32dvh)] overflow-y-auto pr-1">
                  {filteredPickerUsers.map(u => {
                    const isChecked = selectedUserIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleToggleUserSelection(u.id)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition cursor-pointer ${
                          isChecked
                            ? 'bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-200 border-indigo-300 dark:border-indigo-400 hc-light:border-black text-indigo-950 dark:text-indigo-100 hc-light:text-black font-semibold'
                            : 'bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border-slate-200 dark:border-slate-700 hc-light:border-black text-slate-700 dark:text-slate-200 hc-light:text-black hover:border-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{u.name}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 hc-light:text-slate-700 truncate">
                            {u.pf || 'No PF'} {u.branch ? `· ${u.branch}` : ''}
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 border ${
                            isChecked
                              ? 'bg-indigo-600 hc-light:bg-black border-indigo-600 hc-light:border-black text-white'
                              : 'border-slate-300 dark:border-slate-600 hc-light:border-black bg-white dark:bg-slate-950'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedUserIds.length === 0 && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 hc-light:text-black bg-amber-50 dark:bg-amber-950/40 hc-light:bg-amber-100 border border-amber-200 dark:border-amber-700 hc-light:border-black rounded-xl px-3 py-2">
                  Select one or more staff members above to display their Progress Chart and Last Month Claimed metrics.
                </p>
              )}
            </div>
          )}
        </div>
      ) : null}

      {/* Period Claimed Details Metric KPI Cards */}
      {loading ? (
        <KpiGridSkeleton count={5} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
          {/* Card 1: Period Claimed OT Hours */}
          <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black truncate">
                {isSuperAdmin ? `${activePeriod.shortTitle} Claimed ${claimShort}` : `Last Month Claimed ${claimShort}`}
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-100 text-indigo-600 dark:text-indigo-300 hc-dark:text-sky-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">
                <Clock className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-2 flex-wrap tabular-nums">
              <span className="text-xl sm:text-2xl xl:text-[26px] 2xl:text-3xl font-black text-slate-900 dark:text-white hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tracking-tight">
                {lastMonthStats.totalHoursFormatted}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black">
                ({lastMonthStats.totalDecimalHours} hrs)
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 truncate">
              {activePeriod.heading} &bull; {lastMonthStats.totalOtDays} {lastMonthStats.totalOtDays === 1 ? 'day' : 'days'} claimed
            </p>
          </div>

          {/* Card 2: Period Claimed Pay */}
          <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black truncate">
                {activePeriod.shortTitle} Claimed Pay
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/20 hc-light:bg-zinc-100 text-emerald-600 dark:text-emerald-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5 tabular-nums min-w-0">
              <span className="text-lg sm:text-xl 2xl:text-2xl font-black text-emerald-700 dark:text-emerald-300 hc-dark:text-emerald-300 hc-amber:text-amber-300 hc-light:text-black tracking-tight truncate block">
                Rs. {lastMonthStats.totalEarnings.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 truncate">
              {activePeriod.heading} Remuneration Due
            </p>
          </div>

          {/* Card 3: Period Claim Status & Count */}
          <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black truncate">
                {activePeriod.shortTitle} Claim Status
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-500/20 hc-light:bg-zinc-100 text-blue-600 dark:text-blue-300 hc-dark:text-sky-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-2.5">
              {lastMonthStats.claimsCount > 0 ? (
                <div className="flex items-baseline gap-2 flex-wrap tabular-nums">
                  <span className="text-xl sm:text-2xl xl:text-[26px] 2xl:text-3xl font-black text-slate-900 dark:text-white hc-dark:text-white hc-amber:text-amber-300 hc-light:text-black tracking-tight">
                    {lastMonthStats.claimsCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 hc-light:text-emerald-900">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {activeScopeSummary.isMultiUser
                        ? `${lastMonthStats.claimsCount === 1 ? 'Claim' : 'Claims'} (${lastMonthStats.uniqueUsersCount} Staff)`
                        : lastMonthStats.latestStatus === 'approved' || lastMonthStats.latestStatus === 'completed'
                        ? 'Approved'
                        : 'Submitted'}
                    </span>
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 hc-light:text-black">
                    No {activePeriod.shortTitle} claim yet
                  </span>
                  {!activeScopeSummary.isMultiUser && (
                    <button
                      type="button"
                      onClick={() => onNavigate('new-claim')}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hc-dark:text-sky-300 hc-amber:text-amber-300 hc-light:text-black hover:underline cursor-pointer shrink-0"
                    >
                      Claim Now
                    </button>
                  )}
                </div>
              )}
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 truncate">
                Period: {activePeriod.heading} ({activeScopeSummary.scopeTag})
              </p>
            </div>
          </div>

          {/* Card 4: Assigned Limit / OP Policy */}
          <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black truncate">
                {isOpUser ? 'Daily OP Cap' : 'Assigned Daily Cap'}
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-500/20 hc-light:bg-zinc-100 text-emerald-600 dark:text-emerald-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">
                <Clock className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-3 flex items-baseline gap-1.5 tabular-nums">
              <span className="text-xl sm:text-2xl xl:text-[26px] 2xl:text-3xl font-black text-emerald-700 dark:text-emerald-300 hc-amber:text-amber-300 hc-light:text-black tracking-tight">
                {isOpUser ? 'No Cap' : `${userCap}h`}
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black">
                {isOpUser ? '15-min steps' : 'max/day'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 truncate">
              {isOpUser
                ? '1× weekday • 1.5× wknd/hol'
                : isAdmin
                ? 'Admins can edit in User Admin'
                : 'Configured by Administrator'}
            </p>
          </div>

          {/* Card 5: Role & Claim Type */}
          <div className="min-w-0 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-light:border-black hc-dark:border-white/40 hc-amber:border-amber-400/50 flex flex-col justify-between sm:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200 hc-light:text-black">
                Role &amp; Claim Type
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 dark:bg-purple-500/20 hc-light:bg-zinc-100 text-purple-600 dark:text-purple-300 hc-amber:text-amber-300 hc-light:text-black shrink-0">
                <Shield className="w-5 h-5" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-base font-bold capitalize ${isSuperAdmin ? 'text-amber-600 dark:text-amber-400 hc-amber:text-amber-300 hc-light:text-black' : 'text-slate-900 dark:text-white hc-dark:text-white hc-light:text-black'}`}>
                  {isSuperAdmin ? 'Super Admin' : userProfile?.role || 'User'}
                </span>
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 hc-light:bg-zinc-100 text-indigo-700 dark:text-indigo-200 hc-amber:text-amber-300 hc-light:text-black border border-indigo-200 dark:border-indigo-500/30 hc-light:border-black">
                  {userProfile?.claimType === 'OP' ? 'OP (Out of Pocket)' : 'OT (Overtime)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-400 hc-dark:text-zinc-300 hc-amber:text-amber-200/80 hc-light:text-slate-800 mt-1 truncate">
                {isSuperAdmin ? 'System Owner & Administrator' : userProfile?.branch || userProfile?.department}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Overtime Progress Chart */}
      <MonthlyProgressChart
        data={monthlyProgressData}
        selectedYear={chartYear}
        availableYears={availableChartYears}
        onYearChange={setChartYear}
        title={activeScopeSummary.chartTitle}
        subtitle={activeScopeSummary.chartSubtitle}
        loading={loading}
        onCreateClaim={() => onNavigate('new-claim')}
        showYearSelector={!isSuperAdmin}
        focusedMonthIndex={
          isSuperAdmin && selectedMonthKey !== 'ALL' ? Number(selectedMonthKey) : null
        }
        hoursLabel={isOpUser ? 'OP Hours:' : 'OT Hours:'}
        chartKindLabel={claimWord}
      />
    </div>
  );
};
