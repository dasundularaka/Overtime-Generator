import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Edit2,
  Trash2,
  Search,
  CheckCircle2,
  X,
  Building2,
  Briefcase,
  Hash,
  Star,
  Banknote,
  Shield,
  User,
  Filter,
  Clock,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { collection, getDocs, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { showIslandError } from '../utils/dynamicIslandBus';
import { Employee, UserProfile, Branch, RoleRate, Department, ClaimType } from '../types';
import { getAssignedTemplateIdsForClaimType, getClaimTypeFormMeta } from '../utils/defaultTemplate';
import { useAuth } from '../context/AuthContext';
import { formatPfNumber } from '../utils/pfHelper';
import { deleteStoredAccount } from '../utils/localAuthManager';
import {
  getEmployees,
  saveEmployee,
  deleteEmployee,
  getSettings,
  saveSettings,
} from '../utils/storage';
import {
  fetchBranchesFromFirestore,
  subscribeToBranches,
  fetchRoleRatesFromFirestore,
  subscribeToRoleRates,
  fetchDepartmentsFromFirestore,
  subscribeToDepartments,
  formatRoleDisplayName,
  formatUserDesignationDisplay,
} from '../utils/branchRoleManager';
import { recordAuditLog } from '../utils/auditLogger';
import { ConfirmationModal } from './ConfirmationModal';
import { CardGridSkeleton } from './Skeleton';
import { SearchableBranchSelect } from './SearchableBranchSelect';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { getLocalDateKey, hasJobRoleChanged } from '../services/leaveService';
import { ModernSelect } from './ModernSelect';
import { FilterPopoverButton } from './FilterPopoverButton';

export const EmployeeManager: React.FC = () => {
  const { userProfile, isAdmin } = useAuth();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState(getSettings());
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTabFilter, setActiveTabFilter] = useState<'ALL' | 'users' | 'admins'>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');

  // Branches, Roles & Departments from database
  const [branches, setBranches] = useState<Branch[]>([]);
  const [roleRates, setRoleRates] = useState<RoleRate[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [designation, setDesignation] = useState('');
  const [branch, setBranch] = useState(userProfile?.branch || 'Head Office - Colombo');
  const [branchCode, setBranchCode] = useState('');
  const [department, setDepartment] = useState(settings.defaultDepartment || 'IT & Infrastructure Operations');
  const [roleId, setRoleId] = useState<string>('');
  const [claimType, setClaimType] = useState<ClaimType>('OT');
  const [shiftStartTime, setShiftStartTime] = useState<string>('08:00');
  const [shiftEndTime, setShiftEndTime] = useState<string>('16:45');
  const [isRatesLocked, setIsRatesLocked] = useState<boolean>(false);
  const [hourlyRate, setHourlyRate] = useState<number | ''>('');
  const [daysPay, setDaysPay] = useState<number | ''>('');

  // Delete Confirmation State
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [isDeletingEmployee, setIsDeletingEmployee] = useState(false);
  const [isConfirmSaveModalOpen, setIsConfirmSaveModalOpen] = useState(false);
  const [isSavingEmployee, setIsSavingEmployee] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const mapUserDocToEmployee = (u: UserProfile, docId: string): Employee => ({
    id: u.id || docId,
    name: u.name,
    employeeNumber: u.employeeNumber || u.pfNumber || 'PF000000',
    pfNumber: u.pfNumber,
    designation: u.designation || 'Staff Member',
    branch: u.branch || 'Head Office - Colombo',
    branchCode: u.branchCode,
    roleId: u.roleId,
    department: u.department || 'Operations',
    claimType: u.claimType,
    shiftStartTime: u.shiftStartTime || '08:00',
    shiftEndTime: u.shiftEndTime || '16:45',
    maxOtHoursPerDay: u.maxOtHoursPerDay,
    isRatesLocked: u.isRatesLocked,
    hourlyRate: u.hourlyRate,
    daysPay: u.daysPay,
    assignedTemplateIds: u.assignedTemplateIds,
    email: u.email,
    photoURL: u.photoURL,
    role: u.role || 'user',
    createdAt: u.createdAt || new Date().toISOString(),
  });

  // Fetch employees and users - strictly real Firestore database data
  const loadEmployeesAndUsers = async () => {
    try {
      const snap = await getDocs(collection(db, 'users'));
      const list: Employee[] = [];
      snap.forEach(d => {
        list.push(mapUserDocToEmployee(d.data() as UserProfile, d.id));
      });
      setEmployees(list);
    } catch (e) {
      console.warn('Could not load from Firestore', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (formError) showIslandError(formError);
  }, [formError]);

  useEffect(() => {
    setLoading(true);
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: Employee[] = [];
        snap.forEach(d => {
          list.push(mapUserDocToEmployee(d.data() as UserProfile, d.id));
        });
        setEmployees(list);
        setLoading(false);
      },
      (e) => {
        console.warn('Could not subscribe to Firestore users', e);
        setLoading(false);
      }
    );

    fetchBranchesFromFirestore().then(b => setBranches(b));
    const unsubBranches = subscribeToBranches(b => setBranches(b));

    fetchRoleRatesFromFirestore().then(r => setRoleRates(r));
    const unsubRoles = subscribeToRoleRates(r => setRoleRates(r));

    fetchDepartmentsFromFirestore().then(d => setDepartments(d));
    const unsubDepts = subscribeToDepartments(d => setDepartments(d));

    return () => {
      unsubUsers();
      unsubBranches();
      unsubRoles();
      unsubDepts();
    };
  }, []);

  const findMatchedRole = (rId?: string, desig?: string): RoleRate | undefined => {
    if (rId) {
      const byId = roleRates.find(r => r.id === rId);
      if (byId) return byId;
    }
    const key = (desig || '').trim().toLowerCase();
    if (!key) return undefined;
    return roleRates.find(r => (r.name || '').trim().toLowerCase() === key);
  };

  const resolveLockedRatesForEmp = (
    empRates: { isRatesLocked?: boolean; hourlyRate?: number; daysPay?: number },
    matched?: RoleRate
  ) => {
    const hr = matched?.isRatesLocked
      ? (Number(matched.hourlyRateWorkingDays) > 0 ? matched.hourlyRateWorkingDays : (empRates.hourlyRate ?? 0))
      : (empRates.hourlyRate ?? matched?.hourlyRateWorkingDays ?? 0);
    const dp = matched?.isRatesLocked
      ? (Number(matched.daysPaymentNonWorkingDays) > 0 ? matched.daysPaymentNonWorkingDays : (empRates.daysPay ?? 0))
      : (empRates.daysPay ?? matched?.daysPaymentNonWorkingDays ?? 0);
    return { hourlyRate: Number(hr) || 0, daysPay: Number(dp) || 0 };
  };

  const modalSelectedRole = findMatchedRole(roleId, designation);
  const isModalRoleLocked = claimType === 'OT' && Boolean(modalSelectedRole?.isRatesLocked);
  const isModalEffectiveLocked = claimType === 'OT' && (Boolean(isRatesLocked) || isModalRoleLocked);

  const openCreateModal = () => {
    setEditingEmployee(null);
    setName('');
    setEmployeeNumber('');
    const firstRole = roleRates.length > 0 ? roleRates[0] : null;
    const initialDesignation = firstRole ? firstRole.name : 'Staff Member';
    const initialClaimType: ClaimType = firstRole?.claimType || 'OT';
    setDesignation(initialDesignation);
    setRoleId(firstRole ? firstRole.id : '');
    setClaimType(initialClaimType);
    const userBranch = userProfile?.branch || (branches.length > 0 ? branches[0].name : 'Head Office - Colombo');
    setBranch(userBranch);
    const foundBranch = branches.find(b => b.name === userBranch);
    setBranchCode(foundBranch ? foundBranch.branchCode : '');
    if (firstRole?.department) {
      setDepartment(firstRole.department);
    } else {
      setDepartment(departments.length > 0 ? departments[0].name : 'IT & Infrastructure Operations');
    }
    setShiftStartTime('08:00');
    setShiftEndTime('16:45');
    const initLocked = initialClaimType === 'OT' && Boolean(firstRole?.isRatesLocked);
    setIsRatesLocked(initLocked);
    setHourlyRate(initLocked ? (firstRole?.hourlyRateWorkingDays ?? 0) : '');
    setDaysPay(initLocked ? (firstRole?.daysPaymentNonWorkingDays ?? 0) : '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (emp: Employee) => {
    const matched = findMatchedRole(emp.roleId, emp.designation);
    const effLocked = (emp.claimType || 'OT') === 'OT' && Boolean(emp.isRatesLocked || matched?.isRatesLocked);
    const resolved = resolveLockedRatesForEmp(emp, matched);

    setEditingEmployee(emp);
    setName(emp.name);
    setEmployeeNumber(emp.employeeNumber);
    setDesignation(emp.designation);
    setBranch(emp.branch);
    setBranchCode(emp.branchCode || '');
    setDepartment(emp.department);
    setClaimType(emp.claimType || 'OT');
    setShiftStartTime(emp.shiftStartTime || '08:00');
    setShiftEndTime(emp.shiftEndTime || '16:45');
    setRoleId(emp.roleId || '');
    setIsRatesLocked(Boolean(emp.isRatesLocked));
    setHourlyRate(effLocked ? resolved.hourlyRate : '');
    setDaysPay(effLocked ? resolved.daysPay : '');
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
        !editingEmployee ||
        (editingEmployee.roleId ? editingEmployee.roleId !== found.id : editingEmployee.designation !== found.name);
      setRoleId(found.id);
      // Keep designation pure so PDFs never print the bracket variant label.
      setDesignation(found.name);
      const nextClaimType: ClaimType = found.claimType || claimType;
      setClaimType(nextClaimType);
      if (found.department) {
        setDepartment(found.department);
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

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('Please enter the employee full name.');
      return;
    }
    const cleanPf = formatPfNumber(employeeNumber.trim());
    if (cleanPf) {
      const isDuplicate = employees.some(
        emp => emp.id !== editingEmployee?.id && (emp.employeeNumber || emp.pfNumber || '').toUpperCase() === cleanPf.toUpperCase()
      );
      if (isDuplicate) {
        setFormError(`Employee / PF Number "${cleanPf}" is already assigned to another profile.`);
        return;
      }
    }
    setIsConfirmSaveModalOpen(true);
  };

  const confirmCommitSaveEmployee = async () => {
    if (isSavingEmployee) return;
    setIsSavingEmployee(true);
    const cleanPf = formatPfNumber(employeeNumber.trim()) || ('PF' + String(Math.floor(100000 + Math.random() * 900000)));
    const isNew = !editingEmployee;

    const saveLockedRates = claimType === 'OT' && isModalEffectiveLocked;
    const jobRoleChanged = Boolean(
      editingEmployee &&
        hasJobRoleChanged(editingEmployee, {
          roleId: roleId || undefined,
          roleName: designation.trim() || undefined,
          designation: designation.trim(),
        })
    );
    const now = new Date();
    const payload: Employee & Record<string, any> = {
      id: editingEmployee?.id || 'emp_' + Date.now(),
      name: name.trim(),
      employeeNumber: cleanPf,
      pfNumber: cleanPf,
      designation: designation.trim(),
      branch: branch.trim(),
      branchCode: branchCode || undefined,
      department: department.trim(),
      roleId: roleId || undefined,
      roleName: designation.trim() || undefined,
      claimType,
      assignedTemplateIds: getAssignedTemplateIdsForClaimType(claimType),
      shiftStartTime: claimType === 'OT' ? (shiftStartTime || '08:00') : undefined,
      shiftEndTime: claimType === 'OT' ? (shiftEndTime || '16:45') : undefined,
      isRatesLocked: claimType === 'OT' ? isRatesLocked : false,
      ...(jobRoleChanged
        ? {
            leaveBalanceResetDate: getLocalDateKey(now),
            leaveBalanceResetAt: now.toISOString(),
          }
        : editingEmployee?.leaveBalanceResetDate
        ? {
            leaveBalanceResetDate: editingEmployee.leaveBalanceResetDate,
            ...(editingEmployee.leaveBalanceResetAt
              ? { leaveBalanceResetAt: editingEmployee.leaveBalanceResetAt }
              : {}),
          }
        : {}),
      ...(saveLockedRates
        ? {
            hourlyRate: Number(hourlyRate) || 0,
            daysPay: Number(daysPay) || 0,
            hourlyRateNonWorkingDays: 0,
          }
        : {}),
      createdAt: editingEmployee?.createdAt || now.toISOString(),
      role: editingEmployee?.role || 'user',
      ...(isNew ? {
        initialPassword: cleanPf,
        passwordHash: cleanPf,
        mustChangePassword: true,
        isFirstLogin: true,
        passwordMatchesPf: true,
      } : {}),
    };

    saveEmployee(payload);
    // Also update in list
    setEmployees(prev => {
      const idx = prev.findIndex(p => p.id === payload.id);
      if (idx >= 0) {
        const c = [...prev];
        c[idx] = payload;
        return c;
      }
      return [payload, ...prev];
    });

    try {
      await setDoc(doc(db, 'users', payload.id), sanitizeFirestoreData(payload), { merge: true });
      if (cleanPf) {
        await setDoc(doc(db, 'pfDirectory', cleanPf), {
          pfNumber: cleanPf,
          name: payload.name,
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }
    } catch {}

    recordAuditLog({
      action: editingEmployee ? 'USER_UPDATE' : 'USER_CREATE',
      actionLabel: editingEmployee ? 'Updated Employee Profile & Shift Times' : 'Created New Employee Profile',
      targetType: 'user',
      targetId: payload.id,
      targetDescription: `${payload.name} (${payload.employeeNumber})`,
      beforeState: editingEmployee || undefined,
      afterState: payload,
      details: {
        branch: payload.branch,
        department: payload.department,
        designation: payload.designation,
        shift: `${shiftStartTime} - ${shiftEndTime}`,
      },
    });

    setIsSavingEmployee(false);
    setIsConfirmSaveModalOpen(false);
    setIsModalOpen(false);
  };

  const confirmDeleteEmployee = async () => {
    if (!employeeToDelete || isDeletingEmployee) return;
    setIsDeletingEmployee(true);
    try {
      const cleanPf = formatPfNumber(employeeToDelete.employeeNumber || employeeToDelete.pfNumber || '');

      // 1. Permanently delete from Firestore collections
      await deleteDoc(doc(db, 'users', employeeToDelete.id));
      try {
        await deleteDoc(doc(db, 'employees', employeeToDelete.id));
      } catch {}
      try {
        await deleteDoc(doc(db, 'admins', employeeToDelete.id));
      } catch {}
      if (cleanPf) {
        try {
          await deleteDoc(doc(db, 'pfDirectory', cleanPf));
        } catch {}
      }

      // 2. Purge from local caches to prevent ghost re-appearance
      deleteEmployee(employeeToDelete.id);
      deleteStoredAccount(employeeToDelete.id);
      if (employeeToDelete.email) deleteStoredAccount(employeeToDelete.email);
      if (cleanPf) deleteStoredAccount(cleanPf);

      setEmployees(prev => prev.filter(e => e.id !== employeeToDelete.id));

      recordAuditLog({
        action: 'USER_DELETE',
        actionLabel: 'Deleted Employee Profile',
        targetType: 'user',
        targetId: employeeToDelete.id,
        targetDescription: `${employeeToDelete.name} (${employeeToDelete.employeeNumber})`,
        beforeState: employeeToDelete,
      });

      if (settings.defaultEmployeeId === employeeToDelete.id) {
        const newSettings = { ...settings, defaultEmployeeId: undefined };
        saveSettings(newSettings);
        setSettings(newSettings);
      }
    } catch (err) {
      console.error('Failed to permanently delete employee', err);
    } finally {
      setIsDeletingEmployee(false);
      setEmployeeToDelete(null);
    }
  };

  const handleSetDefault = (id: string) => {
    const newSettings = { ...settings, defaultEmployeeId: id };
    saveSettings(newSettings);
    setSettings(newSettings);
  };

  // Branch isolation rule:
  // "In employees, separate users and admins in their profile, but users can't view others not assigned their branch. Users only can view users and admins in they assigned branch."
  const userAssignedBranch = userProfile?.branch?.trim() || '';

  const branchScopedEmployees = employees.filter(emp => {
    if (isAdmin) return true; // Admins can view all branches
    if (!userAssignedBranch) return true;
    return emp.branch.trim().toLowerCase() === userAssignedBranch.toLowerCase();
  });

  // Filtered employees
  const filtered = branchScopedEmployees.filter(emp => {
    const q = searchQuery.toLowerCase();
    const displayDesig = formatUserDesignationDisplay(emp, roleRates, '').toLowerCase();
    const matchesSearch =
      emp.name.toLowerCase().includes(q) ||
      emp.employeeNumber.toLowerCase().includes(q) ||
      emp.department.toLowerCase().includes(q) ||
      emp.designation.toLowerCase().includes(q) ||
      displayDesig.includes(q);

    const matchesRoleType =
      activeTabFilter === 'ALL'
        ? true
        : activeTabFilter === 'admins'
        ? (emp.role === 'admin' || emp.role === 'super_admin')
        : (emp.role !== 'admin' && emp.role !== 'super_admin');

    const matchesBranch = branchFilter === 'ALL' || emp.branch === branchFilter;
    const filteredRole = roleFilter !== 'ALL' ? roleRates.find(r => r.id === roleFilter) : undefined;
    const matchesRoleRate =
      roleFilter === 'ALL' ||
      emp.roleId === roleFilter ||
      (!emp.roleId && filteredRole
        ? Boolean(emp.designation && emp.designation.trim().toLowerCase() === filteredRole.name.trim().toLowerCase())
        : Boolean(emp.designation && emp.designation.toLowerCase().includes(roleFilter.toLowerCase())));

    return matchesSearch && matchesRoleType && matchesBranch && matchesRoleRate;
  });

  const adminCount = branchScopedEmployees.filter(e => e.role === 'admin' || e.role === 'super_admin').length;
  const standardUserCount = branchScopedEmployees.filter(e => e.role !== 'admin' && e.role !== 'super_admin').length;

  return (
    <div className="space-y-6 pb-16">
      {/* Header Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                Employee Profiles
              </h1>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                {branchScopedEmployees.length} Visible
              </span>
              {!isAdmin && userAssignedBranch && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                  Branch: {userAssignedBranch}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-1">
              {isAdmin
                ? 'Full enterprise directory: Manage employees and system administrators with branch, department, and designation assignments.'
                : `Showing verified employees and administrators assigned to your branch (${userAssignedBranch || 'Head Office'}).`}
            </p>
          </div>

          {isAdmin && (
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-dark:hover:bg-neutral-200 hc-amber:bg-amber-400 hc-amber:text-black hc-amber:hover:bg-amber-300 hc-light:bg-black hc-light:text-white text-xs font-semibold shadow-xs transition shrink-0 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add New Profile</span>
            </button>
          )}
        </div>

        {/* User vs Admin Profile Separation Tabs */}
        {/* One-line Filter Button + Search Bar */}
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 hc-dark:border-neutral-800 hc-amber:border-amber-400/40 hc-light:border-black/20 flex items-center gap-2">
          <FilterPopoverButton
            title="Employee Filters"
            subtitle="Filter by account type, branch, or designation"
            activeCount={
              (activeTabFilter !== 'ALL' ? 1 : 0) +
              (isAdmin && branchFilter !== 'ALL' ? 1 : 0) +
              (roleFilter !== 'ALL' ? 1 : 0)
            }
            onReset={() => {
              setActiveTabFilter('ALL');
              setBranchFilter('ALL');
              setRoleFilter('ALL');
            }}
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Account Type
              </label>
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTabFilter('ALL')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    activeTabFilter === 'ALL'
                      ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500 text-indigo-800 dark:text-indigo-200'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Users className="w-3.5 h-3.5" />
                    All Profiles
                  </span>
                  <span className="font-mono tabular-nums text-[11px]">{branchScopedEmployees.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTabFilter('users')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    activeTabFilter === 'users'
                      ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500 text-indigo-800 dark:text-indigo-200'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Standard Users
                  </span>
                  <span className="font-mono tabular-nums text-[11px]">{standardUserCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTabFilter('admins')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    activeTabFilter === 'admins'
                      ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-400 dark:border-indigo-500 text-indigo-800 dark:text-indigo-200'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    Administrators
                  </span>
                  <span className="font-mono tabular-nums text-[11px]">{adminCount}</span>
                </button>
              </div>
            </div>

            {isAdmin && (
              <ModernSelect
                label="Branch"
                modalTitle="Filter by Branch"
                icon={<Building2 className="w-4 h-4" />}
                value={branchFilter}
                onChange={setBranchFilter}
                searchable
                searchPlaceholder="Search branch name or code..."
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
            )}

            <ModernSelect
              label="Role / Designation"
              modalTitle="Filter by Role"
              icon={<Briefcase className="w-4 h-4" />}
              value={roleFilter}
              onChange={setRoleFilter}
              searchable
              searchPlaceholder="Search designation..."
              options={[
                { value: 'ALL', label: 'All Roles' },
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
              placeholder="Search name, PF number, designation, dept..."
              className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 bg-white dark:bg-slate-950 pl-9 pr-8 text-xs sm:text-sm text-slate-800 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition"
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

      {/* Employees Grid */}
      {loading ? (
        <CardGridSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map(emp => {
          const isDefault = settings.defaultEmployeeId === emp.id;
          const isUserSuperAdmin = emp.role === 'super_admin';
          const isUserAdmin = emp.role === 'admin' || isUserSuperAdmin;
          return (
            <div
              key={emp.id}
              className={`relative rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border transition hover:shadow-md ${
                isDefault
                  ? 'border-indigo-500 ring-1 ring-indigo-500/20 hc-dark:border-white hc-amber:border-amber-400'
                  : isUserAdmin
                  ? 'border-purple-200 dark:border-purple-800/70 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black'
                  : 'border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black'
              }`}
            >
              <div className="flex items-start gap-3">
                {emp.photoURL ? (
                  <img
                    src={emp.photoURL}
                    alt={emp.name}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 shrink-0 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shadow-2xs"
                  />
                ) : (
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold text-sm ${
                      isUserAdmin
                        ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border hc-dark:border-white hc-amber:bg-amber-950/60 hc-amber:text-amber-300 hc-amber:border hc-amber:border-amber-400'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border hc-dark:border-white hc-amber:bg-neutral-900 hc-amber:text-amber-200 hc-amber:border hc-amber:border-amber-400'
                    }`}
                  >
                    {emp.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-sm truncate min-w-0 flex-1">{emp.name}</h3>
                    {isDefault && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold border border-indigo-200 dark:border-indigo-800 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shrink-0">
                        <Star className="w-3 h-3 fill-indigo-600 dark:fill-indigo-400 hc-dark:fill-black hc-amber:fill-black" />
                        <span>Default Profile</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-0.5">
                    <Hash className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300">{emp.employeeNumber}</span>
                    <span
                      className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ml-0.5 ${
                        isUserAdmin
                          ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400'
                          : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400'
                      }`}
                    >
                      {isUserSuperAdmin ? 'Super Admin' : isUserAdmin ? 'Admin' : 'User'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Details List */}
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-neutral-800 hc-amber:border-amber-400/30 space-y-2 text-xs text-slate-600 dark:text-slate-300 hc-dark:text-neutral-200 hc-amber:text-amber-100/90">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate font-medium">{formatUserDesignationDisplay(emp, roleRates, 'Staff')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{emp.department}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="min-w-0 break-words">
                    Branch: <strong className="text-slate-800 dark:text-white hc-amber:text-amber-100">{emp.branch}</strong>
                  </span>
                  {emp.branchCode && (
                    <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/50 hc-amber:text-amber-300 px-1 rounded shrink-0">
                      #{emp.branchCode}
                    </span>
                  )}
                </div>
                {(emp.claimType || 'OT') === 'OP' ? (
                  <div className="pt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-amber-950/50 hc-amber:text-amber-300 hc-amber:border-amber-400 px-2.5 py-2 rounded-xl">
                    <span>OP • Out of Pocket (Form 10610)</span>
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 hc-dark:text-neutral-300">Separate Rules</span>
                  </div>
                ) : (() => {
                  const mRole = findMatchedRole(emp.roleId, emp.designation);
                  const empLocked = Boolean(emp.isRatesLocked || mRole?.isRatesLocked);
                  const resolved = empLocked ? resolveLockedRatesForEmp(emp, mRole) : null;
                  return (
                    <>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 px-2 py-0.5 rounded-md">
                          <Clock className="w-3 h-3 text-sky-600 dark:text-sky-400 hc-dark:text-white hc-amber:text-amber-300 shrink-0" />
                          Shift: {emp.shiftStartTime || '08:00'} - {emp.shiftEndTime || '16:45'}
                        </span>
                        <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400 px-2 py-0.5 rounded-md">
                          OT • Form 10756
                        </span>
                      </div>
                      {resolved && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/40 hc-amber:border-amber-400 text-[10px]">
                          <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300 hc-dark:text-white">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>Locked Rates</span>
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums">
                            HR: Rs.{resolved.hourlyRate.toFixed(0)} &bull; DP: Rs.{resolved.daysPay.toFixed(0)}
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Card Actions */}
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-neutral-800 hc-amber:border-amber-400/30 flex flex-wrap items-center justify-between gap-2">
                {!isDefault ? (
                  <button
                    onClick={() => handleSetDefault(emp.id)}
                    className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300 transition cursor-pointer"
                  >
                    Set as Default
                  </button>
                ) : (
                  <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-300 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Auto-selected on new claim</span>
                  </span>
                )}

                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditModal(emp)}
                      className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-50 dark:hover:bg-slate-800 hc-dark:text-white hc-dark:hover:bg-neutral-800 hc-amber:text-amber-300 hc-amber:hover:bg-amber-950/50 rounded-lg transition cursor-pointer"
                      title="Edit profile"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setEmployeeToDelete(emp)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hc-dark:text-white hc-amber:text-amber-300 rounded-lg transition cursor-pointer"
                      title="Delete profile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {filtered.length === 0 && !loading && (
        <div className="p-12 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
          <Users className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No employee profiles found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-1">
            {searchQuery
              ? 'Try a different search term.'
              : !isAdmin
              ? `No other staff registered under branch "${userAssignedBranch}".`
              : 'Add your first employee to get started.'}
          </p>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-md modal-panel-safe max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 className="pr-8 text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">
              {editingEmployee ? 'Edit Employee Profile' : 'Add New Employee'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-0.5">
              Configured with branch network and corporate designation
            </p>

            <form onSubmit={handleSave} className="mt-5 space-y-3.5 text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => {
                    setName(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. Dasun Ramasingha"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                  PF Number (Staff ID)
                </label>
                <input
                  type="text"
                  value={employeeNumber}
                  onChange={e => {
                    setEmployeeNumber(e.target.value.toUpperCase());
                    if (formError) setFormError(null);
                  }}
                  placeholder="e.g. PF123456"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-mono focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Branch Selector (A to Z with code) */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                  Branch Network <span className="text-rose-500">*</span>
                </label>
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
              </div>

              {/* Designation Dropdown (Sorted A to Z, no payment rates displayed) */}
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
                  Designation from database. Department and claim policy load automatically.
                </span>
              </div>

              {/* Department Dropdown (Auto-loaded with designation) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                    Department <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">Auto-loaded with designation</span>
                </div>
                <ModernSelect
                  size="sm"
                  modalTitle="Select Department"
                  ariaLabel="Department"
                  placeholder="Select department..."
                  icon={<Building2 className="w-4 h-4" />}
                  searchable
                  searchPlaceholder="Search department..."
                  value={department}
                  onChange={setDepartment}
                  options={[
                    ...departments.map(d => ({ value: d.name, label: d.name })),
                    ...(!departments.some(d => d.name === department) && department
                      ? [{ value: department, label: department }]
                      : []),
                  ]}
                />
                <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">
                  Assigned department. Loads automatically when designation is selected.
                </span>
              </div>

              {/* Claim Type Assignment (Automatically assigns official template; never shows manual template picker) */}
              <div className="p-3 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/30 hc-amber:border-amber-400 rounded-2xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <label className="block font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                    Assigned Claim Type <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-300">
                    {getClaimTypeFormMeta(claimType).templateName}
                  </span>
                </div>
                <ModernSelect
                  size="sm"
                  modalTitle="Assigned Claim Type"
                  ariaLabel="Assigned Claim Type"
                  icon={<Banknote className="w-4 h-4" />}
                  searchable={false}
                  value={claimType}
                  onChange={val => setClaimType(val as ClaimType)}
                  options={[
                    { value: 'OT', label: 'OT — Overtime Claim', code: 'Form 10756' },
                    { value: 'OP', label: 'OP — Out of Pocket Allowance', code: 'Form 10610' },
                  ]}
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300">
                  Selecting {claimType} automatically binds {getClaimTypeFormMeta(claimType).templateName} with isolated rules.
                </p>
              </div>

              {claimType === 'OT' ? (
                <>
                  {isModalEffectiveLocked && (
                    <div className="p-3 bg-amber-50/75 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/30 hc-amber:border-amber-400 rounded-2xl space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200 hc-dark:text-white text-[11px]">
                        <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                        <span>Fixed Overtime Rates (Locked)</span>
                      </div>
                      <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                            Hourly Rate (Rs.)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            readOnly={isModalRoleLocked}
                            disabled={isModalRoleLocked}
                            value={hourlyRate}
                            onChange={e => setHourlyRate(e.target.value === '' ? '' : parseFloat(e.target.value))}
                            className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 disabled:bg-amber-100/60 dark:disabled:bg-slate-800/60 px-2.5 py-1.5 font-mono font-bold text-xs text-slate-800 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                            Days Pay (Rs.)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            readOnly={isModalRoleLocked}
                            disabled={isModalRoleLocked}
                            value={daysPay}
                            onChange={e => setDaysPay(e.target.value === '' ? '' : parseFloat(e.target.value))}
                            className="w-full rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 disabled:bg-amber-100/60 dark:disabled:bg-slate-800/60 px-2.5 py-1.5 font-mono font-bold text-xs text-slate-800 dark:text-white"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-amber-800/90 dark:text-amber-300/80">
                        {isModalRoleLocked
                          ? `Controlled by locked role "${modalSelectedRole?.name}". Users cannot edit rates manually.`
                          : 'Locked rates are read-only for this employee in New Claim.'}
                      </p>
                    </div>
                  )}

                  {/* Custom Shift Schedule Assignment */}
                  <div className="p-3 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/20 hc-amber:border-amber-400 rounded-2xl space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200 hc-dark:text-white hc-amber:text-amber-200 text-[11px] min-w-0">
                        <Clock className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>Custom Shift Working Hours (Start &amp; End Time)</span>
                      </div>
                      <span className="font-mono font-bold text-sky-900 dark:text-sky-200 text-xs bg-sky-100 dark:bg-sky-900/50 border border-sky-300 dark:border-sky-700 hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-300 px-2 py-0.5 rounded-md shrink-0">
                        {shiftStartTime} - {shiftEndTime}
                      </span>
                    </div>
                    <p className="text-[10px] text-sky-800/80 dark:text-sky-300/80 hc-dark:text-neutral-300">
                      Duty hours for this employee. Daily overtime calculations apply after shift end time.
                    </p>
                    <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                          Start Time
                        </label>
                        <input
                          type="time"
                          value={shiftStartTime}
                          onChange={e => setShiftStartTime(e.target.value)}
                          className="w-full rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-800 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-sky-900 dark:text-sky-200 mb-1">
                          End Time
                        </label>
                        <input
                          type="time"
                          value={shiftEndTime}
                          onChange={e => setShiftEndTime(e.target.value)}
                          className="w-full rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-800 dark:text-white"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap pt-0.5">
                      <span className="text-[9px] font-semibold text-sky-700 dark:text-sky-300 mr-1">Presets:</span>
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
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition cursor-pointer ${
                              isCurrent
                                ? 'bg-sky-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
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
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl space-y-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                  <div className="font-bold flex items-center gap-1.5">
                    <Banknote className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    <span>Monthly Out of Pocket Allowance (Form 10610)</span>
                  </div>
                  <p className="text-amber-800 dark:text-amber-300/90 leading-relaxed">
                    Form 10756 overtime rates and shift cutoffs are disabled for OP staff. Separate OP rules and calculations apply exclusively to this template.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white font-semibold shadow-xs cursor-pointer"
                >
                  {editingEmployee ? 'Save Changes' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Save Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmSaveModalOpen}
        onClose={() => setIsConfirmSaveModalOpen(false)}
        onConfirm={confirmCommitSaveEmployee}
        title={editingEmployee ? 'Confirm Profile Update' : 'Confirm New Employee'}
        message={`Save particulars for "${name}"?`}
        confirmText="Confirm Save"
        isLoading={isSavingEmployee}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!employeeToDelete}
        onClose={() => setEmployeeToDelete(null)}
        onConfirm={confirmDeleteEmployee}
        title="Delete Employee Profile"
        message={`Are you sure you want to delete profile for "${employeeToDelete?.name}"?`}
        confirmText="Delete"
        variant="danger"
        isLoading={isDeletingEmployee}
      />
    </div>
  );
};


