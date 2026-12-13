# UniSync – Tài liệu của Trần Hữu Quốc Hướng

[Bản Word Chương 3 và Chương 4](./UniSync-Chuong-3-4.docx) gồm phần phân tích toàn hệ thống và phần giao diện Nhóm, Team-up. Tên người dùng và dữ liệu trong [ảnh chụp Chromium](./screens/) chỉ dùng để minh họa. Ảnh được chụp trên bản React chạy cục bộ với dữ liệu mẫu, API Nhóm mô phỏng và nghiệp vụ Team-up trên PostgreSQL 17. Các trang quản trị và thông báo trong ứng dụng được mô tả theo thiết kế.

## Đối chiếu khi tổng hợp

- Chương 3 theo [SRS 0.4](../SRS.md) và [bản tích hợp Team-up](https://github.com/doqin/unisync/tree/cca4d99663c262afc24ba82f57775720091d58ed). Chương 4 có thể đổi số mục khi ghép với các module khác.
- Thư mục [figures](./figures/) chứa chín sơ đồ SVG theo thứ tự hình 3.1 đến 3.9. Có thể sửa nhãn và vị trí trong tệp nguồn rồi thay ảnh tương ứng trong Word.
- Trước khi nộp, đối chiếu mẫu khoa với bản tổng hợp của Khang, cập nhật số trang và kiểm tra các thay đổi sau khi merge. Các mục tiêu hiệu năng trong SRS chưa phải kết quả đo tải.

## Sơ đồ ER tổng hợp

Các đường liền biểu diễn liên kết qua khóa ngoại. Đường đứt giữa yêu cầu và nhật ký email là liên kết logic. Nhật ký có thể tồn tại sau khi yêu cầu bị xóa hoặc đổi mã.

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : "id"
    PROFILES ||--o{ FOLLOWS : "follower_id"
    PROFILES ||--o{ FOLLOWS : "followee_id"
    PROFILES ||--o{ POSTS : "author_id"
    GROUPS |o--o{ POSTS : "group_id"
    POSTS ||--o{ COMMENTS : "post_id"
    PROFILES ||--o{ COMMENTS : "author_id"
    COMMENTS |o--o{ COMMENTS : "parent_id"
    PROFILES ||--o{ LIKES : "user_id"
    POSTS ||--o{ LIKES : "post_id"
    PROFILES ||--o{ COMMENT_REACTIONS : "user_id"
    COMMENTS ||--o{ COMMENT_REACTIONS : "comment_id"
    PROFILES ||--o{ NOTIFICATIONS : "user_id"
    PROFILES ||--o{ REPORTS : "reporter_id"
    PROFILES |o--o{ REPORTS : "resolved_by"
    PROFILES ||--o{ STUDY_SESSIONS : "user_id"
    PROFILES ||--o{ GROUP_MEMBERS : "user_id"
    GROUPS ||--o{ GROUP_MEMBERS : "group_id"
    PROFILES ||--o{ DOCUMENTS : "uploader_id"
    GROUPS ||--o{ DOCUMENTS : "group_id"
    DOCUMENTS ||--o{ DOCUMENT_COMMENTS : "document_id"
    PROFILES ||--o{ DOCUMENT_COMMENTS : "author_id"
    DOCUMENT_COMMENTS |o--o{ DOCUMENT_COMMENTS : "parent_id"
    DOCUMENTS ||--o{ DOCUMENT_FAVORITES : "document_id"
    PROFILES ||--o{ DOCUMENT_FAVORITES : "user_id"
    DOCUMENTS ||--o{ DOCUMENT_RATINGS : "document_id"
    PROFILES ||--o{ DOCUMENT_RATINGS : "user_id"
    DOCUMENT_RATINGS ||--o{ DOCUMENT_RATING_VOTES : "document_id, rater_id"
    PROFILES ||--o{ DOCUMENT_RATING_VOTES : "voter_id"
    GROUPS ||--o{ TEAMUP_POSTS : "group_id"
    PROFILES ||--o{ TEAMUP_POSTS : "author_id"
    TEAMUP_POSTS ||--o{ TEAMUP_REQUESTS : "teamup_id"
    PROFILES ||--o{ TEAMUP_REQUESTS : "user_id"
    TEAMUP_REQUESTS |o..o{ TEAMUP_MAIL_LOG : "request_id"
```
