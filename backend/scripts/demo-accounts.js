// Danh sách tài khoản demo dùng cho `npm run seed:demo` (NFR-11, #38).
// Email phải có đuôi .edu.vn: trigger `enforce_edu_vn_email` (0001_schema.sql) chặn mọi
// địa chỉ khác, và form đăng ký cũng kiểm tra cùng biểu thức.
// Mật khẩu KHÔNG nằm ở đây — lấy từ biến môi trường DEMO_PASSWORD khi chạy script.
export const DEMO_ACCOUNTS = [
  {
    email: 'quan.tri@demo.edu.vn',
    full_name: 'Quản trị viên UniSync',
    role: 'admin',
    major: 'Khoa học máy tính',
    school: 'Trường Đại học Công nghệ Thông tin',
    year: 4,
    bio: 'Tài khoản quản trị của bản demo: duyệt nhóm, khóa tài khoản, xem báo cáo.',
  },
  {
    email: 'nguyen.an@demo.edu.vn',
    full_name: 'Nguyễn Hoài An',
    role: 'student',
    major: 'Kỹ thuật phần mềm',
    school: 'Trường Đại học Công nghệ Thông tin',
    year: 2,
    bio: 'Sinh viên năm 2, đang ôn SE347 và tìm nhóm làm đồ án.',
  },
  {
    email: 'tran.binh@demo.edu.vn',
    full_name: 'Trần Thanh Bình',
    role: 'student',
    major: 'Khoa học máy tính',
    school: 'Trường Đại học Công nghệ Thông tin',
    year: 3,
    bio: 'Thích thuật toán, hay chia sẻ tài liệu môn học lên thư viện.',
  },
  {
    email: 'le.chi@demo.edu.vn',
    full_name: 'Lê Minh Chi',
    role: 'student',
    major: 'Hệ thống thông tin',
    school: 'Trường Đại học Công nghệ Thông tin',
    year: 3,
    bio: 'Quản lý nhóm học phần, thường xuyên tổ chức team-up ôn thi.',
  },
];
