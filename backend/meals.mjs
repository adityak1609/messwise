import { randomUUID } from 'node:crypto';
import { TransactWriteCommand, QueryCommand, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { menuBookError } from './menu-book.mjs';
import { planError } from './plan-schema.mjs';
import { ValidationError, validateId } from './validation.mjs';

const fail = message => { throw new ValidationError(message); };
export function validateMealService(input, date, meal) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Provide a meal service object.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date || !['breakfast', 'lunch', 'dinner'].includes(meal)) fail('Choose a real date and breakfast, lunch, or dinner.');
  if (input.date !== date || input.meal !== meal) fail('The date and meal must match the URL.');
  if (typeof input.menu !== 'string' || !input.menu.trim() || input.menu.length > 1000) fail('Enter the served menu, under 1,000 characters.');
  if (!Number.isSafeInteger(input.attendance) || input.attendance < 1 || input.attendance > 1000000) fail('Actual diners must be a whole number from 1 to 1,000,000.');
  if (!Array.isArray(input.dishes) || input.dishes.length > 12) fail('Record at most 12 prepared dishes.');
  const names = new Set();
  const dishes = input.dishes.map(dish => {
    if (!dish || typeof dish !== 'object' || typeof dish.name !== 'string' || !dish.name.trim() || dish.name.length > 100) fail('Each prepared dish needs a name under 100 characters.');
    const name = dish.name.trim().replace(/\s+/g, ' '), normalized = name.toLowerCase();
    if (names.has(normalized)) fail('Record each prepared dish once.'); names.add(normalized);
    if (typeof dish.preparedKg !== 'number' || !Number.isFinite(dish.preparedKg) || dish.preparedKg <= 0 || dish.preparedKg > 100000) fail('Prepared cooked weight must be greater than zero and at most 100,000 kg.');
    if (typeof dish.unservedKg !== 'number' || !Number.isFinite(dish.unservedKg) || dish.unservedKg < 0 || dish.unservedKg > dish.preparedKg) fail('Unserved weight must be between zero and the prepared weight.');
    if (typeof dish.ranOut !== 'boolean' || (dish.ranOut && dish.unservedKg > 0)) fail('A dish that ran out cannot also have unserved leftovers.');
    return { name, preparedKg: dish.preparedKg, unservedKg: dish.unservedKg, ranOut: dish.ranOut };
  });
  if (input.version !== undefined) validateId(input.version);
  return { date, meal, menu: input.menu.trim(), attendance: input.attendance, dishes };
}

export function createMealHandler({ db, table }) {
  return async function mealHandler(event, { userId, response, body }) {
    const claims = event.requestContext.authorizer.jwt.claims;
    const rawGroups = claims['cognito:groups'] ?? '';
    const groups = (Array.isArray(rawGroups) ? rawGroups : String(rawGroups).split(/[\s,\[\]"]+/)).filter(group => /^kitchen-[A-Za-z0-9_-]{1,60}$/.test(group));
    if (groups.length > 1) return response(409, {message:'Ask your administrator to select one kitchen for your account.'});
    const pk = groups.length ? 'KITCHEN#' + groups[0] : 'USER#' + userId;
    if (event.routeKey === 'PUT /kitchen-menu') {
      const input = body(event), error = menuBookError(input);
      if (error) fail(error);
      if (input.version !== undefined) validateId(input.version);
      const book = {week:input.week,aliases:input.aliases,version:randomUUID()};
      await db.send(new PutCommand({TableName:table,Item:{pk,sk:'PLAN#menu',book,version:book.version},
        ConditionExpression:input.version ? '#v = :v' : 'attribute_not_exists(pk)',
        ...(input.version ? {ExpressionAttributeNames:{'#v':'version'},ExpressionAttributeValues:{':v':input.version}} : {})}));
      return response(200,{book});
    }
    const planning = event.routeKey.includes('/kitchen-plans');
    if (event.routeKey === 'GET /meal-services' || event.routeKey === 'GET /kitchen-plans') {
      const services = []; let cursor, book;
      do {
        const page = await db.send(new QueryCommand({ TableName: table, KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)', ExpressionAttributeValues: { ':pk': pk, ':prefix': planning ? 'PLAN#' : 'MEAL#' }, ExclusiveStartKey: cursor, ConsistentRead: true }));
        for (const item of page.Items ?? []) {
          if (planning && item.book) book = item.book;
          else services.push(planning ? item.plan : item.service);
        } cursor = page.LastEvaluatedKey;
      } while (cursor);
      if (planning) return response(200, {plans: services, book:book ?? {week:{},aliases:{}}, kitchen: groups[0]?.slice(8) ?? null});
      return response(200, { services: services.sort((a, b) => b.date.localeCompare(a.date) || a.meal.localeCompare(b.meal)) });
    }
    const { date, meal } = event.pathParameters ?? {};
    // Validate the route for deletion as well as saving.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !Number.isFinite(Date.parse(date + 'T00:00:00Z')) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date || !['breakfast', 'lunch', 'dinner'].includes(meal)) fail('Choose a real date and meal.');
    if (planning) {
      const input = body(event);
      const error = planError(input);
      if (error || input.date !== date || input.meal !== meal) fail(error || 'Plan must match the service date and meal.');
      if (input.version !== undefined) validateId(input.version);
      const { diners, forecast, menu, buffer, reason, approvedBy } = input;
      const plan = {date, meal, diners, forecast, median:input.median ?? null, menu, buffer, reason, approvedBy, dishes:input.dishes.map(({name, grams, kg}) => ({name, grams, kg})), publishedAt:new Date().toISOString(), version:randomUUID()};
      await db.send(new TransactWriteCommand({TransactItems:[
        {ConditionCheck:{TableName:table,Key:{pk,sk:'MEAL#'+date+'#'+meal},ConditionExpression:'attribute_not_exists(pk)'}},
        {Put:{TableName:table, Item:{pk, sk:'PLAN#'+date+'#'+meal, plan, version:plan.version, publishedBy:userId},
        ConditionExpression:input.version ? '#v = :v' : 'attribute_not_exists(pk)',
        ...(input.version ? {ExpressionAttributeNames:{'#v':'version'}, ExpressionAttributeValues:{':v':input.version}} : {})}}]}));
      return response(200, {plan});
    }
    const key = { pk, sk: `MEAL#${date}#${meal}` };
    if (event.routeKey === 'DELETE /meal-services/{date}/{meal}') {
      const version = validateId(event.queryStringParameters?.version);
      await db.send(new DeleteCommand({ TableName: table, Key: key, ConditionExpression: '#v = :v', ExpressionAttributeNames: { '#v': 'version' }, ExpressionAttributeValues: { ':v': version } }));
      return response(204);
    }
    const input = body(event), service = validateMealService(input, date, meal), now = new Date().toISOString(), version = randomUUID();
    const saved = { ...service, version, updatedAt: now };
    // The composite key enforces one log per user/date/meal. Client versions prevent stale overwrites.
    await db.send(new PutCommand({ TableName: table, Item: { ...key, version, service: saved },
      ConditionExpression: input.version ? '#v = :v' : 'attribute_not_exists(pk)',
      ...(input.version ? { ExpressionAttributeNames: { '#v': 'version' }, ExpressionAttributeValues: { ':v': input.version } } : {}),
    }));
    return response(200, { service: saved });
  };
}
