// Tên ứng dụng dạng chữ thường "unisync", phông Nunito đậm (đầu nét bo tròn, hợp khung bo của logo).
// Dùng aria-label để trình đọc màn hình đọc đúng một từ.
export default function BrandText({ className = '' }) {
  return (
    <span className={`brand-text ${className}`.trim()} aria-label="unisync" role="img">
      <span aria-hidden="true">unisync</span>
    </span>
  );
}
