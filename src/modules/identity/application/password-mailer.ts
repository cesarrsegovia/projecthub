import { Injectable } from '@nestjs/common';
import { BackgroundTasks } from '../../../common/background/index.js';
import { AppConfigService } from '../../../common/config/index.js';
import { Mailer } from '../../../common/mail/index.js';

/**
 * Never uses the name of the person: anyone can register the email of someone
 * else, and would choose part of a text that ProjectHub sends them.
 */
@Injectable()
export class PasswordMailer {
  private readonly appUrl: string;

  constructor(
    config: AppConfigService,
    private readonly mailer: Mailer,
    private readonly backgroundTasks: BackgroundTasks,
  ) {
    this.appUrl = config.appUrl;
  }

  async sendResetLink(to: string, token: string): Promise<void> {
    await this.mailer.send({
      to,
      subject: 'Recuperá tu contraseña de ProjectHub',
      // In the fragment, which browsers send neither to servers nor as Referer.
      text: `Hola:

Recibimos un pedido para recuperar la contraseña de tu cuenta de ProjectHub. Para elegir una nueva, abrí este enlace:

${this.appUrl}/reset-password#token=${token}

El enlace dura 30 minutos y se puede usar una sola vez. Si pedís otro, este deja de servir.

Si no lo pediste, ignorá este correo y no compartas el enlace: tu contraseña no cambió.
`,
    });
  }

  /** In the background: the change stands even if the email fails. */
  notifyPasswordChanged(to: string): void {
    this.backgroundTasks.run('password-changed-email', () =>
      this.mailer.send({
        to,
        subject: 'Tu contraseña de ProjectHub cambió',
        text: `Hola:

La contraseña de tu cuenta de ProjectHub se cambió y cerramos las demás sesiones abiertas.

Si fuiste vos, no tenés que hacer nada.

Si no fuiste vos, recuperá tu contraseña cuanto antes desde la pantalla de inicio de sesión: ${this.appUrl}
`,
      }),
    );
  }
}
