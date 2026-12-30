# Cisco: lập trình Python cho MCU / SBC

- MCU/SBC, tab Programming: chọn JavaScript hoặc Python (lưu theo từng bo, `d.lang`).
- Trình chạy: Skulpt 1.2.0 (MIT) tự host ở `public/vendor/skulpt/`, chạy trong Worker sandbox sẵn có.
- Module: gpio, time, usb, ptmata, tcp, udp, http, email, ioeclient, networking. Sự kiện được xử lý trong `sleep`/`delay` hoặc sau khi chương trình chính kết thúc.
- Giới hạn: Skulpt không đủ toàn bộ thư viện CPython; Blockly chỉ sinh JavaScript.

File: `public/js/cisco/iotPy.js` (mới), `public/js/cisco/iot.js`, `public/js/cisco/engine.js`, `views/code/cisco.pug`, `public/vendor/skulpt/*` (mới).

Kiểm tra: Chromium với trang thử (GPIO, TCP, UDP, HTTP, email, IoT server, USB, lỗi cú pháp/chạy, Stop vòng lặp bận), `test/cisco-*.js`. Chưa thử trên web thật.
