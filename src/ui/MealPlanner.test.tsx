// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1:5173"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MealPlanner } from './MealPlanner';
import { localMealRepository, MEAL_STORAGE_KEY } from '../lib/mealRepository';

beforeEach(() => {
  sessionStorage.clear();
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value),removeItem:(key:string)=>values.delete(key) });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('shows separate sample forecasts and all four weeks without writing sample data to real storage', async () => {
  render(<MealPlanner mode="demo" records={[]} onStart={() => {}} />);
  await screen.findByRole('heading', { name: 'Sample meal history' });
  const counts = [];
  for (const meal of ['breakfast','lunch','dinner']) {
    fireEvent.change(screen.getByLabelText('Meal to prepare'),{target:{value:meal}});
    counts.push((screen.getByLabelText('Planned '+meal+' diners') as HTMLInputElement).value);
  }
  expect(new Set(counts).size).toBe(3);
  fireEvent.click(screen.getByText('Meal history (84)'));
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(85);
  expect(localStorage.getItem(MEAL_STORAGE_KEY)).toBeNull();
});
it('supports manual attendance and cooked targets without fabricating forecasts', async () => {
  render(<MealPlanner mode="local" records={[]} onStart={() => {}} />);
  await screen.findByRole('heading', { name: 'Recorded meal history' });
  fireEvent.change(screen.getByLabelText('Planned lunch menu'), { target: { value: 'Rice' } });
  fireEvent.change(screen.getByLabelText(/Planned lunch diners/), { target: { value: '120' } });
  fireEvent.change(screen.getByLabelText('Cooked grams per diner for Rice'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText(/Kitchen buffer \(%\)/), { target: { value: '10' } });
  expect(screen.getByText('13.2 kg cooked')).toBeTruthy();
  expect(screen.getByText('An estimate appears after three earlier services.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Meal to prepare'), { target: { value: 'breakfast' } });
  expect(screen.queryByText('13.2 kg cooked')).toBeNull();
});
it('records attendance without a waste measurement and reloads the saved service', async () => {
  const mounted = render(<MealPlanner mode="local" records={[]} onStart={() => {}} />);
  await screen.findByRole('heading', { name: 'Recorded meal history' });
  fireEvent.click(screen.getByRole('button', { name: 'Record actual meal' }));
  fireEvent.change(screen.getByLabelText('Service date'), { target: { value: '2026-10-08' } });
  fireEvent.change(screen.getByLabelText('Service meal'), { target: { value: 'breakfast' } });
  fireEvent.change(screen.getByLabelText(/Actual diners/), { target: { value: '410' } });
  fireEvent.change(screen.getByLabelText('Served menu'), { target: { value: 'Idli, Sambar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save actual meal' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [saved] = await localMealRepository.list();
  expect(saved.meal).toBe('breakfast'); expect(saved.attendance).toBe(410); expect(saved.dishes).toEqual([]); expect('wasteKg' in saved).toBe(false);
  mounted.unmount(); render(<MealPlanner mode="local" records={[]} onStart={() => {}} />);
  expect(await screen.findByText('410')).toBeTruthy();
});

it('publishes a plan, opens it after a reload, and closes the same service with measured quantities',async () => {
  const mount = () => render(<MealPlanner mode="local" initial={{date:'2026-12-07',meal:'lunch'}} records={[]} onStart={()=>{}}/>);
  const page=mount();
  fireEvent.change(await screen.findByLabelText('Planned lunch menu'),{target:{value:'Rice'}});
  fireEvent.change(screen.getByLabelText('Planned lunch diners'),{target:{value:'120'}});
  fireEvent.change(screen.getByLabelText('Cooked grams per diner for Rice'),{target:{value:'100'}});
  fireEvent.change(screen.getByLabelText('Approved by'),{target:{value:'Kitchen lead'}});
  fireEvent.click(screen.getByRole('button',{name:'Publish plan'}));
  await screen.findByText('Published'); page.unmount(); mount();
  expect(await screen.findByText('12 kg cooked')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Record actual meal'}));
  expect((screen.getByLabelText('Dish 1 name') as HTMLInputElement).value).toBe('Rice');
  fireEvent.change(screen.getByLabelText(/Actual diners/),{target:{value:'117'}});
  fireEvent.change(screen.getByLabelText('Dish 1 prepared kg'),{target:{value:'12'}});
  fireEvent.change(screen.getByLabelText('Dish 1 unserved kg'),{target:{value:'1'}});
  fireEvent.click(screen.getByRole('button',{name:'Save actual meal'}));
  expect(await screen.findByText('117 diners served')).toBeTruthy();
  expect(screen.getByText('Rice · 0.9 kg unserved per 100 diners')).toBeTruthy();
});

it('can hand off a menu and headcount without weighing every dish',async () => {
  render(<MealPlanner mode="local" records={[]} onStart={()=>{}}/>);
  fireEvent.change(await screen.findByLabelText('Planned lunch menu'),{target:{value:'Rice, Dal'}});
  fireEvent.change(screen.getByLabelText('Planned lunch diners'),{target:{value:'80'}});
  fireEvent.change(screen.getByLabelText('Approved by'),{target:{value:'Kitchen lead'}});
  fireEvent.click(screen.getByRole('button',{name:'Publish plan'}));
  await screen.findByText('Published');
  expect(screen.getByText('Rice, Dal')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Record actual meal'}));
  fireEvent.change(screen.getByLabelText(/Actual diners/),{target:{value:'76'}});
  fireEvent.click(screen.getByRole('button',{name:'Save actual meal'}));
  expect(await screen.findByText('76 diners served')).toBeTruthy();
});
