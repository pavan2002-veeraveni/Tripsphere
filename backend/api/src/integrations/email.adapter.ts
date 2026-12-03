import { logger } from '../config/logger';
import { env } from '../config/env';
import { v4 as uuidv4 } from 'uuid';

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  templateCode?: string;
}

export interface EmailSendResult {
  provider: string;
  messageId: string;
  delivered: boolean;
  mocked: boolean;
}

export interface EmailProviderAdapter {
  sendEmail(msg: EmailMessage): Promise<EmailSendResult>;
  healthCheck(): Promise<{ healthy: boolean; mode: string }>;
}

/**
 * Mock SMTP Adapter for local development and testing.
 * Logs outgoing messages cleanly without requiring external SMTP relays.
 */
export class MockSmtpEmailAdapter implements EmailProviderAdapter {
  async sendEmail(msg: EmailMessage): Promise<EmailSendResult> {
    const messageId = `mock_msg_${uuidv4().slice(0, 12)}`;
    logger.info(
      {
        adapter: env.EMAIL_PROVIDER,
        from: env.EMAIL_FROM,
        to: msg.to,
        subject: msg.subject,
        messageId,
        mocked: true,
      },
      'Mock SMTP email dispatched'
    );
    return {
      provider: env.EMAIL_PROVIDER,
      messageId,
      delivered: true,
      mocked: true,
    };
  }

  async healthCheck(): Promise<{ healthy: boolean; mode: string }> {
    return { healthy: true, mode: 'mock-smtp' };
  }
}

export const emailAdapter: EmailProviderAdapter = new MockSmtpEmailAdapter();
