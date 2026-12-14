import {menuBookError} from '../../backend/menu-book.mjs';
import { planError } from '../../backend/plan-schema.mjs';
import {withDeviceLock} from './deviceLock';
import {localMealRepository} from './mealRepository';
import { request } from './repository';
import { mealKey, type PlanningMeal } from './planning';
import type { Mode } from './presentation';

export const PLAN_KEY = 'messwise.plans.v1';
export type KitchenPlan = {
  date: string; meal: PlanningMeal; diners: number; forecast: number | null; median?: number | null; menu: string;
  buffer: number; reason: string; approvedBy: string;
  dishes: { name: string; grams: number; kg: number }[];
  version?: string; publishedAt?: string;
};
export { planError,menuBookError };
export const MENU_KEY = 'messwise.weekly-menu.v1';
export type MenuBook = {week:Record<string,string>;aliases:Record<string,string>;version?:string};
export const emptyBook: MenuBook = {week:{},aliases:{}};
export const weeklySlot = (date:string,meal:PlanningMeal) => new Date(date+'T12:00:00Z').getUTCDay()+':'+meal;
export async function saveMenuBook(mode: Mode, book: MenuBook) {
  const error = menuBookError(book);
  if (error) throw new Error(error);
  if (mode === 'aws') return (await request<{book:MenuBook}>('/kitchen-menu',{method:'PUT',body:JSON.stringify(book)})).book;
  if (mode !== 'local') throw new Error('Open your own workspace to save a weekly menu.');
  return withDeviceLock(async () => {
    const current = JSON.parse(localStorage.getItem(MENU_KEY) ?? 'null') as MenuBook | null;
    if (current?.version !== book.version) throw new Error('Weekly menus changed. Reload to edit the latest version.');
    const saved = {...book,version:crypto.randomUUID()};
    localStorage.setItem(MENU_KEY,JSON.stringify(saved)); return saved;
  });
}


export async function loadPlans(mode: Mode): Promise<{plans: KitchenPlan[]; kitchen: string | null; book:MenuBook}> {
  if (mode === 'aws') return request('/kitchen-plans');
  const plans = mode === 'demo' ? [] : JSON.parse(localStorage.getItem(PLAN_KEY) ?? '[]');
  if (!Array.isArray(plans) || plans.some(planError)) throw new Error('Could not read the saved kitchen plans.');
  const book = mode === 'demo' ? emptyBook : JSON.parse(localStorage.getItem(MENU_KEY) ?? 'null') ?? emptyBook;
  if (menuBookError(book)) throw new Error('Could not read weekly menus.');
  return {plans, kitchen: null,book};
}
export async function publishPlan(mode: Mode, plan: KitchenPlan): Promise<KitchenPlan> {
  const problem = planError(plan);
  if (problem) throw new Error(problem);
  if (mode === 'demo') throw new Error('Open your own workspace to publish.');
  if (mode === 'aws') return (await request<{plan: KitchenPlan}>(`/kitchen-plans/${plan.date}/${plan.meal}`, {method:'PUT', body:JSON.stringify(plan)})).plan;
  const save = async () => {
    const {plans} = await loadPlans(mode);
    const key = mealKey(plan);
    if ((await localMealRepository.list()).some(row => mealKey(row) === key)) throw new Error('This service is already closed.');
    if (plans.find(row => mealKey(row) === key)?.version !== plan.version) throw new Error('Another tab changed this plan. Reload before publishing.');
    const saved = {...plan, version:crypto.randomUUID(), publishedAt:new Date().toISOString()};
    localStorage.setItem(PLAN_KEY, JSON.stringify([...plans.filter(row => mealKey(row) !== key), saved]));
    return saved;
  };
  return withDeviceLock(save);
}
