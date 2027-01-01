import React, { useState, useEffect, useMemo } from 'react';
import {
  Building2,
  Plus,
  Search,
  Edit2,
  Trash2,
  Phone,
  PhoneCall,
  MapPin,
  Mail,
  FileText,
  CheckCircle2,
  AlertCircle,
  Hash,
  Shield,
  Layers,
  Navigation,
  ExternalLink,
  Copy,
  Check,
  X,
  ArrowUpDown,
  Compass,
  Eye,
  Info,
  Map as MapIcon,
  Award,
} from 'lucide-react';
import { Area, Branch, BranchGrade, Province } from '../types';
import {
  fetchBranchesFromFirestore,
  subscribeToBranches,
  saveBranch,
  deleteBranch,
} from '../utils/branchRoleManager';
import {
  buildCatalogId,
  saveGrade,
  subscribeToAreas,
  subscribeToGrades,
  subscribeToProvinces,
} from '../services/locationCatalogService';
import { recordAuditLog } from '../utils/auditLogger';
import { ConfirmationModal } from './ConfirmationModal';
import { TableSkeleton, MobileCardListSkeleton } from './Skeleton';
import { ModernSelect, ModernSelectOption } from './ModernSelect';
import { useAuth } from '../context/AuthContext';

export const BranchManagement: React.FC = () => {
  const { isAdmin, isSuperAdmin } = useAuth();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [grades, setGrades] = useState<BranchGrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Popup / Details Modal State
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Add / Edit Modal State (Admin Only)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);

  // Form Fields
  const [name, setName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [provinceId, setProvinceId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [address, setAddress] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [mapLink, setMapLink] = useState('');

  // Delete State
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Inline Quick Add Grade State (Super Admin Only)
  const [isAddingGrade, setIsAddingGrade] = useState(false);
  const [newGradeName, setNewGradeName] = useState('');
  const [newGradeCategory, setNewGradeCategory] = useState('');
  const [isSavingGrade, setIsSavingGrade] = useState(false);
  const [gradeCreateError, setGradeCreateError] = useState<string | null>(null);

  useEffect(() => {
    const unsubProv = subscribeToProvinces(setProvinces);
    const unsubArea = subscribeToAreas(setAreas);
    const unsubGrades = subscribeToGrades(setGrades);
    return () => {
      unsubProv();
      unsubArea();
      unsubGrades();
    };
  }, []);

  useEffect(() => {
    fetchBranchesFromFirestore().then(list => {
      setBranches(list);
      setLoading(false);
    });

    const unsub = subscribeToBranches(list => {
      setBranches(list);
      setLoading(false);
      // Keep selected branch synced if open
      if (selectedBranch) {
        const updated = list.find(b => b.id === selectedBranch.id);
        if (updated) setSelectedBranch(updated);
      }
    });
    return () => unsub();
  }, [selectedBranch?.id]);

  const provinceById = useMemo(() => {
    const map = new Map<string, Province>();
    provinces.forEach(p => map.set(p.id, p));
    return map;
  }, [provinces]);

  const areaById = useMemo(() => {
    const map = new Map<string, Area>();
    areas.forEach(a => map.set(a.id, a));
    return map;
  }, [areas]);

  const gradeById = useMemo(() => {
    const map = new Map<string, BranchGrade>();
    grades.forEach(g => map.set(g.id, g));
    return map;
  }, [grades]);

  const getBranchProvinceName = (b: Branch): string =>
    (b.provinceId && provinceById.get(b.provinceId)?.name) || b.provinceName || '';

  const getBranchAreaName = (b: Branch): string =>
    (b.areaId && areaById.get(b.areaId)?.name) || b.areaName || '';

  const getBranchGradeName = (b: Branch): string =>
    (b.gradeId && gradeById.get(b.gradeId)?.grade) || b.gradeName || '';

  const getBranchGradeCategory = (b: Branch): string =>
    (b.gradeId && gradeById.has(b.gradeId) ? gradeById.get(b.gradeId)?.category : b.gradeCategory) || '';

  const getBranchGradeLabel = (b: Branch): string => {
    const g = getBranchGradeName(b);
    if (!g) return '';
    const cat = getBranchGradeCategory(b);
    return cat ? `Grade ${g} (${cat})` : `Grade ${g}`;
  };

  const provinceSelectOptions: ModernSelectOption[] = useMemo(
    () => [
      { value: '', label: 'None / Unassigned' },
      ...provinces.map(p => ({
        value: p.id,
        label: p.name,
        code: p.code,
        searchText: `${p.name} ${p.code}`,
      })),
    ],
    [provinces]
  );

  const provinceFilterOptions: ModernSelectOption[] = useMemo(
    () => [
      { value: '', label: 'All Provinces' },
      ...provinces.map(p => ({
        value: p.id,
        label: p.name,
        code: p.code,
        searchText: `${p.name} ${p.code}`,
      })),
    ],
    [provinces]
  );

  const gradeSelectOptions: ModernSelectOption[] = useMemo(
    () => [
      { value: '', label: 'None / Unassigned' },
      ...grades.map(g => ({
        value: g.id,
        label: g.category ? `${g.grade} (${g.category})` : g.grade,
        sublabel: g.category || undefined,
        searchText: `${g.grade} ${g.category || ''}`,
      })),
    ],
    [grades]
  );

  const gradeFilterOptions: ModernSelectOption[] = useMemo(
    () => [
      { value: '', label: 'All Grades' },
      ...grades.map(g => ({
        value: g.id,
        label: g.category ? `${g.grade} (${g.category})` : g.grade,
        sublabel: g.category || undefined,
        searchText: `${g.grade} ${g.category || ''}`,
      })),
    ],
    [grades]
  );

  const filteredAreaOptions: ModernSelectOption[] = useMemo(() => {
    if (!provinceId) return [];
    const matching = areas.filter(a => a.provinceId === provinceId);
    return [
      { value: '', label: 'None / Unassigned' },
      ...matching.map(a => ({
        value: a.id,
        label: a.name,
        sublabel: provinceById.get(a.provinceId)?.name || a.provinceName,
        searchText: `${a.name} ${provinceById.get(a.provinceId)?.name || a.provinceName || ''}`,
      })),
    ];
  }, [areas, provinceId, provinceById]);

  const handleProvinceChange = (nextProvinceId: string) => {
    setProvinceId(nextProvinceId);
    if (!nextProvinceId) {
      setAreaId('');
      return;
    }
    const existingArea = areaById.get(areaId);
    if (!existingArea || existingArea.provinceId !== nextProvinceId) {
      setAreaId('');
    }
  };

  // Helper: Get clean telephone string for tel: link (sync to phone)
  const getCleanPhone = (phone?: string) => {
    if (!phone) return '';
    return phone.replace(/[^\d+]/g, '');
  };

  // Helper: Build Google Maps Directions / Location URL
  const getDirectionsUrl = (b: Branch): string => {
    if (b.mapLink && b.mapLink.trim()) {
      return b.mapLink.trim();
    }
    const query = encodeURIComponent(`${b.name}, ${b.address || ''}, Sri Lanka`.trim());
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
  };

  // Helper: 1-click clipboard copy
  const handleCopy = (text: string, fieldName: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2500);
  };

  // Sort branch network according to branch code (User Request)
  const sortedBranches = useMemo(() => {
    const list = [...branches].sort((a, b) => {
      const codeA = (a.branchCode || '').trim();
      const codeB = (b.branchCode || '').trim();
      return codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: 'base' });
    });
    return sortOrder === 'desc' ? list.reverse() : list;
  }, [branches, sortOrder]);

  const filteredBranches = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return sortedBranches.filter(b => {
      if (provinceFilter && b.provinceId !== provinceFilter) return false;
      if (gradeFilter && b.gradeId !== gradeFilter) return false;
      if (!q) return true;
      const provName = getBranchProvinceName(b).toLowerCase();
      const areaName = getBranchAreaName(b).toLowerCase();
      const gradeLabel = getBranchGradeLabel(b).toLowerCase();
      return (
        b.name.toLowerCase().includes(q) ||
        b.branchCode.toLowerCase().includes(q) ||
        provName.includes(q) ||
        areaName.includes(q) ||
        gradeLabel.includes(q) ||
        (b.address && b.address.toLowerCase().includes(q)) ||
        (b.telephone && b.telephone.toLowerCase().includes(q)) ||
        (b.email && b.email.toLowerCase().includes(q)) ||
        (b.notes && b.notes.toLowerCase().includes(q))
      );
    });
  }, [sortedBranches, searchQuery, provinceFilter, gradeFilter, provinceById, areaById, gradeById]);

  // Admin Modal Controls
  const openCreateModal = () => {
    if (!isAdmin) return;
    setEditingBranch(null);
    setName('');
    // Auto suggest next code based on numeric pattern
    const maxNum = branches.reduce((acc, b) => {
      const n = parseInt(b.branchCode.replace(/\D/g, ''), 10);
      return !isNaN(n) && n > acc ? n : acc;
    }, 0);
    setBranchCode(String(maxNum + 1).padStart(3, '0'));
    setProvinceId('');
    setAreaId('');
    setGradeId('');
    setAddress('');
    setTelephone('');
    setEmail('');
    setNotes('');
    setMapLink('');
    setFormError(null);
    setIsAddingGrade(false);
    setNewGradeName('');
    setNewGradeCategory('');
    setGradeCreateError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (b: Branch) => {
    if (!isAdmin) return;
    setEditingBranch(b);
    setName(b.name);
    setBranchCode(b.branchCode);
    setProvinceId(b.provinceId || '');
    setAreaId(b.areaId || '');
    setGradeId(b.gradeId || '');
    setAddress(b.address || '');
    setTelephone(b.telephone || '');
    setEmail(b.email || '');
    setNotes(b.notes || '');
    setMapLink(b.mapLink || '');
    setFormError(null);
    setIsAddingGrade(false);
    setNewGradeName('');
    setNewGradeCategory('');
    setGradeCreateError(null);
    setIsModalOpen(true);
  };

  const handleQuickCreateGrade = async () => {
    if (!isSuperAdmin || isSavingGrade) return;
    setGradeCreateError(null);

    const cleanGrade = newGradeName.trim();
    const cleanCategory = newGradeCategory.trim();

    if (!cleanGrade) {
      setGradeCreateError('Please enter a grade (e.g. A, B, C).');
      return;
    }
    if (cleanGrade.length > 40) {
      setGradeCreateError('Grade must be 40 characters or fewer.');
      return;
    }
    if (cleanCategory.length > 80) {
      setGradeCreateError('Category must be 80 characters or fewer.');
      return;
    }

    const dup = grades.some(
      g =>
        g.grade.trim().toLowerCase() === cleanGrade.toLowerCase() &&
        (g.category || '').trim().toLowerCase() === cleanCategory.toLowerCase()
    );
    if (dup) {
      setGradeCreateError(
        cleanCategory
          ? `Grade "${cleanGrade}" (${cleanCategory}) already exists.`
          : `Grade "${cleanGrade}" already exists.`
      );
      return;
    }

    setIsSavingGrade(true);
    try {
      const saved = await saveGrade({
        id: buildCatalogId('grd', cleanGrade),
        grade: cleanGrade,
        category: cleanCategory || undefined,
      });

      await recordAuditLog({
        action: 'GRADE_CREATE',
        actionLabel: 'Added Grade from Branch Modal',
        targetType: 'grade',
        targetId: saved.id,
        targetDescription: saved.category ? `${saved.grade} (${saved.category})` : saved.grade,
        afterState: saved,
      });

      setGrades(prev => (prev.some(g => g.id === saved.id) ? prev : [...prev, saved]));
      setGradeId(saved.id);
      setNewGradeName('');
      setNewGradeCategory('');
      setIsAddingGrade(false);
    } catch (err: any) {
      console.error('Quick create grade error', err);
      setGradeCreateError(err?.message || 'Failed to add grade.');
    } finally {
      setIsSavingGrade(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || isSaving) return;
    setFormError(null);

    const cleanName = name.trim();
    const cleanCode = branchCode.trim().toUpperCase();

    if (!cleanName) {
      setFormError('Please enter a branch name.');
      return;
    }
    if (!cleanCode) {
      setFormError('Please enter a unique branch code.');
      return;
    }

    // Check duplicate branch code
    const isDuplicate = branches.some(
      b => b.branchCode.toUpperCase() === cleanCode && b.id !== editingBranch?.id
    );
    if (isDuplicate) {
      setFormError(`Branch code "${cleanCode}" is already in use by another branch.`);
      return;
    }

    const selectedProvince = provinceId ? provinceById.get(provinceId) : undefined;
    const selectedArea = areaId ? areaById.get(areaId) : undefined;
    if (selectedArea && provinceId && selectedArea.provinceId !== provinceId) {
      setFormError('The selected area does not belong to the chosen province.');
      return;
    }

    const resolvedProvinceId = provinceId || undefined;
    const resolvedProvinceName = selectedProvince?.name || (provinceId && editingBranch?.provinceId === provinceId ? editingBranch?.provinceName : undefined);
    const resolvedAreaId = provinceId && areaId ? areaId : undefined;
    const resolvedAreaName = resolvedAreaId
      ? selectedArea?.name || (editingBranch?.areaId === resolvedAreaId ? editingBranch?.areaName : undefined)
      : undefined;

    const selectedGrade = gradeId ? gradeById.get(gradeId) : undefined;
    const resolvedGradeId = gradeId || undefined;
    const resolvedGradeName = selectedGrade?.grade || (gradeId && editingBranch?.gradeId === gradeId ? editingBranch?.gradeName : undefined);
    const resolvedGradeCategory = selectedGrade
      ? (selectedGrade.category || undefined)
      : (gradeId && editingBranch?.gradeId === gradeId ? editingBranch?.gradeCategory : undefined);

    setIsSaving(true);
    try {
      const payload: Branch = {
        id: editingBranch?.id || `br_${cleanCode.toLowerCase()}_${Date.now()}`,
        name: cleanName,
        branchCode: cleanCode,
        provinceId: resolvedProvinceId,
        provinceName: resolvedProvinceName,
        areaId: resolvedAreaId,
        areaName: resolvedAreaName,
        gradeId: resolvedGradeId,
        gradeName: resolvedGradeName,
        gradeCategory: resolvedGradeCategory,
        address: address.trim() || undefined,
        telephone: telephone.trim() || undefined,
        email: email.trim() || undefined,
        notes: notes.trim() || undefined,
        mapLink: mapLink.trim() || undefined,
        createdAt: editingBranch?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveBranch(payload);

      await recordAuditLog({
        action: editingBranch ? 'BRANCH_UPDATE' : 'BRANCH_CREATE',
        actionLabel: editingBranch ? 'Updated Branch Network Details' : 'Added New Branch to Network',
        targetType: 'branch',
        targetId: payload.id,
        targetDescription: `${payload.name} (Code: ${payload.branchCode})`,
        beforeState: editingBranch || undefined,
        afterState: payload,
        details: {
          branchCode: payload.branchCode,
          provinceName: payload.provinceName,
          areaName: payload.areaName,
          gradeName: payload.gradeName,
          gradeCategory: payload.gradeCategory,
          telephone: payload.telephone,
          address: payload.address,
          mapLink: payload.mapLink,
        },
      });

      setActionSuccess(`Branch "${payload.name}" saved successfully!`);
      setTimeout(() => setActionSuccess(null), 4000);
      setIsModalOpen(false);

      if (selectedBranch?.id === payload.id) {
        setSelectedBranch(payload);
      }
    } catch (err: any) {
      console.error('Save branch error', err);
      setFormError(err.message || 'Failed to save branch.');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDeleteBranch = async () => {
    if (!isAdmin || !branchToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteBranch(branchToDelete.id);

      await recordAuditLog({
        action: 'BRANCH_DELETE',
        actionLabel: 'Deleted Operating Branch from Network',
        targetType: 'branch',
        targetId: branchToDelete.id,
        targetDescription: `${branchToDelete.name} (Code: ${branchToDelete.branchCode})`,
        beforeState: branchToDelete,
      });

      setActionSuccess(`Branch "${branchToDelete.name}" deleted successfully.`);
      setTimeout(() => setActionSuccess(null), 4000);
      if (selectedBranch?.id === branchToDelete.id) {
        setSelectedBranch(null);
      }
      setBranchToDelete(null);
    } catch (err: any) {
      console.error('Delete branch error', err);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header Banner */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="p-2 bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300 rounded-xl border border-transparent hc-dark:border-white/30 hc-amber:border-amber-400/50">
                <Building2 className="w-5 h-5" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                Branch Network
              </h1>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  isAdmin
                    ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                }`}
              >
                {isAdmin ? 'Admin Mode' : 'Corporate Directory (Read-Only)'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-1">
              Browse corporate bank branches sorted by branch code. Click any branch to view full contact details, sync phone numbers to your device dialer, and get Google Maps directions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Sort Toggle Button */}
            <button
              onClick={() => setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-100 hc-light:text-black text-xs font-semibold shadow-2xs transition cursor-pointer"
              title={`Sorting by Branch Code: ${sortOrder === 'asc' ? 'Ascending (001 -> 999)' : 'Descending (999 -> 001)'}`}
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 hc-amber:text-amber-300" />
              <span>Code {sortOrder === 'asc' ? '0-9' : '9-0'}</span>
            </button>

            {/* Admin Add Button */}
            {isAdmin && (
              <button
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-dark:hover:bg-neutral-200 hc-amber:bg-amber-400 hc-amber:text-black hc-amber:hover:bg-amber-300 hc-light:bg-black hc-light:text-white text-white text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Branch</span>
              </button>
            )}
          </div>
        </div>

        {/* Search, Province & Grade Filters */}
        <div
          className={`mt-5 grid grid-cols-1 gap-2.5 ${
            provinces.length > 0 && grades.length > 0
              ? 'sm:grid-cols-2 lg:grid-cols-4'
              : provinces.length > 0 || grades.length > 0
              ? 'sm:grid-cols-3'
              : ''
          }`}
        >
          <div
            className={`relative ${
              provinces.length > 0 && grades.length > 0
                ? 'sm:col-span-2'
                : provinces.length > 0 || grades.length > 0
                ? 'sm:col-span-2'
                : ''
            }`}
          >
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500 hc-amber:text-amber-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search branches by code, name, province, area, grade, address, or phone..."
              className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black pl-10 pr-4 text-xs text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          {provinces.length > 0 && (
            <ModernSelect
              options={provinceFilterOptions}
              value={provinceFilter}
              onChange={setProvinceFilter}
              modalTitle="Filter by Province"
              placeholder="All Provinces"
              size="sm"
              ariaLabel="Filter branches by province"
              icon={<MapIcon className="w-3.5 h-3.5" />}
            />
          )}
          {grades.length > 0 && (
            <ModernSelect
              options={gradeFilterOptions}
              value={gradeFilter}
              onChange={setGradeFilter}
              modalTitle="Filter by Grade"
              placeholder="All Grades"
              size="sm"
              ariaLabel="Filter branches by grade"
              icon={<Award className="w-3.5 h-3.5" />}
            />
          )}
        </div>
      </div>

      {actionSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 text-xs text-emerald-800 dark:text-emerald-200 hc-dark:text-white hc-amber:text-amber-200 flex items-center gap-2 animate-scale-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300 shrink-0" />
          <span className="font-semibold">{actionSuccess}</span>
        </div>
      )}

      {/* ======================================================== */}
      {/* MOBILE VIEW (Strict Order: Branch Code, Branch Name, Address) */}
      {/* ======================================================== */}
      <div className="md:hidden space-y-3">
        <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 px-1">
          <span>Branch Network ({filteredBranches.length})</span>
          <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70">Tap for details &amp; map</span>
        </div>

        {loading ? (
          <MobileCardListSkeleton count={4} />
        ) : (
          <>
            {filteredBranches.map(b => {
              const cleanPhone = getCleanPhone(b.telephone);
              const directionsUrl = getDirectionsUrl(b);

              return (
                <div
                  key={b.id}
                  onClick={() => setSelectedBranch(b)}
                  className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-md transition cursor-pointer space-y-2.5 active:bg-slate-50 dark:active:bg-slate-800"
                >
                  {/* 1. BRANCH CODE (First) */}
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-mono font-black text-xs px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-amber-950/60 hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs">
                      <Hash className="w-3 h-3 text-indigo-500 dark:text-indigo-400 hc-amber:text-amber-300" />
                      <span>Code: {b.branchCode}</span>
                    </span>

                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                      {/* Quick Directions Link */}
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900 border border-blue-200 dark:border-blue-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 transition"
                        title="Get Directions on Google Maps"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                      </a>

                      {isAdmin && (
                        <>
                          <button
                            onClick={() => openEditModal(b)}
                            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
                            title="Edit Branch"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setBranchToDelete(b)}
                            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition"
                            title="Delete Branch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 2. BRANCH NAME (Second) */}
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                        {b.name}
                      </h3>
                      {getBranchGradeName(b) && (
                        <span
                          className="inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1.5 rounded-md text-[10px] font-black uppercase tracking-wide bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-700/80 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-amber-400 hc-amber:text-black hc-amber:border-amber-400 hc-light:bg-black hc-light:text-white hc-light:border-black shrink-0"
                          title={getBranchGradeLabel(b)}
                        >
                          {getBranchGradeName(b)}
                        </span>
                      )}
                    </div>
                    {(getBranchProvinceName(b) || getBranchAreaName(b)) && (
                      <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300 mt-0.5 truncate">
                        {[getBranchProvinceName(b), getBranchAreaName(b)].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {b.notes && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 mt-0.5 line-clamp-1">{b.notes}</p>
                    )}
                  </div>

                  {/* 3. ADDRESS (Third) */}
                  <div className="flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200/80 hc-light:text-neutral-800">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300 shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{b.address || 'Physical address not specified'}</span>
                  </div>

                  {/* Bottom Quick Action Contacts */}
                  <div
                    className="pt-2 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40 flex items-center justify-between text-xs"
                    onClick={e => e.stopPropagation()}
                  >
                    {b.telephone ? (
                      <a
                        href={`tel:${cleanPhone}`}
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 px-2.5 py-1 rounded-lg transition cursor-pointer"
                        title="Click to call / sync directly with phone dialer"
                      >
                        <PhoneCall className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300" />
                        <span>{b.telephone}</span>
                      </a>
                    ) : (
                      <span className="text-slate-300 dark:text-slate-600 italic text-[11px]">No phone listed</span>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedBranch(b)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hover:text-indigo-800 dark:hover:text-indigo-300"
                    >
                      <span>Details</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {filteredBranches.length === 0 && (
              <div className="p-8 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
                <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No branches found</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Try a different search query</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* ======================================================== */}
      {/* DESKTOP TABLE VIEW (Sorted by Branch Code) */}
      {/* ======================================================== */}
      <div className="hidden md:block bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-4">
            <TableSkeleton
              rows={6}
              cols={6}
              colWidths={['w-20', 'w-36', 'w-48', 'w-24', 'w-20', 'w-16']}
            />
          </div>
        ) : (
          <>
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 uppercase tracking-wider">
                  Branch Network ({filteredBranches.length}) &bull; Sorted by Branch Code ({sortOrder === 'asc' ? 'Ascending' : 'Descending'})
                </span>
              </div>
              <span className="text-xs text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70">Click any row to open full details popup</span>
            </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/75 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 text-slate-500 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 font-semibold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4 w-28">Branch Code</th>
                <th className="py-3 px-4">Branch Name</th>
                <th className="py-3 px-4">Address</th>
                <th className="py-3 px-4">Telephone</th>
                <th className="py-3 px-4">Google Maps</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30">
              {filteredBranches.map(b => {
                const cleanPhone = getCleanPhone(b.telephone);
                const directionsUrl = getDirectionsUrl(b);

                return (
                  <tr
                    key={b.id}
                    onClick={() => setSelectedBranch(b)}
                    className="hover:bg-indigo-50/30 dark:hover:bg-slate-800/70 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/30 transition cursor-pointer group"
                  >
                    {/* Branch Code */}
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1 font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900/60 transition">
                        <Hash className="w-3 h-3 text-indigo-500 dark:text-indigo-400 hc-amber:text-amber-300" />
                        <span>{b.branchCode}</span>
                      </span>
                    </td>

                    {/* Branch Name */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-sm group-hover:text-indigo-600 dark:group-hover:text-indigo-400 hc-amber:group-hover:text-amber-300 transition">
                          {b.name}
                        </div>
                        {getBranchGradeName(b) && (
                          <span
                            className="inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1.5 rounded-md text-[10px] font-black uppercase tracking-wide bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-700/80 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-amber-400 hc-amber:text-black hc-amber:border-amber-400 hc-light:bg-black hc-light:text-white hc-light:border-black shrink-0"
                            title={getBranchGradeLabel(b)}
                          >
                            {getBranchGradeName(b)}
                          </span>
                        )}
                      </div>
                      {(getBranchProvinceName(b) || getBranchAreaName(b)) && (
                        <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hc-amber:text-amber-300 mt-0.5">
                          {[getBranchProvinceName(b), getBranchAreaName(b)].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {b.notes && (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 mt-0.5 line-clamp-1">{b.notes}</div>
                      )}
                    </td>

                    {/* Address */}
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 hc-amber:text-amber-200/80 hc-light:text-neutral-800">
                      {b.address ? (
                        <div className="flex items-center gap-1.5 max-w-xs truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300 shrink-0" />
                          <span className="truncate">{b.address}</span>
                        </div>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600 italic">Not set</span>
                      )}
                    </td>

                    {/* Telephone (Auto-syncs to phone dialer on click) */}
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 font-mono" onClick={e => e.stopPropagation()}>
                      {b.telephone ? (
                        <a
                          href={`tel:${cleanPhone}`}
                          className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hover:text-indigo-800 dark:hover:text-indigo-300 hover:underline cursor-pointer"
                          title="Click to call / sync to phone dialer"
                        >
                          <Phone className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 hc-amber:text-amber-300 shrink-0" />
                          <span>{b.telephone}</span>
                        </a>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600 italic font-sans">Not set</span>
                      )}
                    </td>

                    {/* Google Maps Directions */}
                    <td className="py-3.5 px-4" onClick={e => e.stopPropagation()}>
                      <a
                        href={directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition border ${
                          b.mapLink
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400'
                        }`}
                        title="Get directions on Google Maps"
                      >
                        <Navigation className="w-3 h-3 text-blue-600 dark:text-blue-400 hc-amber:text-amber-300 shrink-0" />
                        <span>Directions</span>
                        <ExternalLink className="w-3 h-3 opacity-60" />
                      </a>
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setSelectedBranch(b)}
                          className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                          title="View Branch Details Popup"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {isAdmin && (
                          <>
                            <button
                              onClick={() => openEditModal(b)}
                              className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                              title="Edit Branch & Map Link"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setBranchToDelete(b)}
                              className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                              title="Delete Branch"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredBranches.length === 0 && (
          <div className="p-12 text-center">
            <Building2 className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No branches found</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {searchQuery ? 'Try adjusting your search query.' : 'Add your first branch to get started.'}
            </p>
          </div>
        )}
          </>
        )}
      </div>

      {/* ======================================================== */}
      {/* BRANCH DETAILS POPUP MODAL (All Details Relevant to Branch) */}
      {/* ======================================================== */}
      {selectedBranch && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-lg modal-panel-safe max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black animate-scale-in">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-slate-900 to-indigo-950 hc-dark:from-black hc-dark:to-black hc-amber:from-black hc-amber:to-black hc-dark:border-b hc-dark:border-white hc-amber:border-b hc-amber:border-amber-400 text-white p-4 sm:p-5 flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-black text-xs px-2.5 py-0.5 rounded-lg bg-indigo-500/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-indigo-200 hc-dark:text-white hc-amber:text-amber-200 border border-indigo-400/30 hc-dark:border-white hc-amber:border-amber-400">
                    #{selectedBranch.branchCode}
                  </span>
                  <span className="text-[11px] text-indigo-300 hc-amber:text-amber-300 font-medium">Corporate Branch Network</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white hc-amber:text-amber-100 break-words">
                    {selectedBranch.name}
                  </h2>
                  {getBranchGradeName(selectedBranch) && (
                    <span
                      className="inline-flex items-center justify-center min-w-[1.6rem] h-5 px-2 rounded-md text-[10px] font-black uppercase tracking-wide bg-amber-400/20 text-amber-200 border border-amber-300/40 hc-dark:bg-neutral-900 hc-dark:text-white hc-dark:border-white hc-amber:bg-amber-400 hc-amber:text-black hc-amber:border-amber-400 shrink-0"
                      title={getBranchGradeLabel(selectedBranch)}
                    >
                      {getBranchGradeName(selectedBranch)}
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={() => setSelectedBranch(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 space-y-4 text-xs">
              {/* Directions Button Section */}
              <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-indigo-950/50 hc-dark:from-neutral-900 hc-dark:to-black hc-amber:from-amber-950/30 hc-amber:to-black p-4 border border-blue-200 dark:border-indigo-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-blue-600 hc-amber:bg-amber-400 hc-amber:text-black text-white">
                      <Compass className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-xs">Google Maps Navigation</h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/70">
                        {selectedBranch.mapLink ? 'Direct custom location link configured' : 'Automated address search route'}
                      </p>
                    </div>
                  </div>
                  {selectedBranch.mapLink && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border border-blue-300 dark:border-blue-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                      Link Verified
                    </span>
                  )}
                </div>

                {/* Primary Get Directions Button */}
                <a
                  href={getDirectionsUrl(selectedBranch)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 hc-dark:from-white hc-dark:to-white hc-dark:text-black hc-amber:from-amber-400 hc-amber:to-amber-400 hc-amber:text-black text-white font-bold text-xs shadow-md transition cursor-pointer"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Get Directions on Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                </a>

                {/* Embedded URL string preview & copy */}
                <div className="flex items-center justify-between gap-2 p-2 bg-white/80 dark:bg-slate-900/90 hc-dark:bg-black hc-amber:bg-black rounded-xl border border-blue-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="truncate font-mono">
                    <span className="font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mr-1">Link:</span>
                    <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80">{getDirectionsUrl(selectedBranch)}</span>
                  </div>
                  <button
                    onClick={() => handleCopy(getDirectionsUrl(selectedBranch), 'directions')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-dark:border hc-dark:border-white hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 shrink-0 font-semibold cursor-pointer"
                  >
                    {copiedField === 'directions' ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedField === 'directions' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Province, Area & Grade */}
              {(getBranchProvinceName(selectedBranch) || getBranchAreaName(selectedBranch) || getBranchGradeName(selectedBranch)) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <MapIcon className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                      Province
                    </span>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 mt-1">
                      {getBranchProvinceName(selectedBranch) || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                      Area
                    </span>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 mt-1">
                      {getBranchAreaName(selectedBranch) || '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                      Grade
                    </span>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 mt-1">
                      {getBranchGradeName(selectedBranch)
                        ? getBranchGradeCategory(selectedBranch)
                          ? `${getBranchGradeName(selectedBranch)} (${getBranchGradeCategory(selectedBranch)})`
                          : getBranchGradeName(selectedBranch)
                        : '—'}
                    </p>
                  </div>
                </div>
              )}

              {/* Physical Address */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-1">
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[11px]">
                  <span className="font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                    Physical Address
                  </span>
                  {selectedBranch.address && (
                    <button
                      onClick={() => handleCopy(selectedBranch.address || '', 'address')}
                      className="text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer flex items-center gap-1"
                    >
                      {copiedField === 'address' ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedField === 'address' ? 'Copied' : 'Copy'}</span>
                    </button>
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 hc-light:text-black">
                  {selectedBranch.address || <span className="text-slate-400 dark:text-slate-500 italic font-normal">Physical address not registered</span>}
                </p>
              </div>

              {/* Contact Information: Telephone with Auto Phone Sync */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Telephone */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                    Telephone Number
                  </span>
                  {selectedBranch.telephone ? (
                    <div className="space-y-2 pt-1">
                      <p className="text-sm font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        {selectedBranch.telephone}
                      </p>
                      {/* One-click Phone Sync Button */}
                      <a
                        href={`tel:${getCleanPhone(selectedBranch.telephone)}`}
                        className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-xs shadow-xs transition cursor-pointer"
                        title="Sync and open phone dialer immediately"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>Call on Phone</span>
                      </a>
                    </div>
                  ) : (
                    <p className="text-slate-400 dark:text-slate-500 italic pt-1">No phone number recorded</p>
                  )}
                </div>

                {/* Email Address */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                    Email Address
                  </span>
                  {selectedBranch.email ? (
                    <div className="space-y-2 pt-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                        {selectedBranch.email}
                      </p>
                      <a
                        href={`mailto:${selectedBranch.email}`}
                        className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-white hc-dark:bg-neutral-900 hc-dark:border hc-dark:border-white hc-amber:bg-neutral-900 hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 font-bold text-xs transition cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send Email</span>
                      </a>
                    </div>
                  ) : (
                    <p className="text-slate-400 dark:text-slate-500 italic pt-1">No email recorded</p>
                  )}
                </div>
              </div>

              {/* Notes / Hub Information */}
              {selectedBranch.notes && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 hc-amber:text-amber-300" />
                    Operational &amp; Regional Hub Info
                  </span>
                  <p className="text-xs text-slate-700 dark:text-slate-300 hc-amber:text-amber-100 leading-relaxed pt-0.5">
                    {selectedBranch.notes}
                  </p>
                </div>
              )}

              {/* Metadata */}
              <div className="text-[10px] text-slate-400 dark:text-slate-500 pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30">
                <span className="break-all">Branch ID: <strong className="font-mono text-slate-600 dark:text-slate-300 hc-amber:text-amber-200">{selectedBranch.id}</strong></span>
                {selectedBranch.updatedAt && (
                  <span>Updated: {new Date(selectedBranch.updatedAt).toLocaleDateString()}</span>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-black hc-amber:bg-black border-t border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 flex flex-wrap items-center justify-between gap-2">
              {isAdmin ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const b = selectedBranch;
                      setSelectedBranch(null);
                      openEditModal(b);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-xs font-semibold shadow-2xs transition cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>Edit Branch &amp; Map Link</span>
                  </button>
                </div>
              ) : (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200 flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300" />
                  <span>Corporate Directory View</span>
                </span>
              )}

              <button
                onClick={() => setSelectedBranch(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 dark:hover:bg-slate-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-semibold text-xs shadow-2xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* ADMIN ADD / EDIT MODAL (With Google Maps Location Link) */}
      {/* ======================================================== */}
      {isModalOpen && isAdmin && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-lg modal-panel-safe max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/60 hc-amber:text-amber-300">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">
                    {editingBranch ? 'Edit Branch' : 'Add New Branch'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/70">Corporate branch network &amp; Google Map navigation</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer"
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Branch Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="e.g. Kandy Super Grade Branch"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-medium focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Branch Code <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={branchCode}
                    onChange={e => setBranchCode(e.target.value.toUpperCase())}
                    placeholder="e.g. 015"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-mono font-bold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">Used for natural sorting</span>
                </div>
              </div>

              {/* Province & Area (Dependent Selection) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="branch-province" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Province
                  </label>
                  <ModernSelect
                    id="branch-province"
                    options={provinceSelectOptions}
                    value={provinceId}
                    onChange={handleProvinceChange}
                    modalTitle="Select Province"
                    placeholder={provinces.length > 0 ? 'Select province' : 'No provinces added'}
                    searchPlaceholder="Search provinces..."
                    emptyText="No provinces available."
                    disabled={provinces.length === 0}
                    icon={<MapIcon className="w-3.5 h-3.5" />}
                  />
                </div>
                <div>
                  <label htmlFor="branch-area" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                    Area
                  </label>
                  <ModernSelect
                    id="branch-area"
                    options={filteredAreaOptions}
                    value={areaId}
                    onChange={setAreaId}
                    modalTitle="Select Area"
                    placeholder={
                      !provinceId
                        ? 'Select a province first'
                        : filteredAreaOptions.length <= 1
                        ? 'No areas in this province'
                        : 'Select area'
                    }
                    searchPlaceholder="Search areas..."
                    emptyText="No areas assigned to this province."
                    disabled={!provinceId || filteredAreaOptions.length <= 1}
                    icon={<MapPin className="w-3.5 h-3.5" />}
                  />
                  {provinceId && filteredAreaOptions.length <= 1 && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5 block">
                      No areas assigned to this province yet.
                    </span>
                  )}
                </div>
              </div>

              {/* Branch Grade */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="branch-grade" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                    Branch Grade
                  </label>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingGrade(prev => !prev);
                        setGradeCreateError(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 hover:text-indigo-800 dark:hover:text-indigo-300 transition cursor-pointer"
                    >
                      {isAddingGrade ? (
                        <>
                          <X className="w-3 h-3" />
                          <span>Close</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          <span>Add Grade</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <ModernSelect
                  id="branch-grade"
                  options={gradeSelectOptions}
                  value={gradeId}
                  onChange={setGradeId}
                  modalTitle="Select Branch Grade"
                  placeholder={grades.length > 0 ? 'Select branch grade' : 'No grades added'}
                  searchPlaceholder="Search grades..."
                  emptyText="No grades available."
                  disabled={grades.length === 0}
                  icon={<Award className="w-3.5 h-3.5" />}
                />
                {grades.length === 0 && !isAddingGrade && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">
                    {isSuperAdmin
                      ? 'Click "+ Add Grade" above to create a branch grade right now.'
                      : 'Ask a Super Admin to add grades in Provinces, Areas, Grades.'}
                  </span>
                )}

                {isSuperAdmin && isAddingGrade && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 space-y-2.5">
                    <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200">
                      New Branch Grade
                    </div>
                    {gradeCreateError && (
                      <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-200 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{gradeCreateError}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="quick-grade-name" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 mb-1">
                          Grade <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="quick-grade-name"
                          type="text"
                          maxLength={40}
                          value={newGradeName}
                          onChange={e => setNewGradeName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleQuickCreateGrade();
                            }
                          }}
                          placeholder="e.g. A, B, C"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black px-2.5 py-1.5 text-xs text-slate-800 dark:text-white hc-amber:text-amber-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="quick-grade-category" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 mb-1">
                          Category <span className="text-slate-400 font-normal">(Optional)</span>
                        </label>
                        <input
                          id="quick-grade-category"
                          type="text"
                          maxLength={80}
                          value={newGradeCategory}
                          onChange={e => setNewGradeCategory(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleQuickCreateGrade();
                            }
                          }}
                          placeholder="e.g. Super Grade"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black px-2.5 py-1.5 text-xs text-slate-800 dark:text-white hc-amber:text-amber-100 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingGrade(false);
                          setGradeCreateError(null);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 hc-dark:border-white hc-amber:border-amber-400 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickCreateGrade()}
                        disabled={isSavingGrade}
                        className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {isSavingGrade ? 'Saving...' : 'Save & Select'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Physical Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  placeholder="e.g. No. 22, Dalada Veediya, Kandy"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              {/* Google Maps Location Link */}
              <div className="p-3 bg-blue-50/60 dark:bg-blue-950/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-blue-200 dark:border-blue-800 hc-dark:border-white hc-amber:border-amber-400 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block font-bold text-blue-900 dark:text-blue-200 hc-dark:text-white hc-amber:text-amber-200 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 hc-amber:text-amber-300" />
                    <span>Google Maps Location Link / URL</span>
                  </label>
                  {mapLink.trim() && (
                    <a
                      href={mapLink.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-blue-600 dark:text-blue-300 hc-amber:text-amber-300 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                    >
                      <span>Test Link</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <input
                  type="url"
                  value={mapLink}
                  onChange={e => setMapLink(e.target.value)}
                  placeholder="https://maps.app.goo.gl/... or https://maps.google.com/?q=..."
                  className="w-full rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-800 dark:text-white font-mono text-[11px] focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                <p className="text-[10px] text-blue-700/80 dark:text-blue-300/80 hc-dark:text-neutral-300 hc-amber:text-amber-200/80">
                  Paste the Google Maps share link or location URL. Staff will see a Directions button linked directly to this location.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Telephone Number</label>
                  <input
                    type="text"
                    value={telephone}
                    onChange={e => setTelephone(e.target.value)}
                    placeholder="e.g. +94 81 2223400"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white font-mono focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 block">Syncs to caller dialer on click</span>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Email Address</label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="kandy@bank.lk"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">Notes / Operating Hub Info</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. Central Province Regional Operations Center"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-800 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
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
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-semibold shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {isSaving ? 'Saving...' : editingBranch ? 'Update Branch' : 'Add Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isAdmin && (
        <ConfirmationModal
          isOpen={!!branchToDelete}
          onClose={() => setBranchToDelete(null)}
          onConfirm={confirmDeleteBranch}
          title="Delete Branch"
          message={`Are you sure you want to remove "${branchToDelete?.name}" (${branchToDelete?.branchCode}) from the branch network?`}
          confirmText="Delete Branch"
          variant="danger"
          isLoading={isDeleting}
        />
      )}
    </div>
  );
};
