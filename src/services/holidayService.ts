import {
  collection,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { Holiday, HolidayType } from '../types';
import { sanitizeFirestoreData } from '../utils/firestoreUtils';

const HOLIDAYS_COLLECTION = 'holidays';

/**
 * Standard default holidays for seed / import
 */
export const HOLIDAYS_2026: Array<{ date: string; name: string; type: HolidayType; description?: string }> = [
  // 2026 Public & Bank Holidays
  { date: '2026-01-03', name: 'Duruthu Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-01-14', name: 'Tamil Thai Pongal Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2026-02-01', name: 'Navam Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-02-04', name: 'National Day (Independence Day)', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-02-17', name: 'Mahasivarathri Day', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2026-03-03', name: 'Medin Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-03-21', name: 'Id-Ul-Fitr (Ramazan Festival)', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2026-04-01', name: 'Bak Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-04-03', name: 'Good Friday', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2026-04-13', name: 'Day prior to Sinhala & Tamil New Year Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-04-14', name: 'Sinhala & Tamil New Year Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-05-01', name: 'May Day (International Workers\' Day)', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-05-31', name: 'Vesak Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-06-01', name: 'Day following Vesak Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2026-06-29', name: 'Poson Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-07-28', name: 'Esala Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-08-27', name: 'Nikini Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-09-25', name: 'Binara Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-10-25', name: 'Vap Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-11-08', name: 'Deepavali Festival Day', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2026-11-23', name: 'Il Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-12-23', name: 'Unduvap Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2026-12-25', name: 'Christmas Day', type: 'public', description: 'Public, Bank & Mercantile' },
];

export const HOLIDAYS_2027: Array<{ date: string; name: string; type: HolidayType; description?: string }> = [
  // 2027 Official Public, Bank & Mercantile Holidays (Extraordinary Gazette No. 2493/05)
  { date: '2027-01-15', name: 'Tamil Thai Pongal Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-01-22', name: 'Duruthu Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-02-04', name: 'National Day (Independence Day)', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-02-20', name: 'Navam Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-03-06', name: 'Mahasivarathri Day', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2027-03-10', name: 'Id-Ul-Fitr (Ramazan Festival Day)', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-03-22', name: 'Medin Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-03-26', name: 'Good Friday', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2027-04-13', name: 'Day prior to Sinhala & Tamil New Year Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-04-14', name: 'Sinhala & Tamil New Year Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-04-20', name: 'Bak Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-05-01', name: 'May Day (International Workers\' Day)', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-05-17', name: 'Id-Ul-Alha (Hadji Festival Day)', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-05-19', name: 'Vesak Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-05-20', name: 'Day following Vesak Full Moon Poya Day', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-06-18', name: 'Poson Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-07-18', name: 'Esala Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-08-15', name: 'Milad-Un-Nabi (Holy Prophet\'s Birthday)', type: 'public', description: 'Public, Bank & Mercantile' },
  { date: '2027-08-16', name: 'Nikini Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-09-15', name: 'Binara Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-10-15', name: 'Vap Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-10-28', name: 'Deepavali Festival Day', type: 'bank', description: 'Public & Bank Holiday' },
  { date: '2027-11-13', name: 'Il Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-12-13', name: 'Unduvap Full Moon Poya Day', type: 'public', description: 'Public & Bank Holiday' },
  { date: '2027-12-25', name: 'Christmas Day', type: 'public', description: 'Public, Bank & Mercantile' },
];

export const DEFAULT_ANNUAL_HOLIDAYS: Array<{ date: string; name: string; type: HolidayType; description?: string }> = [
  ...HOLIDAYS_2026,
  ...HOLIDAYS_2027,
];

function mergeDefault2027IfUnseeded(firestoreHolidays: Holiday[]): Holiday[] {
  const hasAny2027 = firestoreHolidays.some((h) => (h.date || '').startsWith('2027-'));
  if (hasAny2027) return firestoreHolidays;
  const fallback2027: Holiday[] = HOLIDAYS_2027.map((h) => ({
    ...h,
    id: h.date,
    createdAt: '2027-01-01T00:00:00.000Z',
  }));
  return [...firestoreHolidays, ...fallback2027].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Subscribes to real-time holiday updates from Firestore.
 */
export function subscribeToHolidays(onUpdate: (holidays: Holiday[]) => void): () => void {
  try {
    const q = query(collection(db, HOLIDAYS_COLLECTION), orderBy('date', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const list: Holiday[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as Holiday);
        });
        onUpdate(mergeDefault2027IfUnseeded(list));
      },
      (error) => {
        console.warn('Could not subscribe to holidays collection, using local defaults', error);
        // Fallback to default annual holidays
        const defaults: Holiday[] = DEFAULT_ANNUAL_HOLIDAYS.map((h, i) => ({
          ...h,
          id: h.date || `hol_${i}`,
          createdAt: new Date().toISOString(),
        }));
        onUpdate(defaults);
      }
    );
  } catch (err) {
    console.warn('Fallback holidays due to error', err);
    onUpdate([]);
    return () => {};
  }
}

/**
 * Fetches all holidays once.
 */
export async function getHolidays(): Promise<Holiday[]> {
  try {
    const q = query(collection(db, HOLIDAYS_COLLECTION), orderBy('date', 'asc'));
    const snapshot = await getDocs(q);
    const list: Holiday[] = [];
    snapshot.forEach((docSnap) => {
      list.push({ ...docSnap.data(), id: docSnap.id } as Holiday);
    });
    return mergeDefault2027IfUnseeded(list);
  } catch (err) {
    console.warn('Error fetching holidays from Firestore', err);
    return DEFAULT_ANNUAL_HOLIDAYS.map((h, i) => ({
      ...h,
      id: h.date || `hol_${i}`,
      createdAt: new Date().toISOString(),
    }));
  }
}

/**
 * Adds or saves a single holiday.
 */
export async function saveHoliday(holiday: Partial<Holiday> & { date: string; name: string }): Promise<Holiday> {
  const id = holiday.id || holiday.date;
  const fullHoliday: Holiday = {
    id,
    date: holiday.date,
    name: holiday.name.trim(),
    type: holiday.type || 'public',
    description: holiday.description || '',
    isRecurringYearly: !!holiday.isRecurringYearly,
    createdAt: holiday.createdAt || new Date().toISOString(),
  };

  await setDoc(doc(db, HOLIDAYS_COLLECTION, id), sanitizeFirestoreData(fullHoliday));
  return fullHoliday;
}

/**
 * Deletes a holiday.
 */
export async function deleteHoliday(id: string): Promise<void> {
  await deleteDoc(doc(db, HOLIDAYS_COLLECTION, id));
}

/**
 * Seeds or imports an array of holidays into Firestore in a single batch.
 */
export async function seedStandardHolidays(holidaysToSeed = DEFAULT_ANNUAL_HOLIDAYS): Promise<number> {
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  let count = 0;
  for (const h of holidaysToSeed) {
    const id = h.date;
    const fullHoliday: Holiday = {
      id,
      date: h.date,
      name: h.name,
      type: h.type,
      description: h.description || '',
      createdAt: nowIso,
    };
    batch.set(doc(db, HOLIDAYS_COLLECTION, id), sanitizeFirestoreData(fullHoliday));
    count++;
  }
  await batch.commit();
  return count;
}

/**
 * Checks if a date is a holiday in the provided list.
 */
export function checkIsHoliday(
  dateStr: string,
  holidaysList: Holiday[] = []
): { isHoliday: boolean; holidayName?: string; holidayType?: HolidayType } {
  if (!dateStr) return { isHoliday: false };

  // Check matching date in holidays list
  const match = holidaysList.find((h) => h.date === dateStr);
  if (match) {
    return {
      isHoliday: true,
      holidayName: match.name,
      holidayType: match.type,
    };
  }

  // Also check if day is Sunday
  const [year, month, day] = dateStr.split('-').map(Number);
  if (year && month && day) {
    const dt = new Date(year, month - 1, day);
    if (dt.getDay() === 0) {
      return {
        isHoliday: true,
        holidayName: 'Sunday Holiday',
        holidayType: 'public',
      };
    }
  }

  return { isHoliday: false };
}
