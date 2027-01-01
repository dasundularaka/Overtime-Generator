import React, { useState, useEffect, useMemo } from 'react';
import {
  History,
  FileText,
  Printer,
  Download,
  Trash2,
  Copy,
  Edit,
  Search,
  Eye,
  Calendar,
  Clock,
  Filter,
  Lock,
} from 'lucide-react';
import {
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
  deleteDoc,
  doc,
  setDoc,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { handleFirestoreError, OperationType } from '../firebase/errors';
import { showIslandNotification } from '../utils/dynamicIslandBus';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';
import { ClaimRecord, TemplateConfig, Branch } from '../types';
import { getActiveTemplate, deleteClaim } from '../utils/storage';
import { resolveTemplateForClaimType } from '../utils/defaultTemplate';
import { recordAuditLog } from '../utils/auditLogger';
import { generateOvertimePdf, printPdfDocument } from '../utils/pdfGenerator';
import { PDFPreviewModal } from './PDFPreviewModal';
import { ConfirmationModal } from './ConfirmationModal';
import { MONTH_NAMES } from '../utils/timeCalculations';
import { useAuth } from '../context/AuthContext';
import { subscribeToTemplates } from '../services/templateService';
import { subscribeToBranches } from '../utils/branchRoleManager';
import { Banknote, CheckCircle2, ChevronRight, ChevronDown, X, ExternalLink, User, Building2, Hash, Layers, Loader2 } from 'lucide-react';
import { TableSkeleton, MobileCardListSkeleton } from './Skeleton';
import { ModernSelect } from './ModernSelect';
import { FilterPopoverButton } from './FilterPopoverButton';

interface ClaimHistoryProps {
  onEditClaim: (claim: ClaimRecord) => void;
  onNavigateToNewClaim: () => void;
}

export const ClaimHistory: React.FC<ClaimHistoryProps> = ({
  onEditClaim,
  onNavigateToNewClaim,
}) => {
  const { currentUser, userProfile, isAdmin, isSuperAdmin } = useAuth();
  const isOpUser = userProfile?.claimType === 'OP';
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<TemplateConfig[]>([getActiveTemplate()]);
  const [branches, setBranches] = useState<Branch[]>([]);

  useEffect(() => {
    const unsub = subscribeToTemplates(list => {
      if (list.length > 0) setTemplates(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToBranches(list => {
      setBranches(list);
    });
    return () => unsub();
  }, []);

  const resolveTemplate = (claim?: ClaimRecord | null): TemplateConfig => {
    if (!claim) return templates[0] || getActiveTemplate();
    if (claim.claimType === 'OT' || claim.claimType === 'OP') {
      return resolveTemplateForClaimType(claim.claimType, templates);
    }
    return (
      templates.find(t => t.id === claim.templateId) ||
      templates.find(t => t.isDefault) ||
      templates[0] ||
      getActiveTemplate()
    );
  };

  const [searchQuery, setSearchQuery] = useState('');
  // Scope: 'MY_CLAIMS' shows only own claims. 'BRANCH_CLAIMS' allows admins to browse branch timesheets.
  const [historyScope, setHistoryScope] = useState<'MY_CLAIMS' | 'BRANCH_CLAIMS'>('MY_CLAIMS');
  // For Super Admin in BRANCH_CLAIMS mode:
  const [selectedBranchName, setSelectedBranchName] = useState<string>('ALL');
  const [selectedBranchCode, setSelectedBranchCode] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [selectedYear, setSelectedYear] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SUBMITTED' | 'DRAFTS'>('ALL');

  // Preview Modal
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewPdfBlob, setPreviewPdfBlob] = useState<Blob | null>(null);
  const [previewFilename, setPreviewFilename] = useState<string>('');
  const [previewClaimType, setPreviewClaimType] = useState<'OT' | 'OP'>('OT');
  const [viewingClaim, setViewingClaim] = useState<ClaimRecord | null>(null);
  const [selectedMobileClaim, setSelectedMobileClaim] = useState<ClaimRecord | null>(null);

  // Confirmation Modal & Action Feedback
  const [claimToDelete, setClaimToDelete] = useState<ClaimRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [claimToDuplicate, setClaimToDuplicate] = useState<ClaimRecord | null>(null);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMessage) return;
    const lower = toastMessage.toLowerCase();
    const isErr =
      lower.includes('failed') ||
      lower.includes('error') ||
      lower.includes('unable') ||
      lower.includes('cannot') ||
      lower.includes('denied') ||
      lower.includes('invalid');
    const isInfo =
      lower.includes('processing') ||
      lower.includes('generating') ||
      lower.includes('preparing');
    showIslandNotification({
      title: toastMessage,
      tone: isErr ? 'error' : isInfo ? 'info' : 'success',
      label: isErr ? 'Error' : isInfo ? 'Working' : 'Done',
    });
    setToastMessage(null);
  }, [toastMessage]);

  // Bulk Selection State
  const [selectedClaimIds, setSelectedClaimIds] = useState<string[]>([]);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkPrinting, setIsBulkPrinting] = useState(false);

  const revokeBlobUrl = (url: string | null | undefined) => {
    if (url && url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }
  };

  useEffect(() => {
    return () => {
      revokeBlobUrl(previewPdfUrl);
    };
  }, [previewPdfUrl]);

  // Chronological period calculation helper: latest month & year first (e.g. 202611 > 202610 > 202512)
  const getClaimPeriodSortValue = (c: ClaimRecord): number => {
    const year = typeof c.year === 'number' && !isNaN(c.year)
      ? c.year
      : (parseInt(String(c.year || 0), 10) || 0);
    let monthIdx = -1;
    if (typeof c.month === 'string') {
      const cleanMonth = c.month.trim().toLowerCase();
      monthIdx = MONTH_NAMES.findIndex(m => m.toLowerCase() === cleanMonth);
      if (monthIdx === -1) {
        const num = parseInt(cleanMonth, 10);
        if (!isNaN(num) && num >= 1 && num <= 12) {
          monthIdx = num - 1;
        }
      }
    } else if (typeof c.month === 'number') {
      monthIdx = c.month - 1;
    }
    if (monthIdx < 0) monthIdx = 0;
    return year * 100 + (monthIdx + 1);
  };

  const compareClaimsByPeriodDesc = (a: ClaimRecord, b: ClaimRecord): number => {
    // 1. Primary sort: Period (Year & Month) descending — latest month first
    const periodDiff = getClaimPeriodSortValue(b) - getClaimPeriodSortValue(a);
    if (periodDiff !== 0) return periodDiff;

    // 2. Secondary sort: within the same month, sort by latest update/creation/claim date descending
    const bDate = b.updatedAt || b.createdAt || b.claimDate || '';
    const aDate = a.updatedAt || a.createdAt || a.claimDate || '';
    const dateDiff = bDate.localeCompare(aDate);
    if (dateDiff !== 0) return dateDiff;

    // 3. Fallback: claim number
    return (b.claimNumber || '').localeCompare(a.claimNumber || '');
  };

  // Fetch claims from Firestore (Admins see all; Users see only their own)
  const fetchClaims = async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      if (isAdmin) {
        const q = collection(db, 'claims');
        const snap = await getDocs(q);
        const list: ClaimRecord[] = [];
        snap.forEach(d => {
          list.push(d.data() as ClaimRecord);
        });
        // Regular admins can only access claims from their same branch or their own claims; Super Admin can access all
        const branchFiltered = isSuperAdmin
          ? list
          : list.filter(c => isOwnClaim(c) || isSameBranch(c));
        branchFiltered.sort(compareClaimsByPeriodDesc);
        setClaims(branchFiltered);
      } else {
        const myUid = currentUser.uid;
        const myProfileId = userProfile?.id;
        const myPf = (userProfile?.employeeNumber || userProfile?.pfNumber || '').toUpperCase().trim();

        const claimMap = new Map<string, ClaimRecord>();

        // 1. Query by UID
        try {
          const snapUid = await getDocs(query(collection(db, 'claims'), where('userId', '==', myUid)));
          snapUid.forEach(d => claimMap.set(d.id, d.data() as ClaimRecord));
        } catch {}

        // 2. Query by userProfile.id if different
        if (myProfileId && myProfileId !== myUid) {
          try {
            const snapProf = await getDocs(query(collection(db, 'claims'), where('userId', '==', myProfileId)));
            snapProf.forEach(d => claimMap.set(d.id, d.data() as ClaimRecord));
          } catch {}
        }

        // 3. Query by PF Number
        if (myPf) {
          try {
            const snapPf = await getDocs(query(collection(db, 'claims'), where('employeeNumber', '==', myPf)));
            snapPf.forEach(d => {
              const c = d.data() as ClaimRecord;
              if (c.employeeNumber?.toUpperCase().trim() === myPf) {
                claimMap.set(d.id, c);
              }
            });
          } catch {}
        }

        // Strict isolation filter: ensure regular user never sees anyone else's claims
        const list = Array.from(claimMap.values()).filter(c => {
          const matchUid = c.userId === myUid || (myProfileId && c.userId === myProfileId);
          const matchPf = myPf && c.employeeNumber?.toUpperCase().trim() === myPf;
          return matchUid || matchPf;
        });

        list.sort(compareClaimsByPeriodDesc);
        setClaims(list);
      }
    } catch (err) {
      console.error('ClaimHistory claims fetch failed:', err);
      setToastMessage('Unable to sync claims right now. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const myUidKey = currentUser?.uid || '';
  const myProfileIdKey = userProfile?.id || '';
  const myPfKey = (userProfile?.employeeNumber || userProfile?.pfNumber || '').toUpperCase().trim();
  const myBranchKey = (userProfile?.branch || '').trim().toLowerCase();
  const myBranchCodeKey = (userProfile?.branchCode || '').trim().toLowerCase();

  useEffect(() => {
    if (!myUidKey && !myProfileIdKey) {
      setClaims([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubs: Array<() => void> = [];

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          collection(db, 'claims'),
          (snap) => {
            const list: ClaimRecord[] = [];
            snap.forEach((d) => {
              const data = d.data() as ClaimRecord;
              list.push({ ...data, id: data.id || d.id });
            });
            const branchFiltered = isSuperAdmin
              ? list
              : list.filter((c) => isOwnClaim(c) || isSameBranch(c));
            branchFiltered.sort(compareClaimsByPeriodDesc);
            setClaims(branchFiltered);
            setLoading(false);
          },
          (err) => {
            console.error('ClaimHistory live claims listener failed:', err);
            setToastMessage('Unable to sync claims right now. Please check your connection and try again.');
            setLoading(false);
          }
        )
      );
    } else {
      const buckets = new Map<string, Map<string, ClaimRecord>>();
      const publishOwnClaims = () => {
        const merged = new Map<string, ClaimRecord>();
        buckets.forEach((bucket) => {
          bucket.forEach((claim, id) => merged.set(id, claim));
        });
        const list = Array.from(merged.values()).filter((c) => {
          const matchUid =
            c.userId === myUidKey || (Boolean(myProfileIdKey) && c.userId === myProfileIdKey);
          const matchPf = Boolean(myPfKey) && c.employeeNumber?.toUpperCase().trim() === myPfKey;
          return matchUid || matchPf;
        });
        list.sort(compareClaimsByPeriodDesc);
        setClaims(list);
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
                const data = d.data() as ClaimRecord;
                nextMap.set(d.id, { ...data, id: data.id || d.id });
              });
              buckets.set(key, nextMap);
              publishOwnClaims();
            },
            (err) => {
              console.warn(`ClaimHistory user listener (${key}) notice:`, err);
              setLoading(false);
            }
          )
        );
      };

      if (myUidKey) {
        attachBucket('uid', query(collection(db, 'claims'), where('userId', '==', myUidKey)));
      }
      if (myProfileIdKey && myProfileIdKey !== myUidKey) {
        attachBucket('prof', query(collection(db, 'claims'), where('userId', '==', myProfileIdKey)));
      }
      if (myPfKey) {
        attachBucket('pf', query(collection(db, 'claims'), where('employeeNumber', '==', myPfKey)));
      }
      if (unsubs.length === 0) {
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
  }, [myUidKey, myProfileIdKey, myPfKey, myBranchKey, myBranchCodeKey, isAdmin, isSuperAdmin]);

  const handlePreviewPdf = async (claim: ClaimRecord) => {
    if (generatingPdfId) return;
    setGeneratingPdfId(claim.id);
    try {
      const templateToUse = resolveTemplate(claim);
      const { blob, url, filename } = await generateOvertimePdf(claim, templateToUse);
      revokeBlobUrl(previewPdfUrl);
      setPreviewPdfUrl(url);
      setPreviewPdfBlob(blob);
      setPreviewFilename(filename);
      setPreviewClaimType(claim.claimType === 'OP' ? 'OP' : 'OT');
      setIsPreviewOpen(true);
    } catch (err: any) {
      setToastMessage('Failed to generate preview PDF: ' + err.message);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setGeneratingPdfId(null);
    }
  };

  const handleDownloadPdf = async (claim: ClaimRecord) => {
    if (generatingPdfId) return;
    setGeneratingPdfId(claim.id);
    try {
      const templateToUse = resolveTemplate(claim);
      const { url, filename } = await generateOvertimePdf(claim, templateToUse);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => revokeBlobUrl(url), 10000);
    } catch (err: any) {
      setToastMessage('Failed to download PDF: ' + err.message);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setGeneratingPdfId(null);
    }
  };

  const handlePrint = async (claim: ClaimRecord) => {
    if (generatingPdfId) return;
    setGeneratingPdfId(claim.id);
    try {
      const templateToUse = resolveTemplate(claim);
      const { url } = await generateOvertimePdf(claim, templateToUse);
      printPdfDocument(url);
      setTimeout(() => revokeBlobUrl(url), 60000);
    } catch (err: any) {
      setToastMessage('Failed to print document: ' + err.message);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setGeneratingPdfId(null);
    }
  };

  const handleDuplicate = (claim: ClaimRecord) => {
    if (isDuplicating) return;
    setClaimToDuplicate(claim);
  };

  const confirmCommitDuplicate = async () => {
    if (!claimToDuplicate || isDuplicating) return;
    setIsDuplicating(true);
    const newId = 'clm_' + Date.now();
    const duplicated: ClaimRecord = {
      ...claimToDuplicate,
      id: newId,
      claimNumber: `CLM-${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`,
      claimDate: new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await setDoc(doc(db, 'claims', newId), sanitizeFirestoreData(duplicated));

      await recordAuditLog({
        action: 'CLAIM_DUPLICATE',
        actionLabel: duplicated.claimType === 'OP' ? 'Duplicated Out of Pocket Claim Sheet' : 'Duplicated Overtime Claim Timesheet',
        targetType: 'claim',
        targetId: newId,
        targetDescription: `${duplicated.claimNumber} (${duplicated.employeeName} - ${duplicated.month}/${duplicated.year})`,
        beforeState: {
          originalClaimNumber: claimToDuplicate.claimNumber,
          employeeName: claimToDuplicate.employeeName,
          month: claimToDuplicate.month,
          year: claimToDuplicate.year,
          totalHoursFormatted: claimToDuplicate.totalHoursFormatted,
          totalOtPayment: claimToDuplicate.totalOtPayment,
        },
        afterState: {
          newClaimNumber: duplicated.claimNumber,
          employeeName: duplicated.employeeName,
          month: duplicated.month,
          year: duplicated.year,
          totalHoursFormatted: duplicated.totalHoursFormatted,
          totalOtPayment: duplicated.totalOtPayment,
        },
        details: {
          originalClaimId: claimToDuplicate.id,
          month: duplicated.month,
          year: duplicated.year,
          totalHours: duplicated.totalHoursFormatted,
          totalOtPayment: duplicated.totalOtPayment,
        },
      });

      fetchClaims();
      setToastMessage('Claim duplicated successfully!');
      setClaimToDuplicate(null);
      setTimeout(() => setToastMessage(null), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `claims/${newId}`);
    } finally {
      setIsDuplicating(false);
    }
  };

  const confirmDeleteClaim = async () => {
    if (!claimToDelete) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'claims', claimToDelete.id));
      deleteClaim(claimToDelete.id);

      await recordAuditLog({
        action: 'CLAIM_DELETE',
        actionLabel: claimToDelete.claimType === 'OP' ? 'Deleted Out of Pocket Claim Sheet' : 'Deleted Overtime Claim Timesheet',
        targetType: 'claim',
        targetId: claimToDelete.id,
        targetDescription: `${claimToDelete.claimNumber} (${claimToDelete.employeeName} - ${claimToDelete.month}/${claimToDelete.year})`,
        beforeState: {
          claimNumber: claimToDelete.claimNumber,
          employeeName: claimToDelete.employeeName,
          month: claimToDelete.month,
          year: claimToDelete.year,
          totalHoursFormatted: claimToDelete.totalHoursFormatted,
          totalOtPayment: claimToDelete.totalOtPayment,
          branch: claimToDelete.branch,
          department: claimToDelete.department,
        },
        details: {
          month: claimToDelete.month,
          year: claimToDelete.year,
          totalHours: claimToDelete.totalHoursFormatted,
          totalOtPayment: claimToDelete.totalOtPayment,
          branch: claimToDelete.branch,
        },
      });

      fetchClaims();
      if (viewingClaim?.id === claimToDelete.id) {
        setViewingClaim(null);
      }
      setToastMessage(`Claim #${claimToDelete.claimNumber} deleted successfully.`);
      setClaimToDelete(null);
      setTimeout(() => setToastMessage(null), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `claims/${claimToDelete.id}`);
    } finally {
      setIsDeleting(false);
    }
  };

  // Helper to determine if a claim belongs to the logged-in user
  const isOwnClaim = (c: ClaimRecord) => {
    const myUid = (currentUser?.uid || '').trim();
    const myProfileId = (userProfile?.id || '').trim();
    const myPf = (userProfile?.employeeNumber || userProfile?.pfNumber || '').toUpperCase().trim();
    const claimUid = (c.userId || '').trim();
    const claimPf = (c.employeeNumber || '').toUpperCase().trim();
    if (myUid && claimUid && claimUid === myUid) return true;
    if (myProfileId && claimUid && claimUid === myProfileId) return true;
    if (myPf && claimPf && claimPf === myPf) {
      // Prevent admin cross-user claims carrying another user's UID from matching on a legacy shared PF number
      if (isAdmin && claimUid && claimUid !== myUid && claimUid !== myProfileId) {
        const myName = (userProfile?.name || '').trim().toLowerCase();
        const claimName = (c.employeeName || '').trim().toLowerCase();
        if (myName && claimName && claimName !== myName) return false;
      }
      return true;
    }
    return false;
  };

  // Helper to determine if a claim belongs to the same branch as the admin
  const isSameBranch = (c: ClaimRecord) => {
    const adminBranch = (userProfile?.branch || '').trim().toLowerCase();
    const adminBranchCode = (userProfile?.branchCode || '').trim().toLowerCase();
    const claimBranch = (c.branch || '').trim().toLowerCase();
    const claimBranchCode = (c.branchCode || '').trim().toLowerCase();

    if (adminBranch && claimBranch && adminBranch === claimBranch) return true;
    if (adminBranchCode && claimBranchCode && adminBranchCode === claimBranchCode) return true;
    return false;
  };

  const isSearching = searchQuery.trim().length > 0;

  // Super Admin & Branch Admin isolation:
  // Default is ALWAYS 'MY_CLAIMS' — only show the user's own claims until they explicitly select 'BRANCH_CLAIMS'.
  // Super Admin can browse any branch via the SearchableBranchSelect dropdown.
  const accessibleClaims = useMemo(() => {
    if (!isAdmin) {
      return claims.filter(c => isOwnClaim(c));
    }
    if (historyScope === 'MY_CLAIMS') {
      return claims.filter(c => isOwnClaim(c));
    }
    // BRANCH_CLAIMS view:
    if (isSuperAdmin) {
      if (selectedBranchName && selectedBranchName !== 'ALL') {
        const targetName = selectedBranchName.trim().toLowerCase();
        const targetCode = selectedBranchCode.trim().toLowerCase();
        return claims.filter(c => {
          const cBranch = (c.branch || '').trim().toLowerCase();
          const cCode = (c.branchCode || '').trim().toLowerCase();
          return (targetName && cBranch === targetName) || (targetCode && cCode === targetCode);
        });
      }
      return claims;
    }
    // Regular Branch Admin:
    return claims.filter(c => isOwnClaim(c) || isSameBranch(c));
  }, [claims, isSuperAdmin, isAdmin, historyScope, selectedBranchName, selectedBranchCode, userProfile, currentUser]);

  const branchOptions = useMemo<Branch[]>(() => {
    const allOption: Branch = {
      id: 'ALL_BRANCHES',
      name: 'All Branches',
      branchCode: 'ALL',
      address: 'View all branch submissions across the organization',
      telephone: '',
      email: '',
      notes: 'Organization-wide view',
      createdAt: '',
    };
    return [allOption, ...branches];
  }, [branches]);

  const availableYears = Array.from(new Set(accessibleClaims.map(c => c.year))).sort((a, b) => b - a);

  const draftsCount = accessibleClaims.filter(c => c.status === 'draft').length;
  const submittedCount = accessibleClaims.filter(c => c.status !== 'draft').length;

  const filtered = useMemo(() => {
    const list = accessibleClaims.filter(c => {
      const matchesSearch =
        !isSearching ||
        c.employeeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.employeeNumber || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.department || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.branch || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.claimNumber.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesMonth = selectedMonth === 'ALL' || c.month === selectedMonth;
      const matchesYear = selectedYear === 'ALL' || String(c.year) === selectedYear;

      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'DRAFTS' ? c.status === 'draft' : c.status !== 'draft');

      return matchesSearch && matchesMonth && matchesYear && matchesStatus;
    });

    // Ensure latest month is first across all filtered claims
    return list.sort(compareClaimsByPeriodDesc);
  }, [accessibleClaims, isSearching, searchQuery, selectedMonth, selectedYear, statusFilter]);

  // Group filtered claims by monthly period for clear visual separation (latest month period first)
  const groupedSections = useMemo(() => {
    const map = new Map<string, { periodKey: string; sortValue: number; items: ClaimRecord[] }>();
    for (const c of filtered) {
      const key = `${c.month} ${c.year}`;
      if (!map.has(key)) {
        map.set(key, {
          periodKey: key,
          sortValue: getClaimPeriodSortValue(c),
          items: [],
        });
      }
      map.get(key)!.items.push(c);
    }

    // Sort sections descending so latest month/year is first (e.g. November 2026 before October 2026)
    const sections = Array.from(map.values()).sort((a, b) => b.sortValue - a.sortValue);

    // Within each monthly period, sort claims by latest update/creation/claim date descending
    for (const s of sections) {
      s.items.sort((a, b) => {
        const bDate = b.updatedAt || b.createdAt || b.claimDate || '';
        const aDate = a.updatedAt || a.createdAt || a.claimDate || '';
        const dateDiff = bDate.localeCompare(aDate);
        if (dateDiff !== 0) return dateDiff;
        return (b.claimNumber || '').localeCompare(a.claimNumber || '');
      });
    }

    return sections;
  }, [filtered]);

  const isAllSelected = filtered.length > 0 && filtered.every(c => selectedClaimIds.includes(c.id));
  const isSomeSelected = filtered.some(c => selectedClaimIds.includes(c.id)) && !isAllSelected;

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedClaimIds([]);
    } else {
      setSelectedClaimIds(filtered.map(c => c.id));
    }
  };

  const toggleSelectClaim = (id: string) => {
    setSelectedClaimIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleBulkPrint = async () => {
    const selectedClaims = accessibleClaims.filter(c => selectedClaimIds.includes(c.id));
    if (selectedClaims.length === 0) return;
    setIsBulkPrinting(true);
    setToastMessage(`Processing batch print for ${selectedClaims.length} claims...`);
    try {
      for (let i = 0; i < selectedClaims.length; i++) {
        const c = selectedClaims[i];
        const templateToUse = resolveTemplate(c);
        const { url } = await generateOvertimePdf(c, templateToUse);
        printPdfDocument(url);
        setTimeout(() => revokeBlobUrl(url), 60000);
        if (i < selectedClaims.length - 1) {
          await new Promise(r => setTimeout(r, 600));
        }
      }
      setToastMessage(`Batch print dialog sent for ${selectedClaims.length} claims.`);
      setTimeout(() => setToastMessage(null), 3500);
    } catch (err: any) {
      setToastMessage('Error printing claims: ' + err.message);
      setTimeout(() => setToastMessage(null), 4000);
    } finally {
      setIsBulkPrinting(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (selectedClaimIds.length === 0) return;
    setIsBulkDeleting(true);
    try {
      const count = selectedClaimIds.length;
      for (const id of selectedClaimIds) {
        await deleteDoc(doc(db, 'claims', id));
        deleteClaim(id);
      }

      await recordAuditLog({
        action: 'CLAIM_BULK_DELETE',
        actionLabel: `Bulk Deleted ${count} ${isOpUser ? 'Out of Pocket' : 'Overtime'} Claims`,
        targetType: 'claim',
        targetId: `bulk_${Date.now()}`,
        targetDescription: `${count} selected ${isOpUser ? 'out of pocket' : 'overtime'} claims`,
        beforeState: {
          claimsSelected: count,
          claimIds: selectedClaimIds,
        },
        afterState: {
          claimsSelected: 0,
        },
        details: {
          count,
          deletedClaimIds: selectedClaimIds,
        },
      });

      setSelectedClaimIds([]);
      setIsBulkDeleteModalOpen(false);
      fetchClaims();
      setToastMessage(`Successfully deleted ${count} selected claims.`);
      setTimeout(() => setToastMessage(null), 3500);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, 'claims/bulk');
    } finally {
      setIsBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 sm:p-6 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                <span className="md:hidden">History</span>
                <span className="hidden md:inline">
                  {isAdmin
                    ? 'Claims & Drafts History'
                    : isOpUser
                    ? 'My Out of Pocket Claims & Drafts'
                    : 'My Overtime Claims & Drafts'}
                </span>
              </h1>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400">
                <span>{accessibleClaims.length}</span>
                <span className="hidden md:inline"> Records</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 hc-light:text-neutral-700 mt-1">
              {isAdmin
                ? historyScope === 'MY_CLAIMS'
                  ? 'Showing your own claims & saved drafts only. Switch to Browse Branch Timesheets to inspect other records.'
                  : isSuperAdmin
                  ? 'Browsing branch timesheets across the organization. Use the branch selector to filter.'
                  : `Browsing timesheets of staff in your branch (${userProfile?.branch || 'Assigned Branch'}).`
                : 'Your personal claims and saved drafts history. Resume incomplete drafts or download print-ready forms.'}
            </p>
          </div>

          <button
            onClick={onNavigateToNewClaim}
            className="hidden md:inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white text-white text-xs font-semibold shadow-xs transition shrink-0 cursor-pointer"
          >
            <span>Create New Claim</span>
          </button>
        </div>
        {/* Status Filter Tabs */}
        <div className="mt-4 flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/30 hc-amber:border-amber-400/30 pb-3 overflow-x-auto">
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
              statusFilter === 'ALL'
                ? 'bg-slate-900 dark:bg-indigo-600 text-white border-transparent hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-transparent hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400/60'
            }`}
          >
            <span className="md:hidden">All</span><span className="hidden md:inline">All Records</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                statusFilter === 'ALL' ? 'bg-slate-700 dark:bg-indigo-700 text-white hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-200' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {accessibleClaims.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('SUBMITTED')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
              statusFilter === 'SUBMITTED'
                ? 'bg-emerald-700 text-white border-emerald-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs'
                : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border-emerald-200/80 dark:border-emerald-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400/60'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span className="md:hidden">Submitted</span><span className="hidden md:inline">Submitted / Saved</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                statusFilter === 'SUBMITTED' ? 'bg-emerald-800 text-white hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-200' : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {submittedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('DRAFTS')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
              statusFilter === 'DRAFTS'
                ? 'bg-amber-600 text-white border-amber-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black shadow-2xs'
                : 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 border-amber-300/80 dark:border-amber-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400/60'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Drafts</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                statusFilter === 'DRAFTS' ? 'bg-amber-700 text-white hc-dark:bg-black hc-dark:text-white hc-amber:bg-black hc-amber:text-amber-200' : 'bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
              }`}
            >
              {draftsCount}
            </span>
          </button>
        </div>

        {/* Unified One-Line Filter Button + Search Bar */}
        <div className="mt-4 flex items-center gap-2">
          <FilterPopoverButton
            title="Claim History Filters"
            subtitle="Filter claims by month, year, or branch scope"
            activeCount={
              (selectedMonth !== 'ALL' ? 1 : 0) +
              (selectedYear !== 'ALL' ? 1 : 0) +
              (isAdmin && historyScope === 'BRANCH_CLAIMS' ? 1 : 0) +
              (isSuperAdmin && selectedBranchName !== 'ALL' ? 1 : 0)
            }
            onReset={() => {
              setSelectedMonth('ALL');
              setSelectedYear('ALL');
              if (isAdmin) {
                setHistoryScope('MY_CLAIMS');
                setSelectedBranchName('ALL');
                setSelectedBranchCode('');
              }
            }}
          >
            <ModernSelect
              label="Month Period"
              modalTitle="Select Month"
              icon={<Calendar className="w-4 h-4" />}
              searchable={false}
              value={selectedMonth}
              onChange={setSelectedMonth}
              options={[
                { value: 'ALL', label: 'All Months' },
                ...MONTH_NAMES.map(m => ({ value: m, label: m })),
              ]}
            />

            <ModernSelect
              label="Year"
              modalTitle="Select Year"
              icon={<Clock className="w-4 h-4" />}
              searchable={false}
              value={selectedYear}
              onChange={setSelectedYear}
              triggerClassName="tabular-nums"
              options={[
                { value: 'ALL', label: 'All Years' },
                ...availableYears.map(y => ({ value: String(y), label: String(y) })),
              ]}
            />

            {isAdmin && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Claim Scope
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setHistoryScope('MY_CLAIMS')}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        historyScope === 'MY_CLAIMS'
                          ? 'bg-indigo-600 text-white border-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      My Claims
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScope('BRANCH_CLAIMS')}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        historyScope === 'BRANCH_CLAIMS'
                          ? 'bg-indigo-600 text-white border-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      Branch Claims
                    </button>
                  </div>
                </div>

                {isSuperAdmin && (
                  <ModernSelect
                    label="Branch"
                    modalTitle="Select Branch"
                    icon={<Building2 className="w-4 h-4" />}
                    searchable
                    searchPlaceholder="Search branch code or name..."
                    value={selectedBranchName}
                    onChange={(val) => {
                      if (val === 'ALL') {
                        setSelectedBranchName('ALL');
                        setSelectedBranchCode('');
                      } else {
                        const matched = branchOptions.find(b => b.name === val) || branches.find(b => b.name === val);
                        setSelectedBranchName(val);
                        setSelectedBranchCode(matched?.branchCode && matched.branchCode !== 'ALL' ? matched.branchCode : '');
                      }
                      setHistoryScope('BRANCH_CLAIMS');
                    }}
                    options={[
                      { value: 'ALL', label: 'All Branches' },
                      ...branchOptions
                        .filter(b => b.name !== 'All Branches')
                        .map(b => ({
                          value: b.name,
                          label: b.name,
                          code: b.branchCode && b.branchCode !== 'ALL' ? b.branchCode : undefined,
                          searchText: `${b.name} ${b.branchCode || ''}`,
                        })),
                    ]}
                  />
                )}
              </div>
            )}
          </FilterPopoverButton>

          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-slate-500 hc-amber:text-amber-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={
                isAdmin
                  ? `Search ${userProfile?.branch ? userProfile.branch + ' staff' : 'staff'} or own claims...`
                  : 'Search claimant, emp #, dept...'
              }
              className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/60 hc-light:border-black bg-white dark:bg-slate-950 hc-dark:bg-black hc-amber:bg-black pl-9 pr-8 text-xs sm:text-sm text-slate-800 dark:text-slate-100 hc-dark:text-white hc-amber:text-amber-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none transition"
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

        {isAdmin && (
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300 shrink-0" />
              <span className="truncate">
                Scope:{' '}
                <strong className="text-slate-800 dark:text-slate-100 hc-amber:text-amber-100 font-semibold">
                  {historyScope === 'MY_CLAIMS'
                    ? 'My Claims & Drafts'
                    : isSuperAdmin
                    ? selectedBranchName === 'ALL'
                      ? 'All Branches'
                      : selectedBranchName
                    : userProfile?.branch || 'General'}
                </strong>
              </span>
              {isSearching && (
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 shrink-0">
                  &middot; Search active
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bulk Action Toolbar */}
      {selectedClaimIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-indigo-50 dark:bg-indigo-950/50 hc-dark:bg-black hc-amber:bg-black border border-indigo-200 dark:border-indigo-800 hc-dark:border-white hc-amber:border-amber-400 rounded-2xl shadow-xs animate-scale-in">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-xs">
              {selectedClaimIds.length}
            </span>
            <span className="text-xs font-semibold text-indigo-950 dark:text-indigo-100 hc-dark:text-white hc-amber:text-amber-100">
              {selectedClaimIds.length} {selectedClaimIds.length === 1 ? 'claim' : 'claims'} selected
            </span>
            <span className="text-xs text-indigo-500 dark:text-indigo-300 hc-amber:text-amber-200/80 font-medium hidden sm:inline">
              (out of {filtered.length} total)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleBulkPrint}
              disabled={isBulkPrinting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-indigo-300 dark:border-indigo-700 hc-dark:border-white hc-amber:border-amber-400 text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-200 hover:bg-indigo-100/70 dark:hover:bg-slate-800 text-xs font-semibold shadow-xs transition disabled:opacity-50"
              title="Print all selected claims"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isBulkPrinting ? 'Printing...' : 'Print Selected'}</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => setIsBulkDeleteModalOpen(true)}
                disabled={isBulkDeleting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50"
                title="Delete all selected claims"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Selected</span>
              </button>
            )}

            <button
              onClick={() => setSelectedClaimIds([])}
              className="px-2.5 py-1.5 text-xs text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white transition font-medium"
            >
              Deselect All
            </button>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MOBILE VIEW (Branch Network Style Cards) */}
      {/* ======================================================== */}
      <div className="md:hidden space-y-2.5">
        <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 px-1 pb-1">
          <span>Claim History ({filtered.length})</span>
        </div>

        {loading ? (
          <MobileCardListSkeleton count={5} />
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-2xs">
            <History className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No claims found</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              No claims match your filters or no claims have been submitted yet.
            </p>
          </div>
        ) : (
          groupedSections.map(section => (
            <React.Fragment key={section.periodKey}>
              {/* Monthly Separation Grey Line with Period */}
              <div className="flex items-center gap-3 pt-3 pb-1">
                <div className="h-px bg-slate-300 dark:bg-slate-700 hc-dark:bg-white/60 hc-amber:bg-amber-400/60 flex-1" />
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hc-dark:bg-black hc-amber:bg-black border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 shadow-2xs text-xs font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                  <span>{section.periodKey}</span>
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80">
                    ({section.items.length})
                  </span>
                </div>
                <div className="h-px bg-slate-300 dark:bg-slate-700 hc-dark:bg-white/60 hc-amber:bg-amber-400/60 flex-1" />
              </div>

              {section.items.map(claim => {
                const isDraft = claim.status === 'draft';
                const isOwn = isOwnClaim(claim);
                return (
                  <div
                    key={claim.id}
                    onClick={() => setSelectedMobileClaim(claim)}
                    className={`rounded-2xl p-4 border shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-md active:bg-slate-50 dark:active:bg-slate-800 transition cursor-pointer flex items-center justify-between gap-3 ${
                      isDraft
                        ? 'bg-amber-50/20 dark:bg-amber-950/20 border-amber-200/70 dark:border-amber-800/80 hover:border-amber-300 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400 hc-light:border-black'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`p-2.5 rounded-xl shrink-0 flex items-center justify-center font-bold text-xs ${
                          !isOwn
                            ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/60 hc-amber:text-amber-200 w-10 h-10'
                            : isDraft
                            ? 'bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/60 hc-amber:text-amber-200'
                            : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-amber-950/60 hc-amber:text-amber-200'
                        }`}
                      >
                        {!isOwn ? (
                          <span className="uppercase text-xs font-black">
                            {claim.employeeName ? claim.employeeName.charAt(0) : 'U'}
                          </span>
                        ) : (
                          <Calendar className="w-5 h-5" />
                        )}
                      </div>
                      <div className="truncate">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black text-sm tracking-tight truncate">
                            {claim.month} {claim.year}
                          </span>
                          {!isOwn && (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white shrink-0">
                              {claim.employeeNumber || (claim as any).pfNumber}
                            </span>
                          )}
                        </div>
                        {!isOwn && (
                          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200/80 truncate mt-0.5 flex items-center gap-1">
                            <User className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                            <span className="truncate">{claim.employeeName}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isDraft ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold text-[11px] bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs">
                          <Clock className="w-3 h-3 text-amber-700 dark:text-amber-300" />
                          <span>Draft</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-bold text-[11px] bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                          <span>Submitted</span>
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />
                    </div>
                  </div>
                );
              })}
            </React.Fragment>
          ))
        )}
      </div>

      {/* ======================================================== */}
      {/* DESKTOP VIEW (Table) */}
      {/* ======================================================== */}
      <div className="hidden md:block rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden">
        {loading ? (
          <div className="p-4">
            <TableSkeleton
              rows={7}
              cols={10}
              showCheckbox={true}
              colWidths={['w-24', 'w-32', 'w-20', 'w-16', 'w-14', 'w-12', 'w-20', 'w-24', 'w-20', 'w-28']}
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <History className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">No claims found</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              No claims match your filters or no claims have been submitted yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[850px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 text-[11px] font-bold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400">
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={isAllSelected}
                      ref={el => {
                        if (el) el.indeterminate = isSomeSelected;
                      }}
                      onChange={toggleSelectAll}
                      title="Select all filtered claims"
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Claim Ref</th>
                  <th className="py-3 px-4">Claimant</th>
                  <th className="py-3 px-4">Period</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Type</th>
                  <th className="py-3 px-4 text-center">Days</th>
                  <th className="py-3 px-4 text-center">
                    {isOpUser && (!isAdmin || historyScope === 'MY_CLAIMS')
                      ? 'Total OP Hours'
                      : isAdmin && historyScope === 'BRANCH_CLAIMS'
                      ? 'Total Hours'
                      : 'Total OT Hours'}
                  </th>
                  <th className="py-3 px-4 text-right">Payment Due</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/30 text-xs">
                {groupedSections.map(section => (
                  <React.Fragment key={section.periodKey}>
                    {/* Monthly Separation Grey Line with Period */}
                    <tr className="bg-slate-100/90 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border-y border-slate-300 dark:border-slate-700 hc-dark:border-white/50 hc-amber:border-amber-400/50">
                      <td colSpan={11} className="py-2.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="h-px bg-slate-300 dark:bg-slate-600 hc-dark:bg-white/50 hc-amber:bg-amber-400/50 flex-1" />
                          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black border border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 shadow-2xs text-xs font-bold text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200">
                            <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                            <span>{section.periodKey}</span>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hc-amber:text-amber-300/80">
                              ({section.items.length} {section.items.length === 1 ? 'claim' : 'claims'})
                            </span>
                          </div>
                          <div className="h-px bg-slate-300 dark:bg-slate-600 hc-dark:bg-white/50 hc-amber:bg-amber-400/50 flex-1" />
                        </div>
                      </td>
                    </tr>
                    {section.items.map(claim => {
                      const isSelected = selectedClaimIds.includes(claim.id);
                      const isDraft = claim.status === 'draft';
                      return (
                      <tr
                        key={claim.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/60 dark:bg-indigo-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40'
                        : isDraft
                        ? 'bg-amber-50/30 dark:bg-amber-950/20 hover:bg-amber-50/60 dark:hover:bg-amber-950/30'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/60 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/20'
                    }`}
                  >
                    <td className="py-3.5 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectClaim(claim.id)}
                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 text-[11px]">
                      {claim.claimNumber}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">{claim.employeeName}</div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70">
                        {claim.employeeNumber} &bull; {claim.department}
                      </div>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 hc-amber:text-amber-100">
                        {claim.month} {claim.year}
                      </span>
                    </td>

                    {/* Prominent Status Label (Draft vs Submitted) */}
                    <td className="py-3.5 px-4 text-center">
                      {isDraft ? (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs"
                          title="Uncompleted draft timesheet - click Resume to continue editing"
                        >
                          <Clock className="w-3 h-3 text-amber-600 dark:text-amber-300" />
                          <span>Draft</span>
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 shadow-2xs"
                          title={claim.claimType === 'OP' ? 'Submitted out of pocket claim' : 'Submitted overtime claim'}
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                          <span>Submitted</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-bold text-[10px] ${
                          claim.claimType === 'OP'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white'
                            : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white'
                        }`}
                        title={claim.claimType === 'OP' ? 'Out of Pocket' : 'Overtime'}
                      >
                        {claim.claimType === 'OP' ? 'OP (Out of Pocket)' : 'OT (Overtime)'}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hc-dark:bg-black hc-dark:text-white hc-dark:border hc-dark:border-white font-semibold text-[11px]">
                        {claim.otDaysCount} Days
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-center">
                      <span className="font-bold font-mono text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300">
                        {claim.totalHoursFormatted}
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 ml-1">
                        ({claim.totalDecimalHours}h)
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold font-mono text-emerald-700 dark:text-emerald-400 hc-dark:text-white hc-amber:text-amber-200">
                        Rs. {(claim.totalOtPayment || (claim.hourlyRate && claim.totalDecimalHours ? claim.hourlyRate * claim.totalDecimalHours : 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                        {claim.hourlyRate ? `@ Rs. ${Number(claim.hourlyRate).toFixed(2)}/h` : ''}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400 text-[11px]">
                      {(() => {
                        const raw = claim.updatedAt || claim.claimDate || '';
                        if (!raw) return '—';
                        if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
                        const d = new Date(raw);
                        if (isNaN(d.getTime())) return claim.claimDate || '—';
                        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                      })()}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {isDraft ? (
                          <button
                            onClick={() => onEditClaim(claim)}
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-xs shadow-xs transition cursor-pointer whitespace-nowrap"
                            title="Resume editing this uncompleted draft sheet"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>Resume</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => onEditClaim(claim)}
                            disabled={isDuplicating || isDeleting}
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 font-semibold text-xs shadow-2xs transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                            title="Open submitted claim sheet (locked)"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open Sheet</span>
                          </button>
                        )}

                        <button
                          onClick={() => setViewingClaim(claim)}
                          disabled={isDuplicating || isDeleting}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title="View Timesheet"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handlePreviewPdf(claim)}
                          disabled={generatingPdfId !== null || isDuplicating || isDeleting}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Preview Official A4 PDF"
                        >
                          {generatingPdfId === claim.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                          ) : (
                            <FileText className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          onClick={() => handlePrint(claim)}
                          disabled={generatingPdfId !== null || isDuplicating || isDeleting}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Print Document"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDownloadPdf(claim)}
                          disabled={generatingPdfId !== null || isDuplicating || isDeleting}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Download PDF"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDuplicate(claim)}
                          disabled={isDuplicating || isDeleting}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Duplicate Claim"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setClaimToDelete(claim)}
                          disabled={isDuplicating || isDeleting}
                          className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed"
                          title={isDraft ? "Discard Draft" : "Delete Claim"}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </React.Fragment>
          ))}
        </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Claim Breakdown Modal */}
      
      {/* ======================================================== */}
      {/* MOBILE CLAIM DETAILS MODAL (Branch Network Style) */}
      {/* Opens on clicking card thumbnail, shows all data */}
      {/* ======================================================== */}
      {selectedMobileClaim && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs animate-fade-in md:hidden">
          <div className="relative w-full max-w-lg modal-panel-safe rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black overflow-hidden animate-scale-in max-h-[92dvh] flex flex-col">
            {/* Modal Header with Gradient */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 hc-dark:from-black hc-dark:via-black hc-dark:to-black hc-amber:from-black hc-amber:via-black hc-amber:to-black hc-dark:border-b hc-dark:border-white hc-amber:border-b hc-amber:border-amber-400 text-white p-5 flex items-start justify-between shrink-0">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-black text-xs px-2.5 py-0.5 rounded-lg bg-indigo-500/30 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/60 text-indigo-200 hc-dark:text-white hc-amber:text-amber-200 border border-indigo-400/30 hc-dark:border-white hc-amber:border-amber-400">
                    {selectedMobileClaim.claimNumber}
                  </span>
                  {selectedMobileClaim.status === 'draft' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-amber-400/20 text-amber-300 border border-amber-400/40">
                      <Clock className="w-3 h-3 text-amber-300" />
                      <span>Draft</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[10px] bg-emerald-400/20 text-emerald-300 border border-emerald-400/40">
                      <CheckCircle2 className="w-3 h-3 text-emerald-300" />
                      <span>Submitted</span>
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-white/10 text-white/90 border border-white/20">
                    {selectedMobileClaim.claimType || 'OT'}
                  </span>
                </div>
                <h2 className="text-lg font-bold tracking-tight text-white hc-amber:text-amber-100 pt-1">
                  {selectedMobileClaim.month} {selectedMobileClaim.year} Claim
                </h2>
                {!isOwnClaim(selectedMobileClaim) && (
                  <p className="text-xs text-indigo-200 hc-amber:text-amber-200 font-semibold flex items-center gap-1.5 pt-0.5">
                    <span>{selectedMobileClaim.employeeName}</span>
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-white/15 text-white border border-white/20">
                      {selectedMobileClaim.employeeNumber || (selectedMobileClaim as any).pfNumber}
                    </span>
                  </p>
                )}
              </div>
              <button
                onClick={() => setSelectedMobileClaim(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body - All Data */}
            <div className="p-4 sm:p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
              {/* Claimant Particulars Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 p-3.5 bg-slate-50/60 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 space-y-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-sm shadow-2xs shrink-0">
                    {selectedMobileClaim.employeeName ? selectedMobileClaim.employeeName.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm truncate">
                        {selectedMobileClaim.employeeName || 'Staff Member'}
                      </h3>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white">
                        {selectedMobileClaim.employeeNumber || 'PF Number'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{selectedMobileClaim.designation || 'Staff'}</span>
                      <span>&bull;</span>
                      <span>{selectedMobileClaim.department || 'Operations'}</span>
                      <span>&bull;</span>
                      <span>{selectedMobileClaim.branch || 'Head Office'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Stat Metric Cards Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black p-3 space-y-1 shadow-2xs">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                    {selectedMobileClaim.claimType === 'OP' ? 'Total OP Hours' : 'Total OT Hours'}
                  </span>
                  <div className="text-base font-black font-mono text-indigo-700 dark:text-indigo-300 hc-dark:text-white hc-amber:text-amber-100">
                    {selectedMobileClaim.totalHoursFormatted}
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">
                    ({selectedMobileClaim.totalDecimalHours} decimal hrs)
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black p-3 space-y-1 shadow-2xs">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                    Days Claimed
                  </span>
                  <div className="text-base font-black text-slate-800 dark:text-white hc-amber:text-amber-100">
                    {selectedMobileClaim.otDaysCount} Days
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">
                    {selectedMobileClaim.claimType === 'OP' ? 'Out of Pocket sheet entries' : 'Overtime sheet entries'}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black p-3 space-y-1 shadow-2xs">
                  <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <Banknote className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 hc-amber:text-amber-300" />
                    {selectedMobileClaim.claimType === 'OP' ? 'OP Rate (1×)' : 'Hourly Rate'}
                  </span>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {selectedMobileClaim.claimType === 'OP'
                      ? `Rs. ${Number(selectedMobileClaim.opRate ?? selectedMobileClaim.hourlyRate ?? 0).toFixed(2)}`
                      : `Rs. ${selectedMobileClaim.hourlyRate ? Number(selectedMobileClaim.hourlyRate).toFixed(2) : '0.00'}`}
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block truncate">
                    {selectedMobileClaim.claimType === 'OP'
                      ? `1.5×: Rs. ${(Number(selectedMobileClaim.opRate ?? selectedMobileClaim.hourlyRate ?? 0) * 1.5).toFixed(2)}`
                      : `Day's: Rs. ${selectedMobileClaim.daysPay ? Number(selectedMobileClaim.daysPay).toFixed(2) : '0.00'}`}
                  </span>
                </div>

                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 hc-dark:border-white hc-amber:border-amber-400 bg-emerald-50/50 dark:bg-emerald-950/40 hc-dark:bg-black hc-amber:bg-black p-3 space-y-1 shadow-2xs">
                  <span className="text-emerald-800 dark:text-emerald-200 hc-dark:text-white hc-amber:text-amber-200 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300" />
                    Payment Due
                  </span>
                  <div className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300 hc-dark:text-white hc-amber:text-amber-100 truncate">
                    Rs. {(selectedMobileClaim.totalOtPayment || (selectedMobileClaim.hourlyRate && selectedMobileClaim.totalDecimalHours ? selectedMobileClaim.hourlyRate * selectedMobileClaim.totalDecimalHours : 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300/80 block">
                    Total authorized payout
                  </span>
                </div>
              </div>

              {/* Financial & Column Breakdown */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 p-3.5 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-2">
                <span className="text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] font-bold uppercase tracking-wider block border-b border-slate-100 dark:border-slate-700 pb-1.5">
                  Calculation Breakdown
                </span>
                {selectedMobileClaim.claimType === 'OP' ? (
                  <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200/80">
                    <div className="flex justify-between items-center">
                      <span>Weekday OP (1×):</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Rs. {Number(selectedMobileClaim.opWeekdayPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Weekend / Holiday OP (1.5×):</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Rs. {Number(selectedMobileClaim.opNonWorkingPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pt-1.5 border-t border-slate-100 dark:border-slate-700 font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                      <span>Net Total Out of Pocket Payout:</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-300 hc-amber:text-amber-200 text-sm">
                        Rs. {(selectedMobileClaim.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200/80">
                    <div className="flex justify-between items-center">
                      <span>Column A (Weekday Regular OT):</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Rs. {Number(selectedMobileClaim.otPaymentDueA || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Column B (Special OT / Holiday Hourly):</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Rs. {Number(selectedMobileClaim.otPaymentDueB || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span>Days Pay ({selectedMobileClaim.daysPayCount || 0} days):</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                        Rs. {Number(selectedMobileClaim.daysPayTotal || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pt-1.5 border-t border-slate-100 dark:border-slate-700 font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                      <span>Net Total Overtime Payout:</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-300 hc-amber:text-amber-200 text-sm">
                        Rs. {(selectedMobileClaim.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Claim Metadata & Template */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 p-3 bg-white dark:bg-slate-800/60 hc-dark:bg-black hc-amber:bg-black space-y-1 text-slate-500 dark:text-slate-400 text-[11px]">
                <div className="flex justify-between items-center">
                  <span>Claim Submission Date:</span>
                  <span className="font-medium text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">
                    {(() => {
                      const raw = selectedMobileClaim.updatedAt || selectedMobileClaim.claimDate || '';
                      if (!raw) return 'N/A';
                      if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
                      const d = new Date(raw);
                      if (isNaN(d.getTime())) return selectedMobileClaim.claimDate || 'N/A';
                      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                    })()}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span>A4 Print Template:</span>
                  <span className="font-medium text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">{resolveTemplate(selectedMobileClaim).name}</span>
                </div>
                {selectedMobileClaim.updatedAt && (
                  <div className="flex justify-between items-center">
                    <span>Last Updated:</span>
                    <span className="font-medium text-slate-700 dark:text-slate-200 hc-amber:text-amber-100">
                      {new Date(selectedMobileClaim.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                    </span>
                  </div>
                )}
              </div>

              {/* Quick Actions Grid */}
              <div className="space-y-2 pt-1">
                <span className="text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] font-bold uppercase tracking-wider block">
                  Actions
                </span>

                {selectedMobileClaim.status === 'draft' ? (
                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      setSelectedMobileClaim(null);
                      onEditClaim(c);
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-xs shadow-xs transition cursor-pointer"
                  >
                    <Edit className="w-4 h-4" />
                    <span>Resume Editing Draft Sheet</span>
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      setSelectedMobileClaim(null);
                      onEditClaim(c);
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white font-bold text-xs shadow-xs transition cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Open Submitted Claim Sheet</span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      handlePreviewPdf(c);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 font-semibold text-xs transition cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                    <span>Preview PDF</span>
                  </button>

                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      handleDownloadPdf(c);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 font-semibold text-xs transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 hc-amber:text-amber-300" />
                    <span>Download</span>
                  </button>

                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      handlePrint(c);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 font-semibold text-xs transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 hc-amber:text-amber-300" />
                    <span>Print</span>
                  </button>

                  <button
                    onClick={() => {
                      const c = selectedMobileClaim;
                      handleDuplicate(c);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 font-semibold text-xs transition cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 hc-amber:text-amber-300" />
                    <span>Duplicate</span>
                  </button>
                </div>

                <button
                  onClick={() => {
                    const c = selectedMobileClaim;
                    setSelectedMobileClaim(null);
                    setViewingClaim(c);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold text-xs border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-200 hc-amber:border-amber-400 transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View 31-Day Daily Breakdown Table</span>
                </button>

                <button
                  onClick={() => {
                    const c = selectedMobileClaim;
                    setSelectedMobileClaim(null);
                    setClaimToDelete(c);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-semibold text-xs border border-rose-200 dark:border-rose-800 hc-dark:bg-black hc-dark:text-rose-300 hc-dark:border-rose-400 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{selectedMobileClaim.status === 'draft' ? 'Discard Draft Sheet' : 'Delete Claim'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewingClaim && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-black/60 dark:bg-black/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-4xl modal-panel-safe rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black max-h-[90dvh] flex flex-col">
            <div className="flex flex-wrap items-start sm:items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-700 hc-dark:border-white/40 hc-amber:border-amber-400/40 gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold text-slate-400 dark:text-slate-500 hc-amber:text-amber-300 uppercase">
                    {viewingClaim.claimNumber}
                  </span>
                  {viewingClaim.status === 'draft' ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                      <Clock className="w-3 h-3 text-amber-600 dark:text-amber-300" />
                      Draft
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                      <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                      Submitted &bull; Locked
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100">
                    {viewingClaim.employeeName} &bull; {viewingClaim.month} {viewingClaim.year}
                  </h2>
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hc-dark:bg-black hc-dark:text-white hc-dark:border-white">
                    {viewingClaim.employeeNumber || (viewingClaim as any).pfNumber}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 hc-amber:text-amber-200/80">
                  {viewingClaim.designation} &bull; {viewingClaim.department} &bull; {viewingClaim.branch}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {viewingClaim.status === 'draft' && (
                  <button
                    onClick={() => {
                      const c = viewingClaim;
                      setViewingClaim(null);
                      onEditClaim(c);
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white rounded-lg text-xs font-semibold shadow-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Resume Draft</span>
                  </button>
                )}
                <button
                  onClick={() => handlePreviewPdf(viewingClaim)}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 hc-dark:bg-black hc-dark:border hc-dark:border-white hc-amber:bg-black hc-amber:border hc-amber:border-amber-400 hc-amber:text-amber-200 rounded-lg text-xs font-semibold shadow-xs inline-flex items-center justify-center cursor-pointer"
                >
                  Generate PDF
                </button>
                <button
                  onClick={() => setViewingClaim(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
                >
                  &times;
                </button>
              </div>
            </div>

            {/* Uncompleted Draft Banner */}
            {viewingClaim.status === 'draft' && (
              <div className="my-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 hc-dark:bg-neutral-900 hc-dark:border-white hc-amber:bg-amber-950/40 hc-amber:border-amber-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>Uncompleted Draft Timesheet:</strong> This claim is saved as a draft. Click &apos;Resume &amp; Submit&apos; to continue entering times and complete submission.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const c = viewingClaim;
                    setViewingClaim(null);
                    onEditClaim(c);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 bg-indigo-600 hover:bg-indigo-700 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black text-white rounded-lg font-bold text-xs shadow-xs transition shrink-0 cursor-pointer"
                >
                  <Edit className="w-3 h-3" />
                  <span>Resume &amp; Submit</span>
                </button>
              </div>
            )}

            {/* Claim Rates & Payment Due Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-3">
              {viewingClaim.claimType === 'OP' ? (
                <>
                  <div className="bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 uppercase tracking-wider block">
                      OP Rate (1×)
                    </span>
                    <span className="text-sm font-bold font-mono text-slate-800 dark:text-white hc-amber:text-amber-100">
                      {(viewingClaim.opRate ?? viewingClaim.hourlyRate)
                        ? `Rs. ${Number(viewingClaim.opRate ?? viewingClaim.hourlyRate).toFixed(2)}`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Wknd/Hol Rate (1.5×)
                    </span>
                    <span className="text-sm font-bold font-mono text-slate-800 dark:text-white hc-amber:text-amber-100">
                      {(viewingClaim.opRate ?? viewingClaim.hourlyRate)
                        ? `Rs. ${(Number(viewingClaim.opRate ?? viewingClaim.hourlyRate) * 1.5).toFixed(2)}`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Weekday OP (1×)
                    </span>
                    <span className="text-sm font-bold font-mono text-emerald-800 dark:text-emerald-200 hc-amber:text-amber-100">
                      Rs. {(viewingClaim.opWeekdayPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="bg-indigo-50 dark:bg-indigo-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-indigo-800 dark:text-indigo-300 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Total OP Allowance
                    </span>
                    <span className="text-sm font-black font-mono text-indigo-700 dark:text-indigo-200 hc-amber:text-amber-100">
                      Rs. {(viewingClaim.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Hourly OT Rate
                    </span>
                    <span className="text-sm font-bold font-mono text-slate-800 dark:text-white hc-amber:text-amber-100">
                      {viewingClaim.hourlyRate ? `Rs. ${Number(viewingClaim.hourlyRate).toFixed(2)}` : 'N/A'}
                    </span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/70 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Day&apos;s Pay
                    </span>
                    <span className="text-sm font-bold font-mono text-slate-800 dark:text-white hc-amber:text-amber-100">
                      {viewingClaim.daysPay ? `Rs. ${Number(viewingClaim.daysPay).toFixed(2)}` : 'N/A'}
                    </span>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Payment Due &apos;A&apos;
                    </span>
                    <span className="text-sm font-bold font-mono text-emerald-800 dark:text-emerald-200 hc-amber:text-amber-100">
                      Rs. {(viewingClaim.otPaymentDueA || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="bg-indigo-50 dark:bg-indigo-950/40 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/20 p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 hc-dark:border-white hc-amber:border-amber-400">
                    <span className="text-[10px] font-bold text-indigo-800 dark:text-indigo-300 hc-amber:text-amber-300 uppercase tracking-wider block">
                      Total Payment Due
                    </span>
                    <span className="text-sm font-black font-mono text-indigo-700 dark:text-indigo-200 hc-amber:text-amber-100">
                      Rs. {(viewingClaim.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex-1 overflow-auto pr-1">
              <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/40 text-slate-700 dark:text-slate-200 hc-dark:text-white hc-amber:text-amber-200 font-bold uppercase text-[10px] tracking-wider">
                    <th className="py-2 px-2.5">Date</th>
                    <th className="py-2 px-2 text-center">Day</th>
                    <th className="py-2 px-3">Reason / Duties</th>
                    <th className="py-2 px-2 text-center">Approved by Mgr</th>
                    <th className="py-2 px-2 text-center">Start</th>
                    <th className="py-2 px-2 text-center">Left</th>
                    <th className="py-2 px-2 text-center">Break</th>
                    <th className="py-2 px-2 text-center">Total Worked</th>
                    <th className="py-2 px-2 text-center">
                      {viewingClaim.claimType === 'OP' ? 'Out of Pocket' : 'Overtime (A)'}
                    </th>
                    <th className="py-2 px-2 text-center">
                      {viewingClaim.claimType === 'OP' ? 'Amount (Rs.)' : 'Special (B)'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 hc-dark:divide-white/25 hc-amber:divide-amber-400/25">
                  {[...(Array.isArray(viewingClaim.rows) ? viewingClaim.rows : [])]
                    .sort((a, b) => {
                      const parseMs = (d?: string) => {
                        const raw = (d || '').trim();
                        if (!raw) return Number.POSITIVE_INFINITY;
                        const t = Date.parse(raw);
                        return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
                      };
                      const diff = parseMs(a.date) - parseMs(b.date);
                      if (diff !== 0) return diff;
                      return (a.startTime || '').localeCompare(b.startTime || '');
                    })
                    .map((row, i) => {
                      const isOp = viewingClaim.claimType === 'OP';
                      const isLockedClaim =
                        !isOp &&
                        Boolean(viewingClaim.isRatesLocked || viewingClaim.isRatesUnlocked === false);
                      const isOtherDay =
                        row.dayOfWeek === 'Sat' ||
                        row.dayOfWeek === 'Sun' ||
                        !!row.isHoliday ||
                        !!row.isDaysPayment;
                      const isQualifiedSatDayPay =
                        row.dayOfWeek === 'Sat' &&
                        (row.totalWorkMinutes || 0) >= 360 &&
                        (!!row.isDaysPayment || isLockedClaim);
                      const isQualifiedHolDayPay =
                        (row.dayOfWeek === 'Sun' || !!row.isHoliday) &&
                        !!row.isHolidayOverride &&
                        (row.totalWorkMinutes || 0) > 0;
                      const showDaysPayBadge =
                        !isOp &&
                        ((isLockedClaim && isOtherDay && (isQualifiedSatDayPay || isQualifiedHolDayPay)) ||
                          ((row.totalMinutes || 0) === 0 && (!!row.isDaysPayment || isQualifiedSatDayPay || isQualifiedHolDayPay)));
                      const hasSpecialHours =
                        !isOp &&
                        Boolean(
                          row.specialAssignmentHours &&
                            String(row.specialAssignmentHours).trim() !== '' &&
                            String(row.specialAssignmentHours).trim() !== '0' &&
                            String(row.specialAssignmentHours).trim() !== '00:00'
                        );
                      const isUnoverriddenHolOrSun =
                        (row.dayOfWeek === 'Sun' || !!row.isHoliday) && !row.isHolidayOverride;
                      const isClaimable = isOp
                        ? !row.isLeave &&
                          !isUnoverriddenHolOrSun &&
                          ((row.totalMinutes || 0) >= 15 || (row.opAmount || 0) > 0)
                        : !row.isLeave &&
                          !isUnoverriddenHolOrSun &&
                          ((row.totalMinutes || 0) > 0 ||
                            showDaysPayBadge ||
                            hasSpecialHours ||
                            (row.daysPaymentAmount || 0) > 0);
                      const isAttendedNoPdf =
                        !row.isLeave &&
                        !isClaimable &&
                        ((row.totalWorkMinutes || 0) > 0 ||
                          (Boolean(row.startTime?.trim()) && Boolean(row.endTime?.trim())));

                      return (
                        <tr
                          key={row.id || i}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/60 hc-dark:hover:bg-neutral-900 hc-amber:hover:bg-amber-950/20 ${
                            isAttendedNoPdf ? 'bg-slate-50/50 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400' : ''
                          }`}
                        >
                          <td className="py-2 px-2.5 font-medium text-slate-900 dark:text-slate-100 hc-amber:text-amber-100 whitespace-nowrap">
                            {row.date}
                          </td>
                          <td className="py-2 px-2 text-center font-semibold text-slate-700 dark:text-slate-300 hc-amber:text-amber-200">
                            {row.dayOfWeek}
                          </td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-300 hc-amber:text-amber-100/90">
                            <span>{row.reason || '-'}</span>
                            {isAttendedNoPdf && (
                              <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-700 text-[9px] font-semibold uppercase tracking-wide whitespace-nowrap">
                                Attended &bull; No PDF
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-medium text-slate-600 dark:text-slate-300 hc-amber:text-amber-200">
                            {row.approvedBy || '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-slate-800 dark:text-slate-200">
                            {row.startTime || '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-slate-800 dark:text-slate-200">
                            {row.endTime || '-'}
                          </td>
                          <td className="py-2 px-2 text-center text-slate-700 dark:text-slate-300">
                            {row.breakMinutes ? `${row.breakMinutes}m` : '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-slate-600 dark:text-slate-300">
                            {row.totalWorkMinutes ? `${Math.floor(row.totalWorkMinutes / 60)}h ${row.totalWorkMinutes % 60}m` : '-'}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 font-mono">
                            {showDaysPayBadge ? (
                              <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-sans text-[10px] font-bold">
                                Day&apos;s Pay
                              </span>
                            ) : isAttendedNoPdf ? (
                              <span className="text-slate-400 dark:text-slate-500 font-mono">00:00</span>
                            ) : (
                              <>
                                {row.totalFormatted || '00:00'}
                                {row.isCapped && (
                                  <span className="block text-[9px] text-amber-700 dark:text-amber-300 font-sans">
                                    Capped
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center font-mono text-slate-600 dark:text-slate-300">
                            {isOp
                              ? isClaimable && (row.opAmount || 0) > 0
                                ? `Rs. ${Number(row.opAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : '-'
                              : isLockedClaim && isOtherDay
                              ? '-'
                              : (row.specialAssignmentHours || '-')}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700 hc-dark:border-white/40 hc-amber:border-amber-400/40 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400 hc-amber:text-amber-200">
                Claimed Days: <strong className="text-slate-800 dark:text-white hc-amber:text-amber-100">{viewingClaim.otDaysCount}</strong>
                {(viewingClaim.daysPayCount || 0) > 0 && (
                  <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-semibold text-[11px]">
                    + {viewingClaim.daysPayCount} Day&apos;s Pay
                  </span>
                )}
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-100">
                {viewingClaim.claimType === 'OP' ? 'Total OP:' : 'Total Overtime:'}{' '}
                <strong className="text-indigo-600 dark:text-indigo-400 hc-dark:text-white hc-amber:text-amber-300 text-sm font-black">{viewingClaim.totalHoursFormatted}</strong> ({viewingClaim.totalDecimalHours} hrs)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* PDF Preview Modal */}
      <PDFPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          revokeBlobUrl(previewPdfUrl);
          setPreviewPdfUrl(null);
        }}
        pdfUrl={previewPdfUrl}
        filename={previewFilename}
        pdfBlob={previewPdfBlob}
        claimType={previewClaimType}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!claimToDelete}
        onClose={() => setClaimToDelete(null)}
        onConfirm={confirmDeleteClaim}
        title={
          claimToDelete?.status === 'draft'
            ? 'Discard Draft Timesheet'
            : claimToDelete?.claimType === 'OP' || isOpUser
            ? 'Delete Out of Pocket Sheet'
            : 'Delete Overtime Timesheet'
        }
        message={
          claimToDelete?.status === 'draft'
            ? `Are you sure you want to discard draft claim #${claimToDelete?.claimNumber}? All uncompleted entries will be permanently removed.`
            : `Are you sure you want to permanently delete claim #${claimToDelete?.claimNumber}? All ${
                claimToDelete?.claimType === 'OP' || isOpUser ? 'out of pocket' : 'overtime'
              } calculations will be lost.`
        }
        confirmText={claimToDelete?.status === 'draft' ? 'Discard Draft' : 'Delete Claim'}
        cancelText={claimToDelete?.status === 'draft' ? 'Keep Draft' : 'Keep Claim'}
        variant="danger"
        isLoading={isDeleting}
        details={claimToDelete ? [
          { label: 'Claimant', value: claimToDelete.employeeName },
          { label: 'Month/Year', value: `${claimToDelete.month} ${claimToDelete.year}` },
          { label: 'Total Hours', value: claimToDelete.totalHoursFormatted },
          { label: 'Total Payment', value: `Rs. ${(claimToDelete.totalOtPayment || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
        ] : []}
      />

      {/* Bulk Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={isBulkDeleteModalOpen}
        onClose={() => setIsBulkDeleteModalOpen(false)}
        onConfirm={confirmBulkDelete}
        title={`Delete ${selectedClaimIds.length} Selected Claims`}
        message={`Are you sure you want to permanently delete the ${selectedClaimIds.length} selected ${isOpUser ? 'out of pocket' : 'overtime'} claims? This action cannot be undone.`}
        confirmText={`Delete ${selectedClaimIds.length} Claims`}
        cancelText="Cancel"
        variant="danger"
        isLoading={isBulkDeleting}
        details={[
          { label: 'Selected Claims', value: `${selectedClaimIds.length} records` },
          { label: 'Action', value: 'Permanent deletion from database' },
        ]}
      />

      {/* Duplicate Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!claimToDuplicate}
        onClose={() => setClaimToDuplicate(null)}
        onConfirm={confirmCommitDuplicate}
        title={claimToDuplicate?.claimType === 'OP' || isOpUser ? 'Duplicate Out of Pocket Claim' : 'Duplicate Overtime Claim'}
        message={`Are you sure you want to duplicate claim #${claimToDuplicate?.claimNumber}? A copy with today's date will be created.`}
        confirmText="Duplicate Claim"
        cancelText="Cancel"
        variant="info"
        isLoading={isDuplicating}
        details={claimToDuplicate ? [
          { label: 'Claimant', value: claimToDuplicate.employeeName },
          { label: 'Period', value: `${claimToDuplicate.month} ${claimToDuplicate.year}` },
          { label: 'Total Hours', value: claimToDuplicate.totalHoursFormatted },
        ] : []}
      />

      {/* Action toast feedback is displayed via the global Dynamic Island */}
    </div>
  );
};
