-- Banco de dados para o site "Nosso Álbum" (Galeria de Casais, Poemas e Login por Username + PIN de 4 dígitos)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabelas principais
CREATE TABLE IF NOT EXISTS public.casal_usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 24 AND username ~ '^[a-z0-9._-]+$'),
  nome_exibicao TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.casal_sessoes (
  token UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.casal_usuarios(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX IF NOT EXISTS idx_casal_sessoes_usuario_id ON public.casal_sessoes (usuario_id);

CREATE TABLE IF NOT EXISTS public.fotos (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id UUID NOT NULL REFERENCES public.casal_usuarios(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL,
  legenda TEXT,
  album TEXT NOT NULL DEFAULT 'Dia a Dia',
  data_momento DATE NOT NULL DEFAULT CURRENT_DATE,
  imagem_url TEXT NOT NULL,
  storage_path TEXT,
  favorita BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fotos_usuario_id ON public.fotos (usuario_id);
CREATE INDEX IF NOT EXISTS idx_fotos_data_momento ON public.fotos (data_momento DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.poemas_casal (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id UUID NOT NULL REFERENCES public.casal_usuarios(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL DEFAULT 'frase' CHECK (tipo IN ('poema', 'frase')),
  para_quem TEXT NOT NULL DEFAULT 'nos' CHECK (para_quem IN ('ela', 'ele', 'nos')),
  titulo TEXT,
  texto TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_poemas_casal_usuario_id ON public.poemas_casal (usuario_id);

-- 2. Ativar RLS e bloquear acesso direto às tabelas sensíveis
ALTER TABLE public.casal_usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casal_sessoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poemas_casal ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.casal_usuarios FROM anon, authenticated;
REVOKE ALL ON public.casal_sessoes FROM anon, authenticated;
REVOKE ALL ON public.fotos FROM anon, authenticated;
REVOKE ALL ON public.poemas_casal FROM anon, authenticated;

-- 3. Funções RPC seguras para autenticação por username + PIN de 4 dígitos (sem e-mail)
CREATE OR REPLACE FUNCTION public.cadastrar_usuario(
  p_username TEXT,
  p_nome TEXT,
  p_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user TEXT := lower(trim(COALESCE(p_username, '')));
  v_nome TEXT := trim(COALESCE(p_nome, ''));
  v_user_row public.casal_usuarios%ROWTYPE;
  v_token UUID;
BEGIN
  IF char_length(v_user) < 3 OR char_length(v_user) > 24 OR v_user !~ '^[a-z0-9._-]+$' THEN
    RAISE EXCEPTION 'O username deve ter entre 3 e 24 caracteres (letras minúsculas, números, ., _ ou -).';
  END IF;

  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'A senha deve ser um PIN numérico de exatamente 4 dígitos.';
  END IF;

  IF v_nome = '' THEN
    v_nome := v_user;
  END IF;

  IF EXISTS (SELECT 1 FROM public.casal_usuarios WHERE username = v_user) THEN
    RAISE EXCEPTION 'Este username já está em uso. Escolha outro ou faça login.';
  END IF;

  INSERT INTO public.casal_usuarios (username, nome_exibicao, pin_hash)
  VALUES (v_user, v_nome, crypt(p_pin, gen_salt('bf')))
  RETURNING * INTO v_user_row;

  INSERT INTO public.casal_sessoes (usuario_id)
  VALUES (v_user_row.id)
  RETURNING token INTO v_token;

  RETURN jsonb_build_object(
    'token', v_token,
    'usuario', jsonb_build_object(
      'id', v_user_row.id,
      'username', v_user_row.username,
      'nome_exibicao', v_user_row.nome_exibicao
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.entrar_usuario(
  p_username TEXT,
  p_pin TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user TEXT := lower(trim(COALESCE(p_username, '')));
  v_user_row public.casal_usuarios%ROWTYPE;
  v_token UUID;
BEGIN
  SELECT * INTO v_user_row
  FROM public.casal_usuarios
  WHERE username = v_user;

  IF NOT FOUND OR v_user_row.pin_hash <> crypt(COALESCE(p_pin, ''), v_user_row.pin_hash) THEN
    RAISE EXCEPTION 'Username ou senha de 4 dígitos incorretos.';
  END IF;

  DELETE FROM public.casal_sessoes WHERE expires_at < NOW();

  INSERT INTO public.casal_sessoes (usuario_id)
  VALUES (v_user_row.id)
  RETURNING token INTO v_token;

  RETURN jsonb_build_object(
    'token', v_token,
    'usuario', jsonb_build_object(
      'id', v_user_row.id,
      'username', v_user_row.username,
      'nome_exibicao', v_user_row.nome_exibicao
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.validar_sessao(p_token UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_row public.casal_usuarios%ROWTYPE;
BEGIN
  SELECT u.* INTO v_user_row
  FROM public.casal_sessoes s
  JOIN public.casal_usuarios u ON u.id = s.usuario_id
  WHERE s.token = p_token AND s.expires_at > NOW();

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'usuario', jsonb_build_object(
      'id', v_user_row.id,
      'username', v_user_row.username,
      'nome_exibicao', v_user_row.nome_exibicao
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.sair_sessao(p_token UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.casal_sessoes WHERE token = p_token;
END;
$$;

-- 4. Funções RPC para Galeria de Fotos
CREATE OR REPLACE FUNCTION public.listar_fotos(p_token UUID)
RETURNS SETOF public.fotos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada. Faça login novamente.';
  END IF;

  RETURN QUERY
    SELECT * FROM public.fotos
    WHERE usuario_id = v_uid
    ORDER BY data_momento DESC, id DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.adicionar_foto(
  p_token UUID,
  p_titulo TEXT,
  p_legenda TEXT,
  p_album TEXT,
  p_data_momento DATE,
  p_imagem_url TEXT,
  p_storage_path TEXT DEFAULT NULL
)
RETURNS public.fotos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_row public.fotos%ROWTYPE;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada. Faça login novamente.';
  END IF;

  INSERT INTO public.fotos (usuario_id, titulo, legenda, album, data_momento, imagem_url, storage_path)
  VALUES (v_uid, trim(p_titulo), NULLIF(trim(COALESCE(p_legenda, '')), ''), COALESCE(NULLIF(trim(p_album), ''), 'Dia a Dia'), COALESCE(p_data_momento, CURRENT_DATE), p_imagem_url, p_storage_path)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.favoritar_foto(
  p_token UUID,
  p_foto_id BIGINT,
  p_favorita BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada.';
  END IF;

  UPDATE public.fotos
  SET favorita = p_favorita
  WHERE id = p_foto_id AND usuario_id = v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.excluir_foto(
  p_token UUID,
  p_foto_id BIGINT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_path TEXT;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada.';
  END IF;

  DELETE FROM public.fotos
  WHERE id = p_foto_id AND usuario_id = v_uid
  RETURNING storage_path INTO v_path;

  RETURN v_path;
END;
$$;

-- 5. Funções RPC para Poemas e Frases personalizados do casal
CREATE OR REPLACE FUNCTION public.listar_poemas(p_token UUID)
RETURNS SETOF public.poemas_casal
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada.';
  END IF;

  RETURN QUERY
    SELECT * FROM public.poemas_casal
    WHERE usuario_id = v_uid
    ORDER BY id DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.adicionar_poema(
  p_token UUID,
  p_tipo TEXT,
  p_para_quem TEXT,
  p_titulo TEXT,
  p_texto TEXT
)
RETURNS public.poemas_casal
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_row public.poemas_casal%ROWTYPE;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada.';
  END IF;

  INSERT INTO public.poemas_casal (usuario_id, tipo, para_quem, titulo, texto)
  VALUES (v_uid, p_tipo, p_para_quem, NULLIF(trim(COALESCE(p_titulo, '')), ''), trim(p_texto))
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.excluir_poema(
  p_token UUID,
  p_poema_id BIGINT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  SELECT usuario_id INTO v_uid
  FROM public.casal_sessoes
  WHERE token = p_token AND expires_at > NOW();

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida ou expirada.';
  END IF;

  DELETE FROM public.poemas_casal
  WHERE id = p_poema_id AND usuario_id = v_uid;
END;
$$;

-- Permissões para o frontend chamar as RPCs
GRANT EXECUTE ON FUNCTION public.cadastrar_usuario(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.entrar_usuario(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validar_sessao(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sair_sessao(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listar_fotos(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adicionar_foto(UUID, TEXT, TEXT, TEXT, DATE, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.favoritar_foto(UUID, BIGINT, BOOLEAN) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_foto(UUID, BIGINT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listar_poemas(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adicionar_poema(UUID, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.excluir_poema(UUID, BIGINT) TO anon, authenticated;

-- 6. Bucket de Storage para as fotos do casal
INSERT INTO storage.buckets (id, name, public)
VALUES ('fotos-casal', 'fotos-casal', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Leitura pública das fotos do casal" ON storage.objects;
DROP POLICY IF EXISTS "Upload de fotos do casal" ON storage.objects;
DROP POLICY IF EXISTS "Exclusão de fotos do casal" ON storage.objects;

CREATE POLICY "Leitura pública das fotos do casal"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'fotos-casal');

CREATE POLICY "Upload de fotos do casal"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'fotos-casal');

CREATE POLICY "Exclusão de fotos do casal"
  ON storage.objects
  FOR DELETE
  TO anon, authenticated
  USING (bucket_id = 'fotos-casal');
