const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcrypt');

const db = new Database(path.join(__dirname, 'lavenders.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    price REAL NOT NULL,
    category TEXT,
    image TEXT,
    sold INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    delivery_method TEXT NOT NULL,
    delivery_address TEXT,
    subtotal REAL NOT NULL,
    delivery_fee REAL NOT NULL,
    total REAL NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id),
    FOREIGN KEY (item_id) REFERENCES items(id)
  );

  CREATE TABLE IF NOT EXISTS item_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    filename TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (item_id) REFERENCES items(id)
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

try { db.exec('ALTER TABLE items ADD COLUMN original_price REAL'); } catch (e) {}
try { db.exec('ALTER TABLE items ADD COLUMN original_url TEXT'); } catch (e) {}

const defaultSettings = {
  admin_password: null,
  venmo: '',
  zelle: '',
  cashapp: '',
  shop_tagline: 'One-of-a-kind pieces, curated just for you',
};

for (const [key, value] of Object.entries(defaultSettings)) {
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(key, value);
}

module.exports = {
  getAllItems() {
    return db.prepare('SELECT * FROM items ORDER BY created_at DESC').all();
  },

  getAvailableItems() {
    return db.prepare('SELECT * FROM items WHERE sold = 0 ORDER BY created_at DESC').all();
  },

  getItemById(id) {
    const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id);
    if (item) {
      item.images = db.prepare('SELECT * FROM item_images WHERE item_id = ? ORDER BY sort_order').all(id);
    }
    return item;
  },

  createItem({ name, description, price, category, image, originalPrice, originalUrl }) {
    return db.prepare(
      'INSERT INTO items (name, description, price, category, image, original_price, original_url) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(name, description, price, category, image, originalPrice || null, originalUrl || null);
  },

  updateItem(id, { name, description, price, category, image, originalPrice, originalUrl }) {
    if (image) {
      return db.prepare(
        'UPDATE items SET name=?, description=?, price=?, category=?, image=?, original_price=?, original_url=? WHERE id=?'
      ).run(name, description, price, category, image, originalPrice || null, originalUrl || null, id);
    }
    return db.prepare(
      'UPDATE items SET name=?, description=?, price=?, category=?, original_price=?, original_url=? WHERE id=?'
    ).run(name, description, price, category, originalPrice || null, originalUrl || null, id);
  },

  getItemImages(id) {
    return db.prepare('SELECT * FROM item_images WHERE item_id = ? ORDER BY sort_order').all(id);
  },

  addItemImage(itemId, filename, sortOrder) {
    return db.prepare('INSERT INTO item_images (item_id, filename, sort_order) VALUES (?, ?, ?)').run(itemId, filename, sortOrder);
  },

  deleteItemImages(itemId) {
    const images = db.prepare('SELECT filename FROM item_images WHERE item_id = ?').all(itemId);
    db.prepare('DELETE FROM item_images WHERE item_id = ?').run(itemId);
    return images.map(i => i.filename);
  },

  deleteItem(id) {
    const images = db.prepare('SELECT filename FROM item_images WHERE item_id = ?').all(id);
    db.prepare('DELETE FROM item_images WHERE item_id = ?').run(id);
    db.prepare('DELETE FROM items WHERE id = ?').run(id);
    return images.map(i => i.filename);
  },

  markItemSold(id) {
    return db.prepare('UPDATE items SET sold = 1 WHERE id = ?').run(id);
  },

  createOrder({ customerName, customerPhone, deliveryMethod, deliveryAddress, subtotal, deliveryFee, total, itemIds }) {
    const insertOrder = db.prepare(
      'INSERT INTO orders (customer_name, customer_phone, delivery_method, delivery_address, subtotal, delivery_fee, total) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertOrderItem = db.prepare('INSERT INTO order_items (order_id, item_id) VALUES (?, ?)');
    const markSold = db.prepare('UPDATE items SET sold = 1 WHERE id = ?');

    const transaction = db.transaction(() => {
      const result = insertOrder.run(customerName, customerPhone, deliveryMethod, deliveryAddress || null, subtotal, deliveryFee, total);
      const orderId = result.lastInsertRowid;
      for (const itemId of itemIds) {
        insertOrderItem.run(orderId, itemId);
        markSold.run(itemId);
      }
      return orderId;
    });

    return transaction();
  },

  getOrderById(id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!order) return null;
    order.items = db.prepare(`
      SELECT items.* FROM items
      JOIN order_items ON items.id = order_items.item_id
      WHERE order_items.order_id = ?
    `).all(id);
    return order;
  },

  getAllOrders() {
    return db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  },

  updateOrderStatus(id, status) {
    return db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  },

  getSetting(key) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : null;
  },

  setSetting(key, value) {
    return db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value);
  },

  getAllSettings() {
    const rows = db.prepare('SELECT * FROM settings').all();
    const settings = {};
    for (const row of rows) {
      settings[row.key] = row.value;
    }
    return settings;
  },

  async setAdminPassword(plainPassword) {
    const hash = await bcrypt.hash(plainPassword, 10);
    this.setSetting('admin_password', hash);
  },

  async checkAdminPassword(plainPassword) {
    const hash = this.getSetting('admin_password');
    if (!hash) return false;
    return bcrypt.compare(plainPassword, hash);
  },
};
