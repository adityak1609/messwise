import { afterEach, describe, expect, it, vi } from 'vitest';
import { attendanceHistory, cookingTarget, dishRate, evaluateAttendance, forecastAttendance, mealKey, validMealService, type MealService, type PlanningMeal } from './planning';
import { SAMPLE_MEAL_SERVICES } from './planningSample';
import { localMealRepository, MEAL_STORAGE_KEY } from './mealRepository';
import { DEMO_RECORDS } from './domain';

const service = (date: string, meal: PlanningMeal = 'lunch', attendance = 100, menu = 'Rice, Dal'): MealService => ({ date, meal, attendance, menu, dishes: [] });
afterEach(() => vi.unstubAllGlobals());

describe('meal attendance forecasts', () => {
  it('keeps breakfast, lunch and dinner counts separate', () => {
    const history = ['2026-09-24', '2026-10-01', '2026-10-08'].flatMap(date => [service(date, 'breakfast', 120), service(date, 'lunch', 850), service(date, 'dinner', 650)]);
    for (const [meal, expected] of [['breakfast', 120], ['lunch', 850], ['dinner', 650]] as const) {
      const result = forecastAttendance(history, '2026-10-15', meal, 'Rice, Dal')!;
      expect(result.expected).toBe(expected); expect(result.references.every(row => row.meal === meal)).toBe(true);
    }
  });
  it('weights weekdays, overlapping menus and recent records', () => {
    const history = [service('2026-10-08', 'lunch', 300, 'Rice, Dal'), service('2026-10-09', 'lunch', 100, 'Idli, Sambar'), service('2026-10-10', 'lunch', 100, 'Idli, Sambar')];
    const rice = forecastAttendance(history, '2026-10-15', 'lunch', 'Rice, Dal')!;
    const idli = forecastAttendance(history, '2026-10-15', 'lunch', 'Idli, Sambar')!;
    expect(rice.expected).toBeGreaterThan(idli.expected); expect(rice.expected).toBeGreaterThan(167);
    expect(rice.sameWeekdayCount).toBe(1); expect(rice.matchingMenuCount).toBe(1);
    const recent = [service('2026-05-01', 'lunch', 100), service('2026-05-08', 'lunch', 100), service('2026-10-08', 'lunch', 300)];
    expect(forecastAttendance(recent, '2026-10-15', 'lunch', 'Rice, Dal')!.expected).toBeGreaterThan(167);
  });
  it('requires three distinct earlier services and excludes target, future and old records', () => {
    const past = [service('2026-10-01'), service('2026-10-02'), service('2026-10-03')];
    expect(forecastAttendance([past[0], past[0], past[1]], '2026-10-15', 'lunch', '')).toBeNull();
    expect(forecastAttendance([...past.slice(0, 2), service('2026-10-15'), service('2026-10-16'), service('2026-01-01')], '2026-10-15', 'lunch', '')).toBeNull();
    expect(forecastAttendance([...past, service('2026-10-15', 'lunch', 10000), service('2026-10-16', 'lunch', 10000)], '2026-10-15', 'lunch', '')!.expected).toBe(100);
  });
  it('does not split daily totals and gives explicit meal logs precedence', () => {
    const daily = { ...DEMO_RECORDS[0], coverage: 'All meals', attendance: 1200 };
    expect(attendanceHistory([], [daily])).toEqual([]);
    const lunch = { ...daily, coverage: ' Lunch ', attendance: 400 };
    const dedicated = service(lunch.date, 'lunch', 420);
    expect(attendanceHistory([dedicated], [lunch])).toEqual([dedicated]);
  });
  it('reports walk-forward error without future-data leakage', () => {
    const history = Array.from({ length: 8 }, (_, i) => service(`2026-10-0${i + 1}`, 'lunch', 100));
    const result = evaluateAttendance(history, '2026-10-15', 'lunch');
    expect(result.count).toBe(5); expect(result.meanAbsoluteError).toBe(0); expect(result.baselineError).toBe(0);
    expect(evaluateAttendance([...history, service('2026-10-16', 'lunch', 9999)], '2026-10-15', 'lunch')).toEqual(result);
  });
});

describe('cooked food planning', () => {
  it('uses attendance-weighted issued quantities and excludes shortages, other meals and future data', () => {
    const dish = (preparedKg: number, unservedKg: number, ranOut = false) => ({ name: 'Rice', preparedKg, unservedKg, ranOut });
    const history = [
      { ...service('2026-10-01', 'lunch', 100), dishes: [dish(15, 5)] },
      { ...service('2026-10-02', 'lunch', 300), dishes: [dish(70, 10)] },
      { ...service('2026-10-03', 'lunch', 100), dishes: [dish(25, 5)] },
      { ...service('2026-10-04'), dishes: [dish(2, 0, true)] },
      { ...service('2026-10-05', 'breakfast'), dishes: [dish(1000, 0)] },
      { ...service('2026-10-16'), dishes: [dish(1000, 0)] },
    ];
    expect(dishRate(history, '2026-10-15', 'lunch', ' rice ')).toEqual({ count: 3, shortages: 1, gramsPerDiner: 180 });
    expect(dishRate(history.slice(0, 2), '2026-10-15', 'lunch', 'Rice').gramsPerDiner).toBeNull();
  });
  it('calculates a concrete cooked target with an editable buffer and upward rounding', () => {
    expect(cookingTarget(750, 100, 0)).toBe(75);
    expect(cookingTarget(750, 100, 10)).toBe(82.5);
    expect(cookingTarget(101, 123, 0)).toBe(12.5);
    for (const [diners, grams, buffer] of [[0, 100, 0], [1.5, 100, 0], [100, NaN, 0], [100, 0, 0], [100, 100, -1], [100, 100, 31]]) expect(cookingTarget(diners, grams, buffer)).toBeNull();
  });
});

describe('sample and persisted meal history', () => {
  it('provides four weeks of valid, separate sample records for all three meals', () => {
    expect(SAMPLE_MEAL_SERVICES).toHaveLength(84);
    expect(new Set(SAMPLE_MEAL_SERVICES.map(row => row.date)).size).toBe(28);
    expect(new Set(SAMPLE_MEAL_SERVICES.map(mealKey)).size).toBe(84);
    for (const meal of ['breakfast', 'lunch', 'dinner']) expect(SAMPLE_MEAL_SERVICES.filter(row => row.meal === meal)).toHaveLength(28);
    for (const row of SAMPLE_MEAL_SERVICES) expect(validMealService(row)).toBeNull();
  });
  it('persists separate meals without waste weights and rejects duplicate or stale writes', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
    const lunch = await localMealRepository.save(service('2026-10-08'));
    await localMealRepository.save(service('2026-10-08', 'breakfast', 70));
    expect(await localMealRepository.list()).toHaveLength(2);
    await expect(localMealRepository.save(service('2026-10-08'))).rejects.toThrow(/already exists/);
    const edited = await localMealRepository.save({ ...lunch, attendance: 110 });
    await expect(localMealRepository.save({ ...lunch, attendance: 120 })).rejects.toThrow(/changed/);
    await expect(localMealRepository.remove(lunch)).rejects.toThrow(/changed/);
    await localMealRepository.remove(edited);
    expect(await localMealRepository.list()).toHaveLength(1);
    values.set(MEAL_STORAGE_KEY, '{broken');
    await expect(localMealRepository.save(service('2026-10-09'))).rejects.toThrow(/not been overwritten/);
    expect(values.get(MEAL_STORAGE_KEY)).toBe('{broken');
  });
  it('rejects inconsistent preparation weights and invalid attendance', () => {
    expect(validMealService({ ...service('2026-10-08'), attendance: 0 })).toMatch(/Actual diners/);
    const dish = { name: 'Rice', preparedKg: 10, unservedKg: 12, ranOut: false };
    expect(validMealService({ ...service('2026-10-08'), dishes: [dish] })).toMatch(/Unserved/);
    expect(validMealService({ ...service('2026-10-08'), dishes: [{ ...dish, unservedKg: 1, ranOut: true }] })).toMatch(/ran out/);
  });
});

it('uses the same eligible earlier dates for both forecasts at the reporting boundary', () => {
  const date = (day:number) => new Date(Date.UTC(2026,0,1+day)).toISOString().slice(0,10);
  const rows = [0,1,2,40,41,42,43].map(day => ({date:date(day),meal:'lunch' as const,menu:'Rice',attendance:100,dishes:[]}));
  expect(evaluateAttendance(rows,date(220),'lunch')).toEqual({count:4,meanAbsoluteError:0,baselineError:0});
});
