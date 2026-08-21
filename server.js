require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const multer = require("multer");
const { Pool } = require("pg");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "CHANGE_ME_IN_PRODUCTION";

if (JWT_SECRET === "CHANGE_ME_IN_PRODUCTION") {
  console.warn("WARNING: Please set a strong JWT_SECRET in .env");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: false } : undefined
});

app.set("trust proxy", 1);
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Quá nhiều lần đăng nhập. Vui lòng thử lại sau 15 phút." }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      return cb(new Error("Chỉ cho phép JPG, PNG, WEBP, GIF."));
    }
    cb(null, true);
  }
});

async function query(text, params = []) {
  return pool.query(text, params);
}

async function initDb() {
  await query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name VARCHAR(200) NOT NULL,
      description TEXT DEFAULT '',
      price INTEGER NOT NULL CHECK (price >= 0),
      image_url TEXT DEFAULT '',
      image_data BYTEA,
      image_mime VARCHAR(100),
      sizes TEXT[] NOT NULL DEFAULT '{}',
      colors TEXT[] NOT NULL DEFAULT '{}',
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY,
      order_code VARCHAR(30) UNIQUE,
      customer_name VARCHAR(200) NOT NULL,
      phone VARCHAR(50) NOT NULL,
      address TEXT NOT NULL,
      note TEXT DEFAULT '',
      total INTEGER NOT NULL CHECK (total >= 0),
      payment_method VARCHAR(50) NOT NULL DEFAULT 'qr',
      status VARCHAR(50) NOT NULL DEFAULT 'pending',
      items JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
    CREATE INDEX IF NOT EXISTS idx_products_active ON products(active);

    CREATE TABLE IF NOT EXISTS payment_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name VARCHAR(200) NOT NULL DEFAULT 'SHOP VÕ PHỤC LT',
      bank_code VARCHAR(50) NOT NULL DEFAULT '',
      bank_account VARCHAR(100) NOT NULL DEFAULT '',
      bank_name VARCHAR(200) NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Migration cho database cũ.
  await query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS image_data BYTEA;`);
  await query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS image_mime VARCHAR(100);`);

  // Migration cho database cũ: thêm mã đơn để khách có thể tra cứu đơn hàng.
  await query(`
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_code VARCHAR(30);
  `);
  await query(`
    UPDATE orders
    SET order_code = 'LT' || LPAD(id::text, 8, '0')
    WHERE order_code IS NULL;
  `);
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_order_code ON orders(order_code);
  `);

  const paymentCount = await query("SELECT COUNT(*)::int AS count FROM payment_settings");
  if (paymentCount.rows[0].count === 0) {
    await query(
      `INSERT INTO payment_settings(id, shop_name, bank_code, bank_account, bank_name)
       VALUES(1, $1, $2, $3, $4)`,
      [
        process.env.SHOP_NAME || "SHOP VÕ PHỤC LT",
        process.env.BANK_CODE || "",
        process.env.BANK_ACCOUNT || "",
        process.env.BANK_NAME || ""
      ]
    );
  }

  const adminUser = process.env.ADMIN_USER || "admin";
  const adminPassword = process.env.ADMIN_PASSWORD || "admin123";
  const existing = await query("SELECT id FROM admins WHERE username = $1", [adminUser]);

  if (existing.rowCount === 0) {
    const hash = await bcrypt.hash(adminPassword, 12);
    await query(
      "INSERT INTO admins(username, password_hash) VALUES($1, $2)",
      [adminUser, hash]
    );
    console.log(`Created admin user: ${adminUser}`);
  }

  const count = await query("SELECT COUNT(*)::int AS count FROM products");
  if (count.rows[0].count === 0) {
    await query(`
      INSERT INTO products(name, description, price, image_url, sizes, colors, stock)
      VALUES
      ('Võ phục Taekwondo LT', 'Võ phục Taekwondo chất liệu bền, phù hợp tập luyện và thi đấu.', 350000, 'https://images.unsplash.com/photo-1555597673-b21d5c935865?auto=format&fit=crop&w=900&q=80', ARRAY['120','130','140','150','160','S','M','L','XL'], ARRAY['Trắng'], 100),
      ('Đai Taekwondo', 'Đai tập luyện nhiều cấp màu.', 90000, 'https://images.unsplash.com/photo-1594737625785-a6cbdabd333c?auto=format&fit=crop&w=900&q=80', ARRAY['S','M','L'], ARRAY['Trắng','Vàng','Xanh','Đỏ','Đen'], 100),
      ('Găng tay tập luyện', 'Găng tay bảo hộ dùng trong luyện tập.', 250000, 'https://images.unsplash.com/photo-1549719386-74dfcbf7dbed?auto=format&fit=crop&w=900&q=80', ARRAY['S','M','L','XL'], ARRAY['Đỏ','Xanh'], 50)
    `);
  }
}

function signAdmin(id, username) {
  return jwt.sign({ id, username, role: "admin" }, JWT_SECRET, { expiresIn: "7d" });
}

function auth(req, res, next) {
  const token = req.cookies.admin_token;
  if (!token) return res.status(401).json({ error: "Chưa đăng nhập admin." });
  try {
    req.admin = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Phiên đăng nhập hết hạn." });
  }
}

app.post("/api/admin/login", loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    const result = await query("SELECT * FROM admins WHERE username = $1", [username]);
    if (!result.rowCount) return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu." });

    const admin = result.rows[0];
    const ok = await bcrypt.compare(password || "", admin.password_hash);
    if (!ok) return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu." });

    const token = signAdmin(admin.id, admin.username);
    res.cookie("admin_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.json({ ok: true, username: admin.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Lỗi máy chủ." });
  }
});

app.post("/api/admin/logout", (_req, res) => {
  res.clearCookie("admin_token");
  res.json({ ok: true });
});

app.get("/api/admin/me", auth, (req, res) => {
  res.json({ ok: true, admin: req.admin });
});

// Đổi mật khẩu admin trực tiếp trong trang quản trị.
app.post("/api/admin/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới." });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ error: "Mật khẩu mới phải có ít nhất 8 ký tự." });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "Mật khẩu mới nhập lại không khớp." });
    }

    const result = await query(
      "SELECT id, password_hash FROM admins WHERE id = $1",
      [req.admin.id]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: "Không tìm thấy tài khoản admin." });
    }

    const admin = result.rows[0];
    const currentOk = await bcrypt.compare(currentPassword, admin.password_hash);

    if (!currentOk) {
      return res.status(401).json({ error: "Mật khẩu hiện tại không đúng." });
    }

    const samePassword = await bcrypt.compare(newPassword, admin.password_hash);
    if (samePassword) {
      return res.status(400).json({ error: "Mật khẩu mới phải khác mật khẩu hiện tại." });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await query(
      "UPDATE admins SET password_hash = $1 WHERE id = $2",
      [newHash, admin.id]
    );

    res.json({ ok: true, message: "Đổi mật khẩu thành công." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể đổi mật khẩu lúc này." });
  }
});

app.get("/api/products", async (_req, res) => {
  try {
    const result = await query(
      "SELECT id,name,description,price,CASE WHEN image_data IS NOT NULL THEN '/api/products/' || id || '/image' ELSE image_url END AS image_url,sizes,colors,stock,active FROM products WHERE active=true ORDER BY id DESC"
    );
    res.json(result.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không tải được sản phẩm." });
  }
});

app.get("/api/products/:id/image", async (req, res) => {
  try {
    const result = await query("SELECT image_data, image_mime FROM products WHERE id=$1 AND image_data IS NOT NULL", [Number(req.params.id)]);
    if (!result.rowCount) return res.status(404).end();
    res.set("Content-Type", result.rows[0].image_mime || "image/jpeg");
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.send(result.rows[0].image_data);
  } catch (e) {
    console.error(e);
    res.status(500).end();
  }
});

app.get("/api/admin/products", auth, async (_req, res) => {
  const result = await query("SELECT id,name,description,price,CASE WHEN image_data IS NOT NULL THEN '/api/products/' || id || '/image' ELSE image_url END AS image_url,sizes,colors,stock,active,created_at,updated_at FROM products ORDER BY id DESC");
  res.json(result.rows);
});

app.post("/api/admin/products", auth, async (req, res) => {
  try {
    const { name, description = "", price, image_url = "", sizes = [], colors = [], stock = 0, active = true } = req.body;
    if (!name || !Number.isFinite(Number(price))) {
      return res.status(400).json({ error: "Tên và giá sản phẩm là bắt buộc." });
    }
    const result = await query(
      `INSERT INTO products(name,description,price,image_url,sizes,colors,stock,active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [name, description, Number(price), image_url, sizes, colors, Number(stock), Boolean(active)]
    );
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không tạo được sản phẩm." });
  }
});

app.put("/api/admin/products/:id", auth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, description = "", price, image_url = "", sizes = [], colors = [], stock = 0, active = true } = req.body;
    const result = await query(
      `UPDATE products
       SET name=$1,description=$2,price=$3,image_url=$4,sizes=$5,colors=$6,stock=$7,active=$8,updated_at=NOW()
       WHERE id=$9 RETURNING *`,
      [name, description, Number(price), image_url, sizes, colors, Number(stock), Boolean(active), id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Không tìm thấy sản phẩm." });
    res.json(result.rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không cập nhật được sản phẩm." });
  }
});

app.delete("/api/admin/products/:id", auth, async (req, res) => {
  await query("DELETE FROM products WHERE id=$1", [Number(req.params.id)]);
  res.json({ ok: true });
});

// Upload ảnh sản phẩm từ máy tính. Ảnh được lưu trực tiếp trong PostgreSQL
// để không mất khi server restart/redeploy (miễn PostgreSQL là persistent).
app.post("/api/admin/products/:id/image", auth, upload.single("image"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID sản phẩm không hợp lệ." });
    if (!req.file) return res.status(400).json({ error: "Chưa chọn ảnh." });

    const result = await query(
      `UPDATE products SET image_data=$1, image_mime=$2, image_url='', updated_at=NOW() WHERE id=$3 RETURNING id`,
      [req.file.buffer, req.file.mimetype, id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Không tìm thấy sản phẩm." });
    res.json({ ok: true, url: `/api/products/${id}/image`, message: "Đã tải ảnh sản phẩm lên." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể tải ảnh lên." });
  }
});

app.delete("/api/admin/products/:id/image", auth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = await query(
      `UPDATE products SET image_data=NULL, image_mime=NULL, updated_at=NOW() WHERE id=$1 RETURNING id`,
      [id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Không tìm thấy sản phẩm." });
    res.json({ ok: true, message: "Đã xóa ảnh tải lên." });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể xóa ảnh." });
  }
});

app.post("/api/orders", async (req, res) => {
  try {
    const { customer_name, phone, address, note = "", items, payment_method = "qr" } = req.body;
    if (!customer_name || !phone || !address || !Array.isArray(items) || !items.length) {
      return res.status(400).json({ error: "Vui lòng nhập đủ thông tin đặt hàng." });
    }

    const ids = items.map(x => Number(x.product_id)).filter(Number.isInteger);
    const products = await query("SELECT * FROM products WHERE id = ANY($1::int[]) AND active=true", [ids]);
    const map = new Map(products.rows.map(p => [p.id, p]));

    let total = 0;
    const normalized = [];

    for (const item of items) {
      const p = map.get(Number(item.product_id));
      const qty = Math.max(1, Number(item.quantity || 1));
      if (!p) return res.status(400).json({ error: "Có sản phẩm không còn bán." });
      if (p.stock < qty) return res.status(400).json({ error: `${p.name} chỉ còn ${p.stock} sản phẩm.` });

      total += p.price * qty;
      normalized.push({
        product_id: p.id,
        name: p.name,
        price: p.price,
        quantity: qty,
        size: item.size || "",
        color: item.color || ""
      });
    }

    const orderCode = `LT${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const result = await query(
      `INSERT INTO orders(order_code,customer_name,phone,address,note,total,payment_method,status,items)
       VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8::jsonb)
       RETURNING id,order_code,created_at`,
      [orderCode, customer_name, phone, address, note, total, payment_method, JSON.stringify(normalized)]
    );

    for (const item of normalized) {
      await query("UPDATE products SET stock = stock - $1, updated_at=NOW() WHERE id=$2", [item.quantity, item.product_id]);
    }

    res.json({ ok: true, order_id: result.rows[0].id, order_code: orderCode, total });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể tạo đơn hàng." });
  }
});

// Khách tra cứu đơn hàng bằng mã đơn + số điện thoại.
app.get("/api/orders/lookup", async (req, res) => {
  try {
    const orderCode = String(req.query.order_code || "").trim().toUpperCase();
    const phone = String(req.query.phone || "").replace(/\s+/g, "").trim();
    if (!orderCode || !phone) {
      return res.status(400).json({ error: "Vui lòng nhập mã đơn hàng và số điện thoại." });
    }

    const result = await query(
      `SELECT id, order_code, customer_name, phone, address, note, total, payment_method, status, items, created_at, updated_at
       FROM orders WHERE order_code=$1 AND regexp_replace(phone, '\\s+', '', 'g')=$2 LIMIT 1`,
      [orderCode, phone]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: "Không tìm thấy đơn hàng. Kiểm tra lại mã đơn và số điện thoại." });
    }

    res.json({ ok: true, order: result.rows[0] });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể tra cứu đơn hàng lúc này." });
  }
});

app.get("/api/admin/orders", auth, async (_req, res) => {
  const result = await query("SELECT * FROM orders ORDER BY created_at DESC");
  res.json(result.rows);
});

app.patch("/api/admin/orders/:id", auth, async (req, res) => {
  const allowed = ["pending", "paid", "processing", "shipping", "completed", "cancelled"];
  const status = String(req.body.status || "");
  if (!allowed.includes(status)) return res.status(400).json({ error: "Trạng thái không hợp lệ." });
  const result = await query(
    "UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *",
    [status, Number(req.params.id)]
  );
  if (!result.rowCount) return res.status(404).json({ error: "Không tìm thấy đơn." });
  res.json(result.rows[0]);
});

app.get("/api/config", async (_req, res) => {
  try {
    const result = await query("SELECT shop_name, bank_code, bank_account, bank_name FROM payment_settings WHERE id=1");
    const row = result.rows[0] || {};
    res.json({
      shopName: row.shop_name || process.env.SHOP_NAME || "SHOP VÕ PHỤC LT",
      bankCode: row.bank_code || "",
      bankAccount: row.bank_account || "",
      bankName: row.bank_name || ""
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không tải được cấu hình thanh toán." });
  }
});

app.get("/api/admin/payment-settings", auth, async (_req, res) => {
  try {
    const result = await query("SELECT shop_name, bank_code, bank_account, bank_name, updated_at FROM payment_settings WHERE id=1");
    const row = result.rows[0] || {};
    res.json({
      shopName: row.shop_name || "SHOP VÕ PHỤC LT",
      bankCode: row.bank_code || "",
      bankAccount: row.bank_account || "",
      bankName: row.bank_name || "",
      updatedAt: row.updated_at || null
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không tải được cấu hình QR." });
  }
});

app.put("/api/admin/payment-settings", auth, async (req, res) => {
  try {
    const shopName = String(req.body.shopName || "SHOP VÕ PHỤC LT").trim();
    const bankCode = String(req.body.bankCode || "").trim().toUpperCase();
    const bankAccount = String(req.body.bankAccount || "").trim();
    const bankName = String(req.body.bankName || "").trim();

    if (!shopName) return res.status(400).json({ error: "Tên shop không được để trống." });
    if (!bankCode || !bankAccount || !bankName) {
      return res.status(400).json({ error: "Vui lòng nhập đầy đủ mã ngân hàng, số tài khoản và tên chủ tài khoản." });
    }
    if (!/^[A-Z0-9._-]{2,50}$/.test(bankCode)) {
      return res.status(400).json({ error: "Mã ngân hàng không hợp lệ. Ví dụ: MB, VCB, BIDV, ACB." });
    }
    if (!/^[0-9]{4,30}$/.test(bankAccount)) {
      return res.status(400).json({ error: "Số tài khoản chỉ được chứa 4-30 chữ số." });
    }

    const result = await query(
      `INSERT INTO payment_settings(id, shop_name, bank_code, bank_account, bank_name, updated_at)
       VALUES(1,$1,$2,$3,$4,NOW())
       ON CONFLICT (id) DO UPDATE SET
         shop_name=EXCLUDED.shop_name,
         bank_code=EXCLUDED.bank_code,
         bank_account=EXCLUDED.bank_account,
         bank_name=EXCLUDED.bank_name,
         updated_at=NOW()
       RETURNING shop_name, bank_code, bank_account, bank_name, updated_at`,
      [shopName, bankCode, bankAccount, bankName]
    );

    res.json({ ok: true, message: "Đã lưu cấu hình QR thanh toán.", settings: result.rows[0] });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không thể lưu cấu hình QR lúc này." });
  }
});

app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`SHOP VÕ PHỤC LT running on port ${PORT}`));
  })
  .catch(err => {
    console.error("Database initialization failed:", err);
    process.exit(1);
  });
