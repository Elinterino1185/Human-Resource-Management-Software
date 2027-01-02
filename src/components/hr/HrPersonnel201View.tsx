import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDropzone } from '../ui/FileDropzone';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  KeyRound,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { CivilStatus, Gender, SchoolEmployee } from '../../types/dtr';
import type {
  Hr201CategoryId,
  Hr201Document,
  HrEmployeeAccount,
  HrPersonnelRecord,
} from '../../types/hr';
import {
  compute201Completeness,
  computeProfileCompleteness,
  getHr201CategoryLabel,
  getStatusLabelClass,
  HR_201_CHECKLIST,
  HR_EMPLOYMENT_STATUSES,
  MAX_201_FILE_BYTES,
  MAX_201_FILE_MB,
  validate201FileDataUrl,
} from '../../utils/hrRules';
import { suggestEmployeeUsername } from '../../utils/employeeAuthRules';
import {
  deleteHr201Document,
  deleteHrEmployeeAccount,
  downloadHr201DocumentFile,
  fetchHr201DocumentBlobUrl,
  saveHrEmployeeAccount,
  saveHrPersonnel,
  saveHrPersonnelBulk,
  uploadHr201Document,
  verifyHr201Document,
} from '../../utils/hrClient';
import {
  buildStableHrEmployeeKey,
  mergeHrPersonnelFromDataSetRow,
} from '../../utils/datasetHrRules';
import { DEFAULT_CLOUD_PORTAL_URL, validateSyncServerUrl } from '../../utils/hrSyncRules';
import { PortalQrModal } from './PortalQrModal';
import { DocumentPdfReaderModal } from './DocumentPdfReaderModal';
import { readIpcrfFile } from '../../utils/ipcrfReader';

interface HrPersonnel201ViewProps {
  employees: SchoolEmployee[];
  personnelRecords: HrPersonnelRecord[];
  documents: Hr201Document[];
  portalAccounts: HrEmployeeAccount[];
  adminUsername: string;
  schoolName?: string;
  schoolLogo?: string;
  divisionName?: string;
  loading: boolean;
  onPersonnelSaved: (item: HrPersonnelRecord) => void;
  onPersonnelBulkSaved?: (items: HrPersonnelRecord[]) => void;
  onImportDataSet?: () => void;
  onDownloadDataSetTemplate?: () => void;
  onDocumentCreated: (item: Hr201Document) => void;
  onDocumentUpdated: (item: Hr201Document) => void;
  onDocumentDeleted: (id: number) => void;
  onAccountSaved: (item: HrEmployeeAccount) => void;
  onAccountDeleted: (employeeKey: string) => void;
  onToast: (message: string) => void;
}

interface RosterPerson {
  employeeKey: string;
  empNo: string;
  fullName: string;
  department: string;
  positionTitle: string;
  email: string;
}

function emptyRecord(person: RosterPerson): Omit<HrPersonnelRecord, 'id' | 'updatedAt'> {
  return {
    employeeKey: person.employeeKey,
    empNo: person.empNo,
    fullName: person.fullName,
    department: person.department || 'JHS',
    positionTitle: person.positionTitle,
    plantillaItemNo: '',
    employmentStatus: 'Permanent',
    salaryGrade: '',
    stepIncrement: 'Step 1',
    dateOfOriginalAppointment: '',
    dateOfLastPromotion: '',
    tin: '',
    gsisNo: '',
    philhealthNo: '',
    pagibigNo: '',
    prcLicenseNo: '',
    prcExpiryDate: '',
    highestEducation: '',
    eligibility: '',
    bloodType: '',
    mobileNumber: '',
    email: person.email,
    residentialAddress: '',
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
    notes: '',
    gender: 'unspecified',
    civilStatus: 'unspecified',
    isSoloParent: false,
  };
}

export function HrPersonnel201View({
  employees,
  personnelRecords,
  documents,
  portalAccounts,
  adminUsername,
  schoolName = '',
  schoolLogo = '',
  divisionName = '',
  loading,
  onPersonnelSaved,
  onPersonnelBulkSaved,
  onImportDataSet,
  onDownloadDataSetTemplate,
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentDeleted,
  onAccountSaved,
  onAccountDeleted,
  onToast,
}: HrPersonnel201ViewProps) {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<'ALL' | 'JHS' | 'SHS' | 'NTP'>('ALL');
  const [activeTab, setActiveTab] = useState<'profile' | 'vault' | 'access'>('profile');
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [syncingRoster, setSyncingRoster] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [acctUsername, setAcctUsername] = useState('');
  const [acctGoogleEmail, setAcctGoogleEmail] = useState('');
  const [acctNewPassword, setAcctNewPassword] = useState('');
  const [acctActive, setAcctActive] = useState(true);
  const [acctMustChange, setAcctMustChange] = useState(true);
  const [acctSaving, setAcctSaving] = useState(false);
  const [acctError, setAcctError] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newPersonForm, setNewPersonForm] = useState({
    fullName: '',
    empNo: '',
    department: 'JHS',
    positionTitle: '',
    plantillaItemNo: '',
    employmentStatus: 'Permanent',
  });

  // Upload modal state
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadCategory, setUploadCategory] = useState<Hr201CategoryId>('pds');
  const [uploadTitle, setUploadTitle] = useState('Personal Data Sheet (CS Form 212)');
  const [uploadDocNo, setUploadDocNo] = useState('');
  const [uploadDateIssued, setUploadDateIssued] = useState('');
  const [uploadExpiryDate, setUploadExpiryDate] = useState('');
  const [uploadRemarks, setUploadRemarks] = useState('');
  const [uploadFileName, setUploadFileName] = useState('');
  const [uploadFileDataUrl, setUploadFileDataUrl] = useState('');

  // Quick IPCRF dropzone + PDF reader modal state
  const [ipcrfTitle, setIpcrfTitle] = useState('IPCRF / Performance Rating');
  const [ipcrfDocNo, setIpcrfDocNo] = useState('');
  const [ipcrfDateIssued, setIpcrfDateIssued] = useState('');
  const [ipcrfFileName, setIpcrfFileName] = useState('');
  const [ipcrfFileDataUrl, setIpcrfFileDataUrl] = useState('');
  const [ipcrfBusy, setIpcrfBusy] = useState(false);
  const [ipcrfError, setIpcrfError] = useState<string | null>(null);

  const [docPreview, setDocPreview] = useState<{
    doc: Hr201Document;
    blobUrl: string;
    mimeType: string;
  } | null>(null);
  const [docPreviewLoading, setDocPreviewLoading] = useState(false);
  const docPreviewReqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (docPreview?.blobUrl) {
        URL.revokeObjectURL(docPreview.blobUrl);
      }
    };
  }, [docPreview]);

  const mergedRoster = useMemo<RosterPerson[]>(() => {
    const map = new Map<string, RosterPerson>();
    for (const emp of employees) {
      map.set(emp.id, {
        employeeKey: emp.id,
        empNo: emp.empNo || '',
        fullName: emp.name,
        department: emp.department || 'JHS',
        positionTitle: emp.positionTitle || '',
        email: emp.email || '',
      });
    }
    for (const rec of personnelRecords) {
      const existing = map.get(rec.employeeKey);
      if (existing) {
        map.set(rec.employeeKey, {
          ...existing,
          empNo: rec.empNo || existing.empNo,
          fullName: rec.fullName || existing.fullName,
          department: rec.department || existing.department,
          positionTitle: rec.positionTitle || existing.positionTitle,
          email: rec.email || existing.email,
        });
      } else {
        map.set(rec.employeeKey, {
          employeeKey: rec.employeeKey,
          empNo: rec.empNo || '',
          fullName: rec.fullName,
          department: rec.department || 'JHS',
          positionTitle: rec.positionTitle || '',
          email: rec.email || '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, personnelRecords]);

  const recordsByKey = useMemo(() => {
    const map = new Map<string, HrPersonnelRecord>();
    for (const r of personnelRecords) map.set(r.employeeKey, r);
    return map;
  }, [personnelRecords]);

  const docsByKey = useMemo(() => {
    const map = new Map<string, Hr201Document[]>();
    for (const d of documents) {
      const list = map.get(d.employeeKey) || [];
      list.push(d);
      map.set(d.employeeKey, list);
    }
    return map;
  }, [documents]);

  const filteredRoster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedRoster.filter((p) => {
      if (deptFilter !== 'ALL' && p.department !== deptFilter) return false;
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.empNo.toLowerCase().includes(q) ||
        p.positionTitle.toLowerCase().includes(q)
      );
    });
  }, [mergedRoster, search, deptFilter]);

  useEffect(() => {
    if (!selectedKey && mergedRoster.length > 0) {
      setSelectedKey(mergedRoster[0].employeeKey);
    } else if (selectedKey && mergedRoster.length > 0 && !mergedRoster.some((p) => p.employeeKey === selectedKey)) {
      setSelectedKey(mergedRoster[0].employeeKey);
    }
  }, [mergedRoster, selectedKey]);

  const selectedPerson = useMemo(
    () => mergedRoster.find((p) => p.employeeKey === selectedKey) || null,
    [mergedRoster, selectedKey]
  );

  const [draft, setDraft] = useState<Omit<HrPersonnelRecord, 'id' | 'updatedAt'>>(() => ({
    employeeKey: '',
    empNo: '',
    fullName: '',
    department: 'JHS',
    positionTitle: '',
    plantillaItemNo: '',
    employmentStatus: 'Permanent',
    salaryGrade: '',
    stepIncrement: 'Step 1',
    dateOfOriginalAppointment: '',
    dateOfLastPromotion: '',
    tin: '',
    gsisNo: '',
    philhealthNo: '',
    pagibigNo: '',
    prcLicenseNo: '',
    prcExpiryDate: '',
    highestEducation: '',
    eligibility: '',
    bloodType: '',
    mobileNumber: '',
    email: '',
    residentialAddress: '',
    emergencyContactName: '',
    emergencyContactRelation: '',
    emergencyContactPhone: '',
    notes: '',
    gender: 'unspecified',
    civilStatus: 'unspecified',
    isSoloParent: false,
  }));

  const prevSelectedKeyRef = useRef<string>('');
  const prevSavedUpdatedAtRef = useRef<string>('');
  const prevSavedAcctSigRef = useRef<string>('');

  useEffect(() => {
    if (!selectedPerson) return;
    const saved = recordsByKey.get(selectedPerson.employeeKey);
    const existingAcct = portalAccounts.find((a) => a.employeeKey === selectedPerson.employeeKey);
    const selectionChanged = prevSelectedKeyRef.current !== selectedPerson.employeeKey;
    const savedStamp = saved?.updatedAt || (saved ? 'present' : 'none');
    const acctSig = existingAcct
      ? `${existingAcct.username}|${existingAcct.googleEmail}|${existingAcct.active}|${existingAcct.mustChangePassword}`
      : 'none';

    if (selectionChanged) {
      prevSelectedKeyRef.current = selectedPerson.employeeKey;
      setProfileError(null);
      setAcctError(null);
      setAcctNewPassword('');
      setIpcrfFileName('');
      setIpcrfFileDataUrl('');
      setIpcrfError(null);
    }

    if (selectionChanged || prevSavedUpdatedAtRef.current !== savedStamp) {
      prevSavedUpdatedAtRef.current = savedStamp;
      if (saved) {
        const { id: _id, updatedAt: _u, ...rest } = saved;
        setDraft({
          ...rest,
          gender: rest.gender || 'unspecified',
          civilStatus: rest.civilStatus || 'unspecified',
          isSoloParent: Boolean(rest.isSoloParent),
        });
      } else {
        setDraft(emptyRecord(selectedPerson));
      }
    }

    if (selectionChanged || prevSavedAcctSigRef.current !== acctSig) {
      prevSavedAcctSigRef.current = acctSig;
      if (existingAcct) {
        setAcctUsername(existingAcct.username);
        setAcctGoogleEmail(existingAcct.googleEmail);
        setAcctActive(existingAcct.active);
        setAcctMustChange(existingAcct.mustChangePassword);
      } else {
        setAcctUsername(
          suggestEmployeeUsername(
            selectedPerson.empNo,
            selectedPerson.fullName,
            selectedPerson.employeeKey
          )
        );
        setAcctGoogleEmail(saved?.email || selectedPerson.email || '');
        setAcctActive(true);
        setAcctMustChange(true);
      }
    }
  }, [selectedPerson, recordsByKey, portalAccounts]);

  const selectedAccount = useMemo(
    () => portalAccounts.find((a) => a.employeeKey === selectedKey) || null,
    [portalAccounts, selectedKey]
  );

  const isLocalLoopback =
    typeof window !== 'undefined' &&
    /^(127\.0\.0\.1|localhost|::1|\[::1\])$/i.test(window.location.hostname);

  const [hostedPortalOrigin, setHostedPortalOrigin] = useState<string>(() => {
    if (typeof window === 'undefined') return DEFAULT_CLOUD_PORTAL_URL;
    try {
      const saved = localStorage.getItem('hr_portal_remote_sync_url_v1');
      const check = saved ? validateSyncServerUrl(saved) : null;
      return check?.ok ? check.origin : DEFAULT_CLOUD_PORTAL_URL;
    } catch {
      return DEFAULT_CLOUD_PORTAL_URL;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.desktopApp?.getPortalConfig) return;
    void window.desktopApp.getPortalConfig().then((cfg) => {
      if (!cfg?.cloudUrl) return;
      const check = validateSyncServerUrl(cfg.cloudUrl);
      if (check.ok) setHostedPortalOrigin(check.origin);
    });
  }, []);

  const portalShareUrl =
    typeof window !== 'undefined'
      ? `${isLocalLoopback ? hostedPortalOrigin : window.location.origin}/?portal=employee`
      : '/?portal=employee';

  const handleSavePortalAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerson) return;
    setAcctError(null);
    setAcctSaving(true);
    try {
      const saved = await saveHrEmployeeAccount(selectedPerson.employeeKey, {
        employeeName: selectedPerson.fullName,
        empNo: draft.empNo || selectedPerson.empNo,
        department: draft.department || selectedPerson.department,
        positionTitle: draft.positionTitle || selectedPerson.positionTitle,
        username: acctUsername.trim(),
        googleEmail: acctGoogleEmail.trim(),
        newPassword: acctNewPassword.trim() ? acctNewPassword : undefined,
        active: acctActive,
        mustChangePassword: acctMustChange,
      });
      onAccountSaved(saved);
      setAcctNewPassword('');
      onToast(`Updated portal access for ${selectedPerson.fullName}.`);
    } catch (err) {
      setAcctError(err instanceof Error ? err.message : 'Unable to save portal access.');
    } finally {
      setAcctSaving(false);
    }
  };

  const handleRevokePortalAccount = async () => {
    if (!selectedPerson || !selectedAccount) return;
    try {
      await deleteHrEmployeeAccount(selectedPerson.employeeKey);
      onAccountDeleted(selectedPerson.employeeKey);
      setAcctNewPassword('');
      onToast(`Revoked portal login for ${selectedPerson.fullName}.`);
    } catch (err) {
      setAcctError(err instanceof Error ? err.message : 'Unable to revoke portal access.');
    }
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(portalShareUrl);
      onToast('Copied Employee Portal browser link.');
    } catch {
      onToast(portalShareUrl);
    }
  };

  const selectedDocs = selectedPerson ? docsByKey.get(selectedPerson.employeeKey) || [] : [];
  const docStats = compute201Completeness(selectedDocs);
  const profileStats = computeProfileCompleteness(
    selectedPerson ? recordsByKey.get(selectedPerson.employeeKey) || draft : null
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerson) return;
    setSavingProfile(true);
    setProfileError(null);
    try {
      const { employeeKey: _k, ...payload } = draft;
      const saved = await saveHrPersonnel(selectedPerson.employeeKey, payload);
      onPersonnelSaved(saved);
      onToast(`Saved personnel record for ${saved.fullName}`);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to save personnel record.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddStandalonePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullName = newPersonForm.fullName.trim();
    if (!fullName) return;
    const key = `hr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const saved = await saveHrPersonnel(key, {
        empNo: newPersonForm.empNo.trim(),
        fullName,
        department: newPersonForm.department,
        positionTitle: newPersonForm.positionTitle.trim(),
        plantillaItemNo: newPersonForm.plantillaItemNo.trim(),
        employmentStatus: newPersonForm.employmentStatus,
        salaryGrade: '',
        stepIncrement: 'Step 1',
        dateOfOriginalAppointment: '',
        dateOfLastPromotion: '',
        tin: '',
        gsisNo: '',
        philhealthNo: '',
        pagibigNo: '',
        prcLicenseNo: '',
        prcExpiryDate: '',
        highestEducation: '',
        eligibility: '',
        bloodType: '',
        mobileNumber: '',
        email: '',
        residentialAddress: '',
        emergencyContactName: '',
        emergencyContactRelation: '',
        emergencyContactPhone: '',
        notes: '',
        gender: 'unspecified',
        civilStatus: 'unspecified',
        isSoloParent: false,
      });
      onPersonnelSaved(saved);
      setSelectedKey(saved.employeeKey);
      setAddModalOpen(false);
      setNewPersonForm({
        fullName: '',
        empNo: '',
        department: 'JHS',
        positionTitle: '',
        plantillaItemNo: '',
        employmentStatus: 'Permanent',
      });
      onToast(`Added ${saved.fullName} to Personnel & 201 Directory`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to add personnel record.');
    }
  };

  const openUploadForCategory = (cat: Hr201CategoryId) => {
    setUploadCategory(cat);
    setUploadTitle(getHr201CategoryLabel(cat));
    setUploadDocNo('');
    setUploadDateIssued('');
    setUploadExpiryDate('');
    setUploadRemarks('');
    setUploadFileName('');
    setUploadFileDataUrl('');
    setUploadError(null);
    setUploadModalOpen(true);
  };

  const handle201FileSelected = (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    if (file.size > MAX_201_FILE_BYTES) {
      setUploadError(`File exceeds ${MAX_201_FILE_MB} MB maximum upload size.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const check = validate201FileDataUrl(dataUrl);
      if (!check.ok) {
        setUploadError(check.error || 'Unsupported file type.');
        return;
      }
      setUploadFileName(file.name);
      setUploadFileDataUrl(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerson) return;
    if (!uploadTitle.trim()) {
      setUploadError('Enter a document title.');
      return;
    }
    setUploadBusy(true);
    setUploadError(null);
    try {
      const created = await uploadHr201Document({
        employeeKey: selectedPerson.employeeKey,
        employeeName: selectedPerson.fullName,
        category: uploadCategory,
        documentTitle: uploadTitle.trim(),
        documentNumber: uploadDocNo.trim(),
        dateIssued: uploadDateIssued,
        expiryDate: uploadExpiryDate,
        fileName: uploadFileName,
        fileDataUrl: uploadFileDataUrl,
        remarks: uploadRemarks.trim(),
        uploadedBy: adminUsername || 'HR Administrator',
      });
      onDocumentCreated(created);
      setUploadModalOpen(false);
      onToast(`Saved "${created.documentTitle}" to 201 File`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload 201 document.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleVerifyDoc = async (doc: Hr201Document, next: 'Verified' | 'Needs Renewal') => {
    try {
      const updated = await verifyHr201Document(doc.id, next);
      onDocumentUpdated(updated);
      setDocPreview((prev) =>
        prev && prev.doc.id === updated.id ? { ...prev, doc: updated } : prev
      );
      onToast(`Marked "${doc.documentTitle}" as ${next}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleDeleteDoc = async (doc: Hr201Document) => {
    try {
      await deleteHr201Document(doc.id);
      onDocumentDeleted(doc.id);
      onToast(`Removed "${doc.documentTitle}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  };

  const handleDownloadDoc = async (doc: Hr201Document) => {
    try {
      await downloadHr201DocumentFile(doc);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to download attachment.');
    }
  };

  const handleOpenDocPreview = async (doc: Hr201Document) => {
    if (!doc.hasFile) return;
    if (docPreview?.blobUrl) {
      URL.revokeObjectURL(docPreview.blobUrl);
    }
    const reqId = ++docPreviewReqRef.current;
    setDocPreview({ doc, blobUrl: '', mimeType: doc.mimeType || 'application/pdf' });
    setDocPreviewLoading(true);
    try {
      const result = await fetchHr201DocumentBlobUrl(doc);
      if (docPreviewReqRef.current !== reqId) {
        URL.revokeObjectURL(result.url);
        return;
      }
      setDocPreview({ doc, blobUrl: result.url, mimeType: result.mimeType });
    } catch (err) {
      if (docPreviewReqRef.current === reqId) {
        setDocPreview(null);
      }
      onToast(err instanceof Error ? err.message : 'Unable to preview attachment.');
    } finally {
      if (docPreviewReqRef.current === reqId) {
        setDocPreviewLoading(false);
      }
    }
  };

  const handleIpcrfFileSelected = async (file: File | undefined) => {
    setIpcrfError(null);
    if (!file) return;
    if (file.size > MAX_201_FILE_BYTES) {
      setIpcrfError(`File exceeds ${MAX_201_FILE_MB} MB maximum upload size.`);
      return;
    }
    try {
      const parsed = await readIpcrfFile(file, [], {
        fallbackTitle: 'IPCRF / Performance Rating',
      });
      setIpcrfFileName(parsed.fileName);
      setIpcrfFileDataUrl(parsed.fileDataUrl);
      if (parsed.documentTitle) setIpcrfTitle(parsed.documentTitle);
      setIpcrfDocNo(parsed.documentNumber || '');
      setIpcrfDateIssued(parsed.dateReviewed || '');
    } catch (err) {
      setIpcrfError(err instanceof Error ? err.message : 'Unsupported file type.');
    }
  };

  const handleIpcrfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPerson) return;
    setIpcrfError(null);
    if (!ipcrfTitle.trim()) {
      setIpcrfError('Enter an IPCRF rating period or title.');
      return;
    }
    if (!ipcrfFileDataUrl) {
      setIpcrfError('Drop or select an IPCRF PDF or image file.');
      return;
    }
    setIpcrfBusy(true);
    try {
      const created = await uploadHr201Document({
        employeeKey: selectedPerson.employeeKey,
        employeeName: selectedPerson.fullName,
        category: 'ipcrf',
        documentTitle: ipcrfTitle.trim(),
        documentNumber: ipcrfDocNo.trim(),
        dateIssued: ipcrfDateIssued,
        fileName: ipcrfFileName,
        fileDataUrl: ipcrfFileDataUrl,
        uploadedBy: adminUsername || 'HR Administrator',
      });
      onDocumentCreated(created);
      setIpcrfTitle('IPCRF / Performance Rating');
      setIpcrfDocNo('');
      setIpcrfDateIssued('');
      setIpcrfFileName('');
      setIpcrfFileDataUrl('');
      onToast(`Saved "${created.documentTitle}" to 201 File`);
    } catch (err) {
      setIpcrfError(err instanceof Error ? err.message : 'Unable to upload IPCRF document.');
    } finally {
      setIpcrfBusy(false);
    }
  };

  const unsyncedRosterCount = useMemo(() => {
    if (employees.length === 0) return 0;
    const savedKeys = new Set(personnelRecords.map((p) => p.employeeKey));
    const savedEmpNos = new Set(
      personnelRecords.map((p) => p.empNo.trim().toLowerCase()).filter(Boolean)
    );
    const savedNames = new Set(
      personnelRecords.map((p) => p.fullName.trim().replace(/\s+/g, ' ').toUpperCase())
    );
    return employees.filter((emp) => {
      if (savedKeys.has(emp.id)) return false;
      const empNoLow = (emp.empNo || '').trim().toLowerCase();
      if (empNoLow && savedEmpNos.has(empNoLow)) return false;
      const nameKey = emp.name.trim().replace(/\s+/g, ' ').toUpperCase();
      if (savedNames.has(nameKey)) return false;
      return true;
    }).length;
  }, [employees, personnelRecords]);

  const handleSyncCurrentRoster = async () => {
    if (employees.length === 0 || syncingRoster) return;
    setSyncingRoster(true);
    try {
      const hrByKey = new Map(personnelRecords.map((p) => [p.employeeKey, p]));
      const payload = employees.map((emp) => {
        const key = buildStableHrEmployeeKey(emp.empNo || '', emp.name, personnelRecords, employees);
        const existing = hrByKey.get(key);
        return mergeHrPersonnelFromDataSetRow(
          {
            empNo: emp.empNo || '',
            fullName: emp.name,
            department: emp.department || 'JHS',
            positionTitle: emp.positionTitle || '',
            email: emp.email || '',
            fields: {},
          },
          key,
          existing,
          {
            gender: emp.gender,
            civilStatus: emp.civilStatus,
            isSoloParent: emp.isSoloParent,
          }
        );
      });
      const res = await saveHrPersonnelBulk(payload);
      if (onPersonnelBulkSaved) {
        onPersonnelBulkSaved(res.items);
      } else {
        for (const item of res.items) onPersonnelSaved(item);
      }
      onToast(`Synced ${res.count} employee${res.count === 1 ? '' : 's'} from DataSet roster to Personnel & 201 Files`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to sync DataSet roster right now.');
    } finally {
      setSyncingRoster(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="text-xs font-medium text-[var(--app-ink-muted)]">
            Human Resources · Employee Master Records &amp; Digital Vault
          </div>
          <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--app-ink)]">
            Personnel &amp; 201 Files
          </h2>
          <p className="mt-1 text-sm text-[var(--app-ink-secondary)]">
            Keep complete PDS/plantilla records, government ID numbers, and verified Employee 201 File documents — or import them in bulk from your DataSet Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {employees.length > 0 && unsyncedRosterCount > 0 && (
            <button
              type="button"
              disabled={syncingRoster}
              onClick={() => void handleSyncCurrentRoster()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 disabled:opacity-60 dark:border-teal-500/40 dark:bg-teal-950/60 dark:text-[#7fd4b8] whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingRoster ? 'animate-spin' : ''}`} />
              Sync Roster ({unsyncedRosterCount})
            </button>
          )}
          {onImportDataSet && (
            <button
              type="button"
              onClick={onImportDataSet}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--app-ink)] transition-colors hover:border-teal-600/50 hover:bg-[var(--app-surface-muted)] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
              Import DataSet
            </button>
          )}
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-[#f3faf7] transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Personnel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Roster List */}
        <aside className="flex flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] lg:col-span-4">
          <div className="space-y-2.5 border-b border-[var(--app-border)] p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-ink-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, ID, or position..."
                className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 py-1.5 pr-3 pl-8 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
              {(['ALL', 'JHS', 'SHS', 'NTP'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDeptFilter(d)}
                  className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                    deptFilter === d
                      ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                      : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[600px] flex-1 divide-y divide-[var(--app-border)] overflow-y-auto">
            {loading ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded-lg bg-[var(--app-surface-muted)]" />
                ))}
              </div>
            ) : filteredRoster.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--app-ink-muted)]">
                No personnel records match your filter. Add a staff member or import your DataSet Excel.
              </div>
            ) : (
              filteredRoster.map((person) => {
                const active = person.employeeKey === selectedKey;
                const pDocs = docsByKey.get(person.employeeKey) || [];
                const comp = compute201Completeness(pDocs);
                return (
                  <button
                    key={person.employeeKey}
                    type="button"
                    onClick={() => setSelectedKey(person.employeeKey)}
                    className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors ${
                      active
                        ? 'bg-teal-50/90 dark:bg-teal-950/50'
                        : 'hover:bg-[var(--app-surface-muted)]/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[var(--app-ink)]">
                        {person.fullName}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--app-ink-muted)]">
                        {person.department}
                        {person.positionTitle ? ` · ${person.positionTitle}` : ''}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                      <div className={comp.percentage === 100 ? 'font-semibold text-teal-700 dark:text-[#7fd4b8]' : 'text-[var(--app-ink-muted)]'}>
                        {comp.percentage}%
                      </div>
                      <div className="text-[10px] text-[var(--app-ink-muted)]">
                        {pDocs.length} doc{pDocs.length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail Panel */}
        <section className="overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] lg:col-span-8">
          {!selectedPerson ? (
            <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
              <FolderOpen className="h-8 w-8 text-[var(--app-ink-muted)]" />
              <p className="mt-3 text-sm font-semibold text-[var(--app-ink)]">
                Select or add an employee
              </p>
              <p className="mt-1 max-w-md text-xs text-[var(--app-ink-muted)]">
                Import your filled Employees DataSet Template.xlsx (Columns AM–BG include Plantilla, Status, SG, TIN, GSIS, PhilHealth, Pag-IBIG, PRC, Education, and Emergency Contact) to populate everyone at once.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {onImportDataSet && (
                  <button
                    type="button"
                    onClick={onImportDataSet}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Import DataSet Excel
                  </button>
                )}
                {onDownloadDataSetTemplate && (
                  <button
                    type="button"
                    onClick={onDownloadDataSetTemplate}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-medium text-[var(--app-ink)] hover:bg-[var(--app-surface-muted)]"
                  >
                    <Download className="h-3.5 w-3.5 text-teal-700 dark:text-[#7fd4b8]" />
                    Download Template
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAddModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-xs font-medium text-[var(--app-ink-secondary)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-ink)]"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add First Personnel
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] px-5 py-4 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-lg font-bold text-[var(--app-ink)]">
                    {selectedPerson.fullName}
                  </h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--app-ink-muted)]">
                    <span>{selectedPerson.positionTitle || 'Position not set'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedPerson.department}</span>
                    {selectedPerson.empNo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">ID {selectedPerson.empNo}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">PDS {profileStats.percentage}%</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      201 File {docStats.presentRequired}/{docStats.totalRequired} required
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--app-surface-muted)] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('profile')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === 'profile'
                        ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                        : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                    }`}
                  >
                    Personnel Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('vault')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === 'vault'
                        ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                        : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                    }`}
                  >
                    File 201 ({selectedDocs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('access')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === 'access'
                        ? 'bg-[var(--app-surface)] text-[var(--app-ink)] shadow-xs'
                        : 'text-[var(--app-ink-muted)] hover:text-[var(--app-ink)]'
                    }`}
                  >
                    Portal Access
                  </button>
                </div>
              </div>

              {activeTab === 'profile' ? (
                <form onSubmit={handleSaveProfile} className="space-y-6 p-5">
                  {profileError && (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      {profileError}
                    </div>
                  )}

                  {/* Appointment & Plantilla */}
                  <div className="space-y-3">
                    <h4 className="border-b border-[var(--app-border)] pb-1.5 text-xs font-semibold text-[var(--app-ink)]">
                      Appointment &amp; Plantilla Details
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label="Employee Number">
                        <input
                          value={draft.empNo}
                          onChange={(e) => setDraft({ ...draft, empNo: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. 5015080"
                        />
                      </Field>
                      <Field label="Plantilla Item No.">
                        <input
                          value={draft.plantillaItemNo}
                          onChange={(e) => setDraft({ ...draft, plantillaItemNo: e.target.value })}
                          className={inputCls}
                          placeholder="OSEC-DECSB-TCH1-..."
                        />
                      </Field>
                      <Field label="Employment Status">
                        <select
                          value={draft.employmentStatus}
                          onChange={(e) => setDraft({ ...draft, employmentStatus: e.target.value })}
                          className={inputCls}
                        >
                          {HR_EMPLOYMENT_STATUSES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Position Title">
                        <input
                          value={draft.positionTitle}
                          onChange={(e) => setDraft({ ...draft, positionTitle: e.target.value })}
                          className={inputCls}
                          placeholder="Teacher III"
                        />
                      </Field>
                      <Field label="Salary Grade">
                        <input
                          value={draft.salaryGrade}
                          onChange={(e) => setDraft({ ...draft, salaryGrade: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. SG-13"
                        />
                      </Field>
                      <Field label="Step Increment">
                        <input
                          value={draft.stepIncrement}
                          onChange={(e) => setDraft({ ...draft, stepIncrement: e.target.value })}
                          className={inputCls}
                          placeholder="Step 1"
                        />
                      </Field>
                      <Field label="Original Appointment">
                        <input
                          type="date"
                          value={draft.dateOfOriginalAppointment}
                          onChange={(e) => setDraft({ ...draft, dateOfOriginalAppointment: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Date of Last Promotion">
                        <input
                          type="date"
                          value={draft.dateOfLastPromotion}
                          onChange={(e) => setDraft({ ...draft, dateOfLastPromotion: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Department">
                        <select
                          value={draft.department}
                          onChange={(e) => setDraft({ ...draft, department: e.target.value })}
                          className={inputCls}
                        >
                          <option value="JHS">JHS</option>
                          <option value="SHS">SHS</option>
                          <option value="NTP">NTP</option>
                        </select>
                      </Field>
                      <Field label="Sex (CSC Leave Eligibility)">
                        <select
                          value={draft.gender || 'unspecified'}
                          onChange={(e) =>
                            setDraft({ ...draft, gender: e.target.value as Gender })
                          }
                          className={inputCls}
                        >
                          <option value="unspecified">Unspecified</option>
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                        </select>
                      </Field>
                      <Field label="Civil Status">
                        <select
                          value={draft.civilStatus || 'unspecified'}
                          onChange={(e) =>
                            setDraft({ ...draft, civilStatus: e.target.value as CivilStatus })
                          }
                          className={inputCls}
                        >
                          <option value="unspecified">Unspecified</option>
                          <option value="single">Single</option>
                          <option value="married">Married</option>
                          <option value="widowed">Widowed</option>
                          <option value="separated">Separated</option>
                        </select>
                      </Field>
                      <Field label="Solo Parent (RA 8972 / 11861)">
                        <select
                          value={draft.isSoloParent ? 'yes' : 'no'}
                          onChange={(e) =>
                            setDraft({ ...draft, isSoloParent: e.target.value === 'yes' })
                          }
                          className={inputCls}
                        >
                          <option value="no">No</option>
                          <option value="yes">Yes — Solo Parent Eligible</option>
                        </select>
                      </Field>
                    </div>
                  </div>

                  {/* Government IDs & Credentials */}
                  <div className="space-y-3">
                    <h4 className="border-b border-[var(--app-border)] pb-1.5 text-xs font-semibold text-[var(--app-ink)]">
                      Government IDs &amp; Professional Credentials
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label="TIN">
                        <input
                          value={draft.tin}
                          onChange={(e) => setDraft({ ...draft, tin: e.target.value })}
                          className={inputCls}
                          placeholder="000-000-000-000"
                        />
                      </Field>
                      <Field label="GSIS / BP Number">
                        <input
                          value={draft.gsisNo}
                          onChange={(e) => setDraft({ ...draft, gsisNo: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="PhilHealth Number">
                        <input
                          value={draft.philhealthNo}
                          onChange={(e) => setDraft({ ...draft, philhealthNo: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Pag-IBIG / HDMF MID">
                        <input
                          value={draft.pagibigNo}
                          onChange={(e) => setDraft({ ...draft, pagibigNo: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="PRC License No.">
                        <input
                          value={draft.prcLicenseNo}
                          onChange={(e) => setDraft({ ...draft, prcLicenseNo: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="PRC Expiry Date">
                        <input
                          type="date"
                          value={draft.prcExpiryDate}
                          onChange={(e) => setDraft({ ...draft, prcExpiryDate: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Highest Education">
                        <input
                          value={draft.highestEducation}
                          onChange={(e) => setDraft({ ...draft, highestEducation: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. MAEd"
                        />
                      </Field>
                      <Field label="Eligibility (LET / CSC)">
                        <input
                          value={draft.eligibility}
                          onChange={(e) => setDraft({ ...draft, eligibility: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. RA 1080 (Teacher)"
                        />
                      </Field>
                      <Field label="Blood Type">
                        <input
                          value={draft.bloodType}
                          onChange={(e) => setDraft({ ...draft, bloodType: e.target.value })}
                          className={inputCls}
                          placeholder="e.g. O+"
                        />
                      </Field>
                    </div>
                  </div>

                  {/* Contact & Emergency Info */}
                  <div className="space-y-3">
                    <h4 className="border-b border-[var(--app-border)] pb-1.5 text-xs font-semibold text-[var(--app-ink)]">
                      Contact &amp; Emergency Information
                    </h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label="Mobile Number">
                        <input
                          value={draft.mobileNumber}
                          onChange={(e) => setDraft({ ...draft, mobileNumber: e.target.value })}
                          className={inputCls}
                          placeholder="09XX-XXX-XXXX"
                        />
                      </Field>
                      <Field label="Official Email">
                        <input
                          type="email"
                          value={draft.email}
                          onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Residential Address">
                        <input
                          value={draft.residentialAddress}
                          onChange={(e) => setDraft({ ...draft, residentialAddress: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Emergency Contact Name">
                        <input
                          value={draft.emergencyContactName}
                          onChange={(e) => setDraft({ ...draft, emergencyContactName: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                      <Field label="Relationship">
                        <input
                          value={draft.emergencyContactRelation}
                          onChange={(e) => setDraft({ ...draft, emergencyContactRelation: e.target.value })}
                          className={inputCls}
                          placeholder="Spouse, Parent..."
                        />
                      </Field>
                      <Field label="Emergency Phone">
                        <input
                          value={draft.emergencyContactPhone}
                          onChange={(e) => setDraft({ ...draft, emergencyContactPhone: e.target.value })}
                          className={inputCls}
                        />
                      </Field>
                    </div>
                    <Field label="HR Remarks / Service Notes">
                      <textarea
                        rows={2}
                        value={draft.notes}
                        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                        className={inputCls}
                        placeholder="Optional remarks about step increments, reassignment, or pending clearances..."
                      />
                    </Field>
                  </div>

                  <div className="flex justify-end border-t border-[var(--app-border)] pt-4">
                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {savingProfile ? 'Saving...' : 'Save Personnel Record'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-5 p-5">
                  {/* 201 Readiness Bar */}
                  <div className="flex flex-col justify-between gap-3 rounded-lg bg-[var(--app-surface-muted)]/60 p-4 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[var(--app-ink)]">
                          Required 201 Checklist Completion
                        </span>
                        <span className="font-mono font-semibold text-teal-700 dark:text-[#7fd4b8] tabular-nums">
                          {docStats.presentRequired}/{docStats.totalRequired} ({docStats.percentage}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--app-border)]">
                        <div
                          className="h-full rounded-full bg-teal-700 transition-all duration-300 dark:bg-teal-500"
                          style={{ width: `${docStats.percentage}%` }}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openUploadForCategory('pds')}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload Document
                    </button>
                  </div>

                  {/* Dedicated IPCRF Dropzone Card */}
                  {(() => {
                    const ipcrfDocs = selectedDocs.filter((d) => d.category === 'ipcrf');
                    return (
                      <form
                        onSubmit={handleIpcrfSubmit}
                        className="space-y-3 rounded-xl border border-teal-600/30 bg-teal-50/40 p-4 dark:border-teal-500/30 dark:bg-teal-950/20"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700/15 text-teal-800 dark:bg-teal-500/20 dark:text-[#7fd4b8]">
                              <Award className="h-4 w-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold text-[var(--app-ink)]">
                                IPCRF / Performance Rating
                              </h4>
                              <p className="text-[11px] text-[var(--app-ink-muted)]">
                                Drop signed IPCRF PDF or image scan for {selectedPerson.fullName} · click View PDF to open it like School Memos
                              </p>
                            </div>
                          </div>
                          <span className="rounded-md bg-[var(--app-surface)] px-2.5 py-1 font-mono text-[11px] font-semibold text-teal-700 dark:text-[#7fd4b8] tabular-nums">
                            {ipcrfDocs.length} on file
                          </span>
                        </div>

                        {ipcrfError && (
                          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                            {ipcrfError}
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                          <div className="sm:col-span-2">
                            <Field label="Rating Period / Title">
                              <input
                                value={ipcrfTitle}
                                onChange={(e) => setIpcrfTitle(e.target.value)}
                                placeholder="e.g. IPCRF SY 2025-2026"
                                className={inputCls}
                              />
                            </Field>
                          </div>
                          <Field label="School Year / Ref">
                            <input
                              value={ipcrfDocNo}
                              onChange={(e) => setIpcrfDocNo(e.target.value)}
                              placeholder="SY 2025-2026"
                              className={inputCls}
                            />
                          </Field>
                          <Field label="Date Rated">
                            <input
                              type="date"
                              value={ipcrfDateIssued}
                              onChange={(e) => setIpcrfDateIssued(e.target.value)}
                              className={inputCls}
                            />
                          </Field>
                        </div>

                        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <FileDropzone
                              compact
                              accept="application/pdf,image/jpeg,image/png,image/webp"
                              title="Drop IPCRF PDF or image scan here, or click to browse"
                              subtitle={`PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB`}
                              fileName={ipcrfFileName}
                              onFilesSelected={(files) => handleIpcrfFileSelected(files[0])}
                              onClear={() => {
                                setIpcrfFileName('');
                                setIpcrfFileDataUrl('');
                              }}
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={ipcrfBusy || !ipcrfFileDataUrl}
                            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 whitespace-nowrap"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {ipcrfBusy ? 'Uploading...' : 'Save IPCRF'}
                          </button>
                        </div>

                        {ipcrfDocs.length > 0 && (
                          <div className="divide-y divide-[var(--app-border)] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)]">
                            {ipcrfDocs.map((doc) => (
                              <div
                                key={doc.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[var(--app-ink)]">
                                    {doc.documentTitle}
                                  </div>
                                  <div className="text-[11px] text-[var(--app-ink-muted)]">
                                    {doc.documentNumber ? `${doc.documentNumber} · ` : ''}
                                    {doc.dateIssued ? `Rated ${doc.dateIssued} · ` : ''}
                                    {doc.fileName || 'No file attached'} ·{' '}
                                    <span className={`font-semibold ${getStatusLabelClass(doc.verificationStatus)}`}>
                                      {doc.verificationStatus}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  {doc.hasFile && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void handleOpenDocPreview(doc)}
                                        className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                                      >
                                        <Eye className="h-3 w-3" />
                                        View PDF
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDownloadDoc(doc)}
                                        aria-label={`Download ${doc.documentTitle}`}
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-[var(--app-ink)] hover:border-teal-600/50"
                                      >
                                        <Download className="h-3 w-3" />
                                      </button>
                                    </>
                                  )}
                                  {doc.verificationStatus !== 'Verified' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleVerifyDoc(doc, 'Verified')}
                                      className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/50 dark:text-[#7fd4b8]"
                                    >
                                      Verify
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteDoc(doc)}
                                    aria-label={`Delete ${doc.documentTitle}`}
                                    className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </form>
                    );
                  })()}

                  {/* Checklist Grid */}
                  <div>
                    <h4 className="mb-2.5 text-xs font-semibold text-[var(--app-ink)]">
                      DepEd / CSC 201 File Checklist
                    </h4>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {HR_201_CHECKLIST.map((item) => {
                        const matched = selectedDocs.filter((d) => d.category === item.id);
                        const hasAny = matched.length > 0;
                        const verified = matched.some((d) => d.verificationStatus === 'Verified');
                        return (
                          <div
                            key={item.id}
                            className="flex items-start justify-between gap-2 rounded-lg border border-[var(--app-border)] px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--app-ink)]">
                                {verified ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-[#7fd4b8]" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--app-ink-muted)]" />
                                )}
                                <span className="truncate">{item.label}</span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--app-ink-muted)]">
                                {item.required ? 'Required' : 'Optional'} ·{' '}
                                {hasAny
                                  ? `${matched.length} file${matched.length === 1 ? '' : 's'} on record`
                                  : 'Not yet filed'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openUploadForCategory(item.id)}
                              className="shrink-0 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-[var(--app-ink-secondary)] hover:border-teal-600/50 hover:text-[var(--app-ink)]"
                            >
                              <Plus className="inline h-3 w-3" /> Add
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Filed Documents Table */}
                  <div>
                    <h4 className="mb-2.5 text-xs font-semibold text-[var(--app-ink)]">
                      Documents on File
                    </h4>
                    {selectedDocs.length === 0 ? (
                      <div className="rounded-lg border border-[var(--app-border)] px-4 py-8 text-center text-xs text-[var(--app-ink-muted)]">
                        No 201 documents uploaded for {selectedPerson.fullName} yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-[var(--app-border)]">
                        <table className="w-full min-w-[580px] text-left text-xs">
                          <thead className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[var(--app-ink-muted)]">
                            <tr>
                              <th className="px-3.5 py-2 font-medium">Document</th>
                              <th className="px-3 py-2 font-medium">Ref / Dates</th>
                              <th className="px-3 py-2 font-medium">Status</th>
                              <th className="px-3.5 py-2 text-right font-medium">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--app-border)]">
                            {selectedDocs.map((doc) => (
                              <tr key={doc.id}>
                                <td className="px-3.5 py-2.5">
                                  <div className="font-semibold text-[var(--app-ink)]">
                                    {doc.documentTitle}
                                  </div>
                                  <div className="text-[11px] text-[var(--app-ink-muted)]">
                                    {getHr201CategoryLabel(doc.category)}
                                    {doc.hasFile && doc.fileName ? ` · ${doc.fileName}` : ' · Metadata only'}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--app-ink-secondary)] tabular-nums">
                                  <div>{doc.documentNumber || '—'}</div>
                                  <div className="text-[var(--app-ink-muted)]">
                                    {doc.dateIssued ? `Issued ${doc.dateIssued}` : ''}
                                    {doc.expiryDate ? ` · Exp ${doc.expiryDate}` : ''}
                                  </div>
                                </td>
                                <td className={`px-3 py-2.5 font-semibold whitespace-nowrap ${getStatusLabelClass(doc.verificationStatus)}`}>
                                  {doc.verificationStatus}
                                </td>
                                <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    {doc.hasFile && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void handleOpenDocPreview(doc)}
                                          className="inline-flex items-center gap-1 rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-semibold text-teal-700 hover:border-teal-600/50 dark:text-[#7fd4b8]"
                                        >
                                          <Eye className="h-3 w-3" />
                                          View
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleDownloadDoc(doc)}
                                          aria-label={`Download ${doc.documentTitle}`}
                                          className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-[var(--app-ink)] hover:border-teal-600/50"
                                        >
                                          <Download className="h-3 w-3" />
                                        </button>
                                      </>
                                    )}
                                    {doc.verificationStatus !== 'Verified' ? (
                                      <button
                                        type="button"
                                        onClick={() => void handleVerifyDoc(doc, 'Verified')}
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-teal-700 hover:border-teal-600/50 dark:text-[#7fd4b8]"
                                      >
                                        Verify
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => void handleVerifyDoc(doc, 'Needs Renewal')}
                                        className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] font-medium text-amber-700 hover:border-amber-500/50 dark:text-amber-300"
                                      >
                                        Flag Renewal
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteDoc(doc)}
                                      aria-label={`Delete ${doc.documentTitle}`}
                                      className="rounded-md border border-[var(--app-border)] px-2 py-1 text-[11px] text-rose-700 hover:border-rose-400 dark:text-rose-300"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'access' && (
                <form onSubmit={handleSavePortalAccount} className="space-y-5 p-5">
                  <div className="space-y-2.5">
                    <div className="flex flex-col justify-between gap-3 rounded-lg bg-[var(--app-surface-muted)]/60 p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--app-ink)]">
                          {isLocalLoopback
                            ? 'Employee Web Portal Link (Hosted HTTPS URL)'
                            : 'Shareable Employee Portal Link'}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--app-ink-muted)]">
                          {portalShareUrl}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <a
                          href={portalShareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
                        >
                          Open Link
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyPortalLink()}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--app-ink)] hover:border-teal-600/50 whitespace-nowrap"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy Link
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrModalOpen(true)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          QR Flyer
                        </button>
                      </div>
                    </div>
                    {isLocalLoopback && (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          You are currently in Local Offline mode (<span className="font-mono">127.0.0.1</span>). Accounts saved offline only exist on this PC. Make sure the web portal is published live first (if the link shows <strong>404</strong>, publish the app so the hosted HTTPS URL is active), then switch to <strong>Live Cloud Portal</strong> in Settings or create accounts on the live web portal.
                        </span>
                      </div>
                    )}
                  </div>

                  {acctError && (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      {acctError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--app-border)] pb-3 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-[var(--app-ink)]">
                      <KeyRound className="h-4 w-4 text-teal-700 dark:text-[#7fd4b8]" />
                      Self-Service Sign-In Settings
                    </div>
                    <span className={`font-semibold ${selectedAccount ? (selectedAccount.active ? 'text-teal-700 dark:text-[#7fd4b8]' : 'text-rose-700 dark:text-rose-300') : 'text-[var(--app-ink-muted)]'}`}>
                      {selectedAccount
                        ? selectedAccount.active
                          ? `Active${selectedAccount.hasPassword ? ' · Password set' : ''}${selectedAccount.googleEmail ? ' · Google linked' : ''}`
                          : 'Disabled'
                        : 'Not yet configured'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Login Username / Employee No. *">
                      <input
                        required
                        value={acctUsername}
                        onChange={(e) => setAcctUsername(e.target.value)}
                        className={inputCls}
                        placeholder="e.g. 5015080"
                      />
                    </Field>
                    <Field label="Linked Google Email (for Sign in with Google)">
                      <input
                        type="email"
                        value={acctGoogleEmail}
                        onChange={(e) => setAcctGoogleEmail(e.target.value)}
                        className={inputCls}
                        placeholder="teacher@deped.gov.ph or gmail.com"
                      />
                    </Field>
                    <Field label={selectedAccount?.hasPassword ? 'Reset Temporary Password (leave blank to keep)' : 'Issue Temporary Password (min 8 chars)'}>
                      <input
                        type="password"
                        value={acctNewPassword}
                        onChange={(e) => setAcctNewPassword(e.target.value)}
                        className={inputCls}
                        placeholder="Optional if using Google Sign-In only"
                      />
                    </Field>
                    <div className="flex flex-col justify-end gap-2 pb-1 text-xs">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={acctActive}
                          onChange={(e) => setAcctActive(e.target.checked)}
                          className="rounded border-[var(--app-border)] text-teal-700"
                        />
                        <span>Allow employee to sign in</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={acctMustChange}
                          onChange={(e) => setAcctMustChange(e.target.checked)}
                          className="rounded border-[var(--app-border)] text-teal-700"
                        />
                        <span>Require password change on next login</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--app-border)] pt-4">
                    <div>
                      {selectedAccount && (
                        <button
                          type="button"
                          onClick={() => void handleRevokePortalAccount()}
                          className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/30"
                        >
                          Revoke Portal Account
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={acctSaving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {acctSaving ? 'Saving...' : 'Save Portal Access'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      </div>

      {/* Add Standalone Personnel Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleAddStandalonePerson}
            className="w-full max-w-md rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[var(--app-ink)]">Add Personnel Record</h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              <Field label="Full Name (LAST, FIRST M.) *">
                <input
                  required
                  value={newPersonForm.fullName}
                  onChange={(e) => setNewPersonForm({ ...newPersonForm, fullName: e.target.value })}
                  className={inputCls}
                  placeholder="DELA CRUZ, JUAN P."
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Employee Number">
                  <input
                    value={newPersonForm.empNo}
                    onChange={(e) => setNewPersonForm({ ...newPersonForm, empNo: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Department">
                  <select
                    value={newPersonForm.department}
                    onChange={(e) => setNewPersonForm({ ...newPersonForm, department: e.target.value })}
                    className={inputCls}
                  >
                    <option value="JHS">JHS</option>
                    <option value="SHS">SHS</option>
                    <option value="NTP">NTP</option>
                  </select>
                </Field>
              </div>
              <Field label="Position Title">
                <input
                  value={newPersonForm.positionTitle}
                  onChange={(e) => setNewPersonForm({ ...newPersonForm, positionTitle: e.target.value })}
                  className={inputCls}
                  placeholder="Teacher I"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Plantilla Item No.">
                  <input
                    value={newPersonForm.plantillaItemNo}
                    onChange={(e) => setNewPersonForm({ ...newPersonForm, plantillaItemNo: e.target.value })}
                    className={inputCls}
                  />
                </Field>
                <Field label="Status">
                  <select
                    value={newPersonForm.employmentStatus}
                    onChange={(e) => setNewPersonForm({ ...newPersonForm, employmentStatus: e.target.value })}
                    className={inputCls}
                  >
                    {HR_EMPLOYMENT_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
              >
                Save Personnel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload 201 File Modal */}
      {uploadModalOpen && selectedPerson && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--app-border)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--app-ink)]">Add 201 File Document</h3>
                <p className="text-xs text-[var(--app-ink-muted)]">{selectedPerson.fullName}</p>
              </div>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--app-ink-muted)] hover:bg-[var(--app-surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5">
              {uploadError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                  {uploadError}
                </div>
              )}
              <Field label="201 Category">
                <select
                  value={uploadCategory}
                  onChange={(e) => {
                    const cat = e.target.value as Hr201CategoryId;
                    setUploadCategory(cat);
                    setUploadTitle(getHr201CategoryLabel(cat));
                  }}
                  className={inputCls}
                >
                  {HR_201_CHECKLIST.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} {c.required ? '(Required)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Document Title *">
                <input
                  required
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Ref / Control No.">
                  <input
                    value={uploadDocNo}
                    onChange={(e) => setUploadDocNo(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Date Issued">
                  <input
                    type="date"
                    value={uploadDateIssued}
                    onChange={(e) => setUploadDateIssued(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Expiry Date">
                  <input
                    type="date"
                    value={uploadExpiryDate}
                    onChange={(e) => setUploadExpiryDate(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </div>
              <Field label={`File Attachment (PDF, JPG, PNG, WebP · max ${MAX_201_FILE_MB} MB)`}>
                <FileDropzone
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  title="Drop PDF or image scan here, or click to browse"
                  subtitle={`Optional · PDF, JPG, PNG, or WebP up to ${MAX_201_FILE_MB} MB`}
                  fileName={uploadFileName}
                  onFilesSelected={(files) => handle201FileSelected(files[0])}
                  onClear={() => {
                    setUploadFileName('');
                    setUploadFileDataUrl('');
                  }}
                />
              </Field>
              <Field label="Remarks">
                <textarea
                  rows={2}
                  value={uploadRemarks}
                  onChange={(e) => setUploadRemarks(e.target.value)}
                  className={inputCls}
                  placeholder="Verification notes or original copy location..."
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--app-border)] px-5 py-3">
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg border border-[var(--app-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--app-ink-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadBusy}
                className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600"
              >
                {uploadBusy ? 'Uploading...' : 'Save to 201 File'}
              </button>
            </div>
          </form>
        </div>
      )}

      <DocumentPdfReaderModal
        doc={docPreview?.doc || null}
        blobUrl={docPreview?.blobUrl || null}
        mimeType={docPreview?.mimeType || 'application/pdf'}
        loadingFile={docPreviewLoading}
        onClose={() => {
          docPreviewReqRef.current += 1;
          if (docPreview?.blobUrl) URL.revokeObjectURL(docPreview.blobUrl);
          setDocPreview(null);
          setDocPreviewLoading(false);
        }}
        onDownload={(doc) => void handleDownloadDoc(doc)}
        onVerify={(doc, next) => void handleVerifyDoc(doc, next)}
      />

      <PortalQrModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        portalUrl={portalShareUrl}
        schoolName={schoolName}
        schoolLogo={schoolLogo}
        divisionName={divisionName}
      />
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-1.5 text-xs text-[var(--app-ink)] placeholder:text-[var(--app-ink-muted)] focus:border-teal-600 focus:outline-none';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-[var(--app-ink-secondary)]">{label}</span>
      {children}
    </label>
  );
}
