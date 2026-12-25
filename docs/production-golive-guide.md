# PlastiStock — Hướng dẫn Phát hành & Vận hành Doanh nghiệp nhỏ (Go-Live)

Tài liệu này tóm tắt quy trình đưa PlastiStock lên môi trường thật (Supabase Cloud + Cloudflare Pages) trong khoảng 10–15 phút.

## 1. Tạo dự án Supabase & Đẩy 5 Migration chính thức

1. Tạo một project mới trên [Supabase Dashboard](https://supabase.com/dashboard) (chọn region Singapore `ap-southeast-1` cho tốc độ tốt nhất tại Việt Nam).
2. Trên máy tính tại thư mục dự án, liên kết và đẩy toàn bộ 5 file migration trong `supabase/migrations/`:
   ```powershell
   npx.cmd supabase login
   npx.cmd supabase link --project-ref <PROJECT_REF>
   npx.cmd supabase db push
   ```
3. (Khuyến nghị) Sinh lại file type từ schema thực tế sau khi push:
   ```powershell
   npx.cmd supabase gen types typescript --linked > src/types/database.types.ts
   ```

## 2. Tạo tài khoản Quản trị viên (ADMIN) đầu tiên

1. Vào **Supabase Dashboard -> Authentication -> Users -> Add user** để tạo email/mật khẩu cho chủ cửa hàng.
   - Trigger `on_auth_user_created` sẽ tự động tạo bản ghi trong `public.user_profiles` với vai trò mặc định `SALES`.
2. Mở **SQL Editor** trên Supabase Dashboard và nâng quyền tài khoản chủ cửa hàng lên `ADMIN`:
   ```sql
   update public.user_profiles
   set role = 'ADMIN', full_name = 'Chủ cửa hàng'
   where id = '<USER_UUID_TU_AUTH_USERS>';
   ```
3. Các nhân viên bán hàng (`SALES`) và nhân viên kho (`WAREHOUSE`) sau này tạo tài khoản trên Supabase Auth, rồi Chủ cửa hàng vào mục **Nhân sự & Kiểm toán** ngay trong ứng dụng PlastiStock để gán vai trò hoặc khóa tài khoản bất cứ lúc nào.

## 3. Cấu hình Cloudflare Pages cho Production

Trong **Cloudflare Dashboard -> Workers & Pages -> plastistock -> Settings -> Environment Variables**:
- Thêm `VITE_SUPABASE_URL` = `https://<PROJECT_REF>.supabase.co`
- Thêm `VITE_SUPABASE_ANON_KEY` = khóa **Publishable / anon key** (tuyệt đối **không** dùng `service_role` key).
- **Xóa hoặc đặt `VITE_ENABLE_DEMO=false`** trên môi trường Production để tắt chế độ Demo trước khi nhân viên vận hành thật.

## 4. Checklist kiểm tra trước khi bàn giao

- [ ] Đăng nhập bằng tài khoản `ADMIN` -> Tạo danh mục, NCC, sản phẩm + quy đổi Thùng/Lốc/Cái + giá bán độc lập.
- [ ] Đăng nhập bằng tài khoản `WAREHOUSE` -> Lập 1 phiếu nhập kho -> Kiểm tra tồn kho tăng và giá vốn WAC cập nhật.
- [ ] Đăng nhập bằng tài khoản `SALES` -> Bán hàng tại quầy POS -> In thử hóa đơn nhiệt 80mm -> Kiểm tra tồn kho giảm.
- [ ] Kiểm tra `SALES` không mở được `/reports`, `/receipts`, `/users`; `WAREHOUSE` không mở được `/pos`, `/customers`, `/reports`.
- [ ] Bật sao lưu tự động (Daily Backups) trên Supabase Dashboard.
