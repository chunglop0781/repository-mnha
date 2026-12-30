# Dây console cong giống Packet Tracer (2026-12-30)
- public/js/cisco/ui.js: dây console cong theo chiều dài dây, luôn võng lên (không phụ thuộc thứ tự bấm); đèn tam giác và nhãn cổng nằm trên đường cong.
- public/js/cisco/pkaView.js, views/code/files.pug (?v=9): hộp xem .pkt/.pka cũng vẽ dây console cong.
- Lưu ý: chỉ dây Console cong (xanh lơ). Dây "Tự động" router-laptop là cáp chéo (nét đứt, thẳng).
- Không chép biểu tượng thiết bị của Cisco (tài sản của Cisco); giữ biểu tượng riêng của web.
- Đã thử: node --check, test/cisco-sim.js, vẽ thử đoạn mã vẽ dây trên Chromium. Chưa thử trên bản deploy.
