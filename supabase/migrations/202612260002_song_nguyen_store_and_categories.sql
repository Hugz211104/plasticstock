-- =============================================================================
-- PlastiStock / Song Nguyên Migration 0008 (202612260002)
-- Configure Song Nguyên store profile for 80mm thermal receipts and seed
-- 6 core disposable plastic product categories matching the store signboard.
-- =============================================================================

insert into public.store_settings (id, store_name, phone, address, receipt_footer)
values (
  1,
  'SONG NGUYÊN — ĐỒ NHỰA DÙNG 1 LẦN',
  '0934.783.971 - 0799.497.217',
  'Số 1416, Đường 23/10, TP. Nha Trang, Khánh Hòa',
  'Cảm ơn quý khách đã ủng hộ Song Nguyên!'
)
on conflict (id) do update
  set store_name = excluded.store_name,
      phone = excluded.phone,
      address = excluded.address,
      receipt_footer = excluded.receipt_footer,
      updated_at = now();

insert into public.categories (code, name, description, is_active) values
  ('LY-NHUA', 'Ly nhựa', 'Ly nhựa PET, PP các dung tích dùng 1 lần', true),
  ('THO-GIAY', 'Thố giấy', 'Thố giấy đựng phở, bún, cháo, đồ ăn nóng', true),
  ('HOP-NHUA', 'Hộp nhựa', 'Hộp nhựa thực phẩm, hộp cơm, hộp xốp/PP', true),
  ('ONG-HUT', 'Ống hút các loại', 'Ống hút trân châu, ống hút thẳng/cong, bọc màng', true),
  ('TUI-NILON', 'Túi nilon & Bao bì', 'Túi xốp, túi chữ T, túi đựng ly, túi rác', true),
  ('KHAC', 'Phụ kiện & Sản phẩm khác', 'Muỗng, nĩa, đũa, nắp ly, màng ép ly và phụ kiện', true)
on conflict (code) do nothing;
