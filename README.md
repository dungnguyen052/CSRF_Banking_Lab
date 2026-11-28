# CSRF Banking Lab

Đồ án nhóm 12, Đại học Công nghệ Thông tin và Truyền thông Việt – Hàn (VKU). Học phần **Bảo mật và An toàn hệ thống thông tin (2) TA**, giảng viên **Đặng Quang Hiển**.

Ứng dụng ngân hàng dùng tiền VNĐ ảo để trình bày hai câu hỏi độc lập. Cookie phiên giúp máy chủ nhận biết người đang đăng nhập. Kiểm tra CSRF giúp máy chủ quyết định có chấp nhận yêu cầu đổi trạng thái hay không. Phòng thực hành có một mô hình cố định về chuyển tiền ngoài ý muốn. API chuyển tiền thật của đồ án luôn áp dụng phòng vệ.

## Khởi động trên Windows

Yêu cầu Node.js 24 LTS hoặc Node.js 22.13 trở lên trong nhánh 22, npm 10 trở lên, và Chrome hoặc Edge cho kiểm thử trình duyệt. Launcher ưu tiên Node 24, rồi Node 22, rồi Node 25 có sẵn trên `PATH`. Cần kết nối npm registry khi cài lần đầu. Sau khi cài, ứng dụng dùng tài nguyên cục bộ, gồm font Be Vietnam Pro.

| Tệp | Thao tác |
| --- | --- |
| `SETUP.bat` | Cài chính xác các phiên bản trong lockfile và build giao diện. |
| `START.bat` | Kiểm tra cổng, khởi động tiến trình riêng và mở `http://127.0.0.1:4173`. |
| `STOP.bat` | Yêu cầu tiến trình do `START.bat` quản lý đóng máy chủ và SQLite. |
| `TEST.bat` | Build và chạy bộ kiểm thử backend lẫn trình duyệt. |
| `RESET_DEMO.bat` | Sau khi dừng demo, nhập `RESET` để khôi phục dữ liệu gốc. |

Từ terminal tại thư mục dự án, có thể dùng `npm ci`, `npm run build`, rồi `npm start`. Với cách chạy foreground này, dùng `Ctrl+C` để dừng. Dùng địa chỉ IP loopback đã in ở trên vì ứng dụng kiểm tra `Host` và origin theo địa chỉ đã cấu hình.

## Tài khoản thử nghiệm

Mật khẩu dùng chung cho ba tài khoản giả lập là `BankLab2026!`.

| Tên đăng nhập | Chủ tài khoản | Số tài khoản | Số dư khi reset |
| --- | --- | --- | ---: |
| `minh` | Nguyễn Nhật Minh | `012345678901` | 10.000.000 ₫ |
| `linh` | Trần Khánh Linh | `012345678902` | 7.500.000 ₫ |
| `an` | Lê Hoàng An | `012345678903` | 5.000.000 ₫ |

## Sử dụng

1. Đăng nhập, kiểm tra số dư, rồi tạo và xác nhận một giao dịch ảo. Mở lịch sử để tìm giao dịch và xem chi tiết.
2. Mở Phòng thực hành và so sánh cùng một tình huống ở hai trạng thái mô phỏng. Số dư và lịch sử trên màn hình này thuộc dữ liệu minh họa riêng.
3. Mở Trung tâm bảo mật để đối chiếu chính sách và chạy **Kiểm tra phòng vệ**. Máy chủ trả kết quả kiểm tra HTTP thật. Dùng Request ID để mở bản ghi trong nhật ký.
4. Trước mỗi lần quay, reset từ Trung tâm bảo mật hoặc chạy `RESET_DEMO.bat` sau khi dừng server. Reset áp dụng cho toàn bộ tài khoản mẫu, phiên, lịch sử và nhật ký trong database demo.

## Kiến trúc

React và Vite phục vụ giao diện. Express phục vụ bản build và API trên cùng một origin. `express-session` quản lý phiên, Zod xác thực dữ liệu đầu vào, `node:sqlite` lưu dữ liệu và thực hiện giao dịch nguyên tử. Lucide cung cấp icon. TypeScript dùng chế độ strict cho frontend, backend và kiểm thử.

`src/` chứa giao diện, API client và mô hình học tập. `server/` chứa API, middleware và truy cập SQLite. `tests/` chứa kiểm thử Supertest và Playwright. `data/banking.sqlite` được tạo và seed ở lần chạy đầu tiên. Kiểm thử dùng database riêng và cổng trình duyệt `4174`.

## Kiểm thử

```text
npm run typecheck
npm run lint
npm test
```

`npm run test:backend` chạy riêng kiểm thử API và SQLite. Sau khi build, `npm run test:e2e` chạy riêng Playwright ở kích thước 1440×900. Mặc định dùng Chrome đã cài. Có thể đặt `$env:BANKLAB_BROWSER = 'msedge'` trong PowerShell để dùng Edge. JSON do Playwright ghi vào `test-results/playwright-results.json`.

## Phạm vi an toàn

Dịch vụ chỉ nghe trên `127.0.0.1` và dùng dữ liệu giả lập. Các POST thay đổi trạng thái được bảo vệ bằng token gắn với phiên, kiểm tra nguồn và Fetch Metadata. Cookie có `SameSite=Strict`, `HttpOnly` và bật `Secure` khi chạy cấu hình HTTPS. Chế độ Windows mặc định dùng HTTP loopback. Kiểm tra phòng vệ trên giao diện dùng endpoint chẩn đoán chuyên biệt và cùng middleware với chuyển tiền. Nhật ký ghi trạng thái kiểm tra và phản hồi đã rút gọn.

Để chạy HTTPS loopback từ terminal, đặt `BANKLAB_HTTPS_KEY` và `BANKLAB_HTTPS_CERT` thành đường dẫn đến cặp PEM dùng riêng cho lab trước khi chạy `npm start`. Chứng chỉ cần hợp lệ cho `127.0.0.1`. Máy chủ dùng secret ký phiên ngẫu nhiên mỗi lần khởi động theo mặc định.

## Xử lý lỗi

| Tình huống | Cách xử lý |
| --- | --- |
| Cổng `4173` đang được dùng | Kiểm tra ứng dụng đang nghe trên cổng. `START.bat` dừng thao tác nếu cổng đã bị chiếm. |
| `START.bat` báo lỗi sau khi tạo tiến trình | Xem `data/server.err.log` và `data/server.out.log`. Nếu thiếu dependency, chạy lại `SETUP.bat`. |
| Trình duyệt báo sai nguồn hoặc cookie | Mở đúng `http://127.0.0.1:4173`, rồi tải lại trang và đăng nhập lại nếu phiên đã hết hạn. |
| Playwright báo thiếu Chrome | Cài Chrome hoặc chọn Edge bằng `BANKLAB_BROWSER=msedge`. |
| Reset qua `.bat` báo server đang chạy | Dùng reset trên giao diện hoặc dừng ứng dụng trước khi chạy lại script. |

Xem [kịch bản quay demo](DEMO_GUIDE.md) và [báo cáo kỹ thuật](PROJECT_REPORT.md).
