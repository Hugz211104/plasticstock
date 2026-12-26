import type { AuthError, PostgrestError } from '@supabase/supabase-js';

export interface AppError {
  code: string;
  userMessage: string;
  isAuthExpired: boolean;
}

/**
 * Curated Vietnamese messages for stable uppercase domain error tokens raised by RPCs/triggers.
 * Raw PostgreSQL `error.message` or `error.details` strings are NEVER exposed to end users.
 */
const DOMAIN_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Bạn không có quyền thực hiện thao tác này hoặc tài khoản đã bị vô hiệu hóa.',
  ACCOUNT_ACTIVATION_RESTRICTED: 'Trạng thái kích hoạt tài khoản chỉ được thay đổi qua quản trị Supabase.',
  IDEMPOTENCY_KEY_REQUIRED: 'Thiếu khóa chống trùng lặp giao dịch. Vui lòng thử lại.',
  IDEMPOTENCY_KEY_CONFLICT: 'Khóa giao dịch đã được sử dụng cho một yêu cầu khác. Vui lòng tải lại và thử lại.',
  IDEMPOTENCY_KEY_IN_PROGRESS: 'Yêu cầu đang được xử lý. Vui lòng chờ trong giây lát rồi thử lại.',
  IDEMPOTENCY_KEY_CONTENTION: 'Hệ thống đang bận xử lý yêu cầu đồng thời. Vui lòng thử lại.',
  IDEMPOTENCY_COMPLETE_FAILED: 'Không thể hoàn tất ghi nhận giao dịch. Vui lòng thử lại.',
  DUPLICATE_REFUND: 'Khoản thanh toán này đã được hoàn hoặc đảo trước đó.',
  DOCUMENT_ALREADY_REVERSED: 'Chứng từ này đã được đảo trước đó.',
  PAYMENT_BALANCE_DRIFT: 'Phát hiện sai lệch số dư thanh toán trên chứng từ. Vui lòng kiểm tra đối soát trước khi tiếp tục.',
  PAYMENT_LINK_MISMATCH: 'Liên kết chứng từ của khoản thanh toán không nhất quán.',
  CANNOT_REVERSE_REVERSAL: 'Không thể đảo một giao dịch hoàn hoặc đảo.',
  LINKED_PAYMENTS_EXIST: 'Chứng từ còn khoản thanh toán chưa hoàn/đảo.',
  INSUFFICIENT_STOCK: 'Không đủ tồn kho để hoàn tất giao dịch.',
  REVERSAL_VALUE_UNDERFLOW: 'Không thể đảo chứng từ vì giá trị tồn kho còn lại nhỏ hơn giá trị cần đảo.',
  DOCUMENT_NOT_FOUND: 'Không tìm thấy chứng từ yêu cầu.',
  PAYMENT_NOT_FOUND: 'Không tìm thấy khoản thanh toán yêu cầu.',
  INVALID_DOCUMENT_STATUS: 'Trạng thái chứng từ hiện tại không cho phép thực hiện thao tác này.',
  EMPTY_DOCUMENT: 'Chứng từ chưa có dòng hàng hóa nào.',
  ADJUST_REASON_REQUIRED: 'Phiếu điều chỉnh bắt buộc phải có lý do.',
  ADJUST_COST_REQUIRED: 'Phiếu điều chỉnh tăng khi tồn kho bằng 0 cần nhập đơn giá vốn hợp lệ.',
  REASON_REQUIRED: 'Vui lòng nhập lý do thực hiện thao tác.',
  FRACTIONAL_QUANTITY_NOT_ALLOWED: 'Mã hàng này không cho phép số lượng lẻ cho đơn vị đã chọn.',
  POSITIVE_QUANTITY_REQUIRED: 'Số lượng phải lớn hơn 0.',
  MISSING_UNIT_CONVERSION: 'Chưa cấu hình quy đổi đơn vị cho mã hàng đã chọn.',
  INVALID_PURCHASE_UNIT: 'Đơn vị tính đã chọn chưa được bật cho nhập hàng.',
  INVALID_SALES_UNIT: 'Đơn vị tính đã chọn chưa được bật cho bán hàng.',
  INVALID_MOVEMENT_DELTA: 'Biến động tồn kho không hợp lệ.',
  MISSING_SELLING_PRICE: 'Chưa cấu hình giá bán cho đơn vị tính đã chọn.',
  DISCOUNT_EXCEEDS_LINE: 'Chiết khấu dòng không được vượt quá thành tiền.',
  INVALID_INITIAL_PAYMENT: 'Thông tin thanh toán ban đầu không hợp lệ.',
  CREDIT_CUSTOMER_REQUIRED: 'Đơn bán chịu hoặc thanh toán một phần bắt buộc chọn khách hàng.',
  INVALID_PAYMENT_AMOUNT: 'Số tiền thanh toán phải lớn hơn 0.',
  INVALID_PAYMENT_METHOD: 'Phương thức thanh toán không được để trống.',
  OVERPAYMENT_NOT_ALLOWED: 'Số tiền thanh toán vượt quá công nợ còn lại.',
  BASE_UNIT_LOCKED: 'Không thể đổi đơn vị cơ bản sau khi mã hàng đã có lịch sử sổ kho.',
  DOCUMENT_IMMUTABLE: 'Chứng từ đã ghi sổ hoặc đã khóa nên không thể chỉnh sửa trực tiếp.',
  DOCUMENT_ITEMS_IMMUTABLE: 'Không thể thay đổi dòng hàng hóa khi chứng từ không còn ở trạng thái nháp.',
  INVALID_ROLE: 'Vai trò tài khoản không hợp lệ.',
  INVALID_FULL_NAME: 'Họ tên không được để trống.',
  INVALID_PHONE: 'Số điện thoại phải gồm 9 đến 11 chữ số.',
  INVALID_CCCD: 'Số CCCD phải gồm đúng 12 chữ số.',
  USER_NOT_FOUND: 'Không tìm thấy tài khoản nhân sự.',
};

const RAW_SQL_HINT_PATTERN = /\b(select|insert|update|delete|relation|column|constraint|syntax|table|schema)\b/i;

function resolveDomainMessage(token: string, hint: string | null | undefined): string | null {
  const fallback = DOMAIN_ERROR_MESSAGES[token];
  if (!fallback) return null;
  if (hint && hint.trim().length > 0 && !RAW_SQL_HINT_PATTERN.test(hint)) {
    return hint.trim();
  }
  return fallback;
}

function isPostgrestError(error: unknown): error is PostgrestError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    'message' in error &&
    'details' in error
  );
}

function isAuthError(error: unknown): error is AuthError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    '__isAuthError' in error
  );
}

export function isSessionExpiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const status = 'status' in error && typeof error.status === 'number' ? error.status : undefined;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message.toLowerCase() : '';

  return (
    status === 401 ||
    code === 'PGRST301' ||
    code === 'session_expired' ||
    code === 'refresh_token_not_found' ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt') ||
    message.includes('session not found') ||
    message.includes('refresh token')
  );
}

export function mapAppError(error: unknown): AppError {
  if (isSessionExpiredError(error)) {
    return {
      code: 'SESSION_EXPIRED',
      userMessage: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      isAuthExpired: true,
    };
  }

  if (isPostgrestError(error)) {
    const token = error.message.trim();
    const domainMessage = resolveDomainMessage(token, error.hint);
    if (domainMessage) {
      return {
        code: token,
        userMessage: domainMessage,
        isAuthExpired: false,
      };
    }

    switch (error.code) {
      case '23505':
        return {
          code: error.code,
          userMessage: 'Mã hoặc dữ liệu này đã tồn tại trong hệ thống.',
          isAuthExpired: false,
        };
      case '23503':
        return {
          code: error.code,
          userMessage: 'Dữ liệu đang được liên kết, không thể xóa hoặc thay đổi.',
          isAuthExpired: false,
        };
      case '23514':
        return {
          code: error.code,
          userMessage: 'Dữ liệu không hợp lệ hoặc vi phạm ràng buộc tồn kho.',
          isAuthExpired: false,
        };
      case '40001':
        return {
          code: error.code,
          userMessage: 'Xung đột đồng thời khi xử lý giao dịch. Vui lòng thử lại.',
          isAuthExpired: false,
        };
      case '42501':
        return {
          code: error.code,
          userMessage: 'Bạn không có quyền thực hiện thao tác này.',
          isAuthExpired: false,
        };
      case 'P0001':
        return {
          code: error.code,
          userMessage: 'Yêu cầu vi phạm quy tắc nghiệp vụ kho.',
          isAuthExpired: false,
        };
      case 'P0002':
        return {
          code: error.code,
          userMessage: 'Không tìm thấy bản ghi yêu cầu.',
          isAuthExpired: false,
        };
      case 'PGRST116':
        return {
          code: error.code,
          userMessage: 'Không tìm thấy bản ghi yêu cầu.',
          isAuthExpired: false,
        };
      default:
        return {
          code: error.code || 'DB_ERROR',
          userMessage: 'Đã xảy ra lỗi khi truy vấn cơ sở dữ liệu. Vui lòng thử lại.',
          isAuthExpired: false,
        };
    }
  }

  if (isAuthError(error)) {
    const msg = error.message.toLowerCase();
    if (msg.includes('invalid login credentials')) {
      return {
        code: 'INVALID_CREDENTIALS',
        userMessage: 'Email hoặc mật khẩu không chính xác.',
        isAuthExpired: false,
      };
    }
    if (msg.includes('email not confirmed')) {
      return {
        code: 'EMAIL_NOT_CONFIRMED',
        userMessage: 'Tài khoản chưa được xác nhận email. Vui lòng liên hệ chủ cửa hàng.',
        isAuthExpired: false,
      };
    }
    return {
      code: error.code ?? 'AUTH_ERROR',
      userMessage: 'Không thể xác thực tài khoản. Vui lòng thử lại.',
      isAuthExpired: false,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    userMessage: 'Đã xảy ra lỗi ngoài ý muốn. Vui lòng thử lại sau.',
    isAuthExpired: false,
  };
}

export function logDiagnosticError(context: string, error: unknown): void {
  if (import.meta.env.DEV) {
    console.error(`[PlastiStock:${context}]`, error);
  }
}
