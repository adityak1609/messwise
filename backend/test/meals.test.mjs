import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../index.mjs';
import { validateMealService } from '../meals.mjs';
const user = 'f9796623-12d0-4ae4-838a-16e119df681b';
const version = '504c1d4e-62b0-498e-9ad7-369932b08676';
const meal = { date: '2026-10-08', meal: 'lunch', menu: 'Rice, Dal', attendance: 400, dishes: [] };
const event = (route, extra = {}) => ({ routeKey: route, requestContext: { authorizer: { jwt: { claims: { sub: user } } } }, pathParameters: { date: meal.date, meal: meal.meal }, ...extra });
const make = send => createHandler({ db: { send }, s3: {}, table: 'records', bucket: 'photos' });

test('meal routes require authentication', async () => {
  const handler = make(() => { throw new Error('Must not access storage'); });
  for (const route of ['GET /meal-services', 'PUT /meal-services/{date}/{meal}', 'DELETE /meal-services/{date}/{meal}']) assert.equal((await handler({ routeKey: route })).statusCode, 401);
});
test('meal list pagination remains within the authenticated user and meal prefix', async () => {
  const calls = []; const handler = make(async command => { calls.push(command.input); return calls.length === 1 ? { Items: [{ service: meal }], LastEvaluatedKey: { pk: 'USER#' + user, sk: 'next' } } : { Items: [] }; });
  const result = await handler(event('GET /meal-services'));
  assert.equal(result.statusCode, 200); assert.equal(JSON.parse(result.body).services.length, 1);
  assert.equal(calls.length, 2); assert.equal(calls[0].ExpressionAttributeValues[':pk'], 'USER#' + user); assert.equal(calls[0].ExpressionAttributeValues[':prefix'], 'MEAL#');
  assert.equal(calls[1].ExclusiveStartKey.sk, 'next');
});
test('each meal has its own owner/date/meal key and client cannot assign ownership', async () => {
  const calls = []; const handler = make(async command => { calls.push(command.input); return {}; });
  for (const name of ['breakfast', 'lunch', 'dinner']) {
    const result = await handler(event('PUT /meal-services/{date}/{meal}', { pathParameters: { date: meal.date, meal: name }, body: JSON.stringify({ ...meal, meal: name, userId: 'another-user' }) }));
    assert.equal(result.statusCode, 200); assert.ok(JSON.parse(result.body).service.version);
  }
  assert.equal(new Set(calls.map(call => call.Item.sk)).size, 3);
  for (const call of calls) { assert.equal(call.Item.pk, 'USER#' + user); assert.equal(call.ConditionExpression, 'attribute_not_exists(pk)'); assert.equal(call.Item.service.userId, undefined); }
});
test('stale edits and deletion use the expected version and conflicts remain visible', async () => {
  const calls = []; const handler = make(async command => { calls.push(command.input); return {}; });
  const result = await handler(event('PUT /meal-services/{date}/{meal}', { body: JSON.stringify({ ...meal, version }) }));
  assert.equal(result.statusCode, 200); assert.equal(calls[0].ExpressionAttributeValues[':v'], version);
  const deleted = await handler(event('DELETE /meal-services/{date}/{meal}', { queryStringParameters: { version } }));
  assert.equal(deleted.statusCode, 204); assert.equal(calls[1].ExpressionAttributeValues[':v'], version);
  const conflict = make(async () => { throw Object.assign(new Error('stale'), { name: 'ConditionalCheckFailedException' }); });
  assert.equal((await conflict(event('PUT /meal-services/{date}/{meal}', { body: JSON.stringify(meal) }))).statusCode, 409);
  assert.equal((await handler(event('DELETE /meal-services/{date}/{meal}'))).statusCode, 400);
});
test('meal validation rejects mismatched dates, impossible quantities and duplicate dishes', () => {
  assert.equal(validateMealService(meal, meal.date, meal.meal).attendance, 400);
  for (const attendance of [0, -1, 1.5, '400', NaN]) assert.throws(() => validateMealService({ ...meal, attendance }, meal.date, meal.meal));
  assert.throws(() => validateMealService(meal, '2026-02-30', 'lunch'));
  assert.throws(() => validateMealService(meal, meal.date, 'breakfast'));
  const dish = { name: 'Rice', preparedKg: 50, unservedKg: 10, ranOut: false };
  assert.throws(() => validateMealService({ ...meal, dishes: [dish, { ...dish, name: ' rice ' }] }, meal.date, meal.meal));
  for (const changes of [{ preparedKg: -1 }, { unservedKg: 60 }, { ranOut: true }]) assert.throws(() => validateMealService({ ...meal, dishes: [{ ...dish, ...changes }] }, meal.date, meal.meal));
});

test('named staff share only their kitchen plans and closing a service prevents further publication',async () => {
  const items = new Map();
  const handler = make(async command => {
    const input = command.input;
    if (input.TransactItems) {
      const [check,write] = input.TransactItems;
      const {pk,sk} = check.ConditionCheck.Key;
      assert.equal(check.ConditionCheck.ConditionExpression,'attribute_not_exists(pk)');
      if (items.has(pk+sk)) throw Object.assign(new Error('Closed'),{name:'TransactionCanceledException'});
      items.set(pk+write.Put.Item.sk,write.Put.Item);
    } else if (input.Item) items.set(input.Item.pk+input.Item.sk,input.Item);
    else return {Items:[...items.values()].filter(i => i.pk === input.ExpressionAttributeValues[':pk'] && i.sk.startsWith(input.ExpressionAttributeValues[':prefix']))};
    return {};
  });
  const call = (sub,group,route,payload) => handler(event(route,{requestContext:{authorizer:{jwt:{claims:{sub,'cognito:groups':group}}}},body:JSON.stringify(payload)}));
  const plan = {...meal,diners:100,forecast:98,median:99,buffer:0,approvedBy:'Lunch lead',reason:'',menu:'Rice',dishes:[{name:'Rice',grams:100,kg:10}],kitchen:'other'};
  assert.equal((await call('a','[kitchen-east]','PUT /kitchen-plans/{date}/{meal}',plan)).statusCode,200);
  const opened = JSON.parse((await call('b',['kitchen-east'],'GET /kitchen-plans')).body);
  assert.equal(opened.kitchen,'east');assert.equal(opened.plans[0].dishes[0].kg,10);
  assert.deepEqual(JSON.parse((await call('c','kitchen-west','GET /kitchen-plans')).body).plans,[]);
  assert.equal((await call('b','kitchen-east','PUT /meal-services/{date}/{meal}',meal)).statusCode,200);
  assert.equal((await call('a','kitchen-east','PUT /kitchen-plans/{date}/{meal}',plan)).statusCode,409);
  assert.equal((await call('a','[kitchen-east kitchen-west]','GET /kitchen-plans')).statusCode,409);
});
