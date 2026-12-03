# Ghi chú cho AI
Đọc mục "QUY TẮC BẮT BUỘC" ở đầu `CODE.md` trước khi sửa: luôn hiện số giây chạy + lịch sử có giây cho mọi lệnh chạy (kể cả ngôn ngữ mới), và không đụng đường chạy nhanh của `public/js/cppJs.js`.


# Bản chính + bản riêng (data-rieng)
Repo có 2 cách chạy: bản chính (`node server.js`, tài khoản ở MongoDB) và bản riêng (`ACCOUNT_REPO` trong .env — `server.js` nạp `data-rieng/hook` ở dòng đầu, mọi cách chạy đều nhận; tài khoản ở repo GitHub `repository-mnha-account`, số liệu mức sử dụng vẫn ở MongoDB). Khi sửa lỗi / thêm tính năng, sửa ở code dùng chung để CẢ HAI cùng nhận; nếu đụng cách gọi `models/User|OTP|LoginAttempt` thì sửa kèm `data-rieng/models/*` và chạy `data-rieng/test/account-store.js`. Chi tiết: `data-rieng/README.md`.
