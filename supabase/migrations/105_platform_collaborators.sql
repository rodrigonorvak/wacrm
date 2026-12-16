-- Colaboradores do painel mestre: cada um só com as áreas liberadas pelo dono.

-- Compared as text below: a new enum value cannot be used in the transaction
-- that creates it.
ALTER TYPE public.platform_admin_role ADD VALUE IF NOT EXISTS 'collaborator';

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS areas TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.platform_admins DROP CONSTRAINT IF EXISTS platform_admins_areas_check;
ALTER TABLE public.platform_admins ADD CONSTRAINT platform_admins_areas_check
  CHECK (areas <@ ARRAY['results', 'users', 'scripts', 'notifications', 'requests', 'flows', 'ads']::TEXT[]);

-- The platform always keeps one active owner, whatever path removes the row.
CREATE OR REPLACE FUNCTION public.keep_last_platform_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.role::TEXT = 'super_admin' AND OLD.active
     AND (TG_OP = 'DELETE' OR NEW.role::TEXT <> 'super_admin' OR NOT NEW.active) THEN
    -- Two owners removing each other at the same time wait in line here.
    PERFORM pg_advisory_xact_lock(hashtext('keep_last_platform_owner'));
    IF NOT EXISTS (
      SELECT 1 FROM public.platform_admins
      WHERE role::TEXT = 'super_admin' AND active AND user_id <> OLD.user_id
    ) THEN
      RAISE EXCEPTION 'The last platform owner cannot be removed';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.keep_last_platform_owner() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.keep_last_platform_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS keep_last_platform_owner ON public.platform_admins;
CREATE TRIGGER keep_last_platform_owner
  BEFORE UPDATE OR DELETE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.keep_last_platform_owner();

-- A collaborator has no CRM account: without account_id, is_account_member()
-- is false everywhere and no client content is reachable.
ALTER TABLE public.profiles ALTER COLUMN account_id DROP NOT NULL;

-- Same as 057, plus the collaborator branch.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_avatar_url TEXT;
  v_account_id UUID;
  v_provision_account_id UUID;
  v_provision_role TEXT;
  v_company TEXT;
  v_phone TEXT;
BEGIN
  v_full_name := COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), NEW.email, '');
  v_avatar_url := COALESCE(
    NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''),
    NULLIF(NEW.raw_user_meta_data->>'picture', ''),
    NULLIF(NEW.raw_user_meta_data->>'image_url', ''),
    CASE
      WHEN NEW.email IS NOT NULL THEN
        'https://www.gravatar.com/avatar/' || md5(lower(trim(NEW.email))) || '?d=mp&s=256'
      ELSE NULL
    END
  );
  v_company := NULLIF(NEW.raw_user_meta_data->>'company', '');
  v_phone := NULLIF(NEW.raw_user_meta_data->>'phone', '');

  -- Only the server writes raw_app_meta_data.
  IF NEW.raw_app_meta_data->>'platform_collaborator' = 'true' THEN
    INSERT INTO public.profiles (
      user_id, full_name, email, avatar_url, account_id, account_role, access_status
    ) VALUES (
      NEW.id, v_full_name, NEW.email, v_avatar_url, NULL, 'viewer', 'approved'
    );
    RETURN NEW;
  END IF;

  IF NULLIF(NEW.raw_app_meta_data->>'member_provisioning_account_id', '') IS NOT NULL THEN
    v_provision_account_id := (NEW.raw_app_meta_data->>'member_provisioning_account_id')::UUID;
    v_provision_role := NEW.raw_app_meta_data->>'member_provisioning_role';

    IF v_provision_role NOT IN ('admin', 'agent', 'viewer') THEN
      RAISE EXCEPTION 'Invalid provisioned account role';
    END IF;

    PERFORM 1 FROM public.accounts WHERE id = v_provision_account_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Provisioning target account not found';
    END IF;

    INSERT INTO public.profiles (
      user_id, full_name, email, avatar_url, account_id, account_role, access_status
    ) VALUES (
      NEW.id, v_full_name, NEW.email, v_avatar_url,
      v_provision_account_id, v_provision_role::account_role_enum, 'approved'
    );
    RETURN NEW;
  END IF;

  INSERT INTO public.accounts (name, owner_user_id)
  VALUES (COALESCE(v_company, NULLIF(v_full_name, ''), NEW.email, 'My account'), NEW.id)
  RETURNING id INTO v_account_id;

  INSERT INTO public.profiles (
    user_id, full_name, email, avatar_url, account_id, account_role, access_status
  ) VALUES (
    NEW.id, v_full_name, NEW.email, v_avatar_url, v_account_id, 'owner', 'pending'
  );

  INSERT INTO public.account_creation_requests (
    user_id, account_id, full_name, email, company, phone
  ) VALUES (
    NEW.id, v_account_id, v_full_name, NEW.email,
    COALESCE(v_company, ''), COALESCE(v_phone, '')
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to bootstrap account/profile for user %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
