// Hằng số báo cáo vi phạm dùng chung cho bài đăng và bình luận (FR-SOC-08).
// Khớp REPORT_REASONS ở backend/src/lib/reports.js và ràng buộc `reports.reason` (migration 0008).
export const REPORT_REASONS = [
  ['inappropriate', 'Nội dung không phù hợp'],
  ['spam', 'Spam hoặc quảng cáo'],
  ['copyright', 'Vi phạm bản quyền'],
  ['other', 'Lý do khác'],
];

export const REPORT_PLACEHOLDERS = {
  inappropriate: 'Nội dung nào không phù hợp, vi phạm quy định cộng đồng…',
  spam: 'Vì sao bạn cho rằng đây là spam hoặc quảng cáo…',
  copyright: 'Nguồn gốc nội dung bị sao chép hoặc vi phạm bản quyền…',
  other: 'Mô tả rõ vấn đề bạn gặp phải với nội dung này…',
};

export const DEFAULT_REPORT_REASON = 'inappropriate';
