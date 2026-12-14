import {withDeviceLock} from './deviceLock';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { validRecord, type WasteRecord, type Photo } from './domain';
import { localRepository, RECORDS_KEY, readPhotoFile, restorePhotoFiles, erasePhoto } from './localRepository';
import { localMealRepository, MEAL_STORAGE_KEY } from './mealRepository';
import { validMealService, mealKey, type MealService } from './planning';
import { localPilotRepository, PILOT_KEY } from './pilotRepository';
import { validPair, type PlatePair } from './pilot';
import { loadPlans, PLAN_KEY, MENU_KEY, planError, menuBookError, emptyBook, type MenuBook, type KitchenPlan } from './kitchenPlans';

type Contents = {format: 'messwise-device'; version: 1; records: WasteRecord[]; meals: MealService[]; plans: KitchenPlan[]; pairs: PlatePair[]; book?:MenuBook};
const MAX_ARCHIVE = 256 * 1024 * 1024;
const keys = [RECORDS_KEY, MEAL_STORAGE_KEY, PLAN_KEY, PILOT_KEY, MENU_KEY];
function references(data: Contents) {
  return new Map<string,Photo>([...data.records.flatMap(r => r.photos), ...data.pairs.flatMap(p => [p.before,p.after])].map(p => [p.id,p]));
}
export async function createDeviceBackup() {
  return withDeviceLock(async () => {
    const [records,meals,{plans,book},pairs] = await Promise.all([localRepository.list(),localMealRepository.list(),loadPlans('local'),localPilotRepository.list()]);
    const data: Contents = {format:'messwise-device',version:1,records,meals,plans,pairs,book};
    const files: Record<string,Uint8Array> = {'manifest.json':strToU8(JSON.stringify(data))};
    let bytes = files['manifest.json'].length;
    for (const [id,photo] of references(data)) {
      const blob = await readPhotoFile(id);
      if (!blob) throw new Error('Missing attachment: '+photo.name+'. Resolve it before making a backup.');
      bytes += blob.size;
      if (bytes > MAX_ARCHIVE - 1024 * 1024) throw new Error('This device backup exceeds 255 MiB.');
      files['photos/'+id] = new Uint8Array(await blob.arrayBuffer());
    }
    return new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:'application/zip'});
  });
}
export async function restoreDeviceBackup(file: Blob) {
  return withDeviceLock(async () => {
    if (file.size > MAX_ARCHIVE) throw new Error('Choose a device backup under 256 MiB.');
    let size = 0;
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()),{filter(entry) {
      size += entry.originalSize;
      if (size > MAX_ARCHIVE) throw new Error('Backup exceeds the restore limit.');
      return entry.name === 'manifest.json' || /^photos\/[a-f0-9-]{36}$/i.test(entry.name);
    }});
    if (!files['manifest.json']) throw new Error('Choose a MessWise device backup.');
    const data = JSON.parse(strFromU8(files['manifest.json'])) as Contents;
    if (data?.format !== 'messwise-device' || data.version !== 1 || menuBookError(data.book ?? emptyBook) ||
        !Array.isArray(data.records) || data.records.some(validRecord) ||
        !Array.isArray(data.meals) || data.meals.some(validMealService) ||
        !Array.isArray(data.plans) || data.plans.some(planError) ||
        !Array.isArray(data.pairs) || data.pairs.some(validPair)) throw new Error('Backup contents are invalid.');
    const identities = [data.records.map(r=>r.id),data.records.map(r=>r.date),data.meals.map(mealKey),data.plans.map(mealKey),data.pairs.map(p=>p.id)];
    if (identities.some(group=>new Set(group).size !== group.length)) throw new Error('Duplicate entries in the backup.');
    const photos = new Map<string,Blob>();
    for (const [id,photo] of references(data)) {
      const bytes = files['photos/'+id];
      if (!bytes?.length || bytes.length > 5*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(photo.mimeType ?? '')) throw new Error('Invalid or missing photo: '+photo.name);
      photos.set(id,new Blob([new Uint8Array(bytes)],{type:photo.mimeType}));
    }
    const ensureEmpty = () => {
      if (keys.some(key => ![null,'[]'].includes(localStorage.getItem(key)))) throw new Error('Restore on an empty device workspace to keep existing entries safe.');
    };
    ensureEmpty();
    await restorePhotoFiles(photos);
    const written: string[] = [];
    try {
      ensureEmpty();
      const collections = [data.records,data.meals,data.plans,data.pairs,data.book ?? emptyBook];
      keys.forEach((key,i) => {localStorage.setItem(key,JSON.stringify(collections[i])); written.push(key);});
    } catch (error) {
      written.forEach(key => localStorage.removeItem(key));
      await Promise.all([...photos.keys()].map(erasePhoto));
      throw error;
    }
  });
}
