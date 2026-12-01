-- ==============================================================================
-- BARBER STUDIO — SCHEMA COMPLETO PARA SUPABASE (PLANO GRATUITO)
-- Fase 1: Tabelas, Índices, Proteção Anti-Sobreposição, RLS, RPCs, Storage e Realtime
--
-- Script 100% idempotente e não-destrutivo:
--   • Usa CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE FUNCTION e ON CONFLICT DO NOTHING.
--   • Não executa DROP TABLE nem apaga dados existentes.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSÕES NECESSÁRIAS (INCLUÍDAS NO PLANO GRATUITO DO SUPABASE)
-- ------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ------------------------------------------------------------------------------
-- 2. FUNÇÃO GENÉRICA PARA ATUALIZAR updated_at AUTOMATICAMENTE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. TABELA DE BARBEARIAS E PERSONALIZAÇÃO DO SITE PÚBLICO
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barbershops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT 'Barber Studio',
  slogan TEXT NOT NULL DEFAULT 'Cortes clássicos, barboterapia e cuidados masculinos exclusivos',
  home_title TEXT NOT NULL DEFAULT 'Cortes clássicos, barboterapia e cuidados masculinos exclusivos',
  home_description TEXT NOT NULL DEFAULT 'Ambiente sofisticado com profissionais dedicados ao alinhamento perfeito do seu visual, unindo tradição, precisão e bem-estar.',
  logo_url TEXT NOT NULL DEFAULT '',
  logo_text TEXT NOT NULL DEFAULT 'BS',
  banner_image_url TEXT NOT NULL DEFAULT '',
  gallery_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  full_address TEXT NOT NULL DEFAULT '',
  neighborhood_and_city TEXT NOT NULL DEFAULT '',
  whatsapp_phone TEXT NOT NULL DEFAULT '',
  whatsapp_message TEXT NOT NULL DEFAULT 'Olá! Gostaria de informações sobre horários disponíveis.',
  instagram TEXT NOT NULL DEFAULT '',
  instagram_url TEXT NOT NULL DEFAULT '',
  facebook TEXT NOT NULL DEFAULT '',
  facebook_url TEXT NOT NULL DEFAULT '',
  google_maps_url TEXT NOT NULL DEFAULT '',
  maps_query TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_barbershops_updated_at ON public.barbershops;
CREATE TRIGGER trg_barbershops_updated_at
  BEFORE UPDATE ON public.barbershops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. TABELA DE PROFISSIONAIS (VINCULADA AO SUPABASE AUTH)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barbers (
  id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  barbershop_id TEXT NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Barbeiro',
  bio TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  is_owner BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barbers_barbershop_id ON public.barbers(barbershop_id);
CREATE INDEX IF NOT EXISTS idx_barbers_auth_user_id ON public.barbers(auth_user_id);

DROP TRIGGER IF EXISTS trg_barbers_updated_at ON public.barbers;
CREATE TRIGGER trg_barbers_updated_at
  BEFORE UPDATE ON public.barbers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Vincula automaticamente um usuário criado no Supabase Auth ao perfil de barbeiro pelo e-mail
CREATE OR REPLACE FUNCTION public.link_auth_user_to_barber()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.barbers
     SET auth_user_id = NEW.id,
         updated_at = NOW()
   WHERE LOWER(email) = LOWER(NEW.email)
     AND auth_user_id IS NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_user_link_barber ON auth.users;
CREATE TRIGGER trg_auth_user_link_barber
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.link_auth_user_to_barber();

-- ------------------------------------------------------------------------------
-- 5. HELPERS DE AUTENTICAÇÃO E PERMISSÃO PARA RLS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_barber_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
    FROM public.barbers
   WHERE auth_user_id = auth.uid()
     AND active = TRUE
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_barber_is_owner(p_barbershop_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.barbers
     WHERE auth_user_id = auth.uid()
       AND barbershop_id = p_barbershop_id
       AND is_owner = TRUE
       AND active = TRUE
  );
$$;

-- ------------------------------------------------------------------------------
-- 6. TABELA DE CLIENTES (CADASTRO POR BARBEARIA)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barbershop_id TEXT NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_normalized TEXT NOT NULL,
  reminder_consent BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (barbershop_id, phone_normalized)
);

CREATE INDEX IF NOT EXISTS idx_clients_barbershop_phone
  ON public.clients(barbershop_id, phone_normalized);

DROP TRIGGER IF EXISTS trg_clients_updated_at ON public.clients;
CREATE TRIGGER trg_clients_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 7. SERVIÇOS, PREÇOS E DURAÇÕES (INDIVIDUAIS POR BARBEIRO)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barber_services (
  id TEXT NOT NULL,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  barbershop_id TEXT NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  price_display TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 5 AND duration_minutes <= 480),
  duration_display TEXT NOT NULL,
  image_url TEXT NOT NULL DEFAULT '',
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (barber_id, id)
);

CREATE INDEX IF NOT EXISTS idx_barber_services_public
  ON public.barber_services(barbershop_id, barber_id, active, sort_order);

DROP TRIGGER IF EXISTS trg_barber_services_updated_at ON public.barber_services;
CREATE TRIGGER trg_barber_services_updated_at
  BEFORE UPDATE ON public.barber_services
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 8. HORÁRIOS DE ATENDIMENTO, INTERVALOS, ALMOÇO, BLOQUEIOS E HORÁRIOS EXTRAS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barber_schedules (
  barber_id TEXT PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  slot_interval_minutes INTEGER NOT NULL DEFAULT 45
    CHECK (slot_interval_minutes >= 5 AND slot_interval_minutes <= 180),
  weekly JSONB NOT NULL DEFAULT '[
    {"dayOfWeek":1,"dayName":"Segunda-feira","isOpen":true,"openTime":"09:00","closeTime":"19:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":2,"dayName":"Terça-feira","isOpen":true,"openTime":"09:00","closeTime":"19:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":3,"dayName":"Quarta-feira","isOpen":true,"openTime":"09:00","closeTime":"19:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":4,"dayName":"Quinta-feira","isOpen":true,"openTime":"09:00","closeTime":"19:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":5,"dayName":"Sexta-feira","isOpen":true,"openTime":"09:00","closeTime":"19:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":6,"dayName":"Sábado","isOpen":true,"openTime":"09:00","closeTime":"18:00","hasBreak":true,"breakStart":"12:00","breakEnd":"13:00"},
    {"dayOfWeek":0,"dayName":"Domingo","isOpen":false,"openTime":"09:00","closeTime":"13:00","hasBreak":false}
  ]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_barber_schedules_updated_at ON public.barber_schedules;
CREATE TRIGGER trg_barber_schedules_updated_at
  BEFORE UPDATE ON public.barber_schedules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.schedule_blocks (
  id TEXT PRIMARY KEY,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('slot', 'period', 'day', 'range')),
  date_key TEXT NOT NULL CHECK (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  end_date_key TEXT CHECK (end_date_key IS NULL OR end_date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time TEXT CHECK (start_time IS NULL OR start_time ~ '^\d{2}:\d{2}$'),
  end_time TEXT CHECK (end_time IS NULL OR end_time ~ '^\d{2}:\d{2}$'),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_schedule_blocks_barber_date
  ON public.schedule_blocks(barber_id, date_key);

CREATE TABLE IF NOT EXISTS public.extra_hours (
  id TEXT PRIMARY KEY,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  date_key TEXT NOT NULL CHECK (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time TEXT NOT NULL CHECK (start_time ~ '^\d{2}:\d{2}$'),
  end_time TEXT NOT NULL CHECK (end_time ~ '^\d{2}:\d{2}$'),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_extra_hours_barber_date
  ON public.extra_hours(barber_id, date_key);

-- ------------------------------------------------------------------------------
-- 9. CONFIGURAÇÕES INDIVIDUAIS DE PIX, POLÍTICA DE CANCELAMENTO E WHATSAPP
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barber_pix_settings (
  barber_id TEXT PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  pix_key_type TEXT NOT NULL DEFAULT 'cpf'
    CHECK (pix_key_type IN ('cpf', 'cnpj', 'email', 'telefone', 'aleatoria')),
  pix_key TEXT NOT NULL DEFAULT '',
  receiver_name TEXT NOT NULL DEFAULT '',
  receiver_city TEXT NOT NULL DEFAULT 'SAO PAULO',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_barber_pix_settings_updated_at ON public.barber_pix_settings;
CREATE TRIGGER trg_barber_pix_settings_updated_at
  BEFORE UPDATE ON public.barber_pix_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.barber_cancellation_policies (
  barber_id TEXT PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  min_notice_minutes INTEGER NOT NULL DEFAULT 0 CHECK (min_notice_minutes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_barber_cancel_policies_updated_at ON public.barber_cancellation_policies;
CREATE TRIGGER trg_barber_cancel_policies_updated_at
  BEFORE UPDATE ON public.barber_cancellation_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.barber_whatsapp_settings (
  barber_id TEXT PRIMARY KEY REFERENCES public.barbers(id) ON DELETE CASCADE,
  instance_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  auto_send_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  auto_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 60
    CHECK (reminder_minutes_before IN (30, 60, 120, 1440)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_barber_wa_settings_updated_at ON public.barber_whatsapp_settings;
CREATE TRIGGER trg_barber_wa_settings_updated_at
  BEFORE UPDATE ON public.barber_whatsapp_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 10. TABELA DE AGENDAMENTOS + TRAVA ATÔMICA ANTI-SOBREPOSIÇÃO (CONCORRÊNCIA)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  barbershop_id TEXT NOT NULL REFERENCES public.barbershops(id) ON DELETE CASCADE,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE RESTRICT,
  barber_name TEXT NOT NULL,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL,
  services JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_price NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0),
  total_price_display TEXT NOT NULL,
  total_duration_minutes INTEGER NOT NULL CHECK (total_duration_minutes > 0),
  date_key TEXT NOT NULL CHECK (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  date_display TEXT NOT NULL,
  time TEXT NOT NULL CHECK (time ~ '^\d{2}:\d{2}$'),
  start_minutes INTEGER NOT NULL CHECK (start_minutes >= 0 AND start_minutes < 1440),
  end_minutes INTEGER NOT NULL CHECK (end_minutes > start_minutes AND end_minutes <= 1440),
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'completed', 'cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'pay_at_venue'
    CHECK (payment_status IN ('pay_at_venue', 'awaiting_payment', 'awaiting_verification', 'paid')),
  payment_method TEXT
    CHECK (payment_method IS NULL OR payment_method IN ('pix', 'dinheiro', 'credito', 'debito', 'pendente')),
  paid_amount NUMERIC(10, 2) CHECK (paid_amount IS NULL OR paid_amount >= 0),
  paid_at TIMESTAMPTZ,
  payment_declared_at TIMESTAMPTZ,
  refund_required BOOLEAN NOT NULL DEFAULT FALSE,
  refund_checked_at TIMESTAMPTZ,
  management_token TEXT UNIQUE,
  reminder_consent BOOLEAN NOT NULL DEFAULT TRUE,
  cancelled_by TEXT CHECK (cancelled_by IS NULL OR cancelled_by IN ('client', 'barber')),
  cancelled_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GARANTIA ATÔMICA NO BANCO DE DADOS CONTRA RESERVAS SOBREPOSTAS SIMULTÂNEAS:
-- Mesmo que dois clientes confirmem no mesmo milissegundo para o mesmo barbeiro e data,
-- o PostgreSQL bloqueia a sobreposição dos intervalos [start_minutes, end_minutes).
-- Reservas canceladas ficam fora do índice parcial (WHERE status <> 'cancelled'),
-- liberando imediatamente o horário para novos agendamentos.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'appointments_no_overlap_per_barber'
       AND conrelid = 'public.appointments'::regclass
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT appointments_no_overlap_per_barber
      EXCLUDE USING gist (
        barber_id WITH =,
        date_key WITH =,
        int4range(start_minutes, end_minutes, '[)') WITH &&
      )
      WHERE (status <> 'cancelled');
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_appointments_barber_date_time
  ON public.appointments(barber_id, date_key, start_minutes);

CREATE INDEX IF NOT EXISTS idx_appointments_barber_status
  ON public.appointments(barber_id, status, date_key);

CREATE INDEX IF NOT EXISTS idx_appointments_management_token
  ON public.appointments(management_token)
  WHERE management_token IS NOT NULL;

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 11. FILA DE LEMBRETES E HISTÓRICO DE MENSAGENS DO WHATSAPP
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_reminder_jobs (
  appointment_id TEXT PRIMARY KEY REFERENCES public.appointments(id) ON DELETE CASCADE,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL,
  date_key TEXT NOT NULL,
  date_display TEXT NOT NULL,
  time TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  lead_minutes INTEGER NOT NULL DEFAULT 60,
  appointment_status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (appointment_status IN ('confirmed', 'completed', 'cancelled')),
  reminder_status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (reminder_status IN ('scheduled', 'sending', 'sent', 'skipped', 'cancelled', 'failed')),
  skip_reason TEXT,
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_jobs_due
  ON public.whatsapp_reminder_jobs(reminder_status, scheduled_for)
  WHERE reminder_status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_whatsapp_reminder_jobs_barber
  ON public.whatsapp_reminder_jobs(barber_id, scheduled_for DESC);

DROP TRIGGER IF EXISTS trg_whatsapp_reminder_jobs_updated_at ON public.whatsapp_reminder_jobs;
CREATE TRIGGER trg_whatsapp_reminder_jobs_updated_at
  BEFORE UPDATE ON public.whatsapp_reminder_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.whatsapp_delivery_logs (
  id TEXT PRIMARY KEY,
  barber_id TEXT NOT NULL REFERENCES public.barbers(id) ON DELETE CASCADE,
  appointment_id TEXT REFERENCES public.appointments(id) ON DELETE SET NULL,
  message_type TEXT NOT NULL DEFAULT 'confirmation'
    CHECK (message_type IN ('confirmation', 'reminder', 'cancellation')),
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('enviado', 'falha', 'desconectado')),
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_barber_created
  ON public.whatsapp_delivery_logs(barber_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY (RLS) — ISOLAMENTO ESTRITO POR PROFISSIONAL
-- ------------------------------------------------------------------------------
ALTER TABLE public.barbershops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extra_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_pix_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_cancellation_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barber_whatsapp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_reminder_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_delivery_logs ENABLE ROW LEVEL SECURITY;

-- 12.1 BARBERSHOPS (leitura pública da vitrine; edição exclusiva do proprietário is_owner = true)
DROP POLICY IF EXISTS "barbershops_public_read" ON public.barbershops;
CREATE POLICY "barbershops_public_read"
  ON public.barbershops FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "barbershops_owner_update" ON public.barbershops;
CREATE POLICY "barbershops_owner_update"
  ON public.barbershops FOR UPDATE
  TO authenticated
  USING (public.current_barber_is_owner(id))
  WITH CHECK (public.current_barber_is_owner(id));

-- 12.2 BARBERS (leitura pública dos profissionais ativos; edição apenas do próprio perfil)
DROP POLICY IF EXISTS "barbers_public_read_active" ON public.barbers;
CREATE POLICY "barbers_public_read_active"
  ON public.barbers FOR SELECT
  TO anon, authenticated
  USING (active = TRUE OR auth_user_id = auth.uid());

DROP POLICY IF EXISTS "barbers_self_update" ON public.barbers;
CREATE POLICY "barbers_self_update"
  ON public.barbers FOR UPDATE
  TO authenticated
  USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());

-- 12.3 CLIENTS (NUNCA público; leitura apenas para barbeiros autenticados da mesma barbearia)
DROP POLICY IF EXISTS "clients_barber_read" ON public.clients;
CREATE POLICY "clients_barber_read"
  ON public.clients FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.barbers b
       WHERE b.auth_user_id = auth.uid()
         AND b.barbershop_id = clients.barbershop_id
         AND b.active = TRUE
    )
  );

-- 12.4 BARBER_SERVICES (leitura pública dos ativos; CRUD exclusivo do barbeiro dono)
DROP POLICY IF EXISTS "services_public_read" ON public.barber_services;
CREATE POLICY "services_public_read"
  ON public.barber_services FOR SELECT
  TO anon, authenticated
  USING (active = TRUE OR barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "services_barber_insert" ON public.barber_services;
CREATE POLICY "services_barber_insert"
  ON public.barber_services FOR INSERT
  TO authenticated
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "services_barber_update" ON public.barber_services;
CREATE POLICY "services_barber_update"
  ON public.barber_services FOR UPDATE
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "services_barber_delete" ON public.barber_services;
CREATE POLICY "services_barber_delete"
  ON public.barber_services FOR DELETE
  TO authenticated
  USING (barber_id = public.current_barber_id());

-- 12.5 BARBER_SCHEDULES / SCHEDULE_BLOCKS / EXTRA_HOURS (leitura pública p/ calcular slots; escrita só do dono)
DROP POLICY IF EXISTS "schedules_public_read" ON public.barber_schedules;
CREATE POLICY "schedules_public_read"
  ON public.barber_schedules FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "schedules_barber_all" ON public.barber_schedules;
CREATE POLICY "schedules_barber_all"
  ON public.barber_schedules FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "blocks_public_read" ON public.schedule_blocks;
CREATE POLICY "blocks_public_read"
  ON public.schedule_blocks FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "blocks_barber_all" ON public.schedule_blocks;
CREATE POLICY "blocks_barber_all"
  ON public.schedule_blocks FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "extra_hours_public_read" ON public.extra_hours;
CREATE POLICY "extra_hours_public_read"
  ON public.extra_hours FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "extra_hours_barber_all" ON public.extra_hours;
CREATE POLICY "extra_hours_barber_all"
  ON public.extra_hours FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

-- 12.6 BARBER_PIX_SETTINGS (público vê apenas se enabled = TRUE para gerar QR Code; barbeiro gerencia o seu)
DROP POLICY IF EXISTS "pix_public_read_enabled" ON public.barber_pix_settings;
CREATE POLICY "pix_public_read_enabled"
  ON public.barber_pix_settings FOR SELECT
  TO anon, authenticated
  USING (enabled = TRUE OR barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "pix_barber_write" ON public.barber_pix_settings;
CREATE POLICY "pix_barber_write"
  ON public.barber_pix_settings FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

-- 12.7 BARBER_CANCELLATION_POLICIES (leitura pública da regra; escrita exclusiva do barbeiro)
DROP POLICY IF EXISTS "cancel_policy_public_read" ON public.barber_cancellation_policies;
CREATE POLICY "cancel_policy_public_read"
  ON public.barber_cancellation_policies FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "cancel_policy_barber_write" ON public.barber_cancellation_policies;
CREATE POLICY "cancel_policy_barber_write"
  ON public.barber_cancellation_policies FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

-- 12.8 BARBER_WHATSAPP_SETTINGS / REMINDER_JOBS / DELIVERY_LOGS (estritamente privado ao barbeiro)
DROP POLICY IF EXISTS "wa_settings_barber_only" ON public.barber_whatsapp_settings;
CREATE POLICY "wa_settings_barber_only"
  ON public.barber_whatsapp_settings FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "wa_jobs_barber_only" ON public.whatsapp_reminder_jobs;
CREATE POLICY "wa_jobs_barber_only"
  ON public.whatsapp_reminder_jobs FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "wa_logs_barber_only" ON public.whatsapp_delivery_logs;
CREATE POLICY "wa_logs_barber_only"
  ON public.whatsapp_delivery_logs FOR ALL
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

-- 12.9 APPOINTMENTS (ZERO SELECT público direto! Barbeiro acessa somente os seus; cliente acessa via RPC com token)
DROP POLICY IF EXISTS "appointments_barber_select" ON public.appointments;
CREATE POLICY "appointments_barber_select"
  ON public.appointments FOR SELECT
  TO authenticated
  USING (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "appointments_barber_insert" ON public.appointments;
CREATE POLICY "appointments_barber_insert"
  ON public.appointments FOR INSERT
  TO authenticated
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "appointments_barber_update" ON public.appointments;
CREATE POLICY "appointments_barber_update"
  ON public.appointments FOR UPDATE
  TO authenticated
  USING (barber_id = public.current_barber_id())
  WITH CHECK (barber_id = public.current_barber_id());

DROP POLICY IF EXISTS "appointments_barber_delete" ON public.appointments;
CREATE POLICY "appointments_barber_delete"
  ON public.appointments FOR DELETE
  TO authenticated
  USING (barber_id = public.current_barber_id());

-- ------------------------------------------------------------------------------
-- 13. FUNÇÕES RPC SEGURAS (SECURITY DEFINER) PARA O SITE PÚBLICO E ÁREA DO CLIENTE
-- ------------------------------------------------------------------------------

-- Helper interno: converte "HH:mm" em minutos do dia
CREATE OR REPLACE FUNCTION public.hhmm_to_minutes(p_time TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (SPLIT_PART(p_time, ':', 1)::INTEGER * 60) + SPLIT_PART(p_time, ':', 2)::INTEGER;
$$;

-- Helper interno: gera token individual seguro (RSV-XXXX-XXXX-XXXX)
CREATE OR REPLACE FUNCTION public.generate_reservation_token()
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  v_hex TEXT;
BEGIN
  v_hex := UPPER(ENCODE(gen_random_bytes(6), 'hex'));
  RETURN 'RSV-' || SUBSTRING(v_hex, 1, 4) || '-' || SUBSTRING(v_hex, 5, 4) || '-' || SUBSTRING(v_hex, 9, 4);
END;
$$;

-- 13.1 Consulta segura de horários ocupados (retorna APENAS intervalos numéricos — zero PII)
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
   WHERE a.barber_id = p_barber_id
     AND a.date_key = p_date_key
     AND a.status <> 'cancelled'
   ORDER BY a.start_minutes ASC;
$$;

-- 13.2 Criação atômica de agendamento (valida expediente, almoço, bloqueios, duração e impede dupla reserva simultânea)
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
  v_slot_interval INTEGER := 45;
  v_auto_reminder BOOLEAN := TRUE;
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
  v_client_id UUID;
  v_phone_norm TEXT;
  v_apt_id TEXT;
  v_token TEXT;
  v_created public.appointments;
  v_lead_min INTEGER := 60;
  v_scheduled_for TIMESTAMPTZ;
  v_apt_start_ts TIMESTAMPTZ;
BEGIN
  -- 1. Validações básicas de entrada
  IF TRIM(COALESCE(p_client_name, '')) = '' OR LENGTH(REGEXP_REPLACE(COALESCE(p_client_phone, ''), '\D', '', 'g')) < 10 THEN
    RAISE EXCEPTION 'Informe nome completo e WhatsApp válido com DDD.';
  END IF;

  IF p_total_duration_minutes IS NULL OR p_total_duration_minutes <= 0 THEN
    RAISE EXCEPTION 'Selecione ao menos um serviço válido.';
  END IF;

  SELECT id, name, barbershop_id, active
    INTO v_barber
    FROM public.barbers
   WHERE id = p_barber_id
     AND barbershop_id = p_barbershop_id
     AND active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profissional não encontrado ou inativo.';
  END IF;

  v_start_min := public.hhmm_to_minutes(p_time);
  v_end_min := v_start_min + p_total_duration_minutes;

  IF v_start_min < 0 OR v_end_min > 1440 THEN
    RAISE EXCEPTION 'Horário fora dos limites permitidos do dia.';
  END IF;

  -- 2. Advisory lock transacional por barbeiro + data para serializar reservas simultâneas
  PERFORM pg_advisory_xact_lock(hashtext(p_barber_id || ':' || p_date_key));

  -- 3. Verifica bloqueios manuais (dia inteiro, férias, período ou horário)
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

  -- 4. Verifica se cabe integralmente em algum turno extra OU no expediente regular (fora do almoço)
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
      v_day_of_week := EXTRACT(DOW FROM p_date_key::DATE)::INTEGER;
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
      -- Caso o barbeiro ainda não tenha personalizado sua grade, permite expediente padrão
      v_fits_schedule := TRUE;
    END IF;
  END IF;

  IF NOT v_fits_schedule THEN
    RAISE EXCEPTION 'Este horário está fora do expediente ou invade o intervalo de almoço.';
  END IF;

  -- 5. Upsert do cliente na barbearia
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

  -- 6. Inserção protegida pela constraint EXCLUDE USING gist (impede dupla reserva simultânea)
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
      COALESCE(p_services, '[]'::jsonb), p_total_price, p_total_price_display, p_total_duration_minutes,
      p_date_key, p_date_display, p_time, v_start_min, v_end_min,
      'confirmed',
      CASE WHEN p_payment_status IN ('pay_at_venue', 'awaiting_payment', 'awaiting_verification')
           THEN p_payment_status ELSE 'pay_at_venue' END,
      p_payment_method,
      v_token,
      COALESCE(p_reminder_consent, TRUE)
    )
    RETURNING * INTO v_created;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'Este horário acabou de ser reservado. Por favor, selecione outro horário.';
  END;

  -- 7. Agenda automaticamente o job de lembrete no banco (se consentido e ativo no barbeiro)
  SELECT * INTO v_wa FROM public.barber_whatsapp_settings WHERE barber_id = v_barber.id;
  IF FOUND THEN
    v_lead_min := COALESCE(v_wa.reminder_minutes_before, 60);
    v_auto_reminder := COALESCE(v_wa.auto_reminder_enabled, TRUE);
  END IF;
  v_apt_start_ts := ((p_date_key || ' ' || p_time)::TIMESTAMP AT TIME ZONE 'America/Sao_Paulo');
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

-- 13.3 Consulta de reservas na Área do Cliente (exclusivamente por tokens individuais autorizados)
CREATE OR REPLACE FUNCTION public.get_appointments_by_tokens(p_tokens TEXT[])
RETURNS SETOF public.appointments
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.*
    FROM public.appointments a
   WHERE a.management_token IS NOT NULL
     AND UPPER(a.management_token) = ANY(
       SELECT UPPER(TRIM(t)) FROM UNNEST(COALESCE(p_tokens, ARRAY[]::TEXT[])) AS t
     )
   ORDER BY a.date_key DESC, a.start_minutes DESC;
$$;

-- 13.4 Localizar uma única reserva por token individual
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
     AND LENGTH(TRIM(COALESCE(p_token, ''))) >= 8
     AND UPPER(a.management_token) = UPPER(TRIM(p_token))
   LIMIT 1;
$$;

-- 13.5 Cancelamento pelo cliente validando token + política de antecedência + reembolso + cancelamento de lembrete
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
  v_apt_start_ts TIMESTAMPTZ;
  v_updated public.appointments;
BEGIN
  IF TRIM(COALESCE(p_management_token, '')) = '' THEN
    RAISE EXCEPTION 'Token individual da reserva ausente.';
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

  v_apt_start_ts := ((v_apt.date_key || ' ' || v_apt.time)::TIMESTAMP AT TIME ZONE 'America/Sao_Paulo');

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

  -- Cancela imediatamente qualquer lembrete automático pendente para esta reserva
  UPDATE public.whatsapp_reminder_jobs
     SET appointment_status = 'cancelled',
         reminder_status = CASE WHEN reminder_status = 'scheduled' THEN 'cancelled' ELSE reminder_status END,
         skip_reason = COALESCE(skip_reason, 'Cancelado pelo cliente'),
         updated_at = NOW()
   WHERE appointment_id = v_apt.id;

  RETURN v_updated;
END;
$$;

-- 13.6 Declaração de pagamento PIX pelo cliente ("Já realizei o pagamento") — NÃO confirma como Pago automaticamente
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
  v_updated public.appointments;
BEGIN
  SELECT * INTO v_apt FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Agendamento não encontrado.';
  END IF;

  IF v_apt.management_token IS NULL
     OR UPPER(TRIM(v_apt.management_token)) <> UPPER(TRIM(COALESCE(p_management_token, ''))) THEN
    RAISE EXCEPTION 'Token de reserva inválido.';
  END IF;

  IF v_apt.status = 'cancelled' THEN
    RAISE EXCEPTION 'Este agendamento está cancelado.';
  END IF;

  IF v_apt.payment_status = 'paid' THEN
    RETURN v_apt;
  END IF;

  UPDATE public.appointments
     SET payment_status = 'awaiting_verification',
         payment_method = 'pix',
         payment_declared_at = NOW(),
         updated_at = NOW()
   WHERE id = v_apt.id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- Permissões explícitas de execução das RPCs para anon e authenticated
REVOKE ALL ON FUNCTION public.get_busy_slots(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_busy_slots(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_booking(TEXT, TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking(TEXT, TEXT, TEXT, TEXT, JSONB, NUMERIC, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_appointments_by_tokens(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_appointments_by_tokens(TEXT[]) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.find_appointment_by_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_appointment_by_token(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.cancel_appointment_by_token(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_appointment_by_token(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.declare_pix_payment_by_token(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declare_pix_payment_by_token(TEXT, TEXT) TO anon, authenticated;

-- ------------------------------------------------------------------------------
-- 14. SUPABASE STORAGE — BUCKET PARA LOGO, BANNER, GALERIA E FOTOS DE SERVIÇOS
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'barbershop-media',
  'barbershop-media',
  TRUE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Leitura pública das imagens do site e serviços
DROP POLICY IF EXISTS "media_public_read" ON storage.objects;
CREATE POLICY "media_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'barbershop-media');

-- Upload/atualização/exclusão:
--   • Pasta barbershops/<barbershop_id>/* -> somente proprietário (is_owner = true)
--   • Pasta barbers/<barber_id>/* -> somente o próprio barbeiro autenticado
DROP POLICY IF EXISTS "media_barber_insert" ON storage.objects;
CREATE POLICY "media_barber_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'barbershop-media'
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

-- ------------------------------------------------------------------------------
-- 15. SUPABASE REALTIME — SINCRONIZAÇÃO EM TEMPO REAL ENTRE CLIENTE E DASHBOARD
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'appointments',
    'barbershops',
    'barber_services',
    'barber_schedules',
    'schedule_blocks',
    'extra_hours'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = v_table
    ) THEN
      EXECUTE FORMAT('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;

-- ------------------------------------------------------------------------------
-- 16. SEED INICIAL NÃO-DESTRUTIVO (PRESERVA DADOS SE JÁ EXISTIREM)
-- ------------------------------------------------------------------------------
INSERT INTO public.barbershops (
  id, name, slogan, home_title, home_description,
  banner_image_url, full_address, neighborhood_and_city,
  whatsapp_phone, instagram, instagram_url, maps_query
)
VALUES (
  'barber-studio',
  'Barber Studio',
  'Cortes clássicos, barboterapia e cuidados masculinos exclusivos',
  'Cortes clássicos, barboterapia e cuidados masculinos exclusivos',
  'Ambiente sofisticado com profissionais dedicados ao alinhamento perfeito do seu visual, unindo tradição, precisão e bem-estar.',
  'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=1600&q=80',
  'Av. Paulista, 1000 - Jardins',
  'São Paulo - SP',
  '5514936300228',
  '@barberstudio.demo',
  'https://instagram.com',
  'Av. Paulista, 1000 - Bela Vista, São Paulo - SP'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.barbers (id, barbershop_id, email, name, role, bio, image_url, is_owner, active)
VALUES
  (
    'carlos-silva',
    'barber-studio',
    'carlos@barberstudio.com',
    'Carlos Silva',
    'Master Barber',
    'Especialista em fade clássico, tesoura e visagismo masculino com mais de 8 anos de experiência.',
    'https://images.unsplash.com/photo-1567894340315-735d7c361db0?auto=format&fit=crop&w=600&q=80',
    TRUE,
    TRUE
  ),
  (
    'rafael-mendes',
    'barber-studio',
    'rafael@barberstudio.com',
    'Rafael Mendes',
    'Especialista em Barba',
    'Referência em barboterapia com toalha quente, alinhamento navalhado e pigmentação natural.',
    'https://images.unsplash.com/photo-1618077360395-f3068be8e001?auto=format&fit=crop&w=600&q=80',
    FALSE,
    TRUE
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.barber_schedules (barber_id, slot_interval_minutes)
VALUES
  ('carlos-silva', 45),
  ('rafael-mendes', 45)
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_cancellation_policies (barber_id, min_notice_minutes)
VALUES
  ('carlos-silva', 0),
  ('rafael-mendes', 0)
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_pix_settings (barber_id, enabled, receiver_name, receiver_city)
VALUES
  ('carlos-silva', FALSE, 'Carlos Silva', 'SAO PAULO'),
  ('rafael-mendes', FALSE, 'Rafael Mendes', 'SAO PAULO')
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_whatsapp_settings (barber_id, instance_name, auto_send_confirmation, auto_reminder_enabled, reminder_minutes_before)
VALUES
  ('carlos-silva', 'barber-carlos-silva', TRUE, TRUE, 60),
  ('rafael-mendes', 'barber-rafael-mendes', TRUE, TRUE, 60)
ON CONFLICT (barber_id) DO NOTHING;
