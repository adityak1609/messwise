import { withDeviceLock } from './deviceLock';
import { request } from './repository';
import { mealKey, validMealService, type MealService } from './planning';

export const MEAL_STORAGE_KEY = 'messwise.meals.v1';
function read(): MealService[] {
  let value: unknown;
  try { value = JSON.parse(localStorage.getItem(MEAL_STORAGE_KEY) ?? '[]'); }
  catch { throw new Error('Saved meal history could not be read. It has not been overwritten.'); }
  if (!Array.isArray(value) || value.some(row => validMealService(row)) || new Set(value.map(mealKey)).size !== value.length) throw new Error('Saved meal history is invalid. It has not been overwritten.');
  return value as MealService[];
}
export const localMealRepository = {
  async list(): Promise<MealService[]> { return read().sort((a, b) => b.date.localeCompare(a.date) || a.meal.localeCompare(b.meal)); },
  async save(service: MealService): Promise<MealService> {
    return withDeviceLock(async () => {
      const error = validMealService(service); if (error) throw new Error(error);
      const rows = read(), previous = rows.find(row => mealKey(row) === mealKey(service));
      if (previous ? previous.version !== service.version : service.version !== undefined) throw new Error('This meal changed or already exists. Reload history and edit its saved entry.');
      const now = new Date().toISOString();
      const saved = structuredClone({ ...service, version: crypto.randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now });
      try { localStorage.setItem(MEAL_STORAGE_KEY, JSON.stringify([...rows.filter(row => mealKey(row) !== mealKey(service)), saved])); }
      catch { throw new Error('The meal could not be saved. Browser storage may be full or blocked.'); }
      return saved;
    });
  },
  async remove(service: MealService): Promise<void> {
    return withDeviceLock(async () => {
      const rows = read(), previous = rows.find(row => mealKey(row) === mealKey(service));
      if (!previous || previous.version !== service.version) throw new Error('This meal changed. Reload history before removing it.');
      localStorage.setItem(MEAL_STORAGE_KEY, JSON.stringify(rows.filter(row => mealKey(row) !== mealKey(service))));
    });
  },
};
export type MealRepository = typeof localMealRepository;
const route = (service: MealService) => `/meal-services/${service.date}/${service.meal}`;
export const awsMealRepository: MealRepository = {
  list: async () => (await request<{ services: MealService[] }>('/meal-services')).services,
  save: async service => (await request<{ service: MealService }>(route(service), { method: 'PUT', body: JSON.stringify(service) })).service,
  remove: async service => { await request(`${route(service)}?version=${encodeURIComponent(service.version ?? '')}`, { method: 'DELETE' }); },
};

export function exportMeals(services: MealService[], sample: boolean) {
  const blob = new Blob([JSON.stringify({ application: 'MessWise meal history', source: sample ? 'Illustrative sample data, not field measurements' : 'Recorded meal services', exportedAt: new Date().toISOString(), services }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = sample ? 'messwise-sample-meals.json' : 'messwise-meals.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
