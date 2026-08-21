let products = [];
let cart = [];
let config = {};

const money = n => new Intl.NumberFormat("vi-VN").format(n) + " ₫";

async function loadConfig() {
  config = await fetch("/api/config").then(r => r.json());
}

async function loadProducts() {
  const r = await fetch("/api/products");
  products = await r.json();
  renderProducts();
}

function renderProducts() {
  const q = (document.getElementById("search")?.value || "").toLowerCase();
  const list = products.filter(p => p.name.toLowerCase().includes(q));
  const grid = document.getElementById("productGrid");
  if (!list.length) {
    grid.innerHTML = `<div class="empty">Không tìm thấy sản phẩm.</div>`;
    return;
  }

  grid.innerHTML = list.map(p => `
    <article class="product">
      <div class="product-img">
        ${p.image_url ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" onerror="this.style.display='none'">` : `<span>LT</span>`}
      </div>
      <div class="product-body">
        <h3>${escapeHtml(p.name)}</h3>
        <p>${escapeHtml(p.description || "")}</p>
        <div class="price">${money(p.price)}</div>
        <div class="options">
          <label>Size
            <select id="size-${p.id}">${(p.sizes || []).map(s => `<option>${escapeHtml(s)}</option>`).join("")}</select>
          </label>
          <label>Màu
            <select id="color-${p.id}">${(p.colors || []).map(c => `<option>${escapeHtml(c)}</option>`).join("")}</select>
          </label>
        </div>
        <button class="primary full" ${p.stock <= 0 ? "disabled" : ""} onclick="addToCart(${p.id})">
          ${p.stock > 0 ? "Thêm vào giỏ" : "Hết hàng"}
        </button>
      </div>
    </article>
  `).join("");
}

function addToCart(id) {
  const p = products.find(x => x.id === id);
  if (!p) return;
  const size = document.getElementById(`size-${id}`)?.value || "";
  const color = document.getElementById(`color-${id}`)?.value || "";
  const key = `${id}|${size}|${color}`;
  const existing = cart.find(x => x.key === key);
  if (existing) existing.quantity++;
  else cart.push({ key, product_id: id, name: p.name, price: p.price, image_url: p.image_url, size, color, quantity: 1 });
  updateCartCount();
  openCart();
}

function updateCartCount() {
  document.getElementById("cartCount").textContent = cart.reduce((s, x) => s + x.quantity, 0);
}

function cartTotal() {
  return cart.reduce((s, x) => s + x.price * x.quantity, 0);
}

function renderCart() {
  const box = document.getElementById("cartItems");
  if (!cart.length) {
    box.innerHTML = `<div class="empty">Giỏ hàng đang trống.</div>`;
  } else {
    box.innerHTML = cart.map((x, i) => `
      <div class="cart-item">
        <div>
          <b>${escapeHtml(x.name)}</b>
          <small>Size: ${escapeHtml(x.size)} • Màu: ${escapeHtml(x.color)}</small>
        </div>
        <div class="qty">
          <button onclick="changeQty(${i},-1)">−</button>
          <span>${x.quantity}</span>
          <button onclick="changeQty(${i},1)">+</button>
        </div>
        <strong>${money(x.price * x.quantity)}</strong>
        <button class="remove" onclick="removeCart(${i})">Xóa</button>
      </div>
    `).join("");
  }
  document.getElementById("cartTotal").textContent = money(cartTotal());
}

function changeQty(i, delta) {
  cart[i].quantity += delta;
  if (cart[i].quantity <= 0) cart.splice(i, 1);
  updateCartCount();
  renderCart();
}

function removeCart(i) {
  cart.splice(i, 1);
  updateCartCount();
  renderCart();
}

function openCart() {
  renderCart();
  document.getElementById("cartModal").classList.remove("hidden");
}
function closeCart() { document.getElementById("cartModal").classList.add("hidden"); }
function openCheckout() {
  if (!cart.length) return alert("Giỏ hàng đang trống.");
  closeCart();
  document.getElementById("checkoutModal").classList.remove("hidden");
}
function closeCheckout() { document.getElementById("checkoutModal").classList.add("hidden"); }
function closeSuccess() { document.getElementById("successModal").classList.add("hidden"); }

document.getElementById("checkoutForm").addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  data.items = cart.map(x => ({
    product_id: x.product_id,
    quantity: x.quantity,
    size: x.size,
    color: x.color
  }));
  data.payment_method = "qr";

  const r = await fetch("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await r.json();
  if (!r.ok) return alert(result.error || "Không thể tạo đơn.");

  closeCheckout();
  document.getElementById("successCode").textContent = result.order_code;
  document.getElementById("successTotal").textContent = money(result.total);

  const qr = makeVietQr(result.total, result.order_code);
  document.getElementById("successQR").innerHTML = qr
    ? `<img class="qr-img" src="${qr}" alt="QR thanh toán">`
    : `<div class="qr-missing">Chưa cấu hình tài khoản ngân hàng trong .env</div>`;

  cart = [];
  updateCartCount();
  await loadProducts();
  document.getElementById("successModal").classList.remove("hidden");
});

function makeVietQr(amount, orderCode) {
  if (!config.bankCode || !config.bankAccount) return "";
  const addInfo = encodeURIComponent(`Thanh toan ${orderCode}`);
  return `https://img.vietqr.io/image/${encodeURIComponent(config.bankCode)}-${encodeURIComponent(config.bankAccount)}-compact2.png?amount=${amount}&addInfo=${addInfo}&accountName=${encodeURIComponent(config.bankName || "")}`;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[c]));
}

Promise.all([loadConfig(), loadProducts()]);


const statusText = {
  pending: "Chờ xác nhận",
  paid: "Đã thanh toán",
  processing: "Đang xử lý",
  shipping: "Đang giao hàng",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy"
};

function renderLookupOrder(order) {
  const result = document.getElementById("lookupResult");
  const items = Array.isArray(order.items) ? order.items : [];
  result.innerHTML = `
    <div class="lookup-head">
      <div><span class="muted">Mã đơn</span><strong>${escapeHtml(order.order_code || ("LT" + String(order.id).padStart(8, "0")))}</strong></div>
      <span class="status-badge status-${escapeHtml(order.status)}">${escapeHtml(statusText[order.status] || order.status)}</span>
    </div>
    <div class="lookup-info">
      <div><b>Khách hàng:</b> ${escapeHtml(order.customer_name)}</div>
      <div><b>Số điện thoại:</b> ${escapeHtml(order.phone)}</div>
      <div><b>Ngày đặt:</b> ${new Date(order.created_at).toLocaleString("vi-VN")}</div>
      <div><b>Địa chỉ:</b> ${escapeHtml(order.address)}</div>
    </div>
    <div class="lookup-items">
      ${items.map(i => `<div class="lookup-item"><span>${escapeHtml(i.name)} • ${escapeHtml(i.size || "")}/${escapeHtml(i.color || "")} × ${i.quantity}</span><strong>${money(Number(i.price || 0) * Number(i.quantity || 0))}</strong></div>`).join("")}
    </div>
    <div class="lookup-total"><span>Tổng tiền</span><strong>${money(order.total)}</strong></div>
    ${order.note ? `<p class="muted"><b>Ghi chú:</b> ${escapeHtml(order.note)}</p>` : ""}
  `;
  result.classList.remove("hidden");
}

document.getElementById("lookupForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target;
  const result = document.getElementById("lookupResult");
  result.classList.remove("hidden");
  result.innerHTML = `<div class="lookup-loading">Đang tra cứu...</div>`;
  const params = new URLSearchParams({
    order_code: form.order_code.value.trim().toUpperCase(),
    phone: form.phone.value.trim()
  });
  try {
    const r = await fetch(`/api/orders/lookup?${params.toString()}`);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Không thể tra cứu đơn hàng.");
    renderLookupOrder(data.order);
  } catch (err) {
    result.innerHTML = `<div class="lookup-error">${escapeHtml(err.message)}</div>`;
  }
});
