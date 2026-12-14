import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import 'fake-indexeddb/auto';
import {DEMO_RECORDS} from './domain';
import {localRepository,readPhotoFile} from './localRepository';
import {localMealRepository} from './mealRepository';
import {localPilotRepository} from './pilotRepository';
import {loadPlans,publishPlan,saveMenuBook} from './kitchenPlans';
import {createDeviceBackup,restoreDeviceBackup} from './deviceBackup';

beforeEach(() => {
  const values = new Map<string,string>();
  const storage = {getItem:(key:string) => values.get(key) ?? null,setItem:(key:string,value:string) => values.set(key,value),
    removeItem:(key:string) => values.delete(key),clear:() => values.clear()};
  vi.stubGlobal('window',{localStorage:storage}); vi.stubGlobal('localStorage',storage);
});
afterEach(() => vi.unstubAllGlobals());

it('restores the entire saved device workspace and attachment bytes on an empty device',async () => {
  const photo = await localRepository.putPhoto(new File(['evidence'],'board.png',{type:'image/png'}),'board');
  const before = await localRepository.putPhoto(new File(['before'],'before.jpg',{type:'image/jpeg'}),'plate');
  const after = await localRepository.putPhoto(new File(['after'],'after.jpg',{type:'image/jpeg'}),'plate');
  const record = await localRepository.save({...DEMO_RECORDS[0],photos:[photo]});
  const plan = await publishPlan('local',{date:record.date,meal:'lunch',diners:100,forecast:90,buffer:5,reason:'Sports day',approvedBy:'Lead',menu:'Rice',dishes:[{name:'Rice',grams:100,kg:10.5}]});
  const meal = await localMealRepository.save({date:record.date,meal:'lunch',menu:'Rice',attendance:98,dishes:[]});
  const book = await saveMenuBook('local',{week:{'1:lunch':'Rice'},aliases:{chawal:'Rice'}});
  const pair = await localPilotRepository.save({id:crypto.randomUUID(),date:record.date,meal:'lunch',before,after,dishes:[{id:crypto.randomUUID(),name:'Rice'}],reviews:{},runs:[],attempts:0,notes:'',feedback:'',createdAt:record.createdAt,updatedAt:record.updatedAt});
  const backup = await createDeviceBackup();
  await expect(restoreDeviceBackup(backup)).rejects.toThrow(/empty device/);
  await localRepository.clear(); localStorage.clear();
  await restoreDeviceBackup(backup);
  expect(await localRepository.list()).toEqual([record]); expect(await localMealRepository.list()).toEqual([meal]);
  expect(await loadPlans('local')).toEqual({plans:[plan],book,kitchen:null});
  expect(await localPilotRepository.list()).toEqual([pair]);
  expect(await (await readPhotoFile(photo.id))?.text()).toBe('evidence');
  expect(await (await readPhotoFile(after.id))?.text()).toBe('after');
  await localPilotRepository.remove(pair.id);
  expect(await readPhotoFile(before.id)).toBeUndefined(); expect(await readPhotoFile(after.id)).toBeUndefined();
});
