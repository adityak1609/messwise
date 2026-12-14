import snapshot from '../data/planning-sample.json';
import type { MealService, PlanningMeal } from './planning';

export const SAMPLE_MEAL_SERVICES = snapshot.services as MealService[];
export const SAMPLE_HISTORY_START = snapshot.startDate;
export const SAMPLE_HISTORY_END = snapshot.endDate;
export const SAMPLE_PLAN_DATE = '2026-10-15';
export function sampleMenu(date: string, meal: PlanningMeal): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return SAMPLE_MEAL_SERVICES.find(row => row.meal === meal && new Date(`${row.date}T00:00:00Z`).getUTCDay() === weekday)?.menu ?? '';
}
