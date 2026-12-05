import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ModernSelect } from './ModernSelect';
import {
  Upload,
  Save,
  RotateCcw,
  Download,
  FileUp,
  ZoomIn,
  ZoomOut,
  Grid,
  Printer,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  Sparkles,
  Lock,
  Layers,
  Star,
  Copy,
  AlertCircle,
  Loader2,
  FileText,
  Sliders,
  RotateCw,
  Maximize2,
  Minimize2,
  Code,
  ExternalLink,
  ClipboardCopy,
  Table,
  Type,
  Move,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Columns,
  Square,
  Sparkle,
  Building2,
  MapPin,
} from 'lucide-react';
import {
  ClaimRecord,
  FieldConfig,
  FontFamily,
  TemplateConfig,
  TextAlignment,
} from '../types';
import {
  getActiveTemplate,
  getSettings,
  saveSettings,
} from '../utils/storage';
import {
  DEFAULT_TEMPLATE,
  OUT_OF_POCKET_TEMPLATE,
  BUILTIN_TEMPLATES,
  getDefaultTemplateSvgDataUrl,
  getOutOfPocketTemplateSvgDataUrl,
} from '../utils/defaultTemplate';
import { generateOvertimePdf } from '../utils/pdfGenerator';
import { recordAuditLog } from '../utils/auditLogger';
import { PDFPreviewModal } from './PDFPreviewModal';
import { ConfirmationModal } from './ConfirmationModal';
import { useAuth } from '../context/AuthContext';
import {
  fetchTemplatesFromFirestore,
  saveTemplateToFirestore,
  deleteTemplateFromFirestore,
  setDefaultTemplateInFirestore,
  subscribeToTemplates,
  compressImageFile,
} from '../services/templateService';
import { convertPdfToImageDataUrl } from '../utils/pdfToImage';

const MM_TO_PX_BASE = 3.779527559; // at 100% zoom (96 DPI standard: 1mm = ~3.78px)

// Realistic sample overtime rows to display inside the table area on white paper
const SAMPLE_TABLE_ROWS = [
  { date: '10/01', day: 'Thu', reason: 'Core Banking Migration & Reconciliation', approvedBy: 'KMS', startTime: '17:00', endTime: '21:30', totalHours: '04:30', otHoursClaimed: '04:30', specialHoursClaimed: '', amountRs: '2,173', amountCts: '28' },
  { date: '10/02', day: 'Fri', reason: 'Quarterly Audit Inspection & Ledger Balancing', approvedBy: 'WMP', startTime: '17:00', endTime: '20:00', totalHours: '03:00', otHoursClaimed: '03:00', specialHoursClaimed: '', amountRs: '1,448', amountCts: '85' },
  { date: '10/05', day: 'Mon', reason: 'Treasury Settlement Processing & Swift Monitoring', approvedBy: 'KMS', startTime: '17:00', endTime: '21:00', totalHours: '04:00', otHoursClaimed: '04:00', specialHoursClaimed: '', amountRs: '1,931', amountCts: '80' },
  { date: '10/06', day: 'Tue', reason: 'Disaster Recovery Live Server Drill (Gov Branch)', approvedBy: 'AGN', startTime: '08:30', endTime: '16:30', totalHours: '08:00', otHoursClaimed: '', specialHoursClaimed: '08:00', amountRs: '3,863', amountCts: '64' },
  { date: '10/07', day: 'Wed', reason: 'Loan Documentation Verification & Physical Archiving', approvedBy: 'WMP', startTime: '17:00', endTime: '19:30', totalHours: '02:30', otHoursClaimed: '02:30', specialHoursClaimed: '', amountRs: '1,207', amountCts: '38' },
  { date: '10/08', day: 'Thu', reason: 'ATM Cash Replenishment & Central Vault Balancing', approvedBy: 'KMS', startTime: '17:00', endTime: '20:30', totalHours: '03:30', otHoursClaimed: '03:30', specialHoursClaimed: '', amountRs: '1,690', amountCts: '33' },
  { date: '10/09', day: 'Fri', reason: 'System Maintenance & Security Vulnerability Patching', approvedBy: 'AGN', startTime: '17:00', endTime: '21:00', totalHours: '04:00', otHoursClaimed: '04:00', specialHoursClaimed: '', amountRs: '1,931', amountCts: '80' },
  { date: '10/12', day: 'Mon', reason: 'IT Helpdesk Support & Network Routing Optimization', approvedBy: 'KMS', startTime: '17:00', endTime: '20:00', totalHours: '03:00', otHoursClaimed: '03:00', specialHoursClaimed: '', amountRs: '1,448', amountCts: '85' },
];

// Metadata for all Table Columns (Overtime Form 10756 and Out of Pocket Form 10610)
export const TABLE_COLUMN_INFO: Array<{
  key: keyof TemplateConfig['tableConfig']['columns'];
  nameEn: string;
  nameSi: string;
  defaultX: number;
  defaultWidth: number;
  defaultAlign: TextAlignment;
}> = [
  { key: 'date', nameEn: '1. Date', nameSi: 'දිනය', defaultX: 13, defaultWidth: 14, defaultAlign: 'center' },
  { key: 'day', nameEn: '2. Day of Week', nameSi: 'සතියේ දවස', defaultX: 28, defaultWidth: 16, defaultAlign: 'center' },
  { key: 'reason', nameEn: '3. Reason / Nature of Work', nameSi: 'හේතුව / වැඩ රාජකාරිය', defaultX: 45, defaultWidth: 53, defaultAlign: 'left' },
  { key: 'approvedBy', nameEn: '4. Approved by Mgr / Unit Head', nameSi: 'අනුමත කළ කළමනාකරු', defaultX: 100, defaultWidth: 12, defaultAlign: 'center' },
  { key: 'startTime', nameEn: '5. Time Started', nameSi: 'ඇරඹූ වේලාව', defaultX: 126, defaultWidth: 12, defaultAlign: 'center' },
  { key: 'endTime', nameEn: '6. Time Left / Finish', nameSi: 'අවසන් වේලාව', defaultX: 139, defaultWidth: 12, defaultAlign: 'center' },
  { key: 'totalHours', nameEn: '7. Total Hrs. Worked / Claimed', nameSi: 'වැඩ කළ / හිමිකම් පැය', defaultX: 152, defaultWidth: 14, defaultAlign: 'center' },
  { key: 'otHoursClaimed', nameEn: '8. Overtime Claimed (A)', nameSi: 'හිමිකම්පාන අතිකාල A', defaultX: 167, defaultWidth: 16, defaultAlign: 'center' },
  { key: 'specialHoursClaimed', nameEn: '9. Special Assignment (B)', nameSi: 'විශේෂ වැඩ අතිකාල B', defaultX: 184, defaultWidth: 14, defaultAlign: 'center' },
  { key: 'amountRs', nameEn: '10. Amount (Rs.)', nameSi: 'මුදල (රු.)', defaultX: 139, defaultWidth: 20, defaultAlign: 'right' },
  { key: 'amountCts', nameEn: '11. Amount (Cts.)', nameSi: 'ශත', defaultX: 159, defaultWidth: 9, defaultAlign: 'center' },
  { key: 'approvedByAgm', nameEn: '12. Approved by AGM', nameSi: 'සහකාර සාමාන්‍යාධිකාරී', defaultX: 182, defaultWidth: 14, defaultAlign: 'center' },
];

// Standard Form Dynamic Presets for quick addition
const FIELD_PRESETS = [
  { name: 'Employee Name', key: 'employeeName', sample: 'Dasun Dularaka Ramasingha', type: 'text' as const, w: 60, h: 5 },
  { name: 'Employee Number (PF)', key: 'employeeNumber', sample: '0845217', type: 'text' as const, w: 35, h: 5 },
  { name: 'Designation / Grade', key: 'designation', sample: 'Senior Banking Assistant - Grade II', type: 'text' as const, w: 50, h: 5 },
  { name: 'Department', key: 'department', sample: 'IT Operations & Infrastructure', type: 'text' as const, w: 55, h: 5 },
  { name: 'Branch / Dept', key: 'branch', sample: 'BOC Colombo Main Branch (001)', type: 'text' as const, w: 45, h: 5 },
  { name: 'Claim Month & Year', key: 'monthYear', sample: 'October 2026', type: 'text' as const, w: 40, h: 5 },
  { name: 'Year (2-digit 20xx)', key: 'year2Digit', sample: '26', type: 'text' as const, w: 15, h: 5 },
  { name: 'Claim Date', key: 'claimDate', sample: '2026-10-05', type: 'date' as const, w: 35, h: 5 },
  { name: 'Total Hours Claimed', key: 'totalHoursOnly', sample: '18:30', type: 'calculated' as const, w: 40, h: 5 },
  { name: 'TOTAL Amount (Rs.)', key: 'totalAmountRs', sample: '18,350', type: 'calculated' as const, w: 25, h: 4.5 },
  { name: 'TOTAL Amount (Cts.)', key: 'totalAmountCts', sample: '00', type: 'calculated' as const, w: 12, h: 4.5 },
  { name: 'Hourly OT Rate', key: 'hourlyRate', sample: '482.95', type: 'number' as const, w: 36, h: 4.5 },
  { name: 'Days Payment of OT', key: 'daysPay', sample: '3,863.64', type: 'number' as const, w: 27, h: 4.5 },
  { name: 'Total Remuneration', key: 'totalRemuneration', sample: '85,000.00', type: 'number' as const, w: 25, h: 4.5 },
  { name: "Overtime Payment Due 'A'", key: 'otPaymentDueA', sample: '8,934.58', type: 'calculated' as const, w: 40, h: 4.5 },
  { name: "Special Assignment Payment 'B'", key: 'otPaymentDueB', sample: '0.00', type: 'calculated' as const, w: 44, h: 4.5 },
  { name: 'Claim Type', key: 'claimType', sample: 'OP Allowance', type: 'text' as const, w: 30, h: 5 },
  { name: 'Claimant Signature', key: 'claimantSign', sample: 'D. D. Ramasingha', type: 'signature' as const, w: 50, h: 8 },
  { name: 'Payment Authorised by', key: 'paymentAuthorisedBy', sample: '', type: 'text' as const, w: 40, h: 5 },
  { name: 'Custom Dynamic Label', key: 'customField', sample: 'Custom Sample Text', type: 'text' as const, w: 40, h: 5 },
];

export const TemplateDesigner: React.FC = () => {
  const { currentUser, userProfile, isAdmin } = useAuth();

  // Template list & current working template
  const [templateList, setTemplateList] = useState<TemplateConfig[]>([...BUILTIN_TEMPLATES]);
  const [currentTemplateId, setCurrentTemplateId] = useState<string>(DEFAULT_TEMPLATE.id);
  const [template, setTemplate] = useState<TemplateConfig>(getActiveTemplate());

  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    template.fields[0]?.id || null
  );
  const [activeTab, setActiveTab] = useState<'fields' | 'pageSize' | 'table' | 'printer'>('fields');
  const [zoom, setZoom] = useState<number>(0.75); // zoom factor
  const [isFixedToScreen, setIsFixedToScreen] = useState<boolean>(true); // Auto-fit to screen size mode
  const [showRulers, setShowRulers] = useState<boolean>(true);
  const [showBoundaries, setShowBoundaries] = useState<boolean>(true);
  const [showSampleText, setShowSampleText] = useState<boolean>(true); // Display sample text across fields and table
  const [isTableSelected, setIsTableSelected] = useState<boolean>(false); // Interactive table area selection
  const [gridSnap, setGridSnap] = useState<number>(0.5); // 0.5 mm snap

  // Cloud Save & Status States
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isUploadingBackground, setIsUploadingBackground] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);

  // Modals
  const [isNewModalOpen, setIsNewModalOpen] = useState<boolean>(false);
  const [newTemplateName, setNewTemplateName] = useState<string>('');
  const [newTemplateDesc, setNewTemplateDesc] = useState<string>('');
  const [copyFromCurrent, setCopyFromCurrent] = useState<boolean>(true);
  const [showRulesModal, setShowRulesModal] = useState<boolean>(false);
  const [showPresetsMenu, setShowPresetsMenu] = useState<boolean>(false);
  const [copiedRules, setCopiedRules] = useState<boolean>(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState<boolean>(false);
  const [fieldToDeleteId, setFieldToDeleteId] = useState<string | null>(null);
  const [isConfirmSaveTemplateOpen, setIsConfirmSaveTemplateOpen] = useState<boolean>(false);
  const [isConfirmSetDefaultOpen, setIsConfirmSetDefaultOpen] = useState<boolean>(false);

  // Test PDF State
  const [testPdfUrl, setTestPdfUrl] = useState<string | null>(null);
  const [isTestPdfOpen, setIsTestPdfOpen] = useState<boolean>(false);

  // Dragging state for fields and table area
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragMode, setDragMode] = useState<
    'none' | 'field' | 'table-move' | 'table-resize-top' | 'table-resize-bottom' | 'table-col-divider'
  >('none');
  const [dragFieldId, setDragFieldId] = useState<string | null>(null);
  const [dragColKey, setDragColKey] = useState<string | null>(null);
  const [dragStartMm, setDragStartMm] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [fieldStartMm, setFieldStartMm] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [tableStartMm, setTableStartMm] = useState<{
    startY: number;
    rowHeight: number;
    colWidth: number;
  }>({ startY: 72.8, rowHeight: 5.45, colWidth: 14 });

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  // Subscribe to Cloud Firestore templates
  useEffect(() => {
    fetchTemplatesFromFirestore(isAdmin).then(templates => {
      if (templates.length > 0) {
        setTemplateList(templates);
        const activeSettingId = getSettings().activeTemplateId;
        const matching =
          templates.find(t => t.id === activeSettingId) ||
          templates.find(t => t.isDefault) ||
          templates[0];
        if (matching) {
          setCurrentTemplateId(matching.id);
          setTemplate(matching);
          setSelectedFieldId(matching.fields[0]?.id || null);
        }
      }
    });

    const unsub = subscribeToTemplates(templates => {
      if (templates.length > 0) {
        setTemplateList(templates);
      }
    });

    return () => unsub();
  }, [isAdmin]);

  // Auto-fit A4 white paper template to screen container
  const fitToScreen = useCallback(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const padX = showRulers ? 64 : 32;
    const padY = showRulers ? 72 : 40;
    const availW = Math.max(220, container.clientWidth - padX);
    const availH = Math.max(280, container.clientHeight - padY);

    const sheetWidthPx = template.widthMm * MM_TO_PX_BASE;
    const sheetHeightPx = template.heightMm * MM_TO_PX_BASE;

    const scaleW = availW / sheetWidthPx;
    const scaleH = availH / sheetHeightPx;
    const bestZoom = Math.min(scaleW, scaleH);
    const clamped = Math.max(0.26, Math.min(1.5, parseFloat(bestZoom.toFixed(2))));
    setZoom(clamped);
  }, [template.widthMm, template.heightMm, showRulers]);

  // Initial fit & dynamic resize if isFixedToScreen
  useEffect(() => {
    const timer = setTimeout(() => {
      fitToScreen();
    }, 100);
    return () => clearTimeout(timer);
  }, [fitToScreen]);

  useEffect(() => {
    const handleResize = () => {
      if (isFixedToScreen) {
        fitToScreen();
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [fitToScreen, isFixedToScreen]);

  // Handle switching template from dropdown
  const handleSwitchTemplate = (id: string) => {
    const selected = templateList.find(t => t.id === id);
    if (selected) {
      setCurrentTemplateId(selected.id);
      setTemplate(selected);
      setSelectedFieldId(selected.fields[0]?.id || null);
      setSaveSuccessMsg(null);
      setSaveErrorMsg(null);
    }
  };

  // Currently selected field
  const selectedField = template.fields.find(f => f.id === selectedFieldId) || null;

  // Save current template to Cloud Firestore (with automatic local storage cache)
  const handleSaveToCloud = async (setAsDefaultOverride?: boolean) => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveErrorMsg(null);
    setSaveSuccessMsg(null);

    const willBeDefault =
      setAsDefaultOverride !== undefined ? setAsDefaultOverride : !!template.isDefault;

    try {
      const saved = await saveTemplateToFirestore(template, {
        setAsDefault: willBeDefault,
        userId: currentUser?.uid,
        userName: userProfile?.name || currentUser?.email || 'Admin',
      });

      setTemplate(saved);
      setTemplateList(prev => {
        const idx = prev.findIndex(t => t.id === saved.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = saved;
          return updated;
        }
        return [saved, ...prev];
      });

      // Record administrative audit log with before and after comparison
      const isNewTemplate = !templateList.some(t => t.id === saved.id);
      await recordAuditLog({
        action: isNewTemplate ? 'TEMPLATE_CREATE' : 'TEMPLATE_UPDATE',
        actionLabel: isNewTemplate ? 'Created New A4 Form Template' : 'Updated A4 Form Template Layout',
        targetType: 'template',
        targetId: saved.id,
        targetDescription: saved.name,
        beforeState: isNewTemplate
          ? undefined
          : {
              name: template.name,
              isDefault: template.isDefault,
              printerOffsetX: template.printerOffsetX,
              printerOffsetY: template.printerOffsetY,
              fieldsCount: template.fields?.length || 0,
            },
        afterState: {
          name: saved.name,
          isDefault: willBeDefault,
          printerOffsetX: saved.printerOffsetX,
          printerOffsetY: saved.printerOffsetY,
          fieldsCount: saved.fields?.length || 0,
        },
        details: {
          isDefault: willBeDefault,
          fieldsCount: saved.fields?.length || 0,
        },
      });

      setSaveSuccessMsg(`Template "${saved.name}" successfully saved to Cloud Firestore and local storage!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.warn('Notice: Firestore save error, cached locally:', err);
      const isPerm = err?.message?.includes('permission') || err?.code === 'permission-denied';
      if (isPerm) {
        setSaveSuccessMsg(`Template "${template.name}" saved in browser storage! Cloud sync requires Firestore security rules to be published in overtimerequest-prod.`);
        setShowRulesModal(true);
      } else {
        setSaveErrorMsg('Saved locally in browser. Cloud message: ' + (err.message || 'Permission check'));
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Set as Organization Default template
  const handleSetAsDefault = async () => {
    setIsSaving(true);
    try {
      await setDefaultTemplateInFirestore(template.id);
      setTemplate(prev => ({ ...prev, isDefault: true }));
      setSaveSuccessMsg(`"${template.name}" is now the active default template for all users!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      setSaveErrorMsg('Notice: Default updated locally. Cloud sync: ' + (err.message || 'Complete'));
    } finally {
      setIsSaving(false);
    }
  };

  // Create new template modal action
  const handleCreateNewTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTemplateName.trim()) return;

    setIsSaving(true);
    const base = copyFromCurrent ? template : DEFAULT_TEMPLATE;
    const newId = `tpl-${Date.now()}`;
    const newTemplate: TemplateConfig = {
      ...base,
      id: newId,
      name: newTemplateName.trim(),
      description: newTemplateDesc.trim(),
      isDefault: false,
      pageSize: 'A4',
      widthMm: 210,
      heightMm: 297,
      updatedAt: new Date().toISOString(),
      createdBy: currentUser?.uid,
      createdByName: userProfile?.name || currentUser?.email || 'Admin',
    };

    try {
      const saved = await saveTemplateToFirestore(newTemplate, {
        setAsDefault: false,
        userId: currentUser?.uid,
        userName: userProfile?.name || currentUser?.email || 'Admin',
      });

      setTemplate(saved);
      setCurrentTemplateId(saved.id);
      setSelectedFieldId(saved.fields[0]?.id || null);
      setTemplateList(prev => [saved, ...prev.filter(t => t.id !== saved.id)]);
      setIsNewModalOpen(false);
      setNewTemplateName('');
      setNewTemplateDesc('');
      setSaveSuccessMsg(`New template "${saved.name}" created and saved!`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
    } catch (err: any) {
      console.warn('Template created locally:', err);
      // Fallback: template is already saved in local storage
      setTemplate(newTemplate);
      setCurrentTemplateId(newTemplate.id);
      setSelectedFieldId(newTemplate.fields[0]?.id || null);
      setTemplateList(prev => [newTemplate, ...prev.filter(t => t.id !== newTemplate.id)]);
      setIsNewModalOpen(false);
      setNewTemplateName('');
      setNewTemplateDesc('');
      setSaveSuccessMsg(`New template "${newTemplate.name}" created and saved locally! (To sync to Cloud Firestore, publish rules in Firebase Console)`);
      setShowRulesModal(true);
      setTimeout(() => setSaveSuccessMsg(null), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  // Delete current template (Admin can delete any template)
  const handleDeleteTemplate = () => {
    if (!isAdmin) {
      setSaveErrorMsg('Only administrators can delete templates.');
      return;
    }
    setIsDeleteModalOpen(true);
  };

  const confirmDeleteTemplate = async () => {
    setIsDeleteModalOpen(false);
    setIsSaving(true);
    try {
      await deleteTemplateFromFirestore(template.id);

      await recordAuditLog({
        action: 'TEMPLATE_DELETE',
        actionLabel: 'Deleted A4 Form Template',
        targetType: 'template',
        targetId: template.id,
        targetDescription: template.name,
        beforeState: {
          name: template.name,
          isDefault: template.isDefault,
          fieldsCount: template.fields?.length || 0,
        },
      });

      const remaining = templateList.filter(t => t.id !== template.id);
      const fallback = remaining.length > 0 ? remaining[0] : DEFAULT_TEMPLATE;
      setTemplate(fallback);
      setCurrentTemplateId(fallback.id);
      setSelectedFieldId(fallback.fields[0]?.id || null);
      setTemplateList(remaining.length > 0 ? remaining : [DEFAULT_TEMPLATE]);
      setSaveSuccessMsg(`Template "${template.name}" deleted successfully.`);
      setTimeout(() => setSaveSuccessMsg(null), 3000);
    } catch (err: any) {
      setSaveErrorMsg('Notice: Template deleted locally: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  // Reset to standard official overtime template
  const handleResetToStandard = () => {
    setIsResetModalOpen(true);
  };

  const confirmResetToStandard = () => {
    setIsResetModalOpen(false);
    const isOp = template.id.includes('pocket') || template.id.includes('op') || template.name.toLowerCase().includes('pocket');
    const baseTpl = isOp ? OUT_OF_POCKET_TEMPLATE : DEFAULT_TEMPLATE;
    setTemplate(prev => ({
      ...baseTpl,
      id: prev.id,
      name: prev.name,
      isDefault: prev.isDefault,
      pageSize: 'A4',
      widthMm: 210,
      heightMm: 297,
      updatedAt: new Date().toISOString(),
    }));
    setSelectedFieldId(baseTpl.fields[0]?.id || null);
    setSaveSuccessMsg(`Template reset to official ${isOp ? 'Out of Pocket Allowance' : 'Overtime Claim'} form layout.`);
    setTimeout(() => setSaveSuccessMsg(null), 3000);
  };

  // Upload custom template file (PDF or Image) with automatic conversion & compression
  const handleTemplateFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      let resultDataUrl: string;

      if (isPdf) {
        setIsUploadingBackground(true);
        // Render PDF page 1 into a crisp A4 canvas image
        resultDataUrl = await convertPdfToImageDataUrl(file, 1600);
      } else if (file.type.startsWith('image/')) {
        setIsUploadingBackground(true);
        // Compress image to ensure it fits comfortably within Firestore storage (< 350KB)
        resultDataUrl = await compressImageFile(file, 1600);
      } else {
        resultDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }

      setTemplate(prev => ({
        ...prev,
        pageSize: 'A4',
        widthMm: 210,
        heightMm: 297,
        backgroundImageUrl: resultDataUrl,
        backgroundType: isPdf ? 'pdf' : 'image',
        updatedAt: new Date().toISOString(),
      }));

      setSaveSuccessMsg(
        isPdf
          ? 'PDF Background loaded and converted to A4 (210 x 297 mm)! Click "Save to Cloud" to persist.'
          : 'Background image loaded! Click "Save to Cloud" to persist.'
      );
    } catch (err: any) {
      setSaveErrorMsg('Could not process template file: ' + err.message);
    } finally {
      setIsUploadingBackground(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Export template configuration as JSON
  const handleExportJson = () => {
    const exportData = {
      ...template,
      exportedAt: new Date().toISOString(),
      version: '2.0',
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `${template.name.replace(/\s+/g, '_')}_A4_config.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  // Import template configuration from JSON
  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (parsed.fields && Array.isArray(parsed.fields)) {
          const imported: TemplateConfig = {
            ...template,
            ...parsed,
            id: template.id, // keep current ID or create new
            pageSize: 'A4',
            widthMm: parsed.widthMm || 210,
            heightMm: parsed.heightMm || 297,
            updatedAt: new Date().toISOString(),
          };
          setTemplate(imported);
          setSelectedFieldId(imported.fields[0]?.id || null);
          setSaveSuccessMsg(`Configuration successfully imported (${imported.fields.length} dynamic fields loaded). Click "Save to Cloud" to save.`);
        } else {
          setSaveErrorMsg('Invalid template JSON file format. Missing "fields" array.');
        }
      } catch {
        setSaveErrorMsg('Could not parse JSON template file.');
      } finally {
        if (jsonImportRef.current) jsonImportRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Update selected field property
  const updateFieldProperty = (prop: keyof FieldConfig, value: any) => {
    if (!selectedFieldId) return;

    setTemplate(prev => ({
      ...prev,
      fields: prev.fields.map(f => {
        if (f.id === selectedFieldId) {
          return { ...f, [prop]: value };
        }
        return f;
      }),
    }));
  };

  // Add new dynamic field
  const handleAddField = (presetKey?: string) => {
    const preset = FIELD_PRESETS.find(p => p.key === presetKey);
    const newId = 'field_' + Date.now();
    const newField: FieldConfig = {
      id: newId,
      name: preset ? preset.name : 'Custom Dynamic Field',
      key: preset ? preset.key : 'custom_' + Math.random().toString(36).substring(2, 6),
      type: preset ? preset.type : 'text',
      x: 30,
      y: 100 + (template.fields.length % 15) * 6,
      width: preset ? preset.w : 50,
      height: preset ? preset.h : 5,
      fontSize: 9,
      fontFamily: 'Helvetica',
      isBold: false,
      alignment: 'left',
      rotation: 0,
      isVisible: true,
      sampleValue: preset ? preset.sample : 'Sample Text Value',
      color: '#000000',
    };

    setTemplate(prev => ({
      ...prev,
      fields: [...prev.fields, newField],
    }));
    setSelectedFieldId(newId);
    setShowPresetsMenu(false);
  };

  // Add sample text field directly to the white paper template
  const handleAddSampleText = (customText?: string) => {
    const newId = 'field_text_' + Date.now();
    const sampleVal = customText || 'Sample Text Block';
    const newField: FieldConfig = {
      id: newId,
      name: 'Sample Text ' + (template.fields.length + 1),
      key: 'text_' + Math.random().toString(36).substring(2, 6),
      type: 'text',
      x: 35,
      y: Math.min(270, 42 + (template.fields.length % 10) * 8),
      width: 55,
      height: 5.5,
      fontSize: 9.5,
      fontFamily: 'Helvetica',
      isBold: false,
      alignment: 'left',
      rotation: 0,
      isVisible: true,
      sampleValue: sampleVal,
      color: '#000000',
    };

    setTemplate(prev => ({
      ...prev,
      fields: [...prev.fields, newField],
    }));
    setSelectedFieldId(newId);
    setIsTableSelected(false);
    setActiveTab('fields');
  };

  // Add or focus Department custom text field
  const handleAddDepartmentField = () => {
    const existing = template.fields.find(f => f.key === 'department');
    if (existing) {
      setSelectedFieldId(existing.id);
      setIsTableSelected(false);
      setActiveTab('fields');
      return;
    }

    const newField: FieldConfig = {
      id: 'f_dept_' + Date.now(),
      name: 'Department / Division',
      key: 'department',
      type: 'text',
      x: 136,
      y: 47,
      width: 60,
      height: 4.5,
      fontSize: 9,
      fontFamily: 'Helvetica',
      isBold: false,
      alignment: 'left',
      rotation: 0,
      isVisible: true,
      sampleValue: 'IT Operations & Infrastructure',
      color: '#000000',
    };

    setTemplate(prev => ({
      ...prev,
      fields: [...prev.fields, newField],
    }));
    setSelectedFieldId(newField.id);
    setIsTableSelected(false);
    setActiveTab('fields');
  };

  // Add or focus Branch custom text field
  const handleAddBranchField = () => {
    const existing = template.fields.find(f => f.key === 'branch');
    if (existing) {
      setSelectedFieldId(existing.id);
      setIsTableSelected(false);
      setActiveTab('fields');
      return;
    }

    const newField: FieldConfig = {
      id: 'f_branch_' + Date.now(),
      name: 'Branch / Office',
      key: 'branch',
      type: 'text',
      x: 136,
      y: 36.8,
      width: 60,
      height: 4.5,
      fontSize: 9,
      fontFamily: 'Helvetica',
      isBold: false,
      alignment: 'left',
      rotation: 0,
      isVisible: true,
      sampleValue: 'BOC Colombo Main Branch',
      color: '#000000',
    };

    setTemplate(prev => ({
      ...prev,
      fields: [...prev.fields, newField],
    }));
    setSelectedFieldId(newField.id);
    setIsTableSelected(false);
    setActiveTab('fields');
  };

  // Duplicate currently selected field
  const handleDuplicateField = () => {
    if (!selectedField) return;
    const newId = 'field_' + Date.now();
    const duplicated: FieldConfig = {
      ...selectedField,
      id: newId,
      name: `${selectedField.name} (Copy)`,
      x: Math.min(190, selectedField.x + 4),
      y: Math.min(280, selectedField.y + 4),
    };

    setTemplate(prev => ({
      ...prev,
      fields: [...prev.fields, duplicated],
    }));
    setSelectedFieldId(newId);
  };

  // Remove field
  const handleRemoveField = (id: string) => {
    setFieldToDeleteId(id);
  };

  const confirmRemoveField = () => {
    if (!fieldToDeleteId) return;
    const id = fieldToDeleteId;
    setTemplate(prev => ({
      ...prev,
      fields: prev.fields.filter(f => f.id !== id),
    }));
    setSelectedFieldId(template.fields.find(f => f.id !== id)?.id || null);
    setFieldToDeleteId(null);
  };

  // Table Column updater
  const handleUpdateColumn = (
    colKey: keyof TemplateConfig['tableConfig']['columns'],
    prop: 'x' | 'width' | 'align',
    value: any
  ) => {
    setTemplate(prev => {
      const existing = prev.tableConfig.columns[colKey] || { x: 13, width: 14, align: 'center' };
      return {
        ...prev,
        tableConfig: {
          ...prev.tableConfig,
          columns: {
            ...prev.tableConfig.columns,
            [colKey]: {
              ...existing,
              [prop]: value,
            },
          },
        },
      };
    });
  };

  // Pack all 9 columns sequentially from left to right (align without gaps or overlaps)
  const handlePackColumnsSequentially = () => {
    setTemplate(prev => {
      const cols = { ...prev.tableConfig.columns };
      let currentX = cols.date?.x || 13;

      TABLE_COLUMN_INFO.forEach(info => {
        const key = info.key;
        if (cols[key]) {
          cols[key] = {
            ...cols[key]!,
            x: parseFloat(currentX.toFixed(1)),
          };
          currentX += cols[key]!.width;
        }
      });

      return {
        ...prev,
        tableConfig: {
          ...prev.tableConfig,
          columns: cols,
        },
      };
    });
  };

  // Reset table configuration to official baseline
  const handleResetTableToDefault = () => {
    setTemplate(prev => ({
      ...prev,
      tableConfig: {
        ...DEFAULT_TEMPLATE.tableConfig,
      },
    }));
  };

  // Mouse drag handling for positioning fields on A4 visual canvas
  const handleFieldMouseDown = (e: React.MouseEvent, field: FieldConfig) => {
    e.stopPropagation();
    setSelectedFieldId(field.id);
    setIsTableSelected(false);
    setIsDragging(true);
    setDragMode('field');
    setDragFieldId(field.id);
    setFieldStartMm({ x: field.x, y: field.y });

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const currentXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
      const currentYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);
      setDragStartMm({ x: currentXMm, y: currentYMm });
    }
  };

  // Mouse drag handling for Table Area repositioning
  const handleTableMoveMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTableSelected(true);
    setSelectedFieldId(null);
    setIsDragging(true);
    setDragMode('table-move');
    setTableStartMm({
      startY: template.tableConfig.startY,
      rowHeight: template.tableConfig.rowHeight,
      colWidth: 0,
    });

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const currentXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
      const currentYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);
      setDragStartMm({ x: currentXMm, y: currentYMm });
    }
  };

  // Mouse drag handling for Table Top Resize (startY)
  const handleTableTopResizeMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTableSelected(true);
    setSelectedFieldId(null);
    setIsDragging(true);
    setDragMode('table-resize-top');
    setTableStartMm({
      startY: template.tableConfig.startY,
      rowHeight: template.tableConfig.rowHeight,
      colWidth: 0,
    });

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const currentXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
      const currentYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);
      setDragStartMm({ x: currentXMm, y: currentYMm });
    }
  };

  // Mouse drag handling for Table Bottom Resize (rowHeight)
  const handleTableBottomResizeMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsTableSelected(true);
    setSelectedFieldId(null);
    setIsDragging(true);
    setDragMode('table-resize-bottom');
    setTableStartMm({
      startY: template.tableConfig.startY,
      rowHeight: template.tableConfig.rowHeight,
      colWidth: 0,
    });

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const currentXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
      const currentYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);
      setDragStartMm({ x: currentXMm, y: currentYMm });
    }
  };

  // Mouse drag handling for Column Divider resizing
  const handleColumnDividerMouseDown = (e: React.MouseEvent, colKey: string) => {
    e.stopPropagation();
    setIsTableSelected(true);
    setSelectedFieldId(null);
    setIsDragging(true);
    setDragMode('table-col-divider');
    setDragColKey(colKey);
    const existingCol = template.tableConfig.columns[colKey as keyof typeof template.tableConfig.columns];
    setTableStartMm({
      startY: template.tableConfig.startY,
      rowHeight: template.tableConfig.rowHeight,
      colWidth: existingCol?.width || 14,
    });

    if (canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const currentXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
      const currentYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);
      setDragStartMm({ x: currentXMm, y: currentYMm });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const mouseXMm = (e.clientX - rect.left) / (MM_TO_PX_BASE * zoom);
    const mouseYMm = (e.clientY - rect.top) / (MM_TO_PX_BASE * zoom);

    const deltaX = mouseXMm - dragStartMm.x;
    const deltaY = mouseYMm - dragStartMm.y;

    if (dragMode === 'field' && dragFieldId) {
      let nextX = fieldStartMm.x + deltaX;
      let nextY = fieldStartMm.y + deltaY;

      if (gridSnap > 0) {
        nextX = Math.round(nextX / gridSnap) * gridSnap;
        nextY = Math.round(nextY / gridSnap) * gridSnap;
      }

      // Keep within A4 sheet boundaries
      nextX = Math.max(0, Math.min(template.widthMm - 5, parseFloat(nextX.toFixed(1))));
      nextY = Math.max(0, Math.min(template.heightMm - 5, parseFloat(nextY.toFixed(1))));

      setTemplate(prev => ({
        ...prev,
        fields: prev.fields.map(f => {
          if (f.id === dragFieldId) {
            return { ...f, x: nextX, y: nextY };
          }
          return f;
        }),
      }));
    } else if (dragMode === 'table-move' || dragMode === 'table-resize-top') {
      let nextY = tableStartMm.startY + deltaY;
      if (gridSnap > 0) {
        nextY = Math.round(nextY / gridSnap) * gridSnap;
      }
      nextY = Math.max(25, Math.min(240, parseFloat(nextY.toFixed(1))));

      setTemplate(prev => ({
        ...prev,
        tableConfig: {
          ...prev.tableConfig,
          startY: nextY,
        },
      }));
    } else if (dragMode === 'table-resize-bottom') {
      const origTableHeight = tableStartMm.rowHeight * (template.tableConfig.maxRows || 31);
      let nextTableHeight = origTableHeight + deltaY;
      let nextRowH = nextTableHeight / (template.tableConfig.maxRows || 31);
      if (gridSnap > 0) {
        nextRowH = Math.round(nextRowH * 20) / 20; // 0.05 precision
      }
      nextRowH = Math.max(3.0, Math.min(12.0, parseFloat(nextRowH.toFixed(2))));

      setTemplate(prev => ({
        ...prev,
        tableConfig: {
          ...prev.tableConfig,
          rowHeight: nextRowH,
        },
      }));
    } else if (dragMode === 'table-col-divider' && dragColKey) {
      let nextW = tableStartMm.colWidth + deltaX;
      if (gridSnap > 0) {
        nextW = Math.round(nextW / gridSnap) * gridSnap;
      }
      nextW = Math.max(5, Math.min(140, parseFloat(nextW.toFixed(1))));

      setTemplate(prev => ({
        ...prev,
        tableConfig: {
          ...prev.tableConfig,
          columns: {
            ...prev.tableConfig.columns,
            [dragColKey]: {
              ...prev.tableConfig.columns[dragColKey as keyof typeof prev.tableConfig.columns]!,
              width: nextW,
            },
          },
        },
      }));
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    setDragMode('none');
    setDragFieldId(null);
    setDragColKey(null);
  };

  // Test Print / PDF generation
  const handleTestPrint = async () => {
    const settings = getSettings();
    const testClaim: ClaimRecord = {
      id: 'test-designer-claim',
      claimNumber: 'OT-DESIGN-PREVIEW',
      employeeName: userProfile?.name || 'Dasun Ramasingha',
      employeeNumber: userProfile?.employeeNumber || 'EMP-1001',
      designation: userProfile?.designation || 'Software Engineer',
      branch: userProfile?.branch || 'Colombo Head Office',
      department: userProfile?.department || 'IT Infrastructure & Operations',
      claimType: 'OT',
      month: 'October',
      year: 2026,
      claimDate: '2026-10-04',
      status: 'draft',
      rows: [
        {
          id: 'row-1',
          date: '2026-10-01',
          dayOfWeek: 'Thu',
          startTime: '08:00',
          endTime: '18:45',
          breakMinutes: 0,
          totalWorkMinutes: 645,
          rawOtMinutes: 120,
          totalMinutes: 120,
          totalFormatted: '02:00',
          reason: 'Emergency server patching & database synchronization',
        },
        {
          id: 'row-2',
          date: '2026-10-02',
          dayOfWeek: 'Fri',
          startTime: '08:00',
          endTime: '19:15',
          breakMinutes: 0,
          totalWorkMinutes: 675,
          rawOtMinutes: 150,
          totalMinutes: 120,
          totalFormatted: '02:00',
          reason: 'Network firewall deployment & verification',
        },
      ],
      totalMinutes: 240,
      totalHoursFormatted: '04:00',
      totalDecimalHours: 4.0,
      otDaysCount: 2,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      templateId: template.id,
      userId: currentUser?.uid || 'user-admin',
    };

    try {
      const result = await generateOvertimePdf(testClaim, template, settings.globalPrinterOffsetX, settings.globalPrinterOffsetY);
      setTestPdfUrl(result.url);
      setIsTestPdfOpen(true);
    } catch (err: any) {
      setSaveErrorMsg('Could not render test PDF: ' + err.message);
    }
  };

  // Copy Firestore Security Rules to clipboard
  const FIRESTORE_RULES_TEXT = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /test/{docId} { allow read, write: if true; }
    match /admins/{adminId} { allow read, write: if true; }
    match /users/{userId} { allow read, write: if true; }
    match /claims/{claimId} { allow read, write: if true; }
    match /templates/{templateId} { allow read, write: if true; }
    match /holidays/{holidayId} { allow read, write: if true; }
    match /pfDirectory/{pfNumber} { allow read, write: if true; }
    match /auditLogs/{logId} { allow read, write: if true; }
    match /branches/{branchId} { allow read, write: if true; }
    match /roles/{roleId} { allow read, write: if true; }
    match /departments/{departmentId} { allow read, write: if true; }
  }
}`;

  const handleCopyRules = () => {
    navigator.clipboard.writeText(FIRESTORE_RULES_TEXT);
    setCopiedRules(true);
    setTimeout(() => setCopiedRules(false), 3000);
  };

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-3xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xl text-center space-y-4 animate-scale-in">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 hc-amber:border-amber-400 text-amber-600 dark:text-amber-400 hc-amber:text-amber-300 flex items-center justify-center mx-auto shadow-inner">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black">Administrator Access Required</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 leading-relaxed max-w-md mx-auto">
          The Template Designer is exclusively available to system administrators. Standard users cannot add, edit, or delete claim form templates, or alter their assigned template layout.
        </p>
      </div>
    );
  }

  return (
    <div
      className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      {/* Top Banner & Template Selector Bar */}
      <div className="bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black shadow-xs mb-6">
        {!isAdmin && (
          <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Read-Only Preview:</strong> Only Administrators can add, edit, and delete templates. Contact an administrator to modify official form templates or assign them to your account.
            </span>
          </div>
        )}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Title & Template Selector */}
          <div className="flex flex-wrap items-center gap-3 min-w-0 w-full lg:w-auto">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 hc-light:text-black tracking-tight">
                  Template Designer
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800/60 hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400">
                  A4 ISO 216
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-200/80 mt-0.5">
                Upload your blank PDF/Image form and visually position dynamic text fields with millimeter accuracy.
              </p>
            </div>

            {/* Template Dropdown Selector & Direct Name Editor */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto ml-0 sm:ml-4">
              <div className="w-full sm:w-56 min-w-0">
                <ModernSelect
                  size="xs"
                  ariaLabel="Select Template"
                  modalTitle="Switch Form Template"
                  icon={<FileText className="w-3.5 h-3.5" />}
                  searchable={templateList.length > 5}
                  value={currentTemplateId}
                  onChange={handleSwitchTemplate}
                  triggerClassName="rounded-xl bg-slate-50 dark:bg-slate-800"
                  options={templateList.map(t => ({
                    value: t.id,
                    label: t.name,
                    code: t.isDefault ? 'Default' : undefined,
                  }))}
                />
              </div>

              {/* Direct Template Name Edit */}
              <div className="flex items-center gap-1.5 w-full sm:w-auto bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1 hc-dark:bg-black hc-dark:border-white hc-amber:bg-black hc-amber:border-amber-400">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hc-amber:text-amber-300 whitespace-nowrap shrink-0">Name:</span>
                <input
                  type="text"
                  value={template.name}
                  onChange={e => setTemplate(prev => ({ ...prev, name: e.target.value }))}
                  disabled={!isAdmin}
                  placeholder="e.g. Overtime Sheet"
                  className="bg-transparent text-xs font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 focus:outline-hidden min-w-0 flex-1 sm:w-44 sm:flex-none"
                />
              </div>

              {isAdmin && (
                <button
                  onClick={() => {
                    setNewTemplateName('');
                    setNewTemplateDesc('');
                    setIsNewModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 text-xs font-semibold transition hc-dark:bg-black hc-dark:text-white hc-dark:border-white hc-amber:bg-black hc-amber:text-amber-300 hc-amber:border-amber-400"
                  title="Create a new template"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              )}

              {isAdmin && !template.isDefault && (
                <button
                  onClick={() => setIsConfirmSetDefaultOpen(true)}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold transition hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-200"
                  title="Make this template the default for all employee claim forms"
                >
                  <Star className="w-3.5 h-3.5 text-amber-500" />
                  <span>Set Default</span>
                </button>
              )}

              {isAdmin && (
                <button
                  onClick={handleDeleteTemplate}
                  disabled={isSaving}
                  className="p-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 text-xs font-semibold transition"
                  title="Delete this template"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Upload PDF/Image Template Button */}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/jpg"
              className="hidden"
              onChange={handleTemplateFileUpload}
            />

            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploadingBackground}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 text-xs font-semibold transition disabled:opacity-50"
              title="Upload PDF or Image background template"
            >
              {isUploadingBackground ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 dark:text-amber-400" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              <span>{isUploadingBackground ? 'Rendering PDF...' : 'Upload PDF / Image'}</span>
            </button>

            {/* Test Print Preview Button */}
            <button
              onClick={handleTestPrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition hc-dark:bg-neutral-900 hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-200"
              title="Generate a test print PDF with sample overtime hours"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
              <span>Test Print</span>
            </button>

            {/* Export JSON Button */}
            <button
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition hc-dark:border-white hc-dark:text-white hc-amber:border-amber-400 hc-amber:text-amber-200"
              title="Export configuration as JSON file"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>

            {/* Import JSON Button */}
            <button
              onClick={() => jsonImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition hc-dark:border-white hc-dark:text-white hc-amber:border-amber-400 hc-amber:text-amber-200"
              title="Import JSON template configuration"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>
            <input
              ref={jsonImportRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={handleImportJson}
            />

            {/* Reset to standard */}
            <button
              onClick={handleResetToStandard}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition hc-dark:border-white hc-dark:text-white hc-amber:border-amber-400 hc-amber:text-amber-200"
              title="Reset coordinates to official baseline"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            {/* Security Rules Helper Modal Trigger */}
            <button
              onClick={() => setShowRulesModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs font-semibold transition hc-dark:bg-black hc-dark:border-white hc-dark:text-white hc-amber:bg-black hc-amber:border-amber-400 hc-amber:text-amber-300"
              title="View & copy Firestore security rules"
            >
              <Code className="w-3.5 h-3.5" />
              <span>Rules</span>
            </button>

            {/* Primary Save Button */}
            <button
              onClick={() => setIsConfirmSaveTemplateOpen(true)}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-bold shadow-xs hover:shadow-md transition disabled:opacity-50 cursor-pointer hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save to Cloud'}</span>
            </button>
          </div>
        </div>

        {/* Feedback Notifications */}
        {saveSuccessMsg && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200 font-medium animate-fadeIn">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
            <button
              onClick={() => setSaveSuccessMsg(null)}
              className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-100 font-bold ml-2 text-xs shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {saveErrorMsg && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 font-medium animate-fadeIn">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{saveErrorMsg}</span>
            </div>
            <button
              onClick={() => setShowRulesModal(true)}
              className="px-2 py-1 rounded bg-amber-200 dark:bg-amber-900/60 hover:bg-amber-300 text-amber-900 dark:text-amber-100 text-[11px] font-bold underline shrink-0"
            >
              View Firestore Rules
            </button>
          </div>
        )}
      </div>

      {/* Main Designer Grid: Live Preview Canvas (Left) + Property Inspector (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN: Visual Live Preview Canvas & Rulers */}
        <div className="lg:col-span-7 xl:col-span-8 min-w-0 flex flex-col items-center">
          {/* Canvas Controls Header */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2 p-2.5 mb-2 bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black text-xs text-slate-600 dark:text-slate-300 hc-amber:text-amber-200 shadow-2xs">
            {/* Left: Zoom Controls & Auto-Fit */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 mr-0.5">Zoom:</span>
              <button
                onClick={() => {
                  setIsFixedToScreen(false);
                  setZoom(z => Math.max(0.26, parseFloat((z - 0.15).toFixed(2))));
                }}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] font-bold text-slate-800 dark:text-white">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => {
                  setIsFixedToScreen(false);
                  setZoom(z => Math.min(2.0, parseFloat((z + 0.15).toFixed(2))));
                }}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>

              {/* Fit Screen button */}
              <button
                onClick={() => {
                  setIsFixedToScreen(true);
                  fitToScreen();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                  isFixedToScreen
                    ? 'bg-indigo-600 text-white shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
                title="Fix / Fit template background to screen size in white paper"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Fit Screen</span>
              </button>

              {/* Add Custom Text Button */}
              <button
                onClick={() => handleAddSampleText()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold transition ml-0.5"
                title="Add a custom text field to the white paper"
              >
                <Type className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>+ Custom Text</span>
              </button>

              {/* Add / Adjust Department Custom Text */}
              <button
                onClick={handleAddDepartmentField}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 text-xs font-semibold transition"
                title="Add or adjust Department custom text on the white paper"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>+ Department</span>
              </button>

              {/* Add / Adjust Branch Custom Text */}
              <button
                onClick={handleAddBranchField}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800/60 text-xs font-semibold transition"
                title="Add or adjust Branch custom text on the white paper"
              >
                <MapPin className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>+ Branch</span>
              </button>

              {/* Adjust Table Area Button */}
              <button
                onClick={() => {
                  setActiveTab('table');
                  setIsTableSelected(true);
                  setSelectedFieldId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  activeTab === 'table' || isTableSelected
                    ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                    : 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800/60'
                }`}
                title="Adjust table position, row height, and column widths"
              >
                <Table className="w-3.5 h-3.5" />
                <span>Adjust Table Area</span>
              </button>
            </div>

            {/* Right: Visual Toggles */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Sample Text Preview Toggle */}
              <label className="flex items-center gap-1.5 cursor-pointer bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={showSampleText}
                  onChange={e => setShowSampleText(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5"
                />
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Sample Text</span>
              </label>

              {/* Field Outlines */}
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBoundaries}
                  onChange={e => setShowBoundaries(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                />
                <span className="text-[11px]">Field Outlines</span>
              </label>

              {/* Rulers (mm) */}
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showRulers}
                  onChange={e => setShowRulers(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                />
                <span className="text-[11px]">Rulers (mm)</span>
              </label>

              {/* Grid Snap Selector */}
              <div className="w-[126px] shrink-0">
                <ModernSelect
                  size="xs"
                  ariaLabel="Grid Snap"
                  modalTitle="Grid Snap Increment"
                  searchable={false}
                  icon={<Grid className="w-3.5 h-3.5" />}
                  value={String(gridSnap)}
                  onChange={val => setGridSnap(parseFloat(val))}
                  triggerClassName="bg-slate-50 dark:bg-slate-800 h-7 text-[11px]"
                  options={[
                    { value: '0', label: 'Snap: Off' },
                    { value: '0.5', label: 'Snap: 0.5 mm' },
                    { value: '1', label: 'Snap: 1.0 mm' },
                    { value: '2', label: 'Snap: 2.0 mm' },
                  ]}
                />
              </div>

              {/* A4 Sheet Dimensions Chip */}
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                {template.widthMm} × {template.heightMm} mm (A4)
              </span>
            </div>
          </div>

          {/* Canvas Wrapper with Rulers - Fits Screen Container */}
          <div
            ref={containerRef}
            className="relative overflow-auto p-3 sm:p-4 md:p-6 bg-slate-300/80 dark:bg-slate-950 hc-dark:bg-neutral-950 hc-amber:bg-neutral-950 rounded-2xl border border-slate-300/90 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black max-h-[75dvh] min-h-[280px] sm:min-h-[420px] lg:min-h-[540px] w-full flex justify-center items-start shadow-inner"
          >
            {/* Horizontal Millimeter Ruler */}
            {showRulers && (
              <div
                className="absolute top-1 left-9 h-4 border-b border-slate-400 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 flex text-[8px] font-mono text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-300 select-none pointer-events-none"
                style={{ width: `${template.widthMm * MM_TO_PX_BASE * zoom}px` }}
              >
                {Array.from({ length: Math.ceil(template.widthMm / 10) }).map((_, i) => (
                  <div
                    key={i}
                    className="border-r border-slate-400 dark:border-slate-700 hc-dark:border-white/70 hc-amber:border-amber-400/70 h-full flex items-end justify-end pr-0.5 text-[7px]"
                    style={{ width: `${10 * MM_TO_PX_BASE * zoom}px` }}
                  >
                    {i * 10}
                  </div>
                ))}
              </div>
            )}

            {/* Vertical Millimeter Ruler */}
            {showRulers && (
              <div
                className="absolute top-9 left-1 w-6 border-r border-slate-400 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 flex flex-col text-[8px] font-mono text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 hc-amber:text-amber-300 select-none pointer-events-none"
                style={{ height: `${template.heightMm * MM_TO_PX_BASE * zoom}px` }}
              >
                {Array.from({ length: Math.ceil(template.heightMm / 10) }).map((_, i) => (
                  <div
                    key={i}
                    className="border-b border-slate-400 dark:border-slate-700 hc-dark:border-white/70 hc-amber:border-amber-400/70 w-full flex items-end justify-end pr-0.5 text-[7px]"
                    style={{ height: `${10 * MM_TO_PX_BASE * zoom}px` }}
                  >
                    {i * 10}
                  </div>
                ))}
              </div>
            )}

            {/* Authentic A4 White Paper Canvas Sheet */}
            <div
              ref={canvasRef}
              className={`relative bg-white shadow-2xl transition-transform border border-slate-300/90 ring-1 ring-slate-900/10 select-none shrink-0 ${
                showRulers ? 'mt-6 ml-6' : 'mt-1 ml-1'
              }`}
              style={{
                width: `${template.widthMm * MM_TO_PX_BASE * zoom}px`,
                height: `${template.heightMm * MM_TO_PX_BASE * zoom}px`,
                transformOrigin: 'top center',
              }}
              onClick={() => {
                setSelectedFieldId(null);
                setIsTableSelected(false);
              }}
            >
              {/* Background Layer: Official Blank Form (Image, PDF page, or Vector Form) */}
              <img
                src={template.backgroundImageUrl || getDefaultTemplateSvgDataUrl()}
                alt="A4 Blank Form Template"
                className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none opacity-95"
              />

              {/* Uploading Spinner Overlay */}
              {isUploadingBackground && (
                <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center gap-3 z-40">
                  <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
                  <p className="text-xs font-semibold text-slate-800">
                    Converting PDF Page 1 into high-resolution A4 canvas background...
                  </p>
                </div>
              )}

              {/* Dynamic Field Overlays with Real-Time Rotation & Positioning */}
              {template.fields.map(field => {
                if (!field.isVisible) return null;
                const isSelected = field.id === selectedFieldId;

                const leftPx = field.x * MM_TO_PX_BASE * zoom;
                const topPx = field.y * MM_TO_PX_BASE * zoom;
                const widthPx = field.width * MM_TO_PX_BASE * zoom;
                const heightPx = field.height * MM_TO_PX_BASE * zoom;
                const fontSizePx = Math.max(6, (field.fontSize * (96 / 72)) * zoom);

                // Sample text display logic
                const displayText = showSampleText
                  ? (field.sampleValue || field.name)
                  : field.name;

                return (
                  <div
                    key={field.id}
                    onMouseDown={e => handleFieldMouseDown(e, field)}
                    onClick={e => {
                      e.stopPropagation();
                      setSelectedFieldId(field.id);
                      setIsTableSelected(false);
                      setActiveTab('fields');
                    }}
                    className={`absolute flex items-center px-1 overflow-hidden transition-colors cursor-move ${
                      isSelected
                        ? 'border-2 border-indigo-600 bg-indigo-500/20 z-30 shadow-md ring-2 ring-indigo-300'
                        : showBoundaries
                        ? 'border border-dashed border-indigo-400 bg-indigo-50/20 hover:border-indigo-600 hover:bg-indigo-100/30 z-10'
                        : 'border border-transparent hover:border-slate-400 z-10'
                    }`}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      fontSize: `${fontSizePx}px`,
                      fontFamily: field.fontFamily || 'Helvetica',
                      fontWeight: field.isBold ? 'bold' : 'normal',
                      textAlign: field.alignment || 'left',
                      color: field.color || '#000000',
                      letterSpacing: field.charSpacing ? `${field.charSpacing * MM_TO_PX_BASE * zoom}px` : undefined,
                      transform: field.rotation ? `rotate(${field.rotation}deg)` : undefined,
                      transformOrigin: 'top left',
                    }}
                    title={`${field.name} (${field.x.toFixed(1)}mm, ${field.y.toFixed(1)}mm, rot: ${field.rotation || 0}°)`}
                  >
                    <span className="truncate w-full select-none leading-none">
                      {displayText}
                    </span>

                    {/* Coordinates chip badge when selected */}
                    {isSelected && (
                      <span className="absolute -top-5 left-0 px-1.5 py-0.5 bg-indigo-600 text-white font-mono text-[9px] font-bold rounded shadow-xs pointer-events-none whitespace-nowrap z-50">
                        {field.x.toFixed(1)}mm, {field.y.toFixed(1)}mm {field.rotation ? `(${field.rotation}°)` : ''}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Interactive Table Area Overlay & Adjustment Handles */}
              {template.tableConfig?.enabled && (() => {
                const tbl = template.tableConfig;
                const cols = tbl.columns;
                const colKeysList: (keyof typeof cols)[] = [
                  'date', 'day', 'reason', 'approvedBy', 'startTime', 'endTime', 'totalHours', 'otHoursClaimed', 'specialHoursClaimed'
                ];
                const activeColsList = colKeysList
                  .map(k => ({ key: k, col: cols[k] }))
                  .filter((c): c is { key: keyof typeof cols; col: NonNullable<typeof c.col> } => !!c.col);

                const minColX = activeColsList.length > 0 ? Math.min(...activeColsList.map(c => c.col.x)) : 13;
                const maxColX = activeColsList.length > 0 ? Math.max(...activeColsList.map(c => c.col.x + c.col.width)) : 198;
                const tblWidthMm = Math.max(20, maxColX - minColX);
                const tblHeightMm = tbl.rowHeight * (tbl.maxRows || 31);

                const isHighlighting = isTableSelected || activeTab === 'table' || showBoundaries;

                return (
                  <>
                    {/* Interactive Table Area Bounding Box */}
                    {isHighlighting && (
                      <div
                        onClick={e => {
                          e.stopPropagation();
                          setIsTableSelected(true);
                          setSelectedFieldId(null);
                          setActiveTab('table');
                        }}
                        className={`absolute z-20 transition-all ${
                          isTableSelected || activeTab === 'table'
                            ? 'border-2 border-amber-500 bg-amber-500/10 ring-2 ring-amber-300 shadow-md cursor-pointer'
                            : 'border border-dashed border-amber-400/80 bg-amber-500/5 hover:border-amber-600 hover:bg-amber-500/15 cursor-pointer'
                        }`}
                        style={{
                          left: `${minColX * MM_TO_PX_BASE * zoom}px`,
                          top: `${tbl.startY * MM_TO_PX_BASE * zoom}px`,
                          width: `${tblWidthMm * MM_TO_PX_BASE * zoom}px`,
                          height: `${tblHeightMm * MM_TO_PX_BASE * zoom}px`,
                        }}
                      >
                        {/* Top Move / Title Bar */}
                        <div
                          onMouseDown={handleTableMoveMouseDown}
                          className="absolute -top-7 left-0 right-0 h-6 bg-amber-500 text-white flex items-center justify-between px-2 rounded-t-md text-[10px] font-bold shadow-xs cursor-move select-none"
                          title="Click and drag to move table vertically"
                        >
                          <div className="flex items-center gap-1">
                            <Move className="w-3 h-3" />
                            <span>Table Area ({tbl.startY.toFixed(1)}mm • 31 Rows)</span>
                          </div>
                          <span className="font-mono text-[9px] bg-amber-600 px-1 py-0.5 rounded">
                            Row: {tbl.rowHeight.toFixed(2)}mm
                          </span>
                        </div>

                        {/* Top Drag Handle (startY resize) */}
                        <div
                          onMouseDown={handleTableTopResizeMouseDown}
                          className="absolute -top-2 left-1/2 -translate-x-1/2 w-8 h-3.5 bg-amber-600 border border-white text-white rounded-full flex items-center justify-center cursor-ns-resize shadow-md z-30"
                          title="Drag up or down to adjust Table Start Y position"
                        >
                          <span className="text-[8px] font-bold leading-none">↕</span>
                        </div>

                        {/* Bottom Drag Handle (rowHeight / table height resize) */}
                        <div
                          onMouseDown={handleTableBottomResizeMouseDown}
                          className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-8 h-3.5 bg-amber-600 border border-white text-white rounded-full flex items-center justify-center cursor-ns-resize shadow-md z-30"
                          title="Drag up or down to adjust Row Height and Table Height"
                        >
                          <span className="text-[8px] font-bold leading-none">↕</span>
                        </div>

                        {/* Column boundary markers & draggable divider handles */}
                        {activeColsList.map(({ key, col }) => {
                          const colRightPx = (col.x + col.width - minColX) * MM_TO_PX_BASE * zoom;
                          return (
                            <div
                              key={key}
                              className="absolute top-0 bottom-0 pointer-events-none border-r border-amber-400/40"
                              style={{ left: `${colRightPx}px` }}
                            >
                              {/* Draggable column divider handle at top */}
                              <div
                                onMouseDown={e => handleColumnDividerMouseDown(e, key)}
                                className="pointer-events-auto absolute -top-3 -right-2 w-4 h-4 bg-white border border-amber-500 rounded-full shadow-xs cursor-ew-resize flex items-center justify-center z-30 hover:bg-amber-100"
                                title={`Drag to adjust width of column "${key}"`}
                              >
                                <span className="text-[7px] text-amber-700 font-bold">↔</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Realistic Sample Table Data Rows inside Columns */}
                    {showSampleText && (
                      <div className="absolute inset-0 pointer-events-none select-none z-15 overflow-hidden">
                        {SAMPLE_TABLE_ROWS.map((row, idx) => {
                          const rowYMm = tbl.startY + idx * tbl.rowHeight;
                          const rowTopPx = rowYMm * MM_TO_PX_BASE * zoom;
                          const rowHeightPx = tbl.rowHeight * MM_TO_PX_BASE * zoom;
                          const fontSizePx = Math.max(6, (tbl.fontSize * (96 / 72)) * zoom);

                          return (
                            <div
                              key={idx}
                              className="absolute left-0 right-0 flex items-center"
                              style={{
                                top: `${rowTopPx}px`,
                                height: `${rowHeightPx}px`,
                                fontSize: `${fontSizePx}px`,
                                fontFamily: tbl.fontFamily || 'Helvetica',
                                fontWeight: tbl.isBold ? 'bold' : 'normal',
                                color: '#1e293b',
                              }}
                            >
                              {/* 1. Date */}
                              {cols.date && (
                                <span
                                  className="absolute truncate px-0.5"
                                  style={{
                                    left: `${cols.date.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.date.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.date.align || 'center',
                                  }}
                                >
                                  {row.date}
                                </span>
                              )}

                              {/* 2. Day */}
                              {cols.day && (
                                <span
                                  className="absolute truncate px-0.5"
                                  style={{
                                    left: `${cols.day.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.day.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.day.align || 'center',
                                  }}
                                >
                                  {row.day}
                                </span>
                              )}

                              {/* 3. Reason */}
                              {cols.reason && (
                                <span
                                  className="absolute truncate px-0.5 text-slate-800"
                                  style={{
                                    left: `${cols.reason.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.reason.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.reason.align || 'left',
                                  }}
                                >
                                  {row.reason}
                                </span>
                              )}

                              {/* 4. Approved By */}
                              {cols.approvedBy && (
                                <span
                                  className="absolute truncate px-0.5 font-semibold text-slate-700"
                                  style={{
                                    left: `${cols.approvedBy.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.approvedBy.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.approvedBy.align || 'center',
                                  }}
                                >
                                  {row.approvedBy}
                                </span>
                              )}

                              {/* 5. Start Time */}
                              {cols.startTime && (
                                <span
                                  className="absolute truncate px-0.5"
                                  style={{
                                    left: `${cols.startTime.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.startTime.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.startTime.align || 'center',
                                  }}
                                >
                                  {row.startTime}
                                </span>
                              )}

                              {/* 6. End Time */}
                              {cols.endTime && (
                                <span
                                  className="absolute truncate px-0.5"
                                  style={{
                                    left: `${cols.endTime.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.endTime.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.endTime.align || 'center',
                                  }}
                                >
                                  {row.endTime}
                                </span>
                              )}

                              {/* 7. Total Hours */}
                              {cols.totalHours && (
                                <span
                                  className="absolute truncate px-0.5 font-semibold text-slate-800"
                                  style={{
                                    left: `${cols.totalHours.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.totalHours.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.totalHours.align || 'center',
                                  }}
                                >
                                  {row.totalHours}
                                </span>
                              )}

                              {/* 8. OT Hours Claimed (A) */}
                              {cols.otHoursClaimed && (
                                <span
                                  className="absolute truncate px-0.5 font-bold text-blue-800"
                                  style={{
                                    left: `${cols.otHoursClaimed.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.otHoursClaimed.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.otHoursClaimed.align || 'center',
                                  }}
                                >
                                  {row.otHoursClaimed}
                                </span>
                              )}

                              {/* 9. Special Assignment (B) */}
                              {cols.specialHoursClaimed && (
                                <span
                                  className="absolute truncate px-0.5 font-bold text-indigo-800"
                                  style={{
                                    left: `${cols.specialHoursClaimed.x * MM_TO_PX_BASE * zoom}px`,
                                    width: `${cols.specialHoursClaimed.width * MM_TO_PX_BASE * zoom}px`,
                                    textAlign: cols.specialHoursClaimed.align || 'center',
                                  }}
                                >
                                  {row.specialHoursClaimed}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Field Inspector, Page Size, & Properties Panel */}
        <div className="lg:col-span-5 xl:col-span-4 min-w-0 space-y-4">
          {/* Navigation Tabs for Inspector */}
          <div className="grid grid-cols-2 sm:flex gap-1 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-neutral-900 hc-dark:border hc-dark:border-white hc-amber:border hc-amber:border-amber-400 p-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hc-amber:text-amber-200">
            <button
              onClick={() => setActiveTab('fields')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                activeTab === 'fields' ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black' : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Fields ({template.fields.length})
            </button>
            <button
              onClick={() => setActiveTab('pageSize')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                activeTab === 'pageSize' ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black' : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              A4 Page Size
            </button>
            <button
              onClick={() => setActiveTab('table')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                activeTab === 'table' ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black' : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Table Area
            </button>
            <button
              onClick={() => setActiveTab('printer')}
              className={`flex-1 py-1.5 rounded-lg transition ${
                activeTab === 'printer' ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black' : 'hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Offset
            </button>
          </div>

          {/* TAB 1: Dynamic Text Fields Manager */}
          {activeTab === 'fields' && (
            <div className="space-y-4">
              {/* Field Selector & Add Field Dropdown */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">
                    Template Fields
                  </label>

                  <div className="relative">
                    <button
                      onClick={() => setShowPresetsMenu(prev => !prev)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shadow-xs hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Field</span>
                    </button>

                    {/* Presets Dropdown */}
                    {showPresetsMenu && (
                      <div className="absolute right-0 top-8 w-[min(86vw,15rem)] max-h-[60dvh] overflow-y-auto bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 py-1.5 z-50 animate-fadeIn">
                        <div className="px-3 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 hc-amber:text-amber-300/70 uppercase tracking-wider">
                          Overtime Form Presets
                        </div>
                        {FIELD_PRESETS.map(preset => (
                          <button
                            key={preset.key}
                            onClick={() => handleAddField(preset.key)}
                            className="w-full text-left px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center justify-between"
                          >
                            <span>{preset.name}</span>
                            <span className="text-[10px] text-slate-400 font-mono">{preset.key}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Quick Add / Jump to Custom Texts */}
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40">
                  <button
                    type="button"
                    onClick={() => handleAddSampleText()}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-semibold transition"
                    title="Add a custom text box"
                  >
                    <Type className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    <span>+ Custom Text</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddDepartmentField}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 text-[11px] font-semibold transition"
                    title="Add or edit Department custom text"
                  >
                    <Building2 className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                    <span>+ Department</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddBranchField}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800/60 text-[11px] font-semibold transition"
                    title="Add or edit Branch custom text"
                  >
                    <MapPin className="w-3 h-3 text-violet-600 dark:text-violet-400" />
                    <span>+ Branch</span>
                  </button>
                </div>

                {/* Field List Pills */}
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {template.fields.map(f => (
                    <button
                      key={f.id}
                      onClick={() => setSelectedFieldId(f.id)}
                      className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-xs transition text-left ${
                        f.id === selectedFieldId
                          ? 'bg-indigo-600 text-white font-semibold hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                          : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hc-dark:bg-neutral-900 hc-dark:text-white hc-amber:bg-neutral-900 hc-amber:text-amber-100'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="truncate">{f.name}</span>
                        {f.key === 'department' && (
                          <span className={`text-[9px] px-1 rounded font-bold uppercase ${f.id === selectedFieldId ? 'bg-indigo-700 text-indigo-100 hc-dark:bg-black hc-dark:text-white' : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'}`}>
                            Dept
                          </span>
                        )}
                        {f.key === 'branch' && (
                          <span className={`text-[9px] px-1 rounded font-bold uppercase ${f.id === selectedFieldId ? 'bg-indigo-700 text-indigo-100 hc-dark:bg-black hc-dark:text-white' : 'bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300'}`}>
                            Branch
                          </span>
                        )}
                        {(f.key.startsWith('text_') || f.key.startsWith('custom_')) && (
                          <span className={`text-[9px] px-1 rounded font-bold uppercase ${f.id === selectedFieldId ? 'bg-indigo-700 text-indigo-100 hc-dark:bg-black hc-dark:text-white' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'}`}>
                            Custom
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          f.id === selectedFieldId ? 'text-indigo-200 hc-dark:text-neutral-700 hc-amber:text-black/80' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {f.x.toFixed(1)}, {f.y.toFixed(1)} mm {f.rotation ? `(${f.rotation}°)` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected Field Editor Form */}
              {selectedField ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-4 text-xs">
                  {/* Field Header & Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 hc-dark:border-white/25 hc-amber:border-amber-400/40 pb-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm truncate">{selectedField.name}</h3>
                      <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 break-all">Key: {selectedField.key}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={handleDuplicateField}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        title="Duplicate Field"
                      >
                        <Copy className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => updateFieldProperty('isVisible', !selectedField.isVisible)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                        title={selectedField.isVisible ? 'Hide Field' : 'Show Field'}
                      >
                        {selectedField.isVisible ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-slate-400" />
                        )}
                      </button>

                      <button
                        onClick={() => handleRemoveField(selectedField.id)}
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400"
                        title="Delete Field"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 1. Field Label Name */}
                  <div>
                    <label className="block text-slate-700 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] font-semibold mb-1">
                      Field Display Name
                    </label>
                    <input
                      type="text"
                      value={selectedField.name}
                      onChange={e => updateFieldProperty('name', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white bg-white dark:bg-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      placeholder="e.g. Employee Full Name"
                    />
                  </div>

                  {/* 2. Position Coordinates in Millimeters (X / Y) */}
                  <div>
                    <span className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider mb-2">
                      Position Coordinates (A4 mm)
                    </span>
                    <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                          Horizontal X (mm)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={selectedField.x}
                          onChange={e => updateFieldProperty('x', parseFloat(e.target.value) || 0)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                          Vertical Y (mm)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          value={selectedField.y}
                          onChange={e => updateFieldProperty('y', parseFloat(e.target.value) || 0)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 3. Dimensions (Width & Height in mm) */}
                  <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                        Width (mm)
                      </label>
                      <input
                        type="number"
                        step="1"
                        value={selectedField.width}
                        onChange={e => updateFieldProperty('width', parseFloat(e.target.value) || 10)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                        Height (mm)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={selectedField.height}
                        onChange={e => updateFieldProperty('height', parseFloat(e.target.value) || 4)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* 4. Typography (Font Size & Font Family) */}
                  <div>
                    <span className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider mb-2">
                      Typography &amp; Style
                    </span>
                    <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                          Font Size (pt)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="5"
                          max="36"
                          value={selectedField.fontSize}
                          onChange={e => updateFieldProperty('fontSize', parseFloat(e.target.value) || 8)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 text-[11px] font-semibold mb-1">
                          Font Family
                        </label>
                        <ModernSelect
                          size="xs"
                          ariaLabel="Font Family"
                          modalTitle="Select Font Family"
                          icon={<Type className="w-3.5 h-3.5" />}
                          searchable={false}
                          value={selectedField.fontFamily}
                          onChange={val => updateFieldProperty('fontFamily', val as FontFamily)}
                          options={[
                            { value: 'Helvetica', label: 'Helvetica / Arial' },
                            { value: 'TimesRoman', label: 'Times New Roman' },
                            { value: 'Courier', label: 'Courier Monospace' },
                          ]}
                        />
                      </div>
                    </div>

                    {/* Weight & Alignment */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedField.isBold}
                          onChange={e => updateFieldProperty('isBold', e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                        />
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Bold Weight</span>
                      </label>

                      {/* Alignment Buttons */}
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => updateFieldProperty('alignment', 'left')}
                          className={`px-2.5 py-1 rounded text-[10px] font-semibold ${
                            selectedField.alignment === 'left'
                              ? 'bg-indigo-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          Left
                        </button>
                        <button
                          onClick={() => updateFieldProperty('alignment', 'center')}
                          className={`px-2.5 py-1 rounded text-[10px] font-semibold ${
                            selectedField.alignment === 'center'
                              ? 'bg-indigo-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          Center
                        </button>
                        <button
                          onClick={() => updateFieldProperty('alignment', 'right')}
                          className={`px-2.5 py-1 rounded text-[10px] font-semibold ${
                            selectedField.alignment === 'right'
                              ? 'bg-indigo-600 text-white hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          Right
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 5. Rotation (0°, 90°, 180°, 270°, or fine angle) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider">
                        Field Rotation
                      </span>
                      <span className="font-mono text-indigo-600 dark:text-indigo-400 font-bold text-[11px]">
                        {selectedField.rotation || 0}°
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 mb-2">
                      {[0, 90, 180, 270].map(angle => (
                        <button
                          key={angle}
                          onClick={() => updateFieldProperty('rotation', angle)}
                          className={`flex-1 py-1 rounded text-[10px] font-semibold border ${
                            (selectedField.rotation || 0) === angle
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          {angle}°
                        </button>
                      ))}
                    </div>

                    <input
                      type="range"
                      min="0"
                      max="360"
                      step="5"
                      value={selectedField.rotation || 0}
                      onChange={e => updateFieldProperty('rotation', parseInt(e.target.value))}
                      className="w-full accent-indigo-600 cursor-pointer"
                    />
                  </div>

                  {/* 6. Custom Text & Sample Value Input */}
                  <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                    <div className="flex items-center justify-between">
                      <label className="block text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] font-bold">
                        Custom Text / Sample Preview Value
                      </label>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">Live Preview</span>
                    </div>

                    <input
                      type="text"
                      value={selectedField.sampleValue || ''}
                      onChange={e => updateFieldProperty('sampleValue', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-slate-900 dark:text-white bg-white dark:bg-slate-900 text-xs font-semibold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                      placeholder="Enter custom text..."
                    />

                    {/* Department Specific Custom Text Presets */}
                    {(selectedField.key === 'department' || selectedField.name.toLowerCase().includes('dept')) && (
                      <div className="pt-1.5 space-y-1.5">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                          Department Custom Text Suggestions:
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {[
                            'IT Operations & Infrastructure',
                            'Corporate Banking Division',
                            'Credit & Risk Management',
                            'Treasury & Foreign Exchange',
                            'Retail Banking & Branches',
                            'Finance & Accounts',
                            'Human Resources Division',
                          ].map(preset => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateFieldProperty('sampleValue', preset)}
                              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[10px] font-medium transition shadow-2xs"
                            >
                              +{preset}
                            </button>
                          ))}
                        </div>

                        {/* Quick Align to Form 10756 Department Line */}
                        <button
                          type="button"
                          onClick={() => {
                            updateFieldProperty('x', 136);
                            updateFieldProperty('y', 47);
                            updateFieldProperty('width', 60);
                            updateFieldProperty('height', 4.5);
                            updateFieldProperty('fontSize', 9);
                          }}
                          className="w-full py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-semibold text-[11px] border border-blue-200 dark:border-blue-800/60 transition mt-1"
                        >
                          Snap to Form 10756 Department Line (x: 136, y: 47mm)
                        </button>
                      </div>
                    )}

                    {/* Branch Specific Custom Text Presets */}
                    {(selectedField.key === 'branch' || selectedField.name.toLowerCase().includes('branch')) && (
                      <div className="pt-1.5 space-y-1.5">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">
                          Branch Custom Text Suggestions:
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {[
                            'BOC Colombo Main Branch',
                            'Corporate Branch',
                            'Head Office - Colombo',
                            'Kandy Super Grade Branch',
                            'Galle Fort Branch',
                            'Kurunegala City Branch',
                            'Jaffna Main Branch',
                          ].map(preset => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateFieldProperty('sampleValue', preset)}
                              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[10px] font-medium transition shadow-2xs"
                            >
                              +{preset}
                            </button>
                          ))}
                        </div>

                        {/* Quick Align to Form 10756 Branch Line */}
                        <button
                          type="button"
                          onClick={() => {
                            updateFieldProperty('x', 136);
                            updateFieldProperty('y', 36.8);
                            updateFieldProperty('width', 60);
                            updateFieldProperty('height', 4.5);
                            updateFieldProperty('fontSize', 9);
                          }}
                          className="w-full py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-300 font-semibold text-[11px] border border-violet-200 dark:border-violet-800/60 transition mt-1"
                        >
                          Snap to Form 10756 Branch Line (x: 136, y: 36.8mm)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 text-slate-400 dark:text-slate-500">
                  <Sliders className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                  <p className="text-xs font-semibold">Select a field on the canvas or from the list to edit its properties.</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: A4 Page Size & Background Template */}
          {activeTab === 'pageSize' && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-5 text-xs">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm mb-1">A4 Page Settings</h3>
                <p className="text-slate-500 dark:text-slate-400 hc-dark:text-neutral-300 text-xs">
                  Standard ISO 216 dimensions used across governmental and organizational overtime claims.
                </p>
              </div>

              {/* Standard Dimensions Display */}
              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 font-mono">
                <div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">Width</span>
                  <span className="text-base font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">210 mm</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">8.27 inches</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block">Height</span>
                  <span className="text-base font-bold text-slate-800 dark:text-white hc-amber:text-amber-100">297 mm</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">11.69 inches</span>
                </div>
              </div>

              {/* Orientation Buttons */}
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider mb-2">
                  Page Orientation
                </label>
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                  <button
                    onClick={() =>
                      setTemplate(prev => ({
                        ...prev,
                        pageSize: 'A4',
                        widthMm: 210,
                        heightMm: 297,
                      }))
                    }
                    className={`py-2 rounded-xl text-xs font-semibold border ${
                      template.widthMm === 210 && template.heightMm === 297
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    Portrait (210 × 297 mm)
                  </button>
                  <button
                    onClick={() =>
                      setTemplate(prev => ({
                        ...prev,
                        pageSize: 'A4',
                        widthMm: 297,
                        heightMm: 210,
                      }))
                    }
                    className={`py-2 rounded-xl text-xs font-semibold border ${
                      template.widthMm === 297 && template.heightMm === 210
                        ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    Landscape (297 × 210 mm)
                  </button>
                </div>
              </div>

              {/* Background Status & Re-upload */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider mb-2">
                  Background Template
                </span>
                <p className="text-slate-500 dark:text-slate-400 mb-3 text-[11px]">
                  Format:{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200 uppercase">
                    {template.backgroundType || 'image'}
                  </span>{' '}
                  ({template.backgroundImageUrl ? 'Custom uploaded form loaded' : 'Official baseline'})
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold text-xs flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload New PDF / Image Template</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: 31-Day Table Configuration & Column Adjustments */}
          {activeTab === 'table' && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-4 sm:p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-5 text-xs max-h-[70dvh] lg:max-h-[82dvh] overflow-y-auto">
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Table className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm">Table Area &amp; Columns</h3>
                  </div>
                  <span className="text-[10px] font-mono text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 px-2 py-0.5 rounded font-bold">
                    31 Rows Grid
                  </span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">
                  Adjust table vertical position (Start Y), row height, and fine-tune each of the 9 columns across the A4 white paper.
                </p>
              </div>

              {/* Quick Layout Presets */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200 dark:border-slate-700 space-y-2">
                <span className="block font-bold text-slate-700 dark:text-slate-200 text-[11px] uppercase tracking-wider">
                  Quick Actions &amp; Presets
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={handleResetTableToDefault}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 font-semibold text-[11px] transition shadow-2xs"
                    title="Reset to official Bank of Ceylon Form 10756 coordinates"
                  >
                    Reset Form 10756
                  </button>
                  <button
                    onClick={handlePackColumnsSequentially}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 font-semibold text-[11px] transition shadow-2xs"
                    title="Align and pack columns from left to right without gaps or overlapping"
                  >
                    Pack Columns Evenly
                  </button>
                  <button
                    onClick={() =>
                      setTemplate(prev => ({
                        ...prev,
                        tableConfig: { ...prev.tableConfig, rowHeight: 5.0 },
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-medium"
                  >
                    Compact (5.0mm)
                  </button>
                  <button
                    onClick={() =>
                      setTemplate(prev => ({
                        ...prev,
                        tableConfig: { ...prev.tableConfig, rowHeight: 5.45 },
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-medium"
                  >
                    Standard (5.45mm)
                  </button>
                  <button
                    onClick={() =>
                      setTemplate(prev => ({
                        ...prev,
                        tableConfig: { ...prev.tableConfig, rowHeight: 6.0 },
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-medium"
                  >
                    Spacious (6.0mm)
                  </button>
                </div>
              </div>

              {/* Table Geometry Card: Start Y, Row Height, Font */}
              <div className="space-y-3.5 p-3.5 rounded-xl bg-white dark:bg-slate-950/60 hc-dark:bg-black hc-amber:bg-black border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400">
                <span className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider">
                  Table Position &amp; Row Dimensions
                </span>

                {/* Start Y with quick step buttons */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-semibold text-xs">Start Y Position (mm)</label>
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">Distance from top edge</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            startY: Math.max(10, parseFloat((prev.tableConfig.startY - 1).toFixed(1))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Move up 1.0 mm"
                    >
                      -1.0
                    </button>
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            startY: Math.max(10, parseFloat((prev.tableConfig.startY - 0.5).toFixed(1))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Move up 0.5 mm"
                    >
                      -0.5
                    </button>
                    <input
                      type="number"
                      step="0.5"
                      value={template.tableConfig.startY}
                      onChange={e =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            startY: parseFloat(e.target.value) || 72.8,
                          },
                        }))
                      }
                      className="flex-1 min-w-[64px] rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center font-bold text-slate-900 dark:text-white bg-white dark:bg-slate-800"
                    />
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            startY: Math.min(250, parseFloat((prev.tableConfig.startY + 0.5).toFixed(1))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Move down 0.5 mm"
                    >
                      +0.5
                    </button>
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            startY: Math.min(250, parseFloat((prev.tableConfig.startY + 1).toFixed(1))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Move down 1.0 mm"
                    >
                      +1.0
                    </button>
                  </div>
                </div>

                {/* Row Height with quick step buttons */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-700 dark:text-slate-300 font-semibold text-xs">Row Height (mm)</label>
                    <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      Total Height: {((template.tableConfig.rowHeight || 5.45) * 31).toFixed(1)} mm
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            rowHeight: Math.max(3.0, parseFloat((prev.tableConfig.rowHeight - 0.2).toFixed(2))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Decrease row height by 0.2 mm"
                    >
                      -0.2
                    </button>
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            rowHeight: Math.max(3.0, parseFloat((prev.tableConfig.rowHeight - 0.05).toFixed(2))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Fine decrease by 0.05 mm"
                    >
                      -0.05
                    </button>
                    <input
                      type="number"
                      step="0.05"
                      value={template.tableConfig.rowHeight}
                      onChange={e =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            rowHeight: parseFloat(e.target.value) || 5.45,
                          },
                        }))
                      }
                      className="flex-1 min-w-[64px] rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center font-bold text-slate-900 dark:text-white bg-white dark:bg-slate-800"
                    />
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            rowHeight: Math.min(12.0, parseFloat((prev.tableConfig.rowHeight + 0.05).toFixed(2))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Fine increase by 0.05 mm"
                    >
                      +0.05
                    </button>
                    <button
                      onClick={() =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            rowHeight: Math.min(12.0, parseFloat((prev.tableConfig.rowHeight + 0.2).toFixed(2))),
                          },
                        }))
                      }
                      className="px-1.5 sm:px-2 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-mono font-bold"
                      title="Increase row height by 0.2 mm"
                    >
                      +0.2
                    </button>
                  </div>
                </div>

                {/* Typography: Font Size & Font Family */}
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1 text-[11px]">
                      Table Font Size (pt)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="5"
                      max="14"
                      value={template.tableConfig.fontSize}
                      onChange={e =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            fontSize: parseFloat(e.target.value) || 8,
                          },
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 font-mono text-center font-bold bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1 text-[11px]">
                      Table Font Family
                    </label>
                    <ModernSelect
                      size="xs"
                      ariaLabel="Table Font Family"
                      modalTitle="Select Table Font Family"
                      icon={<Type className="w-3.5 h-3.5" />}
                      searchable={false}
                      value={template.tableConfig.fontFamily}
                      onChange={val =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            fontFamily: val as FontFamily,
                          },
                        }))
                      }
                      options={[
                        { value: 'Helvetica', label: 'Helvetica / Arial' },
                        { value: 'TimesRoman', label: 'Times New Roman' },
                        { value: 'Courier', label: 'Courier Monospace' },
                      ]}
                    />
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={template.tableConfig.isBold}
                      onChange={e =>
                        setTemplate(prev => ({
                          ...prev,
                          tableConfig: {
                            ...prev.tableConfig,
                            isBold: e.target.checked,
                          },
                        }))
                      }
                      className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                    />
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Bold Table Text</span>
                  </label>

                  <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                    Max Rows: {template.tableConfig.maxRows || 31}
                  </span>
                </div>
              </div>

              {/* All 9 Columns Position & Width Adjuster */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="block font-bold text-slate-800 dark:text-slate-200 hc-amber:text-amber-200 text-[11px] uppercase tracking-wider">
                    Adjust All 9 Columns
                  </span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">Position &amp; Width</span>
                </div>

                <div className="space-y-2.5">
                  {TABLE_COLUMN_INFO.map(colInfo => {
                    const col = template.tableConfig.columns[colInfo.key] || {
                      x: colInfo.defaultX,
                      width: colInfo.defaultWidth,
                      align: colInfo.defaultAlign,
                    };

                    const endX = parseFloat((col.x + col.width).toFixed(1));

                    return (
                      <div
                        key={colInfo.key}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 hc-dark:bg-neutral-900 hc-amber:bg-amber-950/30 border border-slate-200 dark:border-slate-700 hc-dark:border-white hc-amber:border-amber-400 hover:border-indigo-300 dark:hover:border-indigo-500 transition"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-xs">{colInfo.nameEn}</span>
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 ml-1.5 font-medium font-sans">
                              ({colInfo.nameSi})
                            </span>
                          </div>
                          <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 shrink-0">
                            {col.x.toFixed(1)} → {endX.toFixed(1)} mm
                          </span>
                        </div>

                        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2 text-[11px]">
                          {/* Column X */}
                          <div>
                            <label className="block text-slate-500 dark:text-slate-400 text-[10px] mb-0.5">Start X (mm)</label>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() =>
                                  handleUpdateColumn(
                                    colInfo.key,
                                    'x',
                                    Math.max(0, parseFloat((col.x - 0.5).toFixed(1)))
                                  )
                                }
                                className="px-1.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                step="0.5"
                                value={col.x}
                                onChange={e =>
                                  handleUpdateColumn(colInfo.key, 'x', parseFloat(e.target.value) || 0)
                                }
                                className="w-full rounded border border-slate-300 dark:border-slate-700 px-1 py-1 font-mono text-center text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                              />
                              <button
                                onClick={() =>
                                  handleUpdateColumn(
                                    colInfo.key,
                                    'x',
                                    Math.min(210, parseFloat((col.x + 0.5).toFixed(1)))
                                  )
                                }
                                className="px-1.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          {/* Column Width */}
                          <div>
                            <label className="block text-slate-500 dark:text-slate-400 text-[10px] mb-0.5">Width (mm)</label>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() =>
                                  handleUpdateColumn(
                                    colInfo.key,
                                    'width',
                                    Math.max(3, parseFloat((col.width - 0.5).toFixed(1)))
                                  )
                                }
                                className="px-1.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                step="0.5"
                                value={col.width}
                                onChange={e =>
                                  handleUpdateColumn(colInfo.key, 'width', parseFloat(e.target.value) || 10)
                                }
                                className="w-full rounded border border-slate-300 dark:border-slate-700 px-1 py-1 font-mono text-center text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                              />
                              <button
                                onClick={() =>
                                  handleUpdateColumn(
                                    colInfo.key,
                                    'width',
                                    Math.min(150, parseFloat((col.width + 0.5).toFixed(1)))
                                  )
                                }
                                className="px-1.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded border border-slate-200 dark:border-slate-700 font-mono text-[10px]"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Column Text Alignment */}
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">Text Align:</span>
                          <div className="flex items-center gap-1">
                            {(['left', 'center', 'right'] as TextAlignment[]).map(al => (
                              <button
                                key={al}
                                onClick={() => handleUpdateColumn(colInfo.key, 'align', al)}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold capitalize border ${
                                  col.align === al
                                    ? 'bg-indigo-600 text-white border-indigo-600 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                              >
                                {al}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Printer Calibration Offset */}
          {activeTab === 'printer' && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black p-5 shadow-xs border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 hc-light:border-black space-y-4 text-xs">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 text-sm mb-1">Hardware Printer Alignment</h3>
                <p className="text-slate-500 dark:text-slate-400 text-xs">
                  Global hardware offsets to align prints on pre-printed blank sheets.
                </p>
              </div>

              <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Offset X (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={template.printerOffsetX}
                    onChange={e =>
                      setTemplate(prev => ({
                        ...prev,
                        printerOffsetX: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-2 py-1.5 font-mono text-center"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">Offset Y (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={template.printerOffsetY}
                    onChange={e =>
                      setTemplate(prev => ({
                        ...prev,
                        printerOffsetY: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-2 py-1.5 font-mono text-center"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL: Create New Template */}
      {isNewModalOpen && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-slate-900/50 dark:bg-black/75 backdrop-blur-xs p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl max-w-md w-full modal-panel-safe max-h-[92dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 animate-fadeIn">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 mb-1">Create New Overtime Template</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Create a custom A4 template configuration with custom field coordinates.
            </p>

            <form onSubmit={handleCreateNewTemplate} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Template Name *</label>
                <input
                  type="text"
                  required
                  value={newTemplateName}
                  onChange={e => setNewTemplateName(e.target.value)}
                  placeholder="e.g. Branch Special Form B"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newTemplateDesc}
                  onChange={e => setNewTemplateDesc(e.target.value)}
                  placeholder="e.g. For regional branch overtime claims"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyFromCurrent}
                    onChange={e => setCopyFromCurrent(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <div>
                    <span className="font-semibold text-slate-800 dark:text-white">Copy fields from current template</span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Inherits existing coordinates so you don&apos;t have to start from scratch.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition disabled:opacity-50 hc-dark:bg-white hc-dark:text-black hc-amber:bg-amber-400 hc-amber:text-black hc-light:bg-black hc-light:text-white"
                >
                  {isSaving ? 'Creating...' : 'Create Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Firebase Security Rules Helper & One-Click Copy */}
      {showRulesModal && (
        <div className="fixed inset-0 z-[60] modal-backdrop-safe flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 hc-dark:bg-black hc-amber:bg-black rounded-2xl max-w-2xl w-full modal-panel-safe p-4 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 hc-dark:border-white hc-amber:border-amber-400 animate-fadeIn max-h-[90dvh] flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <Code className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white hc-amber:text-amber-100 truncate">
                  Firestore Security Rules (overtimerequest-prod)
                </h3>
              </div>
              <button
                onClick={() => setShowRulesModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold text-sm shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto py-3 space-y-3 text-xs text-slate-600 dark:text-slate-300 flex-1">
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 text-indigo-900 dark:text-indigo-200">
                <p className="font-semibold mb-1">
                  How to resolve &quot;Missing or insufficient permissions&quot; in Firebase:
                </p>
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-indigo-800 dark:text-indigo-300">
                  <li>Click <strong>Copy Rules</strong> below.</li>
                  <li>
                    Open your Firebase Console:{' '}
                    <a
                      href="https://console.firebase.google.com/project/overtimerequest-prod/firestore/rules"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline text-indigo-900 dark:text-indigo-100 inline-flex items-center gap-0.5"
                    >
                      Firebase Console Rules Tab <ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                  <li>Paste these rules and click <strong>Publish</strong>.</li>
                </ol>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">firestore.rules</span>
                  <button
                    onClick={handleCopyRules}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    <span>{copiedRules ? 'Copied to Clipboard!' : 'Copy Rules'}</span>
                  </button>
                </div>

                <pre className="p-3 bg-slate-900 text-indigo-200 rounded-xl font-mono text-[11px] overflow-x-auto leading-relaxed border border-slate-800 max-h-56">
                  {FIRESTORE_RULES_TEXT}
                </pre>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Note: Your templates remain securely cached locally in your browser.
              </span>
              <button
                onClick={() => setShowRulesModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-semibold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Test PDF Preview Modal */}
      {isTestPdfOpen && (
        <PDFPreviewModal
          isOpen={isTestPdfOpen}
          pdfUrl={testPdfUrl}
          filename={`${template.name}_Test_Preview.pdf`}
          onClose={() => {
            setIsTestPdfOpen(false);
            if (testPdfUrl) URL.revokeObjectURL(testPdfUrl);
            setTestPdfUrl(null);
          }}
        />
      )}

      {/* Delete Template Confirmation Modal */}
      <ConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={confirmDeleteTemplate}
        title="Delete Form Template"
        message={templateList.length <= 1
          ? `"${template.name}" is the only template in the system. Deleting it will restore the official default template. Continue?`
          : `Are you sure you want to permanently delete the template "${template.name}"? This action cannot be undone.`
        }
        confirmText="Delete Template"
        cancelText="Keep Template"
        variant="danger"
        details={[
          { label: 'Template Name', value: template.name },
          { label: 'Total Fields', value: `${template.fields.length} dynamic fields` },
          { label: 'Page Size', value: `${template.pageSize} (${template.widthMm} x ${template.heightMm} mm)` },
        ]}
      />

      {/* Reset Layout Confirmation Modal */}
      <ConfirmationModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        onConfirm={confirmResetToStandard}
        title="Reset Template Layout"
        message="Reset this template layout to the standard official overtime form? Any unsaved custom field positions and table coordinates will be reverted to factory defaults."
        confirmText="Reset to Standard"
        cancelText="Cancel"
        variant="warning"
      />

      {/* Remove Field Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!fieldToDeleteId}
        onClose={() => setFieldToDeleteId(null)}
        onConfirm={confirmRemoveField}
        title="Remove Field"
        message={`Are you sure you want to remove the field "${template.fields.find(f => f.id === fieldToDeleteId)?.name || 'this field'}" from this template?`}
        confirmText="Remove Field"
        cancelText="Keep Field"
        variant="danger"
      />

      {/* Save Template Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmSaveTemplateOpen}
        onClose={() => setIsConfirmSaveTemplateOpen(false)}
        onConfirm={async () => {
          setIsConfirmSaveTemplateOpen(false);
          await handleSaveToCloud();
        }}
        title="Save Template to Cloud"
        message={`Are you sure you want to deploy and save template "${template.name}"? This layout configuration will be synced to Cloud Firestore.`}
        confirmText="Save Template"
        cancelText="Cancel"
        variant="info"
        isLoading={isSaving}
        details={[
          { label: 'Template Name', value: template.name },
          { label: 'Fields Count', value: `${template.fields.length} dynamic fields` },
          { label: 'Dimensions', value: `${template.widthMm} x ${template.heightMm} mm (A4)` },
          { label: 'Table Columns', value: '10 Overtime Columns' },
        ]}
      />

      {/* Set Default Template Confirmation Modal */}
      <ConfirmationModal
        isOpen={isConfirmSetDefaultOpen}
        onClose={() => setIsConfirmSetDefaultOpen(false)}
        onConfirm={async () => {
          setIsConfirmSetDefaultOpen(false);
          await handleSetAsDefault();
        }}
        title="Set as Default Template"
        message={`Are you sure you want to make "${template.name}" the default overtime form template for the entire organization?`}
        confirmText="Set as Default"
        cancelText="Cancel"
        variant="info"
        isLoading={isSaving}
      />
    </div>
  );
};
