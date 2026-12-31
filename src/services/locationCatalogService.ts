import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  limit,
} from 'firebase/firestore';
import { auth, db } from '../firebase/config';
import { Area, BranchGrade, Province } from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';

const PROVINCES_COLLECTION = 'provinces';
const AREAS_COLLECTION = 'areas';
const GRADES_COLLECTION = 'grades';
const MAX_CATALOG_DOCS = 250;

const CACHE_KEYS = {
  PROVINCES: 'ot_manager_provinces_v1',
  AREAS: 'ot_manager_areas_v1',
  GRADES: 'ot_manager_grades_v1',
};

function handleCatalogError(error: unknown, operationType: string, path: string): never {
  const errCode = (error as { code?: string })?.code;
  const errMsg = error instanceof Error ? error.message : String(error);
  const info = {
    error: errMsg,
    errorCode: errCode,
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
  };
  console.error('Firestore Error:', JSON.stringify(info));
  throw new Error(errMsg || 'Firestore operation failed.');
}

function readCache<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCache<T>(key: string, items: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota issues
  }
}

export function buildCatalogId(prefix: 'prov' | 'area' | 'grd', label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const suffix = Date.now().toString(36);
  const raw = slug ? `${prefix}_${slug}_${suffix}` : `${prefix}_${suffix}`;
  return raw.slice(0, 64);
}

function sortProvinces(list: Province[]): Province[] {
  return [...list].sort((a, b) => {
    const nameCmp = (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (nameCmp !== 0) return nameCmp;
    return (a.code || '').localeCompare(b.code || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

function sortAreas(list: Area[]): Area[] {
  return [...list].sort((a, b) => {
    const provCmp = (a.provinceName || '').localeCompare(b.provinceName || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (provCmp !== 0) return provCmp;
    return (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

function sortGrades(list: BranchGrade[]): BranchGrade[] {
  return [...list].sort((a, b) => {
    const gradeCmp = (a.grade || '').localeCompare(b.grade || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (gradeCmp !== 0) return gradeCmp;
    return (a.category || '').localeCompare(b.category || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

// ---------------- Provinces ----------------

export function subscribeToProvinces(
  onUpdate: (provinces: Province[]) => void,
  onError?: (error: Error) => void
): () => void {
  const cached = readCache<Province>(CACHE_KEYS.PROVINCES);
  if (cached.length > 0) {
    onUpdate(sortProvinces(cached));
  }

  try {
    const q = query(collection(db, PROVINCES_COLLECTION), limit(MAX_CATALOG_DOCS));
    return onSnapshot(
      q,
      (snap) => {
        const list: Province[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Province;
          list.push({ ...data, id: data.id || docSnap.id });
        });
        const sorted = sortProvinces(list);
        writeCache(CACHE_KEYS.PROVINCES, sorted);
        onUpdate(sorted);
      },
      (err) => {
        console.warn('Provinces snapshot listener error:', err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
        onUpdate(sortProvinces(readCache<Province>(CACHE_KEYS.PROVINCES)));
      }
    );
  } catch (err) {
    onError?.(err instanceof Error ? err : new Error(String(err)));
    onUpdate(sortProvinces(readCache<Province>(CACHE_KEYS.PROVINCES)));
    return () => {};
  }
}

export async function saveProvince(province: Province): Promise<Province> {
  const nowIso = new Date().toISOString();
  const payload: Province = {
    id: province.id || buildCatalogId('prov', province.code || province.name),
    name: province.name.trim(),
    code: province.code.trim().toUpperCase(),
    createdAt: province.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const path = `${PROVINCES_COLLECTION}/${payload.id}`;
  try {
    await setDoc(doc(db, PROVINCES_COLLECTION, payload.id), sanitizeFirestoreData(payload));
  } catch (error) {
    handleCatalogError(error, 'write', path);
  }
  const current = readCache<Province>(CACHE_KEYS.PROVINCES);
  const next = current.some((p) => p.id === payload.id)
    ? current.map((p) => (p.id === payload.id ? payload : p))
    : [...current, payload];
  writeCache(CACHE_KEYS.PROVINCES, sortProvinces(next));
  return payload;
}

export async function deleteProvince(provinceId: string): Promise<void> {
  const path = `${PROVINCES_COLLECTION}/${provinceId}`;
  try {
    await deleteDoc(doc(db, PROVINCES_COLLECTION, provinceId));
  } catch (error) {
    handleCatalogError(error, 'delete', path);
  }
  const next = readCache<Province>(CACHE_KEYS.PROVINCES).filter((p) => p.id !== provinceId);
  writeCache(CACHE_KEYS.PROVINCES, next);
}

// ---------------- Areas ----------------

export function subscribeToAreas(
  onUpdate: (areas: Area[]) => void,
  onError?: (error: Error) => void
): () => void {
  const cached = readCache<Area>(CACHE_KEYS.AREAS);
  if (cached.length > 0) {
    onUpdate(sortAreas(cached));
  }

  try {
    const q = query(collection(db, AREAS_COLLECTION), limit(MAX_CATALOG_DOCS));
    return onSnapshot(
      q,
      (snap) => {
        const list: Area[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Area;
          list.push({ ...data, id: data.id || docSnap.id });
        });
        const sorted = sortAreas(list);
        writeCache(CACHE_KEYS.AREAS, sorted);
        onUpdate(sorted);
      },
      (err) => {
        console.warn('Areas snapshot listener error:', err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
        onUpdate(sortAreas(readCache<Area>(CACHE_KEYS.AREAS)));
      }
    );
  } catch (err) {
    onError?.(err instanceof Error ? err : new Error(String(err)));
    onUpdate(sortAreas(readCache<Area>(CACHE_KEYS.AREAS)));
    return () => {};
  }
}

export async function saveArea(area: Area): Promise<Area> {
  const nowIso = new Date().toISOString();
  const payload: Area = {
    id: area.id || buildCatalogId('area', area.name),
    name: area.name.trim(),
    provinceId: area.provinceId.trim(),
    provinceName: area.provinceName?.trim() || undefined,
    createdAt: area.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const path = `${AREAS_COLLECTION}/${payload.id}`;
  try {
    await setDoc(doc(db, AREAS_COLLECTION, payload.id), sanitizeFirestoreData(payload));
  } catch (error) {
    handleCatalogError(error, 'write', path);
  }
  const current = readCache<Area>(CACHE_KEYS.AREAS);
  const next = current.some((a) => a.id === payload.id)
    ? current.map((a) => (a.id === payload.id ? payload : a))
    : [...current, payload];
  writeCache(CACHE_KEYS.AREAS, sortAreas(next));
  return payload;
}

export async function deleteArea(areaId: string): Promise<void> {
  const path = `${AREAS_COLLECTION}/${areaId}`;
  try {
    await deleteDoc(doc(db, AREAS_COLLECTION, areaId));
  } catch (error) {
    handleCatalogError(error, 'delete', path);
  }
  const next = readCache<Area>(CACHE_KEYS.AREAS).filter((a) => a.id !== areaId);
  writeCache(CACHE_KEYS.AREAS, next);
}

// ---------------- Grades ----------------

export function subscribeToGrades(
  onUpdate: (grades: BranchGrade[]) => void,
  onError?: (error: Error) => void
): () => void {
  const cached = readCache<BranchGrade>(CACHE_KEYS.GRADES);
  if (cached.length > 0) {
    onUpdate(sortGrades(cached));
  }

  try {
    const q = query(collection(db, GRADES_COLLECTION), limit(MAX_CATALOG_DOCS));
    return onSnapshot(
      q,
      (snap) => {
        const list: BranchGrade[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as BranchGrade;
          list.push({ ...data, id: data.id || docSnap.id });
        });
        const sorted = sortGrades(list);
        writeCache(CACHE_KEYS.GRADES, sorted);
        onUpdate(sorted);
      },
      (err) => {
        console.warn('Grades snapshot listener error:', err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
        onUpdate(sortGrades(readCache<BranchGrade>(CACHE_KEYS.GRADES)));
      }
    );
  } catch (err) {
    onError?.(err instanceof Error ? err : new Error(String(err)));
    onUpdate(sortGrades(readCache<BranchGrade>(CACHE_KEYS.GRADES)));
    return () => {};
  }
}

export async function saveGrade(item: BranchGrade): Promise<BranchGrade> {
  const nowIso = new Date().toISOString();
  const cleanCategory = item.category?.trim();
  const payload: BranchGrade = {
    id: item.id || buildCatalogId('grd', item.grade),
    grade: item.grade.trim(),
    ...(cleanCategory ? { category: cleanCategory } : {}),
    createdAt: item.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const path = `${GRADES_COLLECTION}/${payload.id}`;
  try {
    await setDoc(doc(db, GRADES_COLLECTION, payload.id), sanitizeFirestoreData(payload));
  } catch (error) {
    handleCatalogError(error, 'write', path);
  }
  const current = readCache<BranchGrade>(CACHE_KEYS.GRADES);
  const next = current.some((g) => g.id === payload.id)
    ? current.map((g) => (g.id === payload.id ? payload : g))
    : [...current, payload];
  writeCache(CACHE_KEYS.GRADES, sortGrades(next));
  return payload;
}

export async function deleteGrade(gradeId: string): Promise<void> {
  const path = `${GRADES_COLLECTION}/${gradeId}`;
  try {
    await deleteDoc(doc(db, GRADES_COLLECTION, gradeId));
  } catch (error) {
    handleCatalogError(error, 'delete', path);
  }
  const next = readCache<BranchGrade>(CACHE_KEYS.GRADES).filter((g) => g.id !== gradeId);
  writeCache(CACHE_KEYS.GRADES, next);
}
