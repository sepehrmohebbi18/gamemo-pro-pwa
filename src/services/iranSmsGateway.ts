import { db } from '../db/schema';
import { normalizeIranMobile } from '../utils/persian';

export type SmsTemplateEvent = 'INVOICE_RECEIPT' | 'DEBT_REMINDER' | 'WALLET_CHARGE';

export interface SmsSendResult {
  sent: boolean;
  reason: string;
  normalizedMobile: string;
}

// طبق بخش ۱۴ راهنمای توسعه‌دهنده، اتصال پیامک تا زمان دستور جدید کارفرما غیرفعال نگه داشته می‌شود.
export async function sendIranSms(
  mobile: string,
  event: SmsTemplateEvent,
  tokens: Record<string, string>
): Promise<SmsSendResult> {
  const normalizedMobile = normalizeIranMobile(mobile);
  const settings = await db.appSettings.get('default');

  if (!settings?.smsGatewayEnabled) {
    return {
      sent: false,
      reason: 'گیت‌وی پیامک طبق تنظیمات فعلی غیرفعال است (در انتظار تأیید کارفرما)',
      normalizedMobile
    };
  }

  void event;
  void tokens;

  return {
    sent: false,
    reason: 'نیازمند تنظیم کلید API در سرور امن',
    normalizedMobile
  };
}
