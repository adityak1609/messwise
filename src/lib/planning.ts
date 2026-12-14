import { isValidDate, type WasteRecord } from './domain';

export const PLANNING_MEALS = ['breakfast', 'lunch', 'dinner'] as const;
export type PlanningMeal = typeof PLANNING_MEALS[number];
export type PreparedDish = { name: string; preparedKg: number; unservedKg: number; ranOut: boolean };
export type MealService = {
  date: string; meal: PlanningMeal; menu: string; attendance: number; dishes: PreparedDish[];
  version?: string; createdAt?: string; updatedAt?: string;
};
export const mealKey = (meal: Pick<MealService, 'date' | 'meal'>) => `${meal.date}:${meal.meal}`;
export const normalizeDish = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function validMealService(value: unknown): string | null {
  if (!object(value) || !isValidDate(value.date) || !PLANNING_MEALS.includes(value.meal as PlanningMeal)) return 'Choose a real date and breakfast, lunch, or dinner.';
  if (typeof value.menu !== 'string' || !value.menu.trim() || value.menu.length > 1000) return 'Enter the served menu, under 1,000 characters.';
  if (!Number.isSafeInteger(value.attendance) || (value.attendance as number) < 1 || (value.attendance as number) > 1000000) return 'Actual diners must be a whole number from 1 to 1,000,000.';
  if (!Array.isArray(value.dishes) || value.dishes.length > 12) return 'Record at most 12 prepared dishes.';
  const names = new Set<string>();
  for (const dish of value.dishes) {
    if (!object(dish) || typeof dish.name !== 'string' || !dish.name.trim() || dish.name.length > 100) return 'Each prepared dish needs a name under 100 characters.';
    const name = normalizeDish(dish.name);
    if (names.has(name)) return 'Record each prepared dish once.';
    names.add(name);
    if (typeof dish.preparedKg !== 'number' || !Number.isFinite(dish.preparedKg) || dish.preparedKg <= 0 || dish.preparedKg > 100000) return 'Prepared cooked weight must be greater than zero and at most 100,000 kg.';
    if (typeof dish.unservedKg !== 'number' || !Number.isFinite(dish.unservedKg) || dish.unservedKg < 0 || dish.unservedKg > dish.preparedKg) return 'Unserved weight must be between zero and the prepared weight.';
    if (typeof dish.ranOut !== 'boolean' || (dish.ranOut && dish.unservedKg > 0)) return 'A dish that ran out cannot also have unserved leftovers.';
  }
  if (value.version !== undefined && (typeof value.version !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.version))) return 'The saved meal version is invalid.';
  for (const key of ['createdAt', 'updatedAt']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || !Number.isFinite(Date.parse(value[key])))) return 'The saved meal timestamp is invalid.';
  }
  return null;
}

/** Only explicitly single-meal daily counts are usable. Dedicated meal logs take precedence. */
export function attendanceHistory(services: MealService[], records: WasteRecord[]): MealService[] {
  const history = new Map<string, MealService>();
  for (const record of records) {
    const meal = record.coverage.trim().toLowerCase() as PlanningMeal;
    if (!PLANNING_MEALS.includes(meal) || !Number.isSafeInteger(record.attendance) || !record.attendance || record.attendance < 1) continue;
    const service = { date: record.date, meal, menu: record.menu[meal], attendance: record.attendance, dishes: [] };
    history.set(mealKey(service), service);
  }
  for (const service of services) history.set(mealKey(service), service);
  return [...history.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const ageDays = (date: string, previous: string) => (Date.parse(date) - Date.parse(previous)) / 86400000;
const menuNames = (menu: string) => new Set(menu.split(/[,;\n]/).map(normalizeDish).filter(Boolean));
export function menuSimilarity(a: string, b: string): number {
  const x = menuNames(a), y = menuNames(b);
  if (!x.size || !y.size) return 0;
  const shared = [...x].filter(name => y.has(name)).length;
  return shared / new Set([...x, ...y]).size;
}
export type AttendanceForecast = {
  expected: number; minimumObserved: number; maximumObserved: number;
  references: MealService[]; sameWeekdayCount: number; matchingMenuCount: number;
};

/** Transparent weighted historical baseline, not a calibrated confidence interval. */
export function forecastAttendance(history: MealService[], date: string, meal: PlanningMeal, menu: string): AttendanceForecast | null {
  if (!isValidDate(date)) return null;
  const candidates = history.filter(row => row.meal === meal && row.date < date && ageDays(date, row.date) <= 180 && Number.isSafeInteger(row.attendance) && row.attendance > 0);
  // At most one attendance observation per date/meal, including imported histories.
  const unique = [...new Map(candidates.map(row => [mealKey(row), row])).values()];
  if (unique.length < 3) return null;
  const weighted = unique.map(row => {
    const sameDay = weekday(row.date) === weekday(date);
    const similarity = menuSimilarity(row.menu, menu);
    const weight = (1 + (sameDay ? 2 : 0) + 3 * similarity) / (1 + ageDays(date, row.date) / 28);
    return { row, weight, sameDay, similarity };
  }).sort((a, b) => b.weight - a.weight || b.row.date.localeCompare(a.row.date)).slice(0, 12);
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
  return {
    expected: Math.round(weighted.reduce((sum, item) => sum + item.row.attendance * item.weight, 0) / totalWeight),
    minimumObserved: Math.min(...weighted.map(item => item.row.attendance)),
    maximumObserved: Math.max(...weighted.map(item => item.row.attendance)),
    references: weighted.map(item => item.row),
    sameWeekdayCount: weighted.filter(item => item.sameDay).length,
    matchingMenuCount: weighted.filter(item => item.similarity >= 0.5).length,
  };
}

export function recentMedian(history: MealService[], date: string, meal: PlanningMeal) {
  const eligible = history.filter(row => row.meal === meal && row.date < date && ageDays(date,row.date) <= 180 && Number.isSafeInteger(row.attendance) && row.attendance > 0);
  const counts = [...new Map(eligible.map(row => [mealKey(row),row])).values()]
    .sort((a,b) => a.date.localeCompare(b.date)).slice(-12).map(row => row.attendance).sort((a,b) => a-b);
  if (!counts.length) return null;
  const mid = Math.floor(counts.length/2);
  return counts.length % 2 ? counts[mid] : (counts[mid-1]+counts[mid])/2;
}

/** Walk-forward errors use only observations strictly earlier than each held-out meal. */
export function evaluateAttendance(history: MealService[], before: string, meal: PlanningMeal) {
  const actuals = [...new Map(history.filter(row => row.meal === meal && row.date < before && ageDays(before, row.date) <= 180).map(row => [mealKey(row), row])).values()].sort((a, b) => a.date.localeCompare(b.date));
  const errors: number[] = [], baselineErrors: number[] = [];
  for (const actual of actuals.slice(-30)) {
    const forecast = forecastAttendance(history, actual.date, meal, actual.menu);
    if (!forecast) continue;
    const median = recentMedian(history,actual.date,meal);
    if (median === null) continue;
    errors.push(Math.abs(forecast.expected - actual.attendance));
    baselineErrors.push(Math.abs(median - actual.attendance));
  }
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return { count: errors.length, meanAbsoluteError: errors.length >= 3 ? average(errors) : null, baselineError: errors.length >= 3 ? average(baselineErrors) : null };
}

export function dishRate(history: MealService[], date: string, meal: PlanningMeal, name: string) {
  const rows = history.filter(row => row.meal === meal && row.date < date && ageDays(date, row.date) <= 180 && row.attendance > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
  const observations: { diners: number; issuedKg: number }[] = [];
  const dates = new Set<string>(); let shortages = 0;
  for (const row of rows) {
    if (dates.has(row.date)) continue;
    dates.add(row.date);
    const dish = row.dishes.find(item => normalizeDish(item.name) === normalizeDish(name));
    if (!dish) continue;
    if (dish.ranOut) { shortages++; continue; }
    if (observations.length < 12) observations.push({ diners: row.attendance, issuedKg: dish.preparedKg - dish.unservedKg });
  }
  const diners = observations.reduce((sum, row) => sum + row.diners, 0);
  return { count: observations.length, shortages, gramsPerDiner: observations.length >= 3 && diners > 0 ? observations.reduce((sum, row) => sum + row.issuedKg, 0) * 1000 / diners : null };
}

export function cookingTarget(diners: number, gramsPerDiner: number, bufferPercent: number): number | null {
  if (!Number.isSafeInteger(diners) || diners < 1 || diners > 1000000 || !Number.isFinite(gramsPerDiner) || gramsPerDiner <= 0 || gramsPerDiner > 10000 || !Number.isFinite(bufferPercent) || bufferPercent < 0 || bufferPercent > 30) return null;
  // Round upward to a practical 0.1 kg target; grams refer to cooked food, not raw ingredients.
  return Math.ceil((diners * gramsPerDiner / 1000 * (1 + bufferPercent / 100) - 1e-9) * 10) / 10;
}
