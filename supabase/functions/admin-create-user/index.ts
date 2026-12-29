import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

function buildCorsHeaders(req: Request): Record<string, string> {
  const configured = Deno.env.get('ALLOWED_ORIGIN')?.trim();
  const base: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (!configured) {
    return { ...base, 'Access-Control-Allow-Origin': '*' };
  }

  const allowedList = configured
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const requestOrigin = req.headers.get('Origin')?.trim() ?? '';
  const allowOrigin = allowedList.includes(requestOrigin) ? requestOrigin : allowedList[0];

  return {
    ...base,
    'Access-Control-Allow-Origin': allowOrigin,
    Vary: 'Origin',
  };
}

const VALID_ROLES = new Set(['ADMIN', 'SALES', 'WAREHOUSE']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9]{9,11}$/;
const CCCD_REGEX = /^[0-9]{12}$/;
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function signHmacHex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateCaptchaChallenge(): { code: string; svg: string } {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);

  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CAPTCHA_CHARS[bytes[i] % CAPTCHA_CHARS.length];
  }

  const charsSvg = code
    .split('')
    .map((ch, idx) => {
      const x = 18 + idx * 27;
      const y = 30 + ((bytes[6 + idx] % 9) - 4);
      const rot = (bytes[12 + idx] % 25) - 12;
      const fill = idx % 2 === 0 ? '#0a361d' : '#0f7a3e';
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="monospace" font-size="22" font-weight="700" fill="${fill}">${ch}</text>`;
    })
    .join('');

  const line1Y1 = 10 + (bytes[0] % 28);
  const line1Y2 = 10 + (bytes[1] % 28);
  const line2Y1 = 12 + (bytes[2] % 26);
  const line2Y2 = 12 + (bytes[3] % 26);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="184" height="46" viewBox="0 0 184 46">` +
    `<rect width="184" height="46" rx="6" fill="#eef5f0"/>` +
    `<line x1="6" y1="${line1Y1}" x2="178" y2="${line1Y2}" stroke="#b9c4ba" stroke-width="1.4"/>` +
    `<line x1="10" y1="${line2Y1}" x2="174" y2="${line2Y2}" stroke="#d92d20" stroke-opacity="0.35" stroke-width="1.2"/>` +
    charsSvg +
    `</svg>`;

  return { code, svg };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);
  const reply = (status: number, body: Record<string, unknown>) =>
    jsonResponse(status, body, corsHeaders);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return reply(405, { error: 'Phương thức không được hỗ trợ.' });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return reply(500, { error: 'Thiếu cấu hình máy chủ xác thực.' });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply(401, { error: 'Vui lòng đăng nhập trước khi thực hiện.' });
    }

    // 1. Verify caller identity using caller JWT + anon client
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData.user) {
      return reply(401, { error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    }

    // 2. Verify caller is an ACTIVE ADMIN
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile, error: profErr } = await adminClient
      .from('user_profiles')
      .select('role, is_active')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profErr || !callerProfile || !callerProfile.is_active || callerProfile.role !== 'ADMIN') {
      return reply(403, { error: 'Chỉ Quản trị viên (Admin) mới được tạo tài khoản nhân viên.' });
    }

    const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') {
      return reply(400, { error: 'Dữ liệu gửi lên không hợp lệ.' });
    }

    // Action A: Issue a fresh server-signed SVG CAPTCHA challenge
    if (raw.action === 'captcha') {
      const { code, svg } = generateCaptchaChallenge();
      const exp = Date.now() + CAPTCHA_TTL_MS;
      const sig = await signHmacHex(serviceRoleKey, `${userData.user.id}:${code}:${exp}`);
      return reply(200, {
        svg,
        token: `${exp}.${sig}`,
        expires_at: new Date(exp).toISOString(),
      });
    }

    // Action B: Verify CAPTCHA before creating staff user
    const captchaCode = typeof raw.captcha_code === 'string' ? raw.captcha_code.trim().toUpperCase() : '';
    const captchaToken = typeof raw.captcha_token === 'string' ? raw.captcha_token.trim() : '';

    if (!captchaCode || !captchaToken || !captchaToken.includes('.')) {
      return reply(400, { error: 'Vui lòng nhập mã xác nhận CAPTCHA.' });
    }

    const [expStr, sigHex] = captchaToken.split('.');
    const expNum = Number(expStr);
    if (!Number.isFinite(expNum) || !sigHex || Date.now() > expNum) {
      return reply(400, { error: 'Mã CAPTCHA đã hết hạn. Vui lòng nhấn đổi mã mới và thử lại.' });
    }

    const expectedSig = await signHmacHex(serviceRoleKey, `${userData.user.id}:${captchaCode}:${expNum}`);
    if (!timingSafeEqual(sigHex, expectedSig)) {
      return reply(400, { error: 'Mã xác nhận CAPTCHA không chính xác. Vui lòng nhập lại.' });
    }

    // 3. Validate staff fields
    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
    const password = typeof raw.password === 'string' ? raw.password : '';
    const fullName = typeof raw.full_name === 'string' ? raw.full_name.trim() : '';
    const phone = typeof raw.phone === 'string' ? raw.phone.replace(/[^0-9]/g, '') : '';
    const cccd = typeof raw.cccd === 'string' ? raw.cccd.replace(/[^0-9]/g, '') : '';
    const role = typeof raw.role === 'string' ? raw.role.trim().toUpperCase() : '';

    if (!EMAIL_REGEX.test(email)) {
      return reply(400, { error: 'Địa chỉ email không hợp lệ.' });
    }
    if (password.length < 6 || password.length > 72) {
      return reply(400, { error: 'Mật khẩu phải từ 6 đến 72 ký tự.' });
    }
    if (fullName.length < 2 || fullName.length > 100) {
      return reply(400, { error: 'Họ tên nhân viên phải từ 2 đến 100 ký tự.' });
    }
    if (!PHONE_REGEX.test(phone)) {
      return reply(400, { error: 'Số điện thoại phải gồm 9 đến 11 chữ số.' });
    }
    if (!CCCD_REGEX.test(cccd)) {
      return reply(400, { error: 'Số CCCD phải gồm đúng 12 chữ số.' });
    }
    if (!VALID_ROLES.has(role)) {
      return reply(400, { error: 'Vai trò không hợp lệ (chọn ADMIN, SALES hoặc WAREHOUSE).' });
    }

    // Check duplicate CCCD before creating auth user
    const { data: existingCccd } = await adminClient
      .from('user_profiles')
      .select('id')
      .eq('cccd', cccd)
      .maybeSingle();

    if (existingCccd) {
      return reply(409, { error: 'Số CCCD này đã được đăng ký cho một nhân viên khác.' });
    }

    // 4. Create user via Admin API (email_confirm: true -> zero confirmation emails)
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role,
        phone,
        cccd,
      },
    });

    if (createErr || !created.user) {
      const msg = createErr?.message?.toLowerCase() ?? '';
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        return reply(409, { error: 'Email này đã được sử dụng cho một tài khoản khác.' });
      }
      return reply(400, { error: 'Không thể tạo tài khoản. Vui lòng kiểm tra lại email và mật khẩu.' });
    }

    // 5. Upsert user_profiles with full_name, phone, cccd, role
    const { error: upsertErr } = await adminClient
      .from('user_profiles')
      .upsert(
        {
          id: created.user.id,
          full_name: fullName,
          phone,
          cccd,
          role,
          is_active: true,
        },
        { onConflict: 'id' },
      );

    if (upsertErr) {
      return reply(500, { error: 'Đã tạo đăng nhập nhưng lỗi khi lưu hồ sơ nhân sự (SĐT/CCCD).' });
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
        phone,
        cccd,
        role,
        is_active: true,
      },
    });

    return reply(201, {
      id: created.user.id,
      email,
      full_name: fullName,
      phone,
      cccd,
      role,
      is_active: true,
    });
  } catch {
    return reply(500, { error: 'Đã xảy ra lỗi hệ thống khi tạo tài khoản.' });
  }
});
