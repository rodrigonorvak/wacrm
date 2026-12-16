import { ForbiddenError, requireRole } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function requireEmailSenderAdmin() {
  const context = await requireRole('admin');
  const admin = supabaseAdmin();
  const [platformAdminResult, featureResult] = await Promise.all([
    admin
      .from('platform_admins')
      .select('role, active')
      .eq('user_id', context.userId)
      .maybeSingle(),
    admin
      .from('account_feature_access')
      .select('enabled')
      .eq('account_id', context.accountId)
      .eq('feature_key', 'broadcasts')
      .maybeSingle(),
  ]);

  if (platformAdminResult.error || featureResult.error) {
    console.error(
      '[email-senders/access] feature lookup failed:',
      platformAdminResult.error?.message ?? featureResult.error?.message
    );
    throw new Error('Não foi possível verificar o acesso ao remetente de e-mail');
  }
  if (
    (platformAdminResult.data?.active !== true || platformAdminResult.data.role === 'collaborator') &&
    featureResult.data?.enabled !== true
  ) {
    throw new ForbiddenError('Disparos não está liberado para esta conta.');
  }

  return context;
}
