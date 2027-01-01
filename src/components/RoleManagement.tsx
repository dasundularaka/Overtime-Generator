import React, { useState, useEffect } from 'react';
import {
  Briefcase,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileText,
  Lock,
  Unlock,
  Banknote,
  CalendarOff,
  ShieldAlert,
} from 'lucide-react';
import { RoleRate, ClaimType, LeaveCategory, RoleLeaveOverride } from '../types';
import { getClaimTypeFormMeta } from '../utils/defaultTemplate';
import {
  fetchRoleRatesFromFirestore,
  subscribeToRoleRates,
  saveRoleRate,
  deleteRoleRate,
  toggleRoleRateLock,
  formatRoleDisplayName,
  findDuplicateRolesByName,
  normalizeRoleVariantLabel,
} from '../utils/branchRoleManager';
import { isCarryOverRole, subscribeToLeaveCategories } from '../services/leaveService';
import { useAuth } from '../context/AuthContext';
import { recordAuditLog } from '../utils/auditLogger';
import { ConfirmationModal } from './ConfirmationModal';
import { CardGridSkeleton } from './Skeleton';
import { ModernSelect } from './ModernSelect';

export const RoleManagement: React.FC = () => {
  const { isSuperAdmin } = useAuth();
  const [roles, setRoles] = useState<RoleRate[]>([]);
  const [leaveCategories, setLeaveCategories] = useState<LeaveCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Role Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleRate | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [variantLabel, setVariantLabel] = useState('');
  const [description, setDescription] = useState('');
  const [claimType, setClaimType] = useState<ClaimType>('OT');
  const [isRatesLocked, setIsRatesLocked] = useState<boolean>(false);
  const [hourlyRateWorkingDays, setHourlyRateWorkingDays] = useState<number | ''>(0);
  const [daysPaymentNonWorkingDays, setDaysPaymentNonWorkingDays] = useState<number | ''>(0);
  const [opRate, setOpRate] = useState<number | ''>(0);
  const [isLeaveOverrideEnabled, setIsLeaveOverrideEnabled] = useState<boolean>(false);
  const [noAnnualLeaveReset, setNoAnnualLeaveReset] = useState<boolean>(false);
  const [leaveOverrides, setLeaveOverrides] = useState<Record<string, RoleLeaveOverride>>({});

  // Duplicate role name caution state
  const [duplicateConfirmedKey, setDuplicateConfirmedKey] = useState<string>('');
  const [isDuplicateCautionOpen, setIsDuplicateCautionOpen] = useState(false);
  const variantInputRef = React.useRef<HTMLInputElement>(null);

  // Delete State
  const [roleToDelete, setRoleToDelete] = useState<RoleRate | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isTogglingLock, setIsTogglingLock] = useState<string | null>(null);

  useEffect(() => {
    fetchRoleRatesFromFirestore().then(list => {
      setRoles(list);
      setLoading(false);
    });

    const unsub = subscribeToRoleRates(list => {
      setRoles(list);
      setLoading(false);
    });

    const unsubLeaves = subscribeToLeaveCategories(cats => {
      setLeaveCategories(cats);
    });

    return () => {
      unsub();
      unsubLeaves();
    };
  }, []);

  const buildMergedOverrides = (existing?: Record<string, RoleLeaveOverride>): Record<string, RoleLeaveOverride> => {
    const merged: Record<string, RoleLeaveOverride> = {};
    leaveCategories.forEach(cat => {
      const ov = existing?.[cat.id];
      if (ov) {
        merged[cat.id] = {
          isUnlimited: Boolean(ov.isUnlimited || ov.annualLimit === null),
          annualLimit: ov.isUnlimited ? null : (ov.annualLimit ?? cat.annualLimit ?? 0),
        };
      } else {
        const isUnl = Boolean(cat.isUnlimited || cat.annualLimit === null);
        merged[cat.id] = {
          isUnlimited: isUnl,
          annualLimit: isUnl ? null : (cat.annualLimit ?? 0),
        };
      }
    });
    return merged;
  };

  const openCreateModal = () => {
    setEditingRole(null);
    setName('');
    setVariantLabel('');
    setDescription('');
    setClaimType('OT');
    setIsRatesLocked(false);
    setHourlyRateWorkingDays(0);
    setDaysPaymentNonWorkingDays(0);
    setOpRate(0);
    setIsLeaveOverrideEnabled(false);
    setNoAnnualLeaveReset(false);
    setLeaveOverrides(buildMergedOverrides());
    setDuplicateConfirmedKey('');
    setIsDuplicateCautionOpen(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (r: RoleRate) => {
    setEditingRole(r);
    setName(r.name);
    setVariantLabel(normalizeRoleVariantLabel(r.variantLabel));
    setDescription(r.description || '');
    setClaimType(r.claimType || 'OT');
    setIsRatesLocked(Boolean(r.isRatesLocked));
    setHourlyRateWorkingDays(r.hourlyRateWorkingDays ?? 0);
    setDaysPaymentNonWorkingDays(r.daysPaymentNonWorkingDays ?? 0);
    setOpRate(r.opRate ?? 0);
    setIsLeaveOverrideEnabled(Boolean(r.isLeaveOverrideEnabled));
    setNoAnnualLeaveReset(isCarryOverRole(r));
    setLeaveOverrides(buildMergedOverrides(r.leaveOverrides));
    setDuplicateConfirmedKey((r.name || '').trim().toLowerCase());
    setIsDuplicateCautionOpen(false);
    setFormError(null);
    setIsModalOpen(true);
  };

  // 1-Click Fast Lock/Unlock from Role Card
  const handleToggleRoleLock = async (r: RoleRate) => {
    if (isTogglingLock === r.id) return;
    setIsTogglingLock(r.id);
    const nextLockState = !r.isRatesLocked;
    try {
      // Optimistically update roles list so UI responds instantly
      setRoles(prev => prev.map(item => (item.id === r.id ? { ...item, isRatesLocked: nextLockState } : item)));
      await toggleRoleRateLock(r.id, nextLockState);
      const displayLabel = formatRoleDisplayName(r);
      await recordAuditLog({
        action: 'ROLE_RATE_LOCK_TOGGLE',
        actionLabel: nextLockState ? 'Locked Role Overtime Rates' : 'Unlocked Role Overtime Rates',
        targetType: 'role',
        targetId: r.id,
        targetDescription: `${displayLabel} (${nextLockState ? 'Locked' : 'Unlocked'})`,
        beforeState: {
          isRatesLocked: r.isRatesLocked,
        },
        afterState: {
          isRatesLocked: nextLockState,
        },
        details: { isRatesLocked: nextLockState },
      });
      setActionSuccess(
        `Role "${displayLabel}" policy is now ${
          nextLockState
            ? "LOCKED (Day's Pay only on non-working days incl. Saturdays)"
            : 'UNLOCKED (Users can claim OT hours on non-working days)'
        }.`
      );
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      console.error('Toggle role lock error', err);
      // Revert optimistic update
      setRoles(prev => prev.map(item => (item.id === r.id ? { ...item, isRatesLocked: r.isRatesLocked } : item)));
      setFormError('Failed to toggle role lock: ' + err.message);
    } finally {
      setIsTogglingLock(null);
    }
  };

  const matchingExistingRoles = findDuplicateRolesByName(name, roles, editingRole?.id);
  const hasDuplicateRoleName = matchingExistingRoles.length > 0;
  const cleanVariantPreview = normalizeRoleVariantLabel(variantLabel);

  const commitSaveRole = async (bypassDuplicatePrompt: boolean = false) => {
    if (isSaving) return;
    setFormError(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Please enter a role title / designation.');
      return;
    }

    const cleanNameKey = cleanName.toLowerCase();
    const cleanVariant = normalizeRoleVariantLabel(variantLabel);
    const duplicates = findDuplicateRolesByName(cleanName, roles, editingRole?.id);

    if (duplicates.length > 0) {
      const confirmed = bypassDuplicatePrompt || duplicateConfirmedKey === cleanNameKey;
      if (!confirmed) {
        setIsDuplicateCautionOpen(true);
        return;
      }

      if (!cleanVariant) {
        setFormError(
          `Another "${cleanName}" role already exists. Please enter a short identifier label (e.g. First Year) so this role appears as "${cleanName} (First Year)". It will not be printed on PDFs.`
        );
        setTimeout(() => variantInputRef.current?.focus(), 60);
        return;
      }

      const exactDuplicateVariant = duplicates.some(
        r => normalizeRoleVariantLabel(r.variantLabel).toLowerCase() === cleanVariant.toLowerCase()
      );
      if (exactDuplicateVariant) {
        setFormError(
          `A role named "${cleanName} (${cleanVariant})" already exists. Please choose a different identifier label.`
        );
        setTimeout(() => variantInputRef.current?.focus(), 60);
        return;
      }
    }

    if (claimType === 'OT' && isRatesLocked) {
      if (
        hourlyRateWorkingDays === '' ||
        isNaN(Number(hourlyRateWorkingDays)) ||
        Number(hourlyRateWorkingDays) < 0 ||
        daysPaymentNonWorkingDays === '' ||
        isNaN(Number(daysPaymentNonWorkingDays)) ||
        Number(daysPaymentNonWorkingDays) < 0
      ) {
        setFormError('Please enter valid fixed Hourly Rate and Days Pay values for a locked role.');
        return;
      }
    }

    if (claimType === 'OP' && isSuperAdmin) {
      if (opRate !== '' && (isNaN(Number(opRate)) || Number(opRate) < 0)) {
        setFormError('Please enter a valid OP hourly rate (Rs. 0 or greater).');
        return;
      }
    }

    let effectiveLeaveOverrideEnabled = Boolean(editingRole?.isLeaveOverrideEnabled);
    let effectiveLeaveOverrides = editingRole?.leaveOverrides;
    let effectiveNoAnnualLeaveReset =
      editingRole?.noAnnualLeaveReset !== undefined
        ? Boolean(editingRole.noAnnualLeaveReset)
        : isCarryOverRole(null, cleanName);

    if (isSuperAdmin) {
      effectiveLeaveOverrideEnabled = isLeaveOverrideEnabled;
      effectiveNoAnnualLeaveReset = noAnnualLeaveReset;
      if (isLeaveOverrideEnabled) {
        const cleanedOverrides: Record<string, RoleLeaveOverride> = {};
        leaveCategories.forEach(cat => {
          const entry = leaveOverrides[cat.id];
          if (entry) {
            const isUnl = Boolean(entry.isUnlimited || entry.annualLimit === null);
            cleanedOverrides[cat.id] = {
              isUnlimited: isUnl,
              annualLimit: isUnl
                ? null
                : Math.round(Math.max(0, Number(entry.annualLimit) || 0) * 100) / 100,
            };
          } else {
            const isUnl = Boolean(cat.isUnlimited || cat.annualLimit === null);
            cleanedOverrides[cat.id] = {
              isUnlimited: isUnl,
              annualLimit: isUnl ? null : (cat.annualLimit ?? 0),
            };
          }
        });
        effectiveLeaveOverrides = cleanedOverrides;
      }
    }

    setIsSaving(true);
    try {
      const payload: RoleRate = {
        id: editingRole?.id || `role_${Date.now()}`,
        name: cleanName,
        variantLabel: cleanVariant || undefined,
        description: description.trim() || undefined,
        claimType: claimType,
        hourlyRateWorkingDays:
          claimType === 'OT' && isRatesLocked
            ? Number(hourlyRateWorkingDays) || 0
            : (editingRole?.hourlyRateWorkingDays ?? 0),
        daysPaymentNonWorkingDays:
          claimType === 'OT' && isRatesLocked
            ? Number(daysPaymentNonWorkingDays) || 0
            : (editingRole?.daysPaymentNonWorkingDays ?? 0),
        hourlyRateNonWorkingDays:
          claimType === 'OT' && isRatesLocked
            ? 0
            : (editingRole?.hourlyRateNonWorkingDays ?? 0),
        opRate:
          claimType === 'OP'
            ? isSuperAdmin
              ? Math.round(Math.max(0, Number(opRate) || 0) * 100) / 100
              : (editingRole?.opRate ?? 0)
            : (editingRole?.opRate ?? 0),
        ...(editingRole?.specialHourlyRate !== undefined ? { specialHourlyRate: editingRole.specialHourlyRate } : {}),
        isRatesLocked: claimType === 'OT' ? isRatesLocked : false,
        isLeaveOverrideEnabled: effectiveLeaveOverrideEnabled,
        noAnnualLeaveReset: effectiveNoAnnualLeaveReset,
        ...(effectiveLeaveOverrides ? { leaveOverrides: effectiveLeaveOverrides } : {}),
        createdAt: editingRole?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveRoleRate(payload);
      const displayLabel = formatRoleDisplayName(payload);

      await recordAuditLog({
        action: editingRole ? 'ROLE_UPDATE' : 'ROLE_CREATE',
        actionLabel: editingRole ? 'Updated Role Policy' : 'Created New Staff Role',
        targetType: 'role',
        targetId: payload.id,
        targetDescription: displayLabel,
        beforeState: editingRole || undefined,
        afterState: payload,
        details: {
          claimType: payload.claimType,
          isRatesLocked: payload.isRatesLocked,
          ...(payload.variantLabel ? { variantLabel: payload.variantLabel } : {}),
        },
      });

      setActionSuccess(`Role "${displayLabel}" saved successfully!`);
      setTimeout(() => setActionSuccess(null), 4000);
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Save role error', err);
      setFormError(err.message || 'Failed to save role.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await commitSaveRole(false);
  };

  const handleConfirmDuplicateRole = async () => {
    const cleanNameKey = name.trim().toLowerCase();
    setDuplicateConfirmedKey(cleanNameKey);
    setIsDuplicateCautionOpen(false);
    if (normalizeRoleVariantLabel(variantLabel)) {
      await commitSaveRole(true);
    } else {
      setFormError(
        `Add a short identifier label below (e.g. First Year) so this role is shown as "${name.trim()} (First Year)". It will not be printed on PDFs.`
      );
      setTimeout(() => variantInputRef.current?.focus(), 60);
    }
  };

  const confirmDeleteRole = async () => {
    if (!roleToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      const displayLabel = formatRoleDisplayName(roleToDelete);
      await deleteRoleRate(roleToDelete.id);

      await recordAuditLog({
        action: 'ROLE_DELETE',
        actionLabel: 'Deleted Staff Role Designation',
        targetType: 'role',
        targetId: roleToDelete.id,
        targetDescription: displayLabel,
        beforeState: roleToDelete,
      });

      setActionSuccess(`Role "${displayLabel}" deleted successfully.`);
      setTimeout(() => setActionSuccess(null), 4000);
      setRoleToDelete(null);
    } catch (err: any) {
      console.error('Delete role error', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredRoles = roles.filter(r => {
    const q = searchQuery.toLowerCase();
    const displayLabel = formatRoleDisplayName(r).toLowerCase();
    return (
      r.name.toLowerCase().includes(q) ||
      displayLabel.includes(q) ||
      (r.variantLabel && r.variantLabel.toLowerCase().includes(q)) ||
      (r.description && r.description.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Header Banner */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="p-2 bg-purple-50 dark:bg-purple-950/60 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-purple-700 dark:text-purple-300 hc-amber:text-amber-300 rounded-xl border border-transparent hc-dark:border-white/30 hc-amber:border-amber-400/50">
                <Briefcase className="w-5 h-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                Corporate Roles &amp; Claim Policies
              </h1>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                Admin Exclusive
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-1">
              Manage corporate roles, claim types (OT/OP), and non-working day policies. Locked designations can only claim Day&apos;s Pay (no OT hours) on non-working days including Saturdays.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Add New Role Button */}
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Role</span>
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="mt-5 relative">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500 hc-amber:text-amber-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search roles by designation or description..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black py-2 pl-10 pr-4 text-xs text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
          />
        </div>
      </div>

      {actionSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 text-xs text-emerald-800 dark:text-emerald-200 hc-dark:text-white hc-amber:text-amber-200 flex items-center gap-2 animate-scale-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300 shrink-0" />
          <span className="font-semibold">{actionSuccess}</span>
        </div>
      )}

      {/* Role Cards Grid */}
      {loading ? (
        <CardGridSkeleton count={6} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredRoles.map(role => (
          <div
            key={role.id}
            className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs hover:shadow-md transition flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 dark:bg-purple-950/60 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-purple-700 dark:text-purple-300 hc-amber:text-amber-300 font-bold border border-transparent hc-dark:border-white/30 hc-amber:border-amber-400/40">
                    <Briefcase className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-sm break-words">
                      {formatRoleDisplayName(role)}
                    </h3>
                    {role.variantLabel && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                        PDF prints as: <span className="font-semibold text-slate-700 dark:text-slate-200">{role.name}</span>
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-bold text-[10px] border ${
                          role.claimType === 'OP'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                            : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                        }`}
                      >
                        <FileText className="w-3 h-3" />
                        <span>{role.claimType || 'OT'}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openEditModal(role)}
                    className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-purple-600 dark:hover:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/50 rounded-lg transition cursor-pointer"
                    title="Edit Role & Policy"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setRoleToDelete(role)}
                    className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                    title="Delete Role"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {role.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-3 line-clamp-2 leading-relaxed">
                  {role.description}
                </p>
              )}

              {role.claimType === 'OP' ? (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30">
                  <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-200 dark:border-amber-800 hc-dark:border-white hc-amber:border-amber-400 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                      <span className="inline-flex items-center gap-1">
                        <Banknote className="w-3.5 h-3.5 shrink-0" />
                        <span>Out of Pocket (Form 10610)</span>
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white">
                        No Day&apos;s Pay
                      </span>
                    </div>
                    <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 hc-dark:bg-black border border-amber-200/80 dark:border-amber-800/70 hc-dark:border-white/50 px-2.5 py-1.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Weekday OP (1&times;)</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums">
                          {Number(role.opRate || 0) > 0
                            ? `Rs. ${Number(role.opRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/h`
                            : 'Not set'}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 hc-dark:bg-black border border-amber-200/80 dark:border-amber-800/70 hc-dark:border-white/50 px-2.5 py-1.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Wknd / Hol (1.5&times;)</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums">
                          {Number(role.opRate || 0) > 0
                            ? `Rs. ${(Number(role.opRate || 0) * 1.5).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/h`
                            : 'Not set'}
                        </span>
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-800/90 dark:text-amber-200/80 hc-dark:text-neutral-300 leading-relaxed">
                      +1h after assigned shift end &bull; 15-min steps &bull; No limit (weekday &gt;2h needs Manager approval; wknd/hol excluded).
                    </p>
                  </div>
                </div>
              ) : role.isRatesLocked ? (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30">
                  <div className="p-3 rounded-xl bg-amber-50/75 dark:bg-amber-950/35 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 hc-dark:border-white hc-amber:border-amber-400 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>Fixed Overtime Rates (Locked)</span>
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white">
                        Form 10756
                      </span>
                    </div>
                    <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 hc-dark:bg-black border border-amber-200/80 dark:border-amber-800/70 hc-dark:border-white/50 px-2.5 py-1.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Hourly Rate</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums">
                          Rs. {Number(role.hourlyRateWorkingDays || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 hc-dark:bg-black border border-amber-200/80 dark:border-amber-800/70 hc-dark:border-white/50 px-2.5 py-1.5">
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">Days Pay</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 tabular-nums">
                          Rs. {Number(role.daysPaymentNonWorkingDays || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-800/90 dark:text-amber-200/80 hc-dark:text-neutral-300 leading-snug">
                      Users in this role cannot modify rates manually and claim Day&apos;s Pay only on non-working days.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30">
                  <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 border border-blue-100 dark:border-blue-800/80 hc-dark:border-white/60 hc-amber:border-amber-400/60 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold text-blue-900 dark:text-blue-200 hc-dark:text-white hc-amber:text-amber-200">
                      <span>Overtime Claim (Form 10756)</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white">
                        User-Entered Rates
                      </span>
                    </div>
                    <p className="text-[11px] text-blue-800/85 dark:text-blue-200/75 hc-dark:text-neutral-300 leading-relaxed">
                      Staff enter their Hourly Rate and Days Pay directly when preparing a new claim.
                    </p>
                  </div>
                </div>
              )}

              {/* Leave Policy Summary Indicator */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 hc-dark:bg-neutral-900 hc-amber:bg-black border border-slate-200/80 dark:border-slate-700/80 hc-dark:border-white/40 hc-amber:border-amber-400/50 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hc-dark:text-neutral-200 hc-amber:text-amber-200/80 font-medium">
                  <CalendarOff className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 hc-amber:text-amber-300 shrink-0" />
                  <span>Leave Policy</span>
                </span>
                <span className={`font-bold ${
                  role.isLeaveOverrideEnabled || isCarryOverRole(role)
                    ? 'text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-200'
                    : 'text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/70'
                }`}>
                  {[
                    role.isLeaveOverrideEnabled ? 'Custom Quotas' : 'Standard Quotas',
                    isCarryOverRole(role) ? 'No Jan 1 Reset' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            </div>

            {role.claimType !== 'OP' ? (
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {role.isRatesLocked ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[11px] font-bold border border-amber-200 dark:border-amber-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                      <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 hc-amber:text-amber-300 shrink-0" />
                      <span>Day&apos;s Pay Only (Locked)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-[11px] font-bold border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                      <Unlock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300 shrink-0" />
                      <span>Standard OT (Unlocked)</span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleRoleLock(role)}
                  disabled={isTogglingLock === role.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border shadow-2xs shrink-0 ${
                    role.isRatesLocked
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 hc-dark:bg-white hc-dark:text-black hc-dark:border-white hc-amber:bg-amber-400 hc-amber:text-black hc-amber:border-amber-400'
                      : 'bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                  }`}
                  title={
                    role.isRatesLocked
                      ? 'Unlock Policy: permit users with this role to claim OT hours on non-working days'
                      : "Lock Policy: restrict non-working days (incl. Saturdays) to Day's Pay only (no OT hours)"
                  }
                >
                  {role.isRatesLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Unlock</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Lock</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
                <span>Auto-Template: Form 10610 (OP)</span>
                <span>OP Rules Separate</span>
              </div>
            )}
          </div>
        ))}
      </div>
      )}

      {filteredRoles.length === 0 && !loading && (
        <div className="p-12 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs">
          <Briefcase className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No roles found</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            {searchQuery
              ? 'Try adjusting your search query.'
              : 'Add corporate roles to define claim types and policies for employees.'}
          </p>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Role</span>
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* ADD / EDIT ROLE MODAL */}
      {/* ======================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 animate-fade-in backdrop-blur-xs">
          <div className="relative w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black modal-panel-safe max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-purple-700 dark:text-purple-300 hc-amber:text-amber-300 shrink-0">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black break-words">
                    {editingRole ? 'Edit Corporate Role' : 'Add New Corporate Role'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/70">Designation title, claim type &amp; lock policy</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 space-y-3.5 text-xs">
              {/* Role Title / Designation Input */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                  Role Title / Designation <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => {
                    const nextVal = e.target.value;
                    setName(nextVal);
                    if (nextVal.trim().toLowerCase() !== duplicateConfirmedKey) {
                      setDuplicateConfirmedKey('');
                    }
                  }}
                  placeholder="e.g. Trainee Staff Assistant, Senior Technical Officer"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white font-bold focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                />
                <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 block">
                  This exact role title is printed on official OT/OP PDF sheets.
                </span>

                {hasDuplicateRoleName && (
                  <div className="mt-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-bold">
                        &ldquo;{name.trim()}&rdquo; already exists ({matchingExistingRoles.map(r => formatRoleDisplayName(r)).join(', ')}).
                      </p>
                      <p className="text-[10px] text-amber-800/90 dark:text-amber-200/80 mt-0.5">
                        You can still create a new role with this name (e.g., for different assigned leaves). Add a short identifier label below so it shows in brackets across the system — it will not be printed on PDFs.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Identifier Label (shown in brackets in UI, never printed on PDF) */}
              <div
                className={`rounded-xl transition ${
                  hasDuplicateRoleName
                    ? 'p-3 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700'
                    : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                    Identifier Label (in brackets)
                    {hasDuplicateRoleName && <span className="text-rose-500 ml-0.5">*</span>}
                  </label>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Never printed on PDF
                  </span>
                </div>
                <input
                  ref={variantInputRef}
                  type="text"
                  maxLength={80}
                  value={variantLabel}
                  onChange={e => setVariantLabel(e.target.value)}
                  placeholder="e.g. First Year, Second Year, Permanent"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white font-semibold focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                  <span>
                    {name.trim() && cleanVariantPreview ? (
                      <>
                        Shown in app as:{' '}
                        <strong className="text-purple-700 dark:text-purple-300">
                          {name.trim()} ({cleanVariantPreview})
                        </strong>
                      </>
                    ) : (
                      'Optional unless another role has the same name.'
                    )}
                  </span>
                  {name.trim() && cleanVariantPreview && (
                    <span>PDF prints: {name.trim()}</span>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Description / Responsibilities</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="e.g. Senior technical staff handling systems, network uptime & IT maintenance."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-purple-500 focus:ring-1 focus:ring-purple-500"
                />
              </div>

              {/* Default Claim Type Assignment */}
              <div className="p-3 bg-purple-50/50 dark:bg-purple-950/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-purple-200 dark:border-purple-800 hc-dark:border-white hc-amber:border-amber-400 rounded-2xl space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200">
                    Assigned Claim Type <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] text-purple-700 dark:text-purple-300 hc-amber:text-amber-300 font-semibold">
                    {getClaimTypeFormMeta(claimType).templateName}
                  </span>
                </div>
                <ModernSelect
                  size="sm"
                  modalTitle="Assigned Claim Type"
                  ariaLabel="Assigned Claim Type"
                  icon={<FileText className="w-4 h-4" />}
                  searchable={false}
                  value={claimType}
                  onChange={val => setClaimType(val as ClaimType)}
                  options={[
                    { value: 'OT', label: 'OT — Overtime Claim Sheet', code: 'Form 10756' },
                    { value: 'OP', label: 'OP — Out of Pocket Allowance', code: 'Form 10610' },
                  ]}
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/70">
                  Each claim type uses strictly separate template rules and calculation logic.
                </p>
              </div>

              {claimType === 'OT' ? (
                <div className="space-y-3">
                  <div className={`p-4 rounded-2xl border transition-all ${
                    isRatesLocked
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100 hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className={`p-2 rounded-xl shrink-0 ${isRatesLocked ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300' : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'}`}>
                          {isRatesLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs">
                            Rates &amp; Non-Working Policy: {isRatesLocked ? 'LOCKED' : 'UNLOCKED'}
                          </h4>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-0.5 leading-relaxed">
                            {isRatesLocked
                              ? "LOCKED: Fixed rates below apply automatically and users cannot enter rates manually. Non-working days (incl. Saturdays) are Day's Pay only."
                              : 'UNLOCKED: Users enter their own rates in New Claim and can claim OT hours on non-working days.'}
                          </p>
                        </div>
                      </div>

                      <label className="relative inline-flex items-center cursor-pointer shrink-0 self-end sm:self-center">
                        <input
                          type="checkbox"
                          checked={isRatesLocked}
                          onChange={e => setIsRatesLocked(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"></div>
                      </label>
                    </div>
                  </div>

                  {isRatesLocked && (
                    <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/30 hc-dark:bg-neutral-900 hc-amber:bg-black border border-amber-200 dark:border-amber-800 hc-dark:border-white hc-amber:border-amber-400 space-y-3">
                      <div className="flex items-center gap-2 font-bold text-xs text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                        <Banknote className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                        <span>Fixed Overtime Rates for Locked Role</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                            Hourly Rate (Rs.) <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs.</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              required
                              value={hourlyRateWorkingDays}
                              onChange={e =>
                                setHourlyRateWorkingDays(e.target.value === '' ? '' : parseFloat(e.target.value))
                              }
                              className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-slate-900 dark:text-white font-mono font-bold focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                            Days Pay (Rs.) <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs.</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              required
                              value={daysPaymentNonWorkingDays}
                              onChange={e =>
                                setDaysPaymentNonWorkingDays(e.target.value === '' ? '' : parseFloat(e.target.value))
                              }
                              className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-slate-900 dark:text-white font-mono font-bold focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-[10px] text-amber-800/90 dark:text-amber-200/80 leading-relaxed">
                        These fixed rates are displayed in read-only mode on New Claim for all staff in this locked role.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-amber-200 dark:border-amber-800 hc-dark:border-white hc-amber:border-amber-400 rounded-2xl space-y-3 text-amber-950 dark:text-amber-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-xs text-amber-900 dark:text-amber-200 hc-dark:text-white hc-amber:text-amber-200">
                      <FileText className="w-4 h-4 text-amber-700 dark:text-amber-400 hc-amber:text-amber-300 shrink-0" />
                      <span>Out of Pocket Allowance Rate (Form 10610)</span>
                    </div>
                    {!isSuperAdmin && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        <ShieldAlert className="w-3 h-3" />
                        Super Admin Only
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                        OP Hourly Rate — Weekday (1&times;)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-slate-400 font-mono text-xs">Rs.</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!isSuperAdmin}
                          value={opRate}
                          onChange={e =>
                            setOpRate(e.target.value === '' ? '' : parseFloat(e.target.value))
                          }
                          placeholder="0.00"
                          className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-slate-900 dark:text-white font-mono font-bold tabular-nums focus:border-amber-500 focus:ring-1 focus:ring-amber-500 disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                        Weekend &amp; Holiday Rate (1.5&times;)
                      </label>
                      <div className="w-full rounded-xl border border-amber-200/90 dark:border-amber-800/80 bg-white/75 dark:bg-slate-900/70 py-2 px-3 text-amber-950 dark:text-amber-100 font-mono font-bold tabular-nums">
                        Rs. {((Math.max(0, Number(opRate) || 0)) * 1.5).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / hr
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-amber-800 dark:text-amber-200/80 hc-dark:text-neutral-300 leading-relaxed">
                    Weekdays: OP calculates after <strong>1 hour</strong> past assigned shift end (hours &times; OP rate). Weekends &amp; holidays: hours &times; OP rate &times; 1.5. Calculated in 15-minute steps with no daily limit; weekday OP over 2 hours requires Manager approval (no approval needed on weekends &amp; holidays). Day&apos;s Pay is never allocated for OP.
                  </p>
                </div>
              )}

              {/* Leave Entitlements Policy ("Different than Usual" - Super Admin Only) */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 hc-dark:bg-neutral-900 hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-black hc-dark:text-white hc-dark:border hc-dark:border-white shrink-0">
                      <CalendarOff className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Leave Entitlements Policy
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 leading-relaxed mt-0.5">
                        Customize annual leave counts for this role if they differ from standard norms.
                      </p>
                    </div>
                  </div>

                  <label
                    className={`inline-flex items-center gap-2 shrink-0 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                      isSuperAdmin
                        ? isLeaveOverrideEnabled
                          ? 'bg-indigo-600 text-white border-indigo-600 cursor-pointer'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 cursor-pointer hover:border-indigo-400'
                        : 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isLeaveOverrideEnabled}
                      disabled={!isSuperAdmin}
                      onChange={e => {
                        if (!isSuperAdmin) return;
                        const next = e.target.checked;
                        setIsLeaveOverrideEnabled(next);
                        if (next) {
                          setLeaveOverrides(prev => buildMergedOverrides(prev));
                        }
                      }}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                    />
                    <span>Different than Usual</span>
                  </label>
                </div>

                {!isSuperAdmin && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-[11px] text-amber-800 dark:text-amber-200">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>Super Admin Only — Only Super Admins can enable or edit role-level leave counts.</span>
                  </div>
                )}

                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border transition ${
                    isSuperAdmin
                      ? noAnnualLeaveReset
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 cursor-pointer'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 cursor-pointer hover:border-indigo-300'
                      : 'bg-slate-100/80 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 cursor-not-allowed opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={noAnnualLeaveReset}
                    disabled={!isSuperAdmin}
                    onChange={e => {
                      if (!isSuperAdmin) return;
                      setNoAnnualLeaveReset(e.target.checked);
                    }}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                  />
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                      Do not reset leave balance on Jan 1 (Carry over across years)
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 mt-0.5 leading-relaxed">
                      Leave balance carries over into the next year until the employee&apos;s role changes. Enabled automatically for Trainee Staff Assistant roles.
                    </p>
                  </div>
                </label>

                {leaveCategories.length > 0 && (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {leaveCategories.map(cat => {
                      const ov = leaveOverrides[cat.id] || {
                        isUnlimited: Boolean(cat.isUnlimited || cat.annualLimit === null),
                        annualLimit: cat.annualLimit ?? 0,
                      };
                      const canEditThisRole = isSuperAdmin && isLeaveOverrideEnabled;
                      const displayUnlimited = isLeaveOverrideEnabled
                        ? ov.isUnlimited
                        : Boolean(cat.isUnlimited || cat.annualLimit === null);
                      const displayVal = isLeaveOverrideEnabled
                        ? (ov.annualLimit ?? 0)
                        : (cat.annualLimit ?? 0);

                      return (
                        <div
                          key={cat.id}
                          className={`flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                            canEditThisRole
                              ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                              : 'bg-slate-100/80 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 opacity-75'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 block truncate">
                              {cat.name}
                            </span>
                            {!isLeaveOverrideEnabled && (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                                Standard default
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between min-[380px]:justify-end gap-2.5 shrink-0">
                            <label
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                                canEditThisRole ? 'text-slate-700 dark:text-slate-300 cursor-pointer' : 'text-slate-400 cursor-not-allowed'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={displayUnlimited}
                                disabled={!canEditThisRole}
                                onChange={e => {
                                  if (!canEditThisRole) return;
                                  const isUnl = e.target.checked;
                                  setLeaveOverrides(prev => ({
                                    ...prev,
                                    [cat.id]: {
                                      isUnlimited: isUnl,
                                      annualLimit: isUnl
                                        ? null
                                        : (prev[cat.id]?.annualLimit ?? cat.annualLimit ?? 7),
                                    },
                                  }));
                                }}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                              />
                              <span>Unlimited</span>
                            </label>

                            <div className="w-20">
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                disabled={!canEditThisRole || displayUnlimited}
                                value={displayUnlimited ? '' : displayVal}
                                placeholder={displayUnlimited ? '∞' : '0'}
                                onChange={e => {
                                  if (!canEditThisRole) return;
                                  const parsed = e.target.value === '' ? 0 : parseFloat(e.target.value);
                                  setLeaveOverrides(prev => ({
                                    ...prev,
                                    [cat.id]: {
                                      isUnlimited: false,
                                      annualLimit: Number.isFinite(parsed) ? Math.max(0, parsed) : 0,
                                    },
                                  }));
                                }}
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-right font-mono font-bold text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400 tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-semibold shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? 'Saving...' : editingRole ? 'Update Role' : 'Add Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Duplicate Role Caution Modal */}
      <ConfirmationModal
        isOpen={isDuplicateCautionOpen}
        onClose={() => setIsDuplicateCautionOpen(false)}
        onConfirm={handleConfirmDuplicateRole}
        title="Role Already Exists"
        message={`A role named "${name.trim()}" is already created (${matchingExistingRoles.map(r => formatRoleDisplayName(r)).join(', ')}). Do you still need to create a new role with the same name? If yes, add a short identifier label so it displays in brackets across the system (e.g. ${name.trim()} (First Year)). That bracket label will not be printed on PDFs.`}
        confirmText="Yes, Create New Role"
        cancelText="Cancel"
        variant="warning"
      />

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!roleToDelete}
        onClose={() => setRoleToDelete(null)}
        onConfirm={confirmDeleteRole}
        title="Delete Corporate Role"
        message={`Are you sure you want to remove role "${roleToDelete ? formatRoleDisplayName(roleToDelete) : ''}"? Employees assigned to this role will retain their profile details.`}
        confirmText="Delete Role"
        variant="danger"
        isLoading={isDeleting}
      />

    </div>
  );
};
