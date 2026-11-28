# Kịch bản quay demo CSRF Banking Lab

Thời lượng phần demo khoảng 9 phút. Tóm tắt A3.1 trong workspace yêu cầu tối thiểu 10 phút lý thuyết và 5 phút demo. Kịch bản này dành cho phần demo. Có thể quay bằng Google Meet do trưởng nhóm tạo, theo tóm tắt A3.1.

## Chuẩn bị

- Chạy `SETUP.bat` trước buổi quay. Chạy `TEST.bat` để có kết quả mới và đóng tab ứng dụng cũ sau khi reset.
- Chạy `RESET_DEMO.bat` khi demo đã dừng, sau đó `START.bat`. Dùng `http://127.0.0.1:4173` ở cửa sổ trình duyệt 1440×900.
- Tài khoản thuyết trình là `minh`, mật khẩu giả lập `BankLab2026!`. Chuẩn bị DevTools ở tab **Network**. Giữ các pane có giá trị cookie hoặc token ngoài khung hình.

## Tiến trình

| Thời gian | Thao tác và nội dung trình bày |
| --- | --- |
| 0:00–0:50 | Mở trang đăng nhập, giới thiệu Nhóm 12, ba tài khoản thử nghiệm và cảnh báo môi trường. Đăng nhập bằng `minh`. |
| 0:50–1:30 | Chỉ số dư ban đầu 10.000.000 ₫ và lịch sử trống sau reset. Tải lại trang để quan sát phiên được giữ. |
| 1:30–2:30 | Chuyển 250.000 ₫ đến Trần Khánh Linh, nội dung `Demo giao dịch hợp lệ`, rồi xác nhận. Số dư của Minh còn 9.750.000 ₫ và lịch sử có một giao dịch hoàn tất. |
| 2:30–3:30 | Dùng Network chọn yêu cầu chuyển tiền. Quan sát phương thức POST, đường dẫn, status, thời gian và tên thuộc tính cookie. Trong HTTP Inspector, mở bản ghi tương ứng và đối chiếu Request ID, checks xác thực/CSRF, số dư trước/sau. |
| 3:30–5:15 | Mở Phòng thực hành, chạy tình huống cố định và chuyển giữa hai trạng thái phòng vệ mà giao diện cung cấp. Giải thích vì sao phiên có thể hợp lệ ngay cả khi người dùng không có ý định thực hiện thao tác, rồi đối chiếu số dư và lịch sử trong mô hình trước/sau. |
| 5:15–6:30 | Mở Trung tâm bảo mật. Giải thích token gắn với phiên, Origin/Referer, Fetch Metadata và SameSite. Origin gồm scheme, host, port. Site theo scheme và registrable domain, hoặc host với địa chỉ IP, nên thay cổng có thể tạo origin khác trong cùng site. |
| 6:30–7:30 | Nhấn **Kiểm tra phòng vệ**. Đối chiếu HTTP 403, Request ID và dữ liệu ngân hàng trước/sau. Mở bản ghi tương ứng trong Nhật ký bảo mật. Nếu cần chi tiết về API chuyển tiền, mở kết quả `npm run test:backend` để chỉ ra kiểm tra thiếu hoặc sai token và đối chiếu trực tiếp SQLite. |
| 7:30–8:30 | Quay lại ứng dụng và chuyển 100.000 ₫ đến Lê Hoàng An. Mở lịch sử và nhật ký để kiểm tra tài khoản Minh còn 9.650.000 ₫ và có hai dòng hoàn tất. |
| 8:30–9:00 | Tóm tắt vai trò của cookie phiên và cách kiểm tra yêu cầu đổi trạng thái. Mở kết quả Playwright nếu cần bằng chứng cho luồng trình duyệt. |

## Quan sát thông tin kỹ thuật

- Trong Network, dùng đường dẫn `/api/transfers` để định vị giao dịch. Trong HTTP Inspector, bản ghi lưu trạng thái cookie và token, mã phản hồi, kiểm tra nguồn, và dữ liệu giao dịch khi áp dụng. Có thể dùng `X-Request-ID` để nối hai màn hình.
- Trong DevTools **Application → Cookies**, chỉ trình bày tên và các cột `HttpOnly`, `Secure`, `SameSite`; giá trị cookie nên được che khi biên tập. HTTP loopback dùng `Secure` tắt. Với HTTPS đã cấu hình, cờ `Secure` được bật.
- Playwright dùng SQLite riêng. Kết quả của bộ kiểm thử có trong báo cáo test. Trong lần quay, thao tác chuyển tiền và phép kiểm tra phòng vệ xuất hiện trong nhật ký của database demo.
- `SameSite` là lớp kiểm soát theo site của trình duyệt. Máy chủ duy trì kiểm tra origin và token. `HttpOnly` hạn chế JavaScript đọc cookie trực tiếp trong khi trình duyệt vẫn có thể gửi cookie. [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) · [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

## Quay lại từ đầu

Dùng reset từ Trung tâm bảo mật, hoặc dừng `STOP.bat` rồi chạy `RESET_DEMO.bat` và xác nhận `RESET`. Đăng nhập lại để bắt đầu với số dư ban đầu và lịch sử trống. Nếu trang báo mất phiên, tải lại đúng URL trước khi đăng nhập. Khi cổng hoặc máy chủ lỗi, xem hướng dẫn trong [README](README.md).
