import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Edit2,
  Trash2,
  Search,
  Shield,
  Clock,
  Building2,
  Briefcase,
  X,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Sparkles,
  FileText,
  Lock,
  Unlock,
  KeyRound,
  Eye,
  EyeOff,
  Mail,
  Tag,
  Banknote,
  ChevronRight,
} from 'lucide-react';
import { collection, getDocs, onSnapshot, doc, setDoc, updateDoc, deleteDoc, deleteField } from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import { sendSystemNotification } from '../services/notificationService';
import { showIslandError } from '../utils/dynamicIslandBus';
import { notifyOtpSent, notifyPasswordResetSuccess } from '../utils/appNotifications';
import { UserProfile, UserRole, ClaimType } from '../types';
import { useAuth } from '../context/AuthContext';
import { getAssignedTemplateIdsForClaimType, getClaimTypeFormMeta } from '../utils/defaultTemplate';
import { ConfirmationModal } from './ConfirmationModal';
import { CardGridSkeleton } from './Skeleton';
import { SearchableBranchSelect } from './SearchableBranchSelect';
import { ModernSelect } from './ModernSelect';
import { FilterPopoverButton } from './FilterPopoverButton';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { adminChangeUserPassword, adminCreateUserInAuth } from '../utils/adminAuthHelper';
import { sendUserWelcomeEmail, EmailDispatchResult } from '../utils/emailNotifier';
import {
  claimWelcomeDispatchLock,
  releaseWelcomeDispatchLock,
  MakeRoleChangeItem,
  sendPasswordResetNotificationViaMake,
  sendRoleChangedEmailViaMake,
} from '../services/makeEmailService';
import { refreshEmailActivitySettingsFromFirestore } from '../services/emailActivityService';
import { getLocalDateKey, hasJobRoleChanged } from '../services/leaveService';
import { generateStandardPfNumber, formatPfNumber, isValidPfNumber } from '../utils/pfHelper';
import { upsertStoredAccount, deleteStoredAccount } from '../utils/localAuthManager';
import { deleteEmployee } from '../utils/storage';
import { recordAuditLog } from '../utils/auditLogger';
import { getCallingName } from '../utils/userNameHelper';
import { Branch, RoleRate, Department } from '../types';
import {
  fetchBranchesFromFirestore,
  subscribeToBranches,
  fetchRoleRatesFromFirestore,
  subscribeToRoleRates,
  fetchDepartmentsFromFirestore,
  subscribeToDepartments,
  saveDepartment,
  formatRoleDisplayName,
  formatUserDesignationDisplay,
} from '../utils/branchRoleManager';

export const UserManagement: React.FC = () => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin, refreshUserProfile, sendPasswordReset } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'super_admin' | 'admin' | 'user'>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [designationFilter, setDesignationFilter] = useState<string>('ALL');

  // Branches, Roles & Departments from real database
  const [branches, setBranches] = useState<Branch[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Welcome Email Dispatched Modal
  const [welcomeEmailResult, setWelcomeEmailResult] = useState<EmailDispatchResult | null>(null);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [selectedUserDetailId, setSelectedUserDetailId] = useState<string | null>(null);
  const selectedDetailUser = selectedUserDetailId
    ? users.find(u => u.id === selectedUserDetailId) || null
    : null;

  useEffect(() => {
    if (!selectedUserDetailId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isModalOpen) {
        setSelectedUserDetailId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedUserDetailId, isModalOpen]);

  // Form Fields
  const [name, setName] = useState('');
  const [callingName, setCallingName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [roleId, setRoleId] = useState<string>('');
  const [claimType, setClaimType] = useState<ClaimType>('OT');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [designation, setDesignation] = useState('');
  const [branch, setBranch] = useState('Head Office - Colombo');
  const [branchCode, setBranchCode] = useState('');
  const [department, setDepartment] = useState('IT & Infrastructure Operations');
  const [isCustomDept, setIsCustomDept] = useState(false);
  const [maxOtHoursPerDay, setMaxOtHoursPerDay] = useState<number>(2.0);
  const [shiftStartTime, setShiftStartTime] = useState<string>('08:00');
  const [shiftEndTime, setShiftEndTime] = useState<string>('16:45');
  const [hasAssignedShift, setHasAssignedShift] = useState<boolean>(false);
  const [isRatesLocked, setIsRatesLocked] = useState<boolean>(false);
  const [hourlyRate, setHourlyRate] = useState<number | ''>('');
  const [daysPay, setDaysPay] = useState<number | ''>('');
  const [defaultWeekdayReason, setDefaultWeekdayReason] = useState<string>('');
  const [defaultSaturdayReason, setDefaultSaturdayReason] = useState<string>('Saturday Duty');
  const [defaultHolidayReason, setDefaultHolidayReason] = useState<string>('');

  // Confirmation Modal State
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [isConfirmSaveModalOpen, setIsConfirmSaveModalOpen] = useState(false);
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [dispatchEmailViaMake, setDispatchEmailViaMake] = useState(true);
  const [isResendingEmail, setIsResendingEmail] = useState(false);
  const [notifyUserOnPasswordReset, setNotifyUserOnPasswordReset] = useState(true);

  const [formError, setFormError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isTogglingUserLock, setIsTogglingUserLock] = useState<string | null>(null);

  // Password Management State
  const [passwordModalUser, setPasswordModalUser] = useState<UserProfile | null>(null);
  const [employeeNumberInput, setEmployeeNumberInput] = useState('');
  const [isResetPanelUnlocked, setIsResetPanelUnlocked] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);
  const [isConfirmPasswordModalOpen, setIsConfirmPasswordModalOpen] = useState(false);
  const [pendingPasswordTarget, setPendingPasswordTarget] = useState<{
    type: 'employeeNumber' | 'custom' | 'email';
    passToSet?: string;
  } | null>(null);

  // Load branches, departments, and roles from Cloud Firestore
  useEffect(() => {
    fetchBranchesFromFirestore()
      .then(bList => {
        setBranches(bList);
      })
      .catch(err => console.warn('Branches fetch note:', err));
    const unsubBranches = subscribeToBranches(bList => {
      setBranches(bList);
    });

    fetchRoleRatesFromFirestore()
      .then(rList => {
        setRoleRates(rList);
      })
      .catch(err => console.warn('Role rates fetch note:', err));
    const unsubRoles = subscribeToRoleRates(rList => {
      setRoleRates(rList);
    });

    fetchDepartmentsFromFirestore()
      .then(dList => {
        setDepartments(dList);
      })
      .catch(err => console.warn('Departments fetch note:', err));
    const unsubDepts = subscribeToDepartments(dList => {
      setDepartments(dList);
    });

    return () => {
      unsubBranches();
      unsubRoles();
      unsubDepts();
    };
  }, []);

  // Safe manual refresh fallback (does NOT overwrite pfDirectory or passwordHash)
  const fetchUsers = async () => {
    try {
      const snap = await getDocs(collection(db, 'users'));
      const list: UserProfile[] = [];
      snap.forEach(d => {
        const u = d.data() as UserProfile;
        list.push({ ...u, id: u.id || d.id });
      });
      setUsers(list);
    } catch (err) {
      console.error('UserManagement users fetch failed:', err);
    } finally {
      setLoading(false);
    }
  };

  // Real-time subscription to users collection so edits reflect live across sessions
  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: UserProfile[] = [];
        snap.forEach(d => {
          const u = d.data() as UserProfile;
          list.push({ ...u, id: u.id || d.id });
        });
        setUsers(list);
        setLoading(false);
      },
      (err) => {
        console.error('UserManagement live users listener failed:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (passwordError) showIslandError(passwordError, 'Password Error');
  }, [passwordError]);

  const findMatchedRole = (rId?: string, desig?: string): RoleRate | undefined => {
    if (rId) {
      const byId = roleRates.find(r => r.id === rId);
      if (byId) return byId;
    }
    const key = (desig || '').trim().toLowerCase();
    if (!key) return undefined;
    return roleRates.find(r => (r.name || '').trim().toLowerCase() === key);
  };

  const resolveLockedRatesForUser = (
    uRates: { isRatesLocked?: boolean; hourlyRate?: number; daysPay?: number },
    matched?: RoleRate
  ) => {
    const hr = matched?.isRatesLocked
      ? (Number(matched.hourlyRateWorkingDays) > 0 ? matched.hourlyRateWorkingDays : (uRates.hourlyRate ?? 0))
      : (uRates.hourlyRate ?? matched?.hourlyRateWorkingDays ?? 0);
    const dp = matched?.isRatesLocked
      ? (Number(matched.daysPaymentNonWorkingDays) > 0 ? matched.daysPaymentNonWorkingDays : (uRates.daysPay ?? 0))
      : (uRates.daysPay ?? matched?.daysPaymentNonWorkingDays ?? 0);
    return { hourlyRate: Number(hr) || 0, daysPay: Number(dp) || 0 };
  };

  const modalSelectedRole = findMatchedRole(roleId, designation);
  const isModalRoleLocked = claimType === 'OT' && Boolean(modalSelectedRole?.isRatesLocked);
  const isModalEffectiveLocked = claimType === 'OT' && (Boolean(isRatesLocked) || isModalRoleLocked);

  const openCreateModal = () => {
    setEditingUser(null);
    setName('');
    setCallingName('');
    setEmail('');
    setPassword('');
    setRole('user');
    const firstRole = roleRates.length > 0 ? roleRates[0] : null;
    const initialDesignation = firstRole ? firstRole.name : 'Staff Member';
    setDesignation(initialDesignation);
    setRoleId(firstRole ? firstRole.id : '');
    setDepartment(departments.length > 0 ? departments[0].name : 'IT & Infrastructure Operations');
    if (firstRole?.claimType) {
      setClaimType(firstRole.claimType);
    } else {
      setClaimType('OT');
    }
    // Generate standard PF Number starting with PF and 6 digits (e.g. PF123456)
    setEmployeeNumber(generateStandardPfNumber());
    const firstBranch = branches.length > 0 ? branches[0].name : 'Head Office - Colombo';
    const firstBranchCode = branches.length > 0 ? branches[0].branchCode : '001';
    setBranch(firstBranch);
    setBranchCode(firstBranchCode);
    setMaxOtHoursPerDay(2.0);
    setShiftStartTime('08:00');
    setShiftEndTime('16:45');
    setHasAssignedShift(false);
    const initLocked = firstRole?.claimType !== 'OP' && Boolean(firstRole?.isRatesLocked);
    setIsRatesLocked(initLocked);
    setHourlyRate(initLocked ? (firstRole?.hourlyRateWorkingDays ?? 0) : '');
    setDaysPay(initLocked ? (firstRole?.daysPaymentNonWorkingDays ?? 0) : '');
    setDefaultWeekdayReason('');
    setDefaultSaturdayReason('Saturday Duty');
    setDefaultHolidayReason('');
    setDispatchEmailViaMake(true);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (user: UserProfile) => {
    const isTargetSuperAdmin = user.role === 'super_admin' || user.email?.toLowerCase() === 'dasundularaka@gmail.com';
    if (!isSuperAdmin && isTargetSuperAdmin) {
      setFormError('Only Super Admin can edit Super Admin accounts.');
      return;
    }
    const matched = findMatchedRole(user.roleId, user.designation);
    const effLocked = (user.claimType || 'OT') === 'OT' && Boolean(user.isRatesLocked || matched?.isRatesLocked);
    const resolved = resolveLockedRatesForUser(user, matched);

    setEditingUser(user);
    setName(user.name);
    setCallingName(user.callingName || '');
    setEmail(user.email);
    setPassword('');
    setRole(isTargetSuperAdmin ? 'super_admin' : user.role);
    setRoleId(user.roleId || '');
    setClaimType(user.claimType || 'OT');
    setEmployeeNumber(user.employeeNumber || user.pfNumber || '');
    setDesignation(user.designation || '');
    setBranch(user.branch || 'Head Office - Colombo');
    setBranchCode(user.branchCode || '');
    setDepartment(user.department || (departments.length > 0 ? departments[0].name : 'IT & Infrastructure Operations'));
    setMaxOtHoursPerDay(user.maxOtHoursPerDay !== undefined ? user.maxOtHoursPerDay : 2.0);
    setShiftStartTime(user.shiftStartTime || '08:00');
    setShiftEndTime(user.shiftEndTime || '16:45');
    setHasAssignedShift(Boolean(user.shiftEndTime && user.shiftEndTime.trim()));
    setIsRatesLocked(Boolean(user.isRatesLocked));
    setHourlyRate(effLocked ? resolved.hourlyRate : '');
    setDaysPay(effLocked ? resolved.daysPay : '');
    setDefaultWeekdayReason(user.defaultWeekdayReason || '');
    setDefaultSaturdayReason(user.defaultSaturdayReason ?? 'Saturday Duty');
    setDefaultHolidayReason(user.defaultHolidayReason || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleDesignationSelect = (selectedValue: string) => {
    if (!selectedValue) {
      setDesignation('');
      setRoleId('');
      return;
    }
    const foundById = roleRates.find(r => r.id === selectedValue);
    const found = foundById || roleRates.find(r => r.name === selectedValue);
    if (found) {
      const isDifferentRole =
        !editingUser ||
        (editingUser.roleId ? editingUser.roleId !== found.id : editingUser.designation !== found.name);
      setRoleId(found.id);
      // Store pure base role name so PDFs never print the bracket variant label.
      setDesignation(found.name);
      const nextClaimType: ClaimType = found.claimType || claimType;
      if (found.claimType) {
        setClaimType(found.claimType);
      }
      if (nextClaimType === 'OT') {
        if (found.isRatesLocked) {
          if (isDifferentRole) {
            setIsRatesLocked(true);
          }
          setHourlyRate(found.hourlyRateWorkingDays ?? 0);
          setDaysPay(found.daysPaymentNonWorkingDays ?? 0);
        } else if (isDifferentRole) {
          setIsRatesLocked(false);
          setHourlyRate('');
          setDaysPay('');
        }
      }
    } else {
      setDesignation(selectedValue);
      setRoleId('');
    }
  };

  // 1-Click Fast Lock/Unlock from Employee Table Row
  const handleToggleUserLock = async (u: UserProfile) => {
    if (isTogglingUserLock === u.id) return;
    setIsTogglingUserLock(u.id);
    const nextState = !u.isRatesLocked;
    try {
      const userRef = doc(db, 'users', u.id);
      await updateDoc(userRef, {
        isRatesLocked: nextState,
        updatedAt: new Date().toISOString(),
      });

      upsertStoredAccount({
        ...u,
        isRatesLocked: nextState,
        updatedAt: new Date().toISOString(),
      });

      // Optimistically update users in local state
      setUsers(prev => prev.map(item => (item.id === u.id ? { ...item, isRatesLocked: nextState } : item)));

      await recordAuditLog({
        action: 'USER_UPDATE',
        actionLabel: nextState ? 'Locked Employee Rates' : 'Unlocked Employee Rates',
        targetType: 'user',
        targetId: u.id,
        targetDescription: `${u.name} (${u.employeeNumber || u.pfNumber})`,
        beforeState: { isRatesLocked: Boolean(u.isRatesLocked) },
        afterState: { isRatesLocked: nextState },
        details: { isRatesLocked: nextState },
      });

      if (u.email && u.email.includes('@')) {
        const actorRoleLabel: 'Super Admin' | 'Branch Admin' = isSuperAdmin
          ? 'Super Admin'
          : 'Branch Admin';
        const effectiveRoleLabel =
          u.role === 'super_admin' || u.email.toLowerCase() === 'dasundularaka@gmail.com'
            ? 'Super Admin'
            : u.role === 'admin'
            ? 'Branch Admin'
            : 'Employee';
        void (async () => {
          await refreshEmailActivitySettingsFromFirestore();
          await sendRoleChangedEmailViaMake({
            to: u.email,
            recipientName: getCallingName(u, 'Team Member'),
            pfNumber: u.employeeNumber || u.pfNumber || '',
            branch: u.branch || '',
            changedByRole: actorRoleLabel,
            changes: [
              {
                field: 'Non-Working Day Policy',
                before: u.isRatesLocked ? "Locked (Day's Pay Only)" : 'Unlocked',
                after: nextState ? "Locked (Day's Pay Only)" : 'Unlocked',
              },
            ],
            currentRoleLabel: effectiveRoleLabel,
            currentDesignation: u.designation || '',
            currentClaimType:
              u.claimType === 'OP' ? 'OP (Form 10610)' : 'OT (Form 10756)',
          });
        })().catch(() => {});
      }

      setActionSuccess(`Policy for ${u.name} is now ${nextState ? "LOCKED (Day's Pay only on non-working days)" : 'UNLOCKED (Standard OT)'}.`);
      setTimeout(() => setActionSuccess(null), 3500);
    } catch (err: any) {
      console.error('Toggle user lock error:', err);
      setFormError('Failed to update rates lock status: ' + err.message);
    } finally {
      setIsTogglingUserLock(null);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Please enter user name.');
      return;
    }

    if (!editingUser && !email.trim()) {
      setFormError('Please enter email address.');
      return;
    }

    // Normalize and validate PF Number (must start with PF)
    let cleanPf = employeeNumber.trim().toUpperCase();
    if (!cleanPf.startsWith('PF')) {
      cleanPf = 'PF' + cleanPf.replace(/^EMP[-_]?/i, '');
    }
    setEmployeeNumber(cleanPf);

    if (cleanPf.length < 3 || !/^PF[0-9A-Z_-]+$/i.test(cleanPf)) {
      setFormError('PF Number must start with "PF" (e.g. PF1001, PF002) and be valid.');
      return;
    }

    // Check for duplicate PF Number among other staff
    const isDuplicatePf = users.some(
      u => u.id !== editingUser?.id && formatPfNumber(u.employeeNumber || u.pfNumber || '').toUpperCase() === cleanPf.toUpperCase()
    );
    if (isDuplicatePf) {
      setFormError(`PF Number "${cleanPf}" is already assigned to another staff member.`);
      return;
    }

    // Check for duplicate email among other staff
    if (email && email.trim()) {
      const cleanEmail = email.trim().toLowerCase();
      const isDuplicateEmail = users.some(
        u => u.id !== editingUser?.id && (u.email || '').trim().toLowerCase() === cleanEmail
      );
      if (isDuplicateEmail) {
        setFormError(`Email address "${cleanEmail}" is already registered to another staff member.`);
        return;
      }
    }

    if (!isSuperAdmin && (editingUser?.role === 'super_admin' || editingUser?.email?.toLowerCase() === 'dasundularaka@gmail.com')) {
      setFormError('Admins cannot edit Super Admin accounts.');
      return;
    }

    if (!isSuperAdmin && role === 'super_admin') {
      setFormError('Only Super Admin can assign the Super Admin role.');
      return;
    }

    // Open confirmation dialog before saving
    setIsConfirmSaveModalOpen(true);
  };

  const confirmCommitSaveUser = async () => {
    if (isSavingUser) return;
    setIsSavingUser(true);
    setFormError(null);

    try {
      let cleanPf = formatPfNumber(employeeNumber);
      if (!isValidPfNumber(cleanPf)) {
        cleanPf = 'PF' + cleanPf.replace(/^PF/i, '').padStart(6, '0').slice(-6);
      }

      if (department && department.trim()) {
        const dName = department.trim();
        if (!departments.some(d => d.name.toLowerCase() === dName.toLowerCase())) {
          const newDeptId = `dept_${Date.now()}`;
          saveDepartment({
            id: newDeptId,
            name: dName,
            createdAt: new Date().toISOString(),
          }).catch(() => {});

          recordAuditLog({
            action: 'DEPARTMENT_CREATE',
            actionLabel: 'Added Corporate Department',
            targetType: 'department',
            targetId: newDeptId,
            targetDescription: dName,
            afterState: { name: dName },
          }).catch(() => {});
        }
      }

      const autoAssignedTemplateIds = getAssignedTemplateIdsForClaimType(claimType);
      const isOtClaimType = claimType === 'OT';
      const saveLockedRates = isOtClaimType && isModalEffectiveLocked;
      const numericHourlyRate = saveLockedRates ? (Number(hourlyRate) || 0) : undefined;
      const numericDaysPay = saveLockedRates ? (Number(daysPay) || 0) : undefined;

      if (editingUser) {
        // Update existing user profile in Firestore
        const isEditingOwner = editingUser.email?.toLowerCase() === 'dasundularaka@gmail.com';
        const effectiveSaveRole: UserRole = isEditingOwner ? 'super_admin' : role;
        const jobRoleChanged = hasJobRoleChanged(editingUser, {
          roleId: roleId || undefined,
          roleName: designation.trim() || undefined,
          designation: designation.trim(),
        });
        const now = new Date();
        const nowIso = now.toISOString();
        const resetDateKey = jobRoleChanged ? getLocalDateKey(now) : undefined;
        const resetAtIso = jobRoleChanged ? nowIso : undefined;

        const userRef = doc(db, 'users', editingUser.id);
        const updatedData: Record<string, any> = {
          name: name.trim(),
          callingName: callingName.trim() ? callingName.trim() : deleteField(),
          role: effectiveSaveRole,
          roleId: roleId || deleteField(),
          roleName: designation.trim() || deleteField(),
          claimType,
          employeeNumber: cleanPf,
          pfNumber: cleanPf,
          designation: designation.trim(),
          branch: branch.trim(),
          branchCode: branchCode || deleteField(),
          department: department.trim(),
          maxOtHoursPerDay: isOtClaimType ? (Number(maxOtHoursPerDay) || 0) : 0,
          shiftStartTime: (isOtClaimType || hasAssignedShift) ? (shiftStartTime || '08:00') : deleteField(),
          shiftEndTime: (isOtClaimType || hasAssignedShift) ? (shiftEndTime || '16:45') : deleteField(),
          assignedTemplateIds: autoAssignedTemplateIds,
          isRatesLocked: isOtClaimType ? isRatesLocked : false,
          hourlyRate: saveLockedRates ? numericHourlyRate : deleteField(),
          daysPay: saveLockedRates ? numericDaysPay : deleteField(),
          hourlyRateNonWorkingDays: saveLockedRates ? 0 : deleteField(),
          defaultWeekdayReason: defaultWeekdayReason.trim() ? defaultWeekdayReason.trim() : deleteField(),
          defaultSaturdayReason: isOtClaimType && defaultSaturdayReason.trim() ? defaultSaturdayReason.trim() : deleteField(),
          defaultHolidayReason: isOtClaimType && defaultHolidayReason.trim() ? defaultHolidayReason.trim() : deleteField(),
          ...(jobRoleChanged
            ? {
                leaveBalanceResetDate: resetDateKey,
                leaveBalanceResetAt: resetAtIso,
              }
            : {}),
          updatedAt: nowIso,
        };

        const cleanUpdated = sanitizeFirestoreData(updatedData);
        await updateDoc(userRef, cleanUpdated);

        const localUpdatedData: Record<string, any> = {
          name: name.trim(),
          callingName: callingName.trim() || undefined,
          role: effectiveSaveRole,
          roleId: roleId || undefined,
          roleName: designation.trim() || undefined,
          claimType,
          employeeNumber: cleanPf,
          pfNumber: cleanPf,
          designation: designation.trim(),
          branch: branch.trim(),
          branchCode: branchCode || undefined,
          department: department.trim(),
          maxOtHoursPerDay: isOtClaimType ? (Number(maxOtHoursPerDay) || 0) : 0,
          shiftStartTime: (isOtClaimType || hasAssignedShift) ? (shiftStartTime || '08:00') : undefined,
          shiftEndTime: (isOtClaimType || hasAssignedShift) ? (shiftEndTime || '16:45') : undefined,
          assignedTemplateIds: autoAssignedTemplateIds,
          isRatesLocked: isOtClaimType ? isRatesLocked : false,
          hourlyRate: saveLockedRates ? numericHourlyRate : undefined,
          daysPay: saveLockedRates ? numericDaysPay : undefined,
          hourlyRateNonWorkingDays: saveLockedRates ? 0 : undefined,
          defaultWeekdayReason: defaultWeekdayReason.trim() || undefined,
          defaultSaturdayReason: isOtClaimType ? (defaultSaturdayReason.trim() || undefined) : undefined,
          defaultHolidayReason: isOtClaimType ? (defaultHolidayReason.trim() || undefined) : undefined,
          ...(jobRoleChanged
            ? {
                leaveBalanceResetDate: resetDateKey,
                leaveBalanceResetAt: resetAtIso,
              }
            : {}),
          updatedAt: updatedData.updatedAt,
        };

        upsertStoredAccount({
          ...editingUser,
          ...localUpdatedData,
        } as UserProfile);

        // Sync to pfDirectory
        try {
          await setDoc(doc(db, 'pfDirectory', cleanPf), {
            pfNumber: cleanPf,
            email: editingUser.email.toLowerCase().trim(),
            name: name.trim(),
            ...(callingName.trim() ? { callingName: callingName.trim() } : {}),
            updatedAt: new Date().toISOString(),
          });
        } catch (dirErr) {
          console.warn('pfDirectory update error', dirErr);
        }

        // Update admin marker collection
        if (effectiveSaveRole === 'admin' || effectiveSaveRole === 'super_admin' || isEditingOwner) {
          await setDoc(doc(db, 'admins', editingUser.id), {
            email: editingUser.email,
            assignedAt: new Date().toISOString(),
          });
        } else {
          try {
            await deleteDoc(doc(db, 'admins', editingUser.id));
          } catch {
            // ignore if doesn't exist
          }
        }

        if (currentUser && currentUser.uid === editingUser.id && refreshUserProfile) {
          try {
            await refreshUserProfile();
          } catch (profileErr) {
            console.warn('Could not refresh auth profile', profileErr);
          }
        }

        // Record administrative audit log with comprehensive before vs after comparison
        await recordAuditLog({
          action: 'USER_UPDATE',
          actionLabel: 'Updated Employee Profile & Claim Settings',
          targetType: 'user',
          targetId: editingUser.id,
          targetDescription: `${name.trim()} (${cleanPf})`,
          beforeState: editingUser,
          afterState: {
            ...editingUser,
            ...localUpdatedData,
          },
          details: {
            role,
            claimType,
            autoAssignedForm: getClaimTypeFormMeta(claimType).templateName,
            branch: branch.trim(),
            department: department.trim(),
            designation: designation.trim(),
            maxOtHoursPerDay: isOtClaimType ? (Number(maxOtHoursPerDay) || 0) : 0,
          },
        });

        // Dispatch automatic Role / Policy Change notification email if key permissions or designations changed
        if (editingUser.email && editingUser.email.includes('@')) {
          const formatRoleLabel = (r?: string, mail?: string) => {
            if (r === 'super_admin' || mail?.toLowerCase() === 'dasundularaka@gmail.com') {
              return 'Super Admin';
            }
            return r === 'admin' ? 'Branch Admin' : 'Employee';
          };

          const prevRole = editingUser.role || 'user';
          const prevRoleLabel = formatRoleLabel(prevRole, editingUser.email);
          const nextRoleLabel = formatRoleLabel(effectiveSaveRole, editingUser.email);
          const prevClaimLabel =
            editingUser.claimType === 'OP' ? 'OP (Form 10610)' : 'OT (Form 10756)';
          const nextClaimLabel =
            claimType === 'OP' ? 'OP (Form 10610)' : 'OT (Form 10756)';

          const changes: MakeRoleChangeItem[] = [];
          if (prevRoleLabel !== nextRoleLabel) {
            changes.push({ field: 'Access Role', before: prevRoleLabel, after: nextRoleLabel });
          }
          const prevDesigLabel = formatUserDesignationDisplay(editingUser, roleRates, 'Unassigned');
          const nextDesigLabel = formatUserDesignationDisplay(
            { roleId: roleId || undefined, roleName: designation.trim() || undefined, designation: designation.trim() },
            roleRates,
            'Unassigned'
          );
          if (prevDesigLabel !== nextDesigLabel) {
            changes.push({
              field: 'Designation',
              before: prevDesigLabel,
              after: nextDesigLabel,
            });
          }
          if (jobRoleChanged) {
            changes.push({
              field: 'Leave Balance',
              before: 'Previous role cycle',
              after: `Reset on ${resetDateKey} (past leaves preserved in history)`,
            });
          }
          if ((editingUser.claimType || 'OT') !== claimType) {
            changes.push({
              field: 'Claim Form Category',
              before: prevClaimLabel,
              after: nextClaimLabel,
            });
          }
          if ((editingUser.branch || '').trim() !== branch.trim()) {
            changes.push({
              field: 'Assigned Branch',
              before: (editingUser.branch || '').trim() || 'Unassigned',
              after: branch.trim() || 'Unassigned',
            });
          }
          if ((editingUser.department || '').trim() !== department.trim()) {
            changes.push({
              field: 'Department',
              before: (editingUser.department || '').trim() || 'Unassigned',
              after: department.trim() || 'Unassigned',
            });
          }

          if (isOtClaimType) {
            const prevCap = Number(editingUser.maxOtHoursPerDay ?? 0);
            const nextCap = Number(maxOtHoursPerDay || 0);
            if (prevCap !== nextCap) {
              changes.push({
                field: 'Daily OT Cap',
                before: `${prevCap} hrs/day`,
                after: `${nextCap} hrs/day`,
              });
            }

            const prevShift = `${editingUser.shiftStartTime || '08:00'} - ${editingUser.shiftEndTime || '16:45'}`;
            const nextShift = `${shiftStartTime || '08:00'} - ${shiftEndTime || '16:45'}`;
            if (prevShift !== nextShift) {
              changes.push({
                field: 'Working Shift Window',
                before: prevShift,
                after: nextShift,
              });
            }

            if (Boolean(editingUser.isRatesLocked) !== Boolean(isRatesLocked)) {
              changes.push({
                field: 'Non-Working Day Rates',
                before: editingUser.isRatesLocked ? "Locked (Day's Pay Only)" : 'Unlocked',
                after: isRatesLocked ? "Locked (Day's Pay Only)" : 'Unlocked',
              });
            }
          }

          if (changes.length > 0) {
            const actorRoleLabel: 'Super Admin' | 'Branch Admin' = isSuperAdmin
              ? 'Super Admin'
              : 'Branch Admin';
            const updatedTargetProfile = {
              ...editingUser,
              ...localUpdatedData,
            } as UserProfile;

            void (async () => {
              await refreshEmailActivitySettingsFromFirestore();
              await sendRoleChangedEmailViaMake({
                to: editingUser.email,
                recipientName: getCallingName(updatedTargetProfile, 'Team Member'),
                pfNumber: cleanPf,
                branch: branch.trim(),
                changedByRole: actorRoleLabel,
                changes,
                currentRoleLabel: nextRoleLabel,
                currentDesignation: designation.trim(),
                currentClaimType: nextClaimLabel,
              });
            })().catch(() => {});
          }
        }

        setActionSuccess(`User ${name} updated successfully!`);
      } else {
        // Create new user profile in Firebase Auth and Firestore
        const cleanEmail = email.trim().toLowerCase();
        let targetUid = 'usr_' + Date.now();

        // 1. Create account in Firebase Auth with initial password = PF Number
        try {
          const authRes = await adminCreateUserInAuth(cleanEmail, cleanPf);
          if (authRes.uid) {
            targetUid = authRes.uid;
          }
        } catch (createAuthErr: any) {
          console.warn('adminCreateUserInAuth note:', createAuthErr?.message);
        }

        // 2. Create user profile in Firestore
        const newProfile: Record<string, any> = {
          id: targetUid,
          name: name.trim(),
          ...(callingName.trim() ? { callingName: callingName.trim() } : {}),
          email: cleanEmail,
          role,
          roleId: roleId || undefined,
          roleName: designation.trim() || undefined,
          claimType,
          employeeNumber: cleanPf,
          pfNumber: cleanPf,
          initialPassword: cleanPf,
          passwordHash: cleanPf,
          mustChangePassword: true,
          isFirstLogin: true,
          passwordMatchesPf: true,
          designation: designation.trim(),
          branch: branch.trim(),
          branchCode: branchCode || undefined,
          department: department.trim(),
          maxOtHoursPerDay: isOtClaimType ? (Number(maxOtHoursPerDay) || 0) : 0,
          shiftStartTime: (isOtClaimType || hasAssignedShift) ? (shiftStartTime || '08:00') : undefined,
          shiftEndTime: (isOtClaimType || hasAssignedShift) ? (shiftEndTime || '16:45') : undefined,
          assignedTemplateIds: autoAssignedTemplateIds,
          isRatesLocked: isOtClaimType ? isRatesLocked : false,
          ...(saveLockedRates ? { hourlyRate: numericHourlyRate, daysPay: numericDaysPay, hourlyRateNonWorkingDays: 0 } : {}),
          ...(dispatchEmailViaMake ? { welcomeEmailDispatched: false } : {}),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        if (dispatchEmailViaMake) {
          claimWelcomeDispatchLock(targetUid);
        }

        const cleanNewProfile = sanitizeFirestoreData(newProfile);
        await setDoc(doc(db, 'users', targetUid), cleanNewProfile);

        upsertStoredAccount({
          ...(newProfile as UserProfile),
          passwordHash: cleanPf,
        });

        // 3. Register in pfDirectory for username lookup
        try {
          await setDoc(doc(db, 'pfDirectory', cleanPf), {
            pfNumber: cleanPf,
            email: cleanEmail,
            name: name.trim(),
            ...(callingName.trim() ? { callingName: callingName.trim() } : {}),
            initialPassword: cleanPf,
            mustChangePassword: true,
            passwordMatchesPf: true,
            createdAt: new Date().toISOString(),
          });
        } catch (dirErr) {
          console.warn('pfDirectory write note:', dirErr);
        }

        if (role === 'admin' || role === 'super_admin') {
          await setDoc(doc(db, 'admins', targetUid), {
            email: cleanNewProfile.email,
            assignedAt: new Date().toISOString(),
          });
        }

        // 4. Record administrative audit log
        await recordAuditLog({
          action: 'USER_CREATE',
          actionLabel: 'Created Employee Profile & PF Credentials',
          targetType: 'user',
          targetId: targetUid,
          targetDescription: `${name.trim()} (${cleanPf})`,
          afterState: newProfile,
          details: {
            email: cleanEmail,
            role,
            claimType,
            branch: branch.trim(),
            department: department.trim(),
            designation: designation.trim(),
            maxOtHoursPerDay: Number(maxOtHoursPerDay) || 0,
          },
        });

        // 5. Send Welcome Credentials Email via Make Webhook Automation
        if (dispatchEmailViaMake) {
          let dispatchedOk = false;
          try {
            const emailDispatch = await sendUserWelcomeEmail(
              {
                email: cleanEmail,
                name: callingName.trim() || name.trim(),
                pfNumber: cleanPf,
                initialPassword: cleanPf,
                loginUrl: typeof window !== 'undefined' ? window.location.origin : 'https://otclaim.vercel.app/',
                role,
                branch: branch.trim(),
                department: department.trim(),
                claimType,
              },
              true
            );

            dispatchedOk = emailDispatch.dispatchedVia === 'make_webhook';
            if (dispatchedOk) {
              try {
                await updateDoc(doc(db, 'users', targetUid), {
                  welcomeEmailDispatched: true,
                  welcomeEmailDispatchedAt: new Date().toISOString(),
                  welcomeEmailMessageId: emailDispatch.messageId || null,
                });
              } catch (metaErr) {
                console.warn('Could not update welcomeEmailDispatched metadata:', metaErr);
              }
            }

            setWelcomeEmailResult(emailDispatch);
            setIsEmailModalOpen(true);
            if (dispatchedOk) {
              setActionSuccess(`New user ${name} (${cleanPf}) created! Welcome email automatically dispatched via Make.`);
            } else {
              setActionSuccess(`New user ${name} created with PF Number ${cleanPf}! Credentials notification ready.`);
            }
          } finally {
            releaseWelcomeDispatchLock(targetUid, dispatchedOk);
          }
        } else {
          setActionSuccess(`New user ${name} created with PF Number ${cleanPf}!`);
        }
      }

      setIsConfirmSaveModalOpen(false);
      setIsModalOpen(false);
      fetchUsers();
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      console.error('Error saving user', err);
      setFormError(err.message || 'Failed to save user.');
      setIsConfirmSaveModalOpen(false);
    } finally {
      setIsSavingUser(false);
    }
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    const isTargetSuperAdmin = userToDelete.role === 'super_admin' || userToDelete.email?.toLowerCase() === 'dasundularaka@gmail.com';
    if (!isSuperAdmin && isTargetSuperAdmin) {
      setFormError('Only Super Admin can manage Super Admin accounts.');
      setUserToDelete(null);
      return;
    }
    setIsDeletingUser(true);
    try {
      const cleanPf = formatPfNumber(userToDelete.employeeNumber || userToDelete.pfNumber || '');

      // 1. Delete from Firestore primary collections
      await deleteDoc(doc(db, 'users', userToDelete.id));
      try {
        await deleteDoc(doc(db, 'admins', userToDelete.id));
      } catch {}
      try {
        await deleteDoc(doc(db, 'employees', userToDelete.id));
      } catch {}
      if (cleanPf) {
        try {
          await deleteDoc(doc(db, 'pfDirectory', cleanPf));
        } catch {}
      }

      // 2. Purge from local caches to prevent ghost re-appearance
      deleteEmployee(userToDelete.id);
      deleteStoredAccount(userToDelete.id);
      if (userToDelete.email) deleteStoredAccount(userToDelete.email);
      if (cleanPf) deleteStoredAccount(cleanPf);

      // Record administrative audit log
      await recordAuditLog({
        action: 'USER_DELETE',
        actionLabel: 'Deleted User Profile & Credentials',
        targetType: 'user',
        targetId: userToDelete.id,
        targetDescription: `${userToDelete.name} (${userToDelete.employeeNumber || userToDelete.pfNumber || 'N/A'})`,
        beforeState: userToDelete,
        details: {
          email: userToDelete.email,
          role: userToDelete.role,
          branch: userToDelete.branch,
          department: userToDelete.department,
        },
      });

      setActionSuccess(`User "${userToDelete.name}" deleted permanently.`);
      setUserToDelete(null);
      fetchUsers();
      setTimeout(() => setActionSuccess(null), 3000);
    } catch (err: any) {
      setFormError('Failed to delete user: ' + (err.message || 'Unknown error'));
    } finally {
      setIsDeletingUser(false);
    }
  };

  const openPasswordModal = (user: UserProfile) => {
    const isTargetSuperAdmin = user.role === 'super_admin' || user.email?.toLowerCase() === 'dasundularaka@gmail.com';
    if (!isSuperAdmin && isTargetSuperAdmin) {
      setFormError('Only Super Admin can reset Super Admin passwords.');
      return;
    }
    setPasswordModalUser(user);
    setEmployeeNumberInput('');
    setIsResetPanelUnlocked(false);
    setNewPassword('');
    setConfirmNewPassword('');
    setShowPasswordText(false);
    setPasswordError(null);
    setPasswordSuccess(null);
  };

  const handleUnlockResetPanel = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!passwordModalUser) return;
    setPasswordError(null);

    const entered = employeeNumberInput.trim().toUpperCase();
    const targetEmpNo = (passwordModalUser.employeeNumber || '').trim().toUpperCase();

    if (!entered) {
      setPasswordError('Please enter the employee number to unlock the password reset panel.');
      return;
    }

    if (entered !== targetEmpNo) {
      setPasswordError(`The entered employee number does not match (${passwordModalUser.employeeNumber}).`);
      return;
    }

    setIsResetPanelUnlocked(true);
    setPasswordSuccess('Identity verified! Password reset panel is now unlocked.');
  };

  const handlePromptSetEmployeeNumberPassword = () => {
    if (!passwordModalUser) return;
    const rawPf = passwordModalUser.employeeNumber || passwordModalUser.pfNumber || '123456';
    const cleanPf = formatPfNumber(rawPf) || rawPf.trim().toUpperCase();
    setPendingPasswordTarget({
      type: 'employeeNumber',
      passToSet: cleanPf,
    });
    setIsConfirmPasswordModalOpen(true);
  };

  const handlePromptApplyCustomPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser) return;
    setPasswordError(null);

    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setPendingPasswordTarget({
      type: 'custom',
      passToSet: newPassword,
    });
    setIsConfirmPasswordModalOpen(true);
  };

  const handlePromptSendResetEmail = () => {
    if (!passwordModalUser) return;
    setPendingPasswordTarget({
      type: 'email',
    });
    setIsConfirmPasswordModalOpen(true);
  };

  const confirmExecutePasswordAction = async () => {
    if (!passwordModalUser || !pendingPasswordTarget) return;
    setIsSubmittingPassword(true);
    setPasswordError(null);

    try {
      if (pendingPasswordTarget.type === 'email') {
        const sentTo = await sendPasswordReset(passwordModalUser.email, {
          requestedBy: 'admin',
          senderName: getCallingName(userProfile, currentUser?.email || 'Administrator'),
        });
        setPasswordSuccess(
          `Modern password reset OTP email (6-digit verification code) dispatched via Make to ${sentTo}!`
        );
        notifyOtpSent({ destination: sentTo, expiresMinutes: 15 });

        // Record administrative audit log
        await recordAuditLog({
          action: 'USER_PASSWORD_RESET_EMAIL',
          actionLabel: 'Dispatched Password Reset OTP Email via Make',
          targetType: 'user',
          targetId: passwordModalUser.id,
          targetDescription: `${passwordModalUser.name} (${passwordModalUser.employeeNumber || passwordModalUser.pfNumber})`,
          beforeState: {
            notificationSent: false,
            targetEmail: passwordModalUser.email,
          },
          afterState: {
            notificationSent: true,
            provider: 'make_webhook',
            targetEmail: passwordModalUser.email,
          },
          details: {
            method: 'make_email_otp',
            targetEmail: passwordModalUser.email,
            userBranch: passwordModalUser.branch,
          },
        });
      } else {
        const rawPf = passwordModalUser.employeeNumber || passwordModalUser.pfNumber || '';
        const cleanPf = formatPfNumber(rawPf) || rawPf.trim().toUpperCase();
        const passToSet = pendingPasswordTarget.type === 'employeeNumber' ? cleanPf : (pendingPasswordTarget.passToSet || cleanPf);
        const isResettingToPf = pendingPasswordTarget.type === 'employeeNumber' || passToSet.toUpperCase() === cleanPf.toUpperCase();

        // Firmly update Firestore user record and pfDirectory so password reset applies globally
        try {
          await updateDoc(doc(db, 'users', passwordModalUser.id), {
            mustChangePassword: true,
            isFirstLogin: true,
            passwordMatchesPf: isResettingToPf,
            initialPassword: passToSet,
            passwordHash: passToSet,
            updatedAt: new Date().toISOString(),
          });
          if (cleanPf) {
            await setDoc(doc(db, 'pfDirectory', cleanPf), {
              pfNumber: cleanPf,
              email: passwordModalUser.email,
              name: passwordModalUser.name,
              initialPassword: passToSet,
              mustChangePassword: true,
              passwordMatchesPf: isResettingToPf,
              updatedAt: new Date().toISOString(),
            }, { merge: true });
          }
        } catch (fsUpdateErr) {
          console.warn('Firestore update doc note on password reset:', fsUpdateErr);
        }

        // Try updating secondary Firebase Auth credentials
        try {
          await adminChangeUserPassword(
            passwordModalUser.email,
            passToSet,
            rawPf
          );
        } catch (authErr) {
          console.warn('Firebase Auth direct sync note:', authErr);
        }

        upsertStoredAccount({
          ...passwordModalUser,
          mustChangePassword: true,
          isFirstLogin: true,
          passwordHash: passToSet,
        });

        let makeEmailNote = '';
        if (notifyUserOnPasswordReset && passwordModalUser.email?.includes('@')) {
          const resetEmailRes = await sendPasswordResetNotificationViaMake({
            to: passwordModalUser.email,
            name: getCallingName(passwordModalUser),
            pfNumber: cleanPf,
            newPassword: passToSet,
            resetMode: pendingPasswordTarget.type === 'employeeNumber' ? 'pf_default' : 'custom',
          });
          if (resetEmailRes.success) {
            makeEmailNote = ' An email notice was automatically dispatched via Make.';
          }
        }

        setPasswordSuccess(
          pendingPasswordTarget.type === 'employeeNumber'
            ? `Password for ${passwordModalUser.name} has been set to PF Number (${passToSet}). User will be prompted to set a new password upon login.${makeEmailNote}`
            : `Custom password applied for ${passwordModalUser.name}. User will be prompted to update it upon login.${makeEmailNote}`
        );

        notifyPasswordResetSuccess({
          accountLabel: passwordModalUser.name,
          isAdminReset: true,
        });

        // Send in-app System notification to the affected user
        const adminResetTime = new Date().toLocaleString('en-US', {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        void sendSystemNotification({
          userId: passwordModalUser.id,
          userName: getCallingName(passwordModalUser, 'Team Member'),
          userBranch: passwordModalUser.branch || '',
          heading: 'Password Reset Successfully',
          body:
            pendingPasswordTarget.type === 'employeeNumber'
              ? `An administrator reset your password to your default PF Number on ${adminResetTime}. You will be asked to choose a new password on your next sign-in.`
              : `An administrator updated your password on ${adminResetTime}. You will be asked to choose a new private password on your next sign-in.`,
          priority: 'high',
          eventType: 'password_change',
        });

        // Record administrative audit log
        await recordAuditLog({
          action: 'USER_PASSWORD_RESET_ADMIN',
          actionLabel: pendingPasswordTarget.type === 'employeeNumber'
            ? 'Reset User Password to Default PF Number'
            : 'Applied Custom Administrative Password Reset',
          targetType: 'user',
          targetId: passwordModalUser.id,
          targetDescription: `${passwordModalUser.name} (${passwordModalUser.employeeNumber || passwordModalUser.pfNumber})`,
          beforeState: {
            mustChangePassword: passwordModalUser.mustChangePassword,
            isFirstLogin: passwordModalUser.isFirstLogin,
            passwordMatchesPf: passwordModalUser.passwordMatchesPf,
          },
          afterState: {
            mustChangePassword: true,
            isFirstLogin: true,
            passwordMatchesPf: isResettingToPf,
            initialPassword: passToSet,
          },
          details: {
            method: pendingPasswordTarget.type,
            targetEmail: passwordModalUser.email,
            userBranch: passwordModalUser.branch,
          },
        });
      }
      setIsConfirmPasswordModalOpen(false);
    } catch (err: any) {
      console.error('Password operation failed', err);
      setPasswordError(err.message || 'Failed to update user password.');
      setIsConfirmPasswordModalOpen(false);
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  const filteredUsers = users.filter(u => {
    const q = searchQuery.toLowerCase();
    const displayDesig = formatUserDesignationDisplay(u, roleRates, '').toLowerCase();
    const matchesSearch =
      u.name.toLowerCase().includes(q) ||
      (u.callingName || '').toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.department.toLowerCase().includes(q) ||
      u.employeeNumber.toLowerCase().includes(q) ||
      (u.designation || '').toLowerCase().includes(q) ||
      displayDesig.includes(q);

    const isOwner = u.email?.toLowerCase() === 'dasundularaka@gmail.com';
    const effectiveRole: UserRole = isOwner ? 'super_admin' : (u.role || 'user');
    const matchesRole = roleFilter === 'ALL' || effectiveRole === roleFilter;
    const matchesBranch = branchFilter === 'ALL' || u.branch === branchFilter;
    const filteredRole = designationFilter !== 'ALL' ? roleRates.find(r => r.id === designationFilter) : undefined;
    const matchesDesignation =
      designationFilter === 'ALL' ||
      u.roleId === designationFilter ||
      (!u.roleId && filteredRole
        ? Boolean(u.designation && u.designation.trim().toLowerCase() === filteredRole.name.trim().toLowerCase())
        : Boolean(u.designation && u.designation.toLowerCase().includes(designationFilter.toLowerCase())));

    return matchesSearch && matchesRole && matchesBranch && matchesDesignation;
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Top Banner */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                User &amp; Overtime Limit Management
              </h1>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                Admin Exclusive
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-1">
              Create employees, assign roles (Admin/User), set claim type (OT/OP), and configure individual daily overtime caps.
            </p>
          </div>

          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-dark:hover:bg-neutral-200 hc-amber:bg-amber-400 hc-amber:text-black hc-amber:hover:bg-amber-300 hc-light:bg-black hc-light:text-white text-xs font-semibold shadow-xs transition shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add New User</span>
          </button>
        </div>

        {actionSuccess && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* One-line Filter Button + Search Bar */}
        <div className="mt-5 flex items-center gap-2">
          <FilterPopoverButton
            title="User Filters"
            subtitle="Filter accounts by system role, branch, or designation"
            activeCount={
              (roleFilter !== 'ALL' ? 1 : 0) +
              (branchFilter !== 'ALL' ? 1 : 0) +
              (designationFilter !== 'ALL' ? 1 : 0)
            }
            onReset={() => {
              setRoleFilter('ALL');
              setBranchFilter('ALL');
              setDesignationFilter('ALL');
            }}
          >
            <ModernSelect
              label="System Role"
              modalTitle="Filter by System Role"
              icon={<Shield className="w-4 h-4" />}
              searchable={false}
              value={roleFilter}
              onChange={val => setRoleFilter(val as 'ALL' | 'super_admin' | 'admin' | 'user')}
              options={[
                { value: 'ALL', label: 'All System Roles' },
                { value: 'super_admin', label: 'Super Admins Only' },
                { value: 'admin', label: 'Administrators Only' },
                { value: 'user', label: 'Standard Users Only' },
              ]}
            />

            <ModernSelect
              label="Branch"
              modalTitle="Filter by Branch"
              icon={<Building2 className="w-4 h-4" />}
              searchable
              searchPlaceholder="Search branch name or code..."
              value={branchFilter}
              onChange={setBranchFilter}
              options={[
                { value: 'ALL', label: 'All Branches' },
                ...branches.map(b => ({
                  value: b.name,
                  label: b.name,
                  code: b.branchCode,
                  searchText: `${b.name} ${b.branchCode}`,
                })),
              ]}
            />

            <ModernSelect
              label="Designation"
              modalTitle="Filter by Designation"
              icon={<Briefcase className="w-4 h-4" />}
              searchable
              searchPlaceholder="Search designation..."
              value={designationFilter}
              onChange={setDesignationFilter}
              options={[
                { value: 'ALL', label: 'All Designations' },
                ...roleRates.map(r => {
                  const displayLabel = formatRoleDisplayName(r);
                  return {
                    value: r.id,
                    label: displayLabel,
                    searchText: `${displayLabel} ${r.name} ${r.variantLabel || ''}`,
                  };
                }),
              ]}
            />
          </FilterPopoverButton>

          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by name, email, PF..."
              className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 hc-light:border-slate-400 bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black pl-9 pr-8 text-xs sm:text-sm text-slate-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Separated User Cards Grid */}
      {loading ? (
        <CardGridSkeleton count={6} />
      ) : filteredUsers.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-12 text-center">
          <Users className="w-11 h-11 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">
            No users found
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 mt-1">
            {searchQuery || roleFilter !== 'ALL' || branchFilter !== 'ALL' || designationFilter !== 'ALL'
              ? 'No user profiles match your current search or filter criteria.'
              : "Add your company's first user profile to assign roles and overtime limits."}
          </p>
          {(searchQuery || roleFilter !== 'ALL' || branchFilter !== 'ALL' || designationFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setRoleFilter('ALL');
                setBranchFilter('ALL');
                setDesignationFilter('ALL');
              }}
              className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-4">
          {filteredUsers.map(u => {
            const isCurrent = u.id === currentUser?.uid;
            const isSuperAdminOwner =
              u.email?.toLowerCase() === 'dasundularaka@gmail.com' || u.role === 'super_admin';
            const pfNum = (u.employeeNumber || u.pfNumber || '').toUpperCase();
            const roleLabel = isSuperAdminOwner
              ? 'Super Admin'
              : u.role === 'admin'
              ? 'Admin'
              : 'User';
            const roleTextClass = isSuperAdminOwner
              ? 'text-amber-700 dark:text-amber-300 font-bold'
              : u.role === 'admin'
              ? 'text-purple-700 dark:text-purple-300 font-semibold'
              : 'text-slate-500 dark:text-slate-400 font-medium';
            const isOp = u.claimType === 'OP';

            return (
              <div
                key={u.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedUserDetailId(u.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedUserDetailId(u.id);
                  }
                }}
                aria-label={`View details for ${u.name}`}
                className="group rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white/70 hc-amber:border-amber-400/70 hc-light:border-black hover:border-indigo-300 dark:hover:border-indigo-500/60 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 transition cursor-pointer flex flex-col justify-between gap-3.5 min-w-0"
              >
                {/* Primary Identity Row */}
                <div className="flex items-center gap-3 min-w-0">
                  {u.photoURL ? (
                    <img
                      src={u.photoURL}
                      alt={u.name}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0 shadow-2xs"
                    />
                  ) : (
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold text-xs border ${
                        isSuperAdminOwner
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : u.role === 'admin'
                          ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                          : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                      }`}
                    >
                      {u.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                        {u.name}
                      </h3>
                      {isCurrent && (
                        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                          (You)
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] min-w-0 flex-wrap">
                      <span className="font-mono font-bold tabular-nums text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 shrink-0">
                        {pfNum || 'No PF'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">&middot;</span>
                      <span className={`inline-flex items-center gap-1 truncate ${roleTextClass}`}>
                        {(isSuperAdminOwner || u.role === 'admin') && (
                          <Shield className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">{roleLabel}</span>
                      </span>
                    </div>
                  </div>

                  <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 group-hover:translate-x-0.5 transition shrink-0" />
                </div>

                {/* Essential Metadata Footer */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/20 hc-amber:border-amber-400/20 flex items-center justify-between gap-2 text-[11px] min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-700 dark:text-slate-200 hc-amber:text-amber-100 truncate">
                      {u.branch || 'Head Office'}
                    </p>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                      {formatUserDesignationDisplay(u, roleRates, u.department || 'No designation')}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <span
                      className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                        isOp
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                      }`}
                    >
                      {isOp ? 'OP' : `OT · ${u.maxOtHoursPerDay !== undefined ? u.maxOtHoursPerDay : 2}h`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* User Detail Popup Modal */}
      {selectedDetailUser && (() => {
        const u = selectedDetailUser;
        const isCurrent = u.id === currentUser?.uid;
        const isSuperAdminOwner =
          u.email?.toLowerCase() === 'dasundularaka@gmail.com' || u.role === 'super_admin';
        const pfNum = (u.employeeNumber || u.pfNumber || '').toUpperCase();
        const roleLabel = isSuperAdminOwner
          ? 'Super Admin'
          : u.role === 'admin'
          ? 'Admin'
          : 'User';
        const isOp = u.claimType === 'OP';
        const mRole = findMatchedRole(u.roleId, u.designation);
        const uLocked = !isOp && Boolean(u.isRatesLocked || mRole?.isRatesLocked);
        const resolved = uLocked ? resolveLockedRatesForUser(u, mRole) : null;
        const canModify = isSuperAdmin || !isSuperAdminOwner;

        return (
          <div
            className="fixed inset-0 z-[55] modal-backdrop-safe flex items-center justify-center bg-slate-950/55 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs animate-fade-in"
            onMouseDown={e => {
              if (e.target === e.currentTarget) setSelectedUserDetailId(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`User details for ${u.name}`}
              className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden animate-scale-in max-h-[90dvh] flex flex-col"
              onMouseDown={e => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="p-5 pb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
                <div className="flex items-center gap-3.5 min-w-0">
                  {u.photoURL ? (
                    <img
                      src={u.photoURL}
                      alt={u.name}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs"
                    />
                  ) : (
                    <div
                      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl font-bold text-base border ${
                        isSuperAdminOwner
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : u.role === 'admin'
                          ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                          : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                      }`}
                    >
                      {u.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                        {u.name}
                      </h3>
                      {isCurrent && (
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          (You)
                        </span>
                      )}
                    </div>
                    {u.callingName && u.callingName.trim() !== u.name && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        Calling name: <strong className="text-slate-700 dark:text-slate-200">{u.callingName}</strong>
                      </p>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-xs flex-wrap">
                      <span className="font-mono font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                        {pfNum || 'No PF'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">&middot;</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isSuperAdminOwner
                            ? 'text-amber-700 dark:text-amber-300'
                            : u.role === 'admin'
                            ? 'text-purple-700 dark:text-purple-300'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {(isSuperAdminOwner || u.role === 'admin') && <Shield className="w-3.5 h-3.5" />}
                        {roleLabel}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserDetailId(null)}
                  aria-label="Close user details"
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 overflow-y-auto overscroll-contain space-y-4 text-xs flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0 sm:col-span-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <Mail className="w-3 h-3" /> Email Address
                    </span>
                    <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100 break-all">
                      {u.email || '—'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <Building2 className="w-3 h-3" /> Branch
                    </span>
                    <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {u.branch || 'Head Office'}
                    </p>
                    {u.branchCode && (
                      <p className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        Code: {u.branchCode}
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <Briefcase className="w-3 h-3" /> Designation
                    </span>
                    <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {formatUserDesignationDisplay(u, roleRates, '—')}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <Tag className="w-3 h-3" /> Department
                    </span>
                    <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {u.department || '—'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <FileText className="w-3 h-3" /> Claim Type &amp; Form
                    </span>
                    <p className={`mt-1 font-bold ${isOp ? 'text-amber-700 dark:text-amber-300' : 'text-sky-700 dark:text-sky-300'}`}>
                      {isOp ? 'OP — Out of Pocket' : 'OT — Overtime'}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                      {isOp ? 'Form 10610' : 'Form 10756'}
                    </p>
                  </div>

                  {!isOp ? (
                    <>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                          <Clock className="w-3 h-3" /> Daily OT Limit
                        </span>
                        <p className="mt-1 font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                          {u.maxOtHoursPerDay !== undefined ? `${u.maxOtHoursPerDay} hrs / day` : '2.0 hrs / day'}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                          <Clock className="w-3 h-3" /> Shift Schedule
                        </span>
                        <p className="mt-1 font-bold font-mono tabular-nums text-slate-800 dark:text-slate-100">
                          {u.shiftStartTime || '08:00'} &ndash; {u.shiftEndTime || '16:45'}
                        </p>
                      </div>
                    </>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 min-w-0">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                        <Clock className="w-3 h-3" /> Assigned Shift
                      </span>
                      <p className="mt-1 font-bold font-mono tabular-nums text-slate-800 dark:text-slate-100">
                        {u.shiftEndTime
                          ? `${u.shiftStartTime || '08:00'} – ${u.shiftEndTime}`
                          : 'No shift assigned'}
                      </p>
                    </div>
                  )}
                </div>

                {/* Claim Rate Policy Section */}
                {isOp ? (
                  <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 space-y-1">
                    <p className="font-bold text-xs">Out of Pocket Policy (Form 10610)</p>
                    <p className="text-[11px] font-mono tabular-nums font-bold">
                      {Number(mRole?.opRate || 0) > 0
                        ? `Weekday (1×): Rs. ${Number(mRole?.opRate).toFixed(2)}/h · Wknd/Hol (1.5×): Rs. ${(Number(mRole?.opRate) * 1.5).toFixed(2)}/h`
                        : 'Role OP Rate: Not set (configure in Role Admin)'}
                    </p>
                    <p className="text-[11px] opacity-85">
                      {u.shiftEndTime
                        ? `Weekday OP begins 1 hour after shift end (${u.shiftEndTime}). `
                        : 'No shift assigned — OP calculates on full worked duration. '}
                      15-min steps, no limit (weekday &gt;2h needs Manager approval; wknd/hol excluded), no Day&apos;s Pay.
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                        <Banknote className="w-3 h-3" /> Rate Policy
                      </span>
                      <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100">
                        {uLocked ? "Locked Fixed Rates · Day's Pay Only" : 'User-Entered Rates (Unlocked)'}
                      </p>
                      {resolved && (
                        <p className="mt-1 font-mono tabular-nums text-[11px] font-bold text-amber-800 dark:text-amber-300">
                          Hourly: Rs. {resolved.hourlyRate.toFixed(2)} &middot; Days Pay: Rs. {resolved.daysPay.toFixed(2)}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleUserLock(u)}
                      disabled={isTogglingUserLock === u.id}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer shrink-0 ${
                        u.isRatesLocked
                          ? 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {u.isRatesLocked ? (
                        <>
                          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Locked</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3.5 h-3.5 text-slate-400" />
                          <span>Unlocked</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="p-4 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/30 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserDetailId(null);
                    setUserToDelete(u);
                  }}
                  disabled={isCurrent || !canModify}
                  title={
                    !canModify
                      ? 'Only Super Admin can delete Super Admin accounts'
                      : isCurrent
                      ? 'Cannot delete your own account'
                      : 'Delete user'
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                    isCurrent || !canModify
                      ? 'border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                      : 'border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserDetailId(null);
                      openPasswordModal(u);
                    }}
                    disabled={!canModify}
                    title={!canModify ? 'Only Super Admin can reset Super Admin passwords' : 'Change Password'}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                      !canModify
                        ? 'border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                        : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Password</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserDetailId(null);
                      openEditModal(u);
                    }}
                    disabled={!canModify}
                    title={!canModify ? 'Only Super Admin can edit Super Admin accounts' : 'Edit User'}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                      !canModify
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-xs cursor-pointer'
                    }`}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit User</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Add / Edit User Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-7 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black modal-panel-safe max-h-[90dvh] flex flex-col">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="pb-3 pr-8 min-w-0 border-b border-slate-100 dark:border-slate-800 hc-dark:border-neutral-800 hc-amber:border-amber-400/30">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 break-words">
                {editingUser ? `Edit User: ${editingUser.name}` : 'Create New User Profile'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80">
                Set employee particulars, role privileges, and assigned maximum overtime limits.
              </p>
            </div>

            {formError && (
              <div className="mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 flex-1 overflow-y-auto pr-1 space-y-3.5 text-xs">
              {/* Full Name, Calling Name & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Full Name * <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">(Prints on OT/OP Sheets)</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="e.g. Dasun Ramasingha"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Calling Name <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={callingName}
                    onChange={e => setCallingName(e.target.value)}
                    placeholder="e.g. Dasun (Dashboard, Alerts & Emails)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                    Used only in dashboard greetings, system notifications &amp; automated emails (never printed on OT/OP sheets).
                  </p>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  disabled={!!editingUser}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="staff@company.com"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Role & Claim Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">System Role</label>
                  <ModernSelect
                    size="sm"
                    modalTitle="Select System Role"
                    ariaLabel="System Role"
                    icon={<Shield className="w-4 h-4" />}
                    searchable={false}
                    value={role}
                    onChange={val => setRole(val as UserRole)}
                    disabled={!isSuperAdmin && (editingUser?.role === 'super_admin' || editingUser?.email?.toLowerCase() === 'dasundularaka@gmail.com')}
                    options={[
                      { value: 'user', label: 'User', sublabel: 'Enters own claims' },
                      { value: 'admin', label: 'Admin', sublabel: 'Branch administration' },
                      ...(isSuperAdmin
                        ? [{ value: 'super_admin', label: 'Super Admin', sublabel: 'Full system access' }]
                        : []),
                    ]}
                  />
                  {editingUser?.email?.toLowerCase() === 'dasundularaka@gmail.com' && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold mt-1">
                      * Super Admin role is protected and cannot be changed.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Claim Type</label>
                  <ModernSelect
                    size="sm"
                    modalTitle="Select Claim Type"
                    ariaLabel="Claim Type"
                    icon={<FileText className="w-4 h-4" />}
                    searchable={false}
                    value={claimType}
                    onChange={val => setClaimType(val as ClaimType)}
                    options={[
                      { value: 'OT', label: 'OT - Overtime', code: 'Form 10756' },
                      { value: 'OP', label: 'OP - Out of Pocket', code: 'Form 10610' },
                    ]}
                  />
                  <p className="text-[10px] text-indigo-700 dark:text-indigo-300 font-semibold mt-1">
                    Auto-assigns: {getClaimTypeFormMeta(claimType).templateName}
                  </p>
                </div>
              </div>

              {claimType === 'OT' ? (
                <>
                  {/* Overtime Limit per Day (Form 10756 OT Only) */}
                  <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span className="font-bold text-emerald-950 dark:text-emerald-200 text-xs">
                          Assigned Overtime Limit (Hours / Day)
                        </span>
                      </div>
                      <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 text-sm shrink-0">
                        {maxOtHoursPerDay} hrs max
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mb-2">
                      System strictly caps calculated daily overtime to this maximum limit. Example: if assigned 2hrs limit, overtime generated will not exceed 2 hours.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {[1.0, 1.5, 2.0, 2.5, 3.0, 4.0].map(hrs => (
                        <button
                          key={hrs}
                          type="button"
                          onClick={() => setMaxOtHoursPerDay(hrs)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                            maxOtHoursPerDay === hrs
                              ? 'bg-emerald-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-xs'
                              : 'bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {hrs}h
                        </button>
                      ))}
                      <div className="flex-1 min-w-[84px] flex items-center gap-1 ml-0 sm:ml-2">
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          max="12"
                          value={maxOtHoursPerDay}
                          onChange={e => setMaxOtHoursPerDay(parseFloat(e.target.value) || 0)}
                          className="w-full rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2 py-1 font-mono text-center"
                        />
                        <span className="text-[10px] text-emerald-900 dark:text-emerald-300">hrs</span>
                      </div>
                    </div>
                  </div>

                  {/* Custom Shift Schedule Assignment (Form 10756 OT Only) */}
                  <div className="p-3.5 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Clock className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                        <span className="font-bold text-sky-950 dark:text-sky-200 text-xs">
                          Custom Shift Working Hours (Start &amp; End Time)
                        </span>
                      </div>
                      <span className="font-mono font-bold text-sky-900 dark:text-sky-200 text-xs bg-sky-100 dark:bg-sky-900/50 border border-sky-300 dark:border-sky-700 px-2 py-0.5 rounded-md shrink-0">
                        {shiftStartTime} - {shiftEndTime}
                      </span>
                    </div>
                    <p className="text-[11px] text-sky-800/80 dark:text-sky-300/80 mb-2.5">
                      Assigned duty shift for this staff member. Daily overtime is automatically calculated after this shift end time on normal working days.
                    </p>

                    {/* Shift Time Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                          Shift Start Time
                        </label>
                        <input
                          type="time"
                          value={shiftStartTime}
                          onChange={e => setShiftStartTime(e.target.value)}
                          className="w-full rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-white focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                          Shift End Time
                        </label>
                        <input
                          type="time"
                          value={shiftEndTime}
                          onChange={e => setShiftEndTime(e.target.value)}
                          className="w-full rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-white focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                        />
                      </div>
                    </div>

                    {/* Standard Shift Presets */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 mr-1">Presets:</span>
                      {[
                        { label: 'General (08:00 - 16:45)', start: '08:00', end: '16:45' },
                        { label: 'Morning (07:30 - 16:15)', start: '07:30', end: '16:15' },
                        { label: 'Regular (08:30 - 17:15)', start: '08:30', end: '17:15' },
                        { label: 'Late (09:00 - 17:45)', start: '09:00', end: '17:45' },
                      ].map(preset => {
                        const isCurrent = shiftStartTime === preset.start && shiftEndTime === preset.end;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setShiftStartTime(preset.start);
                              setShiftEndTime(preset.end);
                            }}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                              isCurrent
                                ? 'bg-sky-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs'
                                : 'bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl space-y-1.5 text-amber-950 dark:text-amber-200">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                        <span className="font-bold text-xs text-amber-900 dark:text-amber-200">
                          Monthly Out of Pocket Allowance (Form 10610)
                        </span>
                      </div>
                      {Number(modalSelectedRole?.opRate || 0) > 0 && (
                        <span className="font-mono font-bold text-[11px] bg-white/80 dark:bg-slate-900/70 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded-md tabular-nums">
                          Rs. {Number(modalSelectedRole?.opRate).toFixed(2)}/h (1.5&times; wknd/hol)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                      15-minute steps with no daily limit (weekday &gt;2h requires Manager approval; weekends/holidays no approval needed). Weekday rate is <strong>1&times; OP rate</strong>, weekend/holiday is <strong>1.5&times; OP rate</strong>. Day&apos;s Pay is never allocated for OP.
                    </p>
                  </div>

                  {/* Optional Duty Shift Assignment for OP Users */}
                  <div className="p-3.5 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Clock className="w-4 h-4 text-sky-700 dark:text-sky-400 shrink-0" />
                        <span className="font-bold text-sky-950 dark:text-sky-200 text-xs">
                          Assigned Duty Shift (Optional)
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-900 dark:text-sky-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={hasAssignedShift}
                          onChange={e => setHasAssignedShift(e.target.checked)}
                          className="rounded border-sky-300 dark:border-sky-600 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 focus:ring-sky-500 cursor-pointer"
                        />
                        <span>Assign Shift</span>
                      </label>
                    </div>
                    <p className="text-[11px] text-sky-800/85 dark:text-sky-300/85">
                      {hasAssignedShift
                        ? 'On working weekdays, OP begins automatically 1 hour after the assigned shift end time (e.g. 16:45 shift end → OP starts after 17:45).'
                        : 'Leave unchecked if this user has no assigned shift. When unchecked, weekday OP calculates on full worked duration.'}
                    </p>

                    {hasAssignedShift && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                              Shift Start Time
                            </label>
                            <input
                              type="time"
                              value={shiftStartTime}
                              onChange={e => setShiftStartTime(e.target.value)}
                              className="w-full rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-white focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                              Shift End Time
                            </label>
                            <input
                              type="time"
                              value={shiftEndTime}
                              onChange={e => setShiftEndTime(e.target.value)}
                              className="w-full rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-white focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300 mr-1">Presets:</span>
                          {[
                            { label: 'General (08:00 - 16:45)', start: '08:00', end: '16:45' },
                            { label: 'Morning (07:30 - 16:15)', start: '07:30', end: '16:15' },
                            { label: 'Regular (08:30 - 17:15)', start: '08:30', end: '17:15' },
                            { label: 'Late (09:00 - 17:45)', start: '09:00', end: '17:45' },
                          ].map(preset => {
                            const isCurrent = shiftStartTime === preset.start && shiftEndTime === preset.end;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setShiftStartTime(preset.start);
                                  setShiftEndTime(preset.end);
                                }}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                                  isCurrent
                                    ? 'bg-sky-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs'
                                    : 'bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Branch & Designation (Searchable Branch & Designation Dropdown) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                      Branch <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">Searchable by Name &amp; Code</span>
                  </div>
                  <SearchableBranchSelect
                    value={branch}
                    branchCode={branchCode}
                    branches={branches}
                    onChange={(selectedName, selectedCode) => {
                      setBranch(selectedName);
                      setBranchCode(selectedCode);
                    }}
                    placeholder="Search branch name, code, or city..."
                  />
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                    Type to search across corporate branch network database.
                  </span>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                      Designation <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">Sorted A to Z</span>
                  </div>
                  <ModernSelect
                    size="sm"
                    modalTitle="Select Designation"
                    ariaLabel="Designation"
                    placeholder="Select designation..."
                    icon={<Briefcase className="w-4 h-4" />}
                    searchable
                    searchPlaceholder="Search designation..."
                    value={roleId && roleRates.some(r => r.id === roleId) ? roleId : (designation || '')}
                    onChange={val => handleDesignationSelect(val)}
                    options={[
                      ...roleRates.map(r => {
                        const displayLabel = formatRoleDisplayName(r);
                        return {
                          value: r.id,
                          label: displayLabel,
                          searchText: `${displayLabel} ${r.name} ${r.variantLabel || ''}`,
                        };
                      }),
                      ...(!roleRates.some(r => r.id === roleId) && !roleRates.some(r => r.name === designation) && designation
                        ? [{ value: designation, label: designation }]
                        : []),
                    ]}
                  />
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                    Designation from database. Department and claim type load automatically.
                  </span>
                </div>
              </div>

              {/* Department & PF Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                      Department <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomDept(!isCustomDept);
                        if (!isCustomDept) setDepartment('');
                      }}
                      className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-bold cursor-pointer"
                    >
                      {isCustomDept ? 'Choose from list' : '+ Add new department'}
                    </button>
                  </div>
                  {isCustomDept ? (
                    <input
                      type="text"
                      required
                      value={department}
                      onChange={e => setDepartment(e.target.value)}
                      placeholder="e.g. Card Operations, Risk & Compliance"
                      className="w-full rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/20 dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-semibold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs"
                    />
                  ) : (
                    <ModernSelect
                      size="sm"
                      modalTitle="Select Department"
                      ariaLabel="Department"
                      placeholder="Select department..."
                      icon={<Tag className="w-4 h-4" />}
                      searchable
                      searchPlaceholder="Search department..."
                      value={department}
                      onChange={val => {
                        if (val === '__add_custom__') {
                          setIsCustomDept(true);
                          setDepartment('');
                        } else {
                          setDepartment(val);
                        }
                      }}
                      options={[
                        ...departments.map(d => ({ value: d.name, label: d.name })),
                        ...(!departments.some(d => d.name === department) && department
                          ? [{ value: department, label: department }]
                          : []),
                        { value: '__add_custom__', label: '+ Add Custom Department...', sublabel: 'Enter a new department name' },
                      ]}
                    />
                  )}
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                    Assigned department for this staff member. Saved per user.
                  </span>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                      PF Number (Username) <span className="text-rose-500">*</span>
                    </label>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold font-mono">Must start with PF</span>
                  </div>
                  <input
                    type="text"
                    required
                    value={employeeNumber}
                    onChange={e => setEmployeeNumber(e.target.value)}
                    placeholder="e.g. PF1001"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-mono font-bold"
                  />
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                    Staff login username and initial default password
                  </span>
                </div>
              </div>

              {claimType === 'OT' && (
                /* Rates & Non-Working Day Policy Lock Switch + Fixed Rates (Form 10756 OT Only) */
                <div className="space-y-3">
                  <div className={`p-3.5 rounded-2xl border transition-all ${
                    isRatesLocked || isModalRoleLocked
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className={`p-2 rounded-xl shrink-0 ${isRatesLocked || isModalRoleLocked ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300' : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                          {isRatesLocked || isModalRoleLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs">
                            Rates &amp; Non-Working Policy: {isRatesLocked ? 'LOCKED' : isModalRoleLocked ? 'LOCKED BY ROLE' : 'UNLOCKED'}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            {isRatesLocked || isModalRoleLocked
                              ? "LOCKED: User sees fixed rates (cannot enter rates manually) and claims Day's Pay only on non-working days."
                              : 'UNLOCKED: User enters their own rates in New Claim and can claim OT hours on non-working days.'}
                          </p>
                          {!isRatesLocked && isModalRoleLocked && (
                            <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 mt-1">
                              Designation &ldquo;{designation}&rdquo; is locked in Role Policy — fixed role rates apply.
                            </p>
                          )}
                        </div>
                      </div>

                      <label className="relative inline-flex items-center cursor-pointer shrink-0 self-end sm:self-center">
                        <input
                          type="checkbox"
                          checked={isRatesLocked}
                          onChange={e => {
                            const nextChecked = e.target.checked;
                            setIsRatesLocked(nextChecked);
                            if (nextChecked) {
                              if (hourlyRate === '' && modalSelectedRole?.hourlyRateWorkingDays !== undefined) {
                                setHourlyRate(modalSelectedRole.hourlyRateWorkingDays);
                              } else if (hourlyRate === '') {
                                setHourlyRate(0);
                              }
                              if (daysPay === '' && modalSelectedRole?.daysPaymentNonWorkingDays !== undefined) {
                                setDaysPay(modalSelectedRole.daysPaymentNonWorkingDays);
                              } else if (daysPay === '') {
                                setDaysPay(0);
                              }
                            } else if (!isModalRoleLocked) {
                              setHourlyRate('');
                              setDaysPay('');
                            }
                          }}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                      </label>
                    </div>
                  </div>

                  {isModalEffectiveLocked && (
                    <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                          <Banknote className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                          <span>Fixed Overtime Rates (Locked)</span>
                        </div>
                        {isModalRoleLocked && modalSelectedRole && (
                          <button
                            type="button"
                            onClick={() => {
                              setHourlyRate(modalSelectedRole.hourlyRateWorkingDays ?? 0);
                              setDaysPay(modalSelectedRole.daysPaymentNonWorkingDays ?? 0);
                            }}
                            className="text-[10px] font-bold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                          >
                            Sync Role Rates
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                            Hourly Rate (Rs.)
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs.</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              readOnly={isModalRoleLocked}
                              disabled={isModalRoleLocked}
                              value={hourlyRate}
                              onChange={e => setHourlyRate(e.target.value === '' ? '' : parseFloat(e.target.value))}
                              className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 disabled:bg-amber-100/60 dark:disabled:bg-slate-800/60 disabled:text-slate-600 dark:disabled:text-slate-300 py-2 pl-9 pr-3 text-slate-900 dark:text-white font-mono font-bold"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                            Days Pay (Rs.)
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs.</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              readOnly={isModalRoleLocked}
                              disabled={isModalRoleLocked}
                              value={daysPay}
                              onChange={e => setDaysPay(e.target.value === '' ? '' : parseFloat(e.target.value))}
                              className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 disabled:bg-amber-100/60 dark:disabled:bg-slate-800/60 disabled:text-slate-600 dark:disabled:text-slate-300 py-2 pl-9 pr-3 text-slate-900 dark:text-white font-mono font-bold"
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-[10px] text-amber-800/90 dark:text-amber-300/80">
                        {isModalRoleLocked
                          ? `Controlled by locked role "${modalSelectedRole?.name}". Edit rates in Role Management.`
                          : 'These fixed rates appear as read-only in New Claim for this user.'}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Automatic Make Email Credentials Dispatch Option */}
              {!editingUser && (
                <div className="p-3.5 bg-gradient-to-r from-blue-50/90 to-indigo-50/60 dark:from-blue-950/40 dark:to-indigo-950/30 hc-dark:bg-none hc-dark:bg-neutral-900 hc-amber:bg-none hc-amber:bg-amber-950/20 border border-blue-200 dark:border-blue-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs shrink-0">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        Automatic Welcome Email Dispatch (Make)
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug break-words">
                        Automatically dispatch welcome email with PF login credentials to <strong className="text-slate-700 dark:text-slate-200">{email || 'employee email'}</strong> via Make upon user creation.
                      </p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 self-end sm:self-center">
                    <input
                      type="checkbox"
                      checked={dispatchEmailViaMake}
                      onChange={e => setDispatchEmailViaMake(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              )}

              {/* Modal Footer */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white font-semibold shadow-xs transition cursor-pointer"
                >
                  {editingUser ? 'Save Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modern Confirmation Modal for Delete User */}
      <ConfirmationModal
        isOpen={!!userToDelete}
        onClose={() => setUserToDelete(null)}
        onConfirm={confirmDeleteUser}
        title="Delete User Account"
        message={`Are you sure you want to permanently delete the user account for "${userToDelete?.name}"? All assigned template preferences and limits will be removed.`}
        confirmText="Delete User"
        cancelText="Keep Account"
        variant="danger"
        isLoading={isDeletingUser}
        details={userToDelete ? [
          { label: 'Employee Name', value: userToDelete.name },
          { label: 'Email Address', value: userToDelete.email },
          { label: 'Employee ID', value: userToDelete.employeeNumber || '-' },
          { label: 'Claim Type', value: getClaimTypeFormMeta(userToDelete.claimType).shortLabel },
          ...((userToDelete.claimType || 'OT') === 'OT'
            ? [
                { label: 'Assigned Shift', value: `${userToDelete.shiftStartTime || '08:00'} - ${userToDelete.shiftEndTime || '16:45'}` },
                { label: 'Daily OT Cap', value: `${userToDelete.maxOtHoursPerDay || 2.0} hrs` },
              ]
            : []),
        ] : []}
      />

      {/* Confirmation Modal for Add / Edit User */}
      <ConfirmationModal
        isOpen={isConfirmSaveModalOpen}
        onClose={() => setIsConfirmSaveModalOpen(false)}
        onConfirm={confirmCommitSaveUser}
        title={editingUser ? 'Save User Profile Changes' : 'Confirm New User Creation'}
        message={
          editingUser
            ? `Are you sure you want to save modifications to the profile of "${name}"?`
            : `Are you sure you want to create and provision this new user account for "${name}" (${email})${
                dispatchEmailViaMake
                  ? ' and automatically dispatch welcome credentials via Make?'
                  : '?'
              }`
        }
        confirmText={
          editingUser
            ? 'Save Changes'
            : dispatchEmailViaMake
            ? 'Create & Send Email'
            : 'Create User'
        }
        cancelText="Review Form"
        variant="info"
        isLoading={isSavingUser}
        details={[
          { label: 'Full Name (OT/OP Sheets)', value: name },
          { label: 'Calling Name (System & Emails)', value: callingName.trim() || `${name.trim()} (Default)` },
          { label: 'Account Email', value: email },
          { label: 'PF Username', value: employeeNumber },
          { label: 'Role', value: role === 'super_admin' ? 'Super Admin' : role === 'admin' ? 'Administrator' : 'Standard User' },
          { label: 'Department', value: department },
          { label: 'Branch', value: branch },
          { label: 'Claim Type', value: getClaimTypeFormMeta(claimType).shortLabel },
          { label: 'Auto-Assigned Form', value: getClaimTypeFormMeta(claimType).templateName },
          ...(claimType === 'OT'
            ? [
                { label: 'Assigned Shift', value: `${shiftStartTime} - ${shiftEndTime}` },
                { label: 'Daily OT Cap', value: `${maxOtHoursPerDay} hrs/day` },
              ]
            : []),
          ...(!editingUser
            ? [
                {
                  label: 'Automated Welcome Email (Make)',
                  value: dispatchEmailViaMake ? `Yes — Automatic to ${email}` : 'No',
                },
              ]
            : []),
        ]}
      />

      {/* Admin Change Password Modal */}
      {passwordModalUser && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-7 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black modal-panel-safe max-h-[90dvh] overflow-y-auto flex flex-col">
            <button
              onClick={() => setPasswordModalUser(null)}
              className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="pb-3 pr-8 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 break-words">
                    Change Password: {passwordModalUser.name}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                    Employee No: <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{passwordModalUser.employeeNumber}</span> &bull; {passwordModalUser.email}
                  </p>
                </div>
              </div>
            </div>

            {passwordError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{passwordSuccess}</span>
              </div>
            )}

            <div className="space-y-4 text-xs">
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 cursor-pointer">
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div>
                    <span className="block font-bold text-slate-800 dark:text-white text-xs">
                      Notify Employee Automatically (Make Email)
                    </span>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                      Send updated credentials email when applying a password reset
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifyUserOnPasswordReset}
                  onChange={e => setNotifyUserOnPasswordReset(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                />
              </label>

              {/* Option 1: Quick set to PF Number */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-slate-800 dark:text-white text-xs">Option A: Use PF Number as Password</span>
                  <span className="text-[10px] bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-2 py-0.5 rounded-full font-bold">
                    Quick Reset
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Directly configure <strong className="text-slate-800 dark:text-white">{passwordModalUser.employeeNumber}</strong> as the sign-in password for this employee.
                </p>
                <button
                  type="button"
                  onClick={handlePromptSetEmployeeNumberPassword}
                  className="w-full py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Set Password to PF Number ({passwordModalUser.employeeNumber})</span>
                </button>
              </div>

              {/* Option 2: Enter PF number to unlock custom reset panel */}
              {!isResetPanelUnlocked ? (
                <div className="p-4 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl space-y-3">
                  <span className="font-bold text-slate-800 dark:text-white text-xs block">Option B: Unlock Password Reset Panel</span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Enter the user&apos;s PF number below to access the password reset panel to change their password.
                  </p>
                  <form onSubmit={handleUnlockResetPanel} className="space-y-2">
                    <input
                      type="text"
                      value={employeeNumberInput}
                      onChange={e => setEmployeeNumberInput(e.target.value)}
                      placeholder={`Enter PF number (e.g. ${passwordModalUser.employeeNumber})`}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-white font-mono font-bold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-semibold transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Verify PF Number &amp; Unlock Reset Panel</span>
                    </button>
                  </form>
                </div>
              ) : (
                /* Unlocked Password Reset Panel */
                <div className="p-4 bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl space-y-3 animate-scale-in">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Password Reset Panel (Unlocked)</span>
                    </span>
                    <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                      Verified
                    </span>
                  </div>

                  <form onSubmit={handlePromptApplyCustomPassword} className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block font-bold text-slate-700 dark:text-slate-200 text-[11px]">New Password</label>
                        <button
                          type="button"
                          onClick={() => {
                            setNewPassword(passwordModalUser.employeeNumber);
                            setConfirmNewPassword(passwordModalUser.employeeNumber);
                          }}
                          className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                        >
                          Fill Employee No
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showPasswordText ? 'text' : 'password'}
                          required
                          value={newPassword}
                          onChange={e => setNewPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 pr-8 text-xs text-slate-800 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasswordText(!showPasswordText)}
                          className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                        >
                          {showPasswordText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1 text-[11px]">Confirm New Password</label>
                      <input
                        type={showPasswordText ? 'text' : 'password'}
                        required
                        value={confirmNewPassword}
                        onChange={e => setConfirmNewPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-800 dark:text-white"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <button
                        type="submit"
                        className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black font-semibold transition cursor-pointer text-center shadow-xs"
                      >
                        Apply New Password
                      </button>
                      <button
                        type="button"
                        onClick={handlePromptSendResetEmail}
                        className="py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold transition cursor-pointer text-center"
                      >
                        Send Reset OTP Email
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setPasswordModalUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Password Changes */}
      <ConfirmationModal
        isOpen={isConfirmPasswordModalOpen}
        onClose={() => setIsConfirmPasswordModalOpen(false)}
        onConfirm={confirmExecutePasswordAction}
        title={
          pendingPasswordTarget?.type === 'email'
            ? 'Dispatch Password Reset Email'
            : pendingPasswordTarget?.type === 'employeeNumber'
            ? 'Set Password to PF Number'
            : 'Update User Password'
        }
        message={
          pendingPasswordTarget?.type === 'email'
            ? `Send a 6-digit password reset verification code email to "${passwordModalUser?.email}"?`
            : pendingPasswordTarget?.type === 'employeeNumber'
            ? `Set the sign-in password for "${passwordModalUser?.name}" to their PF Number "${passwordModalUser?.employeeNumber}"?`
            : `Are you sure you want to apply the new custom password for "${passwordModalUser?.name}" (${passwordModalUser?.email})?`
        }
        confirmText="Confirm Password Update"
        cancelText="Cancel"
        variant="warning"
        isLoading={isSubmittingPassword}
        details={passwordModalUser ? [
          { label: 'Employee Name', value: passwordModalUser.name },
          { label: 'PF Number (Username)', value: passwordModalUser.employeeNumber },
          { label: 'Email Address', value: passwordModalUser.email },
          ...(pendingPasswordTarget?.passToSet ? [{ label: 'New Password', value: '••••••••' }] : []),
        ] : []}
      />

      {/* Welcome Credentials Email Dispatched Modal */}
      {isEmailModalOpen && welcomeEmailResult && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg modal-panel-safe max-h-[92dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black animate-scale-in">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 break-words">
                    User Created &amp; Credentials Email Prepared
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Official notification for newly created staff account
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {welcomeEmailResult.dispatchedVia === 'make_webhook' ? (
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5 flex-wrap">
                      <span>Dispatched Automatically via Make</span>
                      {welcomeEmailResult.messageId && (
                        <span className="text-[10px] bg-emerald-200/80 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-200 font-mono px-1.5 py-0.5 rounded">
                          ID: {welcomeEmailResult.messageId.slice(0, 12)}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-0.5">
                      The official welcome credentials email was automatically triggered via Make webhook automation to the employee&apos;s inbox without requiring Gmail.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-bold">Login Details Prepared:</p>
                      <p className="text-[11px] text-blue-800 dark:text-blue-300 mt-0.5">
                        {welcomeEmailResult.error
                          ? `${welcomeEmailResult.error} You can retry sending via Make or use your email client below.`
                          : 'User can log in using their PF Number and initial password.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isResendingEmail}
                    onClick={async () => {
                      setIsResendingEmail(true);
                      try {
                        const res = await sendUserWelcomeEmail(
                          {
                            email,
                            name: callingName.trim() || name.trim(),
                            pfNumber: employeeNumber,
                            initialPassword: employeeNumber,
                            loginUrl: typeof window !== 'undefined' ? window.location.origin : 'https://otclaim.vercel.app/',
                          },
                          true
                        );
                        setWelcomeEmailResult(res);
                        if (res.dispatchedVia === 'make_webhook') {
                          setActionSuccess('Credentials email dispatched automatically via Make!');
                          setTimeout(() => setActionSuccess(null), 3000);
                        }
                      } catch (err: any) {
                        setFormError('Email dispatch note: ' + err.message);
                      } finally {
                        setIsResendingEmail(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-[11px] shadow-2xs shrink-0 cursor-pointer"
                  >
                    <Mail className="w-3 h-3" />
                    <span>{isResendingEmail ? 'Sending...' : 'Retry via Make'}</span>
                  </button>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Email Content (Dispatched to Employee)
                </label>
                <pre className="p-3.5 rounded-2xl bg-slate-900 text-slate-100 font-mono text-[11px] leading-relaxed whitespace-pre-wrap max-h-56 overflow-y-auto border border-slate-800 selection:bg-indigo-500">
                  {welcomeEmailResult.body}
                </pre>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <a
                  href={welcomeEmailResult.mailtoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold transition"
                >
                  <Mail className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                  <span>Open in Mail Client</span>
                </a>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(welcomeEmailResult.body);
                      setActionSuccess('Email content copied to clipboard!');
                      setTimeout(() => setActionSuccess(null), 2500);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                  >
                    Copy Text
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEmailModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
