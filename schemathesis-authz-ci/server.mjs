import { randomUUID, randomBytes } from 'node:crypto';
import express from 'express';

const flaws = new Set((process.env.FLAWS || '').split(',').filter(Boolean));
const known = ['invoices-no-auth', 'get-order-no-owner', 'cancel-no-owner', 'refund-no-owner', 'list-all-orders', 'can-cancel'];
for (const flaw of flaws) {
  if (!known.includes(flaw)) {
    console.error(`unknown flaw: ${flaw}`);
    process.exit(2);
  }
}

const passwords = { alice: 'alice-password', bob: 'bob-password' };
const tokens = new Map();

const products = new Map([
  ['7f1d2c3b-4a59-4e6f-8a7b-1c2d3e4f5a6b', { id: '7f1d2c3b-4a59-4e6f-8a7b-1c2d3e4f5a6b', name: 'Mug', price: 1200 }],
  ['8e2f3a4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b', { id: '8e2f3a4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b', name: 'Tote bag', price: 2400 }],
]);
const orders = new Map();
const items = new Map();
const invoices = new Map();
const refunds = new Map();

function createOrder(owner, productId, quantity, status = 'pending') {
  const product = products.get(productId);
  const order = { id: randomUUID(), status, amount: product.price * quantity, created_at: new Date().toISOString(), owner };
  orders.set(order.id, order);
  const item = { id: randomUUID(), orderId: order.id, productId, quantity };
  items.set(item.id, item);
  const invoice = { id: randomUUID(), orderId: order.id, taxRate: 10 };
  invoices.set(invoice.id, invoice);
  return order;
}

createOrder('bob', '8e2f3a4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b', 1, 'paid');

function orderView(order, viewer) {
  const orderItems = [...items.values()].filter((i) => i.orderId === order.id).map(({ id, productId, quantity }) => ({ id, productId, quantity }));
  const view = { id: order.id, status: order.status, amount: order.amount, items: orderItems, created_at: order.created_at };
  if (flaws.has('can-cancel')) view.canCancel = viewer === order.owner;
  return view;
}

const error = (res, status, code, message) => res.status(status).json({ code, message });
const isPositiveInteger = (v) => Number.isSafeInteger(v) && v >= 1;

const methodNotAllowed = (allow) => (req, res) => {
  res.set('Allow', allow);
  error(res, 405, 'method_not_allowed', 'The method is not allowed on this path.');
};

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.on('finish', () => {
    const header = req.get('authorization');
    const match = /^Bearer (.+)$/.exec(header || '');
    const user = (match && tokens.get(match[1])) || (header ? 'invalid' : '-');
    console.log(`${req.method} ${req.originalUrl} user=${user} status=${res.statusCode} case=${req.get('x-schemathesis-testcaseid') || '-'}`);
  });
  next();
});

app.use(express.json());

const api = express.Router();
app.use('/v1', api);

api.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || passwords[username] !== password) return error(res, 401, 'invalid_login', 'Wrong username or password.');
  const token = randomBytes(16).toString('hex');
  tokens.set(token, username);
  res.json({ token });
});

function authenticate(req, res, next) {
  const match = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  const user = match && tokens.get(match[1]);
  if (!user) return error(res, 401, 'unauthorized', 'The bearer token is missing or invalid.');
  req.user = user;
  next();
}

api.get('/products/:id', (req, res) => {
  const product = products.get(req.params.id);
  if (!product) return error(res, 404, 'not_found', 'The product does not exist.');
  res.json(product);
});
api.all('/products/:id', methodNotAllowed('GET'));

if (flaws.has('invoices-no-auth')) {
  api.get('/invoices', (req, res) => {
    const orderId = req.query.orderId;
    if (typeof orderId !== 'string') return error(res, 400, 'invalid_request', 'orderId is required.');
    res.json([...invoices.values()].filter((i) => i.orderId === orderId));
  });
}

api.use(authenticate);

const ownedOrder = (req, allowOthers = false) => {
  const order = orders.get(req.params.id);
  if (!order) return null;
  if (order.owner !== req.user && !allowOthers) return null;
  return order;
};

api.post('/orders', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return error(res, 400, 'invalid_request', 'The body must be an object.');
  const { productId, quantity } = body;
  if (typeof productId !== 'string' || !isPositiveInteger(quantity) || quantity > 100) return error(res, 400, 'invalid_request', 'productId and quantity are required.');
  if (!products.has(productId)) return error(res, 422, 'unknown_product', 'The product does not exist.');
  res.status(201).json(orderView(createOrder(req.user, productId, quantity), req.user));
});

api.get('/orders', (req, res) => {
  const list = [...orders.values()].filter((o) => flaws.has('list-all-orders') || o.owner === req.user);
  res.json(list.map((o) => orderView(o, req.user)));
});

api.get('/orders/:id', (req, res) => {
  const order = ownedOrder(req, flaws.has('get-order-no-owner'));
  if (!order) return error(res, 404, 'not_found', 'The order does not exist.');
  res.json(orderView(order, req.user));
});

api.post('/orders/:id/cancel', (req, res) => {
  const order = ownedOrder(req, flaws.has('cancel-no-owner'));
  if (!order) return error(res, 404, 'not_found', 'The order does not exist.');
  if (order.status === 'cancelled') return error(res, 409, 'already_cancelled', 'The order is already cancelled.');
  order.status = 'cancelled';
  res.json(orderView(order, req.user));
});

api.get('/orders/:id/items/:itemId', (req, res) => {
  const order = ownedOrder(req);
  const item = items.get(req.params.itemId);
  if (!order || !item || item.orderId !== order.id) return error(res, 404, 'not_found', 'The item does not exist.');
  const { id, productId, quantity } = item;
  res.json({ id, productId, quantity });
});

api.post('/refunds', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return error(res, 400, 'invalid_request', 'The body must be an object.');
  const { orderId, amount } = body;
  if (typeof orderId !== 'string' || !Number.isInteger(amount) || amount < 1) return error(res, 400, 'invalid_request', 'orderId and amount are required.');
  const order = orders.get(orderId);
  if (!order || (order.owner !== req.user && !flaws.has('refund-no-owner'))) return error(res, 404, 'not_found', 'The order does not exist.');
  const refunded = [...refunds.values()].filter((r) => r.orderId === orderId).reduce((sum, r) => sum + r.amount, 0);
  if (refunded + amount > order.amount) return error(res, 409, 'over_refund', 'The amount exceeds what is left to refund.');
  const refund = { id: randomUUID(), orderId, amount };
  refunds.set(refund.id, refund);
  res.status(201).json(refund);
});

api.get('/invoices', (req, res) => {
  const orderId = req.query.orderId;
  if (typeof orderId !== 'string') return error(res, 400, 'invalid_request', 'orderId is required.');
  const order = orders.get(orderId);
  if (!order || order.owner !== req.user) return error(res, 404, 'not_found', 'The order does not exist.');
  res.json([...invoices.values()].filter((i) => i.orderId === orderId));
});

const allowed = {
  '/orders': 'GET, POST',
  '/orders/:id': 'GET',
  '/orders/:id/cancel': 'POST',
  '/orders/:id/items/:itemId': 'GET',
  '/refunds': 'POST',
  '/invoices': 'GET',
};
for (const [path, allow] of Object.entries(allowed)) api.all(path, methodNotAllowed(allow));

app.use((req, res) => error(res, 404, 'not_found', 'No such route.'));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  error(res, err.status && err.status < 500 ? err.status : 500, 'error', err.status && err.status < 500 ? 'The request is invalid.' : 'Internal error.');
});

const port = Number(process.env.PORT || 3000);
app.listen(port, '127.0.0.1', () => console.error(`listening on ${port}`));
