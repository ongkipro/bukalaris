-- ===== T-72 slice A (IAM-15, D-72): a second-factor reset of an affiliate's account is four-eyes, like a store owner's.
-- The service asks for an `mfa.reset` approval when the target holds an affiliate account; this owner-side function now refuses the
-- reset without that executed approval too, so a caller that only knows a user id cannot skip the second person. Same signature,
-- owner and grants (CREATE OR REPLACE keeps them); the body is that of 0013 with the affiliate clause added to the four-eyes condition.
CREATE OR REPLACE FUNCTION public.console_reset_user_mfa(p_actor text, p_user text, p_capability text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  IF p_capability IS NULL OR p_capability NOT IN ('accounts.support', 'staff.manage') THEN
    RAISE EXCEPTION 'unsupported capability for a second-factor reset' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF p_actor IS NULL OR p_actor = p_user OR NOT EXISTS (
    SELECT 1 FROM public.operator_grant g JOIN public.platform_operator o ON o.user_id = g.user_id
    WHERE g.user_id = p_actor AND o.deactivated_at IS NULL AND g.capability = p_capability AND (g.expires_at IS NULL OR g.expires_at > pg_catalog.now())
  ) THEN
    RAISE EXCEPTION 'the actor may not reset this second factor' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM public.platform_operator o WHERE o.user_id = p_user) <> (p_capability = 'staff.manage') THEN
    RAISE EXCEPTION 'the target is not of the class this capability serves' USING ERRCODE = 'no_data_found';
  END IF;
  -- A staff identity, a store owner and (T-72) an affiliate are reset only against a four-eyes approval that the service has just
  -- consumed (executed in the last two minutes, requested by this actor, decided by somebody else who is not the target).
  -- (The approval rows themselves are still writable by the platform login until operator identity is restricted, T-59b: this raises
  -- the bar, it does not close it.)
  IF p_capability = 'staff.manage'
     OR EXISTS (SELECT 1 FROM public.membership m WHERE m.user_id = p_user AND m.role = 'owner')
     OR EXISTS (SELECT 1 FROM public.affiliate a WHERE a.user_id = p_user) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.approval_request a
      WHERE a.action_key = CASE WHEN p_capability = 'staff.manage' THEN 'staff.mfa_reset' ELSE 'mfa.reset' END
        AND a.target_kind = CASE WHEN p_capability = 'staff.manage' THEN 'staff' ELSE 'user' END
        AND a.target_id = p_user AND a.status = 'executed' AND a.requested_by = p_actor
        AND a.decided_by IS NOT NULL AND a.decided_by <> p_actor AND a.decided_by <> p_user
        AND a.executed_at > pg_catalog.now() - interval '2 minutes'
    ) THEN
      RAISE EXCEPTION 'this second-factor reset needs an executed four-eyes approval' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  DELETE FROM public.two_factor WHERE user_id = p_user;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public."user" SET two_factor_enabled = false WHERE id = p_user;
  DELETE FROM public.session WHERE user_id = p_user;
  RETURN n;
END
$$;
