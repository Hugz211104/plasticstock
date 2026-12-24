import type { AuthError, PostgrestError } from '@supabase/supabase-js';

export interface AppError {
  code: string;
  userMessage: string;
  isAuthExpired: boolean;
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
      case '42501':
        return {
          code: error.code,
          userMessage: 'Bạn không có quyền thực hiện thao tác này.',
          isAuthExpired: false,
        };
      case 'P0001':
        return {
          code: error.code,
          userMessage: error.hint || 'Yêu cầu vi phạm quy tắc nghiệp vụ kho.',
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
