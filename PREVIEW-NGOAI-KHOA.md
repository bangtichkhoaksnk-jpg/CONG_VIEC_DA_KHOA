# KSNK Ngoại khoa 115 · Bản kiểm thử

Bản gốc là 90738b9, bản Production của dự án congviecksnkdakhoa lúc đối chiếu. Tên mới chỉ thay nhận diện. Mã đơn vị general, tuyến /da-khoa, bảng và dự án dữ liệu chưa chuyển viện. Không nhập thông tin Ngoại khoa vào hệ thống Đa khoa. Không chạy migration trên cơ sở dữ liệu vận hành khi chưa xác nhận nơi lưu dữ liệu.

## Chạy thử và kiểm tra

Dùng Node.js 24. Chạy npm ci, npm run typecheck, npm run lint, npm test, npm run test:preview, npm run build rồi npm run test:load. Không dùng khóa thật khi thử tải. Chạy npm start để phục vụ bản đã build. Máy chủ độc lập có thể dùng npm run start:monitored với KSNK_CPU_CORES bằng số lõi cấp phát. Log ksnk.cpu báo chuyển ngưỡng 50%, 75%, 90% của năng lực CPU tiến trình theo phút. Đây là giám sát máy Node riêng, không đo hạn mức tích lũy của Vercel.

Đo cục bộ với Next.js và PostgREST mô phỏng. 24 phiên, 60 giây mô phỏng tăng tốc, 2 thao tác chuông mỗi 12 giây và 2 danh sách công việc mỗi 16 giây, không có sự kiện mới. Cùng một bản dựng chạy hai lịch gọi. Lần đo 432 yêu cầu dùng 2198 ms CPU và 96 yêu cầu dùng 420 ms CPU. Số đo gồm trình tạo tải và mock. Chưa tính WebSocket, khối lượng báo cáo thực tế, tin nhắn dồn dập hay CPU cơ sở dữ liệu. Không ngoại suy sang hóa đơn Vercel.

## Cấu hình trước khi nghiệm thu

1. Xác minh cơ sở dữ liệu, dữ liệu được phép dùng và người quản lý. lib/supabase.ts ràng buộc dự án Đa khoa. Khi dùng dự án thử riêng, cập nhật ràng buộc trong bản thử và kiểm tra lại các lệnh xác minh, không vô hiệu kiểm tra URL. Không đưa khóa quản trị vào biến NEXT_PUBLIC.
2. Với cơ sở dữ liệu thử tương thích CONNECT và đã sao lưu, kiểm tra các quyền hiện hữu dành cho authenticated, đặc biệt quyền RPC và Storage. Áp dụng supabase/preview_ngoai.sql một lần. Mã mới bổ sung lịch họp, kho liên kết HTTPS phân quyền chủ sở hữu và người nhận, chỉ mục và tín hiệu Realtime. Tệp gốc vẫn cần quyền riêng tại nơi lưu. Không tạo liên kết công khai hay liên kết có mã truy cập trong URL.
3. Chỉ quản trị viên ghép từng UID Supabase Auth đã xác minh vào nk_identity.person tương ứng cx_people.id. Đối chiếu mã nhân viên. Cấu hình NEXT_PUBLIC_SUPABASE_ANON_KEY lúc build và KSNK_AUTH_LINKS=enabled trên máy chủ. Đăng nhập email dùng Supabase Auth và phiên ứng dụng. Tên đăng nhập cũ vẫn hoạt động. Quản lý vòng đời cả hai tài khoản khi đổi quyền, khóa và nghỉ việc.
4. Chỉ nk_signal được thêm vào publication. Khi hết hạn access token, đăng nhập email lại để nối lại Realtime. Với tài khoản cũ hoặc khi ngắt kết nối, dùng nút Cập nhật hoặc trở lại cửa sổ. Không có vòng dò tin nhắn. Kiểm tra thu hồi tài khoản, đổi quyền, hai thiết bị, nhận tin khi đang chấm phiếu, cập nhật phê duyệt và chế độ nền.
5. Mẫu biểu đồ chỉ lưu cấu hình theo tài khoản trên thiết bị. So sánh kỳ trước có cùng số ngày. Biểu đồ lấy 12 nhóm đầu và bảng có đủ nhóm. PDF qua hộp thoại in. Excel và Word tùy chỉnh xuất số liệu nhóm. PowerPoint dùng các vùng báo cáo nghiệp vụ và biểu đồ tiến độ gốc, chưa chuyển mọi biểu đồ ECharts sang Office.
6. Kiểm thử lại phân quyền và tải có ghi đồng thời trên môi trường tách biệt. Đo Active CPU theo tuyến trên Vercel và theo dõi CPU Supabase ở cùng tải. Kiểm tra ngân sách, cảnh báo và xác nhận tên viện trước khi phát hành. Chưa có cấu hình cảnh báo tài khoản Vercel. Không tự động chuyển Production. Nếu thử nghiệm thất bại, giữ nguyên bản gốc và tắt KSNK_AUTH_LINKS. Không xóa bảng có dữ liệu.
