import { unread } from '@/server/messages.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'loggedIn', beforePasswordChange: true }, async ({ actor }) => ({
  kind: actor.kind, name: actor.name, loginName: actor.loginName, email: actor.email, mustChangePassword: actor.mustChangePassword,
  language: actor.language, memberType: actor.memberType, isSuper: actor.isSuper, access: actor.permissions,
  openedByAdmin: actor.switchAdminId !== null, newMessages: await unread(actor),
}));
