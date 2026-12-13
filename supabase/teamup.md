# Vận hành Team-up

Áp dụng các migration theo thứ tự trước khi bật API tương ứng. Bản 0016 thêm danh sách và ghi bài, 0017 xử lý yêu cầu và rời nhóm, 0018 thêm nhật ký Brevo, 0019 bổ sung giới hạn chống spam theo bài/người xin mỗi ngày theo giờ Việt Nam và đánh dấu lượt gửi treo quá 5 phút là `unknown`. Kiểm tra trên dự án dev bằng `verify_teamup_posts.sql`. Để chạy cả các ca cạnh tranh, đặt `TEAMUP_TEST_DATABASE_URL` trỏ tới PostgreSQL cục bộ dành riêng cho test đã có schema Supabase và chạy `npm test` trong backend. Bộ test tạo tài khoản giả và dọn dữ liệu sau khi chạy.

## Tích hợp thông báo trong ứng dụng (#34)

Điểm tích hợp trong router Team-up là sau khi `change_teamup_request` thành công. Dùng `request.id` và `request.status` làm khóa sự kiện. Một lần xin lại sau khi tự hủy có ID mới. Các trường cần thiết gồm `post.id`, `post.title`, `actor.id` và ID người nhận. Liên kết đến `/teamups/{post.id}`.

| Trạng thái | Người nhận | Nội dung |
|---|---|---|
| pending | post.author_id | Có người xin vào đội |
| accepted | request.user_id | Yêu cầu đã được chấp nhận |
| declined | request.user_id | Yêu cầu bị từ chối |

Sự kiện hủy và thao tác thất bại không gửi thông báo. Đường gửi email độc lập với thông báo trong ứng dụng.

## Theo dõi thư

Cấu hình backend bằng `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `FRONTEND_URL`. Tra số dư dùng chung từ Brevo trước mỗi lần gửi và giới hạn tổng thời gian chờ trong cùng request khoảng tối đa 4,75 giây (1 giây tra số dư, 1 giây đặt chỗ RPC, 1 giây tra email Auth, tối đa 2 giây gửi Brevo trong ngân sách 4 giây và 0,75 giây lưu biên nhận) để nằm an toàn dưới giới hạn 10 giây của Vercel Hobby.

Theo ngày Việt Nam (`Asia/Ho_Chi_Minh`), mỗi sinh viên chỉ giữ tối đa 1 lượt gửi thư xin tham gia (`pending`) cho cùng bài (`post_limit`) và tối đa 5 lượt trên tất cả bài (`actor_limit`). Người dùng vẫn hủy và xin lại bình thường; thư báo kết quả duyệt (`accepted`/`declined`) dùng quy tắc riêng và không bị tính vào hạn mức của người xin.

Bảng dưới chỉ ghi thư Team-up theo ngày Việt Nam. Thư xác minh và đặt lại mật khẩu gửi qua SMTP của Supabase được tính vào hạn mức toàn tài khoản ở Brevo. Số dư có thể thay đổi giữa lúc đọc và gửi.

```sql
select (logged_at at time zone 'Asia/Ho_Chi_Minh')::date as ngay,
       outcome, reason, count(*) as so_thu, min(credits_seen) as so_du_thap_nhat
from public.teamup_mail_log
group by 1,2,3 order by 1 desc;
```

`submitted` nghĩa là Brevo đã nhận yêu cầu. Xem nhật ký Brevo để xác nhận việc phát thư. Các hàng `sending` treo quá 5 phút sẽ được chuyển thành `outcome = 'unknown'` với `reason = 'stale'` ở lần đặt chỗ kế tiếp để trả lại lượt in-flight mà không tự gửi lại hay mở lại suất chống spam; nếu thấy `unknown` hoặc `sending` kéo dài, đối chiếu nhà cung cấp trước khi xem xét gửi lại. Hệ thống không tự gửi lại khi mất kết nối. Các hàng `skipped`/`failed` ghi lý do cụ thể như `post_limit`, `actor_limit`, `inactive_request`, `quota`, `config`, `account_unavailable`, `recipient`, `deadline`.
