# SHOP VÕ PHỤC LT

Website bán võ phục online, dùng **Times New Roman** toàn bộ.

## Tính năng

- Khách hàng truy cập từ mọi nơi qua Internet.
- Giỏ hàng, chọn size/màu, nhập thông tin giao hàng.
- Đơn hàng lưu trong PostgreSQL, không phụ thuộc RAM của server.
- Admin đăng nhập tại `/admin.html`.
- Admin thêm/sửa/xóa/ẩn sản phẩm, thay ảnh bằng URL.
- Admin quản lý tồn kho và trạng thái đơn hàng.
- QR thanh toán VietQR theo số tiền và mã đơn.
- Có thể chạy bằng Docker.
- Không dùng dữ liệu đơn hàng trong file JSON nên restart server không làm mất đơn.

## 1. Chạy trên máy Windows

Cài Node.js 20+ và PostgreSQL.

PowerShell:

```powershell
cd "D:\VSC\shop LT"
npm.cmd install
```

Tạo file `.env` từ `.env.example`, sau đó điền:

- DATABASE_URL
- PGSSL nếu cần
- JWT_SECRET
- ADMIN_USER
- ADMIN_PASSWORD
- BANK_CODE
- BANK_ACCOUNT
- BANK_NAME

Chạy:

```powershell
npm.cmd start
```

Mở:

`http://localhost:3000`

Admin:

`http://localhost:3000/admin.html`

## 2. Đưa lên Internet để khách order mọi nơi

Khuyến nghị dùng một dịch vụ có PostgreSQL managed hoặc máy chủ VPS/Docker.

### Cách ổn định

- App Node.js chạy trên VPS/Docker hoặc dịch vụ web có uptime phù hợp.
- PostgreSQL dùng database managed.
- Ảnh sản phẩm nên dùng Cloudinary/S3/CDN hoặc URL ảnh HTTPS.
- Không lưu đơn hàng trong file local.
- Không dùng SQLite/file JSON cho dữ liệu quan trọng.

### Biến môi trường production

```env
NODE_ENV=production
DATABASE_URL=...
PGSSL=true
JWT_SECRET=chuoi-rat-dai-va-ngau-nhien
ADMIN_USER=admin
ADMIN_PASSWORD=mat-khau-manh
BANK_CODE=MB
BANK_ACCOUNT=0123456789
BANK_NAME=NGUYEN VAN A
PORT=3000
```

## 3. Lưu ý về "không bị reset"

Server có thể được nhà cung cấp khởi động lại. Điều quan trọng là **dữ liệu không mất**:

- Đơn hàng nằm trong PostgreSQL.
- Sản phẩm nằm trong PostgreSQL.
- Ảnh nên nằm ở storage/CDN bên ngoài.
- Khi app restart, `initDb()` chỉ kiểm tra/tạo bảng; không xóa dữ liệu.

Nếu dùng gói hosting có sleep/idle, website vẫn có thể chậm lúc mở lại. Muốn website hoạt động liên tục 24/7, dùng gói không sleep hoặc VPS.

## 4. Đổi mật khẩu admin

Không để `admin123` trên Internet. Đặt `ADMIN_PASSWORD` mạnh trước lần deploy đầu tiên.

## 5. QR thanh toán

Mã QR được tạo bằng VietQR theo:

- ngân hàng
- số tài khoản
- số tiền
- nội dung chuyển khoản gồm mã đơn

Hãy kiểm tra lại tài khoản ngân hàng trước khi công khai website.

## Bản gộp QR + đổi mật khẩu Admin
- Admin có mục **Cấu hình QR thanh toán**: tên shop, mã ngân hàng, số tài khoản, tên chủ tài khoản.
- Cấu hình QR được lưu trong PostgreSQL (`payment_settings`), không phụ thuộc vào `.env` sau khi đã lưu.
- Admin có mục **Đổi mật khẩu admin**, kiểm tra mật khẩu hiện tại và mã hóa mật khẩu mới bằng bcrypt.
- Khi khởi tạo database lần đầu, cấu hình QR trong `.env` được dùng làm giá trị ban đầu nếu chưa có cấu hình trong PostgreSQL.

## Tải ảnh sản phẩm từ máy tính
Trong Admin → Thêm/sửa sản phẩm, dùng mục **Tải ảnh từ máy tính** để chọn JPG/PNG/WEBP/GIF tối đa 2 MB. Ảnh được lưu dạng binary trong PostgreSQL và hiển thị qua `/api/products/:id/image`, nên không phụ thuộc thư mục local của server và không mất khi server restart/redeploy nếu PostgreSQL là persistent. Có thể thay ảnh hoặc xóa ảnh đã tải.
