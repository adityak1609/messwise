const validCount = value => Number.isSafeInteger(value) && value >= 1 && value <= 1000000;
export function planError(plan) {
  if (!plan || typeof plan !== 'object') return 'Enter a kitchen plan.';
  const { date, meal, diners, forecast, menu, dishes, buffer, reason, approvedBy } = plan;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || !['breakfast','lunch','dinner'].includes(meal)) return 'Choose a service date and meal.';
  if (!validCount(diners) || !(forecast === null || validCount(forecast))) return 'Enter a positive whole number of diners.';
  if (plan.median != null && (!Number.isFinite(plan.median) || plan.median < 1 || plan.median > 1000000)) return 'Invalid attendance baseline.';
  if (typeof menu !== 'string' || !menu.trim() || menu.length > 1000 || !Array.isArray(dishes) || dishes.length > 12) return 'Enter a menu and up to 12 cooking targets.';
  if (!Number.isFinite(buffer) || buffer < 0 || buffer > 30) return 'Use a buffer between 0 and 30%.';
  if (typeof reason !== 'string' || reason.length > 200 || typeof approvedBy !== 'string' || !approvedBy.trim() || approvedBy.length > 100) return 'Enter the planner’s name and a short handoff note.';
  const names = new Set();
  for (const dish of dishes) {
    if (!dish || typeof dish.name !== 'string' || !dish.name.trim() || dish.name.length > 100 || names.has(dish.name.trim().toLowerCase())) return 'Give each dish a unique name.';
    names.add(dish.name.trim().toLowerCase());
    if (!Number.isFinite(dish.grams) || dish.grams <= 0 || dish.grams > 10000 || dish.kg !== Math.ceil((diners * dish.grams / 1000 * (1 + buffer / 100) - 1e-9) * 10) / 10 || dish.kg <= 0) return 'Enter a cooked portion for each dish.';
  }
  return null;
}
