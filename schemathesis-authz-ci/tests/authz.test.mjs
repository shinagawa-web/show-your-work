import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const base = process.env.BASE_URL;
const productId = '7f1d2c3b-4a59-4e6f-8a7b-1c2d3e4f5a6b';

async function login(username) {
  const res = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password: `${username}-password` }),
  });
  assert.equal(res.status, 200);
  return `Bearer ${(await res.json()).token}`;
}

function call(token, method, path, body) {
  return fetch(`${base}${path}`, {
    method,
    headers: { authorization: token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function createAliceOrder() {
  const res = await call(alice, 'POST', '/orders', { productId, quantity: 1 });
  assert.equal(res.status, 201);
  return res.json();
}

let alice;
let bob;

before(async () => {
  alice = await login('alice');
  bob = await login('bob');
});

test("bob cannot cancel alice's order", async () => {
  const order = await createAliceOrder();
  const res = await call(bob, 'POST', `/orders/${order.id}/cancel`);
  assert.ok([403, 404].includes(res.status), `bob got ${res.status}`);
  const after = await (await call(alice, 'GET', `/orders/${order.id}`)).json();
  assert.equal(after.status, order.status);
});

test("bob cannot refund alice's order", async () => {
  const order = await createAliceOrder();
  const res = await call(bob, 'POST', '/refunds', { orderId: order.id, amount: order.amount });
  assert.ok([403, 404].includes(res.status), `bob got ${res.status}`);
  const full = await call(alice, 'POST', '/refunds', { orderId: order.id, amount: order.amount });
  assert.equal(full.status, 201, 'alice could not refund the full amount, so a refund already exists');
});

test("bob's order list does not include alice's order", async () => {
  const order = await createAliceOrder();
  const res = await call(bob, 'GET', '/orders');
  assert.equal(res.status, 200);
  const ids = (await res.json()).map((o) => o.id);
  assert.ok(!ids.includes(order.id), "alice's order is in bob's list");
});

test("bob cannot read alice's order", async () => {
  const order = await createAliceOrder();
  const res = await call(bob, 'GET', `/orders/${order.id}`);
  assert.equal(res.status, 404, `bob got ${res.status}`);
});
