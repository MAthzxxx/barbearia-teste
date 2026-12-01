-- ==============================================================================
-- BARBER STUDIO — PATCH DE SEGURANÇA DO BANCO DE DADOS (SUPABASE)
-- Arquivo: supabase/security_patch.sql
--
-- Patch 100% idempotente e não-destrutivo:
--   • Não apaga tabelas, não remove dados e não recria o banco.
--   • Corrige privilégios em public.barbers, vinculação de contas no Auth,
--     validação server-side de preços/durações em create_booking, isolamento
--     estrito por profissional, políticas RLS, permissões de RPCs e Storage.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. FUNÇÃO AUXILIAR DE BARBEARIA DO PROFISSIONAL AUTENTICADO + HARDENING DE search_path
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.hhmm_to_minutes(p_time TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT (SPLIT_PART(p_time, ':', 1)::INTEGER * 60) + SPLIT_PART(p_time, ':', 2)::INTEGER;
$$;

CREATE OR REPLACE FUNCTION public.current_barbershop_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT barbershop_id
    FROM public.barbers
   WHERE auth_user_id = auth.uid()
     AND active = TRUE
   LIMIT 1;
$$;

-- ------------------------------------------------------------------------------
-- 2. IMPEDIR VINCULAÇÃO INDEVIDA DE CONTAS AOS PERFIS DOS BARBEIROS
--    • Remove o gatilho automático em auth.users (impede sequestro de perfil
--      caso cadastros públicos estejam ativos no Supabase Auth).
--    • Cria função exclusiva de administrador (postgres/service_role) para
--      vincular contas confirmadas com segurança.
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_auth_user_link_barber ON auth.users;
DROP FUNCTION IF EXISTS public.link_auth_user_to_barber();

CREATE OR REPLACE FUNCTION public.admin_link_barber_account(p_barber_email TEXT)
RETURNS TABLE (
  barber_id TEXT,
  barber_name TEXT,
  barber_email TEXT,
  linked_auth_user_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_barber public.barbers;
  v_auth_user_id UUID;
  v_existing_barber_id TEXT;
BEGIN
  IF TRIM(COALESCE(p_barber_email, '')) = '' THEN
    RAISE EXCEPTION 'Informe o e-mail do profissional.';
  END IF;

  SELECT *
    INTO v_barber
    FROM public.barbers
   WHERE LOWER(email) = LOWER(TRIM(p_barber_email))
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nenhum profissional encontrado com o e-mail %.', p_barber_email;
  END IF;

  IF v_barber.auth_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'O profissional % já está vinculado a uma conta autenticada.', v_barber.name;
  END IF;

  SELECT u.id
    INTO v_auth_user_id
    FROM auth.users u
   WHERE LOWER(u.email) = LOWER(TRIM(p_barber_email))
     AND u.email_confirmed_at IS NOT NULL
   ORDER BY u.created_at ASC
   LIMIT 1;

  IF v_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'Nenhuma conta confirmada encontrada no Supabase Auth para %. Crie o usuário em Authentication > Users com Auto Confirm ativado.', p_barber_email;
  END IF;

  SELECT b.id
    INTO v_existing_barber_id
    FROM public.barbers b
   WHERE b.auth_user_id = v_auth_user_id
   LIMIT 1;

  IF v_existing_barber_id IS NOT NULL THEN
    RAISE EXCEPTION 'Esta conta do Supabase Auth já está vinculada ao profissional %.', v_existing_barber_id;
  END IF;

  UPDATE public.barbers
     SET auth_user_id = v_auth_user_id,
         updated_at = NOW()
   WHERE id = v_barber.id;

  RETURN QUERY
  SELECT v_barber.id, v_barber.name, v_barber.email, v_auth_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_link_barber_account(TEXT) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. PROTEÇÃO CONTRA ESCALAÇÃO DE PRIVILÉGIOS EM public.barbers E public.barbershops
--    • Bloqueia alteração de id, auth_user_id, barbershop_id, email, is_owner e active
--      por qualquer usuário da API (anon ou authenticated), tanto por GRANT de coluna
--      quanto por trigger BEFORE UPDATE (defesa em profundidade).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_barber_privileged_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
       OR NEW.barbershop_id IS DISTINCT FROM OLD.barbershop_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.is_owner IS DISTINCT FROM OLD.is_owner
       OR NEW.active IS DISTINCT FROM OLD.active THEN
      RAISE EXCEPTION 'Alteração não autorizada de campos administrativos ou de vinculação do profissional.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_barbers_protect_privileged_fields ON public.barbers;
CREATE TRIGGER trg_barbers_protect_privileged_fields
  BEFORE UPDATE ON public.barbers
  FOR EACH ROW EXECUTE FUNCTION public.protect_barber_privileged_fields();

CREATE OR REPLACE FUNCTION public.protect_barbershop_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Alteração do identificador da barbearia não é permitida.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_barbershops_protect_id ON public.barbershops;
CREATE TRIGGER trg_barbershops_protect_id
  BEFORE UPDATE ON public.barbershops
  FOR EACH ROW EXECUTE FUNCTION public.protect_barbershop_id();

-- ------------------------------------------------------------------------------
-- 4. PROTEÇÃO DE INTEGRIDADE EM public.appointments (IMPEDE REATRIBUIÇÃO ENTRE BARBEIROS)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_appointment_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF COALESCE(NEW.time, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' THEN
    RAISE EXCEPTION 'Horário do agendamento inválido.';
  END IF;

  -- Mantém intervalos numéricos sempre sincronizados com time + total_duration_minutes
  NEW.start_minutes := public.hhmm_to_minutes(NEW.time);
  NEW.end_minutes := NEW.start_minutes + NEW.total_duration_minutes;

  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.barber_id IS DISTINCT FROM OLD.barber_id
         OR NEW.barbershop_id IS DISTINCT FROM OLD.barbershop_id
         OR NEW.management_token IS DISTINCT FROM OLD.management_token
         OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Alteração não autorizada de identificador, profissional ou token do agendamento.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_appointments_guard_integrity ON public.appointments;
CREATE TRIGGER trg_appointments_guard_integrity
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_integrity();

-- ------------------------------------------------------------------------------
-- 5. PRIVILÉGIOS DE TABELA E COLUNA (PRINCÍPIO DO MENOR PRIVILÉGIO)
-- ------------------------------------------------------------------------------

-- 5.1 public.barbershops
REVOKE ALL ON public.barbershops FROM anon, authenticated;
GRANT SELECT ON public.barbershops TO anon, authenticated;
GRANT UPDATE (
  name, slogan, home_title, home_description, logo_url, logo_text,
  banner_image_url, gallery_images, full_address, neighborhood_and_city,
  whatsapp_phone, whatsapp_message, instagram, instagram_url,
  facebook, facebook_url, google_maps_url, maps_query, timezone
) ON public.barbershops TO authenticated;

-- 5.2 public.barbers (anon nunca lê email/auth_user_id/is_owner; authenticated só atualiza perfil visual)
REVOKE ALL ON public.barbers FROM anon, authenticated;
GRANT SELECT (id, barbershop_id, name, role, bio, image_url, active) ON public.barbers TO anon;
GRANT SELECT ON public.barbers TO authenticated;
GRANT UPDATE (name, role, bio, image_url) ON public.barbers TO authenticated;

-- 5.3 public.clients (ZERO acesso para anon; leitura isolada para authenticated; escrita apenas via RPC)
REVOKE ALL ON public.clients FROM anon, authenticated;
GRANT SELECT ON public.clients TO authenticated;

-- 5.4 public.barber_services
REVOKE ALL ON public.barber_services FROM anon, authenticated;
GRANT SELECT ON public.barber_services TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.barber_services TO authenticated;

-- 5.5 public.barber_schedules / schedule_blocks / extra_hours
REVOKE ALL ON public.barber_schedules FROM anon, authenticated;
GRANT SELECT ON public.barber_schedules TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.barber_schedules TO authenticated;

REVOKE ALL ON public.schedule_blocks FROM anon, authenticated;
GRANT SELECT ON public.schedule_blocks TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.schedule_blocks TO authenticated;

REVOKE ALL ON public.extra_hours FROM anon, authenticated;
GRANT SELECT ON public.extra_hours TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.extra_hours TO authenticated;

-- 5.6 public.barber_pix_settings / barber_cancellation_policies
REVOKE ALL ON public.barber_pix_settings FROM anon, authenticated;
GRANT SELECT ON public.barber_pix_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.barber_pix_settings TO authenticated;

REVOKE ALL ON public.barber_cancellation_policies FROM anon, authenticated;
GRANT SELECT ON public.barber_cancellation_policies TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.barber_cancellation_policies TO authenticated;

-- 5.7 public.barber_whatsapp_settings / whatsapp_reminder_jobs / whatsapp_delivery_logs (estritamente privado)
REVOKE ALL ON public.barber_whatsapp_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.barber_whatsapp_settings TO authenticated;

REVOKE ALL ON public.whatsapp_reminder_jobs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_reminder_jobs TO authenticated;

REVOKE ALL ON public.whatsapp_delivery_logs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_delivery_logs TO authenticated;

-- 5.8 public.appointments (ZERO acesso direto para anon; cliente público usa exclusivamente RPCs seguras)
REVOKE ALL ON public.appointments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.appointments TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. REVISÃO E REFORÇO DAS POLÍTICAS RLS (ISOLAMENTO ESTRITO POR PROFISSIONAL)
-- ------------------------------------------------------------------------------

-- 6.1 public.barbers: anon vê apenas ativos (somente colunas públicas); barbeiro logado vê apenas seu próprio registro
DROP POLICY IF EXISTS "barbers_public_read_active" ON public.barbers;
DROP POLICY IF EXISTS "barbers_anon_read_active" ON public.barbers;
CREATE POLICY "barbers_anon_read_active"
  ON public.barbers FOR SELECT
  TO anon
  USING (active = TRUE);

DROP POLICY IF EXISTS "barbers_self_read" ON public.barbers;
CREATE POLICY "barbers_self_read"
  ON public.barbers FOR SELECT
  TO authenticated
  USING (auth_user_id = auth.uid());

DROP POLICY IF EXISTS "barbers_self_update" ON public.barbers;
CREATE POLICY "barbers_self_update"
  ON public.barbers FOR UPDATE
  TO authenticated
  USING (auth_user_id = auth.uid() AND active = TRUE)
  WITH CHECK (auth_user_id = auth.uid() AND active = TRUE);

-- 6.2 public.clients: barbeiro só enxerga clientes que possuem ao menos um agendamento com ELE
DROP POLICY IF EXISTS "clients_barber_read" ON public.clients;
CREATE POLICY "clients_barber_read"
  ON public.clients FOR SELECT
  TO authenticated
  USING (
    barbershop_id = public.current_barbershop_id()
    AND EXISTS (
      SELECT 1
        FROM public.appointments a
       WHERE a.client_id = clients.id
         AND a.barber_id = public.current_barber_id()
    )
  );

-- 6.3 public.barber_services: separa leitura anon/authenticated e exige barber_id + barbershop_id na escrita
DROP POLICY IF EXISTS "services_public_read" ON public.barber_services;
DROP POLICY IF EXISTS "services_anon_read" ON public.barber_services;
CREATE POLICY "services_anon_read"
  ON public.barber_services FOR SELECT
  TO anon
  USING (active = TRUE);

DROP POLICY IF EXISTS "services_auth_read" ON public.barber_services;
CREATE POLICY "services_auth_read"
  ON public.barber_services FOR SELECT
  TO authenticated
  USING (active = TRUE OR barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "services_barber_insert" ON public.barber_services;
CREATE POLICY "services_barber_insert"
  ON public.barber_services FOR INSERT
  TO authenticated
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

DROP POLICY IF EXISTS "services_barber_update" ON public.barber_services;
CREATE POLICY "services_barber_update"
  ON public.barber_services FOR UPDATE
  TO authenticated
  USING (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  )
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

DROP POLICY IF EXISTS "services_barber_delete" ON public.barber_services;
CREATE POLICY "services_barber_delete"
  ON public.barber_services FOR DELETE
  TO authenticated
  USING (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

-- 6.3b public.barber_pix_settings: separa leitura anon/authenticated sem expor current_barber_id() a anon
DROP POLICY IF EXISTS "pix_public_read_enabled" ON public.barber_pix_settings;
DROP POLICY IF EXISTS "pix_anon_read_enabled" ON public.barber_pix_settings;
CREATE POLICY "pix_anon_read_enabled"
  ON public.barber_pix_settings FOR SELECT
  TO anon
  USING (enabled = TRUE);

DROP POLICY IF EXISTS "pix_auth_read" ON public.barber_pix_settings;
CREATE POLICY "pix_auth_read"
  ON public.barber_pix_settings FOR SELECT
  TO authenticated
  USING (enabled = TRUE OR barber_id = public.current_barber_id());

-- 6.4 public.appointments: exige barber_id + barbershop_id do profissional autenticado
DROP POLICY IF EXISTS "appointments_barber_select" ON public.appointments;
CREATE POLICY "appointments_barber_select"
  ON public.appointments FOR SELECT
  TO authenticated
  USING (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

DROP POLICY IF EXISTS "appointments_barber_insert" ON public.appointments;
CREATE POLICY "appointments_barber_insert"
  ON public.appointments FOR INSERT
  TO authenticated
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

DROP POLICY IF EXISTS "appointments_barber_update" ON public.appointments;
CREATE POLICY "appointments_barber_update"
  ON public.appointments FOR UPDATE
  TO authenticated
  USING (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  )
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

DROP POLICY IF EXISTS "appointments_barber_delete" ON public.appointments;
CREATE POLICY "appointments_barber_delete"
  ON public.appointments FOR DELETE
  TO authenticated
  USING (
    barber_id = public.current_barber_id()
    AND barbershop_id = public.current_barbershop_id()
  );

-- 6.5 public.whatsapp_reminder_jobs e whatsapp_delivery_logs: impede vínculo a agendamento de outro profissional
DROP POLICY IF EXISTS "wa_jobs_barber_only" ON public.whatsapp_reminder_jobs;
CREATE POLICY "wa_jobs_barber_only"
  ON public.whatsapp_reminder_jobs FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND EXISTS (
      SELECT 1
        FROM public.appointments a
       WHERE a.id = whatsapp_reminder_jobs.appointment_id
         AND a.barber_id = public.current_barber_id()
    )
  );

DROP POLICY IF EXISTS "wa_logs_barber_only" ON public.whatsapp_delivery_logs;
CREATE POLICY "wa_logs_barber_only"
  ON public.whatsapp_delivery_logs FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (
    barber_id = public.current_barber_id()
    AND (
      appointment_id IS NULL
      OR EXISTS (
        SELECT 1
          FROM public.appointments a
         WHERE a.id = whatsapp_delivery_logs.appointment_id
           AND a.barber_id = public.current_barber_id()
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 7. ENDURECIMENTO DAS FUNÇÕES RPC (PREÇOS/DURAÇÕES VALIDADOS NO BANCO + ANTI-ABUSO)
-- ------------------------------------------------------------------------------

-- 7.1 Listagem pública segura de profissionais ativos (sem expor email, auth_user_id ou is_owner)
CREATE OR REPLACE FUNCTION public.get_public_barbers(p_barbershop_id TEXT)
RETURNS TABLE (
  id TEXT,
  barbershop_id TEXT,
  name TEXT,
  role TEXT,
  bio TEXT,
  image_url TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id, b.barbershop_id, b.name, b.role, b.bio, b.image_url
    FROM public.barbers b
   WHERE b.barbershop_id = p_barbershop_id
     AND b.active = TRUE
   ORDER BY b.is_owner DESC, b.created_at ASC;
$$;

-- 7.2 get_busy_slots: valida formato de data e restringe a profissionais ativos
CREATE OR REPLACE FUNCTION public.get_busy_slots(
  p_barber_id TEXT,
  p_date_key TEXT
)
RETURNS TABLE (
  start_minutes INTEGER,
  end_minutes INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.start_minutes, a.end_minutes
    FROM public.appointments a
    JOIN public.barbers b
      ON b.id = a.barber_id
     AND b.active = TRUE
   WHERE a.barber_id = p_barber_id
     AND p_date_key ~ '^\d{4}-\d{2}-\d{2}$'
     AND a.date_key = p_date_key
     AND a.status <> 'cancelled'
   ORDER BY a.start_minutes ASC;
$$;

-- 7.3 create_booking:
--     • IGNORA integralmente preços, nomes e durações enviados pelo cliente.
--     • Busca e soma os serviços ativos diretamente em public.barber_services.
--     • Valida barbearia, profissional ativo, data/horário futuros, expediente,
--       almoço, bloqueios, horários extras e status inicial de pagamento PIX.
--     • Mantém pg_advisory_xact_lock + EXCLUDE USING gist contra reservas simultâneas.
CREATE OR REPLACE FUNCTION public.create_booking(
  p_barbershop_id TEXT,
  p_barber_id TEXT,
  p_client_name TEXT,
  p_client_phone TEXT,
  p_services JSONB,
  p_total_price NUMERIC,
  p_total_price_display TEXT,
  p_total_duration_minutes INTEGER,
  p_date_key TEXT,
  p_date_display TEXT,
  p_time TEXT,
  p_payment_status TEXT DEFAULT 'pay_at_venue',
  p_payment_method TEXT DEFAULT NULL,
  p_reminder_consent BOOLEAN DEFAULT TRUE
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_barber RECORD;
  v_schedule RECORD;
  v_wa RECORD;
  v_timezone TEXT := 'America/Sao_Paulo';
  v_slot_interval INTEGER := 45;
  v_auto_reminder BOOLEAN := TRUE;
  v_requested_ids TEXT[];
  v_distinct_count INTEGER := 0;
  v_found_count INTEGER := 0;
  v_calc_services JSONB := '[]'::jsonb;
  v_calc_total_price NUMERIC(10, 2) := 0;
  v_calc_total_price_display TEXT := 'R$ 0,00';
  v_calc_total_duration INTEGER := 0;
  v_date_val DATE;
  v_start_min INTEGER;
  v_end_min INTEGER;
  v_day_of_week INTEGER;
  v_day_cfg JSONB;
  v_open_min INTEGER;
  v_close_min INTEGER;
  v_break_start INTEGER;
  v_break_end INTEGER;
  v_fits_schedule BOOLEAN := FALSE;
  v_block RECORD;
  v_extra RECORD;
  v_pix_enabled BOOLEAN := FALSE;
  v_safe_payment_status TEXT := 'pay_at_venue';
  v_safe_payment_method TEXT := NULL;
  v_client_id UUID;
  v_phone_norm TEXT;
  v_apt_id TEXT;
  v_token TEXT;
  v_created public.appointments;
  v_lead_min INTEGER := 60;
  v_scheduled_for TIMESTAMPTZ;
  v_apt_start_ts TIMESTAMPTZ;
BEGIN
  -- 1. Validações de dados do cliente, data e horário
  IF TRIM(COALESCE(p_client_name, '')) = ''
     OR LENGTH(TRIM(p_client_name)) > 120
     OR LENGTH(REGEXP_REPLACE(COALESCE(p_client_phone, ''), '\D', '', 'g')) < 10
     OR LENGTH(REGEXP_REPLACE(COALESCE(p_client_phone, ''), '\D', '', 'g')) > 15 THEN
    RAISE EXCEPTION 'Informe nome completo e WhatsApp válido com DDD.';
  END IF;

  IF COALESCE(p_date_key, '') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'Data de agendamento inválida.';
  END IF;

  BEGIN
    v_date_val := p_date_key::DATE;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE EXCEPTION 'Data de agendamento inválida.';
  END;

  IF COALESCE(p_time, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' THEN
    RAISE EXCEPTION 'Horário de agendamento inválido.';
  END IF;

  -- 2. Valida barbearia e fuso horário
  SELECT COALESCE(NULLIF(TRIM(timezone), ''), 'America/Sao_Paulo')
    INTO v_timezone
    FROM public.barbershops
   WHERE id = p_barbershop_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barbearia não encontrada.';
  END IF;

  -- 3. Valida profissional ativo vinculado à barbearia
  SELECT id, name, barbershop_id, active
    INTO v_barber
    FROM public.barbers
   WHERE id = p_barber_id
     AND barbershop_id = p_barbershop_id
     AND active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profissional não encontrado ou inativo.';
  END IF;

  -- 4. Validação SERVER-SIDE de serviços, preços e durações em public.barber_services
  --    (ignora totalmente preços, nomes e durações enviados pelo cliente)
  IF p_services IS NULL OR jsonb_typeof(p_services) <> 'array' OR jsonb_array_length(p_services) = 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um serviço válido.';
  END IF;

  IF jsonb_array_length(p_services) > 20 THEN
    RAISE EXCEPTION 'Quantidade máxima de serviços por agendamento excedida.';
  END IF;

  SELECT ARRAY_AGG(s.v_id)
    INTO v_requested_ids
    FROM (
      SELECT CASE
               WHEN jsonb_typeof(elem) = 'string' THEN TRIM(elem #>> '{}')
               WHEN jsonb_typeof(elem) = 'object' THEN TRIM(COALESCE(elem->>'id', ''))
               ELSE ''
             END AS v_id
        FROM jsonb_array_elements(p_services) AS elem
    ) s;

  IF v_requested_ids IS NULL
     OR array_length(v_requested_ids, 1) IS NULL
     OR EXISTS (SELECT 1 FROM UNNEST(v_requested_ids) AS x WHERE x = '') THEN
    RAISE EXCEPTION 'Lista de serviços inválida.';
  END IF;

  SELECT COUNT(DISTINCT x)
    INTO v_distinct_count
    FROM UNNEST(v_requested_ids) AS x;

  IF v_distinct_count <> array_length(v_requested_ids, 1) THEN
    RAISE EXCEPTION 'Serviços duplicados não são permitidos no mesmo agendamento.';
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(bs.price), 0)::NUMERIC(10, 2),
    COALESCE(SUM(bs.duration_minutes), 0)::INTEGER,
    COALESCE(
      JSONB_AGG(
        JSONB_BUILD_OBJECT(
          'id', bs.id,
          'name', bs.name,
          'price', bs.price,
          'priceDisplay', bs.price_display,
          'durationMinutes', bs.duration_minutes
        )
        ORDER BY bs.sort_order ASC, bs.name ASC
      ),
      '[]'::jsonb
    )
    INTO v_found_count, v_calc_total_price, v_calc_total_duration, v_calc_services
    FROM public.barber_services bs
   WHERE bs.barber_id = v_barber.id
     AND bs.barbershop_id = p_barbershop_id
     AND bs.active = TRUE
     AND bs.id = ANY(v_requested_ids);

  IF v_found_count <> v_distinct_count OR v_calc_total_duration <= 0 THEN
    RAISE EXCEPTION 'Um ou mais serviços selecionados são inválidos ou estão indisponíveis para este profissional.';
  END IF;

  v_calc_total_price_display := 'R$ ' || REPLACE(TO_CHAR(v_calc_total_price, 'FM999999990.00'), '.', ',');

  -- 5. Valida janela de tempo (não permite passado nem agenda abusiva distante)
  v_apt_start_ts := ((p_date_key || ' ' || p_time)::TIMESTAMP AT TIME ZONE v_timezone);
  IF v_apt_start_ts <= NOW() THEN
    RAISE EXCEPTION 'Não é possível agendar em uma data ou horário que já passou.';
  END IF;

  IF v_apt_start_ts > NOW() + INTERVAL '30 days' THEN
    RAISE EXCEPTION 'Agendamentos são permitidos com no máximo 30 dias de antecedência.';
  END IF;

  v_start_min := public.hhmm_to_minutes(p_time);
  v_end_min := v_start_min + v_calc_total_duration;

  IF v_start_min < 0 OR v_end_min > 1440 THEN
    RAISE EXCEPTION 'Horário fora dos limites permitidos do dia.';
  END IF;

  -- 6. Valida status inicial de pagamento (PIX só é aceito se habilitado no barbeiro)
  SELECT COALESCE(enabled, FALSE) AND TRIM(COALESCE(pix_key, '')) <> ''
    INTO v_pix_enabled
    FROM public.barber_pix_settings
   WHERE barber_id = v_barber.id;

  IF NOT FOUND THEN
    v_pix_enabled := FALSE;
  END IF;

  IF p_payment_status = 'awaiting_payment' THEN
    IF NOT v_pix_enabled THEN
      RAISE EXCEPTION 'O pagamento antecipado via PIX não está habilitado para este profissional.';
    END IF;
    v_safe_payment_status := 'awaiting_payment';
    v_safe_payment_method := 'pix';
  ELSIF COALESCE(p_payment_status, 'pay_at_venue') = 'pay_at_venue' THEN
    v_safe_payment_status := 'pay_at_venue';
    v_safe_payment_method := NULL;
  ELSE
    RAISE EXCEPTION 'Status de pagamento inicial inválido para novo agendamento.';
  END IF;

  -- 7. Advisory lock transacional por barbeiro + data para serializar reservas simultâneas
  PERFORM pg_advisory_xact_lock(hashtext(p_barber_id || ':' || p_date_key));

  -- 8. Verifica bloqueios manuais (dia inteiro, férias, período ou horário)
  FOR v_block IN
    SELECT * FROM public.schedule_blocks WHERE barber_id = p_barber_id
  LOOP
    IF v_block.type = 'day' AND v_block.date_key = p_date_key THEN
      RAISE EXCEPTION 'Esta data está bloqueada pelo profissional.';
    ELSIF v_block.type = 'range' AND v_block.end_date_key IS NOT NULL
      AND p_date_key >= v_block.date_key AND p_date_key <= v_block.end_date_key THEN
      RAISE EXCEPTION 'O profissional está em período de folga nesta data.';
    ELSIF v_block.type = 'period' AND v_block.date_key = p_date_key
      AND v_block.start_time IS NOT NULL AND v_block.end_time IS NOT NULL THEN
      IF GREATEST(v_start_min, public.hhmm_to_minutes(v_block.start_time))
         < LEAST(v_end_min, public.hhmm_to_minutes(v_block.end_time)) THEN
        RAISE EXCEPTION 'Este horário está bloqueado pelo profissional.';
      END IF;
    ELSIF v_block.type = 'slot' AND v_block.date_key = p_date_key AND v_block.start_time IS NOT NULL THEN
      SELECT slot_interval_minutes INTO v_slot_interval FROM public.barber_schedules WHERE barber_id = p_barber_id;
      IF NOT FOUND OR v_slot_interval IS NULL THEN
        v_slot_interval := 45;
      END IF;
      IF GREATEST(v_start_min, public.hhmm_to_minutes(v_block.start_time))
         < LEAST(v_end_min, public.hhmm_to_minutes(v_block.start_time) + v_slot_interval) THEN
        RAISE EXCEPTION 'Este horário específico está bloqueado pelo profissional.';
      END IF;
    END IF;
  END LOOP;

  -- 9. Verifica se cabe integralmente em algum turno extra OU no expediente regular (fora do almoço)
  FOR v_extra IN
    SELECT * FROM public.extra_hours WHERE barber_id = p_barber_id AND date_key = p_date_key
  LOOP
    IF v_start_min >= public.hhmm_to_minutes(v_extra.start_time)
       AND v_end_min <= public.hhmm_to_minutes(v_extra.end_time) THEN
      v_fits_schedule := TRUE;
      EXIT;
    END IF;
  END LOOP;

  IF NOT v_fits_schedule THEN
    SELECT * INTO v_schedule FROM public.barber_schedules WHERE barber_id = p_barber_id;
    IF FOUND THEN
      v_day_of_week := EXTRACT(DOW FROM v_date_val)::INTEGER;
      SELECT elem INTO v_day_cfg
        FROM jsonb_array_elements(v_schedule.weekly) elem
       WHERE (elem->>'dayOfWeek')::INTEGER = v_day_of_week
       LIMIT 1;

      IF v_day_cfg IS NOT NULL AND COALESCE((v_day_cfg->>'isOpen')::BOOLEAN, FALSE) THEN
        v_open_min := public.hhmm_to_minutes(v_day_cfg->>'openTime');
        v_close_min := public.hhmm_to_minutes(v_day_cfg->>'closeTime');

        IF COALESCE((v_day_cfg->>'hasBreak')::BOOLEAN, FALSE)
           AND COALESCE(v_day_cfg->>'breakStart', '') <> ''
           AND COALESCE(v_day_cfg->>'breakEnd', '') <> '' THEN
          v_break_start := public.hhmm_to_minutes(v_day_cfg->>'breakStart');
          v_break_end := public.hhmm_to_minutes(v_day_cfg->>'breakEnd');
          IF (v_start_min >= v_open_min AND v_end_min <= v_break_start)
             OR (v_start_min >= v_break_end AND v_end_min <= v_close_min) THEN
            v_fits_schedule := TRUE;
          END IF;
        ELSE
          IF v_start_min >= v_open_min AND v_end_min <= v_close_min THEN
            v_fits_schedule := TRUE;
          END IF;
        END IF;
      END IF;
    ELSE
      v_fits_schedule := TRUE;
    END IF;
  END IF;

  IF NOT v_fits_schedule THEN
    RAISE EXCEPTION 'Este horário está fora do expediente ou invade o intervalo de almoço.';
  END IF;

  -- 10. Upsert do cliente na barbearia
  v_phone_norm := REGEXP_REPLACE(p_client_phone, '\D', '', 'g');
  INSERT INTO public.clients (barbershop_id, full_name, phone, phone_normalized, reminder_consent)
  VALUES (p_barbershop_id, TRIM(p_client_name), TRIM(p_client_phone), v_phone_norm, COALESCE(p_reminder_consent, TRUE))
  ON CONFLICT (barbershop_id, phone_normalized)
  DO UPDATE SET
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    reminder_consent = EXCLUDED.reminder_consent,
    updated_at = NOW()
  RETURNING id INTO v_client_id;

  -- 11. Inserção protegida pela constraint EXCLUDE USING gist (impede dupla reserva simultânea)
  v_apt_id := 'apt_' || FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT::TEXT || '_' || SUBSTRING(ENCODE(gen_random_bytes(3), 'hex'), 1, 5);
  v_token := public.generate_reservation_token();

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token, reminder_consent
    )
    VALUES (
      v_apt_id, p_barbershop_id, v_barber.id, v_barber.name, v_client_id, TRIM(p_client_name), TRIM(p_client_phone),
      v_calc_services, v_calc_total_price, v_calc_total_price_display, v_calc_total_duration,
      p_date_key, COALESCE(NULLIF(TRIM(p_date_display), ''), p_date_key), p_time, v_start_min, v_end_min,
      'confirmed',
      v_safe_payment_status,
      v_safe_payment_method,
      v_token,
      COALESCE(p_reminder_consent, TRUE)
    )
    RETURNING * INTO v_created;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'Este horário acabou de ser reservado. Por favor, selecione outro horário.';
  END;

  -- 12. Agenda automaticamente o job de lembrete no banco (se consentido e ativo no barbeiro)
  SELECT * INTO v_wa FROM public.barber_whatsapp_settings WHERE barber_id = v_barber.id;
  IF FOUND THEN
    v_lead_min := COALESCE(v_wa.reminder_minutes_before, 60);
    v_auto_reminder := COALESCE(v_wa.auto_reminder_enabled, TRUE);
  END IF;
  v_scheduled_for := v_apt_start_ts - MAKE_INTERVAL(mins => v_lead_min);

  IF COALESCE(p_reminder_consent, TRUE)
     AND v_auto_reminder
     AND v_scheduled_for > NOW() THEN
    INSERT INTO public.whatsapp_reminder_jobs (
      appointment_id, barber_id, client_name, client_phone,
      date_key, date_display, time, scheduled_for, lead_minutes,
      appointment_status, reminder_status
    )
    VALUES (
      v_created.id, v_created.barber_id, v_created.client_name, v_created.client_phone,
      v_created.date_key, v_created.date_display, v_created.time, v_scheduled_for, v_lead_min,
      'confirmed', 'scheduled'
    )
    ON CONFLICT (appointment_id) DO NOTHING;
  END IF;

  RETURN v_created;
END;
$$;

-- 7.4 get_appointments_by_tokens: limita quantidade por consulta (anti-enumeração) e valida formato do token
CREATE OR REPLACE FUNCTION public.get_appointments_by_tokens(p_tokens TEXT[])
RETURNS SETOF public.appointments
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_tokens IS NULL OR COALESCE(array_length(p_tokens, 1), 0) = 0 THEN
    RETURN;
  END IF;

  IF array_length(p_tokens, 1) > 20 THEN
    RAISE EXCEPTION 'Limite máximo de 20 tokens por consulta excedido.';
  END IF;

  RETURN QUERY
  SELECT a.*
    FROM public.appointments a
   WHERE a.management_token IS NOT NULL
     AND UPPER(a.management_token) = ANY(
       SELECT UPPER(TRIM(t))
         FROM UNNEST(p_tokens) AS t
        WHERE UPPER(TRIM(COALESCE(t, ''))) ~ '^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$'
     )
   ORDER BY a.date_key DESC, a.start_minutes DESC;
END;
$$;

-- 7.5 find_appointment_by_token: exige formato estrito do token
CREATE OR REPLACE FUNCTION public.find_appointment_by_token(p_token TEXT)
RETURNS public.appointments
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.*
    FROM public.appointments a
   WHERE a.management_token IS NOT NULL
     AND UPPER(TRIM(COALESCE(p_token, ''))) ~ '^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$'
     AND UPPER(a.management_token) = UPPER(TRIM(p_token))
   LIMIT 1;
$$;

-- 7.6 cancel_appointment_by_token: valida formato do token e respeita timezone da barbearia
CREATE OR REPLACE FUNCTION public.cancel_appointment_by_token(
  p_appointment_id TEXT,
  p_management_token TEXT
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_apt public.appointments;
  v_min_notice INTEGER := 0;
  v_timezone TEXT := 'America/Sao_Paulo';
  v_apt_start_ts TIMESTAMPTZ;
  v_updated public.appointments;
BEGIN
  IF UPPER(TRIM(COALESCE(p_management_token, ''))) !~ '^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$' THEN
    RAISE EXCEPTION 'Token individual da reserva inválido ou ausente.';
  END IF;

  SELECT *
    INTO v_apt
    FROM public.appointments
   WHERE id = p_appointment_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.';
  END IF;

  IF v_apt.management_token IS NULL
     OR UPPER(TRIM(v_apt.management_token)) <> UPPER(TRIM(p_management_token)) THEN
    RAISE EXCEPTION 'Token inválido. Não é possível cancelar agendamentos de terceiros.';
  END IF;

  IF v_apt.status = 'cancelled' THEN
    RAISE EXCEPTION 'Este agendamento já foi cancelado.';
  END IF;

  IF v_apt.status = 'completed' THEN
    RAISE EXCEPTION 'Não é possível cancelar um atendimento já concluído.';
  END IF;

  SELECT COALESCE(min_notice_minutes, 0)
    INTO v_min_notice
    FROM public.barber_cancellation_policies
   WHERE barber_id = v_apt.barber_id;

  SELECT COALESCE(NULLIF(TRIM(timezone), ''), 'America/Sao_Paulo')
    INTO v_timezone
    FROM public.barbershops
   WHERE id = v_apt.barbershop_id;

  v_apt_start_ts := ((v_apt.date_key || ' ' || v_apt.time)::TIMESTAMP AT TIME ZONE v_timezone);

  IF v_apt_start_ts <= NOW() THEN
    RAISE EXCEPTION 'Este atendimento já passou do horário agendado.';
  END IF;

  IF v_min_notice > 0 AND (v_apt_start_ts - NOW()) < MAKE_INTERVAL(mins => v_min_notice) THEN
    RAISE EXCEPTION 'O prazo mínimo de antecedência para cancelamento (% minutos) já foi ultrapassado.', v_min_notice;
  END IF;

  UPDATE public.appointments
     SET status = 'cancelled',
         cancelled_by = 'client',
         cancelled_at = NOW(),
         refund_required = CASE WHEN payment_status = 'paid' THEN TRUE ELSE refund_required END,
         updated_at = NOW()
   WHERE id = v_apt.id
  RETURNING * INTO v_updated;

  UPDATE public.whatsapp_reminder_jobs
     SET appointment_status = 'cancelled',
         reminder_status = CASE WHEN reminder_status = 'scheduled' THEN 'cancelled' ELSE reminder_status END,
         skip_reason = COALESCE(skip_reason, 'Cancelado pelo cliente'),
         updated_at = NOW()
   WHERE appointment_id = v_apt.id;

  RETURN v_updated;
END;
$$;

-- 7.7 declare_pix_payment_by_token: exige token válido, reserva confirmada e PIX habilitado/aguardando pagamento
CREATE OR REPLACE FUNCTION public.declare_pix_payment_by_token(
  p_appointment_id TEXT,
  p_management_token TEXT
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_apt public.appointments;
  v_pix_enabled BOOLEAN := FALSE;
  v_updated public.appointments;
BEGIN
  IF UPPER(TRIM(COALESCE(p_management_token, ''))) !~ '^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$' THEN
    RAISE EXCEPTION 'Token de reserva inválido.';
  END IF;

  SELECT * INTO v_apt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.';
  END IF;

  IF v_apt.management_token IS NULL
     OR UPPER(TRIM(v_apt.management_token)) <> UPPER(TRIM(p_management_token)) THEN
    RAISE EXCEPTION 'Token de reserva inválido.';
  END IF;

  IF v_apt.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Não é possível declarar pagamento para um agendamento cancelado ou concluído.';
  END IF;

  IF v_apt.payment_status = 'paid' THEN
    RETURN v_apt;
  END IF;

  SELECT COALESCE(enabled, FALSE) AND TRIM(COALESCE(pix_key, '')) <> ''
    INTO v_pix_enabled
    FROM public.barber_pix_settings
   WHERE barber_id = v_apt.barber_id;

  IF NOT COALESCE(v_pix_enabled, FALSE) OR v_apt.payment_status NOT IN ('awaiting_payment', 'awaiting_verification') THEN
    RAISE EXCEPTION 'Este agendamento não está aguardando pagamento via PIX.';
  END IF;

  UPDATE public.appointments
     SET payment_status = 'awaiting_verification',
         payment_method = 'pix',
         payment_declared_at = COALESCE(payment_declared_at, NOW()),
         updated_at = NOW()
   WHERE id = v_apt.id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. PERMISSÕES EXPLÍCITAS DE EXECUÇÃO EM TODAS AS FUNÇÕES
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_barber_privileged_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_barbershop_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_appointment_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_reservation_token() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.hhmm_to_minutes(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hhmm_to_minutes(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.current_barber_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_barber_id() TO authenticated;

REVOKE ALL ON FUNCTION public.current_barbershop_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_barbershop_id() TO authenticated;

REVOKE ALL ON FUNCTION public.current_barber_is_owner(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_barber_is_owner(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_public_barbers(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_barbers(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_busy_slots(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_busy_slots(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_booking(TEXT, TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking(TEXT, TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_appointments_by_tokens(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_appointments_by_tokens(TEXT[]) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.find_appointment_by_token(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_appointment_by_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.cancel_appointment_by_token(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_appointment_by_token(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.declare_pix_payment_by_token(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declare_pix_payment_by_token(TEXT, TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 9. REFORÇO DAS POLÍTICAS DO SUPABASE STORAGE (barbershop-media)
--    • Adiciona WITH CHECK em media_barber_update e bloqueia path traversal ('..').
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "media_barber_insert" ON storage.objects;
CREATE POLICY "media_barber_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'barbershop-media'
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      (
        (storage.foldername(name))[1] = 'barbershops'
        AND public.current_barber_is_owner((storage.foldername(name))[2])
      )
      OR (
        (storage.foldername(name))[1] = 'barbers'
        AND (storage.foldername(name))[2] = public.current_barber_id()
      )
    )
  );

DROP POLICY IF EXISTS "media_barber_update" ON storage.objects;
CREATE POLICY "media_barber_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'barbershop-media'
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      (
        (storage.foldername(name))[1] = 'barbershops'
        AND public.current_barber_is_owner((storage.foldername(name))[2])
      )
      OR (
        (storage.foldername(name))[1] = 'barbers'
        AND (storage.foldername(name))[2] = public.current_barber_id()
      )
    )
  )
  WITH CHECK (
    bucket_id = 'barbershop-media'
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      (
        (storage.foldername(name))[1] = 'barbershops'
        AND public.current_barber_is_owner((storage.foldername(name))[2])
      )
      OR (
        (storage.foldername(name))[1] = 'barbers'
        AND (storage.foldername(name))[2] = public.current_barber_id()
      )
    )
  );

DROP POLICY IF EXISTS "media_barber_delete" ON storage.objects;
CREATE POLICY "media_barber_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'barbershop-media'
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      (
        (storage.foldername(name))[1] = 'barbershops'
        AND public.current_barber_is_owner((storage.foldername(name))[2])
      )
      OR (
        (storage.foldername(name))[1] = 'barbers'
        AND (storage.foldername(name))[2] = public.current_barber_id()
      )
    )
  );
