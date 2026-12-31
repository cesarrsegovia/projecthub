import { Injectable } from '@nestjs/common';
import { BackgroundTasks } from '../../../../common/background/index.js';
import { AppConfigService } from '../../../../common/config/index.js';
import { Mailer } from '../../../../common/mail/index.js';

/**
 * Never uses the name of the organization nor of who invites: they choose them,
 * and would write part of a text that ProjectHub sends to strangers.
 */
@Injectable()
export class InvitationMailer {
  private readonly appUrl: string;

  constructor(
    config: AppConfigService,
    private readonly mailer: Mailer,
    private readonly backgroundTasks: BackgroundTasks,
  ) {
    this.appUrl = config.appUrl;
  }

  /**
   * Call it after the COMMIT. In the background: the invitation stands even if
   * the email fails, and can be sent again.
   */
  sendLink(to: string, token: string): void {
    this.backgroundTasks.run('invitation-email', () =>
      this.mailer.send({
        to,
        subject: 'Te invitaron a una organización en ProjectHub',
        // In the fragment, which browsers send neither to servers nor as Referer.
        text: `Hola:

Te invitaron a sumarte a una organización en ProjectHub. Para ver cuál es y quién te invita, y aceptar o rechazar la invitación, abrí este enlace:

${this.appUrl}/invitations#token=${token}

El enlace vence a los 7 días. Si te vuelven a enviar la invitación, este deja de servir.

Si no esperabas esta invitación, podés ignorar este correo. No compartas el enlace.
`,
      }),
    );
  }
}
