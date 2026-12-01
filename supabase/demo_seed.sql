-- ==============================================================================
-- BARBER STUDIO — DADOS DEMONSTRATIVOS COMERCIAIS (OPCIONAL PARA APRESENTAÇÃO)
-- Arquivo: supabase/demo_seed.sql
--
-- Finalidade:
--   • Popular o catálogo de serviços (public.barber_services) de Carlos Silva
--     e Rafael Mendes com preços, durações e fotos reais de demonstração.
--   • Popular agendamentos fictícios com datas dinâmicas (baseadas na data
--     atual em America/Sao_Paulo) para que o site público, a Agenda, o
--     Histórico e o Faturamento (Hoje, Semana, Mês, Previsto e Anual) fiquem
--     completos para gravação de vídeo comercial.
--
-- Segurança & Privacidade:
--   • 100% idempotente (ON CONFLICT DO NOTHING) — não apaga nem sobrescreve
--     dados existentes e não altera contas do Supabase Auth.
--   • Utiliza exclusivamente nomes e telefones fictícios demonstrativos
--     (nenhum dado pessoal de clientes reais).
--   • Para limpar os agendamentos demonstrativos depois, basta executar o
--     comando comentado no final deste arquivo.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SERVIÇOS POR PROFISSIONAL (CARLOS SILVA E RAFAEL MENDES)
-- ------------------------------------------------------------------------------
INSERT INTO public.barber_services (
  id, barber_id, barbershop_id, name, description,
  price, price_display, duration_minutes, duration_display,
  image_url, is_popular, active, sort_order
)
VALUES
  -- Carlos Silva (Master Barber)
  (
    'corte-masculino', 'carlos-silva', 'barber-studio',
    'Corte masculino',
    'Lavagem especial, corte personalizado com tesoura ou máquina e finalização com pomada premium.',
    45.00, 'R$ 45,00', 45, '45 min',
    'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=700&q=80',
    TRUE, TRUE, 1
  ),
  (
    'barba-tradicional', 'carlos-silva', 'barber-studio',
    'Barba tradicional',
    'Alinhamento com navalha, toalha quente aromática, hidratação profunda e massagem facial relaxante.',
    35.00, 'R$ 35,00', 30, '30 min',
    'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=700&q=80',
    FALSE, TRUE, 2
  ),
  (
    'combo-corte-barba', 'carlos-silva', 'barber-studio',
    'Combo Corte + Barba',
    'Experiência completa com corte sob medida, barboterapia com toalha quente e acabamento detalhado.',
    70.00, 'R$ 70,00', 60, '60 min',
    'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=700&q=80',
    TRUE, TRUE, 3
  ),
  (
    'sobrancelha', 'carlos-silva', 'barber-studio',
    'Sobrancelha',
    'Design limpo e natural com pinça ou lâmina, harmonizando com o desenho e formato do seu rosto.',
    20.00, 'R$ 20,00', 15, '15 min',
    'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?auto=format&fit=crop&w=700&q=80',
    FALSE, TRUE, 4
  ),
  (
    'pigmentacao', 'carlos-silva', 'barber-studio',
    'Pigmentação',
    'Correção de falhas e realce de linhas na barba ou cabelo com pigmentos naturais de alta durabilidade.',
    30.00, 'R$ 30,00', 30, '30 min',
    'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=700&q=80',
    FALSE, TRUE, 5
  ),

  -- Rafael Mendes (Especialista em Barba)
  (
    'corte-masculino', 'rafael-mendes', 'barber-studio',
    'Corte masculino',
    'Lavagem especial, corte personalizado com tesoura ou máquina e finalização com pomada premium.',
    40.00, 'R$ 40,00', 45, '45 min',
    'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?auto=format&fit=crop&w=700&q=80',
    TRUE, TRUE, 1
  ),
  (
    'barba-tradicional', 'rafael-mendes', 'barber-studio',
    'Barba tradicional',
    'Alinhamento com navalha, toalha quente aromática, hidratação profunda e massagem facial relaxante.',
    35.00, 'R$ 35,00', 30, '30 min',
    'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=700&q=80',
    TRUE, TRUE, 2
  ),
  (
    'combo-corte-barba', 'rafael-mendes', 'barber-studio',
    'Combo Corte + Barba',
    'Experiência completa com corte sob medida, barboterapia com toalha quente e acabamento detalhado.',
    68.00, 'R$ 68,00', 60, '60 min',
    'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=700&q=80',
    TRUE, TRUE, 3
  ),
  (
    'sobrancelha', 'rafael-mendes', 'barber-studio',
    'Sobrancelha',
    'Design limpo e natural com pinça ou lâmina, harmonizando com o desenho e formato do seu rosto.',
    15.00, 'R$ 15,00', 15, '15 min',
    'https://images.unsplash.com/photo-1512496015851-a90fb38ba796?auto=format&fit=crop&w=700&q=80',
    FALSE, TRUE, 4
  ),
  (
    'pigmentacao', 'rafael-mendes', 'barber-studio',
    'Pigmentação',
    'Correção de falhas e realce de linhas na barba ou cabelo com pigmentos naturais de alta durabilidade.',
    30.00, 'R$ 30,00', 30, '30 min',
    'https://images.unsplash.com/photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=700&q=80',
    FALSE, TRUE, 5
  )
ON CONFLICT (barber_id, id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. GARANTE HORÁRIOS E POLÍTICAS PADRÃO PARA OS PROFISSIONAIS
-- ------------------------------------------------------------------------------
INSERT INTO public.barber_schedules (barber_id, slot_interval_minutes)
VALUES
  ('carlos-silva', 45),
  ('rafael-mendes', 45)
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_cancellation_policies (barber_id, min_notice_minutes)
VALUES
  ('carlos-silva', 60),
  ('rafael-mendes', 60)
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_pix_settings (barber_id, enabled, pix_key_type, pix_key, receiver_name, receiver_city)
VALUES
  ('carlos-silva', FALSE, 'cpf', '', 'CARLOS SILVA', 'SAO PAULO'),
  ('rafael-mendes', FALSE, 'cpf', '', 'RAFAEL MENDES', 'SAO PAULO')
ON CONFLICT (barber_id) DO NOTHING;

INSERT INTO public.barber_whatsapp_settings (barber_id, instance_name, phone, auto_send_confirmation, auto_reminder_enabled, reminder_minutes_before)
VALUES
  ('carlos-silva', 'barber-carlos-silva', '', TRUE, TRUE, 60),
  ('rafael-mendes', 'barber-rafael-mendes', '', TRUE, TRUE, 60)
ON CONFLICT (barber_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. CLIENTES FICTÍCIOS DEMONSTRATIVOS (SEM DADOS PESSOAIS REAIS)
-- ------------------------------------------------------------------------------
INSERT INTO public.clients (barbershop_id, full_name, phone, phone_normalized, reminder_consent)
VALUES
  ('barber-studio', 'Lucas Almeida (Demo)',   '(11) 90000-0101', '11900000101', TRUE),
  ('barber-studio', 'Pedro Henrique (Demo)',  '(11) 90000-0102', '11900000102', TRUE),
  ('barber-studio', 'Matheus Oliveira (Demo)','(11) 90000-0103', '11900000103', TRUE),
  ('barber-studio', 'Gabriel Rocha (Demo)',   '(11) 90000-0104', '11900000104', TRUE),
  ('barber-studio', 'Bruno Costa (Demo)',     '(11) 90000-0105', '11900000105', TRUE),
  ('barber-studio', 'Felipe Martins (Demo)',  '(11) 90000-0106', '11900000106', TRUE),
  ('barber-studio', 'Thiago Santana (Demo)',  '(11) 90000-0107', '11900000107', TRUE),
  ('barber-studio', 'Diego Nogueira (Demo)',  '(11) 90000-0108', '11900000108', TRUE)
ON CONFLICT (barbershop_id, phone_normalized) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 4. AGENDAMENTOS DEMONSTRATIVOS COM DATAS DINÂMICAS (HOJE, SEMANA E MÊS)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_today      DATE := (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE;
  v_tomorrow   DATE := v_today + 1;
  v_in_2_days  DATE := v_today + 2;
  v_yesterday  DATE := v_today - 1;
  v_minus_2d   DATE := v_today - 2;
  v_minus_4d   DATE := v_today - 4;
  v_minus_8d   DATE := v_today - 8;
  v_wk_labels  TEXT[] := ARRAY['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'];

  v_c_lucas    UUID;
  v_c_pedro    UUID;
  v_c_matheus  UUID;
  v_c_gabriel  UUID;
  v_c_bruno    UUID;
  v_c_felipe   UUID;
  v_c_thiago   UUID;
  v_c_diego    UUID;
BEGIN
  SELECT id INTO v_c_lucas   FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000101' LIMIT 1;
  SELECT id INTO v_c_pedro   FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000102' LIMIT 1;
  SELECT id INTO v_c_matheus FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000103' LIMIT 1;
  SELECT id INTO v_c_gabriel FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000104' LIMIT 1;
  SELECT id INTO v_c_bruno   FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000105' LIMIT 1;
  SELECT id INTO v_c_felipe  FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000106' LIMIT 1;
  SELECT id INTO v_c_thiago  FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000107' LIMIT 1;
  SELECT id INTO v_c_diego   FROM public.clients WHERE barbershop_id = 'barber-studio' AND phone_normalized = '11900000108' LIMIT 1;

  -- ============ CARLOS SILVA — ATENDIMENTOS DE HOJE (CONCLUÍDOS + PRÓXIMOS) ============
  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_today_0900', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_lucas, 'Lucas Almeida', '(11) 90000-0101',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":70,"priceDisplay":"R$ 70,00","durationMinutes":60}]'::jsonb,
      70.00, 'R$ 70,00', 60,
      TO_CHAR(v_today, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_today)::INT + 1] || ' ' || TO_CHAR(v_today, 'DD/MM'),
      '09:00', 540, 600,
      'completed', 'paid', 'pix', 70.00, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours',
      'RSV-D101-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_today_1030', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_pedro, 'Pedro Henrique', '(11) 90000-0102',
      '[{"id":"corte-masculino","name":"Corte masculino","price":45,"priceDisplay":"R$ 45,00","durationMinutes":45},{"id":"sobrancelha","name":"Sobrancelha","price":20,"priceDisplay":"R$ 20,00","durationMinutes":15}]'::jsonb,
      65.00, 'R$ 65,00', 60,
      TO_CHAR(v_today, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_today)::INT + 1] || ' ' || TO_CHAR(v_today, 'DD/MM'),
      '10:30', 630, 690,
      'completed', 'paid', 'credito', 65.00, NOW() - INTERVAL '1 hour', NOW() - INTERVAL '1 hour',
      'RSV-D102-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token
    ) VALUES (
      'apt_demo_carlos_today_1800', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_matheus, 'Matheus Oliveira', '(11) 90000-0103',
      '[{"id":"corte-masculino","name":"Corte masculino","price":45,"priceDisplay":"R$ 45,00","durationMinutes":45}]'::jsonb,
      45.00, 'R$ 45,00', 45,
      TO_CHAR(v_today, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_today)::INT + 1] || ' ' || TO_CHAR(v_today, 'DD/MM'),
      '18:00', 1080, 1125,
      'confirmed', 'pay_at_venue', NULL,
      'RSV-D103-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  -- ============ CARLOS SILVA — PRÓXIMOS DIAS (AGENDA + FATURAMENTO PREVISTO) ============
  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token
    ) VALUES (
      'apt_demo_carlos_tmrw_0945', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_gabriel, 'Gabriel Rocha', '(11) 90000-0104',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":70,"priceDisplay":"R$ 70,00","durationMinutes":60}]'::jsonb,
      70.00, 'R$ 70,00', 60,
      TO_CHAR(v_tomorrow, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_tomorrow)::INT + 1] || ' ' || TO_CHAR(v_tomorrow, 'DD/MM'),
      '09:45', 585, 645,
      'confirmed', 'pay_at_venue', NULL,
      'RSV-D104-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token
    ) VALUES (
      'apt_demo_carlos_tmrw_1415', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_bruno, 'Bruno Costa', '(11) 90000-0105',
      '[{"id":"barba-tradicional","name":"Barba tradicional","price":35,"priceDisplay":"R$ 35,00","durationMinutes":30},{"id":"pigmentacao","name":"Pigmentação","price":30,"priceDisplay":"R$ 30,00","durationMinutes":30}]'::jsonb,
      65.00, 'R$ 65,00', 60,
      TO_CHAR(v_tomorrow, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_tomorrow)::INT + 1] || ' ' || TO_CHAR(v_tomorrow, 'DD/MM'),
      '14:15', 855, 915,
      'confirmed', 'pay_at_venue', NULL,
      'RSV-D105-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token
    ) VALUES (
      'apt_demo_carlos_d2_1545', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_felipe, 'Felipe Martins', '(11) 90000-0106',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":70,"priceDisplay":"R$ 70,00","durationMinutes":60}]'::jsonb,
      70.00, 'R$ 70,00', 60,
      TO_CHAR(v_in_2_days, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_in_2_days)::INT + 1] || ' ' || TO_CHAR(v_in_2_days, 'DD/MM'),
      '15:45', 945, 1005,
      'confirmed', 'pay_at_venue', NULL,
      'RSV-D106-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  -- ============ CARLOS SILVA — HISTÓRICO RECENTE (FATURAMENTO SEMANAL / MENSAL / ANUAL) ============
  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_hist_1', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_thiago, 'Thiago Santana', '(11) 90000-0107',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":70,"priceDisplay":"R$ 70,00","durationMinutes":60}]'::jsonb,
      70.00, 'R$ 70,00', 60,
      TO_CHAR(v_yesterday, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_yesterday)::INT + 1] || ' ' || TO_CHAR(v_yesterday, 'DD/MM'),
      '11:00', 660, 720,
      'completed', 'paid', 'pix', 70.00, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day',
      'RSV-D107-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_hist_2', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_diego, 'Diego Nogueira', '(11) 90000-0108',
      '[{"id":"corte-masculino","name":"Corte masculino","price":45,"priceDisplay":"R$ 45,00","durationMinutes":45}]'::jsonb,
      45.00, 'R$ 45,00', 45,
      TO_CHAR(v_minus_2d, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_minus_2d)::INT + 1] || ' ' || TO_CHAR(v_minus_2d, 'DD/MM'),
      '15:00', 900, 945,
      'completed', 'paid', 'dinheiro', 45.00, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days',
      'RSV-D108-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_hist_3', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_lucas, 'Lucas Almeida', '(11) 90000-0101',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":70,"priceDisplay":"R$ 70,00","durationMinutes":60},{"id":"sobrancelha","name":"Sobrancelha","price":20,"priceDisplay":"R$ 20,00","durationMinutes":15}]'::jsonb,
      90.00, 'R$ 90,00', 75,
      TO_CHAR(v_minus_4d, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_minus_4d)::INT + 1] || ' ' || TO_CHAR(v_minus_4d, 'DD/MM'),
      '16:30', 990, 1065,
      'completed', 'paid', 'debito', 90.00, NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days',
      'RSV-D109-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_carlos_hist_4', 'barber-studio', 'carlos-silva', 'Carlos Silva',
      v_c_pedro, 'Pedro Henrique', '(11) 90000-0102',
      '[{"id":"barba-tradicional","name":"Barba tradicional","price":35,"priceDisplay":"R$ 35,00","durationMinutes":30}]'::jsonb,
      35.00, 'R$ 35,00', 30,
      TO_CHAR(v_minus_8d, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_minus_8d)::INT + 1] || ' ' || TO_CHAR(v_minus_8d, 'DD/MM'),
      '10:00', 600, 630,
      'completed', 'paid', 'pix', 35.00, NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days',
      'RSV-D110-A2B3-C4D5'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  -- ============ RAFAEL MENDES — ISOLAMENTO EM AÇÃO (NÃO APARECE NA AGENDA DO CARLOS) ============
  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, management_token
    ) VALUES (
      'apt_demo_rafael_tmrw_1030', 'barber-studio', 'rafael-mendes', 'Rafael Mendes',
      v_c_diego, 'Diego Nogueira', '(11) 90000-0108',
      '[{"id":"combo-corte-barba","name":"Combo Corte + Barba","price":68,"priceDisplay":"R$ 68,00","durationMinutes":60}]'::jsonb,
      68.00, 'R$ 68,00', 60,
      TO_CHAR(v_tomorrow, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_tomorrow)::INT + 1] || ' ' || TO_CHAR(v_tomorrow, 'DD/MM'),
      '10:30', 630, 690,
      'confirmed', 'pay_at_venue', NULL,
      'RSV-D201-E6F7-A8B9'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;

  BEGIN
    INSERT INTO public.appointments (
      id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone,
      services, total_price, total_price_display, total_duration_minutes,
      date_key, date_display, time, start_minutes, end_minutes,
      status, payment_status, payment_method, paid_amount, paid_at, completed_at, management_token
    ) VALUES (
      'apt_demo_rafael_hist_1', 'barber-studio', 'rafael-mendes', 'Rafael Mendes',
      v_c_felipe, 'Felipe Martins', '(11) 90000-0106',
      '[{"id":"barba-tradicional","name":"Barba tradicional","price":35,"priceDisplay":"R$ 35,00","durationMinutes":30}]'::jsonb,
      35.00, 'R$ 35,00', 30,
      TO_CHAR(v_yesterday, 'YYYY-MM-DD'),
      v_wk_labels[EXTRACT(DOW FROM v_yesterday)::INT + 1] || ' ' || TO_CHAR(v_yesterday, 'DD/MM'),
      '14:00', 840, 870,
      'completed', 'paid', 'pix', 35.00, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day',
      'RSV-D202-E6F7-A8B9'
    ) ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
END;
$$;

-- ==============================================================================
-- LIMPEZA OPCIONAL (quando for personalizar para um cliente real):
-- DELETE FROM public.appointments WHERE id LIKE 'apt_demo_%';
-- DELETE FROM public.clients WHERE phone_normalized LIKE '119000001%';
-- ==============================================================================
