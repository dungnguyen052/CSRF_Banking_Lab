# Báo cáo kỹ thuật · CSRF Banking Lab

Nhóm 12, VKU. Học phần Bảo mật và An toàn hệ thống thông tin (2) TA. Giảng viên Đặng Quang Hiển.

## Yêu cầu đối chiếu

- Đề tài yêu cầu giải thích cơ chế cookie phiên và trình diễn chuyển tiền giả lập. Bản trích lục `references/De_tai_nhom_12.md` trong workspace gốc ghi đây là gợi ý trong bảng lớp. Dự án dùng nội dung đó làm trọng tâm demo.
- Bản tóm tắt `references/A3.1_Classroom.md` trong workspace gốc ghi thời lượng tối thiểu 10 phút lý thuyết và 5 phút demo. [DEMO_GUIDE.md](DEMO_GUIDE.md) dành khoảng 9 phút cho phần demo. Tài khoản, vai trò thành viên và tình trạng nộp của nhóm là thông tin riêng cần nhóm xác nhận.
- Đã kiểm kê bảy tệp gốc trong `references/`. ZIP tham khảo chứa `README.md` và `index.html` cho mô hình bật tùy chọn thông báo. Các mẫu Word và ảnh checklist là tài liệu tham khảo. Workspace có trích lục Google Classroom và dòng đề tài, chưa có ảnh đề bài riêng, ZIP slide hoặc `sources.zip` trong danh sách.

## Kiến trúc

Trình duyệt gọi Express trên cùng origin với bản build Vite. Router xác thực phiên, kiểm tra điều kiện yêu cầu thay đổi trạng thái, xác thực dữ liệu và gọi lớp lưu trữ SQLite. Giao diện ngân hàng nạp lại số dư và lịch sử từ API. Phòng thực hành giữ trạng thái theo mô hình minh họa cố định, ngoài sổ giao dịch SQLite.

| Hạng mục | Phiên bản trên máy xác minh |
| --- | --- |
| Runtime | Node.js 24.22.3 LTS, npm 11.6.2, Windows x64 với 7,71 GiB RAM |
| Giao diện | React 19.3.1, TypeScript 5.9.3, Vite 8.4.0, Lucide React 0.577.0, Fontsource Be Vietnam Pro 5.3.0 |
| API và dữ liệu | Express 5.3.0, express-session 1.19.0, SQLite 3.54.1 qua `node:sqlite`, Zod 4.6.7, tsx 4.23.15 |
| Kiểm tra | Supertest 7.3.2, Playwright 1.65.1, ESLint 10.16.0 |

## Chức năng

- Đăng nhập, khôi phục phiên khi tải lại, xử lý hết hạn và đăng xuất. Mỗi tài khoản có tổng quan, số dư, tổng đã gửi/nhận và danh sách người nhận mẫu.
- Chuyển VNĐ ảo, xác nhận trước khi gửi, kiểm tra phía máy chủ và chống ghi trùng. Lịch sử tra cứu theo loại hoặc nội dung và xem chi tiết giao dịch.
- Phòng thực hành giúp đối chiếu cùng một tình huống theo hai quyết định bảo vệ, có sơ đồ luồng, số dư và lịch sử minh họa riêng.
- Trung tâm bảo mật cho biết chính sách đang áp dụng, số liệu và biểu đồ tỷ lệ từ nhật ký. Phép kiểm tra phòng vệ chạy qua middleware thật ở endpoint chẩn đoán chuyên biệt. HTTP Inspector hiển thị mã phản hồi, thông tin yêu cầu đã lọc, trạng thái xác thực và dữ liệu số dư khi áp dụng.
- Có xác nhận khi khôi phục dữ liệu. Reset trên UI thay phiên của người khởi tạo và thu hồi các phiên còn lại. Reset khi dừng máy chủ xóa tất cả phiên trong database demo.

## Cấu trúc SQLite

| Bảng | Dữ liệu và ràng buộc |
| --- | --- |
| `users` | ID, tên đăng nhập duy nhất, họ tên, salt và hash scrypt. |
| `accounts` | Liên kết một–một với người dùng, số tài khoản duy nhất và số dư nguyên không âm. |
| `transactions` | Mã giao dịch duy nhất, hai khóa ngoại tài khoản, số VNĐ nguyên dương, nội dung, thời gian và khóa chống trùng theo tài khoản gửi. Có index để đọc lịch sử hai chiều. |
| `sessions` | Khóa phiên đã băm, dữ liệu phiên và thời hạn có index. |
| `security_logs` | Request ID, người dùng nếu xác định được, thời gian, kết quả và nội dung JSON đã lọc. Có index theo tài khoản và thời gian. |

Migration dựa trên `PRAGMA user_version`. Database chạy với foreign keys. Khi chuyển tiền, SQLite thực hiện ghi nợ, ghi có và thêm lịch sử trong một `BEGIN IMMEDIATE` transaction. Gửi lại đúng một khóa và nội dung sẽ trả về giao dịch đã lưu. Dùng lại khóa cho nội dung khác trả 409.

## API

| Đường dẫn | Phương thức và quyền |
| --- | --- |
| `/api/health`, `/api/session` | GET. Kiểm tra sức khỏe và nạp phiên hoặc token cho trang đăng nhập. |
| `/api/login` | POST. Kiểm tra token và nguồn, xác thực người dùng rồi cấp phiên mới. |
| `/api/dashboard`, `/api/transactions` | GET. Yêu cầu đăng nhập. |
| `/api/transfers` | POST. Yêu cầu đăng nhập, kiểm tra CSRF và nội dung. Trả 201 khi tạo và 200 khi nhận lại do chống trùng. |
| `/api/security` | GET. Yêu cầu đăng nhập. Trả chính sách và nhật ký đã lọc. |
| `/api/security/check` | POST. Dùng cùng middleware kiểm tra phiên và CSRF. Chỉ phản ánh quyết định kiểm tra. |
| `/api/reset`, `/api/logout` | POST. Yêu cầu phiên và kiểm tra CSRF. |

## Kiểm soát bảo mật

- Máy chủ chỉ bind `127.0.0.1` và kiểm tra `Host`. Mọi POST được đăng ký kiểm tra origin chính xác, ưu tiên `Origin`, dự phòng bằng origin của `Referer`. Khi có `Sec-Fetch-Site`, yêu cầu phải báo `same-origin`.
- Token ngẫu nhiên gắn với phiên được gửi trong header và so sánh theo thời gian hằng. Cookie host-only có `SameSite=Strict`, `HttpOnly` và dùng `Secure` khi máy chủ chạy HTTPS. Phiên có thời hạn bất hoạt 30 phút.
- Origin xét scheme, host và port. Site xét scheme và registrable domain, hoặc host cho địa chỉ IP. Vì vậy SameSite và kiểm tra origin kiểm soát hai phạm vi khác nhau. Chính sách CSRF của ứng dụng nằm ở middleware. CORS điều tiết việc đọc phản hồi liên nguồn. HttpOnly hạn chế đọc cookie trực tiếp từ JavaScript. [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) · [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
- Nhật ký ghi POST và các yêu cầu đọc bị từ chối ở endpoint được theo dõi. Giao diện chỉ liệt kê nhật ký của tài khoản đang đăng nhập và các lỗi ẩn danh. Tên header, trạng thái và mã kết quả được lưu theo phạm vi cho phép. Bản ghi không chứa mật khẩu, giá trị cookie, giá trị token hoặc query của Referer.

## Quyết định kỹ thuật

- Dùng Node.js 24 LTS có sẵn trên máy. SQLite tích hợp trong Node giảm phụ thuộc native cần biên dịch trên Windows. CSS thuần với Be Vietnam Pro đóng gói cục bộ giúp chuẩn bị màn hình demo và tái sử dụng các thành phần giao diện.
- Express phục vụ bản build Vite trên một origin để cấu hình trình diễn dễ lặp lại. Phòng thực hành minh họa bằng dữ liệu cố định. Các kiểm thử backend xác nhận việc từ chối ở API chuyển tiền thật.
- Phiên, nhật ký và giao dịch demo có thể reset. Kiểm thử dùng SQLite in-memory riêng. Nhật ký phục vụ đồ án, giới hạn số bản ghi gần nhất trên giao diện.

## Kết quả xác minh ngày 28/11/2026

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| Windows `SETUP.bat` | Đạt. `npm ci` cài từ lockfile. Chạy lại thành công với npm ở chế độ offline sau lần tải dependency. |
| Windows `START` và `STOP` | Đạt. Máy chủ trả 200 cho trang và health check trên `127.0.0.1:4173`. Chạy khởi động lần hai nhận diện đúng tiến trình. Khi cổng đang do dịch vụ thử nghiệm khác giữ, launcher từ chối khởi động và dịch vụ đó tiếp tục phản hồi. |
| Windows `RESET_DEMO.bat` | Đạt. Đọc trực tiếp SQLite thấy ba số dư gốc 10.000.000 ₫, 7.500.000 ₫ và 5.000.000 ₫. Giao dịch, phiên và nhật ký ở trạng thái trống. |
| Typecheck, lint và production build | Đạt cả ba. |
| Supertest và SQLite | 15/15 đạt. Kiểm tra đăng nhập, hết hạn, thu hồi, dữ liệu giao dịch, nguồn, token, validation, chống trùng, reset và giới hạn loopback. Các ca từ chối giao dịch đối chiếu trực tiếp SQLite. |
| Playwright và Chrome 158 | 4/4 đạt. Đã kiểm tra 1440×900, phông tiếng Việt cục bộ và bố cục 390×844. Phép kiểm tra chẩn đoán trả 403, dữ liệu giữ nguyên và giao dịch hợp lệ sau đó thành công. |
| HTTPS loopback | Phiên thử riêng qua TLS trả 200. Header cookie có `Secure`, `HttpOnly` và `SameSite=Strict`. |
| Tài liệu gốc | SHA-256 của bảy tệp trong `references/` trùng khớp thời điểm bắt đầu. |

Ở lượt kiểm tra đầu, kỳ vọng `404` cho GET tới endpoint chuyển tiền được sửa thành `405` và kiểm tra thêm `Allow: POST`. Kiểm thử trình duyệt phát hiện thiếu favicon và tiến trình Playwright đóng chậm trên Windows. Bản cuối có favicon cục bộ và dừng tiến trình kiểm thử theo tín hiệu dành riêng cho lần chạy. `TEST.bat` kết thúc thành công và giải phóng cổng 4174.

## Bằng chứng

Các tệp sau nằm trong thư mục `evidence/` của workspace dùng để quay. Có thể tái tạo kết quả và ảnh bằng `TEST.bat`. Playwright lưu đầu ra mới trong `test-results/`.

- `verification.txt` ghi kết quả chạy lệnh Windows, build, lint, typecheck và kiểm thử.
- `dashboard-1440x900.png` ghi giao diện tổng quan.
- `phong-thuc-hanh-1440x900.png` ghi kịch bản mô phỏng.
- `http-inspector-403-1440x900.png` ghi phản hồi 403 thật.

## Giới hạn trình diễn

Phần thiếu phòng vệ dùng tình huống mô phỏng cố định, với số dư và lịch sử minh họa trên màn hình. Phép kiểm tra trên Trung tâm bảo mật gửi đến endpoint chẩn đoán cùng nguồn. Bộ kiểm thử backend kiểm tra riêng API chuyển tiền. `START.bat` dùng HTTP loopback cho kịch bản quay. Cấu hình HTTPS từ terminal dùng chứng chỉ riêng của lab. Các nội dung A3.1 trong báo cáo được đối chiếu từ tệp trích lục trong workspace.
