import React, { useState, useEffect, useMemo } from 'react';
import {
  MapPin,
  Map as MapIcon,
  Award,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  X,
  Building2,
} from 'lucide-react';
import { Area, Branch, BranchGrade, Province } from '../types';
import { useAuth } from '../context/AuthContext';
import {
  buildCatalogId,
  deleteArea,
  deleteGrade,
  deleteProvince,
  saveArea,
  saveGrade,
  saveProvince,
  subscribeToAreas,
  subscribeToGrades,
  subscribeToProvinces,
} from '../services/locationCatalogService';
import { subscribeToBranches } from '../utils/branchRoleManager';
import { recordAuditLog } from '../utils/auditLogger';
import { ModernSelect, ModernSelectOption } from './ModernSelect';
import { ConfirmationModal } from './ConfirmationModal';
import { TableSkeleton, MobileCardListSkeleton } from './Skeleton';

type CatalogTab = 'provinces' | 'areas' | 'grades';

type DeleteTarget =
  | { type: 'province'; item: Province; areaCount: number; branchCount: number }
  | { type: 'area'; item: Area; branchCount: number }
  | { type: 'grade'; item: BranchGrade; branchCount: number };

export const LocationCatalogManagement: React.FC = () => {
  const { isSuperAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState<CatalogTab>('provinces');
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [grades, setGrades] = useState<BranchGrade[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);

  const [loadingProvinces, setLoadingProvinces] = useState(true);
  const [loadingAreas, setLoadingAreas] = useState(true);
  const [loadingGrades, setLoadingGrades] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [areaProvinceFilter, setAreaProvinceFilter] = useState('');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Province form state
  const [editingProvince, setEditingProvince] = useState<Province | null>(null);
  const [provinceName, setProvinceName] = useState('');
  const [provinceCode, setProvinceCode] = useState('');

  // Area form state
  const [editingArea, setEditingArea] = useState<Area | null>(null);
  const [areaName, setAreaName] = useState('');
  const [areaProvinceId, setAreaProvinceId] = useState('');

  // Grade form state
  const [editingGrade, setEditingGrade] = useState<BranchGrade | null>(null);
  const [gradeValue, setGradeValue] = useState('');
  const [gradeCategory, setGradeCategory] = useState('');

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const unsubProv = subscribeToProvinces(
      (list) => {
        setProvinces(list);
        setLoadingProvinces(false);
      },
      (err) => {
        setErrorMsg(err.message || 'Failed to load provinces.');
        setLoadingProvinces(false);
      }
    );

    const unsubAreas = subscribeToAreas(
      (list) => {
        setAreas(list);
        setLoadingAreas(false);
      },
      (err) => {
        setErrorMsg(err.message || 'Failed to load areas.');
        setLoadingAreas(false);
      }
    );

    const unsubGrades = subscribeToGrades(
      (list) => {
        setGrades(list);
        setLoadingGrades(false);
      },
      (err) => {
        setErrorMsg(err.message || 'Failed to load grades.');
        setLoadingGrades(false);
      }
    );

    const unsubBranches = subscribeToBranches(setBranches);

    return () => {
      unsubProv();
      unsubAreas();
      unsubGrades();
      unsubBranches();
    };
  }, []);

  const flashSuccess = (message: string) => {
    setErrorMsg(null);
    setSuccessMsg(message);
    window.setTimeout(() => {
      setSuccessMsg((prev) => (prev === message ? null : prev));
    }, 4000);
  };

  const provinceById = useMemo(() => {
    const map = new Map<string, Province>();
    provinces.forEach((p) => map.set(p.id, p));
    return map;
  }, [provinces]);

  const areasByProvinceCount = useMemo(() => {
    const counts = new Map<string, number>();
    areas.forEach((a) => {
      counts.set(a.provinceId, (counts.get(a.provinceId) || 0) + 1);
    });
    return counts;
  }, [areas]);

  const branchesByProvinceCount = useMemo(() => {
    const counts = new Map<string, number>();
    branches.forEach((b) => {
      if (b.provinceId) counts.set(b.provinceId, (counts.get(b.provinceId) || 0) + 1);
    });
    return counts;
  }, [branches]);

  const branchesByAreaCount = useMemo(() => {
    const counts = new Map<string, number>();
    branches.forEach((b) => {
      if (b.areaId) counts.set(b.areaId, (counts.get(b.areaId) || 0) + 1);
    });
    return counts;
  }, [branches]);

  const branchesByGradeCount = useMemo(() => {
    const counts = new Map<string, number>();
    branches.forEach((b) => {
      if (b.gradeId) counts.set(b.gradeId, (counts.get(b.gradeId) || 0) + 1);
    });
    return counts;
  }, [branches]);

  const provinceSelectOptions: ModernSelectOption[] = useMemo(
    () =>
      provinces.map((p) => ({
        value: p.id,
        label: p.name,
        code: p.code,
        searchText: `${p.name} ${p.code}`,
      })),
    [provinces]
  );

  const areaFilterOptions: ModernSelectOption[] = useMemo(
    () => [
      { value: '', label: 'All Provinces' },
      ...provinceSelectOptions,
    ],
    [provinceSelectOptions]
  );

  const filteredProvinces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return provinces;
    return provinces.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q)
    );
  }, [provinces, searchQuery]);

  const filteredAreas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return areas.filter((a) => {
      if (areaProvinceFilter && a.provinceId !== areaProvinceFilter) return false;
      if (!q) return true;
      const prov = provinceById.get(a.provinceId);
      const provText = `${prov?.name || a.provinceName || ''} ${prov?.code || ''}`.toLowerCase();
      return a.name.toLowerCase().includes(q) || provText.includes(q);
    });
  }, [areas, areaProvinceFilter, searchQuery, provinceById]);

  const filteredGrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return grades;
    return grades.filter(
      (g) =>
        g.grade.toLowerCase().includes(q) ||
        (g.category && g.category.toLowerCase().includes(q))
    );
  }, [grades, searchQuery]);

  const isLoadingCurrent =
    activeTab === 'provinces'
      ? loadingProvinces
      : activeTab === 'areas'
      ? loadingAreas
      : loadingGrades;

  const openCreateModal = () => {
    if (!isSuperAdmin) return;
    setFormError(null);
    setEditingProvince(null);
    setEditingArea(null);
    setEditingGrade(null);

    if (activeTab === 'provinces') {
      setProvinceName('');
      setProvinceCode('');
    } else if (activeTab === 'areas') {
      setAreaName('');
      setAreaProvinceId(areaProvinceFilter || provinces[0]?.id || '');
    } else {
      setGradeValue('');
      setGradeCategory('');
    }
    setIsModalOpen(true);
  };

  const openEditProvince = (item: Province) => {
    if (!isSuperAdmin) return;
    setActiveTab('provinces');
    setFormError(null);
    setEditingProvince(item);
    setProvinceName(item.name);
    setProvinceCode(item.code);
    setIsModalOpen(true);
  };

  const openEditArea = (item: Area) => {
    if (!isSuperAdmin) return;
    setActiveTab('areas');
    setFormError(null);
    setEditingArea(item);
    setAreaName(item.name);
    setAreaProvinceId(item.provinceId);
    setIsModalOpen(true);
  };

  const openEditGrade = (item: BranchGrade) => {
    if (!isSuperAdmin) return;
    setActiveTab('grades');
    setFormError(null);
    setEditingGrade(item);
    setGradeValue(item.grade);
    setGradeCategory(item.category || '');
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || isSaving) return;
    setFormError(null);

    if (activeTab === 'provinces') {
      const cleanName = provinceName.trim();
      const cleanCode = provinceCode.trim().toUpperCase();
      if (!cleanName) {
        setFormError('Please enter a province name.');
        return;
      }
      if (!cleanCode) {
        setFormError('Please enter a province code.');
        return;
      }
      if (cleanCode.length > 24) {
        setFormError('Province code must be 24 characters or fewer.');
        return;
      }
      const dupCode = provinces.find(
        (p) => p.code.toUpperCase() === cleanCode && p.id !== editingProvince?.id
      );
      if (dupCode) {
        setFormError(`Code "${cleanCode}" is already used by ${dupCode.name}.`);
        return;
      }
      const dupName = provinces.find(
        (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase() && p.id !== editingProvince?.id
      );
      if (dupName) {
        setFormError(`Province "${cleanName}" already exists.`);
        return;
      }

      setIsSaving(true);
      try {
        const saved = await saveProvince({
          id: editingProvince?.id || buildCatalogId('prov', cleanCode),
          name: cleanName,
          code: cleanCode,
          createdAt: editingProvince?.createdAt,
        });
        await recordAuditLog({
          action: editingProvince ? 'PROVINCE_UPDATE' : 'PROVINCE_CREATE',
          actionLabel: editingProvince ? 'Updated Province' : 'Added Province',
          targetType: 'province',
          targetId: saved.id,
          targetDescription: `${saved.name} (${saved.code})`,
          beforeState: editingProvince || undefined,
          afterState: saved,
        });
        setIsModalOpen(false);
        flashSuccess(`Province "${saved.name}" (${saved.code}) ${editingProvince ? 'updated' : 'added'}.`);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Failed to save province.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (activeTab === 'areas') {
      const cleanName = areaName.trim();
      const selectedProv = provinceById.get(areaProvinceId);
      if (!cleanName) {
        setFormError('Please enter an area name.');
        return;
      }
      if (!areaProvinceId || !selectedProv) {
        setFormError('Please select a province for this area.');
        return;
      }
      const dupArea = areas.find(
        (a) =>
          a.provinceId === areaProvinceId &&
          a.name.trim().toLowerCase() === cleanName.toLowerCase() &&
          a.id !== editingArea?.id
      );
      if (dupArea) {
        setFormError(`Area "${cleanName}" already exists in ${selectedProv.name}.`);
        return;
      }

      setIsSaving(true);
      try {
        const saved = await saveArea({
          id: editingArea?.id || buildCatalogId('area', cleanName),
          name: cleanName,
          provinceId: selectedProv.id,
          provinceName: selectedProv.name,
          createdAt: editingArea?.createdAt,
        });
        await recordAuditLog({
          action: editingArea ? 'AREA_UPDATE' : 'AREA_CREATE',
          actionLabel: editingArea ? 'Updated Area' : 'Added Area',
          targetType: 'area',
          targetId: saved.id,
          targetDescription: `${saved.name} · ${selectedProv.name}`,
          beforeState: editingArea || undefined,
          afterState: saved,
        });
        setIsModalOpen(false);
        flashSuccess(`Area "${saved.name}" ${editingArea ? 'updated' : 'added'} under ${selectedProv.name}.`);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Failed to save area.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    // Grades tab
    const cleanGrade = gradeValue.trim();
    const cleanCategory = gradeCategory.trim();
    if (!cleanGrade) {
      setFormError('Please enter a grade (e.g., A, B, C).');
      return;
    }
    if (cleanGrade.length > 40) {
      setFormError('Grade must be 40 characters or fewer.');
      return;
    }
    if (cleanCategory.length > 80) {
      setFormError('Category must be 80 characters or fewer.');
      return;
    }
    const dupGrade = grades.find(
      (g) =>
        g.grade.trim().toLowerCase() === cleanGrade.toLowerCase() &&
        (g.category || '').trim().toLowerCase() === cleanCategory.toLowerCase() &&
        g.id !== editingGrade?.id
    );
    if (dupGrade) {
      setFormError(
        cleanCategory
          ? `Grade "${cleanGrade}" with category "${cleanCategory}" already exists.`
          : `Grade "${cleanGrade}" already exists.`
      );
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveGrade({
        id: editingGrade?.id || buildCatalogId('grd', cleanGrade),
        grade: cleanGrade,
        category: cleanCategory || undefined,
        createdAt: editingGrade?.createdAt,
      });
      await recordAuditLog({
        action: editingGrade ? 'GRADE_UPDATE' : 'GRADE_CREATE',
        actionLabel: editingGrade ? 'Updated Grade' : 'Added Grade',
        targetType: 'grade',
        targetId: saved.id,
        targetDescription: saved.category ? `${saved.grade} (${saved.category})` : saved.grade,
        beforeState: editingGrade || undefined,
        afterState: saved,
      });
      setIsModalOpen(false);
      flashSuccess(`Grade "${saved.grade}" ${editingGrade ? 'updated' : 'added'}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save grade.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isSuperAdmin || !deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      if (deleteTarget.type === 'province') {
        await deleteProvince(deleteTarget.item.id);
        await recordAuditLog({
          action: 'PROVINCE_DELETE',
          actionLabel: 'Deleted Province',
          targetType: 'province',
          targetId: deleteTarget.item.id,
          targetDescription: `${deleteTarget.item.name} (${deleteTarget.item.code})`,
          beforeState: deleteTarget.item,
        });
        flashSuccess(`Province "${deleteTarget.item.name}" deleted.`);
      } else if (deleteTarget.type === 'area') {
        await deleteArea(deleteTarget.item.id);
        await recordAuditLog({
          action: 'AREA_DELETE',
          actionLabel: 'Deleted Area',
          targetType: 'area',
          targetId: deleteTarget.item.id,
          targetDescription: `${deleteTarget.item.name}`,
          beforeState: deleteTarget.item,
        });
        flashSuccess(`Area "${deleteTarget.item.name}" deleted.`);
      } else {
        await deleteGrade(deleteTarget.item.id);
        await recordAuditLog({
          action: 'GRADE_DELETE',
          actionLabel: 'Deleted Grade',
          targetType: 'grade',
          targetId: deleteTarget.item.id,
          targetDescription: deleteTarget.item.category
            ? `${deleteTarget.item.grade} (${deleteTarget.item.category})`
            : deleteTarget.item.grade,
          beforeState: deleteTarget.item,
        });
        flashSuccess(`Grade "${deleteTarget.item.grade}" deleted.`);
      }
      setDeleteTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete item.');
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString();
  };

  if (!isSuperAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-6 sm:p-8 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black text-center space-y-3">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-300 flex items-center justify-center border border-amber-200 dark:border-amber-800">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">
          Super Admin Access Required
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
          Only Super Admins can create, edit, or remove Provinces, Areas, and Grades.
        </p>
      </div>
    );
  }

  const addButtonLabel =
    activeTab === 'provinces'
      ? 'Add Province'
      : activeTab === 'areas'
      ? 'Add Area'
      : 'Add Grade';

  const tabs: { id: CatalogTab; label: string; count: number; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'provinces', label: 'Provinces', count: provinces.length, icon: MapIcon },
    { id: 'areas', label: 'Areas', count: areas.length, icon: MapPin },
    { id: 'grades', label: 'Grades', count: grades.length, icon: Award },
  ];

  const deleteDetails = deleteTarget
    ? deleteTarget.type === 'province'
      ? [
          { label: 'Province', value: deleteTarget.item.name },
          { label: 'Code', value: deleteTarget.item.code },
          ...(deleteTarget.areaCount > 0
            ? [{ label: 'Assigned Areas', value: String(deleteTarget.areaCount), showCaution: true }]
            : []),
          ...(deleteTarget.branchCount > 0
            ? [{ label: 'Linked Branches', value: String(deleteTarget.branchCount), showCaution: true }]
            : []),
        ]
      : deleteTarget.type === 'area'
      ? [
          { label: 'Area', value: deleteTarget.item.name },
          {
            label: 'Province',
            value: provinceById.get(deleteTarget.item.provinceId)?.name || deleteTarget.item.provinceName || '—',
          },
          ...(deleteTarget.branchCount > 0
            ? [{ label: 'Linked Branches', value: String(deleteTarget.branchCount), showCaution: true }]
            : []),
        ]
      : [
          { label: 'Grade', value: deleteTarget.item.grade },
          { label: 'Category', value: deleteTarget.item.category || 'None' },
          ...(deleteTarget.branchCount > 0
            ? [{ label: 'Linked Branches', value: String(deleteTarget.branchCount), showCaution: true }]
            : []),
        ]
    : undefined;

  const deleteWarningSuffix =
    deleteTarget?.type === 'province' && (deleteTarget.areaCount > 0 || deleteTarget.branchCount > 0)
      ? ' Existing areas or branches linked to this province will keep their stored reference until reassigned.'
      : deleteTarget?.type === 'area' && deleteTarget.branchCount > 0
      ? ' Existing branches linked to this area will keep their stored reference until reassigned.'
      : deleteTarget?.type === 'grade' && deleteTarget.branchCount > 0
      ? ' Existing branches assigned this grade will keep their stored reference until reassigned.'
      : '';

  return (
    <div className="space-y-5 pb-16">
      {/* Header Panel */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300 shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight truncate">
                  Provinces, Areas &amp; Grades
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 mt-0.5">
                  Super Admin directory &middot; Configure branch provinces, linked areas, and branch grades.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-dark:hover:bg-neutral-200 hc-amber:bg-amber-400 hc-amber:text-black hc-amber:hover:bg-amber-300 hc-light:bg-black hc-light:text-white text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{addButtonLabel}</span>
          </button>
        </div>

        {/* Segmented Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Catalog sections"
          className="mt-5 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-neutral-950 border border-slate-200/70 dark:border-slate-700/70 hc-dark:border-white/40 hc-amber:border-amber-400/50"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSearchQuery('');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer min-w-0 ${
                  isActive
                    ? 'bg-white dark:bg-slate-900 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hc-dark:text-neutral-200 hc-amber:text-amber-200 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] shrink-0 ${
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400 hc-dark:text-black hc-amber:text-black hc-light:text-white'
                      : 'text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Filter Row */}
        <div className={`mt-4 grid grid-cols-1 gap-2.5 ${activeTab === 'areas' && provinces.length > 0 ? 'sm:grid-cols-3' : ''}`}>
          <div className={`relative ${activeTab === 'areas' && provinces.length > 0 ? 'sm:col-span-2' : ''}`}>
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500 hc-amber:text-amber-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'provinces'
                  ? 'Search provinces by name or code...'
                  : activeTab === 'areas'
                  ? 'Search areas by name or province...'
                  : 'Search grades or categories...'
              }
              className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black bg-white dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black pl-10 pr-8 text-xs text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {activeTab === 'areas' && provinces.length > 0 && (
            <ModernSelect
              options={areaFilterOptions}
              value={areaProvinceFilter}
              onChange={setAreaProvinceFilter}
              modalTitle="Filter by Province"
              placeholder="All Provinces"
              size="sm"
              ariaLabel="Filter areas by province"
              icon={<MapIcon className="w-3.5 h-3.5" />}
            />
          )}
        </div>
      </div>

      {/* Feedback Banners */}
      {successMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-semibold min-w-0 break-words [overflow-wrap:anywhere]">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <span className="font-medium min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ---------------- MOBILE LIST ---------------- */}
      <div className="md:hidden space-y-2.5">
        {isLoadingCurrent ? (
          <MobileCardListSkeleton count={4} />
        ) : activeTab === 'provinces' ? (
          filteredProvinces.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-3">
              <MapIcon className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                  {searchQuery ? 'No matching provinces' : 'No provinces added yet'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {searchQuery ? 'Try adjusting your search.' : 'Add provinces with a name and code to organize areas and branches.'}
                </p>
              </div>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Province</span>
                </button>
              )}
            </div>
          ) : (
            filteredProvinces.map((p) => {
              const areaCount = areasByProvinceCount.get(p.id) || 0;
              const branchCount = branchesByProvinceCount.get(p.id) || 0;
              return (
                <div
                  key={p.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                        {p.name}
                      </h3>
                      <span className="font-mono tabular-nums text-xs font-semibold text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300 shrink-0">
                        {p.code}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 tabular-nums">
                      {areaCount} {areaCount === 1 ? 'area' : 'areas'} &middot; {branchCount} {branchCount === 1 ? 'branch' : 'branches'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditProvince(p)}
                      aria-label={`Edit ${p.name}`}
                      className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ type: 'province', item: p, areaCount, branchCount })}
                      aria-label={`Delete ${p.name}`}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : activeTab === 'areas' ? (
          filteredAreas.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-3">
              <MapPin className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                  {searchQuery || areaProvinceFilter ? 'No matching areas' : 'No areas added yet'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {provinces.length === 0
                    ? 'Add a province first before creating areas.'
                    : searchQuery || areaProvinceFilter
                    ? 'Try adjusting your search or province filter.'
                    : 'Assign areas to provinces so branches can filter them accurately.'}
                </p>
              </div>
              {provinces.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('provinces')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Go to Provinces</span>
                </button>
              ) : !searchQuery && !areaProvinceFilter ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Area</span>
                </button>
              ) : null}
            </div>
          ) : (
            filteredAreas.map((a) => {
              const prov = provinceById.get(a.provinceId);
              const branchCount = branchesByAreaCount.get(a.id) || 0;
              return (
                <div
                  key={a.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                      {a.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 tabular-nums">
                      <span>{prov?.name || a.provinceName || 'Unlinked province'}</span>
                      {prov?.code ? <span className="font-mono ml-1">({prov.code})</span> : null}
                      <span> &middot; {branchCount} {branchCount === 1 ? 'branch' : 'branches'}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditArea(a)}
                      aria-label={`Edit ${a.name}`}
                      className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ type: 'area', item: a, branchCount })}
                      aria-label={`Delete ${a.name}`}
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : filteredGrades.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-3">
            <Award className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                {searchQuery ? 'No matching grades' : 'No grades added yet'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {searchQuery ? 'Try adjusting your search.' : 'Add grades such as A, B, or C with an optional category.'}
              </p>
            </div>
            {!searchQuery && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add First Grade</span>
              </button>
            )}
          </div>
        ) : (
          filteredGrades.map((g) => {
            const branchCount = branchesByGradeCount.get(g.id) || 0;
            return (
              <div
                key={g.id}
                className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black flex items-start justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                    {g.grade}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 tabular-nums">
                    {g.category || 'No category specified'} &middot; {branchCount} {branchCount === 1 ? 'branch' : 'branches'}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditGrade(g)}
                    aria-label={`Edit grade ${g.grade}`}
                    className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget({ type: 'grade', item: g, branchCount })}
                    aria-label={`Delete grade ${g.grade}`}
                    className="p-2 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ---------------- DESKTOP TABLE ---------------- */}
      <div className="hidden md:block rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
        {isLoadingCurrent ? (
          <div className="p-4">
            <TableSkeleton rows={5} cols={4} colWidths={['w-44', 'w-28', 'w-24', 'w-20']} />
          </div>
        ) : activeTab === 'provinces' ? (
          filteredProvinces.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <MapIcon className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                  {searchQuery ? 'No matching provinces' : 'No provinces added yet'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {searchQuery ? 'Try adjusting your search query.' : 'Create provinces with a name and code to organize branch areas.'}
                </p>
              </div>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add First Province</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 text-slate-500 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 font-semibold uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4">Province Name</th>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4 text-right">Areas</th>
                    <th className="py-3 px-4 text-right">Branches</th>
                    <th className="py-3 px-4">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30">
                  {filteredProvinces.map((p) => {
                    const areaCount = areasByProvinceCount.get(p.id) || 0;
                    const branchCount = branchesByProvinceCount.get(p.id) || 0;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/30 transition">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm">
                          {p.name}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums font-semibold text-indigo-700 dark:text-indigo-300 hc-amber:text-amber-300">
                          {p.code}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {areaCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {branchCount}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDate(p.updatedAt || p.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditProvince(p)}
                              aria-label={`Edit ${p.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              title="Edit Province"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'province', item: p, areaCount, branchCount })}
                              aria-label={`Delete ${p.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                              title="Delete Province"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'areas' ? (
          filteredAreas.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <MapPin className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                  {searchQuery || areaProvinceFilter ? 'No matching areas' : 'No areas added yet'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {provinces.length === 0
                    ? 'Create at least one province first before adding areas.'
                    : searchQuery || areaProvinceFilter
                    ? 'Try adjusting your search or province filter.'
                    : 'Assign areas to provinces so branches only show relevant areas.'}
                </p>
              </div>
              {provinces.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('provinces')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Go to Provinces</span>
                </button>
              ) : !searchQuery && !areaProvinceFilter ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add First Area</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 text-slate-500 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 font-semibold uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4">Area Name</th>
                    <th className="py-3 px-4">Province</th>
                    <th className="py-3 px-4 text-right">Branches</th>
                    <th className="py-3 px-4">Updated</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30">
                  {filteredAreas.map((a) => {
                    const prov = provinceById.get(a.provinceId);
                    const branchCount = branchesByAreaCount.get(a.id) || 0;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/30 transition">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm">
                          {a.name}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300 hc-amber:text-amber-200">
                          <span>{prov?.name || a.provinceName || 'Unlinked province'}</span>
                          {prov?.code ? (
                            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 ml-1.5">
                              {prov.code}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {branchCount}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDate(a.updatedAt || a.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditArea(a)}
                              aria-label={`Edit ${a.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              title="Edit Area"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'area', item: a, branchCount })}
                              aria-label={`Delete ${a.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                              title="Delete Area"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredGrades.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Award className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                {searchQuery ? 'No matching grades' : 'No grades added yet'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {searchQuery ? 'Try adjusting your search query.' : 'Add grades (e.g., A, B, C) with an optional category (e.g., Super Grade).'}
              </p>
            </div>
            {!searchQuery && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Grade</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 text-slate-500 dark:text-slate-300 hc-dark:text-white hc-amber:text-amber-200 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="py-3 px-4">Grade</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Branches</th>
                  <th className="py-3 px-4">Updated</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30">
                {filteredGrades.map((g) => {
                  const branchCount = branchesByGradeCount.get(g.id) || 0;
                  return (
                    <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/30 transition">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm">
                        {g.grade}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 hc-amber:text-amber-200">
                        {g.category || <span className="text-slate-400 dark:text-slate-500">—</span>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {branchCount}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatDate(g.updatedAt || g.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditGrade(g)}
                            aria-label={`Edit grade ${g.grade}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                            title="Edit Grade"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: 'grade', item: g, branchCount })}
                            aria-label={`Delete grade ${g.grade}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                            title="Delete Grade"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) handleCloseModal();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="relative w-full max-w-md modal-panel-safe max-h-[92dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black"
          >
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/60 hc-amber:text-amber-300 shrink-0">
                  {activeTab === 'provinces' ? (
                    <MapIcon className="w-4 h-4" />
                  ) : activeTab === 'areas' ? (
                    <MapPin className="w-4 h-4" />
                  ) : (
                    <Award className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                    {activeTab === 'provinces'
                      ? editingProvince
                        ? 'Edit Province'
                        : 'Add Province'
                      : activeTab === 'areas'
                      ? editingArea
                        ? 'Edit Area'
                        : 'Add Area'
                      : editingGrade
                      ? 'Edit Grade'
                      : 'Add Grade'}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activeTab === 'provinces'
                      ? 'Define province name and short code.'
                      : activeTab === 'areas'
                      ? 'Assign this area to an existing province.'
                      : 'Category is optional (e.g., Super Grade).'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere]">{formError}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="mt-4 space-y-4 text-xs">
              {activeTab === 'provinces' && (
                <>
                  <div>
                    <label htmlFor="prov-name" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                      Province Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="prov-name"
                      type="text"
                      required
                      maxLength={120}
                      value={provinceName}
                      onChange={(e) => setProvinceName(e.target.value)}
                      placeholder="e.g. Western Province"
                      className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="prov-code" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                      Province Code <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="prov-code"
                      type="text"
                      required
                      maxLength={24}
                      value={provinceCode}
                      onChange={(e) => setProvinceCode(e.target.value.toUpperCase())}
                      placeholder="e.g. WP"
                      className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-slate-900 dark:text-white font-mono font-semibold uppercase focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}

              {activeTab === 'areas' && (
                <>
                  {provinces.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2">
                      <div className="flex items-start gap-2">
                        <Building2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>No provinces exist yet. Add at least one province before adding an area.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsModalOpen(false);
                          setActiveTab('provinces');
                        }}
                        className="font-semibold underline cursor-pointer"
                      >
                        Switch to Provinces tab
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="area-name" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                          Area Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          id="area-name"
                          type="text"
                          required
                          maxLength={120}
                          value={areaName}
                          onChange={(e) => setAreaName(e.target.value)}
                          placeholder="e.g. Colombo North"
                          className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="area-province" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                          Province <span className="text-rose-500">*</span>
                        </label>
                        <ModernSelect
                          id="area-province"
                          options={provinceSelectOptions}
                          value={areaProvinceId}
                          onChange={setAreaProvinceId}
                          modalTitle="Select Province"
                          placeholder="Select a province"
                          searchPlaceholder="Search provinces..."
                          icon={<MapIcon className="w-4 h-4" />}
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              {activeTab === 'grades' && (
                <>
                  <div>
                    <label htmlFor="grade-value" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                      Grade <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="grade-value"
                      type="text"
                      required
                      maxLength={40}
                      value={gradeValue}
                      onChange={(e) => setGradeValue(e.target.value)}
                      placeholder="e.g. A, B, C"
                      className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-slate-900 dark:text-white font-semibold focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="grade-category" className="block font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 mb-1">
                      Category <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="grade-category"
                      type="text"
                      maxLength={80}
                      value={gradeCategory}
                      onChange={(e) => setGradeCategory(e.target.value)}
                      placeholder="e.g. Super Grade"
                      className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-slate-900 dark:text-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/40 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || (activeTab === 'areas' && provinces.length === 0)}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSaving
                    ? 'Saving...'
                    : activeTab === 'provinces'
                    ? editingProvince
                      ? 'Update Province'
                      : 'Add Province'
                    : activeTab === 'areas'
                    ? editingArea
                      ? 'Update Area'
                      : 'Add Area'
                    : editingGrade
                    ? 'Update Grade'
                    : 'Add Grade'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={
          deleteTarget?.type === 'province'
            ? 'Delete Province'
            : deleteTarget?.type === 'area'
            ? 'Delete Area'
            : 'Delete Grade'
        }
        message={
          deleteTarget?.type === 'province'
            ? `Are you sure you want to delete "${deleteTarget.item.name}" (${deleteTarget.item.code})?${deleteWarningSuffix}`
            : deleteTarget?.type === 'area'
            ? `Are you sure you want to delete area "${deleteTarget.item.name}"?${deleteWarningSuffix}`
            : `Are you sure you want to delete grade "${deleteTarget?.item.grade}"?`
        }
        confirmText="Delete"
        variant="danger"
        isLoading={isDeleting}
        details={deleteDetails}
      />
    </div>
  );
};
