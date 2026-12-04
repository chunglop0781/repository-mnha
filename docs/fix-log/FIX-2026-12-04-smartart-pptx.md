# FIX-2026-12-04 — Hỗ trợ SmartArt khi xem PPTX (cả 2 repo: Lưu trữ file + Luyện thi)

Lỗi: slide có SmartArt (vd. trang 3 của CH01-COA10e_Stallings.pptx) hiện khung "SmartArt — chưa hỗ trợ hiển thị".

## Cách sửa (`public/js/pptxPlayer.js` — GIỐNG HỆT giữa repository-mnha và luyen-thi-cntt-utc-mnha, sửa 1 nơi thì chép sang nơi kia)
- `renderSmartArt` / `smartArtShapes`: đọc bản vẽ dựng sẵn `ppt/diagrams/drawingN.xml` (bản vẽ của SmartArt nào: lấy từ `dsp:dataModelExt relId` trong `dataN.xml`), đổi `dsp:sp` thành `p:sp` rồi vẽ bằng `renderShape`. Chữ vẽ ở hình riêng đặt đúng `dsp:txXfrm`, góc xoay = góc hình + góc txXfrm.
- Thêm hình preset `pieWedge` (1/4 hình tròn) và `circularArrow` (mũi tên vòng, xấp xỉ).
- `buChar` nhiều ký tự (SmartArt ghi `char="••"`): chỉ vẽ ký tự đầu như PowerPoint; cỡ bullet theo `sz` của run đầu.

## File
public/js/pptxPlayer.js, test/pptx-view.browser.js, test/fixtures/smartart-slide3.pptx, README.md, docs/fix-log/ (file này).

## Kiểm tra
`node test/pptx-view.browser.js` đạt (Chromium thật). Cả 9 slide SmartArt của file Stallings (3, 19, 31, 33, 36, 43, 44, 51, 52) đều vẽ được, không lỗi console.
Chưa so từng điểm ảnh với PowerPoint: một số hình preset hiếm trong SmartArt khác vẫn rơi về hình chữ nhật.
