import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Checks whether an external email delivery provider is configured.
 * @returns {boolean}
 */
export function isEmailConfigured() {
  if (env.email.provider === 'resend') {
    return Boolean(env.email.resendApiKey && env.email.from);
  }
  if (env.email.provider === 'webhook') {
    return Boolean(env.email.webhookUrl && env.email.from);
  }
  return false;
}

/**
 * Builds the password reset URL for the admin frontend.
 * @param {string} resetToken
 * @returns {string}
 */
function buildResetUrl(resetToken) {
  const defaultOrigin = env.frontendUrl.split(',')[0].trim();
  const baseUrl =
    env.email.adminResetPasswordUrl || `${defaultOrigin}/admin/reset-password`;
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}token=${encodeURIComponent(resetToken)}`;
}

/**
 * Sends a password reset email using the configured provider.
 * When no provider is configured, logs a non-sensitive warning and returns delivered=false.
 *
 * @param {{ to: string, name?: string | null, resetToken: string, expiresInMinutes: number }} params
 * @returns {Promise<{ delivered: boolean, provider: string, reason?: string }>}
 */
export async function sendPasswordResetEmail({
  to,
  name,
  resetToken,
  expiresInMinutes,
}) {
  if (!isEmailConfigured()) {
    const recipientDomain = to.includes('@') ? to.split('@')[1] : 'unknown';
    logger.warn(
      'Password reset requested, but email provider is not configured. Configure EMAIL_PROVIDER and credentials to send emails.',
      { provider: env.email.provider, recipientDomain }
    );
    return {
      delivered: false,
      provider: env.email.provider,
      reason: 'Email provider is not configured',
    };
  }

  const resetUrl = buildResetUrl(resetToken);
  const displayName = name || 'Admin';
  const subject = 'GlowGel Admin Password Reset';
  const text = [
    `Hello ${displayName},`,
    '',
    'We received a request to reset your GlowGel Admin password.',
    `Use the link below within ${expiresInMinutes} minutes to set a new password:`,
    resetUrl,
    '',
    'If you did not request this reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <p>Hello ${displayName},</p>
    <p>We received a request to reset your GlowGel Admin password.</p>
    <p>Click the link below within <strong>${expiresInMinutes} minutes</strong> to set a new password:</p>
    <p><a href="${resetUrl}">Reset Admin Password</a></p>
    <p>If you did not request this reset, you can safely ignore this email.</p>
  `.trim();

  if (env.email.provider === 'resend') {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.email.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.email.from,
        to: [to],
        subject,
        text,
        html,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unknown error');
      logger.error('Resend email delivery failed', {
        status: response.status,
        error: errorText,
      });
      throw new Error('Failed to deliver password reset email');
    }

    return { delivered: true, provider: 'resend' };
  }

  if (env.email.provider === 'webhook') {
    const headers = {
      'Content-Type': 'application/json',
    };
    if (env.email.webhookSecret) {
      headers['X-Webhook-Secret'] = env.email.webhookSecret;
    }

    const response = await fetch(env.email.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: env.email.from,
        to,
        subject,
        text,
        html,
        resetUrl,
        expiresInMinutes,
      }),
    });

    if (!response.ok) {
      logger.error('Webhook email delivery failed', {
        status: response.status,
      });
      throw new Error('Failed to deliver password reset email');
    }

    return { delivered: true, provider: 'webhook' };
  }

  return {
    delivered: false,
    provider: env.email.provider,
    reason: 'Unsupported email provider',
  };
}
