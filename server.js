const express = require('express');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;

const storage = multer.diskStorage({
  destination: path.join(__dirname, 'uploads'),
  filename(req, file, cb) {
    const ext = path.extname(file.originalname);
    cb(null, Date.now() + '-' + Math.round(Math.random() * 1e6) + ext);
  },
});
const upload = multer({
  storage,
  fileFilter(req, file, cb) {
    const allowed = /jpeg|jpg|png|gif|webp/;
    cb(null, allowed.test(path.extname(file.originalname).toLowerCase()));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'lavenders-secret-key-change-in-production',
  resave: false,
  saveUninitialized: true,
  cookie: { maxAge: 24 * 60 * 60 * 1000 },
}));

app.use((req, res, next) => {
  if (!req.session.cart) req.session.cart = [];
  res.locals.cartCount = req.session.cart.length;
  res.locals.settings = db.getAllSettings();
  next();
});

function requireAdmin(req, res, next) {
  if (req.session.isAdmin) return next();
  res.redirect('/admin/login');
}

// ─── Customer Routes ───

app.get('/', (req, res) => {
  const items = db.getAllItems();
  const categories = [...new Set(items.map(i => i.category).filter(Boolean))];
  res.render('shop', { items, categories, page: 'shop' });
});

app.get('/item/:id', (req, res) => {
  const item = db.getItemById(parseInt(req.params.id));
  if (!item) return res.status(404).render('404', { page: '404' });
  res.render('item', { item, page: 'item' });
});

app.post('/cart/add', (req, res) => {
  const itemId = parseInt(req.body.itemId);
  const item = db.getItemById(itemId);
  if (!item || item.sold) {
    return res.redirect('/?error=Item+not+available');
  }
  if (!req.session.cart.includes(itemId)) {
    req.session.cart.push(itemId);
  }
  res.redirect(req.get('Referer') || '/');
});

app.post('/cart/remove', (req, res) => {
  const itemId = parseInt(req.body.itemId);
  req.session.cart = req.session.cart.filter(id => id !== itemId);
  res.redirect('/cart');
});

app.get('/cart', (req, res) => {
  const items = req.session.cart
    .map(id => db.getItemById(id))
    .filter(item => item && !item.sold);
  req.session.cart = items.map(i => i.id);
  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const freeDelivery = items.length >= 3;
  res.render('cart', { items, subtotal, freeDelivery, page: 'cart' });
});

app.get('/checkout', (req, res) => {
  const items = req.session.cart
    .map(id => db.getItemById(id))
    .filter(item => item && !item.sold);
  if (items.length === 0) return res.redirect('/cart');
  req.session.cart = items.map(i => i.id);
  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const freeDelivery = items.length >= 3;
  res.render('checkout', { items, subtotal, freeDelivery, page: 'checkout' });
});

app.post('/checkout', (req, res) => {
  const { customerName, customerPhone, deliveryMethod, deliveryAddress } = req.body;
  const items = req.session.cart
    .map(id => db.getItemById(id))
    .filter(item => item && !item.sold);
  if (items.length === 0) return res.redirect('/cart');

  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const freeDelivery = items.length >= 3;
  let deliveryFee = 0;
  if (deliveryMethod === 'delivery' && !freeDelivery) deliveryFee = 5;
  const total = subtotal + deliveryFee;

  const orderId = db.createOrder({
    customerName,
    customerPhone,
    deliveryMethod,
    deliveryAddress: deliveryMethod === 'delivery' ? deliveryAddress : null,
    subtotal,
    deliveryFee,
    total,
    itemIds: items.map(i => i.id),
  });

  req.session.cart = [];
  res.redirect('/order/' + orderId);
});

app.get('/order/:id', (req, res) => {
  const order = db.getOrderById(parseInt(req.params.id));
  if (!order) return res.status(404).render('404', { page: '404' });
  res.render('confirmation', { order, page: 'confirmation' });
});

// ─── Admin Routes ───

app.get('/admin/login', (req, res) => {
  const hasPassword = !!db.getSetting('admin_password');
  res.render('admin/login', { hasPassword, error: null, page: 'admin' });
});

app.post('/admin/login', async (req, res) => {
  const { password } = req.body;
  const hasPassword = !!db.getSetting('admin_password');

  if (!hasPassword) {
    await db.setAdminPassword(password);
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }

  const valid = await db.checkAdminPassword(password);
  if (valid) {
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }
  res.render('admin/login', { hasPassword: true, error: 'Wrong password', page: 'admin' });
});

app.get('/admin/logout', (req, res) => {
  req.session.isAdmin = false;
  res.redirect('/');
});

app.get('/admin', requireAdmin, (req, res) => {
  const items = db.getAllItems();
  const orders = db.getAllOrders();
  const stats = {
    totalItems: items.length,
    availableItems: items.filter(i => !i.sold).length,
    soldItems: items.filter(i => i.sold).length,
    totalOrders: orders.length,
    pendingOrders: orders.filter(o => o.status === 'pending').length,
  };
  res.render('admin/dashboard', { items, orders, stats, page: 'admin' });
});

app.get('/admin/items/new', requireAdmin, (req, res) => {
  res.render('admin/item-form', { item: null, page: 'admin' });
});

app.post('/admin/items', requireAdmin, upload.array('images', 10), (req, res) => {
  const { name, description, price, category, original_price, original_url } = req.body;
  const files = req.files || [];
  const coverImage = files.length > 0 ? files[0].filename : null;
  const result = db.createItem({
    name,
    description,
    price: parseFloat(price),
    category,
    image: coverImage,
    originalPrice: original_price ? parseFloat(original_price) : null,
    originalUrl: original_url || null,
  });
  const itemId = result.lastInsertRowid;
  files.forEach((file, i) => {
    db.addItemImage(itemId, file.filename, i);
  });
  res.redirect('/admin');
});

app.get('/admin/items/:id/edit', requireAdmin, (req, res) => {
  const item = db.getItemById(parseInt(req.params.id));
  if (!item) return res.redirect('/admin');
  res.render('admin/item-form', { item, page: 'admin' });
});

app.post('/admin/items/:id', requireAdmin, upload.array('images', 10), (req, res) => {
  const { name, description, price, category, original_price, original_url } = req.body;
  const files = req.files || [];
  const id = parseInt(req.params.id);
  const extra = {
    originalPrice: original_price ? parseFloat(original_price) : null,
    originalUrl: original_url || null,
  };

  if (files.length > 0) {
    const oldFilenames = db.deleteItemImages(id);
    oldFilenames.forEach(f => {
      const p = path.join(__dirname, 'uploads', f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    });
    files.forEach((file, i) => {
      db.addItemImage(id, file.filename, i);
    });
    db.updateItem(id, {
      name,
      description,
      price: parseFloat(price),
      category,
      image: files[0].filename,
      ...extra,
    });
  } else {
    db.updateItem(id, {
      name,
      description,
      price: parseFloat(price),
      category,
      image: null,
      ...extra,
    });
  }
  res.redirect('/admin');
});

app.post('/admin/items/:id/delete', requireAdmin, (req, res) => {
  const id = parseInt(req.params.id);
  const item = db.getItemById(id);
  if (item && item.image) {
    const imgPath = path.join(__dirname, 'uploads', item.image);
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
  }
  const oldFilenames = db.deleteItem(id);
  oldFilenames.forEach(f => {
    const p = path.join(__dirname, 'uploads', f);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  });
  res.redirect('/admin');
});

app.get('/admin/orders/:id', requireAdmin, (req, res) => {
  const order = db.getOrderById(parseInt(req.params.id));
  if (!order) return res.redirect('/admin');
  res.render('admin/order', { order, page: 'admin' });
});

app.post('/admin/orders/:id/status', requireAdmin, (req, res) => {
  db.updateOrderStatus(parseInt(req.params.id), req.body.status);
  res.redirect('/admin/orders/' + req.params.id);
});

app.post('/admin/settings', requireAdmin, (req, res) => {
  const { venmo, zelle, cashapp, shop_tagline } = req.body;
  if (venmo !== undefined) db.setSetting('venmo', venmo);
  if (zelle !== undefined) db.setSetting('zelle', zelle);
  if (cashapp !== undefined) db.setSetting('cashapp', cashapp);
  if (shop_tagline !== undefined) db.setSetting('shop_tagline', shop_tagline);
  res.redirect('/admin');
});

app.use((req, res) => {
  res.status(404).render('404', { page: '404' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`✿ Lavender's is running at http://localhost:${PORT}`);
  if (!db.getSetting('admin_password')) {
    console.log('→ Visit http://localhost:' + PORT + '/admin/login to set your admin password');
  }
});
