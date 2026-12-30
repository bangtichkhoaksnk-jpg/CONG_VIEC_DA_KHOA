# Quản lý công việc bệnh viện · CT BỆNH VIỆN 115

Bản nâng cấp từ 16e27394527dcb2f7d8bdb57397b16ad38d4521c. Dùng đường dẫn /benh-vien và mã nội bộ general để tương thích với các hàm SQL.

## Kết nối

Chỉ dùng Supabase vnamuqbuwfkeilnlopry. Kiểm tra dự án, các bảng và kho tệp trước khi cài. Nếu cơ sở dữ liệu trống, chạy riêng supabase/BENH_VIEN_CAI_MOI.sql trong SQL Editor. Bộ cài chạy trong một giao dịch và dừng khi đã có cấu trúc nghiệp vụ. Nếu đã có dữ liệu, sao lưu và đối chiếu từng thay đổi trước khi nâng cấp, kiểm tra tài khoản có quyền toàn viện và các ủy quyền cũ trước khi cho nhân viên sử dụng.

Trên Vercel dùng Node.js 24. Đặt SUPABASE_URL và NEXT_PUBLIC_SUPABASE_URL trỏ đến dự án đích. Dùng SUPABASE_SECRET_KEY của dự án đích trên máy chủ. SUPABASE_SERVICE_ROLE_KEY chỉ là khóa dự phòng khi không có khóa Secret hợp lệ. NEXT_PUBLIC_SUPABASE_ANON_KEY chỉ nhận khóa công khai của cùng dự án. Không đưa khóa bí mật vào Git hoặc biến NEXT_PUBLIC.

Đặt BOOTSTRAP_ADMIN_CODE riêng tư, ngẫu nhiên, từ 12 đến 72 byte cho lần khởi tạo đầu tiên. Triển khai lại, kiểm tra /api/health và nhật ký kiểm tra bảng. Đăng nhập admin bằng mã khởi tạo, đổi mật khẩu, gỡ biến khởi tạo rồi triển khai lại.

## Danh mục khoa/phòng

Quản trị viên vào Cài đặt → Danh mục khoa/phòng → Thêm khoa/phòng. Mỗi đơn vị có mã riêng. Có thể đổi tên, ngừng sử dụng, kích hoạt lại và cấu hình báo cáo theo đơn vị. Dùng Nhân sự để nhập hồ sơ trước khi liên kết tài khoản. PHỤ TRÁCH KSNK CÔNG TY có phạm vi toàn viện, Phó giám đốc theo các đơn vị được giao, quản lý khoa/phòng theo đơn vị trong hồ sơ. Kiểm tra phân quyền từng tài khoản trước khi sử dụng.

## Kiểm thử

Chạy npm ci, npm test, node tests/hospital.mjs, node tests/hospital-install.mjs và npm run build. Tạo lại SQL cài mới bằng node scripts/hospital-install.mjs khi thay đổi tập lệnh nguồn.
