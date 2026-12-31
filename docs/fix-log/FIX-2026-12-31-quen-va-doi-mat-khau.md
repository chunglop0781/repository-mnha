# Quên mật khẩu + đổi mật khẩu khi đã đăng nhập

- Trang đăng nhập có "Quên mật khẩu?" → nhập email → OTP 6 số (hạn 10 phút, dùng 1 lần) → đặt mật khẩu mới.
- Header có "Đổi mật khẩu" (cần mật khẩu hiện tại).
- Đổi / đặt lại xong: các phiên đăng nhập cũ hết hiệu lực (trường mới `User.passwordChangedAt`, so với `session.user.pwv`).
- Giới hạn: gửi mã cách nhau 1 phút; sai 5 lần thì giữ mã đến hết hạn (không cấp mã mới); đổi mật khẩu dùng chung bộ đếm 5 lần sai của đăng nhập.
- Không cần biến môi trường mới (dùng MAIL_* như đăng ký).
- Dự án Luyện thi (chung database) không đọc `passwordChangedAt`: phiên bên đó không bị đăng xuất, và đổi mật khẩu bên đó không đăng xuất phiên ở web này.

File: controllers/auth.controller.js, routes/auth.js, middleware/auth.js, models/User.js, data-rieng/models/User.js (thêm updateOne), services/mailService.js,
views/auth/{login,forgot-password,reset-password,change-password}.pug, views/layout.pug, test/password-reset.js

Kiểm tra: `node test/password-reset.js`, `node data-rieng/test/account-store.js`
