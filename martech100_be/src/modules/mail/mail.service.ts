import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailOtpPurpose } from '@prisma/client';
import nodemailer, { type Transporter } from 'nodemailer';

export interface SendOtpEmailParams {
  to: string;
  code: string;
  purpose: EmailOtpPurpose;
  expiresMinutes: number;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(private readonly configService: ConfigService) {}

  async sendOtpEmail({
    to,
    code,
    purpose,
    expiresMinutes,
  }: SendOtpEmailParams): Promise<void> {
    const isRegister = purpose === EmailOtpPurpose.REGISTER;
    const subject = isRegister
      ? `[Martech100] Mã xác thực đăng ký tài khoản: ${code}`
      : `[Martech100] Mã xác thực đặt lại mật khẩu: ${code}`;
    const actionText = isRegister
      ? 'đăng ký tài khoản Martech100'
      : 'đặt lại mật khẩu tài khoản Martech100';

    const text = [
      `Xin chào,`,
      ``,
      `Mã xác thực 6 số để ${actionText} của bạn là: ${code}`,
      `Mã có hiệu lực trong ${expiresMinutes} phút. Tuyệt đối không chia sẻ mã này cho người khác.`,
      ``,
      `Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.`,
      `Martech100 Control Center`,
    ].join('\n');

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; background:#f4f7fb; padding:32px 16px; color:#0f172a;">
        <div style="max-width:480px; margin:0 auto; background:#ffffff; border-radius:16px; border:1px solid #e2e8f0; padding:28px 24px;">
          <div style="font-size:13px; font-weight:700; letter-spacing:0.06em; color:#2563eb; text-transform:uppercase; margin-bottom:8px;">
            Martech100 Control Center
          </div>
          <h1 style="font-size:20px; font-weight:700; margin:0 0 12px; color:#0f172a;">
            ${isRegister ? 'Xác thực email đăng ký' : 'Khôi phục mật khẩu'}
          </h1>
          <p style="font-size:14px; line-height:1.6; margin:0 0 20px; color:#334155;">
            Vui lòng nhập mã xác thực 6 chữ số bên dưới để ${actionText}:
          </p>
          <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:12px; padding:16px; text-align:center; margin:0 0 20px;">
            <span style="font-size:30px; font-weight:800; letter-spacing:0.28em; color:#1d4ed8; font-family:monospace;">
              ${code}
            </span>
          </div>
          <p style="font-size:13px; line-height:1.5; margin:0 0 8px; color:#475569;">
            Mã có hiệu lực trong <strong>${expiresMinutes} phút</strong>. Tuyệt đối không chia sẻ mã này với bất kỳ ai.
          </p>
          <p style="font-size:12px; line-height:1.5; margin:0; color:#64748b;">
            Nếu bạn không thực hiện yêu cầu này, bạn có thể bỏ qua email một cách an toàn.
          </p>
        </div>
      </div>
    `.trim();

    const host = this.configService.get<string>('mail.host');
    if (!host) {
      if (this.configService.get<string>('nodeEnv') === 'production') {
        throw new ServiceUnavailableException(
          'Dịch vụ gửi email chưa được cấu hình trên máy chủ.',
        );
      }
      this.logger.warn(
        `[DEV MAIL] SMTP_HOST chưa cấu hình — OTP (${purpose}) cho ${to}: ${code} (hết hạn sau ${expiresMinutes} phút)`,
      );
      return;
    }

    const transporter = this.getTransporter(host);
    const from = this.configService.get<string>('mail.from');
    await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
    });
  }

  private getTransporter(host: string): Transporter {
    if (this.transporter) return this.transporter;
    const port = this.configService.get<number>('mail.port') ?? 587;
    const secure = this.configService.get<boolean>('mail.secure') ?? false;
    const user = this.configService.get<string>('mail.user');
    const pass = this.configService.get<string>('mail.pass');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(user && pass ? { auth: { user, pass } } : {}),
    });
    return this.transporter;
  }
}
