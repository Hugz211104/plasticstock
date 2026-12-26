import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const VALID_ROLES = new Set(['ADMIN', 'SALES', 'WAREHOUSE']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Phương thức không được hỗ trợ.' });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return jsonResponse(500, { error: 'Thiếu cấu hình máy chủ xác thực.' });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return jsonResponse(401, { error: 'Vui lòng đăng nhập trước khi thực hiện.' });
    }

    // 1. Verify caller identity using caller JWT + anon client
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResponse(401, { error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    }

    // 2. Verify caller is an ACTIVE ADMIN using service-role client
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile, error: profErr } = await adminClient
      .from('user_profiles')
      .select('role, is_active')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profErr || !callerProfile || !callerProfile.is_active || callerProfile.role !== 'ADMIN') {
      return jsonResponse(403, { error: 'Chỉ Quản trị viên (Admin) mới được tạo tài khoản nhân viên.' });
    }

    // 3. Validate payload
    const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') {
      return jsonResponse(400, { error: 'Dữ liệu gửi lên không hợp lệ.' });
    }

    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
    const password = typeof raw.password === 'string' ? raw.password : '';
    const fullName = typeof raw.full_name === 'string' ? raw.full_name.trim() : '';
    const role = typeof raw.role === 'string' ? raw.role.trim().toUpperCase() : '';

    if (!EMAIL_REGEX.test(email)) {
      return jsonResponse(400, { error: 'Địa chỉ email không hợp lệ.' });
    }
    if (password.length < 6 || password.length > 72) {
      return jsonResponse(400, { error: 'Mật khẩu phải từ 6 đến 72 ký tự.' });
    }
    if (fullName.length < 2 || fullName.length > 100) {
      return jsonResponse(400, { error: 'Họ tên nhân viên phải từ 2 đến 100 ký tự.' });
    }
    if (!VALID_ROLES.has(role)) {
      return jsonResponse(400, { error: 'Vai trò không hợp lệ (chọn ADMIN, SALES hoặc WAREHOUSE).' });
    }

    // 4. Create user via Admin API with email_confirm: true (no confirmation email sent -> zero bounces)
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role,
      },
    });

    if (createErr || !created.user) {
      const msg = createErr?.message?.toLowerCase() ?? '';
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        return jsonResponse(409, { error: 'Email này đã được sử dụng cho một tài khoản khác.' });
      }
      return jsonResponse(400, { error: 'Không thể tạo tài khoản. Vui lòng kiểm tra lại email và mật khẩu.' });
    }

    // 5. Ensure user_profiles row has exact full_name, role, is_active
    const { error: upsertErr } = await adminClient
      .from('user_profiles')
      .upsert(
        {
          id: created.user.id,
          full_name: fullName,
          role,
          is_active: true,
        },
        { onConflict: 'id' },
      );

    if (upsertErr) {
      return jsonResponse(500, { error: 'Đã tạo đăng nhập nhưng lỗi khi gán vai trò nhân sự.' });
    }

    // 6. Record audit log
    await adminClient.from('audit_logs').insert({
      actor_id: userData.user.id,
      action: 'user.create',
      entity_type: 'user_profiles',
      entity_id: created.user.id,
      after_data: {
        email,
        full_name: fullName,
        role,
        is_active: true,
      },
    });

    return jsonResponse(201, {
      id: created.user.id,
      email,
      full_name: fullName,
      role,
      is_active: true,
    });
  } catch {
    return jsonResponse(500, { error: 'Đã xảy ra lỗi hệ thống khi tạo tài khoản.' });
  }
});
