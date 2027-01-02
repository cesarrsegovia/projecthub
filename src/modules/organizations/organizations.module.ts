import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BackgroundModule } from '../../common/background/index.js';
import { DatabaseModule } from '../../common/database/index.js';
import { MailModule } from '../../common/mail/index.js';
import { ActivityModule } from '../activity/index.js';
import { IdentityModule } from '../identity/index.js';
import { ArchiveOrganizationUseCase } from './application/archive-organization.use-case.js';
import { CreateOrganizationUseCase } from './application/create-organization.use-case.js';
import { GetOrganizationUseCase } from './application/get-organization.use-case.js';
import { AcceptInvitationUseCase } from './application/invitations/accept-invitation.use-case.js';
import { BackedInvitationsService } from './application/invitations/backed-invitations.service.js';
import { CreateInvitationUseCase } from './application/invitations/create-invitation.use-case.js';
import { InviteeAnonymizationService } from './application/invitations/invitee-anonymization.service.js';
import { InvitationMailer } from './application/invitations/invitation-mailer.js';
import { ListInvitationsUseCase } from './application/invitations/list-invitations.use-case.js';
import { PendingInvitationService } from './application/invitations/pending-invitation.service.js';
import { PreviewInvitationUseCase } from './application/invitations/preview-invitation.use-case.js';
import { ReceivedInvitationService } from './application/invitations/received-invitation.service.js';
import { RejectInvitationUseCase } from './application/invitations/reject-invitation.use-case.js';
import { ResendInvitationUseCase } from './application/invitations/resend-invitation.use-case.js';
import { RevokeInvitationUseCase } from './application/invitations/revoke-invitation.use-case.js';
import { ListOrganizationsUseCase } from './application/list-organizations.use-case.js';
import { ChangeMemberRoleUseCase } from './application/members/change-member-role.use-case.js';
import { LastOwnerService } from './application/members/last-owner.service.js';
import { ListMembersUseCase } from './application/members/list-members.use-case.js';
import { MemberProfilesService } from './application/members/member-profiles.service.js';
import { MembershipRevocationService } from './application/members/membership-revocation.service.js';
import { OrganizationMembersService } from './application/members/organization-members.service.js';
import { UserOrganizationsService } from './application/members/user-organizations.service.js';
import { OrganizationAccessService } from './application/organization-access.service.js';
import { OrganizationArchivingService } from './application/organization-archiving.service.js';
import { RestoreOrganizationUseCase } from './application/restore-organization.use-case.js';
import { UpdateOrganizationUseCase } from './application/update-organization.use-case.js';
import { InvitationsController } from './http/invitations.controller.js';
import { MembersController } from './http/members.controller.js';
import { OrganizationGuard } from './http/organization.guard.js';
import { OrganizationsController } from './http/organizations.controller.js';
import { ReceivedInvitationsController } from './http/received-invitations.controller.js';
import { Invitation } from './persistence/invitation.entity.js';
import { InvitationsRepository } from './persistence/invitations.repository.js';
import { OrganizationMembership } from './persistence/organization-membership.entity.js';
import { OrganizationMembershipsRepository } from './persistence/organization-memberships.repository.js';
import { Organization } from './persistence/organization.entity.js';
import { OrganizationsRepository } from './persistence/organizations.repository.js';

// Not global: it uses `BackgroundTasks`, and the database could then close
// before the tasks finish.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Organization,
      OrganizationMembership,
      Invitation,
    ]),
    BackgroundModule,
    DatabaseModule,
    MailModule,
    ActivityModule,
    IdentityModule,
  ],
  controllers: [
    OrganizationsController,
    MembersController,
    InvitationsController,
    ReceivedInvitationsController,
  ],
  providers: [
    AcceptInvitationUseCase,
    ArchiveOrganizationUseCase,
    BackedInvitationsService,
    ChangeMemberRoleUseCase,
    CreateInvitationUseCase,
    CreateOrganizationUseCase,
    GetOrganizationUseCase,
    InvitationMailer,
    InvitationsRepository,
    InviteeAnonymizationService,
    LastOwnerService,
    ListInvitationsUseCase,
    ListMembersUseCase,
    ListOrganizationsUseCase,
    MemberProfilesService,
    MembershipRevocationService,
    OrganizationAccessService,
    OrganizationArchivingService,
    OrganizationGuard,
    OrganizationMembersService,
    OrganizationMembershipsRepository,
    OrganizationsRepository,
    PendingInvitationService,
    PreviewInvitationUseCase,
    ReceivedInvitationService,
    RejectInvitationUseCase,
    ResendInvitationUseCase,
    RestoreOrganizationUseCase,
    RevokeInvitationUseCase,
    UpdateOrganizationUseCase,
    UserOrganizationsService,
  ],
  exports: [
    InviteeAnonymizationService,
    LastOwnerService,
    MembershipRevocationService,
    OrganizationAccessService,
    OrganizationArchivingService,
    OrganizationGuard,
    OrganizationMembersService,
    UserOrganizationsService,
  ],
})
export class OrganizationsModule {}
