let adminProducts = [];
const money = n => new Intl.NumberFormat("vi-VN").format(n) + " ₫";

async function api(url, options = {}) {
  const r = await fetch(url, options);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Có lỗi xảy ra.");
  return data;
}

async function checkLogin() {
  try {
    await api("/api/admin/me");
    showDashboard();
    await Promise.all([loadProducts(), loadOrders(), loadPaymentSettings()]);
  } catch {
    document.getElementById("loginSection").classList.remove("hidden");
  }
}

function showDashboard() {
  document.getElementById("loginSection").classList.add("hidden");
  document.getElementById("dashboard").classList.remove("hidden");
}

async function loadPaymentSettings() {
  try {
    const data = await api("/api/admin/payment-settings");
    const f = document.getElementById("paymentSettingsForm");
    f.shopName.value = data.shopName || "SHOP VÕ PHỤC LT";
    f.bankCode.value = data.bankCode || "";
    f.bankAccount.value = data.bankAccount || "";
    f.bankName.value = data.bankName || "";
    document.getElementById("paymentSettingsStatus").textContent = data.updatedAt
      ? `Đã lưu: ${new Date(data.updatedAt).toLocaleString("vi-VN")}`
      : "Chưa có cấu hình.";
  } catch (err) {
    document.getElementById("paymentSettingsStatus").textContent = err.message;
  }
}

document.getElementById("paymentSettingsForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target;
  const body = {
    shopName: f.shopName.value.trim(),
    bankCode: f.bankCode.value.trim().toUpperCase(),
    bankAccount: f.bankAccount.value.trim(),
    bankName: f.bankName.value.trim()
  };
  try {
    const result = await api("/api/admin/payment-settings", {
      method: "PUT",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(body)
    });
    document.getElementById("paymentSettingsStatus").textContent = `Đã lưu: ${new Date(result.settings.updated_at).toLocaleString("vi-VN")}`;
    alert(result.message || "Đã lưu cấu hình QR.");
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("changePasswordForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target;
  const body = {
    currentPassword: f.currentPassword.value,
    newPassword: f.newPassword.value,
    confirmPassword: f.confirmPassword.value
  };

  if (body.newPassword !== body.confirmPassword) {
    alert("Mật khẩu mới nhập lại không khớp.");
    return;
  }

  try {
    const result = await api("/api/admin/change-password", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(body)
    });
    alert(result.message || "Đổi mật khẩu thành công.");
    f.reset();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  try {
    await api("/api/admin/login", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(data)
    });
    showDashboard();
    await Promise.all([loadProducts(), loadOrders(), loadPaymentSettings()]);
  } catch (err) { alert(err.message); }
});

async function logout() {
  await api("/api/admin/logout", { method: "POST" });
  location.reload();
}

async function loadProducts() {
  adminProducts = await api("/api/admin/products");
  document.getElementById("adminProducts").innerHTML = adminProducts.map(p => `
    <div class="admin-product">
      <img src="${p.image_url || ""}" alt="" onerror="this.style.display='none'">
      <div class="grow">
        <b>${esc(p.name)}</b>
        <div>${money(p.price)} • Kho: ${p.stock} • ${p.active ? "Đang bán" : "Ẩn"}</div>
        <small>Size: ${(p.sizes || []).join(", ")} | Màu: ${(p.colors || []).join(", ")}</small>
      </div>
      <button class="secondary" onclick="editProduct(${p.id})">Sửa</button>
      <button class="danger" onclick="deleteProduct(${p.id})">Xóa</button>
    </div>
  `).join("") || `<div class="empty">Chưa có sản phẩm.</div>`;
}

function editProduct(id) {
  const p = adminProducts.find(x => x.id === id);
  if (!p) return;
  const f = document.getElementById("productForm");
  f.id.value = p.id;
  f.name.value = p.name;
  f.price.value = p.price;
  f.stock.value = p.stock;
  f.image_url.value = p.image_url && !p.image_url.startsWith("/api/products/") ? p.image_url : "";
  const file = document.getElementById("productImageFile");
  const preview = document.getElementById("productImagePreview");
  if (file) file.value = "";
  if (preview) {
    if (p.image_url) { preview.src = p.image_url; preview.classList.remove("hidden"); }
    else { preview.src = ""; preview.classList.add("hidden"); }
  }
  const removeBtn = document.getElementById("removeProductImageBtn");
  if (removeBtn) removeBtn.classList.toggle("hidden", !(p.image_url && p.image_url.startsWith("/api/products/")));
  f.description.value = p.description || "";
  f.sizes.value = (p.sizes || []).join(",");
  f.colors.value = (p.colors || []).join(",");
  f.active.checked = p.active;
  window.scrollTo({top:0, behavior:"smooth"});
}

function resetForm() {
  const f = document.getElementById("productForm");
  f.reset();
  f.id.value = "";
  f.active.checked = true;
  const file = document.getElementById("productImageFile");
  const preview = document.getElementById("productImagePreview");
  if (file) file.value = "";
  if (preview) { preview.src = ""; preview.classList.add("hidden"); }
  const removeBtn = document.getElementById("removeProductImageBtn");
  if (removeBtn) removeBtn.classList.add("hidden");
}

document.getElementById("productForm").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target;
  const id = f.id.value;
  const body = {
    name: f.name.value.trim(),
    description: f.description.value,
    price: Number(f.price.value),
    stock: Number(f.stock.value),
    image_url: f.image_url.value.trim(),
    sizes: f.sizes.value.split(",").map(x => x.trim()).filter(Boolean),
    colors: f.colors.value.split(",").map(x => x.trim()).filter(Boolean),
    active: f.active.checked
  };
  try {
    const saved = await api(id ? `/api/admin/products/${id}` : "/api/admin/products", {
      method: id ? "PUT" : "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify(body)
    });

    const productId = id || saved.id;
    const file = document.getElementById("productImageFile").files[0];
    if (file) {
      const formData = new FormData();
      formData.append("image", file);
      await api(`/api/admin/products/${productId}/image`, { method: "POST", body: formData });
      document.getElementById("removeProductImageBtn").classList.remove("hidden");
    }

    alert(file ? "Đã lưu sản phẩm và tải ảnh lên." : "Đã lưu sản phẩm.");
    resetForm();
    await loadProducts();
  } catch (err) { alert(err.message); }
});

document.getElementById("removeProductImageBtn").addEventListener("click", async () => {
  const id = document.querySelector('#productForm input[name="id"]').value;
  if (!id) { alert("Hãy lưu sản phẩm trước khi xóa ảnh."); return; }
  if (!confirm("Xóa ảnh đã tải khỏi sản phẩm này?")) return;
  try {
    await api(`/api/admin/products/${id}/image`, { method: "DELETE" });
    const preview = document.getElementById("productImagePreview");
    preview.src = ""; preview.classList.add("hidden");
    document.getElementById("removeProductImageBtn").classList.add("hidden");
    document.getElementById("productImageFile").value = "";
    document.getElementById("productForm").image_url.value = "";
    await loadProducts();
    alert("Đã xóa ảnh.");
  } catch (err) { alert(err.message); }
});

document.getElementById("productImageFile").addEventListener("change", e => {
  const file = e.target.files[0];
  const preview = document.getElementById("productImagePreview");
  if (!file) { preview.src = ""; preview.classList.add("hidden"); return; }
  document.getElementById("removeProductImageBtn").classList.add("hidden");
  if (file.size > 2 * 1024 * 1024) {
    alert("Ảnh tối đa 2 MB.");
    e.target.value = "";
    preview.src = "";
    preview.classList.add("hidden");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => { preview.src = reader.result; preview.classList.remove("hidden"); };
  reader.readAsDataURL(file);
});

async function deleteProduct(id) {
  if (!confirm("Xóa sản phẩm này?")) return;
  try {
    await api(`/api/admin/products/${id}`, {method:"DELETE"});
    loadProducts();
  } catch (err) { alert(err.message); }
}

async function loadOrders() {
  try {
    const orders = await api("/api/admin/orders");
    document.getElementById("orders").innerHTML = orders.map(o => `
      <div class="order">
        <div class="order-head">
          <b>Mã đơn: ${esc(o.order_code || ("LT" + String(o.id).padStart(8, "0")))}</b>
          <span>${new Date(o.created_at).toLocaleString("vi-VN")}</span>
        </div>
        <div><b>${esc(o.customer_name)}</b> • ${esc(o.phone)}</div>
        <div>${esc(o.address)}</div>
        <div>Ghi chú: ${esc(o.note || "Không có")}</div>
        <div class="order-items">${(o.items || []).map(i => `${esc(i.name)} × ${i.quantity} (${esc(i.size)}/${esc(i.color)})`).join("<br>")}</div>
        <div class="order-bottom">
          <strong>${money(o.total)}</strong>
          <select onchange="changeOrderStatus(${o.id}, this.value)">
            ${["pending","paid","processing","shipping","completed","cancelled"].map(s => `<option value="${s}" ${o.status===s?"selected":""}>${s}</option>`).join("")}
          </select>
        </div>
      </div>
    `).join("") || `<div class="empty">Chưa có đơn hàng.</div>`;
  } catch (err) {
    document.getElementById("orders").innerHTML = `<p>${esc(err.message)}</p>`;
  }
}

async function changeOrderStatus(id, status) {
  try { await api(`/api/admin/orders/${id}`, {
    method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({status})
  }); } catch(err) { alert(err.message); }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
}

checkLogin();
